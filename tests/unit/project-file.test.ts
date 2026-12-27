// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { strToU8, unzipSync, zipSync } from 'fflate';
import { beforeEach, describe, expect, it } from 'vitest';
import { createObject } from '../../src/domain/project';
import { parseProject } from '../../src/domain/validate';
import type { Asset, Project } from '../../src/domain/types';
import { sha256 } from '../../src/io/assets';
import { ConflictError, db, deleteProject, describeSaveError, duplicateProject, listProjects, openProject, saveProject } from '../../src/io/db';
import { exportProject, importProject } from '../../src/io/projectFile';
import { projectWith } from './helpers';

async function sample(): Promise<{ project: Project; blobs: Map<string, Uint8Array> }> {
  const project = projectWith(['品名', '写真'], [['00123', 'a.png'], ['二', 'b.png']]);
  const image = strToU8('image-bytes'), font = strToU8('font-bytes');
  const mk = async (id: string, kind: Asset['kind'], bytes: Uint8Array, extra = {}): Promise<Asset> => ({ id, kind, name: `${id}.x`, mime: kind === 'font' ? 'font/sfnt' : 'image/png', hash: await sha256(bytes), size: bytes.length, ...extra });
  project.assets = [await mk('i', 'image', image, { widthPx: 10, heightPx: 10 }), await mk('f', 'font', font, { redistributable: false })];
  const text = createObject('text', 1, 2);
  project.label.objects = [text, createObject('image', 1, 1, { assetId: 'i' }), createObject('code', 1, 1), createObject('line', 1, 1), createObject('ellipse', 1, 1), createObject('rect', 1, 1)];
  project.bindings = [{ objectId: text.id, columnId: 'c0', columnName: '品名' }];
  return { project, blobs: new Map([[project.assets[0]!.hash, image], [project.assets[1]!.hash, font]]) };
}

describe('プロジェクトファイル', () => {
  it('デザイン・表・画像・紐付け・用紙が元どおりに戻り、別のプロジェクトになる', async () => {
    const { project, blobs } = await sample();
    const { bytes, omittedFonts } = await exportProject(project, blobs);
    const r = await importProject(bytes);
    expect(r.project.id).not.toBe(project.id);
    expect({ ...r.project, id: project.id }).toEqual(project);
    expect(Array.from(r.blobs.get(project.assets[0]!.hash)!)).toEqual(Array.from(strToU8('image-bytes')));
    expect(omittedFonts).toEqual(['f.x']);
    expect(r.missing.map((a) => a.id)).toEqual(['f']);
  });
  it('再配布を確認したフォントは同梱する', async () => {
    const { project, blobs } = await sample();
    project.assets[1]!.redistributable = true;
    expect((await importProject((await exportProject(project, blobs)).bytes)).missing).toEqual([]);
  });

  const tamper = async (change: (f: Record<string, Uint8Array>) => void) => {
    const { project, blobs } = await sample();
    const files = unzipSync((await exportProject(project, blobs)).bytes);
    change(files);
    return importProject(zipSync(files));
  };
  const edit = (name: string, fn: (v: never) => void) => (f: Record<string, Uint8Array>) => {
    const v = JSON.parse(new TextDecoder().decode(f[name])) as never;
    fn(v);
    f[name] = strToU8(JSON.stringify(v));
  };
  it.each<[string, (f: Record<string, Uint8Array>) => void, RegExp]>([
    ['将来の版', edit('manifest.json', (m: { formatVersion: number }) => { m.formatVersion = 2; }), /新しい版/],
    ['将来のデータ版', edit('design.json', (m: { schemaVersion: number }) => { m.schemaVersion = 99; }), /新しい版/],
    ['別のアプリのZIP', edit('manifest.json', (m: { format: string }) => { m.format = 'x'; }), /プロジェクトファイルでは/],
    ['欠けたデータ', (f) => { delete f['data.json']; }, /data\.json/],
    ['壊れたJSON', (f) => { f['data.json'] = strToU8('{'); }, /壊れ/],
    ['中身の違う画像', (f) => { const k = Object.keys(f).find((n) => n.startsWith('assets/'))!; f[k] = strToU8('evil'); }, /壊れ/],
    ['ない物への紐付け', edit('design.json', (m: { bindings: { objectId: string }[] }) => { m.bindings[0]!.objectId = 'none'; }), /binding/],
    ['不正な数値', edit('design.json', (m: { label: { objects: { xMm: unknown }[] } }) => { m.label.objects[0]!.xMm = null; }), /xMm/],
    ['外へ出るパス', (f) => { f['../evil'] = strToU8('x'); }, /パス/],
  ])('%s を断る', async (_, change, message) => { await expect(tamper(change)).rejects.toThrow(message); });
  it('途中で切れたZIPを断る', async () => {
    const { project, blobs } = await sample();
    const { bytes } = await exportProject(project, blobs);
    await expect(importProject(bytes.slice(0, bytes.length / 2))).rejects.toThrow('壊れ');
  });
});

describe('ブラウザ内の保存', () => {
  beforeEach(async () => { await db.projects.clear(); await db.blobs.clear(); });
  it('保存した内容と資産がそのまま開ける', async () => {
    const { project, blobs } = await sample();
    expect(await saveProject(project, blobs, null)).toBe(1);
    const r = await openProject(project.id);
    expect(r.project).toEqual(project);
    expect(Array.from(r.blobs.get(project.assets[0]!.hash)!)).toEqual(Array.from(blobs.get(project.assets[0]!.hash)!));
    expect((await listProjects())[0]).toMatchObject({ name: 'テスト', rows: 2, revision: 1 });
  });
  it('別のタブの変更を上書きしない', async () => {
    const { project, blobs } = await sample();
    await saveProject(project, blobs, null);
    await saveProject({ ...project, name: 'タブB' }, blobs, 1);
    await expect(saveProject({ ...project, name: 'タブA' }, blobs, 1)).rejects.toBeInstanceOf(ConflictError);
    expect((await openProject(project.id)).project.name).toBe('タブB');
    await deleteProject(project.id);
    await expect(saveProject(project, blobs, 2)).rejects.toBeInstanceOf(ConflictError);
  });
  it('複製は独立し、共有する資産は最後の1つが消えるまで残る', async () => {
    const { project, blobs } = await sample();
    await saveProject(project, blobs, null);
    await duplicateProject(project.id);
    expect(await db.blobs.count()).toBe(2);
    await deleteProject(project.id);
    expect(await db.blobs.count()).toBe(2);
    await deleteProject((await listProjects())[0]!.id);
    expect(await db.blobs.count()).toBe(0);
  });
  it('容量不足をわかる言葉で伝える', () => {
    expect(describeSaveError(Object.assign(new Error('x'), { name: 'QuotaExceededError' }))).toMatch(/容量/);
  });
});

it('同じIDのオブジェクトを断る', async () => {
  const { project } = await sample();
  project.label.objects[1] = { ...project.label.objects[0]! };
  expect(() => parseProject(project)).toThrow('objects');
});

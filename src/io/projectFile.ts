import { strFromU8, strToU8, zip, type Zippable } from 'fflate';
import { parseProject, ProjectFormatError } from '../domain/validate';
import type { Asset, Project } from '../domain/types';
import { newId } from '../domain/units';
import { sha256 } from './assets';
import { sanitizeSvg } from './svgSafety';
import { readZip } from './zip';

/** .labelproj（ZIP）の版。中のデータの版（schemaVersion）とは別に管理する。 */
export const FORMAT_VERSION = 1;
export const MAX_PROJECT_BYTES = 1024 * 1024 * 1024;

interface Manifest {
  format: 'label-print-studio';
  formatVersion: number;
  exportedAt: string;
  assets: { path: string | null; hash: string; name: string }[];
}

/** 再配布の確認がないフォントは入れず、名前だけを残す。 */
export async function exportProject(project: Project, blobs: ReadonlyMap<string, Uint8Array>): Promise<{ bytes: Uint8Array; omittedFonts: string[] }> {
  const omitted = project.assets.filter((a) => a.kind === 'font' && !a.redistributable);
  const files: Zippable = {};
  const entries: Manifest['assets'] = [];
  for (const a of project.assets) {
    if (omitted.includes(a)) { entries.push({ path: null, hash: a.hash, name: a.name }); continue; }
    const bytes = blobs.get(a.hash);
    if (!bytes) throw new Error(`「${a.name}」の本体が見つからないため、書き出せません。`);
    const path = `assets/${a.hash}`;
    files[path] = [bytes, { level: 0 }];
    entries.push({ path, hash: a.hash, name: a.name });
  }
  const { label, bindings, columns, rows, paper, ...meta } = project;
  const manifest: Manifest = { format: 'label-print-studio', formatVersion: FORMAT_VERSION, exportedAt: new Date().toISOString(), assets: entries };
  const json = (v: unknown): Uint8Array => strToU8(JSON.stringify(v));
  files['manifest.json'] = json(manifest);
  files['design.json'] = json({ ...meta, label, bindings });
  files['data.json'] = json({ columns, rows });
  files['print-settings.json'] = json({ paper });
  const bytes = await new Promise<Uint8Array>((resolve, reject) => zip(files, (e, d) => (e ? reject(e) : resolve(d))));
  return { bytes, omittedFonts: omitted.map((a) => a.name) };
}

/** 必ず新しいプロジェクトとして読み込み、既存のものを上書きしない。 */
export async function importProject(bytes: Uint8Array): Promise<{ project: Project; blobs: Map<string, Uint8Array>; missing: Asset[] }> {
  const files = await readZip(bytes, { maxFiles: 20_010, maxTotalBytes: MAX_PROJECT_BYTES });
  const read = (name: string): Record<string, unknown> => {
    const f = files[name];
    if (!f) throw new ProjectFormatError(`プロジェクトファイルに ${name} がありません。`);
    try {
      const v: unknown = JSON.parse(strFromU8(f));
      if (typeof v !== 'object' || v === null) throw new Error('not an object');
      return v as Record<string, unknown>;
    } catch (e) { throw new ProjectFormatError(`${name} が壊れています。`, { cause: e }); }
  };
  const manifest = read('manifest.json') as unknown as Manifest;
  if (manifest.format !== 'label-print-studio' || !Number.isInteger(manifest.formatVersion) || manifest.formatVersion < 1) throw new ProjectFormatError('ラベル印刷スタジオのプロジェクトファイルではありません。');
  if (manifest.formatVersion > FORMAT_VERSION) throw new ProjectFormatError('新しい版のアプリで作られたファイルです。アプリを更新してから読み込んでください。');
  const { columns, rows } = read('data.json');
  const project = parseProject({ ...read('design.json'), columns, rows, paper: read('print-settings.json').paper });
  const blobs = new Map<string, Uint8Array>();
  const missing: Asset[] = [];
  for (const a of project.assets) {
    const data = files[`assets/${a.hash}`];
    if (!data) {
      if (a.kind !== 'font') throw new ProjectFormatError(`画像「${a.name}」が入っていません。`);
      missing.push(a);
      continue;
    }
    if (await sha256(data) !== a.hash) throw new ProjectFormatError(`「${a.name}」が壊れています。`);
    if (a.mime === 'image/svg+xml') sanitizeSvg(strFromU8(data));
    blobs.set(a.hash, data);
  }
  return { project: { ...project, id: newId() }, blobs, missing };
}

import Dexie, { type Table } from 'dexie';
import { parseProject } from '../domain/validate';
import type { Project } from '../domain/types';
import { newId } from '../domain/units';

interface ProjectRecord { id: string; name: string; updatedAt: string; revision: number; project: Project }
interface BlobRecord { hash: string; bytes: Uint8Array }
export type ProjectSummary = Omit<ProjectRecord, 'project'> & { rows: number };

/** 同じoriginに他のアプリがあっても混ざらない名前にする。 */
class StudioDb extends Dexie {
  projects!: Table<ProjectRecord, string>;
  blobs!: Table<BlobRecord, string>;
  constructor() {
    super('label-print-studio');
    this.version(1).stores({ projects: 'id, updatedAt', blobs: 'hash' });
  }
}
export const db = new StudioDb();

/** 別のタブが先に保存していた */
export class ConflictError extends Error {}

export async function listProjects(): Promise<ProjectSummary[]> {
  const out: ProjectSummary[] = [];
  await db.projects.orderBy('updatedAt').reverse().each(({ project, ...r }) => out.push({ ...r, rows: project.rows.length }));
  return out;
}

/** プロジェクトと不足している資産を1つのトランザクションで保存する。 */
export async function saveProject(project: Project, blobs: ReadonlyMap<string, Uint8Array>, expected: number | null): Promise<number> {
  return db.transaction('rw', db.projects, db.blobs, async () => {
    const current = await db.projects.get(project.id);
    if ((current?.revision ?? null) !== expected) throw new ConflictError('別のタブでこのプロジェクトが変更されています。');
    const revision = (expected ?? 0) + 1;
    const hashes = [...new Set(project.assets.map((a) => a.hash))];
    const stored = new Set(await db.blobs.where('hash').anyOf(hashes).primaryKeys());
    await db.blobs.bulkPut(hashes.filter((h) => !stored.has(h) && blobs.has(h)).map((hash) => ({ hash, bytes: blobs.get(hash)! })));
    await db.projects.put({ id: project.id, name: project.name, updatedAt: project.updatedAt, revision, project });
    return revision;
  });
}

export async function openProject(id: string): Promise<{ project: Project; revision: number; blobs: Map<string, Uint8Array> }> {
  const record = await db.projects.get(id);
  if (!record) throw new Error('プロジェクトが見つかりません。別のタブで削除された可能性があります。');
  const project = parseProject(record.project);
  const list = await db.blobs.bulkGet([...new Set(project.assets.map((a) => a.hash))]);
  return { project, revision: record.revision, blobs: new Map(list.flatMap((b) => (b ? [[b.hash, b.bytes] as const] : []))) };
}

export async function duplicateProject(id: string): Promise<void> {
  const { project, blobs } = await openProject(id);
  const now = new Date().toISOString();
  await saveProject({ ...project, id: newId(), name: `${project.name} のコピー`, createdAt: now, updatedAt: now }, blobs, null);
}

/** どのプロジェクトからも使われなくなった資産も消す。 */
export async function deleteProject(id: string): Promise<void> {
  await db.transaction('rw', db.projects, db.blobs, async () => {
    await db.projects.delete(id);
    const used = new Set<string>();
    await db.projects.each((r) => { for (const a of r.project.assets) used.add(a.hash); });
    await db.blobs.filter((b) => !used.has(b.hash)).delete();
  });
}

export function describeSaveError(e: unknown): string {
  const text = `${(e as Error)?.name} ${(e as { inner?: Error })?.inner?.name ?? ''} ${(e as Error)?.message}`;
  if (/Quota/i.test(text)) return 'ブラウザの保存容量が足りません。プロジェクトファイルに書き出してから、不要なプロジェクトや画像を消してください。';
  return `ブラウザに保存できませんでした。プロジェクトファイルに書き出してください。（${(e as Error)?.message ?? '不明なエラー'}）`;
}

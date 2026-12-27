import type { Binding, Column, Project, Row } from './types';
import { newId } from './units';

/** 先行検証で決めた上限。超える入力は切り詰めずに断る。 */
export const MAX_ROWS = 10_000;
export const MAX_COLUMNS = 200;

export interface ParsedTable {
  headers: string[];
  rows: string[][];
  /** 元の見出しで重複していた列名。自動で再解決しない。 */
  duplicateHeaders: string[];
  skippedEmptyRows: number;
  warnings: string[];
}

/** 1行目を見出しとして表にする。値は文字列のまま扱い、先頭ゼロを保つ。 */
export function buildTable(cells: string[][], warnings: string[] = []): ParsedTable {
  const width = cells.reduce((max, r) => Math.max(max, r.length), 0);
  if (cells.length === 0 || width === 0) throw new Error('データがありません。');
  if (width > MAX_COLUMNS) throw new Error(`列数が上限（${MAX_COLUMNS}列）を超えています。`);
  const raw = Array.from({ length: width }, (_, i) => (cells[0]![i] ?? '').trim());
  const counts = new Map<string, number>();
  for (const n of raw) if (n) counts.set(n, (counts.get(n) ?? 0) + 1);
  const used = new Set<string>(raw.filter(Boolean));
  const seen = new Set<string>();
  const headers = raw.map((n, i) => {
    if (n && !seen.has(n)) { seen.add(n); return n; }
    const base = n || `列${i + 1}`;
    let name = base;
    for (let k = 2; used.has(name); k++) name = `${base} (${k})`;
    used.add(name);
    return name;
  });
  const body = cells.slice(1);
  const rows = body.filter((r) => r.some((v) => v.trim() !== '')).map((r) => headers.map((_, i) => r[i] ?? ''));
  if (rows.length > MAX_ROWS) throw new Error(`行数が上限（${MAX_ROWS.toLocaleString()}行）を超えています。`);
  const duplicateHeaders = [...counts].filter(([, c]) => c > 1).map(([n]) => n);
  const blank = raw.filter((n) => !n).length;
  const skippedEmptyRows = body.length - rows.length;
  return {
    headers, rows, duplicateHeaders, skippedEmptyRows,
    warnings: [
      ...warnings,
      ...(duplicateHeaders.length ? [`列名が重複しています：${duplicateHeaders.join('、')}。2つ目以降に番号を付けました。`] : []),
      ...(blank ? [`列名が空の列が${blank}列あります。仮の名前を付けました。`] : []),
      ...(skippedEmptyRows ? [`空の行を${skippedEmptyRows}行除きました。`] : []),
    ],
  };
}

export interface ReplacePlan {
  table: ParsedTable;
  columnIds: string[];
  kept: string[];
  /** 紐付けに使っているのに新しい表にない列 */
  missing: string[];
  /** 新しい表で名前が重複し、どの列か決められない列 */
  ambiguous: string[];
}

/** 差し替えの結果を適用前に示す。列の対応は一意な列名の一致だけで決める。 */
export function planReplace(project: Project, table: ParsedTable): ReplacePlan {
  const known = new Map<string, string>();
  const clash = new Set<string>();
  const add = (name: string, id: string): void => {
    if (known.has(name) && known.get(name) !== id) clash.add(name);
    else known.set(name, id);
  };
  for (const c of project.columns) add(c.name, c.id);
  const live = new Set(project.columns.map((c) => c.id));
  for (const b of project.bindings) if (!live.has(b.columnId) && !project.columns.some((c) => c.name === b.columnName)) add(b.columnName, b.columnId);

  const dup = new Set([...table.duplicateHeaders, ...clash]);
  const kept: string[] = [];
  const columnIds = table.headers.map((h) => {
    const id = known.get(h);
    if (!id || dup.has(h)) return newId();
    kept.push(h);
    return id;
  });
  const ids = new Set(columnIds);
  const lost = [...new Set(project.bindings.filter((b) => !ids.has(b.columnId)).map((b) => b.columnName))];
  return {
    table, columnIds, kept,
    missing: lost.filter((n) => !dup.has(n)),
    ambiguous: lost.filter((n) => dup.has(n)),
  };
}

export function applyReplace(project: Project, plan: ReplacePlan): Project {
  const columns = plan.table.headers.map((name, i) => ({ id: plan.columnIds[i]!, name }));
  const rows = plan.table.rows.map((r) => ({ id: newId(), values: Object.fromEntries(columns.map((c, i) => [c.id, r[i] ?? ''])) }));
  return { ...project, columns, rows };
}

export const uniqueColumnName = (columns: Column[], wanted: string, selfId?: string): string => {
  const names = new Set(columns.filter((c) => c.id !== selfId).map((c) => c.name));
  const base = wanted.trim() || '列';
  let name = base;
  for (let k = 2; names.has(name); k++) name = `${base} (${k})`;
  return name;
};

export function addColumn(p: Project, name = `列${p.columns.length + 1}`): Project {
  if (p.columns.length >= MAX_COLUMNS) throw new Error(`列数の上限（${MAX_COLUMNS}列）です。`);
  return { ...p, columns: [...p.columns, { id: newId(), name: uniqueColumnName(p.columns, name) }] };
}

export function renameColumn(p: Project, id: string, wanted: string): Project {
  const name = uniqueColumnName(p.columns, wanted, id);
  return {
    ...p,
    columns: p.columns.map((c) => (c.id === id ? { ...c, name } : c)),
    bindings: p.bindings.map((b) => (b.columnId === id ? { ...b, columnName: name } : b)),
  };
}

/** 紐付けは消さずに残し、出力時に「列がない」と知らせる。 */
export function removeColumn(p: Project, id: string): Project {
  return {
    ...p,
    columns: p.columns.filter((c) => c.id !== id),
    rows: p.rows.map((r) => ({ ...r, values: Object.fromEntries(Object.entries(r.values).filter(([k]) => k !== id)) })),
  };
}

export function addRows(p: Project, count = 1, at = p.rows.length): Project {
  if (p.rows.length + count > MAX_ROWS) throw new Error(`行数の上限（${MAX_ROWS.toLocaleString()}行）を超えます。`);
  const fresh: Row[] = Array.from({ length: count }, () => ({ id: newId(), values: {} }));
  return { ...p, rows: [...p.rows.slice(0, at), ...fresh, ...p.rows.slice(at)] };
}

export const removeRows = (p: Project, ids: ReadonlySet<string>): Project => ({ ...p, rows: p.rows.filter((r) => !ids.has(r.id)) });

/**
 * 表示中の行（rowIds の順）に貼り付ける。足りない列は増やす。
 * 足りない行は、絞り込み中でないときだけ末尾に増やす。
 */
export function pasteCells(p: Project, rowIds: string[], startRow: number, startCol: number, cells: string[][], allowNewRows: boolean): { project: Project; dropped: number } {
  const width = cells.reduce((m, r) => Math.max(m, r.length), 0);
  let project = p;
  while (project.columns.length < startCol + width) project = addColumn(project);
  const ids = [...rowIds];
  const lacking = startRow + cells.length - ids.length;
  if (lacking > 0 && allowNewRows) {
    project = addRows(project, lacking);
    ids.push(...project.rows.slice(-lacking).map((r) => r.id));
  }
  const updates = new Map(cells.slice(0, Math.max(0, ids.length - startRow)).map((r, i) => [ids[startRow + i]!, r]));
  const columns = project.columns;
  return {
    project: {
      ...project,
      rows: project.rows.map((r) => {
        const v = updates.get(r.id);
        return v ? { ...r, values: { ...r.values, ...Object.fromEntries(v.map((x, i) => [columns[startCol + i]!.id, x])) } } : r;
      }),
    },
    dropped: cells.length - updates.size,
  };
}

const collator = new Intl.Collator('ja', { numeric: true });

/** 並べ替えは表そのものに反映し、印刷順になる。空欄は常に最後。 */
export function sortRows(p: Project, columnId: string, dir: 'asc' | 'desc'): Project {
  const v = (r: Row): string => r.values[columnId] ?? '';
  const rows = [...p.rows].sort((a, b) => {
    const [x, y] = [v(a), v(b)];
    if (!x || !y) return Number(!x) - Number(!y);
    return collator.compare(x, y) * (dir === 'asc' ? 1 : -1);
  });
  return { ...p, rows };
}

export interface Filter { columnId: string | null; text: string }

/** 表示と編集だけを絞り込む。印刷件数には影響しない。 */
export function filterRows(p: Project, f: Filter): Row[] {
  const q = f.text.normalize('NFKC').toLowerCase();
  if (!q) return p.rows;
  return p.rows.filter((r) => p.columns.some((c) =>
    (!f.columnId || c.id === f.columnId) && (r.values[c.id] ?? '').normalize('NFKC').toLowerCase().includes(q)));
}

export function replaceText(p: Project, rowIds: ReadonlySet<string>, columnId: string | null, search: string, replacement: string): { project: Project; cells: number } {
  if (!search) return { project: p, cells: 0 };
  let cells = 0;
  const rows = p.rows.map((r) => {
    if (!rowIds.has(r.id)) return r;
    let values = r.values;
    for (const c of p.columns) {
      if (columnId && c.id !== columnId) continue;
      const before = r.values[c.id] ?? '';
      if (!before.includes(search)) continue;
      cells++;
      values = { ...values, [c.id]: before.split(search).join(replacement) };
    }
    return values === r.values ? r : { ...r, values };
  });
  return { project: { ...p, rows }, cells };
}

/** 1オブジェクトにつき1列。同じ列は何度でも使える。 */
export function bindObject(p: Project, objectId: string, columnId: string): Project {
  const column = p.columns.find((c) => c.id === columnId);
  const object = p.label.objects.find((o) => o.id === objectId);
  if (!column || !object || !(object.type === 'text' || object.type === 'image' || object.type === 'code')) return p;
  const binding: Binding = { objectId, columnId, columnName: column.name };
  return { ...p, bindings: [...p.bindings.filter((b) => b.objectId !== objectId), binding] };
}
export const unbindObject = (p: Project, objectId: string): Project => ({ ...p, bindings: p.bindings.filter((b) => b.objectId !== objectId) });

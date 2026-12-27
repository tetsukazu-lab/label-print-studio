import type { Project } from './types';
import { SCHEMA_VERSION } from './types';
import { MAX_COLUMNS, MAX_ROWS } from './table';
import { CODE_FORMAT_IDS } from './codeFormats';

export class ProjectFormatError extends Error {}

type Rec = Record<string, unknown>;
const HEX = /^#[0-9a-f]{6}$/i;

/** 外から来たデータを、使う前に形と参照まで確かめる。 */
export function parseProject(input: unknown): Project {
  const bad = (path: string): never => { throw new ProjectFormatError(`プロジェクトの内容が正しくありません（${path}）。`); };
  const rec = (v: unknown, p: string): Rec => (typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Rec) : bad(p));
  const arr = (v: unknown, p: string, max: number): unknown[] => (Array.isArray(v) && v.length <= max ? v : bad(p));
  const str = (v: unknown, p: string, max = 100_000): string => (typeof v === 'string' && v.length <= max ? v : bad(p));
  const num = (v: unknown, p: string, min = -10_000, max = 10_000): number => (typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max ? v : bad(p));
  const bool = (v: unknown, p: string): boolean => (typeof v === 'boolean' ? v : bad(p));
  const oneOf = (v: unknown, p: string, list: readonly string[]): void => { if (!list.includes(v as string)) bad(p); };
  const color = (v: unknown, p: string): void => { if (!HEX.test(str(v, p))) bad(p); };
  const unique = (ids: string[], p: string): Set<string> => { const s = new Set(ids); return s.size === ids.length ? s : bad(p); };
  const dash = ['solid', 'dashed', 'dotted'];

  const p = rec(input, 'project');
  const version = num(p.schemaVersion, 'schemaVersion', 0, 1e9);
  if (version > SCHEMA_VERSION) throw new ProjectFormatError('新しい版のアプリで作られたプロジェクトです。アプリを更新してから開いてください。');
  if (version < 1) bad('schemaVersion');
  str(p.id, 'id', 100); str(p.name, 'name', 500); str(p.createdAt, 'createdAt', 40); str(p.updatedAt, 'updatedAt', 40);

  const assets = arr(p.assets, 'assets', 20_000).map((v, i) => {
    const a = rec(v, `assets[${i}]`);
    oneOf(a.kind, 'asset.kind', ['image', 'font']);
    str(a.name, 'asset.name', 1000); str(a.mime, 'asset.mime', 100);
    num(a.size, 'asset.size', 0, 1e9);
    if (!/^[0-9a-f]{64}$/.test(str(a.hash, 'asset.hash'))) bad('asset.hash');
    if (a.kind === 'image') { num(a.widthPx, 'asset.widthPx', 1e-3, 1e6); num(a.heightPx, 'asset.heightPx', 1e-3, 1e6); }
    return str(a.id, 'asset.id', 100);
  });
  unique(assets, 'assets');

  const label = rec(p.label, 'label');
  num(label.widthMm, 'label.widthMm', 0.01, 2000); num(label.heightMm, 'label.heightMm', 0.01, 2000);
  const objects = arr(label.objects, 'label.objects', 2000).map((v, i) => {
    const at = `objects[${i}]`;
    const o = rec(v, at);
    str(o.name, `${at}.name`, 500);
    for (const k of ['xMm', 'yMm', 'rotation']) num(o[k], `${at}.${k}`);
    num(o.widthMm, `${at}.widthMm`, 0.001); num(o.heightMm, `${at}.heightMm`, 0.001);
    if (o.groupId !== undefined) str(o.groupId, `${at}.groupId`, 100);
    if (o.locked !== undefined) bool(o.locked, `${at}.locked`);
    switch (o.type) {
      case 'text': {
        str(o.text, `${at}.text`);
        const s = rec(o.style, `${at}.style`);
        str(s.fontId, `${at}.fontId`, 200); color(s.color, `${at}.color`);
        num(s.sizePt, `${at}.sizePt`, 0.01, 2000); num(s.minSizePt, `${at}.minSizePt`, 0.01, 2000);
        num(s.lineHeight, `${at}.lineHeight`, 0.1, 20); num(s.letterSpacingPt, `${at}.letterSpacingPt`, -100, 1000);
        oneOf(s.align, `${at}.align`, ['left', 'center', 'right']); oneOf(s.valign, `${at}.valign`, ['top', 'middle', 'bottom']);
        oneOf(s.overflow, `${at}.overflow`, ['wrap', 'shrink', 'clip', 'warn']);
        break;
      }
      case 'rect': case 'ellipse': case 'line': {
        const s = rec(o.style, `${at}.style`);
        if (s.fill !== null) color(s.fill, `${at}.fill`);
        if (s.stroke !== null) color(s.stroke, `${at}.stroke`);
        num(s.strokeWidthMm, `${at}.strokeWidthMm`, 0, 100); oneOf(s.dash, `${at}.dash`, dash);
        if (o.type === 'rect') num(o.radiusMm, `${at}.radiusMm`, 0);
        break;
      }
      case 'image': {
        if (o.assetId !== null && !assets.includes(str(o.assetId, `${at}.assetId`, 100))) bad(`${at}.assetId`);
        oneOf(o.fit, `${at}.fit`, ['contain', 'cover', 'stretch']); num(o.opacity, `${at}.opacity`, 0, 1);
        const c = rec(o.crop, `${at}.crop`);
        const [x, y] = [num(c.x, `${at}.crop`, 0, 1), num(c.y, `${at}.crop`, 0, 1)];
        if (x + num(c.w, `${at}.crop`, 1e-4, 1) > 1.0001 || y + num(c.h, `${at}.crop`, 1e-4, 1) > 1.0001) bad(`${at}.crop`);
        break;
      }
      case 'code':
        oneOf(o.format, `${at}.format`, CODE_FORMAT_IDS); str(o.value, `${at}.value`); color(o.color, `${at}.color`);
        bool(o.showText, `${at}.showText`); num(o.textSizePt, `${at}.textSizePt`, 0.01, 2000); oneOf(o.errorLevel, `${at}.errorLevel`, ['L', 'M', 'Q', 'H']);
        break;
      default: bad(`${at}.type`);
    }
    return str(o.id, `${at}.id`, 100);
  });
  const objectIds = unique(objects, 'objects');

  const columns = arr(p.columns, 'columns', MAX_COLUMNS).map((v) => {
    const c = rec(v, 'column');
    str(c.name, 'column.name');
    return str(c.id, 'column.id', 100);
  });
  const columnIds = unique(columns, 'columns');
  unique(arr(p.rows, 'rows', MAX_ROWS).map((v, i) => {
    const r = rec(v, `rows[${i}]`);
    for (const [k, x] of Object.entries(rec(r.values, `rows[${i}].values`))) {
      if (!columnIds.has(k)) bad(`rows[${i}]`);
      str(x, `rows[${i}]`);
    }
    return str(r.id, `rows[${i}].id`, 100);
  }), 'rows');
  // 列が失われた紐付けは正当な状態なので、列側の存在は求めない
  unique(arr(p.bindings, 'bindings', 2000).map((v) => {
    const b = rec(v, 'binding');
    str(b.columnId, 'binding.columnId', 100); str(b.columnName, 'binding.columnName');
    const id = str(b.objectId, 'binding.objectId', 100);
    return objectIds.has(id) ? id : bad('binding.objectId');
  }), 'bindings');

  const paper = rec(p.paper, 'paper');
  oneOf(paper.sizeName, 'paper.sizeName', ['A3', 'A4', 'A5', 'B4', 'B5', 'custom']);
  num(paper.widthMm, 'paper.widthMm', 0, 2000); num(paper.heightMm, 'paper.heightMm', 0, 2000);
  const m = rec(paper.margins, 'paper.margins');
  for (const k of ['top', 'right', 'bottom', 'left']) num(m[k], `margins.${k}`);
  num(paper.gapXMm, 'paper.gapXMm'); num(paper.gapYMm, 'paper.gapYMm');
  oneOf(paper.layoutMode, 'paper.layoutMode', ['size', 'grid']); oneOf(paper.align, 'paper.align', ['top-left', 'center']);
  num(paper.columns, 'paper.columns'); num(paper.rows, 'paper.rows');
  const marks = rec(paper.marks, 'marks');
  for (const k of ['cut', 'frame', 'crop']) {
    const x = rec(marks[k], `marks.${k}`);
    bool(x.enabled, `marks.${k}`); num(x.widthMm, `marks.${k}`, 0, 100); color(x.color, `marks.${k}`); oneOf(x.dash, `marks.${k}`, dash);
  }
  const f = marks.frame as Rec, c = marks.crop as Rec;
  num(f.radiusMm, 'frame.radiusMm', 0); num(f.insetMm, 'frame.insetMm', 0); bool(f.double, 'frame.double'); num(f.doubleGapMm, 'frame.doubleGapMm', 0);
  num(c.lengthMm, 'crop.lengthMm', 0); num(c.offsetMm, 'crop.offsetMm', 0);
  return input as Project;
}

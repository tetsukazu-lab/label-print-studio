import type { Issue, Label, LabelObject, Paper, Project } from './types';

/** 浮動小数の誤差でぎりぎり収まる列・行を落とさないための許容値（mm）。 */
const EPS = 1e-6;
export const MAX_CELLS_PER_PAGE = 5000;

export interface Layout {
  columns: number;
  rows: number;
  perPage: number;
  labelWidthMm: number;
  labelHeightMm: number;
  originXMm: number;
  originYMm: number;
  issues: Issue[];
}

const countFit = (available: number, size: number, gap: number): number =>
  Math.floor((available + gap + EPS) / (size + gap));

export function computeLayout(paper: Paper, label: Pick<Label, 'widthMm' | 'heightMm'>): Layout {
  const issues: Issue[] = [];
  const fail = (message: string): void => { issues.push({ severity: 'error', code: 'layout', message }); };
  const m = paper.margins;
  if (!(paper.widthMm > 0 && paper.heightMm > 0)) fail('用紙サイズは0より大きい値にしてください。');
  if (![m.top, m.right, m.bottom, m.left].every((v) => v >= 0)) fail('余白は0以上にしてください。');
  if (!(paper.gapXMm >= 0 && paper.gapYMm >= 0)) fail('間隔は0以上にしてください。');
  const w = paper.widthMm - m.left - m.right;
  const h = paper.heightMm - m.top - m.bottom;
  if (issues.length === 0 && !(w > 0 && h > 0)) fail('余白が大きすぎて、ラベルを置く場所がありません。');

  let { columns, rows } = paper;
  let labelWidthMm = label.widthMm;
  let labelHeightMm = label.heightMm;
  if (issues.length === 0) {
    if (paper.layoutMode === 'grid') {
      if (!Number.isInteger(columns) || !Number.isInteger(rows) || columns < 1 || rows < 1) {
        fail('列数と行数は1以上の整数にしてください。');
      } else {
        labelWidthMm = (w - (columns - 1) * paper.gapXMm) / columns;
        labelHeightMm = (h - (rows - 1) * paper.gapYMm) / rows;
        if (!(labelWidthMm > 0 && labelHeightMm > 0)) fail('列数・行数・間隔が大きすぎて、ラベルの寸法が0以下になります。');
      }
    } else if (!(label.widthMm > 0 && label.heightMm > 0)) {
      fail('ラベルサイズは0より大きい値にしてください。');
    } else {
      columns = countFit(w, label.widthMm, paper.gapXMm);
      rows = countFit(h, label.heightMm, paper.gapYMm);
      if (columns < 1 || rows < 1) fail('ラベルが用紙の印刷範囲に収まりません。');
    }
  }
  if (issues.length === 0 && columns * rows > MAX_CELLS_PER_PAGE) fail(`1ページのラベル数が上限（${MAX_CELLS_PER_PAGE}枚）を超えています。`);
  if (issues.length > 0) {
    return { columns: 0, rows: 0, perPage: 0, labelWidthMm, labelHeightMm, originXMm: m.left, originYMm: m.top, issues };
  }
  const usedW = columns * labelWidthMm + (columns - 1) * paper.gapXMm;
  const usedH = rows * labelHeightMm + (rows - 1) * paper.gapYMm;
  const centered = paper.align === 'center';
  return {
    columns, rows, perPage: columns * rows, labelWidthMm, labelHeightMm,
    originXMm: m.left + (centered ? (w - usedW) / 2 : 0),
    originYMm: m.top + (centered ? (h - usedH) / 2 : 0),
    issues,
  };
}

export const pageCount = (layout: Layout, rowCount: number): number =>
  layout.perPage > 0 ? Math.ceil(rowCount / layout.perPage) : 0;

export interface Cell { rowIndex: number; xMm: number; yMm: number }

/** 行優先。最終ページは余ったセルを返さない。 */
export function cellsForPage(layout: Layout, paper: Paper, rowCount: number, page: number): Cell[] {
  const first = page * layout.perPage;
  const count = Math.max(0, Math.min(layout.perPage, rowCount - first));
  return Array.from({ length: count }, (_, i) => ({
    rowIndex: first + i,
    xMm: layout.originXMm + (i % layout.columns) * (layout.labelWidthMm + paper.gapXMm),
    yMm: layout.originYMm + Math.floor(i / layout.columns) * (layout.labelHeightMm + paper.gapYMm),
  }));
}

export type ResizeMode = 'keep' | 'scale';

export function resizeLabel(label: Label, widthMm: number, heightMm: number, mode: ResizeMode): Label {
  if (mode === 'keep' || !(label.widthMm > 0 && label.heightMm > 0)) return { ...label, widthMm, heightMm };
  const sx = widthMm / label.widthMm;
  const sy = heightMm / label.heightMm;
  return { widthMm, heightMm, objects: label.objects.map((o) => scaleObject(o, sx, sy)) };
}

/** コードと回転した物は縦横比を保ち、中心位置だけを縦横別に動かす。 */
export function scaleObject(o: LabelObject, sx: number, sy: number): LabelObject {
  const s = Math.min(sx, sy);
  const uniform = o.type === 'code' || o.type === 'image' || o.rotation % 180 !== 0;
  const widthMm = o.widthMm * (uniform ? s : sx);
  const heightMm = o.heightMm * (uniform ? s : sy);
  const cx = (o.xMm + o.widthMm / 2) * sx;
  const cy = (o.yMm + o.heightMm / 2) * sy;
  const box = { xMm: cx - widthMm / 2, yMm: cy - heightMm / 2, widthMm, heightMm };
  switch (o.type) {
    case 'text':
      return { ...o, ...box, style: { ...o.style, sizePt: o.style.sizePt * s, minSizePt: Math.min(o.style.minSizePt, o.style.sizePt * s), letterSpacingPt: o.style.letterSpacingPt * s } };
    case 'code': return { ...o, ...box, textSizePt: o.textSizePt * s };
    case 'image': return { ...o, ...box };
    case 'rect': return { ...o, ...box, radiusMm: o.radiusMm * s, style: { ...o.style, strokeWidthMm: o.style.strokeWidthMm * s } };
    default: return { ...o, ...box, style: { ...o.style, strokeWidthMm: o.style.strokeWidthMm * s } };
  }
}

/** 用紙設定を反映する。行列数指定ではラベル寸法も追従させる。 */
export function applyPaper(project: Project, paper: Paper, mode: ResizeMode): Project {
  if (paper.layoutMode === 'grid') {
    const layout = computeLayout(paper, project.label);
    if (layout.issues.length === 0) {
      const { labelWidthMm: w, labelHeightMm: h } = layout;
      if (Math.abs(w - project.label.widthMm) > EPS || Math.abs(h - project.label.heightMm) > EPS) {
        return { ...project, paper, label: resizeLabel(project.label, w, h, mode) };
      }
    }
  }
  return { ...project, paper };
}

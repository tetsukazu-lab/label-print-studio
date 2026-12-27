import { cellsForPage, computeLayout, pageCount, type Layout } from '../domain/imposition';
import { cropSegments, cutSegments, type Segment } from '../domain/marks';
import type { Issue, LineMark } from '../domain/types';
import { buildLabelScene, type RenderContext } from './labelScene';
import { dashArray, type Prim } from './scene';

const lines = (segments: Segment[], mark: LineMark): Prim[] =>
  segments.map((s) => ({ k: 'line', ...s, stroke: { color: mark.color, width: mark.widthMm, dash: dashArray(mark.dash, mark.widthMm) } }));

/** 1ページ分。ラベルごとに切り抜き、隣のラベルへはみ出さないようにする。 */
export function buildPageScene(ctx: RenderContext, layout: Layout, page: number): { prims: Prim[]; issues: Issue[] } {
  const { project } = ctx;
  const { paper } = project;
  const cells = cellsForPage(layout, paper, project.rows.length, page);
  const issues: Issue[] = [];
  const prims = cells.map((cell): Prim => {
    const scene = buildLabelScene(ctx, project.rows[cell.rowIndex]!, cell.rowIndex);
    issues.push(...scene.issues);
    return {
      k: 'group', tx: cell.xMm, ty: cell.yMm,
      clip: { x: 0, y: 0, w: layout.labelWidthMm, h: layout.labelHeightMm },
      children: [...scene.objects.map((o) => o.node), ...scene.frame],
    };
  });
  const { cut, crop } = paper.marks;
  if (cut.enabled && cut.widthMm > 0) prims.push(...lines(cutSegments(cells, layout), cut));
  if (crop.enabled && crop.widthMm > 0) prims.push(...lines(cropSegments(cells, layout, crop.lengthMm, crop.offsetMm), crop));
  return { prims, issues };
}

export interface Preflight { layout: Layout; pages: number; labels: number; errors: Issue[]; warnings: Issue[] }

const breathe = (): Promise<void> => new Promise((r) => setTimeout(r));

/** 全行を調べる。画面を止めないよう、少しずつ進める。 */
export async function preflight(ctx: RenderContext, signal?: AbortSignal): Promise<Preflight> {
  const { project } = ctx;
  const layout = computeLayout(project.paper, project.label);
  const all: Issue[] = [...layout.issues];
  if (project.rows.length === 0) all.push({ severity: 'error', code: 'empty', message: '印刷する行がありません。「データ」で表を読み込むか、行を追加してください。' });
  if (project.label.objects.length === 0) all.push({ severity: 'warning', code: 'blank', message: 'ラベルに何も配置されていません。' });
  const { crop } = project.paper.marks;
  if (crop.enabled && layout.perPage > 0) {
    const reach = crop.offsetMm + crop.lengthMm;
    const right = project.paper.widthMm - layout.originXMm - (layout.columns * (layout.labelWidthMm + project.paper.gapXMm) - project.paper.gapXMm);
    const bottom = project.paper.heightMm - layout.originYMm - (layout.rows * (layout.labelHeightMm + project.paper.gapYMm) - project.paper.gapYMm);
    if (Math.min(layout.originXMm, layout.originYMm, right, bottom) < reach) all.push({ severity: 'warning', code: 'crop', message: 'トンボが用紙の外に出ます。余白を広げるか、トンボを短くしてください。' });
  }
  let last = performance.now();
  for (let i = 0; i < project.rows.length; i++) {
    for (const issue of buildLabelScene(ctx, project.rows[i]!, i).issues) all.push(issue);
    if (performance.now() - last > 30) {
      await breathe();
      signal?.throwIfAborted();
      last = performance.now();
    }
  }
  return {
    layout, pages: pageCount(layout, project.rows.length), labels: project.rows.length,
    errors: all.filter((i) => i.severity === 'error'), warnings: all.filter((i) => i.severity === 'warning'),
  };
}

import type { Cell, Layout } from './imposition';

export interface Segment { x1: number; y1: number; x2: number; y2: number }

const key = (v: number): number => Math.round(v * 1e4);

/** 同じ直線上で重なる・接する線分を1本にまとめる。 */
function mergeAxis(items: { at: number; from: number; to: number }[]): { at: number; from: number; to: number }[] {
  const lines = new Map<number, { at: number; from: number; to: number }[]>();
  for (const it of items) lines.set(key(it.at), [...(lines.get(key(it.at)) ?? []), it]);
  return [...lines.values()].flatMap((list) => {
    const out: { at: number; from: number; to: number }[] = [];
    for (const it of list.sort((a, b) => a.from - b.from)) {
      const last = out.at(-1);
      if (last && key(it.from) <= key(last.to)) last.to = Math.max(last.to, it.to);
      else out.push({ ...it });
    }
    return out;
  });
}

/** 裁断線。間隔0で隣り合うラベルの共有辺は1回だけ描く。 */
export function cutSegments(cells: Cell[], layout: Layout): Segment[] {
  const { labelWidthMm: w, labelHeightMm: h } = layout;
  const horizontal = mergeAxis(cells.flatMap((c) => [c.yMm, c.yMm + h].map((at) => ({ at, from: c.xMm, to: c.xMm + w }))));
  const vertical = mergeAxis(cells.flatMap((c) => [c.xMm, c.xMm + w].map((at) => ({ at, from: c.yMm, to: c.yMm + h }))));
  return [
    ...horizontal.map((l) => ({ x1: l.from, y1: l.at, x2: l.to, y2: l.at })),
    ...vertical.map((l) => ({ x1: l.at, y1: l.from, x2: l.at, y2: l.to })),
  ];
}

/** トンボ。使っているセル範囲の外側に、各裁断位置の延長を描く。 */
export function cropSegments(cells: Cell[], layout: Layout, lengthMm: number, offsetMm: number): Segment[] {
  if (cells.length === 0) return [];
  const uniq = (values: number[]): number[] => [...new Map(values.map((v) => [key(v), v])).values()].sort((a, b) => a - b);
  const xs = uniq(cells.flatMap((c) => [c.xMm, c.xMm + layout.labelWidthMm]));
  const ys = uniq(cells.flatMap((c) => [c.yMm, c.yMm + layout.labelHeightMm]));
  const [x0, x1, y0, y1] = [xs[0]!, xs.at(-1)!, ys[0]!, ys.at(-1)!];
  const near = offsetMm, far = offsetMm + lengthMm;
  return [
    ...xs.flatMap((x) => [{ x1: x, y1: y0 - far, x2: x, y2: y0 - near }, { x1: x, y1: y1 + near, x2: x, y2: y1 + far }]),
    ...ys.flatMap((y) => [{ x1: x0 - far, y1: y, x2: x0 - near, y2: y }, { x1: x1 + near, y1: y, x2: x1 + far, y2: y }]),
  ];
}

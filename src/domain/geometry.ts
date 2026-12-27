import type { LabelObject } from './types';

export interface Box { x: number; y: number; w: number; h: number }
export interface Point { x: number; y: number }
type Placed = Pick<LabelObject, 'xMm' | 'yMm' | 'widthMm' | 'heightMm' | 'rotation'>;

const rad = (deg: number): number => (deg * Math.PI) / 180;
export const rotatePoint = (p: Point, deg: number): Point => {
  const c = Math.cos(rad(deg)), s = Math.sin(rad(deg));
  return { x: p.x * c - p.y * s, y: p.x * s + p.y * c };
};
export const normalizeAngle = (deg: number): number => ((deg % 360) + 360) % 360;

/** 回転後の外接矩形 */
export function boundsOf(o: Placed): Box {
  const c = Math.abs(Math.cos(rad(o.rotation))), s = Math.abs(Math.sin(rad(o.rotation)));
  const w = o.widthMm * c + o.heightMm * s, h = o.widthMm * s + o.heightMm * c;
  return { x: o.xMm + o.widthMm / 2 - w / 2, y: o.yMm + o.heightMm / 2 - h / 2, w, h };
}

export function unionBounds(boxes: Box[]): Box | null {
  if (boxes.length === 0) return null;
  const x = Math.min(...boxes.map((b) => b.x)), y = Math.min(...boxes.map((b) => b.y));
  return { x, y, w: Math.max(...boxes.map((b) => b.x + b.w)) - x, h: Math.max(...boxes.map((b) => b.y + b.h)) - y };
}

/** 0.01mmまでのはみ出しは丸め誤差とみなす。 */
export const isOutside = (o: Placed, w: number, h: number): boolean => {
  const b = boundsOf(o), e = 0.01;
  return b.x < -e || b.y < -e || b.x + b.w > w + e || b.y + b.h > h + e;
};

/** グループは1つのまとまりとして動かす。 */
function units(objects: LabelObject[]): { ids: Set<string>; box: Box }[] {
  const map = new Map<string, LabelObject[]>();
  for (const o of objects) {
    const key = o.groupId ?? o.id;
    map.set(key, [...(map.get(key) ?? []), o]);
  }
  return [...map.values()].map((list) => ({ ids: new Set(list.map((o) => o.id)), box: unionBounds(list.map(boundsOf))! }));
}

const shift = (all: LabelObject[], moves: Map<string, Point>): LabelObject[] =>
  all.map((o) => {
    const d = moves.get(o.id);
    return d && !o.locked ? { ...o, xMm: o.xMm + d.x, yMm: o.yMm + d.y } : o;
  });

export type AlignKind = 'left' | 'center' | 'right' | 'top' | 'middle' | 'bottom';

/** 1つだけ選んだときはラベルを、複数のときは選択範囲を基準に整列する。 */
export function alignObjects(all: LabelObject[], ids: ReadonlySet<string>, kind: AlignKind, label: { w: number; h: number }): LabelObject[] {
  const list = units(all.filter((o) => ids.has(o.id)));
  const ref = list.length > 1 ? unionBounds(list.map((u) => u.box))! : { x: 0, y: 0, ...label };
  const moves = new Map<string, Point>();
  for (const { ids: members, box } of list) {
    const d = { x: 0, y: 0 };
    if (kind === 'left') d.x = ref.x - box.x;
    if (kind === 'center') d.x = ref.x + ref.w / 2 - (box.x + box.w / 2);
    if (kind === 'right') d.x = ref.x + ref.w - (box.x + box.w);
    if (kind === 'top') d.y = ref.y - box.y;
    if (kind === 'middle') d.y = ref.y + ref.h / 2 - (box.y + box.h / 2);
    if (kind === 'bottom') d.y = ref.y + ref.h - (box.y + box.h);
    for (const id of members) moves.set(id, d);
  }
  return shift(all, moves);
}

/** 両端を固定し、間のすき間を等しくする。 */
export function distributeObjects(all: LabelObject[], ids: ReadonlySet<string>, axis: 'x' | 'y'): LabelObject[] {
  const size = axis === 'x' ? 'w' : 'h';
  const list = units(all.filter((o) => ids.has(o.id))).sort((a, b) => a.box[axis] - b.box[axis]);
  if (list.length < 3) return all;
  const start = list[0]!.box[axis];
  const end = Math.max(...list.map((u) => u.box[axis] + u.box[size]));
  const gap = (end - start - list.reduce((sum, u) => sum + u.box[size], 0)) / (list.length - 1);
  const moves = new Map<string, Point>();
  let cursor = start;
  for (const { ids: members, box } of list) {
    const delta = cursor - box[axis];
    for (const id of members) moves.set(id, axis === 'x' ? { x: delta, y: 0 } : { x: 0, y: delta });
    cursor += box[size] + gap;
  }
  return shift(all, moves);
}

export interface SnapResult { dx: number; dy: number; guidesX: number[]; guidesY: number[] }

/** 移動中の枠を、他の物とラベルの端・中央、またはグリッドに吸着させる。 */
export function snapMove(box: Box, others: Box[], label: { w: number; h: number }, opts: { threshold: number; grid?: number; guides: boolean }): SnapResult {
  const snapAxis = (pos: number, size: number, targets: number[]): { d: number; guide?: number } => {
    let best: { d: number; guide?: number } | null = null;
    if (opts.guides) {
      for (const own of [pos, pos + size / 2, pos + size]) {
        for (const t of targets) {
          const d = t - own;
          if (Math.abs(d) <= opts.threshold && (!best || Math.abs(d) < Math.abs(best.d))) best = { d, guide: t };
        }
      }
    }
    if (best) return best;
    if (opts.grid) return { d: Math.round(pos / opts.grid) * opts.grid - pos };
    return { d: 0 };
  };
  const all = [...others, { x: 0, y: 0, ...label }];
  const x = snapAxis(box.x, box.w, all.flatMap((b) => [b.x, b.x + b.w / 2, b.x + b.w]));
  const y = snapAxis(box.y, box.h, all.flatMap((b) => [b.y, b.y + b.h / 2, b.y + b.h]));
  return { dx: x.d, dy: y.d, guidesX: x.guide === undefined ? [] : [x.guide], guidesY: y.guide === undefined ? [] : [y.guide] };
}

export const MIN_SIZE_MM = 0.5;

/**
 * 回転したまま大きさを変える。hx/hy は掴んだハンドルの向き（-1, 0, 1）。
 * 反対側の辺（角）の位置は動かない。
 */
export function resizeObject<T extends LabelObject>(o: T, hx: number, hy: number, delta: Point, keepRatio: boolean): T {
  const local = rotatePoint(delta, -o.rotation);
  let w = Math.max(MIN_SIZE_MM, o.widthMm + hx * local.x);
  let h = Math.max(MIN_SIZE_MM, o.heightMm + hy * local.y);
  if (keepRatio && hx !== 0 && hy !== 0) {
    const s = Math.max(w / o.widthMm, h / o.heightMm);
    w = o.widthMm * s;
    h = o.heightMm * s;
  }
  const move = rotatePoint({ x: (hx * (w - o.widthMm)) / 2, y: (hy * (h - o.heightMm)) / 2 }, o.rotation);
  const cx = o.xMm + o.widthMm / 2 + move.x, cy = o.yMm + o.heightMm / 2 + move.y;
  return { ...o, xMm: cx - w / 2, yMm: cy - h / 2, widthMm: w, heightMm: h };
}

/** 他の物と重ならない場所を左上から探す。空きがなければ中央に置く。 */
export function freeSpot(others: Box[], w: number, h: number, labelW: number, labelH: number): { xMm: number; yMm: number } {
  const pad = Math.min(2, (labelW - w) / 2, (labelH - h) / 2);
  for (let y = pad; y + h <= labelH - pad + 1e-6; y += 1) {
    for (let x = pad; x + w <= labelW - pad + 1e-6; x += 1) {
      if (others.every((b) => x >= b.x + b.w || x + w <= b.x || y >= b.y + b.h || y + h <= b.y)) return { xMm: x, yMm: y };
    }
  }
  return { xMm: (labelW - w) / 2, yMm: (labelH - h) / 2 };
}

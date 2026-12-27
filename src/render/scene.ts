/** プレビューとPDFが共通で使う描画モデル。座標はmm、yは下向き。 */
export interface Stroke { color: string; width: number; dash?: number[] }
export interface Clip { x: number; y: number; w: number; h: number }
export type Prim =
  | { k: 'rect'; x: number; y: number; w: number; h: number; r: number; fill: string | null; stroke: Stroke | null }
  | { k: 'ellipse'; cx: number; cy: number; rx: number; ry: number; fill: string | null; stroke: Stroke | null }
  | { k: 'line'; x1: number; y1: number; x2: number; y2: number; stroke: Stroke }
  /** コードの黒い部分。[x, y, w, h] */
  | { k: 'bars'; rects: [number, number, number, number][]; fill: string }
  /** xs は文字（コードポイント）ごとの左端 */
  | { k: 'text'; text: string; xs: number[]; y: number; fontId: string; sizeMm: number; letterMm: number; fill: string }
  | { k: 'image'; assetId: string; x: number; y: number; w: number; h: number }
  | GroupPrim;

export interface GroupPrim {
  k: 'group';
  children: Prim[];
  /** 平行移動。回転より外側にかかる。 */
  tx?: number;
  ty?: number;
  rotate?: { deg: number; cx: number; cy: number };
  opacity?: number;
  clip?: Clip;
}

export const dashArray = (dash: 'solid' | 'dashed' | 'dotted', width: number): number[] | undefined =>
  dash === 'solid' ? undefined : dash === 'dashed' ? [Math.max(width * 6, 1.5), Math.max(width * 4, 1)] : [width, width * 2];

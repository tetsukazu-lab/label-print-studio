/** 座標と寸法はすべてmm。角度は度（時計回り）。 */
export const SCHEMA_VERSION = 1;

export type Id = string;
export type LineDash = 'solid' | 'dashed' | 'dotted';
export type TextOverflow = 'wrap' | 'shrink' | 'clip' | 'warn';
export type HAlign = 'left' | 'center' | 'right';
export type VAlign = 'top' | 'middle' | 'bottom';
export type CodeFormat =
  | 'qrcode' | 'code128' | 'code39' | 'ean13' | 'ean8'
  | 'itf' | 'datamatrix' | 'pdf417' | 'gs1-128' | 'gs1datamatrix';

export interface ObjectBase {
  id: Id;
  name: string;
  xMm: number;
  yMm: number;
  widthMm: number;
  heightMm: number;
  rotation: number;
  groupId?: Id;
  locked?: boolean;
}

export interface TextStyle {
  fontId: string;
  sizePt: number;
  minSizePt: number;
  color: string;
  align: HAlign;
  valign: VAlign;
  lineHeight: number;
  letterSpacingPt: number;
  overflow: TextOverflow;
}

export interface TextObject extends ObjectBase { type: 'text'; text: string; style: TextStyle }

export interface ShapeStyle {
  /** null は塗り・線なし */
  fill: string | null;
  stroke: string | null;
  strokeWidthMm: number;
  dash: LineDash;
}
export interface RectObject extends ObjectBase { type: 'rect'; style: ShapeStyle; radiusMm: number }
export interface EllipseObject extends ObjectBase { type: 'ellipse'; style: ShapeStyle }
/** 線は枠の縦中央を左右に走る。傾きは rotation で表す。 */
export interface LineObject extends ObjectBase { type: 'line'; style: ShapeStyle }

export interface ImageObject extends ObjectBase {
  type: 'image';
  assetId: Id | null;
  fit: 'contain' | 'cover' | 'stretch';
  /** 元画像に対する0〜1の切抜き範囲 */
  crop: { x: number; y: number; w: number; h: number };
  opacity: number;
}

export interface CodeObject extends ObjectBase {
  type: 'code';
  format: CodeFormat;
  value: string;
  color: string;
  showText: boolean;
  textSizePt: number;
  errorLevel: 'L' | 'M' | 'Q' | 'H';
}

export type LabelObject = TextObject | RectObject | EllipseObject | LineObject | ImageObject | CodeObject;
export type BindableObject = TextObject | ImageObject | CodeObject;

export interface Label { widthMm: number; heightMm: number; objects: LabelObject[] }
export interface Column { id: Id; name: string }
export interface Row { id: Id; values: Record<Id, string> }
/** columnName は列が失われたあとの表示と、列名による再解決に使う。 */
export interface Binding { objectId: Id; columnId: Id; columnName: string }

export type PaperSizeName = 'A3' | 'A4' | 'A5' | 'B4' | 'B5' | 'custom';
export interface LineMark { enabled: boolean; widthMm: number; color: string; dash: LineDash }
export interface Marks {
  cut: LineMark;
  frame: LineMark & { radiusMm: number; insetMm: number; double: boolean; doubleGapMm: number };
  crop: LineMark & { lengthMm: number; offsetMm: number };
}
export interface Paper {
  sizeName: PaperSizeName;
  /** 向きを反映したあとの実寸 */
  widthMm: number;
  heightMm: number;
  margins: { top: number; right: number; bottom: number; left: number };
  gapXMm: number;
  gapYMm: number;
  layoutMode: 'size' | 'grid';
  columns: number;
  rows: number;
  align: 'top-left' | 'center';
  marks: Marks;
}

export type AssetKind = 'image' | 'font';
export interface Asset {
  id: Id;
  kind: AssetKind;
  name: string;
  mime: string;
  hash: string;
  size: number;
  /** 画像の画素数（SVGは内部単位） */
  widthPx?: number;
  heightPx?: number;
  /** フォントをプロジェクトファイルに同梱してよいと利用者が確認したか */
  redistributable?: boolean;
}

export interface Project {
  id: Id;
  name: string;
  schemaVersion: number;
  createdAt: string;
  updatedAt: string;
  label: Label;
  columns: Column[];
  rows: Row[];
  bindings: Binding[];
  paper: Paper;
  assets: Asset[];
}

export interface Issue {
  severity: 'error' | 'warning';
  code: string;
  message: string;
  objectId?: Id;
  /** 0始まりの行位置 */
  rowIndex?: number;
}

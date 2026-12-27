import { isOutside } from '../domain/geometry';
import type { Asset, BindableObject, ImageObject, Issue, LabelObject, LineMark, Project, Row, ShapeStyle } from '../domain/types';
import { DEFAULT_FONT_ID } from '../domain/project';
import { CodeError, layoutCode } from './codes';
import type { FontMetrics } from './fontMetrics';
import { dashArray, type GroupPrim, type Prim, type Stroke } from './scene';
import { layoutText } from './textLayout';

export interface RenderContext {
  project: Project;
  fonts: ReadonlyMap<string, FontMetrics>;
  /** 本体（バイト列）が手元にある資産のハッシュ。省略時は確認しない。 */
  availableHashes?: { has(hash: string): boolean };
}

export interface RenderedObject { objectId: string; node: GroupPrim }
export interface LabelScene { objects: RenderedObject[]; frame: Prim[]; issues: Issue[] }

export const isBindable = (o: LabelObject): o is BindableObject => o.type === 'text' || o.type === 'image' || o.type === 'code';

const strokeOf = (s: ShapeStyle | LineMark): Stroke | null => {
  const color = 'stroke' in s ? s.stroke : s.color;
  const width = 'stroke' in s ? s.strokeWidthMm : s.widthMm;
  return color && width > 0 ? { color, width, dash: dashArray(s.dash, width) } : null;
};

const baseName = (s: string): string => s.trim().split(/[\\/]/).at(-1)!.normalize('NFC').toLowerCase();

/** 差し込む画像はファイル名で探す。大文字小文字とフォルダー部分は区別しない。 */
export function findImage(assets: Asset[], name: string): Asset[] {
  const key = baseName(name);
  return assets.filter((a) => a.kind === 'image' && baseName(a.name) === key);
}

function imagePrims(o: ImageObject, a: Asset): { prims: Prim[]; dpi: number } {
  const iw = a.widthPx ?? 1, ih = a.heightPx ?? 1;
  const cw = iw * o.crop.w, ch = ih * o.crop.h;
  let sx = o.widthMm / cw, sy = o.heightMm / ch;
  if (o.fit !== 'stretch') sx = sy = o.fit === 'contain' ? Math.min(sx, sy) : Math.max(sx, sy);
  const x = o.xMm + (o.widthMm - cw * sx) / 2, y = o.yMm + (o.heightMm - ch * sy) / 2;
  const x0 = Math.max(x, o.xMm), y0 = Math.max(y, o.yMm);
  const clip = { x: x0, y: y0, w: Math.min(x + cw * sx, o.xMm + o.widthMm) - x0, h: Math.min(y + ch * sy, o.yMm + o.heightMm) - y0 };
  return {
    prims: [{ k: 'group', clip, children: [{ k: 'image', assetId: a.id, x: x - iw * o.crop.x * sx, y: y - ih * o.crop.y * sy, w: iw * sx, h: ih * sy }] }],
    dpi: a.mime === 'image/svg+xml' ? Infinity : 25.4 / Math.max(sx, sy),
  };
}

/** 1行分のラベルを描画モデルにする。row が null のときは固定値で描く。 */
export function buildLabelScene(ctx: RenderContext, row: Row | null, rowIndex?: number): LabelScene {
  const { project, fonts } = ctx;
  const issues: Issue[] = [];
  const bindings = new Map(project.bindings.map((b) => [b.objectId, b]));
  const columns = new Set(project.columns.map((c) => c.id));

  const objects = project.label.objects.map((o): RenderedObject => {
    const add = (severity: Issue['severity'], code: string, message: string): void => {
      issues.push({ severity, code, message: `「${o.name}」${message}`, objectId: o.id, rowIndex });
    };
    const binding = isBindable(o) ? bindings.get(o.id) : undefined;
    const broken = binding && !columns.has(binding.columnId);
    if (broken) add('error', 'binding', `紐付け先の列「${binding.columnName}」が表にありません。`);
    const bound = binding && !broken && row ? (row.values[binding.columnId] ?? '') : null;
    const box = { x: o.xMm, y: o.yMm, w: o.widthMm, h: o.heightMm };
    let children: Prim[] = [];
    let clip: GroupPrim['clip'];
    let opacity: number | undefined;
    switch (o.type) {
      case 'text': {
        const font = fonts.get(o.style.fontId);
        if (!font) { add('error', 'font', '使っているフォントがありません。'); break; }
        const t = layoutText(bound ?? o.text, o.style, box, font);
        children = t.prims;
        clip = t.clip;
        if (t.missing.length) add('error', 'glyph', `フォントにない文字があります：${t.missing.slice(0, 5).map((c) => (/\p{C}/u.test(c) ? `U+${c.codePointAt(0)!.toString(16).toUpperCase().padStart(4, '0')}` : c)).join(' ')}`);
        if (t.overflow) {
          add('warning', 'overflow', o.style.overflow === 'clip' ? '文字が枠に入りきらず、設定に従って切り詰めました。'
            : o.style.overflow === 'shrink' ? `最小サイズ（${t.sizePt}pt）まで縮めても文字が枠に入りません。` : '文字が枠からあふれています。');
        }
        break;
      }
      case 'code': {
        try {
          const c = layoutCode(o, bound ?? o.value, box, fonts.get(DEFAULT_FONT_ID), DEFAULT_FONT_ID);
          children = c.prims;
          for (const w of c.warnings) add('warning', 'code', w);
          if (c.missingFont) add('error', 'font', 'コードの文字に使うフォントがありません。');
        } catch (e) {
          if (!(e instanceof CodeError)) throw e;
          add('error', 'code', `コードを作れません：${e.message}`);
        }
        break;
      }
      case 'image': {
        opacity = o.opacity;
        let asset: Asset | undefined;
        if (bound !== null) {
          const found = bound.trim() ? findImage(project.assets, bound) : [];
          if (!bound.trim()) add('error', 'image', '画像のファイル名が空です。');
          else if (found.length === 0) add('error', 'image', `画像「${bound}」が取り込まれていません。`);
          else if (found.length > 1) add('error', 'image', `画像「${bound}」と同じ名前のファイルが${found.length}件あります。`);
          else asset = found[0];
        } else {
          asset = project.assets.find((a) => a.id === o.assetId);
          if (!asset && !binding) add('error', 'image', '画像が選ばれていません。');
        }
        if (asset && ctx.availableHashes && !ctx.availableHashes.has(asset.hash)) {
          add('error', 'image', `画像「${asset.name}」の本体が見つかりません。取り込み直してください。`);
          asset = undefined;
        }
        if (asset) {
          const r = imagePrims(o, asset);
          children = r.prims;
          if (r.dpi < 150) add('warning', 'resolution', `画像の解像度が低めです（約${Math.round(r.dpi)}dpi）。`);
        }
        break;
      }
      case 'rect': children = [{ k: 'rect', ...box, r: Math.min(o.radiusMm, o.widthMm / 2, o.heightMm / 2), fill: o.style.fill, stroke: strokeOf(o.style) }]; break;
      case 'ellipse': children = [{ k: 'ellipse', cx: box.x + box.w / 2, cy: box.y + box.h / 2, rx: box.w / 2, ry: box.h / 2, fill: o.style.fill, stroke: strokeOf(o.style) }]; break;
      case 'line': {
        const stroke = strokeOf(o.style);
        const y = box.y + box.h / 2;
        if (stroke) children = [{ k: 'line', x1: box.x, y1: y, x2: box.x + box.w, y2: y, stroke }];
        break;
      }
    }
    if (isOutside(o, project.label.widthMm, project.label.heightMm)) add('warning', 'outside', 'ラベルの外にはみ出しています。');
    return {
      objectId: o.id,
      node: {
        k: 'group', children, clip, opacity,
        ...(o.rotation ? { rotate: { deg: o.rotation, cx: box.x + box.w / 2, cy: box.y + box.h / 2 } } : {}),
      },
    };
  });
  return { objects, frame: framePrims(project), issues };
}

function framePrims(project: Project): Prim[] {
  const f = project.paper.marks.frame;
  const stroke = strokeOf(f);
  if (!f.enabled || !stroke) return [];
  const ring = (inset: number): Prim[] => {
    const w = project.label.widthMm - inset * 2, h = project.label.heightMm - inset * 2;
    if (w <= 0 || h <= 0) return [];
    const r = Math.max(0, f.radiusMm - (inset - f.insetMm));
    return [{ k: 'rect', x: inset, y: inset, w, h, r: Math.min(r, w / 2, h / 2), fill: null, stroke }];
  };
  return [...ring(f.insetMm), ...(f.double ? ring(f.insetMm + f.doubleGapMm + f.widthMm) : [])];
}

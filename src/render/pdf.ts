import { PDFDocument, PDFName, type PDFFont, type PDFImage, type PDFPage, type PDFRef } from 'pdf-lib';
import fontkit from '@pdf-lib/fontkit';
import { computeLayout, pageCount } from '../domain/imposition';
import type { Asset } from '../domain/types';
import { mmToPt } from '../domain/units';
import type { LoadedFont } from './fontMetrics';
import type { RenderContext } from './labelScene';
import { buildPageScene } from './pageScene';
import type { Prim, Stroke } from './scene';
import { subsetTtf } from './ttfSubset';

export interface PdfInput {
  ctx: RenderContext;
  fonts: ReadonlyMap<string, LoadedFont>;
  /** PNGまたはJPEGにして返す。SVGは呼び出し側で画素にする。 */
  loadImage(asset: Asset): Promise<{ bytes: Uint8Array; mime: string }>;
  onProgress?(done: number, total: number): void;
  signal?: AbortSignal;
}

export class OutputError extends Error {}

const num = (v: number): string => String(Number(v.toFixed(5)));
const color = (hex: string, op: string): string =>
  `${[1, 3, 5].map((i) => num(parseInt(hex.slice(i, i + 2), 16) / 255)).join(' ')} ${op}`;
const KAPPA = 0.5522847498;

function roundedPath(x: number, y: number, w: number, h: number, rx: number, ry: number): string {
  const kx = rx * KAPPA, ky = ry * KAPPA, r = x + w, b = y + h;
  const n = (...v: number[]): string => v.map(num).join(' ');
  return [
    `${n(x + rx, y)} m`, `${n(r - rx, y)} l`, `${n(r - rx + kx, y, r, y + ry - ky, r, y + ry)} c`,
    `${n(r, b - ry)} l`, `${n(r, b - ry + ky, r - rx + kx, b, r - rx, b)} c`,
    `${n(x + rx, b)} l`, `${n(x + rx - kx, b, x, b - ry + ky, x, b - ry)} c`,
    `${n(x, y + ry)} l`, `${n(x, y + ry - ky, x + rx - kx, y, x + rx, y)} c`, 'h',
  ].join('\n');
}

const setStroke = (s: Stroke): string => `${num(s.width)} w ${color(s.color, 'RG')} [${(s.dash ?? []).map(num).join(' ')}] 0 d`;

/** フォントと画像を集めて1回ずつ埋め込み、ページごとに参照する。 */
class Resources {
  private readonly names = new Map<string, string>();
  private readonly perPage = new Set<string>();
  private page!: PDFPage;
  readonly outlineGlyphs = new Map<string, PDFRef>();

  constructor(readonly doc: PDFDocument, readonly embeddedFonts: Map<string, PDFFont>, readonly images: Map<string, PDFImage>, readonly fonts: ReadonlyMap<string, LoadedFont>) {}

  startPage(page: PDFPage): void { this.page = page; this.perPage.clear(); }

  use(kind: 'Font' | 'XObject' | 'ExtGState', id: string, ref: () => PDFRef): string {
    const key = `${kind}:${id}`;
    let name = this.names.get(key);
    if (!name) { name = `${kind[0]}${this.names.size}`; this.names.set(key, name); }
    if (!this.perPage.has(key)) {
      this.perPage.add(key);
      const tag = PDFName.of(name);
      if (kind === 'Font') this.page.node.setFontDictionary(tag, ref());
      else if (kind === 'XObject') this.page.node.setXObject(tag, ref());
      else this.page.node.setExtGState(tag, ref());
    }
    return name;
  }
}

function drawText(p: Extract<Prim, { k: 'text' }>, res: Resources, out: string[]): void {
  const font = res.fonts.get(p.fontId)!;
  const chars = [...p.text];
  const embedded = res.embeddedFonts.get(p.fontId);
  if (embedded) {
    const name = res.use('Font', p.fontId, () => embedded.ref);
    const hex = chars.map((c) => font.glyphId(c.codePointAt(0)!).toString(16).padStart(4, '0')).join('');
    out.push(`BT ${color(p.fill, 'rg')} /${name} ${num(p.sizeMm)} Tf ${num(p.letterMm)} Tc 1 0 0 -1 ${num(p.xs[0]!)} ${num(p.y)} Tm <${hex}> Tj ET`);
    return;
  }
  const s = p.sizeMm / font.unitsPerEm;
  out.push(`q ${color(p.fill, 'rg')}`);
  chars.forEach((c, i) => {
    const cp = c.codePointAt(0)!;
    const id = `${p.fontId}/${font.glyphId(cp)}`;
    let ref = res.outlineGlyphs.get(id);
    if (!ref) {
      ref = outlineForm(res.doc, font, cp);
      res.outlineGlyphs.set(id, ref);
    }
    const name = res.use('XObject', id, () => ref);
    out.push(`q ${num9(s)} 0 0 ${num9(-s)} ${num(p.xs[i]!)} ${num(p.y)} cm /${name} Do Q`);
  });
  out.push('Q');
}
const num9 = (v: number): string => v.toFixed(9);

function outlineForm(doc: PDFDocument, font: LoadedFont, cp: number): PDFRef {
  const path: string[] = [];
  let x = 0, y = 0;
  for (const { command, args: a } of font.outline(cp)) {
    if (command === 'moveTo') path.push(`${num(a[0]!)} ${num(a[1]!)} m`);
    else if (command === 'lineTo') path.push(`${num(a[0]!)} ${num(a[1]!)} l`);
    else if (command === 'bezierCurveTo') path.push(`${a.map(num).join(' ')} c`);
    else if (command === 'quadraticCurveTo') {
      const [qx, qy, ex, ey] = a as [number, number, number, number];
      path.push(`${[x + (2 / 3) * (qx - x), y + (2 / 3) * (qy - y), ex + (2 / 3) * (qx - ex), ey + (2 / 3) * (qy - ey), ex, ey].map(num).join(' ')} c`);
    } else if (command === 'closePath') path.push('h');
    if (a.length >= 2) { x = a.at(-2)!; y = a.at(-1)!; }
  }
  path.push('f');
  const u = font.unitsPerEm * 4;
  return doc.context.register(doc.context.flateStream(path.join('\n'), { Type: 'XObject', Subtype: 'Form', BBox: [-u, -u, u, u] }));
}

function draw(p: Prim, res: Resources, out: string[]): void {
  switch (p.k) {
    case 'group': {
      if (p.children.length === 0) return;
      out.push('q');
      if (p.tx || p.ty) out.push(`1 0 0 1 ${num(p.tx ?? 0)} ${num(p.ty ?? 0)} cm`);
      if (p.rotate) {
        const a = (p.rotate.deg * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a), { cx, cy } = p.rotate;
        out.push(`${num9(c)} ${num9(s)} ${num9(-s)} ${num9(c)} ${num(cx - c * cx + s * cy)} ${num(cy - s * cx - c * cy)} cm`);
      }
      if (p.clip) out.push(`${num(p.clip.x)} ${num(p.clip.y)} ${num(Math.max(0, p.clip.w))} ${num(Math.max(0, p.clip.h))} re W n`);
      if (p.opacity !== undefined && p.opacity < 1) {
        const v = p.opacity;
        out.push(`/${res.use('ExtGState', `a${v}`, () => res.doc.context.register(res.doc.context.obj({ Type: 'ExtGState', ca: v, CA: v })))} gs`);
      }
      for (const c of p.children) draw(c, res, out);
      out.push('Q');
      return;
    }
    case 'rect': case 'ellipse': {
      if (!p.fill && !p.stroke) return;
      const path = p.k === 'ellipse' ? roundedPath(p.cx - p.rx, p.cy - p.ry, p.rx * 2, p.ry * 2, p.rx, p.ry)
        : p.r > 0 ? roundedPath(p.x, p.y, p.w, p.h, p.r, p.r) : `${num(p.x)} ${num(p.y)} ${num(p.w)} ${num(p.h)} re`;
      out.push('q', ...(p.fill ? [color(p.fill, 'rg')] : []), ...(p.stroke ? [setStroke(p.stroke)] : []), path, p.fill && p.stroke ? 'B' : p.fill ? 'f' : 'S', 'Q');
      return;
    }
    case 'line':
      out.push('q', setStroke(p.stroke), `${num(p.x1)} ${num(p.y1)} m ${num(p.x2)} ${num(p.y2)} l S`, 'Q');
      return;
    case 'bars':
      out.push(color(p.fill, 'rg'), ...p.rects.map((r) => `${r.map(num).join(' ')} re`), 'f');
      return;
    case 'text': drawText(p, res, out); return;
    case 'image': {
      const image = res.images.get(p.assetId)!;
      out.push(`q ${num(p.w)} 0 0 ${num(-p.h)} ${num(p.x)} ${num(p.y + p.h)} cm /${res.use('XObject', p.assetId, () => image.ref)} Do Q`);
    }
  }
}

function collect(prims: Prim[], text: Map<string, Set<number>>, images: Set<string>): void {
  for (const p of prims) {
    if (p.k === 'group') collect(p.children, text, images);
    else if (p.k === 'image') images.add(p.assetId);
    else if (p.k === 'text') {
      let set = text.get(p.fontId);
      if (!set) text.set(p.fontId, (set = new Set()));
      for (const c of p.text) set.add(c.codePointAt(0)!);
    }
  }
}

/** 1つでもエラーがあれば出力しない。 */
export async function renderPdf(input: PdfInput): Promise<Uint8Array> {
  const { ctx, fonts, signal } = input;
  const { project } = ctx;
  const layout = computeLayout(project.paper, project.label);
  const total = pageCount(layout, project.rows.length);
  if (layout.issues.length) throw new OutputError(layout.issues[0]!.message);
  if (total === 0) throw new OutputError('印刷する行がありません。');

  const used = new Map<string, Set<number>>();
  const imageIds = new Set<string>();
  const breathe = async (): Promise<void> => { await new Promise((r) => setTimeout(r)); signal?.throwIfAborted(); };
  // 1周目で使う文字と画像を集め、2周目で描く。全ページの描画モデルを同時に持たない。
  for (let i = 0; i < total; i++) {
    const scene = buildPageScene(ctx, layout, i);
    const error = scene.issues.find((x) => x.severity === 'error');
    if (error) throw new OutputError(`${error.rowIndex === undefined ? '' : `${error.rowIndex + 1}行目：`}${error.message}`);
    collect(scene.prims, used, imageIds);
    input.onProgress?.(i + 1, total * 2);
    await breathe();
  }

  const doc = await PDFDocument.create();
  doc.registerFontkit(fontkit);
  doc.setTitle(project.name);
  doc.setCreator('ラベル印刷スタジオ');
  doc.setProducer('ラベル印刷スタジオ');
  const embedded = new Map<string, PDFFont>();
  for (const [id, codePoints] of used) {
    const font = fonts.get(id);
    if (!font) throw new OutputError('フォントが読み込まれていません。');
    if (font.trueType) embedded.set(id, await doc.embedFont(subsetTtf(font.bytes, codePoints, font.glyphId), { subset: false }));
  }
  const images = new Map<string, PDFImage>();
  for (const id of imageIds) {
    const asset = project.assets.find((a) => a.id === id)!;
    try {
      const { bytes, mime } = await input.loadImage(asset);
      images.set(id, mime === 'image/jpeg' ? await doc.embedJpg(bytes) : await doc.embedPng(bytes));
    } catch (e) {
      throw new OutputError(`画像「${asset.name}」をPDFに入れられませんでした。`, { cause: e });
    }
    await breathe();
  }

  const res = new Resources(doc, embedded, images, fonts);
  const w = mmToPt(project.paper.widthMm), h = mmToPt(project.paper.heightMm), k = mmToPt(1);
  for (let i = 0; i < total; i++) {
    const page = doc.addPage([w, h]);
    res.startPage(page);
    const out = [`${num9(k)} 0 0 ${num9(-k)} 0 ${num9(h)} cm`];
    for (const p of buildPageScene(ctx, layout, i).prims) draw(p, res, out);
    page.node.set(PDFName.of('Contents'), doc.context.register(doc.context.flateStream(out.join('\n'))));
    input.onProgress?.(total + i + 1, total * 2);
    await breathe();
  }
  // 印刷ダイアログの既定を「実際のサイズ」にする（対応するビューアのみ）
  doc.catalog.set(PDFName.of('ViewerPreferences'), doc.context.obj({ PrintScaling: 'None' }));
  return doc.save();
}

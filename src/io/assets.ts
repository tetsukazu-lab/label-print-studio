import type { Asset } from '../domain/types';
import { newId } from '../domain/units';
import { loadFont } from '../render/fontMetrics';
import { sanitizeSvg } from './svgSafety';

export const MAX_IMAGE_BYTES = 30 * 1024 * 1024;
export const MAX_IMAGE_PIXELS = 60_000_000;
export const MAX_FONT_BYTES = 40 * 1024 * 1024;

export async function sha256(bytes: Uint8Array): Promise<string> {
  const d = await crypto.subtle.digest('SHA-256', bytes as Uint8Array<ArrayBuffer>);
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export type ImageMime = 'image/png' | 'image/jpeg' | 'image/webp' | 'image/svg+xml';
/** 拡張子ではなく中身で見分ける。 */
export function sniffImage(b: Uint8Array): ImageMime | null {
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return 'image/png';
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  const ascii = (from: number, to: number): string => String.fromCharCode(...b.subarray(from, to));
  if (ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP') return 'image/webp';
  if (/<svg[\s>]/i.test(new TextDecoder().decode(b.subarray(0, 4096)))) return 'image/svg+xml';
  return null;
}

/** JPEGのExif方向。1なら回転なし。 */
export function jpegOrientation(b: Uint8Array): number {
  const d = new DataView(b.buffer, b.byteOffset, b.byteLength);
  let p = 2;
  while (p + 4 < b.length && b[p] === 0xff) {
    const marker = b[p + 1]!, len = d.getUint16(p + 2);
    if (marker === 0xda) break;
    if (marker === 0xe1 && p + 18 < b.length && d.getUint32(p + 4) === 0x45786966) {
      const t = p + 10, le = d.getUint16(t) === 0x4949;
      const ifd = t + d.getUint32(t + 4, le);
      if (ifd + 2 > b.length) return 1;
      const n = d.getUint16(ifd, le);
      for (let i = 0; i < n && ifd + 14 + i * 12 <= b.length; i++) {
        if (d.getUint16(ifd + 2 + i * 12, le) === 0x0112) return d.getUint16(ifd + 10 + i * 12, le);
      }
      return 1;
    }
    p += 2 + len;
  }
  return 1;
}

async function toBlob(canvas: OffscreenCanvas, type: string): Promise<Uint8Array> {
  return new Uint8Array(await (await canvas.convertToBlob({ type, quality: 0.95 })).arrayBuffer());
}

export interface Imported { asset: Asset; bytes: Uint8Array }

export async function importImage(name: string, source: Uint8Array): Promise<Imported> {
  if (source.length > MAX_IMAGE_BYTES) throw new Error(`${name}：サイズが上限（30MB）を超えています。`);
  const kind = sniffImage(source);
  if (!kind) throw new Error(`${name}：PNG・JPEG・WebP・SVGのどれでもありません。`);
  let bytes = source;
  let mime: string = kind;
  let widthPx: number, heightPx: number;
  if (kind === 'image/svg+xml') {
    try {
      const r = sanitizeSvg(new TextDecoder().decode(source));
      bytes = new TextEncoder().encode(r.svg);
      [widthPx, heightPx] = [r.width, r.height];
    } catch (e) { throw new Error(`${name}：${(e as Error).message}`, { cause: e }); }
  } else {
    let bitmap: ImageBitmap;
    try { bitmap = await createImageBitmap(new Blob([source as Uint8Array<ArrayBuffer>], { type: kind })); } catch (e) { throw new Error(`${name}：画像が壊れています。`, { cause: e }); }
    try {
      [widthPx, heightPx] = [bitmap.width, bitmap.height];
      if (widthPx * heightPx > MAX_IMAGE_PIXELS) throw new Error(`${name}：画素数が上限（6,000万画素）を超えています。`);
      // PDFに入れられないWebPと、向きの情報を持つJPEGは描き直す
      if (kind === 'image/webp' || (kind === 'image/jpeg' && jpegOrientation(source) !== 1)) {
        const canvas = new OffscreenCanvas(widthPx, heightPx);
        canvas.getContext('2d')!.drawImage(bitmap, 0, 0);
        mime = kind === 'image/webp' ? 'image/png' : 'image/jpeg';
        bytes = await toBlob(canvas, mime);
      }
    } finally { bitmap.close(); }
  }
  return { bytes, asset: { id: newId(), kind: 'image', name: name.normalize('NFC'), mime, hash: await sha256(bytes), size: bytes.length, widthPx, heightPx } };
}

export async function importFont(name: string, bytes: Uint8Array, redistributable: boolean): Promise<Imported> {
  if (bytes.length > MAX_FONT_BYTES) throw new Error(`${name}：サイズが上限（40MB）を超えています。`);
  loadFont(bytes);
  return { bytes, asset: { id: newId(), kind: 'font', name: name.normalize('NFC'), mime: 'font/sfnt', hash: await sha256(bytes), size: bytes.length, redistributable } };
}

const SVG_RASTER_PX = 2400;
/** SVGは長辺2400px（約20cmで300dpi相当）のPNGにしてPDFへ入れる。 */
export async function assetForPdf(asset: Asset, bytes: Uint8Array): Promise<{ bytes: Uint8Array; mime: string }> {
  if (asset.mime !== 'image/svg+xml') return { bytes, mime: asset.mime };
  const url = URL.createObjectURL(new Blob([bytes as Uint8Array<ArrayBuffer>], { type: asset.mime }));
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const s = SVG_RASTER_PX / Math.max(asset.widthPx!, asset.heightPx!);
    const canvas = new OffscreenCanvas(Math.max(1, Math.round(asset.widthPx! * s)), Math.max(1, Math.round(asset.heightPx! * s)));
    canvas.getContext('2d')!.drawImage(img, 0, 0, canvas.width, canvas.height);
    return { bytes: await toBlob(canvas, 'image/png'), mime: 'image/png' };
  } finally { URL.revokeObjectURL(url); }
}

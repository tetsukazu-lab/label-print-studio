import bwipjs from 'bwip-js/generic';
import type { CodeFormat, CodeObject } from '../domain/types';
import { ptToMm } from '../domain/units';
import { layoutText } from './textLayout';
import type { FontMetrics } from './fontMetrics';
import type { Clip, Prim } from './scene';

export const CODE_FORMATS: Record<CodeFormat, { label: string; hint: string; sample: string; quiet: [number, number]; minModuleMm: number; matrix: boolean }> = {
  qrcode: { label: 'QRコード', hint: '文字・URL（日本語可）', sample: 'https://example.com/', quiet: [4, 4], minModuleMm: 0.25, matrix: true },
  code128: { label: 'Code 128', hint: '半角英数字・記号', sample: 'ABC-12345', quiet: [10, 10], minModuleMm: 0.19, matrix: false },
  code39: { label: 'Code 39', hint: '数字・英大文字・空白・ - . $ / + %', sample: 'ABC-123', quiet: [10, 10], minModuleMm: 0.19, matrix: false },
  ean13: { label: 'JAN-13', hint: '数字12桁（チェック桁を自動計算）または13桁', sample: '4901234567894', quiet: [11, 7], minModuleMm: 0.264, matrix: false },
  ean8: { label: 'JAN-8', hint: '数字7桁（チェック桁を自動計算）または8桁', sample: '49123456', quiet: [7, 7], minModuleMm: 0.264, matrix: false },
  itf: { label: 'ITF', hint: '偶数桁の数字', sample: '14901234567891', quiet: [10, 10], minModuleMm: 0.25, matrix: false },
  datamatrix: { label: 'Data Matrix', hint: '文字（日本語可）', sample: 'ABC-12345', quiet: [2, 2], minModuleMm: 0.25, matrix: true },
  pdf417: { label: 'PDF417', hint: '文字（日本語可）', sample: 'ABC-12345', quiet: [2, 2], minModuleMm: 0.19, matrix: true },
  'gs1-128': { label: 'GS1-128', hint: 'AIを括弧で囲む 例 (01)04901234567894(10)ABC', sample: '(01)04901234567894(10)ABC', quiet: [10, 10], minModuleMm: 0.25, matrix: false },
  gs1datamatrix: { label: 'GS1 DataMatrix', hint: 'AIを括弧で囲む 例 (01)04901234567894(17)271231', sample: '(01)04901234567894(17)271231', quiet: [2, 2], minModuleMm: 0.25, matrix: true },
};

export class CodeError extends Error {}

/** GTINなどで使うモジュラス10ウェイト3 */
export function checkDigit(digits: string): number {
  const sum = [...digits].reverse().reduce((s, d, i) => s + Number(d) * (i % 2 === 0 ? 3 : 1), 0);
  return (10 - (sum % 10)) % 10;
}

function normalizeValue(format: CodeFormat, value: string): string {
  if (value === '') throw new CodeError('値が空です。');
  switch (format) {
    case 'ean13': case 'ean8': {
      const full = format === 'ean13' ? 13 : 8;
      if (!/^\d+$/.test(value) || (value.length !== full && value.length !== full - 1)) throw new CodeError(`数字${full - 1}桁または${full}桁にしてください。`);
      const body = value.slice(0, full - 1);
      const digit = checkDigit(body);
      if (value.length === full && Number(value.at(-1)) !== digit) throw new CodeError(`チェック桁が違います（正しくは${digit}）。`);
      return body + digit;
    }
    case 'itf':
      if (!/^\d+$/.test(value)) throw new CodeError('数字だけにしてください。');
      if (value.length % 2) throw new CodeError('偶数桁にしてください。');
      return value;
    case 'code39':
      if (!/^[0-9A-Z \-.$/+%]+$/.test(value)) throw new CodeError('数字・英大文字・空白・ - . $ / + % だけが使えます。');
      return value;
    case 'code128':
      // eslint-disable-next-line no-control-regex
      if (!/^[\x00-\x7f]+$/.test(value)) throw new CodeError('半角英数字と半角記号だけが使えます。');
      return value;
    case 'gs1-128': case 'gs1datamatrix':
      if (!/^(\(\d{2,4}\)[^()]+)+$/.test(value)) throw new CodeError('(01)04901234567894 のように、AIを括弧で囲んで入力してください。');
      return value;
    default: return value;
  }
}

export interface CodeModules {
  /** 黒い部分。モジュール単位 */
  rects: [number, number, number, number][];
  width: number;
  /** 1次元コードでは1（高さは枠に合わせて伸ばす） */
  height: number;
  matrix: boolean;
  text: string;
}

const BCID: Record<CodeFormat, string> = {
  qrcode: 'qrcode', code128: 'code128', code39: 'code39', ean13: 'ean13', ean8: 'ean8', itf: 'interleaved2of5',
  datamatrix: 'datamatrix', pdf417: 'pdf417', 'gs1-128': 'gs1-128', gs1datamatrix: 'gs1datamatrix',
};

function describe(error: unknown): string {
  const text = String(error);
  const ai = /AI (\d+)/.exec(text)?.[1];
  const where = ai ? `AI(${ai})の` : '';
  if (/badCheckDigit|badChecksum|checksum|check digit/i.test(text)) return `${where}チェック桁が違います。`;
  if (/unknownAI/i.test(text)) return `AI(${ai ?? '?'})は定義されていません。`;
  if (/tooShort/i.test(text)) return `${where}値が短すぎます。`;
  if (/tooLong|tooBig|noValidSymbol|maximum/i.test(text)) return `${where}値が長すぎます。`;
  if (/badMonth|badDay|date/i.test(text)) return `${where}日付が正しくありません。`;
  return `${where}この形式で表せない値です。`;
}

export function encodeCode(format: CodeFormat, value: string, errorLevel: CodeObject['errorLevel'] = 'M'): CodeModules {
  const text = normalizeValue(format, value);
  let out: ({ sbs: number[] } | { pixs: number[]; pixx: number; pixy: number })[];
  try {
    out = bwipjs.raw({ bcid: BCID[format], text, ...(format === 'qrcode' ? { eclevel: errorLevel } : {}) });
  } catch (e) {
    throw new CodeError(describe(e), { cause: e });
  }
  const sym = out[0];
  if (!sym) throw new CodeError('コードを生成できませんでした。');
  const rects: CodeModules['rects'] = [];
  if ('sbs' in sym) {
    let x = 0;
    sym.sbs.forEach((w, i) => {
      if (i % 2 === 0 && w > 0) rects.push([x, 0, w, 1]);
      x += w;
    });
    // 末尾が空白で終わる形式は、最後の黒線までを幅とする
    const last = rects.at(-1);
    return { rects, width: last ? last[0] + last[2] : x, height: 1, matrix: false, text };
  }
  const { pixs, pixx, pixy } = sym;
  // 横に続く黒を1つにし、さらに上の行と同じ幅なら縦にもつなぐ
  let open = new Map<string, [number, number, number, number]>();
  for (let y = 0; y < pixy; y++) {
    const next = new Map<string, [number, number, number, number]>();
    for (let x = 0; x < pixx; x++) {
      if (!pixs[y * pixx + x]) continue;
      const from = x;
      while (x < pixx && pixs[y * pixx + x]) x++;
      const id = `${from}:${x - from}`;
      const above = open.get(id);
      if (above) { above[3]++; next.set(id, above); } else {
        const r: [number, number, number, number] = [from, y, x - from, 1];
        rects.push(r);
        next.set(id, r);
      }
    }
    open = next;
  }
  return { rects, width: pixx, height: pixy, matrix: true, text };
}

const cache = new Map<string, CodeModules | CodeError>();
function encodeCached(o: Pick<CodeObject, 'format' | 'errorLevel'>, value: string): CodeModules {
  const id = `${o.format}|${o.errorLevel}|${value}`;
  let hit = cache.get(id);
  if (!hit) {
    try { hit = encodeCode(o.format, value, o.errorLevel); } catch (e) { hit = e as CodeError; }
    if (cache.size > 2000) cache.clear();
    cache.set(id, hit);
  }
  if (hit instanceof Error) throw hit;
  return hit;
}

/** 相対輝度。濃いほど0に近い。 */
export function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const v = parseInt(hex.slice(i, i + 2), 16) / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
}

/** 余白（クワイエットゾーン）も枠の中に確保する。 */
export function layoutCode(o: CodeObject, value: string, box: Clip, font: FontMetrics | undefined, fontId: string): { prims: Prim[]; warnings: string[]; missingFont: boolean } {
  const spec = CODE_FORMATS[o.format];
  const code = encodeCached(o, value);
  const prims: Prim[] = [];
  const warnings: string[] = [];
  const textH = o.showText ? ptToMm(o.textSizePt) * 1.25 : 0;
  const h = box.h - textH;
  if (h <= 0) throw new CodeError('枠の高さが足りません。');
  const quietW = spec.quiet[0] + spec.quiet[1];
  const module = code.matrix ? Math.min(box.w / (code.width + quietW), h / (code.height + quietW)) : box.w / (code.width + quietW);
  const w = module * code.width;
  const x0 = box.x + (box.w - module * (code.width + quietW)) / 2 + spec.quiet[0] * module;
  const y0 = code.matrix ? box.y + (h - module * code.height) / 2 : box.y;
  const sy = code.matrix ? module : h;
  prims.push({ k: 'bars', fill: o.color, rects: code.rects.map(([x, y, rw, rh]) => [x0 + x * module, y0 + y * sy, rw * module, rh * sy]) });
  if (module < spec.minModuleMm) warnings.push(`最小の線幅が${module.toFixed(3)}mmです。${spec.minModuleMm}mm以上になるように枠を広げてください。`);
  if (!code.matrix && h < 5) warnings.push('バーの高さが5mm未満です。読み取りにくい可能性があります。');
  if (luminance(o.color) > 0.2) warnings.push('色が薄いため、読み取れない可能性があります。');
  if (o.showText && font) {
    const t = layoutText(code.text, {
      fontId, sizePt: o.textSizePt, minSizePt: 1, color: o.color, align: 'center', valign: 'bottom', lineHeight: 1, letterSpacingPt: 0, overflow: 'shrink',
    }, { x: code.matrix ? box.x : x0, y: box.y + h, w: code.matrix ? box.w : w, h: textH }, font);
    prims.push(...t.prims);
  }
  return { prims, warnings, missingFont: o.showText && !font };
}

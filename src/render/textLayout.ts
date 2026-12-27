import type { TextStyle } from '../domain/types';
import { ptToMm } from '../domain/units';
import type { FontMetrics } from './fontMetrics';
import type { Clip, Prim } from './scene';

export interface TextLayout {
  prims: Prim[];
  clip?: Clip;
  /** 枠に収まらなかった */
  overflow: boolean;
  /** 実際に使った文字サイズ */
  sizePt: number;
  missing: string[];
}

const NO_START = new Set([...'、。，．・：；？！゛゜ヽヾゝゞ々ー’”）〕］｝〉》」』】°′″℃％ぁぃぅぇぉっゃゅょゎァィゥェォッャュョヮヵヶ,.:;?!)]}%｡｣､･ｰﾞﾟ']);
const NO_END = new Set([...'‘“（〔［｛〈《「『【([{｢¥￥＄$£']);
const isWord = (c: string): boolean => /[\p{Script=Latin}\p{Script=Cyrillic}\p{Script=Greek}\p{N}'’\-_./@]/u.test(c) && !/[０-９Ａ-Ｚａ-ｚ]/.test(c);
const E = 1e-6;

export const normalizeText = (s: string): string => s.normalize('NFC').replace(/\r\n?/g, '\n').replace(/\t/g, '    ');

const widthOf = (chars: string[], font: FontMetrics, size: number, letter: number): number =>
  chars.reduce((w, c) => w + font.advance(c.codePointAt(0)!) * size, 0) + Math.max(0, chars.length - 1) * letter;

/** 英単語の途中と禁則文字を避けて折り返す。1語が枠より長いときだけ途中で切る。 */
function wrapLine(chars: string[], font: FontMetrics, size: number, letter: number, max: number): string[][] {
  const lines: string[][] = [];
  let start = 0;
  let width = 0;
  for (let i = 0; i < chars.length; i++) {
    const adv = font.advance(chars[i]!.codePointAt(0)!) * size;
    const next = width + (i > start ? letter : 0) + adv;
    if (next <= max + E || i === start || chars[i] === ' ') { width = next; continue; }
    let br = i;
    const bad = (k: number): boolean =>
      NO_START.has(chars[k]!) || NO_END.has(chars[k - 1]!) || (isWord(chars[k]!) && isWord(chars[k - 1]!));
    while (br > start && bad(br)) br--;
    if (br <= start) br = i;
    lines.push(chars.slice(start, br));
    start = br;
    while (chars[start] === ' ' && start < i) start++;
    width = widthOf(chars.slice(start, i + 1), font, size, letter);
  }
  lines.push(chars.slice(start));
  return lines.map((l) => { const c = [...l]; while (c.length > 1 && c.at(-1) === ' ') c.pop(); return c; });
}

export function layoutText(text: string, style: TextStyle, box: Clip, font: FontMetrics): TextLayout {
  const paragraphs = normalizeText(text).split('\n').map((p) => [...p]);
  const missing = [...new Set(paragraphs.flat().filter((c) => !font.has(c.codePointAt(0)!)))];

  const measure = (sizePt: number): { lines: string[][]; size: number; letter: number; w: number; h: number } => {
    const size = ptToMm(sizePt);
    const letter = ptToMm(style.letterSpacingPt) * (sizePt / style.sizePt);
    const lines = style.overflow === 'wrap' ? paragraphs.flatMap((p) => wrapLine(p, font, size, letter, box.w)) : paragraphs;
    return { lines, size, letter, w: Math.max(0, ...lines.map((l) => widthOf(l, font, size, letter))), h: (lines.length - 1) * size * style.lineHeight + size };
  };
  const fits = (m: { w: number; h: number }): boolean => m.w <= box.w + E && m.h <= box.h + E;

  let sizePt = style.sizePt;
  let m = measure(sizePt);
  if (style.overflow === 'shrink' && !fits(m)) {
    // 折返しなしなので幅・高さは文字サイズに比例する
    const wanted = sizePt * Math.min(box.w / m.w, box.h / m.h);
    sizePt = Math.max(Math.min(style.minSizePt, style.sizePt), Math.floor(wanted * 100) / 100);
    m = measure(sizePt);
  }
  const overflow = !fits(m);
  const spare = box.h - m.h;
  const top = box.y + (style.valign === 'top' ? 0 : style.valign === 'middle' ? spare / 2 : spare);
  const prims = m.lines.flatMap((chars, i): Prim[] => {
    if (chars.length === 0) return [];
    const w = widthOf(chars, font, m.size, m.letter);
    let x = box.x + (style.align === 'left' ? 0 : style.align === 'center' ? (box.w - w) / 2 : box.w - w);
    const xs = chars.map((c) => { const at = x; x += font.advance(c.codePointAt(0)!) * m.size + m.letter; return at; });
    return [{ k: 'text', text: chars.join(''), xs, y: top + i * m.size * style.lineHeight + font.ascent * m.size, fontId: style.fontId, sizeMm: m.size, letterMm: m.letter, fill: style.color }];
  });
  return { prims, overflow, sizePt, missing, ...(style.overflow === 'clip' && overflow ? { clip: box } : {}) };
}

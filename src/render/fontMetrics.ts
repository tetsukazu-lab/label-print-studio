import fontkit from '@pdf-lib/fontkit';

/** 文字送りはフォントのhmtxだけから求め、合字・カーニングは使わない。PDF側も同じ幅になる。 */
export interface FontMetrics {
  /** em比 */
  advance(codePoint: number): number;
  has(codePoint: number): boolean;
  glyphId(codePoint: number): number;
  /** ascent + descent = 1 に正規化したem比 */
  ascent: number;
}

export interface LoadedFont extends FontMetrics {
  bytes: Uint8Array;
  /** glyf を持つTrueType。false はCFF（輪郭をPDFに描く） */
  trueType: boolean;
  /** CFF用。フォント単位の輪郭 */
  outline(codePoint: number): { command: string; args: number[] }[];
  unitsPerEm: number;
}

interface RawGlyph { id: number; advanceWidth: number; path: { commands: { command: string; args: number[] }[] } }
interface RawFont {
  unitsPerEm: number; ascent: number; descent: number;
  fvar?: unknown;
  'OS/2'?: { fsType?: { noEmbedding?: boolean; noSubsetting?: boolean; bitmapOnly?: boolean } };
  hasGlyphForCodePoint(cp: number): boolean;
  glyphForCodePoint(cp: number): RawGlyph;
}

export class FontError extends Error {}

export function loadFont(bytes: Uint8Array): LoadedFont {
  const tag = String.fromCharCode(...bytes.subarray(0, 4));
  const trueType = tag === '\0\x01\0\0' || tag === 'true';
  if (!trueType && tag !== 'OTTO') throw new FontError('TTFまたはOTF形式のフォントではありません。');
  let font: RawFont;
  try {
    font = fontkit.create(bytes) as unknown as RawFont;
    if (!(font.unitsPerEm > 0)) throw new Error('unitsPerEm');
    // 幅と輪郭まで読めることを先に確かめる。fontkitは表の読み取り失敗を黙って無視し、描画時に初めて落ちる
    for (const cp of [0x20, 0x41, 0x3042, 0x65e5]) {
      const g = font.glyphForCodePoint(cp);
      if (!Number.isFinite(g.advanceWidth) || !Array.isArray(g.path.commands)) throw new Error('glyph');
    }
  } catch {
    throw new FontError('フォントが壊れているか、対応していない形式です。');
  }
  if (font.fvar) throw new FontError('可変フォントには対応していません。太さが固定されたTTF/OTFを使ってください。');
  const rights = font['OS/2']?.fsType;
  if (rights?.noEmbedding || rights?.bitmapOnly || rights?.noSubsetting) {
    throw new FontError('このフォントはPDFへの埋め込みが許可されていません。');
  }
  const cache = new Map<number, { adv: number; id: number; has: boolean }>();
  const info = (cp: number): { adv: number; id: number; has: boolean } => {
    let g = cache.get(cp);
    if (!g) {
      const raw = font.glyphForCodePoint(cp);
      g = { adv: raw.advanceWidth / font.unitsPerEm, id: raw.id, has: font.hasGlyphForCodePoint(cp) };
      cache.set(cp, g);
    }
    return g;
  };
  return {
    bytes, trueType, unitsPerEm: font.unitsPerEm,
    ascent: font.ascent / (font.ascent - font.descent),
    advance: (cp) => info(cp).adv,
    has: (cp) => info(cp).has,
    glyphId: (cp) => info(cp).id,
    outline: (cp) => font.glyphForCodePoint(cp).path.commands,
  };
}

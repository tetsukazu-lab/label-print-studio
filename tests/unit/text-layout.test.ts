import { describe, expect, it } from 'vitest';
import { createObject } from '../../src/domain/project';
import type { TextStyle } from '../../src/domain/types';
import { ptToMm } from '../../src/domain/units';
import { layoutText } from '../../src/render/textLayout';
import { noto } from './helpers';

const base = createObject('text', 0, 0).style;
const lay = (text: string, patch: Partial<TextStyle>, w = 30, h = 20) => {
  const r = layoutText(text, { ...base, sizePt: 10, ...patch }, { x: 0, y: 0, w, h }, noto);
  return { ...r, lines: r.prims.map((p) => (p.k === 'text' ? p.text : '')) };
};

describe('文字組み', () => {
  it('全角1文字の幅は文字サイズに等しい', () => {
    const p = lay('日本', {}).prims[0]!;
    expect(p.k === 'text' && p.xs[1]! - p.xs[0]!).toBeCloseTo(ptToMm(10));
  });
  it('行頭に句読点、行末に始め括弧を置かない', () => {
    const w = ptToMm(10) * 5;
    expect(lay('あいうえお、かき', {}, w).lines).toEqual(['あいうえ', 'お、かき']);
    expect(lay('あいうえ「かきく', {}, w).lines).toEqual(['あいうえ', '「かきく']);
  });
  it('英単語は途中で切らず、枠より長い語だけ切る', () => {
    expect(lay('Hello wonderful world', {}, 22).lines).toEqual(['Hello', 'wonderful', 'world']);
    const long = lay('ABCDEFGHIJKLMNOPQRSTUVWXYZ', {}, 15);
    expect(long.lines.length).toBeGreaterThan(1);
    expect(long.lines.join('')).toBe('ABCDEFGHIJKLMNOPQRSTUVWXYZ');
  });
  it('折返しで文字を失わない', () => {
    const text = '株式会社サンプル（東京）御中、2027年1月分のご請求書ABC-0012です。';
    for (let w = 4; w < 60; w += 1.7) expect(lay(text, {}, w, 200).lines.join('')).toBe(text);
  });
  it('折返しで高さが足りなければ知らせ、文字は残す', () => {
    const r = lay('あ'.repeat(40), {}, 20, 5);
    expect(r.overflow).toBe(true);
    expect(r.clip).toBeUndefined();
    expect(r.lines.join('')).toHaveLength(40);
  });
  it('縮小は枠に収まる大きさまで。最小サイズでも入らなければ知らせる', () => {
    const r = lay('あ'.repeat(20), { overflow: 'shrink', minSizePt: 2 }, 30, 10);
    expect(r.overflow).toBe(false);
    expect(r.sizePt).toBeCloseTo((30 / 20 / 25.4) * 72, 1);
    const s = lay('あ'.repeat(100), { overflow: 'shrink', minSizePt: 6 }, 30, 10);
    expect(s).toMatchObject({ overflow: true, sizePt: 6 });
  });
  it('切詰めは設定したときだけ行い、切ったことを知らせる', () => {
    expect(lay('あ'.repeat(40), { overflow: 'clip' })).toMatchObject({ overflow: true, clip: { w: 30 } });
    expect(lay('あ', { overflow: 'clip' }).clip).toBeUndefined();
  });
  it('フォントにない文字を報告し、結合文字は合成する', () => {
    expect(lay('あ😀', {}).missing).toEqual(['😀']);
    expect(lay('か\u3099', {}).lines).toEqual(['が']);
  });
  it('空の値と空行を扱う', () => {
    expect(lay('', {}).prims).toEqual([]);
    expect(lay('a\n\nb', {}).lines).toEqual(['a', 'b']);
  });
});

import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { prepareZXingModule, readBarcodes } from 'zxing-wasm/reader';
import { CODE_FORMATS, checkDigit, encodeCode, layoutCode } from '../../src/render/codes';
import { createObject } from '../../src/domain/project';
import type { CodeFormat } from '../../src/domain/types';
import { noto } from './helpers';

beforeAll(async () => {
  const wasm = readFileSync('node_modules/zxing-wasm/dist/reader/zxing_reader.wasm');
  await prepareZXingModule({ overrides: { wasmBinary: wasm.buffer.slice(wasm.byteOffset, wasm.byteOffset + wasm.length) as ArrayBuffer }, fireImmediately: true });
});

/** 実際に配置した枠を画素にして、別の実装（ZXing）で読む。 */
async function scan(format: CodeFormat, value: string) {
  const matrix = CODE_FORMATS[format].matrix;
  const [w, h] = format === 'pdf417' ? [60, 25] : matrix ? [25, 25] : [60, 15];
  const o = createObject('code', 0, 0, { format, value, widthMm: w, heightMm: h });
  const { prims } = layoutCode(o, value, { x: 0, y: 0, w, h }, noto, 'noto-sans-jp-400');
  const s = 24; // px/mm（約610dpi）
  const [W, H] = [w * s, h * s];
  const data = new Uint8ClampedArray(W * H * 4).fill(255);
  for (const p of prims) {
    if (p.k !== 'bars') continue;
    for (const [x, y, rw, rh] of p.rects) {
      for (let j = Math.round(y * s); j < Math.round((y + rh) * s); j++) for (let i = Math.round(x * s); i < Math.round((x + rw) * s); i++) data.fill(0, (j * W + i) * 4, (j * W + i) * 4 + 3);
    }
  }
  return readBarcodes({ data, width: W, height: H, colorSpace: 'srgb' } as ImageData, { tryHarder: true });
}

describe('コード生成', () => {
  it.each<[CodeFormat, string, string]>([
    ['qrcode', '日本語ラベル https://example.com/?a=1', '日本語ラベル https://example.com/?a=1'],
    ['code128', 'ABC-abc 123', 'ABC-abc 123'],
    ['code39', 'ABC-123', 'ABC-123'],
    ['ean13', '490123456789', '4901234567894'],
    ['ean8', '4912345', '49123456'],
    ['itf', '14901234567891', '14901234567891'],
    ['datamatrix', 'HELLO-0012', 'HELLO-0012'],
    ['datamatrix', '日本語', '日本語'],
    ['pdf417', 'HELLO 12345', 'HELLO 12345'],
    ['pdf417', '日本語の値', '日本語の値'],
  ])('%s「%s」を別の実装で読み取れる', async (format, value, expected) => {
    const r = await scan(format, value);
    expect(r).toHaveLength(1);
    expect(r[0]!.text).toBe(expected);
  });
  it.each<CodeFormat>(['gs1-128', 'gs1datamatrix'])('%s は可変長AIの区切り（FNC1）を含めて読み取れる', async (format) => {
    const r = await scan(format, '(01)04901234567894(10)ABC(21)99');
    expect(r).toHaveLength(1);
    expect(r[0]!.contentType).toBe('GS1');
    // eslint-disable-next-line no-control-regex
    expect(r[0]!.text.replace(/<GS>|\u001d/g, '|')).toMatch(/^\(01\)04901234567894\(10\)ABC\(21\)99$|^010490123456789410ABC\|2199$/);
  });
  it('チェック桁を計算する', () => {
    expect(checkDigit('490123456789')).toBe(4);
    expect(checkDigit('4912345')).toBe(6);
  });
  it.each<[CodeFormat, string, RegExp]>([
    ['qrcode', '', /空/],
    ['ean13', '4901234567890', /チェック桁.*4/],
    ['ean13', '49012345678', /12桁または13桁/],
    ['ean8', '4912345a', /桁/],
    ['itf', '123', /偶数/],
    ['code39', 'abc', /英大文字/],
    ['code128', '日本', /半角/],
    ['gs1-128', '0104901234567894', /括弧/],
    ['gs1-128', '(01)04901234567890', /チェック桁/],
    ['gs1-128', '(01)123', /短/],
    ['gs1datamatrix', '(99999)1', /括弧|定義/],
    ['gs1datamatrix', '(17)271332', /日付|表せない/],
    ['datamatrix', 'x'.repeat(5000), /長/],
  ])('%s「%s」を理由付きで断る', (format, value, message) => {
    expect(() => encodeCode(format, value)).toThrow(message);
  });
  it('クワイエットゾーンを枠の中に確保し、細すぎる線を警告する', () => {
    const o = createObject('code', 0, 0, { format: 'code128', value: 'ABC', widthMm: 10, heightMm: 10 });
    const r = layoutCode(o, 'ABC', { x: 0, y: 0, w: 10, h: 10 }, noto, 'f');
    const bars = r.prims[0]!;
    if (bars.k !== 'bars') throw new Error();
    const module = bars.rects[0]![2] / 2;
    expect(bars.rects[0]![0]).toBeCloseTo(module * 10);
    const last = bars.rects.at(-1)!;
    expect(10 - last[0] - last[2]).toBeCloseTo(module * 10);
    expect(r.warnings.join()).toMatch(/線幅/);
  });
});

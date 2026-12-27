import { inflateSync } from 'node:zlib';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { PDFDocument, PDFName, PDFRawStream } from 'pdf-lib';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { describe, expect, it } from 'vitest';
import { createObject } from '../../src/domain/project';
import type { Project } from '../../src/domain/types';
import { mmToPt } from '../../src/domain/units';
import { loadFont } from '../../src/render/fontMetrics';
import { preflight } from '../../src/render/pageScene';
import { renderPdf } from '../../src/render/pdf';
import { subsetTtf } from '../../src/render/ttfSubset';
import { fonts, noto, notoBytes, projectWith } from './helpers';

const make = (project: Project, useFonts = fonts, images = new Map<string, { bytes: Uint8Array; mime: string }>()) =>
  renderPdf({ ctx: { project, fonts: useFonts }, fonts: useFonts, loadImage: async (a) => images.get(a.id)! });

async function textOf(bytes: Uint8Array) {
  const doc = await getDocument({ data: bytes.slice(), useSystemFonts: false, verbosity: 0 }).promise;
  const pages = [];
  for (let i = 1; i <= doc.numPages; i++) {
    const items = (await (await doc.getPage(i)).getTextContent()).items;
    pages.push(items.flatMap((t) => ('str' in t && t.str.trim() ? [{ str: t.str, x: t.transform[4] as number, y: t.transform[5] as number, w: t.width }] : [])));
  }
  return pages;
}

const streams = async (bytes: Uint8Array): Promise<string[]> =>
  (await PDFDocument.load(bytes)).context.enumerateIndirectObjects().flatMap(([, o]) =>
    o instanceof PDFRawStream && !o.dict.has(PDFName.of('Length1')) ? [(() => { try { return inflateSync(o.contents).toString('latin1'); } catch { return ''; } })()] : []);

describe('フォントのサブセット', () => {
  it('使う文字の字形と幅が元のフォントと完全に一致する', () => {
    const text = '日本語ラベル印刷「鰻・髙﨑」ガギグゲ①ABCfi012¥株式会社ﾊﾝｶｸ𠮷Åé';
    const cps = [...text].map((c) => c.codePointAt(0)!);
    const small = loadFont(subsetTtf(notoBytes, cps, noto.glyphId));
    expect(small.bytes.length).toBeLessThan(notoBytes.length / 10);
    for (const cp of cps) {
      expect(small.glyphId(cp)).toBe(noto.glyphId(cp));
      expect(small.advance(cp)).toBe(noto.advance(cp));
      expect(small.outline(cp)).toEqual(noto.outline(cp));
      expect(noto.outline(cp).length).toBeGreaterThan(0);
    }
    expect(small.has('犬'.codePointAt(0)!)).toBe(false);
  });
  it('フォントでないものと埋込不可のフォントを断る', () => {
    expect(() => loadFont(new Uint8Array(100))).toThrow('TTFまたはOTF');
    // 字形の表だけが壊れたフォントも、描画時ではなく取り込み時に断る
    const broken = new Uint8Array(readFileSync('node_modules/bwip-js/fonts/Inconsolata.otf'));
    const v = new DataView(broken.buffer);
    for (let i = 0; i < v.getUint16(4); i++) if (v.getUint32(12 + i * 16) === 0x43464620) broken.fill(0xff, v.getUint32(20 + i * 16), v.getUint32(20 + i * 16) + 200);
    expect(() => loadFont(broken)).toThrow('壊れ');
    const locked = notoBytes.slice();
    const d = new DataView(locked.buffer);
    for (let i = 0; i < d.getUint16(4); i++) if (d.getUint32(12 + i * 16) === 0x4f532f32) d.setUint16(d.getUint32(20 + i * 16) + 8, 2);
    expect(() => loadFont(locked)).toThrow('許可されていません');
  });
});

describe('PDF', () => {
  const sample = () => {
    const p = projectWith(['名前', '番号'], Array.from({ length: 50 }, (_, i) => [`商品${String(i + 1).padStart(3, '0')}`, `${i + 1}`]));
    const t = createObject('text', 5, 5);
    p.label.objects = [t, createObject('code', 40, 5, { format: 'qrcode' }), createObject('rect', 2, 2, { widthMm: 56, heightMm: 31, radiusMm: 2 })];
    p.bindings = [{ objectId: t.id, columnId: 'c0', columnName: '名前' }];
    p.paper.marks.crop.enabled = true;
    p.paper.marks.frame = { ...p.paper.marks.frame, enabled: true, double: true };
    return p;
  };

  it('全行が1回ずつ、表の順に、正しい位置に入る', async () => {
    const bytes = await make(sample());
    const pages = await textOf(bytes);
    expect(pages.map((p) => p.length)).toEqual([21, 21, 8]);
    expect(pages.flat().map((t) => t.str)).toEqual(Array.from({ length: 50 }, (_, i) => `商品${String(i + 1).padStart(3, '0')}`));
    const [a, b] = pages[0]!;
    // 物理寸法：左端は余白10mm＋5mm、隣のラベルとの差は60mm
    expect(a!.x).toBeCloseTo(mmToPt(15), 2);
    expect(b!.x - a!.x).toBeCloseTo(mmToPt(60), 2);
    expect(pages[0]![3]!.y - a!.y).toBeCloseTo(-mmToPt(35), 2);
    const size = (await PDFDocument.load(bytes)).getPage(0).getSize();
    expect(size.width).toBeCloseTo(mmToPt(210), 3);
    expect(size.height).toBeCloseTo(mmToPt(297), 3);
  });
  it('フォントを1回だけ埋め込み、コードと図形はベクトルのまま', async () => {
    const bytes = await make(sample());
    const doc = await PDFDocument.load(bytes);
    const objects = doc.context.enumerateIndirectObjects().map(([, o]) => o);
    const dict = (o: unknown): string => String(o instanceof PDFRawStream ? o.dict : o);
    expect(objects.filter((o) => dict(o).includes('/FontFile2'))).toHaveLength(1);
    expect(objects.filter((o) => dict(o).includes('/Subtype /Image'))).toHaveLength(0);
    expect((await streams(bytes)).some((s) => s.includes(' re\n') && s.includes('\nf\n'))).toBe(true);
  });
  it('CFF形式のOTFは輪郭で描き、同じ字形は1回だけ入れる', async () => {
    const otf = loadFont(new Uint8Array(readFileSync('node_modules/bwip-js/fonts/Inconsolata.otf')));
    expect(otf.trueType).toBe(false);
    const p = projectWith(['a'], [['1'], ['2']]);
    p.label.objects = [createObject('text', 5, 5, { text: 'AB' })];
    const bytes = await make(p, new Map([['noto-sans-jp-400', otf]]));
    const glyphs = (await streams(bytes)).filter((s) => s.endsWith('h\nf'));
    expect(glyphs).toHaveLength(2);
    expect((await textOf(bytes)).flat()).toEqual([]);
  });
  it.each([
    ['列の欠落', (p: Project) => { p.columns = []; }, /名前/],
    ['不正なコード', (p: Project) => { const c = p.label.objects[1]!; if (c.type === 'code') c.format = 'ean13'; }, /コード/],
    ['画像の欠落', (p: Project) => { p.label.objects.push(createObject('image', 0, 0)); }, /画像/],
    ['フォントにない文字', (p: Project) => { p.rows[30]!.values.c0 = '😀'; }, /31行目.*😀/],
    ['空の表', (p: Project) => { p.rows = []; }, /行がありません/],
    ['不正な面付け', (p: Project) => { p.label.widthMm = 500; }, /収まりません/],
  ])('%s があるときは出力しない', async (_, breakIt, message) => {
    const p = sample();
    breakIt(p);
    await expect(make(p)).rejects.toThrow(message);
    expect((await preflight({ project: p, fonts })).errors.length).toBeGreaterThan(0);
  });
  it('差し込み画像を名前で選び、欠落と重複を見分ける', async () => {
    const p = projectWith(['写真'], [['A.PNG'], ['dir\\a.png']]);
    const img = createObject('image', 0, 0);
    p.label.objects = [img];
    p.bindings = [{ objectId: img.id, columnId: 'c0', columnName: '写真' }];
    const asset = { id: 'x', kind: 'image' as const, name: 'a.png', mime: 'image/png', hash: 'h', size: 1, widthPx: 1000, heightPx: 1000 };
    p.assets = [asset];
    const png = { bytes: new Uint8Array(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64')), mime: 'image/png' };
    expect((await preflight({ project: p, fonts })).errors).toEqual([]);
    expect((await make(p, fonts, new Map([['x', png]]))).length).toBeGreaterThan(500);
    p.assets = [asset, { ...asset, id: 'y' }];
    expect((await preflight({ project: p, fonts })).errors[0]!.message).toMatch(/2件/);
    p.assets = [];
    expect((await preflight({ project: p, fonts })).errors[0]!.message).toMatch(/取り込まれていません/);
  });
  it('途中で中止できる', async () => {
    const c = new AbortController();
    const p = sample();
    await expect(renderPdf({ ctx: { project: p, fonts }, fonts, signal: c.signal, onProgress: () => c.abort(), loadImage: () => Promise.reject(new Error()) })).rejects.toThrow();
  });
  it('目視確認用の見本を書き出す', async () => {
    const p = sample();
    p.label.objects.push(createObject('text', 20, 24, { rotation: 20, text: '回転ABC', style: { ...createObject('text', 0, 0).style, color: '#c02020', letterSpacingPt: 2 } }), createObject('ellipse', 5, 18, { style: { fill: '#88ccee', stroke: '#004466', strokeWidthMm: 0.4, dash: 'dashed' } }));
    mkdirSync('test-results', { recursive: true });
    writeFileSync('test-results/sample.pdf', await make(p));
  });
});

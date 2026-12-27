// @vitest-environment jsdom
import { strToU8, zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { jpegOrientation, sniffImage } from '../../src/io/assets';
import { sanitizeSvg } from '../../src/io/svgSafety';
import { expandEra, openXlsx } from '../../src/io/xlsx';
import { readZip } from '../../src/io/zip';

const M = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"';
const xlsx = (sheet: string, opts: { date1904?: boolean; shared?: string } = {}) => zipSync(Object.fromEntries(Object.entries({
  'xl/workbook.xml': `<workbook ${M} xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><workbookPr date1904="${opts.date1904 ? 1 : 0}"/><sheets><sheet name="一覧" sheetId="1" r:id="rId1"/><sheet name="隠し" sheetId="2" state="hidden" r:id="rId2"/></sheets></workbook>`,
  'xl/_rels/workbook.xml.rels': '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Target="/xl/worksheets/sheet2.xml"/></Relationships>',
  'xl/sharedStrings.xml': `<sst ${M}>${opts.shared ?? '<si><t>番号</t></si><si><r><t>東</t></r><r><t>京</t></r><rPh sb="0" eb="2"><t>トウキョウ</t></rPh></si><si><t>00123</t></si>'}</sst>`,
  'xl/styles.xml': `<styleSheet ${M}><numFmts><numFmt numFmtId="164" formatCode="00000"/><numFmt numFmtId="165" formatCode="[$-411]ggge&quot;年&quot;m&quot;月&quot;d&quot;日&quot;"/></numFmts><cellStyleXfs><xf numFmtId="9"/></cellStyleXfs><cellXfs><xf numFmtId="0"/><xf numFmtId="164"/><xf numFmtId="14"/><xf numFmtId="165"/><xf numFmtId="3"/><xf numFmtId="6"/></cellXfs></styleSheet>`,
  'xl/worksheets/sheet1.xml': `<worksheet ${M}><sheetData>${sheet}</sheetData><mergeCells><mergeCell ref="A9:B9"/></mergeCells></worksheet>`,
  'xl/worksheets/sheet2.xml': `<worksheet ${M}><sheetData/></worksheet>`,
}).map(([k, v]) => [k, strToU8(v)])));

describe('Excel', () => {
  it('見た目どおりの値を取り出し、ふりがなは含めない', async () => {
    const book = await openXlsx(xlsx(`
      <row r="2"><c r="A2" t="s"><v>0</v></c><c r="C2" t="s"><v>1</v></c></row>
      <row r="3"><c r="A3" t="s"><v>2</v></c><c r="B3" s="1"><v>42</v></c><c r="C3" s="2"><v>46000</v></c><c r="D3" s="3"><v>46000</v></c><c r="E3" s="4"><v>1234567</v></c><c r="F3" s="5"><v>1980</v></c><c r="G3"><v>0.30000000000000004</v></c></row>
      <row r="4"><c r="A4" t="str"><f>A1&amp;"x"</f><v>計算</v></c><c r="B4"><f>1+1</f></c><c r="C4" t="e"><v>#N/A</v></c><c r="D4" t="b"><v>1</v></c><c r="E4" t="inlineStr"><is><t>直接</t></is></c></row>`));
    expect(book.sheets).toEqual([{ name: '一覧', hidden: false }, { name: '隠し', hidden: true }]);
    const { cells, warnings } = book.readSheet(0);
    expect(cells[0]).toEqual(['番号', '', '東京']);
    expect(cells[1]).toEqual(['00123', '00042', '2025/12/9', '令和7年12月9日', '1,234,567', expect.stringMatching(/^[¥￥\\]1,980$/), '0.3']);
    expect(cells[2]).toEqual(['計算', '', '#N/A', 'TRUE', '直接']);
    expect(warnings.join()).toMatch(/数式が1個.*エラー値.*結合セル/);
  });
  it('1904年方式の日付', async () => {
    const { cells } = (await openXlsx(xlsx('<row r="1"><c r="A1" s="2"><v>44538</v></c></row>', { date1904: true }))).readSheet(0);
    expect(cells).toEqual([['2025/12/9']]);
  });
  it('元号の境目', () => {
    expect(expandEra('ggge', 43585)).toBe('"平成""31"');
    expect(expandEra('ge.m', 43586)).toBe('"R""1".m');
    expect(expandEra('ggge', 32515)).toBe('"昭和""64"');
    expect(expandEra('"e"0', 5)).toBe('"e"0');
  });
  it('旧形式と別の形式を案内付きで断る', async () => {
    await expect(openXlsx(new Uint8Array([0xd0, 0xcf, 0x11, 0xe0]))).rejects.toThrow('.xlsx形式');
    await expect(openXlsx(strToU8('a,b'))).rejects.toThrow('壊れ');
    await expect(openXlsx(zipSync({ 'a.txt': strToU8('x') }))).rejects.toThrow('ではありません');
  });
  it('多すぎる行を断る', async () => {
    const book = await openXlsx(xlsx('<row r="1048576"><c r="A1048576"><v>1</v></c></row>'));
    expect(() => book.readSheet(0)).toThrow('上限');
  });
});

it('ZIPの展開後サイズとファイル数を制限する', async () => {
  const zip = zipSync({ a: new Uint8Array(5000), b: new Uint8Array(5000) });
  await expect(readZip(zip, { maxFiles: 9, maxTotalBytes: 6000 })).rejects.toThrow('上限');
  await expect(readZip(zip, { maxFiles: 1, maxTotalBytes: 99999 })).rejects.toThrow('多すぎ');
});

describe('SVG', () => {
  const wrap = (inner: string, attrs = 'viewBox="0 0 10 20"') => `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" ${attrs}>${inner}</svg>`;
  it('安全なSVGに寸法を補う', () => {
    const r = sanitizeSvg(wrap('<defs><linearGradient id="g"/></defs><rect width="5" height="5" fill="url(#g)"/><use xlink:href="#g"/>'));
    expect(r).toMatchObject({ width: 10, height: 20 });
    expect(r.svg).toContain('width="10"');
  });
  it.each([
    '<script>alert(1)</script>', '<rect onclick="x()"/>', '<foreignObject/>', '<image href="https://example.com/a.png"/>',
    '<image xlink:href="//example.com/a.png"/>', '<rect style="fill:url(https://example.com/#a)"/>', '<style>@import "x.css";</style>',
    '<style>rect{fill:u\\72l(https://example.com/)}</style>', '<rect fill="url( \'http://example.com\' )"/>', '<use href="data:image/svg+xml;base64,AAAA"/>',
    '<a href="#x"/>', '<set attributeName="href" to="https://example.com"/>',
  ])('%s を断る', (inner) => { expect(() => sanitizeSvg(wrap(inner))).toThrow(); });
  it('DOCTYPE・壊れたXML・寸法なしを断る', () => {
    expect(() => sanitizeSvg(`<!DOCTYPE svg [<!ENTITY a "b">]>${wrap('')}`)).toThrow('DOCTYPE');
    expect(() => sanitizeSvg('<svg')).toThrow('壊れ');
    expect(() => sanitizeSvg(wrap('', ''))).toThrow('寸法');
  });
});

it('画像の種類を中身で見分け、JPEGの向きを読む', () => {
  expect(sniffImage(new Uint8Array([0x89, 0x50, 0x4e, 0x47]))).toBe('image/png');
  expect(sniffImage(strToU8('<?xml version="1.0"?><svg xmlns="x"/>'))).toBe('image/svg+xml');
  expect(sniffImage(strToU8('<html>'))).toBeNull();
  const exif = [0xff, 0xd8, 0xff, 0xe1, 0, 34, 0x45, 0x78, 0x69, 0x66, 0, 0, 0x4d, 0x4d, 0, 42, 0, 0, 0, 8, 0, 1, 1, 0x12, 0, 3, 0, 0, 0, 1, 0, 6, 0, 0, 0, 0, 0, 0];
  expect(jpegOrientation(new Uint8Array(exif))).toBe(6);
  expect(jpegOrientation(new Uint8Array([0xff, 0xd8, 0xff, 0xda, 0, 2]))).toBe(1);
});

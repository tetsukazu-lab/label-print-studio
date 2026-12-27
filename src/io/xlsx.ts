import { format, getFormatFromId } from 'numfmt';
import { MAX_COLUMNS, MAX_ROWS } from '../domain/table';
import { readZip } from './zip';

/**
 * xlsxの読み取り専用パーサー。見た目どおりの文字列（表示値）を取り出す。
 * 数式は計算せず、Excelが保存した計算結果を使う。採用理由は docs/adr/0001。
 */
export interface Workbook {
  sheets: { name: string; hidden: boolean }[];
  readSheet(index: number): { cells: string[][]; warnings: string[] };
}

/** 日本語環境のExcelで見える形に合わせる組み込み書式。他はnumfmtの定義を使う。 */
const BUILTIN_JA: Record<number, string> = {
  14: 'yyyy/m/d', 22: 'yyyy/m/d h:mm', 30: 'm/d/yy', 31: 'yyyy"年"m"月"d"日"', 32: 'h"時"mm"分"', 33: 'h"時"mm"分"ss"秒"',
  34: 'yyyy"年"m"月"', 35: 'm"月"d"日"', 55: 'yyyy"年"m"月"', 56: 'm"月"d"日"',
};
const ERAS: [start: number, name: string, initial: string][] = [
  // 1900年方式のシリアル値での開始日
  [43586, '令和', 'R'], [32516, '平成', 'H'], [9856, '昭和', 'S'], [4595, '大正', 'T'], [1, '明治', 'M'],
];

/** numfmtが未対応の和暦（ggge など）を、文字に置き換えてから渡す。 */
export function expandEra(pattern: string, serial: number): string {
  const era = ERAS.find(([start]) => serial >= start);
  const parts = pattern.split(/("[^"]*"|\\.|\[[^\]]*\])/);
  if (!era || !parts.some((p, i) => i % 2 === 0 && /g/i.test(p))) return pattern;
  const [start, name, initial] = era;
  // シリアル値から西暦の年を求める（1900-03-01以降で正しい）
  const yearOf = (n: number): number => new Date(Date.UTC(1899, 11, 30) + Math.floor(n) * 86_400_000).getUTCFullYear();
  const year = name === '明治' ? yearOf(serial) - 1867 : yearOf(serial) - yearOf(start) + 1;
  return parts.map((p, i) => (i % 2 ? p : p
    .replace(/g+/gi, (g) => `"${g.length >= 3 ? name : g.length === 2 ? name[0] : initial}"`)
    .replace(/e+/gi, (e) => `"${e.length >= 2 ? String(year).padStart(2, '0') : year}"`))).join('');
}

const tags = (el: Element | Document, name: string): Element[] => Array.from(el.getElementsByTagNameNS('*', name));
const child = (el: Element, name: string): Element | undefined => Array.from(el.children).find((c) => c.localName === name);
/** ふりがな（rPh）を除いた文字列 */
const richText = (el: Element): string =>
  Array.from(el.children).map((c) => (c.localName === 't' ? (c.textContent ?? '') : c.localName === 'r' ? (child(c, 't')?.textContent ?? '') : '')).join('')
    .replace(/_x([0-9A-Fa-f]{4})_/g, (_, h: string) => String.fromCharCode(parseInt(h, 16)));

function columnIndex(ref: string): number {
  let n = 0;
  for (const c of ref) {
    if (c < 'A' || c > 'Z') break;
    n = n * 26 + c.charCodeAt(0) - 64;
  }
  return n - 1;
}

export async function openXlsx(bytes: Uint8Array): Promise<Workbook> {
  if (bytes[0] === 0xd0 && bytes[1] === 0xcf) throw new Error('古い形式（.xls）またはパスワード付きのファイルです。Excelでパスワードなしの.xlsx形式に保存し直してください。');
  const files = await readZip(bytes, { maxFiles: 5000, maxTotalBytes: 300 * 1024 * 1024 }, (n) => n.startsWith('xl/') && /\.(xml|rels)$/.test(n) && !/(drawings|charts|media)\//.test(n));
  const parse = (path: string): Document | null => {
    const data = files[path];
    if (!data) return null;
    const text = new TextDecoder().decode(data);
    if (/<!DOCTYPE/i.test(text.slice(0, 2000))) throw new Error('対応していない内容を含むファイルです。');
    const doc = new DOMParser().parseFromString(text, 'application/xml');
    if (doc.getElementsByTagName('parsererror').length) throw new Error('Excelファイルが壊れています。');
    return doc;
  };
  const book = parse('xl/workbook.xml');
  if (!book) throw new Error('Excelファイル（.xlsx）ではありません。');
  const rels = new Map(tags(parse('xl/_rels/workbook.xml.rels') ?? book, 'Relationship').map((r) => {
    const target = r.getAttribute('Target') ?? '';
    return [r.getAttribute('Id'), target.startsWith('/') ? target.slice(1) : `xl/${target}`];
  }));
  const sheets = tags(book, 'sheet').map((s) => ({
    name: s.getAttribute('name') ?? '',
    hidden: (s.getAttribute('state') ?? 'visible') !== 'visible',
    path: rels.get(s.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'id') ?? s.getAttribute('r:id')) ?? '',
  })).filter((s) => s.path.includes('worksheets/'));
  if (sheets.length === 0) throw new Error('読み取れるシートがありません。');

  const is1904 = ['1', 'true'].includes(tags(book, 'workbookPr')[0]?.getAttribute('date1904') ?? '');
  const sst = parse('xl/sharedStrings.xml');
  const shared = sst ? tags(sst, 'si').map(richText) : [];
  const styles = parse('xl/styles.xml');
  const custom = new Map(styles ? tags(styles, 'numFmt').map((n) => [Number(n.getAttribute('numFmtId')), n.getAttribute('formatCode') ?? 'General']) : []);
  const xfs = styles ? Array.from(tags(styles, 'cellXfs')[0]?.children ?? []).map((x) => Number(x.getAttribute('numFmtId') ?? 0)) : [];
  const patternOf = (style: number): string => {
    const id = xfs[style] ?? 0;
    return custom.get(id) ?? BUILTIN_JA[id] ?? (getFormatFromId(id, 'ja') || 'General');
  };

  return {
    sheets: sheets.map(({ name, hidden }) => ({ name, hidden })),
    readSheet(index) {
      const doc = parse(sheets[index]!.path);
      if (!doc) throw new Error('シートの内容が見つかりません。');
      const cells: string[][] = [];
      let noCache = 0, errors = 0, rounded = 0;
      tags(doc, 'row').forEach((row, order) => {
        const r = Number(row.getAttribute('r') ?? order + 1) - 1;
        let next = 0;
        for (const c of Array.from(row.children)) {
          if (c.localName !== 'c') continue;
          const ref = c.getAttribute('r');
          const col = ref ? columnIndex(ref) : next;
          next = col + 1;
          const type = c.getAttribute('t') ?? 'n';
          const v = child(c, 'v')?.textContent ?? null;
          let text = '';
          if (type === 'inlineStr') text = child(c, 'is') ? richText(child(c, 'is')!) : '';
          else if (v === null) { if (child(c, 'f')) noCache++; }
          else if (type === 's') text = shared[Number(v)] ?? '';
          else if (type === 'str') text = v;
          else if (type === 'b') text = v === '1' ? 'TRUE' : 'FALSE';
          else if (type === 'e') { text = v; errors++; }
          else if (type === 'd') text = v;
          else {
            const p = patternOf(Number(c.getAttribute('s') ?? 0));
            const n = Number(v);
            try { text = format(expandEra(p, n + (is1904 ? 1462 : 0)), n, { locale: 'ja', epoch1904: is1904 }).trim(); } catch { text = v; }
            if (/^\d{16,}$/.test(v)) rounded++;
          }
          if (text === '') continue;
          if (r >= MAX_ROWS + 1) throw new Error(`行数が上限（${MAX_ROWS.toLocaleString()}行）を超えています。`);
          if (col >= MAX_COLUMNS) throw new Error(`列数が上限（${MAX_COLUMNS}列）を超えています。`);
          while (cells.length <= r) cells.push([]);
          const target = cells[r]!;
          while (target.length <= col) target.push('');
          target[col] = text;
        }
      });
      // 表の上にある空行は飛ばし、最初に値がある行を見出しにする
      while (cells.length && cells[0]!.every((x) => !x)) cells.shift();
      const merged = tags(doc, 'mergeCell').length;
      return {
        cells,
        warnings: [
          ...(noCache ? [`計算結果が保存されていない数式が${noCache}個あり、空欄にしました。Excelで開いて保存し直すと読み込めます。`] : []),
          ...(errors ? [`エラー値（#N/A など）のセルが${errors}個あります。`] : []),
          ...(merged ? [`結合セルが${merged}か所あります。左上のセルにだけ値が入ります。`] : []),
          ...(rounded ? [`16桁以上の数値が${rounded}個あります。Excelの時点で下の桁が失われている可能性があります。`] : []),
        ],
      };
    },
  };
}

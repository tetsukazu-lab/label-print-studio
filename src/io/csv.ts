import Papa from 'papaparse';

export type CsvEncoding = 'auto' | 'utf-8' | 'shift_jis' | 'utf-16le';

/** BOM、正しいUTF-8か、の順で判定し、どちらでもなければShift_JISとして読む。 */
export function decodeText(bytes: Uint8Array, encoding: CsvEncoding = 'auto'): { text: string; encoding: Exclude<CsvEncoding, 'auto'>; garbled: boolean } {
  let used = encoding;
  if (used === 'auto') {
    if (bytes[0] === 0xff && bytes[1] === 0xfe) used = 'utf-16le';
    else {
      try {
        new TextDecoder('utf-8', { fatal: true }).decode(bytes);
        used = 'utf-8';
      } catch { used = 'shift_jis'; }
    }
  }
  const text = new TextDecoder(used).decode(bytes);
  return { text, encoding: used, garbled: text.includes('\uFFFD') };
}

/** 値はすべて文字列。=で始まる値も計算せずそのまま残す。 */
export function parseDelimited(text: string, delimiter?: string): { cells: string[][]; warnings: string[] } {
  const r = Papa.parse<string[]>(text, { delimiter: delimiter ?? '', delimitersToGuess: [',', '\t', ';'] });
  const broken = r.errors.filter((e) => e.type === 'Quotes');
  const cells = r.data;
  // 最後の改行の後ろにできる空行は、データの行ではない
  if (cells.length && cells.at(-1)!.length === 1 && cells.at(-1)![0] === '') cells.pop();
  return { cells, warnings: broken.length ? [`引用符の対応が崩れている箇所があります（${(broken[0]!.row ?? 0) + 1}行目付近）。取り込んだ内容を確認してください。`] : [] };
}

export const parseClipboard = (text: string): string[][] => parseDelimited(text, '\t').cells;

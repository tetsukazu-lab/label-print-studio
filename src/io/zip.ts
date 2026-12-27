import { unzip, type Unzipped } from 'fflate';

export interface ZipLimits { maxFiles: number; maxTotalBytes: number }

/** 展開前にファイル数と展開後の合計サイズを確認する。fflateは申告サイズを超えて展開しない。 */
export function readZip(bytes: Uint8Array, limits: ZipLimits, wanted: (name: string) => boolean = () => true): Promise<Unzipped> {
  return new Promise((resolve, reject) => {
    let files = 0;
    let total = 0;
    let problem = '';
    unzip(bytes, {
      filter: (f) => {
        if (problem) return false;
        if (f.name.endsWith('/')) return false;
        if (/(^|\/)\.\.(\/|$)|^\/|\\|\0/.test(f.name)) problem = 'ファイル内のパスが正しくありません。';
        files++;
        if (files > limits.maxFiles) problem = 'ファイル内の項目が多すぎます。';
        if (!wanted(f.name)) return false;
        total += f.originalSize;
        if (total > limits.maxTotalBytes) problem = '展開後のサイズが上限を超えています。';
        return !problem;
      },
    }, (err, data) => {
      if (problem) reject(new Error(problem));
      else if (err) reject(new Error('ファイルが壊れているか、対応していない形式です。', { cause: err }));
      else resolve(data);
    });
  });
}

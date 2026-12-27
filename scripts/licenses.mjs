// 配布物に含まれるライブラリとフォントのライセンス文を dist/licenses.txt にまとめる。
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const lock = JSON.parse(readFileSync('package-lock.json', 'utf8'));
const out = ['ラベル印刷スタジオに含まれるソフトウェアとフォントのライセンス', ''];
const missing = [];
for (const [path, meta] of Object.entries(lock.packages)) {
  // workbox は Service Worker の中に入るため、開発用の依存でも対象にする
  if (!path || (meta.dev && !/node_modules\/workbox-/.test(path)) || meta.optional || !existsSync(path)) continue;
  const texts = readdirSync(path).filter((f) => /^(licen[cs]e|copying|notice)/i.test(f)).map((f) => readFileSync(join(path, f), 'utf8').trim());
  if (!texts.length) missing.push(`${path} (${meta.license})`);
  out.push('='.repeat(72), `${path.replace(/^.*node_modules\//, '')} ${meta.version}  [${meta.license ?? '不明'}]`, '='.repeat(72), ...(texts.length ? texts : ['（ライセンス文の同梱なし。上記の識別子を参照）']), '');
}
writeFileSync('dist/licenses.txt', out.join('\n'));
console.log(`licenses.txt: ライセンス文なし ${missing.length}件 ${missing.join(', ')}`);

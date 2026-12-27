// CIの工程を順に実行し、所要時間と結果を Job Summary に残す。失敗したら、そこで止まる。
// 使い方: node scripts/ci.mjs <工程> [<工程>...]
import { spawnSync } from 'node:child_process';
import { appendFileSync, rmSync } from 'node:fs';

const STEPS = {
  install: ['依存の取得', 'npm ci --no-audit --no-fund'],
  lint: ['lint', 'npm run lint'],
  typecheck: ['型検査', 'npm run typecheck'],
  test: ['単体テスト', 'npm test'],
  build: ['ビルド', 'npm run build'],
  browser: ['ブラウザの準備', 'npx playwright install chromium'],
  e2e: ['ブラウザテスト', 'npm run test:e2e'],
  clean: ['後片付け', () => ['dist', 'test-results', 'playwright-report', 'artifact.tar'].forEach((d) => rmSync(d, { recursive: true, force: true }))],
};

const names = process.argv.slice(2);
const unknown = names.filter((n) => !Object.hasOwn(STEPS, n));
if (!names.length || unknown.length) {
  console.error(`工程を指定してください（${Object.keys(STEPS).join(', ')}）。不明: ${unknown.join(', ') || 'なし'}`);
  process.exit(2);
}
for (const name of names) {
  const [label, run] = STEPS[name];
  const start = Date.now();
  let code = 0;
  if (typeof run === 'function') run();
  // Windowsの npm は .cmd のため、シェルを通して呼ぶ。コマンドは上の固定の文字列だけ
  else code = spawnSync(run, { stdio: 'inherit', shell: true }).status ?? 1;
  const line = `- ${label}: ${Math.round((Date.now() - start) / 1000)}秒${code ? `（失敗: 終了コード ${code}）` : ''}`;
  console.log(line);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${line}\n`);
  if (code) process.exit(code);
}

import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { PDFDocument } from 'pdf-lib';
import { loadCsv, saved, start, tab } from './helpers';

test('一度開けば、通信なしで起動・読み込み・編集・PDF保存ができる', async ({ page, context }) => {
  await start(page);
  await expect(page.getByText('オフラインでも使えるようになりました')).toBeVisible({ timeout: 40_000 });
  await saved(page);
  await context.setOffline(true);
  await page.reload();
  await page.locator('.project-open').click();
  await loadCsv(page, `名前\n${Array.from({ length: 30 }, (_, i) => `品${i}`).join('\n')}`);
  await tab(page, 'デザイン');
  await page.getByRole('button', { name: '＋テキスト' }).click();
  await page.getByLabel('つなぐ列').selectOption({ label: '名前' });
  await page.getByLabel('フォント', { exact: true }).selectOption({ label: 'Noto Serif JP 太字' });
  await tab(page, 'プレビュー・印刷');
  await expect(page.locator('.page text')).toHaveCount(21);
  const [pdf] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'PDFを保存' }).click()]);
  expect((await PDFDocument.load(readFileSync(await pdf.path()))).getPageCount()).toBe(2);
  // このアプリのキャッシュだけを使う
  const names = await page.evaluate(() => caches.keys());
  expect(names.length).toBeGreaterThan(0);
  for (const n of names) expect(n).toContain('label-print-studio');
});

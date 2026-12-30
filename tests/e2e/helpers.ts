import { expect, type Page } from '@playwright/test';

export async function start(page: Page, url = './'): Promise<void> {
  await page.goto(url);
  await page.getByRole('button', { name: '新しく作る' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'このサイズで作る' }).click();
  await expect(page.getByRole('tab', { name: 'デザイン' })).toBeVisible();
}
export const tab = (page: Page, name: string) => page.getByRole('tab', { name, exact: true }).click();

export async function loadCsv(page: Page, csv: string | Buffer, name = '商品.csv'): Promise<void> {
  await tab(page, 'データ');
  await page.locator('input[type=file][accept*=".csv"]').setInputFiles({ name, mimeType: 'text/csv', buffer: Buffer.from(csv) });
  await page.getByRole('dialog').getByRole('button', { name: /行(を読み込む|に差し替える)/ }).click();
  await expect(page.getByRole('dialog')).toBeHidden();
}
export const saved = (page: Page) => expect(page.locator('.save')).toHaveText('保存済み', { timeout: 10_000 });

export async function drag(page: Page, from: { x: number; y: number }, to: { x: number; y: number }): Promise<void> {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move((from.x + to.x) / 2, (from.y + to.y) / 2, { steps: 4 });
  await page.mouse.move(to.x, to.y, { steps: 4 });
  await page.mouse.up();
}
export async function center(page: Page, selector: string): Promise<{ x: number; y: number }> {
  const b = (await page.locator(selector).first().boundingBox())!;
  return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
}

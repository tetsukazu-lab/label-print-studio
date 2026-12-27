import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join, normalize } from 'node:path';
import type { AddressInfo } from 'node:net';
import { expect, test } from '@playwright/test';
import { saved, start } from './helpers';

const TYPES: Record<string, string> = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.ttf': 'font/ttf', '.webmanifest': 'application/manifest+json' };
const BASE = '/label-print-studio/';

/** ビルド結果を配り、途中から「次の版」に切り替えられるサーバー。配布し直した状態を作る。 */
async function serve() {
  let next = false;
  const server = createServer((req, res) => {
    const path = new URL(req.url ?? '/', 'http://localhost').pathname;
    const name = normalize(path.replace(BASE, '') || 'index.html');
    let body: Buffer;
    try { body = readFileSync(join('dist', name)); } catch { res.writeHead(404).end(); return; }
    if (next && name === 'index.html') body = Buffer.from(body.toString().replace('<html', '<html data-release="next"'));
    if (next && name === 'sw.js') body = Buffer.from(body.toString().replace(/(url:"index\.html",revision:")[^"]+/, '$1next'));
    res.writeHead(200, { 'content-type': TYPES[extname(name)] ?? 'application/octet-stream', 'cache-control': 'no-cache' }).end(body);
  });
  await new Promise<void>((r) => server.listen(0, r));
  return {
    url: `http://localhost:${(server.address() as AddressInfo).port}${BASE}`,
    release: () => { next = true; },
    close: () => { server.closeAllConnections(); server.close(); },
  };
}

test('配布し直しても編集中は古い版のまま使え、「保存して更新」で内容を残して新しい版になる', async ({ page }) => {
  const site = await serve();
  try {
    await start(page, site.url);
    await expect(page.getByText('オフラインでも使えるようになりました')).toBeVisible({ timeout: 40_000 });
    await saved(page);
    site.release();
    await page.reload();
    await page.locator('.project-open').click();
    const button = page.getByRole('button', { name: '保存して更新' });
    await expect(button).toBeVisible({ timeout: 40_000 });
    await expect(page.locator('html')).not.toHaveAttribute('data-release', 'next');

    // 自動保存を待たずに更新しても、直前の編集が残る
    await page.getByRole('button', { name: '＋テキスト' }).click();
    await expect(page.locator('[data-object-id]')).toHaveCount(1);
    await button.click();
    await expect(page.locator('html')).toHaveAttribute('data-release', 'next', { timeout: 20_000 });
    await page.locator('.project-open').click();
    await expect(page.locator('[data-object-id]')).toHaveCount(1);
    await expect(button).toBeHidden();
  } finally {
    site.close();
  }
});

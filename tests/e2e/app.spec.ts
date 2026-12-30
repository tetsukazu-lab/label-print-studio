import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { strToU8, zipSync } from 'fflate';
import { PDFDocument } from 'pdf-lib';
import { center, drag, loadCsv, saved, start, tab } from './helpers';

const CSV = '商品名,番号\nりんご,00123\nみかん,00045\nぶどう,00007\n';
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAYAAABytg0kAAAAFElEQVR4nGP8z8Dwn4GBgYGJAQoAHxcCAk+Uzr4AAAAASUVORK5CYII=', 'base64');

test.beforeEach(async ({ page }) => {
  // どのテストでも、画面のエラーと外部への通信を許さない
  page.on('pageerror', (e) => { throw e; });
  page.on('request', (r) => { if (!/^(http:\/\/localhost:4173|blob:|data:)/.test(r.url())) throw new Error(`外部への通信: ${r.url()}`); });
  await start(page);
});

test('列を線でつなぎ、行を送ると内容が変わり、つながりを外せる', async ({ page }) => {
  await loadCsv(page, CSV);
  await tab(page, 'デザイン');
  await page.getByRole('button', { name: '＋テキスト' }).click();
  await drag(page, await center(page, '[data-column-port] >> nth=1'), await center(page, '[data-object-id]'));
  await expect(page.locator('.canvas text')).toHaveText('00123');
  await page.getByRole('button', { name: '次の行' }).click();
  await expect(page.locator('.canvas text')).toHaveText('00045');
  await expect(page.locator('.links g')).not.toHaveCount(0);
  await page.getByLabel('つながりを表示').uncheck();
  await expect(page.locator('.links')).toHaveCount(0);
  await page.getByLabel('つながりを表示').check();
  await page.getByRole('button', { name: '番号とのつながりを外す' }).click();
  await expect(page.locator('.canvas text')).toHaveText('テキスト');
  await page.getByRole('button', { name: '元に戻す' }).click();
  await expect(page.locator('.canvas text')).toHaveText('00045');
});

test('図形には列をつなげない', async ({ page }) => {
  await loadCsv(page, CSV);
  await tab(page, 'デザイン');
  await page.getByRole('button', { name: '＋四角形' }).click();
  await drag(page, await center(page, '[data-column-port]'), await center(page, '[data-object-id]'));
  await expect(page.getByRole('alert')).toContainText('図形と線には');
});

test('移動・拡縮・回転・複数選択・グループ・元に戻す', async ({ page }) => {
  await page.getByRole('button', { name: '＋四角形' }).click();
  const x = page.getByLabel('左（mm）', { exact: true }), w = page.getByLabel('幅（mm）', { exact: true });
  const [x0, w0] = [Number(await x.inputValue()), Number(await w.inputValue())];
  const c = await center(page, '[data-object-id]');
  await page.keyboard.down('Alt');
  await drag(page, c, { x: c.x + 60, y: c.y + 40 });
  await page.keyboard.up('Alt');
  await expect.poll(async () => Number(await x.inputValue())).toBeGreaterThan(x0 + 3);
  const h = await center(page, '[data-handle="1,0"]');
  await drag(page, h, { x: h.x + 50, y: h.y });
  await expect.poll(async () => Number(await w.inputValue())).toBeGreaterThan(w0 + 3);
  // 1回のドラッグは1回で戻る
  await page.getByRole('button', { name: '元に戻す' }).click();
  await expect(w).toHaveValue(String(w0));
  const r = await center(page, '[data-handle="rotate"]'), o = await center(page, '[data-object-id]');
  await page.keyboard.down('Shift');
  await drag(page, r, { x: o.x + 150, y: o.y });
  await page.keyboard.up('Shift');
  await expect(page.getByLabel('回転（度）')).toHaveValue('90');

  await page.getByRole('button', { name: '＋楕円' }).click();
  await page.locator('.canvas svg').first().focus();
  await page.keyboard.press('Control+a');
  await page.getByRole('button', { name: 'グループ化' }).click();
  await page.keyboard.press('Escape');
  await page.locator('[data-object-id]').last().click();
  await expect(page.getByText('2個を選択中です')).toBeVisible();
  await page.keyboard.press('Control+d');
  await expect(page.locator('[data-object-id]')).toHaveCount(4);
  await page.keyboard.press('Delete');
  await expect(page.locator('[data-object-id]')).toHaveCount(2);
});

test('Shift_JISのCSVとExcelを読み、差し替えで足りない列を知らせて出力を止める', async ({ page }) => {
  const sjis = Buffer.from([0x95, 0x69, 0x96, 0xbc, 0x2c, 0x61, 0x0a, 0x93, 0xfa, 0x96, 0x7b, 0x2c, 0x30, 0x31, 0x0a]); // 品名,a / 日本,01
  await loadCsv(page, sjis);
  await expect(page.getByRole('gridcell', { name: '日本' })).toBeVisible();
  await expect(page.getByRole('gridcell', { name: '01' })).toBeVisible();
  await tab(page, 'デザイン');
  await page.getByRole('button', { name: '＋テキスト' }).click();
  await page.getByLabel('つなぐ列').selectOption({ label: '品名' });

  await tab(page, 'データ');
  const M = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"';
  const xlsx = zipSync({
    'xl/workbook.xml': strToU8(`<workbook ${M} xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="A" sheetId="1" r:id="r1"/><sheet name="B" sheetId="2" r:id="r2"/></sheets></workbook>`),
    'xl/_rels/workbook.xml.rels': strToU8('<Relationships><Relationship Id="r1" Target="worksheets/s1.xml"/><Relationship Id="r2" Target="worksheets/s2.xml"/></Relationships>'),
    'xl/worksheets/s1.xml': strToU8(`<worksheet ${M}><sheetData><row r="1"><c r="A1" t="str"><v>別の列</v></c></row><row r="2"><c r="A2" t="str"><v>x</v></c></row></sheetData></worksheet>`),
    'xl/worksheets/s2.xml': strToU8(`<worksheet ${M}><sheetData><row r="1"><c r="B1" t="str"><v>品名</v></c></row><row r="2"><c r="A2"><v>1</v></c><c r="B2" t="str"><v>戻った</v></c></row></sheetData></worksheet>`),
  });
  const input = page.locator('input[type=file][accept*=".csv"]');
  await input.setInputFiles({ name: 'b.xlsx', mimeType: 'application/zip', buffer: Buffer.from(xlsx) });
  await expect(page.getByRole('dialog').getByRole('alert')).toContainText('品名');
  // 取り消せば何も変わらない
  await page.getByRole('dialog').getByRole('button', { name: 'キャンセル' }).click();
  await expect(page.getByRole('gridcell', { name: '日本' })).toBeVisible();
  await input.setInputFiles({ name: 'b.xlsx', mimeType: 'application/zip', buffer: Buffer.from(xlsx) });
  await page.getByRole('dialog').getByRole('button', { name: /差し替える/ }).click();
  await tab(page, 'プレビュー・印刷');
  await expect(page.getByRole('alert')).toContainText('列「品名」が表にありません');
  await expect(page.getByRole('button', { name: 'PDFを保存' })).toBeDisabled();

  await tab(page, 'データ');
  await input.setInputFiles({ name: 'b.xlsx', mimeType: 'application/zip', buffer: Buffer.from(xlsx) });
  await page.getByLabel('シート').selectOption({ label: 'B' });
  await expect(page.getByText('つながっている列はすべて見つかりました')).toBeVisible();
  await page.getByRole('dialog').getByRole('button', { name: /差し替える/ }).click();
  await tab(page, 'プレビュー・印刷');
  await expect(page.locator('.page text')).toHaveText('戻った');
});

test('表をキーボードで編集し、貼り付け・並べ替え・絞り込みができる', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await loadCsv(page, CSV);
  await page.getByRole('gridcell', { name: 'りんご' }).click();
  await page.keyboard.type('青りんご');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('gridcell', { name: '青りんご' })).toBeVisible();
  await expect(page.getByLabel('2行目 商品名')).toBeFocused();

  await page.evaluate(() => navigator.clipboard.writeText('桃\t001\r\n梨\t002\r\n柿\t003'));
  await page.keyboard.press('Control+v');
  await expect(page.locator('.count')).toContainText('印刷 4行');
  await expect(page.getByRole('gridcell', { name: '003' })).toBeVisible();

  await page.getByRole('button', { name: '番号の操作' }).click();
  await page.getByRole('menuitem', { name: '降順に並べ替え' }).click();
  await expect(page.locator('.tr').first()).toContainText('青りんご');
  await page.getByLabel('絞り込む文字').fill('梨');
  await expect(page.locator('.tr')).toHaveCount(1);
  await expect(page.locator('.count')).toContainText('表示 1行 / 印刷 4行');
  await tab(page, 'プレビュー・印刷');
  await expect(page.locator('.big')).toContainText('4行 → 4枚・1ページ');
});

test('画像を名前で差し込み、書き出したファイルから元どおりに戻せる', async ({ page }) => {
  await loadCsv(page, '写真\na.png\nb.png\n');
  await tab(page, '画像・フォント');
  const images = page.locator('input[type=file][accept*=".png"]');
  await images.setInputFiles([
    { name: 'a.png', mimeType: 'image/png', buffer: PNG },
    { name: '危険.svg', mimeType: 'image/svg+xml', buffer: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1"><script/></svg>') },
  ]);
  await expect(page.getByRole('alert')).toContainText('<script> を含むSVGは使えません');
  await tab(page, 'デザイン');
  await page.getByRole('button', { name: '＋画像' }).click();
  await page.getByLabel('つなぐ列').selectOption({ label: '写真' });
  await tab(page, 'プレビュー・印刷');
  await expect(page.locator('.issues.error')).toContainText('2行目 「画像」画像「b.png」が取り込まれていません');
  await tab(page, '画像・フォント');
  await images.setInputFiles({ name: 'b.png', mimeType: 'image/svg+xml', buffer: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 4 2"><rect width="4" height="2" fill="red"/></svg>') });
  await expect(page.locator('.tiles li')).toHaveCount(2);
  await tab(page, 'プレビュー・印刷');
  await expect(page.locator('.page image')).toHaveCount(2);
  const [pdf] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'PDFを保存' }).click()]);
  expect((await PDFDocument.load(readFileSync(await pdf.path()))).getPageCount()).toBe(1);

  const [file] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: '書き出す' }).click()]);
  expect(file.suggestedFilename()).toBe('新しいラベル.labelproj');
  const buffer = readFileSync(await file.path());
  await page.getByRole('button', { name: '← 一覧' }).click();
  await page.locator('input[accept*=".labelproj"]').setInputFiles({ name: 'x.labelproj', mimeType: 'application/zip', buffer });
  await tab(page, 'プレビュー・印刷');
  await expect(page.locator('.page image')).toHaveCount(2);
  await expect(page.locator('.issues.error')).toHaveCount(0);
  await page.getByRole('button', { name: '← 一覧' }).click();
  await expect(page.locator('.projects li')).toHaveCount(2);
});

test('自動保存され、開き直しても残る。別のタブの変更は上書きしない', async ({ page, context }) => {
  await page.getByLabel('プロジェクト名').fill('在庫ラベル');
  await page.getByRole('button', { name: '＋テキスト' }).click();
  await saved(page);
  await page.reload();
  await page.locator('.project-open', { hasText: '在庫ラベル' }).click();
  await expect(page.locator('[data-object-id]')).toHaveCount(1);

  const other = await context.newPage();
  await other.goto('./');
  await other.locator('.project-open', { hasText: '在庫ラベル' }).click();
  await other.getByRole('button', { name: '＋四角形' }).click();
  await saved(other);
  await page.getByRole('button', { name: '＋楕円' }).click();
  await expect(page.getByRole('alert')).toContainText('別のタブ');
  await page.getByRole('button', { name: '別のプロジェクトとして保存' }).click();
  await saved(page);
  await page.getByRole('button', { name: '← 一覧' }).click();
  await expect(page.locator('.projects li')).toHaveCount(2);
});

test('用紙の設定で枚数が変わり、無理な値は理由を示して止める', async ({ page }) => {
  await tab(page, '用紙');
  await expect(page.locator('.page-area [role=status]')).toContainText('3列×8行＝24枚');
  await page.getByLabel('列数').fill('4');
  await page.getByLabel('列数').press('Enter');
  await expect(page.locator('.page-area [role=status]')).toContainText('4列×8行＝32枚');
  await expect(page.locator('.page-area [role=status]')).toContainText('47.5');
  await page.getByLabel('横の間隔（mm）').fill('100');
  await page.getByLabel('横の間隔（mm）').press('Enter');
  await expect(page.getByRole('alert')).toContainText('0以下');
  await page.getByRole('button', { name: '元に戻す' }).click();
  await page.getByLabel('横の間隔（mm）').fill('-1');
  await page.getByLabel('横の間隔（mm）').press('Enter');
  await expect(page.getByText('0以上500以下の数値を入力してください')).toBeVisible();
});

test('最初に用紙を選ぶとラベルのサイズが決まり、無理なサイズでは作れない', async ({ page }) => {
  await page.getByRole('button', { name: '← 一覧' }).click();
  await expect(page.locator('.projects li')).toHaveCount(1);
  const dialog = page.getByRole('dialog'), status = dialog.getByRole('status'), create = dialog.getByRole('button', { name: 'このサイズで作る' });
  await page.getByRole('button', { name: '新しく作る' }).click();
  await expect(dialog.getByRole('radio', { name: 'A4' })).toBeChecked();
  await expect(status).toContainText('63.33×34.63mm');
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(page.locator('.projects li')).toHaveCount(1); // やめたときは何も残らない

  await page.getByRole('button', { name: '新しく作る' }).click();
  await dialog.getByText('A5', { exact: false }).click();
  await dialog.getByLabel('向き').selectOption('l');
  await dialog.getByLabel('列数').fill('2');
  await dialog.getByLabel('行数').fill('4');
  await dialog.getByLabel('行数').press('Enter');
  await expect(status).toContainText('95×32mm'); // (210-20)/2, (148-20)/4
  await dialog.getByLabel('決め方').selectOption('size');
  await dialog.getByLabel('ラベルの幅（mm）').fill('191');
  await dialog.getByLabel('ラベルの幅（mm）').press('Enter');
  await expect(dialog.getByRole('alert')).toContainText('収まりません');
  await expect(create).toBeDisabled();
  await dialog.getByLabel('ラベルの幅（mm）').fill('50');
  await dialog.getByLabel('ラベルの幅（mm）').press('Enter');
  await create.click();
  await expect(page.locator('.zoom')).toContainText('50 × 32 mm');
  await tab(page, '用紙');
  await expect(page.getByLabel('サイズ', { exact: true })).toHaveValue('A5');
  await expect(page.getByLabel('向き')).toHaveValue('l');
  await expect(page.locator('.page-area [role=status]')).toContainText('3列×4行＝12枚');
});

test('デザイン画面で画像とフォントを登録し、そのまま使える', async ({ page }) => {
  await loadCsv(page, CSV);
  await tab(page, 'デザイン');
  const props = page.getByLabel('設定', { exact: true });
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 4 2"><rect width="4" height="2" fill="red"/></svg>';
  // 何も選んでいないとき：登録してから、押して置く
  await props.locator('input[accept*=".png"]').setInputFiles([{ name: '横長.svg', mimeType: 'image/svg+xml', buffer: Buffer.from(svg) }]);
  await props.getByRole('button', { name: '横長.svgをラベルに置く' }).click();
  await expect(page.getByLabel('幅（mm）', { exact: true })).toHaveValue('20');
  await expect(page.getByLabel('高さ（mm）', { exact: true })).toHaveValue('10');
  await expect(page.locator('.canvas image')).toHaveCount(1);

  // 画像の枠を選んでいるとき：登録と割り当てが一度に済み、1回で戻る
  await page.getByRole('button', { name: '＋画像' }).click();
  await props.locator('input[accept*=".png"]').setInputFiles({ name: 'a.png', mimeType: 'image/png', buffer: PNG });
  await expect(page.locator('.canvas image')).toHaveCount(2);
  await expect(page.getByLabel('画像', { exact: true }).locator('option:checked')).toHaveText('a.png');
  await page.getByRole('button', { name: '元に戻す' }).click();
  await expect(page.locator('.canvas image')).toHaveCount(1);
  await expect(page.getByLabel('画像', { exact: true }).locator('option')).toHaveCount(2);
  // 登録済みと同じファイルを選んでも、二重にならずに使える
  await props.locator('input[accept*=".png"]').setInputFiles({ name: '横長.svg', mimeType: 'image/svg+xml', buffer: Buffer.from(svg) });
  await expect(page.locator('.canvas image')).toHaveCount(2);
  await expect(page.getByLabel('画像', { exact: true }).locator('option')).toHaveCount(2);

  // フォント：確認するまで登録できず、登録するとそのテキストに使われる
  await page.getByRole('button', { name: '＋テキスト' }).click();
  const font = props.locator('input[accept*=".ttf"]');
  await font.setInputFiles({ name: '壊れた.ttf', mimeType: 'font/ttf', buffer: Buffer.from('x') });
  await page.getByLabel('PDFへの埋め込みと印刷が許可されている').check();
  await page.getByRole('button', { name: '登録する', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('壊れた.ttf');
  await font.setInputFiles({ name: '見出し.ttf', mimeType: 'font/ttf', buffer: readFileSync('node_modules/@expo-google-fonts/noto-sans-jp/900Black/NotoSansJP_900Black.ttf') });
  await expect(page.getByRole('button', { name: '登録する', exact: true })).toBeDisabled();
  await page.getByLabel('PDFへの埋め込みと印刷が許可されている').check();
  await page.getByRole('button', { name: '登録する', exact: true }).click();
  await expect(page.getByLabel('フォント', { exact: true }).locator('option:checked')).toHaveText('見出し.ttf');
  await expect(page.locator('.canvas text')).toHaveCSS('font-family', /user-/);

  await saved(page);
  await page.reload();
  await page.locator('.project-open').click();
  await expect(page.locator('.canvas image')).toHaveCount(2);
  await tab(page, 'プレビュー・印刷');
  await expect(page.locator('.issues.error')).toHaveCount(0);
  const [pdf] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'PDFを保存' }).click()]);
  expect((await PDFDocument.load(readFileSync(await pdf.path()))).getPageCount()).toBe(1);
});

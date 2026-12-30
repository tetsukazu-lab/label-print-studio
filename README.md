# ラベル印刷スタジオ / Label Print Studio

普通紙向けのラベルを自由に作り、Excel・CSVの全行を差し込んで用紙に並べ、PDFや印刷で出力するPC向けのオフラインPWA。データはブラウザの中だけに保存し、外部へ送信しない。

現状: 0.1.0 を公開中（https://tetsukazu-lab.github.io/label-print-studio/ ）。印刷とコードの読み取りなど、実機での受入試験は未実施。

## 使い方

1. 「新しく作る」で用紙を選び、列数・行数か寸法でラベルのサイズを決める。
2. 「データ」でExcelかCSVを読み込む。1行が1枚のラベルになる。
3. 「デザイン」で文字や画像、コードを置き（画像とフォントは右側の欄で登録できる）、列の右端の●をつなぎたい物までドラッグする。
4. 必要なら「用紙」でサイズ、間隔、裁断線を変える。
5. 「プレビュー・印刷」で内容を確かめ、PDFを保存するか印刷する。倍率は「実際のサイズ（100%）」にする。

## 開発

Node.js 22.12 以上。

```bash
npm ci
npm run dev        # 開発用サーバー
npm run lint && npm run typecheck && npm test
npm run build && npm run test:e2e   # ブラウザテスト（初回は npx playwright install chromium）
```

| 場所 | 内容 |
|---|---|
| `src/domain` | データの形、面付け、表の操作（画面に依存しない） |
| `src/render` | 共通の描画モデル、文字組み、コード、SVGとPDFへの出力 |
| `src/io` | CSV、Excel、画像、プロジェクトファイル、IndexedDB |
| `src/state` `src/ui` | 編集の状態と画面 |

## 文書

- [設計書](docs/design.md) / [技術選定](docs/adr/0001-technology-choices.md)
- [受入試験](docs/acceptance-test.md) / [配布の手順](docs/release.md) / [環境設定の記録](docs/environment-setup.md)
- [開発ルール](AGENTS.md) / [変更履歴](CHANGELOG.md)

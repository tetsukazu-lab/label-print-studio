# ラベル印刷スタジオ — 設計書
2026-12-27 / 0.1.0 の実装に合わせて更新。日本語名は暫定。技術の選定理由と測定値は [ADR 0001](adr/0001-technology-choices.md)。

## 1. 要件と対象範囲
普通紙に印刷し裁断するPC向けアプリ。単一ラベルを自由配置で設計し、表の全データ行を1行1ラベルとして面付けする。並べ替え順で印刷し、フィルターは表示・編集のみ（印刷件数を明示）。個別選択印刷、部数列、複数列結合・数式、専用プリンター、印刷位置・倍率補正、スマホ・タブレット、クラウド同期、認証、バックエンドは対象外。
Windows/macOS/LinuxのChrome/Edgeを優先候補、Firefox/Safariは検証後判断。1280×720を最低目標（暫定）。マウス・キーボード操作。

## 2. アーキテクチャ
```mermaid
flowchart TD
  A[GitHub Pages] --> B[PC PWA]
  B --> C[ラベル編集]
  B --> D[表編集]
  C --> E[共通描画モデル]
  D --> E
  E --> F[差し込み・面付け]
  F --> G[プレビュー・PDF・印刷]
  B <--> H[(IndexedDB)]
  B <--> I[プロジェクトZIP]
  B <--> J[Service Worker]
```
React/TypeScript/Vite、自作のSVGエディターと表、Papa Parse、fflate、numfmt、bwip-js、pdf-lib、Dexie.js、vite-plugin-pwaを採用。編集画面・プレビュー・PDFは同じ描画モデル（`src/render/scene.ts`）から描く。エディター固有形式を正本にせず独立したドメインモデルを保持。単一Webアプリのため単一パッケージを暫定採用。データ処理・資産はローカルのみ。外部CDNや解析サービスに依存しない。

## 3. 画面・編集
- プロジェクト一覧：新規、再開、複製、インポート・エクスポート。
- デザイン：単一ラベルのテキスト、画像、図形、線、QR、バーコード。移動、サイズ、回転、重なり順、複数選択、整列、均等配置、グループ化、グリッド、スナップ、スマートガイド。ロック・コピー・複製・Undo/Redo（100回）も備える。
- 表：Excel/CSV読み込み、シート選択、表入力・セル編集、行列追加削除・列名変更、複数セル貼付、検索・置換・ソート・フィルター。元ファイルは変更しない。UTF-8/Shift_JIS、先頭ゼロ、重複・空列名、空行、値はすべて文字列で持つ。Excelは表示値を取り出し、数式は保存済みの計算結果を使う（計算しない）。.xlsxのみ対応し.xlsは案内を出して断る。重複・空の列名には別名を付け、全体が空の行は除いて件数を示す。上限は10,000行・200列（暫定）。CSV数式は実行しない。
- 紐付け：列とオブジェクトをドラッグまたは接続線で指定。線表示切替、解除、同じ列から複数オブジェクトへの接続。1オブジェクト1列。行選択で単体プレビュー更新。差し替えは列名で再解決し不足・重複は明示、勝手に別列へ結び付けない。
- 用紙設定：サイズ、方向、余白、ラベルサイズ、間隔、裁断線。
- 独立プレビュー：単体・全用紙、ページ移動、ズーム、件数、エラー、PDF保存・印刷。編集ガイド・接続線は出力しない。

## 4. 面付け・描画
A4を基本とし、A3/A5/B4/B5（JIS）/任意サイズに対応。上下左右余白、縦横間隔を独立指定。mmまたは行列数指定を切替。利用可能幅 W=紙幅-左右余白、高さ H=紙高-上下余白。固定ラベル幅 w、横間隔 g の列数 floor((W+g)/(w+g))、行も同様。列数 c 指定時 w=(W-(c-1)g)/c。正の寸法、非負余白・間隔、1行1列以上を検証。座標はmm、内部精度を維持し表示のみ0.1mm丸め（暫定）。行優先で配置、ページ容量=行×列。最終ページは余剰ラベルを印刷しない。左上寄せと中央配置を選べる。ラベル変更時はオブジェクト寸法維持または比例拡縮を選択し、はみ出し警告とUndo。QRは縦横比を維持。
裁断線、装飾枠、トンボは独立設定。線幅・色・線種、装飾枠の角丸・二重線・内側余白を検討。ゼロ間隔の共有線は重複描画しない。
テキストはオブジェクト単位で折返し、縮小、切詰め、警告を選択。最小文字サイズ、揃え、行間、字間を設定。無断切詰め禁止。禁則処理と英単語単位の折返しを行う。Noto Sans/Serif JPを内蔵し、TTF/OTFを追加できる（埋込許諾を確認、可変フォントは不可）。TrueTypeは埋め込み、CFF形式のOTFは輪郭で描く。フォントにない文字は出力を止める。
画像は固定または表のファイル名によりローカル一括取り込み画像を差し込む。PNG/JPEG/WebP/SVG、縦横比、回転、切抜き、透明度、配置順、fit/crop/stretch。ファイル名は大文字小文字を区別しない。欠落・重複ファイル名を検出。SVGはPDFでは長辺2400pxの画像にする。外部URLは対象外。SVGは安全化し外部参照・スクリプトを拒否。
コード形式：QR、Code128、Code39、JAN13/8、ITF、DataMatrix、PDF417、GS1-128、GS1 DataMatrix。形式別文字・長さ・チェック桁・GS1 AI/FNC1、クワイエットゾーン、最小モジュールを検証。人間可読文字、QR誤り訂正、回転・色・サイズ設定。実機読取試験必須。
PDFは物理寸法をmm×72/25.4でptに変換。文字・図形・コードは可能な限りベクトル、画像は適切な解像度。共通描画モデルからプレビューとPDFを生成。ブラウザ印刷はPDFを使用し実際のサイズ100%を案内。プリンター非印字領域は利用者確認。欠落紐付け・不正コード・欠落画像・不正面付けは出力停止、文字溢れは設定に従う。

## 5. データモデル・保存
論理モデル（正本は `src/domain/types.ts`）：Project(id,name,schemaVersion,createdAt,updatedAt)、Label(widthMm,heightMm,objects)、Object(id,type,xMm,yMm,widthMm,heightMm,rotation,style,content,assetId)、Column(id,name)、Row(id,values: columnId→string)、Binding(objectId,columnId,columnName)、Paper(widthMm,heightMm,margins,gaps,layoutMode,rows,columns,marks)、Asset(id,kind,name,mime,hash,bytes)。内部列IDで改名を追跡、差し替え時のみ一意の列名で再解決。UTC時刻。表の並び順は永続化。
IndexedDBにプロジェクトと資産をトランザクション保存、失敗通知、複数タブ競合検出。資産はハッシュで重複を除く。保存領域削除・容量不足に備えバックアップを案内。
.labelproj はZIP形式：manifest.json（formatVersion、資産一覧）、design.json、data.json、print-settings.json、assets/。読込時はスキーマ、参照、サイズ、パス、ZIP展開上限を検証。未知の将来版を拒否し既存データを上書きしない。差し替えは確認後に一括更新。フォントは再配布許諾のあるもののみ同梱。形式変更は移行試験を伴う。

## 6. PWA・運用・セキュリティ
初回オンライン取得後はインストール、再起動、編集、ファイル読み込み、PDF・印刷をオフラインで実施。アプリ資産・フォントを事前キャッシュ。更新は保存後に適用し、旧版キャッシュとデータ移行を管理。GitHub Pagesのリポジトリ配下base/scopeを設定。同一originの他アプリとIndexedDB名・キャッシュを分離。CSP等の適用可能範囲、入力サニタイズ、依存監査、巨大入力制限を確認。利用者データを外部送信しない。保存データは暗号化を保証しない。
GitHub Actions Self-hosted Linux、RUNNER_LABELSで実環境指定、GitHub-hostedへの自動切替なし。PRでlint/typecheck/Vitest/Playwright/build、正式配布は承認後の信頼済みmain。外部PR隔離、AI開発ユーザーとRunner認証分離、時間計測。通常Artifactなし。Pages配布に必要な一時Artifactは共通ルールの例外として理由と1日保持を検証。private repoのPages利用条件と公開範囲は [環境設定の記録](environment-setup.md) を参照。承認前の変更・課金・公開は禁止。SemVer、版表示、CHANGELOG、PRリリースノート、GitHub Releasesは共通ルール準拠。

## 7. テスト・受入・ロードマップ
先行技術検証→基盤→ドメイン/面付け→編集・表→紐付け→資産/コード→保存→PDF→PWA→統合受入→承認後配布。正常・境界・異常、入力破損、容量不足、差し替え、オフライン更新、復元、印刷件数・寸法・日本語・コード読取を試験。実プリンターで定規測定、裁断、コードスキャン、PCブラウザで操作確認。許容寸法誤差・最大行数/資産量・応答時間の暫定値はADR 0001、利用者の確認項目は [受入試験](acceptance-test.md)。CI成功と実機受入を区別。
共通ルール正本：https://github.com/tetsukazu-lab/development-rules/blob/main/AGENTS.md （2026-12-13.1）
初期設定手順：https://github.com/tetsukazu-lab/development-rules/blob/main/docs/new-project-setup.md

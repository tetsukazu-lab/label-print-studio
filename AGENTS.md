# AGENTS.md — 共通AI開発ルール
<!-- common-rules revision: 2026-12-13.1 -->
適用対象: tetsukazu-lab Organization 配下のAI・開発者のみ。個人リポジトリ tetsukazu/* は対象外。共通ルールの正本は tetsukazu-lab/development-rules の AGENTS.md（https://github.com/tetsukazu-lab/development-rules/blob/main/AGENTS.md）。Organization内の対象リポジトリに共通部分を同期する。固有ルールは末尾または既存文書に保持する。既存仕様と衝突する場合は移行課題として記録し、動作・契約を勝手に変更しない。

## 設計・開発
- 人間は要求・重要な意思決定・受入確認、AIは要求整理、設計、実装、自動テスト、文書、PR、CI、配布確認を担当する。最も単純な必要十分の構成を優先し、不要な依存やリファクタリングを避ける。
- 着手前に README、既存指示書、docs、関連Issueを確認。Issueに目的、範囲、受入条件、テスト観点、優先順位、依存を記録し、重複を避ける。小さな論理単位に分割する。
- 日本語名・英語名を定義。新規リポジトリ名は小文字の英数字を基本とする。複数コンポーネントはモノレポを基本とし apps/android、apps/web、apps/server、apps/windows 等を必要に応じて使う。既存構成を無断で移動しない。
- Android applicationId と基本パッケージは link.iwa.<appname>。既存の applicationId は維持する。署名鍵は下記の共通化・移行ルールに従う。
- README.md、AGENTS.md、CHANGELOG.md、docs/、重要な判断は docs/adr/。仕様の正本は最新版の設計書、過去はGit履歴。仕様変更はコードと文書を同一PRで更新。CLAUDE.md 等は共通ルールを参照し固有指示を保持する。

- 新規プロジェクトは [新規プロジェクト開発標準手順](https://github.com/tetsukazu-lab/development-rules/blob/main/docs/new-project-setup.md) に従う。環境構築はPowerShell・公式CLI・管理APIを優先し、計画・参照確認と書込みを分け、必要なサービスのみ準備する。初期設定・非配布検証と正式リリースを分離する。秘密値入力・課金・重要な権限変更等は利用者の承認または操作を求める。

## Git・マージ
- main（既存の master 等のデフォルトブランチを含む）への直接pushは禁止。作業ブランチとPRを必須とする。1コミット1目的、Conventional Commits（feat(android): 検索機能を追加する 等）、原則日本語。強制push・履歴改変・破壊的resetは禁止（明示承認時のみ）。
- Squash Merge を標準とし、マージ後は作業ブランチを削除する。必須CI成功、最新ベースとの競合なし、受入条件、テスト、仕様書、採番、秘密情報、必要なレビューを確認してAIが自動マージしてよい。必要な承認や保護を迂回しない。
- データ削除・破壊的移行、認証認可・暗号・署名鍵の重大変更、外部送信拡大、継続費用発生、互換性破壊は事前承認必須。CI未実行・失敗・未確認は成功扱いしない。テストを無効化して通さない。
- PRには目的、変更、関連Issue、仕様・セキュリティ・データへの影響、テスト結果、バージョン、リリースノート、受入確認を記載。

## バージョン・リリース
- アプリ別に MAJOR.MINOR.PATCH。互換性破壊はMAJOR、後方互換の機能追加・大幅改善はMINOR、修正・軽微改善・性能改善はPATCH。複数変更は最大区分。配布する内部変更もPATCH。文書/AI指示のみや配布不要なCI設定変更は採番しない。
- 変更したアプリだけ、1 PR につき最終段階で1回採番。Android versionName は上記、versionCode は単調増加・原則+1（計算式にしない）。配布済み番号を異なる成果物に再利用しない。Web/Server は package.json 等の標準設定とロックファイルを同期。既存番号を継承。
- マージ直前に最新ベースで再採番しCI再実行、同一アプリのマージ・配布を直列化する。配布失敗時は同一成果物の再実行と修正後の新規リリースを区別。
- アプリ内の設定/情報画面、Webのフッター等でバージョン表示、Serverはバージョン確認API等。可能なら該当リリースノートへの導線（非公開の場合は閲覧可能な方法）。
- 標準はPRマージ時に自動リリース、タグ pr-<PR番号>、PR本文の ## リリースノート が唯一の生成元。CHANGELOG.mdへ履歴を蓄積。日本語・利用者目線で概要、新機能、改善、修正、既知の問題、テスター確認、必要な操作（再ログイン等は冒頭）を記述。空節・内部実装・秘密値は除外。
- GitHub Releases と Android の Firebase App Distribution の両方に同一アプリ・同一バージョンのノートを自動反映する。モノレポは対象アプリ別の節を抽出。欠落・空のノートは配布前に失敗させる。WindowsはGitHub Releases、Web/Serverは既存の指定環境。Androidは承認済みの有効な鍵で署名済みAPK。変更対象外は配布しない。
- 片側のみ成功したら部分成功として報告し、同一成果物の再実行で重複・巻戻しを防ぐ。既存のタグ起点方式は動作確認を伴う移行PRで切替し、それまでは既存の方式を保持。

## CI/CD
- 正式ビルド、静的解析、テスト、パッケージ化、配布・デプロイは GitHub Actions、デフォルトは **Self-hosted Runner**。RUNNER_LABELS（JSON配列）で指定。例: `runs-on: ${{ fromJSON(vars.RUNNER_LABELS || '["self-hosted","windows","x64"]') }}`（Windows対応ジョブの場合）。Linux/OS別ジョブは実際の要件に合わせる。GitHub-hostedは明示的指定のみ、自動フォールバック禁止。
- SDK/JDK・キャッシュ再利用、ジョブ別チェックアウト・作業領域、署名鍵・認証情報・一時ファイルの後処理、信頼できないPRの隔離。OS/シェル/Docker/ツールを確認して移行する。ビルド・テスト・署名・配布の時間を記録。変更対象および依存に絞る。軽量ローカル検証は固有ルールの範囲で可、正式ビルド/デプロイをAIセッションから直接行わない。

- [CI保存容量ゼロ運用標準](https://github.com/tetsukazu-lab/development-rules/blob/main/docs/ci-storage-policy.md) に従い、通常CIのActions Artifactアップロード・ダウンロードを原則禁止。PR成果物は保存しない。必要な手動成果物は信頼済みセルフホストPCの専用ローカルフォルダに実行ID別で保存し、7日経過した管理対象だけ清掃する。正式配布はGitHub Releases/Firebase等へ直接置き二重保存しない。ジョブ間は同一ジョブを優先し、同一PC保証のないローカル共有は禁止。例外Artifactは理由を記録し retention-days: 1（復旧必須の非CIバックアップは代替検証まで保全）。関連修正をレビュー可能な単位で1 PRにまとめ、不要なCIを減らす。テスト・承認は省略しない。

## 設定名・秘密情報
- GitHub Secrets、Variables、環境変数は UPPER_SNAKE_CASE。同一用途は同一名称、アプリ名接頭辞は原則不要。必要なものだけ使用し、設定ファイルの正本と二重管理しない。名称、型、用途、必須/任意、設定先、既定値を文書化（.env.example に秘密値を入れない）。
- Androidリリース署名鍵のみ tetsukazu-lab 内で共通化する。それ以外のSecrets（Firebase/GCP/WIF/DB等）はアプリ・リポジトリ別に個別管理し、Organization全体の共通化はしない。既存WIF/Secret Manager等を維持し、不必要なサービスアカウント鍵を発行しない。ログ・Git・Issue・PR・ノートへの秘密情報出力禁止。google-services.jsonの扱いは既存方針。
- 標準Secrets: ANDROID_KEYSTORE_BASE64, ANDROID_KEYSTORE_PASSWORD, ANDROID_KEY_ALIAS, ANDROID_KEY_PASSWORD, ANDROID_DEBUG_KEYSTORE_BASE64, GOOGLE_SERVICES_JSON_BASE64（保管が必要な場合）, FIREBASE_SERVICE_ACCOUNT_JSON（鍵認証時のみ）, GOOGLE_CLIENT_SECRET（機密クライアントのみ）, GOOGLE_MAPS_API_KEY（秘密として管理する場合）, MONGODB_URI, MONGODB_TEST_URI, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, CLOUDFLARE_API_TOKEN。
- 標準Variables: RUNNER_LABELS, JAVA_VERSION, NODE_VERSION, FLUTTER_VERSION, PYTHON_VERSION, FIREBASE_TOOLS_VERSION（既存のバージョン定義優先）、FIREBASE_PROJECT_ID, FIREBASE_ANDROID_APP_ID, FIREBASE_WEB_APP_ID, FIREBASE_API_KEY（公開用）, FIREBASE_AUTH_DOMAIN, FIREBASE_STORAGE_BUCKET, FIREBASE_MESSAGING_SENDER_ID, FIREBASE_TESTER_GROUPS, FIREBASE_HOSTING_SITE, GCP_PROJECT_ID, GCP_REGION, GCP_WIF_PROVIDER, GCP_DEPLOY_SERVICE_ACCOUNT, GCP_RUNTIME_SERVICE_ACCOUNT, GCP_ARTIFACT_REGISTRY_REPOSITORY, CLOUD_RUN_SERVICE, APP_NAME, APP_NAME_JA, ANDROID_APPLICATION_ID, API_BASE_URL, STORAGE_API_URL, GOOGLE_WEB_CLIENT_ID, MONGODB_DATABASE, CLOUDFLARE_ACCOUNT_ID, R2_BUCKET_NAME。公開用フロントエンド変数には必要なフレームワーク接頭辞（VITE_等）を付けてマッピング。秘密値を公開ビルドに入れない。
- 未設定の必須変数は名前と理由のみ報告。移行は新名称設定→参照変更（必要なら旧名称フォールバック）→CI/配布確認→旧名称廃止。Secretsの登録済み値は読み出せないため、所有者による再登録が必要な場合は手順を報告。既存環境・認証を壊さない。

## Firebase/GCP課金管理
- 管理対象の既存・新規・手動作成・後日課金有効化を含む全Firebase/GCPプロジェクトは [課金管理標準](https://github.com/tetsukazu-lab/development-rules/blob/main/docs/billing-policy.md) に従う。無料プラン（FirebaseはSpark）を優先し、Blaze・請求先紐付けは利用者承認後のみ。
- 課金有効の各プロジェクトに個別月次予算1,000 JPY（実績50/80/100%通知）と、Firebase対応4サービス（AI Logic、App Hosting、Cloud Functions、Extensions）のサービス別Spend Cap各1,000 JPYを必須とする。一般GCPは利用する対応サービスを確認する。既存のより低い上限は維持し、引上げ・非JPY・例外・利用停止解除は無断で行わない。
- 課金有効化直後、有料リソース作成・稼働・正式配布の前に設定・API再取得検証を行い、docs/environment-setup.md に記録。未設定・未確認のまま進めない（承認済み例外を除く）。予算は通知であり、Spend Capもサービス限定・反映遅延があるため、請求額1,000円の保証ではない。非対応サービスには利用量・アクセス制限を検討する。
- 承認済み請求先の全プロジェクトとFirebase一覧を定期監査し、漏れ・超過設定・取得失敗を検出する（日次自動化を目標、未実装は明記）。自動修正は承認済み範囲のみ。課金の自動無効化・利用停止の解除・無断IAM変更は禁止。例外は理由・対象・承認者・期限を記録する。

## Android共通署名鍵
- 新規・既存を問わず今後のAndroidリリース署名鍵は共通PKCS12鍵に統一する（2026-11-25利用者承認）。旧APKからの署名互換性維持・署名ローテーション・既存署名の調査は不要。Windows署名、debug鍵、暗号化データの鍵、Firebase/GCP認証情報は対象外。
- 鍵の正本を利用者がオフラインで安全に保管・バックアップする。非公開リポジトリへの対応として、承認済みAndroid対象リポジトリのRepository Secretsへ同一の共通署名鍵と4つの設定をPowerShell/GitHub CLIで一括登録・更新する。正本と登録ツールは一元管理し、個々のリポジトリで鍵を生成・変更しない。Organization Secretsへの依存は廃止する。登録ツールは development-rules/scripts/set-common-android-secrets.ps1。development-rulesに秘密値は保存しない。
- 移行用共通Secrets: COMMON_ANDROID_KEYSTORE_BASE64, COMMON_ANDROID_KEYSTORE_PASSWORD, COMMON_ANDROID_KEY_ALIAS, COMMON_ANDROID_KEY_PASSWORD。変数 ANDROID_SIGNING_MODE は共通鍵でのビルド検証後に common とする。既存移行中のみ未設定/legacyを許容し、新規Androidの本番配布はcommon専用とする。ワークフローは明示されたモードの4項目を標準の ANDROID_KEYSTORE_* / ANDROID_KEY_* 環境変数へ割り当て、欠如・混在・不明モードは失敗させる。commonから旧鍵へ自動フォールバックしない。既存のSecret Manager等は移行完了まで維持。
- 旧APKとの上書き互換性は要件としない。共通鍵の実APK署名と証明書SHA-256、Google/Firebase認証等の動作を確認して切り替える。旧鍵APKを上書き更新できない場合は、必要なデータをバックアップした上で利用者自身が再インストールする。端末データの無断削除は禁止。旧鍵・旧設定は保全し、切替作業で意図しない配布を行わない。
- 共通鍵漏えいの影響範囲は全採用アプリ。対象リポジトリ、アクセス権、信頼済みRunner、リリースジョブに限定し、非信頼PRでは署名秘密を使わない。鍵・パスワードを出力せず一時ファイルを確実に削除する。

## 命名・DB
- Kotlin/TS/Dartの変数・関数は camelCase、Pythonは snake_case、C#公開メンバーはPascalCase、クラスはPascalCase。新規MongoDB/SQLite項目は snake_case、APIパスおよび通常の新規Markdownファイルは kebab-case。言語標準・既存契約優先。
- 同じ意味は同じ名前: created_at, updated_at, deleted_at, recorded_at, captured_at, started_at, ended_at, synced_at, user_id, owner_id, schema_version, format_version, latitude, longitude, distance_m, duration_seconds, weight_kg, energy_kcal。時刻はUTC、表示は利用者のTZ。日付のみは区別し、型・単位を明記する。
- MongoDB既存定義は https://github.com/tetsukazu/datacatalog を参照し、既存フィールド・列挙型・型を維持する。変更時はカタログ更新要否を確認。権限不足なら依頼を報告。クライアントの直接DB接続禁止（サーバAPI経由）。本番DB変更は無断で行わない。

## セキュリティ・テスト
- 認証・認可を区別し、サーバ側で本人・権限を検証、最小権限、必要最小限の外部送信・ログ。実資格情報・個人情報をテストに使わない。既存固有の厳しいルールを維持。
- AIは正常/異常/境界、入力、認証認可、同時実行・二重登録、整合性、切断・リトライ・オフライン、消失・破損、バックアップ復元、移行、回帰、性能の適用項目をテスト。修正には可能な限り再発防止テスト。実機/人間による受入観点（目的、操作、期待結果、環境、優先度）を生成する。CI成功を受入済みとみなさない。
- 完了報告は作業内容、変更ファイル、Issue/PR、CI・テスト、マージ、版、配布、未完了と受入事項。未確認は明記。

## 適用・例外
- 文書専用・旧式・単一用途リポジトリでは該当事項のみ適用。Android/Firebase/配布等を不要に追加しない。既存デフォルトブランチ名、プロジェクト、実装を維持。Android署名鍵は共通鍵に統一する。切替完了までは既存鍵を保全する。
- 現行ワークフローと規定が異なる場合は移行課題を記録し、実機/Runner/権限/配布確認後に切替。指示書の変更だけで実装済みとみなさない。固有ルールを保存し、矛盾・例外は理由、対象、解消条件を明示する。
<!-- end common-rules -->

## このリポジトリの固有ルール

- 対象は Web（PC向けPWA）だけ。Android・Firebase・GCP・DB・認証の規定は該当しない。
- 仕様の正本は [docs/design.md](docs/design.md)、技術の選定理由は [docs/adr/](docs/adr/)、設定の記録は [docs/environment-setup.md](docs/environment-setup.md)。
- 利用者のデータを外部へ送る処理・CDN・解析サービスを加えない。`vite.config.ts` のCSPを緩めるときは理由をPRに書く。
- 描画は `src/render/scene.ts` のモデルを通す。プレビューだけ、PDFだけに描く処理を作らない。
- 保存形式（`schemaVersion`、`formatVersion`）を変えるときは、旧版からの移行処理とそのテストを同じPRに入れる。
- フォントのPDF埋め込みは `subsetTtf` を使う。pdf-lib の `subset: true` は日本語の字形が欠ける（ADR 0001）。
- CIと配布は GitHub-hosted の `windows-latest` で動かす（2026-12-27 に所有者が明示的に指定した例外）。
- 2027-01-04 の切り替えまで `PAGES_DEPLOY_ENABLED` を設定しない。公開の手順は docs/release.md。

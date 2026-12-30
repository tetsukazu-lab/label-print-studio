# 環境設定の記録

2026-12-28 時点（日本時間）。状態は「計画」「設定済み」「非配布検証済み」「本番配布済み」「受入済み」「対象外」「未確認」で示す。

## 確認できたこと

| 項目 | 状態 | 内容 |
|---|---|---|
| リポジトリ | 設定済み | tetsukazu-lab/label-print-studio（公開。2026-12-27 に所有者が非公開から変更）、既定ブランチ main |
| 共通ルール | 設定済み | revision 2026-12-13.1 を AGENTS.md に複製。共通部分は正本と完全一致 |
| 共通ルールの自動同期 | 計画 | development-rules の `repositories.json` に未登録。先に同期用PATの対象へ追加する必要がある（所有者の操作） |
| GitHub Pages | 本番配布済み | 0.1.0（44e3d8e）を https://tetsukazu-lab.github.io/label-print-studio/ で公開。公開元は `gh-pages` ブランチの `/`、HTTPS強制。PCでビルドしてアップロードした。2027-01-04 に Actions での配布へ切り替える予定（所有者が了承） |
| 環境 `github-pages` | 設定済み | 配布元は main と `gh-pages` だけ |
| Repository Variables | 設定済み | 0件。`PAGES_DEPLOY_ENABLED` がないため配布は動かない |
| CI | 設定済み | [run 52120411541](https://github.com/tetsukazu-lab/label-print-studio/actions/runs/52120411541) が `windows-latest` で全工程成功（約1分半）。工程ごとの時間は Job Summary に記録 |
| CI・配布の実行場所 | 設定済み | GitHub-hosted の `windows-latest`。2026-12-27 に所有者が指定（公開リポジトリは無料）。自前のRunnerは使わない |
| 外部PRの実行 | 設定済み | `all_external_contributors`（外部の人のPRはすべて承認制） |
| ブランチ保護 | 未確認 | 設定の有無を確かめていない |
| Android・Firebase・GCP・DB・認証・課金 | 対象外 | 使用しない |

## Repository Variables

秘密値（Secrets）は使わない。

| 名前 | 必須 | 用途 | 既定値 |
|---|---|---|---|
| `RUNNER_LABELS` | 任意 | 実行するRunnerのラベル（JSON配列） | `["windows-latest"]` |
| `NODE_VERSION` | 任意 | Node.js の版 | `22` |
| `PAGES_DEPLOY_ENABLED` | 配布時のみ | `true` のときだけ配布する。**承認前は設定しない** | なし（配布しない） |

`BASE_PATH` は、別の場所へ配布するときだけビルド時に渡す環境変数。既定は `/label-print-studio/`。

## Runner に必要なもの

- Windows x64 と git。bash と GitHub CLI は使わない。Node.js はワークフローが用意する。
- npm と Playwright の配布元への通信。

## 承認が必要な事項

1. Actions での自動配布の開始（`PAGES_DEPLOY_ENABLED` の設定）。
2. GitHub Pages の利用。[公式資料](https://docs.github.com/en/enterprise-cloud@latest/pages/getting-started-with-github-pages/creating-a-github-pages-site)によると、公開リポジトリなら無料プランで使える。非公開に戻す場合は GitHub Pro・Team・Enterprise が必要。
3. 公開範囲。**Pagesのサイトはインターネットに公開される**。アプリの中に利用者のデータは含まれないが、アプリ自体は誰でも開ける。
4. CIの実行場所を変えるとき。公開リポジトリでは、外部の人のPRがワークフローを書き換えて自前のRunnerを悪用できるため、[GitHubの公式資料](https://docs.github.com/en/actions/reference/security/secure-use)は Self-hosted Runner を勧めていない。

課金は有効にしていない。

# 環境設定の記録

2026-12-27 時点。状態は「計画」「設定済み」「非配布検証済み」「本番配布済み」「受入済み」「対象外」「未確認」で示す。

## 確認できたこと

| 項目 | 状態 | 内容 |
|---|---|---|
| リポジトリ | 設定済み | tetsukazu-lab/label-print-studio（公開。2026-12-27 に所有者が非公開から変更）、既定ブランチ main |
| 共通ルール | 設定済み | revision 2026-12-13.1 を AGENTS.md に複製。共通部分は正本と完全一致 |
| 共通ルールの自動同期 | 計画 | development-rules の `repositories.json` に未登録。先に同期用PATの対象へ追加する必要がある（所有者の操作） |
| GitHub Pages | 設定済み | 配布方法は GitHub Actions、HTTPS強制。URLは https://tetsukazu-lab.github.io/label-print-studio/ 。まだ何も配布していない |
| 環境 `github-pages` | 設定済み | 配布元を main だけに制限 |
| Repository Variables | 設定済み | 0件。`PAGES_DEPLOY_ENABLED` がないため配布は動かない |
| CI | 非配布検証済み | [run 52115561112](https://github.com/tetsukazu-lab/label-print-studio/actions/runs/52115561112) が一時的なWindows Runnerで全工程成功。依存の取得55秒、lint 7秒、型検査5秒、単体テスト5秒、ビルド6秒、ブラウザの準備2秒、ブラウザテスト18秒 |
| Self-hosted Runner | 計画 | このリポジトリ専用のWindows Runnerを常駐させる。PCに `C:\actions-runner-label-print-studio` を用意済みで、登録には所有者の管理者操作が必要。組織のRunnerは公開リポジトリを許可していないため使わない |
| 外部PRの実行 | 設定済み | `all_external_contributors`（外部の人のPRはすべて承認制） |
| ブランチ保護 | 未確認 | 設定の有無を確かめていない |
| Android・Firebase・GCP・DB・認証・課金 | 対象外 | 使用しない |

## Repository Variables

秘密値（Secrets）は使わない。

| 名前 | 必須 | 用途 | 既定値 |
|---|---|---|---|
| `RUNNER_LABELS` | 任意 | 実行するRunnerのラベル（JSON配列） | `["self-hosted","windows","x64"]` |
| `NODE_VERSION` | 任意 | Node.js の版 | `22` |
| `PAGES_DEPLOY_ENABLED` | 配布時のみ | `true` のときだけ配布する。**承認前は設定しない** | なし（配布しない） |

`BASE_PATH` は、別の場所へ配布するときだけビルド時に渡す環境変数。既定は `/label-print-studio/`。

## Runner に必要なもの

- Windows x64 と git。bash と GitHub CLI は使わない。Node.js はワークフローが用意する。
- npm と Playwright の配布元への通信。

## 承認が必要な事項

1. Runner の用意と `RUNNER_LABELS` の設定。
2. GitHub Pages の利用。[公式資料](https://docs.github.com/en/enterprise-cloud@latest/pages/getting-started-with-github-pages/creating-a-github-pages-site)によると、公開リポジトリなら無料プランで使える。非公開に戻す場合は GitHub Pro・Team・Enterprise が必要。
3. 公開範囲。**Pagesのサイトはインターネットに公開される**。アプリの中に利用者のデータは含まれないが、アプリ自体は誰でも開ける。
4. CIの実行場所。公開リポジトリでは、外部の人が出すPRがワークフロー自体を書き換えられるため、`ci.yml` のフォーク判定だけでは自前のRunnerを守れない。[GitHubの公式資料](https://docs.github.com/en/actions/reference/security/secure-use)も公開リポジトリでの Self-hosted Runner を勧めていない。2026-12-27 に所有者が Self-hosted Runner の継続を選択した。Runnerを登録する前に、Settings > Actions > General の「Approval for running fork pull request workflows from contributors」を「Require approval for all external contributors」にする（設定済み）。承認の前に、PRがワークフローやスクリプトを変えていないか確かめる。Organization のRunnerグループを使う場合、既定では公開リポジトリから使えないため、グループ側で許可が必要。

このPRでは、公開・課金・権限の変更を行っていない。

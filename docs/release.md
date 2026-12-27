# 配布の手順

配布はまだ有効にしていない。`release.yml` は `PAGES_DEPLOY_ENABLED` が `true` のときだけ動く。

## 初回

1. [環境設定の記録](environment-setup.md) の承認事項を決める。
2. [受入試験](acceptance-test.md) を終え、結果を記録する。
3. Settings > Pages の Source を「GitHub Actions」にする（設定済み）。
4. 環境 `github-pages` の配布元を main だけに制限する（設定済み）。
5. Repository Variable `PAGES_DEPLOY_ENABLED` を `true` にする。
6. Actions の Release を main で手動実行する（または次のPRをマージする）。

## 毎回の流れ

1. PRで `package.json` と `package-lock.json` の版を上げ、CHANGELOG.md に追記する。
2. PR本文に「## リリースノート」を書く。
3. main にマージすると、試験、ビルド、Pagesへの配布、`pr-<PR番号>` のリリース作成が順に動く。

初回の配布を手動で実行すると、main の最新のPRのノートが使われる。初回までにマージするPRには、0.1.0 のノートも載せる。

版が変わっていないマージでは配布しない。ノートが空なら、配布前に失敗する。

## 失敗したとき

- 配布の途中で失敗したら、失敗したジョブだけを再実行する。1日以内なら同じ成果物を使う。
- 配布は成功しリリース作成だけ失敗した場合も、同じ再実行で続きから進む。作成済みのリリースは重複しない。
- 不具合を直した場合は、版を上げて新しく配布する。

利用者の画面には更新の案内が出て、編集中の内容を保存できたあとにだけ新しい版へ切り替わる。

## Artifact の例外

共通ルールではActions Artifactを禁止しているが、GitHub Pagesへの配布はArtifactを経由する。対象は `dist` だけ、保持は1日。別の配布先へ移れば不要になる。

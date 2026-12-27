# 配布の手順

2027-01-04 までは、PCでビルドして `gh-pages` ブランチへアップロードする。その後、Actions での自動配布に切り替える。

## PCからアップロードする（2027-01-04 まで）

main へのマージだけではサイトは変わらない。

1. PRで `package.json` と `package-lock.json` の版を上げ、CHANGELOG.md に追記する。PR本文に「## リリースノート」を書き、main にマージする。
2. 新しいフォルダに main を取得し、全工程を通す。1つでも失敗したら公開しない。

   ```
   node scripts/ci.mjs install lint typecheck test build browser e2e
   ```

3. `gh-pages` の中身を `dist` の中身と空の `.nojekyll` に置き換え、「deploy: v<版> (<mainのコミット>)」でコミットして push する。force push はしない。
4. 反映されたら公開URLを開き、版の表示、編集画面、通信を切った状態での再読み込みを確かめる。
5. GitHub Release を作る。タグは `pr-<PR番号>`、名前は `v<版>`、本文はPRのリリースノート。

## Actions での配布へ切り替える

1. Settings > Pages の Source を「GitHub Actions」に戻す。
2. Repository Variable `PAGES_DEPLOY_ENABLED` を `true` にする。以後は、版を上げたPRを main にマージするたびに自動で公開される。
3. 版を上げたPRをマージする。同じ版のリリースがあると配布しないため、0.1.0 のままでは動かない。

切り替えたあとは、main へのマージで、試験、ビルド、Pagesへの配布、`pr-<PR番号>` のリリース作成が順に動く。ノートが空なら、配布前に失敗する。

## Actions での配布に失敗したとき

- 配布の途中で失敗したら、失敗したジョブだけを再実行する。1日以内なら同じ成果物を使う。
- 配布は成功しリリース作成だけ失敗した場合も、同じ再実行で続きから進む。作成済みのリリースは重複しない。
- 不具合を直した場合は、版を上げて新しく配布する。

利用者の画面には更新の案内が出て、編集中の内容を保存できたあとにだけ新しい版へ切り替わる。

## Artifact の例外

共通ルールではActions Artifactを禁止しているが、GitHub Pagesへの配布はArtifactを経由する。対象は `dist` だけ、保持は1日。別の配布先へ移れば不要になる。

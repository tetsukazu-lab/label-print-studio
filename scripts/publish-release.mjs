// 配布に成功した版の GitHub Release を作る。作成済みなら何もしないため、再実行しても重複しない。
const { GITHUB_TOKEN, GITHUB_REPOSITORY, GITHUB_SHA, GITHUB_API_URL, TAG, VERSION, NOTES } = process.env;
for (const [name, value] of Object.entries({ TAG, VERSION, NOTES })) if (!value) throw new Error(`${name} が空です。`);
const api = `${GITHUB_API_URL}/repos/${GITHUB_REPOSITORY}/releases`;
const headers = { authorization: `Bearer ${GITHUB_TOKEN}`, accept: 'application/vnd.github+json', 'content-type': 'application/json' };

const found = await fetch(`${api}/tags/${encodeURIComponent(TAG)}`, { headers });
if (found.ok) {
  console.log(`${TAG} のリリースは作成済みです。`);
} else if (found.status !== 404) {
  throw new Error(`リリースの確認に失敗しました: ${found.status}`);
} else {
  const r = await fetch(api, { method: 'POST', headers, body: JSON.stringify({ tag_name: TAG, target_commitish: GITHUB_SHA, name: `v${VERSION}`, body: NOTES }) });
  if (!r.ok) throw new Error(`リリースの作成に失敗しました: ${r.status}`);
  console.log(`${TAG}（v${VERSION}）のリリースを作成しました。`);
}

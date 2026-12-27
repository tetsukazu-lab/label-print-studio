// main の最新コミットを配布するか決め、タグ・版・ノートを出力する。
import { randomUUID } from 'node:crypto';
import { appendFileSync, readFileSync } from 'node:fs';
import { extractNotes } from './release-notes.mjs';

const { GITHUB_TOKEN, GITHUB_REPOSITORY, GITHUB_SHA, GITHUB_OUTPUT, GITHUB_API_URL } = process.env;
const get = async (path) => {
  const r = await fetch(`${GITHUB_API_URL}/repos/${GITHUB_REPOSITORY}${path}`, { headers: { authorization: `Bearer ${GITHUB_TOKEN}`, accept: 'application/vnd.github+json' } });
  if (!r.ok) throw new Error(`GitHub API ${path}: ${r.status}`);
  return r.json();
};
const output = (values) => {
  for (const [k, v] of Object.entries(values)) {
    const mark = randomUUID();
    appendFileSync(GITHUB_OUTPUT, `${k}<<${mark}\n${v}\n${mark}\n`);
  }
};

const { version } = JSON.parse(readFileSync('package.json', 'utf8'));
const releases = await get('/releases?per_page=100');
if (releases.some((r) => r.name === `v${version}`)) {
  console.log(`v${version} は配布済みです。版が上がっていないため、何もしません。`);
  output({ release: 'false' });
} else {
  const pr = (await get(`/commits/${GITHUB_SHA}/pulls`)).find((p) => p.merged_at && p.base.ref === 'main');
  if (!pr) throw new Error('このコミットに対応する、マージ済みのPRが見つかりません。');
  output({ release: 'true', tag: `pr-${pr.number}`, version, notes: extractNotes(pr.body) });
  console.log(`v${version} を PR #${pr.number} のノートで配布します。`);
}

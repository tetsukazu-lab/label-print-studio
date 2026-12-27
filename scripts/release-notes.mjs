/** PR本文の「## リリースノート」だけを取り出す。次の同じ深さの見出しか、署名の区切りまで。 */
export function extractNotes(body) {
  const lines = (body ?? '').replace(/\r\n/g, '\n').split('\n');
  const start = lines.findIndex((l) => /^##\s+リリースノート\s*$/.test(l));
  if (start < 0) throw new Error('PR本文に「## リリースノート」がありません。');
  const rest = lines.slice(start + 1);
  const end = rest.findIndex((l) => /^#{1,2}\s/.test(l) || /^🤖 Generated/.test(l) || l.trim() === '---');
  const text = (end < 0 ? rest : rest.slice(0, end)).join('\n').replace(/<!--[\s\S]*?-->/g, '').trim();
  if (!text) throw new Error('リリースノートが空です。');
  return text;
}

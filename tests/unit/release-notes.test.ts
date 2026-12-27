import { expect, it } from 'vitest';
// @ts-expect-error 型定義のないビルド用スクリプト
import { extractNotes } from '../../scripts/release-notes.mjs';

it('リリースノートの節だけを取り出し、ない・空なら失敗する', () => {
  expect(extractNotes('## 目的\nx\n\n## リリースノート\r\n### 新機能\r\n- あ\r\n\r\n## テスト\ny')).toBe('### 新機能\n- あ');
  expect(extractNotes('## リリースノート\n- い\n\n🤖 Generated with x')).toBe('- い');
  expect(() => extractNotes('## 目的\nx')).toThrow('ありません');
  expect(() => extractNotes('## リリースノート\n<!-- 後で書く -->\n## 次')).toThrow('空');
  expect(() => extractNotes(null)).toThrow();
});

import { readFileSync } from 'node:fs';
import { createProject } from '../../src/domain/project';
import type { Project } from '../../src/domain/types';
import { loadFont } from '../../src/render/fontMetrics';

export const notoBytes = new Uint8Array(readFileSync('node_modules/@expo-google-fonts/noto-sans-jp/400Regular/NotoSansJP_400Regular.ttf'));
export const noto = loadFont(notoBytes);
export const fonts = new Map([['noto-sans-jp-400', noto]]);

export function projectWith(headers: string[], rows: string[][]): Project {
  const p = createProject('テスト');
  p.columns = headers.map((name, i) => ({ id: `c${i}`, name }));
  p.rows = rows.map((r, i) => ({ id: `r${i}`, values: Object.fromEntries(r.map((v, j) => [`c${j}`, v])) }));
  return p;
}

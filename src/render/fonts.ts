import sansRegular from '@expo-google-fonts/noto-sans-jp/400Regular/NotoSansJP_400Regular.ttf?url';
import sansBold from '@expo-google-fonts/noto-sans-jp/700Bold/NotoSansJP_700Bold.ttf?url';
import serifRegular from '@expo-google-fonts/noto-serif-jp/400Regular/NotoSerifJP_400Regular.ttf?url';
import serifBold from '@expo-google-fonts/noto-serif-jp/700Bold/NotoSerifJP_700Bold.ttf?url';
import { loadFont, type LoadedFont } from './fontMetrics';
import { cssFontFamily } from './SceneSvg';

export const BUILTIN_FONTS = [
  { id: 'noto-sans-jp-400', label: 'Noto Sans JP（ゴシック）', url: sansRegular },
  { id: 'noto-sans-jp-700', label: 'Noto Sans JP 太字', url: sansBold },
  { id: 'noto-serif-jp-400', label: 'Noto Serif JP（明朝）', url: serifRegular },
  { id: 'noto-serif-jp-700', label: 'Noto Serif JP 太字', url: serifBold },
];
/** 利用者が追加したフォントは内容のハッシュで識別し、プロジェクト間で共有する。 */
export const userFontId = (hash: string): string => `user-${hash.slice(0, 32)}`;

const loaded = new Map<string, Promise<LoadedFont>>();

function register(id: string, read: () => Promise<Uint8Array>): Promise<LoadedFont> {
  let hit = loaded.get(id);
  if (!hit) {
    hit = (async () => {
      const bytes = await read();
      const font = loadFont(bytes);
      const face = new FontFace(cssFontFamily(id), bytes.slice().buffer);
      await face.load();
      document.fonts.add(face);
      return font;
    })();
    loaded.set(id, hit);
    hit.catch(() => loaded.delete(id));
  }
  return hit;
}

export const loadBuiltinFont = (id: string): Promise<LoadedFont> => {
  const def = BUILTIN_FONTS.find((f) => f.id === id);
  if (!def) return Promise.reject(new Error(`不明なフォントです：${id}`));
  return register(id, async () => {
    const r = await fetch(def.url);
    if (!r.ok) throw new Error(`フォントを読み込めませんでした（${r.status}）。`);
    return new Uint8Array(await r.arrayBuffer());
  });
};
export const loadUserFont = (hash: string, bytes: Uint8Array): Promise<LoadedFont> => register(userFontId(hash), () => Promise.resolve(bytes));

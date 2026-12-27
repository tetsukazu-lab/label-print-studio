import { useEffect, useMemo, useState } from 'react';
import { DEFAULT_FONT_ID } from '../domain/project';
import type { Project } from '../domain/types';
import type { LoadedFont } from '../render/fontMetrics';
import { BUILTIN_FONTS, loadBuiltinFont, loadUserFont, userFontId } from '../render/fonts';
import type { RenderContext } from '../render/labelScene';
import type { AssetUrls } from '../render/SceneSvg';
import { useStore } from './store';

/** 使っているフォントを読み込む。ready になるまでは「フォントがない」と判定しない。 */
export function useFonts(project: Project): { fonts: ReadonlyMap<string, LoadedFont>; ready: boolean } {
  const blobs = useStore((s) => s.blobs);
  const [fonts, setFonts] = useState<ReadonlyMap<string, LoadedFont>>(new Map());
  const [settled, setSettled] = useState('');
  const wanted = [...new Set([DEFAULT_FONT_ID, ...project.label.objects.flatMap((o) => (o.type === 'text' ? [o.style.fontId] : []))])].sort();
  const available = project.assets.filter((a) => a.kind === 'font' && blobs.has(a.hash)).map((a) => a.hash).sort();
  const key = JSON.stringify([wanted, available]);
  useEffect(() => {
    let live = true;
    const [ids, hashes] = JSON.parse(key) as [string[], string[]];
    void Promise.allSettled(ids.map(async (id) => {
      const hash = hashes.find((h) => userFontId(h) === id);
      const font = hash ? await loadUserFont(hash, blobs.get(hash)!) : await loadBuiltinFont(id);
      return [id, font] as const;
    })).then((results) => {
      if (!live) return;
      setFonts(new Map(results.flatMap((r) => (r.status === 'fulfilled' ? [r.value] : []))));
      setSettled(key);
    });
    return () => { live = false; };
    // blobs は available に反映済み
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return { fonts, ready: settled === key };
}

const urlCache = new Map<string, string>();
/** 表示用のURL。内容のハッシュごとに1つだけ作る。 */
export function useAssetUrls(project: Project): AssetUrls {
  const blobs = useStore((s) => s.blobs);
  return useMemo(() => new Map(project.assets.flatMap((a) => {
    if (a.kind !== 'image') return [];
    const key = `${a.hash}|${a.mime}`;
    let url = urlCache.get(key);
    if (!url) {
      const bytes = blobs.get(a.hash);
      if (!bytes) return [];
      url = URL.createObjectURL(new Blob([bytes as Uint8Array<ArrayBuffer>], { type: a.mime }));
      urlCache.set(key, url);
    }
    return [[a.id, url] as const];
  })), [project.assets, blobs]);
}

export function useRenderContext(project: Project): { ctx: RenderContext; fonts: ReadonlyMap<string, LoadedFont>; ready: boolean; urls: AssetUrls } {
  const { fonts, ready } = useFonts(project);
  const availableHashes = useStore((s) => s.blobs);
  const urls = useAssetUrls(project);
  const ctx = useMemo(() => ({ project, fonts, availableHashes }), [project, fonts, availableHashes]);
  return { ctx, fonts, ready, urls };
}

export const fontChoices = (project: Project): { id: string; label: string }[] => [
  ...BUILTIN_FONTS,
  ...project.assets.filter((a) => a.kind === 'font').map((a) => ({ id: userFontId(a.hash), label: a.name })),
];

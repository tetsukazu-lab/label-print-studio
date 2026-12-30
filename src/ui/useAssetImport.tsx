import { useState, type ReactNode } from 'react';
import type { Asset, Project } from '../domain/types';
import { importFont, importImage, type Imported } from '../io/assets';
import { useStore } from '../state/store';
import { Check, Dialog } from './fields';

export const IMAGE_ACCEPT = '.png,.jpg,.jpeg,.webp,.svg';
export const FONT_ACCEPT = '.ttf,.otf';

/** 登録した資産をその場で使う変更。登録と合わせて1回の「元に戻す」で戻る。 */
export type UseAssets = (p: Project, assets: Asset[]) => Project;
export interface AssetImport {
  busy: string;
  addImages(files: File[], use?: UseAssets): void;
  addFonts(files: File[], use?: UseAssets): void;
  /** 利用条件の確認画面。呼び出し側で描画する。 */
  dialog: ReactNode;
}

/** 画像とフォントの登録。「デザイン」と「画像・フォント」で共用する。 */
export function useAssetImport(): AssetImport {
  const [busy, setBusy] = useState('');
  const [fonts, setFonts] = useState<{ files: File[]; use?: UseAssets } | null>(null);
  const [allowed, setAllowed] = useState(false);
  const [share, setShare] = useState(false);

  const run = async (files: File[], load: (name: string, bytes: Uint8Array) => Promise<Imported>, use?: UseAssets): Promise<void> => {
    const { addAssets, notify, project } = useStore.getState();
    const done: Imported[] = [];
    const errors: string[] = [];
    for (const [i, f] of files.entries()) {
      setBusy(`登録しています（${i + 1}/${files.length}）`);
      try { done.push(await load(f.name, new Uint8Array(await f.arrayBuffer()))); } catch (e) { const m = (e as Error).message; errors.push(m.startsWith(f.name) ? m : `${f.name}：${m}`); }
    }
    setBusy('');
    // 読んでいる間に別のプロジェクトを開いたら、そちらには入れない
    if (!project || useStore.getState().project?.id !== project.id) return;
    const { added, skipped } = addAssets(done, use);
    const summary = `${added}件を登録しました。${skipped ? `同じものが${skipped}件、登録済みでした。` : ''}`;
    if (errors.length) notify(`${summary}登録できなかったもの（${errors.length}件）：${errors.slice(0, 3).join(' ')}`, 'error');
    else notify(summary);
  };

  return {
    busy,
    addImages: (files, use) => void run(files, importImage, use),
    addFonts: (files, use) => { setAllowed(false); setShare(false); setFonts({ files, use }); },
    dialog: fonts && (
      <Dialog title="フォントの利用条件を確認してください" onClose={() => setFonts(null)} actions={<>
        <button onClick={() => setFonts(null)}>キャンセル</button>
        <button className="primary" disabled={!allowed} onClick={() => { setFonts(null); void run(fonts.files, (n, b) => importFont(n, b, share), fonts.use); }}>登録する</button>
      </>}>
        <p>{fonts.files.map((f) => f.name).join('、')}</p>
        <Check label="PDFへの埋め込みと印刷が許可されていることを確認しました" checked={allowed} onChange={setAllowed} />
        <Check label="再配布も許可されているので、プロジェクトファイルに同梱する" checked={share} onChange={setShare} />
      </Dialog>
    ),
  };
}

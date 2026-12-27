import { useState } from 'react';
import type { Project } from '../domain/types';
import { importFont, importImage, type Imported } from '../io/assets';
import { findImage } from '../render/labelScene';
import { userFontId } from '../render/fonts';
import { useAssetUrls } from '../state/resources';
import { useStore } from '../state/store';
import { Check, Dialog, FileButton } from './fields';

export function AssetsView({ project }: { project: Project }) {
  const blobs = useStore((s) => s.blobs);
  const { addAssets, removeAsset, notify } = useStore.getState();
  const urls = useAssetUrls(project);
  const [busy, setBusy] = useState('');
  const [fontFiles, setFontFiles] = useState<File[] | null>(null);
  const [allowed, setAllowed] = useState(false);
  const [share, setShare] = useState(false);
  const images = project.assets.filter((a) => a.kind === 'image');
  const fonts = project.assets.filter((a) => a.kind === 'font');
  const duplicates = new Set(images.filter((a) => findImage(images, a.name).length > 1).map((a) => a.id));

  const run = async (files: File[], load: (name: string, bytes: Uint8Array) => Promise<Imported>): Promise<void> => {
    const done: Imported[] = [];
    const errors: string[] = [];
    for (const [i, f] of files.entries()) {
      setBusy(`取り込んでいます（${i + 1}/${files.length}）`);
      try { done.push(await load(f.name, new Uint8Array(await f.arrayBuffer()))); } catch (e) { const m = (e as Error).message; errors.push(m.startsWith(f.name) ? m : `${f.name}：${m}`); }
    }
    const { added, skipped } = addAssets(done);
    setBusy('');
    const summary = `${added}件を取り込みました。${skipped ? `同じものが${skipped}件あったため省きました。` : ''}`;
    if (errors.length) notify(`${summary}取り込めなかったもの（${errors.length}件）：${errors.slice(0, 3).join(' ')}`, 'error');
    else notify(summary);
  };

  return (
    <div className="assets">
      <section>
        <div className="section-head"><h2>画像</h2><FileButton label="画像を取り込む（複数可）" accept=".png,.jpg,.jpeg,.webp,.svg" multiple onFiles={(f) => void run(f, importImage)} />{busy && <span role="status">{busy}</span>}</div>
        <p className="note">表にファイル名の列があれば、行ごとに違う画像を入れられます。画像はこのブラウザの中だけで使います。</p>
        {duplicates.size > 0 && <p className="warning" role="alert">同じ名前の画像があります。差し込みでどちらを使うか決められないため、片方を削除してください。</p>}
        <ul className="tiles">
          {images.map((a) => (
            <li key={a.id} className={duplicates.has(a.id) ? 'dup' : ''}>
              {urls.has(a.id) ? <img src={urls.get(a.id)} alt="" /> : <div className="lost">本体なし</div>}
              <span title={a.name}>{a.name}</span>
              <small>{Math.round(a.widthPx!)}×{Math.round(a.heightPx!)}{duplicates.has(a.id) ? '・名前が重複' : ''}</small>
              <button aria-label={`${a.name}を削除`} onClick={() => removeAsset(a.id)}>削除</button>
            </li>
          ))}
        </ul>
        {!images.length && <p className="empty small">まだ画像がありません。</p>}
      </section>
      <section>
        <div className="section-head"><h2>フォント</h2><FileButton label="フォントを追加（TTF・OTF）" accept=".ttf,.otf" multiple onFiles={(f) => { setAllowed(false); setShare(false); setFontFiles(f); }} /></div>
        <p className="note">Noto Sans JP と Noto Serif JP は最初から使えます。</p>
        <ul className="font-list">
          {fonts.map((a) => (
            <li key={a.id}>
              <span>{a.name}</span>
              <small>{!blobs.has(a.hash) ? '本体なし（追加し直してください）' : a.redistributable ? 'プロジェクトファイルに同梱する' : 'プロジェクトファイルに同梱しない'}</small>
              <button aria-label={`${a.name}を削除`} disabled={project.label.objects.some((o) => o.type === 'text' && o.style.fontId === userFontId(a.hash))} title="使用中のフォントは削除できません" onClick={() => removeAsset(a.id)}>削除</button>
            </li>
          ))}
        </ul>
      </section>
      {fontFiles && (
        <Dialog title="フォントの利用条件を確認してください" onClose={() => setFontFiles(null)} actions={<>
          <button onClick={() => setFontFiles(null)}>キャンセル</button>
          <button className="primary" disabled={!allowed} onClick={() => { const f = fontFiles; setFontFiles(null); void run(f, (n, b) => importFont(n, b, share)); }}>追加する</button>
        </>}>
          <p>{fontFiles.map((f) => f.name).join('、')}</p>
          <Check label="PDFへの埋め込みと印刷が許可されていることを確認しました" checked={allowed} onChange={setAllowed} />
          <Check label="再配布も許可されているので、プロジェクトファイルに同梱する" checked={share} onChange={setShare} />
        </Dialog>
      )}
    </div>
  );
}

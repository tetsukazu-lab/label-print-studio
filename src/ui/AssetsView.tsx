import type { Project } from '../domain/types';
import { findImage } from '../render/labelScene';
import { userFontId } from '../render/fonts';
import { useAssetUrls } from '../state/resources';
import { useStore } from '../state/store';
import { FileButton } from './fields';
import { FONT_ACCEPT, IMAGE_ACCEPT, useAssetImport } from './useAssetImport';

export function AssetsView({ project }: { project: Project }) {
  const blobs = useStore((s) => s.blobs);
  const { removeAsset } = useStore.getState();
  const urls = useAssetUrls(project);
  const { busy, addImages, addFonts, dialog } = useAssetImport();
  const images = project.assets.filter((a) => a.kind === 'image');
  const fonts = project.assets.filter((a) => a.kind === 'font');
  const duplicates = new Set(images.filter((a) => findImage(images, a.name).length > 1).map((a) => a.id));

  return (
    <div className="assets">
      <section>
        <div className="section-head"><h2>画像</h2><FileButton label="画像を登録（複数可）" accept={IMAGE_ACCEPT} multiple onFiles={(f) => addImages(f)} />{busy && <span role="status">{busy}</span>}</div>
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
        <div className="section-head"><h2>フォント</h2><FileButton label="フォントを登録（TTF・OTF）" accept={FONT_ACCEPT} multiple onFiles={(f) => addFonts(f)} /></div>
        <p className="note">Noto Sans JP と Noto Serif JP は最初から使えます。</p>
        <ul className="font-list">
          {fonts.map((a) => (
            <li key={a.id}>
              <span>{a.name}</span>
              <small>{!blobs.has(a.hash) ? '本体なし（登録し直してください）' : a.redistributable ? 'プロジェクトファイルに同梱する' : 'プロジェクトファイルに同梱しない'}</small>
              <button aria-label={`${a.name}を削除`} disabled={project.label.objects.some((o) => o.type === 'text' && o.style.fontId === userFontId(a.hash))} title="使用中のフォントは削除できません" onClick={() => removeAsset(a.id)}>削除</button>
            </li>
          ))}
        </ul>
      </section>
      {dialog}
    </div>
  );
}

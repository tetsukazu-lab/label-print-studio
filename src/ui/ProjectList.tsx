import { useCallback, useEffect, useState } from 'react';
import { deleteProject, describeSaveError, duplicateProject, listProjects, openProject, type ProjectSummary } from '../io/db';
import { exportProject, importProject } from '../io/projectFile';
import { useStore } from '../state/store';
import { Dialog, download, FileButton, safeFileName } from './fields';
import { NewLabelDialog } from './NewLabelDialog';

export function ProjectList() {
  const [items, setItems] = useState<ProjectSummary[] | null>(null);
  const [deleting, setDeleting] = useState<ProjectSummary | null>(null);
  const [creating, setCreating] = useState(false);
  const [busy, setBusy] = useState(false);
  const { open, openNew, notify } = useStore.getState();
  const refresh = useCallback(() => listProjects().then(setItems, (e: unknown) => { setItems([]); notify(describeSaveError(e), 'error'); }), [notify]);
  useEffect(() => { void refresh(); }, [refresh]);

  const run = async (fn: () => Promise<unknown>): Promise<void> => {
    setBusy(true);
    try { await fn(); } catch (e) { notify((e as Error).message, 'error'); } finally { setBusy(false); }
  };
  const importFile = (file: File): Promise<void> => run(async () => {
    const r = await importProject(new Uint8Array(await file.arrayBuffer()));
    await openNew(r.project, r.blobs);
    if (r.missing.length) notify(`同梱されていないフォントがあります：${r.missing.map((a) => a.name).join('、')}。「画像・フォント」から追加してください。`, 'error');
  });

  return (
    <main className="list">
      <div className="list-head">
        <h1>ラベル印刷スタジオ</h1>
        <div className="row">
          <FileButton label="プロジェクトファイルを読み込む" accept=".labelproj,.zip" onFiles={([f]) => void importFile(f!)} />
          <button className="primary" disabled={busy} onClick={() => setCreating(true)}>新しく作る</button>
        </div>
      </div>
      {items === null ? <p>読み込んでいます…</p> : items.length === 0 ? (
        <div className="empty">
          <p>まだプロジェクトがありません。</p>
          <p>ラベルを1枚デザインし、ExcelやCSVの表をつなぐと、全行分を用紙に並べて印刷できます。</p>
        </div>
      ) : (
        <ul className="projects">
          {items.map((p) => (
            <li key={p.id}>
              <button className="project-open" disabled={busy} onClick={() => void run(() => open(p.id))}>
                <strong>{p.name}</strong>
                <span>{p.rows.toLocaleString()}行・更新 {new Date(p.updatedAt).toLocaleString('ja-JP', { dateStyle: 'medium', timeStyle: 'short' })}</span>
              </button>
              <div className="row">
                <button disabled={busy} aria-label={`${p.name}を複製`} onClick={() => void run(async () => { await duplicateProject(p.id); await refresh(); })}>複製</button>
                <button disabled={busy} aria-label={`${p.name}を書き出す`} onClick={() => void run(async () => {
                  const r = await openProject(p.id);
                  await exportToFile(r.project, r.blobs);
                })}>書き出す</button>
                <button disabled={busy} aria-label={`${p.name}を削除`} onClick={() => setDeleting(p)}>削除</button>
              </div>
            </li>
          ))}
        </ul>
      )}
      <p className="note">ブラウザのデータを消すとプロジェクトも消えます。大切なものは「書き出す」でファイルに残してください。</p>
      {creating && <NewLabelDialog onClose={() => setCreating(false)} onCreate={(p) => { setCreating(false); void run(() => openNew(p)); }} />}
      {deleting && (
        <Dialog title="プロジェクトを削除しますか？" onClose={() => setDeleting(null)} actions={<>
          <button onClick={() => setDeleting(null)}>キャンセル</button>
          <button className="danger" onClick={() => { const { id } = deleting; setDeleting(null); void run(async () => { await deleteProject(id); await refresh(); }); }}>削除する</button>
        </>}>
          <p>「{deleting.name}」をこのブラウザから削除します。元に戻せません。</p>
        </Dialog>
      )}
    </main>
  );
}

export async function exportToFile(...args: Parameters<typeof exportProject>): Promise<void> {
  const { bytes, omittedFonts } = await exportProject(...args);
  download(bytes, `${safeFileName(args[0].name)}.labelproj`, 'application/zip');
  useStore.getState().notify(omittedFonts.length
    ? `書き出しました。再配布の確認がないフォント（${omittedFonts.join('、')}）は含めていません。読み込む側で追加してください。`
    : 'プロジェクトファイルに書き出しました。');
}

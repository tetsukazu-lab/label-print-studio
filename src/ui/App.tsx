import { useEffect } from 'react';
import { useRegisterSW } from 'virtual:pwa-register/react';
import { useStore } from '../state/store';
import { ErrorBoundary } from './ErrorBoundary';
import { ProjectList } from './ProjectList';
import { Workspace } from './Workspace';

export function App() {
  const project = useStore((s) => s.project);
  const notices = useStore((s) => s.notices);
  return (
    <div className="app">
      <UpdateBanner />
      <ErrorBoundary key={project?.id ?? 'list'}>{project ? <Workspace project={project} /> : <ProjectList />}</ErrorBoundary>
      <footer>
        <span>ラベル印刷スタジオ v{__APP_VERSION__}</span>
        <a href={`${import.meta.env.BASE_URL}licenses.txt`} target="_blank" rel="noreferrer">ライセンス</a>
        <span>データはこのブラウザの中だけに保存され、外部には送信されません。</span>
      </footer>
      <div className="toasts">{notices.map((n) => <Toast key={n.id} {...n} />)}</div>
    </div>
  );
}

function Toast({ id, text, kind }: { id: number; text: string; kind: 'info' | 'error' }) {
  const dismiss = useStore((s) => s.dismissNotice);
  useEffect(() => {
    if (kind === 'error') return;
    const t = setTimeout(() => dismiss(id), 6000);
    return () => clearTimeout(t);
  }, [id, kind, dismiss]);
  return <div className={`toast ${kind}`} role={kind === 'error' ? 'alert' : 'status'}><span>{text}</span><button onClick={() => dismiss(id)} aria-label="通知を閉じる">×</button></div>;
}

/** 更新は、編集中の内容を保存できたあとにだけ適用する。 */
function UpdateBanner() {
  const notify = useStore((s) => s.notify);
  const { needRefresh: [needRefresh], updateServiceWorker } = useRegisterSW({
    onOfflineReady: () => notify('オフラインでも使えるようになりました。'),
  });
  if (!needRefresh) return null;
  const update = async (): Promise<void> => {
    if (await useStore.getState().flush()) await updateServiceWorker(true);
    else notify('編集中の内容を保存できないため、更新を中止しました。', 'error');
  };
  return <div className="banner" role="status">新しい版があります。<button onClick={() => void update()}>保存して更新</button></div>;
}

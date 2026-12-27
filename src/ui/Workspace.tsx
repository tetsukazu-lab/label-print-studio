import { useEffect, useState } from 'react';
import type { Project } from '../domain/types';
import { useStore, type SaveState } from '../state/store';
import { AssetsView } from './AssetsView';
import { DataView } from './DataView';
import { DesignView } from './DesignView';
import { OutputView } from './OutputView';
import { PaperView } from './PaperView';
import { exportToFile } from './ProjectList';

const TABS = [['design', 'デザイン'], ['data', 'データ'], ['assets', '画像・フォント'], ['paper', '用紙'], ['output', 'プレビュー・印刷']] as const;
export type TabId = (typeof TABS)[number][0];
const SAVE_TEXT: Record<SaveState, string> = { saved: '保存済み', dirty: '未保存の変更あり', saving: '保存中…', error: '保存できません', conflict: '保存を停止中' };

export function Workspace({ project }: { project: Project }) {
  const [tab, setTab] = useState<TabId>('design');
  const { past, future, save, saveMessage } = useStore();
  const { undo, redo, mutate, close, flush, saveAsCopy, reload, notify } = useStore.getState();

  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
      const k = e.key.toLowerCase();
      if (k === 's') { e.preventDefault(); void flush(); return; }
      // 入力欄の中では、文字の取り消しを優先する
      if (e.target instanceof HTMLElement && e.target.matches('input:not([type=color]):not([type=checkbox]), textarea:not([data-nav])')) return;
      if (k === 'z') { e.preventDefault(); if (e.shiftKey) redo(); else undo(); }
      if (k === 'y') { e.preventDefault(); redo(); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [flush, redo, undo]);

  const attempt = (p: Promise<unknown>): void => { p.catch((e: unknown) => notify((e as Error).message, 'error')); };

  return (
    <div className="workspace">
      <header>
        <button onClick={() => attempt(close())}>← 一覧</button>
        <input className="title" aria-label="プロジェクト名" value={project.name} maxLength={200} onChange={(e) => mutate((p) => ({ ...p, name: e.target.value }), 'name')} />
        <nav role="tablist" aria-label="画面">
          {TABS.map(([id, label]) => <button key={id} role="tab" id={`tab-${id}`} aria-selected={tab === id} aria-controls="panel" onClick={() => setTab(id)}>{label}</button>)}
        </nav>
        <span className={`save ${save}`} role="status">{SAVE_TEXT[save]}</span>
        <button disabled={!past.length} onClick={undo} title="Ctrl+Z">元に戻す</button>
        <button disabled={!future.length} onClick={redo} title="Ctrl+Shift+Z">やり直す</button>
        <button onClick={() => attempt(exportToFile(project, useStore.getState().blobs))}>書き出す</button>
      </header>
      {save === 'error' && <div className="banner error" role="alert">{saveMessage}<button onClick={() => void flush()}>もう一度保存</button></div>}
      {save === 'conflict' && (
        <div className="banner error" role="alert">{saveMessage}このタブの変更は保存されていません。
          <button onClick={() => attempt(saveAsCopy())}>別のプロジェクトとして保存</button>
          <button onClick={() => attempt(reload())}>このタブの変更を捨てて開き直す</button>
        </div>
      )}
      <div className="panel" id="panel" role="tabpanel" aria-labelledby={`tab-${tab}`}>
        {tab === 'design' && <DesignView project={project} goTo={setTab} />}
        {tab === 'data' && <DataView project={project} />}
        {tab === 'assets' && <AssetsView project={project} />}
        {tab === 'paper' && <PaperView project={project} />}
        {tab === 'output' && <OutputView project={project} goTo={setTab} />}
      </div>
    </div>
  );
}

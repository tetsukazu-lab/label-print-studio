import { useEffect, useMemo, useRef, useState } from 'react';
import type { Issue, Project } from '../domain/types';
import { assetForPdf } from '../io/assets';
import { buildLabelScene } from '../render/labelScene';
import { buildPageScene, preflight, type Preflight } from '../render/pageScene';
import { SceneSvg } from '../render/SceneSvg';
import { useRenderContext } from '../state/resources';
import { useStore } from '../state/store';
import { Dialog, download, safeFileName } from './fields';
import type { TabId } from './Workspace';

const SHOWN = 100;

export function OutputView({ project, goTo }: { project: Project; goTo(t: TabId): void }) {
  const { ctx, fonts, ready, urls } = useRenderContext(project);
  const activeRow = useStore((s) => s.activeRow);
  const { notify, select, setActiveRow } = useStore.getState();
  const [view, setView] = useState<'page' | 'label'>('page');
  const [pageWanted, setPage] = useState(0);
  const [zoom, setZoom] = useState(1);
  const [check, setCheck] = useState<{ for: unknown; result: Preflight } | null>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const [printing, setPrinting] = useState(false);
  const abort = useRef<AbortController>(null);
  const frame = useRef<HTMLIFrameElement>(null);
  const area = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 600, h: 600 });

  useEffect(() => {
    if (!ready) return;
    const c = new AbortController();
    preflight(ctx, c.signal).then((result) => setCheck({ for: ctx, result }), (e: unknown) => { if (!c.signal.aborted) notify((e as Error).message, 'error'); });
    return () => c.abort();
  }, [ctx, ready, notify]);
  useEffect(() => () => abort.current?.abort(), []);
  useEffect(() => {
    const ro = new ResizeObserver(([e]) => setSize({ w: e!.contentRect.width, h: e!.contentRect.height }));
    ro.observe(area.current!);
    return () => ro.disconnect();
  }, []);

  const result = check?.for === ctx ? check.result : null;
  const pages = result?.pages ?? 0;
  const page = Math.max(0, Math.min(pageWanted, pages - 1));
  const pageScene = useMemo(() => (view === 'page' && result && pages ? buildPageScene(ctx, result.layout, page) : null), [ctx, result, page, pages, view]);
  const labelScene = useMemo(() => (view === 'label' ? buildLabelScene(ctx, project.rows[activeRow] ?? null) : null), [ctx, project.rows, activeRow, view]);
  const [w, h] = view === 'page' ? [project.paper.widthMm, project.paper.heightMm] : [project.label.widthMm, project.label.heightMm];
  const scale = Math.max(0.1, Math.min((size.w - 32) / w, (size.h - 32) / h)) * zoom;
  const count = view === 'page' ? pages : project.rows.length;
  const index = view === 'page' ? page : activeRow;
  const go = (i: number): void => { const v = Math.max(0, Math.min(count - 1, i)); if (view === 'page') setPage(v); else setActiveRow(v); };
  const blocked = !result || result.errors.length > 0 || progress !== null;

  const generate = async (deliver: (bytes: Uint8Array) => void): Promise<void> => {
    const c = new AbortController();
    abort.current = c;
    setProgress(0);
    try {
      const { renderPdf } = await import('../render/pdf');
      const { blobs } = useStore.getState();
      const bytes = await renderPdf({
        ctx, fonts, signal: c.signal,
        onProgress: (done, total) => setProgress(done / total),
        loadImage: (a) => assetForPdf(a, blobs.get(a.hash)!),
      });
      deliver(bytes);
    } catch (e) {
      if (!c.signal.aborted) notify(`PDFを作れませんでした。${(e as Error).message}`, 'error');
    } finally { setProgress(null); }
  };
  const print = (): void => {
    setPrinting(false);
    void generate((bytes) => {
      const url = URL.createObjectURL(new Blob([bytes as Uint8Array<ArrayBuffer>], { type: 'application/pdf' }));
      setTimeout(() => URL.revokeObjectURL(url), 600_000);
      const f = frame.current!;
      f.onload = () => {
        try { f.contentWindow!.focus(); f.contentWindow!.print(); } catch { window.open(url, '_blank'); }
      };
      f.src = url;
    });
  };
  const jump = (i: Issue): void => {
    if (i.rowIndex !== undefined) setActiveRow(i.rowIndex);
    if (i.objectId) { select([i.objectId]); goTo('design'); } else goTo(i.code === 'empty' ? 'data' : 'paper');
  };

  return (
    <div className="output">
      <div className="page-area">
        <div className="toolbar">
          <div className="segment" role="group" aria-label="表示">
            <button aria-pressed={view === 'page'} onClick={() => setView('page')}>用紙</button>
            <button aria-pressed={view === 'label'} onClick={() => setView('label')}>ラベル1枚</button>
          </div>
          <button aria-label="前へ" disabled={index <= 0} onClick={() => go(index - 1)}>‹</button>
          <input aria-label={view === 'page' ? 'ページ番号' : '行番号'} className="pager" type="number" min={1} max={Math.max(1, count)} value={count ? index + 1 : 0} onChange={(e) => go(Number(e.target.value) - 1)} />
          <span>/ {count.toLocaleString()}{view === 'page' ? 'ページ' : '行'}</span>
          <button aria-label="次へ" disabled={index >= count - 1} onClick={() => go(index + 1)}>›</button>
          <span className="sep" />
          <button aria-label="縮小" onClick={() => setZoom((z) => Math.max(0.5, z / 1.25))}>−</button>
          <button onClick={() => setZoom(1)}>全体表示</button>
          <button aria-label="拡大" onClick={() => setZoom((z) => Math.min(10, z * 1.25))}>＋</button>
        </div>
        <div className="scroll" ref={area}>
          <svg className="page" width={w * scale} height={h * scale} viewBox={`0 0 ${w} ${h}`} role="img" aria-label={view === 'page' ? `${page + 1}ページ目の見本` : 'ラベルの見本'}>
            <rect className="paper" width={w} height={h} />
            {pageScene && <SceneSvg prims={pageScene.prims} urls={urls} />}
            {labelScene && <><SceneSvg prims={labelScene.objects.map((o) => o.node)} urls={urls} /><SceneSvg prims={labelScene.frame} urls={urls} /></>}
          </svg>
        </div>
      </div>
      <aside className="props" aria-label="出力">
        <h2>印刷内容</h2>
        {!result ? <p role="status">全行を確認しています…</p> : (
          <>
            <p className="big" role="status">{result.labels.toLocaleString()}行 → {result.labels.toLocaleString()}枚・{result.pages.toLocaleString()}ページ</p>
            <p className="note">表の全行を、表の順番どおりに1枚ずつ印刷します。「データ」の絞り込みは影響しません。</p>
          </>
        )}
        {progress === null ? (
          <div className="stack">
            <button className="primary" disabled={blocked} onClick={() => void generate((b) => { download(b, `${safeFileName(project.name)}.pdf`, 'application/pdf'); notify('PDFを保存しました。印刷するときは倍率を「実際のサイズ（100%）」にしてください。'); })}>PDFを保存</button>
            <button disabled={blocked} onClick={() => setPrinting(true)}>印刷する</button>
          </div>
        ) : <div className="stack"><progress value={progress} aria-label="PDFの作成" /><button onClick={() => abort.current?.abort()}>中止</button></div>}
        {result && result.errors.length > 0 && <IssueList title={`直すまで出力できません（${result.errors.length.toLocaleString()}件）`} kind="error" issues={result.errors} onJump={jump} />}
        {result && result.warnings.length > 0 && <IssueList title={`確認してください（${result.warnings.length.toLocaleString()}件）`} kind="warning" issues={result.warnings} onJump={jump} />}
        {result && !result.errors.length && !result.warnings.length && <p className="ok">問題は見つかりませんでした。</p>}
      </aside>
      <iframe ref={frame} className="print-frame" title="印刷用" aria-hidden tabIndex={-1} />
      {printing && (
        <Dialog title="印刷の前に" onClose={() => setPrinting(false)} actions={<><button onClick={() => setPrinting(false)}>キャンセル</button><button className="primary" onClick={print}>印刷画面を開く</button></>}>
          <p>印刷画面で、次のように設定してください。</p>
          <ul>
            <li>倍率：<strong>実際のサイズ（100%）</strong>。「用紙に合わせる」にすると寸法が変わります。</li>
            <li>用紙：{project.paper.sizeName === 'custom' ? `${project.paper.widthMm}×${project.paper.heightMm}mm` : project.paper.sizeName}（{project.paper.widthMm > project.paper.heightMm ? '横' : '縦'}）</li>
          </ul>
          <p className="note">最初に1ページだけ印刷し、定規で寸法を確かめることをおすすめします。</p>
        </Dialog>
      )}
    </div>
  );
}

/** 同じ内容の指摘は、行をまとめて1つにする。 */
function groupIssues(issues: Issue[]): { first: Issue; rows: number[] }[] {
  const map = new Map<string, { first: Issue; rows: number[] }>();
  for (const i of issues) {
    const key = `${i.objectId}|${i.message}`;
    const g = map.get(key) ?? { first: i, rows: [] };
    if (i.rowIndex !== undefined) g.rows.push(i.rowIndex + 1);
    map.set(key, g);
  }
  return [...map.values()];
}
const rowText = (rows: number[]): string =>
  rows.length === 1 ? `${rows[0]!.toLocaleString()}行目` : `${rows.slice(0, 3).map((r) => r.toLocaleString()).join('、')}${rows.length > 3 ? `…（計${rows.length.toLocaleString()}行）` : '行目'}`;

function IssueList({ title, kind, issues, onJump }: { title: string; kind: 'error' | 'warning'; issues: Issue[]; onJump(i: Issue): void }) {
  const groups = groupIssues(issues);
  return (
    <section className={`issues ${kind}`} role={kind === 'error' ? 'alert' : undefined}>
      <h3>{title}</h3>
      <ul>{groups.slice(0, SHOWN).map((g, n) => <li key={n}><button className="link" onClick={() => onJump(g.first)}>{g.rows.length > 0 && <b>{rowText(g.rows)} </b>}{g.first.message}</button></li>)}</ul>
      {groups.length > SHOWN && <p className="note">ほか{(groups.length - SHOWN).toLocaleString()}種類</p>}
    </section>
  );
}

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { CODE_FORMATS } from '../render/codes';
import { buildLabelScene, isBindable } from '../render/labelScene';
import { alignObjects, boundsOf, distributeObjects, freeSpot, type AlignKind } from '../domain/geometry';
import { createObject, duplicateObjects, removeObjects } from '../domain/project';
import { bindObject, unbindObject } from '../domain/table';
import type { Asset, LabelObject, Project } from '../domain/types';
import { newId } from '../domain/units';
import { useRenderContext } from '../state/resources';
import { useStore } from '../state/store';
import { Canvas } from './Canvas';
import { Check } from './fields';
import { Properties } from './Properties';
import { useAssetImport } from './useAssetImport';
import type { TabId } from './Workspace';

const ADD: [LabelObject['type'], string][] = [['text', 'テキスト'], ['rect', '四角形'], ['ellipse', '楕円'], ['line', '線'], ['image', '画像']];
const ALIGN: [AlignKind, string][] = [['left', '左'], ['center', '左右中央'], ['right', '右'], ['top', '上'], ['middle', '上下中央'], ['bottom', '下']];
let clipboard: { project: Project; ids: Set<string> } | null = null;

export function DesignView({ project, goTo }: { project: Project; goTo(t: TabId): void }) {
  const { selection, activeRow } = useStore();
  const { mutate, select, setActiveRow, notify } = useStore.getState();
  const { ctx, ready, urls } = useRenderContext(project);
  const assetImport = useAssetImport();
  const [showLinks, setShowLinks] = useState(true);
  const [grid, setGrid] = useState(false);
  const [guides, setGuides] = useState(true);
  const row = project.rows[activeRow] ?? null;
  const scene = useMemo(() => buildLabelScene(ctx, row, row ? activeRow : undefined), [ctx, row, activeRow]);
  const ids = useMemo(() => new Set(selection), [selection]);
  const selected = project.label.objects.filter((o) => ids.has(o.id));

  const add = (type: LabelObject['type'], patch: Partial<LabelObject> = {}): void => {
    const o = createObject(type, 0, 0, patch as never);
    const { widthMm: W, heightMm: H } = project.label;
    // 小さいラベルでも中に収まる大きさで、中央に置く
    const s = Math.min(1, (W * 0.9) / o.widthMm, (H * 0.9) / o.heightMm);
    const [widthMm, heightMm] = [o.widthMm * s, o.heightMm * s];
    const placed = { ...o, widthMm, heightMm, ...freeSpot(project.label.objects.map(boundsOf), widthMm, heightMm, W, H) };
    mutate((p) => ({ ...p, label: { ...p.label, objects: [...p.label.objects, placed] } }));
    select([o.id]);
  };
  /** 登録済みの画像を、縦横比を保った枠で置く */
  const placeImage = (a: Asset): void => {
    const s = 20 / Math.max(a.widthPx!, a.heightPx!);
    add('image', { name: a.name.slice(0, 100), assetId: a.id, widthMm: Math.max(0.5, a.widthPx! * s), heightMm: Math.max(0.5, a.heightPx! * s) } as Partial<LabelObject>);
  };
  const setObjects = useCallback((fn: (list: LabelObject[]) => LabelObject[], key?: string) =>
    mutate((p) => ({ ...p, label: { ...p.label, objects: fn(p.label.objects) } }), key), [mutate]);
  const unlockedIds = useCallback(() => new Set(project.label.objects.filter((o) => ids.has(o.id) && !o.locked).map((o) => o.id)), [project, ids]);

  const duplicate = useCallback((source: Project, which: ReadonlySet<string>) => {
    const p = useStore.getState().project!;
    // 貼り付け元が消えていても、控えた内容から複製する
    const have = new Set(p.label.objects.map((o) => o.id));
    const ghosts = source.label.objects.filter((o) => which.has(o.id) && !have.has(o.id));
    const base = { ...p, label: { ...p.label, objects: [...p.label.objects, ...ghosts] }, bindings: [...p.bindings, ...source.bindings.filter((b) => ghosts.some((g) => g.id === b.objectId))] };
    const r = duplicateObjects(base, which);
    mutate(() => removeObjects(r.project, new Set(ghosts.map((g) => g.id))));
    select(r.ids);
  }, [mutate, select]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.target instanceof HTMLElement && e.target.closest('input, textarea, select, dialog')) return;
      const mod = e.ctrlKey || e.metaKey;
      const k = e.key.toLowerCase();
      if (mod && k === 'a') { e.preventDefault(); select(project.label.objects.map((o) => o.id)); return; }
      if (mod && k === 'v' && clipboard) { e.preventDefault(); if (clipboard.project.id === project.id) duplicate(clipboard.project, clipboard.ids); return; }
      if (!ids.size) return;
      if (mod && k === 'c') { e.preventDefault(); clipboard = { project, ids }; return; }
      if (mod && k === 'd') { e.preventDefault(); duplicate(project, ids); return; }
      if (mod) return;
      if (k === 'delete' || k === 'backspace') { e.preventDefault(); mutate((p) => removeObjects(p, unlockedIds())); return; }
      if (k === 'escape') { select([]); return; }
      const d = { arrowleft: [-1, 0], arrowright: [1, 0], arrowup: [0, -1], arrowdown: [0, 1] }[k];
      if (d) {
        e.preventDefault();
        const s = e.shiftKey ? 1 : 0.1;
        const move = unlockedIds();
        setObjects((list) => list.map((o) => (move.has(o.id) ? { ...o, xMm: o.xMm + d[0]! * s, yMm: o.yMm + d[1]! * s } : o)), `nudge:${selection.join()}`);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [project, ids, selection, duplicate, mutate, select, setObjects, unlockedIds]);

  const group = (): void => { const g = newId(); setObjects((l) => l.map((o) => (ids.has(o.id) ? { ...o, groupId: g } : o))); };
  const ungroup = (): void => setObjects((l) => l.map((o) => (ids.has(o.id) ? { ...o, groupId: undefined } : o)));
  const order = (dir: 'front' | 'back'): void => setObjects((l) => {
    const a = l.filter((o) => ids.has(o.id)), b = l.filter((o) => !ids.has(o.id));
    return dir === 'front' ? [...b, ...a] : [...a, ...b];
  });

  const root = useRef<HTMLDivElement>(null);
  const onDropColumn = (columnId: string, objectId: string | null): void => {
    if (!objectId) return;
    const o = project.label.objects.find((x) => x.id === objectId);
    if (!o || !isBindable(o)) { notify('図形と線には列をつなげません。テキスト・画像・コードにつないでください。', 'error'); return; }
    mutate((p) => bindObject(p, objectId, columnId));
    select([objectId]);
  };

  return (
    <div className="design" ref={root}>
      <aside className="columns" aria-label="表の列">
        <h2>表の列</h2>
        {project.columns.length === 0 ? (
          <div className="empty small"><p>表を読み込むと、列をラベルにつなげます。</p><button onClick={() => goTo('data')}>データを開く</button></div>
        ) : (
          <>
            <div className="row-nav">
              <button aria-label="前の行" disabled={activeRow <= 0} onClick={() => setActiveRow(activeRow - 1)}>‹</button>
              <span>{project.rows.length ? `${(activeRow + 1).toLocaleString()} / ${project.rows.length.toLocaleString()}行目` : '行なし'}</span>
              <button aria-label="次の行" disabled={activeRow >= project.rows.length - 1} onClick={() => setActiveRow(activeRow + 1)}>›</button>
            </div>
            <p className="note">右端の●をラベル上の物までドラッグすると、つながります。</p>
            <ColumnList project={project} root={root} rowIndex={activeRow} onDrop={onDropColumn} />
          </>
        )}
      </aside>
      <section className="stage" aria-label="ラベルの編集">
        <div className="toolbar" role="toolbar" aria-label="追加と配置">
          {ADD.map(([t, l]) => <button key={t} onClick={() => add(t)}>＋{l}</button>)}
          <select className="add-code" aria-label="コードを追加" value="" onChange={(e) => {
            const f = e.target.value as keyof typeof CODE_FORMATS;
            const m = CODE_FORMATS[f];
            add('code', { name: m.label, format: f, value: m.sample, showText: !m.matrix, widthMm: m.matrix && f !== 'pdf417' ? 18 : 45, heightMm: m.matrix && f !== 'pdf417' ? 18 : 15 } as Partial<LabelObject>);
          }}>
            <option value="" disabled>＋コード</option>
            {Object.entries(CODE_FORMATS).map(([f, m]) => <option key={f} value={f}>{m.label}</option>)}
          </select>
          <span className="sep" />
          <Check label="つながりを表示" checked={showLinks} onChange={setShowLinks} />
          <Check label="グリッド" checked={grid} onChange={setGrid} />
          <Check label="スマートガイド" checked={guides} onChange={setGuides} />
        </div>
        {selected.length > 0 && (
          <div className="toolbar" role="toolbar" aria-label="選択中の操作">
            <span className="muted">{selected.length > 1 ? '整列' : 'ラベルに整列'}</span>
            {ALIGN.map(([k, l]) => <button key={k} onClick={() => setObjects((list) => alignObjects(list, ids, k, { w: project.label.widthMm, h: project.label.heightMm }))}>{l}</button>)}
            {selected.length > 2 && <><button onClick={() => setObjects((l) => distributeObjects(l, ids, 'x'))}>横に均等</button><button onClick={() => setObjects((l) => distributeObjects(l, ids, 'y'))}>縦に均等</button></>}
            <span className="sep" />
            <button onClick={() => order('front')}>最前面</button><button onClick={() => order('back')}>最背面</button>
            {selected.length > 1 && <button onClick={group}>グループ化</button>}
            {selected.some((o) => o.groupId) && <button onClick={ungroup}>グループ解除</button>}
            <button onClick={() => duplicate(project, ids)}>複製</button>
            <button onClick={() => mutate((p) => removeObjects(p, unlockedIds()))} disabled={selected.every((o) => o.locked)}>削除</button>
          </div>
        )}
        <Canvas project={project} scene={scene} urls={urls} gridMm={grid ? 1 : undefined} guides={guides} />
        <div className="issues-line" role="status">
          {!ready ? 'フォントを読み込んでいます…' : scene.issues.length === 0 ? '' : (
            <ul>{scene.issues.slice(0, 4).map((i, n) => <li key={n} className={i.severity}><button className="link" onClick={() => i.objectId && select([i.objectId])}>{i.message}</button></li>)}{scene.issues.length > 4 && <li>ほか{scene.issues.length - 4}件</li>}</ul>
          )}
        </div>
      </section>
      <Properties project={project} selected={selected} setObjects={setObjects} goTo={goTo} urls={urls} assetImport={assetImport} placeImage={placeImage} />
      {assetImport.dialog}
      {showLinks && <Links project={project} root={root} selection={ids} />}
    </div>
  );
}

function ColumnList({ project, root, rowIndex, onDrop }: { project: Project; root: React.RefObject<HTMLDivElement | null>; rowIndex: number; onDrop(columnId: string, objectId: string | null): void }) {
  const [drag, setDrag] = useState<{ x1: number; y1: number; x2: number; y2: number } | null>(null);
  const row = project.rows[rowIndex];
  const target = (x: number, y: number): string | null =>
    document.elementsFromPoint(x, y).map((el) => el.getAttribute('data-object-id')).find(Boolean) ?? null;
  return (
    <>
      <ul className="column-list">
        {project.columns.map((c) => (
          <li key={c.id} data-column-chip={c.id}>
            <span className="column-name">{c.name}</span>
            <span className="column-value">{row?.values[c.id] || '（空）'}</span>
            <span className="port" role="img" aria-label={`${c.name}をつなぐ`} data-column-port={c.id}
              onPointerDown={(e) => {
                e.preventDefault();
                e.currentTarget.setPointerCapture(e.pointerId);
                const b = root.current!.getBoundingClientRect(), p = e.currentTarget.getBoundingClientRect();
                setDrag({ x1: p.x + p.width / 2 - b.x, y1: p.y + p.height / 2 - b.y, x2: e.clientX - b.x, y2: e.clientY - b.y });
              }}
              onPointerMove={(e) => { if (drag) { const b = root.current!.getBoundingClientRect(); setDrag({ ...drag, x2: e.clientX - b.x, y2: e.clientY - b.y }); } }}
              onPointerUp={(e) => { if (drag) { setDrag(null); onDrop(c.id, target(e.clientX, e.clientY)); } }}
              onPointerCancel={() => setDrag(null)} />
          </li>
        ))}
      </ul>
      {drag && <svg className="links dragging" aria-hidden><path d={curve(drag)} /><circle cx={drag.x2} cy={drag.y2} r={5} /></svg>}
    </>
  );
}

interface Line { x1: number; y1: number; x2: number; y2: number }
const curve = ({ x1, y1, x2, y2 }: Line): string => { const d = Math.max(30, Math.abs(x2 - x1) / 2); return `M${x1} ${y1}C${x1 + d} ${y1} ${x2 - d} ${y2} ${x2} ${y2}`; };

/** 列と物を結ぶ線。実際の画面位置から求めるので、スクロールや拡大に追従する。 */
function Links({ project, root, selection }: { project: Project; root: React.RefObject<HTMLDivElement | null>; selection: ReadonlySet<string> }) {
  const [lines, setLines] = useState<(Line & { objectId: string; name: string })[]>([]);
  const { mutate, select } = useStore.getState();
  const measure = useCallback(() => {
    const el = root.current;
    if (!el) return;
    const b = el.getBoundingClientRect();
    const list = el.querySelector('.column-list')?.getBoundingClientRect();
    const stage = el.querySelector('.canvas')?.getBoundingClientRect();
    if (!list || !stage) { setLines((l) => (l.length ? [] : l)); return; }
    const next = project.bindings.flatMap((k) => {
      const from = el.querySelector(`[data-column-port="${CSS.escape(k.columnId)}"]`)?.getBoundingClientRect();
      const to = el.querySelector(`[data-object-id="${CSS.escape(k.objectId)}"]`)?.getBoundingClientRect();
      if (!from || !to) return [];
      const clampY = (y: number, r: DOMRect): number => Math.min(Math.max(y, r.top), r.bottom);
      const x2 = Math.min(Math.max(to.x, stage.left), stage.right);
      return [{ x1: from.x + from.width / 2 - b.x, y1: clampY(from.y + from.height / 2, list) - b.y, x2: x2 - b.x, y2: clampY(to.y + to.height / 2, stage) - b.y, objectId: k.objectId, name: k.columnName }];
    });
    setLines((prev) => (JSON.stringify(prev) === JSON.stringify(next) ? prev : next));
  }, [project, root]);
  useLayoutEffect(measure);
  useEffect(() => {
    const el = root.current!;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    const svg = el.querySelector('.canvas svg');
    if (svg) ro.observe(svg);
    el.addEventListener('scroll', measure, true);
    return () => { ro.disconnect(); el.removeEventListener('scroll', measure, true); };
  }, [measure, root]);
  return (
    <svg className="links" aria-label="列とのつながり">
      {lines.map((l) => {
        const on = selection.has(l.objectId);
        const mx = (l.x1 + l.x2) / 2, my = (l.y1 + l.y2) / 2;
        return (
          <g key={l.objectId} className={on ? 'on' : ''}>
            <path className="hit" d={curve(l)} onPointerDown={() => select([l.objectId])} />
            <path d={curve(l)} /><circle cx={l.x2} cy={l.y2} r={4} />
            {on && (
              <g className="cut" role="button" tabIndex={0} aria-label={`${l.name}とのつながりを外す`} transform={`translate(${mx} ${my})`}
                onClick={() => mutate((p) => unbindObject(p, l.objectId))} onKeyDown={(e) => { if (e.key === 'Enter') mutate((p) => unbindObject(p, l.objectId)); }}>
                <circle r={9} /><path d="M-3.5-3.5 3.5 3.5M3.5-3.5-3.5 3.5" />
              </g>
            )}
          </g>
        );
      })}
    </svg>
  );
}

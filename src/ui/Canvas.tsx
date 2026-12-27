import { useEffect, useMemo, useRef, useState } from 'react';
import { boundsOf, normalizeAngle, resizeObject, snapMove, unionBounds, type Box, type Point } from '../domain/geometry';
import { scaleObject } from '../domain/imposition';
import type { LabelObject, Project } from '../domain/types';
import { ptToMm, roundMm } from '../domain/units';
import type { LabelScene } from '../render/labelScene';
import { SceneSvg, type AssetUrls } from '../render/SceneSvg';
import { useStore } from '../state/store';

type Drag =
  | { kind: 'move'; start: Point; origin: LabelObject[]; moved: boolean; clickId: string; key: string }
  | { kind: 'resize'; start: Point; origin: LabelObject[]; hx: number; hy: number; key: string }
  | { kind: 'rotate'; origin: LabelObject; key: string }
  | { kind: 'marquee'; start: Point; now: Point; base: string[] };

const HANDLES: [number, number][] = [[-1, -1], [0, -1], [1, -1], [1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0]];
const PAD_MM = 6;
let dragSerial = 0;

export function Canvas({ project, scene, urls, gridMm, guides }: { project: Project; scene: LabelScene; urls: AssetUrls; gridMm?: number; guides: boolean }) {
  const { widthMm: W, heightMm: H, objects } = project.label;
  const selection = useStore((s) => s.selection);
  const { mutate, select } = useStore.getState();
  const box = useRef<HTMLDivElement>(null);
  const svg = useRef<SVGSVGElement>(null);
  const [fit, setFit] = useState(8);
  const [zoom, setZoom] = useState(1);
  const [drag, setDrag] = useState<Drag | null>(null);
  const [snapped, setSnapped] = useState<{ x: number[]; y: number[] }>({ x: [], y: [] });
  const ids = useMemo(() => new Set(selection), [selection]);

  useEffect(() => {
    const el = box.current!;
    const measure = (): void => setFit(Math.max(0.5, Math.min((el.clientWidth - 24) / (W + PAD_MM * 2), (el.clientHeight - 24) / (H + PAD_MM * 2), 16)));
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [W, H]);
  const scale = fit * zoom;
  const px = 1 / scale;

  const point = (e: React.PointerEvent): Point => {
    const r = svg.current!.getBoundingClientRect();
    return { x: (e.clientX - r.x) / scale - PAD_MM, y: (e.clientY - r.y) / scale - PAD_MM };
  };
  const withGroup = (id: string): string[] => {
    const g = objects.find((o) => o.id === id)?.groupId;
    return g ? objects.filter((o) => o.groupId === g).map((o) => o.id) : [id];
  };
  const begin = (e: React.PointerEvent, d: Drag): void => { e.stopPropagation(); svg.current!.setPointerCapture(e.pointerId); setDrag(d); };

  const onObjectDown = (e: React.PointerEvent, o: LabelObject): void => {
    if (e.button !== 0) return;
    const members = withGroup(o.id);
    let next = selection;
    if (e.shiftKey) next = ids.has(o.id) ? selection.filter((i) => !members.includes(i)) : [...selection, ...members];
    else if (!ids.has(o.id)) next = members;
    select(next);
    const set = new Set(next);
    begin(e, { kind: 'move', start: point(e), origin: objects.filter((x) => set.has(x.id) && !x.locked), moved: false, clickId: o.id, key: `drag${++dragSerial}` });
  };
  const replace = (list: LabelObject[], key: string): void => {
    const map = new Map(list.map((o) => [o.id, o]));
    mutate((p) => ({ ...p, label: { ...p.label, objects: p.label.objects.map((o) => map.get(o.id) ?? o) } }), key);
  };

  const onMove = (e: React.PointerEvent): void => {
    if (!drag) return;
    const at = point(e);
    if (drag.kind === 'marquee') {
      setDrag({ ...drag, now: at });
      const b = { x: Math.min(drag.start.x, at.x), y: Math.min(drag.start.y, at.y), w: Math.abs(at.x - drag.start.x), h: Math.abs(at.y - drag.start.y) };
      const hit = objects.filter((o) => { const q = boundsOf(o); return q.x < b.x + b.w && q.x + q.w > b.x && q.y < b.y + b.h && q.y + q.h > b.y; });
      select([...new Set([...drag.base, ...hit.flatMap((o) => withGroup(o.id))])]);
      return;
    }
    if (drag.kind === 'rotate') {
      const o = drag.origin;
      const a = (Math.atan2(at.y - o.yMm - o.heightMm / 2, at.x - o.xMm - o.widthMm / 2) * 180) / Math.PI + 90;
      const step = e.shiftKey ? 15 : 1;
      replace([{ ...o, rotation: normalizeAngle(Math.round(a / step) * step) }], drag.key);
      return;
    }
    const d = { x: at.x - drag.start.x, y: at.y - drag.start.y };
    if (drag.kind === 'move') {
      if (!drag.moved && Math.hypot(d.x, d.y) < 3 * px) return;
      if (!drag.moved) setDrag({ ...drag, moved: true });
      if (!drag.origin.length) return;
      if (e.shiftKey) { if (Math.abs(d.x) > Math.abs(d.y)) d.y = 0; else d.x = 0; }
      const start = unionBounds(drag.origin.map(boundsOf))!;
      const moving = new Set(drag.origin.map((o) => o.id));
      // Alt を押している間は吸着しない
      const s = e.altKey ? { dx: 0, dy: 0, guidesX: [], guidesY: [] }
        : snapMove({ ...start, x: start.x + d.x, y: start.y + d.y }, objects.filter((o) => !moving.has(o.id)).map(boundsOf), { w: W, h: H }, { threshold: 6 * px, grid: gridMm, guides });
      setSnapped({ x: s.guidesX, y: s.guidesY });
      replace(drag.origin.map((o) => ({ ...o, xMm: o.xMm + d.x + s.dx, yMm: o.yMm + d.y + s.dy })), drag.key);
      return;
    }
    const [one] = drag.origin;
    if (drag.origin.length === 1 && one) {
      if (gridMm && !e.altKey && one.rotation === 0) {
        const edge = { x: drag.hx < 0 ? one.xMm : one.xMm + one.widthMm, y: drag.hy < 0 ? one.yMm : one.yMm + one.heightMm };
        d.x = Math.round((edge.x + d.x) / gridMm) * gridMm - edge.x;
        d.y = Math.round((edge.y + d.y) / gridMm) * gridMm - edge.y;
      }
      const square = one.type === 'code' && ['qrcode', 'datamatrix', 'gs1datamatrix'].includes(one.format);
      replace([resizeObject(one, drag.hx, drag.hy, d, e.shiftKey || square)], drag.key);
      return;
    }
    const b = unionBounds(drag.origin.map(boundsOf))!;
    const s = Math.max(0.05, Math.max((b.w + drag.hx * d.x) / b.w, (b.h + drag.hy * d.y) / b.h));
    const ax = drag.hx < 0 ? b.x + b.w : b.x, ay = drag.hy < 0 ? b.y + b.h : b.y;
    replace(drag.origin.map((o) => {
      const q = scaleObject({ ...o, xMm: o.xMm - ax, yMm: o.yMm - ay }, s, s);
      return { ...q, xMm: q.xMm + ax, yMm: q.yMm + ay };
    }), drag.key);
  };
  const onUp = (e: React.PointerEvent): void => {
    // 複数選択のまま動かさずに離したら、その1つ（グループ）だけを選び直す
    if (drag?.kind === 'move' && !drag.moved && !e.shiftKey && selection.length > 1) select(withGroup(drag.clickId));
    setDrag(null);
    setSnapped({ x: [], y: [] });
  };

  const selected = objects.filter((o) => ids.has(o.id));
  const free = selected.filter((o) => !o.locked);
  const single = selected.length === 1 ? selected[0]! : null;
  const frame: (Box & { rotation: number }) | null = single
    ? { x: single.xMm, y: single.yMm, w: single.widthMm, h: single.heightMm, rotation: single.rotation }
    : selected.length ? { ...unionBounds(selected.map(boundsOf))!, rotation: 0 } : null;
  const handles = !free.length ? [] : single?.type === 'line' ? HANDLES.filter(([, y]) => y === 0) : single ? HANDLES : HANDLES.filter(([x, y]) => x && y);

  return (
    <>
      <div className="canvas" ref={box}>
        <svg ref={svg} width={(W + PAD_MM * 2) * scale} height={(H + PAD_MM * 2) * scale} viewBox={`${-PAD_MM} ${-PAD_MM} ${W + PAD_MM * 2} ${H + PAD_MM * 2}`}
          role="application" aria-label={`ラベル ${roundMm(W)}×${roundMm(H)}mm`} tabIndex={0}
          onPointerDown={(e) => {
            if (e.button !== 0) return;
            const base = e.shiftKey ? selection : [];
            select(base);
            const at = point(e);
            begin(e, { kind: 'marquee', start: at, now: at, base });
          }}
          onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp}>
          <rect className="paper" x={0} y={0} width={W} height={H} />
          {gridMm && (
            <>
              <defs><pattern id="grid" width={5} height={5} patternUnits="userSpaceOnUse"><path d="M1 0V5M2 0V5M3 0V5M4 0V5M0 1H5M0 2H5M0 3H5M0 4H5" className="grid-minor" /><path d="M0 0V5M0 0H5" className="grid-major" /></pattern></defs>
              <rect x={0} y={0} width={W} height={H} fill="url(#grid)" pointerEvents="none" />
            </>
          )}
          <g pointerEvents="none">
            <SceneSvg prims={scene.objects.map((o) => o.node)} urls={urls} />
            <SceneSvg prims={scene.frame} urls={urls} />
          </g>
          {objects.map((o) => {
            // 細い線でも掴めるよう、当たり判定を広げる
            const grow = Math.max(0, (8 * px - o.heightMm) / 2);
            const empty = scene.objects.find((s) => s.objectId === o.id)?.node.children.length === 0;
            return (
              <rect key={o.id} data-object-id={o.id} data-name={o.name} x={o.xMm} y={o.yMm - grow} width={o.widthMm} height={o.heightMm + grow * 2}
                transform={`rotate(${o.rotation} ${o.xMm + o.widthMm / 2} ${o.yMm + o.heightMm / 2})`}
                className={`hit${empty ? ' vacant' : ''}${ids.has(o.id) ? ' selected' : ''}`} strokeWidth={px} strokeDasharray={empty ? `${4 * px} ${3 * px}` : undefined}
                onPointerDown={(e) => onObjectDown(e, o)} />
            );
          })}
          {snapped.x.map((x) => <line key={`x${x}`} className="guide" x1={x} x2={x} y1={-PAD_MM} y2={H + PAD_MM} strokeWidth={px} />)}
          {snapped.y.map((y) => <line key={`y${y}`} className="guide" y1={y} y2={y} x1={-PAD_MM} x2={W + PAD_MM} strokeWidth={px} />)}
          {frame && (
            <g transform={`rotate(${frame.rotation} ${frame.x + frame.w / 2} ${frame.y + frame.h / 2})`}>
              <rect className="frame" x={frame.x} y={frame.y} width={frame.w} height={frame.h} strokeWidth={1.5 * px} />
              {single && !single.locked && (
                <>
                  <line className="stem" x1={frame.x + frame.w / 2} x2={frame.x + frame.w / 2} y1={frame.y} y2={frame.y - 20 * px} strokeWidth={px} />
                  <circle className="handle rotate" data-handle="rotate" cx={frame.x + frame.w / 2} cy={frame.y - 20 * px} r={5 * px} strokeWidth={1.5 * px}
                    onPointerDown={(e) => begin(e, { kind: 'rotate', origin: single, key: `drag${++dragSerial}` })} />
                </>
              )}
              {handles.map(([hx, hy]) => (
                <rect key={`${hx},${hy}`} className="handle" data-handle={`${hx},${hy}`} x={frame.x + (frame.w * (hx + 1)) / 2 - 4 * px} y={frame.y + (frame.h * (hy + 1)) / 2 - 4 * px}
                  width={8 * px} height={8 * px} strokeWidth={1.5 * px} style={{ cursor: hx && hy ? (hx === hy ? 'nwse-resize' : 'nesw-resize') : hx ? 'ew-resize' : 'ns-resize' }}
                  onPointerDown={(e) => begin(e, { kind: 'resize', start: point(e), origin: free, hx, hy, key: `drag${++dragSerial}` })} />
              ))}
            </g>
          )}
          {drag?.kind === 'marquee' && <rect className="marquee" x={Math.min(drag.start.x, drag.now.x)} y={Math.min(drag.start.y, drag.now.y)} width={Math.abs(drag.now.x - drag.start.x)} height={Math.abs(drag.now.y - drag.start.y)} strokeWidth={px} />}
        </svg>
      </div>
      <div className="zoom">
        <button aria-label="縮小" onClick={() => setZoom((z) => Math.max(0.25, z / 1.25))}>−</button>
        <button onClick={() => setZoom(1)}>全体表示</button>
        <button aria-label="拡大" onClick={() => setZoom((z) => Math.min(12, z * 1.25))}>＋</button>
        <span className="muted">{roundMm(W)} × {roundMm(H)} mm・表示倍率 {Math.round(scale * ptToMm(0.75) * 100)}%</span>
      </div>
    </>
  );
}

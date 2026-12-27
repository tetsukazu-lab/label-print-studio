import { useMemo, useState } from 'react';
import { applyPaper, cellsForPage, computeLayout, pageCount, resizeLabel, type ResizeMode } from '../domain/imposition';
import { cropSegments, cutSegments } from '../domain/marks';
import { PAPER_SIZES } from '../domain/project';
import type { LineMark, Marks, Paper, PaperSizeName, Project } from '../domain/types';
import { roundMm } from '../domain/units';
import { buildPageScene } from '../render/pageScene';
import { SceneSvg } from '../render/SceneSvg';
import { useRenderContext } from '../state/resources';
import { useStore } from '../state/store';
import { Check, ColorField, NumberField, SelectField } from './fields';

export function PaperView({ project }: { project: Project }) {
  const { paper, label } = project;
  const mutate = useStore((s) => s.mutate);
  const [mode, setMode] = useState<ResizeMode>('scale');
  const { ctx, urls } = useRenderContext(project);
  const layout = useMemo(() => computeLayout(paper, label), [paper, label]);
  const set = (patch: Partial<Paper>, key = Object.keys(patch).join()): void => mutate((p) => applyPaper(p, { ...p.paper, ...patch }, mode), `paper.${key}`);
  const setMark = <K extends keyof Marks>(k: K, patch: Partial<Marks[K]>): void =>
    mutate((p) => ({ ...p, paper: { ...p.paper, marks: { ...p.paper.marks, [k]: { ...p.paper.marks[k], ...patch } } } }), `marks.${k}.${Object.keys(patch).join()}`);
  const setLabel = (w: number, h: number): void => mutate((p) => ({ ...p, label: resizeLabel(p.label, w, h, mode) }), 'label.size');
  const landscape = paper.widthMm > paper.heightMm;
  const setSize = (sizeName: PaperSizeName, wide: boolean): void => {
    const [a, b] = sizeName === 'custom' ? [Math.min(paper.widthMm, paper.heightMm), Math.max(paper.widthMm, paper.heightMm)] : PAPER_SIZES[sizeName];
    set({ sizeName, widthMm: wide ? b : a, heightMm: wide ? a : b }, 'size');
  };
  const { cut, frame, crop } = paper.marks;
  const cells = cellsForPage(layout, paper, Math.max(project.rows.length, 0), 0);
  const all = cellsForPage(layout, paper, layout.perPage, 0);
  const page = useMemo(() => (project.rows.length && layout.perPage ? buildPageScene(ctx, layout, 0) : null), [ctx, layout, project.rows.length]);

  return (
    <div className="paper-view">
      <div className="props wide">
        <fieldset><legend>用紙</legend>
          <div className="grid2">
            <SelectField label="サイズ" value={paper.sizeName} options={[['A3', 'A3'], ['A4', 'A4'], ['A5', 'A5'], ['B4', 'B4（JIS）'], ['B5', 'B5（JIS）'], ['custom', '自由なサイズ']] as const} onChange={(v) => setSize(v, landscape)} />
            <SelectField label="向き" value={landscape ? 'l' : 'p'} options={[['p', '縦'], ['l', '横']] as const} onChange={(v) => setSize(paper.sizeName, v === 'l')} />
            {paper.sizeName === 'custom' && <><NumberField label="用紙の幅" value={paper.widthMm} min={20} max={2000} onChange={(widthMm) => set({ widthMm })} /><NumberField label="用紙の高さ" value={paper.heightMm} min={20} max={2000} onChange={(heightMm) => set({ heightMm })} /></>}
          </div>
          <div className="grid2">
            {([['top', '上の余白'], ['bottom', '下の余白'], ['left', '左の余白'], ['right', '右の余白']] as const).map(([k, l]) => <NumberField key={k} label={l} value={paper.margins[k]} min={0} max={1000} onChange={(v) => set({ margins: { ...paper.margins, [k]: v } }, `margin.${k}`)} />)}
          </div>
        </fieldset>
        <fieldset><legend>ラベルの並べ方</legend>
          <SelectField label="決め方" value={paper.layoutMode} options={[['size', 'ラベルの寸法を決める'], ['grid', '列数と行数を決める']] as const}
            onChange={(layoutMode) => set(layoutMode === 'grid' ? { layoutMode, columns: layout.columns || paper.columns, rows: layout.rows || paper.rows } : { layoutMode }, 'mode')} />
          <div className="grid2">
            {paper.layoutMode === 'size' ? <>
              <NumberField label="ラベルの幅" value={label.widthMm} min={1} max={2000} onChange={(w) => setLabel(w, label.heightMm)} />
              <NumberField label="ラベルの高さ" value={label.heightMm} min={1} max={2000} onChange={(h) => setLabel(label.widthMm, h)} />
            </> : <>
              <NumberField label="列数" unit="" integer value={paper.columns} min={1} max={200} onChange={(columns) => set({ columns })} />
              <NumberField label="行数" unit="" integer value={paper.rows} min={1} max={200} onChange={(rows) => set({ rows })} />
            </>}
            <NumberField label="横の間隔" value={paper.gapXMm} min={0} max={500} onChange={(gapXMm) => set({ gapXMm })} />
            <NumberField label="縦の間隔" value={paper.gapYMm} min={0} max={500} onChange={(gapYMm) => set({ gapYMm })} />
            <SelectField label="余りの扱い" value={paper.align} options={[['top-left', '左上に寄せる'], ['center', '中央に置く']] as const} onChange={(align) => set({ align })} />
            <SelectField<ResizeMode> label="寸法を変えたとき" value={mode} options={[['scale', '中の物も拡大・縮小'], ['keep', '中の物の大きさは維持']] as const} onChange={setMode} />
          </div>
        </fieldset>
        <fieldset><legend>裁断線</legend>
          <Check label="裁断線を印刷する" checked={cut.enabled} onChange={(enabled) => setMark('cut', { enabled })} />
          {cut.enabled && <MarkFields mark={cut} onChange={(p) => setMark('cut', p)} />}
        </fieldset>
        <fieldset><legend>装飾枠</legend>
          <Check label="ラベルごとに枠を付ける" checked={frame.enabled} onChange={(enabled) => setMark('frame', { enabled })} />
          {frame.enabled && <><MarkFields mark={frame} onChange={(p) => setMark('frame', p)} />
            <div className="grid2">
              <NumberField label="枠の内側余白" value={frame.insetMm} min={0} max={100} step={0.5} onChange={(insetMm) => setMark('frame', { insetMm })} />
              <NumberField label="枠の角の丸み" value={frame.radiusMm} min={0} max={100} step={0.5} onChange={(radiusMm) => setMark('frame', { radiusMm })} />
              <Check label="二重線" checked={frame.double} onChange={(double) => setMark('frame', { double })} />
              {frame.double && <NumberField label="二重線の間隔" value={frame.doubleGapMm} min={0.1} max={50} step={0.1} onChange={(doubleGapMm) => setMark('frame', { doubleGapMm })} />}
            </div></>}
        </fieldset>
        <fieldset><legend>トンボ</legend>
          <Check label="用紙の端にトンボを付ける" checked={crop.enabled} onChange={(enabled) => setMark('crop', { enabled })} />
          {crop.enabled && <><MarkFields mark={crop} onChange={(p) => setMark('crop', p)} />
            <div className="grid2">
              <NumberField label="トンボの長さ" value={crop.lengthMm} min={1} max={50} onChange={(lengthMm) => setMark('crop', { lengthMm })} />
              <NumberField label="ラベルからの距離" value={crop.offsetMm} min={0} max={50} step={0.5} onChange={(offsetMm) => setMark('crop', { offsetMm })} />
            </div></>}
        </fieldset>
      </div>
      <div className="page-area">
        {layout.issues.length ? <p className="warning" role="alert">{layout.issues[0]!.message}</p> : (
          <p role="status"><strong>1ページに{layout.columns}列×{layout.rows}行＝{layout.perPage}枚</strong>（ラベル {roundMm(layout.labelWidthMm, 2)}×{roundMm(layout.labelHeightMm, 2)}mm）
            {project.rows.length > 0 && `・${project.rows.length.toLocaleString()}行を${pageCount(layout, project.rows.length).toLocaleString()}ページに印刷`}</p>
        )}
        <svg className="page fit" viewBox={`0 0 ${paper.widthMm} ${paper.heightMm}`} role="img" aria-label="用紙の見本">
          <rect className="paper" width={paper.widthMm} height={paper.heightMm} />
          <rect className="margin" x={paper.margins.left} y={paper.margins.top} width={Math.max(0, paper.widthMm - paper.margins.left - paper.margins.right)} height={Math.max(0, paper.heightMm - paper.margins.top - paper.margins.bottom)} />
          {all.slice(cells.length).map((c) => <rect key={c.rowIndex} className="vacant-cell" x={c.xMm} y={c.yMm} width={layout.labelWidthMm} height={layout.labelHeightMm} />)}
          {page ? <SceneSvg prims={page.prims} urls={urls} /> : [
            ...(cut.enabled ? cutSegments(all, layout).map((s) => ({ s, m: cut })) : []),
            ...(crop.enabled ? cropSegments(all, layout, crop.lengthMm, crop.offsetMm).map((s) => ({ s, m: crop })) : []),
          ].map(({ s, m }, i) => <line key={i} {...s} stroke={m.color} strokeWidth={m.widthMm} />)}
        </svg>
        <p className="note">余白がプリンターの印刷できない範囲より狭いと、端が欠けることがあります。</p>
      </div>
    </div>
  );
}

function MarkFields({ mark, onChange }: { mark: LineMark; onChange(p: Partial<LineMark>): void }) {
  return (
    <div className="grid2">
      <NumberField label="線の太さ" value={mark.widthMm} min={0.05} max={10} step={0.05} onChange={(widthMm) => onChange({ widthMm })} />
      <ColorField label="線の色" value={mark.color} onChange={(color) => onChange({ color })} />
      <SelectField label="線の種類" value={mark.dash} options={[['solid', '実線'], ['dashed', '破線'], ['dotted', '点線']] as const} onChange={(dash) => onChange({ dash })} />
    </div>
  );
}

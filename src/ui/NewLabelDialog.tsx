import { useState } from 'react';
import { applyPaper, cellsForPage, computeLayout } from '../domain/imposition';
import { PAPER_SIZES, paperSize } from '../domain/project';
import type { Paper, PaperSizeName, Project } from '../domain/types';
import { roundMm } from '../domain/units';
import { newProject } from '../state/store';
import { Dialog, NumberField, SelectField } from './fields';
import { LabelSizeFields, LayoutModeField } from './LabelSizeFields';

const CHOICES: readonly (readonly [PaperSizeName, string])[] = [['A4', 'A4'], ['A3', 'A3'], ['A5', 'A5'], ['B4', 'B4（JIS）'], ['B5', 'B5（JIS）'], ['custom', '自由なサイズ']];

/** 新しいラベルの最初の画面。用紙を選び、その分割か寸法でラベルのサイズを決める。 */
export function NewLabelDialog({ onClose, onCreate }: { onClose(): void; onCreate(project: Project): void }) {
  const [draft, setDraft] = useState(() => {
    const p = newProject();
    return applyPaper(p, { ...p.paper, layoutMode: 'grid' }, 'keep');
  });
  const { paper, label } = draft;
  const layout = computeLayout(paper, label);
  const landscape = paper.widthMm > paper.heightMm;
  const set = (patch: Partial<Paper>): void => setDraft((p) => applyPaper(p, { ...p.paper, ...patch }, 'keep'));
  const { left, right, top, bottom } = paper.margins;

  return (
    <Dialog title="用紙を選んでラベルのサイズを決める" onClose={onClose} actions={<>
      <button onClick={onClose}>キャンセル</button>
      <button className="primary" disabled={layout.issues.length > 0} onClick={() => onCreate(draft)}>このサイズで作る</button>
    </>}>
      <div className="new-label">
        <div className="stack">
          <fieldset><legend>1. 用紙</legend>
            <div className="paper-choices">
              {CHOICES.map(([name, text]) => (
                <label key={name}>
                  <input type="radio" name="paper-size" checked={paper.sizeName === name} onChange={() => set(paperSize(paper, name, landscape))} />
                  <span>{text}<small>{name === 'custom' ? '幅と高さを入力' : `${PAPER_SIZES[name][0]}×${PAPER_SIZES[name][1]}mm`}</small></span>
                </label>
              ))}
            </div>
            <div className={paper.sizeName === 'custom' ? 'grid2 three' : 'grid2'}>
              {paper.sizeName === 'custom' ? <>
                <NumberField label="用紙の幅" value={paper.widthMm} min={20} max={2000} onChange={(widthMm) => set({ widthMm })} />
                <NumberField label="用紙の高さ" value={paper.heightMm} min={20} max={2000} onChange={(heightMm) => set({ heightMm })} />
              </> : <SelectField label="向き" value={landscape ? 'l' : 'p'} options={[['p', '縦'], ['l', '横']] as const} onChange={(v) => set(paperSize(paper, paper.sizeName, v === 'l'))} />}
              <NumberField label="四辺の余白" value={top} min={0} max={1000} onChange={(v) => set({ margins: { top: v, right: v, bottom: v, left: v } })} />
            </div>
          </fieldset>
          <fieldset><legend>2. ラベルのサイズ</legend>
            <LayoutModeField paper={paper} label={label} onPaper={set} />
            <div className="grid2">
              <LabelSizeFields paper={paper} label={label} onPaper={set} onLabel={(widthMm, heightMm) => setDraft((p) => ({ ...p, label: { ...p.label, widthMm, heightMm } }))} />
            </div>
          </fieldset>
        </div>
        <div className="new-label-preview">
          <svg viewBox={`0 0 ${paper.widthMm} ${paper.heightMm}`} role="img" aria-label="用紙の見本">
            <rect className="paper" width={paper.widthMm} height={paper.heightMm} />
            <rect className="margin" x={left} y={top} width={Math.max(0, paper.widthMm - left - right)} height={Math.max(0, paper.heightMm - top - bottom)} />
            {cellsForPage(layout, paper, layout.perPage, 0).map((c) => <rect key={c.rowIndex} className="new-label-cell" x={c.xMm} y={c.yMm} width={layout.labelWidthMm} height={layout.labelHeightMm} />)}
          </svg>
          {layout.issues.length ? <p className="warning" role="alert">{layout.issues[0]!.message}</p> : (
            <p role="status"><strong>ラベル {roundMm(layout.labelWidthMm, 2)}×{roundMm(layout.labelHeightMm, 2)}mm</strong><br />1ページに{layout.columns}列×{layout.rows}行＝{layout.perPage}枚</p>
          )}
        </div>
      </div>
      <p className="note">あとから「用紙」で変えられます。ラベルの間隔や裁断線も「用紙」で設定します。</p>
    </Dialog>
  );
}

import { computeLayout } from '../domain/imposition';
import type { Label, Paper } from '../domain/types';
import { NumberField, SelectField } from './fields';

interface Props { paper: Paper; label: Pick<Label, 'widthMm' | 'heightMm'>; onPaper(patch: Partial<Paper>, key?: string): void; onLabel(widthMm: number, heightMm: number): void }

export function LayoutModeField({ paper, label, onPaper }: Omit<Props, 'onLabel'>) {
  return (
    <SelectField label="決め方" value={paper.layoutMode} options={[['size', 'ラベルの寸法を決める'], ['grid', '列数と行数を決める']] as const}
      onChange={(layoutMode) => {
        const layout = computeLayout(paper, label);
        onPaper(layoutMode === 'grid' ? { layoutMode, columns: layout.columns || paper.columns, rows: layout.rows || paper.rows } : { layoutMode }, 'mode');
      }} />
  );
}

/** 決め方に応じて、ラベルの寸法か列数・行数を入力する。 */
export function LabelSizeFields({ paper, label, onPaper, onLabel }: Props) {
  return paper.layoutMode === 'size' ? <>
    <NumberField label="ラベルの幅" value={label.widthMm} min={1} max={2000} onChange={(w) => onLabel(w, label.heightMm)} />
    <NumberField label="ラベルの高さ" value={label.heightMm} min={1} max={2000} onChange={(h) => onLabel(label.widthMm, h)} />
  </> : <>
    <NumberField label="列数" unit="" integer value={paper.columns} min={1} max={200} onChange={(columns) => onPaper({ columns })} />
    <NumberField label="行数" unit="" integer value={paper.rows} min={1} max={200} onChange={(rows) => onPaper({ rows })} />
  </>;
}

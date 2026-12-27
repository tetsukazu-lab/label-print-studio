import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { roundMm } from '../domain/units';

export function Field({ label, children, hint }: { label: string; children: (id: string) => ReactNode; hint?: string }) {
  const id = useId();
  return <div className="field"><label htmlFor={id}>{label}</label>{children(id)}{hint && <small>{hint}</small>}</div>;
}

interface NumberProps { label: string; value: number | null; onChange(v: number): void; unit?: string; min?: number; max?: number; step?: number; digits?: number; integer?: boolean; disabled?: boolean }
/** 入力の途中では反映せず、Enterか移動で確定する。範囲外と数字以外は元に戻す。 */
export function NumberField({ label, value, onChange, unit = 'mm', min = -10_000, max = 10_000, step = 1, digits = 2, integer, disabled }: NumberProps) {
  const shown = value === null ? '' : String(roundMm(value, integer ? 0 : digits));
  const [draft, setDraft] = useState<string | null>(null);
  const [invalid, setInvalid] = useState(false);
  const commit = (text: string): void => {
    setDraft(null);
    if (text === shown) { setInvalid(false); return; }
    const v = Number(text.normalize('NFKC').trim());
    const ok = text.trim() !== '' && Number.isFinite(v) && v >= min && v <= max && (!integer || Number.isInteger(v));
    setInvalid(!ok);
    if (ok) onChange(v);
  };
  return (
    <Field label={unit ? `${label}（${unit}）` : label} hint={invalid ? `${min > -10_000 ? `${min}以上` : ''}${max < 10_000 ? `${max}以下` : ''}の${integer ? '整数' : '数値'}を入力してください` : undefined}>
      {(id) => (
        <input id={id} type="text" inputMode="decimal" value={draft ?? shown} disabled={disabled} aria-invalid={invalid || undefined}
          onChange={(e) => setDraft(e.target.value)} onFocus={(e) => e.target.select()}
          onBlur={(e) => { if (draft !== null) commit(e.target.value); }}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing) return;
            if (e.key === 'Enter') commit(e.currentTarget.value);
            if (e.key === 'Escape') setDraft(null);
            if ((e.key === 'ArrowUp' || e.key === 'ArrowDown') && value !== null) {
              e.preventDefault();
              setDraft(null);
              onChange(Math.min(max, Math.max(min, value + (e.key === 'ArrowUp' ? step : -step))));
            }
          }} />
      )}
    </Field>
  );
}

export function SelectField<T extends string>({ label, value, options, onChange, hint }: { label: string; value: T; options: readonly (readonly [T, string])[]; onChange(v: T): void; hint?: string }) {
  return <Field label={label} hint={hint}>{(id) => <select id={id} value={value} onChange={(e) => onChange(e.target.value as T)}>{options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>}</Field>;
}

export function ColorField({ label, value, onChange }: { label: string; value: string; onChange(v: string): void }) {
  return <Field label={label}>{(id) => <input id={id} type="color" value={value} onChange={(e) => onChange(e.target.value)} />}</Field>;
}

export function Check({ label, checked, onChange }: { label: string; checked: boolean; onChange(v: boolean): void }) {
  return <label className="check"><input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />{label}</label>;
}

export function Dialog({ title, onClose, children, actions }: { title: string; onClose(): void; children: ReactNode; actions: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => {
    const d = ref.current!;
    if (!d.open) d.showModal();
    return () => d.close();
  }, []);
  return (
    <dialog ref={ref} aria-labelledby={titleId} onCancel={(e) => { e.preventDefault(); onClose(); }}>
      <h2 id={titleId}>{title}</h2>
      <div className="dialog-body">{children}</div>
      <div className="dialog-actions">{actions}</div>
    </dialog>
  );
}

/** ファイル選択。同じファイルを続けて選べるよう、毎回値を消す。 */
export function FileButton({ label, accept, multiple, onFiles, className }: { label: string; accept: string; multiple?: boolean; onFiles(files: File[]): void; className?: string }) {
  const ref = useRef<HTMLInputElement>(null);
  return (
    <>
      <button type="button" className={className} onClick={() => ref.current!.click()}>{label}</button>
      <input ref={ref} type="file" hidden accept={accept} multiple={multiple} aria-label={label}
        onChange={(e) => { const files = [...(e.target.files ?? [])]; e.target.value = ''; if (files.length) onFiles(files); }} />
    </>
  );
}

export function download(bytes: Uint8Array, name: string, type: string): void {
  const url = URL.createObjectURL(new Blob([bytes as Uint8Array<ArrayBuffer>], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
export const safeFileName = (name: string): string => name.replace(/[\\/:*?"<>|\p{Cc}]/gu, '_').trim().slice(0, 100) || 'ラベル';

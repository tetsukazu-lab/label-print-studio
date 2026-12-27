import Papa from 'papaparse';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  addColumn, addRows, applyReplace, buildTable, filterRows, pasteCells, planReplace, removeColumn, removeRows, renameColumn, replaceText, sortRows,
  type ParsedTable,
} from '../domain/table';
import type { Project } from '../domain/types';
import { decodeText, parseClipboard, parseDelimited, type CsvEncoding } from '../io/csv';
import { openXlsx, type Workbook } from '../io/xlsx';
import { useStore } from '../state/store';
import { Dialog, Field, FileButton, SelectField } from './fields';

const ROW_H = 30;
const COL_W = 170;
const HEAD_W = 64;
const MAX_FILE = 100 * 1024 * 1024;
interface Cell { r: number; c: number }
type Source = { name: string } & ({ kind: 'xlsx'; book: Workbook } | { kind: 'csv'; bytes: Uint8Array });

export function DataView({ project }: { project: Project }) {
  const { mutate, notify } = useStore.getState();
  const [source, setSource] = useState<Source | null>(null);
  const [filter, setFilter] = useState<{ columnId: string | null; text: string }>({ columnId: null, text: '' });
  const [replacing, setReplacing] = useState(false);
  const rows = useMemo(() => filterRows(project, filter), [project, filter]);
  const filtered = filter.text !== '';
  const [range, setRange] = useState<{ a: Cell; b: Cell }>({ a: { r: 0, c: 0 }, b: { r: 0, c: 0 } });
  const r0 = Math.min(range.a.r, range.b.r), r1 = Math.min(Math.max(range.a.r, range.b.r), rows.length - 1);

  const load = async (file: File): Promise<void> => {
    try {
      if (file.size > MAX_FILE) throw new Error('ファイルが大きすぎます（上限100MB）。');
      const bytes = new Uint8Array(await file.arrayBuffer());
      const isExcel = /\.(xlsx|xlsm|xls)$/i.test(file.name) || (bytes[0] === 0x50 && bytes[1] === 0x4b);
      setSource(isExcel ? { kind: 'xlsx', name: file.name, book: await openXlsx(bytes) } : { kind: 'csv', name: file.name, bytes });
    } catch (e) { notify(`${file.name}：${(e as Error).message}`, 'error'); }
  };

  return (
    <div className="data" onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); const f = e.dataTransfer.files[0]; if (f) void load(f); }}>
      <div className="toolbar">
        <FileButton className="primary" label={project.columns.length ? '表を差し替える' : 'Excel・CSVを読み込む'} accept=".xlsx,.xlsm,.xls,.csv,.tsv,.txt" onFiles={([f]) => void load(f!)} />
        <span className="sep" />
        <button onClick={() => mutate((p) => addRows(p.columns.length ? p : addColumn(p)))}>行を追加</button>
        <button disabled={!rows.length} onClick={() => mutate((p) => removeRows(p, new Set(rows.slice(r0, r1 + 1).map((r) => r.id))))}>選択行を削除{r1 > r0 ? `（${r1 - r0 + 1}行）` : ''}</button>
        <button onClick={() => mutate((p) => addColumn(p))}>列を追加</button>
        <button disabled={!project.rows.length} onClick={() => setReplacing(true)}>検索と置換</button>
        <span className="sep" />
        <select aria-label="絞り込む列" value={filter.columnId ?? ''} onChange={(e) => setFilter({ ...filter, columnId: e.target.value || null })}>
          <option value="">すべての列</option>
          {project.columns.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
        <input type="search" aria-label="絞り込む文字" placeholder="絞り込み" value={filter.text} onChange={(e) => setFilter({ ...filter, text: e.target.value })} />
        <span className="count" role="status">{filtered ? `表示 ${rows.length.toLocaleString()}行 / ` : ''}<strong>印刷 {project.rows.length.toLocaleString()}行</strong>{filtered && '（絞り込みは印刷に影響しません）'}</span>
      </div>
      {project.columns.length === 0 ? (
        <div className="empty">
          <p>ExcelやCSVのファイルをここにドロップするか、「Excel・CSVを読み込む」を押してください。</p>
          <p>1行目が列名、2行目からが1行につき1枚のラベルになります。元のファイルは変更しません。</p>
        </div>
      ) : <Grid project={project} rows={rows} range={range} setRange={setRange} allowNewRows={!filtered} />}
      {source && <ImportDialog source={source} project={project} onClose={() => setSource(null)} onDone={() => { setSource(null); setFilter({ columnId: null, text: '' }); setRange({ a: { r: 0, c: 0 }, b: { r: 0, c: 0 } }); }} />}
      {replacing && <ReplaceDialog project={project} rowIds={new Set(rows.map((r) => r.id))} filtered={filtered} onClose={() => setReplacing(false)} />}
    </div>
  );
}

function Grid({ project, rows, range, setRange, allowNewRows }: { project: Project; rows: Project['rows']; range: { a: Cell; b: Cell }; setRange(r: { a: Cell; b: Cell }): void; allowNewRows: boolean }) {
  const { mutate, notify } = useStore.getState();
  const { columns } = project;
  const box = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const [view, setView] = useState({ top: 0, left: 0, h: 600, w: 1000 });
  /** null は移動モード。文字列は入力中の内容。 */
  const [draft, setDraft] = useState<string | null>(null);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [menu, setMenu] = useState<string | null>(null);
  const dragging = useRef(false);
  const clamp = (x: Cell): Cell => ({ r: Math.max(0, Math.min(rows.length - 1, x.r)), c: Math.max(0, Math.min(columns.length - 1, x.c)) });
  const active = clamp(range.a), end = clamp(range.b);
  const [r0, r1] = [Math.min(active.r, end.r), Math.max(active.r, end.r)];
  const [c0, c1] = [Math.min(active.c, end.c), Math.max(active.c, end.c)];
  const row = rows[active.r], column = columns[active.c];

  useEffect(() => {
    const el = box.current!;
    const ro = new ResizeObserver(() => setView((v) => ({ ...v, h: el.clientHeight, w: el.clientWidth })));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  useEffect(() => {
    if (!menu) return;
    const close = (e: PointerEvent): void => { if (!(e.target as HTMLElement).closest('.menu, .menu-button')) setMenu(null); };
    window.addEventListener('pointerdown', close);
    return () => window.removeEventListener('pointerdown', close);
  }, [menu]);

  const reveal = ({ r, c }: Cell): void => {
    const el = box.current!;
    const top = r * ROW_H, left = c * COL_W;
    if (top < el.scrollTop) el.scrollTop = top;
    else if (top + ROW_H * 2 > el.scrollTop + el.clientHeight) el.scrollTop = top + ROW_H * 2 - el.clientHeight;
    if (left < el.scrollLeft) el.scrollLeft = left;
    else if (left + COL_W + HEAD_W > el.scrollLeft + el.clientWidth) el.scrollLeft = left + COL_W + HEAD_W - el.clientWidth;
  };
  const move = (dr: number, dc: number, extend = false): void => {
    const next = clamp(extend ? { r: end.r + dr, c: end.c + dc } : { r: active.r + dr, c: active.c + dc });
    setRange(extend ? { a: active, b: next } : { a: next, b: next });
    reveal(next);
  };
  const commit = (): void => {
    if (draft === null || !row || !column) return;
    setDraft(null);
    if (draft === (row.values[column.id] ?? '')) return;
    mutate((p) => ({ ...p, rows: p.rows.map((x) => (x.id === row.id ? { ...x, values: { ...x.values, [column.id]: draft } } : x)) }));
  };
  const clear = (): void => {
    const set = new Set(rows.slice(r0, r1 + 1).map((r) => r.id));
    const blank = Object.fromEntries(columns.slice(c0, c1 + 1).map((c) => [c.id, '']));
    mutate((p) => ({ ...p, rows: p.rows.map((r) => (set.has(r.id) ? { ...r, values: { ...r.values, ...blank } } : r)) }));
  };
  const onKey = (e: React.KeyboardEvent<HTMLTextAreaElement>): void => {
    // 変換確定のEnterで移動しない
    if (e.nativeEvent.isComposing || e.keyCode === 229) return;
    const editing = draft !== null;
    if (e.key === 'Enter') {
      if (editing && e.altKey) { e.preventDefault(); const t = e.currentTarget; const at = t.selectionStart; setDraft(`${draft.slice(0, at)}\n${draft.slice(t.selectionEnd)}`); return; }
      e.preventDefault(); commit(); move(e.shiftKey ? -1 : 1, 0);
    } else if (e.key === 'Tab') {
      const at = active.c + (e.shiftKey ? -1 : 1);
      commit();
      // 端ではフォーカスを外へ出し、キーボードで抜けられるようにする
      if (at >= 0 && at < columns.length) { e.preventDefault(); move(0, e.shiftKey ? -1 : 1); }
    } else if (e.key === 'Escape') setDraft(null);
    else if (!editing) {
      const d = ({ ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1], PageUp: [-20, 0], PageDown: [20, 0], Home: [0, -1e6], End: [0, 1e6] } as Record<string, [number, number]>)[e.key];
      if (d) { e.preventDefault(); move(e.ctrlKey || e.metaKey ? d[0] * 1e6 : d[0], e.ctrlKey || e.metaKey ? d[1] * 1e6 : d[1], e.shiftKey); }
      else if (e.key === 'F2') { e.preventDefault(); setDraft(row && column ? (row.values[column.id] ?? '') : ''); }
      else if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); clear(); }
      else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'a') { e.preventDefault(); setRange({ a: { r: 0, c: 0 }, b: { r: rows.length - 1, c: columns.length - 1 } }); }
    }
  };
  const copy = (e: React.ClipboardEvent): void => {
    if (draft !== null) return;
    e.preventDefault();
    e.clipboardData.setData('text/plain', Papa.unparse(rows.slice(r0, r1 + 1).map((r) => columns.slice(c0, c1 + 1).map((c) => r.values[c.id] ?? '')), { delimiter: '\t' }));
  };
  const paste = (e: React.ClipboardEvent): void => {
    if (draft !== null) return;
    e.preventDefault();
    let cells = parseClipboard(e.clipboardData.getData('text/plain'));
    if (!cells.length) return;
    // 1つの値は、選択範囲全体に入れる
    if (cells.length === 1 && cells[0]!.length === 1 && (r1 > r0 || c1 > c0)) cells = Array.from({ length: r1 - r0 + 1 }, () => Array.from({ length: c1 - c0 + 1 }, () => cells[0]![0]!));
    let dropped = 0;
    mutate((p) => { const r = pasteCells(p, rows.map((x) => x.id), r0, c0, cells, allowNewRows); dropped = r.dropped; return r.project; });
    if (dropped) notify(`絞り込み中のため、入りきらない${dropped}行は貼り付けていません。`, 'error');
    setRange({ a: { r: r0, c: c0 }, b: { r: r0 + cells.length - 1, c: c0 + cells[0]!.length - 1 } });
  };
  const focus = (): void => input.current?.focus({ preventScroll: true });
  const pick = (cell: Cell, extend: boolean): void => { commit(); setRange(extend ? { a: active, b: cell } : { a: cell, b: cell }); focus(); };
  const setDrag = (on: boolean): void => { dragging.current = on; };

  const from = Math.max(0, Math.floor(view.top / ROW_H) - 5), to = Math.min(rows.length, Math.ceil((view.top + view.h) / ROW_H) + 5);
  const cf = Math.max(0, Math.floor(view.left / COL_W) - 1), ct = Math.min(columns.length, Math.ceil((view.left + view.w) / COL_W) + 1);
  const bound = new Set(project.bindings.map((b) => b.columnId));
  return (
    <div className="grid" ref={box} role="grid" aria-label="表" aria-rowcount={rows.length + 1} aria-colcount={columns.length}
      onScroll={(e) => { const { scrollTop: top, scrollLeft: left } = e.currentTarget; setView((v) => ({ ...v, top, left })); }} onPointerUp={() => setDrag(false)}>
      <div className="grid-inner" style={{ width: HEAD_W + columns.length * COL_W, height: ROW_H * (rows.length + 1) }}>
        <div className="grid-head" role="row" style={{ height: ROW_H }}>
          <span className="corner" style={{ width: HEAD_W }}>行</span>
          {columns.slice(cf, ct).map((c, k) => {
            const i = cf + k;
            return (
              <div key={c.id} role="columnheader" className="th" style={{ left: HEAD_W + i * COL_W, width: COL_W }}>
                {renaming === c.id ? (
                  <input aria-label="列名" autoFocus defaultValue={c.name} onFocus={(e) => e.target.select()}
                    onBlur={(e) => { setRenaming(null); const v = e.target.value; if (v.trim() && v !== c.name) mutate((p) => renameColumn(p, c.id, v)); }}
                    onKeyDown={(e) => { if (e.nativeEvent.isComposing) return; if (e.key === 'Enter') e.currentTarget.blur(); if (e.key === 'Escape') { e.currentTarget.value = c.name; e.currentTarget.blur(); } }} />
                ) : <span title={c.name} onDoubleClick={() => setRenaming(c.id)}>{c.name}{bound.has(c.id) && <i title="ラベルにつながっています">●</i>}</span>}
                <button className="menu-button" aria-label={`${c.name}の操作`} aria-expanded={menu === c.id} onClick={() => setMenu(menu === c.id ? null : c.id)}>▾</button>
                {menu === c.id && (
                  <div className="menu" role="menu">
                    {([['昇順に並べ替え', () => mutate((p) => sortRows(p, c.id, 'asc'))], ['降順に並べ替え', () => mutate((p) => sortRows(p, c.id, 'desc'))], ['列名を変える', () => setRenaming(c.id)], ['列を削除', () => mutate((p) => removeColumn(p, c.id))]] as const).map(([l, fn]) => (
                      <button key={l} role="menuitem" onClick={() => { setMenu(null); fn(); }}>{l}</button>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
        {rows.slice(from, to).map((r, k) => {
          const i = from + k;
          return (
            <div key={r.id} role="row" aria-rowindex={i + 2} className="tr" style={{ top: ROW_H * (i + 1), height: ROW_H }}
              // クリックで入力欄のフォーカスが外れると、直後の入力を取りこぼす
              onMouseDown={(e) => e.preventDefault()}>
              <span className={`rowhead${i >= r0 && i <= r1 ? ' on' : ''}`} style={{ width: HEAD_W }}
                onPointerDown={(e) => { commit(); setRange({ a: { r: e.shiftKey ? active.r : i, c: 0 }, b: { r: i, c: columns.length - 1 } }); focus(); }}>{i + 1}</span>
              {columns.slice(cf, ct).map((c, j) => {
                const ci = cf + j;
                const on = i >= r0 && i <= r1 && ci >= c0 && ci <= c1;
                return (
                  <span key={c.id} role="gridcell" aria-selected={on} className={`td${on ? ' on' : ''}`} style={{ left: HEAD_W + ci * COL_W, width: COL_W }}
                    onPointerDown={(e) => { if (e.button === 0) { e.preventDefault(); setDrag(true); pick({ r: i, c: ci }, e.shiftKey); } }}
                    onPointerEnter={() => { if (dragging.current) setRange({ a: active, b: { r: i, c: ci } }); }}
                    onDoubleClick={() => setDraft(r.values[c.id] ?? '')}>{r.values[c.id]}</span>
                );
              })}
            </div>
          );
        })}
        {row && column && (
          <textarea ref={input} data-nav={draft === null ? '' : undefined} aria-label={`${active.r + 1}行目 ${column.name}`} className={`cell-input${draft === null ? '' : ' editing'}`} spellCheck={false}
            style={{ left: HEAD_W + active.c * COL_W, top: ROW_H * (active.r + 1), width: COL_W, height: draft?.includes('\n') ? ROW_H * 3 : ROW_H }}
            value={draft ?? ''} onChange={(e) => setDraft(e.target.value)} onKeyDown={onKey} onBlur={commit} onCopy={copy} onCut={(e) => { if (draft === null) { copy(e); clear(); } }} onPaste={paste} />
        )}
      </div>
    </div>
  );
}

function ImportDialog({ source, project, onClose, onDone }: { source: Source; project: Project; onClose(): void; onDone(): void }) {
  const [sheet, setSheet] = useState(() => (source.kind === 'xlsx' ? Math.max(0, source.book.sheets.findIndex((s) => !s.hidden)) : 0));
  const [encoding, setEncoding] = useState<CsvEncoding>('auto');
  const { mutate, notify } = useStore.getState();
  const parsed = useMemo((): { table: ParsedTable; used?: string } | { error: string } => {
    try {
      if (source.kind === 'xlsx') { const { cells, warnings } = source.book.readSheet(sheet); return { table: buildTable(cells, warnings) }; }
      const d = decodeText(source.bytes, encoding);
      const { cells, warnings } = parseDelimited(d.text);
      return { table: buildTable(cells, [...(d.garbled ? ['読めない文字があります。文字コードを変えてみてください。'] : []), ...warnings]), used: d.encoding };
    } catch (e) { return { error: (e as Error).message }; }
  }, [source, sheet, encoding]);
  const table = 'table' in parsed ? parsed.table : null;
  const plan = useMemo(() => (table ? planReplace(project, table) : null), [project, table]);
  const existing = project.columns.length > 0;
  return (
    <Dialog title={existing ? '表を差し替える' : '表を読み込む'} onClose={onClose} actions={<>
      <button onClick={onClose}>キャンセル</button>
      <button className="primary" disabled={!plan} onClick={() => { mutate((p) => applyReplace(p, plan!)); onDone(); notify(`${table!.rows.length.toLocaleString()}行を読み込みました。${table!.rows.length.toLocaleString()}枚のラベルになります。`); }}>
        {existing ? `${table?.rows.length.toLocaleString() ?? 0}行に差し替える` : `${table?.rows.length.toLocaleString() ?? 0}行を読み込む`}
      </button>
    </>}>
      <p>{source.name}</p>
      {source.kind === 'xlsx' ? (
        <SelectField label="シート" value={String(sheet)} options={source.book.sheets.map((s, i) => [String(i), `${s.name}${s.hidden ? '（非表示）' : ''}`] as const)} onChange={(v) => setSheet(Number(v))} />
      ) : (
        <SelectField<CsvEncoding> label="文字コード" value={encoding} options={[['auto', `自動${encoding === 'auto' && 'used' in parsed ? `（${parsed.used}）` : ''}`], ['utf-8', 'UTF-8'], ['shift_jis', 'Shift_JIS'], ['utf-16le', 'UTF-16']] as const} onChange={setEncoding} />
      )}
      {'error' in parsed && <p className="warning" role="alert">{parsed.error}</p>}
      {plan && table && (
        <>
          {existing && plan.missing.length > 0 && <p className="warning" role="alert">ラベルにつながっている列がありません：{plan.missing.join('、')}。差し替えると、つなぎ直すまで印刷できません。</p>}
          {existing && plan.ambiguous.length > 0 && <p className="warning" role="alert">同じ名前の列が複数あり、つなぎ先を決められません：{plan.ambiguous.join('、')}。差し替えたあとにつなぎ直してください。</p>}
          {existing && !plan.missing.length && !plan.ambiguous.length && project.bindings.length > 0 && <p className="ok">つながっている列はすべて見つかりました。</p>}
          {table.warnings.length > 0 && <ul className="warning">{table.warnings.map((w) => <li key={w}>{w}</li>)}</ul>}
          <div className="preview-table"><table>
            <thead><tr>{table.headers.slice(0, 12).map((h) => <th key={h}>{h}</th>)}</tr></thead>
            <tbody>{table.rows.slice(0, 6).map((r, i) => <tr key={i}>{r.slice(0, 12).map((v, j) => <td key={j}>{v}</td>)}</tr>)}</tbody>
          </table></div>
          <p className="note">全{table.rows.length.toLocaleString()}行・{table.headers.length}列{table.rows.length > 6 && '（先頭の6行を表示）'}</p>
        </>
      )}
    </Dialog>
  );
}

function ReplaceDialog({ project, rowIds, filtered, onClose }: { project: Project; rowIds: ReadonlySet<string>; filtered: boolean; onClose(): void }) {
  const [column, setColumn] = useState('');
  const [search, setSearch] = useState('');
  const [text, setText] = useState('');
  const { mutate, notify } = useStore.getState();
  const result = useMemo(() => replaceText(project, rowIds, column || null, search, text), [project, rowIds, column, search, text]);
  return (
    <Dialog title="検索と置換" onClose={onClose} actions={<><button onClick={onClose}>閉じる</button>
      <button className="primary" disabled={!result.cells} onClick={() => { mutate((p) => replaceText(p, rowIds, column || null, search, text).project); notify(`${result.cells.toLocaleString()}個のセルを置き換えました。`); onClose(); }}>すべて置き換える</button></>}>
      <SelectField label="対象の列" value={column} options={[['', 'すべての列'], ...project.columns.map((c) => [c.id, c.name] as const)]} onChange={setColumn} />
      <Field label="検索する文字">{(id) => <input id={id} value={search} onChange={(e) => setSearch(e.target.value)} />}</Field>
      <Field label="置き換える文字">{(id) => <input id={id} value={text} onChange={(e) => setText(e.target.value)} />}</Field>
      <p role="status">{search ? `${result.cells.toLocaleString()}個のセルが見つかりました。` : '大文字と小文字、全角と半角は区別します。'}{filtered && '絞り込みで表示中の行だけが対象です。'}</p>
    </Dialog>
  );
}

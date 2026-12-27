import { describe, expect, it } from 'vitest';
import { decodeText, parseClipboard, parseDelimited } from '../../src/io/csv';
import { applyReplace, bindObject, buildTable, filterRows, pasteCells, planReplace, removeColumn, renameColumn, replaceText, sortRows, MAX_ROWS } from '../../src/domain/table';
import { createObject } from '../../src/domain/project';
import { projectWith } from './helpers';

describe('CSV', () => {
  it('先頭ゼロ・引用符・改行・数式らしい文字をそのまま残す', () => {
    const { cells } = parseDelimited('番号,備考\r\n00123,"a,""b""\n二行目"\r\n0,=1+1\r\n');
    expect(cells).toEqual([['番号', '備考'], ['00123', 'a,"b"\n二行目'], ['0', '=1+1']]);
  });
  it('Shift_JISとUTF-8（BOM付きを含む）を見分ける', () => {
    const sjis = new Uint8Array([0x93, 0xfa, 0x96, 0x7b, 0x2c, 0x87, 0x40]); // 日本,①
    expect(decodeText(sjis)).toEqual({ text: '日本,①', encoding: 'shift_jis', garbled: false });
    expect(decodeText(new TextEncoder().encode('\uFEFF日本')).text).toBe('日本');
    expect(decodeText(sjis, 'utf-8').garbled).toBe(true);
  });
  it('1列だけのデータと途中の空行を扱う', () => {
    const { cells } = parseDelimited('名前\nあ\n\nい\n');
    const t = buildTable(cells);
    expect(t.rows).toEqual([['あ'], ['い']]);
    expect(t.skippedEmptyRows).toBe(1);
  });
  it('表計算からの貼り付けを読む', () => {
    expect(parseClipboard('001\tA\r\n002\t"x\ty"\r\n')).toEqual([['001', 'A'], ['002', 'x\ty']]);
  });
});

describe('見出し', () => {
  it('重複と空の列名に別名を付け、もとの重複を記録する', () => {
    const t = buildTable([['名前', '', '名前', '名前 (2)'], ['a', 'b', 'c', 'd']]);
    expect(t.headers).toEqual(['名前', '列2', '名前 (3)', '名前 (2)']);
    expect(new Set(t.headers).size).toBe(4);
    expect(t.duplicateHeaders).toEqual(['名前']);
  });
  it('空のデータと上限超えを断る', () => {
    expect(() => buildTable([])).toThrow('データがありません');
    expect(() => buildTable([['a'], ...Array.from({ length: MAX_ROWS + 1 }, () => ['x'])])).toThrow('上限');
  });
});

describe('表の編集', () => {
  const p = projectWith(['番号', '名前'], [['10', 'りんご'], ['', 'なし'], ['9', 'ｒｉｎｇｏ']]);
  it('並べ替えは数値を数として比べ、空欄を最後に置く', () => {
    expect(sortRows(p, 'c0', 'asc').rows.map((r) => r.id)).toEqual(['r2', 'r0', 'r1']);
    expect(sortRows(p, 'c0', 'desc').rows.map((r) => r.id)).toEqual(['r0', 'r2', 'r1']);
  });
  it('絞り込みは全角半角を区別せず、元の行を減らさない', () => {
    expect(filterRows(p, { columnId: null, text: 'RINGO' }).map((r) => r.id)).toEqual(['r2']);
    expect(p.rows).toHaveLength(3);
  });
  it('置換は表示中の行だけに行う', () => {
    const r = replaceText(p, new Set(['r0']), null, 'り', 'リ');
    expect(r.cells).toBe(1);
    expect(r.project.rows[0]!.values.c1).toBe('リんご');
  });
  it('貼り付けは足りない列と行を増やし、絞り込み中は行を増やさない', () => {
    const cells = [['1', '2', '3'], ['4', '5', '6']];
    const a = pasteCells(p, ['r0', 'r1', 'r2'], 2, 1, cells, true);
    expect(a.project.columns).toHaveLength(4);
    expect(a.project.rows).toHaveLength(4);
    expect(a.dropped).toBe(0);
    const b = pasteCells(p, ['r2'], 0, 0, cells, false);
    expect(b.project.rows).toHaveLength(3);
    expect(b.dropped).toBe(1);
  });
});

describe('紐付けと差し替え', () => {
  const make = () => {
    const p = projectWith(['商品', '価格'], [['a', '1']]);
    const [t1, t2] = [createObject('text', 0, 0), createObject('text', 0, 0)];
    p.label.objects = [t1, t2];
    return { p: bindObject(bindObject(p, t1.id, 'c0'), t2.id, 'c1'), t1, t2 };
  };
  it('同じ列を複数の物に使え、1つの物には1列だけ', () => {
    const { p, t2 } = make();
    const q = bindObject(p, t2.id, 'c0');
    expect(q.bindings.map((b) => b.columnId)).toEqual(['c0', 'c0']);
  });
  it('列の順序が変わっても維持する', () => {
    const { p } = make();
    const plan = planReplace(p, buildTable([['価格', '新列', '商品'], ['2', 'x', 'b']]));
    expect(plan.missing).toEqual([]);
    const q = applyReplace(p, plan);
    expect(q.columns.map((c) => c.id)).toEqual(['c1', expect.any(String), 'c0']);
    expect(q.rows[0]!.values.c0).toBe('b');
  });
  it('足りない列を報告し、戻った列は再び結び付く', () => {
    const { p } = make();
    const plan = planReplace(p, buildTable([['商品'], ['b']]));
    expect(plan.missing).toEqual(['価格']);
    const q = applyReplace(p, plan);
    const back = applyReplace(q, planReplace(q, buildTable([['価格', '商品'], ['2', 'b']])));
    expect(back.columns.some((c) => c.id === q.bindings[1]!.columnId)).toBe(true);
  });
  it('新しい表で重複する列名には自動で結び付けない', () => {
    const { p } = make();
    const plan = planReplace(p, buildTable([['商品', '商品', '価格'], ['a', 'b', '1']]));
    expect(plan.ambiguous).toEqual(['商品']);
    expect(applyReplace(p, plan).columns.some((c) => c.id === 'c0')).toBe(false);
  });
  it('改名しても紐付けが残り、列を消すと切れたことが残る', () => {
    const { p } = make();
    const q = renameColumn(p, 'c0', '品名');
    expect(q.bindings.find((b) => b.columnId === 'c0')!.columnName).toBe('品名');
    const r = removeColumn(q, 'c0');
    expect(r.bindings).toHaveLength(2);
    expect(r.rows[0]!.values).toEqual({ c1: '1' });
  });
});

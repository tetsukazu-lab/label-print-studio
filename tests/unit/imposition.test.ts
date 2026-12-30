import { describe, expect, it } from 'vitest';
import { applyPaper, cellsForPage, computeLayout, pageCount, resizeLabel } from '../../src/domain/imposition';
import { cropSegments, cutSegments } from '../../src/domain/marks';
import { createObject, createProject, defaultPaper, paperSize } from '../../src/domain/project';

const paper = (patch = {}) => ({ ...defaultPaper(), ...patch });

describe('面付け', () => {
  it('間隔0でちょうど割り切れる寸法は、誤差で列を失わない', () => {
    const l = computeLayout(paper({ margins: { top: 0, right: 0, bottom: 0, left: 0 } }), { widthMm: 210 / 7, heightMm: 297 / 11 });
    expect([l.columns, l.rows]).toEqual([7, 11]);
    // 0.1 の足し算のような誤差が出る寸法
    const m = computeLayout(paper({ widthMm: 100.3, gapXMm: 0.1, margins: { top: 0, right: 0, bottom: 0, left: 0 } }), { widthMm: 10 - 0.06, heightMm: 10 });
    expect(m.columns).toBe(10);
  });
  it('端数は切り捨て、間隔は最後の列に付けない', () => {
    // 有効幅190：60*3+5*2=190
    expect(computeLayout(paper({ gapXMm: 5 }), { widthMm: 60, heightMm: 35 }).columns).toBe(3);
    expect(computeLayout(paper({ gapXMm: 5.01 }), { widthMm: 60, heightMm: 35 }).columns).toBe(2);
  });
  it('行列数の指定から寸法を求める', () => {
    const l = computeLayout(paper({ layoutMode: 'grid', columns: 4, rows: 10, gapXMm: 2, gapYMm: 1 }), { widthMm: 1, heightMm: 1 });
    expect(l.labelWidthMm).toBeCloseTo((190 - 6) / 4);
    expect(l.labelHeightMm).toBeCloseTo((277 - 9) / 10);
  });
  it.each([
    ['負の余白', { margins: { top: -1, right: 0, bottom: 0, left: 0 } }],
    ['負の間隔', { gapXMm: -1 }],
    ['大きすぎる余白', { margins: { top: 0, right: 105, bottom: 0, left: 105 } }],
    ['0列', { layoutMode: 'grid' as const, columns: 0 }],
    ['小数の列', { layoutMode: 'grid' as const, columns: 1.5 }],
    ['NaN', { widthMm: NaN }],
  ])('%s は拒否する', (_, patch) => {
    const l = computeLayout(paper(patch), { widthMm: 60, heightMm: 35 });
    expect(l.issues).toHaveLength(1);
    expect(l.perPage).toBe(0);
  });
  it('用紙より大きいラベルと寸法0のラベルは拒否する', () => {
    expect(computeLayout(paper(), { widthMm: 191, heightMm: 35 }).issues).toHaveLength(1);
    expect(computeLayout(paper(), { widthMm: 0, heightMm: 35 }).issues).toHaveLength(1);
  });
  it.each([0, 1, 20, 21, 22, 63, 100])('%i 行が重複も欠落もなく1回ずつ並ぶ', (n) => {
    const p = paper();
    const l = computeLayout(p, { widthMm: 60, heightMm: 35 });
    expect(l.perPage).toBe(21);
    const pages = Array.from({ length: pageCount(l, n) }, (_, i) => cellsForPage(l, p, n, i));
    expect(pages.flat().map((c) => c.rowIndex)).toEqual(Array.from({ length: n }, (_, i) => i));
    for (const cells of pages) {
      expect(new Set(cells.map((c) => `${c.xMm},${c.yMm}`)).size).toBe(cells.length);
      for (const c of cells) {
        expect(c.xMm + 60).toBeLessThanOrEqual(200 + 1e-6);
        expect(c.yMm + 35).toBeLessThanOrEqual(287 + 1e-6);
      }
    }
  });
  it('中央配置は左右の余りを等しくする', () => {
    const l = computeLayout(paper({ align: 'center' }), { widthMm: 60, heightMm: 35 });
    expect(l.originXMm).toBeCloseTo(15);
  });
});

describe('用紙の種類と向き', () => {
  it('定形は向きに合わせた寸法、自由なサイズは今の寸法を引き継ぐ', () => {
    expect(paperSize(paper(), 'B5', false)).toEqual({ sizeName: 'B5', widthMm: 182, heightMm: 257 });
    expect(paperSize(paper(), 'A3', true)).toEqual({ sizeName: 'A3', widthMm: 420, heightMm: 297 });
    expect(paperSize(paper({ widthMm: 300, heightMm: 100 }), 'custom', true)).toEqual({ sizeName: 'custom', widthMm: 300, heightMm: 100 });
  });
});

describe('ラベルのサイズ変更', () => {
  const label = { widthMm: 60, heightMm: 30, objects: [createObject('text', 10, 5), createObject('code', 40, 5, { widthMm: 10, heightMm: 10 })] };
  it('維持を選ぶとオブジェクトは変わらない', () => {
    expect(resizeLabel(label, 30, 30, 'keep').objects).toEqual(label.objects);
  });
  it('比例拡縮でもコードの縦横比は保つ', () => {
    const [text, code] = resizeLabel(label, 120, 30, 'scale').objects;
    expect(text!.widthMm).toBeCloseTo(80);
    expect(code!.widthMm).toBeCloseTo(code!.heightMm);
    expect(code!.xMm + code!.widthMm / 2).toBeCloseTo(90);
  });
  it('行列数指定に切り替えるとラベル寸法が追従する', () => {
    const p = createProject('a');
    const next = applyPaper(p, { ...p.paper, layoutMode: 'grid', columns: 2, rows: 5 }, 'keep');
    expect(next.label.widthMm).toBeCloseTo(95);
    expect(next.label.heightMm).toBeCloseTo(277 / 5);
  });
});

describe('裁断線とトンボ', () => {
  const p = paper();
  const layout = computeLayout(p, { widthMm: 60, heightMm: 35 });
  it('間隔0の共有線は1回だけ描く', () => {
    const s = cutSegments(cellsForPage(layout, p, 21, 0), layout);
    expect(s).toHaveLength(4 + 8);
    expect(s[0]).toEqual({ x1: 10, y1: 10, x2: 190, y2: 10 });
  });
  it('最終ページではラベルのある場所だけを囲む', () => {
    const s = cutSegments(cellsForPage(layout, p, 4, 0), layout);
    const bottom = s.filter((l) => l.y1 === l.y2 && Math.abs(l.y1 - 80) < 1e-6);
    expect(bottom).toEqual([{ x1: 10, y1: 80, x2: 70, y2: 80 }]);
  });
  it('間隔があるときはラベルごとに囲む', () => {
    const q = paper({ gapXMm: 3, gapYMm: 3 });
    const l = computeLayout(q, { widthMm: 60, heightMm: 35 });
    expect(cutSegments(cellsForPage(l, q, 2, 0), l)).toHaveLength(2 * 2 + 4);
  });
  it('トンボはラベルの範囲の外にだけ描く', () => {
    const cells = cellsForPage(layout, p, 21, 0);
    for (const s of cropSegments(cells, layout, 5, 1)) {
      const inside = (x: number, y: number) => x > 10 && x < 190 && y > 10 && y < 10 + 35 * 7;
      expect(inside(s.x1, s.y1) || inside(s.x2, s.y2)).toBe(false);
    }
    expect(cropSegments([], layout, 5, 1)).toEqual([]);
  });
});

import { describe, expect, it } from 'vitest';
import { alignObjects, boundsOf, distributeObjects, isOutside, resizeObject, rotatePoint, snapMove } from '../../src/domain/geometry';
import { createObject, duplicateObjects, removeObjects, createProject } from '../../src/domain/project';

const rect = (xMm: number, yMm: number, widthMm = 10, heightMm = 10, extra = {}) => createObject('rect', xMm, yMm, { widthMm, heightMm, ...extra });
const ids = (list: { id: string }[]) => new Set(list.map((o) => o.id));

describe('配置', () => {
  it('回転した物の外接矩形ではみ出しを調べる', () => {
    const o = rect(0, 5, 20, 2, { rotation: 90 });
    const b = boundsOf(o);
    expect([b.x, b.y, b.w, b.h].map((v) => Math.round(v * 1e6) / 1e6)).toEqual([9, -4, 2, 20]);
    expect(isOutside(o, 60, 35)).toBe(true);
    expect(isOutside(rect(0, 0, 60, 35), 60, 35)).toBe(false);
  });
  it('複数は選択範囲、1つはラベルを基準に整列する', () => {
    const list = [rect(5, 0), rect(20, 0, 20)];
    expect(alignObjects(list, ids(list), 'right', { w: 60, h: 35 }).map((o) => o.xMm)).toEqual([30, 20]);
    expect(alignObjects(list, ids([list[0]!]), 'center', { w: 60, h: 35 })[0]!.xMm).toBe(25);
  });
  it('グループはまとめて動かし、中の位置関係を保つ', () => {
    const list = [rect(5, 0, 10, 10, { groupId: 'g' }), rect(17, 0, 10, 10, { groupId: 'g' }), rect(40, 0)];
    const out = alignObjects(list, ids(list), 'left', { w: 60, h: 35 });
    expect(out.map((o) => o.xMm)).toEqual([5, 17, 5]);
  });
  it('大きさが違ってもすき間を等しくする', () => {
    const list = [rect(0, 0), rect(12, 0, 20), rect(50, 0)];
    const out = distributeObjects(list, ids(list), 'x');
    expect(out.map((o) => o.xMm)).toEqual([0, 20, 50]);
  });
  it('ロックした物は動かさない', () => {
    const list = [rect(5, 0, 10, 10, { locked: true })];
    expect(alignObjects(list, ids(list), 'left', { w: 60, h: 35 })[0]!.xMm).toBe(5);
  });
  it('スマートガイドは近い端に、なければグリッドに吸着する', () => {
    const box = { x: 9.7, y: 20.4, w: 10, h: 5 };
    const r = snapMove(box, [{ x: 10, y: 0, w: 5, h: 5 }], { w: 100, h: 100 }, { threshold: 0.5, grid: 1, guides: true });
    expect(r.dx).toBeCloseTo(0.3);
    expect(r.guidesX).toEqual([10]);
    expect(r.dy).toBeCloseTo(-0.4);
  });
  it('回転した物を広げても反対側の角は動かない', () => {
    const o = rect(10, 10, 20, 10, { rotation: 30 });
    const corner = (q: typeof o) => {
      const c = rotatePoint({ x: -q.widthMm / 2, y: -q.heightMm / 2 }, q.rotation);
      return { x: q.xMm + q.widthMm / 2 + c.x, y: q.yMm + q.heightMm / 2 + c.y };
    };
    const r = resizeObject(o, 1, 1, { x: 7, y: 3 }, false);
    expect(r.widthMm).toBeGreaterThan(20);
    expect(corner(r).x).toBeCloseTo(corner(o).x);
    expect(corner(r).y).toBeCloseTo(corner(o).y);
    expect(resizeObject(o, 1, 1, { x: -999, y: -999 }, false).widthMm).toBeGreaterThan(0);
  });
});

it('複製は紐付けとグループを引き継ぎ、削除は紐付けも消す', () => {
  const p = createProject('a');
  p.label.objects = [rect(0, 0, 10, 10, { groupId: 'g' }), createObject('text', 0, 0, { groupId: 'g' })];
  p.bindings = [{ objectId: p.label.objects[1]!.id, columnId: 'c', columnName: 'n' }];
  const { project, ids: made } = duplicateObjects(p, ids(p.label.objects));
  expect(project.bindings).toHaveLength(2);
  const groups = new Set(project.label.objects.map((o) => o.groupId));
  expect(groups.size).toBe(2);
  expect(removeObjects(project, new Set(made)).bindings).toHaveLength(1);
});

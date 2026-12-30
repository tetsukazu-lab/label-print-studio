import type { CodeObject, EllipseObject, ImageObject, LabelObject, LineObject, Paper, PaperSizeName, Project, RectObject, TextObject } from './types';
import { SCHEMA_VERSION } from './types';
import { newId } from './units';

/** 縦向きの寸法。B判はJIS。 */
export const PAPER_SIZES: Record<Exclude<PaperSizeName, 'custom'>, [number, number]> = {
  A3: [297, 420], A4: [210, 297], A5: [148, 210], B4: [257, 364], B5: [182, 257],
};

export const DEFAULT_FONT_ID = 'noto-sans-jp-400';

export function defaultPaper(): Paper {
  return {
    sizeName: 'A4', widthMm: 210, heightMm: 297,
    margins: { top: 10, right: 10, bottom: 10, left: 10 },
    gapXMm: 0, gapYMm: 0, layoutMode: 'size', columns: 3, rows: 8, align: 'top-left',
    marks: {
      cut: { enabled: true, widthMm: 0.1, color: '#999999', dash: 'solid' },
      frame: { enabled: false, widthMm: 0.3, color: '#000000', dash: 'solid', radiusMm: 2, insetMm: 1.5, double: false, doubleGapMm: 0.8 },
      crop: { enabled: false, widthMm: 0.1, color: '#000000', dash: 'solid', lengthMm: 5, offsetMm: 1 },
    },
  };
}

/** 用紙の種類と向きから寸法を決める。自由なサイズでは今の寸法を引き継ぐ。 */
export function paperSize(paper: Paper, sizeName: PaperSizeName, landscape: boolean): Pick<Paper, 'sizeName' | 'widthMm' | 'heightMm'> {
  const [short, long] = sizeName === 'custom' ? [Math.min(paper.widthMm, paper.heightMm), Math.max(paper.widthMm, paper.heightMm)] : PAPER_SIZES[sizeName];
  return { sizeName, widthMm: landscape ? long : short, heightMm: landscape ? short : long };
}

export function createProject(name: string, now = new Date()): Project {
  return {
    id: newId(), name, schemaVersion: SCHEMA_VERSION,
    createdAt: now.toISOString(), updatedAt: now.toISOString(),
    label: { widthMm: 60, heightMm: 35, objects: [] },
    columns: [], rows: [], bindings: [], paper: defaultPaper(), assets: [],
  };
}

export const OBJECT_TYPE_LABELS: Record<LabelObject['type'], string> = {
  text: 'テキスト', rect: '四角形', ellipse: '楕円', line: '線', image: '画像', code: 'コード',
};

type ObjectOf<T extends LabelObject['type']> = {
  text: TextObject; rect: RectObject; ellipse: EllipseObject; line: LineObject; image: ImageObject; code: CodeObject;
}[T];

export function createObject<T extends LabelObject['type']>(type: T, xMm: number, yMm: number, patch: Partial<ObjectOf<T>> = {}): ObjectOf<T> {
  const base = { id: newId(), name: OBJECT_TYPE_LABELS[type], xMm, yMm, rotation: 0 };
  const shape = { fill: null, stroke: '#000000', strokeWidthMm: 0.3, dash: 'solid' as const };
  const make = (): LabelObject => {
    switch (type as LabelObject['type']) {
      case 'text':
        return {
          ...base, type: 'text', widthMm: 40, heightMm: 8, text: 'テキスト',
          style: {
            fontId: DEFAULT_FONT_ID, sizePt: 12, minSizePt: 6, color: '#000000', align: 'left', valign: 'top',
            lineHeight: 1.2, letterSpacingPt: 0, overflow: 'wrap',
          },
        };
      case 'rect': return { ...base, type: 'rect', widthMm: 20, heightMm: 12, radiusMm: 0, style: shape };
      case 'ellipse': return { ...base, type: 'ellipse', widthMm: 16, heightMm: 16, style: shape };
      case 'line': return { ...base, type: 'line', widthMm: 30, heightMm: 2, style: shape };
      case 'image':
        return { ...base, type: 'image', widthMm: 20, heightMm: 20, assetId: null, fit: 'contain', crop: { x: 0, y: 0, w: 1, h: 1 }, opacity: 1 };
      case 'code':
        return {
          ...base, type: 'code', widthMm: 20, heightMm: 20, format: 'qrcode', value: 'https://example.com/',
          color: '#000000', showText: false, textSizePt: 8, errorLevel: 'M',
        };
    }
  };
  return { ...make(), ...patch } as ObjectOf<T>;
}

/** オブジェクトを消し、紐付けも一緒に消す。 */
export function removeObjects(project: Project, ids: ReadonlySet<string>): Project {
  return {
    ...project,
    label: { ...project.label, objects: project.label.objects.filter((o) => !ids.has(o.id)) },
    bindings: project.bindings.filter((b) => !ids.has(b.objectId)),
  };
}

/** 複製は新しいIDを持ち、紐付けとグループ構成を引き継ぐ。 */
export function duplicateObjects(project: Project, ids: ReadonlySet<string>, offsetMm = 2): { project: Project; ids: string[] } {
  const groups = new Map<string, string>();
  const idMap = new Map<string, string>();
  const copies = project.label.objects.filter((o) => ids.has(o.id)).map((o) => {
    const id = newId();
    idMap.set(o.id, id);
    let groupId = o.groupId;
    if (groupId) {
      if (!groups.has(groupId)) groups.set(groupId, newId());
      groupId = groups.get(groupId);
    }
    return { ...o, id, groupId, xMm: o.xMm + offsetMm, yMm: o.yMm + offsetMm };
  });
  return {
    project: {
      ...project,
      label: { ...project.label, objects: [...project.label.objects, ...copies] },
      bindings: [
        ...project.bindings,
        ...project.bindings.flatMap((b) => {
          const objectId = idMap.get(b.objectId);
          return objectId ? [{ ...b, objectId }] : [];
        }),
      ],
    },
    ids: [...idMap.values()],
  };
}

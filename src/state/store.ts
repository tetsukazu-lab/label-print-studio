import { create } from 'zustand';
import type { Asset, Project } from '../domain/types';
import { newId } from '../domain/units';
import { createProject } from '../domain/project';
import { ConflictError, describeSaveError, openProject, saveProject } from '../io/db';

export type SaveState = 'saved' | 'dirty' | 'saving' | 'error' | 'conflict';
const HISTORY_LIMIT = 100;
/** 同じ項目を続けて変えたとき、1回の「元に戻す」にまとめる間隔 */
const COALESCE_MS = 1000;
const AUTOSAVE_MS = 800;

interface State {
  project: Project | null;
  /** 開いているプロジェクトの資産。ハッシュ→本体。取り消しに備え、閉じるまで消さない。 */
  blobs: ReadonlyMap<string, Uint8Array>;
  past: Project[];
  future: Project[];
  selection: string[];
  activeRow: number;
  save: SaveState;
  saveMessage: string;
  notices: { id: number; text: string; kind: 'info' | 'error' }[];

  open(id: string): Promise<void>;
  openNew(project: Project, blobs?: ReadonlyMap<string, Uint8Array>): Promise<void>;
  close(): Promise<void>;
  /** 変更はすべてここを通す。key が同じ連続した変更は履歴をまとめる。 */
  mutate(fn: (p: Project) => Project, key?: string): void;
  undo(): void;
  redo(): void;
  select(ids: string[]): void;
  setActiveRow(i: number): void;
  /** use には登録した資産（登録済みならその資産）を items の順に渡す。登録と1つの履歴になる。 */
  addAssets(items: { asset: Asset; bytes: Uint8Array }[], use?: (p: Project, assets: Asset[]) => Project): { added: number; skipped: number };
  removeAsset(id: string): void;
  flush(): Promise<boolean>;
  saveAsCopy(): Promise<void>;
  reload(): Promise<void>;
  notify(text: string, kind?: 'info' | 'error'): void;
  dismissNotice(id: number): void;
}

let noticeSerial = 0;
let lastKey: string | undefined;
let lastAt = 0;
let revision: number | null = null;
let savedProject: Project | null = null;
let timer: ReturnType<typeof setTimeout> | undefined;
let queue: Promise<unknown> = Promise.resolve();

const validSelection = (p: Project, ids: string[]): string[] => {
  const all = new Set(p.label.objects.map((o) => o.id));
  return ids.filter((id) => all.has(id));
};

export const useStore = create<State>()((set, get) => {
  const load = (project: Project, blobs: ReadonlyMap<string, Uint8Array>, rev: number): void => {
    clearTimeout(timer);
    revision = rev;
    savedProject = project;
    lastKey = undefined;
    set({ project, blobs, past: [], future: [], selection: [], activeRow: 0, save: 'saved', saveMessage: '' });
  };
  const changed = (): void => {
    if (get().save === 'conflict') return;
    set({ save: 'dirty' });
    clearTimeout(timer);
    timer = setTimeout(() => void get().flush(), AUTOSAVE_MS);
  };
  const saveOnce = async (): Promise<boolean> => {
    clearTimeout(timer);
    const { project, blobs, save } = get();
    if (!project || project === savedProject) return true;
    if (save === 'conflict') return false;
    set({ save: 'saving' });
    try {
      const stamped = { ...project, updatedAt: new Date().toISOString() };
      revision = await saveProject(stamped, blobs, revision);
      savedProject = project;
      if (get().project === project) set({ save: 'saved', saveMessage: '' });
      else changed();
      return true;
    } catch (e) {
      set(e instanceof ConflictError ? { save: 'conflict', saveMessage: e.message } : { save: 'error', saveMessage: describeSaveError(e) });
      return false;
    }
  };

  return {
    project: null, blobs: new Map(), past: [], future: [], selection: [], activeRow: 0, save: 'saved', saveMessage: '', notices: [],

    async open(id) {
      const r = await openProject(id);
      load(r.project, r.blobs, r.revision);
    },
    async openNew(project, blobs = new Map()) {
      const rev = await saveProject(project, blobs, null);
      load(project, blobs, rev);
      void navigator.storage?.persist?.();
    },
    async close() {
      if (!(await get().flush()) && get().save !== 'conflict') return;
      set({ project: null, blobs: new Map(), past: [], future: [], selection: [] });
    },
    mutate(fn, key) {
      const { project, past, selection } = get();
      if (!project) return;
      let next: Project;
      try { next = fn(project); } catch (e) { get().notify((e as Error).message, 'error'); return; }
      if (next === project) return;
      const now = Date.now();
      const merge = key !== undefined && key === lastKey && now - lastAt < COALESCE_MS && past.length > 0;
      lastKey = key;
      lastAt = now;
      set({
        project: next, future: [], selection: validSelection(next, selection),
        past: merge ? past : [...past.slice(-HISTORY_LIMIT + 1), project],
        activeRow: Math.max(0, Math.min(get().activeRow, next.rows.length - 1)),
      });
      changed();
    },
    undo() {
      const { project, past, future, selection } = get();
      const prev = past.at(-1);
      if (!project || !prev) return;
      lastKey = undefined;
      set({ project: prev, past: past.slice(0, -1), future: [project, ...future], selection: validSelection(prev, selection), activeRow: Math.max(0, Math.min(get().activeRow, prev.rows.length - 1)) });
      changed();
    },
    redo() {
      const { project, past, future, selection } = get();
      const next = future[0];
      if (!project || !next) return;
      lastKey = undefined;
      set({ project: next, past: [...past, project], future: future.slice(1), selection: validSelection(next, selection), activeRow: Math.max(0, Math.min(get().activeRow, next.rows.length - 1)) });
      changed();
    },
    select: (selection) => set({ selection }),
    setActiveRow: (activeRow) => set({ activeRow }),
    addAssets(items, use) {
      const { project, blobs } = get();
      if (!project) return { added: 0, skipped: 0 };
      const known = new Set(project.assets.map((a) => `${a.hash}|${a.name}`));
      const fresh = items.filter(({ asset }) => {
        const k = `${asset.hash}|${asset.name}`;
        if (known.has(k)) return false;
        known.add(k);
        return true;
      });
      // 本体だけが欠けている資産（同梱されなかったフォントなど）も、ここで補う
      set({ blobs: new Map([...blobs, ...items.map(({ asset, bytes }) => [asset.hash, bytes] as const)]) });
      if (items.length) get().mutate((p) => {
        const next = { ...p, assets: [...p.assets, ...fresh.map((x) => x.asset)] };
        return use ? use(next, items.map(({ asset }) => next.assets.find((a) => a.hash === asset.hash && a.name === asset.name)!)) : next;
      });
      return { added: fresh.length, skipped: items.length - fresh.length };
    },
    removeAsset(id) {
      get().mutate((p) => ({
        ...p,
        assets: p.assets.filter((a) => a.id !== id),
        label: { ...p.label, objects: p.label.objects.map((o) => (o.type === 'image' && o.assetId === id ? { ...o, assetId: null } : o)) },
      }));
    },
    flush() {
      const run = queue.then(saveOnce);
      queue = run.catch(() => undefined);
      return run;
    },
    async saveAsCopy() {
      const { project, blobs } = get();
      if (!project) return;
      await get().openNew({ ...project, id: newId(), name: `${project.name}（このタブの内容）`, updatedAt: new Date().toISOString() }, blobs);
    },
    async reload() {
      const { project } = get();
      if (project) await get().open(project.id);
    },
    // 後から来た通知で、読む前のエラーを消さない
    notify: (text, kind = 'info') => set({ notices: [...get().notices.filter((n) => n.text !== text).slice(-3), { id: ++noticeSerial, text, kind }] }),
    dismissNotice: (id) => set({ notices: get().notices.filter((n) => n.id !== id) }),
  };
});

export const newProject = (): Project => createProject('新しいラベル');

if (typeof window !== 'undefined') {
  window.addEventListener('beforeunload', (e) => {
    const { save, project } = useStore.getState();
    if (project && save !== 'saved') { void useStore.getState().flush(); e.preventDefault(); }
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') void useStore.getState().flush();
  });
}

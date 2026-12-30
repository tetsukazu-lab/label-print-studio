import { normalizeAngle } from '../domain/geometry';
import { bindObject, unbindObject } from '../domain/table';
import type { Asset, CodeFormat, LabelObject, Project, ShapeStyle } from '../domain/types';
import { CODE_FORMATS } from '../render/codes';
import { isBindable } from '../render/labelScene';
import { userFontId } from '../render/fonts';
import type { AssetUrls } from '../render/SceneSvg';
import { fontChoices } from '../state/resources';
import { useStore } from '../state/store';
import { Check, ColorField, Field, FileButton, NumberField, SelectField } from './fields';
import { FONT_ACCEPT, IMAGE_ACCEPT, type AssetImport } from './useAssetImport';
import type { TabId } from './Workspace';

const DASH = [['solid', '実線'], ['dashed', '破線'], ['dotted', '点線']] as const;

interface Props { project: Project; selected: LabelObject[]; setObjects(fn: (l: LabelObject[]) => LabelObject[], key?: string): void; goTo(t: TabId): void; urls: AssetUrls; assetImport: AssetImport; placeImage(a: Asset): void }

export function Properties({ project, selected, setObjects, goTo, urls, assetImport, placeImage }: Props) {
  const mutate = useStore((s) => s.mutate);
  if (selected.length !== 1) {
    return (
      <aside className="props" aria-label="設定">
        <h2>設定</h2>
        <p className="note">{selected.length ? `${selected.length}個を選択中です。上のボタンで整列やグループ化ができます。` : 'ラベル上の物を選ぶと、ここで位置や見た目を変えられます。'}</p>
        {!selected.length && <p className="note">ラベルの大きさは「用紙」で変えられます。</p>}
        {!selected.length && <AssetPanel project={project} urls={urls} assetImport={assetImport} placeImage={placeImage} goTo={goTo} />}
      </aside>
    );
  }
  const o = selected[0]!;
  const set = (patch: Partial<LabelObject>, key = Object.keys(patch).join()): void =>
    setObjects((l) => l.map((x) => (x.id === o.id ? ({ ...x, ...patch } as LabelObject) : x)), `${o.id}:${key}`);
  const binding = project.bindings.find((b) => b.objectId === o.id);
  const lost = binding && !project.columns.some((c) => c.id === binding.columnId);

  return (
    <aside className="props" aria-label="設定">
      <Field label="名前">{(id) => <input id={id} value={o.name} maxLength={100} onChange={(e) => set({ name: e.target.value })} />}</Field>
      {isBindable(o) && (
        <Field label="つなぐ列" hint={lost ? `列「${binding.columnName}」が表にありません。選び直してください。` : undefined}>
          {(id) => (
            <select id={id} value={binding ? (lost ? '?' : binding.columnId) : ''} onChange={(e) => mutate((p) => (e.target.value ? bindObject(p, o.id, e.target.value) : unbindObject(p, o.id)))}>
              <option value="">なし（固定）</option>
              {lost && <option value="?" disabled>{binding.columnName}（見つかりません）</option>}
              {project.columns.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          )}
        </Field>
      )}
      {o.type === 'text' && <TextProps o={o} project={project} set={set} bound={Boolean(binding)} assetImport={assetImport} />}
      {o.type === 'code' && (
        <>
          <SelectField label="種類" value={o.format} options={Object.entries(CODE_FORMATS).map(([k, v]) => [k as CodeFormat, v.label] as const)} onChange={(format) => set({ format })} />
          {!binding && <Field label="値" hint={CODE_FORMATS[o.format].hint}>{(id) => <textarea id={id} rows={2} value={o.value} onChange={(e) => set({ value: e.target.value })} />}</Field>}
          {binding && <p className="note">{CODE_FORMATS[o.format].hint}</p>}
          {o.format === 'qrcode' && <SelectField label="誤り訂正" value={o.errorLevel} options={[['L', 'L（約7%）'], ['M', 'M（約15%）'], ['Q', 'Q（約25%）'], ['H', 'H（約30%）']] as const} onChange={(errorLevel) => set({ errorLevel })} />}
          <Check label="値を文字でも表示" checked={o.showText} onChange={(showText) => set({ showText })} />
          {o.showText && <NumberField label="文字サイズ" unit="pt" value={o.textSizePt} min={3} max={72} onChange={(textSizePt) => set({ textSizePt })} />}
          <ColorField label="色" value={o.color} onChange={(color) => set({ color })} />
        </>
      )}
      {o.type === 'image' && (
        <>
          {!binding && (
            <Field label="画像">{(id) => (
              <select id={id} value={o.assetId ?? ''} onChange={(e) => set({ assetId: e.target.value || null })}>
                <option value="">選んでください</option>
                {project.assets.filter((a) => a.kind === 'image').map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
              </select>
            )}</Field>
          )}
          {binding && <p className="note">列の値と同じファイル名の画像を入れます。</p>}
          {binding
            ? <FileButton label="画像を登録（複数可）" accept={IMAGE_ACCEPT} multiple onFiles={(f) => assetImport.addImages(f)} />
            : <FileButton label="画像を登録して使う" accept={IMAGE_ACCEPT} onFiles={(f) => assetImport.addImages(f, (p, [a]) => patchObject(p, o.id, (x) => (x.type === 'image' && a ? { ...x, assetId: a.id } : x)))} />}
          {assetImport.busy && <span role="status">{assetImport.busy}</span>}
          <SelectField label="枠への合わせ方" value={o.fit} options={[['contain', '全体を収める'], ['cover', '枠を埋める（はみ出しを切る）'], ['stretch', '枠に合わせて伸ばす']] as const} onChange={(fit) => set({ fit })} />
          <NumberField label="不透明度" unit="%" value={o.opacity * 100} min={0} max={100} onChange={(v) => set({ opacity: v / 100 })} />
          <fieldset><legend>切抜き（元画像に対する割合）</legend>
            <div className="grid2">
              <NumberField label="左から" unit="%" value={o.crop.x * 100} min={0} max={99} onChange={(v) => set({ crop: { ...o.crop, x: v / 100, w: Math.min(o.crop.w, 1 - v / 100) } })} />
              <NumberField label="上から" unit="%" value={o.crop.y * 100} min={0} max={99} onChange={(v) => set({ crop: { ...o.crop, y: v / 100, h: Math.min(o.crop.h, 1 - v / 100) } })} />
              <NumberField label="幅" unit="%" value={o.crop.w * 100} min={1} max={(1 - o.crop.x) * 100} onChange={(v) => set({ crop: { ...o.crop, w: v / 100 } })} />
              <NumberField label="高さ" unit="%" value={o.crop.h * 100} min={1} max={(1 - o.crop.y) * 100} onChange={(v) => set({ crop: { ...o.crop, h: v / 100 } })} />
            </div>
          </fieldset>
        </>
      )}
      {(o.type === 'rect' || o.type === 'ellipse' || o.type === 'line') && (
        <>
          <ShapeProps style={o.style} line={o.type === 'line'} onChange={(style) => set({ style } as Partial<LabelObject>, 'shape')} />
          {o.type === 'rect' && <NumberField label="角の丸み" value={o.radiusMm} min={0} max={500} step={0.5} onChange={(radiusMm) => set({ radiusMm })} />}
        </>
      )}
      <fieldset disabled={o.locked}><legend>位置と大きさ</legend>
        <div className="grid2">
          <NumberField label="左" value={o.xMm} onChange={(xMm) => set({ xMm })} />
          <NumberField label="上" value={o.yMm} onChange={(yMm) => set({ yMm })} />
          <NumberField label={o.type === 'line' ? '長さ' : '幅'} value={o.widthMm} min={0.5} max={2000} onChange={(widthMm) => set({ widthMm })} />
          {o.type !== 'line' && <NumberField label="高さ" value={o.heightMm} min={0.5} max={2000} onChange={(heightMm) => set({ heightMm })} />}
          <NumberField label="回転" unit="度" value={o.rotation} min={-360} max={360} onChange={(r) => set({ rotation: normalizeAngle(r) })} />
        </div>
      </fieldset>
      <Check label="位置をロック" checked={Boolean(o.locked)} onChange={(locked) => set({ locked })} />
    </aside>
  );
}

const patchObject = (p: Project, id: string, fn: (o: LabelObject) => LabelObject): Project =>
  ({ ...p, label: { ...p.label, objects: p.label.objects.map((o) => (o.id === id ? fn(o) : o)) } });

/** 何も選んでいないときに出す、画像とフォントの登録。 */
function AssetPanel({ project, urls, assetImport, placeImage, goTo }: Pick<Props, 'project' | 'urls' | 'assetImport' | 'placeImage' | 'goTo'>) {
  const images = project.assets.filter((a) => a.kind === 'image');
  const fonts = project.assets.filter((a) => a.kind === 'font');
  return (
    <>
      <fieldset><legend>画像</legend>
        <FileButton label="画像を登録（複数可）" accept={IMAGE_ACCEPT} multiple onFiles={(f) => assetImport.addImages(f)} />
        {images.length > 0 && <p className="note">押すとラベルに置きます。</p>}
        <ul className="thumbs">
          {images.map((a) => (
            <li key={a.id}><button aria-label={`${a.name}をラベルに置く`} title={a.name} disabled={!urls.has(a.id)} onClick={() => placeImage(a)}>
              {urls.has(a.id) ? <img src={urls.get(a.id)} alt="" /> : <span>本体なし</span>}<small>{a.name}</small>
            </button></li>
          ))}
        </ul>
      </fieldset>
      <fieldset><legend>フォント</legend>
        <FileButton label="フォントを登録（TTF・OTF）" accept={FONT_ACCEPT} multiple onFiles={(f) => assetImport.addFonts(f)} />
        <p className="note">{fonts.length ? `登録済み：${fonts.map((a) => a.name).join('、')}。` : ''}登録したフォントは、テキストの「フォント」で選べます。</p>
      </fieldset>
      {assetImport.busy && <span role="status">{assetImport.busy}</span>}
      {project.assets.length > 0 && <button className="link" onClick={() => goTo('assets')}>登録した画像とフォントを整理する</button>}
    </>
  );
}

function TextProps({ o, project, set, bound, assetImport }: { o: Extract<LabelObject, { type: 'text' }>; project: Project; set(p: Partial<LabelObject>, key?: string): void; bound: boolean; assetImport: AssetImport }) {
  const s = o.style;
  const style = (patch: Partial<typeof s>): void => set({ style: { ...s, ...patch } }, `style.${Object.keys(patch).join()}`);
  const fonts = fontChoices(project);
  return (
    <>
      {!bound && <Field label="文字">{(id) => <textarea id={id} rows={3} value={o.text} onChange={(e) => set({ text: e.target.value })} />}</Field>}
      <Field label="フォント">{(id) => (
        <select id={id} value={s.fontId} onChange={(e) => style({ fontId: e.target.value })}>
          {!fonts.some((f) => f.id === s.fontId) && <option value={s.fontId}>（見つからないフォント）</option>}
          {fonts.map((f) => <option key={f.id} value={f.id}>{f.label}</option>)}
        </select>
      )}</Field>
      <FileButton label="フォントを登録して使う" accept={FONT_ACCEPT} onFiles={(f) => assetImport.addFonts(f, (p, [a]) => patchObject(p, o.id, (x) => (x.type === 'text' && a ? { ...x, style: { ...x.style, fontId: userFontId(a.hash) } } : x)))} />
      {assetImport.busy && <span role="status">{assetImport.busy}</span>}
      <div className="grid2">
        <NumberField label="文字サイズ" unit="pt" value={s.sizePt} min={1} max={1000} onChange={(sizePt) => style({ sizePt })} />
        <ColorField label="色" value={s.color} onChange={(color) => style({ color })} />
        <SelectField label="横の揃え" value={s.align} options={[['left', '左'], ['center', '中央'], ['right', '右']] as const} onChange={(align) => style({ align })} />
        <SelectField label="縦の揃え" value={s.valign} options={[['top', '上'], ['middle', '中央'], ['bottom', '下']] as const} onChange={(valign) => style({ valign })} />
        <NumberField label="行間" unit="倍" value={s.lineHeight} min={0.5} max={10} step={0.1} onChange={(lineHeight) => style({ lineHeight })} />
        <NumberField label="字間" unit="pt" value={s.letterSpacingPt} min={-20} max={200} step={0.5} onChange={(letterSpacingPt) => style({ letterSpacingPt })} />
      </div>
      <SelectField label="枠に入りきらないとき" value={s.overflow} options={[['wrap', '折り返す'], ['shrink', '文字を縮める'], ['clip', '切り詰める'], ['warn', 'そのまま描いて警告する']] as const} onChange={(overflow) => style({ overflow })} />
      {s.overflow === 'shrink' && <NumberField label="最小の文字サイズ" unit="pt" value={s.minSizePt} min={1} max={1000} onChange={(minSizePt) => style({ minSizePt })} />}
    </>
  );
}

function ShapeProps({ style, line, onChange }: { style: ShapeStyle; line: boolean; onChange(s: ShapeStyle): void }) {
  return (
    <>
      {!line && <Check label="塗りつぶす" checked={style.fill !== null} onChange={(on) => onChange({ ...style, fill: on ? '#dddddd' : null })} />}
      {!line && style.fill !== null && <ColorField label="塗りの色" value={style.fill} onChange={(fill) => onChange({ ...style, fill })} />}
      {!line && <Check label="線を描く" checked={style.stroke !== null} onChange={(on) => onChange({ ...style, stroke: on ? '#000000' : null })} />}
      {style.stroke !== null && (
        <div className="grid2">
          <ColorField label="線の色" value={style.stroke} onChange={(stroke) => onChange({ ...style, stroke })} />
          <NumberField label="線の太さ" value={style.strokeWidthMm} min={0.05} max={50} step={0.1} onChange={(strokeWidthMm) => onChange({ ...style, strokeWidthMm })} />
          <SelectField label="線の種類" value={style.dash} options={DASH} onChange={(dash) => onChange({ ...style, dash })} />
        </div>
      )}
    </>
  );
}

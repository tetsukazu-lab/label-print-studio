const MAX_NODES = 20_000;
const FORBIDDEN = new Set(['script', 'foreignobject', 'iframe', 'object', 'embed', 'audio', 'video', 'canvas', 'handler', 'listener', 'a', 'animate', 'animatemotion', 'animatetransform', 'set']);

/** 危険な要素や外部参照を含むSVGは、直さずに断る。寸法のないものには補う。 */
export function sanitizeSvg(source: string): { svg: string; width: number; height: number } {
  if (/<!DOCTYPE|<!ENTITY|<\?xml-stylesheet/i.test(source)) throw new Error('外部定義（DOCTYPEなど）を含むSVGは使えません。');
  const doc = new DOMParser().parseFromString(source, 'image/svg+xml');
  const root = doc.documentElement;
  if (doc.getElementsByTagName('parsererror').length || root.localName !== 'svg') throw new Error('SVGファイルが壊れています。');
  const all = [root, ...Array.from(root.getElementsByTagName('*'))];
  if (all.length > MAX_NODES) throw new Error('SVGの要素が多すぎます。');
  const external = (css: string): boolean => {
    // CSSのエスケープ（\75rl など）で隠した参照を見逃さないよう、エスケープ自体を断る
    if (css.includes('\\') || /@import|image-set|expression|javascript:/i.test(css)) return true;
    return [...css.matchAll(/url\(\s*(['"]?)(.*?)\1\s*\)/gi)].some((m) => !m[2]!.startsWith('#'));
  };
  for (const el of all) {
    const name = el.localName.toLowerCase();
    if (FORBIDDEN.has(name)) throw new Error(`安全のため、<${name}> を含むSVGは使えません。`);
    if (name === 'style' && external(el.textContent ?? '')) throw new Error('外部のファイルを参照するSVGは使えません。');
    for (const a of Array.from(el.attributes)) {
      const key = a.localName.toLowerCase();
      if (key.startsWith('on')) throw new Error('スクリプトを含むSVGは使えません。');
      const inline = name === 'image' && /^data:image\/(png|jpeg);base64,/i.test(a.value.trim());
      if ((key === 'href' || key === 'src') && !a.value.trim().startsWith('#') && !inline) throw new Error('外部のファイルを参照するSVGは使えません。');
      if (key !== 'href' && external(a.value)) throw new Error('外部のファイルを参照するSVGは使えません。');
    }
  }
  const size = (v: string | null): number | null => {
    const m = /^\s*([\d.]+)\s*(px)?\s*$/.exec(v ?? '');
    return m && Number(m[1]) > 0 ? Number(m[1]) : null;
  };
  const box = (root.getAttribute('viewBox') ?? '').trim().split(/[\s,]+/).map(Number);
  const hasBox = box.length === 4 && box.every(Number.isFinite) && box[2]! > 0 && box[3]! > 0;
  const width = hasBox ? box[2]! : size(root.getAttribute('width'));
  const height = hasBox ? box[3]! : size(root.getAttribute('height'));
  if (!width || !height) throw new Error('SVGに寸法（viewBox）がありません。');
  if (!hasBox) root.setAttribute('viewBox', `0 0 ${width} ${height}`);
  root.setAttribute('width', String(width));
  root.setAttribute('height', String(height));
  return { svg: new XMLSerializer().serializeToString(root), width, height };
}

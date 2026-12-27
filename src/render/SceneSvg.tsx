import { memo, useId } from 'react';
import type { Prim, Stroke } from './scene';

export type AssetUrls = ReadonlyMap<string, string>;
export const cssFontFamily = (fontId: string): string => `lps-${fontId.replace(/[^\w-]/g, '-')}`;

const strokeProps = (s: Stroke | null): Record<string, string | number | undefined> =>
  s ? { stroke: s.color, strokeWidth: s.width, strokeDasharray: s.dash?.join(' ') } : { stroke: 'none' };

/** 描画モデルをSVGにする。文字は1つずつ位置を指定し、PDFと同じ並びにする。 */
export const SceneSvg = memo(function SceneSvg({ prims, urls }: { prims: Prim[]; urls: AssetUrls }) {
  return <>{prims.map((p, i) => <PrimSvg key={i} p={p} urls={urls} />)}</>;
});

function PrimSvg({ p, urls }: { p: Prim; urls: AssetUrls }) {
  const id = useId();
  switch (p.k) {
    case 'group': {
      const clipId = `clip${id}`;
      const transform = [
        p.tx || p.ty ? `translate(${p.tx ?? 0} ${p.ty ?? 0})` : '',
        p.rotate ? `rotate(${p.rotate.deg} ${p.rotate.cx} ${p.rotate.cy})` : '',
      ].join(' ').trim();
      return (
        <g transform={transform || undefined} opacity={p.opacity}>
          {p.clip && <clipPath id={clipId}><rect x={p.clip.x} y={p.clip.y} width={Math.max(0, p.clip.w)} height={Math.max(0, p.clip.h)} /></clipPath>}
          <g clipPath={p.clip ? `url(#${clipId})` : undefined}><SceneSvg prims={p.children} urls={urls} /></g>
        </g>
      );
    }
    case 'rect': return <rect x={p.x} y={p.y} width={p.w} height={p.h} rx={p.r} fill={p.fill ?? 'none'} {...strokeProps(p.stroke)} />;
    case 'ellipse': return <ellipse cx={p.cx} cy={p.cy} rx={p.rx} ry={p.ry} fill={p.fill ?? 'none'} {...strokeProps(p.stroke)} />;
    case 'line': return <line x1={p.x1} y1={p.y1} x2={p.x2} y2={p.y2} {...strokeProps(p.stroke)} />;
    case 'bars': return <path d={p.rects.map(([x, y, w, h]) => `M${x} ${y}h${w}v${h}h${-w}z`).join('')} fill={p.fill} shapeRendering="crispEdges" />;
    case 'text': {
      // SVGのx属性はUTF-16単位で対応するため、サロゲートペアには同じ値を2つ置く
      const xs = [...p.text].flatMap((c, i) => (c.length === 2 ? [p.xs[i], p.xs[i]] : [p.xs[i]]));
      return (
        <text x={xs.join(' ')} y={p.y} fontSize={p.sizeMm} fill={p.fill} xmlSpace="preserve"
          style={{ fontFamily: cssFontFamily(p.fontId), fontWeight: 400, fontKerning: 'none', fontVariantLigatures: 'none', fontSynthesis: 'none' }}>
          {p.text}
        </text>
      );
    }
    case 'image': {
      const href = urls.get(p.assetId);
      return href ? <image href={href} x={p.x} y={p.y} width={p.w} height={p.h} preserveAspectRatio="none" /> : null;
    }
  }
}

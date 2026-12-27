/**
 * TrueTypeフォントから使う文字だけを残す。
 * @pdf-lib/fontkit のサブセット化は、loca表の奇数オフセットの扱いが原因で日本語の字形が欠けたため使わない（ADR 0001）。
 * グリフ番号は変えず、使わない字形の中身だけを空にする。
 */
const KEEP = ['head', 'hhea', 'maxp', 'OS/2', 'name', 'post', 'hmtx', 'cvt ', 'fpgm', 'prep'];

export function subsetTtf(bytes: Uint8Array, codePoints: Iterable<number>, glyphId: (cp: number) => number): Uint8Array {
  const src = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const tables = new Map<string, Uint8Array>();
  for (let i = 0, n = src.getUint16(4); i < n; i++) {
    const at = 12 + i * 16;
    const tag = String.fromCharCode(...bytes.subarray(at, at + 4));
    tables.set(tag, bytes.subarray(src.getUint32(at + 8), src.getUint32(at + 8) + src.getUint32(at + 12)));
  }
  const need = (tag: string): Uint8Array => {
    const t = tables.get(tag);
    if (!t) throw new Error(`フォントに ${tag} 表がありません。`);
    return t;
  };
  const view = (t: Uint8Array): DataView => new DataView(t.buffer, t.byteOffset, t.byteLength);
  const head = need('head').slice();
  const loca = view(need('loca'));
  const glyf = need('glyf');
  const long = view(head).getInt16(50) === 1;
  const count = view(need('maxp')).getUint16(4);
  const offset = (g: number): number => (long ? loca.getUint32(g * 4) : loca.getUint16(g * 2) * 2);

  const map = [...new Set(codePoints)].map((cp) => [cp, glyphId(cp)] as const).filter(([, g]) => g > 0).sort((a, b) => a[0] - b[0]);
  const used = new Set<number>([0]);
  const queue = [0, ...map.map(([, g]) => g)];
  while (queue.length) {
    const g = queue.pop()!;
    used.add(g);
    const from = offset(g), to = offset(g + 1);
    if (to <= from) continue;
    const d = view(glyf.subarray(from, to));
    if (d.getInt16(0) >= 0) continue;
    // 複合グリフの部品も残す
    for (let p = 10, more = true; more;) {
      const flags = d.getUint16(p);
      const part = d.getUint16(p + 2);
      if (!used.has(part)) queue.push(part);
      p += 4 + (flags & 1 ? 4 : 2) + (flags & 8 ? 2 : flags & 0x40 ? 4 : flags & 0x80 ? 8 : 0);
      more = (flags & 0x20) !== 0;
    }
  }

  const newLoca = new Uint8Array((count + 1) * 4);
  const locaView = view(newLoca);
  const parts: Uint8Array[] = [];
  let size = 0;
  for (let g = 0; g < count; g++) {
    locaView.setUint32(g * 4, size);
    if (!used.has(g)) continue;
    const data = glyf.subarray(offset(g), offset(g + 1));
    parts.push(data);
    size += (data.length + 3) & ~3;
  }
  locaView.setUint32(count * 4, size);
  const newGlyf = new Uint8Array(size);
  let at = 0;
  for (const p of parts) { newGlyf.set(p, at); at += (p.length + 3) & ~3; }
  view(head).setInt16(50, 1);
  view(head).setUint32(8, 0);

  const cmap = new Uint8Array(12 + 16 + map.length * 12);
  const c = view(cmap);
  c.setUint16(2, 1); c.setUint16(4, 3); c.setUint16(6, 10); c.setUint32(8, 12);
  c.setUint16(12, 12); c.setUint32(16, 16 + map.length * 12); c.setUint32(24, map.length);
  map.forEach(([cp, g], i) => { c.setUint32(28 + i * 12, cp); c.setUint32(32 + i * 12, cp); c.setUint32(36 + i * 12, g); });

  const out = new Map<string, Uint8Array>([['cmap', cmap], ['glyf', newGlyf], ['loca', newLoca], ['head', head]]);
  for (const tag of KEEP) if (tag !== 'head' && tables.has(tag)) out.set(tag, tables.get(tag)!);
  return writeSfnt(out);
}

function writeSfnt(tables: Map<string, Uint8Array>): Uint8Array {
  const list = [...tables].sort(([a], [b]) => (a < b ? -1 : 1));
  const headerSize = 12 + list.length * 16;
  const out = new Uint8Array(list.reduce((n, [, t]) => n + ((t.length + 3) & ~3), headerSize));
  const d = new DataView(out.buffer);
  const sum = (from: number, to: number): number => {
    let s = 0;
    for (let i = from; i < to; i += 4) s = (s + d.getUint32(i)) >>> 0;
    return s;
  };
  const pow = Math.floor(Math.log2(list.length));
  d.setUint32(0, 0x00010000);
  d.setUint16(4, list.length); d.setUint16(6, 16 << pow); d.setUint16(8, pow); d.setUint16(10, list.length * 16 - (16 << pow));
  let at = headerSize;
  let headAt = 0;
  list.forEach(([tag, t], i) => {
    const padded = (t.length + 3) & ~3;
    out.set(t, at);
    const e = 12 + i * 16;
    for (let k = 0; k < 4; k++) out[e + k] = tag.charCodeAt(k);
    d.setUint32(e + 4, sum(at, at + padded)); d.setUint32(e + 8, at); d.setUint32(e + 12, t.length);
    if (tag === 'head') headAt = at;
    at += padded;
  });
  d.setUint32(headAt + 8, (0xb1b0afba - sum(0, out.length)) >>> 0);
  return out;
}

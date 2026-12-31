// Moteur du générateur : relief -> STL, courbes de niveau -> planches laser SVG/DXF. Sans dépendance.
// Grille : {n, z: Float32Array(n*n)} ; ligne 0 = sud, colonne 0 = ouest.

export function smooth(g, passes = 1) {
  const {n} = g; let z = g.z;
  for (let p = 0; p < passes; p++) for (const [dx, dy] of [[1, 0], [0, 1]]) {
    const out = new Float32Array(n * n);
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const a = z[Math.max(0, j - dy) * n + Math.max(0, i - dx)], b = z[Math.min(n - 1, j + dy) * n + Math.min(n - 1, i + dx)];
      out[j * n + i] = (a + 2 * z[j * n + i] + b) / 4;
    }
    z = out;
  }
  return {n, z};
}

export function range(g) {
  let lo = Infinity, hi = -Infinity;
  for (const v of g.z) { if (v < lo) lo = v; if (v > hi) hi = v; }
  return [lo, hi];
}

// ---------- 3D ----------
export function heights(g, o) {          // o : {size mm, span m, exag, base mm}
  const [lo] = range(g), k = o.size / o.span * o.exag;
  return Float32Array.from(g.z, v => o.base + (v - lo) * k);
}

export function reliefTriangles(g, o) {
  const {n} = g, h = heights(g, o), d = o.size / (n - 1), t = [];
  const P = (i, j) => [i * d, j * d, h[j * n + i]];
  for (let j = 0; j < n - 1; j++) for (let i = 0; i < n - 1; i++)
    t.push([P(i, j), P(i + 1, j), P(i + 1, j + 1)], [P(i, j), P(i + 1, j + 1), P(i, j + 1)]);
  const edge = [];                                   // tour du bord, sens trigonométrique
  for (let i = 0; i < n - 1; i++) edge.push([i, 0]);
  for (let j = 0; j < n - 1; j++) edge.push([n - 1, j]);
  for (let i = n - 1; i > 0; i--) edge.push([i, n - 1]);
  for (let j = n - 1; j > 0; j--) edge.push([0, j]);
  const c = [o.size / 2, o.size / 2, 0];
  edge.forEach((e, k) => {
    const a = P(...e), b = P(...edge[(k + 1) % edge.length]), a0 = [a[0], a[1], 0], b0 = [b[0], b[1], 0];
    t.push([a, a0, b0], [a, b0, b], [c, b0, a0]);
  });
  return t;
}

export function box(x0, y0, z0, x1, y1, z1) {
  const v = [[x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0], [x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]];
  return [[0, 2, 1], [0, 3, 2], [4, 5, 6], [4, 6, 7], [0, 1, 5], [0, 5, 4], [1, 2, 6], [1, 6, 5], [2, 3, 7], [2, 7, 6], [3, 0, 4], [3, 4, 7]]
    .map(f => f.map(i => v[i]));
}

export function stl(tris) {
  const buf = new ArrayBuffer(84 + 50 * tris.length), d = new DataView(buf);
  d.setUint32(80, tris.length, true);
  let p = 84;
  for (const t of tris) {
    p += 12;                                          // normale laissée nulle : les trancheurs la recalculent
    for (const v of t) for (const x of v) { d.setFloat32(p, x, true); p += 4; }
    p += 2;
  }
  return buf;
}

// ---------- police filaire (grille 4 x 6) pour graver ou mettre en relief un nom ----------
const F = {
  A: "00 04 26 44 40|02 42", B: "00 06 36 45 44 33 03|33 42 41 30 00", C: "45 36 16 05 01 10 30 41", D: "00 06 26 44 42 20 00",
  E: "40 00 06 46|03 33", F: "00 06 46|03 33", G: "45 36 16 05 01 10 30 41 43 23", H: "00 06|40 46|03 43", I: "10 30|16 36|20 26",
  J: "01 10 20 31 36|16 46", K: "00 06|46 03 40", L: "06 00 40", M: "00 06 23 46 40", N: "00 06 40 46", O: "10 01 05 16 36 45 41 30 10",
  P: "00 06 36 45 44 33 03", Q: "10 01 05 16 36 45 41 30 10|22 40", R: "00 06 36 45 44 33 03|23 40",
  S: "45 36 16 05 04 13 33 42 41 30 10 01", T: "06 46|20 26", U: "06 01 10 30 41 46", V: "06 20 46", W: "06 10 23 30 46",
  X: "00 46|06 40", Y: "06 23 46|23 20", Z: "06 46 00 40",
  0: "10 01 05 16 36 45 41 30 10|11 35", 1: "15 26 20|10 30", 2: "05 16 36 45 44 00 40", 3: "05 16 36 45 44 33 13|33 42 41 30 10 01",
  4: "30 36 02 42", 5: "46 06 03 33 42 41 30 00", 6: "36 16 05 01 10 30 41 42 33 03", 7: "06 46 10", 8: "13 04 05 16 36 45 44 33 13 02 01 10 30 41 42 33",
  9: "43 13 04 05 16 36 45 41 30 10", "-": "13 33", ".": "20 21", ":": "21 22|24 25", "'": "25 26", " ": ""
};

export function strokes(text, height, cx, y, maxWidth = Infinity) {
  const s = text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase().replace(/[^A-Z0-9\-.:' ]/g, " ");
  const h = Math.min(height, maxWidth / Math.max(1, s.length * 5.6 - 1.6) * 6), u = h / 6;
  const x0 = cx - (s.length * 5.6 - 1.6) * u / 2, out = [];
  [...s].forEach((ch, k) => {
    for (const part of (F[ch] || "").split("|")) if (part)
      out.push(part.split(" ").map(p => [x0 + (k * 5.6 + +p[0]) * u, y + +p[1] * u]));
  });
  return out;
}

export function raisedText(lines, z0, z1, width) {   // chaque segment devient un prisme épais
  const t = [];
  for (const line of lines) for (let k = 1; k < line.length; k++) {
    const [a, b] = [line[k - 1], line[k]], L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1e-9;
    const ux = (b[0] - a[0]) / L * width / 2, uy = (b[1] - a[1]) / L * width / 2;
    const A = [a[0] - ux, a[1] - uy], B = [b[0] + ux, b[1] + uy];
    const q = [[A[0] + uy, A[1] - ux], [B[0] + uy, B[1] - ux], [B[0] - uy, B[1] + ux], [A[0] - uy, A[1] + ux]];
    const lo = q.map(p => [p[0], p[1], z0]), hi = q.map(p => [p[0], p[1], z1]);
    t.push([lo[0], lo[2], lo[1]], [lo[0], lo[3], lo[2]], [hi[0], hi[1], hi[2]], [hi[0], hi[2], hi[3]]);
    for (let i = 0; i < 4; i++) { const j = (i + 1) % 4; t.push([lo[i], lo[j], hi[j]], [lo[i], hi[j], hi[i]]); }
  }
  return t;
}

export function printModel(g, o) {       // relief + bandeau du nom devant
  const tris = reliefTriangles(g, o);
  if (!o.label) return tris;
  const band = o.size * 0.11, h = band * 0.42;
  return tris.concat(box(0, -band, 0, o.size, 0.05, o.base),
    raisedText(strokes(o.label, h, o.size / 2, -band + (band - h) / 2, o.size * 0.92), o.base - 0.05, o.base + 0.8, Math.max(0.7, h / 9)));
}

// ---------- courbes de niveau ----------
export function contours(g, level) {     // anneaux fermés en coordonnées de grille
  const {n, z} = g, m = n + 2;
  const v = (i, j) => (i < 1 || j < 1 || i > n || j > n) ? -1e9 : z[(j - 1) * n + i - 1] - level;
  const pts = new Map(), next = new Map();
  const point = (i0, j0, i1, j1) => {
    const key = i0 + "," + j0 + "," + i1 + "," + j1;
    if (!pts.has(key)) {
      const a = v(i0, j0), b = v(i1, j1), t = a / (a - b);
      pts.set(key, [Math.min(n - 1, Math.max(0, i0 + (i1 - i0) * t - 1)), Math.min(n - 1, Math.max(0, j0 + (j1 - j0) * t - 1))]);
    }
    return key;
  };
  for (let j = 0; j < m - 1; j++) for (let i = 0; i < m - 1; i++) {
    const c = [v(i, j), v(i + 1, j), v(i + 1, j + 1), v(i, j + 1)];
    const code = c.reduce((a, x, k) => a | (x >= 0 ? 1 << k : 0), 0);
    if (code === 0 || code === 15) continue;
    const E = [() => point(i, j, i + 1, j), () => point(i + 1, j, i + 1, j + 1), () => point(i, j + 1, i + 1, j + 1), () => point(i, j, i, j + 1)];
    const up = c[0] + c[1] + c[2] + c[3] >= 0;
    // segments orientés : la matière (>= niveau) reste à gauche
    const T = {1: [[0, 3]], 2: [[1, 0]], 3: [[1, 3]], 4: [[2, 1]], 6: [[2, 0]], 7: [[2, 3]], 8: [[3, 2]], 9: [[0, 2]], 11: [[1, 2]],
      12: [[3, 1]], 13: [[0, 1]], 14: [[3, 0]], 5: up ? [[0, 1], [2, 3]] : [[0, 3], [2, 1]], 10: up ? [[3, 0], [1, 2]] : [[1, 0], [3, 2]]};
    for (const [a, b] of T[code]) next.set(E[a](), E[b]());
  }
  const rings = [];
  for (const start of next.keys()) {
    if (!next.has(start)) continue;
    const ring = [];
    let k = start;
    while (next.has(k)) { ring.push(pts.get(k)); const s = next.get(k); next.delete(k); k = s; }
    if (ring.length > 2) rings.push(ring);
  }
  return rings;
}

export function area(r) {
  let a = 0;
  for (let i = 0; i < r.length; i++) { const p = r[i], q = r[(i + 1) % r.length]; a += p[0] * q[1] - q[0] * p[1]; }
  return a / 2;
}

export function simplify(r, eps) {
  const rec = pts => {
    if (pts.length < 3) return pts;
    const [a, b] = [pts[0], pts[pts.length - 1]], L = Math.hypot(b[0] - a[0], b[1] - a[1]);
    let best = 0, idx = 0;
    for (let i = 1; i < pts.length - 1; i++) {
      const p = pts[i];
      const d = L ? Math.abs((b[0] - a[0]) * (a[1] - p[1]) - (a[0] - p[0]) * (b[1] - a[1])) / L : Math.hypot(p[0] - a[0], p[1] - a[1]);
      if (d > best) { best = d; idx = i; }
    }
    return best > eps ? rec(pts.slice(0, idx + 1)).slice(0, -1).concat(rec(pts.slice(idx))) : [a, b];
  };
  const h = Math.floor(r.length / 2);
  const out = rec(r.slice(0, h + 1)).slice(0, -1).concat(rec(r.slice(h).concat([r[0]])).slice(0, -1));
  return out.length > 2 ? out : r;
}

export function inside(p, r) {
  let c = false;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++)
    if ((r[i][1] > p[1]) !== (r[j][1] > p[1]) && p[0] < (r[j][0] - r[i][0]) * (p[1] - r[i][1]) / (r[j][1] - r[i][1]) + r[i][0]) c = !c;
  return c;
}

// Couches en mm : [{level, pieces: [[extérieur, ...trous]]}], de la plus basse à la plus haute.
export function layers(g, o) {          // o : {size, count, minArea}
  const [lo, hi] = range(g), k = o.size / (g.n - 1), out = [];
  for (let c = 1; c < o.count; c++) {
    const level = lo + (hi - lo) * c / o.count;
    const rings = contours(g, level).map(r => r.map(p => [p[0] * k, p[1] * k])).filter(r => Math.abs(area(r)) >= (o.minArea ?? 40))
      .map(r => simplify(r, 0.2));
    const outers = rings.filter(r => area(r) > 0).map(r => [r]);
    for (const hole of rings.filter(r => area(r) < 0)) {
      const owner = outers.filter(p => inside(hole[0], p[0])).sort((a, b) => area(a[0]) - area(b[0]))[0];
      if (owner) owner.push(hole);
    }
    if (outers.length) out.push({level, pieces: outers});
  }
  return out;
}

function labelSpot(piece, above, step = 3) {   // point de la pièce caché par la couche suivante
  const xs = piece[0].map(p => p[0]), ys = piece[0].map(p => p[1]);
  const covered = p => above.some(q => inside(p, q[0]) && !q.slice(1).some(h => inside(p, h)));
  for (let y = Math.min(...ys) + 2; y < Math.max(...ys) - 2; y += step) for (let x = Math.min(...xs) + 2; x < Math.max(...xs) - 2; x += step)
    if ([[-2, -2], [2, -2], [2, 2], [-2, 2]].every(([a, b]) => inside([x + a, y + b], piece[0]) && covered([x + a, y + b]))) return [x, y];
  return null;
}

// Planches : {w, h, cut: [polylignes fermées], score: [polylignes ouvertes]}
export function sheets(g, o) {          // o : {size, count, sheetW, sheetH, label}
  const L = layers(g, o), band = o.label ? Math.max(14, o.size * 0.11) : 0, m = 3;
  if (o.size + 2 * m > o.sheetW || o.size + band + 2 * m > o.sheetH) throw new Error("The model does not fit on the sheet: reduce the model size or choose a larger sheet.");
  const base = [[0, -band], [o.size, -band], [o.size, o.size], [0, o.size]];
  const items = [{pieces: [[base]], number: 0}, ...L.map((l, i) => ({pieces: l.pieces, number: i + 1}))];
  const parts = [];
  items.forEach((it, i) => {
    const above = i + 1 < items.length ? items[i + 1].pieces : [];
    for (const piece of it.pieces) {
      const score = [];
      for (const q of above) for (const ring of q) if (inside(ring[0], piece[0]) || ring.some(p => inside(p, piece[0]))) score.push([...ring, ring[0]]);
      if (it.number === 0 && o.label) score.push(...strokes(o.label, band * 0.4, o.size / 2, -band * 0.7, o.size * 0.92));
      const spot = it.number ? labelSpot(piece, above) : null;
      if (spot) score.push(...strokes(String(it.number), 3.2, spot[0], spot[1] - 1.6));
      const xs = piece[0].map(p => p[0]), ys = piece[0].map(p => p[1]);
      parts.push({cut: piece, score, x0: Math.min(...xs), y0: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys)});
    }
  });
  parts.sort((a, b) => b.h - a.h);
  const out = [];
  let shelves = null, sheet = null;
  for (const p of parts) {                 // rangement par étagères, plus hautes d'abord
    let shelf = shelves?.find(s => p.h <= s.h && s.x + p.w + m <= o.sheetW);
    if (!shelf) {
      let y = shelves ? shelves.reduce((a, s) => a + s.h + m, m) : m;
      if (!sheet || y + p.h + m > o.sheetH) { sheet = {w: o.sheetW, h: o.sheetH, cut: [], score: []}; out.push(sheet); shelves = []; y = m; }
      shelf = {y, h: p.h, x: m};
      shelves.push(shelf);
    }
    const move = r => r.map(q => [q[0] - p.x0 + shelf.x, q[1] - p.y0 + shelf.y]);
    sheet.cut.push(...[...p.cut].reverse().map(move));       // trous avant le contour extérieur
    sheet.score.push(...p.score.map(move));
    shelf.x += p.w + m;
  }
  return out;
}

export function svg(s) {
  const d = (r, closed) => "M" + r.map(p => p[0].toFixed(2) + "," + (s.h - p[1]).toFixed(2)).join("L") + (closed ? "Z" : "");
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${s.w}mm" height="${s.h}mm" viewBox="0 0 ${s.w} ${s.h}">` +
    `<path id="SCORE" fill="none" stroke="#0000ff" stroke-width="0.1" d="${s.score.map(r => d(r, false)).join("")}"/>` +
    `<path id="CUT" fill="none" stroke="#ff0000" stroke-width="0.1" d="${s.cut.map(r => d(r, true)).join("")}"/></svg>`;
}

export function dxf(s) {                 // DXF R12, millimètres
  const out = ["0", "SECTION", "2", "HEADER", "9", "$INSUNITS", "70", "4", "0", "ENDSEC", "0", "SECTION", "2", "ENTITIES"];
  const poly = (r, layer, color, closed) => {
    out.push("0", "POLYLINE", "8", layer, "62", color, "66", "1", "70", closed ? "1" : "0");
    for (const p of r) out.push("0", "VERTEX", "8", layer, "10", p[0].toFixed(3), "20", p[1].toFixed(3));
    out.push("0", "SEQEND");
  };
  for (const r of s.score) poly(r, "SCORE", "5", false);
  for (const r of s.cut) poly(r, "CUT", "1", true);
  out.push("0", "ENDSEC", "0", "EOF");
  return out.join("\n");
}

export function zip(files) {             // archive sans compression : [{name, data: Uint8Array}]
  const table = Array.from({length: 256}, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n >>> 0; });
  const crc = d => { let c = -1; for (let i = 0; i < d.length; i++) c = table[(c ^ d[i]) & 255] ^ (c >>> 8); return (c ^ -1) >>> 0; };
  const parts = [], central = [];
  let off = 0;
  for (const f of files) {
    const name = new TextEncoder().encode(f.name), c = crc(f.data);
    const head = (sig, len, extra) => {
      const b = new Uint8Array(len + name.length), v = new DataView(b.buffer);
      v.setUint32(0, sig, true);
      const at = extra ? 6 : 4;
      v.setUint16(at, 20, true); v.setUint16(at + 6, 0, true); v.setUint16(at + 8, 0x21, true);
      v.setUint32(at + 10, c, true); v.setUint32(at + 14, f.data.length, true); v.setUint32(at + 18, f.data.length, true);
      v.setUint16(at + 22, name.length, true);
      if (extra) { v.setUint16(4, 20, true); v.setUint32(42, off, true); }
      b.set(name, len);
      return b;
    };
    const local = head(0x04034b50, 30, false);
    central.push(head(0x02014b50, 46, true));
    parts.push(local, f.data);
    off += local.length + f.data.length;
  }
  const size = central.reduce((a, b) => a + b.length, 0), end = new Uint8Array(22), v = new DataView(end.buffer);
  v.setUint32(0, 0x06054b50, true); v.setUint16(8, files.length, true); v.setUint16(10, files.length, true);
  v.setUint32(12, size, true); v.setUint32(16, off, true);
  const all = [...parts, ...central, end], res = new Uint8Array(all.reduce((a, b) => a + b.length, 0));
  let p = 0;
  for (const b of all) { res.set(b, p); p += b.length; }
  return res;
}

// ---------- tuiles d'altitude « terrarium » (web mercator) ----------
export const lonToX = (lon, z) => (lon + 180) / 360 * 256 * 2 ** z;
export const latToY = (lat, z) => (1 - Math.log(Math.tan(lat * Math.PI / 180) + 1 / Math.cos(lat * Math.PI / 180)) / Math.PI) / 2 * 256 * 2 ** z;
export const terrarium = (r, g, b) => r * 256 + g + b / 256 - 32768;
export function zoomFor(lat, span, n) {   // un pixel de tuile au plus égal au pas de la grille
  const z = Math.ceil(Math.log2(40075016.7 * Math.cos(lat * Math.PI / 180) / 256 / (span / (n - 1))));
  return Math.max(3, Math.min(14, z));
}
export function samplePoint(lat, lon, span, n, i, j) {   // point (i ouest->est, j sud->nord) de la fenêtre
  const la = lat + (j / (n - 1) - 0.5) * span / 111320;
  return [la, lon + (i / (n - 1) - 0.5) * span / (111320 * Math.cos(lat * Math.PI / 180))];
}

import * as M from "./moteur.js";

const $ = id => document.getElementById(id);
const PEAKS = [["Matterhorn", 45.9766, 7.6585, 4], ["Eiger", 46.5775, 8.0053, 4], ["Jungfrau", 46.5368, 7.9626, 4], ["Mont Blanc", 45.8326, 6.8652, 8],
  ["Mount Fuji", 35.3606, 138.7274, 14], ["Mount Everest", 27.9881, 86.925, 12], ["Kilimanjaro", -3.0674, 37.3556, 25], ["Half Dome", 37.746, -119.5332, 4],
  ["Table Mountain", -33.9628, 18.4098, 7], ["Vesuvius", 40.821, 14.426, 6], ["Mount St. Helens", 46.1914, -122.1956, 10], ["Aoraki Mount Cook", -43.595, 170.1418, 8]];
const state = {lat: 45.9766, lon: 7.6585};
const N = 241;                                   // points par côté de la grille
let grid = null, ticket = 0;

// ---------- tuiles ----------
const cache = new Map();
function tile(z, x, y) {
  const key = `${z}/${x}/${y}`;
  if (!cache.has(key)) cache.set(key, new Promise((ok, ko) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      const c = document.createElement("canvas"); c.width = c.height = 256;
      const g = c.getContext("2d", {willReadFrequently: true}); g.drawImage(img, 0, 0);
      ok(g.getImageData(0, 0, 256, 256).data);
    };
    img.onerror = () => { cache.delete(key); ko(new Error("elevation tile unavailable")); };
    img.src = `https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${key}.png`;
  }));
  return cache.get(key);
}

async function load(lat, lon, span, n) {
  const z = M.zoomFor(lat, span, n), pts = [], need = new Map();
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const [la, lo] = M.samplePoint(lat, lon, span, n, i, j);
    const x = M.lonToX(lo, z) - 0.5, y = M.latToY(la, z) - 0.5;
    pts.push([x, y]);
    for (const px of [Math.floor(x), Math.floor(x) + 1]) for (const py of [Math.floor(y), Math.floor(y) + 1]) {
      const tx = ((Math.floor(px / 256) % 2 ** z) + 2 ** z) % 2 ** z, ty = Math.floor(py / 256);
      need.set(`${Math.floor(px / 256)},${ty}`, [tx, ty]);
    }
  }
  const data = new Map(await Promise.all([...need].map(async ([k, [tx, ty]]) => [k, await tile(z, tx, ty)])));
  const at = (px, py) => {
    const d = data.get(`${Math.floor(px / 256)},${Math.floor(py / 256)}`), o = 4 * ((((py % 256) + 256) % 256) * 256 + (((px % 256) + 256) % 256));
    return M.terrarium(d[o], d[o + 1], d[o + 2]);
  };
  const out = Float32Array.from(pts, ([x, y]) => {
    const x0 = Math.floor(x), y0 = Math.floor(y), a = x - x0, b = y - y0;
    return Math.max(0, (at(x0, y0) * (1 - a) + at(x0 + 1, y0) * a) * (1 - b) + (at(x0, y0 + 1) * (1 - a) + at(x0 + 1, y0 + 1) * a) * b);
  });
  return M.smooth({n, z: out}, 2);
}

// ---------- dessin ----------
const settings = () => ({size: +$("size").value, span: +$("span").value * 1000, exag: +$("exag").value, base: +$("base").value,
  count: +$("count").value, label: $("label").value.trim(), sheetW: +$("sheet").value.split("x")[0], sheetH: +$("sheet").value.split("x")[1]});

function drawMap() {
  const c = $("map"), g = c.getContext("2d"), {n, z} = grid, [lo, hi] = M.range(grid);
  const img = g.createImageData(n, n), step = +$("span").value * 1000 / (n - 1);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const at = (a, b) => z[Math.min(n - 1, Math.max(0, b)) * n + Math.min(n - 1, Math.max(0, a))];
    const dx = (at(i + 1, j) - at(i - 1, j)) / (2 * step), dy = (at(i, j + 1) - at(i, j - 1)) / (2 * step);
    const light = Math.max(0, (0.5 * dx - 0.5 * dy + 0.7) / Math.hypot(dx, dy, 1) / 0.99);      // lumière du nord-ouest
    const t = (at(i, j) - lo) / (hi - lo || 1), o = 4 * ((n - 1 - j) * n + i);
    [112 + 130 * t, 135 + 105 * t, 105 + 135 * t].forEach((v, k) => img.data[o + k] = v * (0.5 + 0.55 * light));
    img.data[o + 3] = 255;
  }
  const tmp = document.createElement("canvas"); tmp.width = tmp.height = n; tmp.getContext("2d").putImageData(img, 0, 0);
  g.drawImage(tmp, 0, 0, c.width, c.height);
  g.strokeStyle = "rgba(30,40,30,.35)"; g.lineWidth = 1;           // les courbes qui deviendront les couches
  const k = c.width / (n - 1), count = +$("count").value;
  g.beginPath();
  for (let l = 1; l < count; l++) for (const ring of M.contours(grid, lo + (hi - lo) * l / count)) {
    ring.forEach((p, i) => i ? g.lineTo(p[0] * k, c.height - p[1] * k) : g.moveTo(p[0] * k, c.height - p[1] * k));
    g.closePath();
  }
  g.stroke();
}

function drawStack() {
  const c = $("stack"), g = c.getContext("2d"), o = settings(), L = M.layers(grid, o), wood = +$("wood").value;
  g.clearRect(0, 0, c.width, c.height);
  const s = c.width * 0.86 / (o.size * 1.25), lift = Math.min(wood * s * 0.9, 190 / Math.max(1, L.length));
  const P = (p, k) => [c.width * 0.07 + (p[0] + (o.size - p[1]) * 0.25) * s, c.height - 30 - p[1] * s * 0.6 - k * lift];
  const draw = (pieces, k, fill) => {
    for (const [dy, col] of [[lift, "#6d4f32"], [0, fill]]) {
      g.beginPath();
      for (const piece of pieces) for (const ring of piece) {
        ring.forEach((p, i) => { const [x, y] = P(p, k); i ? g.lineTo(x, y + dy) : g.moveTo(x, y + dy); });
        g.closePath();
      }
      g.fillStyle = col; g.fill("evenodd");
    }
  };
  draw([[[[0, 0], [o.size, 0], [o.size, o.size], [0, o.size]]]], 0, "#9a7550");
  L.forEach((l, i) => { const t = (i + 1) / L.length; draw(l.pieces, i + 1, `rgb(${160 + 75 * t},${122 + 93 * t},${82 + 103 * t})`); });
  const [lo, hi] = M.range(grid);
  let info = `${Math.round(lo)}–${Math.round(hi)} m · scale 1:${Math.round(o.span * 1000 / o.size).toLocaleString("en")} · ${L.length + 1} wood layers, ${((L.length + 1) * wood).toFixed(1)} mm high`;
  try { info += ` · ${M.sheets(grid, o).length} sheet(s)`; $("dlLaser").disabled = false; }
  catch (e) { info += ` · ${e.message}`; $("dlLaser").disabled = true; }
  $("stats").textContent = info;
}

function outputs() {
  for (const [id, unit] of [["span", " km"], ["size", " mm"], ["exag", "×"], ["base", " mm"], ["count", ""]]) $(id + "Out").textContent = $(id).value + unit;
}

async function refresh() {
  const mine = ++ticket;
  outputs();
  $("status").textContent = "Loading elevation…";
  $("coords").value = `${state.lat.toFixed(4)}, ${state.lon.toFixed(4)}`;
  try {
    const g = await load(state.lat, state.lon, +$("span").value * 1000, N);
    if (mine !== ticket) return;
    grid = g;
    drawMap(); drawStack();
    const [, hi] = M.range(grid);
    $("status").textContent = `Highest point in view: about ${Math.round(hi)} m (elevation data is approximate on sharp summits). Drag to move, scroll to zoom.`;
    $("dlStl").disabled = false;
  } catch (e) {
    $("status").textContent = `Could not load: ${e.message}. Check your connection and move the map to retry.`;
    $("dlStl").disabled = $("dlLaser").disabled = true;
  }
}
let timer;
const later = () => { outputs(); clearTimeout(timer); timer = setTimeout(refresh, 250); };

function go(lat, lon, span, name) {
  Object.assign(state, {lat: Math.max(-84, Math.min(84, lat)), lon: ((lon + 540) % 360) - 180});
  if (span) $("span").value = span;
  if (name !== undefined) $("label").value = name;
  refresh();
}

function save(name, data, type) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([data], {type}));
  a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 30000);
}
const slug = () => ($("label").value.trim() || "mountain").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "");

$("dlStl").onclick = () => save(`${slug()}_relief.stl`, M.stl(M.printModel(grid, settings())), "model/stl");
$("dlLaser").onclick = () => {
  const enc = new TextEncoder(), files = [];
  M.sheets(grid, settings()).forEach((s, i) => files.push({name: `${slug()}_sheet_${i + 1}.svg`, data: enc.encode(M.svg(s))},
    {name: `${slug()}_sheet_${i + 1}.dxf`, data: enc.encode(M.dxf(s))}));
  files.push({name: "README.txt", data: enc.encode(`${$("label").value}\nCenter ${state.lat.toFixed(5)}, ${state.lon.toFixed(5)}, ${$("span").value} km wide.\n` +
    "Red = cut, blue = score. Set kerf compensation in your laser software. Stack the layers in number order on the scored outlines.\n" +
    "Elevation: Terrain Tiles (github.com/tilezen/joerd/blob/master/docs/attribution.md).\n")});
  save(`${slug()}_laser.zip`, M.zip(files), "application/zip");
};
$("share").onclick = async () => {
  const o = settings(), h = new URLSearchParams({lat: state.lat.toFixed(5), lon: state.lon.toFixed(5), span: $("span").value, name: o.label});
  history.replaceState(null, "", "#" + h);
  try { await navigator.clipboard.writeText(location.href); $("share").textContent = "Link copied"; }
  catch { $("share").textContent = "Copy the address bar"; }
  setTimeout(() => $("share").textContent = "Copy link to this mountain", 2500);
};

// ---------- commandes ----------
for (const [i, p] of PEAKS.entries()) $("preset").add(new Option(p[0], i));
$("preset").onchange = e => { const [name, lat, lon, span] = PEAKS[e.target.value]; go(lat, lon, span, name); };
$("span").oninput = later;
for (const id of ["size", "count", "exag", "base", "wood", "label", "sheet"]) $(id).oninput = () => { outputs(); clearTimeout(timer); timer = setTimeout(() => grid && (drawMap(), drawStack()), 200); };
$("form").onsubmit = e => e.preventDefault();
$("coords").onchange = e => {
  const m = e.target.value.match(/(-?\d+(?:\.\d+)?)[\s,;]+(-?\d+(?:\.\d+)?)/);
  if (m) go(+m[1], +m[2]); else $("status").textContent = "Coordinates look like: 45.9766, 7.6585";
};
let searching;
$("search").oninput = e => {
  clearTimeout(searching);
  searching = setTimeout(async () => {
    const q = e.target.value.trim(), list = $("results");
    if (q.length < 3) return list.replaceChildren();
    try {
      const url = "https://api3.geo.admin.ch/rest/services/api/SearchServer?" + new URLSearchParams({searchText: q, type: "locations", origins: "gazetteer", limit: 6, sr: 4326});
      const {results} = await (await fetch(url)).json();
      list.replaceChildren(...results.map(({attrs}) => {
        const li = document.createElement("li"), b = document.createElement("button"), text = attrs.label.replace(/<i>.*?<\/i>/g, "").replace(/<[^>]*>/g, "").trim();
        const name = /<b>(.*?)<\/b>/.exec(attrs.label)?.[1] ?? q;
        b.type = "button"; b.textContent = text;
        b.onclick = () => { list.replaceChildren(); go(attrs.lat, attrs.lon, 0, name); };
        li.append(b);
        return li;
      }));
    } catch { $("status").textContent = "Search is unavailable, paste coordinates instead."; }
  }, 350);
};
function zoom(f) { $("span").value = Math.round(Math.max(1, Math.min(30, +$("span").value * f)) * 2) / 2; later(); }
$("zin").onclick = () => zoom(0.75);
$("zout").onclick = () => zoom(1.34);
$("map").addEventListener("wheel", e => { e.preventDefault(); zoom(e.deltaY > 0 ? 1.2 : 0.83); }, {passive: false});
let drag = null;
$("map").onpointerdown = e => { drag = [e.clientX, e.clientY]; $("map").setPointerCapture(e.pointerId); };
$("map").onpointercancel = () => drag = null;
$("map").onpointerup = e => {
  if (!drag) return;
  const k = +$("span").value * 1000 / $("map").clientWidth, dx = (e.clientX - drag[0]) * k, dy = (e.clientY - drag[1]) * k;
  drag = null;
  if (Math.hypot(dx, dy) > 20) go(state.lat + dy / 111320, state.lon - dx / (111320 * Math.cos(state.lat * Math.PI / 180)));
};

fetch("galerie.json").then(r => r.ok ? r.json() : []).then(items => {
  if (!items.length) return;
  $("gallery").hidden = false;
  for (const it of items) {
    const b = document.createElement("button"), img = new Image();
    b.type = "button"; img.src = it.image; img.alt = `${it.name}, laser cut and 3D printed`; img.loading = "lazy"; img.width = 560; img.height = 315;
    b.append(img, `${it.name} · ${it.altitude} m`);
    b.onclick = () => { go(it.lat, it.lon, 3.5, it.name); scrollTo({top: 0, behavior: "smooth"}); };
    $("cards").append(b);
  }
}).catch(() => {});

const h = new URLSearchParams(location.hash.slice(1));
if (h.has("lat")) go(+h.get("lat"), +h.get("lon"), +h.get("span") || 4, h.get("name") || "");
else go(state.lat, state.lon, 4, "Matterhorn");

import { $, toast, it, nr, saveFile, copyText, stamp } from './util.js';
import * as G from './geom.js';
import { initAR } from './ar.js';
import { initStereo } from './stereo.js';

const REFS = {
  a4: { name: 'foglio A4', w: 210, h: 297 },
  letter: { name: 'foglio Lettera', w: 215.9, h: 279.4 },
  card: { name: 'carta di credito', w: 85.6, h: 53.98 },
  plate: { name: 'targa italiana', w: 520, h: 110 },
  custom: { name: 'riferimento', w: 100, h: 100 },
  ruler: { name: 'righello/metro', n: 2 },
  coin1: { name: 'moneta da 1 €', n: 3, d: 23.25 },
  coin2: { name: 'moneta da 2 €', n: 3, d: 25.75 },
  coin50: { name: 'moneta da 50 cent', n: 3, d: 24.25 },
};
const refNeed = () => REFS[S.ref.kind].n || 4;
/** Descrizione del riferimento per le esportazioni. */
function refDesc() {
  const r = REFS[S.ref.kind], d = refDims();
  if (S.ref.kind === 'ruler') return `${r.name}, ${nr(d.L)} mm tra due tacche (foto perpendicolare)`;
  if (r.d) return `${r.name} Ø ${nr(r.d)} mm (foto perpendicolare)`;
  return `${d.name} ${nr(d.w)}×${nr(d.h)} mm`;
}
/** Calibrazione in base al tipo di riferimento. */
function calibNow() {
  const P = S.ref.pts, r = REFS[S.ref.kind], d = refDims();
  if (P.length !== refNeed()) return null;
  if (S.ref.kind === 'ruler') return G.calibrateRuler(P[0], P[1], d.L);
  if (r.d) return G.calibrateCoin(P[0], P[1], P[2], r.d);
  const c = G.calibrate(P, d.w, d.h);
  return c && { ...c, shape: 'quad' };
}
function refHint() {
  const n = S.ref.pts.length, k = refNeed(), name = refDims().name;
  if (S.ref.kind === 'ruler') return `Tocca 2 tacche del ${name} a ${nr(refDims().L)} mm (${n}/2)`;
  if (k === 3) return `Tocca 3 punti sul bordo della ${name} (${n}/3)`;
  return `Tocca i 4 angoli: ${name} (${n}/4)`;
}
const NEED = { dist: 2, circle: 3, angle: 3 };
const PREFIX = { dist: 'D', circle: 'Ø', angle: 'A', contour: 'C' };
const COLORS = { dist: '#22d3ee', circle: '#fbbf24', angle: '#c084fc', contour: '#4ade80' };

const S = {
  img: null, view: { s: 1, x: 0, y: 0 },
  ref: { kind: 'a4', pts: [] }, cal: null,
  tool: 'ref', pending: [], measures: [], sel: null, seq: {},
};
window.__scan3d = S; // utile per il debug da chrome://inspect

/* ---------- navigazione ---------- */
function show(id) {
  document.querySelectorAll('.screen').forEach(s => s.classList.toggle('active', s.id === id));
  if (id === 'photo') requestAnimationFrame(resize);
}
document.querySelectorAll('[data-go]').forEach(b => b.addEventListener('click', () => show(b.dataset.go)));
$('#phBack').onclick = () => {
  if (S.measures.length && !confirm('Uscire? Le misure di questa foto restano finché non chiudi l\'app.')) return;
  show('home');
};

/* ---------- riferimento ---------- */
function refDims() {
  const r = REFS[S.ref.kind];
  if (S.ref.kind === 'custom') return { name: r.name, w: +$('#refW').value || 100, h: +$('#refH').value || 100 };
  if (S.ref.kind === 'ruler') return { name: r.name, L: +String($('#rulerL').value).replace(',', '.') || 100 };
  return r;
}
$('#refKind').onchange = e => {
  S.ref.kind = e.target.value;
  $('#customBox').hidden = S.ref.kind !== 'custom';
  $('#rulerBox').hidden = S.ref.kind !== 'ruler';
  if (S.ref.pts.length > refNeed()) S.ref.pts.length = refNeed();
  recalibrate();
};
$('#refW').onchange = $('#refH').onchange = $('#rulerL').onchange = recalibrate;

function recalibrate() {
  S.cal = calibNow();
  renderList(); draw(); hint();
}

/* ---------- caricamento foto ---------- */
async function loadFile(f) {
  if (!f) return;
  try {
    const bmp = await createImageBitmap(f, { imageOrientation: 'from-image' });
    S.img = bmp; S.ref.pts = []; S.cal = null; S.pending = []; S.measures = []; S.sel = null; S.seq = {};
    $('#empty').hidden = true;
    setTool('ref'); resize(); fit(); draw(); renderList();
    toast(refHint(), 3500);
  } catch (e) { toast('Impossibile aprire la foto: ' + e.message); }
}
$('#fileCam').onchange = e => { loadFile(e.target.files[0]); e.target.value = ''; };
$('#fileGal').onchange = e => { loadFile(e.target.files[0]); e.target.value = ''; };
$('#newPhoto').onclick = () => {
  if (S.measures.length && !confirm('Nuova foto? Le misure attuali verranno perse (esportale prima).')) return;
  closeSheet(); S.img = null; $('#empty').hidden = false; draw(); hint();
};

/* ---------- vista ---------- */
const cv = $('#cv'), ctx = cv.getContext('2d');
let dpr = 1;
function resize() {
  const r = cv.getBoundingClientRect();
  dpr = devicePixelRatio || 1;
  cv.width = Math.round(r.width * dpr); cv.height = Math.round(r.height * dpr);
  draw();
}
addEventListener('resize', resize);
function fit() {
  if (!S.img) return;
  const r = cv.getBoundingClientRect();
  const s = Math.min(r.width / S.img.width, r.height / S.img.height) * 0.96;
  S.view = { s, x: (r.width - S.img.width * s) / 2, y: (r.height - S.img.height * s) / 2 };
  draw();
}
$('#phFit').onclick = fit;
const toScr = (p, v = S.view) => [p[0] * v.s + v.x, p[1] * v.s + v.y];
const toImg = (q, v = S.view) => [(q[0] - v.x) / v.s, (q[1] - v.y) / v.s];
const mm = p => G.applyH(S.cal.H, p);
const px = p => G.applyH(S.cal.Hi, p);

/* ---------- strumenti ---------- */
function setTool(t) {
  S.tool = t; S.pending = [];
  document.querySelectorAll('[data-tool]').forEach(b => b.classList.toggle('on', b.dataset.tool === t));
  hint(); draw();
}
document.querySelectorAll('[data-tool]').forEach(b => b.onclick = () => {
  if (b.dataset.tool !== 'ref' && !S.cal) { toast('Prima segna il riferimento'); return; }
  setTool(b.dataset.tool);
});

function hint() {
  let h = 'Scatta o scegli una foto';
  if (S.img) {
    const n = S.pending.length;
    h = {
      ref: S.ref.pts.length < refNeed() ? refHint() : 'Calibrato ✓ trascina i punti del riferimento per correggerli',
      dist: `Distanza: tocca 2 punti (${n}/2)`,
      circle: `Foro/cerchio: 3 punti sul bordo (${n}/3)`,
      angle: `Angolo: lato, vertice, lato (${n}/3)`,
      contour: `Contorno: tocca i vertici (${n}) · tocca il 1° per chiudere`,
    }[S.tool];
  }
  $('#hint').textContent = h;
  $('#closeContour').hidden = !(S.tool === 'contour' && S.pending.length >= 3);
}

function addPoint(p) {
  if (S.tool === 'ref') {
    if (S.ref.pts.length >= refNeed()) { toast('Trascina un punto per correggerlo, oppure ↶ per rifarlo'); return; }
    S.ref.pts.push(p);
    if (S.ref.pts.length === refNeed()) {
      recalibrate();
      if (S.cal) { toast('Calibrato ✓ Ora scegli uno strumento'); setTool('contour'); }
      else toast('Riferimento non valido, riprova');
    }
    hint(); return;
  }
  if (!S.cal) { toast('Prima segna il riferimento'); return; }
  if (S.tool === 'contour') {
    if (S.pending.length >= 3 && G.dist(toScr(p), toScr(S.pending[0])) < 16) { finishContour(); return; }
    S.pending.push(p); hint(); return;
  }
  S.pending.push(p);
  if (S.pending.length === NEED[S.tool]) {
    const pts = S.pending;
    if (S.tool === 'circle' && !G.circle3(...pts.map(mm))) { toast('I 3 punti sono allineati'); S.pending = []; hint(); return; }
    addMeasure(S.tool, pts);
    S.pending = [];
  }
  hint();
}

function addMeasure(type, pts) {
  S.seq[type] = (S.seq[type] || 0) + 1;
  const m = { id: Date.now() + Math.random(), type, pts, name: PREFIX[type] + S.seq[type] };
  S.measures.push(m); S.sel = m;
  renderList();
  toast(`${m.name}: ${label(m)}`);
}
function finishContour() {
  if (S.pending.length < 3) return;
  addMeasure('contour', S.pending); S.pending = []; hint(); draw();
}
$('#closeContour').onclick = finishContour;

$('#undo').onclick = () => {
  if (S.pending.length) S.pending.pop();
  else if (S.tool === 'ref' && S.ref.pts.length) { S.ref.pts.pop(); recalibrate(); }
  else if (S.measures.length) { S.measures.pop(); S.sel = null; renderList(); }
  else if (S.ref.pts.length) { S.ref.pts.pop(); recalibrate(); setTool('ref'); }
  hint(); draw();
};

/* ---------- valori ---------- */
function value(m) {
  const P = m.pts.map(mm);
  switch (m.type) {
    case 'dist': return { len: G.dist(P[0], P[1]) };
    case 'circle': { const c = G.circle3(...P); return c ? { c: c.c, d: 2 * c.r } : { d: 0, c: P[0] }; }
    case 'angle': return { deg: G.angle3(...P) };
    case 'contour': { const b = G.bbox(P); return { w: b.maxX - b.minX, h: b.maxY - b.minY, per: G.perimeter(P), area: Math.abs(G.signedArea(P)), P }; }
  }
}
function label(m) {
  if (!S.cal) return '—';
  const v = value(m);
  return {
    dist: () => `${it(v.len)} mm`,
    circle: () => `Ø ${it(v.d)} mm`,
    angle: () => `${it(v.deg)}°`,
    contour: () => `${it(v.w)} × ${it(v.h)} mm`,
  }[m.type]();
}

/* ---------- disegno ---------- */
function draw() {
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, cv.width, cv.height);
  if (!S.img) return;
  scene(ctx, S.view, true);
  if (drag && drag.q) loupe(drag.q);
}

function dot(c, q, col, r = 5) {
  c.beginPath(); c.arc(q[0], q[1], r, 0, 7); c.fillStyle = col; c.fill();
  c.lineWidth = 1.5; c.strokeStyle = '#000'; c.stroke();
}
function tag(c, q, text, col) {
  c.font = '600 13px system-ui,sans-serif';
  const w = c.measureText(text).width + 12;
  c.fillStyle = '#000c'; c.beginPath(); c.roundRect(q[0] - w / 2, q[1] - 11, w, 22, 6); c.fill();
  c.fillStyle = col; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(text, q[0], q[1] + 0.5);
}
function poly(c, pts, close, col, w = 2) {
  if (!pts.length) return;
  c.beginPath(); pts.forEach((q, i) => i ? c.lineTo(...q) : c.moveTo(...q));
  if (close) c.closePath();
  c.lineWidth = w + 2; c.strokeStyle = '#000a'; c.stroke();
  c.lineWidth = w; c.strokeStyle = col; c.stroke();
}

function scene(c, v, labels) {
  c.imageSmoothingEnabled = v.s < 1.5;
  c.drawImage(S.img, v.x, v.y, S.img.width * v.s, S.img.height * v.s);
  const T = p => toScr(p, v);

  // riferimento
  const R = S.cal ? S.cal.order : S.ref.pts;
  if (S.cal?.shape === 'circle') {
    const ring = [];
    for (let i = 0; i <= 64; i++) { const a = i / 64 * 2 * Math.PI; ring.push(T([S.cal.c[0] + S.cal.r * Math.cos(a), S.cal.c[1] + S.cal.r * Math.sin(a)])); }
    poly(c, ring, true, '#f472b6', 1.5);
  } else if (R.length > 1) poly(c, R.map(T), R.length === 4, '#f472b6', 1.5);
  R.forEach(p => dot(c, T(p), '#f472b6', 6));
  if (!S.cal) { S.pending.forEach(p => dot(c, T(p), '#fff')); return; }

  for (const m of S.measures) {
    const col = m === S.sel ? '#ffffff' : COLORS[m.type];
    const Q = m.pts.map(T);
    const v2 = value(m);
    if (m.type === 'circle') {
      const ring = [];
      for (let i = 0; i <= 72; i++) { const a = i / 72 * 2 * Math.PI; ring.push(T(px([v2.c[0] + v2.d / 2 * Math.cos(a), v2.c[1] + v2.d / 2 * Math.sin(a)]))); }
      poly(c, ring, true, col);
      const cc = T(px(v2.c)); c.fillStyle = col; c.fillRect(cc[0] - 1, cc[1] - 6, 2, 12); c.fillRect(cc[0] - 6, cc[1] - 1, 12, 2);
      if (labels) tag(c, [cc[0], cc[1] - 20], `${m.name} ${label(m)}`, col);
    } else {
      poly(c, Q, m.type === 'contour', col);
      if (labels) {
        const at = m.type === 'angle' ? Q[1] : m.type === 'dist' ? [(Q[0][0] + Q[1][0]) / 2, (Q[0][1] + Q[1][1]) / 2] :
          [Q.reduce((s, q) => s + q[0], 0) / Q.length, Q.reduce((s, q) => s + q[1], 0) / Q.length];
        tag(c, [at[0], at[1] - (m.type === 'angle' ? 18 : 0)], `${m.name} ${label(m)}`, col);
      }
    }
    Q.forEach(q => dot(c, q, col, 4));
  }
  // punti in corso
  if (S.pending.length) {
    const Q = S.pending.map(T);
    poly(c, Q, false, '#fff', 1.5);
    Q.forEach((q, i) => dot(c, q, i === 0 && S.tool === 'contour' ? '#4ade80' : '#fff', i === 0 && S.tool === 'contour' ? 8 : 5));
  }
}

function loupe(q) {
  const R = 72, Z = 3, r = cv.getBoundingClientRect();
  let cx = Math.min(Math.max(q[0], R + 6), r.width - R - 6), cy = q[1] - R - 56;
  if (cy < R + 6) cy = q[1] + R + 56;
  const ip = toImg(q);
  const s = Math.min(S.view.s * Z, 14);
  const v = { s, x: cx - ip[0] * s, y: cy - ip[1] * s };
  ctx.save();
  ctx.beginPath(); ctx.arc(cx, cy, R, 0, 7); ctx.fillStyle = '#000'; ctx.fill(); ctx.clip();
  scene(ctx, v, false);
  ctx.strokeStyle = '#ff3b3b'; ctx.lineWidth = 1;
  ctx.beginPath(); ctx.moveTo(cx - R, cy); ctx.lineTo(cx - 5, cy); ctx.moveTo(cx + 5, cy); ctx.lineTo(cx + R, cy);
  ctx.moveTo(cx, cy - R); ctx.lineTo(cx, cy - 5); ctx.moveTo(cx, cy + 5); ctx.lineTo(cx, cy + R); ctx.stroke();
  ctx.restore();
  ctx.beginPath(); ctx.arc(cx, cy, R, 0, 7); ctx.lineWidth = 3; ctx.strokeStyle = '#fff'; ctx.stroke();
  // posizione in mm sotto la lente
  if (S.cal) tag(ctx, [cx, cy + R + 14], (() => { const m = mm(ip); return `${it(m[0])} ; ${it(m[1])} mm`; })(), '#fff');
}

/* ---------- input touch ---------- */
const ptrs = new Map();
let drag = null, pinch = null;
const posOf = e => { const r = cv.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };

function hitPoint(q) {
  let best = null, bd = 18;
  const test = (arr, owner) => arr.forEach((p, i) => { const d = G.dist(toScr(p), q); if (d < bd) { bd = d; best = { arr, i, owner }; } });
  // trascinabili: angoli del riferimento (strumento Riferim.), punti in corso, misura selezionata
  if (S.tool === 'ref' || !S.cal) test(S.ref.pts, 'ref');
  test(S.pending, 'pending');
  if (S.sel) test(S.sel.pts, S.sel);
  return best;
}

cv.addEventListener('pointerdown', e => {
  if (!S.img) return;
  try { cv.setPointerCapture(e.pointerId); } catch {}
  ptrs.set(e.pointerId, posOf(e));
  if (ptrs.size === 2) {
    drag = null;
    const [a, b] = [...ptrs.values()];
    pinch = { d: G.dist(a, b), m: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], v: { ...S.view } };
    draw(); return;
  }
  if (ptrs.size > 2) return;
  const q = posOf(e), hit = hitPoint(q);
  // con un punto sotto il dito: se lo trascini lo sposti, se tocchi e basta aggiungi un punto nuovo
  drag = hit ? { kind: 'maybe', hit, q, q0: q, orig: hit.arr[hit.i] } : { kind: 'add', q };
  draw();
});
cv.addEventListener('pointermove', e => {
  if (!ptrs.has(e.pointerId)) return;
  ptrs.set(e.pointerId, posOf(e));
  if (pinch && ptrs.size >= 2) {
    const [a, b] = [...ptrs.values()];
    const d = G.dist(a, b), m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    const s = Math.min(Math.max(pinch.v.s * d / pinch.d, 0.02), 40);
    const ip = toImg(pinch.m, pinch.v);
    S.view = { s, x: m[0] - ip[0] * s, y: m[1] - ip[1] * s };
    draw(); return;
  }
  if (drag) {
    drag.q = posOf(e);
    if (drag.kind === 'maybe' && G.dist(drag.q, drag.q0) > 8) drag.kind = 'move';
    if (drag.kind === 'move') {
      drag.hit.arr[drag.hit.i] = toImg(drag.q);
      if (drag.hit.owner === 'ref') S.cal = calibNow();
    }
    draw();
  }
});
function up(e) {
  if (!ptrs.has(e.pointerId)) return;
  ptrs.delete(e.pointerId);
  if (pinch) { if (ptrs.size < 2) pinch = null; drag = null; draw(); return; }
  if (drag) {
    const d = drag; drag = null;
    if (e.type !== 'pointercancel') {
      if (d.kind === 'maybe') {
        if (S.tool === 'contour' && d.hit.owner === 'pending' && d.hit.i === 0 && S.pending.length >= 3) finishContour();
        else addPoint(toImg(d.q));
      } else if (d.kind === 'add') addPoint(toImg(d.q));
      else if (d.hit.owner === 'ref') recalibrate();
      else renderList();
    }
  }
  draw();
}
cv.addEventListener('pointerup', up);
cv.addEventListener('pointercancel', up);
cv.addEventListener('wheel', e => {
  e.preventDefault();
  const q = posOf(e), ip = toImg(q), s = Math.min(Math.max(S.view.s * Math.exp(-e.deltaY / 400), 0.02), 40);
  S.view = { s, x: q[0] - ip[0] * s, y: q[1] - ip[1] * s }; draw();
}, { passive: false });

/* ---------- elenco misure ---------- */
function openSheet() { renderList(); $('#sheet').classList.add('open'); }
function closeSheet() { $('#sheet').classList.remove('open'); }
$('#openSheet').onclick = openSheet;
$('#closeSheet').onclick = closeSheet;

function renderList() {
  const ul = $('#mlist'); ul.innerHTML = '';
  if (!S.measures.length) { ul.innerHTML = '<li style="color:var(--mu)">Nessuna misura. Calibra il riferimento, poi usa Distanza, Foro, Contorno o Angolo.</li>'; return; }
  for (const m of S.measures) {
    const li = document.createElement('li');
    if (m === S.sel) li.className = 'sel';
    const inp = document.createElement('input'); inp.value = m.name;
    inp.onchange = () => { m.name = inp.value.trim() || m.name; draw(); };
    const v = document.createElement('span'); v.className = 'val'; v.textContent = label(m);
    if (m.type === 'contour' && S.cal) { const x = value(m); v.title = `perimetro ${it(x.per)} mm, area ${it(x.area / 100)} cm²`; v.textContent += ` · P ${it(x.per, 0)}`; }
    const del = document.createElement('button'); del.className = 'del'; del.textContent = '🗑';
    del.onclick = () => { S.measures = S.measures.filter(x => x !== m); if (S.sel === m) S.sel = null; renderList(); draw(); };
    li.onclick = ev => {
      if (ev.target === del || ev.target === inp) return;
      S.sel = m; closeSheet(); renderList(); draw();
      toast(`${m.name} selezionata: trascina i suoi punti per correggerli`);
    };
    li.append(inp, v, del); ul.append(li);
  }
}

/* ---------- esportazione ---------- */
const share = () => $('#useShare').checked;
const thick = () => Math.max(0.2, +String($('#thick').value).replace(',', '.') || 3);

/** Geometria in mm con origine in basso a sinistra (asse Y verso l'alto, come nel CAD). */
function geometry() {
  if (!S.cal) return null;
  const items = S.measures.map(m => ({ m, v: value(m), P: m.pts.map(mm) }));
  const contours = items.filter(i => i.m.type === 'contour');
  let all = contours.flatMap(i => i.P);
  if (!all.length) all = items.flatMap(i => i.m.type === 'circle' ? [[i.v.c[0] - i.v.d / 2, i.v.c[1] - i.v.d / 2], [i.v.c[0] + i.v.d / 2, i.v.c[1] + i.v.d / 2]] : i.P);
  if (!all.length) return null;
  const b = G.bbox(all);
  const T = p => [+(p[0] - b.minX).toFixed(2), +(b.maxY - p[1]).toFixed(2)];
  const Tsvg = p => [+(p[0] - b.minX).toFixed(3), +(p[1] - b.minY).toFixed(3)];
  return { items, b, T, Tsvg, W: b.maxX - b.minX, H: b.maxY - b.minY };
}

function needGeom() {
  const g = geometry();
  if (!g) toast('Nessuna misura da esportare');
  return g;
}

$('#exJson').onclick = () => {
  const g = needGeom(); if (!g) return;
  const out = {
    app: 'Scan3D Misure', unita: 'mm', creato: new Date().toISOString(),
    riferimento: refDesc(),
    contorno_e_un_foro: isHole(),
    copertura: isHole() ? plugOpts() : undefined,
    origine: 'angolo in basso a sinistra del primo contorno, Y verso l\'alto',
    spessore: thick(),
    misure: g.items.map(({ m, v, P }) => {
      const o = { nome: m.name, tipo: { dist: 'distanza', circle: 'foro', angle: 'angolo', contour: 'contorno' }[m.type] };
      if (m.type === 'dist') { o.lunghezza = +v.len.toFixed(2); o.punti = P.map(g.T); }
      if (m.type === 'circle') { o.diametro = +v.d.toFixed(2); o.centro = g.T(v.c); }
      if (m.type === 'angle') { o.gradi = +v.deg.toFixed(1); o.punti = P.map(g.T); }
      if (m.type === 'contour') { o.punti = P.map(g.T); o.ingombro = [+v.w.toFixed(2), +v.h.toFixed(2)]; o.perimetro = +v.per.toFixed(1); o.area_mm2 = +v.area.toFixed(1); }
      return o;
    }),
  };
  saveFile(`scan3d-${stamp()}.json`, 'application/json', JSON.stringify(out, null, 2), share());
};

$('#exSvg').onclick = () => {
  const g = needGeom(); if (!g) return;
  let d = '';
  for (const { m, v, P } of g.items) {
    if (m.type === 'contour') d += 'M' + P.map(p => g.Tsvg(p).join(' ')).join(' L') + ' Z ';
    if (m.type === 'circle') {
      const [cx, cy] = g.Tsvg(v.c), r = +(v.d / 2).toFixed(3);
      d += `M${+(cx - r).toFixed(3)} ${cy} a${r} ${r} 0 1 0 ${2 * r} 0 a${r} ${r} 0 1 0 ${-2 * r} 0 Z `;
    }
  }
  if (!d) { toast('Per l\'SVG servono contorni o fori'); return; }
  const svg = `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${nr(g.W, 3)}mm" height="${nr(g.H, 3)}mm" viewBox="0 0 ${nr(g.W, 3)} ${nr(g.H, 3)}">
  <title>Scan3D – ${S.measures.map(m => m.name + ' ' + label(m)).join(', ')}</title>
  <path d="${d.trim()}" fill="#000" fill-rule="evenodd"/>
</svg>`;
  saveFile(`scan3d-${stamp()}.svg`, 'image/svg+xml', svg, share());
};

$('#exStl').onclick = () => {
  const g = needGeom(); if (!g) return;
  const c = g.items.find(i => i.m.type === 'contour');
  if (!c) { toast('Serve un contorno chiuso (strumento ⬠)'); return; }
  const buf = G.extrudeSTL(c.P.map(g.T), thick(), c.m.name);
  saveFile(`scan3d-${c.m.name}-${stamp()}.stl`, 'model/stl', buf, share());
};

/* ---------- copertura per un foro (pezzo in negativo) ---------- */
const isHole = () => $('#isHole').checked;
const num = id => Math.max(0, +String($(id).value).replace(',', '.') || 0);
const plugOpts = () => ({ gioco: num('#pGap'), bordo: num('#pRim'), spessore: Math.max(0.4, num('#pThk')), profondita: num('#pDepth') });
$('#isHole').onchange = () => { $('#holeBox').hidden = !isHole(); };

$('#exPlug').onclick = () => {
  const g = needGeom(); if (!g) return;
  const c = g.items.find(i => i.m.type === 'contour');
  if (!c) { toast('Traccia prima il bordo del foro con lo strumento Contorno'); return; }
  const o = plugOpts();
  const buf = G.plugSTL(c.P.map(g.T), o, 'copertura ' + c.m.name);
  saveFile(`copertura-${c.m.name}-${stamp()}.stl`, 'model/stl', buf, share());
  toast(`Copertura: bordo ${nr(o.bordo)} mm, tappo ${nr(o.profondita)} mm con gioco ${nr(o.gioco)} mm`);
};

$('#exClaude').onclick = () => {
  const g = needGeom(); if (!g) return;
  const L = [];
  L.push('Progetta con cad_build questo pezzo da stampare. Misure prese con Scan3D da foto calibrata (tolleranza circa ±0.5 mm).');
  L.push(`Riferimento usato: ${refDesc()}. Unità mm, origine in basso a sinistra, Y verso l'alto.`);
  if (isHole()) {
    const o = plugOpts();
    L.push("ATTENZIONE: il contorno è l'APERTURA di un foro (pezzo in negativo): il pezzo manca e va progettata una copertura/tappo che la chiuda.");
    L.push(`Copertura: tappo che entra nel foro con gioco ${nr(o.gioco)} mm per lato, profondità ${nr(o.profondita)} mm; bordo esterno che sborda di ${nr(o.bordo)} mm, spessore ${nr(o.spessore)} mm.`);
    L.push("Se servono, aggiungi linguette a scatto sul tappo (ti dirò io dove sono gli agganci) e svuota l'interno per risparmiare materiale.");
  }
  for (const { m, v, P } of g.items) {
    if (m.type === 'contour') L.push(`- Contorno "${m.name}" (poligono chiuso, ingombro ${nr(v.w, 1)}×${nr(v.h, 1)} mm): ${P.map(p => `(${g.T(p).join(', ')})`).join(', ')}`);
    if (m.type === 'circle') L.push(`- Foro "${m.name}": diametro ${nr(v.d)} mm, centro (${g.T(v.c).join(', ')})`);
    if (m.type === 'dist') L.push(`- Quota "${m.name}": ${nr(v.len)} mm tra (${g.T(P[0]).join(', ')}) e (${g.T(P[1]).join(', ')})`);
    if (m.type === 'angle') L.push(`- Angolo "${m.name}": ${nr(v.deg, 1)}° con vertice in (${g.T(P[1]).join(', ')})`);
  }
  L.push(`Spessore: ${nr(thick())} mm.`);
  L.push('Regolarizza i lati quasi dritti e gli angoli quasi retti, aggiungi il gioco giusto per i fori di montaggio, poi mostrami l\'anteprima.');
  copyText(L.join('\n'), share());
};

$('#exPng').onclick = () => {
  if (!S.img) return;
  const k = Math.min(1, 3000 / Math.max(S.img.width, S.img.height));
  const c = document.createElement('canvas');
  c.width = Math.round(S.img.width * k); c.height = Math.round(S.img.height * k);
  const g2 = c.getContext('2d'); g2.scale(1.6, 1.6);
  scene(g2, { s: k / 1.6, x: 0, y: 0 }, true);
  c.toBlob(b => saveFile(`scan3d-${stamp()}.jpg`, 'image/jpeg', b, share()), 'image/jpeg', 0.9);
};

/* ---------- avvio ---------- */
hint();
initAR();
initStereo();
if ('serviceWorker' in navigator && isSecureContext) navigator.serviceWorker.register('sw.js').catch(() => {});

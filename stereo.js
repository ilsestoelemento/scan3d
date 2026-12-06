// Modalita' "Profondita' stereo": due foto da punti diversi, foglio di riferimento visibile in entrambe.
import { $, toast, it, nr, saveFile, copyText, stamp } from './util.js';
import * as G from './geom.js';
import * as SG from './stereo-geom.js';
import { Viewer, dot, tag, line } from './viewer.js';

const REFS = { a4: ['foglio A4', 210, 297], letter: ['foglio Lettera', 215.9, 279.4], card: ['carta di credito', 85.6, 53.98], plate: ['targa italiana', 520, 110] };
const DEFAULT_F35 = 24; // obiettivo principale tipico, se mancano gli EXIF

const T = {
  kind: 'a4', cams: [{ pts: [] }, { pts: [] }], calA: null, pair: null, camA: null, camB: null, Hab: null,
  tool: 'ref', pend: null, P: [], L: [], lpend: [], seq: { P: 0, L: 0 },
};
window.__stereo = T;

const mul = (A, B) => { const R = []; for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) R.push(A[i * 3] * B[j] + A[i * 3 + 1] * B[3 + j] + A[i * 3 + 2] * B[6 + j]); return R; };
const ready = () => !!T.camA;
const V = [];
window.__views = V;

/* ---------- caricamento ---------- */
async function load(i, file) {
  if (!file) return;
  if ((T.P.length || T.L.length) && !confirm('Cambiare foto? I punti 3D attuali verranno persi.')) return;
  try {
    const buf = await file.arrayBuffer();
    const img = await createImageBitmap(new Blob([buf]), { imageOrientation: 'from-image' });
    T.cams[i] = { img, f35: SG.exifFocal35(buf), G: SG.grayOf(img), pts: [] };
    T.cams[1 - i].pts = [];
    reset();
    $(`#slot${i}`).classList.add('done');
    $(`#slot${i} small`).textContent = `${img.width}×${img.height}` + (T.cams[i].f35 ? ` · ${T.cams[i].f35} mm eq.` : ' · focale stimata');
    V[i].setImage(img);
    if (T.cams[0].img && T.cams[1].img) {
      $('#sempty').hidden = true; setTool('ref');
      V.forEach(v => v.fit());
      toast('Tocca i 4 angoli del foglio nella foto 1, poi nella foto 2', 4000);
    }
  } catch (e) { toast('Foto non leggibile: ' + e.message); }
}
function reset() {
  T.calA = T.pair = T.camA = T.camB = T.Hab = null; T.pend = null; T.P = []; T.L = []; T.lpend = []; T.seq = { P: 0, L: 0 };
  renderList(); redraw(); hint();
}

/* ---------- calibrazione coppia ---------- */
function solve() {
  const [w, h] = refWH();
  const A = T.cams[0], B = T.cams[1];
  T.calA = G.calibrate(A.pts, w, h);
  if (!T.calA) { toast('Angoli della foto 1 non validi'); return; }
  T.pair = SG.pairCalibration(T.calA, B.pts, A.G, B.G);
  if (!T.pair) { toast('Angoli della foto 2 non validi'); return; }
  const focal = (c, Hm2p) => {
    if (c.f35) return { f: SG.focalPx(c.f35, c.img.width, c.img.height), src: 'EXIF' };
    const fh = SG.focalFromH(Hm2p, c.img.width, c.img.height);
    const fd = SG.focalPx(DEFAULT_F35, c.img.width, c.img.height);
    return fh && fh > fd * 0.4 && fh < fd * 5 ? { f: fh, src: 'stimata' } : { f: fd, src: 'predefinita' };
  };
  const fa = focal(A, T.calA.Hi), fb = focal(B, T.pair.Hi);
  T.camA = SG.poseFromH(T.calA.Hi, SG.Kmat(fa.f, A.img.width, A.img.height));
  T.camB = SG.poseFromH(T.pair.Hi, SG.Kmat(fb.f, B.img.width, B.img.height));
  T.Hab = mul(T.pair.Hi, T.calA.H);
  const base = SG.norm3([0, 1, 2].map(k => T.camA.C[k] - T.camB.C[k]));
  const dist = SG.norm3(T.camA.C);
  const sig = dist * dist / (fa.f * base);
  T.info = { base, dist, sig, fa, fb, score: T.pair.score };
  let msg = `Calibrato ✓ base ${it(base / 10)} cm · distanza ${it(dist / 10, 0)} cm · ±${it(sig, 1)} mm/px`;
  if (base < 40) msg = `⚠ Base solo ${it(base / 10)} cm: sposta di più il telefono fra le foto (10–20 cm)`;
  else if (T.pair.score < 0.3) msg = '⚠ Le due foto non combaciano bene: controlla gli angoli del foglio';
  toast(msg, 5000);
  setTool('point');
}

function refWH() {
  if (T.kind === 'custom') return [+$('#sRefW').value || 100, +$('#sRefH').value || 100];
  return REFS[T.kind].slice(1);
}
const refName = () => T.kind === 'custom' ? 'riferimento' : REFS[T.kind][0];

/* ---------- strumenti ---------- */
function setTool(t) {
  if (t !== 'ref' && !ready()) { toast('Prima segna i 4 angoli del foglio in entrambe le foto'); return; }
  T.tool = t; T.lpend = [];
  if (t !== 'point') T.pend = null;
  document.querySelectorAll('[data-stool]').forEach(b => b.classList.toggle('on', b.dataset.stool === t));
  hint(); redraw();
}

function hint() {
  let h = 'Carica le due foto';
  const [a, b] = T.cams;
  if (a.img && b.img) {
    if (T.tool === 'ref') h = a.pts.length < 4 ? `Foto 1: tocca i 4 angoli del ${refName()} (${a.pts.length}/4)` :
      b.pts.length < 4 ? `Foto 2: tocca gli stessi 4 angoli (${b.pts.length}/4)` : 'Calibrato ✓ trascina gli angoli per correggerli';
    if (T.tool === 'point') h = T.pend ? 'Controlla il punto nella foto 2 (sulla linea tratteggiata), poi ✓' : 'Tocca nella foto 1 il punto di cui vuoi l\'altezza';
    if (T.tool === 'dist') h = `Distanza 3D: tocca 2 punti P nella foto 1 (${T.lpend.length}/2)`;
  }
  $('#shint').textContent = h;
  const bar = $('#pendBar');
  bar.hidden = !T.pend;
  if (T.pend) {
    const r = triPend();
    $('#pendTxt').textContent = !r ? '—' : `Altezza ${it(r.h)} mm · ±${it(r.sig)}` +
      (T.pend.ambiguous ? ` · ⚠ bordo: tocca il punto giusto nella foto 2 (${T.pend.cands.length} candidati)` : T.pend.score != null ? ` · corrisp. ${Math.round(T.pend.score * 100)}%` : ' · manuale');
    $('#pendTxt').style.color = T.pend.score != null && T.pend.score < 0.6 ? 'var(--wa)' : '';
  }
}

function triPend() {
  if (!T.pend?.b) return null;
  const r = SG.triangulate(T.camA, T.pend.a, T.camB, T.pend.b);
  return r && { ...r, h: SG.heightOf(r.X, T.camA), sig: SG.depthSigma(r.X, T.camA, T.camB) };
}

function setPendA(p) {
  const seg = SG.epipolar(T.camA, p, T.camB);
  const m = SG.matchAlong(T.cams[0].G, p, T.cams[1].G, seg, T.Hab);
  T.pend = { a: p, seg, b: m.p, score: m.score, ambiguous: !!m.ambiguous, cands: m.cands || [] };
  V[1].focus(m.p, Math.max(V[1].v.s, 0.6));
  hint(); redraw();
}

function confirmPend() {
  const r = triPend(); if (!r) return;
  T.seq.P++;
  T.P.push({ name: 'P' + T.seq.P, a: T.pend.a, b: T.pend.b, X: r.X, h: r.h, sig: r.sig, gap: r.gap, score: T.pend.score });
  if (r.gap > 3 * r.sig + 1) toast('⚠ I due raggi non si incontrano bene: punto poco affidabile');
  else toast(`P${T.seq.P}: altezza ${it(r.h)} mm`);
  T.pend = null; renderList(); hint(); redraw();
}

function onTap(i, p) {
  if (!T.cams[0].img || !T.cams[1].img) return;
  const c = T.cams[i];
  if (T.tool === 'ref') {
    if (c.pts.length >= 4) { toast('Trascina un angolo per correggerlo, oppure ↶'); return; }
    c.pts.push(p);
    if (T.cams[0].pts.length === 4 && T.cams[1].pts.length === 4) solve();
    hint(); redraw(); return;
  }
  if (!ready()) return;
  if (T.tool === 'point') {
    if (i === 0) setPendA(p);
    else if (T.pend) {
      // vicino a un candidato proposto? aggancialo, altrimenti proietta sulla linea epipolare
      const near = (T.pend.cands || []).map(c => [c, Math.hypot(...[0, 1].map(k => V[1].toScr(c)[k] - V[1].toScr(p)[k]))]).sort((a, b) => a[1] - b[1])[0];
      T.pend.b = near && near[1] < 28 ? near[0] : SG.closestOnSeg(p, T.pend.seg);
      T.pend.score = null; T.pend.ambiguous = false; T.pend.cands = []; hint(); redraw();
    }
    else toast('Tocca prima il punto nella foto 1');
    return;
  }
  if (T.tool === 'dist' && i === 0) {
    let best = null, bd = 30;
    T.P.forEach((P, k) => { const d = Math.hypot(...[0, 1].map(j => V[0].toScr(P.a)[j] - V[0].toScr(p)[j])); if (d < bd) { bd = d; best = k; } });
    if (best == null) { toast('Tocca un punto P già misurato'); return; }
    if (!T.lpend.includes(best)) T.lpend.push(best);
    if (T.lpend.length === 2) {
      T.seq.L++;
      const L = { name: 'L' + T.seq.L, i: T.P[T.lpend[0]], j: T.P[T.lpend[1]] };
      T.L.push(L); T.lpend = []; renderList();
      toast(`${L.name}: ${it(len3(L))} mm`);
    }
    hint(); redraw();
  }
}
const len3 = L => SG.norm3([0, 1, 2].map(k => L.i.X[k] - L.j.X[k]));

/* ---------- disegno ---------- */
function overlay(i) {
  return (c, Tr) => {
    const cam = T.cams[i];
    const R = i === 0 ? (T.calA?.order || cam.pts) : (T.pair?.order || cam.pts);
    if (R.length) { line(c, R.map(Tr), '#f472b6', 1.5, R.length === 4); R.forEach((p, k) => { dot(c, Tr(p), '#f472b6', 6); if (ready() && R.length === 4) tag(c, [Tr(p)[0], Tr(p)[1] - 16], 'ABCD'[k], '#f472b6'); }); }
    if (!ready()) return;
    for (const L of T.L) {
      const a = Tr(i ? L.i.b : L.i.a), b = Tr(i ? L.j.b : L.j.a);
      line(c, [a, b], '#c084fc', 2);
      if (!i) tag(c, [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], `${L.name} ${it(len3(L))} mm`, '#c084fc');
    }
    for (const P of T.P) {
      const q = Tr(i ? P.b : P.a);
      dot(c, q, T.lpend.some(k => T.P[k] === P) ? '#fff' : '#22d3ee', 5);
      if (!i) tag(c, [q[0], q[1] - 18], `${P.name} h ${it(P.h)}`, '#22d3ee');
    }
    if (T.pend) {
      if (i === 0) dot(c, Tr(T.pend.a), '#fbbf24', 6);
      else {
        line(c, T.pend.seg.map(Tr), '#fbbf24', 1.5, false, [8, 6]);
        for (const q of T.pend.cands || []) { const s = Tr(q); c.beginPath(); c.arc(s[0], s[1], 11, 0, 7); c.lineWidth = 2.5; c.strokeStyle = '#fb923c'; c.stroke(); }
        dot(c, Tr(T.pend.b), '#fbbf24', 6);
      }
    }
  };
}
function redraw() { V.forEach(v => v.draw()); }

/* ---------- elenco ed esportazione ---------- */
function renderList() {
  const ul = $('#slist'); ul.innerHTML = '';
  if (!T.P.length) { ul.innerHTML = '<li style="color:var(--mu)">Nessun punto 3D.</li>'; return; }
  const row = (name, val, del) => {
    const li = document.createElement('li');
    const n = document.createElement('span'); n.style.flex = '1'; n.textContent = name;
    const v = document.createElement('span'); v.className = 'val'; v.textContent = val;
    const d = document.createElement('button'); d.className = 'del'; d.textContent = '🗑'; d.onclick = del;
    li.append(n, v, d); ul.append(li);
  };
  T.P.forEach(P => row(`${P.name} (${it(P.X[0], 0)}; ${it(P.X[1], 0)})`, `h ${it(P.h)} ±${it(P.sig)} mm`, () => {
    T.P = T.P.filter(x => x !== P); T.L = T.L.filter(L => L.i !== P && L.j !== P); renderList(); redraw();
  }));
  T.L.forEach(L => row(`${L.name} = ${L.i.name}↔${L.j.name}`, `${it(len3(L))} mm`, () => { T.L = T.L.filter(x => x !== L); renderList(); redraw(); }));
}

const out = () => {
  const Hh = T.calA.Hh;
  return {
    pts: T.P.map(P => ({ nome: P.name, x: +P.X[0].toFixed(2), y: +(Hh - P.X[1]).toFixed(2), altezza: +P.h.toFixed(2), incertezza: +P.sig.toFixed(2) })),
    dist: T.L.map(L => ({ nome: L.name, da: L.i.name, a: L.j.name, lunghezza: +len3(L).toFixed(2) })),
  };
};

/* ---------- avvio ---------- */
export function initStereo() {
  V[0] = new Viewer($('#cvA'), { onTap: p => onTap(0, p), hits: () => hitsOf(0), onMove: (k, p) => moveOf(0, k, p), onMoveEnd: k => endMove(k), overlay: overlay(0),
    loupeLabel: p => T.calA ? (q => `${it(q[0])} ; ${it(q[1])} mm sul foglio`)(G.applyH(T.calA.H, p)) : null });
  V[1] = new Viewer($('#cvB'), { onTap: p => onTap(1, p), hits: () => hitsOf(1), onMove: (k, p) => moveOf(1, k, p), onMoveEnd: k => endMove(k), overlay: overlay(1) });

  for (const i of [0, 1]) for (const id of [`#sCam${i}`, `#sGal${i}`]) $(id).onchange = e => { load(i, e.target.files[0]); e.target.value = ''; };
  $('#sRefKind').onchange = e => { T.kind = e.target.value; $('#sCustom').hidden = T.kind !== 'custom'; if (ready()) solve(); hint(); };
  $('#sRefW').onchange = $('#sRefH').onchange = () => ready() && solve();
  document.querySelectorAll('[data-stool]').forEach(b => b.onclick = () => setTool(b.dataset.stool));
  $('#pendOk').onclick = confirmPend;
  $('#pendNo').onclick = () => { T.pend = null; hint(); redraw(); };
  $('#sFit').onclick = () => V.forEach(v => v.fit());
  $('#sUndo').onclick = () => {
    if (T.pend) T.pend = null;
    else if (T.tool === 'dist' && T.lpend.length) T.lpend.pop();
    else if (T.tool === 'dist' && T.L.length) T.L.pop();
    else if (T.tool !== 'ref' && T.P.length) { const P = T.P.pop(); T.L = T.L.filter(L => L.i !== P && L.j !== P); }
    else { const c = T.cams[1].pts.length ? T.cams[1] : T.cams[0]; if (c.pts.length) { c.pts.pop(); T.calA = T.pair = T.camA = T.camB = null; T.tool = 'ref'; setTool('ref'); } }
    renderList(); hint(); redraw();
  };
  $('#sOpen').onclick = () => { renderList(); $('#ssheet').classList.add('open'); };
  $('#sClose').onclick = () => $('#ssheet').classList.remove('open');
  $('#sNew').onclick = () => {
    if (T.P.length && !confirm('Ricominciare con due foto nuove?')) return;
    T.cams = [{ pts: [] }, { pts: [] }]; reset(); V.forEach(v => v.setImage(null));
    document.querySelectorAll('.slot').forEach(s => { s.classList.remove('done'); s.querySelector('small').textContent = 'non caricata'; });
    $('#ssheet').classList.remove('open'); $('#sempty').hidden = false;
  };
  $('#sJson').onclick = () => {
    if (!ready() || !T.P.length) return toast('Nessun punto 3D');
    const [w, h] = refWH();
    saveFile(`scan3d-stereo-${stamp()}.json`, 'application/json', JSON.stringify({
      app: 'Scan3D Misure', modo: 'stereo', unita: 'mm', riferimento: { tipo: refName(), larghezza: w, altezza: h },
      sistema: 'x,y sul foglio (origine angolo A in basso a sinistra, Y verso l\'alto), altezza = distanza sopra il foglio',
      base_stereo_mm: +T.info.base.toFixed(1), focale: [T.info.fa.src, T.info.fb.src], ...out(),
    }, null, 2), $('#sShare').checked);
  };
  $('#sClaude').onclick = () => {
    if (!ready() || !T.P.length) return toast('Nessun punto 3D');
    const o = out(), Lns = [];
    Lns.push('Misure 3D prese con Scan3D in modalità stereo (due foto, foglio di riferimento). Unità mm.');
    Lns.push('x,y = posizione sul foglio (origine in basso a sinistra, Y verso l\'alto); altezza = quota sopra il piano d\'appoggio.');
    o.pts.forEach(p => Lns.push(`- ${p.nome}: x ${nr(p.x, 1)}, y ${nr(p.y, 1)}, altezza ${nr(p.altezza, 1)} mm (±${nr(p.incertezza, 1)})`));
    o.dist.forEach(d => Lns.push(`- ${d.nome}: distanza ${d.da}–${d.a} = ${nr(d.lunghezza, 1)} mm`));
    Lns.push('Usa queste quote (insieme al contorno, se te lo mando) per progettare il pezzo con cad_build.');
    copyText(Lns.join('\n'), $('#sShare').checked);
  };
  hint(); renderList();
}

function hitsOf(i) {
  const h = [];
  if (T.tool === 'ref' || !ready()) T.cams[i].pts.forEach((p, k) => h.push({ p, key: ['ref', k] }));
  if (T.pend) h.push({ p: i ? T.pend.b : T.pend.a, key: ['pend'] });
  return h;
}
function moveOf(i, key, p) {
  if (key[0] === 'ref') { T.cams[i].pts[key[1]] = p; return; }
  if (key[0] === 'pend') {
    if (i === 1) { T.pend.b = SG.closestOnSeg(p, T.pend.seg); T.pend.score = null; T.pend.ambiguous = false; }
    else { T.pend.a = p; T.pend.seg = SG.epipolar(T.camA, p, T.camB); T.pend.b = SG.closestOnSeg(T.pend.b, T.pend.seg); }
    hint(); V[1 - i].draw();
  }
}
function endMove(key) {
  if (key[0] === 'ref' && T.cams[0].pts.length === 4 && T.cams[1].pts.length === 4) { T.P = []; T.L = []; solve(); renderList(); }
  if (key[0] === 'pend' && T.pend && T.pend.score !== null) setPendA(T.pend.a); // ricalcola la corrispondenza automatica
  hint(); redraw();
}

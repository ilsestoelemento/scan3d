// Stereo a due viste con il foglio di riferimento come calibrazione.
// Mondo: piano del foglio Z=0, X/Y in mm come in geom.calibrate (Y verso il basso nell'immagine A).
import { homography, inv3, applyH, orderQuad } from './geom.js';

const mul = (A, B) => { const R = new Array(9); for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) R[i * 3 + j] = A[i * 3] * B[j] + A[i * 3 + 1] * B[3 + j] + A[i * 3 + 2] * B[6 + j]; return R; };
const tr = A => [A[0], A[3], A[6], A[1], A[4], A[7], A[2], A[5], A[8]];
const mv = (A, v) => [A[0] * v[0] + A[1] * v[1] + A[2] * v[2], A[3] * v[0] + A[4] * v[1] + A[5] * v[2], A[6] * v[0] + A[7] * v[1] + A[8] * v[2]];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const sc = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
const dot3 = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const norm3 = a => Math.hypot(a[0], a[1], a[2]);

/** Lunghezza focale equivalente 35 mm dagli EXIF di un JPEG (o null). */
export function exifFocal35(buf) {
  const v = new DataView(buf);
  if (v.byteLength < 4 || v.getUint16(0) !== 0xFFD8) return null;
  let o = 2;
  while (o + 4 < v.byteLength) {
    const mk = v.getUint16(o), len = v.getUint16(o + 2);
    if (mk === 0xFFE1 && v.getUint32(o + 4) === 0x45786966) {
      const t = o + 10, le = v.getUint16(t) === 0x4949;
      const u16 = p => v.getUint16(t + p, le), u32 = p => v.getUint32(t + p, le);
      const ifd = (p, want) => {
        const n = u16(p);
        for (let i = 0; i < n; i++) {
          const e = p + 2 + i * 12, tag = u16(e);
          if (tag === want) return { type: u16(e + 2), off: e + 8 };
        }
        return null;
      };
      const ex = ifd(u32(4), 0x8769);
      if (!ex) return null;
      const exOff = u32(ex.off);
      const f35 = ifd(exOff, 0xA405);
      if (f35) { const val = f35.type === 3 ? u16(f35.off) : u32(f35.off); if (val > 0) return val; }
      return null;
    }
    if ((mk & 0xFF00) !== 0xFF00 || mk === 0xFFDA) break;
    o += 2 + len;
  }
  return null;
}

/** Focale in pixel da equivalente 35 mm (definita sulla diagonale 43,27 mm). */
export const focalPx = (f35, w, h) => f35 * Math.hypot(w, h) / 43.267;

/** Stima della focale dall'omografia piano->immagine (punto principale al centro). */
export function focalFromH(Hm2p, w, h) {
  const T = [1, 0, -w / 2, 0, 1, -h / 2, 0, 0, 1];
  const H = mul(T, Hm2p);
  const h1 = [H[0], H[3], H[6]], h2 = [H[1], H[4], H[7]];
  const eq = [
    [h1[0] * h2[0] + h1[1] * h2[1], h1[2] * h2[2]],
    [h1[0] ** 2 + h1[1] ** 2 - h2[0] ** 2 - h2[1] ** 2, h1[2] ** 2 - h2[2] ** 2],
  ];
  let num = 0, den = 0;
  for (const [a, b] of eq) { num += a * b; den += a * a; }
  const x = -num / den; // 1/f^2
  return x > 0 ? 1 / Math.sqrt(x) : null;
}

export const Kmat = (f, w, h) => [f, 0, w / 2, 0, f, h / 2, 0, 0, 1];

/** Posa della fotocamera dal piano: X_cam = R X_mondo + t. */
export function poseFromH(Hm2p, K) {
  const M = mul(inv3(K), Hm2p);
  const m1 = [M[0], M[3], M[6]], m2 = [M[1], M[4], M[7]], m3 = [M[2], M[5], M[8]];
  let l = 2 / (norm3(m1) + norm3(m2));
  if (m3[2] * l < 0) l = -l;
  const r1 = sc(m1, l), r2 = sc(m2, l), r3 = cross(r1, r2), t = sc(m3, l);
  let R = [r1[0], r2[0], r3[0], r1[1], r2[1], r3[1], r1[2], r2[2], r3[2]];
  for (let i = 0; i < 20; i++) { const Rit = tr(inv3(R)); R = R.map((x, k) => (x + Rit[k]) / 2); }
  const C = sc(mv(tr(R), t), -1);
  return { R, t, C, K, Ki: inv3(K) };
}

export function ray(cam, [u, v]) {
  const d = mv(tr(cam.R), mv(cam.Ki, [u, v, 1]));
  return { o: cam.C, d: sc(d, 1 / norm3(d)) };
}

export function project(cam, X) {
  const p = mv(cam.K, add(mv(cam.R, X), cam.t));
  return [p[0] / p[2], p[1] / p[2]];
}

/** Triangolazione col punto medio: restituisce X e distanza fra i raggi (mm). */
export function triangulate(camA, pa, camB, pb) {
  const A = ray(camA, pa), B = ray(camB, pb);
  const w0 = sub(A.o, B.o);
  const a = dot3(A.d, A.d), b = dot3(A.d, B.d), c = dot3(B.d, B.d), d = dot3(A.d, w0), e = dot3(B.d, w0);
  const den = a * c - b * b;
  if (Math.abs(den) < 1e-12) return null;
  const s = (b * e - c * d) / den, t = (a * e - b * d) / den;
  const P1 = add(A.o, sc(A.d, s)), P2 = add(B.o, sc(B.d, t));
  return { X: sc(add(P1, P2), 0.5), gap: norm3(sub(P1, P2)) };
}

/** Altezza sopra il foglio (positiva verso la fotocamera). */
export const heightOf = (X, camA) => (camA.C[2] < 0 ? -X[2] : X[2]);

/** Segmento epipolare in B per un punto di A: da poco sotto il piano fino a meta' strada verso la fotocamera. */
export function epipolar(camA, pa, camB) {
  const r = ray(camA, pa);
  const s0 = -r.o[2] / r.d[2];
  return [project(camB, add(r.o, sc(r.d, s0 * 1.03))), project(camB, add(r.o, sc(r.d, s0 * 0.5)))];
}

export function closestOnSeg(p, [a, b]) {
  const dx = b[0] - a[0], dy = b[1] - a[1], l2 = dx * dx + dy * dy || 1;
  const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2));
  return [a[0] + t * dx, a[1] + t * dy];
}

/** Incertezza stimata della profondità (mm) per 1 px di errore. */
export function depthSigma(X, camA, camB) {
  const z = norm3(sub(X, camA.C)), b = norm3(sub(camA.C, camB.C));
  return z * z / (camA.K[0] * b);
}

/* ---------- immagini in scala di grigi e correlazione ---------- */

/** {g: Float32Array, w, h, k} con k = scala lavoro/originale. */
export function grayOf(img, maxDim = 1600) {
  const k = Math.min(1, maxDim / Math.max(img.width, img.height));
  const w = Math.round(img.width * k), h = Math.round(img.height * k);
  const c = (typeof OffscreenCanvas !== 'undefined') ? new OffscreenCanvas(w, h) : Object.assign(document.createElement('canvas'), { width: w, height: h });
  const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(img, 0, 0, w, h);
  const d = x.getImageData(0, 0, w, h).data, g = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) g[i] = 0.299 * d[i * 4] + 0.587 * d[i * 4 + 1] + 0.114 * d[i * 4 + 2];
  return { g, w, h, k };
}

function sample(G, x, y) {
  const x0 = Math.floor(x), y0 = Math.floor(y);
  if (x0 < 0 || y0 < 0 || x0 >= G.w - 1 || y0 >= G.h - 1) return NaN;
  const fx = x - x0, fy = y - y0, i = y0 * G.w + x0;
  return G.g[i] * (1 - fx) * (1 - fy) + G.g[i + 1] * fx * (1 - fy) + G.g[i + G.w] * (1 - fx) * fy + G.g[i + G.w + 1] * fx * fy;
}

function pearson(a, b) {
  let n = 0, sa = 0, sb = 0, saa = 0, sbb = 0, sab = 0;
  for (let i = 0; i < a.length; i++) {
    const x = a[i], y = b[i]; if (Number.isNaN(x) || Number.isNaN(y)) continue;
    n++; sa += x; sb += y; saa += x * x; sbb += y * y; sab += x * y;
  }
  if (n < a.length * 0.6) return -1;
  const va = saa - sa * sa / n, vb = sbb - sb * sb / n;
  return va > 1e-6 && vb > 1e-6 ? (sab - sa * sb / n) / Math.sqrt(va * vb) : -1;
}

/**
 * Corrispondenza automatica lungo il segmento epipolare (coordinate originali).
 * La finestra di A viene deformata con l'omografia del piano locale (A->B) per tenere conto del cambio di vista.
 */
export function matchAlong(GA, pa, GB, seg, Hab) {
  // finestra centrata + 4 finestre spostate (il punto sta in un loro angolo): vicino a uno spigolo
  // le finestre che cadono su superfici diverse trovano profondita' diverse -> punto ambiguo.
  const main = matchAlongR(GA, pa, GB, seg, Hab, 10, 0, 0);
  const cands = [main];
  for (const [ox, oy] of [[-7, -7], [7, -7], [-7, 7], [7, 7]]) cands.push(matchAlongR(GA, pa, GB, seg, Hab, 6, ox, oy));
  const good = cands.filter(c => c.score > 0.5);
  const distinct = [];
  for (const c of good.sort((a, b) => b.score - a.score))
    if (!distinct.some(d => Math.hypot(d.p[0] - c.p[0], d.p[1] - c.p[1]) * GB.k < 2.5)) distinct.push(c);
  if (distinct.length > 1) return { p: main.p, score: Math.min(main.score, 0.45), ambiguous: true, cands: distinct.map(c => c.p) };
  return main;
}

function matchAlongR(GA, pa, GB, seg, Hab, r, ox = 0, oy = 0) {
  const kA = GA.k, kB = GB.k;
  // offset della finestra in A (pixel originali, passo = 1 px di lavoro)
  const st = 1 / kA, offs = [];
  for (let dy = oy - r; dy <= oy + r; dy++) for (let dx = ox - r; dx <= ox + r; dx++) offs.push([dx * st, dy * st]);
  const tpl = offs.map(([dx, dy]) => sample(GA, (pa[0] + dx) * kA, (pa[1] + dy) * kA));
  // direzioni locali in B delle offset di A, tramite l'omografia del piano (approssimazione affine)
  const c0 = applyH(Hab, pa), cx = applyH(Hab, [pa[0] + 1, pa[1]]), cy = applyH(Hab, [pa[0], pa[1] + 1]);
  const J = [cx[0] - c0[0], cy[0] - c0[0], cx[1] - c0[1], cy[1] - c0[1]];
  const len = Math.hypot(seg[1][0] - seg[0][0], seg[1][1] - seg[0][1]) * kB;
  const n = Math.max(2, Math.ceil(len)), sc = [];
  let best = -2, bi = 0;
  for (let i = 0; i <= n; i++) {
    const t = i / n, q = [seg[0][0] + t * (seg[1][0] - seg[0][0]), seg[0][1] + t * (seg[1][1] - seg[0][1])];
    const win = offs.map(([dx, dy]) => sample(GB, (q[0] + J[0] * dx + J[1] * dy) * kB, (q[1] + J[2] * dx + J[3] * dy) * kB));
    const s = pearson(tpl, win); sc.push(s);
    if (s > best) { best = s; bi = i; }
  }
  let ti = bi;
  if (bi > 0 && bi < n) { const a = sc[bi - 1], b = sc[bi], c = sc[bi + 1], d = a - 2 * b + c; if (d < 0) ti = bi + 0.5 * (a - c) / d; }
  const t = ti / n;
  return { p: [seg[0][0] + t * (seg[1][0] - seg[0][0]), seg[0][1] + t * (seg[1][1] - seg[0][1])], score: best };
}

/**
 * Calibra la coppia: ordina gli angoli di B nello stesso modo di A provando le 4 rotazioni
 * e scegliendo quella in cui le due foto, riportate sul foglio, si somigliano di piu'.
 */
export function pairCalibration(calA, ptsB, GA, GB) {
  const oB = orderQuad(ptsB), rect = [[0, 0], [calA.W, 0], [calA.W, calA.Hh], [0, calA.Hh]];
  const grid = [];
  for (let i = 0; i <= 40; i++) for (let j = 0; j <= 40; j++) grid.push([(-0.15 + 1.3 * i / 40) * calA.W, (-0.15 + 1.3 * j / 40) * calA.Hh]);
  const va = grid.map(p => { const q = applyH(calA.Hi, p); return sample(GA, q[0] * GA.k, q[1] * GA.k); });
  let best = null;
  for (let k = 0; k < 4; k++) {
    const src = [0, 1, 2, 3].map(i => oB[(i + k) % 4]);
    const H = homography(src, rect); if (!H) continue;
    const Hi = inv3(H);
    const vb = grid.map(p => { const q = applyH(Hi, p); return sample(GB, q[0] * GB.k, q[1] * GB.k); });
    const s = pearson(va, vb);
    if (!best || s > best.score) best = { H, Hi, order: src, score: s, k };
  }
  return best;
}

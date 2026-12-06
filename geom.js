// Geometria pura: omografia, cerchi, poligoni, STL. Nessuna dipendenza dal DOM.

export const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);

function solve(A, b) {
  const n = b.length;
  for (let i = 0; i < n; i++) {
    let m = i;
    for (let r = i + 1; r < n; r++) if (Math.abs(A[r][i]) > Math.abs(A[m][i])) m = r;
    [A[i], A[m]] = [A[m], A[i]]; [b[i], b[m]] = [b[m], b[i]];
    const d = A[i][i];
    if (Math.abs(d) < 1e-12) return null;
    for (let r = i + 1; r < n; r++) {
      const f = A[r][i] / d;
      for (let c = i; c < n; c++) A[r][c] -= f * A[i][c];
      b[r] -= f * b[i];
    }
  }
  const x = new Array(n);
  for (let i = n - 1; i >= 0; i--) {
    let s = b[i];
    for (let c = i + 1; c < n; c++) s -= A[i][c] * x[c];
    x[i] = s / A[i][i];
  }
  return x;
}

/** Omografia 3x3 (array di 9) che porta i 4 punti src nei 4 punti dst. */
export function homography(src, dst) {
  const A = [], b = [];
  for (let i = 0; i < 4; i++) {
    const [x, y] = src[i], [u, v] = dst[i];
    A.push([x, y, 1, 0, 0, 0, -u * x, -u * y]); b.push(u);
    A.push([0, 0, 0, x, y, 1, -v * x, -v * y]); b.push(v);
  }
  const h = solve(A, b);
  return h ? [...h, 1] : null;
}

export function applyH(H, [x, y]) {
  const w = H[6] * x + H[7] * y + H[8];
  return [(H[0] * x + H[1] * y + H[2]) / w, (H[3] * x + H[4] * y + H[5]) / w];
}

export function inv3(m) {
  const [a, b, c, d, e, f, g, h, i] = m;
  const A = e * i - f * h, B = -(d * i - f * g), C = d * h - e * g;
  const det = a * A + b * B + c * C;
  return [A / det, -(b * i - c * h) / det, (b * f - c * e) / det,
          B / det, (a * i - c * g) / det, -(a * f - c * d) / det,
          C / det, -(a * h - b * g) / det, (a * e - b * d) / det];
}

/** Ordina 4 punti (pixel immagine, y verso il basso) come AS, AD, BD, BS. */
export function orderQuad(P) {
  const cx = P.reduce((s, p) => s + p[0], 0) / 4, cy = P.reduce((s, p) => s + p[1], 0) / 4;
  const q = [...P].sort((a, b) => Math.atan2(a[1] - cy, a[0] - cx) - Math.atan2(b[1] - cy, b[0] - cx));
  let k = 0;
  for (let i = 1; i < 4; i++) if (q[i][0] + q[i][1] < q[k][0] + q[k][1]) k = i;
  return [...q.slice(k), ...q.slice(0, k)];
}

/** Calibrazione: 4 angoli cliccati + dimensioni reali (mm) -> {H (px->mm), Hi, order, W, Hh}. */
export function calibrate(pts, w, h) {
  const o = orderQuad(pts);
  const horiz = dist(o[0], o[1]) + dist(o[3], o[2]);
  const vert = dist(o[0], o[3]) + dist(o[1], o[2]);
  const L = Math.max(w, h), S = Math.min(w, h);
  const W = horiz >= vert ? L : S, Hh = horiz >= vert ? S : L;
  const H = homography(o, [[0, 0], [W, 0], [W, Hh], [0, Hh]]);
  if (!H) return null;
  return { H, Hi: inv3(H), order: o, W, Hh };
}

/** Cerchio per 3 punti. */
export function circle3(a, b, c) {
  const d = 2 * (a[0] * (b[1] - c[1]) + b[0] * (c[1] - a[1]) + c[0] * (a[1] - b[1]));
  if (Math.abs(d) < 1e-9) return null;
  const A = a[0] ** 2 + a[1] ** 2, B = b[0] ** 2 + b[1] ** 2, C = c[0] ** 2 + c[1] ** 2;
  const ux = (A * (b[1] - c[1]) + B * (c[1] - a[1]) + C * (a[1] - b[1])) / d;
  const uy = (A * (c[0] - b[0]) + B * (a[0] - c[0]) + C * (b[0] - a[0])) / d;
  return { c: [ux, uy], r: Math.hypot(a[0] - ux, a[1] - uy) };
}

/** Angolo in gradi nel vertice b. */
export function angle3(a, b, c) {
  const v1 = [a[0] - b[0], a[1] - b[1]], v2 = [c[0] - b[0], c[1] - b[1]];
  const cos = (v1[0] * v2[0] + v1[1] * v2[1]) / (Math.hypot(...v1) * Math.hypot(...v2));
  return Math.acos(Math.max(-1, Math.min(1, cos))) * 180 / Math.PI;
}

export function signedArea(P) {
  let s = 0;
  for (let i = 0; i < P.length; i++) { const a = P[i], b = P[(i + 1) % P.length]; s += a[0] * b[1] - b[0] * a[1]; }
  return s / 2;
}

export function perimeter(P) {
  let s = 0;
  for (let i = 0; i < P.length; i++) s += dist(P[i], P[(i + 1) % P.length]);
  return s;
}

export function bbox(P) {
  const xs = P.map(p => p[0]), ys = P.map(p => p[1]);
  return { minX: Math.min(...xs), maxX: Math.max(...xs), minY: Math.min(...ys), maxY: Math.max(...ys) };
}

function inTri(p, a, b, c) {
  const s = (p1, p2, p3) => (p1[0] - p3[0]) * (p2[1] - p3[1]) - (p2[0] - p3[0]) * (p1[1] - p3[1]);
  const d1 = s(p, a, b), d2 = s(p, b, c), d3 = s(p, c, a);
  return !((d1 < 0 || d2 < 0 || d3 < 0) && (d1 > 0 || d2 > 0 || d3 > 0));
}

/** Triangolazione ear-clipping di un poligono semplice CCW. */
export function earclip(P) {
  const idx = P.map((_, i) => i), out = [];
  let guard = 0;
  while (idx.length > 3 && guard++ < 100000) {
    let found = false;
    for (let i = 0; i < idx.length; i++) {
      const a = idx[(i + idx.length - 1) % idx.length], b = idx[i], c = idx[(i + 1) % idx.length];
      const cr = (P[b][0] - P[a][0]) * (P[c][1] - P[a][1]) - (P[b][1] - P[a][1]) * (P[c][0] - P[a][0]);
      if (cr <= 1e-12) continue;
      let inside = false;
      for (const j of idx) {
        if (j === a || j === b || j === c) continue;
        if (inTri(P[j], P[a], P[b], P[c])) { inside = true; break; }
      }
      if (inside) continue;
      out.push([a, b, c]); idx.splice(i, 1); found = true; break;
    }
    if (!found) break;
  }
  if (idx.length === 3) out.push(idx.slice());
  return out;
}

/** Calibrazione con righello/metro: 2 punti a distanza nota (foto perpendicolare alla superficie). */
export function calibrateRuler(a, b, L) {
  const d = dist(a, b); if (d < 1e-6) return null;
  // solo scala: gli assi restano quelli della foto, qualunque sia l'orientamento del righello
  const s = L / d;
  const H = [s, 0, -s * a[0], 0, s, -s * a[1], 0, 0, 1];
  return { H, Hi: inv3(H), shape: 'line', order: [a, b] };
}

/** Calibrazione con una moneta: 3 punti sul bordo, diametro noto (foto perpendicolare). */
export function calibrateCoin(p1, p2, p3, D) {
  const c = circle3(p1, p2, p3); if (!c || c.r < 1) return null;
  const s = D / (2 * c.r);
  const H = [s, 0, -s * c.c[0], 0, s, -s * c.c[1], 0, 0, 1];
  return { H, Hi: inv3(H), shape: 'circle', order: [p1, p2, p3], c: c.c, r: c.r };
}

/** Offset di un poligono semplice (d > 0 verso l'esterno), spigoli a punta con limite. */
export function offsetPoly(poly, d) {
  let P = poly.slice(); const ccw = signedArea(P) > 0; if (!ccw) P.reverse();
  const n = P.length, out = [];
  const nrm = (a, b) => { const dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy) || 1; return [dy / l, -dx / l]; };
  for (let i = 0; i < n; i++) {
    const a = P[(i + n - 1) % n], b = P[i], c = P[(i + 1) % n];
    const n1 = nrm(a, b), n2 = nrm(b, c);
    const k = Math.max(1 + n1[0] * n2[0] + n1[1] * n2[1], 0.3);
    out.push([b[0] + d * (n1[0] + n2[0]) / k, b[1] + d * (n1[1] + n2[1]) / k]);
  }
  return ccw ? out : out.reverse();
}

/** Facce (triangoli) del prisma ottenuto estrudendo il poligono fra z0 e z1. */
export function extrudeFacets(poly, z0, z1) {
  let P = poly.slice();
  if (signedArea(P) < 0) P.reverse();
  const n = P.length, F = [];
  for (const [a, b, c] of earclip(P)) {
    F.push([[...P[a], z1], [...P[b], z1], [...P[c], z1]]);
    F.push([[...P[a], z0], [...P[c], z0], [...P[b], z0]]);
  }
  for (let i = 0; i < n; i++) {
    const a = P[i], b = P[(i + 1) % n];
    F.push([[a[0], a[1], z0], [b[0], b[1], z0], [b[0], b[1], z1]]);
    F.push([[a[0], a[1], z0], [b[0], b[1], z1], [a[0], a[1], z1]]);
  }
  return F;
}

/** STL binario: estrusione del poligono (mm, y verso l'alto) per t mm. */
export function extrudeSTL(poly, t, name = 'scan3d') {
  return facetsToSTL(extrudeFacets(poly, 0, t), name);
}

/** Copertura per un foro: bordo esterno (contorno + bordo) e tappo che entra nel foro (contorno - gioco). */
export function plugSTL(hole, { gioco = 0.3, bordo = 3, spessore = 2, profondita = 8 }, name = 'copertura') {
  const flange = offsetPoly(hole, bordo), plug = offsetPoly(hole, -gioco);
  return facetsToSTL([...extrudeFacets(flange, 0, spessore), ...extrudeFacets(plug, spessore - 0.05, spessore + profondita)], name);
}

export function facetsToSTL(F, name = 'scan3d') {
  const buf = new ArrayBuffer(84 + 50 * F.length), dv = new DataView(buf);
  const head = new TextEncoder().encode(('STL ' + name).slice(0, 79));
  new Uint8Array(buf, 0, 80).set(head);
  dv.setUint32(80, F.length, true);
  let o = 84;
  for (const [p, q, r] of F) {
    const u = [q[0] - p[0], q[1] - p[1], q[2] - p[2]], v = [r[0] - p[0], r[1] - p[1], r[2] - p[2]];
    let nn = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    const l = Math.hypot(...nn) || 1; nn = nn.map(x => x / l);
    for (const x of [...nn, ...p, ...q, ...r]) { dv.setFloat32(o, x, true); o += 4; }
    dv.setUint16(o, 0, true); o += 2;
  }
  return buf;
}

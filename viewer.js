// Visualizzatore di foto riutilizzabile: pizzica/sposta, tocco, trascinamento punti, lente.
const D = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);

export class Viewer {
  /**
   * opts.onTap(imgPt)            tocco senza trascinare (anche sopra un punto)
   * opts.hits() -> [{p,key}]     punti trascinabili (coordinate immagine)
   * opts.onMove(key, imgPt)      un punto e' stato trascinato
   * opts.onMoveEnd(key)
   * opts.overlay(ctx, T, v, isLoupe)  disegno sopra la foto; T: img->schermo
   * opts.loupeLabel(imgPt) -> string|null
   */
  constructor(canvas, opts) {
    this.cv = canvas; this.ctx = canvas.getContext('2d'); this.o = opts;
    this.img = null; this.v = { s: 1, x: 0, y: 0 }; this.dpr = 1;
    this.ptrs = new Map(); this.drag = null; this.pinch = null;
    const c = canvas;
    c.addEventListener('pointerdown', e => this.down(e));
    c.addEventListener('pointermove', e => this.move(e));
    c.addEventListener('pointerup', e => this.up(e));
    c.addEventListener('pointercancel', e => this.up(e));
    c.addEventListener('wheel', e => {
      e.preventDefault();
      const q = this.pos(e), ip = this.toImg(q), s = this.clampS(this.v.s * Math.exp(-e.deltaY / 400));
      this.v = { s, x: q[0] - ip[0] * s, y: q[1] - ip[1] * s }; this.draw();
    }, { passive: false });
    new ResizeObserver(() => this.resize()).observe(c);
  }
  clampS(s) { return Math.min(Math.max(s, 0.02), 40); }
  pos(e) { const r = this.cv.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; }
  toScr(p, v = this.v) { return [p[0] * v.s + v.x, p[1] * v.s + v.y]; }
  toImg(q, v = this.v) { return [(q[0] - v.x) / v.s, (q[1] - v.y) / v.s]; }
  setImage(img) { this.img = img; this.fit(); }
  resize() {
    const r = this.cv.getBoundingClientRect();
    if (!r.width) return;
    const first = !this.cv.width || this.cv.width < 4;
    this.dpr = devicePixelRatio || 1;
    this.cv.width = Math.round(r.width * this.dpr); this.cv.height = Math.round(r.height * this.dpr);
    if (first || this.needFit) { this.needFit = false; this.fit(); } else this.draw();
  }
  fit() {
    if (!this.img) return this.draw();
    const r = this.cv.getBoundingClientRect();
    if (!r.width) { this.needFit = true; return; }
    const s = Math.min(r.width / this.img.width, r.height / this.img.height) * 0.97;
    this.v = { s, x: (r.width - this.img.width * s) / 2, y: (r.height - this.img.height * s) / 2 };
    this.draw();
  }
  /** Centra e ingrandisce su un punto immagine. */
  focus(p, s) {
    const r = this.cv.getBoundingClientRect();
    s = this.clampS(s || Math.max(this.v.s, 0.35));
    this.v = { s, x: r.width / 2 - p[0] * s, y: r.height / 2 - p[1] * s }; this.draw();
  }
  scene(c, v, loupe) {
    c.imageSmoothingEnabled = v.s < 1.5;
    c.drawImage(this.img, v.x, v.y, this.img.width * v.s, this.img.height * v.s);
    this.o.overlay?.(c, p => this.toScr(p, v), v, loupe);
  }
  draw() {
    const c = this.ctx;
    c.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    c.clearRect(0, 0, this.cv.width, this.cv.height);
    if (!this.img) return;
    this.scene(c, this.v, false);
    if (this.drag?.q) this.loupe(this.drag.q);
  }
  loupe(q) {
    const c = this.ctx, R = 64, r = this.cv.getBoundingClientRect();
    let cx = Math.min(Math.max(q[0], R + 6), r.width - R - 6), cy = q[1] - R - 50;
    if (cy < R + 6) cy = q[1] + R + 50;
    if (cy > r.height - R - 6) { cy = q[1]; cx = q[0] > r.width / 2 ? R + 8 : r.width - R - 8; }
    const ip = this.toImg(q), s = Math.min(this.v.s * 3, 14);
    const v = { s, x: cx - ip[0] * s, y: cy - ip[1] * s };
    c.save(); c.beginPath(); c.arc(cx, cy, R, 0, 7); c.fillStyle = '#000'; c.fill(); c.clip();
    this.scene(c, v, true);
    c.strokeStyle = '#ff3b3b'; c.lineWidth = 1; c.beginPath();
    c.moveTo(cx - R, cy); c.lineTo(cx - 5, cy); c.moveTo(cx + 5, cy); c.lineTo(cx + R, cy);
    c.moveTo(cx, cy - R); c.lineTo(cx, cy - 5); c.moveTo(cx, cy + 5); c.lineTo(cx, cy + R); c.stroke();
    c.restore();
    c.beginPath(); c.arc(cx, cy, R, 0, 7); c.lineWidth = 3; c.strokeStyle = '#fff'; c.stroke();
    const lab = this.o.loupeLabel?.(ip);
    if (lab) tag(c, [cx, cy + R + 14], lab, '#fff');
  }
  hit(q) {
    let best = null, bd = 18;
    for (const h of this.o.hits?.() || []) { const d = D(this.toScr(h.p), q); if (d < bd) { bd = d; best = h; } }
    return best;
  }
  down(e) {
    if (!this.img) return;
    try { this.cv.setPointerCapture(e.pointerId); } catch {}
    this.ptrs.set(e.pointerId, this.pos(e));
    if (this.ptrs.size === 2) {
      this.drag = null;
      const [a, b] = [...this.ptrs.values()];
      this.pinch = { d: D(a, b), m: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], v: { ...this.v } };
      return this.draw();
    }
    if (this.ptrs.size > 2) return;
    const q = this.pos(e), h = this.hit(q);
    this.drag = h ? { kind: 'maybe', h, q, q0: q } : { kind: 'add', q, q0: q };
    this.draw();
  }
  move(e) {
    if (!this.ptrs.has(e.pointerId)) return;
    this.ptrs.set(e.pointerId, this.pos(e));
    if (this.pinch && this.ptrs.size >= 2) {
      const [a, b] = [...this.ptrs.values()], p = this.pinch;
      const m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], s = this.clampS(p.v.s * D(a, b) / p.d), ip = this.toImg(p.m, p.v);
      this.v = { s, x: m[0] - ip[0] * s, y: m[1] - ip[1] * s };
      return this.draw();
    }
    const d = this.drag; if (!d) return;
    d.q = this.pos(e);
    if (d.kind === 'maybe' && D(d.q, d.q0) > 8) d.kind = 'move';
    if (d.kind === 'move') this.o.onMove?.(d.h.key, this.toImg(d.q));
    this.draw();
  }
  up(e) {
    if (!this.ptrs.has(e.pointerId)) return;
    this.ptrs.delete(e.pointerId);
    if (this.pinch) { if (this.ptrs.size < 2) this.pinch = null; this.drag = null; return this.draw(); }
    const d = this.drag; this.drag = null;
    if (d && e.type !== 'pointercancel') {
      if (d.kind === 'move') this.o.onMoveEnd?.(d.h.key);
      else this.o.onTap?.(this.toImg(d.q), d.h?.key);
    }
    this.draw();
  }
}

export function dot(c, q, col, r = 5) {
  c.beginPath(); c.arc(q[0], q[1], r, 0, 7); c.fillStyle = col; c.fill();
  c.lineWidth = 1.5; c.strokeStyle = '#000'; c.stroke();
}
export function tag(c, q, text, col) {
  c.font = '600 13px system-ui,sans-serif';
  const w = c.measureText(text).width + 12;
  c.fillStyle = '#000c'; c.beginPath(); c.roundRect(q[0] - w / 2, q[1] - 11, w, 22, 6); c.fill();
  c.fillStyle = col; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(text, q[0], q[1] + 0.5);
}
export function line(c, pts, col, w = 2, close = false, dash) {
  if (pts.length < 2) return;
  c.save(); if (dash) c.setLineDash(dash);
  c.beginPath(); pts.forEach((q, i) => i ? c.lineTo(...q) : c.moveTo(...q)); if (close) c.closePath();
  c.lineWidth = w + 2; c.strokeStyle = '#000a'; c.stroke();
  c.lineWidth = w; c.strokeStyle = col; c.stroke(); c.restore();
}

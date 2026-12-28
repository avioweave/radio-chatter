// Top-down scene for the demo: runway, pattern, airspace outlines, the drop target, other traffic and you.
// Drawn on a 2D canvas with NO text in it (labels live in the legend and info line outside the canvas).

import { projector } from '../src/geo.js';

export class Scene {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.view = null; // { center: {lat, lon}, nmPerPx }
  }

  resize() {
    const r = this.canvas.getBoundingClientRect();
    const dpr = Math.min(2, globalThis.devicePixelRatio || 1);
    const w = Math.max(1, Math.round(r.width * dpr)), h = Math.max(1, Math.round(r.height * dpr));
    if (this.canvas.width !== w || this.canvas.height !== h) { this.canvas.width = w; this.canvas.height = h; }
    return { w, h, dpr };
  }

  /** Fit the view around the points that matter, easing so it doesn't jump. */
  fit(points, w, h) {
    const proj = projector(points[0]);
    const xy = points.map((p) => proj.toXY(p));
    let minX = Math.min(...xy.map((p) => p.x)), maxX = Math.max(...xy.map((p) => p.x));
    let minY = Math.min(...xy.map((p) => p.y)), maxY = Math.max(...xy.map((p) => p.y));
    const pad = 1.5;
    minX -= pad; maxX += pad; minY -= pad; maxY += pad;
    const center = proj.toLL({ x: (minX + maxX) / 2, y: (minY + maxY) / 2 });
    const nmPerPx = Math.max((maxX - minX) / w, (maxY - minY) / h, 6 / Math.min(w, h));
    if (!this.view) this.view = { center, nmPerPx };
    const k = 0.08;
    this.view.center = { lat: this.view.center.lat + (center.lat - this.view.center.lat) * k, lon: this.view.center.lon + (center.lon - this.view.center.lon) * k };
    this.view.nmPerPx += (nmPerPx - this.view.nmPerPx) * k;
  }

  draw({ loc, player, traffic, talking, event, playerTalking }) {
    const { w, h, dpr } = this.resize();
    const ctx = this.ctx;
    const pts = [loc.airport.position, ...(player ? [player.position] : []), ...traffic.filter((t) => t.nm < 14).map((t) => t.position)];
    this.fit(pts, w, h);
    const proj = projector(this.view.center);
    const px = (p) => { const q = proj.toXY(p); return { x: w / 2 + q.x / this.view.nmPerPx, y: h / 2 - q.y / this.view.nmPerPx }; };
    const nm = (d) => d / this.view.nmPerPx;
    ctx.fillStyle = '#0b1016'; ctx.fillRect(0, 0, w, h);

    // Range rings every 5 nm around the field.
    const ap = px(loc.airport.position);
    ctx.strokeStyle = '#18222d'; ctx.lineWidth = 1 * dpr;
    for (let r = 5; r <= 30; r += 5) { ctx.beginPath(); ctx.arc(ap.x, ap.y, nm(r), 0, Math.PI * 2); ctx.stroke(); }

    // Airspace.
    for (const a of loc.airspace) {
      const color = a.kind === 'park' ? '#3fb950' : (a.kind.startsWith('class') || a.kind === 'mode-c' || a.kind === 'sfra') ? '#79a8ff' : '#ff6b6b';
      ctx.strokeStyle = color; ctx.fillStyle = color + '14'; ctx.lineWidth = 2 * dpr;
      ctx.setLineDash(a.kind === 'mode-c' ? [6 * dpr, 6 * dpr] : []);
      ctx.beginPath();
      if (a.shape.type === 'circle') { const c = px(a.shape.center); ctx.arc(c.x, c.y, nm(a.shape.radiusNm), 0, Math.PI * 2); }
      else a.shape.points.forEach((p, i) => { const q = px(p); i ? ctx.lineTo(q.x, q.y) : ctx.moveTo(q.x, q.y); });
      ctx.closePath(); ctx.fill(); ctx.stroke();
    }
    ctx.setLineDash([]);

    // Runways and the traffic pattern for each runway end in use.
    for (const r of loc.airport.runways) {
      const [a, b] = r.ends.map((e) => e.threshold || loc.airport.position);
      const pa = px(a), pb = px(b);
      ctx.strokeStyle = '#c9d1d9'; ctx.lineWidth = Math.max(3 * dpr, nm(0.03)); ctx.lineCap = 'butt';
      ctx.beginPath(); ctx.moveTo(pa.x, pa.y); ctx.lineTo(pb.x, pb.y); ctx.stroke();
    }
    if (this.patternPath) {
      ctx.strokeStyle = '#30363d'; ctx.lineWidth = 1.5 * dpr; ctx.setLineDash([4 * dpr, 5 * dpr]);
      ctx.beginPath(); this.patternPath.forEach((p, i) => { const q = px(p); i ? ctx.lineTo(q.x, q.y) : ctx.moveTo(q.x, q.y); }); ctx.closePath(); ctx.stroke();
      ctx.setLineDash([]);
    }

    // Landmarks as small diamonds.
    ctx.fillStyle = '#6e7681';
    for (const m of loc.landmarks) { const q = px(m.position); ctx.beginPath(); ctx.moveTo(q.x, q.y - 5 * dpr); ctx.lineTo(q.x + 5 * dpr, q.y); ctx.lineTo(q.x, q.y + 5 * dpr); ctx.lineTo(q.x - 5 * dpr, q.y); ctx.fill(); }

    // Event target rings.
    if (event) {
      const c = px(event.target);
      ctx.strokeStyle = '#f0883e'; ctx.lineWidth = 2 * dpr;
      for (const r of event.rings) { ctx.beginPath(); ctx.arc(c.x, c.y, Math.max(3 * dpr, nm(r.radiusFt / 6076)), 0, Math.PI * 2); ctx.stroke(); }
      for (const d of event.drops || []) { const q = px(d); ctx.fillStyle = '#f0883e'; ctx.beginPath(); ctx.arc(q.x, q.y, 3 * dpr, 0, Math.PI * 2); ctx.fill(); }
    }

    const plane = (p, color, heading, size, hot) => {
      const q = px(p);
      ctx.save(); ctx.translate(q.x, q.y); ctx.rotate(((heading || 0) * Math.PI) / 180);
      ctx.fillStyle = color;
      ctx.beginPath(); ctx.moveTo(0, -size); ctx.lineTo(size * 0.7, size * 0.8); ctx.lineTo(0, size * 0.4); ctx.lineTo(-size * 0.7, size * 0.8); ctx.closePath(); ctx.fill();
      if (hot) { ctx.strokeStyle = '#ff7b72'; ctx.lineWidth = 2 * dpr; ctx.beginPath(); ctx.arc(0, 0, size * 1.6, 0, Math.PI * 2); ctx.stroke(); }
      ctx.restore();
    };
    for (const t of traffic) plane(t.position, '#7ee787', t.heading, 7 * dpr, talking.has(t.id));
    if (player) plane(player.position, '#ffd24a', player.heading, 9 * dpr, playerTalking);
  }
}

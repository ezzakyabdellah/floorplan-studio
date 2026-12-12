/* Shared engine for the "Lab" HUD dashboards.
   Everything runs off one requestAnimationFrame clock, so ?speed= and pause apply to all of it.
   URL flags: ?speed=1.5 · ?seed=7 (deterministic run) · ?warm=30 (pre-run 30 s, for stills) · Space pause · R restart (page decides). */
window.HUD = (() => {
  const q = new URLSearchParams(location.search);
  const SPEED = +(q.get("speed") || 1);
  const AMB = "#ffc21a", RED = "#ff3b5c", GRN = "#36e27d", DIM = "#3a4552";

  /* ---------- seeded random ---------- */
  let s = (+(q.get("seed") || 20261212)) >>> 0 || 1;
  const rnd = () => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return (s >>> 0) / 4294967296; };
  const rr = (a, b) => a + rnd() * (b - a);
  const ri = (a, b) => Math.floor(rr(a, b + 1));
  const pick = (a) => a[Math.floor(rnd() * a.length)];
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const lerp = (a, b, t) => a + (b - a) * t;

  /* ---------- canvas sizing (crisp at any window size) ---------- */
  function fit(c) {
    const r = c.getBoundingClientRect(), d = devicePixelRatio || 1;
    const w = Math.max(1, Math.round(r.width * d)), h = Math.max(1, Math.round(r.height * d));
    if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
    const x = c.getContext("2d"); x.setTransform(d, 0, 0, d, 0, 0);
    return { x, w: r.width, h: r.height };
  }

  /* ---------- clock: frame callbacks + timers driven by simulated time ---------- */
  const frames = [], timers = [];
  let paused = false, T = 0, last = performance.now(), simClock = Date.now();
  const frame = (f) => frames.push(f);
  const every = (sec, f) => { const t = { sec, f, acc: 0 }; timers.push(t); return t; };
  const after = (sec, f) => { const t = { sec, f, acc: 0, once: true }; timers.push(t); return t; };
  let warm = +(q.get("warm") || 0), warming = false;
  function step(dt) {
    for (let i = timers.length - 1; i >= 0; i--) {
      const t = timers[i]; t.acc += dt;
      if (t.acc >= t.sec) { t.acc -= t.sec; t.f(); if (t.once) timers.splice(i, 1); }
    }
  }
  function raf(now) {
    if (warm > 0) { warming = true; for (let k = 0; k < warm * 20; k++) { step(0.05); T += 0.05; simClock += 50; } warm = 0; warming = false; }
    const dt = paused ? 0 : Math.min(0.05, (now - last) / 1000) * SPEED;
    last = now; T += dt; simClock += dt * 1000;
    step(dt);
    for (const f of frames) f(dt, T);
    requestAnimationFrame(raf);
  }
  requestAnimationFrame(raf);
  addEventListener("keydown", (e) => { if (e.key === " ") { e.preventDefault(); paused = !paused; } });
  const clock = () => new Date(simClock).toTimeString().slice(0, 8);
  const fmt = (n) => Math.round(n).toLocaleString("en-US");

  /* ---------- small charts ---------- */
  // Sparkline or bar strip for header KPIs and drawdown traces.
  function spark(c, data, o = {}) {
    const { x, w, h } = fit(c); x.clearRect(0, 0, w, h);
    if (!data.length) return;
    const lo = o.min ?? Math.min(...data), hi = o.max ?? Math.max(...data), sp = hi - lo || 1;
    const col = o.color || AMB;
    if (o.bars) {
      const bw = w / data.length;
      data.forEach((v, i) => {
        const bh = Math.max(1, ((v - lo) / sp) * h);
        x.fillStyle = typeof col === "function" ? col(v, i) : col;
        x.globalAlpha = 0.35 + 0.65 * (i / data.length);
        x.fillRect(i * bw + bw * 0.15, h - bh, bw * 0.7, bh);
      });
      x.globalAlpha = 1; return;
    }
    const px = (i) => (i / (data.length - 1 || 1)) * (w - 2) + 1, py = (v) => h - 2 - ((v - lo) / sp) * (h - 4);
    x.beginPath(); data.forEach((v, i) => (i ? x.lineTo(px(i), py(v)) : x.moveTo(px(i), py(v))));
    x.strokeStyle = col; x.lineWidth = o.lw || 1.2; x.stroke();
    if (o.fill) {
      x.lineTo(px(data.length - 1), h); x.lineTo(px(0), h); x.closePath();
      const g = x.createLinearGradient(0, 0, 0, h); g.addColorStop(0, col + "40"); g.addColorStop(1, col + "00"); x.fillStyle = g; x.fill();
    }
    if (o.ref !== undefined) { x.strokeStyle = RED; x.setLineDash([3, 3]); x.beginPath(); x.moveTo(0, py(o.ref)); x.lineTo(w, py(o.ref)); x.stroke(); x.setLineDash([]); }
    const lx = px(data.length - 1), ly = py(data[data.length - 1]);
    x.fillStyle = "#fff"; x.beginPath(); x.arc(lx, ly, 2, 0, 7); x.fill();
  }

  // Radar: axes labels, current values (0..1) eased toward targets each frame.
  function Radar(c, labels) {
    const n = labels.length, cur = labels.map(() => 0.5), tgt = labels.map(() => 0.5);
    return {
      set(v) { v.forEach((k, i) => (tgt[i] = k)); },
      draw(dt, t) {
        const { x, w, h } = fit(c); x.clearRect(0, 0, w, h);
        const cx = w / 2, cy = h / 2 + 2, R = Math.min(w, h) * 0.34;
        const pt = (i, r) => [cx + Math.cos(-Math.PI / 2 + (i * 2 * Math.PI) / n) * r, cy + Math.sin(-Math.PI / 2 + (i * 2 * Math.PI) / n) * r];
        for (let k = 1; k <= 4; k++) {
          x.beginPath(); for (let i = 0; i <= n; i++) { const p = pt(i % n, (R * k) / 4); i ? x.lineTo(...p) : x.moveTo(...p); }
          x.strokeStyle = k === 4 ? AMB : "rgba(255,194,26,.18)"; x.lineWidth = k === 4 ? 1.6 : 1; x.stroke();
        }
        x.font = `${Math.max(8, Math.min(12, w * 0.034))}px Consolas,monospace`; x.textAlign = "center"; x.textBaseline = "middle";
        labels.forEach((l, i) => { const p = pt(i, R * 1.27); x.fillStyle = "#8a95a2"; x.fillText(l, p[0], p[1]); x.strokeStyle = "rgba(255,194,26,.12)"; x.beginPath(); x.moveTo(cx, cy); x.lineTo(...pt(i, R)); x.stroke(); });
        x.beginPath();
        for (let i = 0; i <= n; i++) { cur[i % n] = lerp(cur[i % n], tgt[i % n], Math.min(1, dt * 3)); const p = pt(i % n, R * cur[i % n]); i ? x.lineTo(...p) : x.moveTo(...p); }
        x.fillStyle = "rgba(255,194,26,.22)"; x.fill(); x.strokeStyle = AMB; x.lineWidth = 1.4; x.stroke();
        // a slow spiral "fingerprint" in the middle
        x.beginPath(); for (let a = 0; a < 18; a += 0.2) { const r = a * R * 0.012; x.lineTo(cx + Math.cos(a + t * 0.6) * r, cy + Math.sin(a + t * 0.6) * r); }
        x.strokeStyle = "rgba(255,194,26,.35)"; x.lineWidth = 1; x.stroke();
      },
    };
  }

  /* ---------- streaming log ---------- */
  function Log(el, max = 34) {
    return {
      push({ id = "", tx = "", sb = "", st = "", cls = "", stc = "" }) {
        const d = document.createElement("div");
        d.className = "le " + cls;
        d.innerHTML = `<span class="ts"></span><span class="id"></span><span class="tx"></span><span class="st ${stc}"></span>${sb ? '<span></span><span></span><span class="sb"></span>' : ""}`;
        d.querySelector(".ts").textContent = clock(); d.querySelector(".id").textContent = id;
        d.querySelector(".tx").textContent = tx; d.querySelector(".st").textContent = st;
        if (sb) d.querySelector(".sb").textContent = "└ " + sb;
        el.appendChild(d);
        while (el.children.length > max) el.firstChild.remove();
      },
      clear() { el.innerHTML = ""; },
    };
  }

  /* ---------- the network sphere ---------- */
  // Candidates live as nodes on a slowly turning sphere; state 0 queued, 1 kept, 2 killed.
  function Sphere(canvas, o = {}) {
    const N = o.nodes || 440, nodes = [], edges = [], chords = [], packets = [], pulses = [], flags = [];
    const ga = Math.PI * (3 - Math.sqrt(5));
    for (let i = 0; i < N; i++) {
      const inner = i % 7 === 3, y = 1 - (i / (N - 1)) * 2, r = Math.sqrt(1 - y * y), th = ga * i;
      const k = inner ? rr(0.42, 0.82) : rr(0.97, 1.04);
      nodes.push({ x: Math.cos(th) * r * k, y: y * k, z: Math.sin(th) * r * k, st: 0, glow: 0, inner, sx: 0, sy: 0, d: 0 });
    }
    const seen = new Set();
    nodes.forEach((a, i) => {
      const near = nodes.map((b, j) => [j, (a.x - b.x) ** 2 + (a.y - b.y) ** 2 + (a.z - b.z) ** 2]).filter((p) => p[0] !== i).sort((p, q2) => p[1] - q2[1]).slice(0, a.inner ? 2 : 3);
      near.forEach(([j]) => { const key = i < j ? i + ":" + j : j + ":" + i; if (!seen.has(key)) { seen.add(key); edges.push([i, j]); } });
    });
    for (let k = 0; k < (o.chords || 70); k++) chords.push([ri(0, N - 1), ri(0, N - 1)]);
    // faceted core (icosahedron)
    const p = (1 + Math.sqrt(5)) / 2, ico = [[-1, p, 0], [1, p, 0], [-1, -p, 0], [1, -p, 0], [0, -1, p], [0, 1, p], [0, -1, -p], [0, 1, -p], [p, 0, -1], [p, 0, 1], [-p, 0, -1], [-p, 0, 1]].map((v) => v.map((c) => (c / 1.9) * 0.3));
    const icoE = []; ico.forEach((a, i) => ico.forEach((b, j) => { if (j > i && Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) < 0.33) icoE.push([i, j]); }));
    const badges = [], links = [];
    let cx = 0, cy = 0, R = 0, rot = 0, tilt = 0.36, spin = o.spin || 0.11;

    function proj(x, y, z) {
      const ca = Math.cos(rot), sa = Math.sin(rot), cb = Math.cos(tilt), sb = Math.sin(tilt);
      const x1 = x * ca + z * sa, z1 = -x * sa + z * ca, y1 = y * cb - z1 * sb, z2 = y * sb + z1 * cb;
      const k = 3.2 / (3.2 + z2);
      return [cx + x1 * R * k, cy + y1 * R * k, z2, k];
    }
    function ring(x, ax, r, col, a) {
      x.beginPath();
      for (let i = 0; i <= 96; i++) {
        const t = (i / 96) * Math.PI * 2, c = Math.cos(t) * r, s2 = Math.sin(t) * r;
        const v = ax === 0 ? [0, c, s2] : ax === 1 ? [c, 0, s2] : [c, s2, 0];
        const q2 = proj(...v); i ? x.lineTo(q2[0], q2[1]) : x.moveTo(q2[0], q2[1]);
      }
      x.strokeStyle = col; x.globalAlpha = a; x.lineWidth = 1; x.stroke(); x.globalAlpha = 1;
    }
    const api = {
      nodes, N,
      setState(i, st) { const n = nodes[i % N]; n.st = st; if (warming) return; n.glow = 1; pulses.push({ i: i % N, t: 0, st }); for (let k = 0; k < 2; k++) { const e = edges[ri(0, edges.length - 1)]; packets.push({ e, t: 0, sp: rr(0.5, 1.4), red: st === 2 }); } },
      reset() { nodes.forEach((n) => { n.st = 0; n.glow = 0; }); flags.length = 0; },
      badge(i, label, col) { badges.push({ i, label, col: col || AMB }); return badges.length - 1; },
      link(i, el, col) { links.push({ i, el, col: col || AMB }); },
      flag(i, text) { if (warming) return; flags.push({ i: i % N, text, t: 0 }); if (flags.length > 4) flags.shift(); },
      nearestFront() { let best = 0, bd = 9; nodes.forEach((n, i) => { if (n.d < bd && !n.inner) { bd = n.d; best = i; } }); return best; },
      randomFront() { for (let k = 0; k < 40; k++) { const i = ri(0, N - 1); if (nodes[i].d < -0.3 && !nodes[i].inner) return i; } return ri(0, N - 1); },
      draw(dt, t) {
        const { x, w, h } = fit(canvas); x.clearRect(0, 0, w, h);
        cx = w * (o.cx || 0.53); cy = h * (o.cy || 0.53); R = Math.min(w, h) * (o.r || 0.4);
        rot += dt * spin; tilt = 0.36 + Math.sin(t * 0.13) * 0.08;
        const cr = canvas.getBoundingClientRect();
        // backdrop glow + frame
        let g = x.createRadialGradient(cx, cy, 0, cx, cy, R * 1.25);
        g.addColorStop(0, "rgba(255,190,40,.30)"); g.addColorStop(0.35, "rgba(255,170,20,.12)"); g.addColorStop(1, "rgba(255,160,0,0)");
        x.fillStyle = g; x.fillRect(0, 0, w, h);
        x.strokeStyle = "rgba(255,194,26,.25)"; x.lineWidth = 1;
        const bx = w * 0.04, by = h * 0.06, bl = Math.min(w, h) * 0.04;
        [[bx, by, 1, 1], [w - bx, by, -1, 1], [bx, h - by, 1, -1], [w - bx, h - by, -1, -1]].forEach(([a, b, sx, sy]) => { x.beginPath(); x.moveTo(a, b + bl * sy); x.lineTo(a, b); x.lineTo(a + bl * sx, b); x.stroke(); });
        // outer compass ring with ticks
        x.save(); x.translate(cx, cy); x.rotate(-t * 0.05);
        x.strokeStyle = "rgba(255,194,26,.16)"; x.setLineDash([2, 6]); x.beginPath(); x.arc(0, 0, R * 1.22, 0, 7); x.stroke(); x.setLineDash([]);
        for (let i = 0; i < 72; i++) { const a = (i / 72) * Math.PI * 2, l = i % 6 ? 4 : 10; x.beginPath(); x.moveTo(Math.cos(a) * R * 1.22, Math.sin(a) * R * 1.22); x.lineTo(Math.cos(a) * (R * 1.22 + l), Math.sin(a) * (R * 1.22 + l)); x.stroke(); }
        x.restore();
        ring(x, 0, 1.1, AMB, 0.22); ring(x, 1, 1.13, AMB, 0.3); ring(x, 2, 1.07, RED, 0.18);
        // project nodes
        nodes.forEach((n) => { const q2 = proj(n.x, n.y, n.z); n.sx = q2[0]; n.sy = q2[1]; n.d = q2[2]; n.k = q2[3]; n.glow = Math.max(0, n.glow - dt * 0.6); });
        x.globalCompositeOperation = "lighter";
        // lattice
        x.lineWidth = 0.8;
        for (const [i, j] of chords) { const a = nodes[i], b = nodes[j]; x.strokeStyle = a.st === 2 && b.st === 2 ? "rgba(255,59,92,.16)" : "rgba(255,194,26,.07)"; x.beginPath(); x.moveTo(a.sx, a.sy); x.lineTo(b.sx, b.sy); x.stroke(); }
        for (const [i, j] of edges) {
          const a = nodes[i], b = nodes[j], depth = 1 - (a.d + b.d + 2.2) / 4.4, al = 0.08 + depth * 0.4;
          const red = a.st === 2 || b.st === 2;
          x.strokeStyle = red ? `rgba(255,59,92,${al * 0.9})` : `rgba(255,194,26,${al})`;
          x.beginPath(); x.moveTo(a.sx, a.sy); x.lineTo(b.sx, b.sy); x.stroke();
        }
        // core
        const ic = ico.map((v) => proj(...v));
        g = x.createRadialGradient(cx, cy, 0, cx, cy, R * 0.42);
        g.addColorStop(0, "rgba(255,250,220,.55)"); g.addColorStop(0.4, "rgba(255,200,60,.25)"); g.addColorStop(1, "rgba(255,180,0,0)");
        x.fillStyle = g; x.beginPath(); x.arc(cx, cy, R * 0.42, 0, 7); x.fill();
        x.strokeStyle = "rgba(255,236,170,.55)"; x.lineWidth = 1.1;
        for (const [i, j] of icoE) { x.beginPath(); x.moveTo(ic[i][0], ic[i][1]); x.lineTo(ic[j][0], ic[j][1]); x.stroke(); }
        // packets
        for (let k = packets.length - 1; k >= 0; k--) {
          const pk = packets[k]; pk.t += dt * pk.sp; if (pk.t >= 1) { if (rnd() < 0.7) { const nx = edges.filter((e) => e[0] === pk.e[1] || e[1] === pk.e[1]); if (nx.length) { pk.e = pick(nx); pk.t = 0; continue; } } packets.splice(k, 1); continue; }
          const a = nodes[pk.e[0]], b = nodes[pk.e[1]], px = lerp(a.sx, b.sx, pk.t), py = lerp(a.sy, b.sy, pk.t);
          x.fillStyle = pk.red ? "rgba(255,90,110,.95)" : "rgba(255,240,190,.95)"; x.beginPath(); x.arc(px, py, 1.6, 0, 7); x.fill();
        }
        while (packets.length < (o.packets || 60)) packets.push({ e: pick(edges), t: rnd(), sp: rr(0.3, 1.1), red: false });
        if (packets.length > 160) packets.splice(0, packets.length - 160);
        // nodes
        for (const n of nodes) {
          const front = 1 - (n.d + 1.1) / 2.2, sz = (n.inner ? 1.1 : 1.6) * n.k * (0.7 + front * 0.9) * (n.st === 1 ? 1.5 : 1);
          const col = n.st === 2 ? "255,59,92" : n.st === 1 ? "255,205,60" : "255,194,26";
          const al = n.st === 0 ? 0.25 + front * 0.35 : 0.5 + front * 0.5;
          if (n.st || n.glow > 0) { x.fillStyle = `rgba(${col},${0.07 * al + n.glow * 0.25})`; x.beginPath(); x.arc(n.sx, n.sy, sz * (2.2 + n.glow * 4), 0, 7); x.fill(); }
          x.fillStyle = `rgba(${col},${al})`; x.beginPath(); x.arc(n.sx, n.sy, sz, 0, 7); x.fill();
          if (n.st === 2 && front > 0.55) { x.strokeStyle = `rgba(255,59,92,${0.45 * front})`; x.lineWidth = 1; x.strokeRect(n.sx - sz * 2, n.sy - sz * 2, sz * 4, sz * 4); }
        }
        // pulses
        for (let k = pulses.length - 1; k >= 0; k--) {
          const pu = pulses[k]; pu.t += dt; if (pu.t > 0.9) { pulses.splice(k, 1); continue; }
          const n = nodes[pu.i]; x.strokeStyle = pu.st === 2 ? `rgba(255,59,92,${1 - pu.t / 0.9})` : `rgba(255,220,120,${1 - pu.t / 0.9})`;
          x.lineWidth = 1.4; x.beginPath(); x.arc(n.sx, n.sy, 3 + pu.t * 26, 0, 7); x.stroke();
        }
        x.globalCompositeOperation = "source-over";
        // leader lines from badge nodes to their callout cards
        for (const l of links) {
          const n = nodes[l.i], r = l.el.getBoundingClientRect();
          const ax = clamp(n.sx, r.left - cr.left + 10, r.right - cr.left - 10), above = r.bottom - cr.top < n.sy;
          const ay = above ? r.bottom - cr.top : r.top - cr.top;
          x.strokeStyle = l.col; x.globalAlpha = n.d < 0 ? 0.75 : 0.3; x.lineWidth = 1;
          x.beginPath(); x.moveTo(n.sx, n.sy); x.lineTo(ax, n.sy + (ay - n.sy) * 0.35); x.lineTo(ax, ay); x.stroke();
          x.fillStyle = l.col; x.fillRect(ax - 2.5, ay - 2.5, 5, 5); x.globalAlpha = 1;
        }
        // numbered badges
        const fs = Math.max(11, R * 0.075);
        for (const b of badges) {
          const n = nodes[b.i], a = n.d < 0 ? 1 : 0.35, br = fs * 1.15;
          x.globalAlpha = a;
          x.fillStyle = "rgba(255,194,26,.18)"; x.beginPath(); x.arc(n.sx, n.sy, br * 1.35, 0, 7); x.fill();
          x.fillStyle = b.col; x.beginPath(); x.arc(n.sx, n.sy, br, 0, 7); x.fill();
          x.strokeStyle = "#140e00"; x.lineWidth = 3; x.beginPath(); x.arc(n.sx, n.sy, br * 0.82, 0, 7); x.stroke();
          x.fillStyle = "#140e00"; x.font = `700 ${fs}px Bahnschrift,"Arial Narrow",sans-serif`; x.textAlign = "center"; x.textBaseline = "middle"; x.fillText(b.label, n.sx, n.sy + 1);
          x.globalAlpha = 1;
        }
        // red kill flags
        x.font = `${Math.max(9, R * 0.045)}px Consolas,monospace`; x.textBaseline = "middle"; x.textAlign = "left";
        for (let k = flags.length - 1; k >= 0; k--) {
          const f = flags[k]; f.t += dt; if (f.t > 3.2) { flags.splice(k, 1); continue; }
          const n = nodes[f.i], tw = x.measureText(f.text).width + 14, fx = n.sx + 24, fy = n.sy - 18, al = Math.min(1, f.t * 4, (3.2 - f.t) * 2);
          x.globalAlpha = al; x.strokeStyle = RED; x.beginPath(); x.moveTo(n.sx, n.sy); x.lineTo(fx, fy); x.stroke();
          x.fillStyle = "rgba(255,59,92,.88)"; x.fillRect(fx, fy - 9, tw, 18); x.fillStyle = "#fff"; x.fillText(f.text, fx + 7, fy + 1); x.globalAlpha = 1;
        }
      },
    };
    return api;
  }

  /* ---------- tiny DOM helpers ---------- */
  const $ = (sel) => document.querySelector(sel);
  const set = (sel, v) => { const e = $(sel); if (e && e.textContent !== String(v)) e.textContent = v; };
  function squares(el, n, on) { if (el.children.length !== n) el.innerHTML = "<i></i>".repeat(n); [...el.children].forEach((c, i) => c.classList.toggle("on", i < on)); }
  const LOGO = `<svg viewBox="0 0 40 40" fill="none" stroke="#ffc21a" stroke-width="2.6"><path d="M7 9h26v22H7z"/><path d="M20 9v10H7M20 25v6M26 19h7" stroke-width="2"/><circle cx="14" cy="25" r="2" fill="#ffc21a"/></svg>`;

  return { q, SPEED, AMB, RED, GRN, DIM, rnd, rr, ri, pick, clamp, lerp, fit, frame, every, after, clock, fmt, spark, Radar, Log, Sphere, $, set, squares, LOGO, get paused() { return paused; }, get warming() { return warming; } };
})();

/* Cinematic step engine for the "How it works" animations.
   Data attributes use 1-based step numbers:
     data-s="a"   visible from step a        data-e="b"  hidden from step b
     data-pos="step:x,y;..."  moves the element (latest key <= current step wins)
     data-cam="no"  never used to frame the camera
   Per page: window.STEPS = [[title, text, optionalMs], ...], optional window.REFS = {step: "source/file.ts"}.
   URL flags: ?once=1 play once then set window.__videoDone · ?speed=1.3 · ?cam=0 no zoom · ?ui=1 controls
              ?nointro=1 · ?delay=ms before starting (for screen recorders) */
(function () {
  const q = new URLSearchParams(location.search);
  const speed = +(q.get("speed") || 1), once = q.get("once") === "1", loop = !once && q.get("loop") !== "0", camOn = q.get("cam") !== "0";
  const steps = window.STEPS, N = steps.length, REFS = window.REFS || {};
  const h1 = document.querySelector("h1"), sub = document.querySelector("header p");
  const title = h1 ? h1.textContent : document.title;
  const subtitle = sub ? sub.textContent.replace(/\s*Space = play.*$/, "") : "";
  const svg = document.querySelector("svg");
  const ctl = document.querySelector(".ctl");
  const NS = "http://www.w3.org/2000/svg";

  /* ---------- build the 16:9 frame ---------- */
  const blueprint = `<svg class="bp" viewBox="0 0 1600 900" preserveAspectRatio="xMidYMid slice">
    <path pathLength="1" d="M300 170H1300V730H300Z"/><path pathLength="1" d="M760 170V470H300M760 470V730M1040 170V420H1300M1040 520V730M760 600H1040"/>
    <path pathLength="1" class="d2" d="M420 730A90 90 0 0 1 510 640M1040 420A100 100 0 0 1 1140 520M300 330V420"/>
    <line pathLength="1" class="d2" x1="300" y1="120" x2="1300" y2="120"/><line pathLength="1" class="d2" x1="1350" y1="170" x2="1350" y2="730"/></svg>`;
  const words = (t) => t.split(/\s+/).map((w, i) => `<span class="w" style="--i:${i}">${w}</span>`).join("");
  const vid = document.createElement("div");
  vid.id = "vid";
  vid.innerHTML = `<div id="bgfx"><div class="grid"></div><div class="blob b1"></div><div class="blob b2"></div></div>
    <div id="bar"></div>
    <div id="top"><h1></h1><div class="r"><span class="brand">FloorPlan Studio</span><span class="n" id="num"></span></div></div>
    <div id="svgwrap"></div>
    <div id="cap"><div class="num" id="capn"></div><div class="t"><div class="hd"><b id="capt"></b><span class="ref" id="capr"></span></div><span id="caps"></span></div></div>
    <div class="card on" id="intro">${blueprint}<div class="inner"><div class="brand">FloorPlan Studio · How it works</div><h2>${words(title)}</h2><p></p></div></div>
    <div class="card" id="outro">${blueprint}<div class="inner"><div class="brand">FloorPlan Studio</div><h2>${words("Local-first design, deterministic engineering")}</h2>
      <div class="chips"><span>2D drafting</span><span>3D view</span><span>On-device vision</span><span>AI copilot</span><span>Stairs &amp; production</span></div></div></div>`;
  vid.querySelector("#top h1").textContent = title;
  vid.querySelector("#intro p").textContent = subtitle;
  document.body.innerHTML = "";
  document.body.appendChild(vid);
  vid.querySelector("#svgwrap").appendChild(svg);
  if (ctl) vid.appendChild(ctl);
  if (q.get("ui") === "1") document.body.classList.add("ui");
  const $ = (id) => vid.querySelector("#" + id);
  const bar = $("bar"), num = $("num"), capn = $("capn"), capt = $("capt"), caps = $("caps"), capr = $("capr"), intro = $("intro"), outro = $("outro");

  /* glow filter shared by packets and highlights */
  let defs = svg.querySelector("defs");
  if (!defs) { defs = document.createElementNS(NS, "defs"); svg.prepend(defs); }
  defs.insertAdjacentHTML("beforeend", `<filter id="glow" x="-60%" y="-60%" width="220%" height="220%"><feGaussianBlur stdDeviation="3.2" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter>`);

  /* ---------- state helpers ---------- */
  const VB0 = svg.getAttribute("viewBox").split(/\s+/).map(Number);
  let cam = VB0.slice(), camAnim = null;
  const posKeys = (el) => el.dataset.pos.split(";").map((p) => { const [a, b] = p.split(":"); const [x, y] = b.split(","); return [+a, +x, +y]; });
  const posAt = (el, c) => { let p = null; for (const k of posKeys(el)) if (k[0] <= c) p = k; return p || posKeys(el)[0]; };
  const visibleAt = (el, c) => { const s = +el.dataset.s, e = el.dataset.e === undefined ? 1e9 : +el.dataset.e; return el.dataset.s === undefined || (c >= s && c < e); };
  const short = (t) => { const m = t.match(/^.*?[.!?](\s|$)/); const s = (m ? m[0] : t).trim(); return s.length > 200 ? s.slice(0, 197).replace(/\s+\S*$/, "") + "…" : s; };

  /* ---------- camera: frame what changed in this step ---------- */
  function toUser(x, y) { const p = svg.createSVGPoint(); p.x = x; p.y = y; return p.matrixTransform(svg.getScreenCTM().inverse()); }
  function focusFor(c) {
    const [X, Y, W, H] = VB0;
    if (!camOn || c === 1 || c === N) return VB0;
    let b = null;
    const add = (x0, y0, x1, y1) => { b = b ? [Math.min(b[0], x0), Math.min(b[1], y0), Math.max(b[2], x1), Math.max(b[3], y1)] : [x0, y0, x1, y1]; };
    svg.querySelectorAll("[data-s]").forEach((el) => {
      if (+el.dataset.s !== c || el.dataset.cam === "no" || el.dataset.pos) return;
      if (el.parentElement.closest("[data-s]") && +el.parentElement.closest("[data-s]").dataset.s === c) return;
      const r = el.getBoundingClientRect(); if (!r.width && !r.height) return;
      const a = toUser(r.left, r.top), z = toUser(r.right, r.bottom); add(a.x, a.y, z.x, z.y);
    });
    svg.querySelectorAll("[data-pos]").forEach((el) => {
      if (el.dataset.cam === "no" || !visibleAt(el, c)) return;
      const p = posAt(el, c), o = posAt(el, c - 1);
      if (p[1] === o[1] && p[2] === o[2] && +el.dataset.s !== c) return;
      const bb = el.getBBox(); add(bb.x + p[1] - 30, bb.y + p[2] - 30, bb.x + bb.width + p[1] + 30, bb.y + bb.height + p[2] + 30);
    });
    if (!b) return cam;
    const pad = 46; let w = b[2] - b[0] + pad * 2, h = b[3] - b[1] + pad * 2;
    const ar = W / H; w = Math.max(w, h * ar, W * 0.7); h = w / ar;
    if (w > W * 0.86) return VB0;
    let x = (b[0] + b[2]) / 2 - w / 2, y = (b[1] + b[3]) / 2 - h / 2;
    x = Math.max(X, Math.min(X + W - w, x)); y = Math.max(Y, Math.min(Y + H - h, y));
    return [x, y, w, h];
  }
  function moveCam(to, ms) {
    cancelAnimationFrame(camAnim);
    const from = cam.slice(), t0 = performance.now();
    const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
    const f = (now) => {
      const t = Math.min(1, (now - t0) / ms), k = ease(t);
      cam = from.map((v, i) => v + (to[i] - v) * k);
      svg.setAttribute("viewBox", cam.map((v) => v.toFixed(2)).join(" "));
      if (t < 1) camAnim = requestAnimationFrame(f);
    };
    camAnim = requestAnimationFrame(f);
  }

  /* ---------- typewriter caption ---------- */
  let typeTimer = null;
  function type(text) {
    clearInterval(typeTimer); caps.textContent = ""; caps.classList.remove("done");
    let i = 0; const perTick = Math.max(1, Math.round(2 * speed));
    typeTimer = setInterval(() => { i += perTick; caps.textContent = text.slice(0, i); if (i >= text.length) { clearInterval(typeTimer); caps.classList.add("done"); } }, 16);
  }

  /* ---------- go to a step ---------- */
  let cur = 0, timer = null, running = false;
  function go(i, instant) {
    const prev = cur + 1;
    cur = Math.max(0, Math.min(N - 1, i)); const c = cur + 1;
    svg.querySelectorAll("[data-s]").forEach((el) => el.classList.toggle("on", visibleAt(el, c)));
    svg.querySelectorAll("[data-pos]").forEach((el) => {
      const p = posAt(el, c); el.style.transform = `translate(${p[1]}px,${p[2]}px)`;
      const o = posAt(el, prev);
      if (!instant && visibleAt(el, c) && el.dataset.cam !== "no" && (o[1] !== p[1] || o[2] !== p[2]) && el.querySelector("circle")) {
        const col = getComputedStyle(el.querySelector("circle")).fill;
        setTimeout(() => {
          const r = document.createElementNS(NS, "circle"); const bb = el.getBBox();
          r.setAttribute("cx", bb.x + bb.width / 2 + p[1]); r.setAttribute("cy", bb.y + bb.height / 2 + p[2]); r.setAttribute("r", 10);
          r.setAttribute("class", "ripple"); r.style.stroke = col; svg.appendChild(r); setTimeout(() => r.remove(), 1000);
        }, 780);
      }
    });
    capn.textContent = String(c).padStart(2, "0");
    capt.textContent = steps[cur][0]; capt.style.animation = "none"; void capt.offsetWidth; capt.style.animation = "";
    capr.textContent = REFS[c] || ""; capr.style.animation = "none"; void capr.offsetWidth; capr.style.animation = "";
    type(short(steps[cur][1]));
    num.textContent = `${c} / ${N}`; bar.style.width = (c / N) * 100 + "%";
    const target = focusFor(c);
    if (instant) { cam = target.slice(); svg.setAttribute("viewBox", cam.join(" ")); } else moveCam(target, 1100 / speed);
  }
  const dur = (i) => { const s = steps[i]; if (s[2]) return s[2] / speed; const t = short(s[1]).length; return Math.max(2600, t * 8 + 1900) / speed; };
  const later = (f, ms) => { timer = setTimeout(f, ms); };
  function tick() {
    if (cur >= N - 1) {
      later(() => { outro.classList.add("on"); later(() => { if (loop) start(); else { running = false; window.__videoDone = true; console.log("ANIM_DONE"); } }, 3600 / speed); }, 2400 / speed);
      return;
    }
    later(() => { go(cur + 1); tick(); }, dur(cur));
  }
  function start() {
    clearTimeout(timer); window.__videoDone = false; running = true; outro.classList.remove("on");
    cur = 0; go(0, true);
    if (q.get("nointro") === "1") { intro.classList.remove("on"); go(0); tick(); return; }
    intro.classList.remove("on"); void intro.offsetWidth; intro.classList.add("on");
    later(() => { intro.classList.remove("on"); go(0); tick(); }, 3400 / speed);
  }
  function pause() { clearTimeout(timer); running = false; }
  const hideCards = () => { intro.classList.remove("on"); outro.classList.remove("on"); };
  const on = (id, f) => { const e = document.getElementById(id); if (e) e.onclick = f; };
  on("prev", () => { pause(); hideCards(); go(cur - 1); });
  on("next", () => { pause(); hideCards(); go(cur + 1); });
  on("play", () => { if (running) pause(); else { hideCards(); running = true; tick(); } });
  on("restart", start);
  addEventListener("keydown", (e) => {
    if (e.key === "ArrowRight") { pause(); hideCards(); go(cur + 1); }
    else if (e.key === "ArrowLeft") { pause(); hideCards(); go(cur - 1); }
    else if (e.key === " ") { e.preventDefault(); if (running) pause(); else { hideCards(); running = true; tick(); } }
    else if (e.key === "r") start();
    else if (e.key === "u") document.body.classList.toggle("ui");
  });
  svg.querySelectorAll("[data-pos]").forEach((el) => (el.style.transition = "none"));
  go(0, true);
  requestAnimationFrame(() => requestAnimationFrame(() => svg.querySelectorAll("[data-pos]").forEach((el) => (el.style.transition = ""))));
  window.__goStep = (i) => { pause(); hideCards(); go(i); };
  setTimeout(start, +(q.get("delay") || 300));
})();

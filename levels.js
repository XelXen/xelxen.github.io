// The nine levels. Each one says what it draws and which solid shape you fall into.
import { Console } from "./run/console.js?v=5";

const TAU = Math.PI * 2;
const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const mix = (a, b, t) => a + (b - a) * t;
const fmt = (n) => n.toLocaleString("en-US");
function rng(a) { return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

// ---------- the wordmark: X E L X E N is nothing but straight strokes ----------

const poly = (p, pts) => { pts.forEach(([x, y], i) => (i ? p.lineTo(x, y) : p.moveTo(x, y))); p.closePath(); };
const GLYPH = {
  X(p, x, y, w, h, t) {
    const a = t * 1.22, b = h / 2 - ((w - 2 * a) * h) / (2 * (w - a)), m = y + h / 2;
    poly(p, [[x, y], [x + a, y], [x + w / 2, m - b], [x + w - a, y], [x + w, y], [x + (w + a) / 2, m], [x + w, y + h], [x + w - a, y + h], [x + w / 2, m + b], [x + a, y + h], [x, y + h], [x + (w - a) / 2, m]]);
  },
  E(p, x, y, w, h, t, v) {
    const k = w * 0.9, m = y + h / 2;
    poly(p, [[x, y], [x + w, y], [x + w, y + v], [x + t, y + v], [x + t, m - v / 2], [x + k, m - v / 2], [x + k, m + v / 2], [x + t, m + v / 2], [x + t, y + h - v], [x + w, y + h - v], [x + w, y + h], [x, y + h]]);
  },
  L(p, x, y, w, h, t, v) { poly(p, [[x, y], [x + t, y], [x + t, y + h - v], [x + w, y + h - v], [x + w, y + h], [x, y + h]]); },
  N(p, x, y, w, h, t) {
    const a = t * 1.12, d = w - a, g = (t * h) / d;
    poly(p, [[x, y], [x + a, y], [x + w - t, y + h - g], [x + w - t, y], [x + w, y], [x + w, y + h], [x + w - a, y + h], [x + t, y + g], [x + t, y + h], [x, y + h]]);
  },
};
const WORD = ["X", "E", "L", "X", "E", "N"], WIDE = { X: 1.04, E: 0.86, L: 0.82, N: 1.02 };

function wordmark({ x, y, w, h }, stacked) {
  const rows = stacked ? [[0, 1, 2], [3, 4, 5]] : [[0, 1, 2, 3, 4, 5]];
  const gap = w * (stacked ? 0.035 : 0.016), rowH = (h - gap * (rows.length - 1)) / rows.length;
  const cells = [];
  rows.forEach((r, j) => {
    const sum = r.reduce((a, i) => a + WIDE[WORD[i]], 0), u = (w - gap * (r.length - 1)) / sum;
    const t = u * 0.33, v = Math.min(t * 0.86, rowH * 0.23);
    let cx = x;
    for (const i of r) {
      const cw = u * WIDE[WORD[i]], path = new Path2D(), cy = y + j * (rowH + gap);
      GLYPH[WORD[i]](path, cx, cy, cw, rowH, t, v);
      cells.push({ path, x: cx, y: cy, w: cw, h: rowH, t, v });
      cx += cw + gap;
    }
  });
  return cells;
}

// ---------- 0: name ----------

const top = {
  id: "top", ground: "#fff", nested: 1,
  setup(el, st, env) {
    st.r = 0; st.k = 0; st.x = 0; st.y = 0; st.seen = 0;
    addEventListener("pointermove", (e) => {
      if (e.pointerType === "touch") return;
      st.px = e.clientX; st.py = e.clientY; st.over = true; st.seen = performance.now();
      if (st.on) env.redraw();
    }, { passive: true });
    document.documentElement.addEventListener("pointerleave", () => { st.over = false; });
  },
  layout(l, env) {
    const m = l.rect(".mark");
    l.state.cells = wordmark(m, m.w / m.h < 1.35);
    l.state.box = m;
  },
  aperture(l, env) {
    const c = l.state.cells[2], h = Math.min(c.h * 0.7, (c.t * env.H) / env.W);
    return { x: c.x, w: c.t, y: c.y + c.h * 0.42 - h / 2, h };
  },
  enter(l) { l.state.on = true; }, leave(l) { l.state.on = false; },
  tick(l, dt, env) {
    const st = l.state, b = st.box;
    if (env.calm) return false;
    st.k += dt;
    const follow = st.over && performance.now() - st.seen < 2600;
    const tx = follow ? st.px : b.x + b.w * (0.5 + 0.46 * Math.sin(st.k * 0.31 + 0.6));
    const ty = follow ? st.py : b.y + b.h * (0.5 + 0.34 * Math.sin(st.k * 0.47));
    const f = 1 - Math.exp(-dt * (follow ? 16 : 1.6));
    st.x = mix(st.x, tx, f); st.y = mix(st.y, ty, f);
    st.r = mix(st.r, l.live ? 1 : 0, 1 - Math.exp(-dt * 5));
    return true;
  },
  draw(c, l, v) {
    const st = l.state;
    c.fillStyle = "#000";
    for (const g of st.cells) c.fill(g.path);
    // A loupe. Look closely at the ink and it is made of dots, which is where you are headed.
    if (st.r < 0.02 || v.s < 0.5) return;
    const R = Math.min(190, st.box.w * 0.3) * st.r, step = 11;
    c.fillStyle = "#fff";
    for (const g of st.cells) {
      if (st.x + R < g.x || st.x - R > g.x + g.w || st.y + R < g.y || st.y - R > g.y + g.h) continue;
      c.save(); c.clip(g.path); c.beginPath();
      for (let y = Math.ceil((st.y - R) / step) * step, j = Math.round(y / step); y < st.y + R; y += step, j++)
        for (let x = Math.ceil((st.x - R) / step) * step + (j & 1 ? step / 2 : 0); x < st.x + R; x += step) {
          const d = Math.hypot(x - st.x, y - st.y) / R;
          if (d < 1) { const r = 4.6 * (1 - d * d); c.moveTo(x + r, y); c.arc(x, y, r, 0, TAU); }
        }
      c.fill(); c.restore();
    }
  },
};

// ---------- 1: people ----------

const COUNT = 100000;
const people = {
  id: "people", ground: "#000",
  setup(el, st, env) {
    st.X = new Float32Array(COUNT); st.Y = new Float32Array(COUNT); st.R = new Float32Array(COUNT);
    st.off = document.createElement("canvas"); st.remain = 1; st.phase = null; st.win = -1;
    const btn = el.querySelector("#draw"), out = el.querySelector("#draw-out");
    st.out = out;
    btn.addEventListener("click", () => {
      const r = Math.random, pan = this.l?.pan ?? 0;
      let i, n = 0;
      do i = Math.floor(r() * COUNT);
      while (n++ < 500 && (st.X[i] < env.W * 0.12 || st.X[i] > env.W * 0.85 || st.Y[i] - pan < env.H * 0.15 || st.Y[i] - pan > env.H * 0.85));
      st.pick(i); st.drawn = true; st.phase = 0; st.remain = 1;
      if (env.calm) { st.phase = null; out.textContent = `No. ${fmt(i + 1)} wins`; }
      env.measure(); env.redraw();
    });
    st.lens = 0;
    el.addEventListener("pointermove", (e) => {
      if (e.pointerType === "touch" || env.calm) return;
      st.mx = e.clientX; st.my = e.clientY + (this.l?.pan ?? 0); st.aim = e.target.closest(".say") ? 0 : 1; env.redraw();
    });
    el.addEventListener("pointerleave", () => { st.aim = 0; env.redraw(); });
    st.pick = (i) => { if (st.win >= 0) st.R[st.win] = Math.random(); st.win = i; st.R[i] = 0; };
  },
  layout(l, env) {
    this.l = l;
    const st = l.state, W = env.W, Hh = l.h, r = rng(7);
    if (st.key === W + "x" + Hh) return;
    st.key = W + "x" + Hh;
    // Dots go everywhere except behind words.
    const s = l.rect("#people-say"), holes = [
      { x: 0, y: 0, w: W, h: 58 },
      { x: -9, y: s.y - 34, w: s.x + s.w + 37, h: Hh },
    ];
    if (W >= 992) holes.push({ x: W - 150, y: env.H / 2 - 150, w: 160, h: 300 });
    const free = (x, y) => !holes.some((o) => x > o.x && x < o.x + o.w && y > o.y && y < o.y + o.h);
    let sp = Math.sqrt((W * Hh) / COUNT / 0.866), pts;
    for (let k = 0; k < 12; k++) {
      pts = [];
      const row = sp * 0.866;
      for (let y = row / 2, j = 0; y < Hh; y += row, j++) for (let x = j & 1 ? sp / 2 : 0; x < W; x += sp) if (free(x, y)) pts.push(x, y);
      const n = pts.length / 2;
      if (!n) { holes.length = 0; continue; } // the text takes up everything, so they stand behind it
      if (n >= COUNT && n < COUNT * 1.004) break;
      sp *= Math.sqrt(n / (COUNT * 1.002));
    }
    const n = pts.length / 2, drop = n - COUNT, idx = new Uint8Array(n);
    for (let k = 0; k < drop;) { const i = Math.floor(r() * n); if (!idx[i]) { idx[i] = 1; k++; } }
    for (let i = 0, k = 0; i < n && k < COUNT; i++) if (!idx[i]) {
      st.X[k] = pts[i * 2] + (r() - 0.5) * sp * 0.42; st.Y[k] = pts[i * 2 + 1] + (r() - 0.5) * sp * 0.42; st.R[k] = r(); k++;
    }
    st.dot = sp * 0.46; st.sp = sp;
    if (st.win < 0 || st.X[st.win] > W) {
      let best = 0, bd = 1e9;
      const tx = W * 0.62, ty = Math.min(Hh, l.pan + env.H * 0.4);
      for (let i = 0; i < COUNT; i++) { const d = (st.X[i] - tx) ** 2 + (st.Y[i] - ty) ** 2; if (d < bd) { bd = d; best = i; } }
      st.win = -1; st.pick(best);
    } else st.R[st.win] = 0;
  },
  aperture(l) { const st = l.state, d = st.dot; return { x: st.X[st.win] - d / 2, y: st.Y[st.win] - d / 2, w: d, h: d, round: true }; },
  tick(l, dt) {
    const st = l.state, aim = l.live && st.phase === null ? st.aim ?? 0 : 0;
    const moving = Math.abs(aim - st.lens) > 0.004;
    st.lens = moving ? mix(st.lens, aim, 1 - Math.exp(-dt * 9)) : aim;
    if (st.phase === null) return moving;
    st.phase += dt;
    const p = st.phase;
    if (p < 2.6) { st.remain = Math.pow(COUNT, -(p / 2.6)); st.out.textContent = `${fmt(Math.max(1, Math.round(st.remain * COUNT)))} left`; }
    else if (p < 3.9) { st.remain = 0; st.out.textContent = `No. ${fmt(st.win + 1)} wins`; }
    else if (p < 4.9) st.remain = (p - 3.9) ** 2;
    else { st.remain = 1; st.phase = null; }
    if (!l.live) { st.remain = 1; st.phase = null; st.out.textContent = `No. ${fmt(st.win + 1)} wins`; }
    return true;
  },
  draw(c, l, v, env) {
    const st = l.state, { X, Y, R } = st, k = st.dot * v.s * env.dpr, rem = st.remain;
    if (k < 7) {
      // Plotting pixels directly keeps 100,000 dots inside a frame.
      const w = c.canvas.width, h = c.canvas.height, o = st.off;
      if (o.width !== w || o.height !== h || !st.img) { o.width = w; o.height = h; st.o = o.getContext("2d"); st.img = st.o.createImageData(w, h); st.buf = new Uint32Array(st.img.data.buffer); }
      const buf = st.buf.fill(0), m = c.getTransform(), size = Math.max(1, Math.round(k)), a = size === 1 ? clamp(k * k, 0.18, 1) : 1;
      const px = ((Math.round(a * 255) << 24) | 0xffffff) >>> 0, half = size / 2, cut = size >= 4;
      const gap = st.drawn && v.s < 1.6 ? 17 * 17 : 0, gx = X[st.win], gy = Y[st.win];
      const lens = v.s < 1.02 ? st.lens : 0, LR = 150, mag = 5 * lens;
      const stamp = (x, y, n) => {
        const r = n / 2, rr = r * r;
        for (let q = 0; q < n; q++) for (let p = 0; p < n; p++) if ((p + 0.5 - r) ** 2 + (q + 0.5 - r) ** 2 <= rr) {
          const X0 = (x - r + p + 0.5) | 0, Y0 = (y - r + q + 0.5) | 0;
          if (X0 >= 0 && Y0 >= 0 && X0 < w && Y0 < h) buf[Y0 * w + X0] = 0xffffffff;
        }
      };
      for (let i = 0; i < COUNT; i++) {
        if (R[i] > rem) continue;
        if (lens > 0.01) {
          const dx = X[i] - st.mx, dy = Y[i] - st.my, d = Math.sqrt(dx * dx + dy * dy) / LR;
          if (d < 1) { // fisheye: spread the crowd out so each dot is a person again
            const z = (1 + mag) / (mag * d + 1), n = Math.max(size, Math.round(k * (1 + (z - 1) * 0.8)));
            stamp((st.mx + dx * z) * m.a + m.e, (st.my + dy * z) * m.d + m.f, n);
            continue;
          }
        }
        if (gap && i !== st.win && (X[i] - gx) ** 2 + (Y[i] - gy) ** 2 < gap) continue;
        const x = (X[i] * m.a + m.e - half) | 0, y = (Y[i] * m.d + m.f - half) | 0;
        if (x < 0 || y < 0 || x + size >= w || y + size >= h) continue;
        for (let q = 0; q < size; q++) {
          const e = cut && (q === 0 || q === size - 1) ? 1 : 0;
          for (let p = e; p < size - e; p++) buf[(y + q) * w + x + p] = px;
        }
      }
      st.o.putImageData(st.img, 0, 0);
      c.save(); c.setTransform(1, 0, 0, 1, 0, 0); c.drawImage(o, 0, 0); c.restore();
    } else {
      c.fillStyle = "#fff"; c.beginPath();
      const r = st.dot / 2;
      for (let i = 0; i < COUNT; i++) {
        const x = X[i], y = Y[i];
        if (x + r < v.x0 || x - r > v.x1 || y + r < v.y0 || y - r > v.y1) continue;
        c.moveTo(x + r, y); c.arc(x, y, r, 0, TAU);
      }
      c.fill();
    }
    if (st.drawn && v.s < 3) {
      c.strokeStyle = "#fff"; c.lineWidth = 2.5 / v.s; c.beginPath(); c.arc(X[st.win], Y[st.win], 13, 0, TAU); c.stroke();
      c.fillStyle = "#fff"; c.beginPath(); c.arc(X[st.win], Y[st.win], Math.max(3.2 * (1 - smooth(1, 2.4, v.s)), st.dot / 2), 0, TAU); c.fill();
    }
  },
};

// ---------- 2: apps ----------

// Adle's own sample course: titles, order, and reasons are copied from its source.
const COURSE = [
  { t: "Weights and bias", at: [0.12, 0.06], n: [0.14, 0.05], needs: [] },
  { t: "Activation functions", at: [0.46, 0.06], n: [0.6, 0.05], needs: [[0, "An activation function is applied to the weighted sum."]] },
  { t: "The perceptron", at: [0.24, 0.35], n: [0.2, 0.3], needs: [[0, "A perceptron starts by computing a weighted sum."], [1, "Its yes-or-no answer comes from a step activation."]] },
  { t: "Forward propagation", at: [0.58, 0.36], n: [0.66, 0.33], needs: [[1, "Every layer applies an activation function."], [2, "A network is built from neurons like the perceptron."]] },
  { t: "Loss", at: [0.87, 0.24], n: [0.9, 0.52], needs: [[3, "The loss compares the network’s output with the target."]] },
  { t: "Derivatives and the chain rule", at: [0.12, 0.7], n: [0.17, 0.62], needs: [] },
  { t: "Gradient descent", at: [0.55, 0.68], n: [0.55, 0.64], needs: [[4, "Gradient descent exists to lower the loss."], [5, "The direction of each step comes from a derivative."]] },
  { t: "Backpropagation", at: [0.87, 0.82], n: [0.8, 0.86], needs: [[3, "Backpropagation retraces the forward pass in reverse."], [5, "It is the chain rule applied layer by layer."], [6, "It supplies the gradients that gradient descent uses."]], goal: true },
];
const apps = {
  id: "apps", ground: "#fff",
  setup(el, st, env) {
    st.known = new Set([0]);
    const box = el.querySelector("#graph"), next = el.querySelector("#next");
    st.btn = COURSE.map((c, i) => {
      const b = document.createElement("button");
      b.type = "button"; b.className = "node";
      b.innerHTML = `<i></i><span></span>`; b.lastChild.textContent = c.t;
      b.addEventListener("click", () => {
        if (st.known.has(i)) { // forgetting something also forgets what was built on it
          const drop = [i];
          while (drop.length) { const d = drop.pop(); st.known.delete(d); COURSE.forEach((o, k) => { if (st.known.has(k) && o.needs.some(([n]) => n === d)) drop.push(k); }); }
        } else {
          const add = [i];
          while (add.length) { const d = add.pop(); st.known.add(d); for (const [n] of COURSE[d].needs) if (!st.known.has(n)) add.push(n); }
        }
        say(); env.redraw();
      });
      box.append(b);
      return b;
    });
    const say = () => {
      COURSE.forEach((c, i) => { const k = st.known.has(i); st.btn[i].setAttribute("aria-pressed", k); });
      const i = COURSE.findIndex((c, k) => !st.known.has(k) && c.needs.every(([n]) => st.known.has(n)));
      st.next = i;
      if (i < 0) next.textContent = "That’s the whole course.";
      else next.textContent = `Next: ${COURSE[i].t}. ` + (COURSE[i].needs.at(-1)?.[1] ?? "Nothing has to come before it.");
    };
    say();
  },
  layout(l, env) {
    const st = l.state, f = l.rect("#graph"), narrow = f.w < 560, r = narrow ? 21 : 27;
    st.p = COURSE.map((c, i) => {
      const [u, v] = narrow ? c.n : c.at, R = c.goal ? r * 1.6 : r;
      const x = f.x + clamp(u * f.w, 44, f.w - 44), y = f.y + 30 + v * (f.h - 90);
      Object.assign(st.btn[i].style, { left: x - f.x + "px", top: y - f.y + "px" });
      Object.assign(st.btn[i].firstChild.style, { width: R * 2 + "px", height: R * 2 + "px", marginTop: -R + "px" });
      return { x, y, r: R };
    });
  },
  aperture(l) { const p = l.state.p[7]; return { x: p.x - p.r, y: p.y - p.r, w: p.r * 2, h: p.r * 2, round: true }; },
  draw(c, l, v) {
    const st = l.state, known = st.known;
    COURSE.forEach((o, i) => {
      const b = st.p[i];
      for (const [n] of o.needs) {
        const a = st.p[n], d = Math.hypot(b.x - a.x, b.y - a.y), ux = (b.x - a.x) / d, uy = (b.y - a.y) / d;
        const on = known.has(n), x1 = b.x - ux * (b.r + 9), y1 = b.y - uy * (b.r + 9);
        c.strokeStyle = c.fillStyle = on ? "#000" : "#b8b8b8"; c.lineWidth = on ? 3 : 1.5;
        c.beginPath(); c.moveTo(a.x + ux * (a.r + 5), a.y + uy * (a.r + 5)); c.lineTo(x1 - ux * 8, y1 - uy * 8); c.stroke();
        c.beginPath(); c.moveTo(x1, y1); c.lineTo(x1 - ux * 13 - uy * 6, y1 - uy * 13 + ux * 6); c.lineTo(x1 - ux * 13 + uy * 6, y1 - uy * 13 - ux * 6); c.fill();
      }
    });
    st.p.forEach((p, i) => {
      const k = known.has(i);
      c.fillStyle = k ? "#000" : "#fff"; c.strokeStyle = k || i === st.next ? "#000" : "#a4a4a4"; c.lineWidth = i === st.next ? 5 : 2;
      c.beginPath(); c.arc(p.x, p.y, p.r, 0, TAU); c.fill(); if (!k) c.stroke();
      if (i === 7 && !k && l.t > 0) { c.fillStyle = "#000"; c.beginPath(); c.arc(p.x, p.y, (p.r + 1) * smooth(0, 0.14, l.t), 0, TAU); c.fill(); }
    });
  },
};

// ---------- 3: models ----------

const ANSWERS = [["308", 0.1], ["398", 0.4], ["408", 0], ["418", 0.3], ["428", 0.2]];
const models = {
  id: "models", ground: "#000",
  setup(el, st, env) {
    const q = (s) => el.querySelector(s), p = q("#p"), n = q("#n");
    const sample = (pr, r) => { if (r() < pr) return 2; let u = r(); for (let i = 0; i < 5; i++) { u -= ANSWERS[i][1]; if (u < 0) return i; } return 1; };
    const vote = (list, r) => { const c = [0, 0, 0, 0, 0]; for (const i of list) c[i]++; const m = Math.max(...c), tied = c.flatMap((x, i) => (x === m ? [i] : [])); return tied[Math.floor(r() * tied.length)]; };
    st.ask = () => {
      const pr = p.value / 100, k = +n.value;
      q("#p-out").textContent = p.value + "%"; q("#n-out").textContent = k;
      st.pick = Array.from({ length: k }, () => sample(pr, Math.random));
      st.win = vote(st.pick, Math.random);
      st.wob = st.pick.map(() => [Math.random() * TAU, 0.6 + Math.random(), Math.random() * 0.35]);
      st.time = env.calm ? 9 : 0;
      const r = rng(11), T = 4000; let ok = 0;
      for (let i = 0; i < T; i++) { const v = []; for (let j = 0; j < k; j++) v.push(sample(pr, r)); if (vote(v, r) === 2) ok++; }
      const got = st.pick.filter((i) => i === st.win).length;
      q("#vote-out").textContent = `${ANSWERS[st.win][0]} wins with ${got} of ${k}${st.win === 2 ? "." : ", and it’s wrong."} Voting is right about ${Math.round((ok / T) * 100)}% of the time. One answer: ${p.value}%.`;
      if (env.W) env.measure();
      env.redraw();
    };
    p.addEventListener("input", st.ask); n.addEventListener("input", st.ask); q("#again").addEventListener("click", st.ask);
    st.ask();
  },
  enter(l, env) { if (!env.calm && l.live) { l.state.time = 0; env.redraw(); } },
  layout(l) {
    const f = l.rect("#votes"), st = l.state, narrow = f.w < 640;
    st.f = f; st.tw = narrow ? 74 : 118; st.th = Math.min(narrow ? 40 : 58, f.h / 5 - 8);
    st.tx = f.x + f.w * (narrow ? 0.56 : 0.66); st.font = narrow ? 20 : 30;
    st.ty = ANSWERS.map((_, i) => f.y + (f.h / 5) * (i + 0.5));
  },
  aperture(l) { const st = l.state; return { x: st.tx, y: st.ty[st.win] - st.th / 2, w: st.tw, h: st.th }; },
  tick(l, dt) { const st = l.state; if (st.time > 3.2) return false; st.time = l.t > 0 ? 9 : st.time + dt; return true; },
  draw(c, l, v) {
    const st = l.state, f = st.f, my = f.y + f.h / 2, n = st.pick.length, narrow = f.w < 640;
    c.font = `900 ${narrow ? 26 : 58}px "Hubot Sans"`; c.fontStretch = "expanded"; c.textBaseline = "middle"; c.textAlign = "left"; c.fillStyle = "#fff";
    const ask = "17 × 24", aw = c.measureText(ask).width; c.fillText(ask, f.x, my);
    const x0 = f.x + aw + (narrow ? 10 : 24), x1 = st.tx - 14, span = x1 - x0;
    const count = [0, 0, 0, 0, 0];
    st.pick.forEach((a, i) => {
      const [ph, fr, late] = st.wob[i], k = clamp((st.time - late) / 1.7);
      const lane = (i - (n - 1) / 2) * Math.min(13, (f.h * 0.8) / n), y1 = st.ty[a];
      c.lineWidth = narrow ? 1.2 : 1.8; c.strokeStyle = a === st.win ? "#fff" : "#8c8c8c"; c.beginPath();
      let x = 0, y = 0;
      for (let q = 0; q <= 60; q++) {
        const u = q / 60; if (u > k) break;
        x = x0 + span * u;
        const env = Math.sin(Math.PI * u);
        y = mix(mix(my + lane * 0.25, my + lane, smooth(0, 0.3, u)), y1, smooth(0.45, 1, u)) + Math.sin(ph + u * 13 * fr) * 9 * env;
        q ? c.lineTo(x, y) : c.moveTo(x, y);
      }
      c.stroke();
      if (k > 0 && k < 1) { c.fillStyle = "#fff"; c.beginPath(); c.arc(x, y, 3.5, 0, TAU); c.fill(); }
      if (k >= 1) count[a]++;
    });
    const done = st.time > 2.15, sq = narrow ? 7 : 13;
    ANSWERS.forEach(([s], i) => {
      const y = st.ty[i], won = done && i === st.win;
      c.fillStyle = won ? "#fff" : "#000"; c.fillRect(st.tx, y - st.th / 2, st.tw, st.th);
      c.strokeStyle = won ? "#fff" : "#6a6a6a"; c.lineWidth = 2; c.strokeRect(st.tx, y - st.th / 2, st.tw, st.th);
      if (!won || v.s < 6) { c.globalAlpha = v.alpha * (won ? 1 - smooth(1.6, 5, v.s) : 1); c.fillStyle = won ? "#000" : "#fff"; c.font = `800 ${st.font}px "Hubot Sans"`; c.textAlign = "center"; c.fillText(s, st.tx + st.tw / 2, y + 1); c.globalAlpha = v.alpha; }
      c.fillStyle = "#fff";
      const per = Math.max(1, Math.floor((f.x + f.w - st.tx - st.tw - 14) / (sq + 4)));
      for (let k = 0; k < count[i]; k++) c.fillRect(st.tx + st.tw + 14 + (k % per) * (sq + 4), y - (sq + 2) + Math.floor(k / per) * (sq + 4), sq, sq);
    });
  },
};

// ---------- 4: language ----------

const PROGRAMS = {
  fib: "fn fib(n) {\n  if (n < 2) { return n; }\n  return fib(n - 1) + fib(n - 2);\n}\nprint(fib(20));",
  closure: "fn adder(x) {\n  return fn(y) { return x + y; };\n}\nlet ten = adder(10);\nprint(ten(5), ten(32));",
  primes: "let i = 2;\nwhile (i < 40) {\n  let d = 2;\n  while (d * d <= i && i % d != 0) { d = d + 1; }\n  if (d * d > i) { print(i); }\n  i = i + 1;\n}",
  sort: "let a = [5, 3, 9, 1, 7];\nlet i = 1;\nwhile (i < len(a)) {\n  let x = a[i]; let y = a[i - 1];\n  if (x < y) { a[i - 1] = x; a[i] = y; i = 0; }\n  i = i + 1;\n}\nprint(a);",
  precedence: "print(2 + 3 * 4 - 1 == 13);",
};
const KW = /^(FN|LET|IF|ELSE|WHILE|RETURN|BREAK|CONTINUE|TRUE|FALSE|NIL)$/;
const language = {
  id: "language", ground: "#fff",
  setup(el, st, env) {
    const q = (s) => el.querySelector(s), code = q("#code"), out = q("#crisp-out"), toks = q("#tokens"), fig = q("#tree");
    st.tree = []; st.k = 1;
    code.value = PROGRAMS.fib;
    let module, id = 0, timer, debounce, ready = false, busy = false, sofar = "", stopped = null;
    const say = (text) => { out.textContent = text; env.measure(); };
    const short = (text) => { const lines = text.trimEnd().split("\n"); return lines.join(lines.length > 4 ? "  " : "\n"); };
    const start = () => {
      st.w?.terminate(); clearTimeout(timer);
      ready = busy = false;
      st.w = new Worker("run/crisp-worker.js?v=5");
      st.w.onerror = () => say("The interpreter didn’t load.");
      st.w.onmessage = ({ data }) => {
        if (data.fail) { say("The interpreter didn’t load. " + data.fail); return; }
        if (data.ready) { module = data.module; ready = true; if (code.value !== stopped) run(); return; }
        if (data.id !== id) return;
        if (!data.done) { if (data.parsed) show(data.parsed); else say(short(sofar = data.out)); return; }
        clearTimeout(timer); busy = false;
        const wrong = data.parsed.errors?.[0];
        if (wrong) { say("parse error: " + wrong); return; }
        // the value of the program, like a repl. but not if it printed something itself
        const last = data.out && !/^(ERROR|exit)/.test(data.result) ? "" : data.result;
        say([short([data.out.trimEnd(), last].filter(Boolean).join("\n")), `${data.ms < 1 ? "under 1" : Math.round(data.ms)} ms`].filter(Boolean).join("\n"));
      };
      st.w.postMessage({ module }); // the second time there's nothing to load
    };
    const run = () => {
      if (busy) { start(); return; } // the last program is still running. this one gets a new interpreter
      if (!ready) return;
      busy = true; sofar = ""; stopped = null;
      st.w.postMessage({ id: ++id, src: code.value });
      timer = setTimeout(() => { stopped = code.value; say(["Stopped after two seconds. That program may never finish.", short(sofar)].join("\n").trimEnd()); start(); }, 2000);
    };
    const show = (p) => {
      toks.replaceChildren(...p.tokens.slice(0, 90).map((t) => {
        const b = document.createElement("b");
        b.textContent = t.t === "STRING" ? `"${t.s}"` : t.s;
        if (KW.test(t.t)) b.className = "kw"; else if (t.t === "IDENT") b.className = "id"; else if (t.t === "NUMBER" || t.t === "STRING") b.className = "nu";
        return b;
      }));
      if (p.errors?.length) { env.redraw(); return; }
      st.tree = p.ast; st.k = env.calm ? 1 : 0; st.dirty = true;
      env.measure(); env.redraw();
    };
    st.fig = fig;
    st.load = () => { if (!st.w) { out.textContent = "Loading the interpreter."; start(); } };
    code.addEventListener("input", () => { clearTimeout(debounce); debounce = setTimeout(run, 260); });
    code.addEventListener("keydown", (e) => { if (e.key === "Escape") code.blur(); });
    el.querySelectorAll("[data-ex]").forEach((b) => b.addEventListener("click", () => {
      el.querySelectorAll("[data-ex]").forEach((o) => o.setAttribute("aria-pressed", o === b));
      code.value = PROGRAMS[b.dataset.ex]; run();
    }));
  },
  enter(l) { l.state.load(); },
  layout(l, env) {
    const st = l.state, narrow = l.rect("#tree").w < 520, items = [];
    let depth = 0;
    if (narrow) { // an indented outline reads better than a tree on a phone
      const walk = (n, d, parent) => { const me = { t: n.t, k: n.k, d, x: d * 15, y: items.length * 19, parent }; items.push(me); depth = Math.max(depth, d); for (const c of n.c ?? []) walk(c, d + 1, me); };
      for (const n of st.tree) walk(n, 0, null);
      st.fig.style.minHeight = Math.min(items.length, 26) * 19 + 20 + "px";
      items.length = Math.min(items.length, 26);
    } else {
      st.fig.style.minHeight = "";
      const cw = 7.6, gap = 12;
      const size = (n) => { const self = n.t.length * cw + 14 + gap, kids = (n.c ?? []).map(size); return { n, self, kids, w: Math.max(self, kids.reduce((a, b) => a + b.w, 0)) }; };
      const put = (z, x, d, parent) => {
        const me = { t: z.n.t, k: z.n.k, d, x: x + z.w / 2, y: d * 58, w: z.self - gap, parent }; items.push(me); depth = Math.max(depth, d);
        let kx = x + (z.w - z.kids.reduce((a, b) => a + b.w, 0)) / 2;
        const ks = z.kids.map((k) => { const c = put(k, kx, d + 1, me); kx += k.w; return c; });
        if (ks.length) me.x = (ks[0].x + ks.at(-1).x) / 2;
        return me;
      };
      let x = 0; for (const n of st.tree) { const z = size(n); put(z, x, 0, null); x += z.w + 14; }
      st.w0 = Math.max(1, x - 14); st.h0 = depth * 58 + 28;
    }
    Object.assign(st, { items, depth, narrow });
    l.h = Math.max(env.H, l.el.offsetHeight); l.pan = l.h - env.H; // the outline may have changed the height
    st.figRect = l.rect("#tree"); st.caret = l.rect("#caret");
  },
  aperture(l) { return l.state.caret; },
  tick(l, dt) { const st = l.state; if (st.k >= 1) return false; st.k = Math.min(1, st.k + dt * 1.1); return true; },
  draw(c, l, v) {
    const st = l.state, a = st.caret;
    c.fillStyle = "#000"; c.fillRect(a.x, a.y, a.w, a.h);
    if (v.s > 7 || !st.items.length) return;
    const r = st.figRect;
    c.save();
    const fit = st.narrow ? 1 : Math.min(1.25, r.w / st.w0, r.h / st.h0);
    c.translate(st.narrow ? r.x : r.x + (r.w - st.w0 * fit) / 2, st.narrow ? r.y + 12 : r.y + Math.max(0, (r.h - st.h0 * fit) / 2) + 14 * fit);
    c.scale(fit, fit);
    c.font = `500 ${st.narrow ? 11 : 12}px "Martian Mono"`; c.fontStretch = "semi-condensed"; c.textBaseline = "middle"; c.textAlign = st.narrow ? "left" : "center";
    const show = st.k * (st.depth + 1.5);
    c.strokeStyle = "#000"; c.lineWidth = 1.5;
    for (const n of st.items) {
      const o = clamp(show - n.d); if (!o || !n.parent) continue;
      c.globalAlpha = v.alpha * o; c.beginPath();
      if (st.narrow) { c.moveTo(n.parent.x + 4, n.parent.y + 8); c.lineTo(n.parent.x + 4, n.y); c.lineTo(n.x - 3, n.y); }
      else { const y0 = n.parent.y + 12, y1 = mix(y0, n.y - 12, o), ym = (y0 + y1) / 2; c.moveTo(n.parent.x, y0); c.bezierCurveTo(n.parent.x, ym, n.x, ym, n.x, y1); }
      c.stroke();
    }
    for (const n of st.items) {
      const o = clamp(show - n.d); if (!o) continue;
      c.globalAlpha = v.alpha * o;
      const leaf = /^(name|num|str|bool|nil)$/.test(n.k);
      if (st.narrow) { c.fillStyle = "#000"; c.fillText(n.t, n.x + 2, n.y + 1); continue; }
      c.fillStyle = leaf ? "#fff" : "#000"; c.fillRect(n.x - n.w / 2, n.y - 11, n.w, 22);
      if (leaf) c.strokeRect(n.x - n.w / 2, n.y - 11, n.w, 22);
      c.fillStyle = leaf ? "#000" : "#fff"; c.fillText(n.t, n.x, n.y + 1);
    }
    c.restore();
  },
};

// ---------- 5: kernel ----------

const PAGES = 2048; // of memory, 4 KB each. that's 8 MB of its 128, it never needed more
const kernel = {
  id: "kernel", ground: "#000",
  setup(el, st, env) {
    const q = (s) => el.querySelector(s), note = q("#term-note"), plug = q("[data-reset]"), keys = q(".cpu__keys--touch"), touch = matchMedia("(pointer: coarse)"), values = {};
    const other = q('[data-key="F5"]');
    q("#regs").append(...["rip", "cr3", "rsp", "ring", "rax", "interrupts", "instructions", "per second", "translated", "state"].map((n) => {
      const d = document.createElement("div"), t = document.createElement("dt"), v = values[n] = document.createElement("dd");
      t.textContent = n; v.textContent = "–"; d.append(t, v); return d;
    }));
    st.used = new Uint8Array(PAGES); st.heat = new Float32Array(PAGES);
    st.pc = new Console({
      box: q("#term-box"), room: q("#term-room"), canvas: q("#screen"), input: q("#tty"), log: q("#serial"),
      inside(s) {
        const say = (e, text) => { if (e.textContent !== text) e.textContent = text; };
        for (const n of ["rip", "rsp", "rax", "cr3", "state"]) say(values[n], s[n]);
        say(values.ring, String(s.ring)); say(values.interrupts, fmt(s.interrupts)); say(values.instructions, fmt(s.instructions)); say(values.translated, `${fmt(s.pieces)} pieces`);
        say(values["per second"], s.state === "running" ? `${fmt(Math.round(s.speed / 1e6))} million` : "–");
        if (s.fresh) { st.used.fill(0); st.heat.fill(0); }
        for (let i = 0; i < PAGES; i++) if (s.written[i >> 3] & (1 << (i & 7))) { st.used[i] = 1; st.heat[i] = env.calm ? 0 : 1; }
        const off = s.state === "off";
        say(note, off ? "It’s switched off." : ""); el.classList.toggle("is-off", off);
        say(plug, off || s.state === "stopped" ? "Start it again" : "Pull the plug");
        if (off) st.pc.shrink();
        env.redraw();
      },
      failed(why) { el.classList.add("is-off"); note.textContent = `It doesn’t run in this browser. ${why}`; },
      grown(large) { if (large) q("#term-box").append(keys); else q(".cpu").prepend(keys); }, // they come along
      clicks(on) { other.dataset.key = other.textContent = on ? "z" : "F5"; }, // one is for the zoom, the other one for the editor
    });
    st.first = () => { note.textContent = "Loading the system and its disk."; st.pc.start("zoom.crisp", true); };
    const click = (s, f) => el.querySelectorAll(s).forEach((b) => b.addEventListener("click", (e) => {
      if (!st.pc.worker) return;
      st.pc.used = true;
      f(b); if (e.detail && !touch.matches) st.pc.focus(); // with a mouse one wants to type next
    }));
    // while something runs that wants clicks, the button that started it goes on there
    click("[data-run]", (b) => (b.dataset.again && st.pc.mouse ? st.pc.press(b.dataset.again) : st.pc.run(b.dataset.run)));
    click("[data-crash]", () => st.pc.send({ crash: true }));
    click("[data-reset]", () => st.pc.start());
    click("[data-key]", (b) => st.pc.press(b.dataset.key));
    // the keyboard of a phone should stay open while one uses these
    for (const ev of ["pointerdown", "mousedown"]) keys.addEventListener(ev, (e) => e.preventDefault());
    click("[data-leave]", () => st.pc.shrink());
    const grow = q("#term-grow");
    grow.hidden = !grow.showPopover;
    grow.addEventListener("click", () => { st.pc.used = true; st.pc.grow(); if (!touch.matches) st.pc.focus(); });
    st.look = () => { if (st.pc.worker) st.pc.send({ live: st.here && !document.hidden }); };
    document.addEventListener("visibilitychange", st.look);
  },
  enter(l) { const st = l.state; st.here = true; if (st.pc.worker) st.look(); else st.first(); },
  leave(l) { const st = l.state; if (st.here) { st.here = st.pc.used = false; st.look(); } },
  layout(l) {
    const st = l.state, f = l.rect("#mem"), cols = f.w > 1500 ? 256 : f.w > 620 ? 128 : 64, size = f.w / cols;
    st.door = { 64: 547, 128: 579, 256: 640 }[cols]; // all of them belong to the kernel, and are always in use
    const rows = clamp(Math.floor(f.h / size), Math.ceil((st.door + 1) / cols), PAGES / cols);
    st.cells = Array.from({ length: cols * rows }, (_, i) => ({ x: f.x + ((i % cols) + 0.5) * size, y: f.y + (Math.floor(i / cols) + 0.5) * size }));
    st.size = size - 1.5;
    st.pc.place(l.rect("#term"));
  },
  aperture(l) { const { cells, door, size } = l.state, c = cells[door]; return { x: c.x - size / 2, y: c.y - size / 2, w: size, h: size }; },
  tick(l, dt) {
    const { heat } = l.state;
    let busy = false;
    for (let i = 0; i < PAGES; i++) if (heat[i] > 0) { heat[i] = Math.max(0, heat[i] - dt * 1.2); busy = true; }
    return busy;
  },
  draw(c, l, v, env) {
    const { cells, used, heat, size, door } = l.state;
    cells.forEach(({ x, y }, i) => {
      if (x + size < v.x0 || x - size > v.x1 || y + size < v.y0 || y - size > v.y1) return;
      const s = i === door || (used[i] && env.calm) ? size : used[i] ? size * (0.45 + 0.55 * heat[i]) : 1;
      c.fillStyle = used[i] || i === door ? "#fff" : "#666";
      c.fillRect(x - s / 2, y - s / 2, s, s);
    });
  },
};

// ---------- 6: firmware ----------

const PARTS = { part0: 36, part1: 48 };
const firmware = {
  id: "firmware", ground: "#fff",
  setup(el, st, env) {
    const area = el.querySelector("#desc"), out = el.querySelector("#desc-out");
    st.frame = 0;
    const parse = () => {
      const lines = area.value.split("\n").map((s) => s.trim()).filter(Boolean);
      const head = /^(\d+)\s+(\d+)\s+(\d+)$/.exec(lines[0] ?? "");
      const bad = (m) => { out.textContent = m; };
      if (!head) return bad("Line 1 needs three numbers: width, height, frame rate.");
      const [w, h, fps] = head.slice(1).map(Number);
      if (!w || !h || !fps || w / h > 3 || h / w > 3) return bad("That screen won’t fit on a phone.");
      if (fps > 120) return bad("120 frames per second is as fast as this one goes.");
      const parts = [];
      for (let i = 1; i < lines.length; i++) {
        const m = /^([pc])\s+(\d+)\s+(\d+)\s+(\S+)/.exec(lines[i]);
        if (!m) return bad(`Line ${i + 1} should look like: p 1 0 part0`);
        if (!PARTS[m[4]]) return bad(`This phone only has part0 and part1. Line ${i + 1} asks for ${m[4]}.`);
        parts.push({ n: +m[2], pause: Math.min(+m[3], 600), dir: m[4] });
      }
      if (!parts.length) return bad("Add at least one part.");
      const same = st.w === w && st.h === h;
      Object.assign(st, { w, h, fps, parts, frame: 0 });
      out.textContent = `${w} × ${h} at ${fps} fps. ` + parts.map((p) => `${p.dir} ${p.n === 0 ? "loops forever" : p.n === 1 ? "plays once" : `plays ${p.n} times`}`).join(", then ") + ".";
      if (!same && env.W) env.measure();
      env.redraw();
    };
    area.addEventListener("input", parse);
    area.addEventListener("keydown", (e) => { if (e.key === "Escape") area.blur(); });
    parse();
  },
  layout(l) {
    const st = l.state, f = l.rect("#phone"), a = st.w / st.h, h = Math.min(f.h, (f.w * 0.9) / a), w = h * a;
    st.box = { x: f.x + (f.w - w) / 2, y: f.y + (f.h - h) / 2, w, h }; st.b = Math.max(6, w * 0.035); st.rad = Math.min(w, h) * 0.12;
    const s = st.b, m = { x: st.box.x + s, y: st.box.y + s, w: w - 2 * s, h: h - 2 * s };
    st.screen = m;
    const mw = m.w * 0.56, mh = Math.min(m.h * 0.7, mw * 0.8);
    st.cells = wordmark({ x: m.x + (m.w - mw) / 2, y: m.y + (m.h - mh) / 2, w: mw, h: mh }, true);
  },
  aperture(l) { const m = l.state.screen, r = l.state.rad * 0.35; return { x: m.x + r, y: m.y + r, w: m.w - 2 * r, h: m.h - 2 * r }; },
  tick(l, dt, env) { if (env.calm) { l.state.frame = 60; return false; } l.state.frame += dt * l.state.fps; return true; },
  draw(c, l, v) {
    const st = l.state, b = st.box, m = st.screen;
    c.strokeStyle = "#000"; c.lineWidth = 3; c.beginPath(); c.roundRect(b.x, b.y, b.w, b.h, st.rad); c.stroke();
    c.fillStyle = "#000"; c.beginPath(); c.roundRect(m.x, m.y, m.w, m.h, st.rad - st.b * 0.6); c.fill();
    c.fillRect(b.x + b.w + 1, b.y + b.h * 0.2, 4, b.h * 0.08); c.fillRect(b.x + b.w + 1, b.y + b.h * 0.31, 4, b.h * 0.14);
    const fade = 1 - smooth(1.1, 2.4, v.s);
    if (fade <= 0) return;
    // Which part, and which frame of it, is playing right now?
    let f = Math.floor(st.frame), part = null, at = 0;
    for (const p of st.parts) {
      const len = PARTS[p.dir] + p.pause;
      if (p.n === 0 || f < len * p.n) { part = p.dir; at = Math.min(PARTS[p.dir] - 1, f % len); break; }
      f -= len * p.n;
    }
    if (!part) { part = st.parts.at(-1).dir; at = PARTS[part] - 1; }
    c.save(); c.globalAlpha = v.alpha * fade; c.beginPath(); c.roundRect(m.x, m.y, m.w, m.h, st.rad - st.b * 0.6); c.clip(); c.fillStyle = c.strokeStyle = "#fff"; c.lineWidth = 1.5;
    st.cells.forEach((g, i) => {
      c.save();
      if (part === "part0") {
        const k = smooth(0, 1, (at - i * 3.4) / 17), side = i % 3 - 1, up = i < 3 ? -1 : 1;
        c.translate(side * (1 - k) * m.w * 0.7, (side ? 0.25 : 1) * up * (1 - k) * m.h * 0.5); c.fill(g.path);
      } else {
        const p = (at / PARTS.part1) * 8 - i, k = p > 0 && p < 2 ? Math.sin((p / 2) * Math.PI) : 0;
        c.translate(g.x + g.w / 2, g.y + g.h / 2); c.scale(1 - 0.2 * k, 1 - 0.2 * k); c.translate(-g.x - g.w / 2, -g.y - g.h / 2);
        if (k > 0.35) c.stroke(g.path); else c.fill(g.path);
      }
      c.restore();
    });
    c.restore();
  },
};

// ---------- 7: metal ----------

const metal = {
  id: "metal", ground: "#000",
  setup(el, st, env) {
    const fig = el.querySelector("#board"), btn = el.querySelector("#tap"), out = el.querySelector("#tap-out");
    Object.assign(st, { clock: 0, on: 0, mode: "away", card: null });
    const set = (mode) => {
      st.mode = mode;
      out.textContent = { away: "No card", moving: "", read: "Card read. Waiting for an organizer.", done: "Checked in." }[mode];
      btn.textContent = { away: "Tap the card", moving: "Tap the card", read: "Confirm check-in", done: "Take the card away" }[mode];
      if (mode === "read") st.sent = st.clock;
      env.redraw();
    };
    st.set = set;
    btn.addEventListener("click", () => {
      if (st.mode === "away") { st.goal = "reader"; set("moving"); if (env.calm) { st.card = { ...st.reader }; set("read"); } }
      else if (st.mode === "read") set("done");
      else { st.goal = "home"; set("away"); if (env.calm) st.card = { ...st.home }; }
    });
    let grab = null;
    fig.addEventListener("pointerdown", (e) => {
      const r = fig.getBoundingClientRect(), x = e.clientX - r.left + st.f.x, y = e.clientY - r.top + st.f.y;
      if (Math.abs(x - st.card.x) < st.cw / 2 + 12 && Math.abs(y - st.card.y) < st.ch / 2 + 12) { grab = { dx: x - st.card.x, dy: y - st.card.y }; st.goal = null; fig.setPointerCapture(e.pointerId); }
    });
    fig.addEventListener("pointermove", (e) => {
      const r = fig.getBoundingClientRect(), x = e.clientX - r.left + st.f.x, y = e.clientY - r.top + st.f.y;
      if (st.card) fig.style.cursor = grab ? "grabbing" : Math.abs(x - st.card.x) < st.cw / 2 && Math.abs(y - st.card.y) < st.ch / 2 ? "grab" : "";
      if (!grab) return;
      st.card.x = clamp(x - grab.dx, st.f.x + st.cw / 2, st.f.x + st.f.w - st.cw / 2); st.card.y = clamp(y - grab.dy, st.f.y + 20, st.f.y + st.f.h - 20);
      const near = Math.hypot(st.card.x - st.reader.x, st.card.y - st.reader.y) < st.rw * 0.62;
      if (near && st.mode === "away") set("read"); else if (!near && st.mode !== "away") set("away");
      env.redraw();
    });
    for (const n of ["pointerup", "pointercancel"]) fig.addEventListener(n, () => { grab = null; });
  },
  layout(l) {
    const st = l.state, f = l.rect("#board"), narrow = f.w < 640;
    const u = Math.min(f.h, f.w * (narrow ? 0.44 : 0.34));
    Object.assign(st, { f, rw: u * 0.78, cw: u * (narrow ? 0.62 : 0.72), narrow });
    st.ch = st.cw * 0.63;
    const my = f.y + f.h * 0.5;
    st.home = { x: f.x + st.cw / 2 + 6, y: narrow ? f.y + st.ch / 2 + 8 : my + f.h * 0.08 };
    st.reader = { x: f.x + f.w * (narrow ? 0.36 : 0.42), y: narrow ? f.y + f.h * 0.62 : my };
    st.chip = { x: f.x + f.w * (narrow ? 0.8 : 0.78), y: narrow ? f.y + f.h * 0.62 : my, w: u * (narrow ? 0.42 : 0.5), h: u * 0.92 };
    st.led = { x: st.chip.x + st.chip.w * 0.27, y: st.chip.y + st.chip.h * 0.36, r: narrow ? 8 : 13 };
    if (!st.card || st.mode === "away") st.card = { ...st.home }; else st.card = { ...st.reader };
  },
  aperture(l) { const d = l.state.led; return { x: d.x - d.r, y: d.y - d.r, w: d.r * 2, h: d.r * 2, round: true }; },
  tick(l, dt, env) {
    const st = l.state;
    if (env.calm) { st.on = st.mode === "read" || st.mode === "done" ? 1 : 0; return false; }
    st.clock += dt;
    if (st.goal) {
      const g = st.goal === "reader" ? st.reader : st.home, f = 1 - Math.exp(-dt * 5.5);
      st.card.x = mix(st.card.x, g.x, f); st.card.y = mix(st.card.y, g.y, f);
      if (Math.hypot(st.card.x - g.x, st.card.y - g.y) < 3) { const r = st.goal === "reader"; st.goal = null; if (r) st.set("read"); }
    }
    const lit = st.mode === "done" || (st.mode === "read" && st.clock - st.sent > 0.7 && Math.sin((st.clock - st.sent) * 9) > -0.2);
    st.on = mix(st.on, lit ? 1 : 0, 1 - Math.exp(-dt * 26));
    return true;
  },
  draw(c, l, v) {
    const st = l.state, R = st.reader, C = st.chip, D = st.led, near = clamp(1.5 - Math.hypot(st.card.x - R.x, st.card.y - R.y) / st.rw);
    c.lineJoin = "round"; c.strokeStyle = "#fff";
    // 13.56 MHz, slowed down a little
    if (v.s < 3) for (let k = 0; k < 4; k++) {
      const u = (st.clock * 0.55 + k / 4) % 1, s = st.rw * (1 + u * 0.85);
      c.globalAlpha = v.alpha * (1 - u) * mix(0.45, 1, near) * (1 - smooth(1.2, 2.6, v.s)); c.lineWidth = 1.5;
      c.beginPath(); c.roundRect(R.x - s / 2, R.y - s / 2, s, s, s * 0.16); c.stroke();
    }
    c.globalAlpha = v.alpha;
    // reader: a board with a spiral antenna
    c.fillStyle = "#000"; c.lineWidth = 2.5; c.beginPath(); c.roundRect(R.x - st.rw / 2, R.y - st.rw / 2, st.rw, st.rw, 6); c.fill(); c.stroke();
    c.lineWidth = Math.max(2, st.rw * 0.014);
    c.beginPath();
    for (let k = 0; k < 5; k++) { // each turn ends one step further in
      const s = st.rw * (0.44 - k * 0.042), n = st.rw * (0.44 - (k + 1) * 0.042);
      if (!k) c.moveTo(R.x - s, R.y - s);
      c.lineTo(R.x + s, R.y - s); c.lineTo(R.x + s, R.y + s); c.lineTo(R.x - s, R.y + s); c.lineTo(R.x - s, R.y - n);
      if (k < 4) c.lineTo(R.x - n, R.y - n);
    }
    c.stroke();
    c.font = `700 ${Math.round(st.rw * 0.09)}px "Hubot Sans"`; c.textAlign = "center"; c.textBaseline = "middle"; c.fillStyle = "#fff"; c.fillText("PN532", R.x, R.y);
    // wires
    const x0 = R.x + st.rw / 2, x1 = C.x - C.w / 2;
    for (let k = 0; k < 4; k++) {
      const y0 = R.y + (k - 1.5) * st.rw * 0.1, y1 = C.y + (k - 1.5) * C.h * 0.11, xm = mix(x0, x1, 0.35 + k * 0.1);
      const pts = [[x0, y0], [xm, y0], [xm, y1], [x1, y1]];
      c.lineWidth = 2; c.beginPath(); pts.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y))); c.stroke();
      if (st.mode === "read" || st.mode === "done") {
        const seg = pts.slice(1).map((p, i) => Math.hypot(p[0] - pts[i][0], p[1] - pts[i][1])), len = seg.reduce((a, b) => a + b, 0);
        for (let q = 0; q < 3; q++) {
          let d = ((st.clock * (k % 2 ? 0.9 : 1.15) + q / 3 + k * 0.13) % 1) * len, i = 0;
          while (i < 2 && d > seg[i]) d -= seg[i++];
          const t = seg[i] ? d / seg[i] : 0; c.fillRect(mix(pts[i][0], pts[i + 1][0], t) - 4.5, mix(pts[i][1], pts[i + 1][1], t) - 4.5, 9, 9);
        }
      }
    }
    // ESP32
    c.fillStyle = "#000"; c.lineWidth = 2.5; c.beginPath(); c.roundRect(C.x - C.w / 2, C.y - C.h / 2, C.w, C.h, 5); c.fill(); c.stroke();
    c.fillStyle = "#fff";
    for (let k = 0; k < 13; k++) for (const s of [-1, 1]) c.fillRect(C.x + s * (C.w / 2 + 5) - 5, C.y - C.h * 0.44 + (k * C.h * 0.88) / 12 - 2, 10, 4);
    c.strokeRect(C.x - C.w * 0.36, C.y - C.h * 0.18, C.w * 0.72, C.h * 0.4);
    c.lineWidth = 2; c.beginPath();
    for (let k = 0; k <= 8; k++) { const x = C.x - C.w * 0.34 + (k * C.w * 0.68) / 8, y = C.y - C.h * (k % 2 ? 0.43 : 0.25); if (!k) c.moveTo(x, y); else { c.lineTo(x, C.y - C.h * ((k - 1) % 2 ? 0.43 : 0.25)); c.lineTo(x, y); } }
    c.stroke();
    c.font = `800 ${Math.round(C.w * 0.17)}px "Hubot Sans"`; c.fillText("ESP32", C.x, C.y + C.h * 0.02);
    // the light you fall into
    const lit = Math.max(st.on, smooth(0, 0.1, l.t));
    c.fillStyle = "#000"; c.strokeStyle = "#fff"; c.lineWidth = 2.5; c.beginPath(); c.arc(D.x, D.y, D.r, 0, TAU); c.fill(); c.stroke();
    if (lit > 0.01) {
      c.fillStyle = "#fff"; c.beginPath(); c.arc(D.x, D.y, (D.r + 1) * lit, 0, TAU); c.fill();
      if (v.s < 4) { c.lineWidth = 2.5; c.globalAlpha = v.alpha * lit * (1 - smooth(1.5, 4, v.s)); c.beginPath(); for (let k = 0; k < 12; k++) { const a = (k / 12) * TAU; c.moveTo(D.x + Math.cos(a) * D.r * 1.5, D.y + Math.sin(a) * D.r * 1.5); c.lineTo(D.x + Math.cos(a) * D.r * 2.1, D.y + Math.sin(a) * D.r * 2.1); } c.stroke(); c.globalAlpha = v.alpha; }
    }
    // the card
    if (v.s > 6) return;
    c.save(); c.translate(st.card.x, st.card.y); c.rotate(mix(-0.09, 0, near));
    c.fillStyle = "#fff"; c.strokeStyle = "#000"; c.lineWidth = 3; c.beginPath(); c.roundRect(-st.cw / 2, -st.ch / 2, st.cw, st.ch, st.cw * 0.055); c.fill(); c.stroke();
    c.fillStyle = "#000"; c.textAlign = "left"; c.font = `900 ${Math.round(st.cw * 0.115)}px "Hubot Sans"`; c.fillText("MemberPass", -st.cw * 0.42, -st.ch * 0.29);
    c.font = `600 ${Math.round(st.cw * 0.065)}px "Hubot Sans"`; c.fillText("GDG@PSU", -st.cw * 0.42, st.ch * 0.33);
    c.lineWidth = Math.max(2, st.cw * 0.018); for (let k = 1; k < 4; k++) { c.beginPath(); c.arc(st.cw * 0.22, st.ch * 0.2, k * st.cw * 0.055, -0.75, 0.75); c.stroke(); }
    c.restore();
  },
};

// ---------- 8: everything, and the way back ----------

const everything = {
  id: "everything", ground: "#fff",
  setup(el, st) { st.fig = el.querySelector("#loop"); },
  layout(l, env) { const w = l.state.fig.offsetWidth; l.state.fig.style.height = (w * env.H) / env.W + "px"; l.h = Math.max(env.H, l.el.offsetHeight); l.pan = l.h - env.H; l.state.r = l.rect("#loop"); },
  aperture(l) { return l.state.r; },
  draw(c, l, v) { const r = l.state.r; c.strokeStyle = "#000"; c.lineWidth = 2.5; c.strokeRect(r.x, r.y, r.w, r.h); },
};

export const levels = [top, people, apps, models, language, kernel, firmware, metal, everything];

// The programs a shell expects to find: grep, sed, awk, ls and the rest. Each one gets its words, and a
// context to work with (see context in sh.js). It returns text, or a number as its status, or nothing.
// Those that read something, or take their time, are generators.

import { IDLE, Jump, bad, esc, escapes, format, glob, line, norm, note, piece, rest, set, setEnd } from "./sh.js?v=2";

const KB = 1024, utf = new TextEncoder();
/** A size for people, like 31M. */
const human = (n) => { let k = 0; while (n >= 1000 && k < 4) { n /= KB; k++; } return (k && n < 9.95 ? n.toFixed(1) : Math.round(n)) + ["", "K", "M", "G", "T"][k]; };
const size = (s) => { const m = String(s).match(/^(\d+)([kKmMgG]?)B?$/) ?? bad(`${s}: bad number`); return +m[1] * KB ** " kmg".indexOf(m[2].toLowerCase() || " "); };
const seconds = (s) => { const m = String(s).match(/^(\d*\.?\d+|\d+\.)([smhd]?)$/) ?? bad(`${s}: bad number`); return +m[1] * { "": 1, s: 1, m: 60, h: 3600, d: 86400 }[m[2]]; };
const order = (a, b) => (a < b ? -1 : a > b ? 1 : 0), two = (n) => String(n).padStart(2, "0");

/** Takes the options out of a command's words. want: their letters, with : if one needs a value, + if it can have several, # for numbers like -5. first: stop at the first word. */
export function opts(a, want, first) {
  const o = {}, l = []; a = [...a];
  while (a.length) {
    const s = a.shift(); if (s === "--") { l.push(...a); break; } if (s[0] !== "-" || s === "-") { l.push(s); if (first) { l.push(...a); break; } continue; }
    if (s[1] === "-") { const [k, v = true] = s.slice(2).split(/=(.*)/s); o[k] = v; continue; } if (/^-\d+$/.test(s) && want.includes("#")) { o.n = s.slice(1); continue; }
    for (let i = 1; i < s.length; i++) { const c = s[i], at = want.indexOf(c), how = want[at + 1]; if (at < 0 || ":+#".includes(c)) bad(`-${c}: unknown option`); if (how !== ":" && how !== "+") { o[c] = true; continue; } const v = s.slice(i + 1) || (a.length ? a.shift() : bad(`-${c} needs a value`)); if (how === "+") (o[c] ??= []).push(v); else o[c] = v; break; }
  }
  return [o, l];
}

/** A regular expression the way grep and sed write it, as one of JavaScript's. ext: the kind where + and ( need no backslash. */
export function regex(s, ext, flags = "") {
  let r = "", i = 0, start = true;
  while (i < s.length) {
    const c = s[i]; let first = false;
    if (c === "[") { const e = setEnd(s, i); if (e < 0) bad("[ without a ]"); r += set(s.slice(i + 1, e).replace(/^!/, "\\!").replace(/\\n/g, "\n").replace(/\\t/g, "\t").replace(/\\!/, "!")); i = e + 1; }
    else if (c === "\\") {
      const n = s[i + 1] ?? bad("\\ at the end"); i += 2;
      if (!ext && "(){}|+?".includes(n)) { r += n; first = n === "(" || n === "|"; } else if (/[1-9]/.test(n)) r += `(?:\\${n})`; else if (n === "<") r += "\\b(?=\\w)"; else if (n === ">") r += "\\b(?!\\w)"; else r += /[bBwWsSnt]/.test(n) ? "\\" + n : esc(n);
    } else {
      i++; if (c === "^") { r += ext || start ? "^" : "\\^"; first = true; } else if (c === "$") r += ext || i === s.length || /^\\[)|]/.test(s.slice(i)) ? "$" : "\\$"; else if (c === "*") r += start ? "\\*" : "*"; else if (c === ".") r += "[^\\n]";
      else if (ext && "()|+?".includes(c)) { r += c; first = c === "(" || c === "|"; } else if (ext && c === "{" && /^\{\d+(,\d*)?\}/.test(s.slice(i - 1))) { const m = s.slice(i - 1).match(/^\{[\d,]+\}/)[0]; r += m; i += m.length - 1; } else r += esc(c);
    }
    start = first;
  }
  try { return new RegExp(r, flags + "u"); } catch { return bad(`${s}: bad pattern`); }
}

/** Goes through the lines of files, or of what is piped in. f gives back what to print, or false to stop. */
function* each(x, l, f) { const next = x.reader(l); for (let s; (s = yield* next()) !== null; ) { const t = f(s, next); if (t === false) break; if (t) x.out(t); } return next.bad; }
function* every(x, l) { const next = x.reader(l), out = []; for (let s; (s = yield* next()) !== null; ) out.push(s); return out; }
/** Runs f for each of the words, and goes on after a mistake. */
function each1(l, x, f) { let r = 0; for (const s of l) try { const t = f(s); if (typeof t === "string") x.out(t); } catch (e) { if (e instanceof Jump) throw e; x.err(e.message); r = 1; } return r; }

// ---------- files ----------

const about = (p, { fs }) => { const link = fs.link(p), q = link === undefined ? fs.get(p) : undefined, dir = link === undefined && !q && fs.dir(p); if (!q && !dir && link === undefined) return null; return { q, dir, link, n: q?.n ?? (dir ? 4096 : link.length), mode: (dir ? fs.get(p + "/")?.mode ?? 0o755 : q?.mode ?? (link === undefined ? 0o644 : 0o777)), at: q?.at ?? 1230768000000 }; };
const need = (s, x) => about(x.path(s), x) ?? bad(`${s}: No such file or directory`);
const rights = (i) => (i.link !== undefined ? "l" : i.dir ? "d" : i.q?.dev ?? "-") + [6, 3, 0].map((k) => [..."rwx"].map((c, j) => ((i.mode >> (k + 2 - j)) & 1 ? c : "-")).join("")).join("");
const day = (t) => { const d = new Date(t); return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())} ${two(d.getHours())}:${two(d.getMinutes())}`; };
const kids = (p, { fs }, all) => (fs.names(p) ?? []).filter((k) => all || k[0] !== ".").sort(order), join = (p, k) => (p.endsWith("/") ? p + k : `${p}/${k}`), last = (p) => p.replace(/(.)\/+$/, "$1").split("/").pop() || "/";
/** A file or folder and everything in it. Each: the name as it was typed, and the whole path. */
function* walk(s, x, depth = 0, follow = false) { const p = x.path(s); yield [s, p, depth]; if ((follow || x.fs.link(p) === undefined) && x.fs.dir(p)) for (const k of kids(p, x, true)) yield* walk(join(s, k), x, depth + 1); }
const weigh = (p, x) => { let n = 0; for (const [, q] of walk(p, x)) n += x.fs.link(q) === undefined ? x.fs.get(q)?.n ?? 0 : 0; return n; };
function* copy(a, x, cut) {
  const [o, l] = opts(a, "rRapfivndLPT"), { fs } = x; if (l.length < 2) bad("Needs a file and a place to put it"); const to = l.pop(), T = x.path(to), many = fs.dir(T); if (l.length > 1 && !many) bad(`${to}: Not a directory`); let r = 0;
  for (const s of l) {
    try {
      const p = x.path(s), i = need(s, x), at = many ? norm(last(p), T) : T; if (i.dir && !cut && !(o.r || o.R || o.a)) bad(`${s}: Is a directory (use -r)`); if ((at + "/").startsWith(p + "/")) bad(p === at ? `${s} and ${to} are the same file` : `${s}: Can’t go into itself`); if (o.n && about(at, x)) continue; if (!fs.dir(norm("..", at))) bad(`${to}: No such file or directory`);
      const n = weigh(p, x); if (n > 4e7 && !cut) yield Math.min(2.5, n / 4e8); if (cut && about(at, x)?.q) fs.drop(at);
      for (const [, q] of [...walk(p, x)]) { const go = at + q.slice(p.length), link = fs.link(q), k = fs.get(q); if (link !== undefined) fs.put(go, { n: link.length, ln: link }); else if (k) fs.put(go, { ...k, at: cut || o.p || o.a ? k.at : undefined }); else fs.put(go + "/", { ...fs.get(q + "/"), n: 0 }); if (o.v) x.out(`'${q}' -> '${go}'\n`); } if (cut) fs.drop(p);
    } catch (e) { if (e instanceof Jump) throw e; x.err(e.message); r = 1; }
  }
  return r;
}
function newMode(s, was, dir) { // 755, u+x, a=r
  if (/^[0-7]{1,4}$/.test(s)) return parseInt(s, 8) & 0o777;
  for (const q of s.split(",")) { const m = q.match(/^([ugoa]*)([-+=])([rwxXst]*)$/) ?? bad(`${s}: bad mode`), who = !m[1] || m[1].includes("a") ? "ugo" : m[1]; let v = 0; for (const w of who) for (const c of m[3]) v |= { r: 4, w: 2, x: 1, X: dir || was & 0o111 ? 1 : 0 }[c] << { u: 6, g: 3, o: 0 }[w]; const all = [...who].reduce((n, w) => n | (7 << { u: 6, g: 3, o: 0 }[w]), 0); was = m[2] === "+" ? was | v : m[2] === "-" ? was & ~v : (was & ~all) | v; }
  return was;
}
/** What differs between two lists of lines, as [" ", "-" or "+", line, line number in a, in b]. */
function compare(a, b) {
  const n = a.length, m = b.length; if (n * m > 4e6) bad("too long to compare"); const L = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1)); for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) L[i][j] = a[i] === b[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
  const out = []; let i = 0, j = 0; while (i < n || j < m) { if (i < n && j < m && a[i] === b[j]) out.push([" ", a[i], i++, j++]); else if (i < n && (j === m || L[i + 1][j] >= L[i][j + 1])) out.push(["-", a[i], i++, j]); else out.push(["+", b[j], i, j++]); } return out;
}

// ---------- checksums ----------

/** The bytes a sum is made of. What isn't text has none, so whatever is known about it stands in for them. */
export const raw = (q) => utf.encode(typeof q === "string" ? q : q.t ?? JSON.stringify(q, (k, v) => (v instanceof Map ? [...v] : k === "at" || k === "mode" ? undefined : v)));
function sum(kind, b) {
  const rol = (v, n) => (v << n) | (v >>> (32 - n)), big = kind !== "md5", n = b.length, w = new DataView(new ArrayBuffer(((n + 8) >> 6 << 6) + 64)); new Uint8Array(w.buffer).set(b); w.setUint8(n, 128); w.setUint32(w.byteLength - (big ? 4 : 8), n * 8, !big); w.setUint32(w.byteLength - (big ? 8 : 4), Math.floor(n / 2 ** 29), !big);
  let H, step;
  if (kind === "sha256") {
    const K = []; H = []; for (let p = 2; K.length < 64; p++) { let prime = true; for (let q = 2; q * q <= p; q++) if (p % q === 0) prime = false; if (!prime) continue; if (H.length < 8) H.push((Math.sqrt(p) * 2 ** 32) | 0); K.push((Math.cbrt(p) * 2 ** 32) | 0); }
    step = (M) => { for (let i = 16; i < 64; i++) { const p = M[i - 15], q = M[i - 2]; M[i] = (M[i - 16] + (rol(p, 25) ^ rol(p, 14) ^ (p >>> 3)) + M[i - 7] + (rol(q, 15) ^ rol(q, 13) ^ (q >>> 10))) | 0; } let [A, B, C, D, E, F, G, I] = H; for (let i = 0; i < 64; i++) { const t = (I + (rol(E, 26) ^ rol(E, 21) ^ rol(E, 7)) + ((E & F) ^ (~E & G)) + K[i] + M[i]) | 0, u = ((rol(A, 30) ^ rol(A, 19) ^ rol(A, 10)) + ((A & B) ^ (A & C) ^ (B & C))) | 0; [I, G, F, E, D, C, B, A] = [G, F, E, (D + t) | 0, C, B, A, (t + u) | 0]; } return [A, B, C, D, E, F, G, I]; };
  } else if (kind === "sha1") {
    H = [0x67452301, 0xefcdab89, 0x98badcfe, 0x10325476, 0xc3d2e1f0]; step = (M) => { for (let i = 16; i < 80; i++) M[i] = rol(M[i - 3] ^ M[i - 8] ^ M[i - 14] ^ M[i - 16], 1); let [A, B, C, D, E] = H; for (let i = 0; i < 80; i++) { const f = i < 20 ? ((B & C) | (~B & D)) + 0x5a827999 : i < 40 ? (B ^ C ^ D) + 0x6ed9eba1 : i < 60 ? ((B & C) | (B & D) | (C & D)) + 0x8f1bbcdc : (B ^ C ^ D) + 0xca62c1d6; [E, D, C, B, A] = [D, C, rol(B, 30), A, (rol(A, 5) + f + E + M[i]) | 0]; } return [A, B, C, D, E]; };
  } else {
    H = [0x67452301, 0xefcdab89, 0x98badcfe, 0x10325476]; const R = [[7, 12, 17, 22], [5, 9, 14, 20], [4, 11, 16, 23], [6, 10, 15, 21]];
    step = (M) => { let [A, B, C, D] = H; for (let i = 0; i < 64; i++) { const k = i >> 4, f = [(B & C) | (~B & D), (D & B) | (~D & C), B ^ C ^ D, C ^ (B | ~D)][k], g = [i, 5 * i + 1, 3 * i + 5, 7 * i][k] % 16; [A, D, C, B] = [D, C, B, (B + rol((A + f + Math.floor(Math.abs(Math.sin(i + 1)) * 2 ** 32) + M[g]) | 0, R[k][i % 4])) | 0]; } return [A, B, C, D]; };
  }
  for (let at = 0; at < w.byteLength; at += 64) { const M = []; for (let i = 0; i < 16; i++) M.push(w.getInt32(at + i * 4, !big)); step(M).forEach((v, i) => { H[i] = (H[i] + v) | 0; }); }
  return H.map((v) => { const s = (v >>> 0).toString(16).padStart(8, "0"); return big ? s : s.match(/../g).reverse().join(""); }).join("");
}
export const digest = (q) => sum("sha256", raw(q));
const sums = (kind) => function* (a, x) {
  const [o, l] = opts(a, "cbs"); let r = 0;
  if (o.c) { for (const s of yield* every(x, l)) { const m = s.match(/^([\da-f]+)\s+\*?(.+)$/); if (!m) continue; const q = x.fs.get(x.path(m[2])), good = q && sum(kind, raw(q)) === m[1]; x.out(`${m[2]}: ${good ? "OK" : "FAILED"}\n`); if (!good) r = 1; } return r; }
  for (const s of l.length ? l : ["-"]) try { let q = ""; if (s === "-") q = yield* rest(x.in); else { const w = x.open(s); q = x.fs.get(x.path(s)) ?? (yield* rest(w)); } x.out(`${sum(kind, raw(q))}  ${s}\n`); } catch (e) { if (e instanceof Jump) throw e; x.err(e.message); r = 1; } return r;
};

// ---------- sed ----------

function sedScript(src, ext, x) {
  let i = 0; const out = [], open = [], names = {}, skip = (re) => { while (i < src.length && re.test(src[i])) i++; }, upTo = (re) => { const from = i; while (i < src.length && !re.test(src[i])) i++; return src.slice(from, i).trim(); };
  const until = (d, re) => { let s = ""; for (; src[i] !== d; i++) { const c = src[i]; if (c === undefined) bad("it ends too early"); if (c === "\\") { const n = src[++i]; s += n === d ? n : "\\" + (n ?? ""); } else if (re && c === "[") { const e = setEnd(src, i); if (e < 0) s += c; else { s += src.slice(i, e + 1); i = e; } } else s += c; } i++; return s; };
  const addr = () => { const c = src[i]; if (/\d/.test(c)) { const n = +src.slice(i).match(/^\d+/)[0]; i += String(n).length; if (src[i] !== "~") return { n }; i++; const by = +src.slice(i).match(/^\d*/)[0]; skip(/\d/); return { n, by }; } if (c === "$") { i++; return { end: true }; } if (c === "/" || c === "\\") { if (c === "\\") i++; const d = src[i++], s = until(d, true), f = src.slice(i).match(/^[IM]*/)[0]; i += f.length; return { re: s && regex(s, ext, f.toLowerCase()) }; } return null; };
  for (;;) {
    skip(/[\s;]/); if (i >= src.length) break; if (src[i] === "#") { upTo(/\n/); continue; }
    const q = { a: addr() }; skip(/\s/); if (q.a && src[i] === ",") { i++; skip(/\s/); if (src[i] === "+") { i++; q.b = { more: +src.slice(i).match(/^\d*/)[0] }; skip(/\d/); } else q.b = addr() ?? bad("unexpected ,"); skip(/\s/); } if (src[i] === "!") { q.not = true; i++; skip(/[\s!]/); }
    const c = (q.c = src[i++]); if (c === undefined) bad("a command is missing"); out.push(q);
    if (c === "{") open.push(q); else if (c === "}") { (open.pop() ?? bad("unexpected }")).to = out.length; }
    else if (c === "s") { const d = src[i++], re = until(d, true); q.s = until(d); const f = src.slice(i).match(/^(?:[gpiIeMm]|\d+)*/)[0]; i += f.length; q.g = f.includes("g"); q.p = f.includes("p"); q.n = +(f.match(/\d+/)?.[0] ?? 1); q.re = re && regex(re, ext, "g" + (/[iI]/.test(f) ? "i" : "") + (/[mM]/.test(f) ? "m" : "")); if (src[i] === "w") { i++; q.w = x.create(upTo(/\n/)); } }
    else if (c === "y") { const d = src[i++], a = [...escapes(until(d))[0]], b = [...escapes(until(d))[0]]; if (a.length !== b.length) bad("y needs as many letters on both sides"); q.map = new Map(a.map((k, n) => [k, b[n]])); }
    else if ("aic".includes(c)) { skip(/[ \t]/); if (src[i] === "\\") { i++; skip(/[ \t]/); if (src[i] === "\n") i++; } let s = ""; for (; i < src.length && src[i] !== "\n"; i++) { if (src[i] === "\\") { i++; s += src[i] ?? ""; } else s += src[i]; } q.s = s + "\n"; }
    else if (c === ":") names[upTo(/[\n;]/)] = out.length; else if ("btT".includes(c)) q.to = upTo(/[\n;}]/); else if (c === "r") q.s = upTo(/\n/); else if (c === "w") { q.w = x.create(upTo(/\n/)); } else if ("qQ".includes(c)) q.n = +upTo(/[\n;}]/) || 0; else if (!"=dDpPnNhHgGxl".includes(c)) bad(`${c}: unknown command`);
    skip(/[ \t]/); if (i < src.length && !/[\s;}#]/.test(src[i]) && !"{:".includes(c)) bad(`unexpected ${src[i]}`);
  }
  if (open.length) bad("a } is missing"); for (const q of out) if ("btT".includes(q.c)) q.to = q.to ? names[q.to] ?? bad(`no label ${q.to}`) : out.length; return out;
}
function* sedRun(prog, next, x, out, quiet) {
  let hold = "", no = 0, now = yield* next(), nl = next.nl, re0 = null, s = "", late = []; const state = new Map(); let ahead = now === null ? null : yield* next(), nl2 = next.nl;
  const more = function* () { s = ahead; nl = nl2; no++; ahead = yield* next(); nl2 = next.nl; }, print = (t) => out(t + (ahead === null && !nl ? "" : "\n")), flush = () => { for (const f of late) out(f()); late = []; }, hits = (a) => (a.end ? ahead === null : a.re !== undefined ? (re0 = a.re || re0).test(s) : a.by !== undefined ? (a.by ? no >= a.n && (no - a.n) % a.by === 0 : no === a.n) : no === a.n);
  const on = (q) => { if (!q.a) return !q.not; let r; if (!q.b) r = hits(q.a); else if (state.has(q)) { const end = state.get(q); r = true; if (end !== null ? no >= end : hits(q.b)) state.delete(q); if (end !== null && no > end) r = false; } else if ((r = hits(q.a))) { const e = q.b.more !== undefined ? no + q.b.more : q.b.n ?? null; if (e === null || e > no) state.set(q, e); } return r !== !!q.not; };
  if (now === null) return 0; s = now; no = 1;
  for (let again = false; ; ) {
    let gone = false, hit = false;
    for (let k = 0; k < prog.length; k++) {
      const q = prog[k]; if (!on(q)) { if (q.c === "{") k = q.to - 1; continue; }
      switch (q.c) {
        case "s": {
          const re = (re0 = q.re || re0 || bad("no pattern yet")); let n = 0, did = false, end = -1; re.lastIndex = 0;
          const t = s.replace(re.global ? re : new RegExp(re.source, re.flags + "g"), (m, ...g) => { const at = g.find((v) => typeof v === "number"); if (!m && at === end) return ""; end = at + m.length; if (++n < q.n || (did && !q.g)) return m; did = true; let way = "", once = ""; const put = (v) => { if (way) v = way === "U" ? v.toUpperCase() : v.toLowerCase(); if (once && v) { v = (once === "u" ? v[0].toUpperCase() : v[0].toLowerCase()) + v.slice(1); once = ""; } return v; }; return q.s.replace(/\\([1-9]|[^])|&|[^\\&]+/g, (w, c) => { if (w === "&") return put(m); if (c === undefined) return put(w); if (/[1-9]/.test(c)) return put(typeof g[c - 1] === "string" ? g[c - 1] : ""); if ("ULE".includes(c)) { way = c === "E" ? "" : c; return ""; } if (c === "u" || c === "l") { once = c; return ""; } return put({ n: "\n", t: "\t" }[c] ?? c); }); });
          if (did) { s = t; hit = true; if (q.p) print(s); q.w?.write(s + "\n"); } break;
        }
        case "y": s = [...s].map((c) => q.map.get(c) ?? c).join(""); break; case "p": print(s); break; case "P": out(s.split("\n")[0] + "\n"); break; case "=": out(no + "\n"); break; case "l": out(s.replace(/\\/g, "\\\\").replace(/\t/g, "\\t") + "$\n"); break;
        case "d": gone = true; k = prog.length; break; case "D": { const e = s.indexOf("\n"); gone = true; if (e >= 0) { s = s.slice(e + 1); again = true; } k = prog.length; break; }
        case "h": hold = s; break; case "H": hold += "\n" + s; break; case "g": s = hold; break; case "G": s += "\n" + hold; break; case "x": [s, hold] = [hold, s]; break;
        case "n": if (!quiet) print(s); flush(); if (ahead === null) return 0; yield* more(); break; case "N": { flush(); if (ahead === null) { if (!quiet) print(s); return 0; } const was = s; yield* more(); s = was + "\n" + s; break; }
        case "a": late.push(() => q.s); break; case "i": out(q.s); break; case "c": gone = true; if (!q.b || q.not || !state.has(q)) out(q.s); k = prog.length; break; case "r": late.push(() => x.fs.get(x.path(q.s))?.t ?? ""); break; case "w": q.w.write(s + "\n"); break;
        case "b": k = q.to - 1; break; case "t": if (hit) { hit = false; k = q.to - 1; } break; case "T": if (!hit) k = q.to - 1; hit = false; break; case "q": if (!quiet) print(s); flush(); return q.n; case "Q": return q.n;
      }
    }
    if (!gone && !quiet) print(s); flush(); if (again) { again = false; continue; } if (ahead === null) return 0; yield* more();
  }
}

// ---------- awk ----------

class Seen { constructor(s, n) { this.s = s; this.n = n; } toString() { return this.s; } } // text that was read, and looks like a number
const NUMBER = /^\s*[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?\s*$/, seen = (s) => (NUMBER.test(s) ? new Seen(s, +s) : s);
const num = (v) => (typeof v === "number" ? v : v instanceof Seen ? v.n : v === undefined ? 0 : parseFloat(String(v).match(/^\s*[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?/)?.[0] ?? "0"));
const WORDS = new Set("BEGIN END function func if else while for do break continue next nextfile exit return delete in getline print printf".split(" "));
function awk(src, x) { // the text of a program, as functions
  const T = []; { let i = 0, m; const re = /[ \t\r]+|\\\r?\n|#[^\n]*|(\n)|("(?:\\[^]|[^"\\])*")|(0[xX][\da-fA-F]+|(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?)|([A-Za-z_]\w*)(\()?|(\*\*=|\*\*|&&|\|\||>>|\+\+|--|!~|[-+*/%^=!<>]=|[^])/y; while (i < src.length) { const t = T.at(-1), value = t && (t.k === "num" || t.k === "str" || t.k === "name" || t.k === "re" || /^(\)|\]|\$|\+\+|--)$/.test(t.v)) && !WORDS.has(t.v); if (src[i] === "/" && !value) { let s = "", in1 = false; for (i++; ; i++) { const c = src[i]; if (c === undefined || c === "\n") bad("a / is missing"); if (c === "\\") { s += src[i + 1] === "/" ? "/" : c + src[i + 1]; i++; continue; } if (c === "[" && !in1) { const e = setEnd(src, i); if (e > 0) { s += src.slice(i, e + 1); i = e; continue; } } if (c === "/") break; s += c; } i++; T.push({ k: "re", v: s }); continue; } re.lastIndex = i; m = re.exec(src); i = re.lastIndex; if (m[1]) T.push({ k: "op", v: "\n" }); else if (m[2]) T.push({ k: "str", v: escapes(m[2].slice(1, -1).replace(/\\\//g, "/"))[0] }); else if (m[3]) T.push({ k: "num", v: +m[3] }); else if (m[4]) { T.push({ k: WORDS.has(m[4]) ? "word" : m[5] ? "fn" : "name", v: m[4] }); if (m[5]) T.push({ k: "op", v: "(" }); } else if (m[6]) T.push({ k: "op", v: m[6] === "**" ? "^" : m[6] === "**=" ? "^=" : m[6] }); } }
  const G = new Map(Object.entries({ FS: " ", OFS: " ", ORS: "\n", RS: "\n", NF: 0, NR: 0, FNR: 0, SUBSEP: "\x1c", CONVFMT: "%.6g", OFMT: "%.6g", RSTART: 0, RLENGTH: -1, FILENAME: "" })), fns = new Map(), cache = new Map(), files = new Map(), pipes = new Map(), sources = new Map();
  let i = 0, F = [""], L = null, params = [], steps = 0, seed = 1, reads = false, ret; const A = {};
  const str = (v, f = "CONVFMT") => (typeof v === "number" ? (Number.isInteger(v) && Math.abs(v) < 1e30 ? String(BigInt(v)) : show(String(G.get(f)), [v])) : v === undefined ? "" : String(v)), truth = (v) => (v instanceof Seen ? v.n !== 0 : typeof v === "number" ? v !== 0 : !!v);
  const show = (f, a) => format(f, a, { str, num: (v) => num(v), chr: (v) => (typeof v === "number" || v instanceof Seen ? String.fromCodePoint(num(v) || 0) : str(v).slice(0, 1)) });
  const pat = (v) => { const s = str(v); if (!cache.has(s)) cache.set(s, regex(s, true)); return cache.get(s); }, tick = () => { if (++steps > 3e6) bad("gave up after three million steps"); };
  const cut = (s, fs) => (fs === " " ? s.trim().split(/[ \t\n]+/).filter((q) => q) : s === "" ? [] : fs === "" ? [...s] : fs.length === 1 && fs !== "\\" ? s.split(fs) : s.split(new RegExp(pat(fs).source.replace(/\((?!\?)/g, "(?:"), "u")));
  const fields = (s) => { F = [s, ...cut(s, str(G.get("FS")))]; G.set("NF", F.length - 1); }, rebuild = () => { F[0] = F.slice(1).join(str(G.get("OFS"))); };
  const field = (n) => (n < 0 ? bad("no such field") : F[n] === undefined ? undefined : seen(F[n])), putField = (n, v) => { const s = str(v); if (!n) fields(s); else { while (F.length <= n) F.push(""); F[n] = s; G.set("NF", F.length - 1); rebuild(); } return v; };
  const getVar = (k) => (L && k in L ? L[k] : G.get(k)), setVar = (k, v) => { if (L && k in L) L[k] = v; else { G.set(k, v); if (k === "NF") { F.length = num(v) + 1; for (let q = 1; q < F.length; q++) F[q] ??= ""; rebuild(); } } return v; };
  const table = (k) => { let m = getVar(k); if (!(m instanceof Map)) { if (m !== undefined) bad(`${k} isn’t an array`); m = new Map(); setVar(k, m); } return m; }, lend = (k) => ({ lent: k }), compare1 = (a, b) => ((typeof a !== "string" && typeof b !== "string") ? num(a) - num(b) : order(str(a), str(b)));
  // ----- reading the program -----
  const is = (v) => T[i]?.v === v && T[i].k !== "str" && T[i].k !== "re", eat = (v) => is(v) && !!++i, oops = () => bad(`syntax error${T[i] ? ` at ${T[i].v === "\n" ? "the end of a line" : T[i].v}` : ""}`), want = (v) => { if (!eat(v)) oops(); }, nl = () => { while (is("\n")) i++; }, ends = () => { while (is("\n") || is(";")) i++; };
  const right = (e) => { if (!e.set) oops(); return e; }; // something that can be assigned to
  const make = (get, more) => Object.assign(get, more);
  function expr(o = {}) {
    const a = cond(o), m = T[i]?.k === "op" && T[i].v.match(/^([-+*/%^]?)=$/); if (!m || is("==")) return a; right(a); i++; nl(); const b = expr(o), f = MATH[m[1]]; return m[1] ? () => a.set(f(num(a()), num(b()))) : () => a.set(b());
  }
  const MATH = { "+": (a, b) => a + b, "-": (a, b) => a - b, "*": (a, b) => a * b, "/": (a, b) => (b ? a / b : bad("division by zero")), "%": (a, b) => (b ? a % b : bad("division by zero")), "^": (a, b) => a ** b };
  function cond(o) { const c = either(o); if (!eat("?")) return c; nl(); const a = expr(o); nl(); want(":"); nl(); const b = expr(o); return () => (truth(c()) ? a() : b()); }
  function either(o) { let a = also(o); while (eat("||")) { nl(); const p = a, b = also(o); a = () => (truth(p()) || truth(b()) ? 1 : 0); } return a; }
  function also(o) { let a = among(o); while (eat("&&")) { nl(); const p = a, b = among(o); a = () => (truth(p()) && truth(b()) ? 1 : 0); } return a; }
  function among(o) { let a = match(o); while (!o.noIn && is("in")) { i++; const p = a, k = T[i++].v; a = () => (table(k).has(str(p())) ? 1 : 0); } return a; }
  function match(o) { let a = rel(o); while (is("~") || is("!~")) { const not = T[i++].v === "!~", p = a, b = rel(o), re = b.re ? () => b.re : () => pat(b()); a = () => (re().test(str(p())) !== not ? 1 : 0); } return a; }
  function rel(o) {
    let a = concat(o); const s = T[i]?.k === "op" ? T[i].v : ""; if (/^(<|<=|==|!=|>=)$/.test(s) || (s === ">" && !o.print)) { i++; const b = concat(o); return { "<": () => +(compare1(a(), b()) < 0), "<=": () => +(compare1(a(), b()) <= 0), "==": () => +(compare1(a(), b()) === 0), "!=": () => +(compare1(a(), b()) !== 0), ">": () => +(compare1(a(), b()) > 0), ">=": () => +(compare1(a(), b()) >= 0) }[s]; }
    while (is("|") && T[i + 1]?.v === "getline") { i += 2; a = getline(null, a); } return a;
  }
  const begins = () => { const t = T[i]; return t && (/^(num|str|re|name|fn)$/.test(t.k) || (t.k === "op" && /^([$!(]|-|\+|\+\+|--)$/.test(t.v))); };
  function concat(o) { let a = plus(o); while (begins() && !is("+") && !is("-") && !(o.noIn && is("in"))) { const p = a, b = plus(o); a = () => str(p()) + str(b()); } return a; }
  function plus(o) { let a = times(o); while (is("+") || is("-")) { const f = MATH[T[i++].v], p = a, b = times(o); a = () => f(num(p()), num(b())); } return a; }
  function times(o) { let a = unary(o); while (is("*") || is("/") || is("%")) { const f = MATH[T[i++].v], p = a, b = unary(o); a = () => f(num(p()), num(b())); } return a; }
  function unary(o) { if (eat("!")) { const a = unary(o); return () => (truth(a()) ? 0 : 1); } if (eat("-")) { const a = unary(o); return () => -num(a()); } if (eat("+")) { const a = unary(o); return () => num(a()); } return power(o); }
  function power(o) { const a = after(o); if (!eat("^")) return a; const b = is("-") || is("!") || is("+") ? unary(o) : power(o); return () => num(a()) ** num(b()); }
  function after(o) { for (const [s, n] of [["++", 1], ["--", -1]]) if (eat(s)) { const a = right(one(o)); return () => a.set(num(a()) + n); } const a = one(o); if (a.set) for (const [s, n] of [["++", 1], ["--", -1]]) if (eat(s)) return () => { const v = num(a()); a.set(v + n); return v; }; return a; }
  function getline(file, cmd) {
    const into = T[i]?.k === "name" || is("$") ? right(one({})) : null; if (!cmd && eat("<")) file = concat({}); if (!file && !cmd) reads = true;
    return () => { let q; if (file || cmd) { const k = str((file ?? cmd)()); if (!sources.has(k)) { let f; if (cmd) { const l = []; hurry(x.run(["sh", "-c", k], [x.in, { write: (s) => l.push(s) }, ...x.io.slice(2)])); f = l.join(""); } else try { f = hurry(rest(x.open(k))) ?? ""; } catch { return -1; } sources.set(k, f.split("\n")); if (f.endsWith("\n") || !f) sources.get(k).pop(); } const l = sources.get(k); if (!l.length) return 0; q = l.shift(); } else { q = A.more(); if (q === null) return 0; } if (!file) G.set("NR", num(G.get("NR")) + 1); if (into) into.set(seen(q)); else fields(q); return 1; };
  }
  const hurry = (g) => { for (let k = 0; k < 1e5; k++) { const r = g.next(); if (r.done) return r.value; } return bad("that takes too long here"); }; // awk itself can’t wait
  const args = () => { const l = []; nl(); while (!eat(")")) { l.push(expr()); nl(); if (!eat(",")) { want(")"); break; } nl(); } return l; };
  function one(o) {
    const t = T[i]; if (!t) oops(); i++;
    if (t.k === "num" || t.k === "str") return () => t.v; if (t.k === "re") { const re = regex(t.v, true); return make(() => (re.test(F[0]) ? 1 : 0), { re }); }
    if (t.k === "op" && t.v === "$") { const n = is("++") || is("--") || is("-") ? unary(o) : one(o); return make(() => field(num(n())), { set: (v) => putField(num(n()), v) }); }
    if (t.k === "op" && t.v === "(") { nl(); const l = [expr()]; while (eat(",")) { nl(); l.push(expr()); } nl(); want(")"); if (l.length > 1) { if (o.print && !is("in")) return make(() => bad("a list isn’t a value"), { list: l }); want("in"); const k = T[i++].v; return () => (table(k).has(l.map((q) => str(q())).join(str(G.get("SUBSEP")))) ? 1 : 0); } return () => l[0](); }
    if (t.v === "getline" && t.k === "word") return getline(); if (t.k === "op" && t.v === "-") { const a = one(o); return () => -num(a()); }
    if (t.k === "fn") { want("("); const l = args(); if (Object.hasOwn(CALLS, t.v)) return CALLS[t.v](l); return () => { const f = fns.get(t.v) ?? bad(`${t.v}: no such function`); tick(); const was = L, next = {}; f.p.forEach((k, n) => { next[k] = l[n]?.(); if (l[n]?.id !== undefined && next[k] === undefined) next[k] = lend(l[n].id); }); if (++A.deep > 400) bad("too many functions inside each other"); L = next; ret = undefined; try { f.b(); } finally { L = was; A.deep--; } const v = ret; ret = undefined; return v; }; }
    if (t.k !== "name") { i--; oops(); } if (t.v === "length") return () => [...F[0]].length;
    if (eat("[")) { const l = [expr()]; while (eat(",")) l.push(expr()); want("]"); const k = () => l.map((q) => str(q())).join(str(G.get("SUBSEP"))); return make(() => { const m = table(t.v), q = k(); if (!m.has(q)) m.set(q, undefined); return m.get(q); }, { set: (v) => { table(t.v).set(k(), v); return v; }, table: t.v, key: k }); }
    return make(() => getVar(t.v), { set: (v) => setVar(t.v, v), id: t.v });
  }
  const swap = (all) => (l) => { const re = l[0].re ? () => l[0].re : () => pat(l[0]()), to = l[1], on = l[2] ?? make(() => F[0], { set: (v) => putField(0, v) }); return () => { let n = 0; const s = str(on()), w = str(to()), t = s.replace(new RegExp(re().source, all ? "gu" : "u"), (m) => { n++; return w.replace(/\\\\|\\&|&/g, (q) => (q === "&" ? m : q === "\\&" ? "&" : "\\")); }); if (n) on.set(t); return n; }; };
  const math1 = (f) => (l) => () => f(num(l[0]?.())), rand = () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32; };
  const CALLS = {
    length: ([a]) => () => { if (!a) return [...F[0]].length; const v = a(); return v instanceof Map ? v.size : [...str(v)].length; }, substr: ([s, m, n]) => () => { const q = [...str(s())], from = Math.round(num(m())), to = n ? from + Math.round(num(n())) : Infinity; return q.slice(Math.max(0, from - 1), Math.max(0, to - 1)).join(""); }, index: ([a, b]) => () => str(a()).indexOf(str(b())) + 1,
    split: ([s, a, f]) => () => { const l = cut(str(s()), f?.re ? f.re.source : f ? str(f()) : str(G.get("FS"))), m = table(a.id); m.clear(); l.forEach((q, k) => m.set(String(k + 1), seen(q))); return l.length; }, sub: swap(false), gsub: swap(true), match: ([s, r]) => () => { const m = str(s()).match(r.re ?? pat(r())); G.set("RSTART", m ? m.index + 1 : 0); G.set("RLENGTH", m ? m[0].length : -1); return m ? m.index + 1 : 0; },
    sprintf: ([f, ...l]) => () => show(str(f()), l.map((q) => q())), tolower: ([s]) => () => str(s()).toLowerCase(), toupper: ([s]) => () => str(s()).toUpperCase(), int: math1(Math.trunc), sqrt: math1(Math.sqrt), exp: math1(Math.exp), log: math1(Math.log), sin: math1(Math.sin), cos: math1(Math.cos), atan2: ([a, b]) => () => Math.atan2(num(a()), num(b())), rand: () => rand, srand: ([a]) => () => { const was = A.seed ?? 0; A.seed = seed = a ? num(a()) : Math.floor(Date.now() / 1000); return was; },
    system: ([a]) => () => hurry(x.run(["sh", "-c", str(a())])), close: ([a]) => () => { const k = str(a()); sources.delete(k); files.delete(k); if (pipes.has(k)) { hurry(A.pour(k)); pipes.delete(k); } return 0; }, fflush: () => () => 0,
  };
  // What a statement gives back: 1 break, 2 continue, 3 next, 4 exit, 5 return, 6 next file.
  function block() { nl(); if (!eat("{")) return statement(); const l = []; for (ends(); !eat("}"); ends()) { if (!T[i]) oops(); l.push(statement()); } return () => { for (const f of l) { const r = f(); if (r) return r; } return 0; }; }
  const over = () => { if (!is("}") && T[i] && !eat(";") && !eat("\n")) oops(); };
  function statement() {
    const t = T[i]; if (is("{")) return block(); if (eat(";")) return () => 0; if (t.k !== "word" || t.v === "getline") { const e = expr(); over(); return () => { e(); return 0; }; } i++;
    switch (t.v) {
      case "if": { want("("); const c = expr(); want(")"); const a = block(), from = i; ends(); let b = null; if (eat("else")) b = block(); else i = from; return () => (truth(c()) ? a() : b ? b() : 0); }
      case "while": { want("("); const c = expr(); want(")"); if (eat(";")) return () => { while (truth(c())) tick(); return 0; }; const b = block(); return () => { while (truth(c())) { tick(); const r = b(); if (r === 1) break; if (r > 2) return r; } return 0; }; }
      case "do": { const b = block(); ends(); want("while"); want("("); const c = expr(); want(")"); over(); return () => { do { tick(); const r = b(); if (r === 1) break; if (r > 2) return r; } while (truth(c())); return 0; }; }
      case "for": {
        want("("); if (T[i]?.k === "name" && T[i + 1]?.v === "in" && T[i + 3]?.v === ")") { const v = T[i].v, k = T[i + 2].v; i += 4; const b = block(); return () => { for (const q of [...table(k).keys()]) { tick(); setVar(v, seen(q)); const r = b(); if (r === 1) break; if (r > 2) return r; } return 0; }; }
        const a = is(";") ? null : expr(); want(";"); nl(); const c = is(";") ? null : expr(); want(";"); nl(); const z = is(")") ? null : expr(); want(")"); const b = eat(";") ? () => 0 : block(); return () => { for (a?.(); !c || truth(c()); z?.()) { tick(); const r = b(); if (r === 1) break; if (r > 2) return r; } return 0; };
      }
      case "break": over(); return () => 1; case "continue": over(); return () => 2; case "next": over(); return () => 3; case "nextfile": over(); return () => 6; case "exit": { const e = begins() ? expr() : null; over(); return () => { if (e) A.status = num(e()); return 4; }; } case "return": { const e = begins() ? expr() : null; over(); return () => { ret = e?.(); return 5; }; }
      case "delete": { const e = one({}); over(); return () => { if (e.table) table(e.table).delete(e.key()); else table(e.id).clear(); return 0; }; }
      case "print": case "printf": {
        let l = []; if (begins()) { l.push(expr({ print: true })); while (eat(",")) { nl(); l.push(expr({ print: true })); } if (l.length === 1 && l[0].list) l = l[0].list; } let to = null, how = ""; if (is(">") || is(">>") || is("|")) { how = T[i++].v; to = concat({}); } over();
        return () => { const s = t.v === "printf" ? show(str(l[0]()), l.slice(1).map((q) => q())) : (l.length ? l.map((q) => str(q(), "OFMT")).join(str(G.get("OFS"))) : F[0]) + str(G.get("ORS")); if (!to) x.out(s); else { const k = str(to()); if (how === "|") pipes.set(k, (pipes.get(k) ?? "") + s); else { if (!files.has(k)) files.set(k, x.create(k, how === ">>")); files.get(k).write(s); } } return 0; };
      }
    }
    return oops();
  }
  const P = { begin: [], main: [], end: [] }; A.deep = 0; A.status = 0;
  for (ends(); T[i]; ends()) {
    if (eat("function") || eat("func")) { const n = T[i++].v, p = []; want("("); while (!eat(")")) { p.push(T[i++].v); nl(); eat(","); nl(); } fns.set(n, { p, b: block() }); continue; }
    if (eat("BEGIN")) { P.begin.push(block()); continue; } if (eat("END")) { P.end.push(block()); continue; }
    const q = { a: is("{") ? null : expr() }; if (eat(",")) { nl(); q.b = expr(); } q.do = is("{") ? block() : () => { x.out(F[0] + str(G.get("ORS"))); return 0; }; P.main.push(q);
  }
  return Object.assign(A, { P, G, fields, seen, str, num, truth, pipes, reads: () => reads, first: () => { L = null; }, *pour(k) { yield* x.run(["sh", "-c", k], [{ *read() { const s = pipes.get(k); pipes.set(k, ""); return s || null; } }, ...x.io.slice(1)]); } });
}
function* awkRun(a, x) {
  const [o, l] = opts(a, "F:v+f+", true); let own = null; for (const p of o.f ?? []) own = (own === null ? "" : own + "\n") + (yield* rest(x.open(p))); const src = own ?? l.shift() ?? bad("Needs a program"), A = awk(src, x), { P, G, truth } = A, set1 = (s) => { const [k, v] = s.split(/=(.*)/s); G.set(k, A.seen(escapes(v)[0])); };
  if (o.F !== undefined) G.set("FS", o.F === "t" ? "\t" : escapes(o.F)[0]); for (const s of o.v ?? []) set1(s); G.set("ENVIRON", new Map([...x.S.vars].filter(([, q]) => q.x).map(([k, q]) => [k, A.seen(String(q.v ?? ""))]))); G.set("ARGC", l.length + 1); G.set("ARGV", new Map(["awk", ...l].map((s, k) => [String(k), A.seen(s)])));
  let r = 0; for (const f of P.begin) { r = f(); if (r === 4) break; }
  if (r !== 4 && (P.main.length || P.end.length)) {
    const q = l.length ? [...l] : ["-"]; let f = null, any = false; const open = () => { for (;;) { if (!q.length) { if (any) return false; q.push("-"); } const s = q.shift(); if (/^[A-Za-z_]\w*=/.test(s)) { set1(s); continue; } any = true; try { f = x.open(s); G.set("FILENAME", s === "-" ? "" : s); G.set("FNR", 0); return true; } catch (e) { x.err(e.message); A.status = 2; } } };
    const record = function* () { for (;;) { while (x.io[1].full) yield IDLE; if (!f && !open()) return null; const rs = A.str(G.get("RS")); if (rs === "" || rs.length > 1) { f.all ??= (yield* rest(f)).replace(rs ? /\n$/ : /^\n+|\n+$/g, "").split(rs ? regex(rs, true) : /\n\n+/).filter((s, k, m) => s || m.length > 1); if (f.all.length) return f.all.shift(); f = null; continue; } const s = yield* line(f, rs); if (s === null) { f = null; continue; } return s.endsWith(rs) ? s.slice(0, -1) : s; } };
    let kept = null; if (A.reads()) { kept = []; for (let s; (s = yield* record()) !== null; ) kept.push(s); } A.more = () => kept?.shift() ?? null; const on = new Set(); let n = 0;
    for (;;) {
      const s = kept ? kept.shift() ?? null : yield* record(); if (s === null) break; if (!(++n % 200)) yield 0; G.set("NR", A.num(G.get("NR")) + 1); G.set("FNR", A.num(G.get("FNR")) + 1); A.fields(s); r = 0;
      for (const p of P.main) { if (p.b) { if (!on.has(p)) { if (!truth(p.a())) continue; on.add(p); } if (truth(p.b())) on.delete(p); } else if (p.a && !truth(p.a())) continue; r = p.do(); if (r > 2) break; } if (r === 4) break; if (r === 6) f = null;
    }
  }
  A.first(); for (const f of r === 4 && !P.end.length ? [] : P.end) if (f() === 4) break; for (const k of A.pipes.keys()) yield* A.pour(k); return A.status;
}

// ---------- the programs ----------

const egrep = (want) => function* (a, x) {
  const [o, l] = opts(a, "ivcnlLoqrRwxEFPsHhaze+f:A:B:C:m:"), { fs } = x; if (want) o[want] = true; const p = o.e ?? (o.f ? (yield* rest(x.open(o.f))).replace(/\n$/, "").split("\n") : [l.shift() ?? bad("Needs something to look for", 2)]), deep = o.r || o.R; let r = 1, wrong = 0;
  const one = p.flatMap((s) => s.split("\n")).map((s) => { const t = o.F ? esc(s) : o.P ? s : regex(s, o.E).source; return o.x ? `^(?:${t})$` : o.w ? `(?:\\b(?=\\w)|\\B(?!\\w))(?:${t})(?!\\w)` : t; }).join("|"), re = new RegExp(one, o.i ? "iu" : "u"), all = new RegExp(one, o.i ? "giu" : "gu");
  let files = l.length ? l : [deep ? "." : "-"]; if (deep) files = files.flatMap((s) => (s === "-" ? s : [...walk(s, x, 0, true)].filter(([, q]) => fs.get(q)).map(([n]) => n.replace(/^\.\//, "")))); const name = (o.H || deep || files.length > 1) && !o.h, A = +(o.A ?? o.C ?? 0), B = +(o.B ?? o.C ?? 0), lit = o.color && o.color !== "never" && (o.color === "always" || x.io[1].tty);
  for (const s of files) {
    const next = x.reader([s]), who = s === "-" ? "(standard input)" : s, head = (n, c) => (name ? who + c : "") + (o.n ? n + c : ""); let n = 0, hits = 0, late = 0, was = 0; const back = [];
    if (s !== "-" && !fs.get(x.path(s)) && fs.dir(x.path(s))) { if (!o.s) x.err(`${s}: Is a directory`); wrong = 2; continue; }
    for (let t; (t = yield* next()) !== null; ) {
      n++; const hit = re.test(t) !== !!o.v; if (!hit) { if (late > 0 && !o.c && !o.l && !o.q && !o.L) { late--; was = n; x.out(head(n, "-") + t + "\n"); } else if (B) { back.push(t); if (back.length > B) back.shift(); } continue; } hits++; r = 0; if (o.q) return 0; if (o.l || o.L) break;
      if (!o.c) { if ((A || B) && was && was < n - back.length - 1) x.out("--\n"); back.forEach((q, k) => x.out(head(n - back.length + k, "-") + q + "\n")); back.length = 0; if (o.o) { if (!o.v) for (const [m] of t.matchAll(all)) if (m) x.out(head(n, ":") + m + "\n"); } else x.out(head(n, ":") + (lit ? t.replace(all, (m) => (m ? `\x1b[1;31m${m}\x1b[m` : m)) : t) + "\n"); late = A; was = n; } if (o.m && hits >= +o.m) break;
    }
    if (next.bad) wrong = 2; if (o.c) x.out((name ? who + ":" : "") + hits + "\n"); if ((o.l && hits) || (o.L && !hits)) x.out(who + "\n");
  }
  return wrong || r;
};

const ends = (f) => function* (a, x) { const l = a.filter((s) => s[0] !== "-"); if (!l.length) return f(yield* rest(x.in)); for (const s of l) { const q = x.fs.get(x.path(s)) ?? bad(`${s}: No such file or directory`); if (q.t !== undefined) x.fs.put(x.path(s), { ...q, ...note(f(q.t)), at: undefined }); } };

// ---------- bc ----------
/** A calculator. A number is { v, s }: all of its digits as a whole number, and how many of them are behind the point. */
function* bcRun(a, x) {
  const [o, l] = opts(a, "lqsw"), vars = new Map(), TEN = (n) => 10n ** BigInt(n), ONE = { v: 1n, s: 0 }; let scale = o.l ? 20 : 0, to = 10, from = 10, T = [], i = 0;
  const cut = (n, s) => (n.s === s ? n : { v: n.s < s ? n.v * TEN(s - n.s) : n.v / TEN(n.s - s), s }), whole = (n) => Number(cut(n, 0).v), less = (n, m) => OPS["-"](n, m).v < 0n, abs = (v) => (v < 0n ? -v : v), yes = (b) => ({ v: b ? 1n : 0n, s: 0 }), size = (v) => v.toString(16).length, fits = (n) => { if (n > 2e5) bad("that number is too long"); }; // it would stop the page
  const OPS = {
    "+": (n, m) => { const s = Math.max(n.s, m.s); return { v: cut(n, s).v + cut(m, s).v, s }; }, "-": (n, m) => OPS["+"](n, { v: -m.v, s: m.s }), "*": (n, m) => fits(size(n.v) + size(m.v)) ?? cut({ v: n.v * m.v, s: n.s + m.s }, Math.min(n.s + m.s, Math.max(scale, n.s, m.s))),
    "/": (n, m) => (m.v ? { v: (n.v * TEN(scale + m.s)) / (m.v * TEN(n.s)), s: scale } : bad("division by zero")), "%": (n, m) => { const q = OPS["/"](n, m), s = Math.max(scale + m.s, n.s); return OPS["-"](cut(n, s), cut({ v: q.v * m.v, s: q.s + m.s }, s)); },
    "^": (n, m) => { const k = whole(m); fits(Math.abs(k) * (size(n.v) - (abs(n.v) < 2n ? 2 : 0))); const r = { v: n.v ** BigInt(Math.abs(k)), s: n.s * Math.abs(k) }; return k < 0 ? OPS["/"](ONE, r) : cut(r, Math.min(r.s, Math.max(scale, n.s))); },
    "==": (n, m) => yes(!OPS["-"](n, m).v), "!=": (n, m) => yes(OPS["-"](n, m).v), "<": (n, m) => yes(less(n, m)), ">": (n, m) => yes(less(m, n)), "<=": (n, m) => yes(!less(m, n)), ">=": (n, m) => yes(!less(n, m)),
  };
  const root = (v) => { if (v < 2n) return v; let r = 1n << BigInt((v.toString(2).length + 1) >> 1); for (;;) { const q = (r + v / r) >> 1n; if (q >= r) return r; r = q; } };
  // sine, cosine, arc tangent, logarithm and e^x, as sums of ever smaller pieces, with a few more digits than asked for
  const deep = (f) => (n) => { const p = scale + 15, U = TEN(p), mul = (q, r) => (q * r) / U; return cut({ v: f(cut(n, p).v, U, mul), s: p }, scale); }, sums = (t, k, next, step) => { let r = 0n; for (; t; t = next(t)) { r += t / BigInt(k); k += step; } return r; };
  const atan = (v, U, mul) => { for (let k = 0; k < 3; k++) v = (v * U) / (U + root(U * U + v * v)); const q = mul(v, v); return 8n * sums(v, 1, (t) => -mul(t, q), 2); }, exp = (v, U, mul) => { if (v > 20000n * U) bad("that number is too long"); let k = 0n; for (let q = abs(v); q > U / 8n; q >>= 1n) k++; const w = v / (1n << k); let t = U, r = 0n; for (let n = 1n; t; n++) { r += t; t = mul(t, w) / n; } for (; k; k--) r = mul(r, r); return r; };
  const ln = (v, U, mul) => { if (v <= 0n) bad("logarithm of zero or less"); let k = BigInt((size(v) - size(U)) * 4); v = k < 0n ? v << -k : v >> k; while (v > (3n * U) / 2n) { v >>= 1n; k++; } while (v < (3n * U) / 4n) { v <<= 1n; k--; } const at = (y) => { const q = mul(y, y); return 2n * sums(y, 1, (t) => mul(t, q), 2); }; return at(((v - U) * U) / (v + U)) + k * at(U / 3n); };
  const sin = (v, U, mul) => { const turn = 8n * atan(U, U, mul); v %= turn; const q = mul(v, v); let t = v, r = 0n; for (let n = 1n; t; n++) { r += t; t = -mul(t, q) / (2n * n * (2n * n + 1n)); } return r; };
  const FN = { sqrt: (n) => { const s = Math.max(scale, n.s); return n.v < 0n ? bad("square root of something below zero") : { v: root(cut(n, 2 * s).v), s }; }, length: (n) => ({ v: BigInt(abs(n.v).toString().length), s: 0 }), scale: (n) => ({ v: BigInt(n.s), s: 0 }), a: deep(atan), e: deep(exp), l: deep(ln), s: deep(sin), c: deep((v, U, mul) => sin(v + 2n * atan(U, U, mul), U, mul)) };
  const number = (s) => { const [p, q = ""] = s.split("."); if (from === 10 && /^[\d.]+$/.test(s)) return { v: BigInt(p + q || "0"), s: q.length }; let v = 0n; for (const c of p) v = v * BigInt(from) + BigInt(parseInt(c, 16)); return { v, s: 0 }; };
  const show = (n) => { if (!n.v) return "0"; const t = (to === 10 ? abs(n.v) : abs(cut(n, 0).v)).toString(to).toUpperCase().padStart(n.s + 1, "0"), s = (n.v < 0n ? "-" : "") + (n.s && to === 10 ? t.slice(0, -n.s).replace(/^0$/, "") + "." + t.slice(-n.s) : t.replace(/^0+(?=.)/, "")); return s.length > 70 ? s.match(/.{1,69}/g).join("\\\n") : s; };
  const own = { scale: [() => scale, (n) => { scale = Math.min(Math.max(whole(n), 0), 2000); }], ibase: [() => from, (n) => { from = Math.min(Math.max(whole(n), 2), 16); }], obase: [() => to, (n) => { to = Math.min(Math.max(whole(n), 2), 36); }] }, load = (k) => (own[k] ? { v: BigInt(own[k][0]()), s: 0 } : k === "last" ? vars.get(".") ?? yes(0) : vars.get(k) ?? yes(0)), store = (k, n) => { if (own[k]) own[k][1](n); else vars.set(k, n); return n; };
  const LEVEL = [["==", "!=", "<", ">", "<=", ">="], ["+", "-"], ["*", "/", "%"]], eat = (s) => T[i] === s && !!++i, fail = () => bad("parse error");
  const change = () => { const k = T[i], s = T[i + 1]; if (/^[a-z]\w*$/.test(k ?? "") && /^[-+*/%^]?=$/.test(s ?? "")) { i += 2; const n = change(); return store(k, s === "=" ? n : OPS[s[0]](load(k), n)); } return level(0); };
  const level = (k) => { if (k === LEVEL.length) return power(); let n = level(k + 1); while (LEVEL[k].includes(T[i])) { const s = T[i++]; n = OPS[s](n, level(k + 1)); } return n; }, power = () => { const n = minus(); return eat("^") ? OPS["^"](n, power()) : n; }, minus = () => { if (!eat("-")) return atom(); const n = minus(); return { v: -n.v, s: n.s }; };
  const atom = () => { const k = T[i++]; if (k === "(") { const n = change(); if (!eat(")")) fail(); return n; } if (/^[\d.A-F]/.test(k ?? "")) return number(k); if (!/^[a-z]/.test(k ?? "")) return fail(); if (T[i] === "(" && Object.hasOwn(FN, k)) { i++; const n = change(); if (!eat(")")) fail(); return FN[k](n); } if (/^(if|while|for|define|auto|return)$/.test(k)) bad(`${k}: only sums here`); const n = load(k); for (const s of ["++", "--"]) if (eat(s)) store(k, OPS[s[0]](n, ONE)); return n; };
  const next = x.reader(l); for (let s; (s = yield* next()) !== null; ) {
    while (s.endsWith("\\")) s = s.slice(0, -1) + ((yield* next()) ?? ""); try {
      for (T = s.replace(/#.*|\/\*.*?\*\//g, "").match(/"[^"]*"|\d*\.\d+|[\dA-F]+\.?|[a-z]\w*|\+\+|--|[-+*/%^=!<>]=|\S/g) ?? [], i = 0; i < T.length; ) { if (eat(";")) continue; if (T[i] === "quit" || T[i] === "halt") return 0; if (T[i][0] === '"') { x.out(T[i++].slice(1, -1)); continue; } const plain = /^[-+*/%^]?=$/.test(T[i + 1] ?? ""), n = change(); if (!plain) { vars.set(".", n); x.out(show(n) + "\n"); } if (i < T.length && T[i] !== ";") fail(); }
    } catch (e) { if (e.constructor !== Error) throw e; x.err(e.message); } yield 0;
  }
}

export const TOOLS = {
  // text
  *cat(a, x) {
    const [o, l] = opts(a, "nbsevtAuET"); let n = 0, was = "x", r = 0; if (Object.keys(o).some((k) => k !== "u")) return yield* each(x, l, (s, f) => { if (o.s && !s && !was) return ""; was = s; const t = o.A || o.t || o.T ? s.replace(/\t/g, "^I") : s; return (o.b ? (s ? `${String(++n).padStart(6)}\t` : "") : o.n ? `${String(++n).padStart(6)}\t` : "") + t + (o.A || o.e || o.E ? "$" : "") + (f.nl ? "\n" : ""); });
    for (const s of l.length ? l : ["-"]) try { const f = x.open(s); for (let q; (q = yield* piece(f)) !== null; ) yield* x.say(q); } catch (e) { if (e instanceof Jump) throw e; x.err(e.message); r = 1; } return r;
  },
  *tac(a, x) { return (yield* every(x, a)).reverse().map((s) => s + "\n").join(""); }, *rev(a, x) { return yield* each(x, a, (s) => [...s].reverse().join("") + "\n"); },
  *head(a, x) {
    const [o, l] = opts(a, "n:c:qv#"); let r = 0;
    for (const [k, s] of (l.length ? l : ["-"]).entries()) try {
      if ((l.length > 1 || o.v) && !o.q) x.out(`${k ? "\n" : ""}==> ${s} <==\n`); if (o.c) { let n = size(o.c); const f = x.open(s); while (n > 0) { const q = yield* piece(f); if (q === null) break; if (typeof q !== "string") { x.out({ ...q, n: Math.min(n, q.n) }); break; } x.out(q.slice(0, n)); f.buf = q.slice(n); n -= q.length; } continue; }
      const n = +(o.n ?? 10), next = x.reader([s]); if (Number.isNaN(n)) bad(`${o.n}: bad number`); if (n < 0) { x.out((yield* every(x, [s])).slice(0, n).map((t) => t + "\n").join("")); continue; } for (let i = 0; i < n; i++) { const t = yield* next(); if (t === null) break; x.out(t + (next.nl ? "\n" : "")); } r = next.bad || r;
    } catch (e) { if (e instanceof Jump) throw e; x.err(e.message); r = 1; } return r;
  },
  *tail(a, x) {
    const [o, l] = opts(a, "n:c:fFqv#"); let r = 0;
    for (const [k, s] of (l.length ? l : ["-"]).entries()) try {
      if (l.length > 1 && !o.q) x.out(`${k ? "\n" : ""}==> ${s} <==\n`); if (o.c) { const t = yield* rest(x.open(s)); x.out(o.c[0] === "+" ? t.slice(+o.c - 1) : t.slice(-size(o.c.replace("-", "")))); continue; }
      const n = String(o.n ?? 10), next = x.reader([s]); if (n[0] === "+") { for (let i = 1, t; (t = yield* next()) !== null; i++) if (i >= +n) x.out(t + (next.nl ? "\n" : "")); } else { const keep = []; for (let t; (t = yield* next()) !== null; ) { keep.push(t + (next.nl ? "\n" : "")); if (keep.length > Math.abs(n)) keep.shift(); } x.out(keep.join("")); } r = next.bad || r;
    } catch (e) { if (e instanceof Jump) throw e; x.err(e.message); r = 1; }
    if (o.f || o.F) { const p = x.path(l[0] ?? bad("-f needs a file")); let had = x.fs.get(p)?.t?.length ?? 0; for (;;) { yield 0.2; const t = x.fs.get(p)?.t ?? ""; if (t.length > had) x.out(t.slice(had)); had = t.length; } } return r;
  },
  *wc(a, x) {
    const [o, l] = opts(a, "lwcmL"), all = !Object.keys(o).length, sum = [0, 0, 0], one = Object.keys(o).length === 1; let r = 0; const row = (c, s) => c.filter((n, k) => all || [o.l, o.w, o.c || o.m][k]).map((n) => (one ? n : String(n).padStart(7))).join(" ") + (s ? " " + s : "") + "\n";
    for (const s of l.length ? l : ["-"]) try { let n = 0, t = ""; const f = x.open(s); for (let q; (q = yield* piece(f)) !== null; ) { if (typeof q === "string") { t += q; n += o.m ? q.length : utf.encode(q).length; } else n += q.n; } const c = [t.match(/\n/g)?.length ?? 0, t.match(/\S+/g)?.length ?? 0, n]; c.forEach((v, k) => { sum[k] += v; }); x.out(row(c, l.length ? s : "")); } catch (e) { if (e instanceof Jump) throw e; x.err(e.message); r = 1; } if (l.length > 1) x.out(row(sum, "total")); return r;
  },
  *cut(a, x) {
    const [o, l] = opts(a, "f:d:c:b:snD"), by = o.f ?? o.c ?? o.b ?? bad("Needs -f or -c"), d = o.d ?? "\t", part = by.split(",").map((s) => { const m = s.match(/^(\d*)(-?)(\d*)$/); if (!m || !(m[1] || m[3])) bad(`${s}: bad list`); return [+m[1] || 1, m[2] ? +m[3] || Infinity : +m[1]]; }), on = (_, k) => part.some(([p, q]) => k + 1 >= p && k + 1 <= q) !== !!o.complement;
    return yield* each(x, l, (s) => (o.f === undefined ? [...s].filter(on).join("") + "\n" : !s.includes(d) ? (o.s ? "" : s + "\n") : s.split(d).filter(on).join(o["output-delimiter"] ?? d) + "\n"));
  },
  *tr(a, x) {
    const [o, [p = bad("Needs a set"), q]] = opts(a, "dscCt"), full = (s) => { const t = escapes(s)[0], l = []; for (let i = 0; i < t.length; i++) { const m = t.slice(i).match(/^\[:\w+:\]/); if (m) { const re = new RegExp(set(m[0])); for (let c = 0; c < 128; c++) if (re.test(String.fromCharCode(c))) l.push(String.fromCharCode(c)); i += m[0].length - 1; } else if (t[i + 1] === "-" && i + 2 < t.length) { for (let c = t.charCodeAt(i); c <= t.charCodeAt(i + 2); c++) l.push(String.fromCharCode(c)); i += 2; } else l.push(t[i]); } return l; };
    const A = full(p), B = q === undefined ? [] : full(q), not = o.c || o.C, at = new Map(A.map((c, k) => [c, k])), has = (c) => at.has(c) !== !!not, one = new Set(q === undefined || (!o.d && !B.length) ? [] : B); let was = ""; if (q === undefined && !o.d && !o.s) bad("Needs two sets"); const tight = (c) => (q === undefined ? has(c) : one.has(c));
    for (let s; (s = yield* piece(x.in)) !== null; ) { if (typeof s !== "string") continue; let t = ""; for (const c of s) { if (o.d && has(c)) continue; const k = !o.d && q !== undefined && has(c) ? (not ? B.at(-1) : B[Math.min(at.get(c), B.length - 1)]) : c; if (o.s && k === was && tight(k)) continue; was = k; t += k; } yield* x.say(t); }
  },
  *sort(a, x) {
    const [o, l] = opts(a, "rnuhfbVcgk+t:o:RsdiMz"), rows = yield* every(x, l), keys = (o.k ?? []).map((s) => { const m = s.match(/^(\d+)(?:\.(\d+))?([a-zA-Z]*)(?:,(\d+)(?:\.(\d+))?([a-zA-Z]*))?$/) ?? bad(`${s}: bad key`), f = m[3] + (m[6] ?? ""); return { a: +m[1], ac: +m[2] || 1, b: m[4] ? +m[4] : 0, bc: +m[5] || 0, f }; });
    const pick = (s, k) => { const l = o.t !== undefined ? s.split(o.t) : s.match(/\s*\S+/g) ?? [], j = o.t ?? ""; let t = l.slice(k.a - 1, k.b || undefined).join(j); if (k.ac > 1) t = t.slice(k.ac - 1); if (k.b && k.bc) t = t.slice(0, t.length - ((l[k.b - 1] ?? "").length - k.bc)); return t; };
    const by = (p, q, f) => { const has = (c) => (f ? f.includes(c) : !!o[c]); if (has("b") || has("n") || has("h")) { p = p.trimStart(); q = q.trimStart(); } if (has("n") || has("g")) return (parseFloat(p) || 0) - (parseFloat(q) || 0); if (has("h")) { const v = (s) => (parseFloat(s) || 0) * KB ** " KMGT".indexOf(s.match(/[\d.]+([KMGT])/i)?.[1].toUpperCase() ?? " "); return v(p) - v(q); } if (has("V")) { const P = p.match(/\d+|\D+/g) ?? [], Q = q.match(/\d+|\D+/g) ?? []; for (let i = 0; i < Math.max(P.length, Q.length); i++) { const r = /^\d/.test(P[i]) && /^\d/.test(Q[i]) ? P[i] - Q[i] : order(P[i] ?? "", Q[i] ?? ""); if (r) return r; } return 0; } if (has("f")) { p = p.toUpperCase(); q = q.toUpperCase(); } if (has("d")) { p = p.replace(/[^\w\s]/g, ""); q = q.replace(/[^\w\s]/g, ""); } return order(p, q); };
    const cmp = (p, q) => { if (!keys.length) return by(p, q) * (o.r ? -1 : 1); for (const k of keys) { const r = by(pick(p, k), pick(q, k), k.f.replace("r", "")) * (k.f ? (k.f.includes("r") ? -1 : 1) : o.r ? -1 : 1); if (r) return r; } return 0; };
    if (o.c) { for (let i = 1; i < rows.length; i++) if (cmp(rows[i - 1], rows[i]) > 0) { x.err(`-:${i + 1}: disorder: ${rows[i]}`); return 1; } return 0; } if (o.R) rows.sort(() => Math.random() - 0.5); else rows.sort((p, q) => cmp(p, q) || (o.s || o.u ? 0 : order(p, q) * (o.r ? -1 : 1)));
    const t = (o.u ? rows.filter((s, i) => !i || cmp(rows[i - 1], s)) : rows).map((s) => s + "\n").join(""); if (!o.o) return t; x.create(o.o).write(t);
  },
  *uniq(a, x) { const [o, l] = opts(a, "cduif:s:w:"), out = l[1] ? x.create(l[1]) : null, key = (s) => { if (o.f) s = s.replace(new RegExp(`^(?:\\s*\\S+){${o.f}}`), ""); if (o.s) s = s.slice(+o.s); if (o.w) s = s.slice(0, +o.w); return o.i ? s.toLowerCase() : s; }, next = x.reader(l.slice(0, 1)); let was = null, n = 0; const put = () => { if (was !== null && !(o.d && n < 2) && !(o.u && n > 1)) (out ?? { write: x.out }).write((o.c ? `${String(n).padStart(7)} ` : "") + was + "\n"); }; for (let s; (s = yield* next()) !== null; ) { if (was !== null && key(s) === key(was)) n++; else { put(); was = s; n = 1; } } put(); return next.bad; },
  *nl(a, x) { const [o, l] = opts(a, "b:w:s:n:v:"); let n = +(o.v ?? 1) - 1; return yield* each(x, l, (s) => (s || o.b === "a" ? `${String(++n).padStart(+(o.w ?? 6))}${o.s ?? "\t"}${s}\n` : " ".repeat(+(o.w ?? 6) + 1) + "\n")); },
  *fold(a, x) { const [o, l] = opts(a, "w:sb#"), w = +(o.w ?? o.n ?? 80); return yield* each(x, l, (s) => { let t = ""; while (s.length > w) { const e = o.s ? s.lastIndexOf(" ", w - 1) + 1 || w : w; t += s.slice(0, e) + "\n"; s = s.slice(e); } return t + s + "\n"; }); },
  *paste(a, x) { const [o, l] = opts(a, "d:s"), d = escapes(o.d ?? "\t")[0]; if (o.s) { for (const s of l.length ? l : ["-"]) x.out((yield* every(x, [s])).reduce((t, q, k) => (k ? t + d[(k - 1) % d.length] : "") + q, "") + "\n"); return 0; } const f = (l.length ? l : ["-"]).map((s) => x.reader([s])); for (;;) { const row = []; for (const next of f) row.push(yield* next()); if (row.every((s) => s === null)) return 0; x.out(row.reduce((t, q, k) => (k ? t + d[(k - 1) % d.length] : "") + (q ?? ""), "") + "\n"); } },
  *tee(a, x) { const [o, l] = opts(a, "ai"), f = l.map((s) => x.create(s, o.a)); for (let q; (q = yield* piece(x.in)) !== null; ) { for (const w of f) w.write(q); yield* x.say(q); } },
  *seq(a, x) { const o = {}; while (/^-[swf]/.test(a[0] ?? "")) { const s = a.shift(); if (s[1] === "w") o.w = true; else o[s[1]] = s.slice(2) || a.shift(); } const v = a.map((s) => (NUMBER.test(s) || s === "inf" ? s : bad(`${s}: bad number`))), [p, by, q] = v.length === 1 ? ["1", "1", v[0]] : v.length === 2 ? [v[0], "1", v[1]] : v.length === 3 ? v : bad("Needs a number"), dots = Math.max(...[p, by].map((s) => s.split(".")[1]?.length ?? 0)), to = q === "inf" ? Infinity : +q, w = o.w ? Math.max(...[p, q].map((s) => (+s).toFixed(dots).length)) : 0; if (!+by) bad("the step can’t be 0"); let s = "", k = 0; for (let n = +p; +by > 0 ? n <= to + 1e-9 : n >= to - 1e-9; n = +p + ++k * by) { s += (s || k ? o.s ?? "\n" : "") + (o.f ? format(o.f, [n], PLAIN) : n.toFixed(dots).padStart(w, "0")); if (k % 200 === 199) { yield* x.say(s); s = ""; yield 0; } } return s || k ? s + "\n" : ""; },
  *comm(a, x) {
    const [o, l] = opts(a, "123"), [p, q] = [0, 1].map((k) => x.reader([l[k] ?? bad("Needs two files")])), put = (k, s) => { if (!o[k]) x.out("\t".repeat([1, 2, 3].filter((n) => n < k && !o[n]).length) + s + "\n"); };
    let s = yield* p(), t = yield* q(); while (s !== null || t !== null) if (t === null || (s !== null && s < t)) { put(1, s); s = yield* p(); } else if (s === null || t < s) { put(2, t); t = yield* q(); } else { put(3, s); s = yield* p(); t = yield* q(); } return p.bad || q.bad;
  },
  *shuf(a, x) { const [o, l] = opts(a, "n:i:e"), [p, q] = (o.i ?? "").split("-").map(Number); if (o.i && !(q >= p && q - p < 1e6)) bad(`${o.i}: bad range`); const s = o.i ? Array.from({ length: q - p + 1 }, (_, k) => String(p + k)) : o.e ? l : yield* every(x, l); for (let k = s.length - 1; k > 0; k--) { const j = Math.floor(Math.random() * (k + 1)); [s[k], s[j]] = [s[j], s[k]]; } return s.slice(0, +(o.n ?? s.length)).map((t) => t + "\n").join(""); },
  *expand(a, x) { const [o, l] = opts(a, "t:"), w = +(o.t ?? 8); return yield* each(x, l, (s) => { let t = ""; for (const c of s) t += c === "\t" ? " ".repeat(w - (t.length % w)) : c; return t + "\n"; }); },
  *column(a, x) { const [o, l] = opts(a, "ts:o:"), r = (yield* every(x, l)).filter((s) => s.trim()).map((s) => (o.s ? s.split(new RegExp(set(o.s))) : s.trim().split(/\s+/))), w = []; for (const q of r) q.forEach((s, k) => { w[k] = Math.max(w[k] ?? 0, s.length); }); return r.map((q) => q.map((s, k) => (k < q.length - 1 ? s.padEnd(w[k]) : s)).join(o.o ?? "  ") + "\n").join(""); },
  dos2unix: ends((s) => s.replace(/\r\n/g, "\n")), unix2dos: ends((s) => s.replace(/\r?\n/g, "\r\n")),
  *yes(a, x) { const s = (a.join(" ") || "y") + "\n"; for (;;) { yield* x.say(s.repeat(20)); yield 0; } }, grep: egrep(""), egrep: egrep("E"), fgrep: egrep("F"), awk: awkRun,
  *sed(a, x) {
    let inside = null; a = a.filter((s) => { const m = s.match(/^(-[nErs]*)i(.*)$/) ?? s.match(/^(--in-place)=?(.*)$/); if (!m) return true; inside = m[2]; if (m[1] !== "-" && m[1][1] !== "-") a.push(m[1]); return false; }).concat(a.filter((s, k) => k && /^-[nErs]+i/.test(s)).map((s) => s.replace(/i.*/, ""))); const [o, l] = opts(a, "nErse+f+z"); let src = (o.e ?? []).join("\n"); for (const p of o.f ?? []) src += (src && "\n") + (yield* rest(x.open(p))); if (!o.e && !o.f) src = l.shift() ?? bad("Needs a script"); if (/^#n\n/.test(src)) o.n = true; const ext = o.E || o.r || o["regexp-extended"], quiet = o.n || o.quiet || o.silent;
    if (inside === null) { const next = x.reader(l), r = yield* sedRun(sedScript(src, ext, x), next, x, x.out, quiet); return r || next.bad; }
    let r = 0; for (const s of l) { const p = x.path(s), q = x.fs.get(p); if (!q) { x.err(`${s}: No such file or directory`); r = 1; continue; } if (q.t === undefined) continue; const out = []; yield* sedRun(sedScript(src, ext, x), x.reader([s]), x, (t) => out.push(t), quiet); if (inside) x.fs.put(p + inside, q); x.fs.put(p, { ...note(out.join("")), mode: q.mode }); } return r;
  },
  *xargs(a, x) {
    const [o, l] = opts(a, "n:I:0rtd:L:P:", true), cmd = l.length ? l : ["echo"], t = yield* rest(x.in), all = o.I || o.L ? t.split("\n").filter((s) => s.trim()) : o["0"] ? t.split("\0").filter((s) => s) : o.d !== undefined ? t.replace(/\n$/, "").split(escapes(o.d)[0]) : [...t.matchAll(/(?:"[^"]*"|'[^']*'|\\[^]|[^\s"'\\])+/g)].map(([s]) => s.replace(/"([^"]*)"|'([^']*)'|\\([^])/g, (m, p, q, c) => p ?? q ?? c)); if (!all.length && (o.r || o.I)) return 0; let r = 0;
    const go = function* (w) { if (o.t) x.err(w.join(" ")); if (yield* x.run(w, [{ *read() { return null; } }, ...x.io.slice(1)])) r = 123; }; if (o.I) { for (const s of all) yield* go(cmd.map((c) => c.replaceAll(o.I, s.trim()))); return r; } const n = +(o.n ?? o.L ?? 0) || Math.max(1, all.length); for (let i = 0; i < Math.max(1, all.length); i += n) yield* go([...cmd, ...all.slice(i, i + n)]); return r;
  },
  // numbers and names
  expr(a, x) {
    let i = 0; const whole = (s) => (/^-?\d+$/.test(s) ? BigInt(s) : bad("not a number", 2)), fail = () => bad("syntax error", 2), chain = (ops, next, f) => () => { let v = next(); while (ops.includes(a[i])) { const s = a[i++]; v = f(s, v, next()); } return v; };
    const one = () => { const s = a[i++]; if (s === undefined) fail(); if (s === "(") { const v = or(); if (a[i++] !== ")") fail(); return v; } if (s === "length" && i < a.length) return String([...one()].length); if (s === "substr") { const [t, p, n] = [one(), +one(), +one()]; return p > 0 ? t.substr(p - 1, n) : ""; } if (s === "index") { const t = one(), c = one(); return String([...t].findIndex((q) => c.includes(q)) + 1); } if (s === "match") return fit(one(), one()); return s; }, fit = (s, p) => { const m = s.match(regex("^" + p.replace(/^\^/, ""), false)); return p.includes("\\(") ? m?.[1] ?? "" : String(m?.[0].length ?? 0); };
    const colon = chain([":"], one, (s, p, q) => fit(p, q)), mul = chain(["*", "/", "%"], colon, (s, p, q) => { const A = whole(p), B = whole(q); if (s !== "*" && !B) bad("division by zero", 2); return String(s === "*" ? A * B : s === "/" ? A / B : A % B); }), add = chain(["+", "-"], mul, (s, p, q) => String(s === "+" ? whole(p) + whole(q) : whole(p) - whole(q)));
    const rel = chain(["=", "==", "!=", "<", "<=", ">", ">="], add, (s, p, q) => { const n = /^-?\d+$/.test(p) && /^-?\d+$/.test(q), c = n ? Number(BigInt(p) - BigInt(q)) : order(p, q); return { "=": c === 0, "==": c === 0, "!=": c !== 0, "<": c < 0, "<=": c <= 0, ">": c > 0, ">=": c >= 0 }[s] ? "1" : "0"; }), no = (s) => s === "" || s === "0", and = chain(["&"], rel, (s, p, q) => (no(p) || no(q) ? "0" : p)), or = chain(["|"], and, (s, p, q) => (no(p) ? (no(q) ? "0" : q) : p)); const v = or(); if (i < a.length) fail(); x.out(v + "\n"); return no(v) ? 1 : 0;
  },
  basename(a) { const [o, [p = bad("Needs a name"), end = "", ...more]] = opts(a, "as:"), f = (s, e) => { const n = last(s); return (e && n !== e && n.endsWith(e) ? n.slice(0, -e.length) : n) + "\n"; }; return o.a || o.s ? [p, end, ...more].filter((s) => s).map((s) => f(s, o.s)).join("") : f(p, end); }, dirname: (a) => a.map((s) => { const p = s.replace(/(.)\/+$/, "$1"), k = p.lastIndexOf("/"); return (k < 0 ? "." : p.slice(0, k).replace(/\/+$/, "") || "/") + "\n"; }).join(""),
  date(a) {
    const [o, l] = opts(a, "ud:r:D:"), t = o.d ? (o.d[0] === "@" ? new Date(o.d.slice(1) * 1000) : new Date(o.d.length < 11 ? o.d + "T00:00" : o.d)) : new Date(); if (Number.isNaN(+t)) bad(`${o.d}: bad date`); const u = o.u, g = (k) => t[`get${u ? "UTC" : ""}${k}`](), h = g("Hours"), name = (k) => t.toLocaleDateString("en-US", { ...k, ...(u ? { timeZone: "UTC" } : {}) }), zone = () => (u ? "UTC" : t.toLocaleTimeString("en-US", { timeZoneName: "short" }).split(" ").pop()), off = u ? 0 : -t.getTimezoneOffset();
    const P = { Y: () => g("FullYear"), m: () => two(g("Month") + 1), d: () => two(g("Date")), H: () => two(h), M: () => two(g("Minutes")), S: () => two(g("Seconds")), y: () => two(g("FullYear") % 100), C: () => two(Math.floor(g("FullYear") / 100)), B: () => name({ month: "long" }), b: () => name({ month: "short" }), h: () => name({ month: "short" }), A: () => name({ weekday: "long" }), a: () => name({ weekday: "short" }), e: () => String(g("Date")).padStart(2), j: () => String(Math.floor((Date.UTC(g("FullYear"), g("Month"), g("Date")) - Date.UTC(g("FullYear"), 0, 0)) / 864e5)).padStart(3, "0"), s: () => Math.floor(t / 1000), N: () => String(t % 1000).padStart(3, "0") + "000000", p: () => (h < 12 ? "AM" : "PM"), I: () => two(h % 12 || 12), l: () => String(h % 12 || 12).padStart(2), k: () => String(h).padStart(2), Z: zone, z: () => (off < 0 ? "-" : "+") + two(Math.floor(Math.abs(off) / 60)) + two(Math.abs(off) % 60), u: () => g("Day") || 7, w: () => g("Day"), n: () => "\n", t: () => "\t", "%": () => "%" };
    const f = (s) => s.replace(/%-?([a-zA-Z%])/g, (m, c) => { const w = { T: "%H:%M:%S", D: "%m/%d/%y", F: "%Y-%m-%d", R: "%H:%M", c: "%a %b %e %H:%M:%S %Y", x: "%m/%d/%y", X: "%H:%M:%S", r: "%I:%M:%S %p" }[c]; const v = w ? f(w) : P[c] ? String(P[c]()) : m; return m[1] === "-" ? v.replace(/^[0 ](?=.)/, "") : v; }); return f(l[0]?.[0] === "+" ? l[0].slice(1) : "%a %b %e %H:%M:%S %Z %Y") + "\n";
  },
  *sleep(a) { if (!a.length) bad("Needs a number"); yield a.reduce((n, s) => n + seconds(s), 0); }, *usleep([n = "0"]) { yield +n / 1e6 || 0; },
  *timeout(a, x) { const [, [t = bad("Needs a time"), ...l]] = opts(a, "s:k:", true), end = x.now() + seconds(t), g = x.run(l); try { for (;;) { const r = g.next(); if (r.done) return r.value; const left = end - x.now(); if (left <= 0) return 124; yield Math.min(left, r.value === IDLE ? 0.05 : r.value); } } finally { g.return(); } },
  *watch(a, x) { const [o, l] = opts(a, "n:t", true); for (;;) { x.out(`\x1b[H\x1b[2J${o.t ? "" : `Every ${+(o.n ?? 2)}s: ${l.join(" ")}\n\n`}`); yield* x.run(["sh", "-c", l.join(" ")]); yield Math.max(0.1, +(o.n ?? 2)); } },
  *env(a, x) { const S = x.S, was = new Map(S.vars); try { if (a[0] === "-i" || a[0] === "-") { a.shift(); S.vars = new Map([["PATH", S.vars.get("PATH")]]); } while (a[0] === "-u") { a.shift(); S.vars.delete(a.shift()); } while (/^\w+=/.test(a[0] ?? "")) { const [k, v] = a.shift().split(/=(.*)/s); S.vars.set(k, { v, x: true }); } if (a.length) return yield* x.run(a); return [...S.vars].filter(([, q]) => q.x && typeof q.v === "string").map(([k, q]) => `${k}=${q.v}\n`).join(""); } finally { S.vars = was; } }, printenv: ([k], x) => { if (!k) return [...x.S.vars].filter(([, q]) => q.x && typeof q.v === "string").map(([n, q]) => `${n}=${q.v}\n`).join(""); return x.S.vars.get(k)?.x ? x.value(k) + "\n" : 1; },
  *nohup(a, x) { return yield* x.run(a); }, *setsid(a, x) { return yield* x.run(opts(a, "cdw", true)[1]); }, groups: () => "root\n", arch: () => "aarch64\n", *nice(a, x) { return yield* x.run(opts(a, "n:#", true)[1]); }, which(a, x) { let r = 0; for (const s of a.filter((q) => q[0] !== "-")) { const p = x.where(s); if (p) x.out(p + "\n"); else r = 1; } return r; }, tty: (a, x) => (x.in.tty ? "/dev/pts/0\n" : (x.out("not a tty\n"), 1)), nproc: () => "8\n", whoami: () => "root\n", hostname: () => "localhost\n", clear: () => "\x1b[H\x1b[2J", reset: () => "\x1b[H\x1b[2J", sync: () => 0, fsync: () => 0,
  *factor(a, x) { for (const s of a.length ? a : (yield* every(x, [])).flatMap((q) => q.trim().split(/\s+/))) { let n = /^\d+$/.test(s) && +s <= 2 ** 53 ? +s : bad(`${s}: bad number`), k = 0; const l = []; for (let p = 2; p * p <= n; p += p > 2 ? 2 : 1) { if (!(++k % 20000)) yield 0; while (n % p === 0) { l.push(p); n /= p; } } x.out(`${s}:${[...l, ...(n > 1 ? [n] : [])].map((q) => " " + q).join("")}\n`); } },
  cal(a) {
    const t = new Date(), y = +(a.at(-1) ?? t.getFullYear()), one = (m) => { const s = `${new Date(y, m, 1).toLocaleDateString("en-US", { month: "long" })} ${y}`, l = [...Array(new Date(y, m, 1).getDay()).fill("  "), ...Array.from({ length: new Date(y, m + 1, 0).getDate() }, (_, k) => String(k + 1).padStart(2))]; return `${" ".repeat((20 - s.length) >> 1)}${s}\nSu Mo Tu We Th Fr Sa\n${l.join(" ").match(/.{1,21}/g).map((q) => q.trimEnd()).join("\n")}\n`; };
    if (!(y >= 100 && y < 10000) || (a.length > 1 && !(+a[0] >= 1 && +a[0] <= 12))) bad("Needs a month and a year"); return a.length === 1 ? Array.from({ length: 12 }, (_, m) => one(m)).join("\n") : one(a.length ? a[0] - 1 : t.getMonth());
  }, bc: bcRun,
  // files
  tree(a, x) {
    const [o, l] = opts(a, "adfL:"), { fs } = x; let n = 0, m = 0; const blue = (s, on) => (on && x.io[1].tty ? `\x1b[1;34m${s}\x1b[m` : s);
    const go = (p, pre, deep) => { const k = kids(p, x, o.a).filter((s) => !o.d || fs.dir(join(p, s))); k.forEach((s, i) => { const q = join(p, s), to = fs.link(q), dir = fs.dir(q), end = i === k.length - 1; if (dir) n++; else m++; x.out(`${pre}${end ? "└" : "├"}── ${blue(s, dir)}${to === undefined ? "" : ` -> ${to}`}\n`); if (dir && to === undefined && !(deep >= +o.L)) go(q, pre + (end ? "    " : "│   "), deep + 1); }); };
    for (const s of l.length ? l : ["."]) { if (!fs.dir(x.path(s))) bad(`${s}: No such directory`); x.out(blue(s, true) + "\n"); go(x.path(s), "", 1); } x.out(`\n${n} folder${n === 1 ? "" : "s"}, ${m} file${m === 1 ? "" : "s"}\n`);
  },
  ls(a, x) {
    const [o, l] = opts(a, "laA1RdhSrtFpCinogsHLkcuq"), { fs } = x, screen = x.io[1].tty, W = +(x.value("COLUMNS") ?? 80); let r = 0, said = 0;
    const paint = (s, i) => (screen ? (i.link !== undefined ? `\x1b[36m${s}\x1b[m` : i.dir ? `\x1b[1;34m${s}\x1b[m` : i.q?.zip ? `\x1b[31m${s}\x1b[m` : i.mode & 0o111 ? `\x1b[32m${s}\x1b[m` : s) : s), tail = (i) => (i.dir && (o.F || o.p) ? "/" : o.F && i.link !== undefined ? "@" : o.F && i.mode & 0o111 && !i.dir ? "*" : ""), short = (n) => (o.h || screen ? human(n) : String(n));
    const show = (rows) => { // each: a name, and what is known about it
      rows.sort(([p, i], [q, j]) => (o.S ? j.n - i.n : o.t ? j.at - i.at : 0) || order(p, q)); if (o.r) rows.reverse();
      if (o.l || o.n || o.o || o.g) { const w = Math.max(0, ...rows.map(([, i]) => short(i.n).length)); for (const [s, i] of rows) x.out(`${rights(i)} ${screen ? "" : "1 root root "}${short(i.n).padStart(w)} ${screen ? "" : day(i.at) + " "}${paint(s, i)}${i.link !== undefined ? " -> " + i.link : tail(i)}\n`); return; }
      if (!screen || o["1"]) { for (const [s, i] of rows) x.out(paint(s, i) + tail(i) + "\n"); return; } // on a screen, in columns
      const w = Math.max(0, ...rows.map(([s, i]) => (s + tail(i)).length)) + 2, n = Math.max(1, Math.floor((W + 2) / w)), h = Math.ceil(rows.length / n); for (let k = 0; k < h; k++) x.out(rows.filter((_, j) => j % h === k).map(([s, i], j, m) => paint(s, i) + tail(i) + (j < m.length - 1 ? " ".repeat(w - (s + tail(i)).length) : "")).join("") + "\n");
    };
    const files = [], dirs = []; for (const s of l.length ? l : ["."]) { const i = about(x.path(s), x); if (!i) { x.err(`${s}: No such file or directory`); r = 1; } else if (!o.d && (i.dir || (i.link !== undefined && !o.l && fs.dir(x.path(s))))) dirs.push(s); else files.push([s, i]); } if (files.length) { show(files); said++; }
    const open = (s) => { const p = x.path(s), names = kids(p, x, o.a || o.A); if (said++) x.out("\n"); if (dirs.length > 1 || files.length || o.R || r) x.out(`${s}:\n`); const rows = names.map((k) => [k, about(norm(k, p), x)]).filter(([, i]) => i); if (o.a) rows.push([".", about(p, x)], ["..", about(norm("..", p), x)]); if (o.l && !screen) x.out(`total ${rows.reduce((n, [, i]) => n + Math.ceil(i.n / 4096) * 4, 0)}\n`); show(rows); if (o.R) for (const [k, i] of rows) if (i.dir && k !== "." && k !== "..") open(join(s, k)); }; for (const s of dirs.sort(order)) open(s); return r;
  },
  *cp(a, x) { return yield* copy(a, x, false); }, *mv(a, x) { return yield* copy(a, x, true); },
  rm(a, x) { const [o, l] = opts(a, "rRfivd"), { fs } = x; if (!l.length && !o.f) bad("Needs a file"); return each1(l, x, (s) => { const p = x.path(s), i = about(p, x); if (!i) { if (o.f) return ""; bad(`${s}: No such file or directory`); } if (i.dir && !(o.r || o.R)) bad(`${s}: Is a directory`); if (/(^|\/)\.\.?$/.test(s)) bad(`${s}: Not that one`); fs.drop(p); return o.v ? `removed '${s}'\n` : ""; }); },
  mkdir(a, x) { const [o, l] = opts(a, "pm:v"), { fs } = x; if (!l.length) bad("Needs a name"); return each1(l, x, (s) => { const p = x.path(s); if (about(p, x)) { if (o.p && fs.dir(p)) return ""; bad(`${s}: File exists`); } const up = norm("..", p); if (!fs.dir(up)) { if (!o.p) bad(`${s}: No such file or directory`); const q = []; for (let k = up; !fs.dir(k); k = norm("..", k)) q.unshift(k); for (const k of q) { if (fs.get(k)) bad(`${s}: Not a directory`); fs.put(k + "/", { n: 0 }); } } fs.put(p + "/", { n: 0, mode: o.m && newMode(o.m, 0o755, true) }); return ""; }); },
  rmdir(a, x) { const [, l] = opts(a, "p"); return each1(l, x, (s) => { const i = need(s, x); if (!i.dir) bad(`${s}: Not a directory`); if (kids(x.path(s), x, true).length) bad(`${s}: Directory not empty`); x.fs.drop(x.path(s)); }); },
  touch(a, x) { const [o, l] = opts(a, "cd:t:r:am"); return each1(l, x, (s) => { const p = x.path(s), q = x.fs.get(p), at = o.d ? +new Date(o.d) : Date.now(); if (q) x.fs.put(p, { ...q, at }); else if (!x.fs.dir(p) && !o.c) { x.create(s); if (o.d) x.fs.put(p, { ...note(""), at }); } }); },
  ln(a, x) { const [o, l] = opts(a, "sfnvrT"), { fs } = x, to = l.length > 1 ? l.pop() : "."; return each1(l, x, (s) => { let p = x.path(to); if (fs.dir(p) && !(o.n && fs.link(p) !== undefined)) p = norm(last(s), p); if (about(p, x)) { if (!o.f) bad(`${to}: File exists`); fs.drop(p); } if (o.s) fs.put(p, { n: s.length, ln: s }); else fs.put(p, fs.get(x.path(s)) ?? bad(`${s}: No such file or directory`)); }); },
  chmod(a, x) { const deep = a.filter((s) => /^-[Rfv]+$/.test(s)).join(""), [m = bad("Needs a mode"), ...l] = a.filter((s) => !/^-[Rfv]+$/.test(s)), { fs } = x; return each1(l, x, (s) => { need(s, x); for (const [, p] of deep.includes("R") ? [...walk(s, x, 0, true)] : [[s, x.path(s)]]) { if (fs.link(p) !== undefined && p !== x.path(s)) continue; const i = about(p, x); if (!i) continue; if (fs.dir(p)) { if (norm("..", p) !== p) fs.put(p + "/", { ...fs.get(p + "/"), n: 0, mode: newMode(m, i.mode, true) }); } else fs.put(p, { ...fs.get(p), mode: newMode(m, i.mode) }); } }); }, chown: (a, x) => each1(a.filter((s) => s[0] !== "-").slice(1), x, (s) => void need(s, x)), chgrp: (a, x) => each1(a.filter((s) => s[0] !== "-").slice(1), x, (s) => void need(s, x)),
  stat(a, x) { const [o, l] = opts(a, "c:Lft"); return each1(l, x, (s) => { const i = need(s, x), kind = i.dir ? "directory" : i.link !== undefined ? "symbolic link" : i.n ? "regular file" : "regular empty file", oct = i.mode.toString(8); if (o.c) return o.c.replace(/%([a-zA-Z%])/g, (m, c) => ({ s: i.n, n: s, a: oct, A: rights(i), F: kind, U: "root", G: "root", u: 0, g: 0, Y: Math.floor(i.at / 1000), y: day(i.at), "%": "%" })[c] ?? m) + "\n"; return `  File: ${s}${i.link !== undefined ? ` -> ${i.link}` : ""}\n  Size: ${i.n}\t${kind}\nAccess: (0${oct}/${rights(i)})\tUid: 0  Gid: 0\nModify: ${day(i.at)}\n`; }); },
  du(a, x) { const [o, l] = opts(a, "shkmcad:xS"), max = o.s ? 0 : +(o.d ?? Infinity), show = (n) => (o.h ? human(n) : o.m ? Math.ceil(n / KB / KB) : Math.ceil(n / KB)); let all = 0; const r = each1(l.length ? l : ["."], x, (s) => { need(s, x); let t = ""; const go = (q, depth) => { const p = depth ? x.path(q) : x.fs.real(x.path(q)); if (x.fs.link(p) !== undefined) return 0; if (!x.fs.dir(p)) { const n = x.fs.get(p)?.n ?? 0; if (o.a || !depth) t += `${show(n)}\t${q}\n`; return n; } let n = 0; for (const k of kids(p, x, true)) n += go(join(q, k), depth + 1); if (depth <= max) t += `${show(n)}\t${q}\n`; return n; }; all += go(s, 0); return t; }); if (o.c) x.out(`${show(all)}\ttotal\n`); return r; },
  *find(a, x) {
    const from = [], late = [], { fs } = x; while (a.length && !/^(-.|[(!]$)/.test(a[0])) from.push(a.shift()); let i = 0, max = Infinity, min = 0, acts = false, up = false, r = 0; const like = (s, f = "") => new RegExp(`^${glob(s, "1".repeat(s.length))}$`, f + "u"), arg = () => a[i++] ?? bad(`${a[i - 2]} needs a value`);
    const than = (s, f) => { const n = parseFloat(s.replace(/^[-+]/, "")); return s[0] === "+" ? (v) => f(v) > n : s[0] === "-" ? (v) => f(v) < n : (v) => f(v) === n; };
    const or = () => { let p = and(); while (a[i] === "-o" || a[i] === "-or") { i++; const q = p, s = and(); p = function* (f) { return (yield* q(f)) || (yield* s(f)); }; } return p; }, and = () => { let p = one(); while (i < a.length && a[i] !== ")" && a[i] !== "-o" && a[i] !== "-or") { if (a[i] === "-a" || a[i] === "-and") i++; const q = p, s = one(); p = function* (f) { return (yield* q(f)) && (yield* s(f)); }; } return p; }, yes = (f) => function* (q) { return f(q); };
    const one = () => {
      const s = a[i++]; switch (s) {
        case "!": case "-not": { const p = one(); return function* (f) { return !(yield* p(f)); }; } case "(": { const p = or(); if (a[i++] !== ")") bad("missing )"); return p; } case "-name": case "-iname": { const re = like(arg(), s === "-iname" ? "i" : ""); return yes((f) => re.test(last(f.s))); } case "-path": case "-wholename": { const re = like(arg()); return yes((f) => re.test(f.s)); } case "-regex": { const re = new RegExp(`^(?:${regex(arg()).source})$`, "u"); return yes((f) => re.test(f.s)); }
        case "-type": { const t = arg(); return yes((f) => t.split(",").includes(f.i.link !== undefined ? "l" : f.i.dir ? "d" : f.i.q?.dev ?? "f")); } case "-size": { const m = arg().match(/^([-+]?)(\d+)([ckMG]?)$/) ?? bad("bad size"), k = { c: 1, k: KB, M: KB * KB, G: KB ** 3, "": 512 }[m[3]]; return yes((f) => than(m[1] + m[2], (q) => Math.ceil(q.i.n / k))(f)); } case "-empty": return yes((f) => (f.i.dir ? !kids(f.p, x, true).length : !f.i.n)); case "-perm": { const t = arg(), v = parseInt(t.replace(/^[-/]/, ""), 8); return yes((f) => (/^[-/]/.test(t) ? (f.i.mode & v) === v : f.i.mode === v)); } case "-mtime": case "-mmin": { const t = than(arg(), (f) => Math.floor((Date.now() - f.i.at) / (s === "-mmin" ? 6e4 : 864e5))); return yes(t); } case "-newer": { const q = need(arg(), x); return yes((f) => f.i.at > q.at); } case "-user": case "-group": { const u = arg(); return yes(() => u === "root" || u === "0"); }
        case "-maxdepth": max = +arg(); return yes(() => true); case "-mindepth": min = +arg(); return yes(() => true); case "-depth": up = true; return yes(() => true); case "-xdev": case "-mount": case "-follow": case "-true": return yes(() => true); case "-prune": return yes((f) => { f.stop = true; return true; }); case "-print": acts = true; return yes((f) => { x.out(f.s + "\n"); return true; }); case "-print0": acts = true; return yes((f) => { x.out(f.s + "\0"); return true; }); case "-delete": acts = up = true; return yes((f) => { if (f.i.dir && kids(f.p, x, true).length) { x.err(`${f.s}: Directory not empty`); r = 1; return false; } fs.drop(f.p); return true; }); case "-quit": acts = true; return yes((f) => { f.quit = true; return true; });
        case "-exec": case "-ok": { acts = true; const c = []; while (a[i] !== ";" && a[i] !== "+") { if (i >= a.length) bad("-exec needs a ; at its end"); c.push(a[i++]); } if (a[i++] === "+") { const l = []; late.push(() => (l.length ? x.run(c.flatMap((w) => (w === "{}" ? l : [w]))) : null)); return yes((f) => { l.push(f.s); return true; }); } return function* (f) { return !(yield* x.run(c.map((w) => w.replaceAll("{}", f.s)))); }; }
      } return bad(`${s}: unknown`);
    };
    const test = a.length ? or() : yes(() => true); if (i < a.length) bad(`${a[i]}: unexpected`); let over = false;
    const go = function* (s, depth) { const q = x.path(s), p = !depth && fs.dir(q) ? fs.real(q) : q, f = { s, p, i: about(p, x) }; if (!f.i || over) return; const self = function* () { if (depth >= min && (yield* test(f)) && !acts) x.out(s + "\n"); if (f.quit) over = true; }; if (!up) yield* self(); if (f.i.dir && depth < max && !f.stop) for (const k of kids(p, x, true)) yield* go(join(s, k), depth + 1); if (up && !over) yield* self(); };
    for (const s of from.length ? from : ["."]) { if (!about(x.path(s), x)) { x.err(`${s}: No such file or directory`); r = 1; continue; } yield* go(s, 0); } for (const f of late) { const g = f(); if (g && (yield* g)) r = 1; } return r;
  },
  readlink(a, x) { const [o, l] = opts(a, "fnem"), p = x.path(l[0] ?? bad("Needs a file")); if (!o.f && !o.e && !o.m) { const t = x.fs.link(p); return t === undefined ? 1 : t + (o.n ? "" : "\n"); } return x.fs.real(p) + (o.n ? "" : "\n"); }, realpath: (a, x) => each1(a.filter((s) => s[0] !== "-"), x, (s) => { need(s, x); return x.fs.real(x.path(s)) + "\n"; }), mktemp(a, x) { const [o, [t]] = opts(a, "dp:tuq"), dir = t ? "" : (o.p ?? x.value("TMPDIR") ?? "/tmp") + "/", s = dir + (t ?? "tmp.XXXXXXXXXX").replace(/X{3,}$/, (m) => Array.from(m, () => "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789"[Math.floor(Math.random() * 62)]).join("")); if (o.d) x.fs.put(x.path(s) + "/", { n: 0 }); else if (!o.u) x.create(s); return s + "\n"; }, truncate(a, x) { const [o, l] = opts(a, "s:c"), n = size(o.s ?? bad("Needs -s")); return each1(l, x, (s) => { const p = x.path(s), q = x.fs.get(p) ?? note(""); x.fs.put(p, q.t !== undefined && n <= q.t.length ? { ...note(q.t.slice(0, n)), mode: q.mode } : { ...q, n, t: n ? undefined : "" }); }); },
  file: (a, x) => each1(a, x, (s) => { const i = need(s, x), q = i.q; return `${s}: ${i.link !== undefined ? `symbolic link to ${i.link}` : i.dir ? "directory" : q.dev ? (q.dev === "b" ? "block special" : "character special") : q.zip ? "Zip archive data" : q.tar ? "tar archive" : q.gz ? "gzip compressed data" : q.os !== undefined || q.kernel ? "Android boot image" : q.pic ? "JPEG image data" : !q.n ? "empty" : q.t === undefined ? "data" : /^#!.*sh\b/.test(q.t) ? "shell script, text" : /[^\x00-\x7f]/.test(q.t) ? "UTF-8 text" : "ASCII text"}\n`; }),
  *cmp(a, x) { const [o, [p, q]] = opts(a, "sl"), A = yield* rest(x.open(p ?? bad("Needs two files"))), B = yield* rest(x.open(q ?? "-")), k = [...A].findIndex((c, i) => c !== B[i]), f = x.fs.get(x.path(p)), g = x.fs.get(x.path(q ?? "")); if (A === B && digest(f ?? A) === digest(g ?? B)) return 0; if (!o.s) x.out(k < 0 && f?.t !== undefined ? `cmp: EOF on ${p}\n` : `${p} ${q} differ: char ${k < 0 ? 1 : k + 1}, line ${A.slice(0, Math.max(0, k)).split("\n").length}\n`); return 1; },
  *diff(a, x) {
    const [o, l] = opts(a, "uqrbwiNa"), [p, q] = l.length === 2 ? l : bad("Needs two files"), t = [yield* rest(x.open(p)), yield* rest(x.open(q))].map((s) => s.split("\n").slice(0, s.endsWith("\n") ? -1 : undefined)), key = (s) => { if (o.w) s = s.replace(/\s/g, ""); if (o.b) s = s.replace(/\s+/g, " ").trimEnd(); return o.i ? s.toLowerCase() : s; }, d = compare(t[0].map(key), t[1].map(key)); if (d.every((e) => e[0] === " ")) return 0; if (o.q) { x.out(`Files ${p} and ${q} differ\n`); return 1; } x.out(`--- ${p}\n+++ ${q}\n`);
    for (let i = 0; i < d.length; ) { if (d[i][0] === " ") { i++; continue; } let b = Math.max(0, i - 3), e = i, z = i; while (e < d.length && e - z <= 6) { if (d[e][0] !== " ") z = e; e++; } e = Math.min(d.length, z + 4); const h = d.slice(b, e), n = (c) => h.filter((k) => k[0] !== c).length, at = (k, c) => (n(c) ? h[0][k] + 1 : h[0][k]); x.out(`@@ -${at(2, "+")}${n("+") === 1 ? "" : "," + n("+")} +${at(3, "-")}${n("-") === 1 ? "" : "," + n("-")} @@\n` + h.map((k) => k[0] + (k[0] === "+" ? t[1][k[3]] : t[0][k[2]]) + "\n").join("")); i = e; } return 1;
  },
  md5sum: sums("md5"), sha1sum: sums("sha1"), sha256sum: sums("sha256"),
  *base64(a, x) { const [o, l] = opts(a, "dw:i"), t = yield* rest(x.open(l[0] ?? "-")); if (o.d) { let s; try { s = atob(t.replace(/\s/g, "")); } catch { bad("bad input"); } return new TextDecoder().decode(Uint8Array.from(s, (c) => c.charCodeAt(0))); } let s = ""; for (const b of utf.encode(t)) s += String.fromCharCode(b); s = btoa(s); const w = +(o.w ?? 76); return (w ? s.match(new RegExp(`.{1,${w}}`, "g"))?.join("\n") ?? "" : s) + (w ? "\n" : ""); },
  *xxd(a, x) { const [o, l] = opts(a, "pl:s:c:gur"), b = utf.encode(yield* rest(x.open(l[0] ?? "-"))).slice(+(o.s ?? 0)).slice(0, o.l === undefined ? undefined : +o.l), hex = [...b].map((v) => v.toString(16).padStart(2, "0")); if (o.p) return (hex.join("").match(/.{1,60}/g)?.join("\n") ?? "") + "\n"; const w = +(o.c ?? 16); let s = ""; for (let i = 0; i < b.length; i += w) s += `${(i + +(o.s ?? 0)).toString(16).padStart(8, "0")}: ${hex.slice(i, i + w).join("").replace(/(.{4})/g, "$1 ").padEnd(Math.ceil(w * 2.5))} ${[...b.slice(i, i + w)].map((v) => (v > 31 && v < 127 ? String.fromCharCode(v) : ".")).join("")}\n`; return s; },
  *hexdump(a, x) { const [o, l] = opts(a, "Cvn:s:"), b = utf.encode(yield* rest(x.open(l[0] ?? "-"))).slice(0, o.n === undefined ? undefined : +o.n), h = (n, w) => n.toString(16).padStart(w, "0"); let s = ""; for (let i = 0; i < b.length; i += 16) { const q = [...b.slice(i, i + 16)]; s += o.C ? `${h(i, 8)}  ${q.slice(0, 8).map((v) => h(v, 2)).join(" ").padEnd(23)}  ${q.slice(8).map((v) => h(v, 2)).join(" ").padEnd(23)}  |${q.map((v) => (v > 31 && v < 127 ? String.fromCharCode(v) : ".")).join("")}|\n` : `${h(i, 7)} ${Array.from({ length: Math.ceil(q.length / 2) }, (_, k) => h((q[2 * k + 1] ?? 0) * 256 + q[2 * k], 4)).join(" ")}\n`; } return s + (b.length ? h(b.length, o.C ? 8 : 7) + "\n" : ""); },
  *strings(a, x) { const [o, l] = opts(a, "n:a#"), n = +(o.n ?? 4); for (const s of l.length ? l : ["-"]) { const f = x.open(s); for (let q; (q = yield* piece(f)) !== null; ) for (const m of typeof q === "string" ? q.match(new RegExp(`[\\x20-\\x7e\\t]{${n},}`, "g")) ?? [] : q.kernel ? [`Linux version ${q.kernel}`] : []) x.out(m + "\n"); } },
  // archives: a file that has other files in it
  tar(a, x) {
    if (a[0] && a[0][0] !== "-") a[0] = "-" + a[0]; const [o, l] = opts(a, "cxtvzjJf:C:pOmho"), { fs } = x, at = o.C ? x.path(o.C) : x.S.cwd, rel = (s) => norm(s, at); if (o.f === undefined) bad("Needs -f and a file");
    if (o.c) { const m = new Map(); for (const s of l) { if (!about(rel(s), x)) bad(`${s}: No such file or directory`); for (const [n] of walk(s, { ...x, path: rel })) { const p = rel(n), k = n.replace(/^\/+|^\.\//g, ""); const dir = !fs.get(p); if (dir && !k) continue; m.set(dir ? k + "/" : k, fs.get(p) ?? { n: 0 }); if (o.v) x.out(m.size && dir ? k + "/\n" : k + "\n"); } } fs.put(x.path(o.f), { n: [...m.values()].reduce((n, q) => n + Math.ceil(q.n / 512) * 512 + 512, 1024), tar: m }); return 0; }
    const m = (fs.get(x.path(o.f)) ?? bad(`${o.f}: No such file or directory`)).tar ?? bad(`${o.f}: Not a tar file`); for (const [k, q] of m) { if (l.length && !l.some((s) => k === s || k.startsWith(s.replace(/\/$/, "") + "/"))) continue; if (o.x) { TOOLS.mkdir(["-p", k.endsWith("/") ? rel(k) : norm("..", rel(k))], x); if (!k.endsWith("/")) fs.put(rel(k), q); } if (o.t || o.v) x.out(k + "\n"); }
  },
  gzip(a, x) { const [o, l] = opts(a, "dckf123456789"); if (o.d) return TOOLS.gunzip(a.filter((s) => s !== "-d").map((s) => s.replace(/^-(\w*)d/, "-$1")).filter((s) => s !== "-"), x); return each1(l, x, (s) => { const p = x.path(s), q = x.fs.get(p) ?? bad(`${s}: No such file or directory`); x.fs.put(p + ".gz", { n: Math.ceil(q.n * (q.t === undefined ? 0.98 : 0.4)) + 20, gz: q }); if (!o.k) x.fs.drop(p); }); },
  gunzip(a, x) { const [o, l] = opts(a, "ckf"); return each1(l, x, (s) => { const p = x.path(s), q = (x.fs.get(p) ?? bad(`${s}: No such file or directory`)).gz ?? bad(`${s}: Not gzip`); if (o.c) return void x.out(q.t ?? q); x.fs.put(p.replace(/\.gz$/, ""), q); if (!o.k) x.fs.drop(p); }); }, zcat: (a, x) => TOOLS.gunzip(["-c", ...a], x),
  zip(a, x) { const [o, l] = opts(a, "rqj0123456789uvym"), to = l.shift() ?? bad("Needs a name"), p = x.path(/\.\w+$/.test(to) ? to : to + ".zip"), m = new Map(x.fs.get(p)?.zip ?? []); for (const s of l) { if (!about(x.path(s), x)) bad(`${s}: No such file or directory`); for (const [n, f] of o.r ? [...walk(s, x, 0, true)] : [[s, x.path(s)]]) { const q = x.fs.get(f), k = o.j ? last(n) : n.replace(/^\/+|^\.\//g, ""); if (!q || f === p) continue; m.set(k, q); if (!o.q) x.out(`  adding: ${k}\n`); } } if (!m.size) bad("Nothing to do"); x.fs.put(p, { n: [...m].reduce((n, [k, q]) => n + 100 + k.length * 2 + Math.ceil(q.n * (q.t === undefined ? 1 : 0.5)), 22), zip: m }); },
  *unzip(a, x) {
    const [o, [s = bad("Needs a zip"), ...l]] = opts(a, "lpqonjd:"), { fs } = x; let p = x.path(s); if (!fs.get(p) && fs.get(p + ".zip")) p += ".zip"; const q = fs.get(p) ?? bad(`${s}: No such file or directory`, 9), z = q.zip ?? bad(`${s}: Not a zip`, 9), w = l.map((g) => new RegExp(`^${glob(g, "1".repeat(g.length))}$`, "u")), some = [...z].filter(([k]) => !w.length || w.some((re) => re.test(k))), at = x.path(o.d ?? "."); if (!some.length) { x.err(`${l.join(" ")}: Nothing with that name in the zip`); return 11; }
    if (o.l) return `${"Length".padStart(9)}  Name\n${some.map(([k, f]) => `${String(f.n).padStart(9)}  ${k}\n`).join("")}${String(some.reduce((n, [, f]) => n + f.n, 0)).padStart(9)}  ${some.length} files\n`; if (o.p) { for (const [, f] of some) yield* x.say(f.t ?? f); return 0; } if (!o.q) x.out(`Archive:  ${s}\n`);
    let n = 0; for (const [k, f] of some) { const to = norm(o.j ? last(k) : k, at); if (o.n && fs.get(to)) continue; TOOLS.mkdir(["-p", norm("..", to)], x); fs.put(to, f); if (!o.q) x.out(`  inflating: ${k}\n`); n += f.n; if (n > 6e7) { yield 0.15; n = 0; } }
  },
};
const PLAIN = { str: String, num: (v) => v, chr: (v) => String(v).slice(0, 1) };

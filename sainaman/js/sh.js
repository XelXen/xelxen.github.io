// The shell on the phone in the story: the language of sh, and the parts of mksh and bash that people type
// without thinking about it. It knows nothing about phones. Files and programs come from outside.
// Whatever can take a while is a generator. It yields how many seconds it wants to wait, or IDLE while it
// waits for something to read. So an endless loop never stops the page, and Ctrl+C can end anything.

export const IDLE = -1;
/** The text ended in the middle of something, so there has to be more. */
export class Unfinished extends Error {}
/** break, continue, return, exit, "fail": a mistake that ends the script, "die": one that ends everything, and "sig": a signal. */
export class Jump { constructor(k, n = 0) { this.k = k; this.n = n; } }
const SIGNALS = { HUP: 1, INT: 2, QUIT: 3, KILL: 9, USR1: 10, USR2: 12, PIPE: 13, ALRM: 14, TERM: 15, CONT: 18, STOP: 19, TSTP: 20 };
const signame = (s) => { const k = String(s).toUpperCase().replace(/^SIG/, ""); return k === "0" ? "EXIT" : SIGNALS[k] || /^(EXIT|ERR|DEBUG|RETURN)$/.test(k) ? k : Object.keys(SIGNALS).find((q) => SIGNALS[q] === +k) ?? bad(`${s}: bad signal`); };
/** Ctrl+C and kill. It goes out from whatever is running, and the first shell with a trap for it stops it there. pid: who it is for, if not for everybody. */
const signal = (sig, pid) => Object.assign(new Jump("sig", 128 + SIGNALS[sig]), { sig, pid });
const GONE = new Jump("gone", 141); // thrown at whoever writes into a pipe that nobody reads any more
const DEEPEST = 100, CROWD = 60; // functions inside functions, and programs at the same time

export const bad = (s, status = 1) => { throw Object.assign(new Error(s), { status }); };
/** A path from the top, without . and .. in it. */
export const norm = (p, from = "/") => { const o = []; for (const s of (p[0] === "/" ? p : from + "/" + p).split("/")) { if (s === "..") o.pop(); else if (s && s !== ".") o.push(s); } return "/" + o.join("/"); };
const utf = new TextEncoder();
/** A file with text in it. */
export const note = (t) => ({ n: utf.encode(t).length, t });

// ---------- patterns ----------

const CLASS = { alpha: "a-zA-Z", digit: "0-9", alnum: "a-zA-Z0-9", upper: "A-Z", lower: "a-z", space: " \\t\\n\\r\\f\\v", blank: " \\t", punct: "!-\\/:-@\\[-`{-~", print: " -~", graph: "!-~", cntrl: "\\x00-\\x1f\\x7f", xdigit: "0-9A-Fa-f" };
export const esc = (s) => s.replace(/[\\^$.*+?()[\]{}|/]/g, "\\$&");
/** Where the set that starts with the [ at i ends, or -1. */
export function setEnd(s, i) {
  let e = i + 1; if (s[e] === "!" || s[e] === "^") e++; if (s[e] === "]") e++;
  while (e < s.length && s[e] !== "]") { const z = s[e] === "[" && s[e + 1] === ":" ? s.indexOf(":]", e + 2) : -1; e = z < 0 ? e + 1 : z + 2; }
  return e < s.length ? e : -1;
}
/** What stands between [ and ], as a set of JavaScript's. */
export function set(s) {
  const not = /^[!^]/.test(s), l = (not ? s.slice(1) : s).replace(/\[:(\w+):\]|[\\[\]^]/g, (m, k) => (k ? CLASS[k] ?? "" : "\\" + m)).replace(/^-|-$/g, "\\-");
  return `[${not ? "^" : ""}${l}]`;
}
const group = (s, on, i) => s[i + 1] === "(" && on[i] === "1" && on[i + 1] === "1" && "?*+@!".includes(s[i]);
/** Whether there is a pattern in it at all. */
const wild = (s, on) => { for (let i = 0; i < s.length; i++) if (on[i] === "1" && ("*?[".includes(s[i]) || group(s, on, i))) return true; return false; };
/** A pattern like *.zip as a regular expression. on: "1" for each character that isn't quoted. */
export function glob(s, on, any = "[^]", lazy = "") {
  let r = "";
  for (let i = 0; i < s.length; i++) {
    const c = s[i], e = c === "[" && on[i] === "1" ? setEnd(s, i) : -1;
    if (group(s, on, i)) { // @(a|b): one of them. ?( ), *( ) and +( ) count, and !( ) is anything else
      let deep = 0, k = i + 1; const cuts = [k]; for (; k < s.length; k++) if (on[k] === "1") { if (s[k] === "(") deep++; else if (s[k] === ")") { if (!--deep) break; } else if (s[k] === "|" && deep === 1) cuts.push(k); }
      const l = `(?:${cuts.map((q, n) => glob(s.slice(q + 1, cuts[n + 1] ?? k), on.slice(q + 1, cuts[n + 1] ?? k), any, lazy)).join("|")})`;
      if (k < s.length) { if (c === "!") { const more = glob(s.slice(k + 1), on.slice(k + 1), any, lazy); return `${r}(?!${l}${more}$)${any}*${lazy}${more}`; } r += c === "@" ? l : l + c + lazy; i = k; continue; }
    }
    if (on[i] !== "1") r += esc(c); else if (c === "*") r += any + "*" + lazy; else if (c === "?") r += any; else if (e > 0) { r += set(s.slice(i + 1, e)); i = e; } else r += esc(c);
  }
  return r;
}

// ---------- reading it ----------
// A word is a list of parts: plain text as a string, { q } for quoted text, { v } for a variable, { c } for
// the commands in $( ), { m } for the sum in $(( )), and { way } for those in <( ). d: it stands between double quotes.

const STOP = /[\s;&|()<>]/, GROUP = /[|)]/, ENDS = /(?:then|else|elif|fi|do|done|esac|\})(?=[\s;&|()<>]|$)|\)|;[;&|]/y;
/** \n and its friends. Returns the text, and whether a \c ended it early. */
export function escapes(s, zero = false) {
  let cut = s.indexOf("\\"); while (cut >= 0 && s[cut + 1] !== "c") cut = s.indexOf("\\", cut + 2); const t = cut < 0 ? s : s.slice(0, cut);
  return [t.replace(zero ? /\\(0[0-7]{0,3}|x[\da-fA-F]{1,2}|u[\da-fA-F]{1,4}|[^])/g : /\\([0-7]{1,3}|x[\da-fA-F]{1,2}|u[\da-fA-F]{1,4}|[^])/g, (m, c) => {
    if (/^[0-7]/.test(c)) return String.fromCharCode(parseInt(c, 8) & 255); if (/^[xu]./.test(c)) return String.fromCharCode(parseInt(c.slice(1), 16));
    return { a: "\x07", b: "\b", e: "\x1b", E: "\x1b", f: "\f", n: "\n", r: "\r", t: "\t", v: "\v", "\\": "\\" }[c] ?? (!zero && /['"?]/.test(c) ? c : m);
  }), cut >= 0];
}
const glue = (l) => l.reduce((o, p) => { if (typeof p === "string" && typeof o.at(-1) === "string") o[o.length - 1] += p; else o.push(p); return o; }, []);
/** {a,b} and {1..5}: one word that stands for several. */
function braces(w) {
  if (!w.some((p) => typeof p === "string" && p.includes("{"))) return [w];
  const l = w.flatMap((p) => (typeof p === "string" ? [...p] : [p]));
  for (let s = l.indexOf("{"); s >= 0; s = l.indexOf("{", s + 1)) {
    let deep = 0, e = s, into = null; const cuts = [s];
    for (; e < l.length; e++) { if (l[e] === "{") deep++; else if (l[e] === "}") { if (!--deep) break; } else if (l[e] === "," && deep === 1) cuts.push(e); }
    if (e === l.length) continue;
    const mid = l.slice(s + 1, e), m = mid.every((c) => typeof c === "string") && mid.join("").match(/^(?:(-?\d+)\.\.(-?\d+)|([a-zA-Z])\.\.([a-zA-Z]))(?:\.\.(-?\d+))?$/);
    if (m) {
      const a = m[1] ? +m[1] : m[3].charCodeAt(0), b = m[1] ? +m[2] : m[4].charCodeAt(0), by = Math.abs(+m[5] || 1) * (a > b ? -1 : 1), wide = /^-?0\d/.test(m[1]) || /^-?0\d/.test(m[2]) ? Math.max(m[1].length, m[2].length) : 0, n = Math.floor((b - a) / by) + 1;
      if (n <= 20000) into = Array.from({ length: n }, (_, k) => { const v = a + k * by; return [m[1] ? (v < 0 ? "-" : "") + String(Math.abs(v)).padStart(wide - (v < 0), "0") : String.fromCharCode(v)]; });
    } else if (cuts.length > 1) into = cuts.map((c, k) => l.slice(c + 1, cuts[k + 1] ?? e));
    if (into) return into.flatMap((q) => braces(glue([...l.slice(0, s), ...q, ...l.slice(e + 1)])));
  }
  return [w];
}

function parser(src) {
  let i = 0, seen = 0, row = 1; const docs = [];
  const at = (s) => src.startsWith(s, i), take = (re) => { re.lastIndex = i; const m = re.exec(src); if (m) i += m[0].length; return m; }, peek = (re) => { re.lastIndex = i; return re.test(src); };
  const where = () => { while (seen < i) if (src[seen++] === "\n") row++; return row; };
  const early = () => { throw new Unfinished("syntax error: unexpected end of file"); };
  const oops = () => { if (i >= src.length) early(); const s = src.slice(i).match(/^(?:\n|;[;&]|&&|\|\||[;&|()<>]|[^\s;&|()<>]+)/)?.[0] ?? src[i]; throw Object.assign(new SyntaxError(`syntax error: unexpected '${s === "\n" ? "newline" : s}'`), { row: where() }); };
  const blank = () => { for (;;) { const c = src[i]; if (c === " " || c === "\t" || c === "\r") i++; else if (c === "\\" && src[i + 1] === "\n") i += 2; else if (c === "#") { while (i < src.length && src[i] !== "\n") i++; } else return; } };
  const lines = () => { for (blank(); src[i] === "\n"; blank()) { i++; here(); } };
  /** One of the language's own words. */
  const is = (w) => { blank(); if (!at(w) || (i + w.length < src.length && !STOP.test(src[i + w.length]))) return false; i += w.length; return true; }, need = (w) => { if (!is(w)) oops(); };

  // ----- words -----
  function word(stop = STOP) {
    const p = []; let s = ""; const add = (q) => { if (typeof q === "string") { s += q; return; } if (s) p.push(s); s = ""; if (q) p.push(q); };
    for (; i < src.length; ) {
      const c = src[i];
      if (src[i + 1] === "(" && (stop === STOP || stop === GROUP)) {
        if ("?*+@!".includes(c)) { i += 2; add(c + "("); for (;;) { for (const q of word(GROUP) ?? []) add(q); add(src[i]); if (src[i++] === ")") break; } continue; }
        if (c === "<" || c === ">") { i += 2; const l = list(); if (!at(")")) oops(); i++; add({ way: l, out: c === ">" }); continue; }
      }
      if (stop.test(c)) break;
      if (c === "\\") { if (src[i + 1] !== "\n") add({ q: src[i + 1] ?? "\\" }); i += 2; }
      else if (c === "'") { const e = src.indexOf("'", i + 1); if (e < 0) { i = src.length; early(); } add({ q: src.slice(i + 1, e) }); i = e + 1; }
      else if (c === '"') { i++; const q = quoted('"'); i++; add(); p.push(...q); }
      else if (c === "$") add(dollar(false)); else if (c === "`") add(tick(false)); else { s += c; i++; }
    }
    if (stop !== STOP && i >= src.length) early();
    add(); return p.length ? p : null;
  }
  function quoted(end) { // as between double quotes. Without end, all there is
    const p = []; let s = ""; const add = (q) => { if (typeof q.q === "string") { s += q.q; return; } if (s) p.push({ q: s }); s = ""; p.push(q); };
    while (i < src.length && src[i] !== end) {
      const c = src[i], n = src[i + 1];
      if (c === "\\" && n !== undefined && ("$`\\\n".includes(n) || n === end)) { if (n !== "\n") s += n; i += 2; }
      else if (c === "$") add(dollar(true)); else if (c === "`") add(tick(true)); else { if (c !== '"' || end !== "}") s += c; i++; }
    }
    if (end && i >= src.length) early(); if (s || !p.length) p.push({ q: s }); return p;
  }
  const inside = (s) => parser(s).quoted();
  /** What is between [ and ]. It can have more of them inside. */
  function index() { const p = []; let deep = 0; i++; for (;;) { p.push(...(word(/[[\]]/) ?? [])); const c = src[i++]; if (c === "[") deep++; else if (!deep--) return glue(p); p.push(c); } }
  function dollar(d) {
    const from = i++;
    if (at("((")) { const s = sum(); if (s !== null) return { m: inside(s), d }; i = from + 1; }
    if (at("(")) { i++; const c = list(); if (!at(")")) oops(); i++; return { c, d }; }
    if (at("{")) return brace(d);
    if (!d && at("'")) return { q: escapes((take(/'((?:\\[^]|[^'\\])*)'/y) ?? early())[1])[0] };
    const v = take(/[A-Za-z_]\w*|\d|[@*#?$!-]/y)?.[0]; return v ? { v, d } : d ? { q: "$" } : "$";
  }
  function brace(d) { // ${name}, and all the things that can follow the name
    i++; const p = { d }; if (peek(/#[\w@*?$!]/y)) { i++; p.len = true; } else if (peek(/![\w#]/y)) { i++; p.ref = true; }
    p.v = take(/[A-Za-z_]\w*|\d+|[@*#?$!-]/y)?.[0]; if (!p.v) { if (i >= src.length) early(); throw new SyntaxError("bad substitution"); }
    if (at("[")) p.i = index(); else if (p.ref && take(/[*@](?=\})/y)) p.names = true;
    const o = (p.o = take(/:?[-=?+]|##?|%%?|\/[/#%]?|:|\^\^?|,,?|@[QULuE](?=\})/y)?.[0]);
    if (o?.[0] === "/") { p.w = word(/[/}]/) ?? []; p.to = at("/") && ++i ? word(/\}/) ?? [] : []; }
    else if (o === ":") { p.w = word(/[:}]/) ?? []; p.to = at(":") && ++i ? word(/\}/) ?? [] : null; }
    else if (o) p.w = d && /[-=?+]$/.test(o) ? quoted("}") : word(/\}/) ?? [];
    if (!at("}")) { if (i >= src.length) early(); throw new SyntaxError("bad substitution"); } i++; return p;
  }
  const tick = (d) => { const m = take(/`((?:\\[^]|[^`\\])*)`/y) ?? early(); return { c: parser(m[1].replace(d ? /\\([$`\\"])/g : /\\([$`\\])/g, "$1")).list(), d }; };
  function sum() { // what is between (( and )), or null if this is something else that starts like it
    let deep = 0, k = i + 2; for (; k < src.length; k++) { if (src[k] === "(") deep++; else if (src[k] === ")") { if (!deep) break; deep--; } }
    if (k + 1 >= src.length) { i = src.length; early(); } if (src[k + 1] !== ")") return null; const s = src.slice(i + 2, k); i = k + 2; return s;
  }
  const many = () => { const l = []; for (;;) { blank(); const w = word(); if (!w) return l; l.push(...braces(w)); } };

  // ----- < and > -----
  function redirect() {
    if (at("<(") || at(">(")) return null; const m = take(/(\d*)(<<<|<<-|<<|<&|<>|<|>>|>&|>\||>)|&>>?/y); if (!m) return null; blank();
    const o = m[2] ?? m[0], n = m[1] ? +m[1] : o[0] === "<" ? 0 : 1, w = word() ?? oops(); if (!/^<<-?$/.test(o)) return { o, n, w };
    const r = { o: "<<", n, tabs: o === "<<-", raw: w.some((p) => typeof p.q === "string"), end: w.map((p) => p.q ?? p).join("") }; docs.push(r); return r;
  }
  function here() { // the texts that the line before asked for
    for (const r of docs.splice(0)) {
      let s = ""; for (;;) { if (i >= src.length) early(); const e = src.indexOf("\n", i); let l = src.slice(i, e < 0 ? src.length : e).replace(/\r$/, ""); i = e < 0 ? src.length : e + 1; if (r.tabs) l = l.replace(/^\t+/, ""); if (l === r.end) break; s += l + "\n"; }
      r.t = r.raw ? [{ q: s }] : parser(s).quoted();
    }
  }

  // ----- commands -----
  /** Commands, up to a word or bracket that ends them, or only to the end of the line. */
  function list(line) {
    const l = [];
    for (lines(); i < src.length && !peek(ENDS); blank()) {
      if (src[i] === "\n") { if (line) break; lines(); continue; }
      const from = i, n = both(); blank();
      if (at("&") && !at("&&")) { l.push({ k: "&", n, s: src.slice(from, i).trim() }); i++; } else { l.push(n); if (at(";") && !";&|".includes(src[i + 1] || " ")) i++; else if (i < src.length && src[i] !== "\n" && !peek(ENDS)) oops(); }
    }
    return l;
  }
  const body = () => { const l = list(); if (!l.length) oops(); return l; };
  const loop = () => { blank(); if (at(";")) i++; lines(); if (is("{")) { const b = body(); need("}"); return b; } need("do"); const b = body(); need("done"); return b; };
  function both() { let a = pipe(); for (;;) { blank(); const k = src.substr(i, 2); if (k !== "&&" && k !== "||") return a; i += 2; lines(); a = { k, a, b: pipe() }; } }
  function pipe() {
    let not = false; while (is("!")) not = !not; if (is("time")) return { k: "time", n: pipe() };
    const l = [command()]; for (blank(); at("|") && !at("||"); blank()) { i++; if (at("&")) { i++; (l.at(-1).r ??= []).push({ o: ">&", n: 2, w: ["1"] }); } lines(); l.push(command()); }
    return l.length > 1 || not ? { k: "|", l, not } : l[0];
  }
  function command() {
    blank(); let n = null; const from = i; if (i >= src.length || src[i] === "\n") oops();
    if (at("((")) { const s = sum(); if (s !== null) n = { k: "((", m: inside(s) }; else i = from; }
    if (n) { /* a sum */ } else if (at("(")) { i++; n = { k: "(", l: body() }; blank(); if (!at(")")) oops(); i++; } else if (is("{")) { n = { k: "{", l: body() }; need("}"); }
    else if (is("if")) { const l = []; do { const c = body(); need("then"); l.push([c, body()]); } while (is("elif")); n = { k: "if", l, e: is("else") ? body() : [] }; need("fi"); }
    else if (is("while")) n = { k: "while", c: body(), b: loop() }; else if (is("until")) n = { k: "while", until: true, c: body(), b: loop() };
    else if (is("for")) {
      blank(); if (at("((")) { const s = (sum() ?? oops()).split(";"); if (s.length !== 3) oops(); n = { k: "each", m: s.map((q) => (q.trim() ? inside(q) : null)), b: loop() }; } else n = named("for");
    } else if (is("select")) n = named("select");
    else if (is("case")) {
      blank(); n = { k: "case", w: word() ?? oops(), l: [] }; lines(); need("in"); lines();
      while (!is("esac")) { if (at("(")) i++; const p = []; do { blank(); p.push(word() ?? oops()); blank(); } while (at("|") && ++i); if (!at(")")) oops(); i++; const l = list(); const e = take(/;;&|;[;&|]/y)?.[0]; n.l.push([p, l, e === ";&" ? 1 : e === ";;&" || e === ";|" ? 2 : 0]); if (!e && !peek(/esac/y)) oops(); lines(); }
    } else if (is("[[")) { n = { k: "[[", x: cond() }; lines(); need("]]"); }
    else if (is("function")) { blank(); const v = take(/[^\s;&|()<>]+/y)?.[0] ?? oops(); take(/[ \t]*\(\s*\)/y); return made(v, from); }
    if (!n) return simple();
    n.r = []; for (blank(); ; blank()) { const r = redirect(); if (!r) return n; n.r.push(r); }
  }
  const made = (v, from) => { lines(); const b = command(); return { k: "fn", v, b, s: src.slice(from, i) }; }; // a function
  /** name=value, name[3]=value, name+=value, or name=(a b c). null when it is something else. */
  function assignment() {
    const from = i, a = { v: take(/[A-Za-z_]\w*(?=\[|\+?=)/y)?.[0] }, key = () => { const was = i; try { return index(); } catch (e) { if (!(e instanceof Unfinished)) throw e; i = was; return null; } }; if (!a.v) return null; if (at("[")) a.i = key();
    const o = take(/\+?=/y)?.[0]; if (!o) { i = from; return null; } a.more = o === "+="; if (!at("(")) { a.w = word() ?? []; return a; }
    i++; a.l = []; for (;;) { lines(); if (at("[")) { const was = i, k = key(); if (k && take(/=/y)) { a.l.push({ i: k, w: word() ?? [] }); continue; } i = was; } const w = word(); if (!w) break; a.l.push(...braces(w)); } if (!at(")")) oops(); i++; return a;
  }
  const named = (k) => { blank(); const v = take(/[A-Za-z_]\w*/y)?.[0] ?? oops(); lines(); const w = is("in") ? many() : null; return { k, v, w, b: loop() }; };
  function simple() {
    const n = { k: "cmd", set: [], w: [], r: [], at: where() };
    for (;;) {
      blank(); const r = redirect(); if (r) { n.r.push(r); continue; }
      if (!n.w.length) { const a = assignment(); if (a) { n.set.push(a); continue; } } else if (/^(export|local|readonly|typeset|declare)$/.test(n.w[0]) && peek(/[A-Za-z_]\w*\+?=\(/y)) { const a = assignment(); n.w.push(Object.assign([a.v], { a })); continue; }
      const from = i;
      const w = word(); if (!w) break;
      if (!n.w.length && !n.set.length && w.length === 1 && typeof w[0] === "string" && take(/[ \t]*\([ \t]*\)/y)) return made(w[0], from);
      n.w.push(...braces(w));
    }
    if (!n.w.length && !n.set.length && !n.r.length) oops(); return n;
  }
  // ----- [[ ]] -----
  const cond = () => { let a = cond1(); for (lines(); at("||"); lines()) { i += 2; a = ["||", a, cond1()]; } return a; }, cond1 = () => { let a = cond2(); for (lines(); at("&&"); lines()) { i += 2; a = ["&&", a, cond2()]; } return a; };
  function cond2() {
    lines(); if (is("!")) return ["!", cond2()]; if (at("(")) { i++; const a = cond(); lines(); if (!at(")")) oops(); i++; return a; }
    const a = word() ?? oops(); blank(); if (a.length === 1 && /^-[a-zA-Z]$/.test(a[0]) && !peek(/\]\]|&&|\|\||\)/y)) return [a[0], word() ?? oops()];
    const o = take(/==|=~|!=|=|<|>|-(?:eq|ne|lt|le|gt|ge|nt|ot|ef)(?=\s)/y)?.[0]; if (!o) return ["-n", a]; blank(); return [o, a, word(o === "=~" ? /\s/ : STOP) ?? oops()];
  }
  return { quoted: () => quoted(), list, /** The commands up to the end of the line, or null when there are no more. */ next() { lines(); if (i >= src.length) return null; const l = list(true); if (i < src.length && src[i] !== "\n") oops(); lines(); if (docs.length) early(); return l; } };
}
/** Checks a text without running it. Throws Unfinished if more has to follow. */
export function check(src) { const p = parser(src); while (p.next()); }

// ---------- text on its way ----------
// What goes through a pipe is a string, or a file's node if what is in the file isn't text.

export class Pipe {
  l = []; n = 0; shut = false; gone = false; // shut: nothing more will come. gone: nobody reads it any more
  get full() { return this.n > 65536; }
  write(s) { if (this.gone) throw GONE; if (s === "") return; this.l.push(s); this.n += s.length ?? 4096; }
  *read() { while (!this.l.length) { if (this.shut) return null; yield IDLE; } this.n = 0; let k = this.l.findIndex((s) => typeof s !== "string"); if (k < 0) k = this.l.length; return k ? this.l.splice(0, k).join("") : this.l.shift(); }
}
export const NOWHERE = { write() {}, *read() { return null; } };
/** Something to read from, with this in it. */
export const from = (node) => ({ *read() { const q = node; node = null; return q && (q.t ?? q); } });
/** The next piece of whatever comes, or null at the end. */
export function* piece(f) { if (f.buf) { const s = f.buf; f.buf = ""; return s; } return yield* f.read(); }
/** The next line, with its line end if it has one, or null at the end. */
export function* line(f, end = "\n") {
  let s = f.buf ?? "", k = 0; f.buf = "";
  for (;;) { const e = s.indexOf(end, k); if (e >= 0) { f.buf = s.slice(e + 1); return s.slice(0, e + 1); } k = s.length; const q = yield* f.read(); if (q === null) return s || null; if (typeof q === "string") s += q; if (s.length > 4e6) return s; }
}
/** All the text that is left. */
export function* rest(f) { let s = ""; for (let q; (q = yield* piece(f)) !== null; ) if (typeof q === "string") s += q; return s; }
/** A file's node with one more piece at its end. */
export const longer = (q, s) => (typeof s === "string" && (q.t !== undefined || !q.n) ? { ...q, n: q.n + utf.encode(s).length, t: (q.t?.length ?? 0) > 4e6 ? undefined : (q.t ?? "") + s, at: undefined } : typeof s === "string" ? { ...q, n: q.n + utf.encode(s).length } : { ...q, ...s, mode: q.mode, n: q.n + s.n, t: q.n ? undefined : s.t });

// ---------- printf ----------

/** Like toFixed, but exact halves go to the even neighbour, as in C. */
const fixed = (y, p) => { const k = Math.floor(y * 10 ** p); return p < 15 && k % 2 === 0 && (y * 10 ** p) % 1 === 0.5 && (2 * k + 1) % 5 ** p === 0 ? (k / 10 ** p).toFixed(p) : y.toFixed(p); };
/** Used by printf here and in awk. a: what to fill in. str, num, chr: turn one of those into text, a number, a letter. esc: for the \n in the format, which also starts again while there is something left. */
export function format(f, a, { str, num: number, chr, esc }) {
  let k = 0, over = false; const next = () => a[k++];
  const fill = () => f.replace(/%%|%([-+ 0#]*)(\*|\d+)?(?:\.(\*|\d+)?)?([a-zA-Z])/g, (m, fl, w, p, c) => {
    if (m === "%%") return "%"; if (over) return ""; if (w === "*") { w = Number(number(next())); if (w < 0) { fl += "-"; w = -w; } } const dot = /\./.test(m); p = p === "*" ? Number(number(next())) : dot ? +(p ?? 0) : undefined; w = +w || 0;
    let s, left = fl.includes("-"); const sign = (v) => (v < 0 || Object.is(v, -0) ? "-" : fl.includes("+") ? "+" : fl.includes(" ") ? " " : "");
    if (c === "s" || c === "b" || c === "q") { s = str(next()); if (c === "b") { const [t, cut] = escapes(s, true); s = t; over = cut; } if (c === "q") s = quote(s); if (p !== undefined) s = s.slice(0, p); return (left ? s.padEnd(w) : s.padStart(w)) + (over ? "\uffff" : ""); }
    if (c === "c") { s = chr(next() ?? ""); return left ? s.padEnd(w) : s.padStart(w); }
    const v = number(next(), c); let pre = "";
    if ("diuoxX".includes(c)) {
      let n = typeof v === "bigint" ? v : Number.isFinite(v) ? BigInt(Math.trunc(v)) : 0n; if ("di".includes(c)) { pre = n < 0n ? "-" : sign(1); if (n < 0n) n = -n; } else if (n < 0n) n = BigInt.asUintN(64, n);
      s = n.toString(c === "o" ? 8 : c === "x" || c === "X" ? 16 : 10); if (p !== undefined) s = s.padStart(p, "0"); if (fl.includes("#") && n) pre = c === "o" ? "0" : /x/i.test(c) ? "0x" : pre; if (c === "X") { s = s.toUpperCase(); pre = pre.toUpperCase(); }
    } else if ("eEfFgG".includes(c)) {
      const x = Number(v), y = Math.abs(x), tidy = (t) => t.replace(/e([+-])(\d)$/, "e$10$2"); pre = sign(x);
      if (!Number.isFinite(x)) { s = Number.isNaN(x) ? "nan" : "inf"; fl = fl.replace("0", ""); } else if (/f/i.test(c)) s = fixed(y, Math.min(p ?? 6, 100)); else if (/e/i.test(c)) s = tidy(y.toExponential(Math.min(p ?? 6, 100)));
      else { const P = p === 0 ? 1 : p ?? 6, X = y ? +y.toExponential(P - 1).split("e")[1] : 0; s = X < -4 || X >= P ? tidy(y.toExponential(P - 1)) : y.toFixed(Math.max(0, P - 1 - X)); if (!fl.includes("#") && s.includes(".")) s = s.replace(/\.?0+(?=e|$)/, ""); }
      if (/[EG]/.test(c)) s = s.toUpperCase();
    } else bad(`${m}: invalid directive`);
    return left ? (pre + s).padEnd(w) : fl.includes("0") && !(p !== undefined && "diuoxX".includes(c)) ? pre + s.padStart(w - pre.length, "0") : (pre + s).padStart(w);
  });
  if (!esc) return fill(); let out = ""; const [t, cut] = esc(f); f = t; do { const was = k; out += fill(); if (k === was) break; } while (k < a.length && !over && !cut); return over ? out.slice(0, out.indexOf("\uffff")) : out;
}
const quote = (s) => (/^[\w@%+=:,./-]+$/.test(s) ? s : `'${s.replaceAll("'", "'\\''")}'`);

// ---------- running it ----------

/**
 * fs: get(path), dir(path), names(path), put(path, node), and open(path) for things in /dev. find(name, S): a program.
 * now(): the time in seconds. crowd(): there are too many programs at once.
 * slay(pid, signal): stops something that isn't the shell's, and says whether it was there.
 */
export function makeShell({ fs, find, now, crowd, slay }) {
  const procs = new Map(), ended = new Map(), ways = new Map(); let steps = 0, last = 1200, news = []; // what runs in the background, how it ended, the pipes of <( ), and what to say about it at the next prompt

  // ----- variables -----
  const open = (more) => { const S = { vars: new Map(), fns: new Map(), alias: new Map(), args: [], name: "sh", cwd: "/", set: {}, trap: {}, status: 0, sub: 0, soft: 0, deep: 0, bg: "", row: 0, pid: ++last, since: now(), kids: new Set(), sig: [], ...more }; S.me = S; return S; };
  const fork = (S) => ({ ...S, kids: new Set(), side: null, own: undefined, up: S.trap, vars: new Map([...S.vars].map(([k, v]) => [k, { ...v }])), fns: new Map(S.fns), alias: new Map(S.alias), set: { ...S.set }, trap: {}, tty: false });
  const isRow = Array.isArray, isMap = (v) => v instanceof Map; // a=(1 2 3), and the ones with names from declare -A
  const item = (v, at) => (isMap(v) ? v.get(String(at)) : (isRow(v) ? v : [v]).at(at)), bare = (s) => s.trim().replace(/^(["'])(.*)\1$/s, "$2");
  function value(S, k) {
    if (/^\d+$/.test(k)) return +k ? S.args[k - 1] : S.name;
    switch (k) {
      case "?": return String(S.status); case "#": return String(S.args.length); case "$": return String(S.pid); case "!": return S.bg; case "-": return Object.keys(S.set).filter((q) => q.length === 1 && S.set[q]).join(""); case "@": case "*": return S.args.join(" ");
      case "RANDOM": return String(Math.floor(Math.random() * 32768)); case "SECONDS": return String(Math.floor(now() - S.since)); case "LINENO": return String(S.row);
      case "_": return S.last ?? ""; case "PPID": return "1"; case "UID": case "EUID": return "0"; case "FUNCNAME": return S.fn; case "BASHPID": return String(S.me === S ? S.pid : (S.own ??= ++last)); case "EPOCHSECONDS": return String(Math.floor(Date.now() / 1000));
    }
    const v = S.vars.get(k)?.v; return isRow(v) ? v[0] : isMap(v) ? v.get("0") : v;
  }
  function assign(S, k, v, at) {
    const q = S.vars.get(k) ?? {}, mine = q.own === S; let own = null; if (q.ro) bad(`${k}: is read only`); if (q.as && typeof v === "string") v = q.as === "i" ? String(calc(v, S)) : q.as === "u" ? v.toUpperCase() : v.toLowerCase();
    if (at !== undefined && isMap(q.v)) { const m = mine ? q.v : new Map(q.v); m.set(String(at), v); v = m; own = S; }
    else if (at !== undefined) { const l = isRow(q.v) ? (mine ? q.v : q.v.slice()) : q.v === undefined ? [] : [q.v]; if (at < 0) at += l.length; if (!(at >= 0 && at < 1e5)) bad(`${k}: bad array subscript`); l[at] = v; v = l; own = S; }
    else if (isRow(q.v) && !isRow(v)) { const l = q.v.slice(); l[0] = v; v = l; }
    S.vars.set(k, { ...q, v, own }); if (q.x === undefined && S.set.a) S.vars.get(k).x = true;
  }
  /** The same for a name that comes as text. It can be name[3]. */
  const spot = (S, s) => { const m = s.match(/^([A-Za-z_]\w*)(?:\[(.*)\])?$/s) ?? bad(`${s}: is not an identifier`); return [m[1], m[2] === undefined ? undefined : isMap(S.vars.get(m[1])?.v) ? bare(m[2]) : Number(calc(m[2], S))]; };
  const store = (S, s, v) => { const [k, at] = spot(S, s); assign(S, k, v, at); }, look = (S, s) => { if (!s.includes("[")) return value(S, s); const [k, at] = spot(S, s); return item(S.vars.get(k)?.v, at); };
  const share = (S, k) => { S.vars.set(k, { ...S.vars.get(k), x: true }); };
  const outside = (S) => new Map([...S.vars].filter(([, q]) => q.x && typeof q.v === "string").map(([k, q]) => [k, { v: q.v, x: true }]));

  // ----- sums -----
  const sums = new Map(); // the ones it has read before, in pieces: a loop does the same sum again and again
  const read = (src) => [...src.matchAll(/\s+|"|(\d+#\w+|0[xX][\da-fA-F]+|\d+)|([A-Za-z_]\w*)|(<<=|>>=|\*\*|<<|>>|&&|\|\||\+\+|--|[-+*/%&|^<>=!]=|[^])/g)].filter((m) => m[1] ?? m[2] ?? m[3]).map((m) => ({ at: m.index, to: m.index + m[0].length, ...(m[1] ? { n: whole(m[1]) } : m[2] ? { v: m[2] } : { o: m[3] }) }));
  /** $(( )): whole numbers of 64 bits, the way C counts. */
  function calc(src, S, deep = 0) {
    let T = sums.get(src), i = 0, off = 0; if (!T) { if (sums.size > 500) sums.clear(); sums.set(src, (T = read(src))); } if (!T.length) return 0n; const fail = () => bad(`${src.trim()}: syntax error`);
    const wrap = (v) => BigInt.asIntN(64, v), o = () => T[i]?.o, eat = (s) => T[i]?.o === s && !!++i, when = (on, f) => { if (!on) off++; const v = f(); if (!on) off--; return v; };
    const num = (s = "") => (/^\s*[-+]?\d+\s*$/.test(s) ? (/^\s*-/.test(s) ? -whole(s.trim().slice(1)) : whole(s.trim().replace("+", ""))) : !s.trim() ? 0n : deep > 20 ? fail() : calc(s, S, deep + 1));
    const ref = () => {
      const r = { v: T[i++].v }; if (!eat("[")) return r; if (!isMap(S.vars.get(r.v)?.v)) { r.i = Number(comma()); if (!eat("]")) fail(); return r; }
      let k = i, deep = 0; while (k < T.length && (T[k].o !== "]" || deep--)) if (T[k++].o === "[") deep++; if (k >= T.length) fail(); r.i = bare(src.slice(T[i - 1].to, T[k].at)); i = k + 1; return r; // a name, and not a sum
    };
    const load = (r) => num(r.i === undefined ? value(S, r.v) : item(S.vars.get(r.v)?.v, r.i)), store = (r, v) => { if (!off) assign(S, r.v, String(v), r.i); return v; };
    const two = { "|": (a, b) => a | b, "^": (a, b) => a ^ b, "&": (a, b) => a & b, "==": (a, b) => a === b, "!=": (a, b) => a !== b, "<": (a, b) => a < b, "<=": (a, b) => a <= b, ">": (a, b) => a > b, ">=": (a, b) => a >= b, "<<": (a, b) => a << (b & 63n), ">>": (a, b) => a >> (b & 63n), "+": (a, b) => a + b, "-": (a, b) => a - b, "*": (a, b) => a * b, "/": (a, b) => (b ? a / b : off ? 0n : bad("division by zero")), "%": (a, b) => (b ? a % b : off ? 0n : bad("division by zero")), "**": (a, b) => (b < 0n || b > 4096n ? bad("exponent out of range") : a ** b) };
    const LEVEL = [["||"], ["&&"], ["|"], ["^"], ["&"], ["==", "!="], ["<", "<=", ">", ">="], ["<<", ">>"], ["+", "-"], ["*", "/", "%"], ["**"]];
    const comma = () => { let v = change(); while (eat(",")) v = change(); return v; };
    const change = () => { const from = i; if (T[i]?.v) { const r = ref(), s = o(); if (s === "=" || /^(?:<<|>>|[-+*/%&|^])=$/.test(s ?? "")) { i++; const b = change(); return store(r, s === "=" ? b : wrap(two[s.slice(0, -1)](load(r), b))); } i = from; } const c = level(0); if (!eat("?")) return c; const a = when(c, change); if (!eat(":")) fail(); const b = when(!c, change); return c ? a : b; };
    const level = (k) => {
      if (k === LEVEL.length) return one(); let a = level(k + 1);
      while (LEVEL[k].includes(o())) { const s = T[i++].o; if (s === "||") a = when(!a, () => level(k + 1)) || a ? 1n : 0n; else if (s === "&&") a = when(a, () => level(k + 1)) && a ? 1n : 0n; else { const v = two[s](a, level(s === "**" ? k : k + 1)); a = typeof v === "boolean" ? BigInt(v) : wrap(v); } }
      return a;
    };
    const one = () => {
      for (const s of ["++", "--"]) if (o() === s && T[i + 1]?.v) { i++; const r = ref(); return store(r, wrap(load(r) + (s === "++" ? 1n : -1n))); }
      if (eat("-")) return wrap(-one()); if (eat("+")) return one(); if (eat("!")) return one() ? 0n : 1n; if (eat("~")) return ~one(); if (eat("(")) { const v = comma(); if (!eat(")")) fail(); return v; }
      if (T[i]?.n !== undefined) return T[i++].n; if (!T[i]?.v) fail(); const r = ref(), v = load(r); if (eat("++")) store(r, wrap(v + 1n)); else if (eat("--")) store(r, wrap(v - 1n)); return v;
    };
    const v = comma(); if (i < T.length) fail(); return v;
  }
  function whole(s) { // 12, 0x1f, 017, 2#101
    const m = s.match(/^(\d+)#(\w+)$/); if (m) return [...m[2]].reduce((n, c) => { const v = /\d/.test(c) ? +c : /[a-z]/.test(c) ? c.charCodeAt(0) - 87 : c.charCodeAt(0) - (+m[1] > 36 ? 29 : 55); if (v >= +m[1]) bad(`${s}: value too great for base`); return n * BigInt(m[1]) + BigInt(v); }, 0n);
    if (/^0\d/.test(s)) { if (/[89]/.test(s)) bad(`${s}: value too great for base`); return BigInt("0o" + s.slice(1)); } return BigInt.asIntN(64, BigInt(s));
  }

  // ----- from words to text -----
  // A piece is [text, kind]. 0: written like that. 1: quoted. 2: came out of a variable, so it still gets split.
  const BREAK = [];
  function* pieces(w, S, io) {
    const out = [];
    for (const [k, p] of w.entries()) {
      if (typeof p === "string") { const m = !k && p.match(/^~(?=\/|$)/) && (p.length > 1 || w.length === 1); if (m) out.push([value(S, "HOME") ?? "/", 1]); out.push([m ? p.slice(1).replace(/^\/(?=.)/, (value(S, "HOME") ?? "/") === "/" ? "" : "/") : p, 0]); }
      else if (typeof p.q === "string") out.push([p.q, 1]); else if (p.way) out.push([way(p, S, io), 1]); else if (p.c) out.push([yield* capture(p.c, S, io), p.d ? 1 : 2]); else if (p.m) out.push([String(calc(yield* text(p.m, S, io), S)), p.d ? 1 : 2]); else out.push(...(yield* param(p, S, io)));
    }
    return out;
  }
  const text = function* (w, S, io) { if (w.length === 1 && typeof (w[0].q ?? 0) === "string") return w[0].q; return (yield* pieces(w, S, io)).map((p) => (p === BREAK ? " " : p[0])).join(""); };
  function* pattern(w, S, io) { let s = "", on = ""; for (const p of yield* pieces(w, S, io)) { const t = p === BREAK ? " " : p[0]; s += t; on += (p[1] === 1 ? "0" : "1").repeat(t.length); } return [s, on]; }
  function* capture(l, S, io) { // $( ): what the commands print, without the line ends at the end
    const out = [], n = l[0]; if (l.length === 1 && n.k === "cmd" && !n.w.length && !n.set.length && n.r.length === 1 && n.r[0].o === "<") { S.sub = 0; try { out.push(yield* rest(input(yield* text(n.r[0].w, S, io), S, io))); } catch (e) { if (e instanceof Jump) throw e; complain(S, io, e.message); S.sub = 1; } } // $(<file)
    else S.sub = yield* sub(l, fork(S), [io[0], { write: (s) => out.push(s) }, ...io.slice(2)]); return out.filter((s) => typeof s === "string").join("").replace(/\n+$/, "");
  }
  /** <( ) and >( ): a program next to the one that uses it. Gives the path of the pipe between them. */
  function way(p, S, io) {
    let n = 63; while (ways.has(`/dev/fd/${n}`)) n--; const path = `/dev/fd/${n}`, q = new Pipe(), T = fork(S); ways.set(path, q);
    (S.side ??= []).push({ path, q, out: p.out, gen: (function* () { try { yield* sub(p.way, T, p.out ? [q, ...io.slice(1)] : [io[0], q, ...io.slice(2)]); } catch (e) { if (e !== GONE) throw e; } finally { if (p.out) q.gone = true; else q.shut = true; } })() }); return path;
  }
  function* beside(S, main) { // runs them until that one is done
    const l = S.side; S.side = null; let r; const first = function* () { try { r = yield* main; } finally { for (const q of l) { ways.delete(q.path); if (q.out) q.q.shut = true; else { q.q.gone = true; q.gen.return(); } } } };
    yield* together([first(), ...l.map((q) => q.gen)]); return r;
  }
  function* param(p, S, io) {
    const kind = p.d ? 1 : 2, name = p.v; let o = p.o, k = p.i && (yield* text(p.i, S, io)); const all = k === "@" || k === "*", held = S.vars.get(name)?.v, map = isMap(held), row = map ? [...held.values()] : held === undefined ? [] : isRow(held) ? held : [held];
    if (p.ref && (all || p.names)) { const l = p.names ? [...S.vars.keys()].filter((q) => q.startsWith(name)).sort() : map ? [...held.keys()] : Object.keys(row); return l.flatMap((s, i) => (i ? [BREAK, [s, kind]] : [[s, kind]])); }
    let l = name === "@" || name === "*" ? S.args : all ? Object.values(row) : null; const star = name === "*" || k === "*";
    if (l && p.len) return [[String(l.length), kind]];
    if (l && o === ":") { const a = Number(calc(yield* text(p.w, S, io), S)), n = p.to && Number(calc(yield* text(p.to, S, io), S)), from = all ? l : [S.name, ...l], b = a < 0 ? from.length + a : a; l = from.slice(b, n === null ? undefined : b + n); if (!all && !b) l = from.slice(0, n === null ? undefined : n); o = undefined; }
    const nth = l || k === undefined ? undefined : map ? k : Number(calc(k, S)); let s = l ? undefined : nth !== undefined ? item(held, nth) : value(S, name); if (p.ref) s = s === undefined ? undefined : look(S, s);
    if (p.len) return [[String([...(s ?? "")].length), kind]];
    const none = l ? !l.length || (o?.[0] === ":" && l.every((q) => !q)) : s === undefined || (o?.[0] === ":" && s === ""), op = o?.at(-1), other = function* () { return (yield* pieces(p.w, S, io)).map((q) => (q !== BREAK && q[1] === 0 ? [q[0], 2] : q)); };
    if (/^:?[-=?+]$/.test(o ?? "")) {
      if (op === "+") return none ? [] : yield* other(); if (none) { if (op === "-") return yield* other(); const t = yield* text(p.w, S, io); if (op === "=") { assign(S, name, t, nth); return [[t, kind]]; } complain(S, io, `${name}: ${t || "parameter not set"}`); throw new Jump("fail", 1); }
      o = undefined;
    }
    if (!l && s === undefined) { if (S.set.u) { complain(S, io, `${name}: parameter not set`); throw new Jump("fail", 1); } if (!p.d) return []; s = ""; }
    if (o) {
      const cut = (f) => { if (l) l = l.map(f); else s = f(s); };
      if (o === ":") { const a = Number(calc(yield* text(p.w, S, io), S)), n = p.to && Number(calc(yield* text(p.to, S, io), S)), q = [...s], b = a < 0 ? q.length + a : a; s = b < 0 ? "" : q.slice(b, n === null ? undefined : n < 0 ? q.length + n : b + n).join(""); }
      else if (o[0] === "@") cut({ "@Q": (q) => quote(q) || "''", "@U": (q) => q.toUpperCase(), "@L": (q) => q.toLowerCase(), "@u": (q) => q.slice(0, 1).toUpperCase() + q.slice(1), "@E": (q) => escapes(q)[0] }[o]);
      else if (/^[\^,]/.test(o)) cut((q) => (o.length > 1 ? (o[0] === "^" ? q.toUpperCase() : q.toLowerCase()) : (o === "^" ? q.slice(0, 1).toUpperCase() : q.slice(0, 1).toLowerCase()) + q.slice(1)));
      else {
        const [g, on] = yield* pattern(p.w, S, io), re = glob(g, on), few = glob(g, on, "[^]", "?");
        if (o === "#") cut((q) => q.replace(new RegExp(`^(?:${few})`, "u"), "")); else if (o === "##") cut((q) => q.replace(new RegExp(`^(?:${re})`, "u"), "")); else if (o === "%") cut((q) => q.replace(new RegExp(`^([^]*)(?:${re})$`, "u"), "$1")); else if (o === "%%") cut((q) => q.replace(new RegExp(`^([^]*?)(?:${re})$`, "u"), "$1"));
        else if (g) { const to = yield* text(p.to, S, io), r = new RegExp(o === "/#" ? `^(?:${re})` : o === "/%" ? `(?:${re})$` : re, o === "//" ? "gu" : "u"); cut((q) => q.replace(r, (m) => (o === "//" && !m ? "" : to))); }
      }
    }
    if (!l) return [[s, kind]]; if (star && p.d) return [[l.join((value(S, "IFS") ?? " ").slice(0, 1)), 1]]; return l.flatMap((q, i) => (i ? [BREAK, [q, kind]] : [[q, kind]]));
  }
  function split(l, ifs) { // pieces, as the words of a command. Each: its text, and which of it can still be a pattern
    const out = []; let cur = null, was = ""; const end = () => { if (cur) out.push(cur); cur = null; }, add = (s, on) => { cur ??= ["", ""]; cur[0] += s; cur[1] += on.repeat(s.length); was = ""; };
    for (const p of l) {
      if (p === BREAK) { end(); was = ""; continue; } const [s, kind] = p; if (kind < 2) { if (s || kind) add(s, kind ? "0" : "1"); continue; }
      let from = 0; for (let i = 0; i <= s.length; i++) { const c = s[i]; if (c !== undefined && !ifs.includes(c)) continue; if (i > from) add(s.slice(from, i), "1"); from = i + 1; if (c === undefined) break; if (/\s/.test(c)) { if (cur) { end(); was = " "; } } else { if (cur) end(); else if (was !== " ") out.push(["", ""]); was = c; } }
    }
    end(); return out;
  }
  function* words(w, S, io) { // one word that was typed can become none, or many
    if (w.length === 1 && typeof w[0] === "string" && !/[*?[~(]/.test(w[0])) return [w[0]];
    const l = yield* pieces(w, S, io), ifs = value(S, "IFS") ?? " \t\n"; if (l.length === 1 && l[0] !== BREAK && ifs === " \t\n" && /^[\w./:%-]+$/.test(l[0][0])) return [l[0][0]]; // nothing in it to split or to look for
    return split(l, ifs).flatMap(([s, on]) => { if (S.set.f || !wild(s, on)) return [s]; const l = files(s, on, S); return l.length || S.set.nullglob ? l : [s]; });
  }
  function files(s, on, { cwd, set: { dotglob, nocaseglob } }) { // the files a pattern fits
    let l = [""], i = 0;
    while (i < s.length) {
      let e = s.indexOf("/", i); if (e < 0) e = s.length; const g = s.slice(i, e), m = on.slice(i, e), more = s.slice(e).match(/^\/+/)?.[0] ?? "", left = e + more.length < s.length; i = e + more.length;
      if (!g || !wild(g, m)) { l = l.map((p) => p + g + more).filter((p) => fs.dir(norm(p, cwd)) || (!left && fs.get(norm(p, cwd)))); continue; }
      const re = new RegExp(`^${glob(g, m, "[^/]")}$`, nocaseglob ? "iu" : "u"); l = l.flatMap((p) => (fs.names(norm(p || ".", cwd)) ?? []).filter((k) => re.test(k) && (k[0] !== "." || g[0] === "." || dotglob)).map((k) => p + k)).filter((p) => !more || fs.dir(norm(p, cwd))).map((p) => p + more);
    }
    return l.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  }

  // ----- files -----
  const slot = (p) => p.match(/^\/(?:dev\/fd|proc\/self\/fd)\/(\d+)$/)?.[1] ?? { "/dev/stdin": 0, "/dev/stdout": 1, "/dev/stderr": 2 }[p];
  function input(p, S, io) { const q = norm(p, S.cwd), n = slot(q); if (ways.has(q)) return ways.get(q); if (n !== undefined) return io?.[n] ?? bad(`${p}: No such file or directory`); const f = fs.open(q); if (f) return f; const k = fs.get(q); return k ? from(k) : bad(`${p}: ${fs.dir(q) ? "Is a directory" : "No such file or directory"}`); }
  function output(p, S, io, more) {
    const q = norm(p, S.cwd), n = slot(q); if (ways.has(q)) return ways.get(q); if (n !== undefined) return io[n] ?? bad(`${p}: No such file or directory`); const f = fs.open(q); if (f) return f; if (p === "" || fs.dir(q)) bad(`${p}: ${p ? "Is a directory" : "No such file or directory"}`); if (!fs.dir(norm("..", q))) bad(`${p}: No such file or directory`);
    const had = fs.get(q); if (!more || !had) fs.put(q, had ? { ...note(""), mode: had.mode } : note("")); return { write(s) { fs.put(q, longer(fs.get(q) ?? note(""), s)); } };
  }
  function* redirect(l, S, io) { // what < and > do to a command's files
    const to = [...io];
    for (const r of l) {
      if (r.o === "<<") { to[r.n] = from({ t: yield* text(r.t, S, io) }); continue; } const w = yield* text(r.w, S, io);
      if (r.o === "<<<") to[r.n] = from({ t: w + "\n" }); else if (r.o === "<") to[r.n] = input(w, S, to); else if (/^[<>]&$/.test(r.o) && /^(\d+|-)$/.test(w)) to[r.n] = w === "-" ? NOWHERE : to[w] ?? bad(`${w}: bad file descriptor`);
      else { to[r.n] = output(w, S, to, r.o.includes(">>")); if (r.o.includes("&")) to[2] = to[1] = to[r.n]; }
    }
    return to;
  }
  const complain = (S, io, s) => (io[2] ?? NOWHERE).write(`${S.script ? `${S.name}: line ${S.row}: ` : ""}${s}\n`);

  // ----- commands -----
  function* together(l) { // several at once, until all of them are done
    const p = l.map((gen) => ({ gen, at: 0 }));
    try {
      while (p.some((q) => !q.done)) {
        let idle = true, soon = 9; const t = now();
        for (const q of p) { if (q.done) continue; if (q.at > t) { soon = Math.min(soon, q.at - t); continue; } const r = q.gen.next(); if (r.done) q.done = true; if (r.value !== IDLE) { if (!r.done && r.value > 0) { q.at = t + r.value; soon = Math.min(soon, r.value); } else idle = false; } }
        if (p.some((q) => !q.done)) yield !idle ? 0 : soon < 9 ? Math.min(soon, 0.05) : IDLE;
      }
    } finally { for (const q of p) if (!q.done) q.gen.return(); }
  }
  function* pipeline(n, S, io) {
    if (n.l.length === 1) { S.soft++; try { return (yield* run(n.l[0], S, io)) ? 0 : 1; } finally { S.soft--; } }
    const N = n.l.length, way = Array.from({ length: N - 1 }, () => new Pipe()), end = Array(N).fill(0);
    yield* together(n.l.map(function* (q, k) { const f = [k ? way[k - 1] : io[0], k < N - 1 ? way[k] : io[1], ...io.slice(2)]; try { end[k] = yield* sub([q], fork(S), f); } catch (e) { if (e !== GONE) throw e; end[k] = 141; } finally { if (k) way[k - 1].gone = true; if (k < N - 1) way[k].shut = true; } }));
    S.vars.set("PIPESTATUS", { v: end.map(String) }); const r = S.set.pipefail ? end.findLast((v) => v) ?? 0 : end[N - 1]; return n.not ? (r ? 0 : 1) : r;
  }
  function* all(l, S, io) { let r = 0; for (const n of l) r = yield* run(n, S, io); return r; }
  function* softly(l, S, io) { S.soft++; try { return yield* all(l, S, io); } finally { S.soft--; } } // a condition may fail
  function* sub(l, T, io) { // in a shell of its own, which exit ends
    let more = null; try { yield* all(l, T, io); } catch (e) { more = after(e, T); } const r = yield* leave(T, io); if (more) throw more; return r;
  }
  /** Something came all the way out of a shell. Returns what still has to go on from there. */
  function after(e, T) { if (!(e instanceof Jump) || e === GONE || e.k === "die") throw e; if (/exit|return|fail|sig/.test(e.k)) T.status = e.n; return e.k === "sig" && (e.pid === undefined || e.pid !== (T.me === T ? T.pid : T.own)) ? e : null; }
  function* heard(e, S, io) { // a signal. With a trap for it, that is all that happens
    const t = e instanceof Jump && e.k === "sig" && e.sig !== "KILL" ? S.trap[e.sig] : undefined; if (t === undefined) throw e; if (t) { const r = S.status; yield* body(t, S, io); S.status = r; } return e.pid ? 0 : e.n;
  }
  function* leave(T, io) { const t = T.trap.EXIT; if (t) { const r = T.status; T.trap = {}; yield* body(t, T, io); T.status = r; } return T.status; }
  function* turn(l, S, io) { // once around a loop. Returns whether to go on
    try { S.loop = yield* all(l, S, io); return true; } catch (e) { if (!(e instanceof Jump) || !/break|continue/.test(e.k)) throw e; if (--e.n > 0) throw e; S.loop = 0; return e.k === "continue"; }
  }
  const done = (S, r) => { S.status = r; if (r && S.set.e && !S.soft) throw new Jump("exit", r); return r; };
  function* run(n, S, io) {
    if (!(++steps % 32)) try { yield 0; } catch (e) { yield* heard(e, S, io); } if (S.me.sig.length && !S.away) yield* heard(S.me.sig.shift(), S, io); let r;
    if (n.r?.length && n.k !== "cmd") { try { io = yield* redirect(n.r, S, io); } catch (e) { if (e instanceof Jump) throw e; complain(S, io, e.message); return done(S, 1); } if (S.side) return yield* beside(S, run({ ...n, r: null }, S, io)); }
    switch (n.k) {
      case "cmd": case "|": case "(":
        try { r = yield* n.k === "cmd" ? simple(n, S, io) : n.k === "|" ? pipeline(n, S, io) : sub(n.l, fork(S), [...io]); } catch (e) { r = yield* heard(e, S, io); }
        if (n.not) return (S.status = r); if (r && S.trap.ERR && !S.soft && !S.kept) { S.status = r; yield* body(S.trap.ERR, S, io); } return done(S, r);
      case "&&": case "||": { S.soft++; try { r = yield* run(n.a, S, io); } finally { S.soft--; } return (n.k === "&&") === !r ? yield* run(n.b, S, io) : r; }
      case "&": {
        if (procs.size >= CROWD) { crowd?.(); complain(S, io, "can’t fork: Try again"); return done(S, 1); }
        const p = { pid: ++last, id: 1 + Math.max(0, ...[...procs.values()].map((q) => q.id)), s: n.s, at: 0, tell: S.tty, gen: sub([n.n], Object.assign(fork(S), { soft: 0, away: true, own: last }), [NOWHERE, ...io.slice(1)]) }; procs.set(p.pid, p); S.kids.add(p.pid); S.bg = String(p.pid); if (S.tty) io[2].write(`[${p.id}] ${p.pid}\n`); return done(S, 0);
      }
      case "{": return yield* all(n.l, S, io);
      case "if": for (const [c, b] of n.l) if (!(yield* softly(c, S, io))) return yield* all(b, S, io); return n.e.length ? yield* all(n.e, S, io) : (S.status = 0);
      case "while": S.loop = 0; for (let r = 0; ; r = S.loop) { if (!(yield* softly(n.c, S, io)) === !!n.until) return (S.status = r); S.loop = 0; if (!(yield* turn(n.b, S, io))) return (S.status = S.loop); }
      case "for": { const l = []; if (n.got) l.push(...n.got); else if (n.w) for (const w of n.w) l.push(...(yield* words(w, S, io))); else l.push(...S.args); if (S.side) return yield* beside(S, run({ ...n, r: null, got: l }, S, io)); S.loop = 0; for (const v of l) { try { assign(S, n.v, v); } catch (e) { complain(S, io, e.message); return done(S, 1); } if (!(yield* turn(n.b, S, io))) break; } return (S.status = S.loop); }
      case "each": { const m = function* (q) { return q ? calc(yield* text(q, S, io), S) : 1n; }; S.loop = 0; try { for (yield* m(n.m[0]); yield* m(n.m[1]); yield* m(n.m[2])) if (!(yield* turn(n.b, S, io))) break; } catch (e) { if (e instanceof Jump) throw e; complain(S, io, e.message); return done(S, 1); } return (S.status = S.loop); }
      case "select": {
        const l = []; for (const w of n.w ?? []) l.push(...(yield* words(w, S, io))); if (!l.length) return done(S, 0); let menu = true; S.loop = 0;
        for (;;) { if (menu) io[2].write(l.map((s, k) => `${k + 1}) ${s}\n`).join("")); io[2].write(value(S, "PS3") ?? "#? "); const s = yield* line(io[0]); if (s === null) return done(S, S.loop); const q = s.trim(); assign(S, "REPLY", q); menu = !q; if (!q) continue; assign(S, n.v, l[q - 1] ?? ""); if (!(yield* turn(n.b, S, io))) return done(S, S.loop); }
      }
      case "case": { const s = yield* text(n.w, S, io); let on = false; r = 0; for (const [l, b, fall] of n.l) { for (const p of on ? [] : l) if (like(s, yield* pattern(p, S, io), S)) { on = true; break; } if (on) { r = yield* all(b, S, io); if (!fall) return r; on = fall === 1; } } return (S.status = r); }
      case "((": case "[[": { try { r = n.k === "((" ? calc(yield* text(n.m, S, io), S) : yield* judge(n.x, S, io); } catch (e) { if (e instanceof Jump) throw e; complain(S, io, e.message); return done(S, 1); } return done(S, r ? 0 : 1); }
      case "fn": S.fns.set(n.v, Object.assign(n.b, { src: n.s })); return done(S, 0);
      case "time": { const t = now(); r = yield* run(n.n, S, io), s = now() - t, w = (v) => `${Math.floor(v / 60)}m${(v % 60).toFixed(2)}s`; io[2].write(`\nreal\t${w(s)}\nuser\t0m0.00s\nsys\t0m0.00s\n`); return r; }
    }
  }
  const like = (s, [g, on], S) => new RegExp(`^${glob(g, on)}$`, S.set.nocasematch ? "iu" : "u").test(s), DECLARE = /^(export|local|readonly|typeset|declare|alias)$/;
  function* simple(n, S, io) {
    const w = [], late = [], name = () => w[0], go = function* (g) { return yield* S.side ? beside(S, g) : g; }; S.sub = 0; S.row = n.at; let to = io;
    try {
      for (const q of n.w) { if (q.a) { w.push(q.a.v); late.push(q.a); } else if (w.length && DECLARE.test(name()) && typeof q[0] === "string" && /^[A-Za-z_]\w*\+?=/.test(q[0])) w.push(yield* text(q, S, io)); else w.push(...(yield* words(q, S, io))); }
      if (!w.length) { if (n.r.length) yield* redirect(n.r, S, io); for (const a of n.set) yield* put(a, S, io); return S.sub; }
      if (n.r.length) to = yield* redirect(n.r, S, io);
    } catch (e) { if (e instanceof Jump) throw e; complain(S, io, e.message); if (/read only|substitution|syntax error|division|base|range/.test(e.message)) throw new Jump("fail", 1); return e.status ?? 1; }
    if (S.set.x) trace(w, S, io); S.last = w.at(-1);
    const kept = n.set.map((a) => { const q = S.vars.get(a.v); if (q) q.own = null; return [a.v, q]; });
    try {
      for (const a of n.set) { yield* put(a, S, to); share(S, a.v); }
      if (name() === "exec") { if (w.length === 1) { Object.assign(io, to); return 0; } throw new Jump("exit", yield* go(invoke(w.slice(1), S, to, true))); }
      const r = yield* go(invoke(w, S, to)); for (const a of late) { const q = S.vars.get(a.v), ro = q?.ro; if (ro) q.ro = false; yield* put(a, S, to); if (ro) S.vars.get(a.v).ro = true; } return r; // local a=(1 2 3)
    } catch (e) { if (e instanceof Jump) throw e; complain(S, to, e.message); return e.status ?? 1; } finally { for (const [k, v] of kept) if (v) S.vars.set(k, v); else S.vars.delete(k); }
  }
  const trace = (w, S, io) => { if (w.length) io[2].write(`+ ${w.map((s) => quote(s) || "''").join(" ")}\n`); };
  function* put(a, S, io) { // name=value
    const was = S.vars.get(a.v)?.v, map = isMap(was), key = function* (i) { const t = yield* text(i, S, io); return map ? t : Number(calc(t, S)); };
    if (a.l) {
      const l = map ? new Map(a.more ? was : []) : !a.more || was === undefined ? [] : isRow(was) ? was.slice() : [was];
      let n = l.length; for (const w of a.l) if (w.i) { const k = yield* key(w.i), v = yield* text(w.w, S, io); if (map) l.set(k, v); else { l[k] = v; n = k + 1; } } else { const q = yield* words(w, S, io); if (map) bad(`${a.v}: ${q[0]}: needs a name, as in [name]=value`); for (const s of q) l[n++] = s; }
      return assign(S, a.v, l);
    }
    const at = a.i ? yield* key(a.i) : undefined, v = yield* text(a.w, S, io), had = at === undefined ? value(S, a.v) : item(was, at); assign(S, a.v, a.more ? (had ?? "") + (S.vars.get(a.v)?.as === "i" ? `+(${v})` : v) : v, at);
  }
  /** Runs a command. plain: not a function or an alias with that name. */
  function* invoke([name, ...a], S, io, plain) {
    const f = !plain && S.fns.get(name), al = !plain && S.alias.get(name), x = context(S, io, name);
    try {
      if (al !== undefined && al !== false && S.off !== name) { const was = [S.off, S.args]; S.off = name; S.args = a; try { return yield* all(parser(`${al} "$@"`).list(), S, io); } finally { [S.off, S.args] = was; } }
      if (f) return yield* call(f, a, S, io, name); if (Object.hasOwn(BUILT, name)) return yield* result(BUILT[name](a, x), x);
      const p = find(name, S) ?? bad("not found", 127); if (Array.isArray(p)) return yield* result(p[0](a, { ...x, name: p[1] }), x); if (typeof p === "function") return yield* result(p(a, x), x);
      if (p.t === undefined) bad("not executable: 64-bit ELF file", 126); const by = p.t.match(/^#!\s*(\S+)/)?.[1]; if (by && !/(sh|busybox|toybox)$/.test(by)) bad(`${by}: No such file or directory`, 127); return yield* script(p.t, name, a, S, io);
    } catch (e) { if (e instanceof Jump) throw e; if (e.constructor !== Error && e.constructor !== SyntaxError && e.constructor !== Unfinished) console.warn(e); complain(S, io, `${name}: ${e.constructor === Error || e.constructor === SyntaxError || e.constructor === Unfinished ? e.message : "that didn’t work"}`); return e.status ?? 1; }
  }
  function* result(r, x) { if (r?.next) r = yield* r; if (typeof r === "string") { yield* x.say(r); return 0; } return r === undefined || r === true ? 0 : r === false ? 1 : r; }
  const deeper = (S, io) => { if (S.deep >= DEEPEST) { complain(S, io, "too much inside each other, so all of it was stopped"); throw new Jump("die", 137); } };
  function* call(b, a, S, io, fn) { // a function
    deeper(S, io);
    const was = [S.args, S.kept, S.fn]; S.args = a; S.kept = new Map(); S.fn = fn; S.deep++;
    try { return yield* run(b, S, io); } catch (e) { if (e instanceof Jump && e.k === "return") return e.n; throw e; } finally { for (const [k, v] of S.kept) if (v) S.vars.set(k, v); else S.vars.delete(k); [S.args, S.kept, S.fn] = was; S.deep--; }
  }
  function* body(t, S, io) { // a whole text, one line after the other
    const p = parser(t); let r = 0; for (;;) { let l; try { l = p.next(); } catch (e) { complain(Object.assign(S, { row: e.row ?? t.split("\n").length }), io, e.message); return (S.status = 2); } if (!l) return r; r = yield* all(l, S, io); }
  }
  /** A script, in a shell of its own that only knows what was exported. */
  function* script(t, name, a, S, io, more) {
    deeper(S, io); const T = open({ name, args: a, cwd: S.cwd, vars: outside(S), deep: S.deep + 1, script: true, ...more });
    let on = null; try { yield* body(t, T, [...io]); } catch (e) { on = after(e, T); } const r = yield* leave(T, io); if (on) throw on; return r;
  }

  // ----- [ ] and [[ ]] -----
  const about = { e: (q, p) => !!q || fs.dir(p), f: (q, p) => !!q && !q.dev && !fs.dir(p), d: (q, p) => fs.dir(p), s: (q, p) => fs.dir(p) || (q?.n ?? 0) > 0, r: (q, p) => !!q || fs.dir(p), w: (q, p) => !!q || fs.dir(p), x: (q, p) => fs.dir(p) || !!((q?.mode ?? 0o644) & 0o111), b: (q) => q?.dev === "b", c: (q) => q?.dev === "c", p: () => false, S: () => false, O: (q, p) => !!q || fs.dir(p), G: (q, p) => !!q || fs.dir(p), u: () => false, g: () => false, k: () => false };
  function check1(o, s, S, io) { // -f and the others with one word
    const c = o[1]; if (c === "z") return s === ""; if (c === "n") return s !== ""; if (c === "t") return !!io[s]?.tty; if (c === "v") return look(S, s) !== undefined; if (c === "o") return !!S.set[letter(s)]; if (c === "L" || c === "h") return fs.link(norm(s, S.cwd)) !== undefined; if (!s) return false; const p = norm(s, S.cwd); return about[c] ? about[c](fs.get(p), p) : bad(`${o}: unknown operator`, 2);
  }
  function check2(o, a, b, S, num) {
    if (o === "=" || o === "==") return a === b; if (o === "!=") return a !== b; if (o === "<") return a < b; if (o === ">") return a > b; const A = () => fs.get(norm(a, S.cwd)), B = () => fs.get(norm(b, S.cwd)); if (o === "-nt") return (A()?.at ?? 0) > (B()?.at ?? 0); if (o === "-ot") return (A()?.at ?? 0) < (B()?.at ?? 0); if (o === "-ef") return norm(a, S.cwd) === norm(b, S.cwd);
    const x = num(a), y = num(b); return { "-eq": x === y, "-ne": x !== y, "-lt": x < y, "-le": x <= y, "-gt": x > y, "-ge": x >= y }[o];
  }
  const TWO = /^(=|==|!=|<|>|-(eq|ne|lt|le|gt|ge|nt|ot|ef))$/, ONE = /^-[bcdefghknoprstuvwxzLOSG]$/, plainly = (s) => (/^\s*[-+]?\d+\s*$/.test(s) ? BigInt(s.trim().replace(/^\+/, "")) : bad(`${s}: bad number`, 2));
  function test(a, S, io) { // what is between [ and ]. How many words there are decides what they mean
    let i = 0; const n = a.length; if (!n) return false; if (n === 1) return a[0] !== ""; if (n === 3 && TWO.test(a[1])) return check2(a[1], a[0], a[2], S, plainly);
    const or = () => { let v = and(); while (a[i] === "-o") { i++; const w = and(); v = v || w; } return v; }, and = () => { let v = not(); while (a[i] === "-a") { i++; const w = not(); v = v && w; } return v; };
    const not = () => {
      if (i >= n) bad("argument expected", 2); if (TWO.test(a[i + 1] ?? "") && i + 2 < n) { const v = check2(a[i + 1], a[i], a[i + 2], S, plainly); i += 3; return v; } if (a[i] === "!" && i + 1 < n) { i++; return !not(); }
      if (a[i] === "(" && i + 1 < n) { i++; const v = or(); if (a[i++] !== ")") bad("missing )", 2); return v; } if (ONE.test(a[i]) && i + 1 < n && !(/^-[ao]$/.test(a[i + 1]) && i + 2 < n)) { i += 2; return check1(a[i - 2], a[i - 1], S, io); } return a[i++] !== "";
    };
    const v = or(); if (i < n) bad(`${a[i]}: unexpected operator`, 2); return v;
  }
  function* judge([o, a, b], S, io) {
    if (o === "&&") return (yield* judge(a, S, io)) && (yield* judge(b, S, io)); if (o === "||") return (yield* judge(a, S, io)) || (yield* judge(b, S, io)); if (o === "!") return !(yield* judge(a, S, io));
    const s = yield* text(a, S, io); if (b === undefined) return check1(o, s, S, io); if (o === "=" || o === "==" || o === "!=") return like(s, yield* pattern(b, S, io), S) === (o !== "!=");
    if (o === "=~") { let r = ""; for (const p of yield* pieces(b, S, io)) r += p[1] === 1 ? esc(p[0]) : p[0].replace(/\[:(\w+):\]/g, (m, k) => CLASS[k] ?? m); let m; try { m = s.match(new RegExp(r, S.set.nocasematch ? "i" : "")); } catch { bad(`${r}: bad pattern`, 2); } S.vars.set("BASH_REMATCH", { v: m ? m.map((q) => q ?? "") : [] }); return !!m; }
    return check2(o, s, yield* text(b, S, io), S, (q) => calc(q, S));
  }

  // ----- the commands that are part of the shell -----
  /** What a program gets to work with. */
  const context = (S, io, name) => ({
    S, io, in: io[0], fs, name, where: (s) => whereIs(s, S), value: (k) => value(S, k), path: (p) => norm(p, S.cwd), open: (p) => (p === "-" ? io[0] : input(p, S, io)), create: (p, more) => output(p, S, io, more), run: (w, to = io) => invoke(w, S, to, true), script: (t, n, a, more) => script(t, n, a, S, io, more), find: (n) => find(n, S), builtin: (n) => Object.hasOwn(BUILT, n), procs, now,
    out: (s) => io[1].write(s), err: (s) => complain(S, io, `${name}: ${s}`), *say(s) { while (io[1].full) yield IDLE; io[1].write(s); },
    /** Reads files one after the other, or what is piped in. Each call gives the next line, without its line end, and null at the end. */
    reader(l) {
      const q = l.length ? [...l] : ["-"]; let f = null;
      const r = function* () { for (;;) { while (io[1].full) yield IDLE; if (!(++steps % 256)) yield 0; if (!f) { if (!q.length) return null; r.file = q.shift(); r.n = 0; try { f = r.file === "-" ? io[0] : input(r.file, S, io); } catch (e) { complain(S, io, `${name}: ${e.message}`); r.bad = 1; continue; } } const s = yield* line(f); if (s === null) { f = null; continue; } r.n++; r.nl = s.endsWith("\n"); return r.nl ? s.slice(0, -1) : s; } };
      r.bad = 0; r.skip = () => { f = null; }; return r;
    },
  });
  const pair = (s) => { const k = s.search(/\+?=/); return k < 0 ? [s] : [s.slice(0, k), s.slice(s.indexOf("=", k) + 1), s[k] === "+"]; }, wrong = (k) => /^[A-Za-z_]\w*$/.test(k) || bad(`${k}: is not an identifier`);
  const jump = (k) => ([n], x) => { throw new Jump(k, k === "break" || k === "continue" ? Math.max(1, +n || 1) : n === undefined ? x.S.status : Number(n) & 255); };
  const declare = (a, x, f) => { for (const s of a) { const [k, v, more] = pair(s), n = k.replace(/\[.*\]$/s, ""); wrong(n); f(n); if (v !== undefined) store(x.S, k, more ? (look(x.S, k) ?? "") + v : v); } };
  const local = (a, x) => { declare(a, x, (k) => { if (!x.S.kept.has(k)) x.S.kept.set(k, x.S.vars.get(k)); if (x.S.vars.has(k)) x.S.vars.set(k, { ...x.S.vars.get(k), v: undefined }); }); };
  const whole1 = (v) => (isMap(v) || isRow(v) ? `(${(isMap(v) ? [...v] : Object.entries(v)).map(([k, s]) => `[${isMap(v) ? quote(k) : k}]=${quote(s) || "''"}`).join(" ")})` : quote(v) || "''");
  const listed = (S, f, pre) => [...S.vars].filter(([k, q]) => f(q, k)).sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, q]) => `${pre}${isMap(q.v) && pre ? "-A " : ""}${k}${q.v === undefined ? "" : "=" + whole1(q.v)}\n`).join("");
  const LONG = { e: "errexit", u: "nounset", x: "xtrace", f: "noglob", a: "allexport", n: "noexec", v: "verbose", C: "noclobber", m: "monitor", h: "hashall", b: "notify" }, letter = (s) => Object.keys(LONG).find((c) => LONG[c] === s) ?? s, SHOPT = ["dotglob", "extglob", "nocaseglob", "nocasematch", "nullglob"];
  const WORDS = /^(if|then|else|elif|fi|case|esac|for|select|while|until|do|done|in|function|time|[{}!]|\[\[|\]\])$/;
  const BUILT = {
    ":": () => 0, true: () => 0, false: () => 1, break: jump("break"), continue: jump("continue"), return: jump("return"), exit: jump("exit"),
    echo(a) { let end = "\n", on = false; while (/^-[neE]+$/.test(a[0] ?? "")) { const f = a.shift(); if (f.includes("n")) end = ""; if (/[eE]/.test(f)) on = f.match(/[eE]/g).at(-1) === "e"; } const [s, cut] = on ? escapes(a.join(" "), true) : [a.join(" "), false]; return s + (cut ? "" : end); },
    printf(a, x) { const to = a[0] === "-v" ? a.splice(0, 2)[1] ?? bad("-v needs a name") : null; if (a[0] === "--") a.shift(); const [f = bad("Needs a format"), ...l] = a; let r = 0; const s = format(f, l, { esc: escapes, str: (v = "") => v, chr: (v) => v.slice(0, 1), num: (v = "") => { const t = String(v).trim(); if (/^['"]/.test(t)) return BigInt(t.codePointAt(1) ?? 0); if (!t) return 0n; if (/^[-+]?(0[xX][\da-fA-F]+|\d+)$/.test(t)) { const m = t.replace(/^[-+]/, ""), n = whole(m); return t[0] === "-" ? -n : n; } const n = parseFloat(t); if (String(+t) === "NaN") { x.err(`${t}: expected a number`); r = 1; } return Number.isNaN(n) ? 0n : n; } }); if (to) store(x.S, to, s); else x.out(s); return r; },
    test: (a, x) => test(a, x.S, x.io), "[": (a, x) => (a.pop() === "]" ? test(a, x.S, x.io) : bad("missing ]", 2)),
    cd(a, { S, out }) { a = a.filter((s) => !/^-[LP]$/.test(s)); const back = a[0] === "-", q = back ? value(S, "OLDPWD") ?? bad("no OLDPWD") : a[0] ?? value(S, "HOME") ?? "/", p = norm(q, S.cwd); if (!fs.dir(p)) bad(`${q}: ${fs.get(p) ? "Not a directory" : "No such file or directory"}`); assign(S, "OLDPWD", S.cwd); S.cwd = p; assign(S, "PWD", p); if (back) out(p + "\n"); },
    pwd: (a, { S }) => S.cwd + "\n", shift: ([n = 1], { S }) => { if (+n > S.args.length) bad("nothing to shift"); S.args = S.args.slice(+n); }, let: (a, { S }) => a.map((s) => calc(s, S)).at(-1) !== 0n,
    *eval(a, { S, io }) { return yield* body(a.join(" "), S, io); },
    *"."([p = bad("Needs a file"), ...a], { S, io }) { const q = { t: yield* rest(input(p, S, io)) }, was = [S.args, S.name, S.script]; deeper(S, io); S.deep++; if (a.length) S.args = a; [S.name, S.script] = [p, true]; try { return yield* body(q.t ?? "", S, io); } catch (e) { if (e instanceof Jump && e.k === "return") return e.n; throw e; } finally { S.deep--; if (a.length) S.args = was[0]; [, S.name, S.script] = was; } },
    export(a, x) { const off = a[0] === "-n"; a = a.filter((s) => !/^-[np]$/.test(s)); if (!a.length) return listed(x.S, (q) => q.x, "export "); declare(a, x, (k) => { if (off) x.S.vars.set(k, { ...x.S.vars.get(k), x: false }); }); if (!off) for (const s of a) share(x.S, pair(s)[0]); },
    readonly(a, x) { a = a.filter((s) => s !== "-p"); if (!a.length) return listed(x.S, (q) => q.ro, "readonly "); declare(a, x, () => {}); for (const s of a) x.S.vars.get(pair(s)[0]).ro = true; }, local: (a, x) => (x.S.kept ? BUILT.typeset(a, x) : bad("only works in a function")),
    typeset(a, x) {
      const { S } = x, l = a.filter((s) => !/^[-+]/.test(s)), f = a.filter((s) => s[0] === "-").join(""), off = a.filter((s) => s[0] === "+").join("");
      if (/[fF]/.test(f)) { let r = 0; for (const k of l.length ? l : [...S.fns.keys()].sort()) { const q = S.fns.get(k); if (!q) r = 1; else x.out(f.includes("F") ? `${l.length ? "" : "typeset -f "}${k}\n` : q.src + "\n"); } return r; }
      if (!l.length) return listed(S, (q) => !/[aAixr]/.test(f) || (f.includes("a") && isRow(q.v)) || (f.includes("A") && isMap(q.v)) || (f.includes("i") && q.as === "i") || (f.includes("x") && q.x) || (f.includes("r") && q.ro), "typeset "); if (f.includes("p")) return l.map((k) => (S.vars.has(k) ? listed(S, (q, n) => n === k, "typeset ") : bad(`${k}: not found`))).join("");
      const names = l.map((s) => pair(s)[0].replace(/\[.*/s, "")); (S.kept && !f.includes("g") ? local : declare)(names, x, () => {}); // first what kind it is, then what is in it
      for (const k of names) { const q = { ...S.vars.get(k) }, as = f.match(/[iul]/)?.[0]; if (as) q.as = as; if (/[iul]/.test(off)) q.as = null; if (/x/.test(f + off)) q.x = f.includes("x"); if (/[aA]/.test(f) && !isRow(q.v) && !isMap(q.v)) q.v = f.includes("A") ? new Map() : q.v === undefined ? [] : [q.v]; S.vars.set(k, q); if (as && typeof q.v === "string") assign(S, k, q.v); }
      declare(l.filter((s) => pair(s)[1] !== undefined), x, () => {}); if (f.includes("r")) for (const k of names) S.vars.get(k).ro = true;
    },
    unset(a, { S }) {
      const f = a[0] === "-f"; for (const s of a.filter((q) => !/^-[fv]$/.test(q))) {
        if (f) { S.fns.delete(s); continue; } if (S.vars.get(s.replace(/\[.*/s, ""))?.ro) bad(`${s}: is read only`); if (!s.includes("[")) { if (!S.vars.delete(s)) S.fns.delete(s); continue; }
        const [k, at] = spot(S, s), q = S.vars.get(k); if (!q || q.v === undefined) continue; q.own = null; if (isMap(q.v)) { q.v = new Map(q.v); q.v.delete(at); } else { q.v = isRow(q.v) ? q.v.slice() : [q.v]; delete q.v[at < 0 ? at + q.v.length : at]; }
      }
    },
    set(a, { S }) {
      if (!a.length) return listed(S, () => true, "");
      while (a.length) { const s = a[0], on = s[0] === "-"; if (s === "--") { S.args = a.slice(1); return; } if (!/^[-+]./.test(s)) { S.args = a; return; } a.shift(); if (s[1] === "o") { const k = a.shift(); if (k === undefined) return Object.values(LONG).concat("pipefail").sort().map((q) => `${q.padEnd(12)}${S.set[letter(q)] ? "on" : "off"}\n`).join(""); if (k !== "pipefail" && !Object.values(LONG).includes(k)) bad(`${k}: bad option`); S.set[letter(k)] = on; } else for (const c of s.slice(1)) { if (!LONG[c]) bad(`-${c}: unknown option`); S.set[c] = on; } }
    },
    shopt(a, { S }) { const f = a.filter((s) => s[0] === "-").join(""), l = a.filter((s) => s[0] !== "-"); for (const k of l) if (!SHOPT.includes(k)) bad(`${k}: invalid shell option name`); if (/[su]/.test(f) && l.length) { for (const k of l) S.set[k] = f.includes("s"); return; } const on = (k) => k === "extglob" || !!S.set[k]; if (f.includes("q")) return l.every(on); return (l.length ? l : SHOPT).map((k) => `${k.padEnd(16)}${on(k) ? "on" : "off"}\n`).join(""); }, // extglob is always on, as in mksh
    *mapfile(a, { S, io }) {
      const o = {}; while (/^-./.test(a[0] ?? "")) { const s = a.shift(); if (s[1] === "t") o.t = true; else o[s[1]] = s.slice(2) || a.shift(); } const f = io[o.u ?? 0] ?? NOWHERE, end = o.d === undefined ? "\n" : o.d[0] ?? "\0", l = [];
      for (let k = 0; !(+o.n > 0) || l.length < +o.n; k++) { const s = yield* line(f, end); if (s === null) break; if (!(k % 256)) yield 0; if (k >= (+o.s || 0)) l.push(o.t && s.endsWith(end) ? s.slice(0, -1) : s); } S.vars.set(a[0] ?? "MAPFILE", { v: l });
    },
    *read(a, { S, io }) {
      const o = {}; while (/^-./.test(a[0] ?? "")) { const s = a.shift(); if (s === "--") break; for (let k = 1; k < s.length; k++) { const c = s[k]; if ("rs".includes(c)) o[c] = true; else if ("pdntua".includes(c)) { o[c] = s.slice(k + 1) || (a.shift() ?? bad(`-${c} needs a value`)); break; } else bad(`-${c}: unknown option`); } }
      const names = a.map((s, k) => { const m = !k && s.match(/^(\w+)\?(.*)$/s); if (m) o.p = m[2]; return m ? m[1] : s; }), f = io[o.u ?? 0] ?? NOWHERE, end = o.d === undefined ? "\n" : o.d[0] ?? "\0"; if (o.p && f.tty) io[2].write(o.p);
      let s, whole = true; const until = o.t === undefined ? 0 : now() + +o.t, get = function* () { if (!o.n) return yield* line(f, end); let t = ""; while (t.length < +o.n) { const q = yield* piece(f); if (q === null) return t || null; if (typeof q !== "string") continue; t += q; const e = t.indexOf(end); if (e >= 0 && e < +o.n) { f.buf = t.slice(e + 1); return t.slice(0, e + 1); } } f.buf = t.slice(+o.n); return t.slice(0, +o.n) + end; };
      if (f.tty) { f.raw = !!o.n; f.quiet = !!o.s; }
      try {
        if (until) { const g = get(); for (;;) { const r = g.next(); if (r.done) { s = r.value; break; } if (now() >= until) { g.return(); return 142; } yield Math.min(0.05, r.value < 0 ? 0.05 : r.value); } } else s = yield* get();
      } finally { if (f.tty) f.raw = f.quiet = false; }
      if (s === null) { s = ""; whole = false; } else if (s.endsWith(end)) s = s.slice(0, -1); else whole = false;
      const lit = []; if (!o.r) { while (whole && /(^|[^\\])(\\\\)*\\$/.test(s)) { const more = yield* line(f, end); s = s.slice(0, -1) + (more ?? "").replace(/\n$/, ""); if (more === null) break; } let t = ""; for (let k = 0; k < s.length; k++) { if (s[k] === "\\" && k + 1 < s.length) lit[t.length] = true, k++; t += s[k]; } s = t; }
      const ifs = value(S, "IFS") ?? " \t\n", cut = (k) => k < s.length && !lit[k] && ifs.includes(s[k]), soft = (k) => cut(k) && /\s/.test(s[k]); if (!names.length && !o.a) { assign(S, "REPLY", s); return whole ? 0 : 1; }
      const out = []; let i = 0; while (soft(i)) i++; while (i < s.length && (o.a || out.length < names.length - 1)) { let e = i; while (e < s.length && !cut(e)) e++; out.push(s.slice(i, e)); i = e; while (soft(i)) i++; if (cut(i) && !soft(i)) { i++; while (soft(i)) i++; } }
      if (o.a) { S.vars.set(o.a, { v: out }); return whole ? 0 : 1; } let e = s.length; while (e > i && soft(e - 1)) e--; let t = s.slice(i, e); if (t && cut(i + t.length - 1) && ![...t.slice(0, -1)].some((c, k) => cut(i + k))) t = t.slice(0, -1); out.push(t); names.forEach((k, n) => store(S, k, out[n] ?? "")); return whole ? 0 : 1;
    },
    type(a, x) {
      const f = a.filter((s) => /^-[tpaPf]+$/.test(s)).join(""), l = a.filter((s) => !/^-[tpaPf]+$/.test(s)); let r = 0;
      for (const s of l) { const p = known(s, x); if (!p) { r = 1; if (!f) x.err(`${s}: not found`); } else if (f.includes("t")) x.out((/^an alias/.test(p) ? "alias" : /^a /.test(p) ? p.split(" ").at(-1) : "file") + "\n"); else if (/[pP]/.test(f)) { if (p[0] === "/") x.out(p + "\n"); } else x.out(`${s} is ${p}\n${p === "a function" ? x.S.fns.get(s).src + "\n" : ""}`); } return r;
    },
    *command(a, { S, io, out }) { if (/^-[vV]$/.test(a[0] ?? "")) { const s = a[1] ?? "", l = S.alias.get(s), p = S.fns.has(s) || WORDS.test(s) || Object.hasOwn(BUILT, s) ? s : l !== undefined ? `alias ${s}='${l}'` : whereIs(s, S); if (!p) return 1; out(p + "\n"); return 0; } if (a[0] === "-p" || a[0] === "--") a.shift(); return a.length ? yield* invoke(a, S, io, true) : 0; },
    builtin: function* (a, { S, io }) { return a.length ? yield* invoke(a, S, io, true) : 0; },
    alias(a, { S }) { if (!a.length) return [...S.alias].map(([k, v]) => `alias ${k}='${v}'\n`).join(""); for (const s of a) { const [k, v] = pair(s); if (v !== undefined) S.alias.set(k, v); else if (S.alias.has(k)) return `alias ${k}='${S.alias.get(k)}'\n`; else bad(`${k}: not found`); } },
    unalias(a, { S }) { for (const s of a) if (s === "-a") S.alias.clear(); else if (!S.alias.delete(s)) bad(`${s}: not found`); },
    getopts([spec = bad("Needs its letters"), name = bad("Needs a name"), ...l], { S, io }) {
      const a = l.length ? l : S.args; let i = +(value(S, "OPTIND") ?? 1), k = S.opt?.i === i ? S.opt.k : 1; const set1 = (c, r) => { assign(S, name, c); assign(S, "OPTIND", String(i)); S.opt = { i, k }; return r; }, w = a[i - 1]; S.vars.delete("OPTARG"); if (k === 1 && (!w || w[0] !== "-" || w === "-")) return set1("?", 1); if (w === "--") { i++; k = 1; return set1("?", 1); }
      const c = w[k++], at = spec.replace(/^:/, "").indexOf(c), quiet = spec[0] === ":", more = spec.replace(/^:/, "")[at + 1] === ":"; if (at < 0 || c === ":") { if (k >= w.length) { i++; k = 1; } if (quiet) assign(S, "OPTARG", c); else complain(S, io, `-${c}: unknown option`); return set1("?", 0); }
      if (more) { let v = w.slice(k); i++; k = 1; if (!v) { v = a[i - 1]; if (v === undefined) { if (quiet) assign(S, "OPTARG", c); else complain(S, io, `-${c}: requires argument`); return set1(quiet ? ":" : "?", 0); } i++; } assign(S, "OPTARG", v); } else if (k >= w.length) { i++; k = 1; } return set1(c, 0);
    },
    trap(a, { S }) { if (a[0] === "--") a.shift(); if (a[0] === "-l") return BUILT.kill(["-l"]); if (!a.length || a[0] === "-p") return Object.entries(S.me !== S && !Object.keys(S.trap).length ? S.up : S.trap).filter(([k]) => a.length < 2 || a.slice(1).map(signame).includes(k)).map(([k, v]) => `trap -- ${quote(v) || "''"} ${k}\n`).join(""); const [t, ...l] = a; for (const s of l.length ? l : [t]) { const k = signame(s); if (!l.length || t === "-") delete S.trap[k]; else S.trap[k] = t; } },
    *wait(a, { S }) {
      const end = (p) => ended.get(p) ?? 127; if (a[0] === "-n") { const l = [...S.kids].filter((p) => procs.has(p)); if (!l.length) return 127; for (;;) { const p = l.find((q) => !procs.has(q)); if (p) return end(p); yield IDLE; } }
      let r = 0; for (const s of a.length ? a : [...S.kids]) { const p = pidof(s); while (procs.has(p)) yield IDLE; if (a.length) r = end(p); } return r;
    },
    jobs: (a) => (a[0] === "-p" ? [...procs.keys()].map((p) => p + "\n").join("") : [...procs.values()].map((p) => `[${p.id}] ${p.pid} ${p.held ? "Stopped" : "Running"}  ${p.s}\n`).join("")), disown: () => 0,
    bg([s]) { const p = procs.get(pidof(s ?? "%")) ?? bad("no job"); p.held = false; return `[${p.id}] ${p.s}\n`; },
    *fg([s], { io }) { const p = procs.get(pidof(s ?? "%")) ?? bad("no job"); p.held = p.tell = false; io[1].write(p.s + "\n"); try { while (procs.has(p.pid)) yield IDLE; } finally { kill(p.pid); } return ended.get(p.pid) ?? 0; },
    kill(a, x) {
      const { S } = x; let sig = "TERM", r = 0; if (a[0] === "-l") return Object.entries(SIGNALS).map(([k, n]) => `${String(n).padStart(2)} ${k}\n`).join(""); const named = (s) => (s === "0" ? s : signame(s)); if (a[0] === "-s") sig = named(a.splice(0, 2)[1] ?? bad("-s needs a signal")); else if (/^-\w+$/.test(a[0] ?? "")) sig = named(a.shift().slice(1)); if (a[0] === "--") a.shift(); if (!a.length) bad("Needs the number of a process");
      for (const s of a) {
        const p = pidof(s); if (p === 1) bad("1: Operation not permitted"); if (p === S.own && !/^(0|STOP|TSTP|CONT)$/.test(sig)) throw signal(sig, p); if (p === S.own) continue; if (p !== S.pid && p !== 0) { if (!strike(p, sig) && !slay?.(p, sig)) { x.err(`${s}: No such process`); r = 1; } continue; }
        if (/^(0|STOP|TSTP|CONT)$/.test(sig) || (S.me.tty && S.me.trap[sig] === undefined && !/^(KILL|HUP)$/.test(sig))) continue; const e = signal(sig, S.pid); if (S.away) S.me.sig.push(e); else throw e; // the shell itself
      } return r;
    },
    dirs(a, { S }) { if (a[0] === "-c") { S.dirs = []; return; } return [S.cwd, ...(S.dirs ?? [])].join(" ") + "\n"; },
    pushd(a, x) { const { S } = x, was = S.cwd, l = S.dirs ?? []; BUILT.cd([a[0] ?? l[0] ?? bad("no other directory")], { ...x, out() {} }); S.dirs = [was, ...(a.length ? l : l.slice(1))]; return BUILT.dirs([], x); },
    popd(a, x) { const { S } = x, l = S.dirs ?? []; if (!l.length) bad("directory stack empty"); BUILT.cd([l[0]], { ...x, out() {} }); S.dirs = l.slice(1); return BUILT.dirs([], x); },
    umask: ([m], { S }) => { if (m === undefined) return (S.mask ?? "022") + "\n"; S.mask = m; }, ulimit: () => "unlimited\n", hash: () => 0, times: () => "0m0.00s 0m0.00s\n0m0.00s 0m0.00s\n",
  };
  BUILT.source = BUILT["."]; BUILT.declare = BUILT.typeset; BUILT.readarray = BUILT.mapfile; BUILT.exec = (a) => a; // exec is handled where commands start
  const there = (s, S) => { try { return find(s, S) ? s : null; } catch { return null; } }, whereIs = (s, S) => (s.includes("/") ? there(s, S) : (value(S, "PATH") ?? "").split(":").map((d) => norm(s, d)).find((p) => fs.get(p)) ?? null);
  const known = (s, { S }) => (S.alias.has(s) ? `an alias for '${S.alias.get(s)}'` : WORDS.test(s) ? "a shell keyword" : S.fns.has(s) ? "a function" : Object.hasOwn(BUILT, s) ? "a shell builtin" : whereIs(s, S));
  const pidof = (s) => (s[0] !== "%" ? Number(s) : [...procs.values()].filter((q) => (/^%\d+$/.test(s) ? q.id === +s.slice(1) : q.s.startsWith(s.slice(1).replace(/^[%+-]$/, "")))).at(-1)?.pid ?? bad(`${s}: no such job`));
  const over = (p, r) => { procs.delete(p.pid); ended.set(p.pid, r); if (ended.size > 300) ended.delete(ended.keys().next().value); if (p.tell) news.push(`[${p.id}] ${r > 128 ? "Terminated" : r ? `Done (${r})` : "Done"}  ${p.s.replace(/\n[^]*/, " ...")}\n`); };
  const kill = (pid) => { const p = procs.get(pid); if (!p) return false; p.tell = false; over(p, 137); p.gen.return(); return true; };
  function strike(pid, sig) { // a signal for something in the background
    const p = procs.get(pid); if (!p) return false; if (sig === "0") return true; if (p.on) throw signal(sig); if (/STOP|TSTP|CONT/.test(sig)) { p.held = sig !== "CONT"; return true; }
    let r; try { if (sig === "KILL") { p.gen.return(); r = { done: true, value: 137 }; } else r = p.gen.throw(signal(sig)); } catch (e) { r = { done: true, value: e instanceof Jump ? e.n : 1 }; } if (r.done) over(p, r.value ?? 0); else p.at = now() + Math.max(0, r.value); return true;
  }

  return {
    open, value, assign, share, procs, kill, signal, builtins: Object.keys(BUILT), whereIs, /** What has ended in the background since the last time. */ news: () => news.splice(0).join(""),
    // for whoever runs something from outside: these return the status, whatever happens
    *script(...a) { try { return yield* script(...a); } catch (e) { if (e instanceof Jump) return e.n; throw e; } }, *invoke(w, S, io) { try { return yield* invoke(w, S, io); } catch (e) { if (e instanceof Jump) return e.n; throw e; } },
    /** What was typed at the prompt. Ends with true if it said exit. */
    *typed(t, S, io) { S.soft = S.deep = 0; try { yield* body(t, S, [...io]); } catch (e) { if (!(e instanceof Jump)) throw e; if (e.k !== "break" && e.k !== "continue") S.status = e.n; return e.k === "exit" || (e.k === "sig" && !!e.pid); } finally { S.side = null; ways.clear(); } return false; },
    /** What stands before the line that is being typed. */
    prompt(S) { const w = value(S, "PS1"); if (w === undefined) return `${S.cwd} # `; try { const g = text(inside1(w), S, [NOWHERE, NOWHERE, NOWHERE]); for (let k = 0; k < 2000; k++) { const r = g.next(); if (r.done) return r.value; } } catch { /* then without */ } return "# "; },
    /** Lets everything in the background go on, for a moment. until(): whether that moment is over. */
    step(until) {
      for (const p of [...procs.values()]) while (!p.held && procs.has(p.pid) && p.at <= now() && !until()) {
        let r; p.on = true; try { r = p.gen.next(); } catch (e) { if (!(e instanceof Jump)) console.warn(e); r = { done: true, value: e instanceof Jump ? e.n : 1 }; } p.on = false;
        if (r.done) { if (procs.has(p.pid)) over(p, r.value ?? 0); break; } if (r.value === IDLE) break; p.at = now() + r.value;
      }
    },
  };
}
const inside1 = (s) => parser(s).quoted();

// The recovery on the phone in the story, and the phone under it. The phone is made up, but everything on
// its screen works: it has storage with files in it, the recovery reads and changes those files, and what
// starts after a reboot depends on what is left. A zip is installed by running its updater-script, so a
// real one from somebody's own files works too.

const KB = 1024, MB = KB * KB, GB = KB * MB;
export const W = 360, TALL = 785; // its screen, in units of its own. Full screen, it is as tall as there is room for
const META = "META-INF/com/google/android/", DEV = "/dev/block/bootdevice/by-name/";
const UI = "priv-app/SystemUI/SystemUI.apk", ADS = "priv-app/Ads/Ads.apk", CHAT = "app/Chat/base.apk", PKG = "system/packages.xml";
const PROPS = { "ro.product.device": "tulip", "ro.build.product": "tulip", "ro.product.model": "Redmi Note 6 Pro", "ro.product.cpu.abi": "arm64-v8a", "ro.bootmode": "recovery" };
const bytes = (n) => (n >= GB ? (n / GB).toFixed(1) + " GB" : n >= MB ? Math.round(n / MB) + " MB" : n >= KB ? Math.round(n / KB) + " KB" : n + " B");
const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const file = (n, more) => ({ n, ...more }), note = (t) => ({ n: t.length, t });
const props = (t = "") => Object.fromEntries([...t.matchAll(/^\s*([\w.]+)=(.*)$/gm)].map((m) => [m[1], m[2].trim()]));

// ---------- what is on it when it is new ----------

const prop = (id, name, ver) => note(`# begin build properties\nro.build.id=${id}\nro.build.display.id=${name}\nro.build.version.release=${ver}\nro.product.device=tulip\nro.product.model=Redmi Note 6 Pro\n`);
const STOCK = {
  "build.prop": prop("stock", "Stock", 9), "framework/framework.jar": file(31 * MB), "framework/services.jar": file(22 * MB), [UI]: file(48 * MB), "priv-app/Settings/Settings.apk": file(41 * MB), [ADS]: file(212 * MB),
  "app/Photos/Photos.apk": file(64 * MB), "app/Notes/Notes.apk": file(18 * MB), "app/Games/NobodyAskedForThis.apk": file(655 * MB), "lib64/libandroid_runtime.so": file(2 * MB), "media/bootanimation.zip": file(6 * MB),
};
const CUSTOM = {
  "build.prop": prop("custom", "Custom ROM", 12), "framework/framework.jar": file(38 * MB), "framework/services.jar": file(27 * MB), [UI]: file(44 * MB), "priv-app/Settings/Settings.apk": file(52 * MB),
  "app/Photos/Photos.apk": file(58 * MB), "app/Notes/Notes.apk": file(12 * MB), "lib64/libandroid_runtime.so": file(3 * MB), "media/bootanimation.zip": file(4 * MB),
};
const DATA = {
  [PKG]: note('<packages os="stock">\n  <package name="com.android.photos" />\n  <package name="com.android.notes" />\n  <package name="com.chat" />\n</packages>\n'),
  "data/notes/notes.txt": note("To do\n1. Root this phone\n2. Find a recovery for tulip\n3. There isn’t one. Build it\n4. Maths homework"),
  [CHAT]: file(71 * MB), "data/chat/messages.db": file(388 * MB),
  "media/0/DCIM/smart-dustbin.jpg": file(44509, { pic: "kid-dustbin.jpg" }), "media/0/DCIM/door-lock.jpg": file(64726, { pic: "kid-lock.jpg" }),
};
const rom = (device, id, name, ver, sys, kernel) => new Map([
  [META + "updater-script", note(`assert(getprop("ro.product.device") == "${device}" ||
  abort("E3004: This package is for device: ${device}; this device is " + getprop("ro.product.device") + "."););
ui_print("${name}, Android ${ver}, for ${device}");
ui_print("Formatting system...");
format("ext4", "EMMC", "${DEV}system", "0", "/system");
mount("ext4", "EMMC", "${DEV}system", "/system");
show_progress(0.8, 0);
ui_print("Extracting system...");
package_extract_dir("system", "/system");
set_metadata_recursive("/system", "uid", 0, "gid", 0, "dmode", 0755, "fmode", 0644);
show_progress(0.2, 0);
ui_print("Writing boot image...");
package_extract_file("boot.img", "${DEV}boot");
unmount("/system");
set_progress(1.0);
ui_print("Done.");
`)],
  ["boot.img", file(38 * MB, { os: id, kernel })], ...Object.entries(sys).map(([k, v]) => ["system/" + k, v]),
]);
const root = new Map([
  [META + "updater-script", note(`ui_print("Root access");
ui_print("Patching the boot image...");
package_extract_file("patch.sh", "/tmp/patch.sh");
set_perm(0, 0, 0755, "/tmp/patch.sh");
assert(run_program("/sbin/sh", "/tmp/patch.sh") == "0");
set_progress(1.0);
ui_print("Done. This phone is yours now.");
`)],
  ["patch.sh", note(`#!/sbin/sh\ndd if=${DEV}boot of=/tmp/boot.img\npatchboot --root /tmp/boot.img\ndd if=/tmp/boot.img of=${DEV}boot\nrm /tmp/boot.img\n`)],
]);
const ZIPS = {
  "custom-rom-12-tulip.zip": file(214 * MB, { zip: rom("tulip", "custom", "Custom ROM", 12, CUSTOM, "4.4.302-tulip"), says: "A different Android, made by people like me. It replaces the system the phone came with." }),
  "root.zip": file(6 * MB, { zip: root, says: "Root is full control over your own phone. This adds it." }),
  "stock-9-tulip.zip": file(998 * MB, { zip: rom("tulip", "stock", "Stock", 9, STOCK, "4.4.153-perf"), says: "The system it came with, ads included." }),
  "rom-for-whyred.zip": file(1.3 * GB, { zip: rom("whyred", "whyred", "Some other ROM", 11, CUSTOM, "4.4.205"), says: "This one is for a different phone. A good installer checks." }),
};
const NAMES = { boot: "Boot", system: "System", data: "Data", cache: "Cache", media: "Internal storage", sd: "SD card" };
const ROOM = { system: 3 * GB, data: 51 * GB, cache: 256 * MB, sd: 32 * GB, tmp: 1 * GB };
const WHY = {
  boot: "There’s no boot image, so it can’t get past the logo. This is fastboot, the last thing that always works.",
  none: "There’s no system left to start, so you’re back in the recovery. Install one, or restore a backup.",
  kernel: "It can’t finish starting: the kernel and the system don’t match. Install a whole ROM, or restore both from one backup.",
  data: "Stuck: the new system can’t read the old one’s data. Everybody forgets this once. Do a factory reset, then reboot.",
};

// ---------- zips ----------

/** What is in a zip. Only the list and the small texts are read, so it can be as big as it wants. */
export async function unzip(blob) {
  const view = async (a, b) => new DataView(await blob.slice(a, b).arrayBuffer()), end = await view(Math.max(0, blob.size - 65557), blob.size); let e = end.byteLength - 22;
  while (e >= 0 && end.getUint32(e, true) !== 0x06054b50) e--;
  if (e < 0) throw new Error("That isn’t a zip file.");
  const at = end.getUint32(e + 16, true), dir = await view(at, at + end.getUint32(e + 12, true)), out = new Map(), utf = new TextDecoder();
  for (let p = 0; p + 46 <= dir.byteLength && dir.getUint32(p, true) === 0x02014b50; ) {
    const how = dir.getUint16(p + 10, true), packed = dir.getUint32(p + 20, true), n = dir.getUint32(p + 24, true), len = dir.getUint16(p + 28, true), from = dir.getUint32(p + 42, true), name = utf.decode(new Uint8Array(dir.buffer, p + 46, len));
    p += 46 + len + dir.getUint16(p + 30, true) + dir.getUint16(p + 32, true);
    if (name.endsWith("/")) continue;
    const q = file(n); out.set(name, q);
    if (n < 3e5 && /(\.(prop|txt|sh|rc|xml|conf|md)|updater-script|update-binary|\/metadata)$/.test(name)) {
      const head = await view(from, from + 30), s = from + 30 + head.getUint16(26, true) + head.getUint16(28, true), raw = blob.slice(s, s + packed);
      q.t = await new Response(how === 8 ? raw.stream().pipeThrough(new DecompressionStream("deflate-raw")) : raw).text();
    }
  }
  if (!out.size) throw new RangeError("nothing in it");
  return out;
}

/** Edify, the language updater-scripts are written in. knows(name): is there such a function? */
export function edify(src, knows) {
  const T = [], line = (at) => src.slice(0, at).split("\n").length; let i = 0;
  for (const m of src.matchAll(/\s+|#[^\n]*|"((?:\\[^]|[^"\\])*)"|([\w:/.]+)|(==|!=|&&|\|\||[;,()+!])|([^])/g)) {
    const at = m.index, to = at + m[0].length;
    if (m[1] !== undefined) T.push({ at, to, s: m[1].replace(/\\([^])/g, (_, q) => ({ n: "\n", t: "\t" })[q] ?? q) });
    else if (m[2]) T.push({ at, to, w: m[2] }); else if (m[3]) T.push({ at, to, o: m[3] });
    else if (m[4]) throw new Error(`line ${line(at)}: unexpected '${m[4]}'`);
  }
  const is = (o) => T[i]?.o === o, bad = () => { const q = T[i]; throw new Error(q ? `line ${line(q.at)}: syntax error at '${src.slice(q.at, q.to)}'` : "syntax error at the end of the file"); };
  const need = (w) => { if (T[i]?.w !== w && T[i]?.o !== w) bad(); i++; };
  const seq = () => { const l = []; while (T[i] && !is(")") && !is(",") && !/^(then|else|endif)$/.test(T[i].w ?? "")) { l.push(or()); if (!is(";")) break; while (is(";")) i++; } return { k: ";", l }; };
  const chain = (ops, next) => () => { let a = next(); while (ops.includes(T[i]?.o)) { const k = T[i++].o; a = { k, a, b: next() }; } return a; };
  const one = () => {
    const q = T[i]; if (!q) bad(); i++;
    if (q.s !== undefined) return { k: "s", v: q.s };
    if (q.o === "!") return { k: "!", a: one() };
    if (q.o === "(") { const e = seq(); need(")"); return e; }
    if (q.w === "if") { const c = seq(); need("then"); const a = seq(); let b = null; if (T[i]?.w === "else") { i++; b = seq(); } need("endif"); return { k: "if", c, a, b }; }
    if (!q.w) { i--; bad(); }
    if (!is("(")) return { k: "s", v: q.w };
    if (!knows(q.w)) throw new Error(`line ${line(q.at)}: unknown function "${q.w}"`);
    i++; const l = [];
    while (!is(")")) { const from = T[i]?.at, e = seq(); if (!e.l.length) bad(); e.src = src.slice(from, T[i - 1].to).replace(/\s+/g, " "); l.push(e); if (is(",")) i++; else if (!is(")")) bad(); }
    i++; return { k: "f", f: q.w, l };
  };
  const plus = chain(["+"], one), same = chain(["==", "!="], plus), and = chain(["&&"], same), or = chain(["||"], and), all = seq();
  if (T[i]) bad();
  return all;
}

/** A line for the shell, as commands: { op: what comes before it, a: [[word, quoted]], into: a file, more: add to it }. */
export function commands(line) {
  const l = []; let cur = { op: ";", a: [] }, w = null, raw = false, quote = "", to = null;
  const word = () => { if (w === null) return; if (to) { if (to !== "2") { cur.into = w; cur.more = to === ">>"; } to = null; } else cur.a.push([w, raw]); w = null; raw = false; };
  const next = (op) => { word(); if (cur.a.length || cur.into) l.push(cur); cur = { op, a: [] }; };
  for (let i = 0; i < line.length; i++) {
    const s = line[i], twice = line[i + 1] === s;
    if (quote) { if (s === quote) quote = ""; else w += s; }
    else if (s === '"' || s === "'") { quote = s; w ??= ""; raw = true; }
    else if (s === "\\" && i + 1 < line.length) { w = (w ?? "") + line[++i]; raw = true; }
    else if (s === "#" && w === null) break;
    else if (/\s/.test(s)) word();
    else if (s === ";") next(";");
    else if (s === "&" && twice) { i++; next("&&"); }
    else if (s === "|") { if (twice) i++; next(twice ? "||" : "|"); }
    else if (s === ">") { const err = w === "2"; if (err || w === "1") w = null; else word(); if (twice) i++; to = err ? "2" : twice ? ">>" : ">"; }
    else w = (w ?? "") + s;
  }
  next(";"); return l;
}

// ---------- the phone ----------

const INK = "#0d0e12", CARD = "#181a22", TEXT = "#eceef4", DIM = "#969cad", HOT = "#ff8a2b", BAD = "#ff6a5c", GOOD = "#5fd6a8";
const HOME = [["Install", "Put new software on it"], ["Wipe", "Erase parts of it"], ["Backup", "Keep a copy of everything"], ["Restore", "Go back to a copy"], ["Mount", "Choose which storage is open"], ["Files", "Look around inside"], ["Terminal", "Type commands"], ["Reboot", "Start the phone again"]];
const HELLO = { Install: "Pick a zip. These are on the phone’s SD card.", Wipe: "Careful. Make a backup first, or don’t and see what happens.", Backup: "A copy of the whole phone. It’s what makes everything else safe.", Restore: "If you broke it, a backup brings it back.", Mount: "Tap one to open or close it.", Files: "The files the phone runs on. You can read and delete them.", Terminal: "A shell with the usual commands. Type help.", Reboot: "Start the phone, and see what you’ve done to it." };

/** The page sets tell(text), a sentence to show next to the phone, and pick(), which asks for a file. */
export function makeRecovery() {
  const out = { tell() {}, pick() {} }, tell = (s) => out.tell(s);
  let d, nav = [], V = null, H = TALL, items = [], job = null, log = [], term = null, changed = false;
  let now = 0, dirty = true, calm = false, byKey = true, near = false, grip = null, fling = 0, volume = -9, minute = -1, blink = 0, left = 0, c = null, clip = null;
  const redraw = () => { dirty = true; };

  // ---------- storage: paths, files, room ----------
  const MAP = { "/system": ["system", ""], "/data": ["data", ""], "/cache": ["cache", ""], "/sdcard": ["data", "media/0/"], "/external_sd": ["sd", ""], "/tmp": ["tmp", ""] };
  const norm = (p, from = "/") => { const o = []; for (const s of (p[0] === "/" ? p : from + "/" + p).split("/")) { if (s === "..") o.pop(); else if (s && s !== ".") o.push(s); } return "/" + o.join("/"); };
  const find = (p) => { const k = Object.keys(MAP).find((r) => p === r || p.startsWith(r + "/")); return k && { part: MAP[k][0], sub: MAP[k][1] + p.slice(k.length + 1), top: p === k }; };
  const isOpen = (part) => part === "tmp" || d.on[part], locked = (part) => part === "system" && d.ro;
  const inside = (p) => { const q = find(p); if (!q || !isOpen(q.part)) return []; const pre = q.sub && !q.sub.endsWith("/") ? q.sub + "/" : q.sub; return [...d[q.part].keys()].filter((k) => k.startsWith(pre)).map((k) => [k, k.slice(pre.length)]); };
  const list = (p) => { if (p === "/") return Object.keys(MAP).map((k) => k.slice(1) + "/"); const l = new Set(inside(p).map(([, r]) => r.replace(/\/.*/, "/")).filter(Boolean)); return [...l].sort((a, b) => b.endsWith("/") - a.endsWith("/") || a.localeCompare(b)); };
  const get = (p) => { const q = find(p); return q && isOpen(q.part) ? d[q.part].get(q.sub) : undefined; };
  const isDir = (p) => p === "/" || !!find(p)?.top || inside(p).length > 0;
  const used = (part, but) => [...d[part]].reduce((s, [k, v]) => s + (but && k.startsWith(but) ? 0 : v.n), 0), weight = (p) => (p === "boot" ? d.boot?.n ?? 0 : used(p, p === "data" ? "media/" : ""));
  function put(p, node) {
    const q = find(p); if (!q || q.top) throw new Error(`${p}: Permission denied`);
    if (!isOpen(q.part)) throw new Error(`${p}: Not mounted`); if (locked(q.part)) throw new Error(`${p}: Read-only file system`);
    if (used(q.part) - (d[q.part].get(q.sub)?.n ?? 0) + node.n > ROOM[q.part]) throw new Error(`${p}: No space left on device`);
    d[q.part].set(q.sub, node); changed = true;
  }
  function drop(p) { // a file, or a folder with everything in it
    if (p === "/") return Object.keys(MAP).reduce((n, k) => n + drop(k), 0);
    const q = find(p); if (!q || !isOpen(q.part)) return 0; if (locked(q.part)) throw new Error(`${p}: Read-only file system`);
    let n = d[q.part].delete(q.sub) ? 1 : 0; for (const [k] of inside(p)) if (d[q.part].delete(k)) n++;
    if (n) changed = true; return n;
  }
  const osOf = (m) => { const q = props(m.get("build.prop")?.t), id = q["ro.build.id"] ?? q["ro.build.display.id"]; return id ? { id, name: q["ro.build.display.id"] ?? id, ver: q["ro.build.version.release"] ?? "?" } : null; };
  const owner = () => d.data.get(PKG)?.t.match(/os="([^"]*)"/)?.[1]; // the system that set up Data
  const stamp = () => { const t = new Date(), z = (n) => String(n).padStart(2, "0"); return `${t.getFullYear()}-${z(t.getMonth() + 1)}-${z(t.getDate())}--${z(t.getHours())}-${z(t.getMinutes())}-${z(t.getSeconds())}`; };
  const sum = (v) => { let h = 2166136261; for (const s of JSON.stringify(v instanceof Map ? [...v].map(([k, q]) => [k, q.n, q.t]) : v) ?? "") h = Math.imul(h ^ s.charCodeAt(0), 16777619) >>> 0; return h.toString(16).padStart(8, "0"); };

  function fresh() {
    d = { boot: file(38 * MB, { os: "stock", kernel: "4.4.153-perf", root: false }), system: new Map(Object.entries(STOCK)), data: new Map(Object.entries(DATA)), cache: new Map([["dalvik-cache/boot.art", file(41 * MB)]]), sd: new Map(Object.entries(ZIPS)), tmp: new Map(), on: {}, ro: false };
    log = []; job = grip = null; changed = near = false; byKey = true; term = { lines: ["A shell on the phone. Try help."], text: "", cwd: "/", past: [], at: 0 }; recovery();
  }

  // ---------- moving between screens ----------
  const show = (name, more) => { nav.push((V = { name, sel: 0, scroll: 0, max: 0, slide: 0, ...more })); near = false; fling = 0; redraw(); };
  const base = (name, more) => { nav = []; show(name, more); };
  const back = () => { if (nav.length > 1) { nav.pop(); V = nav.at(-1); near = false; redraw(); } };
  const home = () => { nav.length = 1; V = nav[0]; near = false; redraw(); };
  const recovery = () => { d.on = { system: false, data: true, cache: true, sd: true }; base("home"); };

  // ---------- work that takes a moment ----------
  // A job is a generator. It yields how many seconds to wait, prints what it does, and may throw.
  const print = (s, bad) => { for (const l of String(s).split("\n")) { job?.lines.push([l, bad]); log.push(l); } d.tmp.set("recovery.log", note(log.join("\n") + "\n")); redraw(); };
  function start(title, gen, more) { job = { title, gen, wait: 0.25, lines: [], p: 0, goal: 0, from: 0, part: 0, busy: true, ...more }; show("job"); }
  function step(dt) {
    const j = job; j.wait -= dt;
    while (j.busy && j.wait <= 0) {
      try { const r = j.gen.next(); if (!r.done) j.wait += r.value; else { j.busy = false; if (!j.quiet) { j.goal = 1; j.ok = true; j.good?.(); } } }
      catch (e) { j.busy = false; j.ok = false; print(e.message, true); j.evil?.(e); }
    }
    j.p += (j.goal - j.p) * Math.min(1, dt * 7); redraw();
  }
  const towards = (f) => { job.goal = Math.max(job.goal, job.from + job.part * f); };

  // ---------- installing ----------
  // A ROM from outside is packed in ways that can't be undone here, so this makes one with its name and version.
  const brings = (zip) => osOf(new Map([["build.prop", zip?.get("system/build.prop")]]))?.id ?? ([...(zip?.keys() ?? [])].some((k) => /^system\.(new\.dat|img)/.test(k)) ? job.path : null);
  const outside = () => { const meta = job.zip.get("META-INF/com/android/metadata")?.t ?? "", w = job.path.split("/").pop().replace(/\.\w+$/, "").split(/[-_ ]+/); return new Map(Object.entries({ ...CUSTOM, "build.prop": prop(job.path, w[0] + (/^v?\d[\d.]*$/.test(w[1]) ? " " + w[1] : ""), meta.match(/post-build=[^:\n]*:([^/\n]+)\//)?.[1] ?? "?") })); };
  function write(to, q) { // to a file, or straight to a partition
    const part = to.startsWith("/dev/block/") && to.split("/").pop(); if (!part) return put(norm(to), q);
    changed = true;
    if (part === "boot") d.boot = q.zero ? null : file(q.n, { os: q.os ?? brings(job?.zip) ?? osOf(d.system)?.id, kernel: q.kernel ?? "unknown", root: !!q.root });
    else if (q.zero && d[part] instanceof Map) d[part].clear(); else if (part === "system" && job?.zip) d.system = outside(); else log.push(`${part}: ${bytes(q.n)} written`);
  }
  const F = { // what an updater-script can call
    ui_print: (a) => { print(a.join("")); return "t"; }, stdout: (a) => { log.push(a.join("")); return "t"; }, abort: ([s]) => { throw new Error(s || "Aborted"); },
    concat: (a) => a.join(""), is_substring: ([a, b]) => (b?.includes(a) ? "t" : ""), less_than_int: ([a, b]) => (+a < +b ? "t" : ""), greater_than_int: ([a, b]) => (+a > +b ? "t" : ""),
    getprop: ([k]) => PROPS[k] ?? "", file_getprop: ([p, k]) => props(get(p)?.t)[k] ?? "",
    mount: (a) => { const q = find(norm(a.at(-1) ?? "")); if (!q) return ""; d.on[q.part] = true; return a.at(-1); }, unmount: ([p]) => { const q = find(norm(p)); if (!q || !d.on[q.part]) return ""; d.on[q.part] = false; return p; }, is_mounted: ([p]) => { const q = find(norm(p)); return q && d.on[q.part] ? p : ""; },
    *format(a) { const q = find(norm(a[4] || "/" + a[2].split("/").pop())); if (!q) return ""; yield 0.6; d[q.part].clear(); changed = true; return a[4] || "t"; },
    delete: (a) => String(a.reduce((n, p) => n + (drop(norm(p)) ? 1 : 0), 0)), delete_recursive: (a) => F.delete(a),
    *package_extract_dir([from, to]) { const pre = from.replace(/\/*$/, "/"), l = [...job.zip].filter(([k]) => k.startsWith(pre)), every = Math.ceil(l.length / 12); for (const [i, [k, v]] of l.entries()) { job.note = k; put(norm(to + "/" + k.slice(pre.length)), v); towards((i + 1) / l.length); if (i % every === 0) yield 0.2; } job.note = ""; return "t"; },
    *package_extract_file([name, to]) { const q = job.zip.get(name); if (!q) throw new Error(`package_extract_file: no ${name} in package`); if (to === undefined) return q.t ?? ""; yield 0.5; write(to, q); return "t"; },
    *write_raw_image([a, to]) { yield 0.5; write(to.startsWith("/") ? to : DEV + to, get(norm(a)) ?? file(0)); return "t"; },
    *block_image_update([to, , dat]) { if (!job.zip.has(dat)) return ""; for (let i = 1; i < 9; i++) { yield 0.2; towards(i / 8); } if (/\/system\w*$/.test(to)) { d.system = outside(); changed = true; } return "t"; },
    block_image_verify: () => "", check_first_block: () => "", range_sha1: () => "0", sha1_check: () => "", apply_patch_check: () => "",
    show_progress: ([f]) => { job.from += job.part; job.part = +f; job.goal = Math.max(job.goal, job.from); return f; }, set_progress: ([f]) => { if (!job.part) job.part = 1; towards(+f); return f; },
    *sleep([s]) { yield Math.min(3, +s || 0); return s; },
    *run_program(a) {
      const s = a.map((q) => get(norm(q))?.t).find((t) => t !== undefined), say = (l) => log.push(l); left = 400;
      if (s === undefined && knows(a)) return shell(a.map((q) => `"${q}"`).join(" "), say) ? "0" : "1";
      if (s === undefined || /^\s*(if|for|while|case)\b|\$/m.test(s)) { say(`run_program: ${a.join(" ")}: more than this phone can run, skipped`); return "0"; }
      for (const l of s.split("\n")) if (l.trim() && l[0] !== "#") { yield 0.45; if (!shell(l, say)) return "1"; }
      return "0";
    },
  };
  for (const k of ["symlink", "set_perm", "set_perm_recursive", "set_metadata", "set_metadata_recursive", "tune2fs", "wipe_block_device", "wipe_cache"]) F[k] = () => "t";
  const LAZY = { *assert(l) { for (const e of l) if (!(yield* ev(e))) throw new Error("assert failed: " + e.src); return "t"; }, *ifelse([a, b, z]) { return (yield* ev(a)) ? yield* ev(b) : z ? yield* ev(z) : ""; } };
  function* ev(n) {
    if (n.k === "s") return n.v;
    if (n.k === ";") { let v = ""; for (const q of n.l) v = yield* ev(q); return v; }
    if (n.k === "!") return (yield* ev(n.a)) ? "" : "t";
    if (n.k === "if") return (yield* ev(n.c)) ? yield* ev(n.a) : n.b ? yield* ev(n.b) : "";
    if (n.k === "f") {
      if (Object.hasOwn(LAZY, n.f)) return yield* LAZY[n.f](n.l);
      const a = []; for (const q of n.l) a.push(yield* ev(q)); if (!Object.hasOwn(F, n.f)) return "1"; // the zip's own checks of its phone
      const r = F[n.f](a); return r?.next ? yield* r : r;
    }
    const a = yield* ev(n.a); if (n.k === "&&") return a ? yield* ev(n.b) : ""; if (n.k === "||") return a || (yield* ev(n.b));
    const b = yield* ev(n.b); return n.k === "+" ? a + b : (a === b) === (n.k === "==") ? "t" : "";
  }
  function* flash(path, zip) {
    const src = zip.get(META + "updater-script")?.t ?? "", bin = zip.get(META + "update-binary"), on = { ...d.on }, ro = d.ro; let err = 1;
    print(`Installing zip file '${path}'`); yield 0.3; d.ro = false;
    try {
      if (zip.has("payload.bin")) throw new Error("This zip is for phones with two systems (A/B).\nThis phone has one.");
      if (/^#\s*MAGISK/m.test(src)) { print("Magisk installs itself with a long shell script.\nThis does what that script would do:\n- Patching the boot image"); yield 1; if (!d.boot) throw new Error("! There is no boot image"); d.boot = { ...d.boot, root: true }; changed = true; print("- Done"); }
      else if (!/\w\s*\(/.test(src)) throw new Error(src || bin ? "Its installer is a long shell script, which is more\nthan this phone can run. Zips with an updater-script\nwork." : "Invalid zip file format!\nThere is no updater-script in it.");
      else { let tree; try { tree = edify(src, (f) => Object.hasOwn(F, f) || Object.hasOwn(LAZY, f) || /\.|^verify_/.test(f)); } catch (e) { err = 6; throw e; } err = 7; yield* ev(tree); }
    } catch (e) { print(e.constructor === Error ? e.message : "The script calls a function in a way that doesn’t work.", true); throw new Error(`Updater process ended with ERROR: ${err}\nError installing zip file '${path}'`); }
    finally { d.on = on; d.ro = ro; }
    yield 0.3; print("Updating partition details...\n...done");
  }
  function install(path) {
    const q = get(path), had = d.boot?.root; if (!q?.zip) return;
    start("Installing", flash(path, q.zip), {
      zip: q.zip, path, again: true,
      good() { const os = osOf(d.system), was = owner(); tell(!had && d.boot?.root ? "Root is in. Reboot, and look for a new app." : os && was && was !== os.id ? "Installed. The old system’s data is still there, though, and that rarely ends well. Do a factory reset first." : "Installed. Reboot to see what it did."); },
      evil(e) { tell(/ERROR: 7/.test(e.message) && job.lines.some(([l]) => /E3004|ro\.product\.device/.test(l)) ? "Error 7. Everybody who flashes phones has met it: the zip is for a different phone." : "It didn’t install. The log says why."); },
    });
  }
  /** Put one of the visitor's own files on the SD card. */
  async function add(blob) {
    try {
      if (!d.on.sd || !nav.some((q) => q.name === "home")) throw new Error("Go to Install in the recovery first."); if (job?.busy) return;
      tell("Reading it."); const zip = await unzip(blob), path = "/external_sd/" + blob.name.replace(/[/\\]/g, "-"); put(path, file(blob.size, { zip, says: "Your own file. It never leaves this page." }));
      if (V.name !== "install") show("install"); show("zip", { path }); tell(get(path).says);
    } catch (e) { tell(/No space/.test(e.message) ? "The SD card is full." : e.constructor === Error ? e.message : "That zip can’t be read. It may be damaged."); }
  }

  // ---------- wiping, backing up, going back ----------
  function* wipe(parts) {
    for (const [i, p] of parts.entries()) {
      print(p === "data" ? "Wiping data without wiping /data/media ..." : `Wiping ${NAMES[p]}...`); yield 0.7; changed = true;
      if (p === "data" || p === "media") { for (const k of [...d.data.keys()]) if (k.startsWith("media/") === (p === "media")) d.data.delete(k); } else d[p].clear();
      job.goal = (i + 1) / parts.length;
    }
    print("Updating partition details...\n...done"); yield 0.3;
  }
  const erase = (parts, says) => start("Wiping", wipe(parts), { good: () => tell(says ?? (parts.includes("system") ? "The system is gone. It can’t start until you install one or restore a backup." : "Wiped.")) });
  const FILES = { boot: "boot.emmc.win", system: "system.ext4.win", data: "data.f2fs.win" }, BACKUPS = "/external_sd/BACKUPS";
  function* backup(parts) {
    const dir = `${BACKUPS}/${stamp()}`, all = parts.reduce((s, p) => s + weight(p), 0), t0 = now; let done = 0;
    if (!d.on.sd) throw new Error("Unable to mount storage: the SD card isn’t mounted.");
    print(`[BACKUP STARTED]\n * Folder: ${dir}\n * Total size of all data: ${bytes(all)}\n * Available space: ${bytes(ROOM.sd - used("sd"))}`); yield 0.3;
    if (all > ROOM.sd - used("sd")) throw new Error("Not enough free space on the SD card.");
    for (const p of parts) {
      print(`Backing up ${NAMES[p]}...`);
      for (let i = 0; i < 8; i++) { yield 0.14; job.goal = (done + (weight(p) * (i + 1)) / 8) / all; }
      const snap = p === "boot" ? { ...d.boot } : new Map([...d[p]].filter(([k]) => p !== "data" || !k.startsWith("media/"))); done += weight(p);
      put(`${dir}/${FILES[p]}`, file(weight(p), { snap })); put(`${dir}/${FILES[p]}.sha2`, note(sum(snap)));
    }
    print(`[BACKUP COMPLETED IN ${Math.max(1, Math.round(now - t0))} SECONDS]`);
  }
  const keep = (parts) => start("Backing up", backup(parts), { good: () => tell("Backed up. Now you can break things."), evil: () => tell("No backup this time. The log says why.") });
  const backups = () => list(BACKUPS).filter((k) => k.endsWith("/")).map((k) => k.slice(0, -1)).reverse().map((k) => ({ k, dir: `${BACKUPS}/${k}`, has: Object.keys(FILES).filter((p) => get(`${BACKUPS}/${k}/${FILES[p]}`)?.snap) })).filter((b) => b.has.length);
  function* restore(dir, parts) {
    print(`[RESTORE STARTED]\n * Folder: ${dir}`); const t0 = now;
    for (const [i, p] of parts.entries()) {
      const q = get(`${dir}/${FILES[p]}`), s = get(`${dir}/${FILES[p]}.sha2`); if (!q?.snap) throw new Error(`${FILES[p]} isn’t there any more.`);
      yield 0.3; if (!s) print("No digest file. Skipping the check."); else if (s.t?.trim() !== sum(q.snap)) throw new Error(`Digest failed to match on '${FILES[p]}'.`); else print(`Digest matched for '${FILES[p]}'.`);
      print(`Restoring ${NAMES[p]}...`); for (let k = 0; k < 7; k++) { yield 0.14; job.goal = (i + (k + 1) / 7) / parts.length; }
      changed = true; if (p === "boot") d.boot = { ...q.snap }; else { for (const k of [...d[p].keys()]) if (p !== "data" || !k.startsWith("media/")) d[p].delete(k); for (const [k, v] of q.snap) d[p].set(k, v); }
    }
    print(`[RESTORE COMPLETED IN ${Math.max(1, Math.round(now - t0))} SECONDS]`);
  }

  // ---------- starting up ----------
  function* boot() {
    base("logo"); tell("Starting. What happens next depends on what you did to it."); yield 1.6;
    const os = osOf(d.system), was = owner(), why = !d.boot ? "boot" : !os ? "none" : d.boot.os !== os.id ? "kernel" : was && was !== os.id ? "data" : "";
    if (why === "boot") { yield 1.2; base("fast"); tell(WHY.boot); return; }
    if (why === "none") { base("off", { dark: true }); yield 0.9; recovery(); tell(WHY.none); return; }
    base("anim", { os, t0: now }); yield why ? 2.6 : 3.4;
    if (why) { base("off", { dark: true }); yield 0.7; base("logo"); yield 1.1; base("anim", { os, t0: now }); yield 2.2; base("off", { dark: true }); yield 0.7; recovery(); tell(WHY[why]); return; }
    d.on = { system: true, data: true, cache: true, sd: true };
    if (!d.cache.size) { const n = [...d.system.keys(), ...d.data.keys()].filter((k) => k.endsWith(".apk")).length; for (let i = 1; i <= n; i++) { base("opt", { i, n }); yield 0.3; } d.cache.set("dalvik-cache/boot.art", file(41 * MB)); }
    if (!d.system.has(UI)) { base("dead", { os }); tell("Somebody deleted the System UI."); }
    else if (!d.data.has(PKG)) { base("hello", { os }); tell("Its first start, like a new phone."); }
    else droid();
  }
  function droid() {
    const os = osOf(d.system), rooted = d.boot.root; base("droid", { os });
    tell(d.system.has(ADS) ? (rooted ? "It started, and it’s rooted. Open Root to get rid of that ad." : "It started. That ad came with the phone. Without root, you can’t remove it.") : os.id === "custom" ? "It started. Your own choice of Android, and no ads." : "It started.");
  }
  const quietly = (gen) => { job = { gen, wait: 0, busy: true, quiet: true, lines: [], p: 0, goal: 0 }; };
  function reboot(to) {
    if (/^recov/.test(to)) quietly((function* () { base("logo"); tell("Back to the recovery."); yield 1.4; recovery(); })());
    else if (/^(boot|fast)/.test(to)) { job = null; base("fast"); tell("Fastboot. Even a phone with nothing on it can do this."); }
    else if (to === "off") { job = null; base("off"); tell("It’s off. Power or a tap starts it. For the recovery, press Volume up first, then Power."); }
    else quietly(boot());
  }

  // ---------- the shell ----------
  const bad = (s) => { throw new Error(s); }, P = (q) => norm(q, term.cwd), none = (q) => bad(`${q}: ${isDir(P(q)) ? "Is a directory" : "No such file or directory"}`), node = (q) => get(P(q)) ?? none(q);
  const linesOf = (a, inp) => (a.length ? a.flatMap((q) => { const n = node(q); return n.t === undefined ? [`(${bytes(n.n)} that isn’t text)`] : n.t.replace(/\n$/, "").split("\n"); }) : inp ?? []);
  const match = (s) => new RegExp("^" + s.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*") + "$"), count = (a, f) => +(f.match(/\d+/)?.[0] ?? (/n/.test(f) ? a.shift() : 10));
  function copy(a, cut) {
    if (a.length < 2) bad("Needs a file and a place to put it"); const T = P(a.at(-1)), many = isDir(T);
    for (const q of a.slice(0, -1)) {
      const p = P(q), l = get(p) ? [""] : inside(p).map(([, r]) => "/" + r), at = many ? norm(T + "/" + p.split("/").pop()) : T; if (!l.length) none(q);
      if ((at + "/").startsWith(p + "/")) bad(`${q}: Can’t go into itself`); for (const r of l) put(norm(at + r) + (r.endsWith("/") ? "/" : ""), get(p + r) ?? file(0)); if (cut) drop(p);
    }
  }
  const attempt = (f, says) => { try { f(); redraw(); return true; } catch (e) { tell(says ?? e.message); return false; } };
  // Every command gets its words, its options in one string, and what a pipe brings. It returns lines, or throws.
  const SH = {
    help: () => [Object.keys(SH).filter((k) => k !== "patchboot").sort().join(" ")], pwd: () => [term.cwd], echo: (a, f, inp, all) => [all.join(" ")], clear: () => { term.lines = []; }, date: () => [String(new Date()).slice(0, 24)], id: () => ["uid=0(root) gid=0(root)"], whoami: () => ["root"], su: () => ["You’re already root. This is a recovery."], exit: () => { back(); },
    ls: (a, f) => (a.length ? a : ["."]).flatMap((q) => { const p = P(q), row = (n, k) => (f.includes("l") ? `${(n ? bytes(n.n) : "").padStart(7)}  ${k}` : k); if (get(p)) return [row(get(p), q)]; if (!isDir(p)) none(q); return list(p).map((k) => row(get(norm(k, p)), k)); }),
    cd: ([q = "/"]) => { if (!isDir(P(q))) bad(`${q}: No such directory`); term.cwd = P(q); }, cat: (a, f, inp) => linesOf(a, inp),
    rm: (a, f) => { for (const q of a) { const p = P(q); if (isDir(p) && !/r/i.test(f)) bad(`${q}: Is a directory`); if (!drop(p) && !f.includes("f")) none(q); if (p === "/") tell("You did it. Everything that was mounted is gone. Start over gives you a new phone."); } },
    mkdir: (a) => a.forEach((q) => put(P(q) + "/", file(0))), touch: (a) => a.forEach((q) => get(P(q)) ?? put(P(q), note(""))), cp: (a) => copy(a), mv: (a) => copy(a, true), chmod: (a) => { if (!isDir(P(a.at(-1) ?? ""))) node(a.at(-1)); }, sleep: () => {},
    grep(a, f, inp) {
      const [q = bad("Needs something to look for"), ...l] = a, re = new RegExp(q, f.includes("i") ? "i" : ""), p = l.flatMap((k) => (isDir(P(k)) ? inside(P(k)).map(([, r]) => norm(r, P(k))) : (node(k), [P(k)]))); if (!l.length) return (inp ?? []).filter((s) => re.test(s) !== f.includes("v"));
      return p.flatMap((k) => (get(k)?.t ?? "").split("\n").filter((s) => s && re.test(s) !== f.includes("v")).map((s) => (p.length > 1 ? `${k}: ${s}` : s)));
    },
    head: (a, f, inp) => { const n = count(a, f); return linesOf(a, inp).slice(0, n); }, tail: (a, f, inp) => { const n = count(a, f); return linesOf(a, inp).slice(-n); }, sort: (a, f, inp) => [...linesOf(a, inp)].sort(), wc: (a, f, inp) => [String(linesOf(a, inp).length)],
    find: (a, f) => { const named = f.includes("name"), p = P(a.length > (named ? 1 : 0) ? a[0] : "."), re = match(named ? a.at(-1) : "*"), l = p === "/" ? Object.keys(MAP).filter((k) => k !== "/sdcard") : [p]; return l.flatMap((k) => inside(k).map(([, r]) => norm(r, k))).filter((k) => re.test(k.split("/").pop())); },
    du: (a) => (a.length ? a : ["."]).map((q) => { const p = P(q); return `${bytes(get(p)?.n ?? inside(p).reduce((s, [, r]) => s + get(norm(r, p) + (r.endsWith("/") ? "/" : "")).n, 0))}  ${q}`; }),
    df: () => Object.entries(MAP).filter(([, [p, pre]]) => !pre && isOpen(p)).map(([k, [p]]) => `${k.padEnd(13)}${bytes(used(p)).padStart(8)} of ${bytes(ROOM[p])}`),
    mount(a, f) { if (!a.length) return Object.entries(MAP).filter(([, [p, pre]]) => !pre && isOpen(p)).map(([k, [p]]) => `${k} ${locked(p) ? "ro" : "rw"}`); const q = find(P(a.at(-1))); if (!q || q.part === "tmp") bad(`${a.at(-1)}: Not in fstab`); d.on[q.part] = true; if (q.part === "system" && f.includes("o")) d.ro = /\bro\b/.test(a[0]); },
    umount([q = ""]) { const m = find(P(q)); if (!m || !isOpen(m.part) || m.part === "tmp") bad(`${q}: Not mounted`); d.on[m.part] = false; },
    dd(a) { const o = Object.fromEntries(a.map((q) => q.split(/=(.*)/s))), i = o.if ?? "", n = i === "/dev/zero" ? file(0, { zero: true }) : i.startsWith("/dev/block/") ? (i.endsWith("/boot") ? d.boot : null) : get(P(i)); if (!n) none(i); if (!o.of) bad("Needs of="); write(o.of.startsWith("/dev/") ? o.of : P(o.of), { ...n }); return [`${n.n ? bytes(n.n) : "Zeros"} copied`]; },
    patchboot([q = ""]) { const n = node(q); if (!n.os) bad("That isn’t a boot image"); put(P(q), { ...n, root: true }); },
    unzip(a, f) { const [q = bad("Needs a zip"), to] = a, z = node(q).zip ?? bad(`${q}: Not a zip`); if (f.includes("l")) return [...z].map(([k, n]) => `${bytes(n.n).padStart(7)}  ${k}`); if (f.includes("p")) return (z.get(to) ?? bad(`${to}: Not in the zip`)).t?.split("\n") ?? ["(not text)"]; for (const [k, n] of z) put(norm(k, P(f.includes("d") && to ? to : ".")), n); return [`${z.size} files`]; },
    getprop: ([k]) => (k ? [PROPS[k] ?? ""] : Object.entries(PROPS).map(([a, b]) => `[${a}]: [${b}]`)), uname: (a, f) => [f ? `Linux localhost ${d.boot?.kernel ?? "4.4.302-recovery"} aarch64` : "Linux"],
    sh: ([q], f, inp, all, say) => { if (!script(node(q ?? "").t ?? "", say)) bad(`${q}: It stopped at an error`); }, reboot: ([to], f) => { reboot(f.includes("p") ? "off" : to ?? "system"); },
    twrp([w, q = ""]) {
      if (w === "install") { if (!node(q).zip) bad(`${q}: Not a zip`); install(P(q)); } else if (w === "wipe" && (q === "factoryreset" || d[q] instanceof Map)) erase(q === "factoryreset" ? ["data", "cache"] : [q]); else if (w === "backup") keep(Object.keys(FILES).filter(weight));
      else if (w === "restore" && backups().some((b) => b.k === q)) { const b = backups().find((k) => k.k === q); start("Restoring", restore(b.dir, b.has)); } else if (w === "reboot") reboot(q || "system"); else return ["install FILE, wipe PARTITION, wipe factoryreset,", "backup, restore NAME, reboot"];
    },
  };
  const program = (a) => { const l = a.map((s) => s.replace(/^(\/system|\/vendor)?\/(s|x)?bin\//, "")); while (/^(busybox|toybox)$/.test(l[0])) l.shift(); return l; }, knows = (a) => Object.hasOwn(SH, program(a)[0] ?? "");
  const script = (t, say) => { let ok = true; for (const l of t.split("\n")) { const s = l.trim(); if (/^exit\b/.test(s)) return !/[1-9]/.test(s); if (s && s[0] !== "#") { if (left-- < 1) return false; ok = shell(s, say); } } return ok; }; // left: a script that starts itself has to end somewhere
  /** Runs a line. Returns false if the last thing in it went wrong. */
  function shell(line, say = (s) => term.lines.push(s)) {
    let ok = true, last = null; const l = commands(line);
    l.forEach((q, i) => {
      if (q.op === "&&" ? !ok : q.op === "||" && ok) return;
      const words = q.a.flatMap(([s, raw]) => { if (raw || !s.includes("*")) return [s]; const at = s.replace(/[^/]*$/, ""), re = match(s.split("/").pop()), m = list(P(at || ".")).map((k) => k.replace(/\/$/, "")).filter((k) => re.test(k)); return m.length ? m.map((k) => at + k) : [s]; });
      const [name = "", ...all] = program(words), f = all.filter((s) => /^-[\w-]/.test(s)).join(""), a = all.filter((s) => !/^-[\w-]/.test(s)); let lines = []; ok = true;
      try {
        if (Object.hasOwn(SH, name)) lines = SH[name](a, f, q.op === "|" ? last : null, all, say) ?? []; else if (name.includes("/") && get(P(name))?.t !== undefined) ok = script(get(P(name)).t, say); else if (name) bad("Not found. Try help");
        if (q.into && q.into !== "/dev/null") put(P(q.into), note((q.more ? get(P(q.into))?.t ?? "" : "") + lines.join("\n") + (lines.length ? "\n" : "")));
      } catch (e) { ok = false; say(`${name}: ${e.message}`); }
      last = lines; if (!q.into && l[i + 1]?.op !== "|") lines.forEach((s) => say(s));
    });
    return ok;
  }
  const typing = () => V.name === "terminal" || V.name === "format";
  function enter() {
    if (V.name === "terminal") { const l = term.text; term.lines.push(`${term.cwd} # ${l}`); if (l.trim()) { term.past.push(l); left = 400; shell(l); } term.at = term.past.length; term.text = ""; term.lines = term.lines.slice(-200); nav.find((q) => q.name === "terminal").scroll = 0; }
    else if (V.text?.trim().toLowerCase() === "yes") erase(["data", "media", "cache"], "Formatted. Apps, settings, and photos are gone. That’s what the yes was for."); else tell("It wants the word yes.");
    redraw();
  }
  function complete() { // Tab: finishes a command or a path, if there is only one it can be
    const word = term.text.split(" ").pop(), first = !term.text.includes(" "), dir = word.replace(/[^/]*$/, ""), l = (first && !dir ? Object.keys(SH) : list(P(dir || "."))).filter((q) => q.toLowerCase().startsWith(word.slice(dir.length).toLowerCase()));
    let same = l[0] ?? ""; for (const q of l) while (!q.toLowerCase().startsWith(same.toLowerCase())) same = same.slice(0, -1);
    if (same.length > word.length - dir.length || l.length === 1) term.text = term.text.slice(0, term.text.length - word.length) + dir + same + (l.length === 1 && !same.endsWith("/") ? " " : ""); else if (l.length) term.lines.push(l.join("  "));
  }
  function type(k) { // a key on the visitor's keyboard, or on the one on the screen
    if (!typing() || job?.busy) return false; const at = V.name === "terminal" ? term : V; at.text ??= "";
    if (k === "Enter") enter(); else if (k === "Backspace") at.text = at.text.slice(0, -1);
    else if (at === term && /^Arrow(Up|Down)$/.test(k)) { term.at = clamp(term.at + (k === "ArrowUp" ? -1 : 1), 0, term.past.length); term.text = term.past[term.at] ?? ""; }
    else if (k === "Tab") { if (at !== term || !term.text) return false; complete(); } else if ([...k].length === 1) at.text += k; else return false;
    redraw(); return true;
  }

  // ---------- drawing ----------
  const font = (w, s, mono) => { c.font = `${w} ${s}px ${mono ? "ui-monospace, Menlo, Consolas, monospace" : "Rubik, sans-serif"}`; };
  const cut = (s, max) => { if (c.measureText(s).width <= max) return s; let n = s.length - 1; const q = () => s.slice(0, Math.ceil(n * 0.55)) + "…" + s.slice(s.length - Math.floor(n * 0.45)); while (n > 3 && c.measureText(q()).width > max) n--; return q(); };
  const text = (s, x, y, { c: col = TEXT, s: px = 17, w = 500, a = "left", mono, max } = {}) => { font(w, px, mono); c.textAlign = a; c.fillStyle = col; c.fillText(max ? cut(String(s), max) : s, x, y); };
  const para = (s, x, y, max, o = {}) => { // wrapped text. A word that is too long is broken
    const q = { s: 15.5, w: 400, ...o }, l = [""]; font(q.w, q.s, q.mono);
    for (const w of s.split(" ")) { const t = l.at(-1) ? l.at(-1) + " " + w : w; if (c.measureText(t).width <= max) l[l.length - 1] = t; else { if (l.at(-1)) l.push(""); for (const k of w) { if (c.measureText(l.at(-1) + k).width > max) l.push(""); l[l.length - 1] += k; } } }
    l.forEach((t, i) => text(t, x, y + i * q.s * 1.38, q)); return y + l.length * q.s * 1.38;
  };
  const fill = (x, y, w, h, r, col) => { c.fillStyle = col; c.beginPath(); c.roundRect(x, y, w, h, r); c.fill(); };
  const line = (col, w, ...l) => { c.strokeStyle = col; c.lineWidth = w; c.lineCap = c.lineJoin = "round"; c.beginPath(); l.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y))); c.stroke(); };
  /** Something to tap. Returns whether to show it as the one that Power would press. */
  const hit = (x, y, w, h, o) => { items.push({ x, y, w, h, clip, ...o }); return !o.soft && V.sel === items.length - 1 && (byKey || near); };
  const clock = () => new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  const status = (col = DIM) => { text(clock(), 22, 27, { s: 13, c: col, w: 600 }); text("87%", W - 48, 27, { s: 13, c: col, w: 600, a: "right" }); fill(W - 42, 21, 20, 11, 3, col); fill(W - 21, 24.5, 2, 4, 1, col); };
  const head = (s, sub, col) => { status(col); text(s, 22, 78, { s: 31, w: 800, max: W - 44 }); return sub ? para(sub, 22, 111, W - 44, { c: DIM }) + 6 : 108; };
  /** Rows to tap. They scroll if there are too many, unless fixed. Each: t, sub, side, on (a tick), mono, go, says. */
  function rows(y, l, { h = 52, gap = 6, end = H - 73, card = CARD, fixed } = {}) {
    const all = l.length * (h + gap) - gap, max = fixed ? 0 : Math.max(0, y + all - end); if (!fixed) { V.max = max; V.tail = false; V.scroll = clamp(V.scroll, 0, max); V.box = [y, end]; }
    if (max) { c.save(); c.beginPath(); c.rect(0, y - 4, W, end - y + 8); c.clip(); clip = [y - 4, end + 4]; }
    l.forEach((r, i) => {
      const Y = y + i * (h + gap) - (max ? V.scroll : 0), hot = hit(16, Y, W - 32, h, { go: r.go, says: r.says ?? (r.sub ? `${r.t}. ${r.sub}.` : `${r.t}.`), row: !!max }); if (Y > end + 8 || Y + h < y - 8) return;
      if (hot) fill(16, Y, W - 32, h, 13, HOT); else if (card) fill(16, Y, W - 32, h, 13, card);
      const ink = hot ? INK : TEXT, low = hot ? "rgb(13 14 18 / 0.72)" : card === CARD || !card ? DIM : TEXT, x = r.on === undefined ? 32 : 64, mid = Y + h / 2, room = W - 32 - x - (r.side ? 76 : 0);
      if (r.on !== undefined) { fill(32, mid - 10, 20, 20, 6, hot ? INK : r.on ? HOT : "#2c303c"); if (r.on) line(hot ? HOT : INK, 2.6, [37, mid], [41, mid + 4], [47.5, mid - 4.5]); }
      text(r.t, x, Y + (r.sub ? h * 0.36 : h / 2 + 1), { s: r.mono ? 14 : 18.5, w: r.mono ? 500 : hot ? 700 : 600, c: ink, mono: r.mono, max: room }); if (r.sub) text(r.sub, x, Y + h * 0.72, { s: 13.5, w: 400, c: low, max: room }); if (r.side) text(r.side, W - 32, mid + 1, { s: 13.5, a: "right", c: low });
    });
    if (max) { c.restore(); clip = null; const k = (end - y) / (end - y + max); fill(W - 9, y + (V.scroll / max) * (end - y) * (1 - k), 3, (end - y) * k, 2, "#3a3f4d"); }
    return Math.min(max ? end : 1e9, y + all) + 16;
  }
  function slider(y, s, go) { // swipe it, or press Power on it
    const hot = hit(16, y, W - 32, 54, { go: () => { V.auto = go; }, slide: go, says: `${s}. Power does it.` }), x = 21 + V.slide * (W - 86);
    fill(16, y, W - 32, 54, 27, CARD); if (hot) { c.strokeStyle = HOT; c.lineWidth = 2; c.beginPath(); c.roundRect(17, y + 1, W - 34, 52, 26); c.stroke(); }
    c.globalAlpha = 1 - V.slide * 0.9; text(s, W / 2 + 18, y + 28, { s: 16.5, w: 600, a: "center" }); c.globalAlpha = 1;
    fill(x, y + 5, 44, 44, 22, HOT); for (const q of [-5, 3]) line(INK, 3.2, [x + 21 + q, y + 20], [x + 28 + q, y + 27], [x + 21 + q, y + 34]);
    return y + 70;
  }
  function foot() { // back and home
    for (const [x, says, go] of [[W / 2 - 62, "Back.", back], [W / 2 + 62, "Home.", home]]) {
      const hot = hit(x - 45, H - 61, 90, 56, { go, says }), y = H - 33; if (hot) fill(x - 32, y - 18, 64, 36, 18, CARD); c.strokeStyle = hot ? HOT : DIM; c.lineWidth = 2.6; c.lineJoin = "round"; c.beginPath();
      if (go === back) { c.moveTo(x + 6, y - 9); c.lineTo(x - 9, y); c.lineTo(x + 6, y + 9); c.closePath(); } else c.arc(x, y, 9, 0, 7); c.stroke();
    }
  }
  function keys(y) { // a keyboard on the screen
    const L = V.sym ? ["1234567890", "-/:~_*>&|\"", ".,=;#?'"] : ["qwertyuiop", "asdfghjkl", "zxcvbnm"];
    const k = (x, yy, w, s, go = () => type(s), dark) => { hit(x, yy, w, 42, { go: () => { V.lit = s; V.litAt = now; go(); redraw(); }, soft: true }); fill(x + 2, yy + 2, w - 4, 38, 7, V.lit === s ? HOT : dark ? "#12141a" : "#262a35"); text(s === " " ? "space" : s, x + w / 2, yy + 22, { s: s.length > 1 || s === " " ? 13 : 18, a: "center" }); };
    L.forEach((r, j) => [...r].forEach((s, i) => k((W - r.length * 34) / 2 + i * 34, y + j * 43, 34, s)));
    k(10, y + 86, 48, V.sym ? "abc" : "123", () => { V.sym = !V.sym; }, true); k(W - 58, y + 86, 48, "del", () => type("Backspace"), true);
    k(10, y + 129, 48, "tab", () => type("Tab"), true); k(58, y + 129, 40, "/"); k(98, y + 129, 164, " "); k(262, y + 129, 88, "enter", () => type("Enter"), true);
  }
  const lines = (l, y, end, px, tail) => { // typewriter text, wrapped. With tail, it stays at the end
    font(400, px, true); const gap = px * 1.42, n = Math.floor((W - 44) / c.measureText("m").width), re = new RegExp(`.{1,${n}}`, "gsu"), all = l.flatMap(([s, bad]) => (s ? s.match(re) : [""]).map((q) => [q, bad])), fit = Math.floor((end - y) / gap);
    V.tail = tail; V.max = Math.max(0, all.length - fit) * gap; V.scroll = clamp(V.scroll, 0, V.max); const k = Math.round(V.scroll / gap), at = tail ? Math.max(0, all.length - fit - k) : k;
    all.slice(at, at + fit).forEach(([s, bad], i) => text(s, 22, y + (i + 0.5) * gap, { s: px, w: 400, mono: true, c: bad ? BAD : "#c6cad6" }));
  };
  const pics = {}, picture = (src) => { if (!pics[src]) { pics[src] = new Image(); pics[src].onload = redraw; pics[src].src = src; } return pics[src].complete && pics[src].naturalWidth ? pics[src] : null; };
  const cover = (img, x, y, w, h, r) => { c.save(); c.beginPath(); c.roundRect(x, y, w, h, r); c.clip(); c.fillStyle = "#20232c"; c.fillRect(x, y, w, h); if (img) { const k = Math.max(w / img.naturalWidth, h / img.naturalHeight), a = img.naturalWidth * k, b = img.naturalHeight * k; c.drawImage(img, x + (w - a) / 2, y + (h - b) / 2, a, b); } c.restore(); };
  const ticks = (o, says) => Object.keys(o).map((k) => ({ t: NAMES[k], on: o[k], side: says(k), says: `${NAMES[k]}, ${o[k] ? "ticked" : "not ticked"}.`, go: () => { o[k] = !o[k]; redraw(); tell(k === "system" && o[k] && V.name === "advanced" ? "System is Android itself." : `${NAMES[k]}, ${o[k] ? "ticked" : "not ticked"}.`); } }));
  const sky = (os) => { const g = c.createLinearGradient(0, 0, W * 0.6, H), [a, b] = os?.id === "stock" ? ["#3f7cf0", "#152a6b"] : os?.id === "custom" ? ["#ff8a2b", "#4a1c52"] : ["#23a08d", "#10233f"]; g.addColorStop(0, a); g.addColorStop(1, b); c.fillStyle = g; c.fillRect(0, 0, W, H); };

  const views = {
    // the recovery
    home() {
      status(); text("tulip", 22, 66, { s: 17, c: HOT }); text("Recovery", 20, 98, { s: 38, w: 800 });
      rows(130, HOME.map(([t, sub]) => ({ t, sub, go: () => { show(t.toLowerCase()); tell(HELLO[t]); } })), { h: 68, gap: 6, end: H - 10, card: "" });
    },
    install() {
      const l = list("/external_sd").filter((k) => get("/external_sd/" + k)?.zip), y = head("Install", d.on.sd ? "From the SD card" : "The SD card isn’t mounted. Open it under Mount.");
      rows(y, [...l.map((k) => { const path = "/external_sd/" + k, q = get(path); return { t: k, mono: true, side: bytes(q.n), says: `${k}. ${q.says ?? ""}`, go: () => { show("zip", { path }); tell(q.says ?? "Swipe to install it."); } }; }), ...(d.on.sd ? [{ t: "From your own files", sub: "Any flashable zip you have", go: () => out.pick() }] : [])]); foot();
    },
    zip() {
      const q = get(V.path); if (!q?.zip) return back(); const z = q.zip, l = [...z.keys()], src = z.get(META + "updater-script"), has = [l.some((k) => /^system[/.]/.test(k)) && "a system", z.has("boot.img") && "a boot image", z.has("patch.sh") && "a patch for the boot image"].filter(Boolean);
      const y = para(V.path.split("/").pop(), 22, head("Install") + 8, W - 44, { mono: true, s: 15.5, c: TEXT, w: 600 }), y2 = para(`${bytes(q.n)}, ${z.size} files${has.length ? `, with ${has.join(" and ")}` : ""}.`, 22, y + 6, W - 44, { c: DIM }), y3 = slider(y2 + 14, "Swipe to install", () => install(V.path));
      if (src?.t) rows(y3, [{ t: "Read its installer", says: "Read its installer.", go: () => { show("read", { t: src.t }); tell("This is what the recovery is about to run."); } }]); foot();
    },
    wipe() {
      const y = slider(head("Wipe", "A factory reset erases apps and settings. It keeps your photos."), "Swipe to factory reset", () => erase(["data", "cache"], "Apps and settings are gone, photos are still there. Reboot, and it starts like new."));
      rows(y, [{ t: "Advanced wipe", sub: "Choose what goes", go: () => show("advanced", { w: { cache: true, system: false, data: false, media: false, sd: false } }) }, { t: "Format data", sub: "Photos too", go: () => { show("format", { text: "" }); tell("This erases photos as well, so it wants the word yes."); } }], { h: 60 }); foot();
    },
    advanced() {
      const n = Object.keys(V.w).filter((k) => V.w[k]), y = rows(head("Advanced wipe", "Pick what to erase."), ticks(V.w, (k) => bytes(k === "media" ? used("data") - weight("data") : k === "data" ? weight("data") : used(k))), { fixed: true });
      if (n.length) slider(y, "Swipe to wipe", () => erase(n)); foot();
    },
    format() {
      const y = head("Format data", "This erases apps, settings, and photos. To go on, type yes."); fill(16, y, W - 32, 50, 13, CARD); text((V.text ?? "") + (blink % 2 ? "" : "|"), 34, y + 26, { s: 20, mono: true });
      rows(y + 58, [{ t: "Type it for me", go: () => { V.text = "yes"; enter(); } }], { fixed: true, h: 48 }); keys(H - 245); foot();
    },
    backup() {
      V.w ??= { boot: true, system: true, data: true }; const n = Object.keys(V.w).filter((k) => V.w[k] && weight(k));
      const y = rows(head("Backup", d.on.sd ? `It goes on the SD card, which has ${bytes(ROOM.sd - used("sd"))} free.` : "The SD card isn’t mounted. Open it under Mount."), ticks(V.w, (k) => (weight(k) ? bytes(weight(k)) : "empty"))); if (n.length) slider(y, "Swipe to back up", () => keep(n)); foot();
    },
    restore() {
      const l = backups(), y = head("Restore", !d.on.sd ? "The SD card isn’t mounted. Open it under Mount." : l.length ? "Pick a backup." : "There are no backups yet.");
      rows(y, l.length ? l.map((b) => ({ t: b.k.replace("--", " ").replace(/-(\d\d)-\d\d$/, ":$1"), sub: b.has.map((p) => NAMES[p]).join(", "), go: () => show("restore1", { b, w: Object.fromEntries(b.has.map((p) => [p, true])) }) })) : d.on.sd ? [{ t: "Make one", go: () => { back(); show("backup"); tell(HELLO.Backup); } }] : [], { h: 60 }); foot();
    },
    restore1() {
      const { b } = V, n = b.has.filter((k) => V.w[k]); let y = rows(head("Restore", "Pick what to bring back."), ticks(V.w, (k) => bytes(get(`${b.dir}/${FILES[k]}`)?.n ?? 0)), { fixed: true });
      if (n.length) y = slider(y, "Swipe to restore", () => start("Restoring", restore(b.dir, n), { good: () => tell("Everything is as it was. Reboot to see it."), evil: () => tell("That didn’t work. The log says why.") }));
      rows(y, [{ t: "Delete this backup", go: () => { drop(b.dir); back(); tell("Deleted."); } }], { fixed: true }); foot();
    },
    mount() {
      const M = { system: "/system", data: "/data", cache: "/cache", sd: "/external_sd" };
      rows(head("Mount", "What’s mounted shows up under Files and in the terminal."), [...Object.keys(M).map((k) => ({ t: NAMES[k], sub: M[k], on: d.on[k], says: `${NAMES[k]}, ${d.on[k] ? "mounted" : "not mounted"}.`, go: () => { d.on[k] = !d.on[k]; redraw(); tell(`${NAMES[k]} is ${d.on[k] ? "mounted" : "unmounted"}.`); } })), { t: "Keep System read-only", sub: "Nothing in it can be changed", on: d.ro, says: `Keep System read-only, ${d.ro ? "on" : "off"}.`, go: () => { d.ro = !d.ro; redraw(); tell(d.ro ? "System can’t be changed now." : "System can be changed again."); } }], { h: 58 }); foot();
    },
    files() {
      V.path ??= "/"; const p = V.path, l = list(p), y = head("Files"), q = find(p), move = (to) => { V.path = to; V.sel = V.scroll = 0; near = false; redraw(); }; text(p, 22, y + 2, { mono: true, s: 14, c: HOT, max: W - 44 });
      rows(y + 24, [...(p === "/" ? [] : [{ t: "..", mono: true, says: "One folder up.", go: () => move(p.replace(/\/[^/]*$/, "") || "/") }]),
        ...l.map((k) => { const to = norm(k, p), dir = k.endsWith("/"), n = bytes(get(to)?.n ?? 0); return { t: k, mono: true, side: dir ? "" : n, says: dir ? `${k.slice(0, -1)}, a folder.` : `${k}, ${n}.`, go: () => (dir ? move(to) : show("file", { path: to })) }; }),
        ...(V.copied && p !== "/" ? [{ t: "Paste here", go: () => { if (attempt(() => copy([V.copied, p]))) tell("Pasted."); } }] : []), ...(q && !q.top ? [{ t: "Delete this folder", go: () => { if (attempt(() => drop(p), "System is read-only. You can change that under Mount.")) { move(p.replace(/\/[^/]*$/, "")); tell("Deleted."); } } }] : [])], { h: 46, gap: 4 });
      if (!l.length) para(q && !isOpen(q.part) ? "It isn’t mounted. Open it under Mount." : "Nothing in here.", 22, y + 94, W - 44, { c: DIM }); foot();
    },
    file() {
      const p = V.path, n = get(p); if (!n) return back(); const y = para(p, 22, head("File") + 6, W - 44, { mono: true, s: 14, c: TEXT });
      rows(para(bytes(n.n), 22, y + 2, W - 44, { c: DIM }) + 8, [n.t !== undefined && { t: "Read it", go: () => show("read", { path: p }) }, n.pic && { t: "Look at it", go: () => show("pic", { src: n.pic }) }, n.zip && { t: "Install it", go: () => { show("zip", { path: p }); tell(n.says ?? ""); } },
        { t: "Copy", go: () => { nav.at(-2).copied = p; back(); tell("Copied. Go to a folder and choose Paste here."); } }, { t: "Delete", go: () => { if (!attempt(() => drop(p), "System is read-only. You can change that under Mount.")) return; back(); tell(p === "/system/" + ADS ? "Deleted. No more ads." : p === "/system/" + UI ? "That one draws everything on the screen. Good luck." : "Deleted."); } }].filter(Boolean)); foot();
    },
    read() { head(V.t ? "Installer" : V.path.split("/").pop()); lines((V.t ?? get(V.path)?.t ?? "").split("\n").map((s) => [s]), 104, H - 73, 12.4); foot(); },
    pic() { cover(picture(V.src), 16, 46, W - 32, H - 119, 16); foot(); },
    terminal() { fill(0, 0, W, H, 0, "#08090c"); status(); lines([...term.lines.map((s) => [s]), [`${term.cwd} # ${term.text}${blink % 2 ? "" : "█"}`]], 44, H - 257, 12, true); keys(H - 245); foot(); },
    reboot() {
      const none = !osOf(d.system) || !d.boot;
      rows(head("Reboot", "Where to?"), [["System", "Android", () => (none ? show("sure") : reboot("system"))], ["Recovery", "Back here", () => reboot("recovery")], ["Bootloader", "Fastboot", () => reboot("bootloader")], ["Power off", "Black screen", () => reboot("off")]].map(([t, sub, go]) => ({ t, sub, go })), { h: 62 }); foot();
    },
    sure() { slider(head(d.boot ? "No OS installed!" : "No boot image!", "Are you sure you want to reboot?"), "Swipe to reboot", () => reboot("system")); foot(); },
    job() {
      const run = job.busy, y = head(run ? job.title : job.ok ? "Done" : "Failed"); if (!run) fill(W - 46, 68, 20, 20, 10, job.ok ? GOOD : BAD);
      lines(job.lines, y - 4, H - 225, 12.4, true); fill(16, H - 205, W - 32, 10, 5, "#262a35"); fill(16, H - 205, Math.max(10, (W - 32) * job.p), 10, 5, job.ok === false ? BAD : HOT); if (run) { if (job.note) text(job.note, 22, H - 177, { s: 11.5, mono: true, c: DIM, w: 400, max: W - 44 }); return; }
      rows(H - 181, [...(job.again && job.ok ? [{ t: "Wipe cache", go: () => erase(["cache"], "The cache is empty. The next start takes a little longer.") }] : []), { t: "Reboot", go: () => { show("reboot"); tell(HELLO.Reboot); } }], { h: 48, fixed: true }); foot();
    },
    // starting
    logo() { const y = H * 0.42; c.fillStyle = HOT; for (const [q, x] of [[-0.5, -20], [0.5, 20], [0, 0]]) { c.save(); c.translate(W / 2 + x, y); c.rotate(q); c.globalAlpha = q ? 0.62 : 1; c.beginPath(); c.moveTo(0, -58); c.bezierCurveTo(34, -22, 30, 26, 0, 44); c.bezierCurveTo(-30, 26, -34, -22, 0, -58); c.fill(); c.restore(); } text("tulip", W / 2, y + 92, { s: 42, w: 800, a: "center" }); text("Unlocked", W / 2, H - 45, { s: 14, a: "center", c: DIM }); },
    anim() { // the boot animation of whatever is installed
      const t = calm ? 2.9 : now - V.t0, y = H * 0.42;
      if (V.os.id === "custom") return void [..."XELXEN"].forEach((s, i) => { const k = clamp((t % 3.6) * 3 - i * 0.55), e = 1 - (1 - k) ** 3; c.globalAlpha = e; text(s, W / 2 - 74 + (i % 3) * 74, y + Math.floor(i / 3) * 92 + (1 - e) * 60, { s: 96, w: 900, a: "center", c: !calm && i === Math.floor((t * 6) % 9) ? "#fff" : HOT }); c.globalAlpha = 1; });
      text(V.os.name.toLowerCase(), W / 2, y, { s: V.os.name.length > 9 ? 34 : 52, w: 800, a: "center", max: W - 50 }); for (let i = 0; i < 4; i++) { c.globalAlpha = calm ? 1 : 0.25 + 0.75 * Math.max(0, Math.sin(t * 4 - i * 0.7)); fill(W / 2 - 41 + i * 24, y + 60, 11, 11, 6, HOT); } c.globalAlpha = 1;
    },
    opt() { const y = H * 0.44; text("Starting", W / 2, y, { s: 30, w: 800, a: "center" }); text(`Optimizing app ${V.i} of ${V.n}`, W / 2, y + 42, { s: 16, a: "center", c: DIM }); fill(80, y + 76, 200, 8, 4, "#262a35"); fill(80, y + 76, (200 * V.i) / V.n, 8, 4, HOT); },
    off() {},
    fast() { text("FASTBOOT", W / 2, H * 0.27, { s: 34, w: 700, mono: true, a: "center", c: HOT }); text("tulip, unlocked", W / 2, H * 0.27 + 36, { s: 14, a: "center", c: DIM, mono: true }); rows(H * 0.27 + 84, [["Start", "system"], ["Recovery mode", "recovery"], ["Restart bootloader", ""], ["Power off", "off"]].map(([t, to]) => ({ t, go: () => (to ? reboot(to) : tell("It restarted. You’d never know.")) })), { h: 54, end: H - 10 }); },
    // Android
    hello() { sky(V.os); status("#fff"); const y = H * 0.4; text("Hi there", 28, y, { s: 50, w: 800, c: "#fff" }); para(`This is ${V.os.name}, Android ${V.os.ver}. It’s empty, and it’s yours.`, 28, y + 52, W - 56, { s: 18, c: "#fff" }); rows(H * 0.7, [{ t: "Start", go: () => { d.data.set(PKG, note(`<packages os="${V.os.id}">\n</packages>\n`)); droid(); } }], { h: 56, card: "rgb(255 255 255 / 0.2)", fixed: true }); },
    dead() { sky(V.os); const y = H * 0.38; fill(16, y, W - 32, 176, 20, "#fff"); text("System UI keeps stopping", W / 2, y + 44, { s: 19, w: 700, a: "center", c: INK }); text("It isn’t there any more.", W / 2, y + 74, { s: 15, a: "center", c: "#555b69" }); const hot = hit(32, y + 104, W - 64, 52, { go: () => reboot("recovery"), says: "Back to the recovery." }); fill(32, y + 104, W - 64, 52, 13, hot ? HOT : "#e6e8ee"); text("Back to the recovery", W / 2, y + 131, { s: 17.5, w: 700, a: "center", c: INK }); },
    droid() {
      sky(V.os); status("#fff"); const y = H * 0.225; text(clock(), W / 2, y, { s: 62, w: 700, a: "center", c: "#fff", max: W - 40 }); text(new Date().toLocaleDateString([], { weekday: "long", month: "long", day: "numeric" }), W / 2, y + 48, { s: 16, a: "center", c: "#fff" });
      const has = (k, o, s, col) => o.has(k) && [s, col, () => show(s.toLowerCase())], apps = [d.system.has("app/Photos/Photos.apk") && ["Photos", "#ff5fa2", () => { show("photos"); tell("A factory reset keeps your photos. Format data doesn’t."); }], has("app/Notes/Notes.apk", d.system, "Notes", "#ffb400"), has(CHAT, d.data, "Chat", "#2fb56a"), ["About", "#2c9fe0", () => show("about")], d.boot.root && ["Root", "#17181c", () => { show("root"); tell("With root you can change anything, the system too."); }], ["Restart", "#e5322d", () => show("restart")]].filter(Boolean);
      apps.forEach(([s, col, go], i) => { const x = 24 + (i % 4) * 82, Y = H - 320 + Math.floor(i / 4) * 100; if (hit(x - 4, Y - 7, 74, 94, { go, says: `${s}, an app.` })) fill(x - 4, Y - 7, 74, 94, 18, "rgb(255 255 255 / 0.3)"); fill(x + 4, Y, 58, 58, 17, col); glyph(s, x + 33, Y + 29); text(s, x + 33, Y + 74, { s: 13, a: "center", c: "#fff", w: 600 }); });
      if (d.system.has(ADS)) { const Y = H - 92, hot = hit(16, Y, W - 32, 76, { go: () => tell(d.boot.root ? "It’s an ad. You have root, so open Root and get rid of it." : "It’s an ad. It came with the phone, and without root you can’t remove it."), says: "An ad." }); fill(16, Y, W - 32, 76, 14, "#ffe14d"); if (hot) { c.strokeStyle = "#fff"; c.lineWidth = 3; c.stroke(); } text("BUY A NEWER PHONE!!!", 32, Y + 30, { s: 20, w: 900, c: "#c4161c" }); text("Hot phones near you. Only today, and every day.", 32, Y + 55, { s: 12, w: 500, c: INK }); text("Ad", W - 32, Y + 14, { s: 11, a: "right", w: 700, c: INK }); }
    },
    photos() {
      sky(V.os); const l = inside("/sdcard").map(([k]) => d.data.get(k)).filter((n) => n?.pic), y = head("Photos", "", "#fff"); if (!l.length) para("No photos. Somebody formatted this phone.", 22, y + 4, W - 44, { c: "#fff" });
      l.slice(0, 4).forEach((n, i) => { const x = 16 + (i % 2) * 168, Y = y + Math.floor(i / 2) * 210, hot = hit(x, Y, 160, 200, { go: () => show("pic", { src: n.pic }), says: `A photo of ${/dustbin/.test(n.pic) ? "a smart dustbin" : "a door lock"}.` }); cover(picture(n.pic), x, Y, 160, 200, 14); if (hot) { c.strokeStyle = HOT; c.lineWidth = 4; c.beginPath(); c.roundRect(x, Y, 160, 200, 14); c.stroke(); } }); foot();
    },
    notes() { fill(0, 0, W, H, 0, "#fff3c4"); status(INK); text("Notes", 22, 78, { s: 31, w: 800, c: INK }); let y = 122; for (const s of (d.data.get("data/notes/notes.txt")?.t ?? "Nothing here. A factory reset does that.").split("\n")) y = para(s, 22, y, W - 44, { s: 18, c: INK, w: 500 }) + 6; foot(); },
    chat() { fill(0, 0, W, H, 0, "#dcebe0"); status(INK); text("tulip", 22, 78, { s: 31, w: 800, c: INK }); const say = (s, y, me) => { font(500, 16.5); const w = c.measureText(s).width + 32, x = me ? W - 16 - w : 16; fill(x, y, w, 44, 16, me ? "#2fb56a" : "#fff"); text(s, x + 16, y + 23, { s: 16.5, c: me ? "#fff" : INK }); }; if (d.data.has("data/chat/messages.db")) { say("Is there a recovery for tulip yet?", 112); say("There is now", 164, true); } else say("The messages are gone", 112); foot(); },
    about() {
      const os = osOf(d.system), y = head("About phone"), l = [["Model", "Redmi Note 6 Pro (tulip)"], ["System", os.name], ["Android version", os.ver === "?" ? "Unknown" : os.ver], ["Kernel", d.boot.kernel], ["Root access", d.boot.root ? "Yes" : "No"], ["Recovery", "Mine"], ["Storage", `${bytes(used("system") + used("data"))} used`]], h = Math.min(62, (H - 73 - y) / l.length);
      l.forEach(([a, b], i) => { const Y = y + i * h; fill(16, Y, W - 32, h - 6, 13, CARD); text(a, 32, Y + h * 0.3, { s: 13, c: DIM }); text(b, 32, Y + h * 0.63, { s: 16.5, w: 600, max: W - 64, c: a === "Root access" && d.boot.root ? GOOD : TEXT }); }); foot();
    },
    root() { rows(head("Root", "Access granted. This phone does what you say."), [d.system.has(ADS) && { t: "Remove the ads", sub: "/system/" + ADS, go: () => { d.system.delete(ADS); changed = true; home(); tell("The ads are gone. That’s why people root phones."); } }, { t: "Reboot to the recovery", go: () => reboot("recovery") }].filter(Boolean), { h: 60 }); foot(); },
    restart() { rows(head("Restart"), [["System", "system"], ["Recovery", "recovery"], ["Bootloader", "bootloader"], ["Power off", "off"]].map(([t, to]) => ({ t, go: () => reboot(to) })), { h: 56 }); foot(); },
  };
  function glyph(s, x, y) { // the pictures on the app icons
    c.strokeStyle = c.fillStyle = "#fff"; c.lineWidth = 3.4; c.lineCap = c.lineJoin = "round"; c.beginPath();
    if (s === "Photos") { c.moveTo(x - 17, y + 13); c.lineTo(x - 5, y - 4); c.lineTo(x + 3, y + 6); c.lineTo(x + 8, y); c.lineTo(x + 17, y + 13); c.closePath(); c.fill(); c.beginPath(); c.arc(x + 9, y - 10, 4.5, 0, 7); c.fill(); }
    else if (s === "Notes") { for (const q of [-9, 0, 9]) { c.moveTo(x - 13, y + q); c.lineTo(x + (q === 9 ? 3 : 13), y + q); } c.stroke(); }
    else if (s === "Chat") { c.roundRect(x - 16, y - 14, 32, 23, 8); c.fill(); c.beginPath(); c.moveTo(x - 9, y + 6); c.lineTo(x - 11, y + 16); c.lineTo(x + 2, y + 8); c.fill(); }
    else if (s === "About") { c.arc(x, y - 11, 2.6, 0, 7); c.fill(); c.beginPath(); c.moveTo(x, y - 2); c.lineTo(x, y + 13); c.stroke(); }
    else if (s === "Root") text("#", x, y + 2, { s: 34, w: 800, a: "center", c: GOOD });
    else { c.arc(x, y + 1, 12, -0.95, Math.PI + 0.95); c.moveTo(x, y - 14); c.lineTo(x, y - 1); c.stroke(); }
  }
  function draw(ctx, w, h) {
    c = ctx; c.save(); c.scale(w / W, h / H); c.textBaseline = "middle";
    for (let n = 0; n < 4; n++) { // a screen may find that its file is gone, and go back
      const v = V, s = V.sel; items = []; clip = null; c.fillStyle = V.name === "off" ? "#000" : INK; c.fillRect(0, 0, W, H); views[V.name]();
      if (items.length) V.sel = clamp(V.sel, 0, items.length - 1); if (V === v && V.sel === s) break;
    }
    c.restore(); dirty = false;
  }

  // ---------- being used ----------
  /** Moves everything on. Returns true when there is something new to draw. */
  function tick(dt, still) {
    calm = still; now += dt; const m = new Date().getMinutes(), b = Math.floor(now * 2); if (m !== minute) { minute = m; redraw(); } if (b !== blink) { blink = b; if (typing()) redraw(); } if (V.lit && now - V.litAt > 0.14) { V.lit = ""; redraw(); }
    if (job && (job.busy || Math.abs(job.goal - job.p) > 0.002)) step(dt);
    if (V.auto) { V.slide = Math.min(1, V.slide + dt * 3.4); redraw(); if (V.slide >= 1) { const go = V.auto; V.auto = null; V.slide = 0; go(); } } else if (V.slide > 0 && !grip) { V.slide = V.slide < 0.01 ? 0 : V.slide * Math.exp(-9 * dt); redraw(); }
    if (fling) { V.scroll = clamp(V.scroll + fling * dt, 0, V.max); fling *= Math.exp(-4.5 * dt); if (Math.abs(fling) < 12) fling = 0; redraw(); }
    if (V.name === "anim" && !calm) redraw();
    return dirty;
  }
  function key(k) { // Volume up, Volume down, Power
    const shown = byKey || near; byKey = true; near = false; redraw();
    if (V.name === "off") { if (V.dark) return; if (k === "power") { reboot(now - volume < 4 ? "recovery" : "system"); volume = -9; } else if (k === "up") { volume = now; tell("Now press Power, and it starts the recovery."); } return; }
    if (job?.busy || V.auto || !items.length) return; const n = items.length, soft = (i) => items[i].soft; let i = V.sel;
    if (k === "power") { if (soft(i)) return; if (shown) items[i].go?.(); else tell(items[i].says ?? ""); return; }
    if (shown || soft(i)) do i = (i + (k === "up" ? n - 1 : 1)) % n; while (soft(i) && i !== V.sel);
    V.sel = i; const q = items[i]; if (q.row) { const [y, end] = V.box; if (q.y < y) V.scroll -= y - q.y; else if (q.y + q.h > end) V.scroll += q.y + q.h - end; } tell(q.says ?? "");
  }
  const over = (x, y) => (job?.busy || V.auto ? -1 : items.findLastIndex((q) => x >= q.x && x <= q.x + q.w && y >= q.y && y <= q.y + q.h && (!q.clip || (y >= q.clip[0] && y <= q.clip[1]))));
  /** The mouse is over this point. Returns whether there is something to click. */
  function hover(x, y) { if (V.name === "off") return !V.dark; if (grip) return true; const i = over(x, y), on = i >= 0 && !items[i].soft; if (on !== near || (on && (V.sel !== i || byKey))) { near = on; if (on) { V.sel = i; byKey = false; } redraw(); } return i >= 0; }
  function down(x, y) {
    if (V.name === "off") { if (!V.dark) reboot("system"); return; } fling = 0; const i = over(x, y), q = items[i]; byKey = false; near = i >= 0 && !q.soft; grip = { i, x, y, scroll: V.scroll, v: V, speed: 0, t: performance.now() };
    if (near) V.sel = i; else if (q) { grip.i = -1; q.go(); } redraw();
  }
  function move(x, y) {
    const g = grip; if (!g || g.v !== V) return; const q = items[g.i]; if (q?.slide) { V.slide = clamp((x - g.x) / (W - 86)); return redraw(); }
    if (!g.drag && Math.hypot(x - g.x, y - g.y) > 9) { g.drag = true; g.i = -1; near = false; redraw(); }
    if (g.drag && V.max) { const was = V.scroll, t = performance.now(); V.scroll = clamp(g.scroll + (g.y - y) * (V.tail ? -1 : 1), 0, V.max); if (t > g.t) g.speed = g.speed * 0.6 + ((V.scroll - was) / (t - g.t)) * 400; g.t = t; redraw(); }
  }
  function up(x, y, touch) {
    const g = grip; grip = null; if (!g || g.v !== V) return; const q = items[g.i]; if (touch) near = false; redraw();
    if (q?.slide) { if (V.slide > 0.86) { V.slide = 0; q.slide(); } else if (V.slide < 0.04) V.slide = 0.18; } // a tap shows which way it goes
    else if (q && over(x, y) === g.i) q.go?.(); else if (g.drag && performance.now() - g.t < 80) fling = clamp(g.speed, -2400, 2400);
  }
  function wheel(dy) { const s = V.scroll; if (!V.max) return false; V.scroll = clamp(s + dy * (V.tail ? -1 : 1), 0, V.max); if (V.scroll === s) return false; fling = 0; near = false; redraw(); return true; }
  fresh();
  return Object.assign(out, {
    draw, tick, key, hover, down, move, up, wheel, type, add, shell, fresh, redraw, drop: () => { grip = null; }, back: () => { if (nav.length < 2 || job?.busy) return false; back(); return true; }, size: (h) => { H = h; redraw(); },
    is: () => ({ view: V.name, says: items[V.sel]?.says ?? "", typing: typing(), scrolls: V.max > 0, changed, busy: !!job?.busy }), look: () => ({ d, V, items, job, term, log }),
  });
}

// The recovery on the phone in the story, and the phone under it. The phone is made up, but everything on
// its screen works: it has storage with files in it, the recovery reads and changes those files, and what
// starts after a reboot depends on what is left. A zip is installed by running its own installer, so a
// real one from somebody's own files works too. The buttons on its side do what they do on any phone.

import { ADS, ANIM, APPS, CHAT, CORE, CUSTOM, DATA, DEV, GB, MB, META, NAMES, PKG, PROPS, ROOM, STOCK, UI, WHY, ZIPS, bytes, clamp, edify, file, note, prop, props, unzip } from "./rom.js?v=2";
import { COLS, INKS, makePad, makeTerm } from "./term.js?v=2";

export const W = 360, TALL = 785; // its screen, in units of its own. Full screen, it is as tall as there is room for

// ---------- the phone ----------

const INK = "#0d0e12", CARD = "#181a22", TEXT = "#eceef4", DIM = "#969cad", HOT = "#ff8a2b", BAD = "#ff6a5c", GOOD = "#5fd6a8";
const HOME = [["Install", "Put new software on it"], ["Wipe", "Erase parts of it"], ["Backup", "Keep a copy of everything"], ["Restore", "Go back to a copy"], ["Mount", "Choose which storage is open"], ["Files", "Look around inside"], ["Terminal", "Type commands"], ["Reboot", "Start the phone again"]];
const HELLO = { Install: "Pick a zip. These are on the phone’s SD card.", Wipe: "Careful. Make a backup first, or don’t and see what happens.", Backup: "A copy of the whole phone. It’s what makes everything else safe.", Restore: "If you broke it, a backup brings it back.", Mount: "Tap one to open or close it.", Files: "The files the phone runs on. You can read and delete them.", Terminal: "A real shell: variables, loops, functions, and almost 200 commands. Type help.", Reboot: "Start the phone, and see what you’ve done to it." };

/** The page sets tell(text), a sentence to show next to the phone, and pick(), which asks for a file. */
export function makeRecovery() {
  const out = { tell() {}, hear() {}, pick() {}, buzz() {} }, tell = (s) => out.tell(s);
  let d, nav = [], V = null, H = TALL, items = [], job = null, log = [], changed = false, light = 255, later = [], asleep = false;
  let now = 0, dirty = true, calm = false, byKey = true, near = false, grip = null, fling = 0, minute = -1, blink = 0, c = null, clip = null;
  const redraw = () => { dirty = true; }, bad = (s, status = 1) => { throw Object.assign(new Error(s), { status }); };

  // ---------- storage: paths, files, room ----------
  // A file is { n: its size, t: its text }, and whatever else is known about it. A folder is there if something
  // is in it, or if its name with a / at the end is. What isn't in one of these five is in memory, and new after every start.
  const TOP = { system: "/system", data: "/data", cache: "/cache", sd: "/external_sd", tmp: "/tmp" }, EMPTY = new Map();
  const norm = (p, from = "/") => { const o = []; for (const s of (p[0] === "/" ? p : from + "/" + p).split("/")) { if (s === "..") o.pop(); else if (s && s !== ".") o.push(s); } return "/" + o.join("/"); }, last = (p) => p.replace(/\/$/, "").split("/").pop();
  const at = (p) => { for (const part in TOP) { const m = TOP[part]; if (p === m || p.startsWith(m + "/")) return { part, sub: p.slice(m.length + 1), top: p === m }; } return { part: "ram", sub: p.slice(1), top: p === "/" }; };
  const isOpen = (part) => part === "ram" || part === "tmp" || d.on[part], shelf = (part) => (isOpen(part) ? d[part] : EMPTY), locked = (part) => part === "system" && d.ro;
  const linkAt = (p) => { const q = at(p); return shelf(q.part).get(q.sub)?.ln; }, linked = (p) => (p === "/" ? undefined : linkAt(norm(last(p), real(norm("..", p)))));
  /** Where a path leads when all links in it are followed. */
  function real(p, n = 0) { let q = ""; for (const s of p.split("/")) { if (!s) continue; q += "/" + s; const l = linkAt(q); if (l === undefined) continue; if (n > 30) bad(`${p}: Too many symbolic links encountered`); q = real(norm(l, norm("..", q)), n + 1); if (q === "/") q = ""; } return q || "/"; }
  const get = (p) => { const dir = p.length > 1 && p.endsWith("/"), r = real(dir ? p.slice(0, -1) : p), g = !dir && ghosts.get(r); if (g) return g.dev ? { n: 0, dev: g.dev, mode: 0o600 } : { ...note(g.t?.() ?? ""), mode: g.w ? 0o644 : 0o444 }; const q = at(r); return shelf(q.part).get(q.sub + (dir ? "/" : "")); };
  const isDir = (p) => { const r = real(p), q = at(r); if (q.top) return true; for (const k of shelf(q.part).keys()) if (k.startsWith(q.sub + "/")) return true; if (q.part === "ram") for (const k of ghosts.keys()) if (k.startsWith(r + "/")) return true; return false; };
  function names(p) { // what is in a folder
    const r = real(p), q = at(r); if (!isDir(r)) return undefined; const o = new Set(), take = (k, pre) => { if (k.startsWith(pre) && k.length > pre.length) o.add(k.slice(pre.length).split("/")[0]); };
    for (const k of shelf(q.part).keys()) take(k, q.sub && q.sub + "/"); if (q.part === "ram") { for (const k of ghosts.keys()) take(k, r === "/" ? r : r + "/"); if (r === "/") for (const k in TOP) o.add(TOP[k].slice(1)); } return [...o];
  }
  /** What the Files screen shows: folders first, with a / at the end. */
  const list = (p) => (p === "/" ? ["system/", "data/", "cache/", "sdcard/", "external_sd/", "tmp/"] : (names(p) ?? []).map((k) => (isDir(norm(k, p)) ? k + "/" : k)).sort((a, b) => b.endsWith("/") - a.endsWith("/") || a.localeCompare(b)));
  const inside = (p) => { const q = at(real(p)); return [...shelf(q.part)].filter(([k]) => k.startsWith(q.sub && q.sub + "/")); }; // every file under it, as in the Map
  const used = (part, but) => [...d[part]].reduce((s, [k, v]) => s + (but && k.startsWith(but) ? 0 : v.n), 0), weight = (p) => (p === "boot" ? d.boot?.n ?? 0 : used(p, p === "data" ? "media/" : ""));
  const spare = (p) => ROOM[at(real(p)).part] - used(at(real(p)).part), touched = (part) => { if (part !== "ram" && part !== "tmp") changed = true; };
  function put(p, node) {
    const dir = p.endsWith("/"), r = node.ln === undefined ? real(p) : norm(last(p), real(norm("..", p))), q = at(r); if (q.top || ghosts.has(r)) bad(`${p}: Permission denied`);
    if (!isOpen(q.part)) bad(`${p}: Not mounted`); if (locked(q.part)) bad(`${p}: Read-only file system`); const m = d[q.part], k = q.sub + (dir ? "/" : "");
    if (used(q.part) - (m.get(k)?.n ?? 0) + node.n > ROOM[q.part]) bad(`${p}: No space left on device`); m.set(k, node.at ? node : { ...node, at: Date.now() }); touched(q.part);
  }
  function drop(p) { // a file, or a folder with everything in it
    const r = linked(p) === undefined ? real(p) : norm(last(p), real(norm("..", p))), q = at(r);
    if (r === "/") { for (const k of ["ram", ...Object.keys(TOP)]) if (isOpen(k) && !locked(k)) d[k].clear(); changed = true; return tell("You did it. Everything that was mounted is gone. Start over gives you a new phone."); }
    if (!isOpen(q.part)) bad(`${p}: Not mounted`); if (locked(q.part)) bad(`${p}: Read-only file system`); if ([...ghosts.keys()].some((k) => k === r || k.startsWith(r + "/"))) bad(`${p}: Operation not permitted`);
    const m = d[q.part], up = q.sub.replace(/\/?[^/]*$/, ""); m.delete(q.sub); for (const k of [...m.keys()]) if (k.startsWith(q.sub && q.sub + "/")) m.delete(k); touched(q.part);
    if (q.top) bad(`${p}: Device or resource busy`); if (up && !isDir(norm("..", r))) m.set(up + "/", { n: 0, at: Date.now() }); // the folder stays
  }

  // Files that aren't files: t() is what they say, w(text) is what happens when somebody writes to them.
  const kernel = () => (nav[0]?.name === "home" ? "4.4.302-recovery" : d.boot?.kernel ?? "?"), mounts = () => Object.entries(TOP).filter(([k]) => isOpen(k)).map(([k, m]) => (k === "tmp" ? "tmpfs /tmp tmpfs rw 0 0" : `${DEV}${k === "data" ? "userdata" : k === "sd" ? "sdcard1" : k} ${m} ${k === "data" ? "f2fs" : k === "sd" ? "exfat" : "ext4"} ${locked(k) ? "ro" : "rw"},seclabel,relatime 0 0`)).join("\n") + "\n";
  const ghosts = new Map([
    ...["full", "null", "random", "tty", "urandom", "zero", "input/event0"].map((k) => ["/dev/" + k, { dev: "c" }]), ...["boot", "cache", "misc", "modem", "persist", "recovery", "system", "userdata", "vendor"].map((k) => [DEV + k, { dev: "b" }]),
    ...Object.entries({
      "/proc/version": () => `Linux version ${kernel()} (xelxen@tulip) (gcc 4.9.x) #1 SMP PREEMPT\n`, "/proc/cpuinfo": () => Array.from({ length: 8 }, (_, i) => `processor\t: ${i}\nBogoMIPS\t: 38.40\nCPU implementer\t: 0x51\nCPU part\t: 0x80${i < 4 ? 1 : 0}\n\n`).join("") + "Hardware\t: Qualcomm Technologies, Inc SDM636\n",
      "/proc/meminfo": () => `MemTotal:        3849804 kB\nMemFree:         2914336 kB\nMemAvailable:    3212872 kB\nBuffers:            5120 kB\nCached:           ${String(Math.round((used("ram") + used("tmp")) / 1024) + 210344)} kB\nSwapTotal:             0 kB\nSwapFree:              0 kB\n`, "/proc/uptime": () => `${(now - since).toFixed(2)} ${((now - since) * 7.6).toFixed(2)}\n`, "/proc/loadavg": () => "0.42 0.23 0.08 1/312 1200\n",
      "/proc/cmdline": () => "console=ttyMSM0,115200 androidboot.hardware=qcom androidboot.device=tulip androidboot.verifiedbootstate=orange loop.max_part=7\n", "/proc/mounts": mounts, "/proc/filesystems": () => "nodev\tproc\nnodev\tsysfs\nnodev\ttmpfs\n\text4\n\tf2fs\n\texfat\n\tvfat\n", "/proc/partitions": () => "major minor  #blocks  name\n\n 179        0   61071360 mmcblk0\n",
      "/sys/class/power_supply/battery/capacity": () => "87\n", "/sys/class/power_supply/battery/status": () => "Discharging\n", "/sys/class/power_supply/battery/temp": () => "294\n", "/sys/class/leds/lcd-backlight/max_brightness": () => "255\n", "/sys/fs/selinux/enforce": () => (nav[0]?.name === "home" ? "0" : "1"),
    }).map(([k, t]) => [k, { t }]),
    ["/sys/class/leds/lcd-backlight/brightness", { t: () => light + "\n", w: (s) => { light = clamp(Math.round(+s) || 0, 0, 255); redraw(); } }], ["/sys/class/leds/vibrator/duration", { t: () => "0\n", w: (s) => shake(clamp(+s || 0, 0, 3000)) }], ["/proc/sys/vm/drop_caches", { w() {} }], ["/proc/sysrq-trigger", { w: (s) => { if (s[0] === "b" || s[0] === "c") soon(() => reboot("system")); } }],
  ]);
  const PLACES = { userdata: "data" };
  /** One of the phone's partitions, whole. What is written to it replaces what was there. */
  function block(k) {
    const part = PLACES[k] ?? k; let q = null, read = false;
    return { *read() { if (read) return null; read = true; return part === "boot" ? d.boot && { ...d.boot } : d[part] instanceof Map ? file(used(part), { snap: new Map(d[part]) }) : file(k === "recovery" ? 64 * MB : 4 * MB, k === "recovery" ? { kernel: "4.4.302-recovery", rec: true } : {}); }, write(s) { q = q ? kit.longer(q, s) : typeof s === "string" ? note(s) : { ...s }; flashTo(part, q); } };
  }
  function flashTo(part, q) {
    changed = true; const junk = q.zero || q.t !== undefined || q.n < 1000;
    if (part === "boot") d.boot = junk ? null : file(q.n, { os: q.os ?? brings(job?.zip) ?? osOf(d.system)?.id, kernel: q.kernel ?? "unknown", root: !!q.root }); else if (part === "recovery") d.rec = !junk;
    else if (d[part] instanceof Map) { if (q.snap instanceof Map) d[part] = new Map(q.snap); else if (part === "system" && job?.zip && !junk) d.system = outside(); else d[part].clear(); } else log.push(`${part}: ${bytes(q.n)} written`);
  }
  /** What can be read and written without being a file: a device, or something in /proc and /sys. */
  function open(p) {
    const r = real(p), g = ghosts.get(r), k = r.slice(5); if (!g) return undefined; if (r.startsWith(DEV)) return block(r.slice(DEV.length));
    if (!g.dev) { let s = g.t?.() ?? null; return { *read() { const t = s; s = null; return t; }, write: (t) => (g.w ? g.w(String(t)) : bad("Permission denied")) }; }
    if (k === "tty") return tty; const no = { write() {}, *read() { return null; } }; if (k === "null") return no; if (k === "full") return { ...no, write: () => bad("No space left on device") };
    if (k === "zero") return { ...no, *read() { yield 0; return file(MB, { zero: true }); } }; if (k === "input/event0") return { ...no, *read() { for (;;) yield IDLE; } };
    return { ...no, *read() { yield 0; let s = ""; for (let i = 0; i < 512; i++) s += String.fromCharCode(Math.floor(Math.random() * 256)); return s; } };
  }
  const osOf = (m) => { const q = props(m.get("build.prop")?.t), id = q["ro.build.id"] ?? q["ro.build.display.id"]; return id ? { id, name: q["ro.build.display.id"] ?? id, ver: q["ro.build.version.release"] ?? "?" } : null; };
  const owner = () => d.data.get(PKG)?.t.match(/os="([^"]*)"/)?.[1]; // the system that set up Data
  const stamp = () => { const t = new Date(), z = (n) => String(n).padStart(2, "0"); return `${t.getFullYear()}-${z(t.getMonth() + 1)}-${z(t.getDate())}--${z(t.getHours())}-${z(t.getMinutes())}-${z(t.getSeconds())}`; };
  function fresh() {
    d = { boot: file(38 * MB, { os: "stock", kernel: "4.4.153-perf", root: false }), rec: true, system: new Map(Object.entries(STOCK)), data: new Map(Object.entries(DATA)), cache: new Map([["dalvik-cache/boot.art", file(41 * MB)]]), sd: new Map(Object.entries(ZIPS)), tmp: new Map(), ram: new Map(), on: {}, ro: false, set: {} };
    job = grip = null; later = []; changed = near = asleep = false; byKey = true; light = 255; Object.assign(hud, { vol: 7, at: -9, k: 0, shot: null }); recovery();
  }
  /** What is only in memory: the recovery's own files, and all programs. */
  function memory() {
    d.tmp = new Map(); d.set = {}; log = []; since = now; const by = { ln: DEV.slice(0, -1), n: DEV.length };
    d.ram = new Map(Object.entries({
      sdcard: { ln: "/data/media/0", n: 13 }, "mnt/": file(0), "dev/block/by-name": by, "dev/block/platform/soc/c0c4000.sdhci/by-name": by, "default.prop": note(Object.entries(PROPS).map((q) => q.join("=") + "\n").join("")),
      "etc/recovery.fstab": note(`# mount point  type  device\n/boot         emmc  ${DEV}boot\n/recovery     emmc  ${DEV}recovery\n/system       ext4  ${DEV}system\n/data         f2fs  ${DEV}userdata\n/cache        ext4  ${DEV}cache\n/external_sd  exfat /dev/block/mmcblk1p1\n`),
      "init.rc": note("on init\n    export PATH /sbin:/system/bin\n    export TMPDIR /tmp\n    symlink /data/media/0 /sdcard\n    mount tmpfs tmpfs /tmp\n\nservice recovery /sbin/recovery\n    # it is drawn by sainaman/js/recovery.js\n"),
    }));
    if (kit) for (const k in PROGRAMS) d.ram.set("sbin/" + k, { ...note(String(PROGRAMS[k])), run: k, mode: 0o755 }); // their source is JavaScript, and cat shows it
    session();
  }

  // ---------- apps ----------
  // Which ones are switched off stands in a file, as on any Android. A factory reset erases that one too.
  const LIMITS = "system/users/0/package-restrictions.xml", limits = () => new Map([...(d.data.get(LIMITS)?.t ?? "").matchAll(/<pkg name="([^"]+)" (\w+)=/g)].map((m) => [m[1], m[2]]));
  const apps = () => ["system", "data"].flatMap((part) => [...d[part].keys()].filter((k) => /^(product\/)?(priv-)?app\/.+\.apk$/.test(k)).map((k) => { const l = k.split("/"); return { part, k, name: APPS[k] ?? "com.android." + (l.length > 2 ? l.at(-2) : l.at(-1).slice(0, -4)).toLowerCase().replace(/\W+/g, "") }; }));
  const runs = (k) => (d.system.has(k) || d.data.has(k)) && !limits().has(APPS[k]), SCREENS = { photos: "com.android.photos", notes: "com.android.notes", chat: "com.chat", about: "com.android.settings" };
  const logs = { n: 0, l: [] }, mark = (tag, s, how = "I") => { logs.n++; logs.l.push([new Date().toTimeString().slice(0, 9), `${how}/${tag}: ${s}\n`]); if (logs.l.length > 500) logs.l.shift(); }, fatal = () => { mark("AndroidRuntime", "FATAL EXCEPTION: main", "E"); mark("AndroidRuntime", "no com.android.systemui", "E"); }; // what logcat shows

  // ---------- moving between screens ----------
  const show = (name, more) => { if (SCREENS[name] && nav[0]?.name === "droid") mark("Activity", `START ${SCREENS[name]}`); nav.push((V = { name, sel: 0, scroll: 0, max: 0, slide: 0, ...more })); near = false; fling = 0; redraw(); };
  const base = (name, more) => { nav = []; asleep = false; show(name, more); };
  const unsaved = () => V.name === "edit" && V.pad.changed && !show("keep");
  const back = (sure) => { if (sure !== true && unsaved()) return; if (nav.length > 1) { nav.pop(); V = nav.at(-1); near = false; fling = 0; redraw(); } };
  const home = () => { if (unsaved()) return; nav.length = 1; V = nav[0]; near = false; fling = 0; redraw(); };
  const recovery = () => { d.on = { system: false, data: true, cache: true, sd: true }; d.ro = false; base("home"); memory(); }, soon = (go) => { later.push(go); redraw(); };

  // ---------- work that takes a moment ----------
  // A job is a generator. It yields how many seconds to wait, prints what it does, and may throw.
  const print = (s, bad) => { for (const l of String(s).split("\n")) { job?.lines.push([l, bad]); log.push(l); } if (log.length > 3000) log.splice(0, 1000); d.tmp.set("recovery.log", { ...note(log.join("\n") + "\n"), at: Date.now() }); redraw(); };
  function start(title, gen, more) { job = { title, gen, wait: 0.25, lines: [], p: 0, goal: 0, from: 0, part: 0, busy: true, ...more }; show("job"); }
  function step(dt) {
    const j = job, end = performance.now() + 7; j.wait -= dt;
    while (j.busy && j.wait <= 0 && performance.now() < end) {
      try { const r = j.gen.next(); if (r.value === IDLE && !r.done) { j.wait = 0; break; } if (!r.done) j.wait += r.value; else { j.busy = false; if (!j.quiet) { j.goal = 1; j.ok = true; j.good?.(); } } }
      catch (e) { j.busy = false; j.ok = false; print(e.message, true); j.evil?.(e); }
    }
    if (j.wait < 0) j.wait = 0; j.p += (j.goal - j.p) * Math.min(1, dt * 7); redraw();
  }
  const towards = (f) => { job.goal = Math.max(job.goal, job.from + job.part * f); };

  // ---------- installing ----------
  // A ROM from outside is packed in ways that can't be undone here, so this makes one with its name and version.
  const brings = (zip) => osOf(new Map([["build.prop", zip?.get("system/build.prop")]]))?.id ?? ([...(zip?.keys() ?? [])].some((k) => /^system\.(new\.dat|img)/.test(k)) ? job.path : null);
  const outside = () => { const meta = job.zip.get("META-INF/com/android/metadata")?.t ?? "", w = job.path.split("/").pop().replace(/\.\w+$/, "").split(/[-_ ]+/); return new Map(Object.entries({ ...CUSTOM, [ANIM]: file(4 * MB), "build.prop": prop(job.path, w[0] + (/^v?\d[\d.]*$/.test(w[1]) ? " " + w[1] : ""), meta.match(/post-build=[^:\n]*:([^/\n]+)\//)?.[1] ?? "?") })); };
  const write = (to, q) => { const r = real(norm(to)); if (r.startsWith("/dev/block/")) flashTo(PLACES[last(r)] ?? last(r), q); else put(norm(to), q); }; // to a file, or straight to a partition
  const F = { // what an updater-script can call
    ui_print: (a) => { print(a.join("")); return "t"; }, stdout: (a) => { log.push(a.join("")); return "t"; }, abort: ([s]) => { throw new Error(s || "Aborted"); },
    concat: (a) => a.join(""), is_substring: ([a, b]) => (b?.includes(a) ? "t" : ""), less_than_int: ([a, b]) => (+a < +b ? "t" : ""), greater_than_int: ([a, b]) => (+a > +b ? "t" : ""),
    getprop: ([k]) => PROPS[k] ?? "", file_getprop: ([p, k]) => props(get(p)?.t)[k] ?? "",
    mount: (a) => { const q = at(norm(a.at(-1) ?? "")); if (!q.top || q.part === "ram") return ""; d.on[q.part] = true; return a.at(-1); }, unmount: ([p]) => { const q = at(norm(p)); if (!q.top || !d.on[q.part]) return ""; d.on[q.part] = false; return p; }, is_mounted: ([p]) => { const q = at(norm(p)); return q.top && isOpen(q.part) ? p : ""; },
    *format(a) { const q = at(norm(a[4] || "/" + last(a[2]))); if (!q.top || q.part === "ram") return ""; yield 0.6; d[q.part].clear(); changed = true; return a[4] || "t"; },
    delete: (a) => String(a.filter((p) => { const q = norm(p); if (!get(q) && !isDir(q)) return false; drop(q); return true; }).length), delete_recursive: (a) => F.delete(a),
    *package_extract_dir([from, to]) { const pre = from.replace(/\/*$/, "/"), l = [...job.zip].filter(([k]) => k.startsWith(pre)), every = Math.ceil(l.length / 12); for (const [i, [k, v]] of l.entries()) { job.note = k; put(norm(to + "/" + k.slice(pre.length)), v); towards((i + 1) / l.length); if (i % every === 0) yield 0.2; } job.note = ""; return "t"; },
    *package_extract_file([name, to]) { const q = job.zip.get(name); if (!q) throw new Error(`package_extract_file: no ${name} in package`); if (to === undefined) return q.t ?? ""; yield 0.5; write(to, q); return "t"; },
    *write_raw_image([a, to]) { yield 0.5; write(to.startsWith("/") ? to : DEV + to, get(norm(a)) ?? file(0)); return "t"; },
    *block_image_update([to, , dat]) { if (!job.zip.has(dat)) return ""; for (let i = 1; i < 9; i++) { yield 0.2; towards(i / 8); } if (/\/system\w*$/.test(to)) { d.system = outside(); changed = true; } return "t"; },
    block_image_verify: () => "", check_first_block: () => "", range_sha1: () => "0", sha1_check: () => "", apply_patch_check: () => "",
    show_progress: ([f]) => { job.from += job.part; job.part = +f; job.goal = Math.max(job.goal, job.from); return f; }, set_progress: ([f]) => { if (!job.part) job.part = 1; towards(+f); return f; },
    *sleep([s]) { yield Math.min(3, +s || 0); return s; },
    *run_program(a) { yield* ready(); const q = get(norm(a[0])), io = quiet(); return String(q?.t !== undefined && !q.run ? yield* sh.script(q.t, a[0], a.slice(1), side(), io) : yield* sh.invoke(a, side(), io)); },
    symlink: ([to, ...l]) => { for (const p of l) put(norm(p), { n: to.length, ln: to }); return "t"; }, set_perm: ([, , m, ...l]) => { for (const p of l) mode(norm(p), m); return "t"; }, set_perm_recursive: ([, , dm, fm, ...l]) => { for (const p of l) mode(norm(p), fm, true); return "t"; },
    set_metadata: ([p, ...l]) => { const k = l.indexOf("mode"); if (k >= 0) mode(norm(p), l[k + 1]); return "t"; }, set_metadata_recursive: ([p, ...l]) => { const k = l.indexOf("fmode"); if (k >= 0) mode(norm(p), l[k + 1], true); return "t"; },
  };
  for (const k of ["tune2fs", "wipe_block_device", "wipe_cache"]) F[k] = () => "t";
  const mode = (p, m, deep) => { const q = at(real(p)), v = parseInt(m, 8) & 0o777; for (const [k, n] of deep ? inside(p) : [[q.sub, get(p)]]) if (n && !k.endsWith("/")) d[q.part].set(k, { ...n, mode: v }); };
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
      if (/^#\s*MAGISK/m.test(src)) yield* magisk(zip, path); else if (/^#!.*sh\b/.test(bin?.t ?? "")) { err = 1; yield* installer(bin.t, path); }
      else if (!/\w\s*\(/.test(src)) throw new Error("Invalid zip file format!\nThere is no installer in it that this phone can run.");
      else { let tree; try { tree = edify(src, (f) => Object.hasOwn(F, f) || Object.hasOwn(LAZY, f) || /\.|^verify_/.test(f)); } catch (e) { err = 6; throw e; } err = 7; yield* ev(tree); }
    } catch (e) { print(e.constructor === Error ? e.message : "The script calls a function in a way that doesn’t work.", true); throw new Error(`Updater process ended with ERROR: ${err}\nError installing zip file '${path}'`); }
    finally { d.on = on; d.ro = ro; }
    yield 0.3; print("Updating partition details...\n...done");
  }
  /** An installer that is a shell script. What it writes to the file with that number ends up on the screen. */
  function* installer(t, path) {
    yield* ready(); const FD = 37, io = quiet(); let said = null; const out = (s) => { print(s); said = null; };
    const hear = (l) => { const [, k, s] = l.match(/^(\S+) ?(.*)$/) ?? []; if (k !== "ui_print" && said !== null) out(said); if (k === "ui_print") { if (s) { if (said !== null) out(said); said = s; } else out(said ?? ""); } else if (k === "progress") F.show_progress(s.split(" ")); else if (k === "set_progress") F.set_progress([s]); else if (k === "wipe_cache") d.cache.clear(); };
    io[FD] = rows1(hear); put("/tmp/updater", { ...note(t), mode: 0o755 });
    const r = yield* sh.script(t, "/tmp/updater", ["3", String(FD), path], side(), io); io[FD].end(); if (said !== null) out(said); drop("/tmp/updater"); if (r) throw new Error(`The installer gave up (status ${r}).`);
  }
  const rows1 = (go) => { let half = ""; return { write(s) { const l = (half + s).split("\n"); half = l.pop(); l.forEach(go); }, end() { if (half) go(half); half = ""; } }; }; // calls go with every line that is written to it
  /** Magisk, and the modules for it. Its own script needs programs for a real processor, so this does what the script would do. What a module brings is run. */
  function* magisk(zip, path) {
    const m = props(zip.get("module.prop")?.t), own = zip.get("customize.sh")?.t; if (!m.id) { print("Magisk installs itself with programs for a real\nprocessor. This does what they would do:\n- Patching the boot image"); yield 1; if (!d.boot) throw new Error("! There is no boot image"); d.boot = { ...d.boot, root: true }; changed = true; return print("- Done"); }
    print(`- ${m.name ?? m.id} ${m.version ?? ""}\n- By ${m.author ?? "somebody"}`); if (!d.boot?.root) throw new Error("! This is a module for Magisk. Install that first"); yield 0.5;
    const dir = `${MODULES}/${m.id}`; if (isDir(dir)) drop(dir); for (const [k, q] of zip) if (!k.startsWith("META-INF/")) put(`${dir}/${k}`, q);
    if (own) {
      yield* ready(); const S = side(), io = quiet(), q = props(d.system.get("build.prop")?.t); io[1] = rows1(print); d.on.system = true;
      for (const [k, v] of Object.entries({ MODPATH: dir, ZIPFILE: path, ARCH: "arm64", ABI: "arm64-v8a", IS64BIT: "true", API: q["ro.build.version.sdk"] ?? "28", BOOTMODE: "false", MAGISK_VER: "27.0", MAGISK_VER_CODE: "27000" })) S.vars.set(k, { v, x: true });
      const r = yield* sh.script(MODULE + own, "customize.sh", [], S, io); io[1].end(); if (r) { drop(dir); throw new Error(`The module gave up (status ${r}).`); } if (get(`${dir}/customize.sh`)) drop(`${dir}/customize.sh`);
    }
    print("- Done");
  }
  const MODULES = "/data/adb/modules", MODULE = `ui_print() { echo "$1"; }; abort() { echo "$1"; exit 1; }; grep_prop() { sed -n "s/^$1=//p" "\${2:-/system/build.prop}" | head -n 1; }
set_perm() { chmod "$4" "$1"; }; set_perm_recursive() { find "$1" -type d -exec chmod "$4" {} +; find "$1" -type f -exec chmod "$5" {} +; }
`; // what the scripts of modules expect to be there
  const modules = () => list(MODULES).filter((k) => k.endsWith("/")).map((k) => { const dir = `${MODULES}/${k}`, m = props(get(dir + "module.prop")?.t); return { dir, name: m.name ?? k.slice(0, -1), version: m.version ?? "", off: !!get(dir + "disable") }; });
  function services() { // what Magisk does with them at every start
    if (!sh || !d.boot?.root) return; for (const m of modules()) { if (m.off) continue; Object.assign(d.set, props(get(m.dir + "system.prop")?.t)); for (const s of ["post-fs-data.sh", "service.sh"]) if (get(m.dir + s)) { const S = side(); sh.assign(S, "s", m.dir + s); const g = sh.typed('sh "$s" &', S, quiet()); while (!g.next().done); } }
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
    if (all > ROOM.sd - used("sd")) throw new Error("Not enough free space on the SD card."); yield* ready();
    for (const p of parts) {
      print(`Backing up ${NAMES[p]}...`);
      for (let i = 0; i < 8; i++) { yield 0.14; job.goal = (done + (weight(p) * (i + 1)) / 8) / all; }
      const snap = p === "boot" ? { ...d.boot } : new Map([...d[p]].filter(([k]) => p !== "data" || !k.startsWith("media/"))); done += weight(p);
      const q = file(weight(p), { snap }); put(`${dir}/${FILES[p]}`, q); put(`${dir}/${FILES[p]}.sha2`, note(`${kit.digest(q)}  ${FILES[p]}\n`));
    }
    print(`[BACKUP COMPLETED IN ${Math.max(1, Math.round(now - t0))} SECONDS]`);
  }
  const keep = (parts) => start("Backing up", backup(parts), { good: () => tell("Backed up. Now you can break things."), evil: () => tell("No backup this time. The log says why.") });
  const backups = () => list(BACKUPS).filter((k) => k.endsWith("/")).map((k) => k.slice(0, -1)).reverse().map((k) => ({ k, dir: `${BACKUPS}/${k}`, has: Object.keys(FILES).filter((p) => get(`${BACKUPS}/${k}/${FILES[p]}`)?.snap) })).filter((b) => b.has.length);
  function* restore(dir, parts) {
    print(`[RESTORE STARTED]\n * Folder: ${dir}`); const t0 = now; yield* ready();
    for (const [i, p] of parts.entries()) {
      const q = get(`${dir}/${FILES[p]}`), s = get(`${dir}/${FILES[p]}.sha2`); if (!q?.snap) throw new Error(`${FILES[p]} isn’t there any more.`);
      yield 0.3; if (!s) print("No digest file. Skipping the check."); else if (s.t?.split(/\s/)[0] !== kit.digest(q)) throw new Error(`Digest failed to match on '${FILES[p]}'.`); else print(`Digest matched for '${FILES[p]}'.`);
      print(`Restoring ${NAMES[p]}...`); for (let k = 0; k < 7; k++) { yield 0.14; job.goal = (i + (k + 1) / 7) / parts.length; }
      changed = true; if (p === "boot") d.boot = { ...q.snap }; else { for (const k of [...d[p].keys()]) if (p !== "data" || !k.startsWith("media/")) d[p].delete(k); for (const [k, v] of q.snap) d[p].set(k, v); }
    }
    print(`[RESTORE COMPLETED IN ${Math.max(1, Math.round(now - t0))} SECONDS]`);
  }

  // ---------- starting up ----------
  function* boot(soft) { // soft: only Android starts again
    const t0 = now; if (soft) tell("That was Android itself. It starts again, and the phone stays on."); else { base("logo"); tell("Starting. What happens next depends on what you did to it."); yield 1.6; }
    if (pressed.up >= 0 || pushed.up > t0) return yield* toRecovery(); if (pressed.down >= 0 || pushed.down > t0) return fastboot(); // like on a real phone, this is when it looks at its buttons
    const os = osOf(d.system), was = owner(), why = !d.boot ? "boot" : !os ? "none" : d.boot.os !== os.id ? "kernel" : CORE.some((k) => !d.system.has(k)) ? "core" : was && was !== os.id ? "data" : "", stop = function* () { if (d.rec) { recovery(); tell(WHY[why]); } else { fastboot(); } };
    if (why === "boot") { yield 1.2; base("fast"); tell(WHY.boot); return; }
    if (why === "none") { base("off", { dark: true }); yield 0.9; return yield* stop(); }
    const look = () => base("anim", { os, t0: now, word: d.system.get(ANIM)?.anim, none: !d.system.has(ANIM) }); look(); yield why ? 2.6 : 3.4;
    if (why) { base("off", { dark: true }); yield 0.7; base("logo"); yield 1.1; look(); yield 2.2; base("off", { dark: true }); yield 0.7; return yield* stop(); }
    d.on = { system: true, data: true, cache: true, sd: true }; d.ro = true;
    if (!d.cache.size) { const n = [...d.system.keys(), ...d.data.keys()].filter((k) => k.endsWith(".apk")).length; for (let i = 1; i <= n; i++) { base("opt", { i, n }); yield 0.3; } d.cache.set("dalvik-cache/boot.art", file(41 * MB)); }
    logs.l = []; mark("Zygote", "Preloading classes"); mark("SystemServer", "Starting services"); if (!runs(UI)) fatal(); mark("ActivityManager", "Boot completed");
    if (!runs(UI)) { base("dead", { os }); tell(d.system.has(UI) ? "Somebody switched the System UI off." : "Somebody deleted the System UI."); }
    else if (!d.data.has(PKG)) { base("hello", { os }); tell("Its first start, like a new phone."); }
    else droid();
    memory(); services();
  }
  function* toRecovery() { if (!d.rec) { fastboot(); return tell("There’s no recovery any more. You erased it. Start over gives you a new phone."); } base("logo"); tell("Back to the recovery."); yield 1.4; recovery(); }
  function fastboot() { base("fast"); tell("Fastboot. Even a phone with nothing on it can do this."); }
  function droid() {
    const os = osOf(d.system), rooted = d.boot.root; base("droid", { os }); byKey = false;
    tell(runs(ADS) ? (rooted ? "It started, and it’s rooted. Open Root to get rid of that ad. Try the volume and power buttons too." : "It started. That ad came with the phone, and only root removes it. Try the volume and power buttons too.") : os.id === "custom" ? "It started. Your own choice of Android, and no ads. Try the volume and power buttons too." : "It started. Try the volume and power buttons too.");
  }
  const quietly = (gen) => { try { job?.gen.return(); } catch { /* it is the one that asks */ } job = { gen, wait: 0, busy: true, quiet: true, lines: [], p: 0, goal: 0 }; };
  function reboot(to) {
    halt(); if (/^recov/.test(to)) quietly(toRecovery()); else if (/^(boot|fast)/.test(to)) quietly((function* () { base("logo"); yield 0.9; fastboot(); })());
    else if (to === "off") { job = null; base("off"); tell("It’s off. Power starts it. Volume up and Power together start the recovery."); }
    else quietly(boot());
  }

  // ---------- the shell ----------
  // The language is in sh.js, and the programs any system has are in tools.js. Both load when somebody gets near the phone.
  const IDLE = -1, ears = new Set(); let kit = null, sh = null, PROGRAMS = {}, T = null, since = 0, bare = -9; // ears: programs that listen to the buttons. T: the terminal
  const load = () => (load.on ??= Promise.all([import("./sh.js?v=2"), import("./tools.js?v=2")]).then(([a, b]) => {
    kit = { ...a, ...b }; PROGRAMS = { ...b.TOOLS, ...PHONE }; sh = a.makeShell({ fs: { get, dir: isDir, names, put, drop, link: linked, real, open }, find: program, now: () => now, crowd, slay });
    for (const k in PROGRAMS) d.ram.set("sbin/" + k, { ...note(String(PROGRAMS[k])), run: k, mode: 0o755 }); session(); redraw();
  }).catch((e) => { console.warn(e); load.bad = true; redraw(); setTimeout(() => { load.on = null; load.bad = false; redraw(); }, 4000); }));
  function* ready() { for (let k = 0; !kit; k++) { load(); if (k > 300) throw new Error("The shell didn’t load.\nCheck your connection, and try again."); yield 0.05; } }
  const crowd = () => { const at = where(); soon(() => { halt(); quietly((function* () { base("off", { dark: true }); tell("A fork bomb. The phone ran out of room for programs, froze, and restarted itself."); yield 3; yield* at === "android" ? boot() : toRecovery(); })()); }); };
  /** The programs that run: first the phone's own, then the shell's. */
  const crew = (x) => [[1, "init"], [212, "ueventd"], ...(inDroid() ? [[388, "zygote64"], [1033, "system_server"], ...(runs(UI) ? [[1408, "com.android.systemui"]] : [])] : [[301, "recovery"]]), ...(x ? [[x.S.pid, "sh"], ...[...sh.procs.values()].map((p) => [p.pid, p.s])] : [])];
  function slay(pid, sig) { // kill, for one of the phone's own
    const s = crew().find(([p]) => p === pid)?.[1]; if (!s || sig === "0") return !!s; if (s === "ueventd") bad(`${pid}: Operation not permitted`);
    if (s === "recovery") soon(() => { halt(); quietly((function* () { base("off", { dark: true }); yield 0.7; recovery(); tell("That was the recovery itself. The phone started it again."); })()); }); else if (s === "com.android.systemui") { bare = now + 1.2; hud.at = -9; mark("Process", `${s} has died`, "W"); redraw(); } else soon(() => { halt(); quietly(boot(true)); });
    return true;
  }
  const inDroid = () => where() === "android", side = (more) => sh.open({ name: "sh", cwd: "/", ...more, vars: new Map(Object.entries({ PATH: "/sbin:/system/bin:/system/xbin", HOME: "/", PWD: "/", TMPDIR: "/tmp", TERM: "xterm-256color", USER: "root", SHELL: "/sbin/sh", HOSTNAME: "localhost", ANDROID_ROOT: "/system", ANDROID_DATA: "/data", EXTERNAL_STORAGE: "/sdcard", COLUMNS: String(COLS), LINES: "25" }).map(([k, v]) => [k, { v, x: true }])) });
  const quiet = () => { const say = { write(s) { if (typeof s === "string") log.push(...s.replace(/\n$/, "").split("\n")); } }; return [{ write() {}, *read() { return null; } }, say, say]; }; // for programs that nobody sees
  /** Which program a command is. */
  function program(name, S) {
    const p = name.includes("/") ? norm(name, S.cwd) : (sh.value(S, "PATH") ?? "").split(":").map((k) => norm(name, norm(k || ".", S.cwd))).find((k) => get(k) && !isDir(k)), q = p && get(p); if (!q) return p && isDir(p) ? bad("Is a directory", 126) : null;
    if (!((q.mode ?? 0o644) & 0o111)) bad("can’t execute: Permission denied", 126); let k = q.run ?? (q.t === undefined ? last(p).replace(/^lib|\.so$|[-_]?(arm\w*|aarch64|64|32)$/g, "") : ""); // a program for a real processor, but one that is here as well
    if (/^(busybox|toybox)$/.test(k) && Object.hasOwn(PROGRAMS, last(name))) k = last(name); return Object.hasOwn(PROGRAMS, k) ? [PROGRAMS[k], k] : q;
  }
  const tty = { tty: true, raw: false, buf: "", l: [], end: 0, said: 0, heard: "", get full() { return tty.said > 9000; }, set quiet(v) { T.scr.quiet = v; }, write(s) { const t = typeof s === "string" ? s : `(${bytes(s.n)} that isn’t text)\n`; tty.said += t.length; tty.heard = (tty.heard + t).slice(-900); T.scr.write(t); redraw(); }, *read() { for (;;) { if (tty.l.length) return tty.l.shift(); if (tty.end) { tty.end--; return null; } yield IDLE; } } };
  const prompt = () => { T.scr.quiet = tty.raw = false; if (tty.heard) out.hear(tty.heard.replace(/\x1b\[[\d;?]*[@-~]/g, "")); tty.heard = ""; T.scr.write(sh.news() + sh.prompt(T.S)); };
  function session() { // a new shell, in a new terminal
    halt(); T = { scr: makeTerm(), S: null, fg: null, more: "" }; tty.l = []; tty.buf = ""; tty.end = 0; if (!kit) return; T.S = side({ tty: true }); if (inDroid()) sh.assign(T.S, "PS1", "tulip:$PWD # "); T.scr.write("A shell on the phone. Try help.\n"); prompt();
  }
  function halt() { if (T?.fg) { T.fg.gen.return(); T.fg = null; } if (sh) { for (const k of [...sh.procs.keys()]) sh.kill(k); sh.news(); } ears.clear(); }
  /** Lets the programs go on, for a few milliseconds. */
  function work() {
    if (!T?.S) return; const end = performance.now() + 7, over = () => performance.now() > end; tty.said = 0; sh.step(over);
    for (let r; T.fg && T.fg.at <= now && !over(); ) {
      try { r = T.fg.gen.next(); } catch (e) { console.warn(e); T.scr.write("sh: that didn’t work\n"); r = { done: true }; }
      if (!r.done) { if (r.value === IDLE) break; if (r.value > 0) T.fg.at = now + r.value; continue; } T.fg = null; redraw(); if (r.value) return leave(); prompt();
      while (tty.l.length && !T.fg && !over()) { const l = tty.l.shift(); T.scr.type(l.replace(/\n$/, "")); if (l.endsWith("\n")) enter(true); } // what was typed while something else was running
    }
  }
  function leave() { session(); if (V.name === "terminal") back(); }
  function enter(later) { // the line in the terminal is finished
    const { scr } = T, l = scr.take(); if (T.fg) { tty.l.push(l + "\n"); return work(); } const all = T.more + l; let more = /(^|[^\\])(\\\\)*\\$/.test(all); if (!more) try { kit.check(all); } catch (e) { more = e instanceof kit.Unfinished; }
    T.more = more ? all + "\n" : ""; if (more) return scr.write("> "); scr.remember(all.trim()); if (!all.trim()) return prompt(); T.fg = { gen: sh.typed(all, T.S, [tty, tty, tty]), at: 0 }; if (!later) work();
  }
  function interrupt() { // ctrl+C. A program can have a trap for it, but a second one right after ends it in any case
    const run = T.fg; T.scr.take("^C\n"); T.more = ""; tty.l = []; tty.buf = ""; if (!run) { T.S.status = 130; return prompt(); }
    const sure = now - (run.hit ?? -9) < 0.7; let r = { done: true }; run.hit = now; try { if (sure) run.gen.return(); else r = run.gen.throw(sh.signal("INT")); } catch (e) { console.warn(e); }
    if (!r.done) { run.at = r.value > 0 ? now + r.value : 0; return redraw(); } T.fg = null; ears.clear(); if (sure) T.S.status = 130; if (r.value) return leave(); prompt(); redraw();
  }
  function complete() { // Tab: finishes a command, a path, or a variable
    const { scr } = T, t = scr.text.slice(0, scr.cur), typed = t.match(/(?:\\.|[^\s;&|()<>"'`=\\])*$/)[0], word = typed.replace(/\\(.)/g, "$1"), first = /(^|[;&|({`]|\b(do|then|else|if|while|until|exec|command|xargs|busybox))\s*$/.test(t.slice(0, t.length - typed.length)), dir = word.replace(/[^/]*$/, ""), base = word.slice(dir.length);
    let l; if (word[0] === "$") l = [...T.S.vars.keys()].map((k) => "$" + k); else if (first && !dir) l = [...sh.builtins, ...T.S.fns.keys(), ...T.S.alias.keys(), ...(sh.value(T.S, "PATH") ?? "").split(":").flatMap((k) => names(norm(k, T.S.cwd)) ?? [])]; else l = (names(norm(dir || ".", T.S.cwd)) ?? []).filter((k) => k[0] !== "." || base[0] === ".");
    l = [...new Set(l)].filter((k) => k.toLowerCase().startsWith((word[0] === "$" ? word : base).toLowerCase())).sort(); if (!l.length) return; let same = l[0]; for (const k of l) while (!k.toLowerCase().startsWith(same.toLowerCase())) same = same.slice(0, -1);
    const whole = (word[0] === "$" ? "" : dir) + same, one = l.length === 1, fit = whole.replace(/[\s"'\\&|;<>()*?[\]#`]/g, "\\$&"); if (one || whole.length > word.length) { const folder = one && !first && word[0] !== "$" && isDir(norm(whole, T.S.cwd)); scr.move(scr.cur); for (let k = 0; k < typed.length; k++) scr.key("Backspace"); return scr.type(fit + (one ? (folder ? "/" : " ") : "")); }
    const w = Math.max(...l.map((k) => k.length)) + 2, n = Math.max(1, Math.floor((COLS + 2) / w)), some = l.slice(0, n * 12), was = scr.text, c = scr.cur; scr.move(was.length); scr.take(); for (let k = 0; k < some.length; k += n) scr.write(some.slice(k, k + n).map((s) => s.padEnd(w)).join("").trimEnd() + "\n"); if (l.length > some.length) scr.write(`and ${l.length - some.length} more\n`); prompt(); scr.set(was); scr.move(c);
  }
  const RAW = { Enter: "\n", Tab: "\t", Backspace: "\x7f", ArrowUp: "\x1b[A", ArrowDown: "\x1b[B", ArrowRight: "\x1b[C", ArrowLeft: "\x1b[D" };
  function talk(k, ctrl) { // a key for the terminal
    const { scr } = T, one = [...k].length === 1; if (!T.S) return one || k === "Enter"; if (/^Page/.test(k)) { V.scroll = clamp(V.scroll + (k === "PageUp" ? 300 : -300), 0, V.max); return true; } V.scroll = 0;
    if (ctrl) { if (k === "c") interrupt(); else if (k === "d") { if (scr.text) scr.key("Delete"); else if (T.fg) { tty.end++; work(); } else { scr.take("exit\n"); leave(); } } else if (k === "l") { const t = scr.text, c = scr.cur; scr.set(""); scr.write("\x1b[H\x1b[2J"); if (!T.fg) prompt(); scr.set(t); scr.move(c); } else return scr.key(k, true); return true; }
    if (T.fg && tty.raw) { const s = one ? k : RAW[k]; if (!s) return false; if (one && !scr.quiet) tty.write(k); tty.l.push(s); work(); return true; }
    if (k === "Enter") enter(); else if (k === "Tab") { if (T.fg) scr.type("\t"); else if (!scr.text) return false; else complete(); } else if (one) scr.type(k); else return scr.key(k); return true;
  }
  const typing = () => !asleep && /^(terminal|format|ask|edit)$/.test(V.name);
  /** A key on the visitor's keyboard, or on the one on the screen. Returns whether the phone took it. */
  function type(k, ctrl) {
    if (!typing()) return false; const one = [...k].length === 1; redraw(); if (V.name === "terminal") return talk(k, ctrl);
    if (V.name === "edit") { if (ctrl && k === "s") save(); else if (ctrl && (k === "x" || k === "q")) back(); else { if (one && !ctrl) V.pad.type(k); else if (!V.pad.key(k, ctrl, (V.fit ?? 20) - 1)) return false; follow(); } return true; }
    V.text ??= ""; if (ctrl) return false; if (k === "Enter") { if (V.name === "ask") V.go(V.text.trim()); else if (V.text.trim().toLowerCase() === "yes") erase(["data", "media", "cache"], "Formatted. Apps, settings, and photos are gone. That’s what the yes was for."); else tell("It wants the word yes."); }
    else if (k === "Backspace") V.text = V.text.slice(0, -1); else if (one) V.text += k; else return false; return true;
  }
  function paste(s) { if (!typing()) return false; s = s.replace(/\r\n?/g, "\n"); if (V.name === "edit") { V.pad.type(s); follow(); } else if (V.name === "terminal") { V.scroll = 0; s.split("\n").forEach((l, i) => { if (i) enter(); if (l) T.scr.type(l); }); } else V.text = (V.text ?? "") + s.replace(/\n/g, ""); redraw(); return true; }
  const attempt = (f, says) => { try { f(); redraw(); return true; } catch (e) { tell(says && /Read-only/.test(e.message) ? says : e.message); return false; } };
  // The editor. In the terminal it is nano or vi, and the shell waits until it is closed.
  const edit = (path) => show("edit", { path, pad: makePad(get(path)?.t ?? "") }), save = () => { if (!attempt(() => put(V.path, { ...get(V.path), ...note(V.pad.text()), at: undefined }), "System is read-only. You can change that under Mount.")) return false; V.pad.changed = false; tell(`Saved ${last(V.path)}.`); return true; };
  const follow = () => { const p = V.pad; p.top = Math.round(V.scroll / V.gap); p.show(V.fit); V.scroll = p.top * V.gap; V.max = Math.max(V.max, V.scroll); }; // so that its cursor can be seen

  const wrap = (s, w = COLS) => s.split(" ").reduce((l, k) => { if (l.at(-1) && (l.at(-1) + " " + k).length > w) l.push(k); else l[l.length - 1] += (l.at(-1) && " ") + k; return l; }, [""]).join("\n"), wait = function* (v) { while (nav.includes(v)) yield IDLE; }, human = (n) => (n >= 9.95 * GB ? Math.round(n / GB) + "G" : n >= GB ? (n / GB).toFixed(1) + "G" : Math.round(n / MB) + "M");
  const allProps = () => ({ ...PROPS, ...(inDroid() ? { ...props(d.system.get("build.prop")?.t), "ro.bootmode": "normal" } : {}), "sys.boot_completed": inDroid() ? "1" : "", ...d.set }), device = (s) => { const p = real(norm(s)); return p.startsWith(DEV) ? PLACES[last(p)] ?? last(p) : null; };
  const HELP = { "Files": "ls cd cat cp mv rm mkdir touch ln chmod find tree du df stat file tar gzip zip unzip vi less", "Text": "grep sed awk sort uniq cut tr head tail wc tee xargs diff comm column printf bc base64 sha256sum", "This phone": "mount dd getprop setprop reboot twrp magiskboot getevent input screencap dmesg ps kill free uname neofetch", "While Android runs": "pm am settings logcat dumpsys wm", "The language": "if for while until case select function { } ( ) [[ ]] (( )) $( ) $(( )) ${ } | && || & < > >> <<" };
  const PHONE = {
    // what only a phone has. The rest is in tools.js
    help: () => Object.entries(HELP).map(([k, s]) => `\x1b[1;33m${k}\x1b[m\n${wrap(s)}\n`).join("") + wrap("Busybox lists all of them. Tab finishes names, ctrl and C stops a program, and the arrows bring old lines back. Try: for i in 1 2 3; do echo $i; done") + "\n",
    *sh(a, x) {
      const set = {}; while (/^-[eux]+$/.test(a[0] ?? "")) for (const c of a.shift().slice(1)) set[c] = true; if (a[0] === "--version") return wrap("This shell is written in JavaScript, for this page. It speaks the language of sh, and most of what mksh and bash add to it.") + "\n";
      if (a[0] === "-c") return yield* x.script(a[1] ?? bad("-c needs a command"), a[2] ?? "sh", a.slice(3), { set }); if (a[0]) { const q = get(x.path(a[0])) ?? bad(`${a[0]}: ${isDir(x.path(a[0])) ? "Is a directory" : "No such file or directory"}`, 127); return yield* x.script(q.t ?? bad(`${a[0]}: not a script`, 126), a[0], a.slice(1), { set }); }
      return x.in.tty ? "You’re in one already.\n" : yield* x.script(yield* kit.rest(x.in), "sh", [], { set });
    },
    *su(a, x) { const k = a.indexOf("-c"); return k >= 0 ? yield* x.script(a.slice(k + 1).join(" "), "sh", []) : inDroid() ? "You’re root already. This app has it.\n" : "You’re root already. This is a recovery.\n"; },
    *busybox([k, ...a], x) {
      const all = Object.keys(PROGRAMS).sort(); if (!k || k === "--help") return `One program that is ${all.length} programs:\n\n${wrap(all.join(" "))}\n`; if (k === "--list") return all.join("\n") + "\n"; if (k === "--install") { const to = a.filter((s) => s[0] !== "-")[0] ?? "/sbin"; for (const n of all) if (!get(norm(n, x.path(to)))) put(norm(n, x.path(to)), { n: 13, ln: "/sbin/busybox" }); return 0; }
      if (x.builtin(k) || !Object.hasOwn(PROGRAMS, k)) return x.builtin(k) ? yield* x.run([k, ...a]) : bad(`${k}: applet not found`, 127); const r = PROGRAMS[k](a, { ...x, name: k }); return r?.next ? yield* r : r;
    },
    mount(a, x) {
      const [o, l] = kit.opts(a, "o:t:rwa"), opt = o.o ?? (o.r ? "ro" : ""); if (o.a) { for (const k in TOP) if (k !== "tmp") d.on[k] = true; return redraw(); } if (!l.length) return mounts().replace(/^(\S+) (\S+) (\S+) (\S+) 0 0$/gm, "$1 on $2 type $3 ($4)");
      const p = real(x.path(l.at(-1))), q = at(p), part = device(p) ?? (q.top && q.part !== "ram" ? q.part : p === "/" ? "ram" : bad(`${l.at(-1)}: Not in /etc/recovery.fstab`)); if (part === "ram") return; if (!TOP[part]) bad(`${l.at(-1)}: Not in /etc/recovery.fstab`); if (part !== "tmp") d.on[part] = true; if (part === "system" && /\br[ow]\b/.test(opt)) d.ro = /\bro\b/.test(opt); redraw();
    },
    umount(a, x) { const [o, l] = kit.opts(a, "lfar"); for (const s of o.a ? ["/system", "/cache", "/external_sd"] : l.length ? l : bad("Needs a folder")) { const p = x.path(s), q = at(real(p)), part = device(p) ?? (q.top ? q.part : ""); if (!d.on[part]) { if (o.a) continue; bad(`${s}: Not mounted`); } if (inDroid() || part === "tmp") bad(`${s}: Device or resource busy`); d.on[part] = false; } redraw(); },
    df(a, x) { const [o, l] = kit.opts(a, "hkPmat:"), wide = !x.io[1].tty && !o.h, want = l.map((s) => at(real(x.path(s))).part), row = (k, m) => { const n = ROOM[k], u = used(k), v = (s) => (wide ? String(Math.round(s / 1024)) : human(s)); return [k === "tmp" || k === "ram" ? "tmpfs" : DEV + k, v(n), v(u), v(n - u), Math.ceil((u / n) * 100) + "%", m]; }; const r = Object.entries({ ...TOP, ram: "/" }).filter(([k]) => isOpen(k) && (want.length ? want.includes(k) : k !== "ram")).map(([k, m]) => row(k, m)); return (wide ? ["Filesystem 1K-blocks Used Available Use% Mounted on", ...r.map((q) => q.join(" "))] : [`${"Mounted on".padEnd(13)}Size  Used  Free  Use%`, ...r.map((q) => q[5].padEnd(12) + q.slice(1, 4).map((s) => s.padStart(5)).join(" ") + q[4].padStart(6))]).join("\n") + "\n"; },
    *dd(a, x) {
      const o = Object.fromEntries(a.map((s) => s.split(/=(.*)/s))), unit = (s) => { const m = String(s).match(/^(\d+)([ckMGw]?)B?$/) ?? bad(`${s}: bad number`); return m[1] * { "": 1, c: 1, w: 2, k: 1024, M: MB, G: GB }[m[2]]; }, bs = unit(o.bs ?? "512"), most = o.count === undefined ? Infinity : bs * unit(o.count), f = o.if ? x.open(o.if) : x.in, to = o.of && device(x.path(o.of)), room = to ? { boot: 64 * MB, recovery: 64 * MB }[to] ?? ROOM[to] ?? 4 * MB : o.of ? spare(x.path(o.of)) : Infinity;
      if (o.of) { const t = x.path(o.of); if (!to && isDir(t)) bad(`${o.of}: Is a directory`); if (!to) put(t, note("")); } let q = file(0), full = false; while (q.n < most) { const s = yield* kit.piece(f); if (s === null) break; const n = s.n ?? s.length, left = Math.min(most, room) - q.n; q = kit.longer(q, n <= left ? s : typeof s === "string" ? s.slice(0, left) : s.zero ? { n: left, zero: true } : { n: left }); if (q.n >= room) { full = true; break; } }
      yield Math.min(4, q.n / 9e7); const n = Math.floor(q.n / bs); if (o.of) x.create(o.of).write(q.t ?? q); else yield* x.say(q.t ?? q); x.io[2].write(`${full ? `dd: ${o.of}: No space left on device\n` : ""}${n}+${q.n % bs ? 1 : 0} records in\n${n}+${q.n % bs ? 1 : 0} records out\n${q.n} bytes (${bytes(q.n)}) copied\n`); return full ? 1 : 0;
    },
    getprop: ([k, or = ""]) => { const l = allProps(); return k ? (l[k] || or) + "\n" : Object.entries(l).filter(([, v]) => v).sort(([a], [b]) => (a < b ? -1 : 1)).map(([a, b]) => `[${a}]: [${b}]\n`).join(""); }, setprop: ([k = bad("Needs a name"), v = ""]) => { if (/^ro\./.test(k) && allProps()[k] !== undefined) bad(`${k}: it’s read-only (ro.)`); d.set[k] = v; if (k === "sys.powerctl") soon(() => reboot(v.split(",")[1] ?? (/shutdown/.test(v) ? "off" : "system"))); }, resetprop: ([k, v]) => { if (v === undefined) return PHONE.getprop([k]); d.set[k] = v; },
    id([o]) { const at = `u:r:${inDroid() ? "magisk" : "recovery"}:s0`; return ({ "-u": "0", "-g": "0", "-un": "root", "-gn": "root", "-Z": at }[o] ?? `uid=0(root) gid=0(root) groups=0(root) context=${at}`) + "\n"; },
    uname(a) { const o = kit.opts(a, "asnrvmo")[0], all = o.a, l = [[o.s, "Linux"], [o.n, "localhost"], [o.r, kernel()], [o.v, "#1 SMP PREEMPT"], [o.m, "aarch64"], [o.o, "Android"]].filter(([k]) => k || all).map(([, s]) => s); return (l.join(" ") || "Linux") + "\n"; },
    *reboot(a) { const to = a.includes("-p") ? "off" : a.filter((s) => s[0] !== "-")[0] ?? "system"; soon(() => reboot(to)); for (;;) yield IDLE; }, *poweroff() { yield* PHONE.reboot(["-p"]); }, *halt() { yield* PHONE.reboot(["-p"]); },
    *twrp([w, q = ""], x) {
      const done = function* () { const j = job; while (j.busy) yield IDLE; return j.ok ? 0 : 1; }; if (inDroid()) bad("That only works in the recovery"); if (w === "install") { const p = x.path(q); if (!(get(p) ?? bad(`${q}: No such file or directory`)).zip) bad(`${q}: Not a zip`); install(p); return yield* done(); }
      if (w === "wipe" && (q === "factoryreset" || ROOM[q])) { erase(q === "factoryreset" ? ["data", "cache"] : [q]); return yield* done(); } if (w === "backup") { keep(Object.keys(FILES).filter(weight)); return yield* done(); } if (w === "restore") { const b = backups().find((k) => k.k === q) ?? bad(`${q}: No such backup. ls ${BACKUPS} lists them`); start("Restoring", restore(b.dir, b.has)); return yield* done(); }
      if (w === "reboot") yield* PHONE.reboot(q ? [q === "poweroff" ? "-p" : q] : []); if (w === "set" || w === "get" || w === "decrypt" || w === "remountrw") return 0; return "twrp install FILE\ntwrp wipe PARTITION, or factoryreset\ntwrp backup\ntwrp restore NAME\ntwrp reboot [recovery|bootloader|poweroff]\n";
    },
    patchboot([w, s = ""], x) { const q = get(x.path(s)) ?? bad(`${s}: No such file or directory`); if (!q.os || q.t !== undefined) bad(`${s}: Not a boot image`); if (w === "--test") return q.root ? 0 : 1; if (w !== "--root" && w !== "--unroot") bad("--test, --root or --unroot, and a boot image"); put(x.path(s), { ...q, root: w === "--root" }); return "Patched\n"; },
    magiskboot([w, ...l], x) { // takes boot images apart, and puts them together again
      const P = x.path, a = l.filter((s) => !/^-/.test(s)), flag = l.filter((s) => /^-/.test(s)).join(""), need = (s = "") => get(P(s)) ?? bad(`${s}: No such file or directory`), img = (s) => { const q = need(s); return q.t === undefined && q.n > 1000 && !q.zero ? q : bad(`${s}: Not a boot image`); };
      switch (w) {
        case "unpack": { const q = img(a[0]); put(P("kernel"), file(Math.round(q.n * 0.6), { kernel: q.kernel ?? "unknown" })); put(P("ramdisk.cpio"), file(Math.round(q.n * 0.3), { rd: { os: q.os, root: !!q.root } })); if (flag.includes("h")) put(P("header"), note("name=tulip\ncmdline=androidboot.hardware=qcom\nos_version=9.0.0\n")); x.io[2].write(`KERNEL_SZ       [${Math.round(q.n * 0.6)}]\nRAMDISK_SZ      [${Math.round(q.n * 0.3)}]\nKERNEL_FMT      [gzip]\nRAMDISK_FMT     [gzip]\n`); return q.root ? 0 : 0; }
        case "repack": { const q = img(a[0]), k = get(P("kernel")), r = get(P("ramdisk.cpio"))?.rd; put(P(a[1] ?? "new-boot.img"), file(q.n + (k?.n ?? 0) - Math.round(q.n * 0.6), { os: r?.os ?? q.os, root: r?.root ?? !!q.root, kernel: k ? k.kernel ?? "custom" : q.kernel })); return 0; }
        case "cpio": { const q = need(a[0]), r = { ...q.rd }; for (const c of a.slice(1)) { const [k, ...o] = c.trim().split(/\s+/); if (k === "test") return r.root ? 1 : 0; if (k === "exists") return /^(\.backup|overlay\.d|\.magisk)/.test(o[0]) ? (r.root ? 0 : 1) : 0; if (k === "add" && /^(init|\/init)$/.test(o[1])) r.root = true; if (k === "restore") r.root = false; if (k === "extract" && o[1]) put(P(o[1]), note("")); } put(P(a[0]), { ...q, rd: r }); return 0; }
        case "split": { const q = need(a[0]); put(P("kernel"), { ...q, at: undefined }); return 0; } case "decompress": case "compress": if (a[1] && a[1] !== a[0]) put(P(a[1]), { ...need(a[0]), at: undefined }); else need(a[0]); return 0; case "sha1": return kit.digest(need(a[0])).slice(0, 40) + "\n"; case "hexpatch": need(a[0]); return 1; case "dtb": need(a[0]); return 1;
        case "cleanup": for (const k of ["kernel", "kernel_dtb", "ramdisk.cpio", "header", "dtb", "extra"]) if (get(P(k))) drop(P(k)); return 0;
      } return "magiskboot unpack|repack|cpio|split|decompress|sha1|cleanup FILE\n";
    },
    *getevent(a, x) { const [o] = kit.opts(a, "lqtipnSs:c:vd"), l = []; let n = 0; const hear = (k, on) => l.push([k, on]); ears.add(hear); try { for (;;) { while (!l.length) yield IDLE; const [k, on] = l.shift(), t = o.t ? `[${String(Math.floor(now)).padStart(8)}.${String(Math.floor((now % 1) * 1e6)).padStart(6, "0")}] ` : ""; for (const s of [o.l ? `EV_KEY       ${{ up: "KEY_VOLUMEUP", down: "KEY_VOLUMEDOWN", power: "KEY_POWER" }[k].padEnd(20)} ${on ? "DOWN" : "UP"}` : `0001 ${{ up: "0073", down: "0072", power: "0074" }[k]} 0000000${+on}`, o.l ? "EV_SYN       SYN_REPORT           00000000" : "0000 0000 00000000"]) { yield* x.say(`${t}/dev/input/event0: ${s}\n`); if (o.c && ++n >= +o.c) return 0; } } } finally { ears.delete(hear); } },
    *keycheck() { let got = null; const hear = (k, on) => { if (on) got ??= k; }; ears.add(hear); try { while (!got) yield IDLE; return { up: 42, down: 41, power: 0 }[got]; } finally { ears.delete(hear); } }, // installers ask which volume button was pressed
    input([w, ...a]) { const KEY = { 24: "up", 25: "down", 26: "power", 3: "home", 4: "back", 66: "Enter", VOLUME_UP: "up", VOLUME_DOWN: "down", POWER: "power", HOME: "home", BACK: "back", ENTER: "Enter" }, n = a.map((s) => +s / 3); if (w === "text") for (const k of a.join(" ").replace(/%s/g, " ")) soon(() => type(k)); else if (w === "tap") soon(() => { down(n[0], n[1]); up(n[0], n[1]); }); else if (w === "swipe") soon(() => { down(n[0], n[1]); move((n[0] + n[2]) / 2, (n[1] + n[3]) / 2); move(n[2], n[3]); up(n[2], n[3]); }); else if (w === "keyevent") for (const s of a) { const k = KEY[s.replace("KEYCODE_", "")] ?? bad(`${s}: unknown key`); soon(() => { if (k === "home") home(); else if (k === "back") back(); else if (k === "Enter") type(k); else { press(k); release(k); } }); } else return "input keyevent POWER, tap X Y, swipe X Y X Y, or text WORDS\n"; },
    screencap(a, x) { const p = a.filter((s) => s !== "-p")[0], q = capture(); if (!p) return void x.out(q); put(x.path(p), q); },
    ps: (a, x) => `USER       PID NAME\n${crew(x).map(([p, s]) => `root     ${String(p).padStart(5)} ${s}\n`).join("")}`, *top(a, x) { return PHONE.ps(a, x); }, pidof(a, x) { const l = crew(x).filter(([, s]) => a.includes(s.split(" ")[0])).map(([p]) => p); return l.length ? l.join(" ") + "\n" : 1; },
    pgrep(a, x) { const [o, [s = bad("Needs a name")]] = kit.opts(a, "flxo"), re = kit.regex(s, true), l = crew(x).filter(([p, n]) => p !== x.S.pid && re.test(o.f ? n : n.split(" ")[0])); return l.length ? l.map(([p, n]) => (o.l ? `${p} ${n}` : p) + "\n").join("") : 1; },
    *killall(a, x) { const some = x.name === "pkill", l = a.filter((s) => s !== "-f" && s !== "-q"), sig = /^-\w/.test(l[0] ?? "") ? l.shift() : "-TERM"; if (!l.length) bad("Needs a name"); let r = 0; for (const s of l) { const q = crew(x).filter(([p, n]) => p !== x.S.pid && (some ? kit.regex(s, true).test(n) : n.split(" ")[0] === s)); if (!q.length) { if (!some) x.err(`${s}: no process killed`); r = 1; } for (const [p] of q) yield* x.run(["kill", sig, String(p)]); } return r; },
    free: (a) => { const k = a.includes("-h") ? human : a.includes("-m") ? (n) => String(Math.round(n / MB)) : (n) => String(Math.round(n / 1024)), all = 3849804 * 1024, u = 640 * MB + used("ram") + used("tmp"), r = (s, l) => s.padEnd(6) + l.map((n) => n.padStart(11)).join("") + "\n"; return r("", ["total", "used", "free"]) + r("Mem:", [k(all), k(u), k(all - u)]) + r("Swap:", ["0", "0", "0"]); }, uptime: () => { const m = Math.floor((now - since) / 60); return ` ${clock()} up ${m} min${m === 1 ? "" : "s"}, load average: 0.42, 0.23, 0.08\n`; },
    dmesg: () => [[0, "Booting Linux on physical CPU 0x0"], [0, ghosts.get("/proc/version").t().trim()], [0, "Machine: Qualcomm Technologies, Inc. SDM 636 tulip"], [0.21, "Brought up 8 CPUs"], [0.94, "mmc0: new HS400 MMC card at address 0001"], [1.12, "mdss_dsi: panel found: tulip"], [1.31, "input: gpio-keys as /devices/input/event0"], [1.58, "healthd: battery l=87 v=4102 t=29.4 h=2 st=3"], [1.83, inDroid() ? "init: starting service 'zygote'..." : "init: starting service 'recovery'..."]].map(([t, s]) => `[${t.toFixed(6).padStart(12)}] ${s}\n`).join(""),
    blkid: () => `${DEV}system: TYPE="ext4"\n${DEV}userdata: TYPE="f2fs"\n${DEV}cache: TYPE="ext4"\n/dev/block/mmcblk1p1: TYPE="exfat"\n`, blockdev: ([w, s = ""], x) => { const k = device(x.path(s)) ?? bad(`${s}: Not a block device`); return w === "--getsize64" ? ({ boot: 64 * MB, recovery: 64 * MB }[k] ?? ROOM[k] ?? 4 * MB) + "\n" : 0; }, getenforce: () => (inDroid() ? "Enforcing\n" : "Permissive\n"),
    *mke2fs(a, x) { const s = a.filter((k) => k[0] === "/")[0] ?? bad("Needs a partition"), p = x.path(s), k = device(p) ?? (at(p).top ? at(p).part : null); if (!(d[k] instanceof Map) || k === "ram") bad(`${s}: Not a partition with files`); if (d.on[k]) bad(`${s} is mounted. Unmount it first`); yield 0.8; d[k].clear(); changed = true; return "Writing superblocks and filesystem accounting information: done\n"; },
    history: (a, x) => { if (a[0] === "-c") { T.scr.past.length = T.scr.at = 0; return; } return T.scr.past.map((s, i) => `${String(i + 1).padStart(4)}  ${s}\n`).join(""); },
    *nano([s], x) { if (!x.in.tty) bad("Needs the terminal"); const p = x.path(s ?? bad("Needs the name of a file")), q = get(p); if (isDir(p)) bad(`${s}: Is a directory`); if (q && q.t === undefined) bad(`${s}: That isn’t text`); edit(p); yield* wait(V); return 0; },
    *less(a, x) { const t = a.filter((s) => s[0] !== "-").map((s) => { const q = get(x.path(s)) ?? bad(`${s}: No such file or directory`); return q.t ?? `(${bytes(q.n)} that isn’t text)\n`; }).join("") || (x.in.tty ? bad("Needs a file") : yield* kit.rest(x.in)); if (!x.io[1].tty) return t; show("read", { t, title: last(a.at(-1) ?? "less") }); yield* wait(V); return 0; },
    neofetch() {
      const os = osOf(d.system), art = ["   _   _   ", "  / \\_/ \\  ", " | /   \\ | ", "  \\\\   //  ", "   \\\\_//   ", "     |     ", "  __ | __  ", "  \\_\\|/_/  "], l = [["root@tulip", ""], ["OS", inDroid() ? `${os?.name}, Android ${os?.ver}` : "My recovery"], ["Host", d.system.has("build.prop") ? props(d.system.get("build.prop").t)["ro.product.model"] ?? "tulip" : "tulip"], ["Kernel", kernel()], ["Uptime", `${Math.floor((now - since) / 60)} mins`], ["Shell", "sh, in JavaScript"], ["CPU", "Snapdragon 636 (8)"], ["Memory", `${human(640 * MB)} / 3.7G`]];
      return art.map((s, i) => `\x1b[1;33m${s}\x1b[m ${l[i][1] ? `\x1b[1;33m${l[i][0]}\x1b[m: ${l[i][1]}` : `\x1b[1m${l[i][0]}\x1b[m`}`.trimEnd()).join("\n") + "\n" + " ".repeat(12) + [1, 2, 3, 4, 5, 6].map((k) => `\x1b[3${k}m██`).join("") + "\x1b[m\n";
    },
  };
  // Android's own. They talk to its services, so they need it running.
  const HOW = { inst: "uninstalled for you", enabled: "disabled-user" }, needs = (f) => (a, x) => (inDroid() ? f(a, x) : bad("Only works while Android is running"));
  for (const [k, f] of Object.entries({
    pm(a) {
      const flags = [], l = []; let mine = false; while (a.length) { const s = a.shift(); if (s === "--user") { mine = true; a.shift(); } else (s[0] === "-" ? flags : l).push(s); }
      const [w, s = ""] = l, how = flags.join(""), off = limits(), q = apps().find((k) => k.name === s), name = q?.name;
      const turn = (v, says) => { if (v) off.set(name, v); else off.delete(name); put("/data/" + LIMITS, note(`<package-restrictions>\n${[...off].map(([k, v]) => `  <pkg name="${k}" ${v}="${v === "inst" ? "false" : 3}" />\n`).join("")}</package-restrictions>\n`)); mark("PackageManager", `${name}: ${HOW[v] ?? "enabled"}`); redraw(); return says; };
      if (w === "list" && /^packages?$/.test(s)) return apps().filter((k) => k.name.includes(l[2] ?? "") && off.get(k.name) !== "inst" && (!how.includes("d") || off.has(k.name)) && (!how.includes("e") || !off.has(k.name)) && (!how.includes("s") || k.part === "system") && (!how.includes("3") || k.part === "data")).map((k) => `package:${how.includes("f") ? `/${k.part}/${k.k}=` : ""}${k.name}\n`).sort().join("");
      if (!/^(path|enable|disable|disable-user|clear|uninstall|install-existing)$/.test(w)) return "pm list packages [-d] [-e] [-f] [-s] [-3] [NAME]\npm path NAME\npm disable-user NAME\npm enable NAME\npm clear NAME\npm uninstall [--user 0] NAME\npm install-existing NAME\n"; if (!q) { if (w === "path") return 1; bad(`${s || "?"}: no app has that name. pm list packages shows them`); }
      if (w === "path") return `package:/${q.part}/${q.k}\n`; if (w === "enable" || w === "install-existing") return turn("", w === "enable" ? `Package ${name} new state: enabled\n` : `Package ${name} installed for user: 0\n`); if (w !== "uninstall" && w !== "clear") return turn("enabled", `Package ${name} new state: disabled-user\n`);
      if (w === "uninstall" && q.part === "system" && !mine) bad(`Failure: it’s a part of the system. Take it out only for yourself, with --user 0, or delete /system/${q.k}`); const own = `/data/data/${name.split(".").at(-1)}`; if (isDir(own)) drop(own); if (w === "clear") return "Success\n"; if (q.part === "system") return turn("inst", "Success\n"); drop(norm("..", `/data/${q.k}`)); mark("PackageManager", `${name}: uninstalled`); return "Success\n";
    },
    am([w, ...a]) {
      const who = a.includes("android.settings.SETTINGS") ? "com.android.settings" : a.find((s, i) => /^[a-z]\w*(\.\w+)+(\/.*)?$/i.test(s) && a[i - 1] !== "-a")?.split("/")[0], to = Object.keys(SCREENS).find((k) => SCREENS[k] === who), on = to && apps().some((k) => k.name === who) && !limits().has(who);
      if (w === "start" || w === "start-activity") { if (!who) bad("Which app? Try am start com.android.photos"); if (!on) bad(`Error: Activity class {${who}} does not exist`); soon(() => show(to, { n: 0 })); return `Starting: Intent { cmp=${who} }\n`; }
      if (w === "force-stop" || w === "kill") { if (V.name === to) soon(back); mark("ActivityManager", `Force stopping ${who}`); return 0; } if (w === "broadcast") return `Broadcasting: Intent { act=${a[a.indexOf("-a") + 1] ?? "?"} }\nBroadcast completed: result=0\n`; if (w === "restart") return void slay(1033);
      return "am start NAME\nam force-stop NAME\nam broadcast -a ACTION\nam restart\n";
    },
    settings([w, where = "", k = "", ...v]) {
      const LIVE = { "system screen_brightness": [() => light, (s) => { light = clamp(Math.round(+s) || 0, 0, 255); }], "system volume_music": [() => hud.vol, (s) => volume(Math.round(+s) || 0)], "global development_settings_enabled": [() => (d.dev ? 1 : 0), (s) => { d.dev = s === "1"; }] }, f = `/data/system/users/0/settings_${where}.xml`, live = LIVE[`${where} ${k}`];
      const l = new Map([...(get(f)?.t ?? "").matchAll(/name="([^"]*)" value="([^"]*)"/g)].map((m) => [m[1], m[2].replace(/&#(\d+);/g, (_, n) => String.fromCharCode(n))])), save = () => { put(f, note(`<settings>\n${[...l].map(([a, b]) => `  <setting name="${a}" value="${b.replace(/[&<>"]/g, (q) => `&#${q.charCodeAt(0)};`)}" />\n`).join("")}</settings>\n`)); mark("Settings", `${where} ${k} changed`); redraw(); };
      if (!/^(system|secure|global)$/.test(where) || !/^(list|get|put|delete)$/.test(w) || (w !== "list" && !k)) return "settings list system|secure|global\nsettings get WHERE NAME\nsettings put WHERE NAME VALUE\nsettings delete WHERE NAME\n"; if (w === "list") return [...Object.entries(LIVE).filter(([n]) => n.startsWith(where)).map(([n, [g]]) => [n.split(" ")[1], g()]), ...l].map(([a, b]) => `${a}=${b}\n`).sort().join("");
      if (w === "get") return `${live ? live[0]() : l.get(k) ?? "null"}\n`; if (w === "delete") { const had = l.delete(k); if (had) save(); return `Deleted ${+had} rows\n`; } if (live) { live[1](v.join(" ")); return void redraw(); } l.set(k, v.join(" ")); save();
    },
    *logcat(a, x) { const [o] = kit.opts(a, "dcgt:T:s:v:b:e:"), last = o.t ?? o.T; if (o.c) { logs.l = []; return 0; } let n = logs.n - Math.min(last === undefined ? Infinity : +last || 0, logs.l.length); for (;;) { while (n < logs.n) { const s = logs.l[logs.l.length - (logs.n - n++)]; if (s && (!o.s || s[1].includes(`/${o.s.split(":")[0]}:`))) yield* x.say((/time/.test(o.v) ? s[0] : "") + s[1]); } if (o.d || o.t) return 0; yield IDLE; } },
    dumpsys: ([s, ...a]) => (s === "battery" ? "Current Battery Service state:\n  AC powered: false\n  USB powered: false\n  status: 3\n  health: 2\n  present: true\n  level: 87\n  scale: 100\n  voltage: 4102\n  temperature: 294\n  technology: Li-poly\n" : s === "package" && a[0] ? PHONE.pm(["list", "packages", "-f", a[0]]) : s === "power" ? `  mWakefulness=${asleep ? "Asleep" : "Awake"}\n  mScreenBrightness=${light}\n` : s === "audio" ? `- STREAM_MUSIC:\n   Muted: ${!hud.vol}\n   Max: 15\n   streamVolume:${hud.vol}\n` : s && s !== "-l" ? bad(`Can't find service: ${s}`) : "Currently running services:\n  audio\n  battery\n  package\n  power\n"),
    wm: ([s]) => ({ size: "Physical size: 1080x2280\n", density: "Physical density: 440\n" }[s] ?? "wm size\nwm density\n"), cmd: ([s, ...a], x) => { const k = { package: "pm", activity: "am", settings: "settings", window: "wm" }[s]; return k ? PHONE[k](a, x) : bad(`Can't find service: ${s ?? "?"}`); },
  })) PHONE[k] = needs(f);
  // It has no Wi-Fi, and no SIM card. Only itself.
  PHONE.ifconfig = () => "lo        Link encap:Local Loopback\n          inet addr:127.0.0.1\n          UP LOOPBACK RUNNING\n"; PHONE.wget = PHONE.curl = () => bad("There’s no internet on this phone");
  PHONE.ping = function* (a, x) { const [o, [s = bad("Needs an address")]] = kit.opts(a, "c:i:W:w:q"); if (!/^(localhost|127(\.\d+){3})$/.test(s)) bad(/^[\d.]+$/.test(s) ? "Network is unreachable" : `bad address '${s}'`); x.out(`PING ${s} (127.0.0.1): 56 data bytes\n`); let n = 0; try { for (;;) { x.out(`64 bytes from 127.0.0.1: seq=${n++} time=0.1 ms\n`); if (n >= +(o.c ?? Infinity)) return 0; yield +(o.i ?? 1); } } finally { x.out(`\n${n} packets transmitted, ${n} received\n`); } };
  for (const [k, l] of Object.entries({ killall: "pkill", sh: "ash bash mksh", busybox: "toybox", nano: "vi vim", less: "more", mke2fs: "mkfs.ext4 make_ext4fs mkfs.f2fs mkfs.exfat" })) for (const n of l.split(" ")) PHONE[n] = PHONE[k]; for (const k of ["chcon", "restorecon", "setenforce", "e2fsck", "fsck.f2fs", "resize2fs", "tune2fs", "losetup", "stty", "lsmod", "start", "stop"]) PHONE[k] = () => 0;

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
  const hit = (x, y, w, h, o) => { items.push({ x, y, w, h, clip, ...o }); return !o.soft && !o.tap && V.sel === items.length - 1 && (byKey || near); };
  const clock = () => new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  const status = (col = DIM) => { if (bare > 0) return; text(clock(), 22, 27, { s: 13, c: col, w: 600 }); text("87%", W - 48, 27, { s: 13, c: col, w: 600, a: "right" }); fill(W - 42, 21, 20, 11, 3, col); fill(W - 21, 24.5, 2, 4, 1, col); if (!hud.vol && where() === "android") { fill(W - 96, 20.5, 8, 12, 2, col); for (const s of [-1, 1]) line(col, 1.6, [W - 92 + s * 7.5, 23.5], [W - 92 + s * 7.5, 29.5]); } }; // the last one: it only vibrates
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
  // A keyboard on the screen. extra: the row with the keys that only a terminal needs.
  const PAGES = [["qwertyuiop", "asdfghjkl", "zxcvbnm"], ["1234567890", "-/:;()$&@\"", ".,?!'*="], ["[]{}#%^*+=", "_\\|~<>`:;&", ".,?!'\"-"]], board = { page: 0, up: 0, ctrl: false };
  function keys(y, extra) {
    const send = (s) => { const { ctrl } = board; board.ctrl = false; type(ctrl ? s.toLowerCase() : s, ctrl); if (board.up === 1) board.up = 0; };
    const k = (x, yy, w, s, go = () => send(s), { col = "#262a35", ink = TEXT, h = 42, rep, px = [...s].length > 1 ? 12.5 : 18 } = {}) => { hit(x, yy, w, h, { go: () => { V.lit = s; V.litAt = now; go(); redraw(); }, soft: true, rep }); const lit = V.lit === s; fill(x + 2, yy + 2, w - 4, h - 4, 7, lit ? HOT : col); text(s === " " ? "space" : s, x + w / 2, yy + h / 2 + 1, { s: s === " " ? 12.5 : px, a: "center", c: lit ? INK : ink }); };
    const dark = { col: "#12141a" }, hot = { col: HOT, ink: INK };
    if (extra) {
      const run = V.name === "terminal" && T.fg, h = 36, w = { h, col: "#12141a" }; if (V.name === "edit") k(10, y, 48, "undo", () => type("z", true), w); else if (run) k(10, y, 48, "^C", interrupt, { ...hot, h }); else k(10, y, 48, "ctrl", () => { board.ctrl = !board.ctrl; }, board.ctrl ? { ...hot, h } : w);
      k(58, y, 40, "tab", () => type("Tab"), w); for (const [i, [s, q]] of [["←", "ArrowLeft"], ["→", "ArrowRight"], ["↑", "ArrowUp"], ["↓", "ArrowDown"]].entries()) k(98 + i * 31, y, 31, s, () => type(q), { ...w, rep: true, px: 15 }); for (const [i, s] of [..."-/|$"].entries()) k(222 + i * 32, y, 32, s, undefined, { ...w, px: 16 }); y += 38;
    }
    PAGES[board.page].forEach((r, j) => [...r].forEach((s, i) => k((W - r.length * 34) / 2 + i * 34, y + j * 43, 34, board.up && !board.page ? s.toUpperCase() : s)));
    if (board.page) k(10, y + 86, 48, board.page === 1 ? "#+=" : "123", () => { board.page = 3 - board.page; }, dark); else k(10, y + 86, 48, board.up === 2 ? "SHIFT" : "shift", () => { board.up = (board.up + 1) % 3; }, board.up ? hot : dark);
    k(W - 58, y + 86, 48, "del", () => type("Backspace"), { ...dark, rep: true }); k(10, y + 129, 48, board.page ? "abc" : "123", () => { board.page = board.page ? 0 : 1; }, dark);
    k(58, y + 129, 34, "."); k(92, y + 129, 170, " "); k(262, y + 129, 88, "enter", () => type("Enter"), dark);
  }
  // Text on a grid, as in any terminal. A letter is as wide as it takes to fit a whole row on the screen.
  let cell = null; const letter = () => { if (!cell) { font(400, 100, true); const w = c.measureText("m").width / 100, px = Math.min(13.8, (W - 24) / COLS / w); cell = { px, w: px * w, x: (W - px * w * COLS) / 2 }; } return cell; };
  function grid(l, y, gap) { // l: rows, each its text and its colours
    const { px, w, x } = letter(); font(400, px, true); c.textAlign = "left";
    l.forEach(([s, k = ""], i) => {
      const Y = y + (i + 0.5) * gap;
      for (let a = 0, b; a < s.length; a = b) {
        b = a + 1; while (b < s.length && k[b] === k[a]) b++; const t = s.slice(a, b); if (k[a] === "i") { c.fillStyle = INKS[0]; c.fillRect(x + a * w, Y - gap / 2, (b - a) * w, gap); } if (!t.trim()) continue;
        c.fillStyle = INKS[k[a] ?? 0]; if (/^[ -~]*$/.test(t)) c.fillText(t, x + a * w, Y); else { let q = a; for (const e of t) { if (e === "█") c.fillRect(x + q * w, Y - gap / 2, w + 0.3, gap); else c.fillText(e, x + q * w, Y); q += e.length; } }
      }
    });
  }
  const cursor = (s, col, Y, gap) => { const { w, x } = letter(); if (blink % 2) return; c.fillStyle = HOT; c.fillRect(x + col * w, Y, w, gap); if (s && s !== " ") { c.fillStyle = INK; c.fillText(s, x + col * w, Y + gap / 2); } };
  const lines = (l, y, end, px, tail) => { // typewriter text, wrapped. With tail, it stays at the end
    font(400, px, true); const gap = px * 1.42, n = Math.floor((W - 44) / c.measureText("m").width), re = new RegExp(`.{1,${n}}`, "gsu"), all = l.flatMap(([s, bad]) => (s ? s.match(re) : [""]).map((q) => [q, bad])), fit = Math.floor((end - y) / gap);
    V.tail = tail; V.max = Math.max(0, all.length - fit) * gap; V.scroll = clamp(V.scroll, 0, V.max); const k = Math.round(V.scroll / gap), at = tail ? Math.max(0, all.length - fit - k) : k;
    all.slice(at, at + fit).forEach(([s, bad], i) => text(s, 22, y + (i + 0.5) * gap, { s: px, w: 400, mono: true, c: bad ? BAD : "#c6cad6" }));
  };
  const pics = new Map(), picture = (src) => { let q = pics.get(src); if (!q) { pics.set(src, (q = new Image())); q.onload = redraw; q.src = src; if (pics.size > 30) pics.delete([...pics.keys()].find((k) => k.length > 99)); } return q.complete && q.naturalWidth ? q : null; };
  const cover = (img, x, y, w, h, r) => { c.save(); c.beginPath(); c.roundRect(x, y, w, h, r); c.clip(); c.fillStyle = "#20232c"; c.fillRect(x, y, w, h); if (img) { const k = Math.max(w / img.naturalWidth, h / img.naturalHeight), a = img.naturalWidth * k, b = img.naturalHeight * k; c.drawImage(img, x + (w - a) / 2, y + (h - b) / 2, a, b); } c.restore(); };
  const ticks = (o, says) => Object.keys(o).map((k) => ({ t: NAMES[k], on: o[k], side: says(k), says: `${NAMES[k]}, ${o[k] ? "ticked" : "not ticked"}.`, go: () => { o[k] = !o[k]; redraw(); tell(k === "system" && o[k] && V.name === "advanced" ? "System is Android itself." : `${NAMES[k]}, ${o[k] ? "ticked" : "not ticked"}.`); } }));
  const RO = "System is read-only. You can change that under Mount.", sky = (os) => { const g = c.createLinearGradient(0, 0, W * 0.6, H), [a, b] = os?.id === "stock" ? ["#3f7cf0", "#152a6b"] : os?.id === "custom" ? ["#ff8a2b", "#4a1c52"] : ["#23a08d", "#10233f"]; g.addColorStop(0, a); g.addColorStop(1, b); c.fillStyle = g; c.fillRect(0, 0, W, H); };

  const field = (y) => { fill(16, y, W - 32, 50, 13, CARD); text((V.text ?? "") + (blink % 2 ? " " : "|"), 34, y + 26, { s: 20, mono: true, max: W - 68 }); };
  const under = () => { const q = V, was = [byKey, near]; byKey = near = false; V = nav.at(-2); views[V.name](); [byKey, near] = was; if (nav.at(-1) === q) V = q; items = []; clip = null; }; // the screen below this one
  const views = {
    // the recovery
    home() {
      status(); text("tulip", 22, 66, { s: 17, c: HOT }); text("Recovery", 20, 98, { s: 38, w: 800 });
      rows(130, HOME.map(([t, sub]) => ({ t, sub, go: () => { show(t.toLowerCase()); tell(HELLO[t]); } })), { h: clamp((H - 136) / HOME.length - 4, 52, 70), gap: 4, end: H - 10, card: "" }); // all of it fits on a short screen too
    },
    install() {
      const l = list("/external_sd").filter((k) => get("/external_sd/" + k)?.zip), y = head("Install", d.on.sd ? "From the SD card" : "The SD card isn’t mounted. Open it under Mount.");
      rows(y, [...l.map((k) => { const path = "/external_sd/" + k, q = get(path); return { t: k, mono: true, side: bytes(q.n), says: `${k}. ${q.says ?? ""}`, go: () => { show("zip", { path }); tell(q.says ?? "Swipe to install it."); } }; }), ...(d.on.sd ? [{ t: "From your own files", sub: "Any flashable zip you have", go: () => out.pick() }] : [])]); foot();
    },
    zip() {
      const q = get(V.path); if (!q?.zip) return back(); const z = q.zip, l = [...z.keys()], src = [z.get(META + "update-binary"), z.get(META + "updater-script")].find((k) => k?.t), has = [l.some((k) => /^system[/.]/.test(k)) && "a system", z.has("boot.img") && "a boot image", z.has("patch.sh") && "a patch for the boot image"].filter(Boolean);
      const y = para(last(V.path), 22, head("Install") + 8, W - 44, { mono: true, s: 15.5, c: TEXT, w: 600 }), y2 = para(`${bytes(q.n)}, ${z.size} files${has.length ? `, with ${has.join(" and ")}` : ""}.`, 22, y + 6, W - 44, { c: DIM }), y3 = slider(y2 + 14, "Swipe to install", () => install(V.path));
      if (src?.t) rows(y3, [{ t: "Read its installer", says: "Read its installer.", go: () => { show("read", { t: src.t, title: "Installer" }); tell("This is what the recovery is about to run."); } }]); foot();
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
      const y = head("Format data", "This erases apps, settings, and photos. To go on, type yes."); field(y);
      rows(y + 58, [{ t: "Type it for me", go: () => { V.text = "yes"; type("Enter"); } }], { fixed: true, h: 48 }); keys(H - 240); foot();
    },
    ask() { const y = head(V.title); field(y); rows(y + 58, [{ t: V.ok, go: () => type("Enter") }], { fixed: true, h: 48 }); keys(H - 240); foot(); }, // go(text) gets the answer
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
      V.path ??= "/"; const p = V.path, l = list(p), y = head("Files"), q = at(real(p)), up = p.replace(/\/[^/]*$/, "") || "/", move = (to) => { V.path = to; V.sel = V.scroll = 0; near = false; redraw(); }; text(p, 22, y + 2, { mono: true, s: 14, c: HOT, max: W - 44 });
      rows(y + 24, [...(p === "/" ? [] : [{ t: "..", mono: true, says: "One folder up.", go: () => move(up) }]),
        ...l.map((k) => { const to = norm(k, p), dir = k.endsWith("/"), n = bytes(get(to)?.n ?? 0); return { t: k, mono: true, side: dir ? "" : n, says: dir ? `${k.slice(0, -1)}, a folder.` : `${k}, ${n}.`, go: () => (dir ? move(to) : show("file", { path: to })) }; }),
        ...(V.copied && p !== "/" ? [{ t: "Paste here", go: () => { if (attempt(() => put(norm(last(V.copied), p), { ...(get(V.copied) ?? bad("It isn’t there any more.")), at: undefined }), RO)) tell("Pasted."); } }] : []),
        ...(p === "/" || !isOpen(q.part) ? [] : [{ t: "New folder", go: () => show("ask", { title: "New folder", text: "", ok: "Make it", go(s) { if (!s || s.includes("/")) return tell("It needs a name, without a / in it."); if (isDir(norm(s, p)) || get(norm(s, p))) return tell("That name is taken."); if (attempt(() => put(norm(s, p) + "/", file(0)), RO)) { back(); tell("There it is."); } } }) }]),
        ...(q.top ? [] : [{ t: "Delete this folder", go: () => { if (attempt(() => drop(p), RO)) { move(up); tell("Deleted."); } } }])], { h: 46, gap: 4 });
      if (!l.length) para(isOpen(q.part) ? "Nothing in here." : "It isn’t mounted. Open it under Mount.", 22, y + 94 + (isOpen(q.part) ? 100 : 0), W - 44, { c: DIM }); foot();
    },
    file() {
      const p = V.path, n = get(p); if (!n) return back(); const y = para(p, 22, head("File") + 6, W - 44, { mono: true, s: 14, c: TEXT }), txt = n.t !== undefined && !n.run;
      rows(para(bytes(n.n), 22, y + 2, W - 44, { c: DIM }) + 8, [txt && { t: "Read it", go: () => show("read", { path: p }) }, txt && { t: "Edit it", go: () => { edit(p); tell("An editor. Change it, and save it. The phone does what it says after that."); } }, n.pic && { t: "Look at it", go: () => show("pic", { src: n.pic }) }, n.zip && { t: "Install it", go: () => { show("zip", { path: p }); tell(n.says ?? "Swipe to install it."); } },
        { t: "Copy", go: () => { nav.at(-2).copied = p; back(); tell("Copied. Go to a folder and choose Paste here."); } }, { t: "Rename", go: () => show("ask", { title: "Rename it", text: last(p), ok: "Rename it", go(s) { const to = norm(s, norm("..", p)); if (!s || s.includes("/")) return tell("It needs a name, without a / in it."); if (to !== p && (get(to) || isDir(to))) return tell("That name is taken."); if (attempt(() => { if (to !== p) { put(to, get(p)); drop(p); } }, RO)) { back(); V.path = to; tell("Renamed."); } } }) },
        { t: "Delete", go: () => { if (!attempt(() => drop(p), RO)) return; back(); const s = real(p).slice(8); tell(s === ADS ? "Deleted. No more ads." : s === UI ? "That one draws everything on the screen. Good luck." : CORE.includes(s) ? "Android can’t start without that one." : "Deleted."); } }].filter(Boolean), { h: 48 }); foot();
    },
    edit() {
      const p = V.pad, { px, w, x } = letter(), gap = (V.gap = px * 1.42), y = 92, n = (V.fit = Math.floor((H - 284 - y) / gap)); fill(0, 0, W, H, 0, "#08090c"); status();
      const name = (p.changed ? "• " : "") + last(V.path); text(name, 22, 63, { s: 17, w: 700, max: W - 176 }); for (const [s, X, go] of [["Save", W - 144, save], ["Close", W - 78, back]]) { const hot = hit(X, 46, 62, 34, { go, says: `${s}.` }); fill(X, 46, 62, 34, 10, hot ? HOT : CARD); text(s, X + 31, 64, { s: 14.5, w: 700, a: "center", c: hot ? INK : TEXT }); }
      V.tail = false; V.max = Math.max(0, p.l.length - n) * gap; V.scroll = clamp(V.scroll, 0, V.max); const top = Math.round(V.scroll / gap); font(400, px, true); if (p.y >= top && p.y < top + n) { c.fillStyle = "#14161d"; c.fillRect(0, y + (p.y - top) * gap, W, gap); }
      hit(0, y, W, n * gap, { tap: true, go: (X, Y) => { p.goto(top + Math.floor((Y - y) / gap), p.left + Math.round((X - x) / w)); redraw(); } });
      grid(p.l.slice(top, top + n).map((s) => { const t = s.replace(/[\x00-\x1f]/g, " ").slice(p.left, p.left + COLS); return [t, (/^\s*#/.test(s) ? "a" : "0").repeat(t.length)]; }), y, gap);
      if (p.y >= top && p.y < top + n) cursor(p.l[p.y][p.x], p.x - p.left, y + (p.y - top) * gap, gap); keys(H - 278, true); foot();
    },
    keep() { rows(head("Save it?", `You changed ${last(nav.at(-2).path)}.`), [{ t: "Save", go: () => { back(); if (save()) back(); } }, { t: "Don’t save", go: () => { back(); back(true); } }, { t: "Go on editing", go: back }], { h: 56, fixed: true }); foot(); },
    read() { head(V.title ?? last(V.path)); lines((V.t ?? get(V.path)?.t ?? "").split("\n").map((s) => [s]), 104, H - 73, 12.4); foot(); },
    pic() { const q = picture(V.src), w = W - 32, h = H - 119; if (q) { const k = Math.min(w / q.naturalWidth, h / q.naturalHeight), a = q.naturalWidth * k, b = q.naturalHeight * k; cover(q, (W - a) / 2, 46 + (h - b) / 2, a, b, 16); } foot(); }, // all of it
    terminal() {
      const { scr } = T, { px } = letter(), gap = px * 1.36, y = 42, n = Math.floor((H - 284 - y) / gap); fill(0, 0, W, H, 0, "#08090c"); status(); if (!kit) { load(); para(load.bad ? "The shell didn’t load. Trying again in a moment." : "Loading the shell.", 22, 70, W - 44, { c: DIM }); return foot(); }
      scr.size(n); if (T.n !== n) sh.assign(T.S, "LINES", String((T.n = n))); V.tail = true; V.max = scr.top * gap; V.scroll = clamp(V.scroll, 0, V.max); const from = scr.top - Math.round(V.scroll / gap), [r, col] = scr.spot();
      grid(scr.rows.slice(from, from + n), y, gap); if (scr.cursor && r >= from && r < from + n) cursor(scr.rows[r]?.[0][col], col, y + (r - from) * gap, gap); keys(H - 278, true); foot();
    },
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
      const t = calm ? 2.9 : now - V.t0, y = H * 0.42, name = V.os.name.toLowerCase();
      if (V.word) return void [...V.word].forEach((s, i) => { const k = clamp((t % 3.6) * 3 - i * 0.55), e = 1 - (1 - k) ** 3; c.globalAlpha = e; text(s, W / 2 - 74 + (i % 3) * 74, y + Math.floor(i / 3) * 92 + (1 - e) * 60, { s: 96, w: 900, a: "center", c: !calm && i === Math.floor((t * 6) % 9) ? "#fff" : HOT }); c.globalAlpha = 1; });
      if (V.none) return void [..."android"].forEach((s, i) => { const k = calm ? 0.8 : 0.35 + 0.65 * Math.max(0, Math.cos(t * 2.6 - i * 0.5)); text(s, W / 2 - 78 + i * 26, y, { s: 44, a: "center", c: `rgb(255 255 255 / ${k})` }); }); // somebody deleted it, so there is only this
      text(name, W / 2, y, { s: name.length > 9 ? 34 : 52, w: 800, a: "center", max: W - 50 }); for (let i = 0; i < 4; i++) { c.globalAlpha = calm ? 1 : 0.25 + 0.75 * Math.max(0, Math.sin(t * 4 - i * 0.7)); fill(W / 2 - 41 + i * 24, y + 60, 11, 11, 6, HOT); } c.globalAlpha = 1;
    },
    opt() { const y = H * 0.44; text("Starting", W / 2, y, { s: 30, w: 800, a: "center" }); text(`Optimizing app ${V.i} of ${V.n}`, W / 2, y + 42, { s: 16, a: "center", c: DIM }); fill(80, y + 76, 200, 8, 4, "#262a35"); fill(80, y + 76, (200 * V.i) / V.n, 8, 4, HOT); },
    off() {},
    fast() { text("FASTBOOT", W / 2, H * 0.27, { s: 34, w: 700, mono: true, a: "center", c: HOT }); text("tulip, unlocked", W / 2, H * 0.27 + 36, { s: 14, a: "center", c: DIM, mono: true }); rows(H * 0.27 + 84, [["Start", "system"], ["Recovery mode", "recovery"], ["Restart bootloader", ""], ["Power off", "off"]].map(([t, to]) => ({ t, go: () => (to ? reboot(to) : tell("It restarted. You’d never know.")) })), { h: 54, end: H - 10 }); },
    // Android
    hello() { sky(V.os); status("#fff"); const y = H * 0.4; text("Hi there", 28, y, { s: 50, w: 800, c: "#fff" }); para(`This is ${V.os.name}, Android ${V.os.ver}. It’s empty, and it’s yours.`, 28, y + 52, W - 56, { s: 18, c: "#fff" }); rows(H * 0.7, [{ t: "Start", go: () => { d.data.set(PKG, note(`<packages os="${V.os.id}">\n</packages>\n`)); droid(); } }], { h: 56, card: "rgb(255 255 255 / 0.2)", fixed: true }); },
    dead() { sky(V.os); const y = H * 0.38; fill(16, y, W - 32, 176, 20, "#fff"); text("System UI keeps stopping", W / 2, y + 44, { s: 19, w: 700, a: "center", c: INK }); text("It isn’t there any more.", W / 2, y + 74, { s: 15, a: "center", c: "#555b69" }); const hot = hit(32, y + 104, W - 64, 52, { go: () => reboot("recovery"), says: "Back to the recovery." }); fill(32, y + 104, W - 64, 52, 13, hot ? HOT : "#e6e8ee"); text("Back to the recovery", W / 2, y + 131, { s: 17.5, w: 700, a: "center", c: INK }); },
    droid() {
      sky(V.os); status("#fff"); watch(H * 0.225); // the clock
      const has = (k, s, col, go) => runs(k) && [s, col, go ?? (() => show(s.toLowerCase()))], l = [has("app/Photos/Photos.apk", "Photos", "#ff5fa2", () => { show("photos"); tell("A factory reset keeps your photos. Format data doesn’t."); }), has("app/Notes/Notes.apk", "Notes", "#ffb400"), has(CHAT, "Chat", "#2fb56a"), !limits().has(SCREENS.about) && ["About", "#2c9fe0", () => show("about", { n: 0 })], d.boot?.root && ["Root", "#17181c", () => { show("root"); tell("With root you can change anything, the system too."); }], ["Restart", "#e5322d", menu]].filter(Boolean);
      l.forEach(([s, col, go], i) => { const x = 24 + (i % 4) * 82, Y = H - 320 + Math.floor(i / 4) * 100; if (hit(x - 4, Y - 7, 74, 94, { go, says: `${s}, an app.` })) fill(x - 4, Y - 7, 74, 94, 18, "rgb(255 255 255 / 0.3)"); fill(x + 4, Y, 58, 58, 17, col); glyph(s, x + 33, Y + 29); text(s, x + 33, Y + 74, { s: 13, a: "center", c: "#fff", w: 600 }); });
      ad(H - 92);
    },
    lock() { // swipe up, and what was there before comes back
      const { os } = nav[0], k = V.slide; sky(os); c.globalAlpha = 1 - k * 0.9; status("#fff"); c.save(); c.translate(0, -k * 130); watch(H * 0.25); hit(0, 0, W, H, { swipe: true, go: back, says: "Locked. Enter opens it." });
      const y = H - (runs(ADS) ? 142 : 74), b = calm ? 0 : Math.max(0, Math.sin(now * 2.4)) * 5; line("#fff", 3, [W / 2 - 11, y - 22 - b], [W / 2, y - 32 - b], [W / 2 + 11, y - 22 - b]); text("Swipe up", W / 2, y, { s: 15, a: "center", c: "#fff", w: 600 }); c.restore(); ad(H - 92 - k * 130, true); c.globalAlpha = 1;
    },
    menu() { // what comes up when Power is held
      under(); if (V.name !== "menu") return; const { os } = nav[0], all = os?.id === "custom" || d.dev, l = [["Power off", "off"], ["Restart", "system"], ...(all ? [["Recovery", "recovery"], ["Bootloader", "bootloader"]] : []), ["Screenshot", ""]], h = 74, w = 104, x = W - w - 12, y = clamp(350 - (l.length * h) / 2, 50, H - l.length * h - 20), pale = os?.id !== "custom";
      c.fillStyle = "rgb(0 0 0 / 0.5)"; c.fillRect(0, 0, W, H); hit(0, 0, W, H, { tap: true, go: back }); fill(x, y, w, l.length * h, 20, pale ? "#fff" : "#20232d");
      l.forEach(([s, to], i) => { const Y = y + i * h, hot = hit(x, Y, w, h, { go: () => { back(); if (to) reboot(to); else shoot(); }, says: `${s}.` }), ink = hot || pale ? INK : TEXT; if (hot) fill(x + 5, Y + 5, w - 10, h - 10, 15, HOT); glyph(s, x + w / 2, Y + 28, ink); text(s, x + w / 2, Y + 57, { s: 13, w: 600, a: "center", c: ink }); });
    },
    photos() {
      sky(V.os ?? nav[0].os); const l = inside("/sdcard").filter(([, n]) => n.pic).sort(([, a], [, b]) => (b.at ?? 0) - (a.at ?? 0)), y = head("Photos"), end = H - 73, all = Math.ceil(l.length / 2) * 210 - 10; if (!l.length) para("No photos. Somebody formatted this phone.", 22, y + 4, W - 44, { c: "#fff" });
      V.tail = false; V.max = Math.max(0, y + all - end); V.scroll = clamp(V.scroll, 0, V.max); V.box = [y, end]; c.save(); c.beginPath(); c.rect(0, y - 4, W, end - y + 8); c.clip(); clip = [y - 4, end + 4];
      l.forEach(([k, n], i) => { const x = 16 + (i % 2) * 168, Y = y + Math.floor(i / 2) * 210 - V.scroll, hot = hit(x, Y, 160, 200, { row: true, go: () => show("pic", { src: n.pic }), says: n.shot ? "A screenshot." : `A photo of ${/dustbin/.test(n.pic) ? "a smart dustbin" : /lock/.test(n.pic) ? "a door lock" : last(k)}.` }); if (Y > end + 8 || Y < y - 210) return; cover(picture(n.pic), x, Y, 160, 200, 14); if (hot) { c.strokeStyle = HOT; c.lineWidth = 4; c.beginPath(); c.roundRect(x, Y, 160, 200, 14); c.stroke(); } });
      c.restore(); clip = null; foot();
    },
    notes() { fill(0, 0, W, H, 0, "#fff3c4"); status(INK); text("Notes", 22, 78, { s: 31, w: 800, c: INK }); let y = 122; for (const s of (d.data.get("data/notes/notes.txt")?.t ?? "Nothing here. A factory reset does that.").split("\n")) y = para(s, 22, y, W - 44, { s: 18, c: INK, w: 500 }) + 6; foot(); },
    chat() { fill(0, 0, W, H, 0, "#dcebe0"); status(INK); text("tulip", 22, 78, { s: 31, w: 800, c: INK }); const say = (s, y, me) => { font(500, 16.5); const w = c.measureText(s).width + 32, x = me ? W - 16 - w : 16; fill(x, y, w, 44, 16, me ? "#2fb56a" : "#fff"); text(s, x + 16, y + 23, { s: 16.5, c: me ? "#fff" : INK }); }; if (d.data.has("data/chat/messages.db")) { say("Is there a recovery for tulip yet?", 112); say("There is now", 164, true); } else say("The messages are gone", 112); foot(); },
    about() {
      const os = osOf(d.system) ?? { name: "?", ver: "?" }, q = props(d.system.get("build.prop")?.t), y = head("About phone"), l = [["Model", `${q["ro.product.model"] ?? "Unknown"} (${q["ro.product.device"] ?? "?"})`], ["System", os.name], ["Android version", os.ver === "?" ? "Unknown" : os.ver], ["Kernel", d.boot?.kernel ?? "?"], ["Root access", d.boot?.root ? "Yes" : "No"], ["Recovery", d.rec ? "Mine" : "None"], ["Storage", `${bytes(used("system") + used("data"))} used`]], h = Math.min(62, (H - 73 - y) / l.length);
      l.forEach(([a, b], i) => { const Y = y + i * h; if (a === "System") hit(16, Y, W - 32, h - 6, { tap: true, go: () => { V.n++; if (d.dev) tell("No need, you are already a developer."); else if (V.n > 6) { d.dev = true; tell("You are now a developer! Hold Power, and there’s more to choose from."); } else if (V.n > 2) tell(`You are now ${7 - V.n} steps away from being a developer.`); } }); fill(16, Y, W - 32, h - 6, 13, CARD); text(a, 32, Y + h * 0.3, { s: 13, c: DIM }); text(b, 32, Y + h * 0.63, { s: 16.5, w: 600, max: W - 64, c: a === "Root access" && d.boot?.root ? GOOD : TEXT }); }); foot();
    },
    root() {
      rows(head("Root", "Access granted. This phone does what you say."), [runs(ADS) && { t: "Remove the ads", sub: "/system/" + ADS, go: () => { d.system.delete(ADS); changed = true; home(); tell("The ads are gone. That’s why people root phones."); } }, { t: "Open a shell", sub: "As root, on the running system", go: () => { show("terminal"); tell("System is read-only here, until you type mount -o rw,remount /system."); } }, { t: "Reboot to the recovery", go: () => reboot("recovery") }, ...modules().map((m) => ({ t: m.name, sub: `A module${m.version && ", " + m.version}${m.off ? ", off" : ""}`, go: () => { if (m.off) drop(m.dir + "disable"); else put(m.dir + "disable", note("")); tell(m.off ? "It’s on again, from the next start." : "It’s off, from the next start."); redraw(); } }))].filter(Boolean), { h: 60 }); foot();
    },
  };
  const watch = (y) => { text(clock(), W / 2, y, { s: 62, w: 700, a: "center", c: "#fff", max: W - 40 }); text(new Date().toLocaleDateString([], { weekday: "long", month: "long", day: "numeric" }), W / 2, y + 48, { s: 16, a: "center", c: "#fff" }); };
  const ad = (Y, dead) => { // the ad that the phone came with
    if (!runs(ADS)) return; const hot = !dead && hit(16, Y, W - 32, 76, { go: () => tell(d.boot?.root ? "It’s an ad. You have root, so open Root and get rid of it." : "It’s an ad. It came with the phone, and without root you can’t remove it."), says: "An ad." }); fill(16, Y, W - 32, 76, 14, "#ffe14d"); if (hot) { c.strokeStyle = "#fff"; c.lineWidth = 3; c.stroke(); }
    text("BUY A NEWER PHONE!!!", 32, Y + 30, { s: 20, w: 900, c: "#c4161c" }); text("Hot phones near you. Only today, and every day.", 32, Y + 55, { s: 12, w: 500, c: INK }); text("Ad", W - 32, Y + 14, { s: 11, a: "right", w: 700, c: INK });
  };
  function glyph(s, x, y, col = "#fff") { // the pictures on the app icons, and in the menu
    c.strokeStyle = c.fillStyle = col; c.lineWidth = 3.4; c.lineCap = c.lineJoin = "round"; c.beginPath();
    if (s === "Photos") { c.moveTo(x - 17, y + 13); c.lineTo(x - 5, y - 4); c.lineTo(x + 3, y + 6); c.lineTo(x + 8, y); c.lineTo(x + 17, y + 13); c.closePath(); c.fill(); c.beginPath(); c.arc(x + 9, y - 10, 4.5, 0, 7); c.fill(); }
    else if (s === "Notes") { for (const q of [-9, 0, 9]) { c.moveTo(x - 13, y + q); c.lineTo(x + (q === 9 ? 3 : 13), y + q); } c.stroke(); }
    else if (s === "Chat") { c.roundRect(x - 16, y - 14, 32, 23, 8); c.fill(); c.beginPath(); c.moveTo(x - 9, y + 6); c.lineTo(x - 11, y + 16); c.lineTo(x + 2, y + 8); c.fill(); }
    else if (s === "About") { c.arc(x, y - 11, 2.6, 0, 7); c.fill(); c.beginPath(); c.moveTo(x, y - 2); c.lineTo(x, y + 13); c.stroke(); }
    else if (s === "Root") text("#", x, y + 2, { s: 34, w: 800, a: "center", c: GOOD });
    else if (s === "Restart") { c.arc(x, y, 12, -0.5, Math.PI * 1.5); c.stroke(); c.beginPath(); c.moveTo(x - 1, y - 18.5); c.lineTo(x + 6.5, y - 12); c.lineTo(x - 1, y - 5.5); c.closePath(); c.fill(); }
    else if (s === "Recovery") { c.moveTo(x, y - 13); c.lineTo(x + 13, y - 8); c.bezierCurveTo(x + 13, y + 4, x + 8, y + 10, x, y + 14); c.bezierCurveTo(x - 8, y + 10, x - 13, y + 4, x - 13, y - 8); c.closePath(); c.stroke(); c.beginPath(); c.moveTo(x - 5, y); c.lineTo(x - 1, y + 4); c.lineTo(x + 6, y - 4); c.stroke(); }
    else if (s === "Bootloader") { c.moveTo(x, y - 13); c.lineTo(x, y + 4); c.moveTo(x - 7, y - 3); c.lineTo(x, y + 4); c.lineTo(x + 7, y - 3); c.moveTo(x - 12, y + 12); c.lineTo(x + 12, y + 12); c.stroke(); }
    else if (s === "Screenshot") { for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { c.moveTo(x + a * 10, y + b * 5); c.lineTo(x + a * 10, y + b * 13); c.lineTo(x + a * 3, y + b * 13); } c.stroke(); }
    else { c.arc(x, y + 1, 12, -0.95, Math.PI + 0.95); c.moveTo(x, y - 14); c.lineTo(x, y - 1); c.stroke(); }
  }
  /** What Android puts over everything else: the volume, and the last screenshot. */
  function above() {
    const os = nav[0].os, { k, vol, shot } = hud, custom = os?.id === "custom";
    if (k > 0.01) { // it comes out next to the buttons
      const [x, y, w, h] = hud.box, X = x + (1 - k) * 80, v = vol / 15, col = custom ? HOT : "#2f6df0", ink = !custom ? INK : v > 0.12 ? INK : TEXT, a = X + w / 2; c.save(); c.globalAlpha = Math.min(1, k * 1.4); c.shadowColor = "rgb(0 0 0 / 0.35)"; c.shadowBlur = 18; fill(X, y, w, h, custom ? w / 2 : 14, custom ? "#20232d" : "#fff"); c.shadowBlur = 0; c.shadowColor = "transparent";
      if (custom) { c.beginPath(); c.roundRect(X, y, w, h, w / 2); c.clip(); c.fillStyle = col; c.fillRect(X, y + h * (1 - v), w, h * v); } else { fill(a - 2, y + 20, 4, h - 74, 2, "#cfd3dd"); fill(a - 2, y + 20 + (h - 74) * (1 - v), 4, (h - 74) * v, 2, col); fill(a - 9, y + 11 + (h - 74) * (1 - v), 18, 18, 9, col); }
      const Y = y + h - 26; if (vol) { c.fillStyle = ink; c.beginPath(); c.moveTo(a - 10, Y - 4); c.lineTo(a - 5, Y - 4); c.lineTo(a + 1, Y - 9); c.lineTo(a + 1, Y + 9); c.lineTo(a - 5, Y + 4); c.lineTo(a - 10, Y + 4); c.closePath(); c.fill(); c.strokeStyle = ink; c.lineWidth = 2.2; c.lineCap = "round"; for (const r of vol > 7 ? [6, 11] : [6]) { c.beginPath(); c.arc(a + 1, Y, r, -0.7, 0.7); c.stroke(); } } else { fill(a - 5, Y - 9, 10, 18, 3, ink); for (const s of [-1, 1]) line(ink, 2.2, [a + s * 10, Y - 5], [a + s * 10, Y + 5]); } c.restore();
    }
    if (shot) {
      const t = now - shot.at, w = 92, h = (w * H) / W, out = clamp((t - 2.8) * 4), x = 14 - out * (w + 30), y = H - h - 80; c.save(); c.shadowColor = "rgb(0 0 0 / 0.5)"; c.shadowBlur = 16; fill(x - 4, y - 4, w + 8, h + 8, 10, "#fff"); c.restore(); cover(picture(shot.pic), x, y, w, h, 7); if (!out) hit(x - 4, y - 4, w + 8, h + 8, { tap: true, go: () => { hud.shot = null; if (V.name === "menu") back(); show("pic", { src: shot.pic }); } });
      if (t < 0.3 && !calm) { c.fillStyle = `rgb(255 255 255 / ${0.85 * (1 - t / 0.3)})`; c.fillRect(0, 0, W, H); }
    }
  }
  /** A picture of the screen, as a file. */
  function capture() {
    const q = document.createElement("canvas"), was = [byKey, near, hud.k, hud.shot]; q.width = W * 2; q.height = Math.round(H * 2); byKey = near = false; hud.k = 0; hud.shot = null; draw(q.getContext("2d"), q.width, q.height); [byKey, near, hud.k, hud.shot] = was; redraw();
    const pic = q.toDataURL("image/png"); return file(Math.round((pic.length - 22) * 0.75), { pic, shot: true });
  }
  function draw(ctx, w, h) {
    c = ctx; c.save(); c.scale(w / W, h / H); c.textBaseline = "middle"; const off = asleep || V.name === "off"; items = []; clip = null; if (off) { c.fillStyle = "#000"; c.fillRect(0, 0, W, H); }
    for (let n = 0; n < 4 && !off; n++) { // a screen may find that its file is gone, and go back
      const v = V, s = V.sel; items = []; clip = null; c.fillStyle = INK; c.fillRect(0, 0, W, H); views[V.name]();
      if (items.length) V.sel = clamp(V.sel, 0, items.length - 1); if (V === v && V.sel === s) break;
    }
    if (!off && where() === "android") above(); if (!off && light < 255) { c.fillStyle = `rgb(0 0 0 / ${0.92 * (1 - light / 255)})`; c.fillRect(0, 0, W, H); }
    c.restore(); dirty = false;
  }

  // ---------- the buttons on its side ----------
  // In Android they do what they do on any phone. In the recovery and in fastboot there may be no touch, so there they move and choose.
  const hud = { vol: 7, was: 7, at: -9, k: 0, box: [W - 62, 134, 48, 194], shot: null }, pressed = { up: -1, down: -1, power: -1 }, pushed = { up: -9, down: -9, power: -9 }; let spent = false, again = 0; // when they went down, and whether this push of Power has done something
  const where = () => { const k = nav[0]?.name; return k === "home" ? "recovery" : k === "fast" ? "fastboot" : k === "off" ? "off" : /^(droid|hello|dead)$/.test(k) ? "android" : "start"; }, lately = (k, s) => pressed[k] >= 0 || now - pushed[k] < s; // held at the same time, or one right after the other, as a mouse has to
  const shake = (ms) => { if (ms) out.buzz(ms); };
  function volume(v) { const n = clamp(v, 0, 15), was = hud.vol; hud.vol = n; if (runs(UI) && bare < 0) hud.at = now; if (n !== was) mark("AudioService", `music volume ${n}/15`); if (!n && (was || v < 0)) shake(was ? 220 : 60); tell(n ? `Volume ${n} of 15.${n === 15 ? " That’s as loud as it gets." : ""}` : "It only vibrates now."); redraw(); }
  function menu() { if (V.name !== "menu") show("menu"); hud.at = -9; tell(osOf(d.system)?.id === "custom" || d.dev ? "The power menu. This one can go straight to the recovery." : "The power menu, like on any phone. Holding Power opens it."); }
  function sleep() { const fresh = V.name !== "lock" && nav[0].name === "droid"; if (V.name === "menu") back(); if (fresh) show("lock", { fresh }); asleep = true; hud.at = -9; mark("PowerManager", "Going to sleep"); tell("The screen is off, and the phone still runs. Press Power again."); redraw(); }
  function rouse() { asleep = false; V.fresh = false; mark("PowerManager", "Waking up"); tell(V.name === "lock" ? "Locked. Swipe up." : "There it is again."); redraw(); }
  function shoot() {
    asleep = false; if (V.name === "lock" && V.fresh) back(); hud.vol = hud.was; hud.at = -9; hud.k = 0; let q; const name = `/sdcard/Pictures/Screenshots/Screenshot_${stamp().replace("--", "-").replace(/-/g, (m, i) => (i === 10 ? "-" : ""))}`; let n = 1; while (get(name + (n > 1 ? `~${n}` : "") + ".png")) n++; try { q = capture(); put(name + (n > 1 ? `~${n}` : "") + ".png", q); } catch (e) { return tell(e.message); }
    hud.shot = { pic: q.pic, at: now }; mark("Screenshot", "In Pictures/Screenshots"); tell("A screenshot. It’s in Photos, in the folder Pictures/Screenshots."); redraw();
  }
  function press(k) {
    if (pressed[k] >= 0) return; load(); const at = where(); pressed[k] = pushed[k] = now; again = now + 0.45; if (k === "power") spent = false; for (const hear of ears) hear(k, true); redraw();
    if (at === "off") {
      if (V.dark) return; if (k !== "power") return tell(`Now press Power, and it starts ${k === "up" ? "the recovery" : "fastboot"}.`); spent = true; const to = lately("up", 5) ? "recovery" : lately("down", 5) ? "bootloader" : "system"; pushed.up = pushed.down = -9; return reboot(to);
    }
    if (at === "start") return; if (at !== "android") { if (!ears.size) key(k === "power" ? "enter" : k); return; }
    if ((k === "power" && lately("down", 0.75)) || (k === "down" && (pressed.power >= 0 || (asleep && lately("power", 0.75))))) { spent = true; pushed.down = pushed.power = -9; return shoot(); }
    if (k === "power") { if (asleep) { spent = true; rouse(); } } else if (!asleep) { if (V.name === "menu") back(); hud.was = hud.vol; volume(hud.vol + (k === "up" ? 1 : -1)); } // Power itself waits until it is let go, or held
  }
  function release(k) { if (pressed[k] < 0) return; pressed[k] = -1; for (const hear of ears) hear(k, false); redraw(); if (k === "power" && !spent && where() === "android") sleep(); }
  function holding() { // what happens when they stay down
    const p = pressed.power >= 0 ? now - pressed.power : 0, at = where();
    if (p > 8) { pressed.power = -1; spent = true; if (at !== "off") { reboot("system"); tell("Holding Power for eight seconds restarts any phone, whatever it’s doing."); } return; }
    if (p > 0.5 && !spent && at === "android") { spent = true; if (V.name === "menu") back(); menu(); }
    for (const k of ["up", "down"]) if (pressed[k] >= 0 && now >= again && !asleep && !ears.size) { again = now + (at === "android" ? 0.09 : 0.16); if (at === "android") volume(hud.vol + (k === "up" ? 1 : -1)); else if (at !== "start" && at !== "off") key(k); }
  }

  // ---------- being used ----------
  /** Moves everything on. Returns true when there is something new to draw. */
  function tick(dt, still) {
    calm = still; now += dt; const m = new Date().getMinutes(), b = Math.floor(now * 2); if (m !== minute) { minute = m; redraw(); } if (b !== blink) { blink = b; if (typing()) redraw(); } if (V.lit && now - V.litAt > 0.14) { V.lit = ""; redraw(); }
    if (bare > 0 && now > bare) { bare = -9; redraw(); } if (later.length) { const l = later; later = []; for (const go of l) go(); } holding(); if (grip?.rep && now > grip.next) { grip.next = now + 0.055; grip.rep.go(); }
    if (job && (job.busy || Math.abs(job.goal - job.p) > 0.002)) step(dt); if (sh) work(); if (T.scr.rang()) shake(70);
    if (V.auto) { V.slide = Math.min(1, V.slide + dt * 3.4); redraw(); if (V.slide >= 1) { const go = V.auto; V.auto = null; V.slide = 0; go(); } } else if (V.slide > 0 && !grip) { V.slide = V.slide < 0.01 ? 0 : V.slide * Math.exp(-9 * dt); redraw(); }
    if (fling) { V.scroll = clamp(V.scroll + fling * dt, 0, V.max); fling *= Math.exp(-4.5 * dt); if (Math.abs(fling) < 12) fling = 0; redraw(); }
    const k = now - hud.at < 2.2 || grip?.vol ? 1 : 0; if (hud.k !== k) { hud.k = calm || Math.abs(hud.k - k) < 0.01 ? k : hud.k + (k - hud.k) * Math.min(1, dt * 16); redraw(); }
    if (hud.shot) { const t = now - hud.shot.at; if (t > 3.1) hud.shot = null; if (t < 0.4 || t > 2.75) redraw(); }
    if (V.name === "droid" && !runs(UI)) { fatal(); base("dead", { os: V.os }); tell("System UI is gone, while it was running."); }
    if (!calm && !asleep && (V.name === "anim" || V.name === "lock")) redraw();
    return dirty;
  }
  /** Up, down, and enter: the arrow keys anywhere, and the phone's own buttons in the recovery. */
  function key(k) {
    const shown = byKey || near; byKey = true; near = false; redraw(); if (asleep || V.name === "off") { if (k === "enter" && !V.dark) { press("power"); release("power"); } return; }
    if (job?.busy || V.auto || !items.length) return; const n = items.length, soft = (i) => items[i].soft || items[i].tap; let i = V.sel;
    if (k === "enter") { if (soft(i)) return; if (shown) items[i].go?.(); else tell(items[i].says ?? ""); return; }
    if (shown || soft(i)) do i = (i + (k === "up" ? n - 1 : 1)) % n; while (soft(i) && i !== V.sel);
    V.sel = i; const q = items[i]; if (q.row) { const [y, end] = V.box; if (q.y < y) V.scroll -= y - q.y; else if (q.y + q.h > end) V.scroll += q.y + q.h - end; } tell(q.says ?? "");
  }
  const over = (x, y) => (job?.busy || V.auto ? -1 : items.findLastIndex((q) => x >= q.x && x <= q.x + q.w && y >= q.y && y <= q.y + q.h && (!q.clip || (y >= q.clip[0] && y <= q.clip[1]))));
  const onHud = (x, y) => { const [a, b, w, h] = hud.box; return hud.k > 0.5 && !asleep && where() === "android" && x > a - 6 && y > b && y < b + h && x < a + w + 14; }, drag = (y) => { const [, b, , h] = hud.box, n = Math.round(clamp((b + h - 44 - y) / (h - 64)) * 15); if (n !== hud.vol) volume(n); hud.at = now; };
  /** The mouse is over this point. Returns whether there is something to click. */
  function hover(x, y) { if (asleep || V.name === "off") return !V.dark; if (grip || onHud(x, y)) return true; const i = over(x, y), on = i >= 0 && !items[i].soft && !items[i].tap; if (on !== near || (on && (V.sel !== i || byKey))) { near = on; if (on) { V.sel = i; byKey = false; } redraw(); } return i >= 0; }
  function down(x, y) {
    if (asleep) return rouse(); if (V.name === "off") { if (!V.dark) reboot("system"); return; } if (onHud(x, y)) { grip = { vol: true }; hud.was = hud.vol; return drag(y); }
    fling = 0; const i = over(x, y), q = items[i]; byKey = false; near = i >= 0 && !q.soft && !q.tap; grip = { i, x, y, scroll: V.scroll, v: V, speed: 0, t: performance.now() };
    if (near) V.sel = i; else if (q?.soft) { grip.i = -1; if (q.rep) { grip.rep = q; grip.next = now + 0.4; } q.go(x, y); } redraw();
  }
  function move(x, y) {
    const g = grip; if (g?.vol) return drag(y); if (!g || g.v !== V) return; const q = items[g.i]; if (q?.slide) { V.slide = clamp((x - g.x) / (W - 86)); return redraw(); } if (q?.swipe) { V.slide = clamp((g.y - y) / 170); return redraw(); }
    if (!g.drag && Math.hypot(x - g.x, y - g.y) > 9) { g.drag = true; g.i = -1; g.rep = null; near = false; redraw(); }
    if (g.drag && V.max) { const was = V.scroll, t = performance.now(); V.scroll = clamp(g.scroll + (g.y - y) * (V.tail ? -1 : 1), 0, V.max); if (t > g.t) g.speed = g.speed * 0.6 + ((V.scroll - was) / (t - g.t)) * 400; g.t = t; redraw(); }
  }
  function up(x, y, touch) {
    const g = grip; grip = null; if (!g || g.vol || g.v !== V) return; const q = items[g.i]; if (touch) near = false; redraw();
    if (q?.slide) { if (V.slide > 0.86) { V.slide = 0; q.slide(); } else if (V.slide < 0.04) V.slide = 0.18; } // a tap shows which way it goes
    else if (q?.swipe) { if (V.slide > 0.4 || (!touch && V.slide < 0.04)) { V.slide = 0; q.go(); } else if (V.slide < 0.04) { V.slide = 0.25; tell("Swipe up to open it."); } }
    else if (q && over(x, y) === g.i) q.go?.(x, y); else if (g.drag && performance.now() - g.t < 80) fling = clamp(g.speed, -2400, 2400);
  }
  function wheel(dy) { const s = V.scroll; if (!V.max) return false; V.scroll = clamp(s + dy * (V.tail ? -1 : 1), 0, V.max); if (V.scroll === s) return false; fling = 0; near = false; redraw(); return true; }
  fresh();
  return Object.assign(out, {
    draw, tick, key, press, release, hover, down, move, up, wheel, type, paste, add, load, fresh, redraw, drop: () => { grip = null; }, back: () => { if (nav.length < 2 || job?.busy || asleep || V.name === "lock") return false; back(); return true; }, size: (h) => { H = h; redraw(); },
    is: () => ({ view: V.name, says: items[V.sel]?.says ?? "", typing: typing(), scrolls: V.max > 0, changed, busy: !!job?.busy, pressed: Object.keys(pressed).filter((k) => pressed[k] >= 0) }), look: () => ({ d, V, nav, items, job, T, log, hud, sh, kit, asleep, where: where() }),
  });
}

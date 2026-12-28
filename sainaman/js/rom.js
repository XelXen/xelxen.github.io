// What is on the phone in the story when it is new, and how to read the zips that change it: the list of files
// in a zip, and Edify, the language of updater-scripts.

export const KB = 1024, MB = KB * KB, GB = KB * MB;
export const META = "META-INF/com/google/android/", DEV = "/dev/block/bootdevice/by-name/";
export const UI = "priv-app/SystemUI/SystemUI.apk", ADS = "priv-app/Ads/Ads.apk", CHAT = "app/Chat/base.apk", PKG = "system/packages.xml", ANIM = "media/bootanimation.zip";
/** What the apps are called inside Android. */
export const APPS = { [UI]: "com.android.systemui", "priv-app/Settings/Settings.apk": "com.android.settings", [ADS]: "com.ads", "app/Photos/Photos.apk": "com.android.photos", "app/Notes/Notes.apk": "com.android.notes", "app/Games/NobodyAskedForThis.apk": "com.nobody.askedforthis", [CHAT]: "com.chat" };
/** Without one of these, Android can’t finish starting. */
export const CORE = ["framework/framework.jar", "framework/services.jar", "lib64/libandroid_runtime.so"];
export const PROPS = { "ro.product.device": "tulip", "ro.build.product": "tulip", "ro.product.model": "Redmi Note 6 Pro", "ro.product.cpu.abi": "arm64-v8a", "ro.bootmode": "recovery" };
export const bytes = (n) => (n >= GB ? (n / GB).toFixed(1) + " GB" : n >= MB ? Math.round(n / MB) + " MB" : n >= KB ? Math.round(n / KB) + " KB" : n + " B");
export const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const utf = new TextEncoder(); export const file = (n, more) => ({ n, ...more }), note = (t) => ({ n: utf.encode(t).length, t });
export const props = (t = "") => Object.fromEntries([...t.matchAll(/^\s*([\w.]+)=(.*)$/gm)].map((m) => [m[1], m[2].trim()]));

// ---------- what is on it when it is new ----------

const SDK = { 9: 28, 10: 29, 11: 30, 12: 31, 13: 33, 14: 34, 15: 35, 16: 36 };
export const prop = (id, name, ver) => note(`# begin build properties\nro.build.id=${id}\nro.build.display.id=${name}\nro.build.version.release=${ver}\n${SDK[ver] ? `ro.build.version.sdk=${SDK[ver]}\n` : ""}ro.product.device=tulip\nro.product.model=Redmi Note 6 Pro\nro.product.cpu.abi=arm64-v8a\n`);
export const STOCK = {
  "build.prop": prop("stock", "Stock", 9), "framework/framework.jar": file(31 * MB), "framework/services.jar": file(22 * MB), [UI]: file(48 * MB), "priv-app/Settings/Settings.apk": file(41 * MB), [ADS]: file(212 * MB),
  "app/Photos/Photos.apk": file(64 * MB), "app/Notes/Notes.apk": file(18 * MB), "app/Games/NobodyAskedForThis.apk": file(655 * MB), "lib64/libandroid_runtime.so": file(2 * MB), [ANIM]: file(6 * MB),
};
export const CUSTOM = {
  "build.prop": prop("custom", "Custom ROM", 12), "framework/framework.jar": file(38 * MB), "framework/services.jar": file(27 * MB), [UI]: file(44 * MB), "priv-app/Settings/Settings.apk": file(52 * MB),
  "app/Photos/Photos.apk": file(58 * MB), "app/Notes/Notes.apk": file(12 * MB), "lib64/libandroid_runtime.so": file(3 * MB), [ANIM]: file(4 * MB, { anim: "XELXEN" }),
};
export const DATA = {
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
  ["patch.sh", note(`#!/sbin/sh
# Copies the boot image, patches the copy, and writes it back.
BOOT=${DEV}boot
IMG=/tmp/boot.img
set -e
trap 'rm -f $IMG' EXIT
dd if=$BOOT of=$IMG
if patchboot --test $IMG; then
  echo "It has root already"
else
  patchboot --root $IMG
  dd if=$IMG of=$BOOT
fi
`)],
]);
export const ZIPS = {
  "custom-rom-12-tulip.zip": file(214 * MB, { zip: rom("tulip", "custom", "Custom ROM", 12, CUSTOM, "4.4.302-tulip"), says: "A different Android, made by people like me. It replaces the system the phone came with." }),
  "root.zip": file(6 * MB, { zip: root, says: "Root is full control over your own phone. This adds it." }),
  "stock-9-tulip.zip": file(998 * MB, { zip: rom("tulip", "stock", "Stock", 9, STOCK, "4.4.153-perf"), says: "The system it came with, ads included." }),
  "rom-for-whyred.zip": file(1.3 * GB, { zip: rom("whyred", "whyred", "Some other ROM", 11, CUSTOM, "4.4.205"), says: "This one is for a different phone. A good installer checks." }),
};
export const NAMES = { boot: "Boot", system: "System", data: "Data", cache: "Cache", media: "Internal storage", sd: "SD card" };
export const ROOM = { system: 3 * GB, data: 51 * GB, cache: 256 * MB, sd: 32 * GB, tmp: 1 * GB, ram: 1 * GB };
export const WHY = {
  boot: "There’s no boot image, so it can’t get past the logo. This is fastboot, the last thing that always works.",
  none: "There’s no system left to start, so you’re back in the recovery. Install one, or restore a backup.",
  kernel: "It can’t finish starting: the kernel and the system don’t match. Install a whole ROM, or restore both from one backup.",
  core: "It can’t finish starting: a part of Android itself is missing. Install a ROM, or restore a backup.",
  data: "Stuck: the new system can’t read the old one’s data. Everybody forgets this once. Do a factory reset, then reboot.",
};

// ---------- zips ----------

const DULL = /\.(apk|jar|so|png|jpe?g|webp|gif|img|dat|br|ko|gz|xz|lz4|bz2|zip|ttf|otf|ogg|mp3|mp4|wav|dex|odex|vdex|art|oat|p7s|rsa|bin|pb)$|(^|\/)(system|product|vendor)\//i;
/** What is in a zip. Only the list, the small texts, and the kernel’s name are read, so it can be as big as it wants. */
export async function unzip(blob) {
  const view = async (a, b) => new DataView(await blob.slice(a, b).arrayBuffer()), end = await view(Math.max(0, blob.size - 65557), blob.size); let e = end.byteLength - 22;
  while (e >= 0 && end.getUint32(e, true) !== 0x06054b50) e--;
  if (e < 0) throw new Error("That isn’t a zip file.");
  const at = end.getUint32(e + 16, true), dir = await view(at, at + end.getUint32(e + 12, true)), out = new Map(), utf = new TextDecoder(); let read = 0;
  for (let p = 0; p + 46 <= dir.byteLength && dir.getUint32(p, true) === 0x02014b50; ) {
    const how = dir.getUint16(p + 10, true), packed = dir.getUint32(p + 20, true), n = dir.getUint32(p + 24, true), len = dir.getUint16(p + 28, true), from = dir.getUint32(p + 42, true), name = utf.decode(new Uint8Array(dir.buffer, p + 46, len));
    p += 46 + len + dir.getUint16(p + 30, true) + dir.getUint16(p + 32, true);
    if (name.endsWith("/")) continue;
    const q = file(n); out.set(name, q);
    const plain = async () => { const h = await view(from, from + 30), s = from + 30 + h.getUint16(26, true) + h.getUint16(28, true), raw = blob.slice(s, s + packed); return how === 8 ? raw.stream().pipeThrough(new DecompressionStream("deflate-raw")) : raw.stream(); };
    const k = n < 1.5e8 && /^(.*\/)?(z?Image[^/]*|kernel|boot\.img)$/.test(name) && (await version(await plain()).catch(() => "")); if (k) q.kernel = k;
    else if (n < 3e5 && read < 4e6 && (/(updater-script|update-binary|\/metadata|build\.prop)$/.test(name) || !DULL.test(name))) { const t = await new Response(await plain()).text(); read += n; if (!t.slice(0, 4000).includes("\0")) q.t = t; }
  }
  if (!out.size) throw new RangeError("nothing in it");
  return out;
}

/** The version of the kernel in a kernel or boot image. It is a text in the middle of it, and it is often packed once more. */
async function version(stream) {
  let was = "", first = true; const ascii = new TextDecoder("latin1");
  for (const r = stream.getReader(); ; ) {
    const { done, value } = await r.read(); if (done) return ""; let v = value, at = -1;
    if (first) { first = false; const page = v[0] === 0x41 && v[1] === 0x4e ? v[36] | (v[37] << 8) : 0; at = v[page] === 0x1f && v[page + 1] === 0x8b ? page : -1; }
    if (at >= 0) { // the rest of the stream, unpacked. It is cut off when the name is found, or where the packed part ends
      const pack = new DecompressionStream("gzip"), w = pack.writable.getWriter(), feed = (async () => { await w.write(v.subarray(at)); for (;;) { const q = await r.read(); if (q.done) break; await w.write(q.value); } await w.close(); })(); feed.catch(() => {}); return version(pack.readable);
    }
    const s = was + ascii.decode(v), m = s.match(/Linux version (\d[\w.+-]*)[ \0]/); if (m) { r.cancel().catch(() => {}); return m[1]; } was = s.slice(-200);
  }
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

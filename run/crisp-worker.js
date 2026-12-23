// Runs the real Crisp interpreter (Go, compiled to WebAssembly) off the main
// thread, so a runaway loop can be killed without freezing the page.
importScripts("wasm_exec.js");

let out = "";
const dec = new TextDecoder();
self.fs.writeSync = (fd, buf) => {
  if (out.length < 20000) out += dec.decode(buf);
  return buf.length;
};
self.fs.write = (fd, buf, off, len, pos, cb) => {
  self.fs.writeSync(fd, buf);
  cb(null, len);
};

const ready = (async () => {
  const res = await fetch("crisp.wasm.gz");
  if (!res.ok) throw new Error("crisp.wasm.gz: " + res.status);
  let bytes = new Uint8Array(await res.arrayBuffer());
  // Some servers decode .gz for us. Only decompress if it still is gzip.
  if (bytes[0] === 0x1f && bytes[1] === 0x8b) {
    const s = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"));
    bytes = new Uint8Array(await new Response(s).arrayBuffer());
  }
  const go = new Go();
  const { instance } = await WebAssembly.instantiate(bytes, go.importObject);
  go.run(instance);
})();

ready.then(() => postMessage({ ready: true }), (e) => postMessage({ fail: String(e) }));

onmessage = async ({ data }) => {
  await ready;
  const parsed = JSON.parse(self.crispParse(data.src));
  let result = "", ms = 0;
  out = "";
  if (!parsed.errors || !parsed.errors.length) {
    postMessage({ id: data.id, parsed });
    const t = performance.now();
    result = self.crispRun(data.src);
    ms = performance.now() - t;
  }
  postMessage({ id: data.id, parsed, out, result, ms, done: true });
};

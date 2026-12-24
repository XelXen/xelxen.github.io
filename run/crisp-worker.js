// Runs the real Crisp interpreter (Go, compiled to WebAssembly) off the main
// thread, so a program that never ends can be stopped without freezing the page.
importScripts("wasm_exec.js?v=5");

let module, running, out = "", told = 0, later = 0;

const tell = () => { later = 0; told = performance.now(); postMessage({ id: running.id, out }); };
self.crispPrint = (s) => {
  if (out.length < 20000) out += s;
  if (!running) return;
  // Not after every line. The timer is for programs that print and then sleep.
  if (performance.now() - told > 250) { clearTimeout(later); tell(); } else later ||= setTimeout(tell, 250);
};

const finish = (result) => {
  if (!running) return;
  clearTimeout(later); later = 0;
  postMessage({ id: running.id, parsed: running.parsed, out, result, ms: performance.now() - running.from, done: true });
  running = null;
};

async function load() {
  const res = await fetch("crisp.wasm.gz?v=5");
  if (!res.ok) throw new Error("crisp.wasm.gz: " + res.status);
  let bytes = new Uint8Array(await res.arrayBuffer());
  // Some servers decode .gz for us. Only decompress if it still is gzip.
  if (bytes[0] === 0x1f && bytes[1] === 0x8b) {
    const s = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"));
    bytes = new Uint8Array(await new Response(s).arrayBuffer());
  }
  return WebAssembly.compile(bytes);
}

// exit() ends the interpreter, and so does a program that nests more calls than
// fit on the browser's stack. The next program gets a new one.
let alive;
async function start() {
  const go = new Go(), resume = go._resume.bind(go);
  let over = false;
  const gone = (result) => {
    if (over) return;
    over = true; alive = start(); finish(result);
  };
  go.exit = (code) => gone(code ? "exit " + code : "");
  go._resume = () => {
    try { resume(); } catch (e) {
      go.exited = true;
      gone(e instanceof RangeError || /recursion/.test(e.message) ? "ERROR: stack overflow (recursion too deep?)" : "ERROR: " + e.message);
    }
  };
  go.run(await WebAssembly.instantiate(module, go.importObject));
}

onmessage = async ({ data }) => {
  if (!data.src && data.src !== "") {
    try {
      module = data.module ?? await load();
      await (alive = start());
      postMessage({ ready: true, module });
    } catch (e) { postMessage({ fail: String(e) }); }
    return;
  }
  await alive;
  const parsed = JSON.parse(self.crispParse(data.src));
  running = { id: data.id, parsed, from: performance.now() };
  out = ""; told = running.from;
  postMessage({ id: data.id, parsed });
  if (parsed.errors?.length) finish("");
  else self.crispRun(data.src, finish);
};

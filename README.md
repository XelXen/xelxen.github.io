# xelxen.github.io

Two static sites with no build step. GitHub Pages serves the files as they are.

| Path | For | What it is |
| --- | --- | --- |
| `/` | Techies | One continuous zoom down the stack, from people to metal |
| `/sainaman/` | Everyone else | A 3D portfolio where everything comes apart |

To run it locally, serve the folder over HTTP. ES modules and WebAssembly don't load from `file://`.

```sh
npx serve .
```

## Main site

| File | Role |
| --- | --- |
| `index.html` | All the text. It reads as a normal page without JavaScript |
| `style.css` | Layout, black and white |
| `zoom.js` | Turns scroll position into zoom, and loops the bottom back to the top |
| `levels.js` | What each level does |
| `run/x86.js` | An x86-64 interpreter, just big enough to boot BlackBoldOS |
| `run/blackboldos.elf` | The kernel itself |
| `run/memmap.js` | The memory map the bootloader reported under QEMU |
| `run/crisp.wasm.gz` | The Crisp interpreter, compiled from Go |
| `run/crisp-worker.js` | Runs Crisp off the main thread |
| `run/wasm_exec.js` | Go's own WebAssembly loader |
| `run/crisp_wasm.go.txt` | The browser entry point for Crisp |

To update Crisp, take a copy of the [Crisp source](https://github.com/XelXen/crisp), replace its `main.go` with `run/crisp_wasm.go.txt`, then:

```sh
GOOS=js GOARCH=wasm go build -trimpath -ldflags="-s -w" -o crisp.wasm .
gzip -9 crisp.wasm
```

`wasm_exec.js` has to come from the same Go version.

## Portfolio

| File | Role |
| --- | --- |
| `sainaman/index.html` | All the text, including every project |
| `sainaman/style.css` | Layout and colour |
| `sainaman/js/main.js` | Scroll, dragging, buttons, the project sheet, links like `#crisp` |
| `sainaman/js/stage.js` | Camera, lights, and fitting each model to its place on the page |
| `sainaman/js/kit.js` | Shapes and parts, and `Assembly`, which moves many parts in one draw call |
| `sainaman/js/name.js` | The name with opening letters |
| `sainaman/js/story.js` | The six objects in the story |
| `sainaman/js/things.js` | The small objects in the work grid |
| `sainaman/js/glyphs.js` | Letter outlines from Rubik Black |
| `sainaman/js/three.js` | three.js, cut down to what the page uses and minified |

Without WebGL 2 or JavaScript, the portfolio is a plain page with the same text. With reduced motion turned on, objects open and close without animating.

### Add a project

1. Add an `<li class="thing">` to `sainaman/index.html`, with a new `id` and its `data-tags`.
2. Add a model with the same `id` at the end of `MAKE` in `sainaman/js/things.js`.
3. Update the count in the "more things to open" heading.
4. If it belongs on the main site, add a row to the table under Everything in `index.html`.

## Older files

`nodes.js` and `script.js` belong to the previous version of the main site. Nothing loads them.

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

Browsers can keep an old copy of a file for ten minutes after an update, and the new page with old styles looks broken. So the main site loads all of its files with a number, like `style.css?v=5`. When you change one of them, raise the number everywhere:

```sh
sed -i 's/?v=5/?v=6/g' index.html zoom.js levels.js run/*.js
```

The portfolio does the same with its own number:

```sh
sed -i 's/?v=2"/?v=3"/g' sainaman/index.html sainaman/js/*.js
```

## Main site

| File | Role |
| --- | --- |
| `index.html` | All the text. It reads as a normal page without JavaScript |
| `style.css` | Layout, black and white |
| `zoom.js` | Turns scroll position into zoom, and loops the bottom back to the top |
| `levels.js` | What each level does |
| `run/x64.js` | An x86-64 processor. It translates machine code into WebAssembly while it runs |
| `run/pc.js` | The computer around it: memory, screen, keyboard, serial port, clock and disk. Also does what Limine does before a kernel starts |
| `run/pc-worker.js` | Runs that computer off the main thread. Gets back what has left its screen, for whoever scrolls |
| `run/console.js` | The page's end of it: puts the screen on a canvas, sends the keys, knows what a wheel and a finger want, and fills the display |
| `run/blackboldos.elf.gz` | The kernel of BlackBoldOS 0.2 |
| `run/disk.img.gz` | Its disk with all programs, 16 MB before packing |
| `run/disk/` | The files that are only on this disk |
| `run/crisp.wasm.gz` | The interpreter of Crisp 0.2, compiled from Go |
| `run/crisp-worker.js` | Runs Crisp off the main thread |
| `run/wasm_exec.js` | Go's own WebAssembly loader |
| `run/crisp_wasm.go.txt` | The browser entry point for Crisp |

### Update Crisp

Take a copy of the [Crisp source](https://github.com/XelXen/crisp) and replace its `main.go` with `run/crisp_wasm.go.txt`. `SITE` is the path to this folder:

```sh
GOOS=js GOARCH=wasm go build -trimpath -ldflags="-s -w" -o crisp.wasm .
gzip -9nc crisp.wasm > $SITE/run/crisp.wasm.gz
```

`wasm_exec.js` has to come from the same Go version.

### Update BlackBoldOS

In a copy of the [BlackBoldOS source](https://github.com/XelXen/BlackBoldOS), newer than v0.2: full screen needs a system that takes a new size while it runs, and the "Zoom in" button needs `dive`. `DISK` is the path to its disk tool, `target/<your rust host>/release/disk`:

```sh
# or the names of folders on your computer end up in its error messages
export CARGO_TARGET_X86_64_UNKNOWN_NONE_RUSTFLAGS="--remap-path-prefix=$(rustc --print sysroot)/lib/rustlib/src/rust=/rust"
python scripts/build.py
gzip -9nc esp/boot/blackboldos.elf > $SITE/run/blackboldos.elf.gz
$DISK create site.img 16
$DISK sync site.img target/disk
$DISK add site.img rootfs
$DISK add site.img $SITE/run/disk
gzip -9nc site.img > $SITE/run/disk.img.gz
```

The version in the text about the kernel in `index.html` has to be changed by hand.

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
| `sainaman/js/recovery.js` | The phone in the story: its storage, the recovery, Android, every screen, and the programs that only a phone has |
| `sainaman/js/rom.js` | What is on that phone when it is new, and how to read a zip and its updater-script |
| `sainaman/js/sh.js` | Its shell |
| `sainaman/js/tools.js` | The programs that any shell needs, such as `ls`, `grep`, and `awk` |
| `sainaman/js/term.js` | Its terminal and its text editor |
| `sainaman/js/phone.js` | Using it: picking it up, the buttons on its side, the keyboard, and full screen in a small window |
| `sainaman/js/things.js` | The small objects in the work grid, and four that are only on the timeline |
| `sainaman/js/tape.js` | The tape measure that rolls out the timeline |
| `sainaman/js/glyphs.js` | Letter outlines from Rubik Black |
| `sainaman/js/three.js` | three.js, cut down to what the page uses and minified |
| `sainaman/share.jpg` | The picture that apps show with a link to the portfolio |
| `sainaman/icon.png` | The icon on a phone's home screen |

Without WebGL 2 or JavaScript, the portfolio is a plain page with the same text. With reduced motion turned on, objects open and close without animating.

### The phone

The recovery in the story works on a made-up phone. Its zips, apps, and files are in `sainaman/js/rom.js`, under "what is on it when it is new". Installing a zip runs the installer inside it. That is either an updater-script, which can use the functions in `F` in `recovery.js`, or a shell script. A visitor's own zip is read in the browser and never sent anywhere.

The buttons on its side depend on what is running. In Android they change the volume, turn the screen off, and open the power menu when Power is held. In the recovery and in fastboot they move and choose, because a phone may have no touch there.

The shell is written for this page. It has the language of `sh`, and most of what bash adds to it. To add a program, put a function with its name in `TOOLS` in `tools.js`, or in `PHONE` in `recovery.js` if it needs the phone. It gets its arguments and a context, and returns what it prints or its exit status.

### Add a project

1. Add an `<li class="thing">` to `sainaman/index.html`, with a new `id` and its `data-tags`.
2. Add a model with the same `id` at the end of `MAKE` in `sainaman/js/things.js`.
3. Update the count in the "more things to open" heading, and in the description at the top of the file.
4. Add an `<li>` to the timeline in the same file, at its date. `data-model` is the `id` from step 1, and the link points to it.
5. If it belongs on the main site, add a row to the table under Everything in `index.html`.

## Older files

`nodes.js` and `script.js` belong to the previous version of the main site. Nothing loads them.

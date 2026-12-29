// Fold the built site into ONE self-contained HTML file.
//
//   pnpm package:onefile        -> dist/broadway-and-wall.html
//
// This is the desktop app's page: the Godot window's web view loads it
// (prototypes/street-block/tools/export-shell-godot.sh copies it to ui/index.html).
// A Vite build is a set of files with absolute asset paths, which a file:// URL
// cannot open; inlining the CSS and the module makes the page one document.
//
// THE ONE TRAP, and it cost a build that came out three times too big. String
// replacement in JS treats `$&`, `$'` and `$\`` in the REPLACEMENT as capture
// references, and a 2.8 MB minified bundle is full of them — `$'` alone splices
// in everything after the match, so the file inflated 2.95 MB -> 9.16 MB with no
// error anywhere. Pass a function as the replacement and none of it is parsed.
import { readFileSync, writeFileSync, readdirSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const APP = join(dirname(fileURLToPath(import.meta.url)), "..");
const DIST = join(APP, "dist");
const ASSETS = join(DIST, "assets");

if (!existsSync(join(DIST, "index.html"))) {
  console.error("No dist/ build found — run `pnpm build` first.");
  process.exit(1);
}

const js = readdirSync(ASSETS).filter((f) => f.endsWith(".js"));
const css = readdirSync(ASSETS).filter((f) => f.endsWith(".css"));
// A code-split build would put more than one of either here, and silently
// inlining the first would ship a game missing half of itself.
if (js.length !== 1 || css.length !== 1) {
  console.error(`Expected exactly one JS and one CSS chunk, found ${js.length} and ${css.length}.`);
  console.error("The build has started code-splitting; this script needs to inline all of them.");
  process.exit(1);
}

let jsSrc = readFileSync(join(ASSETS, js[0]), "utf8");
// The bundled typefaces (ui/system/fonts.css) come out of vite as separate
// woff2 files; a file:// page cannot fetch them, so they ride inside the CSS.
const FONT_MIME = { woff2: "font/woff2", woff: "font/woff" };
const cssSrc = readFileSync(join(ASSETS, css[0]), "utf8").replace(
  /url\(\s*["']?\/assets\/([^"')]+\.(woff2?))["']?\s*\)/g,
  (_m, file, ext) => `url(data:${FONT_MIME[ext]};base64,${readFileSync(join(ASSETS, file)).toString("base64")})`,
);
if (/url\(\s*["']?\/assets\//.test(cssSrc)) {
  console.error("A url(/assets/…) reference survived inlining in the CSS; the file would need the network.");
  process.exit(1);
}

// Vite's single chunk is already a closed IIFE (no import/export). Ship it as a
// classic script — not type=module — so double-clicking the file works in
// Chromium/Safari/Firefox. Module scripts from file:// are what made the zip
// launchers necessary in the first place; this file exists to avoid that.
// `import.meta` is a SyntaxError in a classic script — one occurrence and the
// whole bundle refuses to parse, which is a blank page. Vite leaves
// `new URL(asset, import.meta.url)` in the chunk (src/citygen/manhattan.mjs);
// in this file the page itself is the base, and the plat it points at is read
// from the inline block below rather than fetched.
jsSrc = jsSrc.replace(/import\.meta\.url/g, "document.baseURI")
  // ...and Vite's preload helper probes `import.meta.resolve`, absent here.
  .replace(/import\.meta\.resolve/g, "(void 0)");
if (/import\.meta\b/.test(jsSrc)) {
  console.error("JS chunk still uses import.meta; cannot inline as a classic script.");
  process.exit(1);
}
if (/\b(?:import|export)\b/.test(jsSrc.slice(0, 2000)) || /\bexport\b/.test(jsSrc.slice(-500))) {
  console.error("JS chunk still has import/export; cannot inline as a classic script.");
  process.exit(1);
}

let html = readFileSync(join(DIST, "index.html"), "utf8");
html = html.replace(/<script type="module"[^>]*src="[^"]*"><\/script>/, "");
html = html.replace(/<link rel="stylesheet"[^>]*>/, () => `<style>${cssSrc}</style>`);
// MANHATTAN'S PLAT. The bundle asks for it by URL (src/citygen/manhattan.mjs),
// which a file:// page cannot fetch, so it rides in the document as a JSON
// data block the loader reads first. `</` is escaped so no string in it can
// close the script element; `<\/` is still the same JSON.
const plats = readdirSync(ASSETS).filter((f) => /^manhattan-plat.*\.json$/.test(f));
if (plats.length !== 1) {
  console.error(`Expected one manhattan-plat JSON asset, found ${plats.length}.`);
  process.exit(1);
}
const platSrc = readFileSync(join(ASSETS, plats[0]), "utf8").replace(/<\//g, "<\\/");
// The script goes last, after #root exists in the document.
html = html.replace("</body>", () =>
  `<script type="application/json" id="bw-manhattan-plat">${platSrc}</script><script>${jsSrc}</script></body>`);

// WHAT IS NOT OURS, WITH ITS LICENCE: the typeface and the icon shapes ride inside the page, so their terms do too.
const licences = ["node_modules/@fontsource-variable/inter/LICENSE", "src/ui/kit/lucide-LICENSE.txt"]
  .map((f) => readFileSync(join(DIST, "..", f), "utf8").replace(/--+/g, "-").trim());
html = html.replace("</body>", () => `<!--\nInter, the typeface\n${licences[0]}\n\nLucide, the icons\n${licences[1]}\n--></body>`);

// Nothing may still be pointing at /assets — that is the whole point of the file.
if (/(?:src|href)="\/assets\//.test(html)) {
  console.error("An /assets/ reference survived inlining; the file would need the network.");
  process.exit(1);
}

const out = join(DIST, "broadway-and-wall.html");
writeFileSync(out, html);
const mb = (Buffer.byteLength(html) / 1e6).toFixed(2);
console.log(`  dist/broadway-and-wall.html   ${mb} MB   self-contained, opens from file://`);

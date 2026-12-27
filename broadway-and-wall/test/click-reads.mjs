// A CLICK DOES NOT ACT ON AN ANSWER THAT HAS NOT COME. In the desktop app the engine answers a screen's read a moment
// after it is first asked, and until then the read gives an empty value. Drawn, that is a flicker; kept by a click or by a
// useState's first value it stays: a whole firm for $0, a goal due in month 0, a counter opened at $0 (Dec 2026).
// So no read of the engine is called straight from a click, a useState or an effect. Inside one it goes through
// readThen, settleReads or withReadStatus (src/state/nativeReads.ts).
//
//   node test/click-reads.mjs
import { readFileSync, readdirSync } from "node:fs";
import ts from "typescript";

// what is already on the screen when it is asked, or is asked again on every draw
const FINE = new Set(["src/ui/panels/PortfolioPage.tsx onFundBook", "src/godot/HoverCard.tsx resolveRec"]);
const WAITS = /^(settleReads|withReadStatus|readThen|once)$/;
const KEEPS = /^((window\.)?setTimeout|useState|useEffect|useRef)$/;

const reads = new Set();
for (const f of readdirSync("src/iface/gen"))
  for (const m of readFileSync("src/iface/gen/" + f, "utf8").matchAll(/via\("(\w+)",\s*\{"ret":"read"/g)) reads.add(m[1]);
const files = (dir) => readdirSync(dir, { withFileTypes: true }).flatMap((e) => e.isDirectory() ? files(`${dir}/${e.name}`) : /\.tsx$/.test(e.name) ? [`${dir}/${e.name}`] : []);

/** Where the call sits: "waits" for the engine, or the click or hook that would keep its first answer. */
function held(node) {
  for (let p = node; p.parent; p = p.parent) {
    const q = p.parent;
    if (ts.isCallExpression(q) && q.arguments.includes(p)) {
      const name = q.expression.getText();
      if (WAITS.test(name)) return null;
      if (KEEPS.test(name)) return name;
    }
    if (ts.isJsxAttribute(q) && /^on[A-Z]/.test(q.name.getText())) return q.name.getText();
  }
  return null;
}
export function faults(file, text) {
  const src = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX), names = new Map(), out = [];
  for (const n of src.statements)
    if (ts.isImportDeclaration(n) && /iface\/gen/.test(n.moduleSpecifier.text))
      for (const e of n.importClause?.namedBindings?.elements ?? []) { const of = (e.propertyName ?? e.name).text; if (reads.has(of)) names.set(e.name.text, of); }
  const walk = (n) => {
    if (ts.isCallExpression(n) && ts.isIdentifier(n.expression) && names.has(n.expression.text)) {
      const by = held(n), of = names.get(n.expression.text);
      if (by && !FINE.has(`${file} ${of}`)) out.push(`${file}:${src.getLineAndCharacterOfPosition(n.getStart()).line + 1} ${of} in ${by}`);
    }
    n.forEachChild(walk);
  };
  if (names.size) walk(src);
  return out;
}

// the check sees the fault it is here for
const bad = `import { takePrivateTerms } from "@/iface/gen/takeprivate"; const A = () => <button onClick={() => set(takePrivateTerms(g, p, q, 1, "debt"))} />;`;
if (!reads.has("takePrivateTerms") || faults("bad.tsx", bad).length !== 1) { console.log("click-reads: FAIL, the check does not see the fault it is for"); process.exit(1); }
if (faults("good.tsx", bad.replace("set(takePrivateTerms(g, p, q, 1, \"debt\"))", "readThen(() => takePrivateTerms(g, p, q, 1, \"debt\"), set)")).length) { console.log("click-reads: FAIL, readThen is refused"); process.exit(1); }
const found = [...files("src/ui"), ...files("src/godot")].flatMap((f) => faults(f, readFileSync(f, "utf8")));
console.log(found.length ? `click-reads: FAIL, the engine's first answer is an empty one here (use readThen, src/state/nativeReads.ts):\n  ${found.join("\n  ")}` : "click-reads: OK");
process.exit(found.length ? 1 : 0);

// Two builds, one career. See LATE_MONTHS.md. From broadway-and-wall/:
//   node tools/late-months.mjs prepare DIR BASE
//   node tools/late-months.mjs compare DIR BASE NEW [runs] [years,comma,separated]
//   node tools/late-months.mjs books DIR BASE
//   node tools/late-months.mjs stress DIR BASE NEW [runs] [years,comma,separated]
// BASE and NEW are month-bench binaries with the career subcommand. A checkpoint
// belongs to the beginning of a year. Include all twelve months, even January.
// BW_LANES fixes the width, and LATE_LIMIT sets the permitted fractional slowdown.
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { resolve, join } from "node:path";
import { fileURLToPath } from "node:url";

const [action, folder, before, after, repeat = "2", selected] = process.argv.slice(2);
const all = [1, 5, 10, 15, 20, 25, 30, 40, 50, 100];
const stress = action === "books" || action === "stress";
const defaults = stress ? [3, 25, 50, 100] : all;
const years = selected ? selected.split(",").map(Number) : defaults;
const runs = Number(repeat), limit = Number(process.env.LATE_LIMIT ?? 0.1);
if (!folder || !before || !(["prepare", "books"].includes(action) || ["compare", "stress"].includes(action) && after)
    || !Number.isSafeInteger(runs) || runs < 1 || !years.every(y => defaults.includes(y))
    || !Number.isFinite(limit) || limit < 0) {
  throw Error("late-months.mjs (prepare|books) DIR BASE | (compare|stress) DIR BASE NEW [runs] [years]");
}
const dir = resolve(folder);
const env = { ...process.env, BW_LANES: process.env.BW_LANES ?? "4" };
const play = (bin, root, ...args) => execFileSync(resolve(bin), ["career", root, ...args.map(String)], {
  env, encoding: "utf8", maxBuffer: 64 << 20,
}).trim().split("\n").map(line => JSON.parse(line));

const book = year => join(dir, "book" + year);
if (action === "books") {
  for (const year of years) {
    execFileSync(resolve(before), ["book", dir, String(12 * (year - 2)), book(year)], { env, stdio: "inherit" });
  }
} else if (action === "prepare") {
  // A fresh folder keeps us from benchmarking checkpoints from another town.
  mkdirSync(dir);
  execFileSync(process.execPath, [fileURLToPath(new URL("month-bench.mjs", import.meta.url)), dir], { stdio: "inherit" });
  execFileSync(resolve(before), ["new", dir], { env, stdio: "inherit" });
  const starts = all.slice(1).map(year => 12 * (year - 1));
  const rows = play(before, dir, 0, 1200, "--save", [...starts, 12, 276, 576, 1176, 1200].join(","), "--steps");
  writeFileSync(join(dir, "career.json"), JSON.stringify(rows));
  console.log("Observer restarts at months", rows.filter(r => r.restart).map(r => r.month));
} else {
  const mean = xs => xs.reduce((s, x) => s + x, 0) / xs.length;
  const summary = rows => {
    const times = rows.map(r => r.run).sort((a,b) => a - b);
    const n = times.length / 2;
    const avg = k => mean(rows.map(r => r[k]));
    return { mean: mean(times), median: (times[n-1] + times[n]) / 2, worst: times.at(-1),
      rssMiB: rows.every(r => r.rssKiB != null) ? avg("rssKiB") / 1024 : null,
      cores: rows.every(r => r.cpuMs != null) ? avg("cpuMs") / mean(times) : null,
      stop: avg("stop"), copy: avg("copy"), serialize: avg("serialize"), take: avg("take"), bytes: avg("bytes") };
  };
  console.log("Year  build   mean  median  worst  RSS MiB  copy  write  take  size MB   (ms)");
  const results = [], fails = [];
  for (const year of years) {
    const start = (year - 1) * 12, pair = [[], []];
    let reference;
    for (let i = 0; i < runs; i++) {
      // Reverse order on alternate runs. Fresh processes give each build the
      // same allocator history. Keep the per-step detail for later diagnosis.
      for (const side of i % 2 ? [1,0] : [0,1]) {
        const rows = play([before, after][side], stress ? book(year) : dir, start, start + 12, "--steps");
        if (rows.length !== 12) throw Error("incomplete year " + year);
        reference ??= rows;
        for (const [j, r] of rows.entries()) {
          if (r.month !== start + j + 1 || !r.fp || !r.wireFp || r.fp !== reference[j].fp || r.wireFp !== reference[j].wireFp || r.restart !== reference[j].restart)
            throw Error("Different state at month " + r.month);
        }
        pair[side].push(...rows);
      }
    }
    const [base, next] = pair.map(summary);
    for (const [label, s] of [["base", base], ["new ", next]]) {
      const cells = [s.mean, s.median, s.worst, s.rssMiB, s.copy, s.serialize, s.take, s.bytes / 1e6];
      console.log(String(year).padStart(4), label, cells.map(x => x == null ? "    n/a" : x.toFixed(1).padStart(7)).join(" "));
    }
    results.push({ year, base, next, months: pair });
    if (next.mean > (1 + limit) * base.mean || (stress && next.worst > (1 + limit) * base.worst)) fails.push(year);
    writeFileSync(join(dir, action + "-" + env.BW_LANES + ".json"), JSON.stringify({ lanes:env.BW_LANES, runs, results }));
  }
  if (fails.length) throw Error("Over " + 100 * limit + "% slower in year(s) " + fails.join(", "));
}

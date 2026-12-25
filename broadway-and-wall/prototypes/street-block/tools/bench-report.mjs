#!/usr/bin/env node
// The PC benchmark's results as tables (markdown), from the folder tools/bench.ps1 wrote (unzipped):
//   node tools/bench-report.mjs <bench-folder> [> tables.md]
// Reads every <run>.json (godot/bench.gd + src/godot/bench.ts), its <run>.samples.csv (Windows' memory, CPU and
// GPU readings) and its <run>.log (the build lines), and pc.json.
import { readFileSync, readdirSync, existsSync } from "node:fs";
import { join } from "node:path";

const dir = process.argv[2];
if (!dir) { console.error("usage: node tools/bench-report.mjs <bench-folder>"); process.exit(1); }
const f1 = (x) => (x == null || Number.isNaN(x) ? "—" : Number(x).toFixed(1));
const f0 = (x) => (x == null || Number.isNaN(x) ? "—" : Math.round(Number(x)).toLocaleString("en-US"));
const row = (cells) => `| ${cells.join(" | ")} |`;
const table = (head, rows) => [row(head), row(head.map(() => "---")), ...rows.map(row)].join("\n");
const out = [];
const say = (s = "") => out.push(s);

if (existsSync(join(dir, "pc.json"))) {
  const pc = JSON.parse(readFileSync(join(dir, "pc.json"), "utf8").replace(/^﻿/, ""));
  say("## This PC"); say("```"); say(JSON.stringify(pc, null, 2)); say("```"); say();
}
if (existsSync(join(dir, "launcher.json"))) {
  const l = JSON.parse(readFileSync(join(dir, "launcher.json"), "utf8").replace(/^\uFEFF/, ""));
  const off = (l.runs ?? []).filter((r) => r.page_memory_setting === "off").map((r) => r.name);
  if (off.length) { say(`**Without the page's memory setting (run as administrator, or dropped by WebView2): ${off.join(", ")}. Its web view memory and any loss of the click part do not stand for an ordinary run.**`); say(); }
  say("## Parts"); say(); say(table(["part", "result"], Object.entries(l.parts).map(([k, v]) => [k, l.first_try_failed?.[k] ? `${v}, on the second try (first: ${l.first_try_failed[k]})` : v]))); say();
}

const csv = (p) => {
  if (!existsSync(p)) return [];
  const [h, ...ls] = readFileSync(p, "utf8").replace(/^﻿/, "").trim().split(/\r?\n/);
  const k = h.split(",");
  return ls.map((l) => Object.fromEntries(l.split(",").map((v, i) => [k[i], v === "" ? null : Number(v)])));
};
/** the long frames of each stretch: how many, whether they keep a rhythm, and what took longer in them (bench.gd _stalls) */
const longFrames = (head, rows) => table([...head, "long frames", "median frame ms", "they come", "what grew in them, ms"], rows.map(([cells, g]) => {
  const s = g.stalls;
  return [...cells, s.long_frames, f1(s.median_ms), s.every_s == null ? `${s.times} times` : s.steady ? `**steadily, every ${s.every_s} s**` : `about every ${s.every_s} s, not steadily`,
    [...(s.grew ?? []).map(([n, d]) => `${n} +${d}`), ...(s.scripts_grew_ms >= 0.3 ? [`scripts +${s.scripts_grew_ms}`] : [])].join(", ") || "nothing timed"];
}));
// Windows' readings over a stretch of the run (unix ms)
const over = (S, a, b) => {
  const xs = S.filter((r) => r.unix_ms >= a && r.unix_ms <= b);
  if (!xs.length) return null;
  const avg = (k) => xs.reduce((t, r) => t + (r[k] ?? 0), 0) / xs.length;
  const max = (k) => Math.max(...xs.map((r) => r[k] ?? 0));
  return { gpu: avg("gpu_util_pct"), gpuMax: max("gpu_util_pct"), game: avg("game_cpu_pct"), web: avg("webview_cpu_pct"), sys: avg("sys_cpu_pct"),
    gameMb: max("game_private_mb"), webMb: max("webview_private_mb"), gpuMb: max("gpu_mem_mb") };
};

for (const fn of readdirSync(dir).filter((f) => f.endsWith(".json") && f !== "pc.json" && f !== "launcher.json").sort()) {
  const name = fn.replace(/\.json$/, "");
  const R = JSON.parse(readFileSync(join(dir, fn), "utf8"));
  const S = csv(join(dir, `${name}.samples.csv`));
  const t0 = R.started_unix * 1000;
  const win = (seg) => (seg ? over(S, t0 + seg.start_ms, t0 + seg.end_ms) : null);
  const P = R.page ?? {};
  say(`# ${name}`); say();
  say(`Godot ${R.system?.godot}, ${R.system?.gpu} (${R.system?.gpu_api}), ${R.system?.cpu}, window ${R.system?.window?.join("x")} on ${R.system?.screen?.join("x")} @ ${f0(R.system?.refresh_hz)} Hz, native engine ${R.system?.native_engine ? "ON" : "off"}, page Rust ${P.cfg?.rust ? "on" : "off"}. Run took ${P.total_min} min.`);
  if (P.cfg) say(`\nTown: ${P.cfg.town ?? "somewhere"}, ${P.cfg.size}, ${P.cfg.dev}, map seed ${P.cfg.seed}, economy seed ${P.cfg.runSeed}${P.startup?.lots ? `, ${P.startup.lots} lots` : ""}.`);
  if (P.error) say(`\n**The page's script failed:** \`${P.error.split("\n")[0]}\``);
  if (P.errors?.length) say(`\nPage errors: ${P.errors.slice(0, 5).join(" · ")}`);
  say();

  // the click test (benchClicks.ts): the launcher's mouse times joined to the page's
  if (P.clicks?.length) {
    const cp = join(dir, `${name}.clicks.csv`);
    const L = Object.fromEntries((existsSync(cp) ? readFileSync(cp, "utf8").replace(/^\uFEFF/, "").trim().split(/\r?\n/).slice(1) : [])
      .map((l) => l.split(",")).map(([id, down, up, status]) => [id, { down: down ? Number(down) : null, up: up ? Number(up) : null, status }]));
    const q = (xs, p) => { const a = xs.filter((x) => x != null).sort((x, y) => x - y); return a.length ? a[Math.min(a.length - 1, Math.ceil(a.length * p) - 1)] : null; };
    // From letting go of the button, which is what a click acts on. A control that answers the press itself has shown
    // something before that: 0. Without a launcher's time the web view's own is used.
    const every = P.clicks.map((c) => {
      const up = L[c.id]?.up ?? c.up ?? null;
      const from = (k) => (up == null || c[k] == null ? null : Math.max(0, c[k] - up));
      return { ...c, status: L[c.id]?.status, heard: from("click"), saw: from("first"), up_: from("shown"), full: from("done") };
    });
    // (one pressed again, its reason in its note, is listed below and counted once, as the second press)
    const C = every.filter((c) => !c.retried || c.full != null), ok = C.filter((c) => c.full != null), bad = every.filter((c) => c.full == null);
    say("## Clicks (ms from letting go of the mouse button)"); say();
    say(`${C.length} clicks, ${ok.length} finished, ${C.length - ok.length} did not${bad.length > C.length - ok.length ? `, ${bad.length - C.length + ok.length} pressed again (below)` : ""}. Showed something within 100 ms: ${ok.filter((c) => c.saw != null && c.saw <= 100).length} of ${ok.length}. Finished within 300 ms: ${ok.filter((c) => c.full <= 300).length} of ${ok.length}.`); say();
    if (P.screens) { say(`Screens' reads answered by ${P.screens.by === "page" ? "the page's own engine" : "the engine in Godot, by message"}: ${P.screens.calls} asked, the whole state handed over ${P.screens.state_crossings} times.`); say(); }
    const groups = [...new Set(C.map((c) => `${c.state}|${c.kind}`))];
    say(table(["when", "click", "n", "failed", "page got it, median", "worst", "first change, median", "worst", "finished, median", "worst", "page's longest freeze, median", "worst"], groups.map((g) => {
      const [state, kind] = g.split("|");
      const all = C.filter((c) => c.state === state && c.kind === kind), G = all.filter((c) => c.full != null);
      const m = (k, p) => f0(q(G.map((c) => c[k]), p));
      return [state, kind, all.length, all.length - G.length, m("heard", 0.5), m("heard", 1), m("saw", 0.5), m("saw", 1), m("full", 0.5), m("full", 1), m("longest", 0.5), m("longest", 1)];
    }))); say();
    say("Slowest"); say();
    say(table(["when", "click", "page got it", "first change", "panel up", "finished", "page busy", "longest", "engine rounds", "answers"], [...ok].sort((a, b) => b.full - a.full).slice(0, 15)
      .map((c) => [c.state, `${c.kind}: ${c.name}${c.again ? " (again)" : ""}`, f0(c.heard), f0(c.saw), f0(c.up_), f0(c.full), f0(c.busy), f0(c.longest), f0(c.waves), f0(c.answers)]))); say();
    if (bad.length) {
      say("Did not finish, or pressed again"); say();
      say(table(["when", "click", "why", "mouse"], bad.map((c) => [c.state, `${c.kind}: ${c.name}`, c.note ?? "no reason recorded", c.status ?? "no answer from the launcher"]))); say();
    }
  }

  // start-up
  if (P.startup) {
    const s = P.startup;
    say("## Start-up"); say();
    const m = P.menu, from = Number(R.cfg?.launched) || null;
    say(table(["step", "ms"], [
      ...(m && from ? [["Launch → Godot running", f0(t0 - from)], ["Launch → page opened", f0(m.page_opened_unix - from)], ["Launch → menu", f0(m.menu_unix - from)]] : []),
      ["Break ground → town cut", f0(s.break_ground_to_town_ms)], ["Break ground → the engine dealt the opening", f0(s.break_ground_to_dealt_ms)], ["Break ground → playing (page)", f0(s.break_ground_to_playing_ms)],
      ["Break ground → Godot built the city", f0(s.break_ground_to_city_built_ms)], ["  of which Godot's city build (with the frames between)", f0(s.godot_city_build_ms)],
      ["Break ground → playable (60 page frames after)", f0(s.break_ground_to_playable_ms)],
    ]));
    say(); say(`${s.lots} lots. Worst Godot frame during start-up: ${f0(s.godot?.max_ms)} ms.`);
    if (existsSync(join(dir, `${name}.log`))) {
      const lines = readFileSync(join(dir, `${name}.log`), "utf8").split(/\r?\n/).filter((l) => /^(CITY loaded|WORLD built|STREETS|LIFE built|WALLS|ENGINE|NAMES|LIFE signs|LONG FRAMES)/.test(l));
      if (lines.length) { say(); say("```"); for (const l of lines.slice(0, 20)) say(l.slice(0, 400)); say("```"); }
    }
    say();
  }

  // the long game saved, and opened again
  if (P.save) {
    say("## Saving and opening a game (ms)"); say();
    say(table(["", "month", "ms", "the page held, longest", "Godot's worst frame"], [["save under a name", P.save], ["open it again in play", P.load]].filter(([, r]) => r)
      .map(([l, r]) => [l, r.month, f0(r.ms), f0(r.page?.longest_task_ms), f0(r.godot?.max_ms)])));
    for (const [l, r] of [["saved", P.save], ["opened again", P.load]]) if (r?.error) { say(); say(`Not ${l}: ${r.error}.`); }
    say();
  }

  // the one benchmark's months
  if (P.months?.length || P.long?.length) {
    const M = P.months ?? [], q = (xs, p) => [...xs].sort((a, b) => a - b)[Math.max(0, Math.ceil(xs.length * p) - 1)];
    const page0 = t0 && P.menu ? P.menu.page_opened_unix : null;
    say("## Months, one after another (ms)"); say();
    const line = (label, R) => { const w = page0 ? over(S, page0 + R[0].t0, page0 + R[R.length - 1].t1) : null; return [label, R.length, ...["wall_ms", "engine_ms", "rest_ms"].flatMap((k) => [f0(q(R.map((r) => r[k]), 0.5)), f0(q(R.map((r) => r[k]), 1))]), ...(R[0].state_ms == null ? ["—", "—"] : [f0(q(R.map((r) => r.state_ms), 0.5)), f0(q(R.map((r) => r.rest_ms - r.state_ms), 0.5))]), f0(w?.gameMb), f0(w?.webMb)]; };
    say(table(["", "months", "month, median", "worst", "engine, median", "worst", "everything else, median", "worst", "of it waiting for the state, median", "the page working, median", "game MB, peak", "web view MB, peak"],
      [...[1, 2, 3].map((y) => [y, M.filter((r) => r.year === y)]).map(([y, r]) => [`year ${y}`, r]), ["all", M]].filter(([, r]) => r.length).map(([l, r]) => line(l, r)))); say();
    if (P.desk?.length) say(table(["", "months", "month, median", "worst", "engine, median", "worst", "everything else, median", "worst", "of it waiting for the state, median", "the page working, median", "game MB, peak", "web view MB, peak"], [line(P.desk_open ? "the Build desk open" : "the Build desk did not open", P.desk)])), say();
    if (P.long?.length) {
      const L = P.long, mean = L.reduce((t, r) => t + r.wall_ms, 0) / L.length;
      say(`A long game: ${L.length} months, to month ${L[L.length - 1].month}, **${f0(mean)} ms a month on average**.`); say();
      say(table(["months", "played", "month, average", "median", "worst", "engine, average"], [...Map.groupBy(L, (r) => Math.floor((r.month - 1) / 60))].map(([k, R]) => [`${k * 60 + 1} to ${k * 60 + 60}`, R.length, f0(R.reduce((t, r) => t + r.wall_ms, 0) / R.length), f0(q(R.map((r) => r.wall_ms), 0.5)), f0(q(R.map((r) => r.wall_ms), 1)), f0(R.reduce((t, r) => t + r.engine_ms, 0) / R.length)]))); say();
    }
    if (P.skip) { say(`One Skip: ${P.skip.months} months in ${f0(P.skip.wall_ms)} ms, ${f0(P.skip.engine_ms)} ms of it the engine.`); say(); }
    const during = [...(P.month_years ?? []).map((y) => [`year ${y.year}`, y.godot]), ...(P.skip?.godot ? [["Skip", P.skip.godot]] : [])].filter(([, g]) => g?.frames);
    if (during.length) {
      say("Frames while months ran"); say();
      say(table(["", "fps", "1% low fps", "worst ms", ">50 ms", ">100 ms", "GPU ms", "scripts ms, average", "p95", "worst"], during.map(([n, g]) => [n, f1(g.fps), f1(g.low1_fps), f0(g.max_ms), g.over_50ms, g.over_100ms, f1(g.gpu_avg_ms), f1(g.scripts_avg_ms), f1(g.scripts_p95_ms), f0(g.scripts_max_ms)]))); say();
      const j = during.filter(([, g]) => g.stalls?.long_frames);
      if (j.length) { say(longFrames([""], j.map(([n, g]) => [[n], g]))); say(); }
    }
    say(table(["month", "all", "engine", "everything else", "waiting for the state", "page busy", "page's longest gap", "JS heap MB"], M.map((r) => [`${r.month}${r.ahead ? " (played ahead)" : ""}`, f0(r.wall_ms), f0(r.engine_ms), f0(r.rest_ms), f0(r.state_ms), f0(r.page_busy_ms), f0(r.page_gap_ms), f0(r.js_heap_mb)]))); say();
  }

  // camera
  const cams = (P.camera ?? []).filter((c) => c.godot);
  if (cams.length) {
    say("## Camera passes"); say();
    const plain = cams.filter((c) => !c.off?.length && !c.cost && c.pass !== "hero");
    say(table(["pass", "quality", "fps", "1% low fps", "video MB", "p95 ms", "p99 ms", "worst ms", ">33 ms", ">100 ms", "GPU ms", "CPU render ms", "TIME_PROCESS ms", "draw calls", "tris M", "GPU %", "game CPU %", "web CPU %"],
      plain.map((c) => { const g = c.godot, w = win(g); return [c.pass, c.q, f1(g.fps), f1(g.low1_fps), f0(g.mem?.video_mb), f1(g.p95_ms), f1(g.p99_ms), f1(g.max_ms), g.over_33ms, g.over_100ms, f1(g.gpu_avg_ms), f1(g.cpu_render_avg_ms), f1(g.process_avg_ms), f0(g.draw_calls_avg), f1(g.triangles_avg_m), f0(w?.gpu), f0(w?.game), f0(w?.web)]; })));
    say();
    if (P.absent?.length) { say(`Switches for things this build does not have, left out: ${P.absent.join(", ")}.`); say(); }
    const wins = [...new Set(cams.map((c) => c.godot.window?.join("x")).filter(Boolean))];
    if (wins.length) { say(`Window: ${wins.join(", then ")}.${wins.length > 1 ? " It changed on the way: passes in different windows do not compare." : ""}`); say(); }
    const jolts = plain.filter((c) => c.godot.stalls?.long_frames);
    if (jolts.length) { say("### Long frames (over 1.5 times the median)"); say(); say(longFrames(["pass", "quality"], jolts.map((c) => [[c.pass, c.q], c.godot]))); say(); }
    // Godot's own timing of each render pass (bench.gd _passes): the whole moves, and the slowest frames against them
    const timed = plain.filter((c) => c.q === plain[plain.length - 1].q && Object.keys(c.godot.passes ?? {}).length);
    if (timed.length) {
      const names = [...new Set(timed.flatMap((c) => Object.keys(c.godot.passes)))];
      const at = (c, n) => c.godot.passes[n]?.[0] ?? 0, mean = (xs) => xs.reduce((a, b) => a + b, 0) / Math.max(1, xs.length);
      const slow = (c, k, n) => mean((c.godot[k] ?? []).map((f) => f.passes[n] ?? 0));
      const rows = names.map((n) => ({ n, avg: mean(timed.map((c) => at(c, n))), gpu: mean(timed.map((c) => slow(c, "slow_gpu", n))), ms: mean(timed.map((c) => slow(c, "slow_ms", n))) }));
      say(`### What the card spends a frame on: ${timed[0].q} (ms, each render pass)`); say();
      say(table(["render pass", ...timed.map((c) => c.pass), "all, average", "p95, worst move", "in the 10 slowest on the card", "in the 10 longest frames"],
        rows.sort((a, b) => b.avg - a.avg).filter((r) => r.avg >= 0.05 || r.gpu >= 0.2).map((r) => [r.n, ...timed.map((c) => at(c, r.n).toFixed(2)), r.avg.toFixed(2),
          Math.max(...timed.map((c) => c.godot.passes[r.n]?.[1] ?? 0)).toFixed(2), r.gpu.toFixed(2), r.ms.toFixed(2)]))); say();
      const f = (k) => timed.flatMap((c) => c.godot[k] ?? []);
      for (const [k, t] of [["slow_ms", "The 10 longest frames of each move"], ["slow_gpu", "The 10 slowest on the card"]]) say(`${t}: ${f1(mean(f(k).map((x) => x.ms)))} ms long, ${f1(mean(f(k).map((x) => x.gpu)))} on the card, ${f1(mean(f(k).map((x) => x.scripts)))} in scripts; average scripts ${f1(mean(timed.map((c) => c.godot.scripts_avg_ms)))}.`);
      say();
    }
    // ablations: each part off against the full picture around it
    const groups = {};
    for (const c of cams.filter((c) => c.pass !== "hero")) {
      const k = `${c.pass}@${c.q}`;
      (groups[k] ??= []).push(c);
    }
    for (const [k, cs] of Object.entries(groups)) {
      const base = cs.filter((c) => !c.off?.length);
      const offs = cs.filter((c) => c.off?.length);
      if (!offs.length || !base.length) continue;
      // the full picture: the passes with nothing off at the same length as the ablations
      const len = offs[0].godot.frames > 0 ? offs[0].godot.end_ms - offs[0].godot.start_ms : 0;
      const ref = base.filter((c) => (c.cost ?? true) && Math.abs((c.godot.end_ms - c.godot.start_ms) - len) < len * 0.3);
      const bm = (f) => ref.reduce((t, c) => t + f(c.godot), 0) / Math.max(1, ref.length);
      const b = { ms: bm((g) => g.avg_ms), gpu: bm((g) => g.gpu_avg_ms), cpu: bm((g) => g.cpu_render_avg_ms), proc: bm((g) => g.process_avg_ms), calls: bm((g) => g.draw_calls_avg) };
      say(`### What each part costs: ${k}`); say();
      say(`Full picture: ${f1(b.ms)} ms a frame (${f1(1000 / b.ms)} fps), GPU ${f1(b.gpu)} ms, CPU render ${f1(b.cpu)} ms, TIME_PROCESS ${f1(b.proc)} ms; the ${ref.length} full-picture passes read ${ref.map((c) => f1(c.godot.avg_ms)).join(" and ")} ms (the noise).`); say();
      say(table(["switched off", "frame ms", "saves ms", "GPU saves", "CPU render saves", "TIME_PROCESS saves", "draw calls saved", "worst ms"],
        offs.map((c) => { const g = c.godot; return [c.off.join(","), f1(g.avg_ms), f1(b.ms - g.avg_ms), f1(b.gpu - g.gpu_avg_ms), f1(b.cpu - g.cpu_render_avg_ms), f1(b.proc - g.process_avg_ms), f0(b.calls - g.draw_calls_avg), f1(g.max_ms)]; })));
      say();
    }
    const hero = cams.filter((c) => c.pass === "hero");
    if (hero.length) {
      say("### Hero mode"); say();
      say(table(["quality", "fps", "p99 ms", "worst ms", "GPU ms", "TIME_PROCESS ms"], hero.map((c) => [c.q, f1(c.godot.fps), f1(c.godot.p99_ms), f1(c.godot.max_ms), f1(c.godot.gpu_avg_ms), f1(c.godot.process_avg_ms)])));
      say();
    }
    // the worst frames overall
    const worst = cams.flatMap((c) => (c.godot.worst ?? []).map((w) => ({ ...w, seg: c.godot.name }))).sort((a, b) => b.ms - a.ms).slice(0, 12);
    say("### The worst frames of all the passes"); say();
    say(table(["ms", "pass", "GPU", "CPU render", "scripts", "page msgs ms", "messages that frame", "camera (x,y,z)", "draw calls"],
      worst.map((w) => [f1(w.ms), w.seg, f1(w.gpu), f1(w.cpu_render), f1(w.process), f1(w.ipc_ms), (w.ipc ?? []).join(" "), w.cam?.join(","), f0(w.draw_calls)])));
    say();
  }

  // where the memory is (godot/mem.gd): one column a moment
  if (R.memory?.length) {
    const M = R.memory;
    const mb = (get) => M.map((m) => f0(get(m)));
    const near = M.map((m) => over(S, t0 + m.at - 2500, t0 + m.at + 2500));
    say("## Where the memory is (MB)"); say();
    const sys = [["private, all of it", "private_mb"], ["code's heaps, in use", "heap_used_mb"], ["Godot's own heap", "heap_godot_mb"], ["its copy of the shaders", "shader_copy_mb"], ["the process's heap: video driver, Windows", "heap_default_mb"], ["code's heaps, held", "heap_held_mb"], ["buffers shared with the card", "combined_mb"],
      ["other blocks over 64 MB, the engine's memory among them", "big_mb"], ["1 to 64 MB", "mid_mb"], ["under 1 MB", "small_mb"], ["charged but not in the address space (video)", "unseen_mb"]];
    const groups = [...new Set(M.flatMap((m) => Object.keys(m.scene ?? {})))]
      .sort((a, b) => Math.max(...M.map((m) => (m.scene?.[b]?.mesh_mb ?? 0) + (m.scene?.[b]?.inst_mb ?? 0))) - Math.max(...M.map((m) => (m.scene?.[a]?.mesh_mb ?? 0) + (m.scene?.[a]?.inst_mb ?? 0))));
    say(table(["", ...M.map((m) => m.label)], [
      ["**Windows: game private**", ...near.map((w) => f0(w?.gameMb))], ["**Windows: web view private**", ...near.map((w) => f0(w?.webMb))], ["**Whole card in use**", ...near.map((w) => f0(w?.gpuMb))],
      ["**Godot on the card**", ...mb((m) => m.video?.video_mb)], ["textures", ...mb((m) => m.video?.texture_mb)], ["buffers", ...mb((m) => m.video?.buffer_mb)],
      ...(M.some((m) => m.system?.private_mb != null) ? [["**The game's process**", ...M.map(() => "")], ...sys.map(([label, k]) => [label, ...mb((m) => m.system?.[k])])] : []),
      ["**Meshes and instances**", ...M.map(() => "")],
      ...groups.map((g) => [g, ...mb((m) => (m.scene?.[g] ? m.scene[g].mesh_mb + m.scene[g].inst_mb : null))]),
      ["nodes", ...mb((m) => m.nodes)],
    ]));
    say(); say("The heaps' held memory is inside the blocks listed under it, so the lines do not add up to private."); say();
  }

  // months and panels
  for (const c of P.checkpoints ?? []) {
    say(`## Year ${c.year} (month ${c.month}; ${c.firms} firms, ${c.holdings} holdings; JS heap ${c.js_heap_mb ?? "—"} MB)`); say();
    say(table(["advance", "months", "click → done ms", "engine ms (eng-month lines)", "Godot frames", "Godot worst frame ms", "page worst gap ms", "page long tasks ms", "bridge work ms", "sent KB"],
      (c.months ?? []).map((m) => {
        const eng = (m.eng ?? []).map((e) => e.ms).filter((x) => x != null);
        const bw = Object.values(m.page?.bridge_work ?? {}).reduce((t, r) => t + r.ms, 0);
        const kb = Object.values(m.page?.sent ?? {}).reduce((t, r) => t + r.kb, 0);
        return [m.kind, m.months ?? 1, f0(m.wall_ms), eng.length ? eng.map(f0).join(", ").slice(0, 80) : "—", m.godot?.frames ?? "—", f1(m.godot?.max_ms), f0(m.page?.page_max_gap_ms), f0(m.page?.long_task_ms), f1(bw), f1(kb)];
      })));
    say();
    say(table(["panel", "pass", "open ms (last change on screen)", "page long tasks ms", "longest task ms", "Godot worst frame ms", "bridge work ms"],
      (c.panels ?? []).map((p) => [p.panel, p.pass, f0(p.open_ms), f0(p.page?.long_task_ms), f0(p.page?.longest_task_ms), f1(p.godot?.max_ms),
        f1(Object.values(p.page?.bridge_work ?? {}).reduce((t, r) => t + r.ms, 0))])));
    say();
    if (c.camera?.length) {
      say(table(["late camera pass", "quality", "fps", "p99 ms", "worst ms", "GPU ms", "TIME_PROCESS ms", "draw calls"],
        c.camera.filter((x) => x.godot).map((x) => [x.pass, x.q, f1(x.godot.fps), f1(x.godot.p99_ms), f1(x.godot.max_ms), f1(x.godot.gpu_avg_ms), f1(x.godot.process_avg_ms), f0(x.godot.draw_calls_avg)])));
      say();
    }
    const mem = (c.months?.[0]?.godot?.mem) ?? null;
    const w = win(c.months?.[0]?.godot);
    say(`Memory here: Godot static ${f0(mem?.static_mb)} MB, video ${f0(mem?.video_mb)} MB; Windows: game ${f0(w?.gameMb)} MB private, web view ${f0(w?.webMb)} MB private, GPU memory ${f0(w?.gpuMb)} MB.`);
    say();
  }
  if (P.progress?.length) {
    say("## Years on the way (1 yr clicks)"); say();
    say(table(["to year", "months", "click → done ms", "ms a month"], P.progress.map((p) => [p.year, p.months, f0(p.wall_ms), f0(p.wall_ms / Math.max(1, p.months))])));
    say();
  }

  // messages
  say("## Page → Godot messages, whole run"); say();
  const ii = R.ipc_in ?? {};
  const bw = P.bridge_work_total ?? {};
  say(table(["type", "count", "KB", "Godot parse+handle ms total", "Godot worst ms", "page build ms total (bridge.ts)"],
    Object.entries(ii).sort((a, b) => b[1].ms - a[1].ms).map(([k, r]) => [k, f0(r.n), f0(r.kb), f1(r.ms), f1(r.max_ms), f1(bw[k]?.ms)])));
  say();
  say(table(["bridge.ts work", "calls", "ms total", "worst ms"], Object.entries(bw).sort((a, b) => b[1].ms - a[1].ms).map(([k, r]) => [k, f0(r.n), f1(r.ms), f1(r.max_ms)])));
  say();
  if (S.length) {
    const first = S[0], last = S[S.length - 1];
    say(`Windows readings: game private memory ${f0(first.game_private_mb)} → ${f0(last.game_private_mb)} MB (peak ${f0(Math.max(...S.map((r) => r.game_private_mb ?? 0)))}), web view ${f0(first.webview_private_mb)} → ${f0(last.webview_private_mb)} MB (peak ${f0(Math.max(...S.map((r) => r.webview_private_mb ?? 0)))}) over ${S.length} samples.`);
    say();
  }
}
console.log(out.join("\n"));

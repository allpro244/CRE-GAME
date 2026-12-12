// Kernel 1: rent-roll projection + discounting (plans.ts gapYears/noiPath/solve shape)
// Kernel 2: loan-book index rebuild (rivalDebt.ts loanIndexOf shape): group rows by lender and by firm
function rng(seed) { let x = seed >>> 0; return () => { x ^= x << 13; x >>>= 0; x ^= x >>> 17; x ^= x << 5; x >>>= 0; return x / 4294967296; }; }
const GAP = 0.25, DECAY = 0.35;
function makeStreams(n) { const r = rng(7); const out = []; for (let i = 0; i < n; i++) { const nl = Math.floor(r() * 8); const leases = []; for (let j = 0; j < nl; j++) leases.push({ w: r(), yrs: r() * 12 }); out.push({ noiPre: 1e6 * r(), stabPre: 1e6 * r(), vac: 1e5 * r(), letY: r() * 3, flatGap: 5e4 * r(), flatK: 0.1 + 0.5 * r(), gBase: 0.02 * r(), b0: 0.02 * r() - 0.01, leases }); } return out; }
function gapYears(st, N) { const turn = (k) => (k > 0 && k < 1 ? Math.log(0.01) / Math.log(1 - k) : 0); let mx = 0; for (const l of st.leases) mx = Math.max(mx, l.yrs); let H = Math.max(st.letY, st.leases.length ? mx : turn(GAP), st.flatGap !== 0 ? turn(st.flatK) : 0) - N; return Math.min(Math.ceil(Math.max(0, H)), 60); }
function noiPath(st, years) { const noi = [0]; let g = 1; const gC = st.noiPre - st.stabPre + st.vac - st.flatGap; let wSum = 0; for (const l of st.leases) wSum += l.w;
  for (let t = 1; t <= years; t++) { if (t > 1) g *= 1 + st.gBase + st.b0 * Math.exp(-DECAY * (t - 2)); const fLet = Math.max(0, Math.min(1, st.letY - (t - 1)));
    let fLease; if (st.leases.length && wSum > 0) { let a = 0; for (const l of st.leases) a += l.w * Math.max(0, Math.min(1, l.yrs - (t - 1))); fLease = a / wSum; } else fLease = Math.pow(1 - GAP, t - 1);
    noi.push(g * (st.stabPre - st.vac * fLet + gC * fLease + st.flatGap * Math.pow(1 - st.flatK, t - 1))); } return noi; }
function price(st) { const years = 10; const H = gapYears(st, years); const noi = noiPath(st, years + 1 + H); let P = 0;
  for (let it = 0; it < 4; it++) { const rate = 0.07 + 0.005 * it + P * 1e-12; let pv = 0, d = 1; for (let t = 1; t <= years; t++) { d /= 1 + rate; pv += noi[t] * d; } pv += d * noi[years + 1] / Math.max(0.01, rate - st.gBase); P = pv; } return P; }
function kernel1(streams, reps) { let s = 0; for (let r = 0; r < reps; r++) for (const st of streams) s += price(st); return s; }
function makeRows(n) { const r = rng(11); const rows = []; for (let i = 0; i < n; i++) rows.push({ lender: "bank" + Math.floor(r() * 40), firm: "r" + Math.floor(r() * 300), balance: Math.round(r() * 5e7), share: r() }); return rows; }
function kernel2(rows, reps) { let s = 0; for (let k = 0; k < reps; k++) { const lines = new Map(), firms = new Map();
  for (const x of rows) { let a = lines.get(x.lender); if (!a) lines.set(x.lender, (a = [])); a.push({ id: x.firm, bal: x.balance * x.share }); firms.set(x.firm, (firms.get(x.firm) ?? 0) + x.balance); }
  for (const a of lines.values()) for (const y of a) s += y.bal * 1e-9; s += firms.size; } return s; }
const streams = makeStreams(100000), rows = makeRows(20000);
kernel1(streams, 1); kernel2(rows, 5); // warm up
let t = performance.now(); const a = kernel1(streams, 5); const t1 = performance.now() - t;
t = performance.now(); const b = kernel2(rows, 300); const t2 = performance.now() - t;
console.log(`js    kernel1 ${t1.toFixed(0)} ms (${a.toExponential(6)})  kernel2 ${t2.toFixed(0)} ms (${b.toExponential(6)})`);
// kernel 2b: data-oriented (interned ids, typed arrays) — what a rewrite would do, in JS
function kernel2b(rows, reps) { const n = rows.length; const L = new Int32Array(n), F = new Int32Array(n), B = new Float64Array(n), S = new Float64Array(n);
  const li = new Map(), fi = new Map(); rows.forEach((x, i) => { if (!li.has(x.lender)) li.set(x.lender, li.size); if (!fi.has(x.firm)) fi.set(x.firm, fi.size); L[i] = li.get(x.lender); F[i] = fi.get(x.firm); B[i] = x.balance; S[i] = x.share; });
  let s = 0; for (let k = 0; k < reps; k++) { const lineSum = new Float64Array(li.size), firm = new Float64Array(fi.size); let nf = 0;
    for (let i = 0; i < n; i++) { lineSum[L[i]] += B[i] * S[i]; if (firm[F[i]] === 0) nf++; firm[F[i]] += B[i]; }
    for (let j = 0; j < lineSum.length; j++) s += lineSum[j] * 1e-9; s += nf; } return s; }
kernel2b(rows, 5); t = performance.now(); const c = kernel2b(rows, 300); console.log(`js    kernel2b (data-oriented) ${(performance.now() - t).toFixed(0)} ms (${c.toExponential(6)})`);

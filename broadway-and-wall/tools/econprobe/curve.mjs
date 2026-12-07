//   node tools/econprobe/curve.mjs   (SEEDS=40 HZ=1320, ~10 s)
//
// Ten-year index minus the policy rate, national block alone (tickNation): how
// often the curve runs past the US record (FRED T10YFF monthly max 3.80, 1992-12;
// never >= 4.0 in 780 months 1962-2026), and which part of the index does it.
import { join } from "node:path";
const APP = process.env.APP ?? new URL("../..", import.meta.url).pathname;
const E = await import(process.env.ENGINE ?? join(APP, "test", ".engine.mjs"));
const { loadCity } = await import(join(APP, "test", "city.mjs"));
const { parcels: P0 } = loadCity(0, E.normalizeParcels);
const N = Number(process.env.SEEDS ?? 40), HZ = Number(process.env.HZ ?? 1320);
const sp = [], big = [], winMax = [], dIdx = [], dSp = [], noise = [];
let inv = 0;
for (let i = 0; i < N; i++) {
  const g0 = E.newGame(5000 + i * 7919, JSON.parse(JSON.stringify(P0)));
  const s = { ...g0, econ: { ...g0.econ, nat: { ...g0.econ.nat } } };
  const ser = []; let prevI, prevS;
  for (let m = 0; m < HZ; m++) {
    s.month = m; s.econ.unemployment = s.econ.nat.unemp; s.news = [];
    E.tickNation(s);
    const n = s.econ.nat, e = s.econ;
    const d = e.indexRate - n.policy;
    if (m >= 120 && prevI !== undefined) { dIdx.push(e.indexRate - prevI); dSp.push(d - prevS); }
    prevI = e.indexRate; prevS = d;
    if (m >= 120) noise.push(n.termPrem - E.termPremBase(n.credibility, n.creditNat ?? 1, n.inflExp, n.inflTarget ?? 0.02));
    if (m < 120) continue;
    sp.push(d); ser.push(d); if (d < 0) inv++;
    if (d >= 3.8) big.push({ d, prem: n.termPrem, path: e.indexRate - n.termPrem - n.policy, pol: n.policy, cred: n.credibility, infl: n.infl, inflExp: n.inflExp, cn: n.creditNat, tgt: n.inflTarget ?? 0.02, lr: 100 * (n.neutralReal + n.credibility * (n.inflTarget ?? 0.02) + (1 - n.credibility) * n.inflExp) + (n.endShift ?? 0), want: n.ruleRate, r: 100 * n.neutralReal, es: n.endShift ?? 0, u: 100 * n.unemp, rec: (n.recM ?? 0) > 0 ? 1 : 0 });
  }
  // every 65-year stretch (780 months, the length of the US monthly record), stepped a year
  for (let a = 0; a + 780 <= ser.length; a += 12) { let mx = -Infinity; for (let k = a; k < a + 780; k++) mx = Math.max(mx, ser[k]); winMax.push(mx); }
}
const q = (a, p) => { const s = [...a].sort((x, y) => x - y); return s[Math.floor(p * (s.length - 1))]; };
const mean = (a) => a.reduce((x, y) => x + y, 0) / Math.max(1, a.length);
console.log(`months ${sp.length}  spread p50 ${q(sp, .5).toFixed(2)} p90 ${q(sp, .9).toFixed(2)} p99 ${q(sp, .99).toFixed(2)} max ${Math.max(...sp).toFixed(2)}  inverted ${(inv / sp.length * 100).toFixed(1)}%`);
console.log(`>=3.5 ${(sp.filter((x) => x >= 3.5).length / sp.length * 100).toFixed(2)}%  >=3.8 ${(big.length / sp.length * 100).toFixed(2)}%  >=4.0 ${(sp.filter((x) => x >= 4).length / sp.length * 100).toFixed(2)}%  >=4.5 ${(sp.filter((x) => x >= 4.5).length / sp.length * 100).toFixed(2)}%   (US 1962-2026: 1.8% / 0 / 0 / 0)`);
if (big.length) console.log(`at >=3.8: termPrem ${mean(big.map((b) => b.prem)).toFixed(2)}  expected path over policy ${mean(big.map((b) => b.path)).toFixed(2)}  policy ${mean(big.map((b) => b.pol)).toFixed(2)}  cred ${mean(big.map((b) => b.cred)).toFixed(2)}  infl ${(100 * mean(big.map((b) => b.infl))).toFixed(2)}  inflExp ${(100 * mean(big.map((b) => b.inflExp))).toFixed(2)}  creditNat ${mean(big.map((b) => b.cn)).toFixed(2)}  target ${(100 * mean(big.map((b) => b.tgt))).toFixed(2)}  longRun ${mean(big.map((b) => b.lr)).toFixed(2)}  rule ${mean(big.map((b) => b.want)).toFixed(2)}  r* ${mean(big.map((b) => b.r)).toFixed(2)}  endShift ${mean(big.map((b) => b.es)).toFixed(2)}  unemp ${mean(big.map((b) => b.u)).toFixed(2)}  inRecession ${mean(big.map((b) => b.rec)).toFixed(2)}`);
big.sort((a, b) => b.d - a.d); for (const b of big.filter((_, i) => i % Math.max(1, Math.floor(big.length / 12)) === 0).slice(0, 14)) console.log(Object.entries(b).map(([k, v]) => `${k} ${(k === "infl" || k === "inflExp" || k === "tgt" ? 100 * v : v).toFixed(2)}`).join("  "));
if (winMax.length) console.log(`65-year stretches: ${winMax.length}  max spread in a stretch p10 ${q(winMax, .1).toFixed(2)} p25 ${q(winMax, .25).toFixed(2)} p50 ${q(winMax, .5).toFixed(2)} p75 ${q(winMax, .75).toFixed(2)} p90 ${q(winMax, .9).toFixed(2)}  share over the US record 3.80: ${(winMax.filter((x) => x > 3.8).length / winMax.length * 100).toFixed(0)}%  over 4.5: ${(winMax.filter((x) => x > 4.5).length / winMax.length * 100).toFixed(0)}%`);
const sd = (a) => { const mu = mean(a); return Math.sqrt(mean(a.map((x) => (x - mu) ** 2))); };
console.log(`ten-year monthly change sd ${sd(dIdx).toFixed(3)} |change| p90 ${q(dIdx.map(Math.abs), .9).toFixed(2)}   spread sd ${sd(sp).toFixed(2)}  spread monthly change sd ${sd(dSp).toFixed(3)}   (US 1962-2026: 0.274 / 0.41 / 1.61 / 0.478; 1985-2026: 0.236 / 0.37 / 1.29 / 0.264)`);
console.log(`premium off its level: sd ${sd(noise).toFixed(2)}  p99 ${q(noise, .99).toFixed(2)}`);
console.log("exit 0");

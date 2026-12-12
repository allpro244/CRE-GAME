using System; using System.Collections.Generic; using System.Diagnostics;
// The same kernels as kernels.rs / kernels.mjs / kernels.cpp, written as a straight port would be.
class Rng { uint x; public Rng(uint s) { x = s; } public double Next() { x ^= x << 13; x ^= x >> 17; x ^= x << 5; return x / 4294967296.0; } }
class Lease { public double w, yrs; }
class Stream { public double noiPre, stabPre, vac, letY, flatGap, flatK, gBase, b0; public List<Lease> leases; }
class Row { public string lender, firm; public double balance, share; }
static class P {
  const double GAP = 0.25, DECAY = 0.35;
  static List<Stream> MakeStreams(int n) { var r = new Rng(7); var o = new List<Stream>(n); for (int i = 0; i < n; i++) { int nl = (int)Math.Floor(r.Next() * 8); var ls = new List<Lease>(nl); for (int j = 0; j < nl; j++) { var w = r.Next(); ls.Add(new Lease { w = w, yrs = r.Next() * 12 }); }
    var s = new Stream { leases = ls }; s.noiPre = 1e6 * r.Next(); s.stabPre = 1e6 * r.Next(); s.vac = 1e5 * r.Next(); s.letY = r.Next() * 3; s.flatGap = 5e4 * r.Next(); s.flatK = 0.1 + 0.5 * r.Next(); s.gBase = 0.02 * r.Next(); s.b0 = 0.02 * r.Next() - 0.01; o.Add(s); } return o; }
  static double Turn(double k) => k > 0 && k < 1 ? Math.Log(0.01) / Math.Log(1 - k) : 0;
  static int GapYears(Stream st, double n) { double mx = 0; foreach (var l in st.leases) mx = Math.Max(mx, l.yrs);
    double h = Math.Max(Math.Max(st.letY, st.leases.Count > 0 ? mx : Turn(GAP)), st.flatGap != 0 ? Turn(st.flatK) : 0) - n; return (int)Math.Min(Math.Ceiling(Math.Max(0, h)), 60); }
  static void NoiPath(Stream st, int years, List<double> noi) { noi.Clear(); noi.Add(0); double g = 1; double gc = st.noiPre - st.stabPre + st.vac - st.flatGap; double wsum = 0; foreach (var l in st.leases) wsum += l.w;
    for (int t = 1; t <= years; t++) { if (t > 1) g *= 1 + st.gBase + st.b0 * Math.Exp(-DECAY * (t - 2)); double flet = Math.Max(0, Math.Min(1, st.letY - (t - 1))); double flease;
      if (st.leases.Count > 0 && wsum > 0) { double a = 0; foreach (var l in st.leases) a += l.w * Math.Max(0, Math.Min(1, l.yrs - (t - 1))); flease = a / wsum; } else flease = Math.Pow(1 - GAP, t - 1);
      noi.Add(g * (st.stabPre - st.vac * flet + gc * flease + st.flatGap * Math.Pow(1 - st.flatK, t - 1))); } }
  static double Price(Stream st, List<double> noi) { int years = 10; int h = GapYears(st, years); NoiPath(st, years + 1 + h, noi); double p = 0;
    for (int it = 0; it < 4; it++) { double rate = 0.07 + 0.005 * it + p * 1e-12; double pv = 0, d = 1; for (int t = 1; t <= years; t++) { d /= 1 + rate; pv += noi[t] * d; } pv += d * noi[years + 1] / Math.Max(0.01, rate - st.gBase); p = pv; } return p; }
  static List<Row> MakeRows(int n) { var r = new Rng(11); var o = new List<Row>(n); for (int i = 0; i < n; i++) { var lender = "bank" + (int)Math.Floor(r.Next() * 40); var firm = "r" + (int)Math.Floor(r.Next() * 300); var bal = Math.Floor(r.Next() * 5e7 + 0.5); o.Add(new Row { lender = lender, firm = firm, balance = bal, share = r.Next() }); } return o; }
  static void Main() {
    for (int run = 0; run < 3; run++) {
    var streams = MakeStreams(100000); var rows = MakeRows(20000); var buf = new List<double>(128);
    var sw = Stopwatch.StartNew(); double a = 0; for (int k = 0; k < 5; k++) foreach (var st in streams) a += Price(st, buf); long t1 = sw.ElapsedMilliseconds;
    sw.Restart(); double b = 0; for (int k = 0; k < 300; k++) { var lines = new Dictionary<string, List<(string, double)>>(); var firms = new Dictionary<string, double>();
      foreach (var x in rows) { if (!lines.TryGetValue(x.lender, out var v)) lines[x.lender] = v = new List<(string, double)>(); v.Add((x.firm, x.balance * x.share)); firms.TryGetValue(x.firm, out var f0); firms[x.firm] = f0 + x.balance; }
      foreach (var v in lines.Values) foreach (var y in v) b += y.Item2 * 1e-9; b += firms.Count; } long t2 = sw.ElapsedMilliseconds;
    var li = new Dictionary<string, int>(); var fi = new Dictionary<string, int>(); var L = new int[rows.Count]; var F = new int[rows.Count]; var bs = new double[rows.Count]; var ss = new double[rows.Count];
    for (int i = 0; i < rows.Count; i++) { var x = rows[i]; if (!li.TryGetValue(x.lender, out var l)) li[x.lender] = l = li.Count; if (!fi.TryGetValue(x.firm, out var f)) fi[x.firm] = f = fi.Count; L[i] = l; F[i] = f; bs[i] = x.balance; ss[i] = x.share; }
    sw.Restart(); double c = 0; for (int k = 0; k < 300; k++) { var ls = new double[li.Count]; var fm = new double[fi.Count]; int nf = 0;
      for (int i = 0; i < rows.Count; i++) { ls[L[i]] += bs[i] * ss[i]; if (fm[F[i]] == 0) nf++; fm[F[i]] += bs[i]; } foreach (var v in ls) c += v * 1e-9; c += nf; } long t3 = sw.ElapsedMilliseconds;
    Console.WriteLine($"c#    kernel1 {t1} ms ({a:E6})  kernel2 {t2} ms ({b:E6})  kernel2b {t3} ms ({c:E6})");
    }
  }
}

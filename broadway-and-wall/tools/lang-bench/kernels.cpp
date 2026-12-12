#include <bits/stdc++.h>
using namespace std; using clk = chrono::steady_clock;
struct Rng { uint32_t x; double next() { x ^= x << 13; x ^= x >> 17; x ^= x << 5; return x / 4294967296.0; } };
const double GAP = 0.25, DECAY = 0.35;
struct Lease { double w, yrs; };
struct Stream { double noi_pre, stab_pre, vac, let_y, flat_gap, flat_k, g_base, b0; vector<Lease> leases; };
static double turn(double k) { return k > 0 && k < 1 ? log(0.01) / log(1 - k) : 0; }
static size_t gapYears(const Stream& s, double n) { double mx = 0; for (auto& l : s.leases) mx = max(mx, l.yrs);
  double h = max({s.let_y, s.leases.empty() ? turn(GAP) : mx, s.flat_gap != 0 ? turn(s.flat_k) : 0.0}) - n; return min<size_t>((size_t)ceil(max(0.0, h)), 60); }
static void noiPath(const Stream& s, size_t years, vector<double>& noi) { noi.clear(); noi.push_back(0); double g = 1, gc = s.noi_pre - s.stab_pre + s.vac - s.flat_gap, w = 0; for (auto& l : s.leases) w += l.w;
  for (size_t t = 1; t <= years; t++) { double tf = t; if (t > 1) g *= 1 + s.g_base + s.b0 * exp(-DECAY * (tf - 2)); double flet = max(0.0, min(1.0, s.let_y - (tf - 1)));
    double fl; if (!s.leases.empty() && w > 0) { double a = 0; for (auto& l : s.leases) a += l.w * max(0.0, min(1.0, l.yrs - (tf - 1))); fl = a / w; } else fl = pow(1 - GAP, tf - 1);
    noi.push_back(g * (s.stab_pre - s.vac * flet + gc * fl + s.flat_gap * pow(1 - s.flat_k, tf - 1))); } }
static double price(const Stream& s, vector<double>& noi) { size_t years = 10; size_t h = gapYears(s, years); noiPath(s, years + 1 + h, noi); double p = 0;
  for (int it = 0; it < 4; it++) { double rate = 0.07 + 0.005 * it + p * 1e-12, pv = 0, d = 1; for (size_t t = 1; t <= years; t++) { d /= 1 + rate; pv += noi[t] * d; } pv += d * noi[years + 1] / max(0.01, rate - s.g_base); p = pv; } return p; }
struct Row { string lender, firm; double balance, share; };
int main() { Rng r{7}; vector<Stream> st; st.reserve(100000);
  for (int i = 0; i < 100000; i++) { Stream s; size_t nl = (size_t)floor(r.next() * 8); for (size_t j = 0; j < nl; j++) { double w = r.next(); s.leases.push_back({w, r.next() * 12}); }
    s.noi_pre = 1e6 * r.next(); s.stab_pre = 1e6 * r.next(); s.vac = 1e5 * r.next(); s.let_y = r.next() * 3; s.flat_gap = 5e4 * r.next(); s.flat_k = 0.1 + 0.5 * r.next(); s.g_base = 0.02 * r.next(); s.b0 = 0.02 * r.next() - 0.01; st.push_back(move(s)); }
  Rng q{11}; vector<Row> rows; for (int i = 0; i < 20000; i++) { Row x; x.lender = "bank" + to_string((int)floor(q.next() * 40)); x.firm = "r" + to_string((int)floor(q.next() * 300)); x.balance = round(q.next() * 5e7); x.share = q.next(); rows.push_back(x); }
  vector<double> buf; buf.reserve(128);
  auto t = clk::now(); double a = 0; for (int k = 0; k < 5; k++) for (auto& s : st) a += price(s, buf); auto t1 = chrono::duration_cast<chrono::milliseconds>(clk::now() - t).count();
  t = clk::now(); double b = 0; for (int k = 0; k < 300; k++) { unordered_map<string_view, vector<pair<string_view, double>>> lines; unordered_map<string_view, double> firms;
    for (auto& x : rows) { lines[x.lender].push_back({x.firm, x.balance * x.share}); firms[x.firm] += x.balance; } for (auto& [k2, v] : lines) for (auto& y : v) b += y.second * 1e-9; b += firms.size(); }
  auto t2 = chrono::duration_cast<chrono::milliseconds>(clk::now() - t).count();
  unordered_map<string_view, int> li, fi; vector<int> L, F; vector<double> B, S;
  for (auto& x : rows) { auto a1 = li.emplace(x.lender, (int)li.size()); L.push_back(a1.first->second); auto a2 = fi.emplace(x.firm, (int)fi.size()); F.push_back(a2.first->second); B.push_back(x.balance); S.push_back(x.share); }
  t = clk::now(); double c = 0; for (int k = 0; k < 300; k++) { vector<double> ls(li.size()), fm(fi.size()); int nf = 0; for (size_t i = 0; i < rows.size(); i++) { ls[L[i]] += B[i] * S[i]; if (fm[F[i]] == 0) nf++; fm[F[i]] += B[i]; } for (double v : ls) c += v * 1e-9; c += nf; }
  auto t3 = chrono::duration_cast<chrono::milliseconds>(clk::now() - t).count();
  printf("c++   kernel1 %lld ms (%.6e)  kernel2 %lld ms (%.6e)  kernel2b %lld ms (%.6e)\n", (long long)t1, a, (long long)t2, b, (long long)t3, c); }

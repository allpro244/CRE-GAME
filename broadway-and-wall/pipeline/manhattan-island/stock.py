"""WHAT STANDS IN EACH NEIGHBOURHOOD, from the city's own tax roll.

    python3 pipeline/manhattan-island/stock.py [rawdir]     # writes src/citygen/data/manhattan-stock.mjs and stations.json

Source: PLUTO, NYC Department of City Planning (NYC Open Data 64uk-42ks), all
Manhattan tax lots; subway stations by one weekday's ridership, MTA (data.ny.gov
wujg-7c2s, Wednesday 9 October 2024). Fetched when absent; keyless.

Each real lot is carried into the drawing by the same reduction that placed the
streets and files under the neighbourhood it lands in (hoods.py). Kept, per
neighbourhood:
  front   LotFront of the ordinary lots along a street, as a quantile table: how wide a lot is
  through the share of street frontage held by lots that run through the block
          (LotDepth over 150 of the 200 ft), and their widths
  vacant  vacant lots over private lots (class V)
  bins    by lot size, a sample of the real buildings: floors, floor area
          ratio x100, year, use. The seed draws WHICH building stands on a lot;
          how tall, how big and how old it can be is the record's.
Only what stood when the game opens (2000) counts: later buildings are left out.
Uses are today's roll, with one correction: below Chambers Street a building of 1975 or
earlier that is housing now and was altered after 2000 opens as the offices it
was (YearAlter1/2; the 421-g programme's conversions). The 2002 roll would say it
directly, but its archive refuses automated downloads.
Lots with no use in the game's market -- churches, schools, hospitals, stations,
parks, streets (PLUTO I J M P Q T U W Y Z, land use 07-09) -- are left out, so
the ground they hold in life is private here.
  shops   how many of a building's floors its shops would fill (RetailArea over
          BldgArea / NumFloors, x100; 0 = none), for the real buildings on
          avenues and wide streets and on side streets apart, by building size
          (SHOP_SF) and by whether the rest is homes or work. The roll is nearly complete on shops: of the
          11,639 of these buildings with a storefront in the city's Storefront
          Registry (92iy-9c3n, 2020-23), it files retail in 93%.
`rho` is how alike the floors on one block are: the intraclass correlation of
floor rank within block, measured on the same records.
"""
import collections, json, math, os, random, statistics, sys, urllib.parse, urllib.request
import draw
from draw import V
from hoods import HOODS, hood_of
HERE = draw.HERE
RAW = sys.argv[1] if len(sys.argv) > 1 else os.path.join(HERE, "raw")
OUT = os.path.join(os.path.dirname(draw.OUT), "manhattan-stock.mjs")
OPENING = 2000

def raw(name, base, q):
    f = os.path.join(RAW, name)
    if not os.path.exists(f):
        os.makedirs(RAW, exist_ok=True)
        open(f, "wb").write(urllib.request.urlopen(base + "?" + urllib.parse.urlencode(q), timeout=900).read())
    return json.load(open(f))

# --- the reduction: real (u, v) -> the drawing. v is anchored on the numbered streets, u on the avenues.
TH = math.radians(29); LON, LAT, R = -73.9712, 40.7831, 6378137.0
KX, KY = math.pi/180*R*math.cos(math.radians(LAT)), math.pi/180*R
def uv(lon, lat):
    x, y = (lon-LON)*KX, (lat-LAT)*KY
    return x*math.cos(TH)-y*math.sin(TH), x*math.sin(TH)+y*math.cos(TH)
S = 0.58
VA = [(-5500, V[14])] + [(r, V[n]) for n, r in ((59, -1907), (72, -849), (86, 280), (96, 1088), (110, 2234), (125, 3437), (155, 5872), (181, 7926))]
UA = [(-1115, -1185), (25, -549), (880, 0), (1947, 762), (2851, 1235)]
def pl(x, A):
    if x <= A[0][0]: return A[0][1] + (x-A[0][0])*S
    if x >= A[-1][0]: return A[-1][1] + (x-A[-1][0])*S
    for (a, b), (c, d) in zip(A, A[1:]):
        if a <= x <= c: return b + (d-b)*(x-a)/(c-a)
def reduce(lon, lat):
    u, v = uv(lon, lat); return pl(u, UA), pl(v, VA)

f = lambda p, k: float(p.get(k) or 0)
def use(p, hood=None):
    c = use_now(p)
    if hood in ("fidi", "civic") and c in ("D0", "RM") and f(p, "yearbuilt") <= 1975 and max(f(p, "yearalter1"), f(p, "yearalter2")) > OPENING:
        return "O4" if f(p, "numfloors") > 6 else "O3"
    return c
def use_now(p):
    """PLUTO class -> the generator's code, or None for a lot outside the game's market."""
    c = (p.get("bldgclass") or "").upper(); a = c[:1]
    if a == "V": return "V1"
    if not a or a in "IJMPQTUWYZ" or p.get("landuse") in ("07", "7", "08", "8", "09", "9"): return None
    if a in "GE": return "G1" if a == "G" else "E9"
    res, off, ret = f(p, "resarea"), f(p, "officearea"), f(p, "retailarea")
    ind = f(p, "factryarea") + f(p, "strgearea") + f(p, "garagearea")
    fl = f(p, "numfloors")
    if a == "H": return "O4"                                    # the game files a hotel with offices (build.mjs assetClass)
    if a in "KLOF" or a == "S":      # (what the floors that are not shops are for: `shops` says how much is shop)
        if res > max(off, ind) and res > ret: return "RM" if ret > 0 or a == "S" else "D0"
        if ind > max(off, ret, res): return "E9"
        if fl <= 2 and ret >= off: return "K2"
        return "O4" if a == "O" else "O3"
    return "RM" if ret > 0 else "D0"
BINS = [0, 2300, 3000, 5200, 10500, 20500, 41000, 1e12]        # sf: under a 25 ft lot, one, two, four, eight, sixteen of them, more

WIDE_NAMES = ["AVENUE", "BROADWAY", "BOWERY", "PARK ROW", "CENTRAL PARK SOUTH", "CENTRAL PARK WEST", "BOULEVARD", "BLVD"] + [
    f" {s} STREET" for s in ["14", "23", "34", "42", "57", "72", "79", "86", "96", "110", "116", "125", "135", "145", "155", "181", "207", "HOUSTON",
    "CANAL", "DELANCEY", "GRAND", "HUDSON", "VARICK", "CHURCH", "LAFAYETTE", "GREENWICH", "CHAMBERS", "FULTON", "WALL", "BROAD", "WATER", "ALLEN", "ESSEX", "DYCKMAN"]]
def on_avenue(p):
    """Filed on an avenue or a wide street: the ones the drawing marks arterial, and the avenues it leaves out."""
    a = " " + " ".join((p.get("address") or "").upper().split())
    return any(w in a for w in WIDE_NAMES)
SHOP_SF = [6000, 12000, 30000, 100000, 300000]
def shop_tables(blt, town):
    """Side street then avenue; each SHOP_SF size; homes above, work above."""
    def cell(L, ave, band, work):
        xs = []
        for c, p in L:
            if c in ("K2", "G1") or on_avenue(p) != ave or sum(f(p, "bldgarea") >= x for x in SHOP_SF) != band or (c[0] in "OE") != work: continue
            xs.append(round(100*f(p, "numfloors")*min(1, f(p, "retailarea")/f(p, "bldgarea"))))
        return sorted(xs)
    out = []
    for ave in (False, True):
        for band in range(len(SHOP_SF)+1):
            for work in (False, True):
                xs = cell(blt, ave, band, work)
                if len(xs) < 12: xs = cell(town, ave, band, work)      # too few here to say: the whole island's
                n = min(len(xs), 100); out.append([xs[int((i+0.5)/n*len(xs))] for i in range(n)])
    return out

def quant(xs, n):
    xs = sorted(xs); return [xs[min(len(xs)-1, int((i+0.5)/n*len(xs)))] for i in range(n)]

def main():
    P = raw("pluto.json", "https://data.cityofnewyork.us/resource/64uk-42ks.json", {
        "$select": "bbl,block,address,landuse,bldgclass,lotarea,bldgarea,resarea,officearea,retailarea,garagearea,strgearea,factryarea,numfloors,yearbuilt,yearalter1,yearalter2,lotfront,lotdepth,latitude,longitude",
        "$where": "borough='MN'", "$limit": 50000})
    H = {k: [] for k in HOODS}
    real = {k: dict(lots=0, gfa=0.0, land=0.0, fl=[], tall=0) for k in HOODS}
    for p in P:
        if not p.get("latitude") or f(p, "lotarea") <= 0 or p.get("block") in ("1373",): continue     # 1373: Roosevelt Island
        u, v = reduce(f(p, "longitude"), f(p, "latitude"))
        if not draw.coast.buffer(60).contains(draw.Point(u, v)): continue
        h = hood_of(u, v); r = real[h]
        c = use(p, h)
        if c and f(p, "yearbuilt") <= OPENING: r["lots"] += 1; r["gfa"] += f(p, "bldgarea"); r["land"] += f(p, "lotarea")
        if c: H[h].append((c, p))
    out, stats = {}, {}
    stands = lambda L: [(c, p) for c, p in L if c != "V1" and 1700 < f(p, "yearbuilt") <= OPENING and f(p, "numfloors") >= 1 and f(p, "bldgarea") > 0]
    town = [x for L in H.values() for x in stands(L)]
    shops = {}
    ranks = collections.defaultdict(list)
    for h, L in H.items():
        blt = stands(L)
        order = sorted(range(len(blt)), key=lambda i: f(blt[i][1], "numfloors") + 1e-3*(i*7919 % 997))
        for k, i in enumerate(order): ranks[blt[i][1]["block"]].append(statistics.NormalDist().inv_cdf((k+0.5)/len(blt)))
        front = [f(p, "lotfront")*0.3048 for c, p in L if f(p, "lotfront") >= 15 and f(p, "lotdepth") < 150]
        thr = [f(p, "lotfront")*0.3048 for c, p in L if f(p, "lotfront") >= 40 and f(p, "lotdepth") >= 150]
        # frontage on the street: a through lot takes both sides of the block
        share = 2*sum(thr) / max(1, 2*sum(thr) + sum(front))
        bins = []
        for lo, hi in zip(BINS, BINS[1:]):
            B = [(c, p) for c, p in blt if lo <= f(p, "lotarea") < hi]
            B.sort(key=lambda cp: (f(cp[1], "numfloors"), f(cp[1], "bldgarea")/f(cp[1], "lotarea")))
            n = min(len(B), 90)
            pick = [B[int((i+0.5)/n*len(B))] for i in range(n)]
            bins.append([[round(f(p, "numfloors")), max(1, round(100*f(p, "bldgarea")/f(p, "lotarea"))), int(f(p, "yearbuilt")), c] for c, p in pick])
        out[h] = {"front": [round(x, 1) for x in quant(front, 40)], "through": [round(share, 3), [round(x, 1) for x in quant(thr or [30], 16)]],
                  "vacant": round(sum(c == "V1" for c, _ in L)/max(1, len(L)), 3), "bins": bins, "shops": shop_tables(blt, town)}
        shp = lambda X: [round(sum(f(p, "retailarea") for _, p in X)/max(1, sum(f(p, "bldgarea") for _, p in X)), 4), round(sum(f(p, "retailarea") > 0 for _, p in X)/max(1, len(X)), 3)]
        shops[h] = {"all": shp(blt), "avenue": shp([x for x in blt if on_avenue(x[1])]), "side": shp([x for x in blt if not on_avenue(x[1])])}
        r = real[h]; fl = sorted(f(p, "numfloors") for _, p in blt)
        stats[h] = [HOODS[h][0], r["lots"], round(r["gfa"]/1e6, 1), round(r["gfa"]/max(1, r["land"]), 2), fl[len(fl)//2], fl[int(len(fl)*.9)], max(fl), out[h]["through"][0], out[h]["vacant"], len(L)]
    shops["island"] = {"all": shp(town), "avenue": shp([x for x in town if on_avenue(x[1])]), "side": shp([x for x in town if not on_avenue(x[1])])}
    json.dump(shops, open(os.path.join(HERE, "real-shops.json"), "w"), indent=0)
    # intraclass correlation of floor rank on a block (one-way, pairs)
    num = den = 0.0
    for xs in ranks.values():
        n = len(xs)
        if n < 4: continue
        num += (sum(xs)**2 - sum(x*x for x in xs)) / (n-1); den += n
    rho = num/den / statistics.pvariance([x for xs in ranks.values() for x in xs])
    with open(OUT, "w") as fh:
        fh.write("// Written by pipeline/manhattan-island/stock.py from PLUTO (NYC Open Data 64uk-42ks). Do not edit by hand.\n")
        fh.write("export const BINS_SF = " + json.dumps(BINS[1:-1]) + ";\nexport const SHOP_SF = " + json.dumps(SHOP_SF) + ";\nexport const RHO = %.3f;\n" % rho)
        fh.write("export const STOCK = JSON.parse(" + json.dumps(json.dumps(out, separators=(",", ":"))) + ");\n")
    json.dump(stats, open(os.path.join(HERE, "real.json"), "w"), indent=0)
    for k, s in stats.items(): print(k, *s, sep="\t")
    print("rho", round(rho, 3), "bytes", os.path.getsize(OUT))

def stations():
    R_ = raw("ridership.json", "https://data.ny.gov/resource/wujg-7c2s.json", {
        "$select": "station_complex_id,station_complex,latitude,longitude,sum(ridership) as riders",
        "$where": "transit_timestamp between '2024-10-09T00:00:00' and '2024-10-09T23:59:59' AND borough='Manhattan'",
        "$group": "station_complex_id,station_complex,latitude,longitude", "$limit": 5000})
    top = max(f(s, "riders") for s in R_); got = []
    for s in sorted(R_, key=lambda s: -f(s, "riders")):
        nm = s["station_complex"]
        if "RIT" in nm or "Tram" in nm: continue
        p = reduce(f(s, "longitude"), f(s, "latitude"))
        # fewer blocks, fewer stops: the busier of two that the reduction brings within a real local stop's spacing (about 1,300 ft)
        if not draw.inner.contains(draw.Point(p)) or any(math.dist(p, g["p"]) < 400 for g in got): continue
        name, _, lines = nm.partition(" (")
        got.append({"n": name, "l": lines.split(")")[0].replace(",", " "), "w": max(1, round(1000*f(s, "riders")/top)), "p": [round(p[0]), round(p[1])]})
    json.dump(got, open(os.path.join(HERE, "stations.json"), "w"), indent=0)
    print("stations", len(got), [g["n"] for g in got][:12])

if __name__ == "__main__":
    main(); stations()

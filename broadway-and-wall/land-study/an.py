import json,sys,statistics as st,math
N="area demand vacant psf builder holder income seed sales wSales wSeed opt exercise interim v k use floors sf stalls fill asIs asset wreck nqPsf nqIncome raw".split()
def load(f): return json.load(open(f))
def lots(v): return [dict(zip(N,x[1]),bbl=x[0]) for x in v]
def med(a): return st.median(a) if a else float('nan')
def q(a,p): a=sorted(a); return a[int(round((len(a)-1)*p))] if a else float('nan')

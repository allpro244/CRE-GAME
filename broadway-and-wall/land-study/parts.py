exec(open('/tmp/claude-0/s/265251629774/scratchpad/an.py').read())
import glob
R=[];n=0
for f in glob.glob('out/s-*.json'):
    for r in load(f)['log']:
        if r['t']!='parts' or None in r['start']: continue
        gsf,noi,nl,mg,site,start=r['sign']; sf,noi2,N,mg2,ey,F,cr,edge,g,cm,h=r['start']; n+=1
        if ey<=0 or noi<=0 or start<=0: continue
        b=lambda noi_,N_,mg_:(noi_/(ey/100)/(1+mg_)-N_-F)/(1+cr)
        base=b(noi2,N,mg2)
        R.append(dict(use=r['use'],spec=r['spec'],land=r['land'],start=start,site=site,base=base,noi=noi2/noi,sf=sf/gsf,N=N/nl,mg=(1+mg2)/(1+mg),cm=cm/g,edge=edge,
          fN=b(noi2,nl*sf/gsf,mg2),fnoi=b(noi*sf/gsf,N,mg2),fm=b(noi2,N,mg),all=b(noi*sf/gsf,nl*sf/gsf,mg)))
print('contracts',len(R)); f=lambda k:f"{med([r[k] for r in R]):.3f} ({q([r[k] for r in R],.1):.2f} to {q([r[k] for r in R],.9):.2f})"
for k in ('noi','sf','N','mg','cm','edge'): print(' start/sign',k,f(k))
fail=lambda k:sum(r[k]<r['land'] for r in R)/len(R)
print(' fail on day one: start sum',f"{fail('base'):.0%}",'| signing cost',f"{fail('fN'):.0%}",'| signing income',f"{fail('fnoi'):.0%}",'| signing margin',f"{fail('fm'):.0%}",'| all three',f"{fail('all'):.0%}",'| signing own',f"{fail('start'):.0%}")
import collections; print(collections.Counter((r['use'],r['spec']) for r in R).most_common(8))
hot=[r for r in R if r['cm']>1.0]; cool=[r for r in R if r['cm']<=1.0]
print(' cost draw above 1: fail',f"{sum(r['base']<r['land'] for r in hot)/max(1,len(hot)):.0%}",len(hot),' below 1: fail',f"{sum(r['base']<r['land'] for r in cool)/max(1,len(cool)):.0%}",len(cool))
for k in ('cost','income','margin'): pass

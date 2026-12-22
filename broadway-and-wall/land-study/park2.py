exec(open('/tmp/claude-0/s/265251629774/scratchpad/an.py').read())
import glob
R={}
for f in sorted(glob.glob('/tmp/claude-0/s/265251629774/scratchpad/out/y-*-0.json')):
    if 'giant' in f: continue
    D=load(f)
    for r in D['rows']:
        m=int(r['econ']['m'])
        if m not in (0,60,120,180): continue
        L=lots(r['lots']); E=r['econ']; c=895.1*E['cost']; tot=sum(x['psf']*x['area'] for x in L); V=[x for x in L if x['vacant']]; tv=sum(x['psf']*x['area'] for x in V); d70=d70t=d0=0
        for x in V:
            if x['interim']<=0 or x['stalls']<=0 or x['exercise']: continue
            y=E['cap'][0]/100+.0191; net=x['interim']*y*x['area']/x['stalls']; G=(net+c)/x['fill']
            w=3+x['wSales']+x['wSeed']; mult=(3+(x['wSales']*x['sales']/x['income'] if x['income']>0 else 0))/w
            d=lambda n: max(0,x['interim']-max(0,n)*x['stalls']/x['area']/y)*mult*x['area']
            d70+=d(G*min(.7,x['fill'])-c); d70t+=d(G*min(.7,x['fill'])*.8-c); d0+=d(0)
        R.setdefault(m,[]).append((d70/tv,d70t/tv,d0/tv,d0/tot))
for m,v in R.items(): print(m,[f"{med([x[i] for x in v]):.0%} ({min(x[i] for x in v):.0%} to {max(x[i] for x in v):.0%})" for i in range(4)],'= vacant land lost at 70% full | and a 20% parking tax | no parking at all | of all land')

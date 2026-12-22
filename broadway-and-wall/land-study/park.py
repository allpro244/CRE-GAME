exec(open('/tmp/claude-0/s/265251629774/scratchpad/an.py').read())
import glob
A={}
for f in sorted(glob.glob('/tmp/claude-0/s/265251629774/scratchpad/out/y-*-0.json')):
    D=load(f)
    for r in D['rows']:
        m=int(r['econ']['m'])
        if m not in (0,12,60,120,180) or not r['lots']: continue
        L=lots(r['lots']); V=[x for x in L if x['vacant']]; E=r['econ']
        st_=sum(x['stalls'] for x in V); used=sum(x['stalls']*max(0,x['fill']) for x in V)
        full=sum(x['stalls'] for x in V if x['fill']>=.999)
        jobs=E['occ'][0]/ (200)
        # lots where parking is over half of the lot's own value (income)
        own=[x for x in V if x['income']>0]; half=sum(x['interim']>.5*x['income'] for x in own)
        tv=sum(x['psf']*x['area'] for x in V)
        pk=sum(min(x['interim'],x['income'])*x['area'] for x in V if x['exercise']==0)
        # price parking part, at the income weight
        inc=[ (x['interim']*(E['cap'][0]/100+.0191)*x['area']/x['stalls']) for x in V if x['stalls']>0 and x['interim']>0]
        A.setdefault(m,[]).append((pk/tv if tv else 0,half/len(V),used/max(1,st_),full/max(1,st_),st_,used,used/(E['occ'][0]/1000),med(inc)/E['cost'] if inc else 0))
for m,v in A.items():
    c=lambda i,f='.0%': f"{format(med([x[i] for x in v]),f)} ({format(min(x[i] for x in v),f)} to {format(max(x[i] for x in v),f)})"
    print(m,'n',len(v),'share of vacant land $ that is parking',c(0),'| lots over half parking',c(1),'| stalls used',c(2),'| stalls in districts at 100% full',c(3),'| stalls',c(4,'.0f'),'used per 1000 sf office let',c(6,'.2f'),'net $/stall/yr over cost index',c(7,'.0f'))

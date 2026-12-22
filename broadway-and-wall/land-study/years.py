exec(open('/tmp/claude-0/s/265251629774/scratchpad/an.py').read())
import glob,re
def S_(L,k,f=lambda x:1): return sum(x[k]*x['area']*f(x) for x in L)
P=[]
for f in sys.argv[1:]:
    D=load(f); nm=f.split('/')[-1][2:-5]; R=[r for r in D['rows'] if r['lots']]
    print('\n##',nm)
    prev=None
    for r in R:
        E=r['econ']; L=lots(r['lots']); V=[x for x in L if x['vacant']]; m=int(E['m'])
        if m not in (0,11,12,13,14,24,36,60,96,120,144,180): continue
        T=S_(L,'psf'); ws=lambda x:3+x['wSales']+(x['wSeed'] if x['seed']>0 else 0)
        seed=sum(x['wSeed']*x['seed']*x['area']/ws(x) for x in L)/T; sal=sum(x['wSales']*x['sales']*x['area']/ws(x) for x in L)/T
        TV=S_(V,'psf'); inV=sum(min(x['interim'],x['income'])*x['area'] for x in V if not(x['builder']>0 and x['exercise']))
        wsal=med([x['wSales'] for x in L]); 
        zero=sum(x['income']<=0 for x in L)/len(L)
        c=E['comps'] or []
        print(f"m{m:3d} land/cost {T/1e6/E['cost']:.0f} noQ {S_(L,'nqPsf')/1e6/E['cost']:.0f} (queue takes {1-T/S_(L,'nqPsf'):.0%}) idx {E['landIdx']:.2f} | share seed {seed:.0%} sales {sal:.0%} builders {1-seed-sal:.0%} | vacant {len(V)}: parking {inV/max(1,TV):.0%} of vacant $; income=0 {zero:.0%} | comps r {[(round(x[1],2),round(x[2],1)) for x in c][:8]}")

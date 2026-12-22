exec(open('/tmp/claude-0/s/265251629774/scratchpad/an.py').read())
import glob
n=b=0; J=[];JB=[];share=[];gear=[];yr={}
for f in glob.glob('/tmp/claude-0/s/265251629774/scratchpad/out/y-*-0.json'):
    if 'giant' in f: continue
    D=load(f); prev=None
    for r in [r for r in D['rows'] if r['econ']['m']%12==0]:
        L={x['bbl']:x for x in lots(r['lots'])}; m=r['econ']['m']; tot=bnd=0
        for k,x in L.items():
            if x['vacant'] or x['asset']<=0: continue
            tot+=1; land=x['psf']*x['area']-x['wreck']; on=land>x['asIs']; bnd+=on
            yr.setdefault(m//12,[0,0]); yr[m//12][0]+=1; yr[m//12][1]+=on
            if prev and k in prev and not prev[k]['vacant'] and prev[k]['asset']>0:
                y=prev[k]; ratio=x['asset']/y['asset']; n+=1
                if ratio>2:
                    J.append((ratio,on,x['asIs']/max(1,y['asIs']),x['psf']/max(.01,y['psf']),x['asset'],y['asset'],f.split('/')[-1],m,k,x,y))
        prev=L
print('buildings marked at their site value by year',{k:f"{v[1]/v[0]:.1%}" for k,v in sorted(yr.items())})
print('building-years',n,'value more than doubled in a year',len(J),'of which marked at the site',sum(j[1] for j in J))
S_=[j for j in J if j[1]]
print('of those, builders sum rose',sum(j[9]['income']>1.5*j[10]['income'] for j in S_),'sales ratio/weight',med([(j[9]['sales']/max(.01,j[9]['income']))/(j[10]['sales']/max(.01,j[10]['income']) or 1) for j in S_ if j[10]['sales']>0 and j[9]['sales']>0]),'median land x',med([j[3] for j in S_]))
import collections
print('jumps by use now', collections.Counter(int(j[9]['use']) for j in S_), 'scheme use changed',sum(j[9]['use']!=j[10]['use'] for j in S_))
print('gearing V/(V-K) p10/50/90 on built lots at best scheme:',[round(q([x['v']/(x['v']-x['k']) for x in L.values() if not x['vacant'] and x['v']>x['k']],p),1) for p in (.1,.5,.9)])
print('noQueue share: median nqPsf/psf of jumped lots now',med([j[9]['nqPsf']/j[9]['psf'] for j in S_]),'before',med([j[10]['nqPsf']/max(.01,j[10]['psf']) for j in S_]))
for j in sorted(S_,key=lambda j:-(j[4]-j[5]))[:3]: print(round(j[0],1),j[6:9],round(j[5]),round(j[4]),{k:(j[10][k],j[9][k]) for k in('asIs','area','psf','builder','income','sales','wSales','v','k','use','floors','nqPsf')})

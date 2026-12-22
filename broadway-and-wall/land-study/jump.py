exec(open('/tmp/claude-0/s/265251629774/scratchpad/an.py').read())
import glob,sys
for tag in ('0','hs'):
    J=[];n=0;runs=0;act=[]
    for f in glob.glob(f'out/y-*-{tag}.json'):
        if 'giant' in f: continue
        runs+=1; D=load(f); prev=None
        for r in [r for r in D['rows'] if r['econ']['m']%12==0]:
            L={x['bbl']:x for x in lots(r['lots'])}
            if prev:
                for k,x in L.items():
                    y=prev.get(k)
                    if y is None: continue
                    if y['psf']>1 and x['psf']>1: act.append(abs(math.log(x['psf']/y['psf'])))
                    if x['vacant'] or y['vacant'] or y['asset']<=0: continue
                    n+=1
                    if x['asset']>2*y['asset'] and x['psf']*x['area']-x['wreck']>x['asIs']: J.append((x,y,D['town'],r['econ']['m']))
            prev=L
    if not runs: continue
    up=[j for j in J if j[0]['floors']>=1.5*j[1]['floors'] and j[1]['floors']>0]
    print(tag,'runs',runs,'building years',n,'doubled at site value',len(J),'with best height up by half or more',len(up),'use changed',sum(j[0]['use']!=j[1]['use'] for j in J),'queue share fell by over a fifth',sum((j[0]['psf']/j[0]['nqPsf'])>1.2*(j[1]['psf']/max(.01,j[1]['nqPsf'])) for j in J))
    import collections; print('  by run',collections.Counter((j[2].split('/')[-1],j[3]) for j in J).most_common(6))
    print('  V change',med([j[0]['v']/j[1]['v'] for j in J if j[1]['v']>0]),'K change',med([j[0]['k']/j[1]['k'] for j in J if j[1]['k']>0]),'land change',med([j[0]['psf']/j[1]['psf'] for j in J if j[1]['psf']>0]),'| typical one-year land move, any lot, median abs log',round(med(act),2))
    print('  best heights p50/90/99/max at yr10',end=' '); H=[x['floors'] for f in glob.glob(f'out/y-*-{tag}.json') if 'giant' not in f for r in load(f)['rows'] if r['econ']['m']==120 for x in lots(r['lots']) if x['floors']>0]; print([q(H,p) for p in (.5,.9,.99,1)])

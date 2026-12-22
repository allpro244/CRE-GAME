exec(open('/tmp/claude-0/s/265251629774/scratchpad/an.py').read())
import random
for f in sys.argv[1:]:
    D=load(f); print('\n###',D['town'].split('/')[-1],'seed',D['seed'])
    base=None
    for v in D['v']:
        L=lots(v['lots']); E=v['econ']; tot=lambda k,w=lambda x:1: sum(x[k]*x['area']*w(x) for x in L)/1e6
        p24=v['p24'] or []; pall=v['pall'] or []
        m24=med([x[1] for x in p24]); mall=med([x[1] for x in pall]); idx=E['landIdx']
        inc=tot('income'); seed=tot('seed'); T=tot('psf')
        sd=tot('seed')/idx  # seed per unit of index
        by={x['bbl']:x for x in L}
        # panel bids against the lot's own income value
        r=[x[2]/(by[x[0]]['income']*by[x[0]]['area']) for x in pall if by[x[0]]['income']>0]
        # chance of the draw: 24 of all vacant lots, stratified the same way (every step from a different start)
        n=len(pall); step=max(1,n//24); alts=[med([pall[i][1] for i in range(o,n,step)][:24]) for o in range(step)] if n>=48 else []
        random.seed(1); bs=[med([random.choice(pall)[1] for _ in range(24)]) for _ in range(400)] if n>=8 else [float('nan')]
        dealt=(inc+sd*m24)/2; dall=(inc+sd*mall)/2
        if base is None: base=dict(inc=inc,seed=sd*m24,m24=m24,mall=mall,T=dealt,Ta=dall)
        print(f" sw {v['sw']:6d} idx now {idx:.2f} panel24 {m24:.2f} ({m24/base['m24']-1:+.0%}) n{len(p24)} | all vacant {mall:.2f} ({mall/base['mall']-1:+.0%}) n{n} | 24-draw 90% range {q(bs,.05):.2f}-{q(bs,.95):.2f} | bid/income p10/50/90 {q(r,.1):.2f}/{med(r):.2f}/{q(r,.9):.2f}")
        print(f"        income ${inc:.0f}M ({inc/base['inc']-1:+.1%}) seed at its index ${sd*m24:.0f}M ({sd*m24/base['seed']-1:+.1%}) price ${dealt:.0f}M ({dealt/base['T']-1:+.1%}) = builders {(inc-base['inc'])/2/base['T']:+.1%} + start price {(sd*m24-base['seed'])/2/base['T']:+.1%}")
        if v is D['v'][0]:
            vac=[x for x in L if x['vacant']]; pk=lambda S: sum(min(x['interim'],x['psf'])*x['area'] for x in S)
            print(f"        vacant {len(vac)} of {len(L)} lots; income value: exercise (build now) {sum(x['exercise'] for x in vac):.0f} vacant; zero income {sum(x['income']<=0 for x in L)}; interim/income on vacant p50/p90 {med([x['interim']/x['income'] for x in vac if x['income']>0]):.2f}/{q([x['interim']/x['income'] for x in vac if x['income']>0],.9):.2f}; total interim/income on vacant {sum(x['interim']*x['area'] for x in vac)/max(1,sum(x['income']*x['area'] for x in vac)):.2f}; stalls {sum(x['stalls'] for x in vac):.0f}; fill p10/50/90 {q([x['fill'] for x in vac],.1):.2f}/{med([x['fill'] for x in vac]):.2f}/{q([x['fill'] for x in vac],.9):.2f}")
            u={0:0,1:0,2:0,3:0}
            for x in L:
                if x['use']<4: u[int(x['use'])]+=x['sf']
                elif x['use']>=10: u[3 if x['use']>=16 else 1]+=x['sf']
            print('        best scheme sf over stock by use', [f"{u[k]/1e6:.1f}M/{E['stock'][k]/1e6:.1f}M={u[k]/E['stock'][k]:.1f}x" for k in u],'absorb12',E['absorb12'],'hist',E['hist'])

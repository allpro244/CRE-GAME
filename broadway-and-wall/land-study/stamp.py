exec(open('/tmp/claude-0/s/265251629774/scratchpad/an.py').read())
import glob
def corr(a,b): return st.correlation(a,b)
for t in ["village-1","village-2","harbour-3","harbour-5","metropolis-4","metropolis-6","giant1"]:
    try: D=load(f'out/open-{t}.json')
    except: continue
    v=D['v'][0]; L=lots(v['lots']); V=[x for x in L if x['vacant']]
    P=[x for x in L if x['income']>0 and x['seed']>0]
    r=[x['seed']/x['income'] for x in P]
    by={x['bbl']:x for x in L}; pan=[p for p in v['pall'] if by[p[0]]['income']>0]
    # error of each as a guess of the street's bid, on vacant lots, after centring
    e1=[math.log(p[2]/(by[p[0]]['income']*by[p[0]]['area'])) for p in pan]; e2=[math.log(p[1]) for p in pan]
    mad=lambda e:1.4826*med([abs(x-med(e)) for x in e])
    tb=sum(p[2] for p in pan)/sum(by[p[0]]['income']*by[p[0]]['area'] for p in pan)
    print(f"{t:13} median demand vacant {med([x['demand'] for x in V]):.0f} all {med([x['demand'] for x in L]):.0f} | vacant share of lots {len(V)/len(L):.0%}, of builders' value {sum(x['income']*x['area'] for x in V)/sum(x['income']*x['area'] for x in L):.0%} | start/builders p10/50/90 {q(r,.1):.2f}/{med(r):.2f}/{q(r,.9):.2f} | bids stray from builders' sum {mad(e1):.2f}, from the stamp {mad(e2):.2f} (log) | total bids/builders' value {tb:.2f}; lots drawing no bid {len(V)-len(v['pall']) if t!='giant1' else 'na'}")
    for u in v and D['v']:
        if u['sw'] in (32,39039):
            by2={x['bbl']:x for x in lots(u['lots'])}; tb2=sum(p[2] for p in u['pall'] if by2[p[0]]['income']>0)/sum(by2[p[0]]['income']*by2[p[0]]['area'] for p in u['pall'] if by2[p[0]]['income']>0)
            print('      rules',u['sw'],f"total bids/builders' value {tb2:.2f} ({tb2/tb-1:+.0%}); vacant bids $ change {sum(p[2] for p in u['pall'])/sum(p[2] for p in v['pall'])-1:+.0%}")

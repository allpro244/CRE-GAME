exec(open('/tmp/claude-0/s/265251629774/scratchpad/an.py').read())
import os,glob
T=["village-1","village-2","harbour-3","harbour-5","metropolis-4","metropolis-6","giant1"]
def rd(t,s,w):
    f=f'/tmp/claude-0/s/265251629774/scratchpad/out/d-{t}-{s}-{w}.json'
    if not os.path.exists(f): return None
    v=load(f)['v'][0]; L=lots(v['lots']); E=v['econ']; tot=lambda k: sum(x[k]*x['area'] for x in L)/1e6
    return dict(idx=E['landIdx'],inc=tot('income'),seed=tot('seed'),price=tot('psf'),env=tot('seed')/E['landIdx'],re=med([x[1] for x in v['p24'] or []]))
G={}
for t in T:
    for s in (777,4242,1,2):
        a=rd(t,s,0)
        if a: print(f"{t:13} {s:5} A idx {a['idx']:.2f} re-read {a['re']:.2f} price {a['price']:.0f} inc {a['inc']:.0f} seed {a['seed']:.0f}",end=' ')
        for w,n in ((32,'every height'),(127,'C'),(39039,'plan'),(1,'FAR off'),(33,'FAR+height')):
            b=rd(t,s,w)
            if a and b:
                G.setdefault((t,n),[]).append((b['idx']/a['idx'],b['price']/a['price'],(b['inc']-a['inc'])/2/a['price'],(b['seed']-a['seed'])/2/a['price'],b['inc']/a['inc']))
        if a: print()
print('\nre-dealt openings; medians and ranges over seeds: index ratio | price | of which builders | of which start price')
for k,v in G.items():
    c=lambda i: f"{med([x[i] for x in v])-1:+.0%} ({min(x[i] for x in v)-1:+.0%} to {max(x[i] for x in v)-1:+.0%})"
    d=lambda i: f"{med([x[i] for x in v]):+.0%} ({min(x[i] for x in v):+.0%} to {max(x[i] for x in v):+.0%})"
    print(f"{k[0]:13} {k[1]:13} n{len(v)} idx {c(0)} | price {c(1)} | builders {d(2)} | start {d(3)}")

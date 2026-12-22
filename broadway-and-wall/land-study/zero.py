exec(open('/tmp/claude-0/s/265251629774/scratchpad/an.py').read())
import glob
for f in sorted(glob.glob('out/d-*-0.json')):
    v=load(f)['v'][0]; L=lots(v['lots']); z=[x for x in L if x['income']<=0]; b={p[0] for p in v['p24']}
    print(f[6:-7],len(z),'of',len(L),f"{len(z)/len(L):.0%}; their share of today's land ${sum(x['psf']*x['area'] for x in z)/sum(x['psf']*x['area'] for x in L):.1%}")

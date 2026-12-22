exec(open('/tmp/claude-0/s/265251629774/scratchpad/an.py').read())
import glob
def sm(f):
    D=load(f); T={}
    for r in D['rows']:
        m=int(r['econ']['m'])
        if r['lots'] and (m%12==0 or m in (11,13)): T[m]=sum(x['psf']*x['area'] for x in lots(r['lots']))/r['econ']['cost']
    y=[m for m in sorted(T) if m%12==0]
    return dict(open=T[0],m11=T[11],mean=st.mean(T[m] for m in y if m>=24),end=T[max(y)],sign=sum(r['t']=='sign' for r in D['log']),sales=len(D['comps']),swing=st.stdev([math.log(T[b]/T[a]) for a,b in zip(y[2:],y[3:])]))
for tag in ('ns','hs'):
    G={}
    for f in glob.glob(f'out/y-*-{tag}.json'):
        a=sm(f.replace(f'-{tag}.','-0.')); b=sm(f)
        for k in a: G.setdefault(k,[]).append(b[k]/a[k])
        G.setdefault('own open to m11',[]).append(b['m11']/b['open']); G.setdefault('today open to m11',[]).append(a['m11']/a['open'])
    if G: print(tag,'n',len(G['open']))
    for k,v in G.items():
        l=[math.log(x) for x in v]; print(f"   {k}: mean ratio {math.exp(st.mean(l)):.2f}, se(log) {st.stdev(l)/len(l)**.5:.2f}, range {min(v):.2f} to {max(v):.2f}")

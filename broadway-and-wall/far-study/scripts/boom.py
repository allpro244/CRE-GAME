exec(open('an2.py').read())
for k in sorted(D,key=lambda k:(k[0],k[1],['A','B','A+s','C','C45'].index(k[2]))):
    d=D[k];a,b=boom(d);J=[j for j in d['jobs'] if not j['opening']]
    B=[j for j in J if j['startM']<=b]
    def s(j):
        if not j: return '-'
        w=j['why'] or {}
        return f"{j['use'][:6]} {j['sf']/1e3:.0f}k {j['floors']:.0f}fl m{j['startM']:.0f} {100*j['shareOfStock']:.1f}% occ24 {'n/a' if j.get('occ24') is None else format(j['occ24'],'.2f')} best {w.get('kernelBest')} {w.get('stops')} ltc {(j['loan'] or 0)/(j['cost'] or 1):.2f}"
    big=lambda L:max(L,key=lambda j:j['sf'],default=None)
    shr=lambda L:max(L,key=lambda j:j['shareOfStock'],default=None)
    off=[j for j in B if j['use']=='office']
    print(k[0],k[1],k[2],f'boom to m{b} starts {len(B)}\n   any {s(big(B))}\n   office {s(big(off))}\n   top share {s(shr([j for j in B if j["use"]in("office","multifamily")]))}')
    big_=[j for j in J if j['sf']>=60000 and j['why']]
    import collections
    print('   60k+ starts',len(big_),dict(collections.Counter(j['why'].get('stops') for j in big_)),'built below kernel best',sum(j['floors']<(j['why'].get('kernelBest') or j['floors'])-.5 for j in big_),'above',sum(j['floors']>(j['why'].get('kernelBest') or j['floors'])+.5 for j in big_))

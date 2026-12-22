exec(open('an2.py').read())
for k in sorted(D):
    d=D[k]; a,b=boom(d); J=[j for j in d['jobs'] if not j['opening']]
    def show(j,tag):
        w=j['why'] or {}; pl=[p for p in d['plans'] if p['bbl']==j['bbl'] and p['m']<=j['startM']]
        print(f"  {tag}: {j['use']} {j['sf']/1e3:.0f}k sf {j['floors']:.0f} fl lot {w.get('lot',0):.0f} start m{j['startM']:.0f} phase {j['phase']} share of stock {100*j['shareOfStock']:.1f}% occ24 {j.get('occ24')} delivered {j.get('delivered')} ended {j.get('ended')} loan/cost {(j['loan'] or 0)/(j['cost'] or 1):.2f} kernel best {w.get('kernelBest')} stops {w.get('stops')} slender {w.get('slender') and round(w['slender'],1)}")
    print(k,'first boom m',a,'-',b,'starts',len(J))
    B=sorted([j for j in J if a<=j['startM']<=b],key=lambda j:-j['sf'])
    for j in B[:1]: show(j,'boom largest')
    for j in sorted(J,key=lambda j:-j['sf'])[:1]:
        if not B or j is not B[0]: show(j,'run largest ')
    T=sorted(J,key=lambda j:-j['floors'])[:1]
    for j in T: show(j,'tallest     ')
    oc=[j['occ24'] for j in J if j.get('occ24') is not None and j['sf']>=50000]
    if oc: print(f"  50k+ sf starts with a 24-month reading: {len(oc)}, occupancy mean {sum(oc)/len(oc):.2f} min {min(oc):.2f}")

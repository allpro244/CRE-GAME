exec(open('an2.py').read())
import math,collections
T=sorted({(t,s) for t,s,v in D if not t.startswith('giant')})
tq={1:12.7,2:4.30,3:3.18,4:2.78,5:2.571}
def ci(a,b,ms):
    print(f'\n{b}/{a}: ratio of paired runs, averaged by town first (95% range over towns)')
    for m in ms:
        by=collections.defaultdict(list)
        for t,s in T:
            if (t,s,a) in D and (t,s,b) in D:
                x,y=M((t,s,a))[m],M((t,s,b))[m]
                if x and y: by[t].append(math.log(y/x))
        z=[st.mean(v) for v in by.values()]
        if len(z)<3: continue
        h=tq[len(z)-1]*st.stdev(z)/math.sqrt(len(z)); g=st.mean(z)
        print(f"  {m:20} {math.exp(g):.2f} ({math.exp(g-h):.2f}-{math.exp(g+h):.2f}) towns up {sum(v>0 for v in z)}/{len(z)} {'CLEAR' if abs(g)>h else ''}")
ms=['land0','land5','land avg','land15','p99 15','max 15','starts','start ksf','signed','signed ksf','deliv ksf','tallest signed','tallest start','largest start ksf','failed','firms']+[a+u for u in U for a in('vac ','rent15 ')]
for b in ['C','B','A+s']: ci('A',b,ms)
print()
for v in ['A','B','A+s','C','C45']:
    ks=[k for k in D if k[2]==v]
    J=[j for k in ks for j in D[k]['jobs'] if not j['opening']]
    for lab,F in [('office 50k+',lambda j:j['use']=='office' and j['sf']>=5e4),('flats 50k+',lambda j:j['use']=='multifamily' and j['sf']>=5e4)]:
        o=[j['occ24'] for j in J if F(j) and j.get('occ24') is not None]
        n=sum(F(j) for j in J)
        if o: print(v,'runs',len(ks),lab,'started',n,'read at 24m',len(o),f'mean {st.mean(o):.2f} median {st.median(o):.2f} min {min(o):.2f} under 60% full {sum(x<.6 for x in o)}')
    b=[j for j in J if j['sf']>=6e4 and j['why'] and j['why'].get('kernelBest')]
    print('   60k+ with a best height',len(b),'built within half a floor of best',sum(abs(j['floors']-j['why']['kernelBest'])<=.5 for j in b),'shorter',sum(j['floors']<j['why']['kernelBest']-.5 for j in b),'taller',sum(j['floors']>j['why']['kernelBest']+.5 for j in b),'stops',dict(collections.Counter(j['why']['stops'] for j in b).most_common()),'loan/cost median',round(st.median([j['loan']/j['cost'] for j in b if j['loan']]),2))
    pl=[p for k in ks for p in D[k]['plans'] if not p['opening']]
    m=sum(1 for k in ks for j in D[k]['jobs'] if not j['opening'] and any(p['bbl']==j['bbl'] and p['m']<=j['startM'] for p in D[k]['plans']))
    print('   signed',len(pl),'started',len(J),'of which had a recorded signed scheme',m)
print('wall s A/C pairs',[(k[0],k[1],round(D[k]['wallS']),round(D[(k[0],k[1],'C')]['wallS'])) for k in sorted(D) if k[2]=='A' and (k[0],k[1],'C') in D])
print('gameOver',[k for k in D if D[k]['rows'][-1]['over']],'short runs',[k for k in D if D[k]['rows'][-1]['m']<180])

import json,sys,glob,statistics as st,re,collections
K=['office','retail','multifamily','industrial']; S={'office':'off','retail':'ret','multifamily':'mf','industrial':'ind'}
def load(p):
    out=[]
    for l in open(p):
        try: out.append(json.loads(l))
        except Exception: break
    return out
def med(x): x=[y for y in x if y is not None]; return st.median(x) if x else float('nan')
def mean(x): x=[y for y in x if y is not None]; return sum(x)/len(x) if x else float('nan')
def table(R,step=1):
    print('yr   | '+' | '.join(f"{S[k]:>4} rent(eff,real) vac  cap  strt cmpl pencil/hurd" for k in K))
    n=(len(R)-1)//12
    for y in range(0,n,step):
        W=R[y*12+1:(y+step)*12+1]; e=W[-1]; row=[]
        for k in K:
            r=mean([w['effRentIdx'][k]/w['cpi'] for w in W]); vac=mean([w['cityVac'][k] for w in W])*100; cap=mean([w['capRate'][k] for w in W])
            stock=mean([w['stock'][k] for w in W]); s=sum(w['decidedMonth'][k] if w.get('decidedMonth') else 0 for w in W)/stock*100
            c=sum(w['brokeMonth'][k] if w.get('brokeMonth') else 0 for w in W)/stock*100
            sp=[w['sitePencil'][k] for w in W if w.get('sitePencil')]
            row.append(f"{r:7.2f} {vac:5.1f} {cap:5.2f} {s:5.2f} {c:5.2f} {mean(sp):5.2f}")
        l=mean([w['landIdx']/w['cpi'] for w in W]); 
        print(f"{y:3d} | "+' | '.join(row)+f" | land {l:5.2f} idx {mean([w['indexRate'] for w in W]):5.2f} cr {mean([w['creditIdx'] for w in W]):4.2f} cpi {e['cpi']:4.2f} ue {mean([w['unemployment'] for w in W])*100:4.1f} pop {e['population']:7.0f}")
def cap(R,step=1):
    n=(len(R)-1)//12
    print('yr | sales n, px/mv med, cap traded med | land sales | slLTV50/90 cl | arr | orig LTV med n | broke jobs | firms n born fail | builders live fail | bank app/cr, co% , fails | listings distress')
    for y in range(0,n,step):
        W=R[y*12+1:(y+step)*12+1]; e=W[-1]
        sales=[c for w in W for c in w['sales']]; pm=[c['price']/c['mv'] for c in sales if c.get('mv')]
        land=[c for c in sales if c['cls']=='land']; pml=[c['price']/c['mv'] for c in land if c.get('mv')]
        o=[x[1]/x[2] for w in W for x in w['orig'] if x[2]]
        rate=[x[3] for w in W for x in w['orig']]
        br=sum(len(w['broke']) for w in W); born=sum(len(w['firms']['born']) for w in W); fl=[f for w in W for f in w['firms']['failed']]
        bs=e.get('builders') or {}; bf=sum(len((w.get('builders')or{}).get('failed',[])) for w in W)
        co=e['lenders'] and sum(l['co'] for l in e['lenders'])-sum(l['co'] for l in R[y*12]['lenders']); bk=sum(l['book'] for l in e['lenders'])
        print(f"{y:3d} | {len(sales):3d} {med(pm):5.2f} {med([c.get('capRate') for c in sales if c.get('capRate')]):5.2f} | {len(land):3d} {med(pml):5.2f} | {e['sl']['ltv50'] or 0:4.2f} {e['sl']['ltv90'] or 0:4.2f} {e['cl']['ltv50'] or 0:4.2f} | {e['sl']['arr']:3d}/{e['sl']['n']:3d} {e['cl']['arr']:3d}/{e['cl']['n']:3d}| {med(o):4.2f} {len(o):3d} r{med(rate):5.2f} | {br:3d} | {e['firms']['n']:3d} +{born:2d} -{len(fl):2d} | {bs.get('live',0):3d} -{bf:2d} | {mean([w['bankApp'] for w in W]):4.2f} co {co/bk*100 if bk else 0:5.2f}% f{sum(len(w['fails']) for w in W)} | {e['listings']['n']:3d} {e['listings']['distress']:3d}")
if __name__=='__main__':
    for p in sys.argv[2:]:
        R=load(p); print('\n==',p,len(R)-1,'months'); step=int(sys.argv[1]); table(R,step); cap(R,step)

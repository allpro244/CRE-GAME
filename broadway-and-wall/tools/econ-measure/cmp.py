# paired seeds: base dir vs patched dir; mean of each and the paired change +- s.e. (rows where |change| > 2 s.e. marked *)
import sys,glob,collections,os
from an import load,K,S,med,mean
def run(d,seeds):
    A={}
    cur=[None]
    def add(k,v):
        if v is not None and v==v: A.setdefault(k,{})[cur[0]]=v
    ps=[f'{d}/s{n}.jsonl' for n in seeds]
    for p in ps:
        cur[0]=p.split('/')[-1]
        R=load(p)
        if len(R)<361: print('short',p,len(R)); continue
        for d in range(3):
            W=R[d*120+1:(d+1)*120+1]
            for k in K:
                t=f'd{d+1} {S[k]}'
                add(t+' vac%',mean([w['cityVac'][k] for w in W])*100); add(t+' months vac<2%',100*mean([w['cityVac'][k]<0.02 for w in W]))
                add(t+' real rent chg %/yr',100*((W[-1]['effRentIdx'][k]/W[-1]['cpi'])/(W[0]['effRentIdx'][k]/W[0]['cpi']))**(1/10)-100)
                add(t+' cap-10y pp',mean([w['capRate'][k]-w['indexRate'] for w in W])); add(t+' unmet %stock',100*mean([(w['structTight']or{}).get(k,0) for w in W]))
                add(t+' starts %stk/yr',10*mean([ (sum(j['sf']*j['mix'].get(k,0) for w in W for j in w['broke']))/mean([w['stock'][k] for w in W])]))
                add(t+' stock chg %/yr',100*(W[-1]['stock'][k]/W[0]['stock'][k])**.1-100)
                pen=[((w['sitePencil']or{}).get(k,0)>(w['siteHurdle']or{}).get(k,9)) for w in W]; add(t+' months pencil>hurdle%',100*mean(pen))
                add(t+' months pencil & no pipe%',100*mean([a and w['pipeline'][k]<2000 for a,w in zip(pen,W)]))
                C=[c for w in W for c in w['sales'] if c['cls']==k and c.get('mv')]
                add(t+' px/mv market',med([c['price']/c['mv'] for c in C if not c.get('distress') and not c.get('offMarket')])); add(t+' px/mv distress',med([c['price']/c['mv'] for c in C if c.get('distress')]))
            t=f'd{d+1} '
            add(t+'firms born/yr',sum(len(w['firms']['born']) for w in W)/10); add(t+'firms failed/yr',sum(len(w['firms']['failed']) for w in W)/10); add(t+'firms live',mean([w['firms']['n'] for w in W]))
            add(t+'street LTV50',mean([w['sl']['ltv50'] for w in W])); add(t+'city LTV50',mean([w['cl']['ltv50'] for w in W]))
            add(t+'bank appetite',mean([w['bankApp'] for w in W])); add(t+'bank fails',sum(len(w['fails']) for w in W))
            co=sum(l['co'] for l in W[-1]['lenders'])-sum(l['co'] for l in W[0]['lenders']); bk=mean([sum(l['book'] for l in w['lenders']) for w in W]); add(t+'charge-offs %/yr',co/bk*10)
            add(t+'land real chg %/yr',100*((W[-1]['landIdx']/W[-1]['cpi'])/(W[0]['landIdx']/W[0]['cpi']))**.1-100)
            yr=[mean([w['landIdx']/w['cpi'] for w in W[i:i+12]]) for i in range(0,120,12)]; add(t+'land yr swing (max/min)',max(yr)/min(yr))
            add(t+'sales/yr',sum(1 for w in W for c in w['sales'] if c['cls']!='land')/10); add(t+'demolished',(W[-1]['demo']or 0)-(W[0]['demo']or 0)); add(t+'index rate',mean([w['indexRate'] for w in W])); add(t+'unemp%',100*mean([w['unemployment'] for w in W]))
    return A
b,n=sys.argv[1:3]; seeds=sorted({os.path.basename(x)[1:-6] for x in glob.glob(b+'/s*.jsonl')}&{os.path.basename(x)[1:-6] for x in glob.glob(n+'/s*.jsonl')},key=int)
if len(sys.argv)>3: seeds=sys.argv[3].split(',')
A,B=run(b,seeds),run(n,seeds); print('seeds',seeds); allrows='-a' in sys.argv
T=collections.defaultdict(dict)
for k in A:
    c=[s for s in A[k] if s in B.get(k,{})]
    if len(c)<2: continue
    x=[A[k][s] for s in c]; y=[B[k][s] for s in c]; df=[q-p for p,q in zip(x,y)]; m=mean(df); se=(sum((v-m)**2 for v in df)/(len(df)-1)/len(df))**.5
    d,r=k.split(' ',1); T[r][d]=f"{mean(x):7.2f} {mean(y):7.2f} {m:+6.2f}±{se:4.2f}{'*' if abs(m)>2*se and se>0 else ' '}"
print(f"{'metric':26s} | {'yrs 1-10: before after change':32s}| 11-20{'':27s}| 21-30")
for r in sorted(T,key=lambda x:(x.split(' ',1)[1] if x[:3] in('off','ret','mf ','ind') else '~'+x,x)): print(f'{r:26s} |',' | '.join(T[r].get(d,'-').ljust(31) for d in('d1','d2','d3')))

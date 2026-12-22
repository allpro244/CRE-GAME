exec(open('/tmp/claude-0/s/265251629774/scratchpad/an.py').read())
import glob
allr={1.25:[],0.8:[]}; cnt={1.0:0,1.25:0,0.8:0}; med_r={1.0:[],1.25:[],0.8:[]}; unp={1.25:[],0.8:[]}
for f in glob.glob('/tmp/claude-0/s/265251629774/scratchpad/out/e-*.json'):
    D=load(f); by={}
    for r in D['runs']: by.setdefault(r['start'],[]).append(r)
    for st_,rs in by.items():
        ok=lambda c: c[2]>0 and c[5] and not c[6]
        A=[{c[1]:c for c in r['comps'] if ok(c)} for r in rs]
        assert A[0]=={}or all(A[0][b][2]==A[1][b][2] for b in A[0]) , 'control differs'
        for r,a in zip(rs[1:],A[1:]):
            cnt[r['k']]+=len(a); med_r[r['k']]+=[math.log(c[3]/c[5]) for c in a.values()]
            if r['k']!=1.0:
                for b in a:
                    if b in A[0]: allr[r['k']].append((math.log(a[b][2]/A[0][b][2]),a[b][0],abs(a[b][0]-A[0][b][0]),f))
print('sales counted',cnt)
for k,v in allr.items():
    if not v: continue
    e=[x[0]/math.log(k) for x in v]; print('estimate x',k,'same lots sold in both',len(v),'median price move',f"{math.exp(med([x[0] for x in v]))-1:+.1%}",'mean',f"{math.exp(st.mean([x[0] for x in v]))-1:+.1%}",'se',round(st.stdev([x[0] for x in v])/len(v)**.5,3),'pass-through mean',round(st.mean(e),2),'median',round(med(e),2))
    late=[x[0] for x in v if x[1]%12>=6]; 
    if len(late)>3: print('   sold in the second half year',len(late),f"{math.exp(st.mean(late))-1:+.1%}")
for k,v in med_r.items(): print('k',k,'median price / builders value',round(math.exp(med(v)),2),'mean log',round(st.mean(v),3),'se',round(st.stdev(v)/len(v)**.5,3),len(v))

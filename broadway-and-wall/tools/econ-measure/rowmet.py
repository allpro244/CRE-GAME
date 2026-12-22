# rowmet.py <run>...: each row's own figures, 8 towns x 30 years, by decade
import json,sys,collections,statistics as st
def load(d,s): return [json.loads(l) for l in open(f'out/{d}/s{s}.jsonl')]
def one(d):
    out=collections.defaultdict(list)
    for s in range(1,9):
        R=load(d,s); last={}; A=collections.Counter()
        for w in R:
            m=int(w['m'])
            dd=min(2,max(0,(m-1)//120)); jan=m%12==1; key='jan' if jan else 'oth'
            if m>0: A[dd,key,'n']+=w['sl']['n']; A[dd,key,'late']+=w['sl']['arr']
            for r in w.get('firmRows') or []:
                jan=True
                if jan and r['cap'] in('private_operator','family_office','owner_user','developer_owner','cross_border'):
                    A[dd,'priv','n']+=1; A[dd,'priv','cash']+=r['cash']
                if jan and r['cap']=='reit_listed':
                    c=(r.get('dist') or 0,r.get('tax') or 0)
                    if r['id'] in last:
                        q,t=c[0]-last[r['id']][0],c[1]-last[r['id']][1]
                        if t>0 or q>0: A['reit','n']+=1; A['reit','zero']+=q<=0; A['reit','d']+=q; A['reit','t']+=t
                    last[r['id']]=c
        for dd in range(3):
            for k in('jan','oth'):
                if A[dd,k,'n']: out[f'street loans behind, {"January" if k=="jan" else "other months"} %',dd].append(100*A[dd,k,'late']/A[dd,k,'n'])
            if A[dd,'priv','n']: out['private owners cash $M a firm',dd].append(A[dd,'priv','cash']/A[dd,'priv','n']/1e6)
        if A['reit','n']: out['REIT years with no dividend %',0].append(100*A['reit','zero']/A['reit','n'])
        for dd in range(3):
            W=R[dd*120+1:(dd+1)*120+1]; o=collections.Counter()
            for w in W:
                for x in w['orig']: o[x[5]]+=x[4]
            T=sum(o.values())
            if T: out['Cordage share of new loans %',dd].append(100*sum(v for k,v in o.items() if k and 'ordage' in k)/T)
    return out
X={d:one(d) for d in sys.argv[1:]}
for k in sorted({k for x in X.values() for k in x}):
    print(f'{k[0]:36s} decade {k[1]+1} ',' '.join(f'{d}: {st.mean(X[d][k]):7.2f}' if X[d].get(k) else f'{d}: -' for d in X))

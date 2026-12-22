import json,sys
def L(n): return [json.loads(l) for l in open(f'out/yg_{n}.jsonl')]
a,b=sys.argv[1:3]
A,B=L(a),L(b)
for k in('industrial','office','retail','multifamily'):
    for n,R in(('before',A),('after',B)):
        W=R[1:]; st=sum(w['stock'][k] for w in W)/len(W)
        print(k,n,'vac %.2f%%'%(100*sum(w['cityVac'][k] for w in W)/len(W)),'unmet %.2f%%'%(100*sum((w['structTight'] or {}).get(k,0) for w in W)/len(W)),'real rent %/yr {:.2f}'.format(100*((W[-1]['effRentIdx'][k]/W[-1]['cpi'])/(W[0]['effRentIdx'][k]/W[0]['cpi']))**(1/10)-100),'starts %%/yr %.2f'%(10*sum(j['sf']*j['mix'].get(k,0) for w in W for j in w['broke'])/st))
print('unemployment',*('%.2f'%(100*sum(w['unemployment'] for w in R[1:])/len(R[1:])) for R in(A,B)))

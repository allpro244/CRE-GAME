exec(open('/tmp/claude-0/s/265251629774/scratchpad/an.py').read())
import glob,collections
G=[];St=[]
for f in glob.glob('/tmp/claude-0/s/265251629774/scratchpad/out/y-*-0.json'):
    D=load(f)
    sg={}
    for r in D['log']:
        if r['t']=='sign': sg[(r['bbl'],r['m'])]=r; G.append(r)
    for r in D['log']:
        if r['t']=='start': r['sg']=sg.get((r['bbl'],r['dec'])); St.append(r)
print('signed',len(G),'started or tried',len(St))
nm=['start sum, same month','with 19 month lead','with product','no outlook','lead+product, no outlook, no stretch']
for sel,lab in ((lambda r:True,'all'),(lambda r:r['prod'],'site-planned products'),(lambda r:not r['prod'] and not r['redev'],'plain, open land'),(lambda r:r['redev'],'redevelopment')):
    S_=[r for r in G if sel(r)]
    if not S_: continue
    print(lab,len(S_)); 
    for i,n in enumerate(nm):
        ok=[r for r in S_ if r['b'][i] is not None]; bad=[r for r in ok if r['b'][i]<r['land']]
        print(f"   {n}: fails on signing day {len(bad)}/{len(ok)} = {len(bad)/max(1,len(ok)):.0%}; its site value / signing's {med([r['b'][i]/r['limit'] for r in ok if r['limit']>0]):.2f}")
go=lambda r: r['b'] is not None and r['b']>=max(r['w'] or 0,r['s'] or 0)
F=[r for r in St if not go(r)]; print('fails the start sum when due',len(F),'of',len(St))
F1=[r for r in St if r['now1'] is not None]
print(' of those with a comparable signing sum today:',len(F1),'start sum passes',sum(go(r) for r in F1),'signing sum passes (site value >= estimate)',sum(r['now1']>=(r['s'] or 0) for r in F1),'both',sum(go(r) and r['now1']>=(r['s'] or 0) for r in F1),'signing passes, start fails',sum((not go(r)) and r['now1']>=(r['s'] or 0) for r in F1))
X=[r for r in F1 if not go(r) and r['now1']>=(r['s'] or 0)]
print('   among them: waiting worth more',sum((r['w'] or 0)>(r['b'] or -9e99) and (r['b'] or -9e99)>=(r['s'] or 0) for r in X),'below estimate',sum((r['b'] or -9e99)<(r['s'] or 0) for r in X),'not fundable',sum(not r['fundable'] for r in X))
Y=[r for r in St if r['price']]; 
print('price agreed vs what start needs: contract below site value but estimate above it',sum((r['b'] or -9e99)>=r['price'] and (r['b'] or -9e99)<(r['s'] or 0) for r in Y),'of',len(Y))

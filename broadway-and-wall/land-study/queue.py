exec(open('/tmp/claude-0/s/265251629774/scratchpad/an.py').read())
import glob
Q={}
for f in sorted(glob.glob('/tmp/claude-0/s/265251629774/scratchpad/out/y-*-0.json')):
    D=load(f); T={}
    for r in D['rows']:
        if r['lots']:
            L=lots(r['lots']); T[int(r['econ']['m'])]=(sum(x['psf']*x['area'] for x in L),sum(x['nqPsf']*x['area'] for x in L),r['econ'])
    Q.setdefault('step 12 to 13',[]).append(T[13][0]/T[12][0]-1); Q.setdefault('same, queue off',[]).append(T[13][1]/T[12][1]-1)
    for m in T:
        if m>=13 and m!=14: Q.setdefault(f'queue takes m{m}',[]).append(1-T[m][0]/T[m][1])
    y=[m for m in sorted(T) if m%12==0 and m>=24]
    Q.setdefault('yearly land swing, sd of log',[]).append(st.stdev([math.log(T[b][0]/T[a][0]) for a,b in zip(y,y[1:])]))
    Q.setdefault('land fell from open to m11',[]).append(T[11][0]/T[11][2]['cost']/(T[0][0]/T[0][2]['cost'])-1)
    Q.setdefault('index m24 over m0',[]).append(T[24][2]['landIdx']/T[0][2]['landIdx']-1)
for k,v in Q.items(): print(k,f"median {med(v):.2f} range {min(v):.2f} to {max(v):.2f} n{len(v)}")

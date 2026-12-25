#!/usr/bin/env python3
# WHAT THE THREADS THAT BUILD A TOWN SHARE (godot/world.gd _aside says why it matters). Reads the scripts and prints, for each stretch in
# which two or three of them run side by side, the functions more than one of them can reach and the lists one writes while
# another reads. Every one of those was looked at and is in READ below with its reason; a new one fails the check.
#   python3 tools/check-lanes.py [show]        show: with the source of every shared function
# What makes a shared function safe: no operator on an untyped value. `abs(x) * 2` and `a / max(1, n)` are such (abs, max, min and clamp
# answer untyped: use absf, maxi ...), and so is anything taken from a Dictionary or an Array before it has a type.
# It goes by names, so it can name too much; it cannot see a call by a name it does not know (Callable, call_deferred).
import os
import re,sys,itertools
SHOW='show' in sys.argv
G=os.path.join(os.path.dirname(os.path.abspath(__file__)),'../godot/')
FILES=['world','mason','streets','sites','landmarks','street_plan','edge_roads','park','traffic','facades','flow','life_meshes','rowhouse_windows','lease_skin']
def load(f):
    fn={};cur=None;cls=None;ind=''
    for i,l in enumerate(open(G+f+'.gd'),1):
        if re.match(r'class (\w+)',l): cls=re.match(r'class (\w+)',l)[1];cur=None;continue
        if cls and re.match(r'[^\s#]',l): cls=None
        m=re.match(r'(\t?)(?:static )?func (\w+)',l)
        if m and (not m[1] or cls): cur=(cls+'.' if cls else '')+m[2]; fn[cur]=[(i,l)];continue
        if not cls and re.match(r'[^\s#]',l): cur=None
        if cls and re.match(r'\t[^\s#]',l): cur=None
        if cur: fn[cur].append((i,l))
    return fn
F={f:load(f) for f in FILES}
al={'mason':'mason','streets':'streets','sites':'sites','lm_parts':'landmarks','world':'world','W':'world','lmn':'landmarks','S':'streets','plan':'street_plan','edge':'edge_roads','garden':'park','FAC':'facades','net':'traffic','town':'world'}
byname={}
for f in F:
    for n in F[f]: byname.setdefault(n.split('.')[-1],[]).append((f,n))
MBM={n.split('.')[1] for n in F['world'] if n.startswith('MB.')}
RF={n.split('.')[1] for n in F['world'] if n.startswith('ReflectionField.')}
def reach(starts,skip=()):
    seen=set((a,b) for a,b in skip);todo=list(starts)
    while todo:
        f,n=todo.pop()
        if (f,n) in seen or n not in F[f]: continue
        seen.add((f,n))
        for i,l in F[f][n]:
            l=re.sub(r'#(?![0-9a-fA-F"\]]).*','',l)
            for m in re.finditer(r'(?:([\w\]\)]+)\.)?(\w+)\b(\()?',l):
                o,c,call=m[1],m[2],m[3]
                if o is None:
                    if c in F[f] and (call or re.search(r'[(,=]\s*'+c+r'\s*[,)\n]|\b'+c+r'\.(bind|call)',l)): todo.append((f,c))
                    if '.' in n and n.split('.')[0]+'.'+c in F[f] and call: todo.append((f,n.split('.')[0]+'.'+c))
                elif o in al and c in F[al[o]]: todo.append((al[o],c))
                elif c in MBM and call and o in('mb','lmb','wmb','sea','one','m','unit','rod','MB'): todo.append(('world','MB.'+c))
                elif o=='reflection_field' and c in RF: todo.append(('world','ReflectionField.'+c))
                elif call and o not in al and len(byname.get(c,[]))==1 and c not in('new','get','has','append','duplicate','size','clear','plan','draw','build','merge','contains','begin','row','face','near'): todo.append(byname[c][0])
                elif call and o not in al and f=='streets' and c in('plan','draw','contains') and o in('garden','garden'): todo.append(('park',c))
    return seen-set(skip)
L={
 'P1':{'G':[('streets','index_ground')],'M':[('world','_make_materials'),('mason','begin'),('streets','ground_materials')]},
 'P2':{'G':[('streets','lay_ground')],'B':[('world','_plan_lots')],'M':[('world','_load_props'),('streets','load_kit')]},
 'P4a':{'G':[('streets','dress_yards')],'B':[('world','_cell_volume'),('world','MB.commit'),('world','_job_step')],'M':[('streets','_commit'),('world','_cell_stands'),('world','_next_frame')]},
 'P4b':{'B':[('world','_dyn_building'),('world','_cell_volume'),('world','MB.commit'),('world','_job_step')],'M':[('streets','_commit'),('world','_cell_stands'),('world','_next_frame')]},
}
allsh={}
for ph,ls in L.items():
    SK={'M':[('world','_job_drop'),('world','_job_step'),('world','_cell_volume'),('world','_dyn_building')],'B':[('world','_cell_stands')]+([('world','_dyn_building')] if ph=='P4a' else [])}
    R={k:reach(v,SK.get(k,()) if ph[:2]=='P4' else ()) for k,v in ls.items()}
    for a,b in itertools.combinations(R,2):
        sh=R[a]&R[b]
        if SHOW: print(ph,a,b,'share',len(sh),' '.join(sorted('.'.join(x) for x in sh)))
        for x in sh: allsh.setdefault(x,set()).add(ph+a+b)
if SHOW:
    for (f,n) in sorted(allsh):
        print(f'--- {f}.{n}',*sorted(allsh[(f,n)]))
        for i,l in F[f][n]: print(i,l.rstrip())
found=set()
if SHOW: print('=== written in one lane, touched in another at the same time')
MEM={f:set() for f in F}
for f in F:
    cl=False
    for l in open(G+f+'.gd'):
        if re.match(r'class ',l): cl=True
        elif re.match(r'[^\s#]',l): cl=False
        m=re.match(r'(?:@\w+ )?(?:static )?var (\w+)',l)
        if m: MEM[f].add(m[1])
def access(fs):
    rd,wr={}, {}
    for f,n in fs:
        if '.' in n: continue
        body=F[f][n]; txt=''.join(l for _,l in body)
        loc={a or b for a,b in re.findall(r'\bvar (\w+)|\bfor (\w+)',txt)}|set(re.findall(r'(\w+)\s*(?=[:,)=])',body[0][1].split('(',1)[1].split('->')[0]))
        for i,l in body:
            l=re.sub(r'\s#(?!\w{6}).*','',l)
            for m in re.finditer(r'(?<![\w."])(?:(\w+)\.)?(\w+)((?:\[[^\]=]*\]|\.\w+(?!\w*\())*)(\s*(?:[-+*/|]?=(?!=))|\.(?:append|erase|clear|merge|append_array|push_back|push_front|sort|sort_custom|set|pop_back|pop_front|remove_at)\()?',l):
                o,v,_,w=m.groups()
                if o in al: ff=al[o]
                elif o is None or o=='self': ff=f
                else:
                    if o in MEM[f] and o not in loc: ff=f; v=o
                    else: continue
                if v not in MEM[ff] or (o is None and v in loc): continue
                (wr if w else rd).setdefault((ff,v),set()).add(f'{n}:{i}')
    return rd,wr
for ph,ls in L.items():
    SK={'M':[('world','_job_drop'),('world','_job_step'),('world','_cell_volume'),('world','_dyn_building')],'B':[('world','_cell_stands')]+([('world','_dyn_building')] if ph=='P4a' else [])}
    A={k:access(reach(v,SK.get(k,()) if ph[:2]=='P4' else ())) for k,v in ls.items()}
    for a in A:
        for v,w in A[a][1].items():
            for b in A:
                if a==b: continue
                t=A[b][0].get(v,set())|A[b][1].get(v,set())
                if t:
                    found.add('.'.join(v))
                    if SHOW: print(ph,a,'writes','.'.join(v),sorted(w)[:3],'|',b,sorted(t)[:4])

# NO THREAD WAITS FOR A FRAME: every await a thread can reach is of breathe, of a function looked at here, or behind at_home()
for ph,ls in L.items():
    for k,v in ls.items():
        if k=='M': continue
        for f,n in reach(v):
            for i,l in F[f][n]:
                if re.search(r'\bawait\b[^#]*(process_frame|frame_post_draw|\.timeout|_rested)',l) and (f,n)!=('world','breathe') and (f,n)!=('world','_rest') and 'at_home()' not in l:
                    found.add(f'{f}.{n}:{i} waits for a frame')

READ = {
    # functions: read line by line, 25 December 2026: typed throughout
    'streets.on_footway streets.near_door streets._file_door streets._make_noise streets._noise_tex streets._shader': 'typed',
    'world.g3 world._area world._ccw world._centroid world._ring2 world._open_site world._loading_faces world._miter': 'typed',
    'world.MB._s world.MB._sp world.MB.quad world.MB.commit world._clock world._since world.at_home': 'typed',
    'world.breathe': 'comes back at once on any thread but the main one',
    'world._bidx_build': 'done before the threads part (streets.index_ground)',
    'world._band world._load_finish_meshes world._apron': 'done before the blocks are drawn (_cell_jobs)',
    'world.ReflectionField.replace world.ReflectionField.facade_box world.ReflectionField.facade_edges': "main only: the other is String.replace",
    # lists
    'world.idle_us world.slice_from world.worst': 'clocks, for the times printed',
    'world.bidx streets.plan': 'done before the threads part',
    'streets.P': 'ground_materials reads the town from W.P',
    'streets._doors streets._doors_built streets._filed': 'filed by the first door asked for, while the streets are planned',
    'streets._noise_cache': 'every noise the blocks ask for is there by then (_apron)',
    'world.finish_meshes': 'loaded before the blocks are drawn (_cell_jobs)',
    'edge_roads._by_square': 'open() runs once the streets are planned',
    'world.chunks world.props': 'the words, in a comment or as a name of its own',
    'world.prop_xf': 'read for the doors alone, which are filed by then',
    'sites.lifted': "a site is a piece of its own, drawn once the town stands",
}
known = {n for k in READ for n in k.split()}
new = sorted(({'.'.join(x) for x in allsh} | found) - known)
print('check-lanes: ' + ('ok' if not new else 'NOT LOOKED AT YET: ' + ', '.join(new)))
sys.exit(1 if new else 0)

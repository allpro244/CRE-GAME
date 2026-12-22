# A copy of world.gd and every script it loads for each lane (godot/lanes.gd says why).
#   python3 tools/lanes.py <the godot folder> <the project to write lanes/ into> <how many>
import re,os,sys
G,out,n=sys.argv[1],sys.argv[2],int(sys.argv[3])
seen=[];todo=['world.gd']
while todo:
    f=todo.pop()
    if f in seen or not os.path.exists(G+'/'+f): continue
    seen.append(f); todo+=re.findall(r'"res://([\w/]+\.gd)"',open(G+'/'+f).read())
for i in range(n):
    os.makedirs(f'{out}/lanes/{i}',exist_ok=True)
    for f in seen:
        t=open(G+'/'+f).read()
        t=re.sub(r'"res://([\w/]+\.gd)"',lambda m:f'"res://lanes/{i}/{m[1]}"' if m[1] in seen else m[0],t)
        t=re.sub(r'(?m)^class_name \w+.*$','',t)
        open(f'{out}/lanes/{i}/{f}','w').write(t)
print(seen)

# Headless, no renderer needed. Optionally pass city payload paths after --.
extends SceneTree
const World = preload("res://world.gd")

func _initialize() -> void:
	var w=World.new()
	w._plan_block_families()
	assert(w._block_families.is_empty())
	# Narrow street face, longer party walls. A reversed survey winding
	# or a rear setback cannot turn the flank into a display window.
	var lot = w._ring2([[0,0],[8,0],[8,30],[0,30]])
	var shell = w._ring2([[0,0],[8,0],[8,24],[0,24]])
	var shared := {Vector4(0,0,0,30):"A", Vector4(8,30,8,0):"B"}
	var width:float=w._stock_front(shell,lot,shared)
	assert(width==8 and w._front_penalty("podium",width,"multifamily")>w._front_penalty("brick",width,"multifamily"))
	assert(w._front_penalty("queenanne",width,"multifamily")<w._front_penalty("queenanne",24,"multifamily"))
	assert(w._front_penalty("queenanne",24,"retail")==0)
	var candidates := []
	for i in 100:
		var id := str(1000010001+i)
		if w._family("office",1980,10,0,id,"",35.5).get_slice("#",0)=="avenue":
			candidates.append(id)
	assert(candidates.size()>=9)
	var p := {"parcels":[],"buildings":[]}
	for i in 9:
		var x := 20*i if i<8 else 220
		var r := [[x,0],[x+20,0],[x+20,30],[x,30]]
		if i%2: r.reverse()
		p.parcels.append({"bbl":candidates[i],"ring":r})
		p.buildings.append({"bbl":candidates[i],"ring":r,"cls":"office","year":1980,"floors":10,
			"height":35.5,"base":0.0,"tone":0,"deco":""})
	p.parcels[4].product="clinic"
	p.parcels[5].design={"facade":"harbor"}
	p.parcels[6].signature="tower"
	w.landmark_bbls[candidates[7]]=true
	load_city(w,p)
	w._plan_block_families()
	for i in range(4,9): assert(not w._block_families.has(candidates[i]))
	var last := ""
	for i in 4:
		var id: String=candidates[i]
		var f: String=w._stock_family("office",1980,10,0,id,"",35.5)
		var key:=f.get_slice("#",0)
		assert(key!=last)
		assert(key in w._pools["office/1980/10"])
		assert(w._family("office",1980,10,0,id,"",35.5).get_slice("#",0)=="avenue")
		assert(w._stock_family("office",1980,2,0,id,"",7.1)==f)
		assert(w._stock_family("office",1980,10,0,id,"box",35.5)==World.FAC.DEFAULT_FAMILY)
		last=key
	var original: Dictionary = w._block_families.duplicate()
	p.parcels.reverse()
	p.buildings.reverse()
	w._plan_block_families()
	assert(w._block_families==original)
	w.P={}
	w._plan_block_families()
	assert(w._block_families.is_empty())
	w.free()
	print("PASS physical neighbours, cohort, lot stability, redesign exclusions and empty index")
	for path in OS.get_cmdline_user_args():
		audit(JSON.parse_string(FileAccess.get_file_as_string(path)))
	quit()

func load_city(w,p) -> void:
	w.P=p
	for lm in p.get("landmarks",[]): w.landmark_bbls[lm.bbl]=true
	for parcel in p.parcels: w.lot_ring[parcel.bbl]=w._ring2(parcel.ring)
	for b in p.buildings: w.top_of_bbl[b.bbl]=maxf(w.top_of_bbl.get(b.bbl,0),b.height)

func audit(p:Dictionary) -> void:
	var w=World.new()
	load_city(w,p)
	var before := {}
	var ground := {}
	var uses := {}
	for b in p.buildings:
		if b.deco!="" or b.base>0.5 or b.bbl=="" or w.landmark_bbls.has(b.bbl): continue
		if ground.has(b.bbl) and w._area(ground[b.bbl])>=w._area(w._ring2(b.ring)): continue
		ground[b.bbl]=w._ring2(b.ring)
		uses[b.bbl]=b.cls
		before[b.bbl]=w._family(b.cls,b.year,b.floors,b.tone,b.bbl,"",w._top_of(b)).get_slice("#",0)
	var t:=Time.get_ticks_usec()
	w._plan_block_families()
	var time:=Time.get_ticks_usec()-t
	var snapshot: Dictionary = w._block_families.duplicate()
	p.parcels.reverse()
	p.buildings.reverse()
	w._plan_block_families()
	assert(snapshot==w._block_families)
	var after := before.duplicate()
	var count:=0
	for id in w._block_families:
		after[id]=w._block_families[id].get_slice("#",0)
		if before[id]!=after[id]: count+=1
	var sides:={}
	var links:=0
	var old:=0
	var now:=0
	var repeats:={}
	for id in w.lot_ring:
		var r:PackedVector2Array=w._ccw(w.lot_ring[id])
		for i in r.size():
			var a:=r[i-1];var b:=r[i]
			if a.distance_squared_to(b)<4: continue
			var other:String=sides.get(Vector4(b.x,b.y,a.x,a.y),"")
			sides[Vector4(a.x,a.y,b.x,b.y)]=id
			if other not in before or id not in before: continue
			links+=1
			if before[id]==before[other]: old+=1
			if after[id]==after[other]:
				now+=1
				repeats[after[id]]=repeats.get(after[id],0)+1
	var oldfit:=0
	var newfit:=0
	for id in before:
		var width:float=w._stock_front(w._ccw(ground[id]),w._ccw(w.lot_ring[id]),sides)
		if w._front_penalty(before[id],width,uses[id])>0: oldfit+=1
		if w._front_penalty(after[id],width,uses[id])>0: newfit+=1
	print(p.source.name," ",count," changed among ",before.size()," occupied, ",links," shared edges, repeats ",old," -> ",now,", poor width fits ",oldfit," -> ",newfit,", warm planner ",time/1000.0," ms, remaining ",repeats)
	w.free()

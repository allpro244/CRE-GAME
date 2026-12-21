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
	var office := {"cls":"office","year":1942,"floors":15}
	assert(World._stock_cost("artdeco",18,office,[],[],0)<World._stock_cost("madison",18,office,[],[],0))
	assert(World._stock_cost("artdeco",18,office,["artdeco"],[],0)>World._stock_cost("madison",18,office,[],[],0))
	office.floors=6
	assert(World._stock_cost("artdeco",18,office,[],[],0)==World._stock_cost("madison",18,office,[],[],0))
	office.year=1970
	office.floors=15
	assert(World._stock_cost("breuer",18,office,[],[],2)<World._stock_cost("madison",18,office,[],[],2))
	assert(World._stock_cost("breuer",18,office,[],[],1)==World._stock_cost("madison",18,office,[],[],1))
	office.year=1983
	assert(World._stock_cost("facet",24,office,[],[],0,true)==World._stock_cost("harbor",24,office,[],[],0,true))
	assert(World._stock_cost("facet",24,office,["facet"],[],0,true)>World._stock_cost("harbor",24,office,[],[],0,true))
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
	# Detached parcels with no complete common edge. Their automatic
	# design must stay stable even when the street resolves a duplicate.
	var detached := {"parcels":[],"buildings":[]}
	for i in 2:
		var x := i*32
		var r := [[x,0],[x+18,0],[x+18,18],[x,18]]
		detached.parcels.append({"bbl":candidates[i],"ring":r})
		detached.buildings.append({"bbl":candidates[i],"ring":r,"cls":"office","year":1980,
			"floors":10,"height":35.5,"base":0.0,"tone":0,"deco":""})
	load_city(w,detached)
	w._plan_block_families()
	assert(w._block_families.size()==1)
	assert(w._block_families.values()[0].get_slice("#",0)=="civic")
	for id in candidates.slice(0,2):
		assert(w._family("office",1980,10,0,id,"",35.5).get_slice("#",0)=="avenue")
	detached.parcels[0].design={"facade":"avenue"}
	w._plan_block_families()
	assert(w._block_families.is_empty())
	# Matched offices on separate blocks can be equally conspicuous
	# across a street. Ignore distant, low or distinctly taller neighbours.
	var ids := []
	for i in 200:
		var id := str(7000100000+i)
		if w._family("office",1980,22,0,id,"",78.1).get_slice("#",0)=="madison": ids.append(id)
	assert(ids.size()>=4)
	var towers := {"parcels":[],"buildings":[]}
	for i in 4:
		var x: float = [-35,6,54,120][i]
		var r := [[x,0],[x+20,0],[x+20,22],[x,22]]
		towers.parcels.append({"bbl":ids[i],"ring":r})
		towers.buildings.append({"bbl":ids[i],"ring":r,"cls":"office","year":1980,"floors":22,
			"height":105.0 if i==2 else 78.1,"base":0.0,"tone":0,"deco":""})
	load_city(w,towers)
	w._plan_block_families()
	assert(w._block_families.size()==2)
	assert(w._block_families[ids[0]].get_slice("#",0)!=w._block_families[ids[1]].get_slice("#",0))
	var paired: Dictionary = w._block_families.duplicate()
	towers.buildings.reverse()
	towers.parcels.reverse()
	w._plan_block_families()
	assert(w._block_families==paired)
	# A compact precast office gets one fitted offset lift when a
	# similar-height neighbour is present, never on a reserved design.
	var office_row := {"parcels":[],"buildings":[]}
	var keys := []
	for i in 250:
		var id := str(7000200000+i)
		var fam: String = w._family("office",1967,13,0,id,"",48.0).get_slice("#",0)
		if keys.is_empty() and (fam!="breuer" or w._h(id+":overrun")<=0.57): continue
		if not keys.is_empty() and fam!="avenue": continue
		var x := keys.size()*32
		var r := [[x,0],[x+22,0],[x+22,14],[x,14]]
		keys.append(id)
		office_row.parcels.append({"bbl":id,"ring":r})
		office_row.buildings.append({"bbl":id,"ring":r,"cls":"office","year":1967,"floors":13,
			"height":48.0,"base":0.0,"tone":0,"deco":""})
		if keys.size()==2: break
	assert(keys.size()==2)
	load_city(w,office_row)
	w._plan_block_families()
	assert(w._offset_lifts.size()==1 and w._offset_lifts.has(keys[0]))
	var plate: PackedVector2Array = w.lot_ring[keys[0]]
	assert(w._skyline_profile(office_row.buildings[0],plate,"breuer").part=="OffsetPlant")
	office_row.parcels[0].design={"facade":"breuer"}
	w._plan_block_families()
	assert(w._offset_lifts.is_empty())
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

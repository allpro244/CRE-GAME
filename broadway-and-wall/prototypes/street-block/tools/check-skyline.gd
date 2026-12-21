# Run against an imported project. Exercises generated lots with no city capture.
extends SceneTree
const World = preload("res://world.gd")

# Explicit legacy fixtures must still build through the complete cell pipeline.
# check-city-facades exercises automatic coverage separately.
class LegacyCity extends World:
	func _family(cls: String, year: int, floors: int, tone: int, bbl: String, deco: String, height := -1.0) -> String:
		if bbl=="1000550002": return "sculpted#porcelain"
		if bbl.left(1) in ["2","3"]: return "waffle"
		if bbl.left(1) in ["4","5"]: return "breuer"
		if year==1998 and int(bbl)%5==0: return "avenue"
		return super._family(cls,year,floors,tone,bbl,deco,height)

func _initialize() -> void:
	run.call_deferred()

func volume(id: String, year: int, x: float) -> Dictionary:
	return {"bbl":id,"cls":"office","year":year,"tone":0,"roof":1,"deco":"",
		"base":0.0,"height":142.0,"floors":40,
		"ring":[[x,5],[x+32,7],[x+30,34],[x-2,32]]}

func check_compact_towers(world: World) -> void:
	var cap: Mesh = world.finish_meshes["IntakeCap"]
	assert(cap.get_surface_count()==1 and cap.get_faces().size()/3<=140)
	assert(is_equal_approx(cap.get_aabb().size.x,1.0) and cap.get_aabb().position.y>=-0.8)
	var plate := World._ring2([[2,-1],[32,4],[29,24],[0,19]])
	var chosen := 0
	for n in 64:
		var b := volume(str(6100000+n),1984,0)
		b.height=98.0
		b.cls="multifamily"
		var profile := world._skyline_profile(b,plate,"harbor")
		if profile.is_empty(): continue
		chosen+=1
		assert(profile==world._skyline_profile(b,plate,"harbor"))
		assert(profile.seams.size()==2 and profile.lids.size()==2 and profile.shoulder==b.height)
		for lid in profile.lids:
			var plane := Plane(lid[0],lid[1],lid[2])
			assert(absf(plane.distance_to(lid[3]))<0.001)
			for seam in profile.seams.values(): assert(seam[1] in lid)
			for point in lid: assert(point.y>b.height+1.0 and point.y<profile.peak)
		var mb := World.MB.new()
		world.finish_batch.clear()
		for i in 4:
			world._raked_face(mb,plate[i],plate[(i+1)%4],profile,i,Color.WHITE,Color.BLACK,Color.WHITE)
		assert(world.finish_batch.IntakeCap.size()==6)
		world.finish_batch.clear()
		b.cls="office"
		var facet := world._skyline_profile(b,plate,"facet")
		var straight := world._skyline_profile(b,plate,"exchange")
		assert(facet.taper>0.0 and straight.taper==0.0 and facet.rim!=straight.rim)
		for point in facet.rim: assert(Geometry2D.is_point_in_polygon(Vector2(point.x,-point.z),plate))
		b.base=88.0
		assert(not world._skyline_profile(b,plate,"facet").has("intake"))
	assert(chosen>0 and chosen<64)
	print("PASS split crests, louvred coping, inclined and tapered towers, setbacks and flat alternatives")

func check_midrise() -> void:
	var world = World.new()
	root.add_child(world)
	world.P = {"buildings":[],"parcels":[]}
	world._make_materials()
	assert(world._core_finish("terraces#zinc",1985)=="_zinc")
	assert(world._core_finish("recessed#basalt",1992)=="_precast")
	assert(world._core_finish("sutton",1965)=="")
	assert(world._core_finish("waffle",1930)=="")
	assert(world._access_kit("bulkhead","terraces#zinc",1980)=="vented_stair")
	assert(world._access_kit("bulkhead","vault",1984)=="daylight_stair")
	assert(world._access_kit("machine_room","vault",1984)=="machine_room_precast")
	assert(world._access_kit("bulkhead","waffle",1930)=="bulkhead")
	world._proc_props()
	for kind in ["vented_stair","daylight_stair"]:
		var bounds := AABB()
		for piece in world.prop_meshes[kind]:
			var part: AABB = piece[1]*piece[0].get_aabb()
			bounds=bounds.merge(part)
		assert(bounds.position.x>=-1.9 and bounds.end.x<=1.9)
		assert(bounds.position.z>=-2.2 and bounds.end.z<=2.2)
		assert(bounds.position.y>=-0.001 and bounds.end.y>2.5)
	print("PASS roof access models, clearances and elevator separation")
	var wings := [World._ring2([[0,0],[12,0],[12,20],[0,20]]),World._ring2([[28,0],[40,0],[40,20],[28,20]])]
	var spans: Array = world._exposed_runs(Vector2.ZERO,Vector2(40,0),wings)
	assert(spans.size()==1 and is_equal_approx(spans[0][0].distance_to(spans[0][-1]),16.0))
	# No double-booked service space or bridging a narrow light court.
	var taken := []
	var slot := World._ring2([[0,0],[30,0],[30,18],[16,18],[16,6],[14,6],[14,18],[0,18]])
	assert(not world._roof_slot(Vector2(15,12),Vector2(3,2),slot,taken))
	assert(world._roof_slot(Vector2(5,8),Vector2(2,3),slot,taken))
	assert(not world._roof_slot(Vector2(9.2,8),Vector2(2,3),slot,taken))
	assert(world._roof_slot(Vector2(10,8),Vector2(2,3),slot,taken))
	assert(taken.size()==2)
	print("PASS roof clearances and concave light court")
	# Open generated apartment walls should retain their own family details.
	var block := World._ring2([[0,0],[36,0],[36,22],[0,22]])
	for family in ["terraces#zinc","recessed","petal","parksouth","waffle","parkstone"]:
		world.finish_batch.clear()
		var front = World.MB.new()
		world._volume(front,block,0,28.4,family,Color(0.2,0.3,0.4,0.5),false,false,true,World.G_LOBBY,1984,"apartments",0,true,false,false,false,false,family!="parkstone")
		var part: String = {"terraces#zinc":"RailClamp","recessed":"GridReveal","petal":"PetalSill",
			"parksouth":"PWCityDeck1","waffle":"WafflePier","parkstone":"ParkCase"}[family]
		assert(world.finish_batch.has(part))
		for item in world.finish_batch[part]:
			assert(item[0].origin.y>=2*World.FLOOR_M-0.01 and item[0].origin.y<28.4)
	# Tall automatic stone walls retain the two outer case stacks.
	# The player version above this height still has every authored opening.
	for player in [false,true]:
		world.finish_batch.clear()
		var tall = World.MB.new()
		world._volume(tall,block,0,56.8,"parkstone#pearl",Color(0.2,0.3,0.4,0.5),false,false,true,World.G_LOBBY,1986,"office",0,true,player,false,true)
		var cases: Array = world.finish_batch["ParkCase"]
		var count := 2*(11+6) if player else 4*2
		assert(cases.size()==count*14)
		for item in cases:
			var y: float=item[0].origin.y
			assert(y>=7.09 and y+3.28<56.8)
	print("PASS tall stone end bays and full Build desk surrounds")
	for split in [true,false]:
		var decks = World.MB.new()
		var seed := Color(0.1,0.2 if split else 0.7,0.1)
		world._city_terraces(decks,Vector2.ZERO,Vector2(3.4,0),10,28.4,seed,Color.WHITE)
		var guards = decks.surf[world.terrace_glass].v
		assert(guards.size()==6*3*4*(2 if split else 1))
		for point in guards:
			assert(point.x>=3.39 and point.x<=30.61)
			assert(point.y>7 and point.y<28.4)
	world.finish_batch.clear()
	print("PASS mid-rise family details, ground clearance and both terrace layouts")
	world.free()

func run() -> void:
	check_midrise()
	var world = LegacyCity.new()
	root.add_child(world)
	world.P = {"buildings":[],"parcels":[]}
	world._make_materials()
	# Both equipment screen profiles share the cornice material. The
	# cover must not extend the height of the original plant enclosure.
	for family in ["parksouth#slate","madison#bronze"]:
		var equipment = World.MB.new()
		var ring := World._ring2([[0,0],[18,0],[18,14],[0,14]])
		var screen := {"tiers":[],"mansard":[],"screen":[ring,80.0,84.5]}
		world._crown(equipment,screen,family,Color.WHITE,1998)
		assert(equipment.surf.size()==1)
		var surface = equipment.surf[world.cornice_mat]
		var expected := 7 if family=="parksouth#slate" else 6
		var profiles := {}
		for i in surface.v.size():
			var profile := roundi(surface.c[i].a*255)
			profiles[profile] = true
			assert(surface.v[i].y>=80.0 and surface.v[i].y<=84.5)
		assert(profiles.has(expected) and profiles.has(6) and profiles.has(4))
	# The planner may run out of room for an inset. Never lower the tower.
	var counts := [0,0,0,0]
	for i in 256:
		var sample := volume("deco-"+str(i),1930,0)
		for width in [9,36]:
			sample.r2 = World._ring2([[0,0],[width,0],[width,36],[0,36]])
			var plan: Dictionary = world._crown_plan(sample,"artdeco#midnight")
			var tiers: Array = plan.get("tiers",[])
			if width==36: counts[tiers.size()]+=1
			else: assert(tiers.size()<=1)
			if tiers.is_empty(): continue
			assert(is_equal_approx(plan.cut,tiers[0][1]))
			assert(is_equal_approx(tiers.back()[2],sample.height))
	assert(counts.min()>0 and counts[2]+counts[3]<128)
	print("PASS Art Deco height and setback distribution ",counts)
	var selected := {}
	for year in [1930, 1998]:
		var count := 0
		for i in 1024:
			var id := str(1000000000+i+year*10000)
			var b := volume(id,year,7 if year==1930 else 65)
			var fam: String = world._family("office",year,40,0,id,"",b.height)
			if fam.get_slice("#",0)=="harbor":
				b.ring = [[100,5],[132,7],[130,34],[98,32]]
			if fam.get_slice("#",0)=="avenue":
				# A rotated 18.5 x 10 m slab. A square crown cannot fit here.
				b.ring = [[10,62],[16,54],[30.8,65.1],[24.8,73.1]]
			var ring := World._ring2(b.ring)
			var fit: Dictionary = world._skyline_profile(b,ring,fam)
			assert(fit==world._skyline_profile(b,ring,fam))
			if fit.is_empty(): continue
			count+=1
			if selected.has(fit.part): continue
			if fit.part=="AvenueLantern":
				assert(is_equal_approx(fit.factor,1.0))
				assert(world._skyline_profile(b,World._ring2([[0,0],[20,0],[20,6],[0,6]]),fam).is_empty())
			selected[fit.part]=id
			world.P.buildings.append(b)
			assert(world._skyline_profile(b,ring,"ind4").is_empty())
			var narrow: Dictionary = world._skyline_profile(b,World._ring2([[0,0],[8,0],[8,50],[0,50]]),fam)
			if fit.part=="AvenueLantern":
				assert(is_equal_approx(narrow.factor,6.0/7.0))
			else: assert(narrow.is_empty())
			assert(world._skyline_profile(b,World._ring2([[0,0],[30,0],[30,30],[18,30],[18,4],[12,4],[12,30],[0,30]]),fam).is_empty())
			var lower := b.duplicate()
			lower.height=60.0
			assert(world._skyline_profile(lower,ring,fam).is_empty())
			world.top_of_bbl[id]=180.0
			assert(world._skyline_profile(b,ring,fam).is_empty())
			world.top_of_bbl.erase(id)
		assert(count>0 and count<230)
		print("Selected ",count,"/1024 seeded ",year," 40-floor offices")
	assert(selected.size()==4 and selected.has("HarborCrown"))
	# A broad, slightly skewed postwar roof. Exercise an old precast tower
	# independent of the city seed and leave lower levels and narrow roofs alone.
	for i in 256:
		var b := volume(str(2000000000+i),1978,45)
		var fam: String = world._family("office",1978,40,0,b.bbl,"",b.height)
		if fam.get_slice("#",0)!="waffle": continue
		b.ring=[[44,58],[108,61],[105,88],[43,85]]
		var plate := World._ring2(b.ring)
		var fit: Dictionary = world._skyline_profile(b,plate,fam)
		assert(fit.part=="WafflePenthouse" and fit.aspect>1.0)
		assert(fit==world._skyline_profile(b,plate,"waffle#ash"))
		assert(world._skyline_profile(b,World._ring2([[0,0],[40,0],[40,15],[0,15]]),fam).is_empty())
		var low := b.duplicate()
		low.height=80.0
		assert(world._skyline_profile(low,plate,fam).is_empty())
		selected[fit.part]=b.bbl
		world.P.buildings.append(b)
		break
	assert(selected.size()==5)
	for i in 256:
		var tower := volume(str(3000000000+i),1978,44)
		tower.height = 196.8
		tower.floors = 55
		tower.ring=[[42,94],[106,95],[105,119],[41,118]]
		var style: String = world._family("office",1978,55,0,tower.bbl,"",tower.height)
		if style.get_slice("#",0)!="waffle": continue
		var roof := World._ring2(tower.ring)
		assert(world._skyline_profile(tower,roof,style).part=="HighPlant")
		selected["HighPlant"]=tower.bbl
		world.P.buildings.append(tower)
		break
	assert(selected.size()==6)
	for summit in [true,false]:
		for i in 256:
			var b := volume(str((4000000000 if summit else 5000000000)+i),1978,44)
			b.height=196.8 if summit else 84.2
			b.floors=54 if summit else 23
			var y := 38 if summit else 89
			b.ring=[[4,y],[28,y],[28,y+48],[4,y+48]]
			var style: String = world._family("office",1978,b.floors,0,b.bbl,"",b.height)
			if style.get_slice("#",0)!="breuer": continue
			var plate := World._ring2(b.ring)
			var fit: Dictionary = world._skyline_profile(b,plate,style)
			if fit.is_empty(): continue
			assert(fit.part==("BreuerSummit" if summit else "OffsetPlant"))
			assert(world._skyline_profile(b,World._ring2([[0,0],[40,0],[40,7],[0,7]]),style).is_empty())
			var residential := b.duplicate()
			residential.cls="residential"
			assert(world._skyline_profile(residential,plate,style).is_empty())
			selected[fit.part]=b.bbl
			world.P.buildings.append(b)
			break
	assert(selected.size()==8)
	# The 48-storey Sculpted office from Langwick Point. Translate
	# the rotated plate into this test cell without changing its shape.
	var folded := volume("1000550002",1983,0)
	folded.height = 174.5
	folded.floors = 48
	folded.ring = [[16.27,21.22],[40.85,7.51],[77.25,71.51],[52.67,85.33]]
	var style: String = world._family("office",1983,48,0,folded.bbl,"",folded.height)
	assert(style=="sculpted#porcelain")
	var plate := World._ring2(folded.ring)
	var tested: Dictionary = world._skyline_profile(folded,plate,style)
	assert(tested.part=="RakedGlass")
	assert(tested.rim.size()==plate.size())
	var plane := Plane(tested.rim[0],tested.rim[1],tested.rim[2])
	assert(absf(plane.distance_to(tested.rim[3]))<0.001)
	for p in tested.rim:
		assert(Geometry2D.is_point_in_polygon(Vector2(p.x,-p.z),plate))
		assert(p.y>tested.shoulder and p.y<folded.height+14.0)
	var reverse_pitch := world._skyline_profile(folded,plate,"facet") as Dictionary
	assert(reverse_pitch.part=="RakedGlass" and reverse_pitch.rim!=tested.rim)
	assert(world._skyline_profile(folded,plate,"sculpted")==tested)
	assert(world._skyline_profile(folded,World._ring2([[0,0],[62,0],[62,12],[0,12]]),style).is_empty())
	var excluded := folded.duplicate()
	excluded.cls="multifamily"
	assert(world._skyline_profile(excluded,plate,style).is_empty())
	excluded.cls="office"
	excluded.height=129.0
	assert(world._skyline_profile(excluded,plate,style).is_empty())
	# A shallow top volume must never taper through a setback below it.
	excluded.height=folded.height
	excluded.base=folded.height-10
	assert(world._skyline_profile(excluded,plate,style).is_empty())
	world.P.buildings.append(folded)
	var lm := volume("landmark",1930,136)
	world.P.buildings.append(lm)
	world.landmark_bbls[lm.bbl]=true
	world._build_buildings()
	assert(world.skyline_roofs.size()==selected.size()+1)
	var actual: Dictionary = world.skyline_roofs[folded.bbl]
	var mb_top = World.MB.new()
	world.finish_batch.clear()
	world._volume(mb_top,plate,0,folded.height,style,world._tint(folded.bbl),false,false,true,World.G_LOBBY,1983,folded.bbl,folded._i,true,false,false,true)
	var panels: Dictionary = mb_top.surf[world.wall_mat]
	# The metal finish now uses roofs_mat. Require exactly one sloping
	# sheet assembly, with no hidden flat deck at the shoulder.
	var cap_sheet: Dictionary = mb_top.surf[world.roofs_mat]
	assert(cap_sheet.v.size()==4 and cap_sheet.idx.size()==6)
	for j in 4:
		assert(absf(plane.distance_to(cap_sheet.v[j]))<0.002)
		assert(cap_sheet.v[j].is_equal_approx(actual.rim[j]))
		assert(roundi(cap_sheet.c[j].a*255.0)==7)
	assert(world.finish_batch["FoldEdge"].size()==4)
	# Projecting bays must continue beyond the shoulder as well as the backing wall.
	var folds_at_rim := 0
	for point in panels.v:
		if point.y>actual.shoulder+1.0:
			assert(absf(plane.distance_to(point))<0.002)
			folds_at_rim+=1
	assert(folds_at_rim>16)
	for j in panels.v.size():
		if is_equal_approx(panels.v[j].y,actual.shoulder):
			assert(absf(panels.n[j].y)<0.0001)
		elif panels.v[j].y>actual.shoulder+1.0:
			assert(panels.n[j].y>0.0)
	for i in 4:
		var at := World.g3(plate[i].x,plate[i].y,actual.shoulder)
		var joined := 0
		var upper := 0
		for j in panels.v.size():
			if panels.v[j].is_equal_approx(at):
				joined += 1
				assert(is_equal_approx(panels.uv[j].y,actual.shoulder))
			if panels.v[j].is_equal_approx(actual.rim[i]):
				assert(panels.c0[j*4]==world.fam_id[style])
				upper += 1
		assert(joined>=4 and upper>=2)
	world.finish_batch.clear()
	print("PASS continuous glazing, four joined corners, coplanar roof and no intermediate slab")
	# The same lightweight pier serves every floor. Check a rotated
	# twelve-bay wall including the double-height lobby and cap clearance.
	for family in ["avenue","waffle#ash"]:
		var part := "AvenuePier" if family=="avenue" else "WafflePier"
		assert(part in world.finish_meshes)
		var bounds: AABB = world.finish_meshes[part].get_aabb()
		assert(is_equal_approx(bounds.size.y,1.0) and bounds.size.z<0.5)
		world._shaft_piers(Vector2.ZERO,Vector2(0,43.21),0.0,70.0,family)
		assert(world.finish_batch[part].size()==5)
		for instance in world.finish_batch[part]:
			var box: AABB = instance[0]*bounds
			assert(box.position.y>=7.09 and box.end.y<70.0)
			assert(box.position.z>=-43.21 and box.end.z<=0.0)
			assert(box.end.x>0.39)
		world.finish_batch.clear()
	var rib: Mesh = world.finish_meshes["BreuerRib"]
	assert(rib.get_surface_count()==1 and rib.surface_get_arrays(0)[Mesh.ARRAY_COLOR]!=null)
	world._shaft_piers(Vector2.ZERO,Vector2(0,43.21),0,96,"breuer#graphite",true)
	var bays := {}
	for instance in world.finish_batch["BreuerRib"]:
		var box: AABB = instance[0]*rib.get_aabb()
		var bay: float = -instance[0].origin.z*12/43.21
		assert(absf(bay-roundf(bay))<0.001 and box.size.z<0.936)
		assert(box.position.y>=7.09 and box.end.y<96.0)
		bays[roundi(bay)]=true
	assert(bays.size()==4)
	var tower_cell := MeshInstance3D.new()
	world._finish_cell(tower_cell)
	var batch_rib: MultiMeshInstance3D = tower_cell.get_child(0)
	assert(batch_rib.multimesh.instance_count==4 and batch_rib.lod_bias>=32.0)
	assert(batch_rib.material_override==world._rib_material())
	assert(batch_rib.visible and batch_rib.visibility_range_end==0.0)
	tower_cell.free()
	for bay in bays: assert(12-bay in bays)
	world.finish_batch.clear()
	# Concentric setbacks retain two central axes and symmetric outer bays.
	for width in [14.5,18.4,25.5,33.6,39.0,47.2,54.2,125.0]:
		var axes: PackedFloat32Array = world._avenue_axes(width)
		assert(axes.size()%2==0)
		for i in range(axes.size()):
			assert(is_equal_approx(axes[i]+axes[-i-1],width))
			if i>0: assert(axes[i]-axes[i-1]>2.5)
		if width>20.0:
			assert(absf(axes[axes.size()>>1]-width*0.5-6.3)<0.001)
	# Test the paired planes at a right angle to the default wall axis.
	for family in ["avenue","avenue#blue"]:
		var face := World.MB.new()
		var edge := Vector2(0,43.21)
		world._shaft_piers(Vector2.ZERO,edge,0.0,96.0,family,true)
		var spine: AABB = world.finish_meshes["AvenueSpine"].get_aabb()
		assert(world.finish_batch["AvenueSpine"].size()==4)
		for instance in world.finish_batch["AvenueSpine"]:
			var box: AABB = instance[0]*spine
			assert(box.position.z>-43.21 and box.end.z<0 and box.end.x>0.85)
		world.finish_batch.clear()
		world._avenue_bays(face,Vector2.ZERO,edge,0.0,96.0,family,Color.WHITE,Color.WHITE,Color.WHITE,Color.WHITE)
		var glass: Dictionary = face.surf[world.wall_mat]
		assert(glass.v.size()==16 and glass.idx.size()==24)
		for point in glass.v:
			assert(point.y>=7.09 and point.y<96.0 and point.x>=0.0 and point.x<=0.83)
		assert(glass.n[0].z*glass.n[6].z<0.0)
	# Exchange fins are shaft-scale only. They sit on the glass pressure
	# caps and never double up on the player's per-storey BronzeCap kit.
	var fin: Mesh = world.finish_meshes["ExchangeFin"]
	assert(fin.get_surface_count()==1 and fin.get_faces().size()<=300)
	var bounds: AABB = fin.get_aabb()
	assert(is_equal_approx(bounds.size.y,1.0) and bounds.size.x<=0.35)
	for family in ["exchange","exchange#carbon"]:
		for length in [8.0,36.49,240.0]:
			world._shaft_piers(Vector2.ZERO,Vector2(0,length),15.0,96.0,family)
			var fins: Array = world.finish_batch.get("ExchangeFin",[])
			assert(fins.size()==(0 if length<10 else (5 if length<100 else 8)))
			var panes := 2*floori(length/3.04)
			var previous := 0
			for instance in fins:
				var box: AABB = instance[0]*bounds
				assert(box.position.y>=14.99 and box.end.y<96.0)
				assert(box.end.x>0.5 and box.end.x<0.52)
				var pane: float = -instance[0].origin.z*panes/length
				assert(is_equal_approx(pane,roundf(pane)) and pane>previous and pane<panes)
				previous=roundi(pane)
			world.finish_batch.clear()
		var ring := World._ring2([[300,100],[336.49,100],[336.49,124],[300,124]])
		for player in [false,true]:
			var mb = World.MB.new()
			world._volume(mb,ring,0,96,family,Color.WHITE,false,false,true,World.G_LOBBY,2026,"fin",100,true,player)
			assert(world.finish_batch.has("ExchangeFin")!=player)
			assert(world.finish_batch.has("BronzeCap")==player)
			if not player:
				var cell := MeshInstance3D.new()
				world._finish_cell(cell)
				# The lobby is batched separately from the tower fins.
				var fins := cell.get_children().filter(func(n): return n.get_meta("italianate")=="ExchangeFin")
				assert(fins.size()==1)
				var batch = fins[0]
				for quality in ["low","medium","high","max","extreme","ultra"]:
					world.finish_quality=quality
					world._finish_range(batch)
					assert(batch.visible and batch.visibility_range_end==0)
				cell.free()
			world.finish_batch.clear()
	print("PASS generated Exchange fins, width cap, preset visibility and player separation")
	check_compact_towers(world)
	var chunk = world.chunks["0,0"]
	var seen := {}
	for node in chunk.get_children():
		var part: String = node.get_meta("italianate","")
		if not part in selected: continue
		var id: String = selected[part]
		var profile: Dictionary = world.skyline_roofs[id]
		var ring: PackedVector2Array = profile.volume.r2
		var xf := Transform3D(Basis(Vector3(profile.axis.x,0,-profile.axis.y)*profile.factor*profile.aspect,
			Vector3.UP*minf(profile.factor,1.0),Vector3(profile.axis.y,0,profile.axis.x)*profile.factor),profile.at)
		# The dummy headless driver returns zero bounds. GL gives real instance transforms.
		if node.multimesh.get_aabb().has_volume():
			assert(node.multimesh.get_instance_transform(0).is_equal_approx(xf))
		assert(node.multimesh.instance_count==1)
		var mesh: Mesh = node.multimesh.mesh
		var triangles := 0
		var peak := 0.0
		for i in mesh.get_surface_count():
			var arr := mesh.surface_get_arrays(i)
			triangles+=arr[Mesh.ARRAY_INDEX].size()/3
			for v in arr[Mesh.ARRAY_VERTEX]:
				var pt: Vector3 = xf*v
				assert(pt.is_finite() and pt.y>=profile.at.y-0.01)
				var point := Vector2(pt.x,-pt.z)
				assert(Geometry2D.is_point_in_polygon(point,ring))
				if part in ["WafflePenthouse","HighPlant","HarborCrown","BreuerSummit","OffsetPlant"]:
					for j in ring.size():
						var nearest := Geometry2D.get_closest_point_to_segment(point,ring[j],ring[(j+1)%ring.size()])
						assert(nearest.distance_to(point)>=0.999)
				peak=maxf(peak,pt.y-profile.at.y)
		assert(triangles>0 and triangles<=800 and peak>4.0 and peak<=30.01)
		if part=="BreuerSummit": assert(absf(peak-29.0*profile.factor)<0.01)
		if part=="OffsetPlant": assert(absf(peak-8.81*profile.factor)<0.01)
		if part=="HarborCrown": assert(absf(peak-18.5*profile.factor)<0.01)
		if part=="AvenueLantern": assert(absf(peak-14.0)<0.01)
		if part=="HighPlant": assert(absf(peak-20.0*minf(profile.factor,1.0))<0.01)
		if part=="WafflePenthouse": assert(absf(peak-11.5)<0.01)
		for quality in ["low","medium","high","max","extreme","ultra"]:
			world.set_finish_quality(quality,false)
			assert(node.is_visible_in_tree() and node.visibility_range_end==0.0)
		for kind in ["machine_room","intake_house","monitor_stair","rtu","air_bank","cooling_tower","tank","deck_planter","deck_pergola","deck_umbrella"]:
			for owners in world.prop_own.get(kind,{}).values():
				assert(not id in owners)
		print(part," triangles=",triangles," surfaces=",mesh.get_surface_count()," height=",peak)
		seen[part]=true
	assert(seen.size()==selected.size())
	for id in selected.values(): world.dyn[id]={"bbl":id,"h":0.0}
	world._build_cell("0,0")
	for node in world.chunks["0,0"].get_children():
		assert(not node.get_meta("italianate","") in selected)
	world.dyn.clear()
	world._build_cell("0,0")
	var rebuilt := 0
	for node in world.chunks["0,0"].get_children():
		if node.get_meta("italianate","") in selected: rebuilt+=node.multimesh.instance_count
	assert(rebuilt==selected.size())
	print("PASS skyline coverage, roof fit, equipment, visibility, replacement and rebuild")
	# Old designs can still contain any skyline piece on any facade.
	# A lower wing listed last must never steal the crown or deck finish.
	world.lot_ring["desk"]=World._ring2([[0,0],[80,0],[80,45],[0,45]])
	var design := {"facade":"breuer","roof":"green","crown":"none"}
	var item := {"bbl":"desk","cls":"office","year":2026,"h":142.0,"floors":40,"cov":1.0,
		"design":design,"tiers":[{"ring":[[2,2],[49,2],[49,28],[2,28]],"base":0,"top":142},
		{"ring":[[50,2],[72,2],[72,20],[50,20]],"base":0,"top":32}]}
	assert(World.DESK_CROWNS.size()==8 and World.DESK_DECKS.size()==5)
	for key in World.DESK_CROWNS:
		var part: String = World.DESK_CROWNS[key][0]
		design.crown=key
		var finished: Transform3D
		for building in [false,true]:
			world.finish_batch.clear()
			item.cons=building
			item.prog=0.98
			world._dyn_building(World.MB.new(),JSON.parse_string(JSON.stringify(item)))
			assert(world.finish_batch[part].size()==1)
			assert(world.finish_batch[part][0][1]!=Color.WHITE)
			var xf: Transform3D = world.finish_batch[part][0][0]
			assert(xf.origin.is_equal_approx(Vector3(25.5,142,-15)))
			if building: assert(xf.is_equal_approx(finished))
			else: finished=xf
			var box: AABB = xf*world.finish_meshes[part].get_aabb()
			assert(box.position.x>=2.59 and box.end.x<=48.41 and box.position.z>=-27.41 and box.end.z<=-2.59)
	# The average of these corners lies over the missing quadrant.
	var elbow := World._ring2([[0,0],[48,0],[48,14],[16,14],[16,44],[0,44]])
	world.finish_batch.clear()
	world._desk_crown("breuerSummit",elbow,142.0)
	var fit_xf: Transform3D = world.finish_batch.BreuerSummit[0][0]
	for v in world.finish_meshes.BreuerSummit.surface_get_arrays(0)[Mesh.ARRAY_VERTEX]:
		var q: Vector3 = fit_xf*v
		assert(Geometry2D.is_point_in_polygon(Vector2(q.x,-q.z),elbow))
	item.cons=false
	design.crown="none"
	for roof in World.DESK_DECKS:
		design.roof=roof
		world.finish_batch.clear()
		var mb = World.MB.new()
		world._dyn_building(mb,item)
		var deck: Dictionary = mb.surf[world.roofs_mat]
		var checked := 0
		for i in deck.v.size():
			if deck.v[i].y<141.99: continue
			assert(roundi(deck.c[i].a*255)==World.DESK_DECKS[roof])
			checked+=1
		assert(checked>0)
		for spec in World.DESK_CROWNS.values(): assert(not world.finish_batch.has(spec[0]))
	print("PASS Build Desk crowns at topping out and delivery, all deck finishes and no crown")
	quit()

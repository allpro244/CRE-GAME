# Exercise automatic selection independently of the explicit Build desk picker.
extends SceneTree
const World = preload("res://world.gd")

func _initialize() -> void:
	var w = World.new()
	w.style_info = World.FAC.FAMS.duplicate()
	var landmark=preload("res://landmarks.gd").new()
	landmark.W=w
	w.wall_mats=w.style_info
	for key in landmark.LEGACY:
		assert(landmark.LEGACY[key] in w.wall_mats,key)
		assert(landmark._fam(key+"@old")==landmark.LEGACY[key],key)
	assert(landmark._fam("harbor#smoke")=="harbor#smoke")
	assert(landmark._fam("concrete")=="concrete")
	assert(landmark._fam("missing")=="brick")
	landmark.free()
	for product in World.FAC.PRODUCTS:
		var key=World.FAC.PRODUCTS[product]
		var item={"cls":World.FAC.FIT[key][6][0],"product":product,"floors":1}
		assert(w._design_fam(item,"brick")==key)
		item.design={"facade":"harbor#smoke"}
		assert(w._design_fam(item,"brick")=="harbor#smoke")
	print("PASS landmark keys, named programs and explicit finishes")
	assert(w._family("retail",1940,1,0,"1000240008","",5.8).get_slice("#",0)=="strip")
	var seen := {}
	for use in ["multifamily","office","hotel","mixed","retail","industrial"]:
		for year in [1830,1870,1910,1935,1965,1980,1998,2018]:
			for floors in [3,5,8,18,32]:
				var sample := {}
				var height: float = floors*World.FLOOR_M
				for lot in range(128):
					var id := str(1000000000+lot)
					var key: String = w._family(use,year,floors,0,id,"",height)
					assert(key in World.FAC.FAMS)
					assert((key.get_slice("#",0) in World.WORKS)==(use=="industrial"))
					assert(key==w._family(use,year,1,0,id,"",height))
					assert(w._design_fam({"cls":use,"design":{"facade":"harbor#smoke"}},key)=="harbor#smoke")
					sample[key]=true
					seen[key]=true
				assert(sample.size()>=2)
	for key in World.FAC.FAMS:
		var eligible: bool = key!="concrete" and key.get_slice("#",0) not in World.SPECIALISTS
		assert(seen.has(key)==eligible,key)
	print("PASS automatic selection across ",seen.size()," facade variants")
	var building := {"roof":1,"deco":"","base":0.0,"r2":PackedVector2Array([Vector2.ZERO,Vector2(32,0),Vector2(32,20),Vector2(0,20)])}
	var roofs := {}
	for i in 128:
		building["bbl"]=str(i)
		var kind: String = w._works_roof(building,"ind3")
		assert(kind==w._works_roof(building,"ind3#zinc"))
		assert(w._works_roof(building,"federal")=="")
		roofs[kind]=true
	assert(roofs.has("") and roofs.has("sawtooth") and roofs.has("factory_gable"))
	building["base"]=12.0
	assert(w._works_roof(building,"ind3")=="")
	print("PASS workshop roof mix")
	var wing := {"cls":"multifamily","height":21.3,"roof":0,"base":0,"deco":"","bbl":"wing"}
	w.top_of_bbl["wing"]=21.3
	assert(w._has_gallery(wing,"sutton#slate"))
	wing["cls"]="office"
	assert(not w._has_gallery(wing,"waffle"))
	wing["cls"]="multifamily"
	wing["height"]=10.65
	assert(not w._has_gallery(wing,"sutton"))
	print("PASS apartment wings and excluded uses")
	# The gallery facing the street must not occupy the equipment
	# aisle or put an extra lift head above every balcony stack.
	for finish in ["sutton#slate","waffle"]:
		w.style_info[finish]={"bay":3.45}
		var mb := World.MB.new()
		w._gallery(mb,Vector2.ZERO,Vector2(45,0),28.8,29.55,finish,Color.GRAY)
		var box := AABB(Vector3.ZERO,Vector3.ZERO)
		for surface in mb.surf.values():
			for point in surface.v: box=box.expand(point)
		assert(is_equal_approx(box.end.y,29.61))
		assert(box.position.z>=-0.001 and box.end.z>=1.7)
	print("PASS gallery copings follow the parapet and leave the roof clear")
	w.free()
	quit()

# Exercise automatic selection independently of the explicit Build desk picker.
extends SceneTree
const World = preload("res://world.gd")

func _initialize() -> void:
	var w = World.new()
	w.style_info = World.FAC.FAMS.duplicate()
	var base := {"bbl":"stack","cls":"retail","year":1912,"tone":0,"deco":"","base":0.0,"height":14.2,"floors":4,"roof":1}
	var shaft := {"bbl":"stack","cls":"office","year":1998,"tone":1,"deco":"","base":14.2,"height":90.0,"floors":25,"roof":1}
	for records in [[base,shaft],[shaft,base]]:
		w._index_elevations(records)
		assert(w._stock_family(base,"stack")==w._stock_family(shaft,"stack"))
		assert(w._stock_family(base,"stack")==w._family("office",1998,25,1,"stack","",90.0))
		assert(w._crown_plan(base,w._stock_family(base,"stack")).is_empty())
	w._index_elevations([])
	var seen := {}
	for use in ["multifamily","office","hotel","retail","industrial"]:
		for year in [1830,1870,1910,1935,1965,1998]:
			for floors in [3,8,32]:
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
	assert(seen.size()==World.FAC.FAMS.size()-1 and not seen.has("concrete"))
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
	w.free()
	quit()

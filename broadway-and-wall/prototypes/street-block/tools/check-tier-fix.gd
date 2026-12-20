# A setback recedes into the *old* volume in the building index.
# Its street-facing sides must still get windows. A real wing still blocks it.
extends SceneTree
const World = preload("res://world.gd")

func _initialize() -> void:
	run.call_deferred()

func run() -> void:
	var w = World.new()
	root.add_child(w)
	w._make_materials()
	var tower := {"ring":[[0,0],[36,0],[36,28],[0,28]],"bbl":"tower",
		"height":142.0,"base":0.0,"floors":40,"roof":1,"deco":""}
	tower.r2 = World._ring2(tower.ring)
	for owner in ["","tower","neighbor"]:
		w.bidx.clear()
		w.vols_of_bbl.clear()
		w.P = {"parcels":[],"buildings":[tower]}
		if owner != "":
			w.P.buildings.append({"ring":[[0,0],[36,0],[36,3.5],[0,3.5]],
				"bbl":owner,"base":0.0,"height":142.0})
		w._bidx_build()
		var cp: Dictionary = w._crown_plan(tower,"avenue")
		assert(cp.tiers.size()==1)
		var mb = World.MB.new()
		w._crown(mb,cp,"avenue",w._tint("tower"),1990)
		var colors: PackedColorArray = mb.surf[w.wall_mat].c
		assert(colors.size()==16 and mb.surf[w.wall_mat].idx.size()==24)
		var blocked := 0
		for i in range(0,colors.size(),4):
			if roundi(colors[i].a*255)&64: blocked+=1
		assert(blocked==(0 if owner=="" else 1),owner)
	print("PASS generated penthouse, adjoining wing and neighboring lot")
	quit()

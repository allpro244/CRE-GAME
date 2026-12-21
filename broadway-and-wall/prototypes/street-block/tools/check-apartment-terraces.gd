# Run on the imported street-block project with --headless --script.
extends SceneTree
const World = preload("res://world.gd")

func _initialize() -> void:
	run.call_deferred()

func run() -> void:
	var w := World.new()
	root.add_child(w)
	var id := "1000180002"
	var b := {"bbl":id,"cls":"multifamily","year":1950,"floors":7,"base":0.0,
		"height":28.7,"tone":0,"roof":1,"deco":"",
		"ring":[[363.4,141.89],[321.79,124.75],[350.56,95.35],[380.84,124.53]]}
	b.r2=w._ring2(b.ring)
	w.P={"buildings":[b],"parcels":[]}
	w._make_materials()
	w._bidx_build()
	w._block_families[id]="rivercourt"
	var original := b.duplicate(true)
	var cp := w._crown_plan(b,"rivercourt")
	assert(cp.form=="corner" and cp.source_vid==0)
	assert(is_equal_approx(cp.cut,7.0*w.FLOOR_M))
	assert(cp.tiers[0][2]==b.height)
	var upper: PackedVector2Array=cp.tiers[0][0]
	var ratio := w._area(upper)/w._area(b.r2)
	assert(ratio>=0.62 and ratio<0.94)
	var reversed: PackedVector2Array=b.r2.duplicate()
	reversed.reverse()
	assert(w._crown_plan(b.merged({"r2":reversed},true),"rivercourt").tiers[0][0]==upper)
	for edit in [{"cls":"office"},{"base":3.55},{"year":1938},{"floors":5},{"deco":"custom"},{"roof":0},
			{"r2":w._ring2([[0,0],[32,0],[32,6],[0,6]])},
			{"r2":w._ring2([[0,0],[32,0],[16,6],[32,19],[0,19]])}]:
		assert(w._crown_plan(b.merged(edit,true),"rivercourt").is_empty(),str(edit))
	w.prop_owner=id
	w._roof_kit(b,b.r2)
	assert(w.prop_owner==id and w.prop_own.has("deck_planter") and w.prop_own.size()>1)
	for kind in w.prop_own:
		for cell in w.prop_own[kind]:
			for owner in w.prop_own[kind][cell]: assert(owner==id,kind)
			for xf in w.prop_xf[kind][cell]:
				var pt := Vector2(xf.origin.x,-xf.origin.z)
				if kind in ["deck_planter","bal_chairs"]:
					assert(is_equal_approx(xf.origin.y,cp.cut))
					assert(Geometry2D.is_point_in_polygon(pt,b.r2) and not Geometry2D.is_point_in_polygon(pt,upper))
				else:
					assert(Geometry2D.is_point_in_polygon(pt,upper),kind)
	var mb := World.MB.new()
	w._crown(mb,cp,"rivercourt",w._tint(id),1950)
	var walls: Dictionary=mb.surf[w.wall_mat]
	var doors := 0
	for i in range(0,walls.v.size(),4):
		assert((roundi(walls.c[i].a*255)&64)==0)
		if is_equal_approx(walls.c0[i*4+2],-cp.cut): doors+=1
	assert(doors==2)
	assert(original==b)
	print("PASS apartment setback, two inward faces, owner, plant and unchanged property")
	quit()

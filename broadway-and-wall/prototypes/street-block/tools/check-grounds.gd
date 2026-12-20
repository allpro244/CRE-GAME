# godot --headless --path godot --script ../tools/check-grounds.gd
extends SceneTree
const World = preload("res://world.gd")
const Streets = preload("res://streets.gd")

func _initialize() -> void:
	var w = World.new()
	var s = Streets.new()
	w.add_child(s)
	s.W=w
	w.streets=s
	var lot := Streets._rect(Vector2.ZERO,Vector2.RIGHT,60,45)
	w.lot_ring["x"]=lot
	var walk := Streets._rect(Vector2(-1,-3),Vector2.RIGHT,62,3)
	for i in 2: s.sw_cells[Vector2i(i,-1)]=[[walk]]
	var notch := World._ring2([[0,0],[60,0],[60,45],[31,45],[31,9],[29,9],[29,45],[0,45]])
	assert(not s._fits(Streets._rect(Vector2(5,5),Vector2.RIGHT,50,15),notch,[]))
	w.dyn.x={"h":0}
	assert(s._yard("x").mode==3)
	w.dyn.x={"cons":true,"h":0}
	assert(s._yard("x").is_empty())
	var ring := [[5,21],[55,21],[55,40],[5,40]]
	w.dyn.x={"cls":"multifamily","h":12,"tiers":[{"ring":ring,"base":0,"top":8},{"ring":ring,"base":8,"top":12}]}
	var feet: Array = s._lot_footprints("x")
	assert(feet.size()==1)
	var y: Dictionary = s._yard("x")
	assert(y.parts.size()>=4)
	for p in y.parts:
		assert(s._fits(Streets._rect(p[0],p[1],p[2],p[3]),lot,feet))
	w.free()
	print("PASS site geometry")
	quit()

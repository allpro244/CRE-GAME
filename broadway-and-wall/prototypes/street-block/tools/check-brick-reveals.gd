extends SceneTree
const World = preload("res://world.gd")

func _initialize() -> void:
	var world := World.new()
	world.band_mat=StandardMaterial3D.new()
	world.cornice_mat=ShaderMaterial.new()
	var empty := World.MB.new()
	for size in [Vector2(7,19),Vector2(16,10),Vector2(18,60)]:
		world._brick_reveals(empty,Vector2.ZERO,Vector2(size.x,0),size.y,"brick",Color.WHITE,Color.WHITE,0.2)
	assert(empty.surf.is_empty() and world.finish_batch.is_empty())
	var lifted := World.MB.new()
	# Five bays at a measured pitch of 3 m. The middle opening widens
	# to 1.9845 m, with a 15 cm drip return at each end.
	world._brick_reveals(lifted,Vector2.ZERO,Vector2(15,0),17.75,"brick#tan",Color.WHITE,Color.WHITE,0.5)
	assert(lifted.surf.size()==2 and world.finish_batch.is_empty())
	var sill := (1.0+0.52-0.61*0.5)*World.FLOOR_M
	var head := sill+0.61*World.FLOOR_M+0.22
	var middle := false
	for pt in lifted.surf[world.band_mat].v:
		assert(pt.y>=sill-0.151 and pt.y<17.75-0.98)
		if absf(pt.y-sill)<0.001 and absf(pt.z-0.245)<0.001:
			if absf(pt.x-(7.5+0.99225+0.15))<0.001: middle=true
	assert(middle)
	for pt in lifted.surf[world.cornice_mat].v:
		assert(pt.y>=head-0.001 and pt.y<=head+0.211)
	world._brick_reveals(World.MB.new(),Vector2(1,2),Vector2(6,8),23.7,"brick",Color.WHITE,Color.WHITE,0.1)
	assert(world.finish_batch.CourtPier.size()==2)
	world.free()
	print("PASS generated brick openings, middle bay, parlor lintel and narrow front")
	quit()

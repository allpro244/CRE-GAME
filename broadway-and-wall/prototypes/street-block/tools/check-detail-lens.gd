extends SceneTree

func _initialize() -> void:
	var world = preload("res://world.gd").new()
	var chunk := MeshInstance3D.new()
	world.add_child(chunk)
	world.chunks["0,0"]=chunk
	var trim := MultiMeshInstance3D.new()
	trim.multimesh = MultiMesh.new()
	trim.multimesh.mesh = BoxMesh.new()
	trim.set_meta("italianate","GridReveal")
	chunk.add_child(trim)
	world._finish_range(trim)
	var original := trim.visibility_range_end
	assert(original>=550.0)
	world.set_detail_lens(38.0)
	var extended := trim.visibility_range_end
	assert(extended>original and extended<=original+170.01)
	world.set_detail_lens(45.0)
	assert(trim.visibility_range_end==extended)
	world.set_finish_quality("low",false)
	assert(not trim.visible)
	world.set_finish_quality("high",false)
	assert(trim.visible and trim.visibility_range_end==extended)
	world.set_detail_lens(72.0)
	assert(trim.visibility_range_end==original)
	world.set_detail_lens(45.0)
	assert(trim.visibility_range_end==original)
	world.set_detail_lens(20.0)
	# A cell loaded after changing lenses must match existing cells.
	var other := trim.duplicate()
	chunk.add_child(other)
	world._finish_range(other)
	assert(other.visibility_range_end==extended)
	world.set_detail_lens(72.0)
	assert(other.visibility_range_end==original)
	world.free()
	print("PASS lens ranges, hysteresis, rebuilds and tier reset")
	quit()

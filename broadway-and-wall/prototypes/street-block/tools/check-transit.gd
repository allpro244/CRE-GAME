# Run with --headless --path <staged city project> --script <absolute path to this file>.
extends SceneTree

func _initialize() -> void:
	call_deferred("_check")

func _check() -> void:
	var overlay := preload("res://transit.gd").new()
	var cam := Camera3D.new()
	root.add_child(cam)
	root.add_child(overlay)
	overlay.camera = cam
	var streets := {
		"node_pos": PackedVector2Array([Vector2.ZERO, Vector2(100, 0), Vector2(100, 100), Vector2(200, 100), Vector2(300, 100)]),
		"e_a": PackedInt32Array([0, 1, 3]),
		"e_b": PackedInt32Array([1, 2, 4]),
		"node_edges": [[0], [0, 1], [1], [2], [2]],
	}
	# Two stops on one road in reverse order, a corner and an isolated street.
	var network := {
		"stops": [[70, 5], [20, -4], [102, 80], [220, 105]],
		"edges": [[1, 2], [0, 2], [2, 3]],
		"info": [{"name": "Central", "lines": "A"}],
	}
	overlay.set_network(network, streets)
	assert(overlay.stops[0] == Vector3(70, 1, 0))
	assert(overlay.label_position(Vector3(70, 12, -5)) == Vector3(70, 12, 0))
	assert(overlay.segments.size() == 12) # six unique segments, including one bridge
	assert(overlay.segments.count(Vector3(100, 1, 0)) == 2)
	assert(overlay.segments.count(Vector3(200, 1, -100)) == 2)
	assert(streets.node_pos.size() == 5 and network.stops[0] == [70, 5])
	cam.look_at_from_position(Vector3(70, 100, 50), overlay.stops[0])
	overlay.enabled = true
	var point := cam.unproject_position(overlay.stops[0])
	assert(overlay.hover_at(point))
	assert(not overlay.hover_at(point + Vector2(20, 0)))
	overlay.enabled = false
	assert(not overlay.hover_at(point))
	overlay.set_network({})
	assert(overlay.stops.is_empty() and overlay.segments.is_empty())
	print("Transit routing and hover OK")
	quit()

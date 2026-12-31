# godot --headless --path DEV_PROJECT --script "$PWD/tools/check-parcel-rim.gd"
extends SceneTree

var failures := 0

func check(ok: bool, label: String) -> void:
	if not ok:
		push_error(label)
		failures += 1

func _initialize() -> void:
	run.call_deferred()

func run() -> void:
	var shell = preload("res://shell.gd").new()
	var marks = preload("res://lot_marks.gd").new()
	root.add_child(marks)
	shell.marks = marks
	shell.sel_mi = MeshInstance3D.new()
	shell.add_child(shell.sel_mi)
	shell.add_child(shell.transit)
	shell.by_bbl = {"A": [0]}
	shell.B = [{"b": {"bbl": "A", "height": 30.0}, "ring": PackedVector2Array([Vector2(1, -9), Vector2(9, -9), Vector2(9, -1), Vector2(1, -1)])}]
	marks.set_parcels([
		{"bbl":"A", "ring":[[0,0],[10,0],[10,10],[0,10]]},
		{"bbl":"B", "ring":[[10,0],[20,0],[20,10],[10,10]]}
	])
	marks.set_hover("A")
	shell._on_ipc('{"t":"sel","bbl":"A","nbrs":["B"]}')
	check(shell.sel_i == 0 and shell.sel_mi.mesh == null, "building prism")
	check(marks.hov_mi.mesh == null and marks.sel_mi.mesh.get_aabb().size.x == 10, "single parcel rim")
	var top: float = marks.sel_mi.mesh.get_aabb().end.y
	check(top > 31.0 and top < 32.0, "the roof's edge is marked as well")
	check(marks.sel_mi.material_override.get_shader_parameter("px") == 4.0, "selected rim width")
	check(marks.sel_mi.material_override.get_shader_parameter("col") == Color.WHITE, "the chosen lot is white, gold means yours")
	check(not "depth_test_disabled" in marks.sel_mi.material_override.shader.code, "walls hide the chosen lot's line")
	check("depth_test_disabled" in marks.hov_mi.material_override.shader.code, "the pointer's line shows through them")
	shell._on_ipc('{"t":"sel","bbl":"A","site":["A","B"]}')
	var bounds: AABB = marks.sel_mi.mesh.get_aabb()
	check(shell.sel_mi.mesh == null and is_equal_approx(bounds.size.x, 20.0) and is_equal_approx(bounds.size.z, 10.0), "assembled site rim")
	check(bounds.position.y > 0.15 and bounds.position.y < 0.3, "ground height")
	shell._on_ipc('{"t":"sel","bbl":"B"}')
	check(shell.sel_i == -1 and marks.sel_mi.mesh.get_aabb().position.x == 10, "vacant parcel")
	check(marks.sel_mi.mesh.get_aabb().size.y < 0.001, "an empty lot has no roof to mark")
	check(marks.hov_mi.mesh != null, "restore hover")
	shell.dyn_items = [{"bbl": "A", "cons": true}]
	shell._on_ipc('{"t":"sel","bbl":"A"}')
	check(marks.sel_mi.mesh.get_aabb().size.y < 0.001, "nor has one being built on")
	shell._on_ipc('{"t":"sel","bbl":null}')
	check(marks.sel_mi.mesh == null, "deselect")
	shell.free()
	marks.free()
	print("Parcel rim failures=", failures)
	quit(1 if failures else 0)

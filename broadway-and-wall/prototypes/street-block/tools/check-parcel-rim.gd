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
	marks.set_parcels([
		{"bbl":"A", "ring":[[0,0],[10,0],[10,10],[0,10]]},
		{"bbl":"B", "ring":[[10,0],[20,0],[20,10],[10,10]]}
	])
	marks.set_hover("A")
	shell._on_ipc('{"t":"sel","bbl":"A","nbrs":["B"]}')
	check(shell.sel_i == 0 and shell.sel_mi.mesh == null, "building prism")
	check(marks.hov_mi.mesh == null and marks.sel_mi.mesh.get_aabb().size.x == 10, "single parcel rim")
	check(marks.sel_mi.material_override.get_shader_parameter("px") == 5.0, "selected rim width")
	check("depth_test_disabled" in marks.sel_mi.material_override.shader.code, "rim visible through buildings")
	shell._on_ipc('{"t":"sel","bbl":"A","site":["A","B"]}')
	var bounds: AABB = marks.sel_mi.mesh.get_aabb()
	check(shell.sel_mi.mesh == null and bounds.size.distance_to(Vector3(20, 0, 10)) < 0.001, "assembled site rim")
	check(bounds.position.y > 0.15 and bounds.position.y < 0.3, "ground height")
	shell._on_ipc('{"t":"sel","bbl":"B"}')
	check(shell.sel_i == -1 and marks.sel_mi.mesh.get_aabb().position.x == 10, "vacant parcel")
	check(marks.hov_mi.mesh != null, "restore hover")
	shell._on_ipc('{"t":"sel","bbl":null}')
	check(marks.sel_mi.mesh == null, "deselect")
	shell.free()
	marks.free()
	print("Parcel rim failures=", failures)
	quit(1 if failures else 0)

# Exercise the real shell's hit volumes and ground picks without loading a city.
extends SceneTree

func _initialize() -> void:
	run.call_deferred()

func run() -> void:
	var shell := preload("res://shell.gd").new()
	var marks := preload("res://lot_marks.gd").new()
	root.add_child(marks)
	shell.marks = marks
	var cam := Camera3D.new()
	root.add_child(cam)
	cam.look_at_from_position(Vector3(20,60,-10),Vector3(20,0,-10),Vector3.FORWARD)
	shell.cam = cam
	var left := [[0,0],[20,0],[20,20],[0,20]]
	var right := [[20,0],[40,0],[40,20],[20,20]]
	var outer := [[0,0],[40,0],[40,20],[0,20]]
	shell.C = {"parcels":[{"bbl":"a","ring":left},{"bbl":"b","ring":right}],"buildings":[]}
	marks.set_parcels(shell.C.parcels)
	marks.set_hover("b")
	assert(marks.hov_mi.mesh.get_aabb().size.x == 20)
	var job := {"bbl":"a","site":outer,"h":0,"cls":"land"}
	shell.dyn_items = [job,{"bbl":"b","foldedInto":"a","h":0,"cls":"land"}]
	for height in [0,12,35]:
		job.h = height
		shell._rebuild_pick()
		assert(shell.B.size() == 1 and shell.by_bbl.has("a"))
		for x in [10,30]:
			var pos := cam.unproject_position(Vector3(x,0,-10))
			assert(shell._lot_under(pos) == "a")
			assert(shell._pick(pos) == 0)
		for deed in ["b","a"]:
			marks.set_hover(deed)
			assert(marks.hov_mi.mesh.get_aabb().size.x == 40)
		marks.set_selection(["a","b"])
		assert(marks.hov_mi.mesh == null)
		marks.set_selection([])
	shell.dyn_items = []
	shell._rebuild_pick()
	assert(marks.hov_mi.mesh.get_aabb().size.x == 20)
	assert(shell._lot_under(cam.unproject_position(Vector3(30,0,-10))) == "b")
	shell.transit.free()  # Shell never entered the tree to attach its transit layer.
	shell.free()
	print("PASS assembly picks, hover, selection and reset")
	quit()

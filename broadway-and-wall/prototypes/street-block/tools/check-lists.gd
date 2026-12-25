extends SceneTree

# What stands still keeps one list of its instances on the card, also when it is made while TAA is on (world.gd _filled):
# the same instances and the same box as Godot's own way, in half the room. Needs a real renderer:
#   xvfb-run -a godot --path /tmp/godot-dev --script "$PWD/tools/check-lists.gd"
const World = preload("res://world.gd")
var failures := 0

func expect(ok: bool, label: String) -> void:
	if not ok:
		push_error(label)
		failures += 1

func _initialize() -> void: run.call_deferred()

func size_of(mm: MultiMesh) -> int:
	var card := RenderingServer.get_rendering_device()
	return card.buffer_get_data(RenderingServer.multimesh_get_buffer_rd_rid(mm.get_rid())).size()

func run() -> void:
	if RenderingServer.get_rendering_device() == null:
		print("LISTS skipped: this renderer keeps one list anyway")
		return quit(0)
	root.use_taa = true
	await process_frame
	seed(7)
	for kind in [[true, false], [true, true], [false, false]]:
		var n := 700
		var stride: int = 12 + (4 if kind[0] else 0) + (4 if kind[1] else 0)
		var buf := PackedFloat32Array()
		for i in n:
			var x := Transform3D(Basis.from_euler(Vector3(randf(), randf(), randf())).scaled(Vector3(randf() + 0.1, 2.0, 1.0)), Vector3(randf() * 90.0, randf() * 40.0, -randf() * 70.0))
			for r in 3: buf.append_array([x.basis.x[r], x.basis.y[r], x.basis.z[r], x.origin[r]])
			for r in stride - 12: buf.append(randf())
		var got := []
		for way in [false, true]:
			World.once = way
			var mm := MultiMesh.new()
			mm.transform_format = MultiMesh.TRANSFORM_3D
			mm.use_colors = kind[0]
			mm.use_custom_data = kind[1]
			World._filled(mm, BoxMesh.new(), buf)
			var mi := MultiMeshInstance3D.new()
			mi.multimesh = mm
			root.add_child(mi)
			got.append([mm, mm.buffer, mm.get_aabb(), mi.get_aabb(), size_of(mm)])
		var bytes := n * stride * 4
		expect(got[0][4] == 2 * bytes, "Godot's own way still keeps two: else this can go")
		expect(got[1][4] == bytes, "one list, not two: %d of %d" % [got[1][4], bytes])
		expect(got[0][1] == buf and got[1][1] == buf, "the instances are the ones given")
		expect(got[0][2].is_equal_approx(got[1][2]) and got[0][3].is_equal_approx(got[1][3]), "the same box: %s, %s" % [got[0][2], got[1][2]])
		await process_frame
		await process_frame
		expect(got[1][0].buffer == buf and size_of(got[1][0]) == bytes, "and still so after a frame")
	print("LISTS failures=%d" % failures)
	quit(1 if failures else 0)

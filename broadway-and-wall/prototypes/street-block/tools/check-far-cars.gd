extends SceneTree

# Parked cars past 450 m throw the shadow of a plain body (streets.gd _shade_far_cars, car_hull.gdshader): one for each car, where that car stands,
# from where its cell's own copies stop, in lists a car that is driven off can be taken out of.
#   godot --headless --path /tmp/godot-dev --script "$PWD/tools/check-far-cars.gd"
const World = preload("res://world.gd")
const Streets = preload("res://streets.gd")
var failures := 0

func expect(ok: bool, label: String) -> void:
	if ok: return
	push_error(label)
	failures += 1

func _initialize() -> void:
	var world := World.new()
	var s := Streets.new()
	world.add_child(s)
	s.W = world
	s._tree_look = 2
	s._cars_in = 2
	var model := BoxMesh.new()
	model.size = Vector3(1.9, 1.5, 4.8)
	# two kinds in two cells of one square, and the second in a square far off as well; each car turned its own way
	var rows := {"car_sedan": {Vector2i(0, 0): 3, Vector2i(1, 2): 2}, "car_van": {Vector2i(0, 0): 4, Vector2i(9, 9): 1}}
	s._car_rows[2] = {}
	for kind in Streets.LIFE_CARS:
		s._car_rows[2][kind] = {}
		if not rows.has(kind): continue
		s._mid[kind] = [model, model, model, model]
		for cell: Vector2i in rows[kind]:
			var cars := []
			for i in rows[kind][cell]:
				var at := Transform3D(Basis(Vector3.UP, 0.7 * i), Vector3(cell.x * 150.0 + 11.0 * i, 0.0, cell.y * 150.0 + 5.0 * i))
				cars.append([at, Color(0.1, 0.1, 0.1, 0.07)])
			s._car_rows[2][kind][cell] = cars
			s.car_lists[[2, kind, cell]] = []
	var under := Node3D.new()
	s.add_child(under)
	s._shade_far_cars(under)
	expect(under.get_child_count() == 2, "one list a square")
	for kind in rows:
		for cell in rows[kind]:
			var lists: Array = s.car_lists[[2, kind, cell]]
			expect(lists.size() == 1, "a cell's cars are in one list")
			if lists.is_empty(): continue
			var mm: MultiMesh = lists[0][0]
			var cars: Array = s._car_rows[2][kind][cell]
			var box: AABB = cars[0][0] * model.get_aabb()
			for x in cars: box = box.merge(x[0] * model.get_aabb())
			var all := mm.buffer      # (without a card the engine keeps the rows and reads none of them out)
			expect(all.size() == mm.instance_count * 20 and mm.instance_count >= lists[0][1] + cars.size(), "20 numbers a row, as take_car writes them")
			for i in cars.size():
				var r := all.slice((lists[0][1] + i) * 20, (lists[0][1] + i + 1) * 20)
				if r.size() < 20: continue
				var at := Transform3D(Vector3(r[0], r[4], r[8]), Vector3(r[1], r[5], r[9]), Vector3(r[2], r[6], r[10]), Vector3(r[3], r[7], r[11]) + lists[0][2])
				expect(at.is_equal_approx(cars[i][0]), "a body stands where its car does")
				expect((cars[i][0].origin + Vector3(r[12], r[13], r[14])).distance_to(box.get_center()) < 0.01, "and counts from the middle of its cell's own box")
				expect(int(r[15] + 0.5) == Streets.LIFE_CARS.find(kind), "and knows its kind")
	for node in under.get_children():
		expect(node.visible and node.cast_shadow == GeometryInstance3D.SHADOW_CASTING_SETTING_SHADOWS_ONLY, "only the sun sees them")
	# the shape: closed but for its floors, 20 triangles; every kind has its measures, the cabin on the body and no longer than it
	expect(s._car_hull.surface_get_array_index_len(0) == 60, "20 triangles")
	for kind in Streets.LIFE_CARS:
		var f: Array = Streets.CAR_FORMS[kind]
		expect(f[0].y < f[0].z and -f[0].w < f[1].x and f[1].x < f[1].y and f[1].y < f[1].z and f[1].z <= f[1].w and f[1].w <= f[0].w, kind + "'s cabin stands on its body")
	# and the look's switch has them
	s._trees_wear(1)
	expect(under.get_children().all(func(n): return not n.visible), "the switch for shadows takes them out")
	world.free()
	print("check-far-cars: failures=%d" % failures)
	quit(1 if failures else 0)

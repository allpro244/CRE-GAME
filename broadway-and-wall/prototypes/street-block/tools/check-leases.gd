# The leases on a building's walls in the property file (lease_skin.gd): what the pointer lies on is what the colour there
# says, on an older wall and on whole designs, and moving over the same piece asks for no new picture. Headless for the
# numbers. With a renderer and `-- --pictures=DIR` it saves the pictures too, and holds the colours on the walls to the
# legend's.
extends SceneTree
const World = preload("res://world.gd")
const Preview = preload("res://desk_preview.gd")
const COLOURS := ["#b23a2a", "#d9b24c", "#2f7a72", "#8bb6d0"]
var reply := {}
var folder := ""
var city: Node3D
var desk
var sun := DirectionalLight3D.new()
func _initialize() -> void:
	run.call_deferred()

func received(m: Dictionary) -> void: reply = m

# Two leases a floor, one of them on two floors; the third floor half empty, the top floor flats, one of them empty.
func table(n: int, all := true) -> Dictionary:
	var segs := []
	for i in n:
		if i == n - 1: segs.append_array([[i, 0, 192, "#6f8f5a", 1, 9], [i, 192, 256, "#6f8f5a", 6, 9]])
		elif i == 2: segs.append_array([[i, 0, 128, COLOURS[2], 1, 300], [i, 128, 256, COLOURS[2], 2, 8]])
		else: segs.append_array([[i, 0, 128, COLOURS[i % 4], 1, 1 + i / 2], [i, 128, 256, COLOURS[(i + 1) % 4], 1, 100 + i]])
	return {"n": n, "segs": segs, "all": all, "line": "#5f5846", "pale": "#f6f2e6"}

func ask(m: Dictionary) -> Dictionary:
	reply = {}
	if folder.is_empty():      # (no picture without a renderer: what capture does before it waits for one)
		assert(desk.take(m, city) and desk.frame(m.view, sun))
		if m.view.has("at"): reply.k = desk.leases.under(desk.camera, Vector2(m.view.at[0], m.view.at[1]), Vector2(desk.size))
	else:
		await desk.capture(m, city, sun, received)
	return reply

func run() -> void:
	for arg in OS.get_cmdline_user_args():
		if arg.begins_with("--pictures="): folder = arg.trim_prefix("--pictures=")
	city = World.new()
	root.add_child(city)
	city.P = {"buildings": [], "parcels": []}
	city._make_materials()
	city._proc_props()
	city.mason.begin(city)
	var env := Environment.new()
	env.background_mode = Environment.BG_SKY
	env.sky = Sky.new()
	env.sky.sky_material = ProceduralSkyMaterial.new()
	env.ambient_light_source = Environment.AMBIENT_SOURCE_SKY
	env.tonemap_mode = Environment.TONE_MAPPER_AGX
	env.adjustment_enabled = true
	env.glow_enabled = true
	sun.rotation_degrees = Vector3(-40, -35, 0)
	sun.shadow_enabled = true
	root.add_child(sun)
	desk = Preview.new()
	root.add_child(desk)
	desk.setup(city, env)
	var bad := 0
	var cases := [["brick", 24.0, 34.0, 6, ""], ["harbor", 34.0, 30.0, 22, ""], ["ind1", 24.0, 34.0, 5, "lofts"], ["brick", 24.0, 34.0, 7, "flats"], ["lincoln", 24.0, 34.0, 14, "shades"],
			["parkstone", 26.0, 36.0, 24, "stone"], ["artdeco", 26.0, 40.0, 30, "deco"], ["fluted", 38.0, 44.0, 52, "t_spire"], ["bayard", 10.0, 22.0, 3, "ladies"], ["breuer", 24.0, 34.0, 8, "precast"], ["beaux", 24.0, 34.0, 9, "mansard"], ["podium", 24.0, 34.0, 4, "steps"],
			# in the player's own steps: [floors to the top of each, metres inside the first]
			["lincoln", 24.0, 34.0, 14, "shades", [[5, 0.0], [10, 2.1], [14, 4.2]]], ["beaux", 24.0, 34.0, 9, "mansard", [[1, 0.0], [9, 4.0]]], ["breuer", 24.0, 34.0, 8, "precast", [[4, 0.0], [8, 3.0]]]]
	for c in cases: city.lot_ring[_name(c)] = World._ring2([[0, 0], [c[1], 0], [c[1], c[2]], [0, c[2]]])
	city.lot_ring["mark"] = World._ring2([[0, 0], [50, 0], [50, 50], [0, 50]])
	city.mason.lots(city.lot_ring)
	for c in cases:
		var name := _name(c)
		if c[4] != "" and not city.mason.designs.has(c[4]): print("(no %s in this build of the library)" % c[4]); continue
		var n: int = c[3]
		var item := {"bbl": name, "cls": "office", "h": n * 3.55, "floors": n, "year": 2004, "cov": 1.0, "design": {"facade": c[0]}}
		if c[4] != "": item["mason"] = {"key": c[4], "shape": 1, "ground": 1, "finish": 1}
		if c.size() > 5:
			item["tiers"] = []
			for i in c[5].size():
				var by: float = c[5][i][1]
				item.tiers.append({"base": item.tiers[-1].top if i > 0 else 0.0, "top": c[5][i][0] * 3.55, "inset": by, "ring": [[by, by], [c[1] - by, by], [c[1] - by, c[2] - by], [by, c[2] - by]]})
		var view := {"width": 800, "height": 700, "az": 0.0, "el": 0.30, "zoom": 1.0, "pan": 0.0}
		await ask({"id": 1, "view": view, "item": item, "skin": table(n)})
		_save(name)
		var skin = desk.leases
		if c.size() > 5 and desk.model.mason.mine.get(name, {}).get("steps", []).size() != c[5].size(): bad += 1; print("FAIL %s is not drawn in its steps" % name)
		if (skin._key == "") != (c[4] == ""): bad += 1; print("FAIL %s stands as '%s'" % [name, skin._key])
		# The floors lie between the pavement and the roof, evenly, and the columns run along the longer side.
		var top: float = skin.ground + skin.storey * (n - 1)
		if absf(top - n * 3.55) > maxf(2.2, n * 0.5): bad += 1; print("FAIL %s: %d floors end at %.1f m" % [name, n, top])
		# What lies over the last floor, a parapet or a roof, goes with that floor's lease.
		if name == "steps" and (skin.top < top - 0.1 or skin.piece(Vector3(12.0, skin.top - 1.0, -30.0)) != 9): bad += 1; print("FAIL %s: bare from %.1f to %.1f m" % [name, top, skin.top])
		if absf(skin.along.w - maxf(c[1], c[2])) > 2.5: bad += 1; print("FAIL %s is %.1f m long" % [name, skin.along.w])
		# A point on the wall names its own lease: each floor's middle, at either end of the building.
		for row in n:
			var y: float = skin.ground * 0.5 if row == 0 else skin.ground + skin.storey * (row - 0.5)
			for t in [0.25, 0.95]:
				var flat: Vector2 = Vector2(skin.along.x, skin.along.y) * (skin.along.z + skin.along.w * t)
				var got: int = skin.piece(Vector3(flat.x, y, -flat.y))
				var want := 9 if row == n - 1 else (300 if t < 0.5 else 8) if row == 2 else 1 + row / 2 if t < 0.5 else 100 + row
				if got != want: bad += 1; print("FAIL %s floor %d at %.2f: piece %d, not %d" % [name, row + 1, t, got, want])
		# The pointer: over the walls it finds leases, floor by floor from the top down, and beside the building nothing.
		var seen := {}
		var before: int = 0
		for i in 40:
			view["at"] = [0.5, 0.04 + 0.92 * i / 39.0]
			var got: Dictionary = await ask({"id": 2 + i, "view": view})
			if int(got.k) > 0: seen[got.k] = true
			if got.get("same", false) != (int(got.k) == before) and folder != "": bad += 1; print("FAIL %s: same %s for %d after %d" % [name, got.get("same", false), got.k, before])
			before = got.k
		if seen.size() < mini(n, 12) * 0.5: bad += 1; print("FAIL %s: the pointer found %d pieces of %d floors" % [name, seen.size(), n])
		view["at"] = [0.02, 0.5]
		if int((await ask({"id": 50, "view": view})).k) != 0: bad += 1; print("FAIL %s: something beside the building" % name)
		view.erase("at")
		print("LEASES %-10s %2d floors, ground %.2f, storey %.2f, %.1f m along, %d pieces under the pointer" % [name, n, skin.ground, skin.storey, skin.along.w, seen.size()])
		if folder != "":
			view["hot"] = 1
			view["pick"] = 300
			await ask({"id": 60, "view": view})
			_save(name + "_lit")
			await ask({"id": 61, "view": {"width": 800, "height": 700, "az": 0.0, "el": 0.30, "zoom": 1.0, "pan": 0.0, "hot": 1}, "skin": table(n, false)})
			_save(name + "_bare")
	# A landmark of the town has the ground of the volumes it took over, which may be nearly all of its lot.
	var ground := [[0.5, 0.5], [49.5, 0.5], [49.5, 49.5], [0.5, 49.5]]
	city.cell_of_bbl["mark"] = "town"
	city.vols_by_cell["town"] = [{"bbl": "mark", "cls": "office", "year": 1974, "floors": 50, "tone": 0, "roof": 0, "base": 0.0, "height": 177.5, "ring": ground}]
	city.P["landmarks"] = [{"bbl": "mark", "key": "tubes", "fam": "harbor", "parts": [{"t": "vol", "r": [0.5, 0.5, 49.5, 0.5, 49.5, 49.5, 0.5, 49.5], "z0": 0.0, "z1": 177.5}]}]
	await ask({"id": 70, "view": {"width": 800, "height": 700, "az": 0.0, "el": 0.30, "zoom": 1.0, "pan": 0.0}, "item": {"bbl": "mark", "stands": true}, "skin": table(50)})
	_save("landmark")
	var across: float = desk.leases.paint.get_shader_parameter("deep").y
	if absf(desk.leases.along.w - 49.0) > 0.2 or absf(across - 49.0) > 0.2: bad += 1; print("FAIL the landmark's leases lie on %.1f by %.1f m" % [desk.leases.along.w, across])
	print("LEASES landmark   50 floors, %.1f by %.1f m" % [desk.leases.along.w, across])
	# Works: the netting would hide whose floor it is, so the building stands without it under its leases, and with it alone.
	city.dyn["flats"] = {"bbl": "flats", "cls": "multifamily", "h": 24.85, "floors": 7, "year": 2004, "cov": 1.0, "design": {"facade": "brick"}, "mason": {"key": "flats", "shape": 1, "ground": 1, "finish": 1}}
	city.finishes = {"flats": {"scaffold": true, "grade": "B"}}
	var plain := {"width": 800, "height": 700, "az": 0.0, "el": 0.30, "zoom": 1.0, "pan": 0.0}
	for turn in [[true, {"id": 71, "view": plain, "item": {"bbl": "flats", "stands": true}, "skin": table(7)}], [false, {"id": 72, "view": plain, "skin": table(7, false)}], [true, {"id": 73, "view": plain, "skin": table(7)}]]:
		await ask(turn[1])
		_save("works_%d" % turn[1].id)
		var wears: Dictionary = desk.model.finishes.flats
		if wears.scaffold == turn[0] or wears.grade != "B" or not city.finishes.flats.scaffold: bad += 1; print("FAIL with the leases %s it wears %s" % ["on" if turn[0] else "off", wears])
		if desk.camera.environment.glow_enabled == turn[0]: bad += 1; print("FAIL the glow with the leases %s" % ["on" if turn[0] else "off"])
	# Taken off again, nothing is laid on the walls.
	desk.leases.lay(null)
	if desk.leases.visible: bad += 1; print("FAIL the leases stay on")
	# The colours come back out of the camera as the legend has them.
	for c in COLOURS + ["#f6f2e6", "#5f5846"]:
		var got := _seen(preload("res://lease_skin.gd").lamp(Color(c)))
		if absf(got.r - Color(c).r) + absf(got.g - Color(c).g) + absf(got.b - Color(c).b) > 0.06: bad += 1; print("FAIL %s leaves the camera as %s" % [c, got.to_html(false)])
	print("LEASES ", "PASS" if bad == 0 else "FAIL %d" % bad)
	quit(0 if bad == 0 else 1)

func _name(c: Array) -> String: return (str(c[4]) if c[4] != "" else str(c[0])) + ("_own" if c.size() > 5 else "")

# what the tone curve makes of a colour (lease_skin.gd lamp, forwards)
func _seen(c: Color) -> Color:
	var f: Callable = preload("res://lease_skin.gd")._curve
	var v := [f.call(0.54491 * c.r + 0.37378 * c.g + 0.08138 * c.b), f.call(0.14044 * c.r + 0.75411 * c.g + 0.10543 * c.b), f.call(0.08883 * c.r + 0.17888 * c.g + 0.73225 * c.b)]
	return Color(maxf(0.0, 1.96455 * v[0] - 0.85586 * v[1] - 0.10887 * v[2]), maxf(0.0, -0.29932 * v[0] + 1.32645 * v[1] - 0.02708 * v[2]),
		maxf(0.0, -0.16437 * v[0] - 0.23822 * v[1] + 1.40267 * v[2])).linear_to_srgb()

func _save(name: String) -> void:
	if folder == "" or not reply.has("jpeg"): return
	var file := FileAccess.open(folder.path_join(name + ".jpg"), FileAccess.WRITE)
	file.store_buffer(Marshalls.base64_to_raw(reply.jpeg))
	file.close()

# CONSTRUCTION WHILE THE MONTHS RUN FAST. Real months of a town (tools/town-months.mjs) are told to the city at the clock's pace,
# and every frame each lot is asked what of it is on screen: its site, its building, or nothing. Fails when
# - a lot that had something on it, and still has by the game, is drawn empty for even one frame (a real demolition may),
# - a site in the picture, or a finished building that still stands as a site, is more than two months behind (a month that would
#   look the same does not count; with --frames below 10, faster than the engine makes the months, a third of a second),
# - a site is drawn with floors missing under the rest, or its crane and crew are at another stage than it,
# - something of a finished site stays once the months stop, or nothing was tested.
#   godot --headless --path <dev project> --script <absolute path to this file> -- --city=payload.json [--months=months.json]
#       [--paces=1000,330,0] [--from=0] [--play=24] [--frames=12] [--graphics=ultra,high,low] [--views=wide,near,far] [--behind=2] [--say]
# --city: tools/payload.sh 20261216 natural giant metropolis payload.json (the benchmark's Great City).
# --months: what town-months.mjs writes; fast-months.json.gz beside this file holds 15 of them, economy seed 777.
# --paces: milliseconds a month, as the clock runs; 0 is back to back, with --frames frames between two months: 12 is about as
# fast as the engine makes them for this town. It goes by this machine's speed: run it with nothing heavy beside it.
extends SceneTree

const BEHIND := 2
const FPS := 60

var arg := {}
var failed := 0
var played := 0              # runs seen to their end


# The town, noting which lots each of its meshes holds, and how far along each site was drawn.
class Watched extends "res://world.gd":
	var notes := {}              # an MB being filled -> {bbl: what of it was drawn}
	var on := {}                 # cell or site -> [the node that is shown, its notes]
	var next := {}               # cell or site -> the same of the one that waits for its designs
	var month := 0
	var us := {"site": 0, "cell": 0}
	var n := {"site": 0, "cell": 0}

	func _init() -> void:
		super()
		remove_child(mason)
		mason.free()
		mason = WatchedMason.new()
		mason.world = self
		add_child(mason)

	static func filled(mb) -> int:
		var all := 0
		for k in mb.surf: all += mb.surf[k]["v"].size()
		for b in mb.boxes: all += b.size()
		return all

	func _dyn_building(mb: MB, it: Dictionary) -> void:
		var bbl := str(it.bbl)
		var note := {"month": month, "cons": bool(it.get("cons", false)), "prog": sites.drawn(bbl, clampf(float(it.get("prog", 1.0)), 0.0, 1.0)), "own": false, "clad": 0}
		var had := filled(mb)
		var held := whole.size()
		if not notes.has(mb): notes[mb] = {}
		await super(mb, it)
		note.own = whole.size() > held and mason.mine.has(bbl)
		if note.cons and kits.has(bbl): note.clad = int(kits[bbl].skin)
		if filled(mb) > had or note.own: notes[mb][bbl] = note

	func _cell_volume(mb: MB, b: Dictionary) -> void:
		var bbl := str(b.bbl)
		var had := filled(mb)
		var held := whole.size()
		if not notes.has(mb): notes[mb] = {}
		await super(mb, b)
		if bbl != "" and (filled(mb) > had or whole.size() > held):
			notes[mb][bbl] = {"month": month, "cons": false, "prog": 1.0, "own": mason.of.has(bbl), "clad": 0}

	func _job_step(job: Dictionary, rest_at := 0) -> bool:
		var t := Time.get_ticks_usec()
		var done := super(job, rest_at)
		var kind := "site" if job.key.begins_with(SITE) else "cell"
		us[kind] += Time.get_ticks_usec() - t
		n[kind] += int(done)
		return done

	func _cell_stands(job: Dictionary) -> void:
		var of: Dictionary = notes.get(job.mb, {})
		super(job)
		notes.erase(job.mb)
		if mason.blocks.has(job.key): mason.lots_of[mason.blocks[job.key].gen] = of
		next[job.key] = [chunks.get(job.key), of]
		if job.get("was") == null: on[job.key] = next[job.key]

	func _cell_shows(key: String) -> void:
		super(key)
		if next.has(key): on[key] = next[key]


class WatchedMason extends "res://mason.gd":
	var lots_of := {}            # drawing order -> the lots in it
	var gen_of := {}             # mesh -> drawing order

	func _node(b: Dictionary, mesh: Mesh) -> MeshInstance3D:
		if not gen_of.has(mesh): gen_of[mesh] = b.gen
		return super(b, mesh)

	# the lots of a block as the camera sees it now: the level drawn at its distance
	func seen(key: String, eye: Vector3) -> Dictionary:
		var b: Dictionary = blocks.get(key, {})
		if b.is_empty(): return {}
		for l in 3:
			var mi: MeshInstance3D = b.m[l]
			if mi == null or mi.is_queued_for_deletion() or not mi.visible: continue
			var d: float = eye.distance_to(mi.custom_aabb.get_center())      # (as Godot measures it)
			var end := mi.visibility_range_end
			# (the shadow's step cuts a level short and its twin without a shadow goes on: _shade_step)
			for k in ["bright", "bright2"]:
				if b.get(k) != null and b[k].mesh == mi.mesh: end = b[k].visibility_range_end
			if d >= mi.visibility_range_begin and (end <= 0.0 or d < end): return lots_of.get(gen_of.get(mi.mesh, -1), {})
		return {}


func _initialize() -> void: run.call_deferred()


func run() -> void:
	for a in OS.get_cmdline_user_args():
		var kv := a.split("=", true, 1)
		arg[kv[0].trim_prefix("--")] = kv[1] if kv.size() > 1 else "1"
	Engine.max_fps = FPS
	var payload: Dictionary = JSON.parse_string(FileAccess.get_file_as_string(arg.city))
	var rows: Array = months_of(arg.get("months", get_script().resource_path.get_base_dir() + "/fast-months.json.gz"))
	var runs := 0
	for looks in arg.get("graphics", "ultra").split(","):
		for view in arg.get("views", "wide").split(","):
			for pace in arg.get("paces", "1000,330,0").split(","):
				runs += 1
				await play(payload, rows, looks, view, int(pace))
	if played < runs: bad("%d of %d runs came to their end" % [played, runs])
	print("PASS every site goes up with the months, and no lot is bare" if failed == 0 else "failures=%d" % failed)
	quit(0 if failed == 0 else 1)


func months_of(file: String) -> Array:
	var b := FileAccess.get_file_as_bytes(file)
	if file.ends_with(".gz"): b = b.decompress_dynamic(-1, FileAccess.COMPRESSION_GZIP)
	return JSON.parse_string(b.get_string_from_utf8())


var adrift := {}             # site -> frames its kit was not at the stage of its mesh
var town: Watched = null
var cam: Camera3D

func stand(payload: Dictionary) -> void:
	town = Watched.new()
	root.add_child(town)
	cam = Camera3D.new()
	cam.fov = 45.0
	cam.far = 8000.0
	root.add_child(cam)
	cam.make_current()
	town.streets = null
	town.P = payload
	await town._make_materials()
	town.mason.begin(town)
	await town._plan_buildings()
	town._load_sites()


# where most is built in these months, and most of it is delivered
func busiest(rows: Array) -> Vector2:
	var last := {}
	var done := {}
	for r in rows:
		var now := {}
		for it in r.dyn: now[str(it.bbl)] = bool(it.get("cons", false))
		for b in last: if last[b] and now.has(b) and not now[b]: done[b] = true
		last = now
	var best := Vector2.ZERO
	var most := -1
	for b in done:
		if not town.lot_ring.has(b): continue
		var c: Vector2 = town._centroid(town.lot_ring[b])
		var near := 0
		for o in done: if town.lot_ring.has(o) and town._centroid(town.lot_ring[o]).distance_to(c) < 260.0: near += 1
		if near > most:
			most = near
			best = c
	return best


func play(payload: Dictionary, rows: Array, looks: String, view: String, pace: int) -> void:
	var from := int(arg.get("from", 0))
	var to := mini(rows.size() - 1, from + int(arg.get("play", 24)))
	var t0 := Time.get_ticks_msec()
	adrift = {}
	if town != null:
		town.queue_free()
		cam.queue_free()
		await process_frame
	await stand(payload)
	town.finish_quality = looks
	var mid := busiest(rows.slice(from, to + 1))
	if not town.mason.on(): bad("the building library is not in this project (tools/package-mason.sh), so most buildings were not tested")
	var back: float = {"wide": 520.0, "near": 170.0, "far": 1400.0}[view]
	cam.position = Vector3(mid.x, back * 0.62, -mid.y + back * 0.78)
	cam.look_at(Vector3(mid.x, 0, -mid.y))
	town.month = from
	town.set_dyn(rows[from].dyn)
	town.set_shop_vacancy(rows[from].vacancy)
	town.rebuild_due_cells(false)
	town.mason.settle(cam)
	await wait(4)
	while Time.get_ticks_msec() - town.sites._begun < 4200: await process_frame       # (sites.gd _early: a town just opened)
	var up := (Time.get_ticks_msec() - t0) / 1000.0

	var told := {}               # bbl -> [the item of each month so far]
	var had := {}                # lots with something on screen that has not been pulled down since
	var bare := {}               # bbl -> frames drawn empty
	var late := {}               # bbl -> the most months a site in the picture was behind
	var gaps := {}               # bbl -> the most floors missing under what is drawn
	var opened := 0
	var in_sight := {}
	for b in town.lot_ring:
		if town.vols_of_bbl.has(b): had[b] = true
	town.us = {"site": 0, "cell": 0}; town.n = {"site": 0, "cell": 0}
	var frames := 0
	var due_most := 0
	for m in range(from, to + 1):
		town.month = m
		var was: Dictionary = town.dyn
		if m > from:
			town.set_dyn(rows[m].dyn)
			town.set_shop_vacancy(rows[m].vacancy)
		for b in town.dyn:
			var it: Dictionary = town.dyn[b]
			if not told.has(b): told[b] = {}
			if it.get("cons", false): told[b][m] = it
			if float(it.get("h", 0.0)) <= 0.0 or it.has("foldedInto"): had.erase(b)
			if was.has(b) and was[b].get("cons", false) and not it.get("cons", false): opened += 1
		var next := Time.get_ticks_usec() + pace * 1000
		var k := 0
		while true:
			await process_frame
			frames += 1
			k += 1
			due_most = maxi(due_most, town.cells_due.size())
			look(m, told, had, bare, late, gaps, in_sight)
			if pace > 0 and Time.get_ticks_usec() >= next or pace == 0 and k >= int(arg.get("frames", 12)): break
	var drew := [town.n.site, town.us.site, town.n.cell, town.us.cell]
	# (the months stop: everything catches up)
	for i in 600:
		await process_frame
		look(to, told, had, bare, {}, {}, {})
		if town.cells_due.is_empty() and town.mason._tasks.is_empty() and town._leaving.is_empty() and i > 60: break
	var left := {}
	for d in [town.sites_up, town.sites.jobs, town.chunks, town.cell_boxes, town.mason.blocks]:
		for key in d:
			var b: String = key.trim_prefix(town.SITE)
			if not b.contains(",") and not Watched._apart(town.dyn.get(b)): left[b] = int(left.get(b, 0)) + 1
	var most := maxi(int(arg.get("behind", BEHIND)), ceili(0.33 / (pace / 1000.0 if pace > 0 else int(arg.get("frames", 12)) / float(FPS))))
	var over := late.keys().filter(func(b): return late[b] > most)
	var pace_said := "%d ms a month" % pace if pace > 0 else "back to back, %s frames a month" % arg.get("frames", 12)
	var steps := {}
	for b in late: steps[late[b]] = int(steps.get(late[b], 0)) + 1
	var order := steps.keys(); order.sort()
	print("%s, %s, %s: %d months, %d frames, %d opened, %d sites in the picture, most months behind {%s}; drew %d sites at %.1f ms, %d blocks at %.1f ms; queue up to %d; town up in %.0f s" % [looks, view, pace_said, to - from, frames, opened, in_sight.size(),
		", ".join(order.map(func(k): return "%d: %d" % [k, steps[k]])), drew[0], drew[1] / 1000.0 / maxi(1, drew[0]), drew[2], drew[3] / 1000.0 / maxi(1, drew[2]), due_most, up])
	if not bare.is_empty(): bad("%d lots drawn empty with something on them (%s)" % [bare.size(), told_of(bare, "frames")])
	if not left.is_empty(): bad("%d finished sites still have parts standing (%s)" % [left.size(), told_of(left, "parts")])
	if opened == 0: bad("no building was delivered in these months: nothing was tested")
	if not over.is_empty(): bad("%d sites in the picture fell more than %d months behind (%s)" % [over.size(), most, told_of(late, "months")])
	if not gaps.is_empty(): bad("%d sites were drawn with floors missing under the rest (%s)" % [gaps.size(), told_of(gaps, "floors")])
	if not adrift.is_empty(): bad("the crane and crew of %d sites were at another stage than the site that was shown (%s)" % [adrift.size(), told_of(adrift, "frames")])
	played += 1


func _say(m: int, b: String, items: Dictionary) -> void:
	var cell: String = town.cell_of_bbl.get(b, "")
	print("  BARE %s in month %d, sites told %s, now %s; cell due at %d, site due at %d, job %s, leaving %s, site up %s; its cell's mesh has it: %s; designed: %s, block %s" % [b, m, items.keys().map(func(k): return "%d: %.2f" % [k, items[k].prog]), town.dyn.get(b, "the town's own"),
		town.cells_due.find(cell), town.cells_due.find(town.SITE + b), town._job.get("key", ""), town._leaving.keys(), town.sites_up.has(b), town.on.get(cell, [0, {}])[1].get(b), not town.mason.stands(b).is_empty(),
		town.mason.blocks[cell].old if town.mason.blocks.has(cell) else "none"])


func told_of(d: Dictionary, what: String) -> String:
	var ks := d.keys()
	ks.sort_custom(func(a, b): return d[a] > d[b])
	return ", ".join(ks.slice(0, 40 if arg.has("say") else 5).map(func(b): return "%s %d %s" % [b, d[b], what])) + (" ..." if ks.size() > 5 and not arg.has("say") else "")


func bad(what: String) -> void:
	failed += 1
	print("  FAIL ", what)


func wait(n: int) -> void:
	for i in n: await process_frame


# What a site looks like at this point: two months with the same one need no new drawing.
func stage(it: Dictionary, p: float) -> Array:
	var floors := maxi(1, int(it.get("floors", 1)))
	return [Watched._site_levels(p, floors, str(it.cls) == "office" or floors > 12), snappedf(minf(p, 0.08), 0.01), p < 0.1, p < 0.14, p < 0.74, p < 0.8, p < 0.84, p < 0.86, p < 0.9, p < 0.92]


func look(m: int, told: Dictionary, had: Dictionary, bare: Dictionary, late: Dictionary, gaps: Dictionary, in_sight: Dictionary) -> void:
	var eye := cam.global_position
	var planes := cam.get_frustum()
	# every lot that some mesh on screen holds
	var there := {}
	for key in town.on:
		var o: Array = town.on[key]
		var stands: bool = is_instance_valid(o[0]) and not o[0].is_queued_for_deletion() and o[0].visible
		if not stands: continue
		for b in o[1]: if not o[1][b].own or o[1][b].cons: there[b] = o[1][b]
	for key in town.mason.blocks:
		var seen: Dictionary = town.mason.seen(key, eye)
		for b in seen:
			if seen[b].own and not there.has(b): there[b] = seen[b]
	for b in there: if not told.has(b) or float(town.dyn.get(b, {"h": 1.0}).get("h", 0.0)) > 0.0: had[b] = true
	for b in told:
		# (the blocks nothing has changed in yet are not put up here: what the town has there stands)
		if town.vols_of_bbl.has(b) and not town.on.has(town.cell_of_bbl.get(b, "")): there[b] = true
		var it = town.dyn.get(b)
		if it is Dictionary and (float(it.get("h", 0.0)) <= 0.0 or it.has("foldedInto")): continue
		if it == null and not town.vols_of_bbl.has(b): continue
		if had.has(b) and not there.has(b):
			if arg.has("say") and not bare.has(b): _say(m, b, told[b])
			bare[b] = int(bare.get(b, 0)) + 1
		if it == null or not in_view(planes, b, float(it.h)): continue
		if not it.get("cons", false):
			# (finished: how long its site has stood in its place)
			if there.has(b) and there[b].cons and not told[b].is_empty(): late[b] = maxi(int(late.get(b, 0)), m - int(told[b].keys().max()))
			continue
		in_sight[b] = true
		var note: Dictionary = town.on.get(town.SITE + b, [null, {}])[1].get(b, {})
		if note.is_empty(): note = {"prog": -1.0, "own": false, "cons": false}      # (told of, and not drawn yet)
		var now: Array = stage(it, note.prog)
		var months := 0              # (since the last one that looked like this, or the one it was drawn in)
		for k in range(m, int(note.get("month", -1)) - 1, -1):
			if not told[b].has(k) or stage(told[b][k], float(told[b][k].prog)) == now: break
			months += 1
		late[b] = maxi(int(late.get(b, 0)), months)
		if town.sites.jobs.has(b) and note.cons and absf(float(town.sites.jobs[b].prog) - note.prog) > 0.0001: adrift[b] = int(adrift.get(b, 0)) + 1
		if note.own and note.clad > 0:
			var walls: Dictionary = town.mason.seen(town.SITE + b, eye).get(b, {})
			var missing: int = note.clad - int(walls.get("clad", 0))
			if missing > 0: gaps[b] = maxi(int(gaps.get(b, 0)), missing)


func in_view(planes: Array, b: String, h: float) -> bool:
	var at: Vector2 = town._centroid(town.lot_ring[b])
	var box := AABB(Vector3(at.x - 10.0, 0.0, -at.y - 10.0), Vector3(20.0, maxf(h, 5.0), 20.0))
	for p: Plane in planes:
		if p.distance_to(box.get_support(-p.normal)) > 0.0: return false
	return true

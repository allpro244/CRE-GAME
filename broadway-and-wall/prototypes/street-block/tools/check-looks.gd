# NO TWO TALL BUILDINGS ALIKE (mason.gd hand_out). Plays a town's list of new buildings month by month and says what each
# looks like: a standing building never changes its look, no signature tower stands twice, twins of the other designs stand
# far apart, a loaded game shows what was saved, and a building saved with a style of the past has the design named for it.
#   godot --headless --path godot --script <this> -- PAYLOAD.json [LISTS.json]
# LISTS: {rows: [{m, jobs: [[bbl, use, floors, startM, deliverM, mix]], built: [[bbl, class, floors, yearBuilt, mix]]}]}, the
# buildings of 12 floors and more of a real game. Without it a tower begins every month on one of the larger lots.
extends SceneTree
const FLOOR := 3.55
const CAMPAIGN := "check-looks"
var world: Node3D
var bad := 0

func _initialize() -> void: run.call_deferred()

func fail(why: String) -> void:
	bad += 1
	if bad < 20: printerr("FAIL ", why)

func run() -> void:
	var a := OS.get_cmdline_user_args()
	world = load("res://world.gd").new()
	root.add_child(world)
	await world.build(JSON.parse_string(FileAccess.get_file_as_string(a[0])))
	var mason: Node3D = world.mason
	if not mason.on():
		printerr("FAIL no library")
		quit(1)
		return
	var rows: Array = _rows(JSON.parse_string(FileAccess.get_file_as_string(a[1])).rows) if a.size() > 1 else _made_up()
	DirAccess.remove_absolute("%s/%s.json" % [mason.BOOKS, CAMPAIGN])
	var worst := 0
	var sum := 0
	for r in rows:
		var before: Dictionary = mason.looks.duplicate()
		_lay(r)
		var t := Time.get_ticks_usec()
		mason.hand_out(CAMPAIGN)
		t = Time.get_ticks_usec() - t
		worst = maxi(worst, t)
		sum += t
		for bbl in before:
			if mason.looks.has(bbl) and mason.looks[bbl].floors == before[bbl].floors and mason.looks[bbl] != before[bbl]: fail("%s changed its look: %s, %s" % [bbl, before[bbl], mason.looks[bbl]])
	var played: Dictionary = mason.looks.duplicate(true)
	var again := Time.get_ticks_usec()
	mason.hand_out(CAMPAIGN)
	print("a month with nothing new: %.2f ms" % ((Time.get_ticks_usec() - again) / 1000.0))
	print("%d months, %d tall buildings of the game standing, %.1f ms a month, the slowest %.1f" % [rows.size(), played.size(), sum / 1000.0 / rows.size(), worst / 1000.0])
	_tell(played)
	# the save loaded: another campaign was played in between
	mason.hand_out("another")
	mason.hand_out(CAMPAIGN)
	var other := 0
	for bbl in played: other += int(mason.looks.get(bbl) != played[bbl])
	if other > 0: fail("%d towers look different in the loaded game" % other)
	# and on a computer that never played it
	mason.hand_out("another computer")
	print("on another computer:")
	_tell(mason.looks)
	for c in [CAMPAIGN, "another", "another computer"]: DirAccess.remove_absolute("%s/%s.json" % [mason.BOOKS, c.validate_filename()])
	_saved_styles()
	print("PASS" if bad == 0 else "%d FAULTS" % bad)
	quit(mini(bad, 1))

# a tall building saved with a wall style the designs took over goes to the design named for that style
func _saved_styles() -> void:
	var mason: Node3D = world.mason
	var lots := _large()
	var items := []
	for style in mason.FAC.RETIRED:
		for cls in ["office", "multifamily"]:
			items.append({"bbl": lots[items.size() % lots.size()], "cls": cls, "h": 24 * FLOOR, "floors": 24, "year": 2004, "design": {"facade": style}})
	var named := 0
	for it in items:
		_lay([it])
		mason.hand_out("saved styles")
		var key: String = mason.pick(it.cls, it.year, it.floors, it.design.facade, it.bbl)
		if not mason._takes(key, it.bbl, world._footing(it, world.lot_ring[it.bbl]), it.floors, PackedVector2Array()): continue
		named += 1
		if mason.looks[it.bbl].key != key: fail("%s %s saved as %s is %s, not %s" % [it.cls, it.bbl, it.design.facade, mason.looks[it.bbl].key, key])
	DirAccess.remove_absolute("%s/saved styles.json" % mason.BOOKS)
	print("%d of %d buildings saved with a style of the past have the design named for it" % [named, items.size()])

func _large() -> Array: return world.lot_ring.keys().filter(func(b): return world._area(world.lot_ring[b]) > 700.0)

func _lay(items: Array) -> void:
	world.dyn = {}
	for it in items: world.dyn[str(it.bbl)] = it

# how many of each, and how near the nearest two of one look stand
func _tell(looks: Dictionary) -> void:
	var mason: Node3D = world.mason
	var kinds := {}
	for bbl in looks: kinds[looks[bbl].key] = kinds.get(looks[bbl].key, 0) + 1
	for k in kinds:
		if mason.TOWERS.has(k) and (kinds[k] > 1 or mason._landmarks.has(k)): fail("signature tower %s stands %d times" % [k, kinds[k] + int(mason._landmarks.has(k))])
	var near := []
	var town := {}
	for key in mason._twins:
		if key == "": continue
		var all: Dictionary = mason._twins[key]
		var ids := all.keys()
		for i in ids.size():
			for j in i:
				var p: Array = all[ids[i]]
				var q: Array = all[ids[j]]
				if p[0] == q[0] and p[1] == q[1]: near.append([snappedf(p[2].distance_to(q[2]) / maxf(p[3], q[3]), 0.1), roundi(p[2].distance_to(q[2])), key, p[0], p[1], p[3], q[3], int(looks.has(ids[i])) + int(looks.has(ids[j]))])
	near.sort()
	var low := near.filter(func(n): return n[7] > 0)
	print("  designs: ", kinds)
	print("  %d pairs of twins in sight of each other (%d m a floor); of them with 30 floors or more: %d; the nearest: %s" % [low.filter(func(n): return n[0] < mason.SEEN).size(), mason.SEEN,
		low.filter(func(n): return n[0] < mason.SEEN and mini(n[5], n[6]) >= 30).size(), low.slice(0, 6)])

static func _main(mix, other: String) -> String:
	if not mix is Dictionary: return "office" if other == "mixed" else other
	var best := "office"
	var most := -INF
	for k in mix:
		if float(mix[k]) > most:
			most = float(mix[k])
			best = k
	return best

static func _rows(rows: Array) -> Array:
	var out := []
	for r in rows:
		var items := []
		for j in r.jobs: items.append({"bbl": j[0], "cls": _main(j[5], j[1]), "h": j[2] * FLOOR, "floors": j[2], "year": 2000 + floori(j[4] / 12.0), "cons": true, "shops": j[5] is Dictionary and float(j[5].get("retail", 0)) > 0.001})
		for b in r.built: items.append({"bbl": b[0], "cls": b[1], "h": b[2] * FLOOR, "floors": b[2], "year": b[3], "shops": b[4] is Dictionary and float(b[4].get("retail", 0)) > 0.001})
		out.append(items)
	return out

func _made_up() -> Array:
	var lots := _large()
	lots.sort_custom(func(x, y): return world._h(x + "t") < world._h(y + "t"))
	var out := []
	var items := []
	for i in mini(lots.size(), 120):
		var floors := 14 + int(world._h(lots[i] + "f") * 46.0)
		items = items.map(func(it): return it.merged({"cons": it.year > 2000 + i / 12}, true))
		items.append({"bbl": lots[i], "cls": ["multifamily", "office", "hotel"][i % 3], "h": floors * FLOOR, "floors": floors, "year": 2002 + i / 12, "cons": true})
		out.append(items.duplicate())
	return out

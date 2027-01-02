extends SceneTree

# The Build desk's preview skips a picture whose camera is not a finite number, says so once, and still answers the page;
# and it offers a scheme without a design what the same scheme takes once a design is picked.
#   godot --headless --path /tmp/godot-dev --script "$PWD/tools/check-preview-guard.gd"
# --against=/abs/desk_preview.gd also compares every good view with another version of the script, to the bit.
const World = preload("res://world.gd")
const Preview = preload("res://desk_preview.gd")
var failures := 0
var replies: Array = []

func expect(ok: bool, label: String) -> void:
	if not ok:
		push_error(label)
		failures += 1

func _initialize() -> void:
	run.call_deferred()

func state(d) -> Array:
	return [d.camera.global_transform, d.camera.fov, d.camera.near, d.camera.far, d.light.directional_shadow_max_distance, d.size]

func town(bbl: String, ring: Array) -> Node3D:
	var city := World.new()
	root.add_child(city)
	city.P = {"buildings":[],"parcels":[]}
	city._make_materials()
	city._proc_props()
	city.lot_ring[bbl] = World._ring2(ring)
	return city

# Office with shops, 65% coverage on a long lot. The desk sends the drawn share before a design is picked and
# its exact footprint afterwards (fillLots.ts drawnShare and standOn). The same designs should fit both ways.
func same_offer(env: Environment) -> void:
	var city := town("long",[[0,0],[26,0],[26,51],[0,51]])
	city.mason.begin(city)
	if not city.mason.on(): return
	city.mason.lots(city.lot_ring)
	var desk := Preview.new()
	root.add_child(desk)
	desk.setup(city,env)
	var seen := []
	for fp in [null,[[0.62,0.62],[25.38,0.62],[25.38,50.38],[0.62,50.38]]]:
		var item := {"bbl":"long","cls":"office","shops":true,"h":127.8,"floors":36,"year":2026,"cov":0.65,"fill":0.929}
		if fp != null: item.fp = fp
		expect(desk.rebuild(city,item),"the long lot is built")
		var says: Dictionary = desk._stands()
		seen.append(says.fits)
	expect(seen[0]==seen[1] and seen[0].has("t_petals") and seen[0].has("graphite"),"a scheme without a design is offered the same: %s, %s" % seen)

func run() -> void:
	var city := town("office",[[0,0],[48,0],[48,36],[0,36]])
	var env := Environment.new()
	env.sky = Sky.new()
	env.sky.sky_material = ProceduralSkyMaterial.new()
	same_offer(env)
	var sun := DirectionalLight3D.new()
	root.add_child(sun)
	var item := {"bbl":"office","cls":"office","h":56.8,"floors":16,"year":2026,"cov":0.75}
	var desks := [Preview.new()]
	for a in OS.get_cmdline_user_args():
		if a.begins_with("--against="): desks.append(load(a.split("=")[1]).new())
	for d in desks:
		root.add_child(d)
		d.setup(city,env)
		expect(d.rebuild(city,item.duplicate(true)),"the building is built")
	var desk = desks[0]
	var good := {"width":800,"height":720,"az":-0.67,"el":0.38,"zoom":1.0}
	var n := 0
	for az in [-3.0,-0.67,0.0,1.3,9.0]:
		for el in [-1.0,0.03,0.38,1.04,2.0]:
			for zoom in [0.1,1.0,3.5,9.0]:
				for pan in [null,-0.7,0.25]:
					for wh in [[800,720],[32,2000]]:
						var view := {"width":wh[0],"height":wh[1],"az":az,"el":el,"zoom":zoom}
						if pan != null: view.pan = pan
						for d in desks: d.frame(view,sun)
						n += 1
						if desks.size()>1: expect(state(desks[0])==state(desks[1]),"same as before: %s" % view)
	expect(desk.refused==0,"no good view is refused")
	expect(desk.frame(good,sun),"a good view is framed")
	# a picture has the shape it was asked for, or the page squeezes the building into its own (1600: NativeSchemeViewer.tsx STANDING)
	for wh in [[1000,1250],[1280,1600],[1600,1000],[420,560]]:
		desk.frame(good.merged({"width":wh[0],"height":wh[1]},true),sun)
		expect(desk.size==Vector2i(wh[0],wh[1]),"%s comes as %s" % [wh,desk.size])
	desk.frame(good,sun)
	var kept := state(desk)
	for key in ["az","el","zoom","pan","width","height"]:
		for bad in [NAN,INF,-INF,null]:
			var view := good.duplicate()
			view[key] = bad
			expect(not desk.frame(view,sun),"%s = %s is refused" % [key,bad])
			expect(state(desk)==kept,"%s = %s moves nothing" % [key,bad])
	var was: AABB = desk.bounds
	for bad in [AABB(Vector3(NAN,0,0),Vector3.ONE),AABB(Vector3.ZERO,Vector3(1,INF,1))]:
		desk.bounds = bad
		expect(not desk.frame(good,sun) and state(desk)==kept,"a building with bounds %s is refused" % bad)
	desk.bounds = was
	# through the call the page makes: always one answer, and no picture in it
	var asks := [{"id":7,"view":{"width":800,"height":720,"az":NAN,"el":0.4,"zoom":1.0}}, {"id":8,"view":{}}]
	for h in [NAN,INF,null]:
		var broken := item.duplicate()
		broken.h = h
		asks.append({"id":asks.size()+7,"view":good,"item":broken})
	for ask in asks:
		replies.clear()
		desk.capture(ask,city,sun,func(m): replies.append(m))
		expect(replies.size()==1 and replies[0].id==ask.id and not replies[0].has("jpeg"),"one answer to %s" % ask.id)
	expect(desk.rebuild(city,item) and desk.frame(good,sun) and state(desk)==kept,"it works again afterwards")
	print("PREVIEW GUARD good views %d, compared %s, failures=%d" % [n,desks.size()>1,failures])
	quit(1 if failures else 0)

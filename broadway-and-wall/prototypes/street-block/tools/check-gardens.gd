# godot --headless --path /tmp/godot-dev --script tools/check-gardens.gd -- [payload.json ...]
extends SceneTree
const World = preload("res://world.gd")
const Streets = preload("res://streets.gd")
var checks := 0
var errors := 0

func expect(ok: bool, what: String) -> void:
	checks += 1
	if not ok:
		errors += 1
		if errors < 10: printerr("FAIL ",what)

func check_green(g, streets) -> void:
	var trees: Array[Vector2] = []
	var seats: Array[Vector2] = []
	var species := {}
	var interior := 0
	for item in g.props:
		if item[0]=="bench": seats.append(item[1])
		if item[0] not in ["tree_plane","tree_locust","park_fir"]: continue
		var p: Vector2 = item[1]
		for other in trees: expect(p.distance_to(other)>=4.29,"tree spacing")
		trees.append(p)
		species[item[0]]=true
		expect(g.distance(p,g.loop)>=2.99,"tree on circuit")
		if Geometry2D.is_point_in_polygon(p,g.loop):
			interior+=1
			expect(p.distance_to(g.centre)>=g.court+2.99,"tree crowds court")
	for seat in seats:
		for p in trees: expect(p.distance_to(seat)>=2.49,"tree crowds bench")
	expect(species.size()==3 and interior>=3 and interior<trees.size()/2,"mixed grove and open green")
	var mb := World.MB.new()
	g._ribbon(streets,mb,"gravel",g.loop,3.22,0.0,true)
	var surface: Dictionary = mb.surf.gravel
	expect(surface.v.size()==4*g.loop.size(),"one gravel quad per segment")
	for i in range(0,surface.v.size(),4):
		expect(surface.uv[i].x>0 and surface.uv[i].x==surface.uv2[i].x and surface.uv[i+1]==-surface.uv[i],"signed gravel coordinates")

func check(payload: Dictionary, fixture := false) -> void:
	var w = World.new()
	var streets = Streets.new()
	w.P = payload
	streets.W = w
	streets.P = payload
	streets._plan_parks()
	var gardens: Array = streets.gardens.duplicate()
	streets._plan_parks()
	expect(gardens.size()==streets.gardens.size(), "stable coverage")
	if fixture:
		expect(gardens.size()==4, "civic, cemetery, lakeside and green eligible")
		expect(streets._park_paths().size()==1, "preserve unrelated promenade")
		if gardens.size()==4:
			check_green(gardens[3],streets)
			expect(not gardens[2].shore.is_empty(), "pond receives a circuit")
			expect(gardens[0].fountain.is_finite() and gardens[0].fountain!=gardens[0].centre, "offset fountain")
			expect(not gardens[1].fountain.is_finite(), "no cemetery fountain")
	for i in gardens.size():
		var g = gardens[i]
		var repeat = streets.gardens[i]
		expect(g.props == repeat.props and g.walks == repeat.walks, "stable placement")
		expect(g.walks.size()==4, "four gates")
		for path in g.walks:
			expect(g.distance(path[-1],g.ring)<.02, "gate reaches sidewalk")
			if g.pond.is_empty():
				expect(path[0].distance_to(g.centre)<g.court, "walk reaches court")
			else:
				expect(g.distance(path[0],g.shore)<.02, "walk reaches shore path")
				for p in path:
					expect(g.distance(p,g.pond)>=3.95 and not Geometry2D.is_point_in_polygon(p,g.pond), "walk crosses water")
			for j in path.size()-1:
				expect(g.contains(path[j]), "walk outside %s" % g.centre)
		for point in g.shore:
			expect(g.distance(point,g.pond)>3 and g.distance(point,g.loop)>5, "bank clearance")
		for point in g.loop:
			expect(g.contains(point) and g.distance(point,g.ring)>1.9,"circuit clearance")
		for item in g.props:
			expect(g.clear(item[1],.5), "prop %s inside wall or off site at %s" % [item[0],item[1]])
			if item[0] in ["tree_plane","tree_locust","park_fir","bench"]:
				expect(g._off_walks(item[1],2.3),"prop on a walk")
		if g.fountain.is_finite():
			expect(g.clear(g.fountain,6.2), "basin clearance")
	print("gardens ", gardens.size(), "/", payload.ground.park.size(), " ",payload.get("source",{}).get("name","fixture"))
	streets.free()
	w.free()

func _initialize():
	var civic := {"r":[[-70,-45,70,-45,70,45,-70,45]]}
	var cemetery := {"r":[[100,-35,190,-35,190,35,100,35]], "flavour":"cemetery"}
	var wet := {"r":[[210,-35,300,-35,300,35,210,35]]}
	var pocket := {"r":[[325,-5,335,-5,335,5,325,5]]}
	var pond := {"r":[[245,-8,260,-8,260,8,245,8]]}
	var creek := {"r":[[355,-35,450,-35,450,35,355,35]]}
	var stream := {"r":[[400,-60,410,-60,410,60,400,60]]}
	var green := {"r":[[10,90,140,90,140,162,10,162]]}
	var hall := {"ring":[[-14,-8],[14,-8],[14,8],[-14,8]],"bbl":"","base":0,"height":20}
	check({"buildings":[hall], "ground":{"park":[civic,cemetery,wet,pocket,creek,green],"pond":[pond],"stream":[stream]},
		"lines":{"parkpath":[[[-30,0],[0,0]],[[490,0],[500,0]]]}}, true)
	for path in OS.get_cmdline_user_args():
		check(JSON.parse_string(FileAccess.get_file_as_string(path)))
	print("gardens checks=",checks," errors=",errors)
	quit(1 if errors else 0)

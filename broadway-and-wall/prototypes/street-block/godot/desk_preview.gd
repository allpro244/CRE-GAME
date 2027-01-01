# A private render target for the studio. Share the live city's material library,
# never its mesh batches, construction jobs, camera, or parcel visibility.
extends SubViewport
const World = preload("res://world.gd")
const Leases := preload("res://lease_skin.gd")
const Hood := preload("res://desk_hood.gd")
const PhotoLook := preload("res://photo_look.gd")
const CELL_KEY = "desk"
const BACKDROP := Color("bcd9ea")     # a pale sky, so that a pale building still stands out
# The cards are lit alike whatever the hour and the weather over the city, so that designs can be told by themselves and a
# picture can be kept: a fair September afternoon (atmosphere.gd at 15:15).
const FAIR := {"sun":Color("ffe9ca"),"energy":1.68,"height":0.726,"fill":Color("8b9cb4"),"fill_energy":1.85,"sky":0.25}
var model := World.new()
var camera := Camera3D.new()
var light := DirectionalLight3D.new()
var stage := MeshInstance3D.new()
var parcel := MeshInstance3D.new()
var selection := MeshInstance3D.new()
var leases := Leases.new()            # who holds what, on the walls of a building that stands
var bounds := AABB()
var item := {}
var hood: Hood = null         # the block round a scheme, once the large picture has asked for it
var serial := 0
var city_light: Environment

var facing := 0.0       # where the camera stands to look at the lot's street front and the side beside it (radians)
var door := Vector3.ZERO # the middle of that front, on the pavement
var front := Vector3.ZERO # the length of it, towards the end the camera sees round

func setup(city: Node3D, environment: Environment) -> void:
	own_world_3d = true
	render_target_update_mode = SubViewport.UPDATE_DISABLED
	msaa_3d = Viewport.MSAA_2X
	add_child(model)
	Hood.lend(model,city)
	add_child(camera)
	camera.fov = 32
	camera.cull_mask = preload("res://layers.gd").CAMERA | preload("res://layers.gd").DESK
	city_light = environment
	camera.environment = environment.duplicate()
	camera.environment.ssao_enabled = environment.get_meta("corners",environment.ssao_enabled)
	_curved = PhotoLook.has("camera")      # (the town's curve has come with it: _take_look takes it out where colours are read)
	camera.environment.background_mode = Environment.BG_COLOR
	camera.environment.background_color = BACKDROP
	camera.environment.background_energy_multiplier = 1.3
	camera.environment.ambient_light_source = Environment.AMBIENT_SOURCE_SKY
	camera.environment.reflected_light_source = Environment.REFLECTION_SOURCE_SKY
	camera.environment.fog_enabled = false
	camera.environment.volumetric_fog_enabled = false
	# Light that is gathered over many frames has no place in single pictures: the walls of the building before this one
	# were still in it, and left black patches on the next. Its share of the shade is in the fill (frame).
	camera.environment.sdfgi_enabled = false
	camera.environment.ssil_enabled = false
	light.shadow_contact_shadows_allow = false      # (they are set for the town's own distances: atmosphere.gd)
	add_child(light)
	add_child(stage)
	add_child(parcel)
	add_child(selection)
	add_child(leases)
	selection.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	var floor_mesh := PlaneMesh.new()
	# A pale floor with a faint five-metre grid for scale (its lines fade before they alias). Away from the building it
	# melts into the backdrop, so there is no horizon and nothing to look at but the building.
	var material := ShaderMaterial.new()
	material.shader = Shader.new()
	material.shader.code = """
shader_type spatial;
render_mode depth_draw_always;
varying vec2 metres;
instance uniform float reach = 200.0;
void vertex() { metres = VERTEX.xz; }
void fragment() {
	vec2 p = metres / 5.0;
	vec2 w = max(fwidth(p), vec2(0.0001));
	vec2 d = abs(fract(p + 0.5) - 0.5) / w;
	float line = (1.0 - smoothstep(0.0, 1.15, min(d.x,d.y))) * (1.0 - smoothstep(0.03,0.14,max(w.x,w.y)));
	ALBEDO = vec3(0.70,0.70,0.68)*(1.0-0.10*line);
	ALPHA = 1.0 - smoothstep(0.45, 1.0, length(metres) / reach);
	ROUGHNESS = 1.0;
	SPECULAR = 0.0;
}
"""
	floor_mesh.material = material
	stage.mesh = floor_mesh

func rebuild(city: Node3D, next: Dictionary) -> bool:
	var bbl := str(next.get("bbl",""))
	if not city.lot_ring.has(bbl): return false
	model.vols_by_cell.clear()
	for part in kit: part.queue_free()
	kit.clear()
	model.cell_of_bbl = {bbl:CELL_KEY}
	town = []
	if next.get("stands",false): next = _standing(city,bbl)
	var tall := _number(next.get("h",0))
	if not is_finite(tall) or tall<=0: return false
	item = next
	model.lot_ring = {bbl:World._ring2(next.site) if next.has("site") else city.lot_ring[bbl]}
	model.dyn = {} if model.vols_by_cell.has(CELL_KEY) else {bbl:item}
	model.dyn_props.clear()
	model._dyn_props_queue()
	if model.chunks.has(CELL_KEY):
		model.chunks[CELL_KEY].hide()
	model._build_cell(CELL_KEY)
	var chunk: MeshInstance3D = model.chunks[CELL_KEY]
	model.mason.settle()
	var whole: AABB = model.mason.bounds(CELL_KEY)     # a building drawn from rules (mason.gd) is not in the chunk
	var walls: bool = chunk.mesh and chunk.mesh.get_surface_count()>0
	if not walls and whole.size.y<=0.0: return false
	bounds = chunk.get_aabb() if walls else whole
	if walls and whole.size.y>0.0: bounds = bounds.merge(whole)
	if model.vols_by_cell.has(CELL_KEY): _hang(city,bbl)
	for part in chunk.get_children():
		if part is MultiMeshInstance3D:
			# Trim and crown count in the framing. Their lists are set in one go (world.gd _filled), so their bounds are
			# known. Never ask such a list for one instance: under TAA or FSR2 only the card has them, every one reads
			# as zeros, and the building would reach to the middle of the map.
			var mm: MultiMesh = part.multimesh
			var room := mm.get_aabb()
			if room.has_surface():
				bounds = bounds.merge(room)
				continue
			var box := mm.mesh.get_aabb()      # (headless: no bounds, but the instances)
			for i in mm.instance_count:
				bounds = bounds.merge(mm.get_instance_transform(i)*box)
	_face(bbl)
	var center := bounds.get_center()
	stage.position = Vector3(center.x,-0.04,center.z)
	var reach := maxf(120.0,bounds.size.length()*2.6)
	stage.mesh.size = Vector2.ONE*reach*2.0
	stage.set_instance_shader_parameter("reach",reach)
	var plate := World.MB.new()
	var paving := model._flat(Color(0.54,0.53,0.50),0.9)
	var ring: PackedVector2Array = model.lot_ring[bbl]
	var tris := Geometry2D.triangulate_polygon(ring)
	for i in range(0,tris.size(),3):
		var a := ring[tris[i]]
		var b := ring[tris[i+1]]
		var c := ring[tris[i+2]]
		plate.tri(paving,Vector3(a.x,0,-a.y),Vector3(b.x,0,-b.y),Vector3(c.x,0,-c.y),Vector3.UP)
	parcel.mesh = plate.commit()
	_let(bbl,tall)
	shown = []
	return true

# What the leases are laid on (lease_skin.gd): a design with its own floors, or the ground of the town's own volumes (which
# a landmark took over), or that of a building the game put up.
func _let(bbl: String, tall: float) -> void:
	var own: Dictionary = model.mason.stands(bbl)
	var rings: Array = [model.mason._ring(own)] if own.has("w") else []
	if rings.is_empty(): rings = town.map(func(b): return World._ring2(b.ring))
	if rings.is_empty(): rings = [model._footing(item,model.lot_ring[bbl])]
	var parts: Array = [model.chunks[CELL_KEY]]
	if model.mason.blocks.has(CELL_KEY): parts.append(model.mason.blocks[CELL_KEY].m[model.mason.FAR])
	leases.stand(str(own.get("key","")),int(own.get("floors",0)),model.mason.height(own) if own.has("trays") else tall,rings,parts,float(own.get("eaves",0.0)))

# What a building of the town has on its walls and roof: balconies, front steps, fire escapes, tanks. The city keeps them in
# batches of its own.
var kit: Array[Node] = []
func _hang(city: Node3D, bbl: String) -> void:
	var stand := {}
	for key in city.prop_cells_of.get(bbl,{}):
		var kind := str(key).get_slice("|",0)
		var cell := str(key).get_slice("|",1)
		var own: Array = city.prop_own[kind][cell]
		for i in own.size():
			if own[i]==bbl: stand.get_or_add(kind,[]).append(city.prop_xf[kind][cell][i])
	for kind in stand:
		for part in city.prop_meshes.get(kind,[]):
			var node := MultiMeshInstance3D.new()
			node.multimesh = MultiMesh.new()
			node.multimesh.transform_format = MultiMesh.TRANSFORM_3D
			node.multimesh.mesh = part[0]
			node.multimesh.instance_count = stand[kind].size()
			if part.size()>2 and part[2]!=null: node.material_override = part[2]
			for i in stand[kind].size():
				var at: Transform3D = stand[kind][i]*part[1]
				node.multimesh.set_instance_transform(i,at)
				bounds = bounds.merge(at*part[0].get_aabb())
			model.add_child(node)
			kit.append(node)

# The building that stands on a lot now, as the city draws it: what the game built there, or the town's own
# volumes in the walls, design and rooftop they have there. {} on an empty lot.
var town: Array = []      # those volumes
# With every lease on its walls a building stands without its scaffold, whose netting would hide whose floor it is.
var stripped := false
func _at_work(city: Node3D, bbl: String) -> bool: return city.finishes.get(bbl,{}).get("scaffold",false)
func _standing(city: Node3D, bbl: String) -> Dictionary:
	Hood.lend_town(model,city)
	if stripped and _at_work(city,bbl):
		model.finishes = city.finishes.duplicate()
		model.finishes[bbl] = city.finishes[bbl].merged({"scaffold":false},true)
	if city.dyn.has(bbl): return city.dyn[bbl]
	var own: Array = city.vols_by_cell.get(city.cell_of_bbl.get(bbl,""),[]).filter(func(b): return str(b.bbl)==bbl)
	if own.is_empty(): return {}
	town = own
	var first: Dictionary = own[0]
	var out := {"bbl":bbl,"cls":first.cls,"year":first.year,"floors":first.floors,"h":own.reduce(func(h,b): return maxf(h,float(b.height)),0.0)}
	model.vols_by_cell[CELL_KEY] = own
	return out

# The building's street front: a design's own, else the side of its ground the library would seat one by, or without the
# library the longest side.
const TURNED := 0.62     # radians round the corner, so a second side shows
var looks := Vector2.DOWN      # out of its street front, east and north
func _face(bbl: String) -> void:
	var ring: PackedVector2Array = World._ccw(model._footing(item,model.lot_ring[bbl]))
	var a := ring[0]
	var b := ring[1]
	var corner := true
	var seat: Dictionary = model.mason.stands(bbl)
	if seat.is_empty() and model.mason.on():
		seat = model.mason.lib.seat(bbl,ring,0.15,model.lot_ring[bbl] if item.has("site") else PackedVector2Array())
	if seat.is_empty():
		for i in ring.size():
			if ring[i].distance_squared_to(ring[i-1])>a.distance_squared_to(b): a = ring[i-1]; b = ring[i]
	else:
		a = seat.quad[0]; b = seat.quad[1]; corner = seat.corner
	var along := (b-a).normalized()
	var out := Vector2(along.y,-along.x)
	var at := out*cos(TURNED)+along*sin(TURNED)*(1.0 if corner else -1.0)
	facing = atan2(at.x,-at.y)
	door = Vector3((a.x+b.x)*0.5,0.0,-(a.y+b.y)*0.5)
	front = Vector3(b.x-a.x,0.0,a.y-b.y)*(1.0 if corner else -1.0)
	looks = out

# What the scheme stands as (mason.gd shown), and the designs its lot takes at this height.
func _stands() -> Dictionary:
	var bbl := str(item.bbl)
	var lot: PackedVector2Array = model.lot_ring[bbl]
	var fam: String = model._family(str(item.cls),int(item.get("year",2000)),int(item.get("floors",1)),0,bbl,"",float(item.h))
	var out := {"sig":true} if item.get("sig") is Dictionary else model.mason.shown(bbl,model.mason.wall(model._design_fam(item,fam)))
	out.merge(model.mason.fitting(bbl,model._footing(item,lot),int(item.get("floors",1)),lot if item.has("site") else PackedVector2Array(),item.get("tiers")))
	return out

# What a card is about: the whole building, or its street front, a piece of its wall, or its top.
func _about(part: String) -> AABB:
	var tall := bounds.size.y
	match part:
		"street":
			var room := clampf(minf(bounds.size.x,bounds.size.z)*0.5,7.0,13.0)
			return AABB(door-Vector3(room,0.0,room),Vector3(room*2.0,minf(tall,11.0),room*2.0))
		"wall":
			var room := clampf(tall*0.5,9.0,26.0)
			return AABB(Vector3(bounds.position.x,maxf(0.0,tall*0.62-room*0.5),bounds.position.z),Vector3(bounds.size.x,minf(room,tall),bounds.size.z))
		"top":
			var room := minf(tall,clampf(tall*0.22,9.0,22.0))
			return AABB(Vector3(bounds.position.x,bounds.end.y-room,bounds.position.z),Vector3(bounds.size.x,room,bounds.size.z))
	return bounds

# Keep the selected storeys visible on the actual setbacks.
func highlight(tier: Array) -> void:
	selection.mesh = null
	if tier.size()!=2: return
	var marker := ImmediateMesh.new()
	var paint := StandardMaterial3D.new()
	paint.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	paint.albedo_color = Color(1.0,0.69,0.15)
	paint.no_depth_test = true
	paint.render_priority = 1
	marker.surface_begin(Mesh.PRIMITIVE_LINES,paint)
	var own: Dictionary = model.mason.mine.get(str(item.bbl),{})
	var spans: Array = model._tiers_of(item) if own.is_empty() else model.mason.tiers(own,float(item.h))
	if spans.is_empty():
		spans.append([World._ring2(item.fp) if item.has("fp") else model.lot_ring[item.bbl],0.0,item.h])
	for t in tier:
		var y := float(t)*float(item.h)
		for span in spans:
			if y<float(span[1])-0.02 or y>float(span[2])+0.02: continue
			var r: PackedVector2Array = span[0]
			for i in r.size():
				for q in [r[i-1],r[i]]:
					marker.surface_add_vertex(Vector3(q.x,y,-q.y))
	marker.surface_end()
	selection.mesh = marker

# THE LOT WITH NOTHING ON IT YET: seen with the room above it that the tallest building it may start from needs (`tall`,
# metres), so the view stands still while the page tries one after another; and its edge marked on the ground.
const ON_LOT := 1.9
func _plot(tall: float) -> AABB:
	var out := AABB()
	for p in model.lot_ring[str(item.bbl)]:
		var at := Vector3(p.x,0.0,-p.y)
		out = AABB(at,Vector3(0.0,maxf(tall,8.0),0.0)) if out.size.y==0.0 else out.expand(at)
	return out
func _stake() -> void:
	var ring := World._ccw(model.lot_ring[str(item.bbl)])
	var tape := SurfaceTool.new()
	tape.begin(Mesh.PRIMITIVE_TRIANGLES)
	tape.set_normal(Vector3.UP)
	var wide := clampf(bounds.size.length()*0.012,0.35,1.2)
	for i in ring.size():
		var a := ring[i-1]
		var b := ring[i]
		var along := (b-a).normalized()*wide*0.5
		var side := Vector2(along.y,-along.x)
		var q := [a-along+side,b+along+side,b+along-side,a-along-side].map(func(v): return Vector3(v.x,0.24,-v.y))
		for k in [0,1,2,0,2,3]: tape.add_vertex(q[k])
	var paint := StandardMaterial3D.new()
	paint.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	paint.cull_mode = BaseMaterial3D.CULL_DISABLED
	paint.albedo_color = Color(1.0,0.69,0.15)
	tape.set_material(paint)
	selection.mesh = tape.commit()

# A missing or broken number from the page (NaN arrives as null) reads as NAN.
static func _number(v: Variant) -> float:
	return float(v) if v is float or v is int else NAN


# Aims the camera. False, with nothing changed and one line in the log, when any part of the aim is not a finite number:
# such a camera would keep Godot's bounced light in a loop with no end (gi.glsl; city.gd _refuse_camera).
var refused := 0
func frame(view: Dictionary, sun: DirectionalLight3D) -> bool:
	var asked := [_number(view.get("az")),_number(view.get("el")),_number(view.get("zoom")),_number(view.get("pan",0.0)),
		_number(view.get("width")),_number(view.get("height"))]
	var box := _about(str(view.get("part","")))
	var sound := box.is_finite() and is_finite(box.size.length()) and is_finite(facing) and is_finite(camera.fov) and camera.fov>0.0
	for v in asked: sound = sound and is_finite(v)
	var aim := {}
	if sound and snug: aim = _fill(_outline(box,str(view.get("part",""))),asked[0]+facing,asked[1],asked[4],asked[5],view.get("part","")=="street")
	elif sound and view.has("lot"): aim = _aim(_plot(_number(view.lot)),asked[0]+facing,asked[1],asked[2],asked[3],asked[4],asked[5],ON_LOT)
	elif sound: aim = _aim(box,asked[0]+facing,asked[1],asked[2],asked[3],asked[4],asked[5],ON_BLOCK if _on_block(view) and str(view.get("part",""))=="" else 1.2)
	if not sound or not aim.at.is_finite() or not aim.center.is_finite() or not is_finite(aim.distance) or not is_finite(aim.far):
		refused += 1
		if refused==1:
			printerr("CAMERA refused in the building preview: az, el, zoom, pan, width, height %s, building %s, lens %s; picture skipped" % [asked,bounds,camera.fov])
		return false
	size = Vector2i(_side(asked[4]),_side(asked[5]))
	# a small picture of a large building is drawn at twice its size and scaled down, or its fine lines break up
	scaling_3d_scale = clampf(1200.0/maxi(size.x,size.y),1.0,2.0)
	if not snug: _say_size()
	# the city's sun, turned so that it falls on the street front whichever way the lot looks
	light.basis = Basis(Vector3.UP,facing-SUN_LEFT-atan2(sun.basis.z.x,sun.basis.z.z))*sun.basis
	light.light_color = sun.light_color
	light.light_energy = sun.light_energy
	light.shadow_enabled = sun.shadow_enabled
	light.light_angular_distance = sun.light_angular_distance
	light.shadow_opacity = sun.shadow_opacity
	light.shadow_blur = sun.shadow_blur
	light.shadow_bias = sun.shadow_bias
	light.shadow_normal_bias = sun.shadow_normal_bias
	# The studio stays fog-free, but the same sun must give the same
	# diffuse illumination even after the player changes the weather.
	var fill: Array = city_light.get_meta("fill",[city_light.ambient_light_color,city_light.ambient_light_energy])
	camera.environment.ambient_light_color = fill[0]
	camera.environment.ambient_light_energy = fill[1]
	camera.environment.ambient_light_sky_contribution = city_light.ambient_light_sky_contribution
	camera.environment.tonemap_exposure = city_light.get_meta("studio_exposure",city_light.tonemap_exposure)
	camera.environment.adjustment_saturation = city_light.adjustment_saturation
	var read := leases.visible and leases.all       # (the leases' colours are read against a legend, at any hour)
	camera.environment.glow_enabled = city_light.glow_enabled and not read
	var photo := _take_look(read)
	camera.set_cull_mask_value(14,photo and snug)      # (layers.gd CARD)
	if photo and snug:
		_photo_card()
	elif snug or read:
		light.basis = Basis(Vector3.UP,facing-SUN_LEFT)*Basis(Vector3.RIGHT,-FAIR.height)
		light.light_color = FAIR.sun
		light.light_energy = FAIR.energy
		light.light_angular_distance = 0.0
		light.shadow_opacity = 1.0
		light.shadow_blur = 1.0
		camera.environment.ambient_light_color = FAIR.fill
		camera.environment.ambient_light_energy = FAIR.fill_energy
		camera.environment.ambient_light_sky_contribution = FAIR.sky
		camera.environment.tonemap_exposure = 1.0
		camera.environment.adjustment_saturation = 1.0
	camera.far = aim.far
	camera.near = maxf(0.05,aim.distance*0.0005)
	camera.look_at_from_position(aim.at,aim.center)
	var street := _on_block(view) and hood!=null and hood.made
	light.directional_shadow_max_distance = aim.distance+(160.0 if street else bounds.size.length())
	model.visible = not view.get("bare",false)
	_block(street)
	highlight(view.get("tier",[]))
	if not model.visible: _stake()
	return true

# THE TOWN'S PHOTOGRAPHIC LOOK (photo_look.gd) in the desk's pictures: the same curve from light to picture, and for a building
# that stands alone the whole sky in its shade. Colours that are read against a legend keep the even picture they had.
var _curved := false
func _take_look(read: bool) -> bool:
	var photo := PhotoLook.has("camera") and not read
	if not photo and not _curved: return false
	_curved = photo
	var air := camera.environment
	air.tonemap_mode = city_light.tonemap_mode if not read else Environment.TONE_MAPPER_AGX
	air.adjustment_color_correction = null if read else PhotoLook.curve() if photo else city_light.adjustment_color_correction      # (not the warm one of a street the eye stands in)
	for k in ["glow_blend_mode","glow_intensity","glow_bloom","glow_hdr_threshold"]: air.set(k,city_light.get(k))
	return photo

# A card: the same fair afternoon as FAIR, in measured light.
func _photo_card() -> void:
	var high := rad_to_deg(FAIR.height)
	var day := PhotoLook.day(high,Vector3.UP,0.0)
	light.basis = Basis(Vector3.UP,facing-SUN_LEFT)*Basis(Vector3.RIGHT,-FAIR.height)
	light.light_color = day.color
	light.light_energy = day.energy
	light.light_angular_distance = 0.0
	light.shadow_opacity = 1.0
	light.shadow_blur = 1.0
	var sky := PhotoLook.shade(day)
	camera.environment.ambient_light_color = sky[0]
	camera.environment.ambient_light_energy = sky[1]
	camera.environment.ambient_light_sky_contribution = 0.0
	camera.environment.tonemap_exposure = PhotoLook.expose(high)*PhotoLook.ALONE/PhotoLook.CLIP
	camera.environment.adjustment_saturation = 1.0

# The longer side of a picture may measure as much as the page asks for (NativeSchemeViewer.tsx STANDING): one cut shorter
# than it asked for has another shape, and the page would squeeze the building into the shape it has room for.
const LARGEST := 1600
static func _side(v: float) -> int: return clampi(int(v),64,LARGEST)

# A scheme is seen on its block unless the page wants it on its own; a card never, nor what stands in the city already.
func _on_block(view: Dictionary) -> bool: return not snug and not asked.get("stands",false) and view.get("hood") is bool and view.hood

var aired := false
# The block or the plate, and the air between: what is farther off than the building pales into the sky.
func _block(on: bool) -> void:
	stage.visible = not on
	parcel.position.y = 0.17 if on else 0.0      # (its own lot, over the pavement)
	if hood!=null: hood.visible = on
	var air := camera.environment
	air.fog_enabled = on
	if not on: return
	var ring := World._ccw(model._footing(item,model.lot_ring[str(item.bbl)]))
	hood.clear_view(camera.position,ring)
	air.fog_mode = Environment.FOG_MODE_DEPTH
	air.fog_light_color = BACKDROP
	air.fog_light_energy = air.background_energy_multiplier
	air.fog_density = 1.0
	air.fog_sky_affect = 0.0
	air.fog_aerial_perspective = 0.0
	air.fog_sun_scatter = 0.0
	air.fog_height_density = 0.0
	air.fog_depth_curve = 1.2
	var far := 0.0
	for p in ring:
		for y in [0.0,bounds.end.y]: far = maxf(far,camera.position.distance_to(Vector3(p.x,y,-p.y)))
	air.fog_depth_begin = far+6.0
	air.fog_depth_end = far+hood.reach
	hood.let_sun(light.basis.z,ring)

# The block of the lot, begun the first time a large picture wants it and kept while the lot stays. False until it stands:
# the page has the building meanwhile, and asks again.
func _make_block(city: Node3D, view: Dictionary) -> bool:
	var bbl := str(item.bbl)
	var ring: PackedVector2Array = model.lot_ring[bbl]
	if hood!=null and (hood.bbl!=bbl or hood.site!=ring):
		hood.queue_free()
		hood = null
	if not _on_block(view): return true
	if hood==null:
		hood = Hood.new()
		add_child(hood)
		hood.setup(city,bbl,ring)
	return hood.made


# The studio is a second whole 3D view on the same card: the log says when it opens, changes size and closes (a line a
# second at most: a pane being dragged changes every frame).
var said := Vector2i.ZERO
var said_at := 0
func _say_size() -> void:
	var now := Time.get_ticks_msec()
	if size==said or (said!=Vector2i.ZERO and now-said_at<1000): return
	print("DESK VIEW %s %d x %d" % ["opened" if said==Vector2i.ZERO else "now", size.x, size.y])
	said = size
	said_at = now


func _exit_tree() -> void:
	if said!=Vector2i.ZERO: print("DESK VIEW closed")


const SUN_LEFT := 0.75   # radians to the left of the camera as it first stands

const ON_BLOCK := 1.65        # how much more than itself is seen round a building on its block (1.2 on its own)
func _aim(box: AABB, az: float, tilt: float, zoom: float, pan: float, width: float, height: float, room := 1.2) -> Dictionary:
	var el := clampf(tilt,0.03,1.55)
	var axis := Vector3(sin(az)*cos(el),sin(el),cos(az)*cos(el))
	var center := box.get_center()
	var basis_view := Basis.looking_at(-axis)
	var tan_y := tan(deg_to_rad(camera.fov)*0.5)
	var tan_x := tan_y*float(_side(width))/float(_side(height))
	var distance := 1.0
	for i in 8:
		var p := basis_view.inverse()*(box.get_endpoint(i)-center)
		distance = maxf(distance,p.z+room*maxf(absf(p.x)/tan_x,absf(p.y)/tan_y))
	distance /= clampf(zoom,0.55,3.5)
	# Frame the original bounds first so panning never changes the zoom.
	center.y += box.size.y * clampf(pan,-0.5,0.5)
	return {"at":center+axis*distance,"center":center,"distance":distance,"far":distance+bounds.size.length()*25.0+100.0}

# A CARD IS FILLED with what it is about: aimed at the middle of its corners as the camera sees them, as near as they allow.
# With `ground` the pavement lies low in the picture, for a street front.
var snug := false
func _outline(box: AABB, part: String) -> PackedVector3Array:
	var out := PackedVector3Array()
	if part=="street":
		# a stretch of the front, up to the corner that shows, and a strip of pavement before it
		var along := front.normalized()
		var room := clampf(front.length()*0.5,4.5,9.0)
		var from := door+front*0.5-along*room
		var before := Vector3(sin(facing),0.0,cos(facing))
		before = (before-along*before.dot(along)).normalized()
		for s in [-1.0,1.0]:
			for y in [0.0,clampf(bounds.size.y,4.0,8.0)]: out.append(from+along*room*s+Vector3(0.0,y,0.0))
			out.append(from+along*room*s+before*2.0)
		return out
	for p in model._footing(item,model.lot_ring[str(item.bbl)]):
		out.append(Vector3(p.x,box.position.y,-p.y))
		out.append(Vector3(p.x,box.end.y,-p.y))
	return out


func _fill(corners: PackedVector3Array, az: float, tilt: float, width: float, height: float, ground: bool) -> Dictionary:
	var el := clampf(tilt,0.03,1.55)
	var axis := Vector3(sin(az)*cos(el),sin(el),cos(az)*cos(el))
	var view := Basis.looking_at(-axis)
	var half := Vector2(width/height,1.0)*tan(deg_to_rad(camera.fov)*0.5)
	var center := Vector3.ZERO
	for p in corners: center += p/corners.size()
	var distance := 1.0
	for turn in 5:
		var lo := Vector2.INF
		var hi := -Vector2.INF
		distance = 1.0
		for p in corners:
			var q := (p-center)*view         # (right, up and towards the camera)
			distance = maxf(distance,q.z+1.08*maxf(absf(q.x)/half.x,absf(q.y)/half.y))
		for p in corners:
			var q := (p-center)*view
			var at := Vector2(q.x,q.y)/(half*(distance-q.z))
			lo = lo.min(at)
			hi = hi.max(at)
		var off := (lo+hi)*0.5
		if turn==4: off = Vector2(0.0,lo.y+0.8) if ground else Vector2.ZERO
		center += (view.x*off.x*half.x+view.y*off.y*half.y)*distance
	return {"at":center+axis*distance,"center":center,"distance":distance,"far":distance+bounds.size.length()*25.0+100.0}


# The building and the leases a request brings. False when there is nothing to draw.
var asked := {}           # the building the page asked for,
var fresh := false        # and whether this request had it built
func take(request: Dictionary, city: Node3D) -> bool:
	if request.has("skin"):
		leases.lay(request.skin)
		shown = []
	if request.has("item"): asked = request.item
	var strip: bool = leases.visible and leases.all
	fresh = request.has("item") or (strip!=stripped and asked.get("stands",false) and _at_work(city,str(asked.bbl)))
	stripped = strip
	if fresh and not rebuild(city,asked): item = {}
	return not item.is_empty()


# THE OUTLINE OF A BUILDING THAT STANDS (shell.gd _cut_out): the building alone, from where the city's camera is, on nothing.
# White where it is, as large as the window up to 1920 across. Null when it cannot be drawn.
func outline(bbl: String, city: Node3D, from: Camera3D, window: Vector2) -> Image:
	if not rebuild(city,{"bbl":bbl,"stands":true}): return null
	for part in [stage,parcel,selection,leases]: part.hide()
	light.hide()
	size = Vector2i(window*minf(1.0,1920.0/maxf(1.0,window.x)))
	transparent_bg = true
	camera.environment = null
	camera.fov = from.fov
	camera.keep_aspect = from.keep_aspect
	camera.near = from.near
	camera.far = from.far
	camera.global_transform = from.global_transform
	model.mason.settle(camera)
	await get_tree().process_frame
	if is_queued_for_deletion(): return null
	render_target_update_mode = SubViewport.UPDATE_ONCE
	await RenderingServer.frame_post_draw
	if is_queued_for_deletion(): return null
	var image := get_texture().get_image()
	if image==null or image.is_empty(): return null
	image.convert(Image.FORMAT_LA8)
	return image


const AIMS := ["az","el","zoom","pan","width","height","tier","part","hood","lot","bare"]     # all that aims the camera or changes what it sees
var shown: Array = []     # the picture the page has: [the view, what is lit under the pointer, what is picked]
func capture(request: Dictionary, city: Node3D, sun: DirectionalLight3D, reply: Callable) -> void:
	serial += 1
	var current := serial
	var response := {"t":"deskFrame","id":request.id}
	if not take(request,city):
		reply.call(response)
		return
	var view: Dictionary = request.view
	response.looks = [looks.x,looks.y]
	if not _make_block(city,view): response.more = true
	var aim := AIMS.map(func(k): return view.get(k))
	aim.append(hood!=null and hood.made)
	var still: bool = not shown.is_empty() and shown[0]==aim
	if not still and not frame(view,sun):
		reply.call(response)   # no picture this time; the page must not wait for one
		return
	# The pointer is on the building: what it lies on is lit in this very picture, and named to the page. Over the same
	# piece in the same view the page has the picture already.
	var hot := int(view.get("hot",0))
	if leases.visible and view.get("at") is Array:
		hot = leases.under(camera,Vector2(view.at[0],view.at[1]),Vector2(size))
		response.k = hot
	var now := [aim,hot,int(view.get("pick",0))]
	if still and shown==now:
		response.same = true
		reply.call(response)
		return
	leases.light(hot,now[2],Vector2(float(view.get("across",view.width)),float(view.get("down",view.height))))
	model.mason.settle(camera)     # (drawn for this distance before the picture is taken)
	# Only a new mesh needs to wait for deferred balcony batches. Orbit
	# and zoom can use the upcoming draw with the existing geometry.
	if fresh:
		await get_tree().process_frame
		if serial!=current or is_queued_for_deletion(): return
	if camera.environment.fog_enabled and not aired:      # (the first picture with air in it comes out with a black sky)
		aired = true
		render_target_update_mode = SubViewport.UPDATE_ONCE
		await RenderingServer.frame_post_draw
		if serial!=current or is_queued_for_deletion(): return
	render_target_update_mode = SubViewport.UPDATE_ONCE
	await RenderingServer.frame_post_draw
	if serial!=current or is_queued_for_deletion(): return
	var image := get_texture().get_image()
	if image and not image.is_empty():
		response.jpeg = Marshalls.raw_to_base64(image.save_jpg_to_buffer(0.94))
		shown = now
	reply.call(response)


# PICTURES FOR THE DESK'S CARDS (src/ui/kit/cardPictures.ts): the player's building on its own lot in each design it could
# have, small, one after another. A new hand takes the place of what is left of the last one.
var hand: Array = []
var dealing := false
func deal(cards: Array, city: Node3D, sun: DirectionalLight3D, reply: Callable) -> void:
	hand = cards
	if dealing: return
	dealing = true
	msaa_3d = Viewport.MSAA_4X
	while not hand.is_empty():
		var card: Dictionary = hand.pop_front()
		var response := {"t":"deskCard","id":card.id}
		var drawn := rebuild(city,card.item)
		if drawn: response["as"] = _stands()
		snug = true
		if drawn and frame(card.view,sun):
			model.mason.grain = float(size.x)/1920.0
			model.mason.settle(camera)
			await get_tree().process_frame     # (what the building hangs on itself later in the frame: balconies)
			if is_queued_for_deletion(): return
			render_target_update_mode = SubViewport.UPDATE_ONCE
			await RenderingServer.frame_post_draw
			if is_queued_for_deletion(): return
			var image := get_texture().get_image()
			if image and not image.is_empty():
				response.jpeg = Marshalls.raw_to_base64(image.save_jpg_to_buffer(0.9))
		reply.call(response)
		await get_tree().process_frame
		if is_queued_for_deletion(): return
	dealing = false

# A private render target for the studio. Share the live city's material library,
# never its mesh batches, construction jobs, camera, or parcel visibility.
extends SubViewport
const World = preload("res://world.gd")
const CELL_KEY = "desk"
var model := World.new()
var camera := Camera3D.new()
var light := DirectionalLight3D.new()
var stage := MeshInstance3D.new()
var parcel := MeshInstance3D.new()
var selection := MeshInstance3D.new()
var neighbours := Node3D.new()
var context_bbl := ""
var context_city: WeakRef
var ghost := StandardMaterial3D.new()
var city_environment: Environment
var studio_environment: Environment
var phase := ""
var private_walls: Dictionary = {}
var bounds := AABB()
var item := {}
var serial := 0

func setup(city: Node3D, environment: Environment) -> void:
	own_world_3d = true
	render_target_update_mode = SubViewport.UPDATE_DISABLED
	msaa_3d = Viewport.MSAA_2X
	context_city = weakref(city)
	add_child(neighbours)
	neighbours.hide()
	ghost.albedo_color = Color(0.58,0.64,0.70,0.046)
	ghost.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	ghost.roughness = 1.0
	add_child(model)
	model.P = {"buildings":[], "parcels":[]}
	for key in ["trim_mat","roof_mat","site_mat","crane_mat","wall_mat","wall_mats",
			"fam_id","style_info","roofs_mat","cornice_mat","band_mat","awning_mat",
			"lamp_mat","ceramic","pier_metal","prop_meshes","finish_quality","finish_winter"]:
		model.set(key,city.get(key))
	model.finish_meshes = city.finish_meshes.duplicate()
	if not city.bidx.is_empty(): model.bidx = city.bidx
	add_child(camera)
	camera.fov = 32
	camera.environment = environment.duplicate()
	camera.environment.background_mode = Environment.BG_COLOR
	camera.environment.background_color = Color("a5b5c3")
	camera.environment.ambient_light_source = Environment.AMBIENT_SOURCE_SKY
	camera.environment.reflected_light_source = Environment.REFLECTION_SOURCE_SKY
	camera.environment.fog_enabled = false
	camera.environment.volumetric_fog_enabled = false
	city_environment = camera.environment
	studio_environment = city_environment.duplicate()
	studio_environment.sky = Sky.new()
	studio_environment.sky.sky_material = ProceduralSkyMaterial.new()
	studio_environment.ambient_light_source = Environment.AMBIENT_SOURCE_COLOR
	studio_environment.ambient_light_sky_contribution = 0.0
	studio_environment.adjustment_enabled = false
	studio_environment.glow_enabled = false
	add_child(light)
	add_child(stage)
	add_child(parcel)
	add_child(selection)
	selection.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	var floor_mesh := PlaneMesh.new()
	# Subtle five-metre grid for scale. Fade the lines before they alias.
	var material := ShaderMaterial.new()
	material.shader = Shader.new()
	material.shader.code = """
shader_type spatial;
varying vec2 metres;
void vertex() { metres = VERTEX.xz; }
void fragment() {
	vec2 p = metres / 5.0;
	vec2 w = max(fwidth(p), vec2(0.0001));
	vec2 d = abs(fract(p + 0.5) - 0.5) / w;
	float line = (1.0 - smoothstep(0.0, 1.15, min(d.x,d.y))) * (1.0 - smoothstep(0.03,0.14,max(w.x,w.y)));
	ALBEDO = vec3(0.40,0.45,0.50)*(1.0-0.14*line);
	ROUGHNESS = 1.0;
}
"""
	floor_mesh.material = material
	stage.mesh = floor_mesh

func rebuild(city: Node3D, next: Dictionary) -> bool:
	var bbl := str(next.get("bbl",""))
	if not city.lot_ring.has(bbl) or float(next.get("h",0))<=0: return false
	item = next
	phase = ""
	private_walls.clear()
	context_bbl = ""
	model.lot_ring = {bbl:city.lot_ring[bbl]}
	model.cell_of_bbl = {bbl:CELL_KEY}
	model.dyn = {bbl:item}
	model.dyn_props.clear()
	model._dyn_props_queue()
	if model.chunks.has(CELL_KEY):
		model.chunks[CELL_KEY].hide()
	model._build_cell(CELL_KEY)
	var chunk: MeshInstance3D = model.chunks[CELL_KEY]
	if not chunk.mesh or chunk.mesh.get_surface_count()==0: return false
	bounds = chunk.get_aabb()
	for part in chunk.get_children():
		if part is MultiMeshInstance3D:
			# Include the actual crown in framing even before rendering has
			# computed the MultiMesh's aggregate bounds.
			var mm: MultiMesh = part.multimesh
			var box := mm.mesh.get_aabb()
			for i in mm.instance_count:
				bounds = bounds.merge(mm.get_instance_transform(i)*box)
	var center := bounds.get_center()
	stage.position = Vector3(center.x,-0.04,center.z)
	stage.mesh.size = Vector2.ONE * maxf(600.0,bounds.size.length()*60.0)
	var plate := World.MB.new()
	var paving := model._flat(Color(0.54,0.53,0.50),0.9)
	var ring: PackedVector2Array = city.lot_ring[bbl]
	var tris := Geometry2D.triangulate_polygon(ring)
	for i in range(0,tris.size(),3):
		var a := ring[tris[i]]
		var b := ring[tris[i+1]]
		var c := ring[tris[i+2]]
		plate.tri(paving,Vector3(a.x,0,-a.y),Vector3(b.x,0,-b.y),Vector3(c.x,0,-c.y),Vector3.UP)
	parcel.mesh = plate.commit()
	return true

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
	var spans := model._tiers_of(item)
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

# The city clock remains untouched. Studio studies use a separate reflection
# sky and per-surface overrides, including glass variants created by sections.
const STUDIES = {
	# elevation, azimuth, direct light, energy, ambient, fill, horizon, zenith, occupied rooms
	"morning": [23, 66, "ffe3b9", 2.1, "c1d7f0", 0.88, "ffe6cd", "709cc8", 0.13],
	"afternoon": [48, -49, "fff2dd", 2.25, "c7d9ea", 0.85, "e1edf4", "5c95ca", 0.09],
	"sunset": [9, -72, "ffb172", 2.5, "bac2dd", 0.71, "ffc6a0", "777da6", 0.67],
	"night": [37, 42, "a7c1ed", 0.47, "9db5dc", 0.56, "3a506c", "101d39", 1.0],
}

func lighting(key: String, sun: DirectionalLight3D) -> void:
	if not STUDIES.has(key): key = "city"
	light.shadow_enabled = sun.shadow_enabled
	if key == "city":
		light.basis = sun.basis
		light.light_color = sun.light_color
		light.light_energy = sun.light_energy
	if key == phase: return
	phase = key
	var chunk: MeshInstance3D = model.chunks[CELL_KEY]
	if key == "city":
		camera.environment = city_environment
		for i in private_walls: chunk.set_surface_override_material(i,null)
		return
	var study: Array = STUDIES[key]
	light.rotation_degrees = Vector3(-study[0],study[1],0)
	light.light_color = Color(study[2])
	light.light_energy = study[3]
	camera.environment = studio_environment
	var sky: ProceduralSkyMaterial = studio_environment.sky.sky_material
	sky.sky_horizon_color = Color(study[6])
	sky.sky_top_color = Color(study[7])
	sky.ground_horizon_color = sky.sky_horizon_color
	sky.ground_bottom_color = Color(study[4]).darkened(0.58)
	sky.sun_angle_max = 0.0
	studio_environment.background_color = Color(study[4]).darkened(0.73 if key=="night" else 0.11)
	studio_environment.ambient_light_color = Color(study[4])
	studio_environment.ambient_light_energy = study[5]
	for i in chunk.mesh.get_surface_count():
		var src := chunk.mesh.surface_get_material(i) as ShaderMaterial
		if not src or src.shader != model.wall_mat.shader: continue
		if not private_walls.has(i): private_walls[i] = src.duplicate()
		var mat: ShaderMaterial = private_walls[i]
		mat.set_shader_parameter("district_sun",light.basis.z)
		mat.set_shader_parameter("district_horizon",sky.sky_horizon_color)
		mat.set_shader_parameter("district_clear",0.0 if key=="night" else 1.0)
		mat.set_shader_parameter("room_gain",study[8])
		chunk.set_surface_override_material(i,mat)

# Read the city's 30 m party-wall index only on demand. A replacement or
# demolition suppresses all the original volumes on its lot.
func build_context(city: Node3D) -> void:
	context_bbl = item.bbl
	for child in neighbours.get_children():
		neighbours.remove_child(child)
		child.queue_free()
	var center := bounds.get_center()
	var origin := Vector2(center.x,-center.z)
	var radius := clampf(maxf(bounds.size.x,bounds.size.z)*1.8,55,140)
	var volumes := {}
	var seen := {}
	for x in range(floori((origin.x-radius)/30),floori((origin.x+radius)/30)+1):
		for y in range(floori((origin.y-radius)/30),floori((origin.y+radius)/30)+1):
			for entry in city.bidx.get(Vector2i(x,y),[]):
				var id: String = entry[3]
				if id == context_bbl or city.dyn.has(id) or seen.has(entry[5]): continue
				seen[entry[5]] = true
				if origin.distance_to(entry[4].get_center()) > radius: continue
				if not volumes.has(id): volumes[id] = []
				volumes[id].append(entry)
	for id in city.dyn:
		if id == context_bbl or not city.lot_ring.has(id): continue
		var it: Dictionary = city.dyn[id]
		if it.get("cons",false) or float(it.get("h",0)) <= 0: continue
		var lot: PackedVector2Array = city.lot_ring[id]
		if lot.size()<3 or origin.distance_to(World._centroid(lot)) > radius: continue
		var spans := model._tiers_of(it)
		if spans.is_empty():
			if it.get("fp") is Array and it.fp.size()>=3: lot = World._ring2(it.fp)
			spans.append([lot,0.0,it.h])
		volumes[id] = spans
	var clay := model._flat(Color("808e9b"),0.95)
	for id in volumes:
		var mb := World.MB.new()
		for span in volumes[id]:
			model._prism(mb,clay,World._ccw(span[0]),span[1],span[2])
		var block := MeshInstance3D.new()
		block.mesh = mb.commit()
		neighbours.add_child(block)

func show_context(enabled: bool, axis: Vector3) -> void:
	neighbours.visible = enabled
	if not enabled: return
	if context_bbl != item.bbl: build_context(context_city.get_ref())
	# Ghost only foreground neighbours crossing the view of the proposal.
	var side := Vector3(axis.z,0,-axis.x).normalized()
	var width := bounds.size.dot(side.abs()) * 0.5
	for block in neighbours.get_children():
		var box: AABB = block.get_aabb()
		var delta := box.get_center()-bounds.get_center()
		var front := Vector3(delta.x,0,delta.z).dot(axis) > 0
		var overlap := absf(delta.dot(side)) < width + box.size.dot(side.abs())*0.5
		block.material_override = ghost if front and overlap else null
		block.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF if front and overlap else GeometryInstance3D.SHADOW_CASTING_SETTING_ON

func frame(view: Dictionary, sun: DirectionalLight3D) -> void:
	size = Vector2i(clampi(int(view.width),64,960),clampi(int(view.height),64,960))
	lighting(view.get("light","city"),sun)
	var az := float(view.az)
	var el := clampf(float(view.el),0.03,1.55)
	var axis := Vector3(sin(az)*cos(el),sin(el),cos(az)*cos(el))
	var center := bounds.get_center()
	var basis_view := Basis.looking_at(-axis)
	var tan_y := tan(deg_to_rad(camera.fov)*0.5)
	var tan_x := tan_y*float(size.x)/float(size.y)
	var distance := 1.0
	for i in 8:
		var p := basis_view.inverse()*(bounds.get_endpoint(i)-center)
		distance = maxf(distance,p.z+1.2*maxf(absf(p.x)/tan_x,absf(p.y)/tan_y))
	distance /= clampf(float(view.zoom),0.55,3.5)
	camera.far = distance + bounds.size.length()*25.0+100.0
	camera.near = maxf(0.05,distance*0.0005)
	camera.look_at_from_position(center+axis*distance,center)
	light.directional_shadow_max_distance = distance+bounds.size.length()
	show_context(view.get("context",false),axis)
	highlight(view.get("tier",[]))

func capture(request: Dictionary, city: Node3D, sun: DirectionalLight3D, reply: Callable) -> void:
	serial += 1
	var current := serial
	var response := {"t":"deskFrame","id":request.id}
	if request.has("item") and not rebuild(city,request.item):
		item = {}
	if item.is_empty():
		reply.call(response)
		return
	frame(request.view,sun)
	# Coalesce captures and allow deferred balcony batches to finish first.
	await get_tree().process_frame
	if serial!=current or is_queued_for_deletion(): return
	render_target_update_mode = SubViewport.UPDATE_ONCE
	await RenderingServer.frame_post_draw
	if serial!=current or is_queued_for_deletion(): return
	var image := get_texture().get_image()
	if image and not image.is_empty():
		response.jpeg = Marshalls.raw_to_base64(image.save_jpg_to_buffer(0.94))
	reply.call(response)

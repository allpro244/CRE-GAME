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
var bounds := AABB()
var item := {}
var serial := 0
var city_light: Environment

func setup(city: Node3D, environment: Environment) -> void:
	own_world_3d = true
	render_target_update_mode = SubViewport.UPDATE_DISABLED
	msaa_3d = Viewport.MSAA_2X
	add_child(model)
	model.P = {"buildings":[], "parcels":[]}
	for key in ["trim_mat","roof_mat","site_mat","crane_mat","wall_mat","wall_mats",
			"fam_id","style_info","roofs_mat","cornice_mat","band_mat","awning_mat",
			"lamp_mat","ceramic","pier_metal","prop_meshes","finish_quality","finish_winter"]:
		model.set(key,city.get(key))
	model.finish_meshes = city.finish_meshes.duplicate()
	if not city.bidx.is_empty(): model.bidx = city.bidx
	model.mason.begin(model,city.mason)
	add_child(camera)
	camera.fov = 32
	camera.cull_mask = preload("res://layers.gd").CAMERA
	city_light = environment
	camera.environment = environment.duplicate()
	camera.environment.background_mode = Environment.BG_COLOR
	camera.environment.background_color = Color("a5b5c3")
	camera.environment.ambient_light_source = Environment.AMBIENT_SOURCE_SKY
	camera.environment.reflected_light_source = Environment.REFLECTION_SOURCE_SKY
	camera.environment.fog_enabled = false
	camera.environment.volumetric_fog_enabled = false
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
	var tall := _number(next.get("h",0))
	if not city.lot_ring.has(bbl) or not is_finite(tall) or tall<=0: return false
	item = next
	model.lot_ring = {bbl:World._ring2(next.site) if next.has("site") else city.lot_ring[bbl]}
	model.cell_of_bbl = {bbl:CELL_KEY}
	model.dyn = {bbl:item}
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
	for part in chunk.get_children():
		if part is MultiMeshInstance3D:
			# Include the actual crown in framing even before rendering has
			# computed the MultiMesh's aggregate bounds.
			var mm: MultiMesh = part.multimesh
			if part.has_meta("boxes"):   # set in one go (world.gd _boxes), so its bounds are known
				bounds = bounds.merge(mm.get_aabb())
				continue
			var box := mm.mesh.get_aabb()
			for i in mm.instance_count:
				bounds = bounds.merge(mm.get_instance_transform(i)*box)
	var center := bounds.get_center()
	stage.position = Vector3(center.x,-0.04,center.z)
	stage.mesh.size = Vector2.ONE * maxf(600.0,bounds.size.length()*60.0)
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

# A missing or broken number from the page (NaN arrives as null) reads as NAN.
static func _number(v: Variant) -> float:
	return float(v) if v is float or v is int else NAN


# Aims the camera. False, with nothing changed and one line in the log, when any part of the aim is not a finite number:
# such a camera would keep Godot's bounced light in a loop with no end (gi.glsl; city.gd _refuse_camera).
var refused := 0
func frame(view: Dictionary, sun: DirectionalLight3D) -> bool:
	var asked := [_number(view.get("az")),_number(view.get("el")),_number(view.get("zoom")),_number(view.get("pan",0.0)),
		_number(view.get("width")),_number(view.get("height"))]
	var sound := bounds.is_finite() and is_finite(bounds.size.length()) and is_finite(camera.fov) and camera.fov>0.0
	for v in asked: sound = sound and is_finite(v)
	var aim := _aim(asked[0],asked[1],asked[2],asked[3],asked[4],asked[5]) if sound else {}
	if not sound or not aim.at.is_finite() or not aim.center.is_finite() or not is_finite(aim.distance) or not is_finite(aim.far):
		refused += 1
		if refused==1:
			printerr("CAMERA refused in the building preview: az, el, zoom, pan, width, height %s, building %s, lens %s; picture skipped" % [asked,bounds,camera.fov])
		return false
	size = Vector2i(clampi(int(view.width),64,960),clampi(int(view.height),64,960))
	_say_size()
	light.basis = sun.basis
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
	camera.environment.ambient_light_color = city_light.ambient_light_color
	camera.environment.ambient_light_energy = city_light.ambient_light_energy
	camera.environment.ambient_light_sky_contribution = city_light.ambient_light_sky_contribution
	camera.far = aim.far
	camera.near = maxf(0.05,aim.distance*0.0005)
	camera.look_at_from_position(aim.at,aim.center)
	light.directional_shadow_max_distance = aim.distance+bounds.size.length()
	highlight(view.get("tier",[]))
	return true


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


func _aim(az: float, tilt: float, zoom: float, pan: float, width: float, height: float) -> Dictionary:
	var el := clampf(tilt,0.03,1.55)
	var axis := Vector3(sin(az)*cos(el),sin(el),cos(az)*cos(el))
	var center := bounds.get_center()
	var basis_view := Basis.looking_at(-axis)
	var tan_y := tan(deg_to_rad(camera.fov)*0.5)
	var tan_x := tan_y*float(clampi(int(width),64,960))/float(clampi(int(height),64,960))
	var distance := 1.0
	for i in 8:
		var p := basis_view.inverse()*(bounds.get_endpoint(i)-center)
		distance = maxf(distance,p.z+1.2*maxf(absf(p.x)/tan_x,absf(p.y)/tan_y))
	distance /= clampf(zoom,0.55,3.5)
	# Frame the original bounds first so panning never changes the zoom.
	center.y += bounds.size.y * clampf(pan,-0.5,0.5)
	return {"at":center+axis*distance,"center":center,"distance":distance,"far":distance+bounds.size.length()*25.0+100.0}

func capture(request: Dictionary, city: Node3D, sun: DirectionalLight3D, reply: Callable) -> void:
	serial += 1
	var current := serial
	var response := {"t":"deskFrame","id":request.id}
	if request.has("item") and not rebuild(city,request.item):
		item = {}
	if item.is_empty():
		reply.call(response)
		return
	if not frame(request.view,sun):
		reply.call(response)   # no picture this time; the page must not wait for one
		return
	model.mason.settle(camera)     # (drawn for this distance before the picture is taken)
	# Only a new mesh needs to wait for deferred balcony batches. Orbit
	# and zoom can use the upcoming draw with the existing geometry.
	if request.has("item"):
		await get_tree().process_frame
		if serial!=current or is_queued_for_deletion(): return
	render_target_update_mode = SubViewport.UPDATE_ONCE
	await RenderingServer.frame_post_draw
	if serial!=current or is_queued_for_deletion(): return
	var image := get_texture().get_image()
	if image and not image.is_empty():
		response.jpeg = Marshalls.raw_to_base64(image.save_jpg_to_buffer(0.94))
	reply.call(response)

# THE HARBOUR'S WAVES. A breeze of 7 m/s over 5 km of harbour raises waves of some 6 m from crest to crest and 25 cm high
# (JONSWAP, Hasselmann et al. 1973), short and steep, and on them ripples down to a hand's breadth, every one at its own
# speed; and among them run, from all sides, the long low waves that ships leave. The card works them out on two square pieces
# of water that repeat without a seam, one of waves and one of ripples: red and green how steep the water is down the wind and
# across it, blue and alpha the squares of both.
#
# The smaller sizes of each picture hold the means of the larger. So where a pixel is wider than a wave, what is left of the
# wave is how much its slopes scatter (the mean of the squares less the square of the mean), and that is exactly what the sea
# there needs to know: how widely it smears the sky and the sun (sea.gdshader). Nothing glitters that a pixel cannot hold, and
# nothing of its light is lost.
extends RefCounted

const SIZE := 512
const LEVELS := 10
const TILE := [256.0, 24.0]       # metres a side: waves, ripples
const LONGEST := [14.0, 1.25]     # and what they hold, metres from crest to crest
const SHORTEST := [1.25, 0.11]
const MANY := [110, 100]          # how many wave trains each is the sum of
const PEAK := 6.2                 # the commonest wave for that wind and that much open water
# The mean square slope each holds. All of the sea's at 7 m/s is 0.039 (Cox and Munk 1954: 0.003 + 0.00512 x the wind), half of
# it in waves longer than 30 cm (their sea under a film of oil, 0.008 + 0.00156 x the wind). sea.gdshader adds the rest.
const SLOPES := [0.0130, 0.0150]
const SHIPS := 14                 # trains of ships' waves, 12 to 26 m long,
const SHIPS_SLOPE := 0.0022       # and how steep they are
const AGAIN := 600.0              # seconds: then it starts over, with no break

var pictures: Array = []          # what the water's material reads: waves, ripples
var ready := false
var every := 0.0                  # seconds between two states of them

var _materials: Array = []
var _worn := false
var _boats: Node3D
var _shown := false
var _time := 0.0
var _drawn := -1.0
var _rids: Array[RID] = []
var _pipe := RID()
var _half_pipe := RID()
var _sets: Array = []             # by tile: [drawing it, then halving it level by level]
var _many: Array = []             # and of how many wave trains it is


# The water's materials in the photographic look (sea.gdshader) or as they are without it (water.gdshader), and the boats that
# belong to it, as children of `sky`. `rate` how many times a second the card works the waves out: 0 never, then the shader
# makes do with a few of its own (the lower looks).
func wear(materials: Array, on: bool, rate: float, sky: Node) -> void:
	on = on and not materials.is_empty()
	if on != _worn or (on and _materials != materials):
		_worn = on
		_materials = materials.duplicate()
		_shown = false
		var shader: Shader = load("res://sea.gdshader" if on else "res://water.gdshader")
		for m in materials: m.shader = shader
		if is_instance_valid(_boats): _boats.queue_free()
		_boats = _launch(sky) if on else null
	every = 1.0 / rate if rate > 0.0 else 0.0
	if on and rate > 0.0 and possible(): begin()
	elif not pictures.is_empty():
		end()
		_show()


func _launch(sky: Node) -> Node3D:
	var town = sky.get_parent().get("C") if sky.get_parent() else null
	if typeof(town) != TYPE_DICTIONARY or not town.has("ground"): return null
	var land := []
	for p in town["ground"].get("land", []):
		var ring := PackedVector2Array()
		for i in range(0, p["r"][0].size() - 1, 2): ring.append(Vector2(p["r"][0][i], p["r"][0][i + 1]))
		if not ring.is_empty(): land.append(ring)
	for m in _materials:
		if land.is_empty() or float(m.get_shader_parameter("shallow")) > 0.5: continue
		var boats: Node3D = load("res://boats.gd").new()
		sky.add_child(boats)
		boats.begin(land, m, sky.get("far_shore"))
		return boats
	return null


func _show() -> void:
	_shown = ready
	for m in _materials:
		m.set_shader_parameter("worked_out", ready)
		if ready:
			m.set_shader_parameter("waves", pictures[0])
			m.set_shader_parameter("ripples", pictures[1])


static func possible() -> bool:
	return RenderingServer.get_rendering_device() != null and RenderingServer.get_current_rendering_method() == "forward_plus"


func begin() -> void:
	if not pictures.is_empty(): return
	for i in TILE.size(): pictures.append(Texture2DRD.new())
	RenderingServer.call_on_render_thread(_make)


func end() -> void:
	for p in pictures: p.texture_rd_rid = RID()
	if not _rids.is_empty(): RenderingServer.call_on_render_thread(_free.bind(_rids.duplicate()))
	_rids.clear(); pictures.clear(); _sets.clear(); _many.clear()
	ready = false


func _notification(what: int) -> void:
	if what == NOTIFICATION_PREDELETE and not _rids.is_empty():
		for p in pictures: p.texture_rd_rid = RID()
		RenderingServer.call_on_render_thread(_free.bind(_rids.duplicate()))


static func _free(rids: Array) -> void:
	var rd := RenderingServer.get_rendering_device()
	for i in range(rids.size() - 1, -1, -1):
		if rids[i].is_valid(): rd.free_rid(rids[i])


# one frame further
func step(delta: float) -> void:
	if pictures.is_empty(): return
	_time = fmod(_time + (delta if delta < 0.1 else 0.016), AGAIN)      # (a stall is no time for the waves: they would jump)
	if ready and not _shown: _show()
	if not ready or (_drawn >= 0.0 and absf(_time - _drawn) < every): return
	_drawn = _time
	RenderingServer.call_on_render_thread(_draw.bind(_time))


# One tile's wave trains: x and y how often each fits the tile down the wind and across, z turns a second, w how steep. Every
# octave of waves shorter than the commonest has the same share of the slopes; longer ones soon die out. Long ones run with the
# wind, short ones every which way.
static func trains(i: int) -> PackedFloat32Array:
	var r := RandomNumberGenerator.new()
	r.seed = 71 + i
	var list := []
	for n in MANY[i]:
		var length: float = LONGEST[i] * pow(SHORTEST[i] / LONGEST[i], (n + r.randf()) / MANY[i])
		var beat := sqrt(PEAK / length)      # how often it comes, against the commonest
		var share := exp(-1.25 / pow(beat, 4.0)) * pow(3.3, exp(-0.5 * pow((beat - 1.0) / (0.07 if beat < 1.0 else 0.09), 2.0)))
		list.append([length, r.randfn(0.0, lerpf(0.45, 1.1, clampf(log(beat * beat) / 2.3, 0.0, 1.0))), share, SLOPES[i]])
	if i == 0:
		for n in SHIPS: list.append([12.0 * pow(26.0 / 12.0, (n + r.randf()) / SHIPS), r.randf() * TAU, 1.0, SHIPS_SLOPE])
	var sums := {}
	for t in list: sums[t[3]] = sums.get(t[3], 0.0) + t[2]
	var out := PackedFloat32Array()
	for t in list:
		var fit: Vector2 = (Vector2.from_angle(t[1]) * TILE[i] / t[0]).round()
		var k: float = TAU * fit.length() / TILE[i]
		var speed := sqrt(9.81 * k + 7.4e-5 * k * k * k) / TAU      # turns a second: deep water, and its skin for the smallest
		out.append_array([fit.x, fit.y, roundf(speed * AGAIN) / AGAIN, sqrt(2.0 * t[3] * t[2] / sums[t[3]])])
	return out


func _keep(r: RID) -> RID:
	_rids.append(r)
	return r


func _shader(rd: RenderingDevice, code: String) -> RID:
	var src := RDShaderSource.new()
	src.language = RenderingDevice.SHADER_LANGUAGE_GLSL
	src.source_compute = code.strip_edges()
	var spirv := rd.shader_compile_spirv_from_source(src)
	if spirv.compile_error_compute != "":
		push_error("the waves: %s" % spirv.compile_error_compute)
		return RID()
	return _keep(rd.shader_create_from_spirv(spirv))


func _make() -> void:
	if pictures.is_empty(): return      # (switched off again before it began)
	var rd := RenderingServer.get_rendering_device()
	var drawing := _shader(rd, WAVES_GLSL)
	var halving := _shader(rd, HALF_GLSL)
	if not drawing.is_valid() or not halving.is_valid(): return
	_pipe = _keep(rd.compute_pipeline_create(drawing))
	_half_pipe = _keep(rd.compute_pipeline_create(halving))
	var plain := _keep(rd.sampler_create(RDSamplerState.new()))
	for i in TILE.size():
		var f := RDTextureFormat.new()
		f.format = RenderingDevice.DATA_FORMAT_R16G16B16A16_SFLOAT
		f.width = SIZE
		f.height = SIZE
		f.mipmaps = LEVELS
		f.usage_bits = RenderingDevice.TEXTURE_USAGE_SAMPLING_BIT | RenderingDevice.TEXTURE_USAGE_STORAGE_BIT
		var whole := _keep(rd.texture_create(f, RDTextureView.new()))
		var levels := []
		for l in LEVELS: levels.append(_keep(rd.texture_create_shared_from_slice(RDTextureView.new(), whole, 0, l, 1, RenderingDevice.TEXTURE_SLICE_2D)))
		var data := trains(i).to_byte_array()
		_many.append(data.size() / 16)
		var waves := _keep(rd.storage_buffer_create(data.size(), data))
		var u := RDUniform.new()
		u.uniform_type = RenderingDevice.UNIFORM_TYPE_STORAGE_BUFFER
		u.binding = 0
		u.add_id(waves)
		var sets := [_keep(rd.uniform_set_create([u, _image(1, levels[0])], drawing, 0))]
		for l in range(1, LEVELS):
			var s := RDUniform.new()
			s.uniform_type = RenderingDevice.UNIFORM_TYPE_SAMPLER_WITH_TEXTURE
			s.binding = 0
			s.add_id(plain)
			s.add_id(levels[l - 1])
			sets.append(_keep(rd.uniform_set_create([s, _image(1, levels[l])], halving, 0)))
		_sets.append(sets)
		pictures[i].texture_rd_rid = whole
	_draw(_time)
	ready = true


func _image(at: int, tex: RID) -> RDUniform:
	var u := RDUniform.new()
	u.uniform_type = RenderingDevice.UNIFORM_TYPE_IMAGE
	u.binding = at
	u.add_id(tex)
	return u


func _draw(time: float) -> void:
	var rd := RenderingServer.get_rendering_device()
	for i in _sets.size():
		for l in LEVELS:
			var list := rd.compute_list_begin()
			rd.compute_list_bind_compute_pipeline(list, _pipe if l == 0 else _half_pipe)
			rd.compute_list_bind_uniform_set(list, _sets[i][l], 0)
			if l == 0:
				var push := PackedFloat32Array([time, SIZE, _many[i], 0.0]).to_byte_array()
				rd.compute_list_set_push_constant(list, push, push.size())
			var groups := maxi(1, (SIZE >> l) / 8)
			rd.compute_list_dispatch(list, groups, groups, 1)
			rd.compute_list_end()


const WAVES_GLSL := """
#version 450
layout(local_size_x = 8, local_size_y = 8, local_size_z = 1) in;
layout(set = 0, binding = 0, std430) restrict readonly buffer Trains { vec4 train[]; };
layout(rgba16f, set = 0, binding = 1) uniform restrict writeonly image2D tile;
layout(push_constant, std430) uniform P { float time; float size; float many; float none; } p;
void main() {
	vec2 at = (vec2(gl_GlobalInvocationID.xy) + 0.5) / p.size;
	vec2 slope = vec2(0.0);
	for (int i = 0; i < int(p.many); i++) {
		vec4 t = train[i];
		float turn = dot(t.xy, at) - fract(t.z * p.time) + 0.6180340 * float(i);
		slope += normalize(t.xy) * (t.w * cos(6.2831853 * fract(turn)));
	}
	imageStore(tile, ivec2(gl_GlobalInvocationID.xy), vec4(slope, slope * slope));
}
"""

# each texel the mean of four
const HALF_GLSL := """
#version 450
layout(local_size_x = 8, local_size_y = 8, local_size_z = 1) in;
layout(set = 0, binding = 0) uniform sampler2D from;
layout(rgba16f, set = 0, binding = 1) uniform restrict writeonly image2D to;
void main() {
	ivec2 at = ivec2(gl_GlobalInvocationID.xy);
	if (any(greaterThanEqual(at, imageSize(to)))) return;
	ivec2 a = at * 2;
	imageStore(to, at, 0.25 * (texelFetch(from, a, 0) + texelFetch(from, a + ivec2(1, 0), 0) + texelFetch(from, a + ivec2(0, 1), 0) + texelFetch(from, a + ivec2(1, 1), 0)));
}
"""

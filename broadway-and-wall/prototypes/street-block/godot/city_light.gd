# THE LIGHT IN THE STREETS. In a photograph of a city half of what one sees is in shade, and no two pieces of shade are alike:
# a wall is lit by as much sky as its street leaves open and by the sunlit wall across from it. So the air over the town is
# cut into cells four to eight metres wide, and the card works out for each how much light comes from which side (LIGHT_GLSL),
# from the same field of roof heights and wall colours the windows already reflect (world.gd ReflectionField). Every surface
# reads its own shade from it (city_light.gdshaderinc) in place of one flat fill.
#
# It is worked out some cells a frame until the whole town is done, once for the sky and the sun's first bounce and once more
# for each further bounce, and then costs nothing until a building or the sun changes. The game's month never waits for it: it
# runs on the card alone.
extends RefCounted

const LEVELS := 16
const SLAB := 32               # cells a side worked out at once
const ROUNDS := 3              # rounds for a town that begins (within 4% of the light it ends at); two after a change of it, one for a new sun
const ROOFS := 0.3             # what a roof gives back, where the field only has the walls' colour
const COLUMNS := 131000        # the most columns of cells, 50 MB (the Great City: 8 m apart; 5 m took 129 MB and looked the same)
const PITCH := 4.0             # and no nearer than this (a small town)

var ready := false
var resting := false
var rd: RenderingDevice
var cells := Vector3i.ZERO
var top := 100.0
var box := Rect2()
var per_frame := 6             # slabs a frame: a town's 130 in some 20 frames
var worked := 0                # slabs worked out since the town began
var due := 0                   # and those still to do

var _field                     # world.gd ReflectionField
var _turn := 0                 # which grid of this session it is
var _strength := 0.0
var _uploads := -1
var _next := 0
var _light := {}               # what the light is now
var _light_drawn := {}
var _heights := RID()
var _rids: Array[RID] = []     # everything made here, freed with it
var _vol: Array[RID] = []
var _slab: Array[RID] = []
var _sun_tex: Array[RID] = []
var _sun_top := 0
var _shown: Array = []         # Texture3DRD, what the shaders read
var _light_shader := RID()
var _light_pipe := RID()
var _sun_shader := RID()
var _sun_pipe := RID()
var _set := [RID(), RID()]     # by which of the two sun textures holds the shade's height
var _sun_sets := {}
var _sampler := RID()


static var broken := false     # this card's driver would not take it: the town's light stands as it was before
static func possible() -> bool:
	return not broken and RenderingServer.get_rendering_device() != null and RenderingServer.get_current_rendering_method() == "forward_plus"


# a town begins (its field of heights is painted)
func begin(field) -> void:
	end()
	_field = field
	if field == null or field.texture == null or field.ground_texture == null or not possible(): return
	box = field.bounds
	var pitch := maxf(PITCH, sqrt(box.size.x * box.size.y / COLUMNS))
	cells = Vector3i(ceili(box.size.x / pitch), ceili(box.size.y / pitch), LEVELS)
	top = 40.0
	_raise()
	RenderingServer.call_on_render_thread(_make.bind(_turn))


# as high as the town's tallest roof and a little more; true when it had to grow
func _raise() -> bool:
	var was := top
	for t in _field.tile_tops.values(): top = maxf(top, float(t) + 12.0)
	return top > was


# nothing of it is kept: it was 130 MB on the card in the Great City
func end() -> void:
	if _field == null: return
	_turn += 1
	_show(0.0)
	for of in ["city_light_r", "city_light_g", "city_light_b"]: RenderingServer.global_shader_parameter_set(of, null)
	if rd != null and not _rids.is_empty():
		for t in _shown: t.texture_rd_rid = RID()
		RenderingServer.call_on_render_thread(_free.bind(rd, _rids.duplicate()))
	_rids.clear(); _vol.clear(); _slab.clear(); _sun_tex.clear(); _shown.clear(); _sun_sets.clear()
	_set = [RID(), RID()]
	_field = null
	ready = false
	resting = false
	worked = 0
	due = 0
	_next = 0
	_uploads = -1
	_light_drawn = {}


static func _free(dev: RenderingDevice, rids: Array) -> void:
	for i in range(rids.size() - 1, -1, -1):
		if rids[i].is_valid(): dev.free_rid(rids[i])


func _keep(r: RID) -> RID:
	_rids.append(r)
	return r


# Compiled here and not when the game is packed: the packing machine has no graphics driver to do it with. Once a session.
static var _compiled := {}
func _shader(what: String, code: String) -> RID:
	if not _compiled.has(what):
		var src := RDShaderSource.new()
		src.language = RenderingDevice.SHADER_LANGUAGE_GLSL
		src.source_compute = code.strip_edges()
		_compiled[what] = rd.shader_compile_spirv_from_source(src)
	var spirv: RDShaderSPIRV = _compiled[what]
	if spirv.compile_error_compute != "":
		push_error("%s: %s" % [what, spirv.compile_error_compute])
		return RID()
	return _keep(rd.shader_create_from_spirv(spirv))


func _texture(size: Vector3i, format: int, usage: int) -> RID:
	var f := RDTextureFormat.new()
	f.format = format
	f.width = size.x
	f.height = size.y
	f.depth = size.z
	f.texture_type = RenderingDevice.TEXTURE_TYPE_3D if size.z > 1 else RenderingDevice.TEXTURE_TYPE_2D
	f.usage_bits = usage
	return _keep(rd.texture_create(f, RDTextureView.new()))


func _make(turn: int) -> void:
	if turn != _turn: return      # (another town has begun, or the grid is off again)
	broken = true                 # (until all of it is made)
	rd = RenderingServer.get_rendering_device()
	var F := RenderingDevice
	var ss := RDSamplerState.new()
	ss.min_filter = F.SAMPLER_FILTER_LINEAR
	ss.mag_filter = F.SAMPLER_FILTER_LINEAR
	_sampler = _keep(rd.sampler_create(ss))
	var half := F.DATA_FORMAT_R16G16B16A16_SFLOAT
	for i in 3:
		_vol.append(_texture(cells, half, F.TEXTURE_USAGE_SAMPLING_BIT | F.TEXTURE_USAGE_CAN_COPY_TO_BIT))
		rd.texture_clear(_vol[i], Color(0, 0, 0, 0), 0, 1, 0, 1)
	for i in 3:
		_slab.append(_texture(Vector3i(SLAB, SLAB, LEVELS), half, F.TEXTURE_USAGE_STORAGE_BIT | F.TEXTURE_USAGE_CAN_COPY_FROM_BIT))
	var wide: Vector2i = _field.image.get_size()
	for i in 2:
		_sun_tex.append(_texture(Vector3i(wide.x, wide.y, 1), F.DATA_FORMAT_R32_SFLOAT, F.TEXTURE_USAGE_SAMPLING_BIT | F.TEXTURE_USAGE_STORAGE_BIT))
	_light_shader = _shader("street light", LIGHT_GLSL % (load("res://city_air.gdshaderinc") as ShaderInclude).code)
	_sun_shader = _shader("height of the shade", SUN_GLSL)
	if not _light_shader.is_valid() or not _sun_shader.is_valid(): return
	_light_pipe = _keep(rd.compute_pipeline_create(_light_shader))
	_sun_pipe = _keep(rd.compute_pipeline_create(_sun_shader))
	if not _light_pipe.is_valid() or not _sun_pipe.is_valid(): return
	_heights = RenderingServer.texture_get_rd_texture(_field.texture.get_rid())
	var paving := RenderingServer.texture_get_rd_texture(_field.ground_texture.get_rid())
	for s in 2:
		var u := [_seen(0, _heights), _seen(1, paving), _seen(2, _sun_tex[s]), _seen(3, _vol[0]), _seen(4, _vol[1]), _seen(5, _vol[2])]
		for i in 3: u.append(_drawn(6 + i, _slab[i]))
		_set[s] = _keep(rd.uniform_set_create(u, _light_shader, 0))
	for from in [_heights, _sun_tex[0], _sun_tex[1]]:
		for to in 2:
			if from == _sun_tex[to]: continue
			_sun_sets[[from, to]] = _keep(rd.uniform_set_create([_seen(0, from), _drawn(1, _sun_tex[to])], _sun_shader, 0))
	for i in 3:
		var t := Texture3DRD.new()
		t.texture_rd_rid = _vol[i]
		_shown.append(t)
		RenderingServer.global_shader_parameter_set(["city_light_r", "city_light_g", "city_light_b"][i], t)
	RenderingServer.global_shader_parameter_set("city_light_box", Vector4(box.position.x, box.position.y, box.size.x, box.size.y))
	broken = false
	ready = true


func _seen(at: int, tex: RID) -> RDUniform:
	var u := RDUniform.new()
	u.uniform_type = RenderingDevice.UNIFORM_TYPE_SAMPLER_WITH_TEXTURE
	u.binding = at
	u.add_id(_sampler)
	u.add_id(tex)
	return u


func _drawn(at: int, tex: RID) -> RDUniform:
	var u := RDUniform.new()
	u.uniform_type = RenderingDevice.UNIFORM_TYPE_IMAGE
	u.binding = at
	u.add_id(tex)
	return u


# the light of the hour (photo_look.gd day)
func light(day: Dictionary) -> void:
	_light = day


# how much of it counts. Before the first round is through it is empty, and the sky's even light stands.
func strength(s: float) -> void:
	_strength = s
	if ready and worked >= _round(): _show(s)


func _show(s: float) -> void:
	RenderingServer.global_shader_parameter_set("city_light_grid", Vector4(top, LEVELS, 0.62 * box.size.x / maxi(cells.x, 1), s))


func town():
	return _field


func _slabs() -> Vector2i: return Vector2i(ceili(float(cells.x) / SLAB), ceili(float(cells.y) / SLAB))
func _round() -> int: return _slabs().x * _slabs().y


# all of it at once: a picture must not be taken half way
func settle() -> void:
	for i in ROUNDS + 1:
		if resting and _light == _light_drawn and _field.uploads == _uploads: return
		step(true)


# a frame's share of it, four times that for a town that begins; `all` works through a whole round at once (a picture)
func step(all := false) -> void:
	if not ready or _light.is_empty(): return
	var slabs := _slabs()
	var count := _round()
	if _light != _light_drawn or _field.uploads != _uploads:
		if _field.uploads != _uploads and _raise(): worked = 0      # (a tower has gone up over its top: all levels lie higher, and until they are worked out the old ones are read)
		# (from where it is, round and round: months that come faster than a round must not leave the last of the town behind)
		due = maxi(due, count * (ROUNDS if worked == 0 else 1 if _field.uploads == _uploads else 2))
		_light_drawn = _light.duplicate()
		_uploads = _field.uploads
		RenderingServer.call_on_render_thread(_shade)
	for i in mini(due, count if all else per_frame if worked >= count else 4 * per_frame):
		RenderingServer.call_on_render_thread(_slab_step.bind(Vector3i((_next % slabs.x) * SLAB, (_next / slabs.x) * SLAB, 0)))
		_next = (_next + 1) % count
		worked += 1
		due -= 1
		if worked == count: _show(_strength)
	resting = due <= 0


# the height of the shade over every spot, for this sun
func _shade() -> void:
	var d: Vector3 = _light_drawn.dir
	var flat := Vector2(d.x, -d.z)
	var wide: Vector2i = _field.image.get_size()
	var metres := maxf(box.size.x / wide.x, box.size.y / wide.y)
	var from := _heights
	var to := 0
	var step_m := metres
	for i in 10:
		var toward := flat.normalized() * step_m / box.size
		var fall := step_m * d.y / maxf(0.01, flat.length())
		var push := PackedFloat32Array([toward.x, toward.y, fall, 1.0 if i == 0 else 0.0]).to_byte_array()
		var list := rd.compute_list_begin()
		rd.compute_list_bind_compute_pipeline(list, _sun_pipe)
		rd.compute_list_bind_uniform_set(list, _sun_sets[[from, to]], 0)
		rd.compute_list_set_push_constant(list, push, push.size())
		rd.compute_list_dispatch(list, ceili(wide.x / 8.0), ceili(wide.y / 8.0), 1)
		rd.compute_list_end()
		from = _sun_tex[to]
		_sun_top = to
		to = 1 - to
		step_m *= 2.0


func _slab_step(origin: Vector3i) -> void:
	var L := _light_drawn
	var s: Vector3 = L.sun
	var z: Vector3 = L.sky_top
	var h: Vector3 = L.sky_level
	var push := PackedByteArray()
	push.append_array(PackedFloat32Array([box.position.x, box.position.y, box.size.x, box.size.y]).to_byte_array())
	push.append_array(PackedInt32Array([origin.x, origin.y, 0, 0, cells.x, cells.y, cells.z, 0]).to_byte_array())
	push.append_array(PackedFloat32Array([L.dir.x, L.dir.y, L.dir.z, top, s.x, s.y, s.z, ROOFS, z.x, z.y, z.z, L.gain, h.x, h.y, h.z, L.deck, L.clear, 0.0, 0.0, 0.0]).to_byte_array())
	var list := rd.compute_list_begin()
	rd.compute_list_bind_compute_pipeline(list, _light_pipe)
	rd.compute_list_bind_uniform_set(list, _set[_sun_top], 0)
	rd.compute_list_set_push_constant(list, push, push.size())
	rd.compute_list_dispatch(list, SLAB / 8, SLAB / 8, LEVELS / 8)
	rd.compute_list_end()
	var size := Vector3(mini(SLAB, cells.x - origin.x), mini(SLAB, cells.y - origin.y), LEVELS)
	for i in 3:
		rd.texture_copy(_slab[i], _vol[i], Vector3.ZERO, Vector3(origin), size, 0, 0, 0, 0)


# ------------------------------------------------------------------ what the card runs

const SUN_GLSL := """
#version 450
// HOW HIGH THE SHADE STANDS over each spot of the town (city_light.gd): the height a point there must be above to have
// the sun on it. The town is a field of heights, so this is the greatest of "the roof t metres toward the sun, less what the
// sun's beam has come down in t metres". Each pass looks twice as far as the one before, so ten passes see the whole town.
layout(local_size_x = 8, local_size_y = 8, local_size_z = 1) in;
layout(set = 0, binding = 0) uniform sampler2D from_tex;
layout(set = 0, binding = 1, r32f) uniform restrict writeonly image2D to_tex;
layout(push_constant, std430) uniform P {
	vec2 toward;   // one step toward the sun, in texture units
	float fall;    // how far the beam comes down over that step, metres
	float first;   // 1: read the roofs (the field's red), else the last pass
} p;

void main() {
	ivec2 at = ivec2(gl_GlobalInvocationID.xy);
	ivec2 size = imageSize(to_tex);
	if (any(greaterThanEqual(at, size))) return;
	vec2 uv = (vec2(at) + 0.5) / vec2(size);
	float here = textureLod(from_tex, uv, 0.0).r;
	vec2 far = uv + p.toward;
	float there = all(greaterThan(far, vec2(0.0))) && all(lessThan(far, vec2(1.0))) ? textureLod(from_tex, far, 0.0).r - p.fall : 0.0;
	imageStore(to_tex, at, vec4(max(here, there)));
}
"""

const LIGHT_GLSL := """
#version 450
// THE LIGHT IN THE STREETS (city_light.gd): how much sky reaches each cell of the air over the town, from which side, and
// what the sunlit walls and paving around it throw back. From each column of cells one march goes out in each of 16
// directions over the town's own field of heights and colours, and every cell of the column keeps how high the skyline has
// risen that way. What it rises by is a band of wall, roof or paving and brings the light that has; what it leaves open in
// the end is sky. Each band is worked out exactly, with no dice: nothing flickers, and the same town always gives the same
// light. Kept as the mean of the light and the mean of light times direction, a colour a texture: (mean, x, y, z).
layout(local_size_x = 8, local_size_y = 8, local_size_z = 1) in;      // z: the lower eight levels, then the upper eight
layout(set = 0, binding = 0) uniform sampler2D heights;    // r the roof's height, gba the walls' colour times it
layout(set = 0, binding = 1) uniform sampler2D ground;     // the paving's colour; no alpha: water
layout(set = 0, binding = 2) uniform sampler2D shade_top;  // SUN_GLSL
layout(set = 0, binding = 3) uniform sampler3D was_r;
layout(set = 0, binding = 4) uniform sampler3D was_g;
layout(set = 0, binding = 5) uniform sampler3D was_b;
layout(set = 0, binding = 6, rgba16f) uniform restrict writeonly image3D now_r;
layout(set = 0, binding = 7, rgba16f) uniform restrict writeonly image3D now_g;
layout(set = 0, binding = 8, rgba16f) uniform restrict writeonly image3D now_b;
layout(push_constant, std430) uniform P {
	vec4 box;        // the field's corner and size, metres (east, north)
	ivec4 origin;    // this slab's first cell
	ivec4 cells;     // the grid's size
	vec4 sun;        // toward it (x east, y up, z south as the world has it); w the top of the grid, metres
	vec4 sun_light;  // what a wall square to it gets, as Godot's light energy; w the roofs' own colour
	vec4 zenith;     // the sky's own light overhead and at the horizon; w as day_sky has them (city_air.gdshaderinc)
	vec4 horizon;
	vec4 air;        // x how clear it is
} p;

const float PI = 3.14159265359;
const int WAYS = 16;
const int N = 8;
const float REACH[17] = float[](2.0, 4.0, 6.0, 8.0, 11.0, 14.0, 18.0, 23.0, 29.0, 37.0, 47.0, 60.0, 77.0, 99.0, 127.0, 163.0, 210.0);

float level(int k) { float u = float(k) / float(p.cells.z - 1); return u * u * p.sun.w; }

vec2 place(vec2 en) { return (en - p.box.xy) / p.box.zw; }

bool on_map(vec2 st) { return st.x > 0.0 && st.y > 0.0 && st.x < 1.0 && st.y < 1.0; }

float roof_at(vec2 en) { vec2 st = place(en); return on_map(st) ? textureLod(heights, st, 0.0).r : 0.0; }

%s

vec3 sky(vec3 d) { return day_sky(d, p.sun.xyz, 0.25 * p.sun_light.rgb, p.horizon.rgb, p.zenith.rgb, p.zenith.w, p.horizon.w, p.air.x); }

// the harbour, and what lies off the island: it gives back the sky as its waves turn it, and a little green-grey of its own
vec3 sea(vec3 d) {
	float mirror = 0.02 + 0.98 * pow(1.0 - clamp(0.12 - d.y, 0.0, 1.0), 5.0);
	return mix(vec3(0.02, 0.032, 0.024) * (p.sun_light.rgb * p.sun.y + p.horizon.rgb), sky(normalize(vec3(d.x, 0.2 - d.y, d.z))), mirror);
}

// what stood there last round, for the next bounce
vec3 light_at(vec2 en, float y, vec3 n) {
	vec3 uvw = vec3(place(en), (sqrt(clamp(y / p.sun.w, 0.0, 1.0)) * float(p.cells.z - 1) + 0.5 + 0.6 * max(n.y, 0.0)) / float(p.cells.z));
	vec4 m = vec4(1.0, 2.0 * n);
	return max(vec3(dot(textureLod(was_r, uvw, 0.0), m), dot(textureLod(was_g, uvw, 0.0), m), dot(textureLod(was_b, uvw, 0.0), m)), vec3(0.0));
}

float span(float e) { return 0.5 * e + 0.25 * sin(2.0 * e); }

// a band of light between two heights over the horizon, one direction wide: (how much of the sphere, times direction)
vec4 band(vec2 way, float low, float high) {
	float a = sin(low);
	float b = sin(high);
	float out_ = span(high) - span(low);
	return vec4(b - a, way.x * out_, 0.5 * (b * b - a * a), -way.y * out_);
}

void main() {
	ivec2 slab = ivec2(gl_GlobalInvocationID.xy);
	ivec2 column = p.origin.xy + slab;
	int first = int(gl_GlobalInvocationID.z) * N;
	if (column.x >= p.cells.x || column.y >= p.cells.y) return;
	vec2 pitch = p.box.zw / vec2(p.cells.xy);
	vec2 mid = p.box.xy + (vec2(column) + 0.5) * pitch;
	float roof = roof_at(mid);

	// A cell inside a building stands for the open air beside it, or over its roof where none is near: a wall is lit from
	// between two cells and one of them is behind it.
	vec2 open = mid;
	float least = roof + 1.0;
	for (int ring = 1; ring <= 3 && least > roof; ring++) {
		float best = 1e9;
		vec2 to = mid;
		for (int k = 0; k < 8; k++) {
			float turn = 0.25 * PI * float(k);
			vec2 q = mid + vec2(cos(turn), sin(turn)) * pitch * (0.62 * float(ring));
			float h = roof_at(q);
			if (h < best) { best = h; to = q; }
		}
		if (best < 0.5 * roof) { open = to; least = best > 1.0 ? best + 1.0 : 0.0; }
	}

	vec4 r[N];
	vec4 g[N];
	vec4 b[N];
	for (int k = 0; k < N; k++) { r[k] = vec4(0.0); g[k] = vec4(0.0); b[k] = vec4(0.0); }

	for (int part = 0; part < 2; part++) {       // the cells over the roof, then those under it
		vec2 from = part == 0 ? mid : open;
		float y[N];
		float e[N];
		bool mine[N];
		bool some = false;
		for (int k = 0; k < N; k++) {
			y[k] = max(level(first + k), 0.8);
			bool under = y[k] < roof + 0.3;
			if (under) y[k] = max(y[k], least);
			mine[k] = under == (part == 1);
			some = some || mine[k];
		}
		if (!some) continue;
		float start = roof_at(from);
		for (int a = 0; a < WAYS; a++) {
			float turn = 2.0 * PI * (float(a) + 0.5) / float(WAYS);
			vec2 way = vec2(cos(turn), sin(turn));                       // east, north
			float back = max(0.0, way.y * p.sun.z - way.x * p.sun.x);    // how squarely a wall met on this way faces the sun
			float before = start;
			for (int k = 0; k < N; k++) e[k] = -0.5 * PI;
			for (int s = 0; s < 17; s++) {
				float d = REACH[s];
				vec2 at = from + way * d;
				vec2 st = place(at);
				bool land = on_map(st);
				vec4 f = land ? textureLod(heights, st, 0.0) : vec4(0.0);
				float h = f.r;
				bool rises = false;
				for (int k = 0; k < N; k++) rises = rises || (mine[k] && atan(h - y[k], d) > e[k]);
				if (rises) {
					bool wall = h - before > 1.5;
					vec2 stand = wall ? at - way * 2.5 : at;         // in the open air before the wall, or over the flat
					float shade = land ? textureLod(shade_top, place(stand), 0.0).r : 0.0;
					vec4 paint = vec4(f.gba / max(h, 0.01), 1.0);
					float pale = dot(paint.rgb, vec3(0.2126, 0.7152, 0.0722));       // (the map has the paints as they were mixed: in the tones they are drawn in, wall_look.gdshaderinc wall_paint)
					paint.rgb *= (min(pale, 0.16) + 0.34 * max(pale - 0.16, 0.0) + 0.21 * max(pale - 0.45, 0.0)) / max(pale, 0.001);
					if (h < 0.3) paint = land ? min(textureLod(ground, st, 0.0), vec4(0.212, 0.203, 0.186, 1.0)) : vec4(0.0);   // (a clean sidewalk, photo_look.gd GROUND: the map's own are lighter than any that was measured)
					else if (!wall) paint.rgb = mix(paint.rgb, vec3(p.sun_light.w), 0.75);
					vec3 n = wall ? vec3(-way.x, 0.0, way.y) : vec3(0.0, 1.0, 0.0);
					vec3 again = light_at(stand, wall ? 0.5 * (before + h) : h + 0.6, n);
					for (int k = 0; k < N; k++) {
						float up = atan(h - y[k], d);
						if (!mine[k] || up <= e[k]) continue;
						float low = max(before, y[k] + d * tan(max(e[k], -1.5)));     // the lowest part of the wall this cell sees
						float sunny = wall ? clamp((h - max(shade, low)) / max(h - low, 0.1), 0.0, 1.0) * back
							: clamp((h - shade) / 3.0 + 0.67, 0.0, 1.0) * p.sun.y;
						vec3 L;
						if (paint.a > 0.5) L = paint.rgb * (p.sun_light.rgb * sunny + again);
						else { float mean = 0.5 * (e[k] + up); L = sea(vec3(way.x * cos(mean), min(sin(mean), -0.01), -way.y * cos(mean))); }
						vec4 m = band(way, e[k], up);
						r[k] += L.r * m;
						g[k] += L.g * m;
						b[k] += L.b * m;
						e[k] = up;
					}
				}
				before = h;
			}
			for (int k = 0; k < N; k++) {
				if (!mine[k]) continue;
				if (e[k] < 0.0) {        // past the last step and under the horizon: roofs and streets farther off, or the sea
					vec4 m = band(way, e[k], 0.0);
					vec2 st = place(from + way * 420.0);
					vec3 L = on_map(st) ? 0.75 * vec3(p.sun_light.w) * (p.sun_light.rgb * p.sun.y + p.horizon.rgb)
						: sea(vec3(way.x * cos(0.5 * e[k]), min(sin(0.5 * e[k]), -0.01), -way.y * cos(0.5 * e[k])));
					r[k] += L.r * m;
					g[k] += L.g * m;
					b[k] += L.b * m;
				}
				float low = max(sin(e[k]), 0.0);
				for (int j = 0; j < 4; j++) {        // the open sky, in four bands of equal size
					float up = low + (1.0 - low) * (float(j) + 0.5) / 4.0;
					float along = sqrt(1.0 - up * up);
					vec3 dir = vec3(way.x * along, up, -way.y * along);
					vec3 L = sky(dir) * ((1.0 - low) / 4.0);
					r[k] += L.r * vec4(1.0, dir);
					g[k] += L.g * vec4(1.0, dir);
					b[k] += L.b * vec4(1.0, dir);
				}
			}
		}
	}
	float share = 0.5 / float(WAYS);
	for (int k = 0; k < N; k++) {
		ivec3 cell = ivec3(slab, first + k);
		imageStore(now_r, cell, r[k] * share);
		imageStore(now_g, cell, g[k] * share);
		imageStore(now_b, cell, b[k] * share);
	}
}
"""

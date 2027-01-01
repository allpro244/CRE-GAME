# THE HARBOUR'S WAVES. A light breeze of 4.5 m/s over 2.5 km of water raises waves of some 3 m from crest to crest and 11 cm high
# (JONSWAP, Hasselmann et al. 1973), and on them ripples down to a hand's breadth, every one at its own speed; and among them
# run, from all sides, the long low waves that ships leave. The card works them out on two square pieces of water that repeat
# without a seam, one of waves and one of ripples: red and green how steep the water is down the wind and across it, blue and
# alpha the squares of both. Each is the sum of every wave that fits it, 130,000 and more, each as strong as chance has it: a
# hundred of them, as there were once, ran on side by side and combed the sea from shore to shore. A fast Fourier transform
# (Cooley and Tukey 1965; for water Tessendorf 2001) sums them in two passes, one along the rows and one down the columns.
#
# The smaller sizes of each picture hold the means of the larger. So where a pixel is wider than a wave, what is left of the
# wave is how much its slopes scatter (the mean of the squares less the square of the mean), and that is exactly what the sea
# there needs to know: how widely it smears the sky and the sun (sea.gdshader). Nothing glitters that a pixel cannot hold, and
# nothing of its light is lost.
extends RefCounted

const SIZE := 512
const LEVELS := 10
const TILE := [256.0, 24.0]       # metres a side: waves, ripples
const LONGEST := [16.0, 1.25]     # and what they hold, metres from crest to crest
const SHORTEST := [1.25, 0.11]
const PEAK := 2.9                 # the commonest wave for that wind and that much open water
# The mean square slope each holds. All of the sea's at 4.5 m/s is 0.026 (Cox and Munk 1954: 0.003 + 0.00512 x the wind), half of
# it in waves longer than 30 cm (their sea under a film of oil, 0.008 + 0.00156 x the wind). sea.gdshader adds the rest.
const SLOPES := [0.0055, 0.0125]
const SHIPS := Vector2(8.0, 18.0)       # ships' waves, metres long,
const SHIPS_SLOPE := 0.00045            # and how steep they are
const AGAIN := 600.0              # seconds: then it starts over, with no break

# THE TOWN IN THE WATER. Waves draw what stands on the shore out into long soft columns: the water under a town is dark with its
# shaded side or warm with its sunlit one. For that a third picture holds the town's outline as the water sees it: for every line
# across the town, by its direction (256 a turn) and by how far it passes from the town's middle, how high the first row of houses
# stands and where, and the same of what stands highest over it from far off. sea.gdshader reads it once. The card draws it anew when
# the town has changed.
#
# Ponds and streams lie in the middle of it. They are small, so each of their pixels looks for itself, over the bank, in the maps
# the windows use (world.gd ReflectionField): the trees' crowns and the houses' heights. So do the harbour's along the shore.
const LINES := Vector2i(256, 256)
const OUTLINE_AGAIN := 3.0        # seconds between two of those at least
# THE FAR BANK IN THE WATER. Its piers, sheds, trees and towers stand in the harbour as dark columns about as long as they are
# high. For those a fourth picture is a map of the far bank from above, some 4 m to a texel: how high it stands there, and the
# colour of what does. The card draws it from the very boxes the far shore is built of (far_shore.gd), whenever those change. Its
# smaller sizes hold the highest of each four, so that a long step over it misses nothing.
const BANK := 1024
const BANK_LEVELS := 11
const INLAND := 260.0             # metres of it behind the water's edge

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
var _push: Array = []             # and what it is told of its waves
var _sky: Node
var outline: Texture2DRD
var _line_shader := RID()
var _line_pipe := RID()
var _lines := RID()
var _sampler := RID()
var _field_drawn = null           # the heights it was last drawn from (world.gd ReflectionField)
var _uploads := -1
var _crowns: Texture2D
var _since := OUTLINE_AGAIN
var bank: Texture2DRD
var _bank_shader := RID()
var _bank_pipe := RID()
var _high_pipe := RID()
var _bank_levels: Array = []
var _high_sets: Array = []
var _far_houses: Array = []       # the boxes it was last drawn from
var _since_far := 0.0


# The water's materials in the photographic look (sea.gdshader) or as they are without it (water.gdshader), and the boats that
# belong to it, as children of `sky`. `rate` how many times a second the card works the waves out: 0 never, then the shader
# makes do with a few of its own (the lower looks).
func wear(materials: Array, on: bool, rate: float, sky: Node) -> void:
	on = on and not materials.is_empty()
	_sky = sky
	if on != _worn or (on and _materials != materials):
		_worn = on
		_materials = materials.duplicate()
		_shown = false
		var shader: Shader = load("res://sea.gdshader" if on else "res://water.gdshader")
		for m in materials: m.shader = shader
		if is_instance_valid(_boats): _boats.free()      # (at once: its last act is to take its wakes off the water)
		_boats = _launch(sky) if on else null
	every = 1.0 / rate if rate > 0.0 else 0.0
	if on and rate > 0.0 and possible(): begin()
	elif not pictures.is_empty():
		end()
		_show()


func _launch(sky: Node) -> Node3D:
	var coast: Array = sky.get("_coast")      # (the town lets go of its own map once it stands)
	for m in _materials:
		if coast.is_empty() or float(m.get_shader_parameter("shallow")) > 0.5: continue
		var boats: Node3D = load("res://boats.gd").new()
		sky.add_child(boats)
		boats.begin([coast[0]], m, sky.get("far_shore"))
		return boats
	return null


func _show() -> void:
	_shown = ready
	for m in _materials:
		m.set_shader_parameter("worked_out", ready)
		m.set_shader_parameter("town", Vector3.ZERO)
		if ready:
			m.set_shader_parameter("waves", pictures[0])
			m.set_shader_parameter("ripples", pictures[1])
			m.set_shader_parameter("outline", outline)
			m.set_shader_parameter("far_bank", bank)
		m.set_shader_parameter("far_at", Vector3.ZERO)
	_uploads = -1
	_since = OUTLINE_AGAIN
	_far_houses = []
	_since_far = 1.0


static func possible() -> bool:
	return RenderingServer.get_rendering_device() != null and RenderingServer.get_current_rendering_method() == "forward_plus"


func begin() -> void:
	if not pictures.is_empty(): return
	for i in TILE.size(): pictures.append(Texture2DRD.new())
	outline = Texture2DRD.new()
	bank = Texture2DRD.new()
	RenderingServer.call_on_render_thread(_make)


func end() -> void:
	for p in pictures: p.texture_rd_rid = RID()
	if outline != null: outline.texture_rd_rid = RID()
	if bank != null: bank.texture_rd_rid = RID()
	if not _rids.is_empty(): RenderingServer.call_on_render_thread(_free.bind(_rids.duplicate()))
	_rids.clear(); pictures.clear(); _sets.clear(); _push.clear(); _bank_levels.clear(); _high_sets.clear()
	outline = null
	bank = null
	_lines = RID()
	_field_drawn = null
	ready = false


func _notification(what: int) -> void:
	if what == NOTIFICATION_PREDELETE and not _rids.is_empty():
		for p in pictures: p.texture_rd_rid = RID()
		if outline != null: outline.texture_rd_rid = RID()
		if bank != null: bank.texture_rd_rid = RID()
		RenderingServer.call_on_render_thread(_free.bind(_rids.duplicate()))


static func _free(rids: Array) -> void:
	var rd := RenderingServer.get_rendering_device()
	for i in range(rids.size() - 1, -1, -1):
		if rids[i].is_valid(): rd.free_rid(rids[i])


# one frame further; `drawn` whether anybody sees it
func step(delta: float, drawn: bool) -> void:
	if pictures.is_empty(): return
	_time = fmod(_time + (delta if delta < 0.1 else 0.016), AGAIN)      # (a stall is no time for the waves: they would jump)
	if ready and not _shown: _show()
	# (with the window minimized the card would be told wave after wave and do them all in the first picture after)
	if not drawn or not DisplayServer.window_can_draw() or not RenderingServer.render_loop_enabled: return
	_since += delta
	if _shown and _since >= OUTLINE_AGAIN: _look_at_town()
	_since_far += delta
	if _shown and _since_far >= 1.0: _look_across()
	# (nearly due is due: a frame a hair early did not count, and the waves came at every second one or every third)
	if not ready or (_drawn >= 0.0 and absf(_time - _drawn) < every - 0.45 * minf(delta, 0.05)): return
	_drawn = _time
	RenderingServer.call_on_render_thread(_draw.bind(_time))


func _look_at_town() -> void:
	var world = _sky.get("world") if is_instance_valid(_sky) else null
	var field = world.get("reflection_field") if is_instance_valid(world) else null
	if field == null or field.texture == null: return
	var walls = world.get("wall_mat")
	var crowns = walls.get_shader_parameter("city_canopy") if walls is ShaderMaterial else null
	if crowns != _crowns:
		_crowns = crowns
		for m in _materials: m.set_shader_parameter("crowns", crowns)
	if field == _field_drawn and field.uploads == _uploads: return
	_field_drawn = field
	_uploads = field.uploads
	_since = 0.0
	var box: Rect2 = field.bounds
	var reach := 0.5 * box.size.length()
	RenderingServer.call_on_render_thread(_draw_outline.bind(field.texture.get_rid(), box.size, reach))
	for m in _materials:
		m.set_shader_parameter("town", Vector3(box.get_center().x, box.get_center().y, reach))
		m.set_shader_parameter("heights", field.texture)
		m.set_shader_parameter("heights_at", Vector4(box.position.x, box.position.y, box.size.x, box.size.y))


func _look_across() -> void:
	_since_far = 0.0
	var far = _sky.get("far_shore") if is_instance_valid(_sky) else null
	if not is_instance_valid(far): return
	var houses := []
	var many := []
	for c in far.get_children():
		if not (c is MultiMeshInstance3D) or c.multimesh == null or c.is_queued_for_deletion(): continue
		houses.append(c.multimesh.get_rid())
		many.append(c.multimesh.instance_count)
	if houses == _far_houses: return
	_far_houses = houses
	var out := 0.0
	for b in far.bank: if b < 5000.0: out = maxf(out, b + INLAND)
	var corner := Vector2(far.centre.x - out, -far.centre.y - out)      # (metres east and south)
	if out > 0.0 and not houses.is_empty(): RenderingServer.call_on_render_thread(_draw_bank.bind(houses, many, corner, 2.0 * out))
	for m in _materials: m.set_shader_parameter("far_at", Vector3.ZERO if houses.is_empty() else Vector3(corner.x, corner.y, 2.0 * out))


# What the card has to know of one tile's waves. Every octave of waves shorter than the commonest has the same share of the slopes;
# longer ones soon die out. (A ring of waves that fit the tile n times holds 6.28 n of them.)
static func told(i: int) -> PackedFloat32Array:
	var sum := 0.0
	for n in range(ceili(TILE[i] / LONGEST[i]), floori(TILE[i] / SHORTEST[i]) + 1):
		var beat: float = PEAK * n / TILE[i]      # how often it comes, against the commonest, squared
		sum += TAU * exp(-1.25 / (beat * beat)) / n
	var ships := PI * (pow(TILE[i] / SHIPS.x, 2.0) - pow(TILE[i] / SHIPS.y, 2.0))
	return PackedFloat32Array([0.0, 0.0, TILE[i], PEAK, LONGEST[i], SHORTEST[i], SLOPES[i] / sum, SHIPS_SLOPE / ships if i == 0 else 0.0,
			SHIPS.x, SHIPS.y, AGAIN, 71.0 + i])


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
	_sampler = _keep(rd.sampler_create(RDSamplerState.new()))
	var between := _keep(rd.storage_buffer_create(SIZE * SIZE * 8))      # the rows' sums, for the columns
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
		_push.append(told(i))
		var sets := [_keep(rd.uniform_set_create([_buffer(0, between), _image(1, levels[0])], drawing, 0))]
		for l in range(1, LEVELS):
			sets.append(_keep(rd.uniform_set_create([_read(0, levels[l - 1]), _image(1, levels[l])], halving, 0)))
		_sets.append(sets)
		pictures[i].texture_rd_rid = whole
	_line_shader = _shader(rd, OUTLINE_GLSL)
	if _line_shader.is_valid():
		_line_pipe = _keep(rd.compute_pipeline_create(_line_shader))
		var g := RDTextureFormat.new()
		g.format = RenderingDevice.DATA_FORMAT_R16G16B16A16_SFLOAT
		g.width = LINES.x
		g.height = LINES.y
		g.usage_bits = RenderingDevice.TEXTURE_USAGE_SAMPLING_BIT | RenderingDevice.TEXTURE_USAGE_STORAGE_BIT | RenderingDevice.TEXTURE_USAGE_CAN_COPY_TO_BIT
		_lines = _keep(rd.texture_create(g, RDTextureView.new()))
		rd.texture_clear(_lines, Color(0, 0, 0, 0), 0, 1, 0, 1)
		outline.texture_rd_rid = _lines
	_bank_shader = _shader(rd, BANK_GLSL)
	var highest := _shader(rd, HIGHEST_GLSL)
	if _bank_shader.is_valid() and highest.is_valid():
		_bank_pipe = _keep(rd.compute_pipeline_create(_bank_shader))
		_high_pipe = _keep(rd.compute_pipeline_create(highest))
		var b := RDTextureFormat.new()
		b.format = RenderingDevice.DATA_FORMAT_R8G8B8A8_UNORM
		b.width = BANK
		b.height = BANK
		b.mipmaps = BANK_LEVELS
		b.usage_bits = RenderingDevice.TEXTURE_USAGE_SAMPLING_BIT | RenderingDevice.TEXTURE_USAGE_STORAGE_BIT | RenderingDevice.TEXTURE_USAGE_CAN_COPY_TO_BIT
		var whole := _keep(rd.texture_create(b, RDTextureView.new()))
		rd.texture_clear(whole, Color(0, 0, 0, 0), 0, BANK_LEVELS, 0, 1)
		for l in BANK_LEVELS:
			_bank_levels.append(_keep(rd.texture_create_shared_from_slice(RDTextureView.new(), whole, 0, l, 1, RenderingDevice.TEXTURE_SLICE_2D)))
			if l > 0: _high_sets.append(_keep(rd.uniform_set_create([_read(0, _bank_levels[l - 1]), _image(1, _bank_levels[l])], highest, 0)))
		bank.texture_rd_rid = whole
	_draw(_time)
	ready = true


func _draw_outline(roofs: RID, size: Vector2, reach: float) -> void:
	var rd := RenderingServer.get_rendering_device()
	if not _lines.is_valid() or outline == null: return      # (switched off meanwhile)
	var tex := RenderingServer.texture_get_rd_texture(roofs)
	if not tex.is_valid(): return
	# (the set goes with the town's picture, so it is made for this once and let go)
	var all := rd.uniform_set_create([_read(0, tex), _image(1, _lines)], _line_shader, 0)
	var push := PackedFloat32Array([size.x, size.y, LINES.x, LINES.y, reach, 0.0, 0.0, 0.0]).to_byte_array()
	var list := rd.compute_list_begin()
	rd.compute_list_bind_compute_pipeline(list, _line_pipe)
	rd.compute_list_bind_uniform_set(list, all, 0)
	rd.compute_list_set_push_constant(list, push, push.size())
	rd.compute_list_dispatch(list, LINES.x / 8, LINES.y / 8, 1)
	rd.compute_list_end()
	rd.free_rid(all)


# The far bank's map: every box at once, the highest of them kept wherever two lie over each other, on a sheet of its own; then the
# picture from that sheet, and its smaller sizes.
func _draw_bank(houses: Array, many: Array, corner: Vector2, size: float) -> void:
	var rd := RenderingServer.get_rendering_device()
	if bank == null or _high_sets.is_empty(): return      # (switched off meanwhile)
	var f := RDTextureFormat.new()
	f.format = RenderingDevice.DATA_FORMAT_R32_UINT
	f.width = BANK
	f.height = BANK
	f.usage_bits = RenderingDevice.TEXTURE_USAGE_STORAGE_BIT | RenderingDevice.TEXTURE_USAGE_STORAGE_ATOMIC_BIT | RenderingDevice.TEXTURE_USAGE_CAN_COPY_TO_BIT
	var sheet := rd.texture_create(f, RDTextureView.new())
	rd.texture_clear(sheet, Color(0, 0, 0, 0), 0, 1, 0, 1)
	var done := [sheet]
	var any := RID()
	for i in houses.size() + 1:
		var boxes := RenderingServer.multimesh_get_buffer_rd_rid(houses[i]) if i < houses.size() else any      # (the last time the picture from the sheet)
		if not boxes.is_valid(): continue
		any = boxes
		var all := rd.uniform_set_create([_buffer(0, boxes), _image(1, sheet), _image(2, _bank_levels[0])], _bank_shader, 0)
		done.append(all)
		var count: int = many[i] if i < houses.size() else 0
		var push := PackedFloat32Array([corner.x, corner.y, BANK / size, count]).to_byte_array()
		var list := rd.compute_list_begin()
		rd.compute_list_bind_compute_pipeline(list, _bank_pipe)
		rd.compute_list_bind_uniform_set(list, all, 0)
		rd.compute_list_set_push_constant(list, push, push.size())
		rd.compute_list_dispatch(list, ceili(count / 64.0) if count > 0 else BANK * BANK / 64, 1, 1)
		rd.compute_list_end()
	for l in _high_sets.size():
		var list := rd.compute_list_begin()
		rd.compute_list_bind_compute_pipeline(list, _high_pipe)
		rd.compute_list_bind_uniform_set(list, _high_sets[l], 0)
		var groups := maxi(1, (BANK >> (l + 1)) / 8)
		rd.compute_list_dispatch(list, groups, groups, 1)
		rd.compute_list_end()
	for i in range(done.size() - 1, -1, -1): rd.free_rid(done[i])


func _image(at: int, tex: RID) -> RDUniform:
	var u := RDUniform.new()
	u.uniform_type = RenderingDevice.UNIFORM_TYPE_IMAGE
	u.binding = at
	u.add_id(tex)
	return u


func _read(at: int, tex: RID) -> RDUniform:
	var u := RDUniform.new()
	u.uniform_type = RenderingDevice.UNIFORM_TYPE_SAMPLER_WITH_TEXTURE
	u.binding = at
	u.add_id(_sampler)
	u.add_id(tex)
	return u


func _buffer(at: int, data: RID) -> RDUniform:
	var u := RDUniform.new()
	u.uniform_type = RenderingDevice.UNIFORM_TYPE_STORAGE_BUFFER
	u.binding = at
	u.add_id(data)
	return u


func _draw(time: float) -> void:
	var rd := RenderingServer.get_rendering_device()
	for i in _sets.size():
		_push[i][0] = time
		for l in range(-1, LEVELS):      # (rows, columns, then the smaller sizes)
			var list := rd.compute_list_begin()
			rd.compute_list_bind_compute_pipeline(list, _pipe if l < 1 else _half_pipe)
			rd.compute_list_bind_uniform_set(list, _sets[i][maxi(l, 0)], 0)
			if l < 1:
				_push[i][1] = l + 1.0
				var push: PackedByteArray = _push[i].to_byte_array()
				rd.compute_list_set_push_constant(list, push, push.size())
				rd.compute_list_dispatch(list, SIZE, 1, 1)
			else:
				var groups := maxi(1, (SIZE >> l) / 8)
				rd.compute_list_dispatch(list, groups, groups, 1)
			rd.compute_list_end()


# One group of 128 sums one row (first pass: of all waves that fit the tile so often downwards) or one column.
const WAVES_GLSL := """
#version 450
layout(local_size_x = 128, local_size_y = 1, local_size_z = 1) in;
layout(set = 0, binding = 0, std430) restrict buffer Between { vec2 row[]; };
layout(rgba16f, set = 0, binding = 1) uniform restrict writeonly image2D tile;
layout(push_constant, std430) uniform P { float time; float columns; float size; float peak; float longest; float shortest; float steep; float ships; vec2 ship; float again; float seed; } p;
const uint SIZE = 512u;
const float TAU = 6.2831853;
shared vec2 v[SIZE];

vec2 times(vec2 a, vec2 b) { return vec2(a.x * b.x - a.y * b.y, a.x * b.y + a.y * b.x); }

// two numbers as chance has them, normally spread about 0 (Jarzynski and Olano 2020; Box and Muller 1958)
vec2 chance(ivec2 n) {
	uvec3 h = uvec3(n + 1024, uint(p.seed)) * 1664525u + 1013904223u;
	h.x += h.y * h.z; h.y += h.z * h.x; h.z += h.x * h.y;
	h ^= h >> 16u;
	h.x += h.y * h.z; h.y += h.z * h.x;
	vec2 u = (vec2(h.xy) + 0.5) / 4294967296.0;
	return sqrt(-2.0 * log(min(u.x, 1.0))) * vec2(cos(TAU * u.y), sin(TAU * u.y));
}

// How steep the wave is that fits the tile `n` times down the wind and across. Long ones run with the wind, short ones every which way.
float steep(vec2 n) {
	float often = length(n);
	float wave = p.size / often;
	float all = 0.0;
	if (wave <= p.longest && wave >= p.shortest) {
		float beat = p.peak / wave;
		float wide = mix(0.55, 1.25, clamp(log(beat) / 2.3, 0.0, 1.0));
		float off = atan(n.y, n.x) / wide;
		all += p.steep * exp(-1.25 / (beat * beat)) * 2.5066 / wide * exp(-0.5 * off * off) / (often * often);
	}
	if (wave >= p.ship.x && wave <= p.ship.y) all += p.ships;
	return 0.5 * sqrt(all);
}

// the slopes of the wave `n` and of the one against it as one number, down the wind real and across imaginary
vec2 wave(ivec2 n) {
	vec2 a = vec2(n);
	float often = length(a);
	if (often < 1.0 || often * p.shortest > p.size) return vec2(0.0);
	float k = TAU * often / p.size;
	float speed = round(sqrt(9.81 * k + 7.4e-5 * k * k * k) / TAU * p.again) / p.again;      // turns a second: deep water, and its skin for the smallest
	float turn = TAU * fract(speed * p.time);
	vec2 on = vec2(cos(turn), -sin(turn));
	vec2 sum = steep(a) * times(chance(n), on) + steep(-a) * times(chance(-n) * vec2(1.0, -1.0), vec2(on.x, -on.y));
	return times(vec2(-a.y, a.x) / often, sum);
}

void main() {
	uint me = gl_LocalInvocationIndex;
	uint line = gl_WorkGroupID.x;
	bool columns = p.columns > 0.5;
	for (uint i = 4u * me; i < 4u * me + 4u; i++) {
		ivec2 n = ivec2(i, line);
		n -= ivec2(SIZE) * ivec2(greaterThanEqual(n, ivec2(SIZE / 2u)));
		v[bitfieldReverse(i) >> 23u] = columns ? row[i * SIZE + line] : wave(n);
	}
	for (uint apart = 1u; apart < SIZE; apart <<= 1u) {
		memoryBarrierShared();
		barrier();
		for (uint b = 2u * me; b < 2u * me + 2u; b++) {
			uint j = b & (apart - 1u);
			uint i = ((b - j) << 1u) + j;
			float turn = 0.5 * TAU * float(j) / float(apart);
			vec2 far = times(vec2(cos(turn), sin(turn)), v[i + apart]);
			vec2 near = v[i];
			v[i] = near + far;
			v[i + apart] = near - far;
		}
	}
	memoryBarrierShared();
	barrier();
	for (uint i = 4u * me; i < 4u * me + 4u; i++) {
		if (columns) imageStore(tile, ivec2(line, i), vec4(v[i], v[i] * v[i]));
		else row[line * SIZE + i] = v[i];
	}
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

# One line across the town: from where it enters the town's square to where it leaves it, a step every 4 m.
const OUTLINE_GLSL := """
#version 450
layout(local_size_x = 8, local_size_y = 8, local_size_z = 1) in;
layout(set = 0, binding = 0) uniform sampler2D roofs;
layout(rgba16f, set = 0, binding = 1) uniform restrict writeonly image2D outline;
layout(push_constant, std430) uniform P { vec2 box; vec2 lines; float reach; float none[3]; } p;
void main() {
	vec2 at = (vec2(gl_GlobalInvocationID.xy) + 0.5) / p.lines;
	float turn = 6.2831853 * at.x;
	vec2 way = vec2(cos(turn), sin(turn));
	vec2 middle = vec2(-way.y, way.x) * (2.0 * at.y - 1.0) * p.reach;
	vec2 a = (-0.5 * p.box - middle) / way;
	vec2 b = (0.5 * p.box - middle) / way;
	float from = max(min(a.x, b.x), min(a.y, b.y));
	float to = min(max(a.x, b.x), max(a.y, b.y));
	vec4 found = vec4(0.0);
	vec2 best = vec2(0.0);
	float first = 1e9;
	for (float u = from; u < to; u += 4.0) {
		float high = textureLod(roofs, (middle + way * u) / p.box + 0.5, 0.0).r;
		if (high < 3.0) continue;
		first = min(first, u);
		vec2 rise = high / (u - first + vec2(40.0, 600.0));      // seen from 40 m before the first house, and from 600
		if (rise.x > best.x) { best.x = rise.x; found.xy = vec2(high, u); }
		if (rise.y > best.y) { best.y = rise.y; found.zw = vec2(high, u); }
	}
	imageStore(outline, ivec2(gl_GlobalInvocationID.xy), found);
}
"""

# Each call one box of the far shore: 16 numbers, its three sides and its foot row by row, then what it is (far_shore.gd _put).
# It marks every texel its middle lies in, and a thing thinner than a texel those it runs through. With no boxes told: each call
# one texel of the picture, red to blue the colour of its walls (black for a tree: sea.gdshader has its green), alpha how high.
const BANK_GLSL := """
#version 450
layout(local_size_x = 64, local_size_y = 1, local_size_z = 1) in;
layout(set = 0, binding = 0, std430) restrict readonly buffer Boxes { vec4 row[]; };
layout(r32ui, set = 0, binding = 1) uniform uimage2D sheet;
layout(rgba8, set = 0, binding = 2) uniform restrict writeonly image2D map;
layout(push_constant, std430) uniform P { vec2 corner; float fine; float many; } p;
// row houses, flats and offices, sheds, a block's ground, trees, piers, tanks, containers, barges, boats, old piles, plain walls
const vec3 TONES[12] = vec3[](vec3(0.21, 0.15, 0.12), vec3(0.25, 0.20, 0.17), vec3(0.34, 0.34, 0.33), vec3(0.15), vec3(0.0), vec3(0.12, 0.11, 0.10),
	vec3(0.45), vec3(0.22, 0.18, 0.16), vec3(0.13, 0.10, 0.09), vec3(0.5), vec3(0.07, 0.06, 0.05), vec3(0.3));
void main() {
	uint me = gl_GlobalInvocationID.x;
	ivec2 whole = imageSize(sheet);
	if (p.many < 0.5) {
		ivec2 at = ivec2(me % uint(whole.x), me / uint(whole.x));
		uint v = imageLoad(sheet, at).r;
		vec3 tone = TONES[min((v >> 8u) & 255u, 11u)] * (0.6 + 0.8 * float(v & 255u) / 255.0);
		imageStore(map, at, vec4(sqrt(tone), float(v >> 16u) / 1000.0));
		return;
	}
	if (float(me) >= p.many) return;
	vec4 a = row[4u * me];
	vec4 b = row[4u * me + 1u];
	vec4 c = row[4u * me + 2u];
	vec4 is = row[4u * me + 3u];
	float high = b.w + b.y + 0.7;      // (over the water)
	if (high < 1.0 || int(is.x + 0.5) == 3) return;
	vec2 mid = (vec2(a.w, c.w) - p.corner) * p.fine;
	vec2 s = vec2(a.x, c.x) * p.fine;
	vec2 t = vec2(a.z, c.z) * p.fine;
	float ls = length(s);
	float lt = length(t);
	s /= ls;
	t /= lt;
	vec2 halves = max(0.5 * vec2(ls, lt), vec2(0.55));
	vec2 wide = abs(s) * halves.x + abs(t) * halves.y;
	ivec2 lo = max(ivec2(floor(mid - wide)), ivec2(0));
	ivec2 hi = min(ivec2(ceil(mid + wide)), whole);
	uint v = (uint(min(high, 100.0) * 10.0) << 16u) | (uint(clamp(is.x, 0.0, 11.0) + 0.5) << 8u) | uint(255.0 * clamp(is.y, 0.0, 1.0));
	for (int y = lo.y; y < hi.y; y++) for (int x = lo.x; x < hi.x; x++) {
		vec2 off = vec2(x, y) + 0.5 - mid;
		if (abs(dot(off, s)) <= halves.x && abs(dot(off, t)) <= halves.y) imageAtomicMax(sheet, ivec2(x, y), v);
	}
}
"""

# each texel the highest of four
const HIGHEST_GLSL := """
#version 450
layout(local_size_x = 8, local_size_y = 8, local_size_z = 1) in;
layout(set = 0, binding = 0) uniform sampler2D from;
layout(rgba8, set = 0, binding = 1) uniform restrict writeonly image2D to;
void main() {
	ivec2 at = ivec2(gl_GlobalInvocationID.xy);
	if (any(greaterThanEqual(at, imageSize(to)))) return;
	vec4 best = vec4(0.0);
	for (int i = 0; i < 4; i++) {
		vec4 v = texelFetch(from, at * 2 + ivec2(i & 1, i >> 1), 0);
		if (v.a > best.a) best = v;
	}
	imageStore(to, at, best);
}
"""

# THE LEASES ON A BUILDING'S WALLS, in the property file's view of a building you own (desk_preview.gd). One sheet before the
# camera reads how far away each drawn point is, finds the floor and the stretch of front it lies on, and lays the lease's
# colour there over the light and shade the building has. So it follows whatever stands on the lot: a design, a wall of an
# older style, a balcony, a landmark.
#
# The page sends the table (src/ui/panels/file/leaseTable.ts): {n, segs: [[floor, from, to, "#colour", kind, piece], ..], all,
# line, pale}. `from` and `to` run 0 to WIDE along the building; a piece is a number from 1, the page's own; `all` false shows
# only the piece under the pointer and the one picked.
extends MeshInstance3D

const WIDE := 256
const Layers := preload("res://layers.gd")
# Designs whose floors are not all 3.55 m: [the ground floor, each one above] (mason/src/d/KEY.rs GH, FL; tests/designs.rs
# holds the two together). A ground floor of 0 is what the roof leaves under the others: some brownstones stand on a stoop.
const FLOORS := {
	"radius": [5.4, 3.65],
	"champagne": [5.4, 3.65],
	"graphite": [5.4, 3.65],
	"porcelain": [5.4, 3.65],
	"stonegrid": [5.4, 3.65],
	"loggia": [5.4, 3.65],
	"pleats": [5.4, 3.65],

	"liner": [4.9, 3.7],
	"hilton": [5.0, 3.35],
	"hudson": [5.2, 3.8],
	"ludlow": [5.2, 3.5],
	"glassbank": [5.4, 4.2],
	"greenglass": [5.4, 3.7],
	"steelskin": [5.2, 3.7],
	"banded": [5.2, 3.7],
	"pinstripe": [5.2, 3.7],
	"granite": [5.4, 3.7],
	"laureate": [4.9, 3.5],
	"fitzroy": [4.8, 3.5],
	"eastend": [4.8, 3.4],
	"battery": [4.8, 3.3],
	"kips": [5.5, 3.3],
	"white": [4.6, 3.2],
	"flex": [5.5, 4.2],
	"meat": [5.4, 4.0],
	"market": [5.4, 3.8],
	"concourse": [4.5, 3.25],
	"townhouse": [4.3, 3.3],
	"bowed": [4.2, 3.3],
	"daylight": [5.0, 4.2],
	"store": [5.2, 4.1],
	"whiteloft": [4.9, 3.7],
	"palazzo": [5.4, 3.7],
	"georgian": [4.9, 3.4],
	"bank": [5.4, 3.7],
	"brown": [0.0, 3.2],
	"flats": [4.3, 3.35], "ladies": [4.1, 3.1], "lofts": [4.6, 3.55], "mainst": [4.25, 3.55], "manor": [4.2, 3.55],
	"mansard": [4.9, 3.45], "shades": [4.4, 3.1], "steps": [4.3, 3.55],
	"prewar": [4.6, 3.4], "tenement": [4.1, 3.3], "infill": [4.4, 3.3],
	"castiron": [4.9, 4.0],
	"puck": [5.0, 3.9],
	"chelsea": [4.7, 3.5],
	"tudor": [4.8, 3.2],
	"garment": [5.2, 3.7],
	"ribbon": [5.0, 3.6],
	"pyramid": [5.8, 3.7],
	"rosehill": [5.4, 3.35],
	"corinth": [5.0, 3.15],
	"ford": [5.4, 3.8],
	"basket": [5.7, 3.85], "squares": [5, 3.85], "arched": [5, 3.45], "franklin": [5, 3.35], "canal": [5.2, 3.5], "speckle": [5.3, 3.3], "rounded": [5.2, 3.2], "deepgrid": [4.8, 3.25],
	"banker": [5.8, 3.7], "lantern": [5.6, 3.6], "wallst": [5.6, 3.6], "steeple": [5.6, 3.3], "tankhouse": [4.9, 3.3],
	"t_spire": [5.2, 3.55], "t_gilt": [5.2, 3.55], "t_shards": [5.4, 3.55], "t_granite": [5.6, 3.6], "t_split": [6.2, 3.7], "t_bronze": [8.0, 3.7],
	"t_lattice": [6.6, 3.7], "t_woven": [5.8, 3.7], "t_feather": [5.8, 3.6], "t_houses": [6.2, 3.55], "t_petals": [5.9, 3.4],
	"bluetile": [5.6, 3.7], "sunpyre": [5.6, 3.75], "telephone": [5.6, 3.8], "clocktower": [6, 3.6], "dome": [5.4, 3.3], "sweep": [6.8, 3.85], "pediment": [6.2, 3.85], "cornice": [5, 3.4],
	"octagon": [6, 3.75], "t_sunburst": [6.6, 3.65],
}
const CODE := """
shader_type spatial;
render_mode unshaded, depth_test_disabled, depth_draw_never, cull_disabled, shadows_disabled, fog_disabled;
uniform sampler2D seen : hint_screen_texture, filter_nearest, repeat_disable;
uniform sampler2D away : hint_depth_texture, filter_nearest, repeat_disable;
uniform sampler2D tints : filter_nearest, repeat_disable;
uniform sampler2D pieces : filter_nearest, repeat_disable;
uniform float rows = 1.0;
uniform float ground = 3.55;     // metres: the ground floor, and each one above
uniform float storey = 3.55;
uniform float top = 3.55;        // the roof over the last one
uniform vec4 along;              // the building's long way, and where it starts and how far it goes
uniform vec2 deep;               // the same two across it
uniform vec2 page = vec2(800.0, 600.0);
uniform int hot = 0;
uniform int picked = 0;
uniform bool all = true;
uniform vec3 line;
uniform vec3 pale;

void vertex() { POSITION = vec4(VERTEX.xy, 1.0, 1.0); }

void fragment() {
	float d = texture(away, SCREEN_UV).x;
#if CURRENT_RENDERER == RENDERER_COMPATIBILITY
	vec4 v = INV_PROJECTION_MATRIX * vec4(vec3(SCREEN_UV, d) * 2.0 - 1.0, 1.0);
#else
	vec4 v = INV_PROJECTION_MATRIX * vec4(SCREEN_UV * 2.0 - 1.0, d, 1.0);
#endif
	vec3 at = (INV_VIEW_MATRIX * vec4(v.xyz / v.w, 1.0)).xyz;
	vec3 side = cross(dFdx(at), dFdy(at));
	bool lying = abs(side.y) > 0.7 * length(side);
	vec2 plan = vec2(at.x, -at.z);
	float t = (dot(plan, along.xy) - along.z) / along.w;
	float s = dot(plan, vec2(-along.y, along.x)) - deep.x;
	// (what stands beside the building is not let with it, its yard and its trees, nor is its roof)
	float room = 1.3;
	if (at.y > (lying ? top - 0.8 : top + 0.05) || at.y < (lying ? 1.2 : 0.04) || s < -room || s > deep.y + room
			|| t * along.w < -room || (t - 1.0) * along.w > room) discard;
	float up = max(0.0, at.y - 0.05);
	float floors = up < ground ? up / ground : 1.0 + (up - ground) / storey;
	float f = min(floors, rows - 0.001);
	vec2 uv = vec2(clamp(t, 0.0, 0.9999), (floor(f) + 0.5) / rows);
	vec4 what = textureLod(pieces, uv, 0.0);
	int kind = int(what.r * 255.0 + 0.5);
	int piece = int(what.g * 255.0 + 0.5) + 256 * int(what.b * 255.0 + 0.5);
	bool chosen = piece > 0 && piece == picked;
	bool lit = chosen || (piece > 0 && piece == hot);
	if (kind == 0 || (!all && !lit)) discard;
	vec3 c = textureLod(tints, uv, 0.0).rgb;
	// a hatch is drawn on the page, as on a drawing: the same weight near or far
	vec2 px = SCREEN_UV * page;
	float one = smoothstep(0.70, 0.84, abs(fract((px.x + px.y) / 8.0) - 0.5) * 2.0);
	float two = smoothstep(0.70, 0.84, abs(fract((px.x - px.y) / 8.0) - 0.5) * 2.0);
	float a = 0.80;
	if (kind == 2) { c = mix(pale, line, one); a = mix(0.72, 0.92, one); }
	else if (kind == 3) { c = mix(pale, c, max(one, two)); a = mix(0.72, 0.95, max(one, two)); }
	else if (kind == 4) { c = mix(pale, line, one * two); a = mix(0.72, 0.95, one * two); }
	else if (kind == 5) { c = mix(pale, c, one); a = mix(0.70, 0.95, one); }
	else if (kind == 6) { c = pale; a = 0.74; }
	// the building's own light and shade stays: windows, ribs and shadows read through the colour
	float light = dot(textureLod(seen, SCREEN_UV, 0.0).rgb, vec3(0.2126, 0.7152, 0.0722));
	float shade = smoothstep(0.0, kind == 1 ? 0.62 : 0.56, sqrt(max(light, 0.0)));
	// (a pale colour is so much brighter before the camera's tone curve that it takes far more to darken it)
	c *= kind == 1 ? mix(0.42, 1.12, shade) : pow(mix(0.15, 1.0, shade), 2.5);
	if (lying) a *= 0.7;
	else {
		// the floors, ruled on the walls (not along the pavement or the parapet, and not where they would run together)
		float high = f < 1.0 ? ground : storey;
		float e = fract(floors);
		float gap = min(e, 1.0 - e) * high;
		float wide = length(vec2(dFdx(at.y), dFdy(at.y)));
		float rule = (1.0 - smoothstep(0.05, 0.05 + max(0.11, wide), gap)) * (1.0 - smoothstep(0.12, 0.3, wide / storey));
		if (f < 0.5 || at.y > top - 0.5 * storey) rule = 0.0;
		c *= 1.0 - 0.5 * rule;
	}
	if (lit) { c = mix(c, vec3(1.0), kind == 1 ? 0.10 : 0.0); a = min(0.97, a + (kind != 1 ? 0.06 : chosen ? 0.16 : 0.12)); }
	else if (picked > 0) a *= 0.36;
	ALBEDO = c;
	ALPHA = a;
}
"""

var paint := ShaderMaterial.new()
var all := false                 # every lease shows, not only the lit ones
var rows := 0
var ground := 3.55
var storey := 3.55
var top := 3.55
var along := Vector4(1, 0, 0, 1)
var _key := ""
var _count := 0
var _high := 3.55
var _eaves := 0.0
var _pieces: Image
var _from: Array = []            # the meshes the pointer can land on ...
var _solid: Array = []           # ... as [TriangleMesh, the way into it], made when it first asks

func _init() -> void:
	var quad := QuadMesh.new()
	quad.size = Vector2(2, 2)
	mesh = quad
	paint.shader = Shader.new()
	paint.shader.code = CODE
	paint.render_priority = 100
	material_override = paint
	cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	gi_mode = GeometryInstance3D.GI_MODE_DISABLED
	custom_aabb = AABB(Vector3.ONE * -1e5, Vector3.ONE * 2e5)
	hide()

# The building it is laid on: its design ("" for an older wall), how many floors and metres it goes up to its roof, its
# outlines on the ground (city metres), the meshes the pointer can land on, and the roof over a design's top floor where it
# climbs higher than its count of floors says (Garden steps): those above the count go with the last one.
func stand(key: String, floors: int, high: float, rings: Array, parts: Array, eaves := 0.0) -> void:
	_key = key
	_count = floors
	_high = high
	_eaves = eaves
	_from = parts
	_solid.clear()
	var long := Vector2.RIGHT
	var best := 0.0
	for ring in rings:
		for i in ring.size():
			var e: Vector2 = ring[i] - ring[i - 1]
			if e.length() > best:
				best = e.length()
				long = e / best
	var a := Vector2.INF
	var b := -Vector2.INF
	for ring in rings:
		for p in ring:
			var q := Vector2(p.dot(long), p.dot(Vector2(-long.y, long.x)))
			a = a.min(q)
			b = b.max(q)
	along = Vector4(long.x, long.y, a.x, maxf(0.5, b.x - a.x))
	paint.set_shader_parameter("along", along)
	paint.set_shader_parameter("deep", Vector2(a.y, b.y - a.y))
	_floors()

func _floors() -> void:
	if rows < 1: return
	if _key != "" and rows == _count:
		var own: Array = FLOORS.get(_key, [3.55, 3.55])
		storey = own[1]
		ground = own[0] if own[0] > 0.0 else maxf(2.8, _eaves - storey * (rows - 1))
		if _key == "precast": ground += clampf(_high - ground - storey * (rows - 1), 0.0, 4.0)     # (a tall lobby, a floor left open)
		top = maxf(_eaves, ground + storey * (rows - 1))
	else:      # an older wall, or a table with another number of floors: its height shared out evenly
		storey = _high / rows
		ground = storey
		top = _high
	paint.set_shader_parameter("ground", ground)
	paint.set_shader_parameter("storey", storey)
	paint.set_shader_parameter("top", top)

# The page's table. Without one the walls are bare.
func lay(table) -> void:
	visible = table is Dictionary and int(table.get("n", 0)) > 0
	if not visible: return
	rows = clampi(int(table.n), 1, 512)
	all = bool(table.get("all", true))
	var tints := Image.create_empty(WIDE, rows, false, Image.FORMAT_RGBAH)
	_pieces = Image.create_empty(WIDE, rows, false, Image.FORMAT_RGBA8)
	for s in table.segs:
		var box := Rect2i(int(s[1]), int(s[0]), int(s[2]) - int(s[1]), 1)
		tints.fill_rect(box, lamp(Color(str(s[3]))))
		_pieces.fill_rect(box, Color8(int(s[4]), int(s[5]) & 255, int(s[5]) >> 8))
	paint.set_shader_parameter("tints", ImageTexture.create_from_image(tints))
	paint.set_shader_parameter("pieces", ImageTexture.create_from_image(_pieces))
	paint.set_shader_parameter("rows", float(rows))
	paint.set_shader_parameter("all", all)
	for k in ["line", "pale"]:
		var c := lamp(Color(str(table[k])))
		paint.set_shader_parameter(k, Vector3(c.r, c.g, c.b))
	_floors()

func light(hot: int, picked: int, page: Vector2) -> void:
	paint.set_shader_parameter("hot", hot)
	paint.set_shader_parameter("picked", picked)
	paint.set_shader_parameter("page", page)

# The piece under a place in the picture (0 to 1 across and down), 0 for none.
func under(camera: Camera3D, spot: Vector2, size: Vector2) -> int:
	if not visible: return 0
	if _solid.is_empty():
		for m in _from:
			if is_instance_valid(m) and m.mesh != null and m.mesh.get_surface_count() > 0:
				var solid: TriangleMesh = m.mesh.generate_triangle_mesh()
				if solid: _solid.append([solid, m.global_transform.affine_inverse()])
	var eye := camera.project_ray_origin(spot * size)
	var way := camera.project_ray_normal(spot * size)
	var hit := Vector3.INF
	for s in _solid:
		var there: Transform3D = s[1]
		var got: Dictionary = s[0].intersect_ray(there * eye, there.basis * way)
		if got.is_empty(): continue
		var p: Vector3 = there.affine_inverse() * got.position
		if not hit.is_finite() or eye.distance_squared_to(p) < eye.distance_squared_to(hit): hit = p
	return piece(hit)

# The piece a place on the building belongs to.
func piece(p: Vector3) -> int:
	if not p.is_finite() or p.y > top + 0.4 or p.y < 0.04: return 0
	var row := 0 if p.y - 0.05 < ground else 1 + int((p.y - 0.05 - ground) / storey)
	var t := (p.x * along.x - p.z * along.y - along.z) / along.w
	var c := _pieces.get_pixel(clampi(int(t * WIDE), 0, WIDE - 1), clampi(row, 0, rows - 1))
	return c.g8 + 256 * c.b8 if c.r8 > 0 else 0

# The light in the scene that leaves the camera as this colour of the page. The camera's tone curve is AgX (Godot 4.8: white
# 16.29, contrast 1.25): three greys are left alone and strong colours fade, so a colour painted as it is would not be the
# legend's. This runs the curve backwards.
static var _lamps := {}
static func lamp(c: Color) -> Color:
	if _lamps.has(c): return _lamps[c]
	var q := c.srgb_to_linear()
	var v := [0.57087 * q.r + 0.37761 * q.g + 0.0516 * q.b, 0.13064 * q.r + 0.84293 * q.g + 0.02642 * q.b, 0.08908 * q.r + 0.18741 * q.g + 0.72346 * q.b]
	for i in 3:
		var lo := 0.0
		var hi := 16.0
		for k in 28:
			var mid := (lo + hi) * 0.5
			if _curve(mid) < v[i]: lo = mid
			else: hi = mid
		v[i] = lo
	var out := Color(maxf(0.0, 2.11411 * v[0] - 1.02722 * v[1] - 0.08706 * v[2]), maxf(0.0, -0.37052 * v[0] + 1.55299 * v[1] - 0.18243 * v[2]),
		maxf(0.0, -0.16595 * v[0] - 0.25476 * v[1] + 1.42078 * v[2]))
	_lamps[c] = out
	return out

static func _curve(x: float) -> float:
	const MID := 0.18
	const CONTRAST := 1.25
	var toe := (1.0 / MID - 1.0) * pow(MID, CONTRAST)
	var under := pow(x, CONTRAST)
	if x < MID: return under / (under + toe)
	var foot := pow(MID, CONTRAST) + toe
	var slope := CONTRAST * pow(MID, CONTRAST - 1.0) * toe / (foot * foot)
	var room := 1.0 - MID
	var white := (16.29 - MID) * (16.29 - MID) / room * slope
	var s := slope * (x - MID)
	return minf(1.0, s * (1.0 + s / white) / (1.0 + s / room) + MID)

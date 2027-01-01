# THE AIR BETWEEN HERE AND THERE (photo_look.gd, part "air"). Once everything solid is drawn, one pass over the picture looks how
# far off each pixel is, takes away what so much air swallows of its light and adds what the air itself sends to the eye
# (city_air.gdshaderinc). It stands in for the engine's fog, which has one colour for all directions, and for the volumetric fog.
extends CompositorEffect

const HAZE_HEIGHT := 1200.0      # metres over which the haze thins to a third
const GLSL := """#version 450
layout(local_size_x = 8, local_size_y = 8) in;
layout(rgba16f, set = 0, binding = 0) uniform restrict image2D picture;
layout(set = 0, binding = 1) uniform sampler2D depth;
layout(push_constant, std430) uniform P {
	vec4 right;      // what a picture's half width is at one metre; w how far off a pixel of depth 1 would be
	vec4 up;         // its half height; w what the depth of something endlessly far lacks to 0
	vec4 ahead;      // w how high the eye is
	vec4 sun;        // towards it; w the share of green light lost a metre at the ground
	vec4 beam;       // the lights of the air; w the picture's width
	vec4 low;        // w its height
	vec4 level;      // w how clear the air is
	vec4 side;       // w what the air takes as far as the nearest ground: that much is left out (CLEARED, below)
} p;
%s
void main() {
	ivec2 at = ivec2(gl_GlobalInvocationID.xy);
	vec2 size = vec2(p.beam.w, p.low.w);
	if (at.x >= int(size.x) || at.y >= int(size.y)) return;
	float d = texelFetch(depth, at, 0).r;
	vec2 s = (vec2(at) + 0.5) / size * 2.0 - 1.0;
	vec3 ray = p.ahead.xyz + s.x * p.right.xyz - s.y * p.up.xyz;
	float slant = length(ray);
	vec3 v = ray / slant;
	float far = p.right.w / (d + p.up.w) * slant;
	if (d <= 0.0) {
		// the sky has its own light; below the horizon it draws the sea and the land past the camera's reach
		if (v.y > -0.002) return;
		far = min(p.ahead.w / -v.y, 60000.0);
	}
	float a = exp(-p.ahead.w / %f);
	float fall = -v.y * far / %f;
	float thick = max(p.sun.w * far * (abs(fall) > 0.001 ? a * (exp(fall) - 1.0) / fall : a) - p.side.w, 0.0);
	vec3 left = exp(-thick * air_takes(p.level.w));
	vec4 c = imageLoad(picture, at);
	c.rgb = c.rgb * left + air_glow(v, p.sun.xyz, p.beam.rgb, p.low.rgb, p.level.rgb, p.side.rgb, p.level.w) * (1.0 - left);
	imageStore(picture, at, c);
}
"""

var _rd: RenderingDevice
var _shader := RID()
var _pipeline := RID()
var _nearest := RID()
var _air := PackedFloat32Array()


static func possible() -> bool:
	return RenderingServer.get_rendering_device() != null


func _init() -> void:
	effect_callback_type = EFFECT_CALLBACK_TYPE_PRE_TRANSPARENT
	RenderingServer.call_on_render_thread(_build)


func _notification(what: int) -> void:
	if what == NOTIFICATION_PREDELETE:
		for r in [_shader, _nearest]:
			if r.is_valid(): RenderingServer.free_rid(r)      # (the pipeline goes with its shader)


func _build() -> void:
	_rd = RenderingServer.get_rendering_device()
	if _rd == null: return
	var source := RDShaderSource.new()
	source.source_compute = GLSL % [(load("res://city_air.gdshaderinc") as ShaderInclude).code, HAZE_HEIGHT, HAZE_HEIGHT]
	var made := _rd.shader_compile_spirv_from_source(source)
	if made.compile_error_compute != "":
		push_error("city_air: " + made.compile_error_compute)
		return
	_shader = _rd.shader_create_from_spirv(made)
	_pipeline = _rd.compute_pipeline_create(_shader)
	_nearest = _rd.sampler_create(RDSamplerState.new())


# A photographer who takes a city from the air sets the black of the picture by the blocks in front, which takes the haze before
# them off the whole of it: in 12 daylight photos from 900 m the darkest twentieth of the nearest blocks has the code 5 to 20 of
# 255, 4 to 5 km off 22 to 101. Haze laid from the eye on gave the nearest 40 to 50. So it begins at the nearest ground in the
# picture (as if that much of it were taken off and the rest brought back to its light). Along a street that is a few metres.
const CLEARED := 0.9

# how far off that is: `ahead` the way the camera looks, `up` half the picture's height at one metre. Level or up from a roof there is
# hardly any ground to be seen: it stays at 3.3 times the eye's height, or the haze would draw back to the horizon and then snap on.
static func nearest_ground(height: float, ahead: Vector3, up: Vector3) -> float:
	if height <= 0.5: return 0.0
	var low := ahead - up
	var down := 1.0 if -ahead.y > cos(atan(up.length())) else -low.y / low.length()      # (1: it sees what lies straight below)
	return height / maxf(down, 0.3)


# `lost` the share of light the air takes a metre, at the ground (photo_look.gd)
func light(day: Dictionary, lost: float) -> void:
	var a := PackedFloat32Array([day.dir.x, day.dir.y, day.dir.z, lost])
	for c: Vector3 in [day.sun * 0.25, day.low, day.level, day.side]: a.append_array([c.x, c.y, c.z, 0.0])
	a[15] = day.clear
	RenderingServer.call_on_render_thread(func(): _air = a)


func _render_callback(_when: int, data: RenderData) -> void:
	var buffers := data.get_render_scene_buffers() as RenderSceneBuffersRD
	if buffers == null or not _pipeline.is_valid() or _air.is_empty(): return
	var size := buffers.get_internal_size()
	if size.x == 0 or size.y == 0: return
	var eye := data.get_render_scene_data().get_cam_transform()
	# The lens as the card has it, so its height may point down and the depth it writes runs from 1 at the near plane to 0 far off
	# (get_z_near and get_viewport_half_extents read a plain lens: of this one they make nonsense).
	var lens := data.get_render_scene_data().get_cam_projection()
	var r := eye.basis.x / lens.x.x
	var u := eye.basis.y / absf(lens.y.y)
	var f := -eye.basis.z
	var push := PackedFloat32Array([r.x, r.y, r.z, lens.w.z, u.x, u.y, u.z, lens.z.z, f.x, f.y, f.z, maxf(eye.origin.y, 0.5)])
	push.append_array(_air)
	push[19] = size.x
	push[23] = size.y
	push[31] = CLEARED * _air[3] * nearest_ground(eye.origin.y, f, u) * (1.0 - exp(-push[11] / HAZE_HEIGHT)) * HAZE_HEIGHT / push[11]
	var picture := RDUniform.new()
	picture.uniform_type = RenderingDevice.UNIFORM_TYPE_IMAGE
	picture.binding = 0
	picture.add_id(buffers.get_color_layer(0))
	var depth := RDUniform.new()
	depth.uniform_type = RenderingDevice.UNIFORM_TYPE_SAMPLER_WITH_TEXTURE
	depth.binding = 1
	depth.add_id(_nearest)
	depth.add_id(buffers.get_depth_layer(0))
	var bytes := push.to_byte_array()
	var list := _rd.compute_list_begin()
	_rd.compute_list_bind_compute_pipeline(list, _pipeline)
	_rd.compute_list_bind_uniform_set(list, UniformSetCacheRD.get_cache(_shader, 0, [picture, depth]), 0)
	_rd.compute_list_set_push_constant(list, bytes, bytes.size())
	_rd.compute_list_dispatch(list, ceili(size.x / 8.0), ceili(size.y / 8.0), 1)
	_rd.compute_list_end()

// The trees' bark. It is the engine's own standard material, its photo laid on from three sides in the town's metres, written
// out here so that the wood can bend with its leaves (tree_form.gdshaderinc). With the photographic look off it gives the same
// picture as that material did, to the pixel.
shader_type spatial;
render_mode blend_mix, depth_draw_opaque, cull_back, diffuse_burley, specular_schlick_ggx;
#include "res://city_light.gdshaderinc"
#include "res://tree_form.gdshaderinc"
global uniform vec4 photo_look;

uniform vec4 albedo : source_color = vec4(1.0);
uniform sampler2D texture_albedo : source_color, filter_linear_mipmap_anisotropic, repeat_enable;
uniform sampler2D texture_normal : hint_normal, filter_linear_mipmap_anisotropic, repeat_enable;
uniform float roughness = 0.85;
uniform float per_metre = 1.0;      // how often the photo repeats in a metre

varying vec3 pos;
varying vec3 side;

void vertex() {
	if (photo_look.x > 0.5) { VERTEX = tree_bend(VERTEX, MODEL_MATRIX[3].xz); }
	vec3 normal = MODEL_NORMAL_MATRIX * NORMAL;
	TANGENT = vec3(0.0, 0.0, -1.0) * abs(normal.x);
	TANGENT += vec3(1.0, 0.0, 0.0) * abs(normal.y);
	TANGENT += vec3(1.0, 0.0, 0.0) * abs(normal.z);
	TANGENT = inverse(MODEL_NORMAL_MATRIX) * normalize(TANGENT);
	BINORMAL = vec3(0.0, 1.0, 0.0) * abs(normal.x);
	BINORMAL += vec3(0.0, 0.0, -1.0) * abs(normal.y);
	BINORMAL += vec3(0.0, 1.0, 0.0) * abs(normal.z);
	BINORMAL = inverse(MODEL_NORMAL_MATRIX) * normalize(BINORMAL);
	side = abs(normal);
	pos = (MODEL_MATRIX * vec4(VERTEX, 1.0)).xyz * vec3(per_metre);
	side /= dot(side, vec3(1.0));
	pos *= vec3(1.0, -1.0, 1.0);
}

vec4 three_sides(sampler2D tex) {
	vec4 samp = vec4(0.0);
	samp += texture(tex, pos.xy) * side.z;
	samp += texture(tex, pos.xz) * side.y;
	samp += texture(tex, pos.zy * vec2(-1.0, 1.0)) * side.x;
	return samp;
}

void fragment() {
	ALBEDO = albedo.rgb * three_sides(texture_albedo).rgb;
	METALLIC = 0.0;
	SPECULAR = 0.5;
	ROUGHNESS = roughness;
	NORMAL_MAP = three_sides(texture_normal).rgb;
	NORMAL_MAP_DEPTH = 1.0;
	// (the shade of its own spot, where the look has it; else the engine's fill, as before)
	IRRADIANCE = photo_look.x > 0.5 ? city_shade(VERTEX, NORMAL, INV_VIEW_MATRIX) : vec4(0.0);
}

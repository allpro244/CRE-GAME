// The Blender kit's props (world.gd _kit_materials: tanks, bulkheads, RTUs, fire escapes, stoops,
// chimneys, balconies): a flat colour or a world-triplanar texture, and light's snow on whatever
// faces up. One shader for every kit material so the MultiMeshes share their pipelines.
shader_type spatial;
#include "res://city_light.gdshaderinc"
#include "res://snow.gdshaderinc"

uniform vec4 tint : source_color = vec4(1.0);
uniform bool textured = false;
uniform sampler2D diff : source_color, filter_linear_mipmap_anisotropic, repeat_enable;
uniform sampler2D arm : filter_linear_mipmap, repeat_enable;
uniform float scale_m = 2.0;
uniform float rough = 0.8;
uniform float metal = 0.0;
uniform bool vcol = false;

varying vec3 wp;
varying vec3 wn;

void vertex() {
	wp = (MODEL_MATRIX * vec4(VERTEX, 1.0)).xyz;
	wn = normalize((MODEL_MATRIX * vec4(NORMAL, 0.0)).xyz);
}

vec3 tw(vec3 n) {
	vec3 b = pow(abs(n), vec3(4.0));
	return b / (b.x + b.y + b.z);
}

void fragment() {
	vec3 a = tint.rgb;
	float r = rough;
	float ao = 1.0;
	if (textured) {
		vec3 b = tw(wn);
		vec3 p = wp / scale_m;
		a *= texture(diff, p.zy).rgb * b.x + texture(diff, p.xz).rgb * b.y + texture(diff, p.xy).rgb * b.z;
		vec3 o = texture(arm, p.zy).rgb * b.x + texture(arm, p.xz).rgb * b.y + texture(arm, p.xy).rgb * b.z;
		r = o.g; ao = o.r;
	}
	if (vcol) a *= COLOR.rgb;
	ALBEDO = a;
	ROUGHNESS = r;
	METALLIC = metal;
	AO = ao;
	city_snow_apply(ALBEDO, ROUGHNESS, NORMAL, INV_VIEW_MATRIX, MODEL_MATRIX, VERTEX);
	mat4 lit = city_lit(VERTEX, NORMAL, VIEW, INV_VIEW_MATRIX, ROUGHNESS, METALLIC, AO);
	IRRADIANCE = lit[0];
	RADIANCE = lit[1];
}

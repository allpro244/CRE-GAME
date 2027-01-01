// The plain colours of the street kit (blender/street_kit.py), all in one surface: a bench or a newsstand is one draw call,
// not one for each of its colours. streets.gd _merged writes them: COLOR.rgb the colour (as the screen has it, or the dark ones
// would step), COLOR.a the roughness, UV.x the metal, UV.y which of a few liveries the piece wears by where it stands (0: its own).
shader_type spatial;
#include "res://city_light.gdshaderinc"
render_mode cull_disabled;

varying flat vec3 livery;

const vec3 CLOTH[4] = vec3[](vec3(0.74, 0.68, 0.53), vec3(0.36, 0.045, 0.04), vec3(0.035, 0.13, 0.075), vec3(0.03, 0.065, 0.17));
const vec3 CHAIR[4] = vec3[](vec3(0.03, 0.12, 0.07), vec3(0.42, 0.035, 0.03), vec3(0.5, 0.47, 0.4), vec3(0.03, 0.03, 0.032));

void vertex() {
	vec3 c = COLOR.rgb;
	livery = mix(c / 12.92, pow((c + 0.055) / 1.055, vec3(2.4)), step(0.04045, c));
	if (UV.y > 0.5) {
		// (one livery to 45 m: the tables of one plaza belong together)
		vec2 at = floor(MODEL_MATRIX[3].xz / 45.0);
		int pick = int(fract(sin(dot(at, vec2(12.9898, 78.233))) * 43758.5453) * 3.999);
		livery = UV.y > 2.5 ? CHAIR[pick] : (UV.y > 1.5 ? CLOTH[pick] * 0.55 : CLOTH[pick]);
	}
}

void fragment() {
	ALBEDO = livery;
	ROUGHNESS = COLOR.a;
	METALLIC = UV.x;
	mat4 lit = city_lit(VERTEX, NORMAL, VIEW, INV_VIEW_MATRIX, ROUGHNESS, METALLIC, 1.0);
	IRRADIANCE = lit[0];
	RADIANCE = lit[1];
}

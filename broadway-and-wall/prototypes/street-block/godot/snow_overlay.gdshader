// A snow layer drawn over a StandardMaterial3D as its next pass (atmosphere.gd puts it on
// the roofs). The same snow as snow.gdshaderinc; transparent where there is none.
shader_type spatial;
render_mode blend_mix, depth_draw_never, cull_back;
#include "res://snow.gdshaderinc"

void vertex() {
	VERTEX += NORMAL * 0.03;   // a hair above the surface, so it never fights it for depth
}

void fragment() {
	vec3 n_world = normalize((INV_VIEW_MATRIX * vec4(NORMAL, 0.0)).xyz);
	vec3 w = (INV_VIEW_MATRIX * vec4(VERTEX, 1.0)).xyz;
	float s = city_snow_amount(n_world, w);
	ALBEDO = vec3(0.86, 0.88, 0.92);
	ROUGHNESS = 0.75;
	ALPHA = s;
}

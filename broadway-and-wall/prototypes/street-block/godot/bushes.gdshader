// The leaves round a garden's shrub (bushes.gd): the library's own leafy face (mason.gdshader, wall_look.gdshaderinc), a little
// further out than its flat sides, and ragged where one sees it from the edge. The photographic look on High and up; else nothing.
shader_type spatial;
#include "res://city_light.gdshaderinc"
#include "res://day_light.gdshaderinc"
render_mode cull_back;
#include "res://snow.gdshaderinc"
global uniform vec4 photo_look;
#include "res://wall_look.gdshaderinc"
global uniform float pixel_share;   // how much of a drawn pixel the picture resolves (city.gd _pixel_share)
uniform vec3 kinds[128];            // as in mason.gdshader
varying flat vec3 v_kind;
varying flat float v_own;
varying vec3 w_p;
varying vec3 w_n;

void vertex() {
	v_kind = kinds[clamp(int(round(COLOR.a * 255.0)), 0, 127)];
	COLOR.rgb = mix(COLOR.rgb / 12.92, pow((COLOR.rgb + 0.055) / 1.055, vec3(2.4)), step(vec3(0.04045), COLOR.rgb));
	v_own = fract(dot(COLOR.rgb, vec3(97.0, 57.0, 131.0)));
	// 3 to 9 cm out, no two corners alike: no shrub is a turned ball
	vec3 dice = wall_dice(floor(VERTEX.xz * 40.0 + 0.5) + floor(VERTEX.y * 40.0 + 0.5) * vec2(7.0, 13.0));
	VERTEX += NORMAL * (0.03 + 0.06 * dice.x);
	w_p = (MODEL_MATRIX * vec4(VERTEX, 1.0)).xyz;
	w_n = (MODEL_MATRIX * vec4(NORMAL, 0.0)).xyz;
	if (photo_look.x > 0.5) COLOR.rgb = wall_paint(COLOR.rgb, v_kind, abs(w_n.y) < 0.72);
	if (photo_look.x < 0.75) VERTEX = vec3(0.0);
}

void fragment() {
	vec3 n = normalize(w_n);
	bool lies = abs(n.y) > 0.72;
	vec3 px = pixel_share * dFdx(w_p), py = pixel_share * dFdy(w_p);
	// (shaded round, it is measured along the nearer axis of the map: mason.gdshader)
	vec2 line = abs(n.x) > abs(n.z) ? vec2(0.0, sign(n.x)) : vec2(-sign(n.z), 0.0);
	vec2 u = lies ? w_p.xz : vec2(dot(w_p.xz, line), w_p.y);
	vec2 wide = lies ? vec2(length(vec2(px.x, py.x)), length(vec2(px.z, py.z))) : vec2(length(vec2(dot(px.xz, line), dot(py.xz, line))), length(vec2(px.y, py.y)));
	float f = max(length(px), length(py));
	// Leaves of 5 cm stand out past its edge, each by its own length: seen from the side a shrub thins out into them. (A cell is never
	// under two pixels.)
	float cell = 0.05 * exp2(ceil(log2(max(f * 40.0, 1.0))));
	vec3 side = w_p / cell;
	vec3 own = wall_dice(floor(side.xz + side.y * vec2(0.31, -0.27)) + floor(side.y) * vec2(17.0, 5.0));
	float facing = abs(dot(NORMAL, VIEW));
	bool gone = facing < 0.12 + 0.42 * own.x;
	vec3 alb = COLOR.rgb;
	float rough = v_kind.x;
	vec2 lean = wall_face(u, wide, v_kind, v_own, alb, rough);
	vec3 turn = lies ? vec3(lean.x, 0.0, lean.y) : vec3(line.x * lean.x, lean.y, line.y * lean.x);
	NORMAL = normalize(NORMAL + (VIEW_MATRIX * vec4(turn, 0.0)).xyz);
	ALBEDO = alb;
	ROUGHNESS = rough;
	SPECULAR = 0.5;
	city_snow_apply(ALBEDO, ROUGHNESS, NORMAL, INV_VIEW_MATRIX, MODEL_MATRIX, VERTEX);
	mat4 lit = city_lit(VERTEX, NORMAL, VIEW, INV_VIEW_MATRIX, ROUGHNESS, 0.0, 1.0);
	IRRADIANCE = lit[0];
	RADIANCE = lit[1];
	if (gone) discard;      // (last: further up it makes the whole shader several times as dear)
}

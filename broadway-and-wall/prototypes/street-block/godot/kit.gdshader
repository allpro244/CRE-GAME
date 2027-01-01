// The Blender kit's props (world.gd _kit_materials: tanks, bulkheads, RTUs, fire escapes, stoops,
// chimneys, balconies): a flat colour or a world-triplanar texture, and light's snow on whatever
// faces up. One shader for every kit material so the MultiMeshes share their pipelines. The town's plain materials use it too
// (world.gd _std, _flat: kerbs, copings, cornices, quay walls), with the photo's relief and one roughness.
shader_type spatial;
#include "res://city_light.gdshaderinc"
#include "res://snow.gdshaderinc"
global uniform vec4 photo_look;       // (in the photographic look snow lies on all of them)
global uniform float pixel_share;     // how much of a drawn pixel the picture resolves (city.gd _pixel_share)
#include "res://wall_look.gdshaderinc"
#ifdef TREE      // (the trees' bark: streets.gd _bark)
#include "res://tree_form.gdshaderinc"
#endif

uniform vec4 tint : source_color = vec4(1.0);
uniform bool textured = false;
uniform sampler2D diff : source_color, filter_linear_mipmap_anisotropic, repeat_enable;
uniform sampler2D arm : filter_linear_mipmap, repeat_enable;
uniform float scale_m = 2.0;
uniform float rough = 0.8;
uniform float metal = 0.0;
uniform bool vcol = false;
uniform bool relief = false;
uniform sampler2D nor : filter_linear_mipmap_anisotropic, repeat_enable;
uniform bool snowy = true;
uniform vec3 photo_tint = vec3(1.0);  // what it is corrected by in the photographic look (photo_look.gd stone, paint)
uniform bool stone = false;           // the colors its corners bring are stone's (world.gd _own)

varying flat float v_batch;           // from which mix this piece was cast
varying vec3 wp;
varying vec3 wn;
#ifdef TREE
global uniform float city_season;
varying float among_leaves;
#endif

void vertex() {
#ifdef TREE
	// the wood bends with its leaves, and they shade it
	among_leaves = 1.0;
	if (photo_look.x > 0.5) {
		vec4 form;
		vec4 hue;
		tree_dice(MODEL_MATRIX[3].xz, form, hue);
		among_leaves = tree_wood(VERTEX, hue, city_season);
		float age = tree_grown(form, hue, COLOR.a);
		float carried = tree_carried(age, VERTEX.y) / length(MODEL_MATRIX[1].xyz);
		VERTEX = tree_bend(VERTEX, form, hue) * age;
		VERTEX.y += carried;
	}
#endif
	wp = (MODEL_MATRIX * vec4(VERTEX, 1.0)).xyz;
	wn = normalize((MODEL_MATRIX * vec4(NORMAL, 0.0)).xyz);
	v_batch = stone ? csn_hash(floor(MODEL_MATRIX[3].xz * 4.0) + floor(MODEL_MATRIX[3].y)) - 0.5 : 0.0;
	// (cornices, courses and copings of the older buildings: the same stone as their walls)
	if (photo_look.x > 0.5 && vcol && (relief || stone)) COLOR.rgb = wall_paint(COLOR.rgb, vec3(0.85, 0.0, 2.0), true);
}

vec3 tw(vec3 n) {
#ifdef PLAIN
	vec3 b = abs(n);
#else
	vec3 b = pow(abs(n), vec3(4.0));
#endif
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
		if (relief) {
			vec2 x = texture(nor, p.zy).xy * 2.0 - 1.0;
			vec2 y = texture(nor, p.xz).xy * 2.0 - 1.0;
			vec2 z = texture(nor, p.xy).xy * 2.0 - 1.0;
			vec3 up = b.x * vec3(0.0, -x.y, x.x) + b.y * vec3(y.x, 0.0, -y.y) + b.z * vec3(z.x, -z.y, 0.0);
			NORMAL = normalize((VIEW_MATRIX * vec4(normalize(wn) + up, 0.0)).xyz);
		} else {
			vec3 o = texture(arm, p.zy).rgb * b.x + texture(arm, p.xz).rgb * b.y + texture(arm, p.xy).rgb * b.z;
			r = o.g; ao = o.r;
		}
	}
#ifdef TREE
	a *= among_leaves;
#endif
	if (vcol) a *= COLOR.rgb;
	if (stone && photo_look.x > 0.75 && abs(wn.y) < 0.72) {
		// Cast stone in the photographic look: an open joint at every floor, where one piece stands on the next, each piece from
		// a mix of its own, in it three courses with a fine joint between them, and the grain of the casting. The side screens of
		// stacked balconies were one bare sheet 23 m high.
		vec2 u = vec2(dot(wp.xz, normalize(vec2(-wn.z, wn.x))), wp.y);
		float f = max(0.7 * pixel_share * length(fwidth(wp)), 0.0004);
		float tone = 0.07 * v_batch + 0.07 * (csn_noise(u * vec2(0.17, 0.23) + 3.7) - 0.5) + 0.32 * wall_sand(u, f);
		if (f < 0.4) {
			float courses = 1.0 - smoothstep(0.2, 0.4, f);
			tone += courses * (0.15 * (csn_noise(u * vec2(1.4, 2.1) + 5.0) - 0.5) + 0.13 * (csn_hash(vec2(floor(wp.y / 1.18333), 61.0 * v_batch)) - 0.5));
		}
		a *= 1.0 + tone;
		float lines = 1.0 - smoothstep(0.05, 0.16, f);
		if (lines > 0.0) a *= 1.0 - lines * max(0.55 * wall_joint(wp.y, 3.55, 0.014, f).x, 0.40 * wall_joint(wp.y, 1.18333, 0.008, f).x);
	}
	if (photo_look.x > 0.5) {
		if (!vcol || COLOR.a > 0.1) a *= photo_tint;      // (world.gd _row_windows: a paint that makes up for its picture itself)
		r = min(r, 0.85);      // stone, concrete and brick are matt, not chalk
	}
	ALBEDO = a;
	ROUGHNESS = r;
	METALLIC = metal;
	AO = ao;
	if (snowy || photo_look.x > 0.5) city_snow_apply(ALBEDO, ROUGHNESS, NORMAL, INV_VIEW_MATRIX, MODEL_MATRIX, VERTEX);
	mat4 lit = city_lit(VERTEX, NORMAL, VIEW, INV_VIEW_MATRIX, ROUGHNESS, METALLIC, AO);
	IRRADIANCE = lit[0];
	RADIANCE = lit[1];
}

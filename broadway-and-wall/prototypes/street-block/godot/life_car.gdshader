// The parked cars (streets.gd) and the line-up (car_lineup.gd): one material for every model (the moving ones: life_flow.gdshader). The mesh's vertex colour says what
// each part is (blender/life_kit.py): alpha 1 paint, 0.75 glass, 0.5 headlamp, 0.25 tail lamp,
// 0 matte. INSTANCE_CUSTOM.rgb = this car's paint, .a = 1 while it is braking.
shader_type spatial;
#include "res://city_light.gdshaderinc"
#include "res://day_light.gdshaderinc"
render_mode cull_back;

#include "res://life_vehicle.gdshaderinc"
#include "res://car_under.gdshaderinc"
global uniform float city_snow;
global uniform float city_wet;
varying vec4 vc;
varying vec3 mp;
varying vec3 mn;
varying vec2 marks;          // (the gaps between its panels, and letters: life_vehicle.gdshaderinc)
varying flat vec3 eye_in;    // the eye, in the car's own metres
varying vec4 ic;
varying flat float toned;
varying flat float own;      // (drive.gd works out the same for the one that is driven)
varying flat vec2 ahead;     // the way it points, in the world

void vertex() {
	vc = COLOR;
	vec3 n = NORMAL;
	VERTEX = no_sign(pedal(VERTEX, n, UV, TIME * 5.0), UV, INSTANCE_CUSTOM.rgb);
	bool sheet = photo_look.x > 0.75 && under_near(CAMERA_POSITION_WORLD, MODEL_MATRIX[3].xyz);      // (the shade under it is car_shade.gdshader's)
	// (custom .a up to 0.24: the tone of the road a parked car stands on: streets.gd _tone_of)
	toned = photo_look.x > 0.75 && INSTANCE_CUSTOM.a > 0.01 && INSTANCE_CUSTOM.a < 0.25 ? 1.0 - smoothstep(0.0, 0.25, max(city_wet, city_snow)) : 0.0;
	if (is_ground(vc)) VERTEX = photo_look.x < 0.5 || sheet ? vec3(0.0, 0.5, 0.0) : VERTEX + vec3(sign(VERTEX.x) * WIDE.x, 0.0, sign(VERTEX.z) * WIDE.y) * spread(toned);
	mp = VERTEX;
	mn = n;
	marks = UV;
	NORMAL = photo_swell(vc.a, mp, n, UV.x);
	eye_in = (CAMERA_POSITION_WORLD - MODEL_MATRIX[3].xyz) * mat3(MODEL_MATRIX);
	ic = INSTANCE_CUSTOM;
	own = fract(round(dot(MODEL_MATRIX[3].xz, vec2(0.317, 0.731)) * 64.0) / 64.0);      // (in steps, for drive.gd works it out too, a hair apart)
	ahead = normalize(MODEL_MATRIX[2].xz);
}

void fragment() {
	float rough; float metal; vec3 em; float coat; vec3 nudge;
	// custom .a: 0 a parked car (streets.gd), 0.5 moving, 1 braking
	bool parked = ic.a < 0.25;
	float brake = ic.a > 0.75 ? 1.0 : 0.0;
	vec3 base; float open = 0.0; vec3 bent = vec3(0.0);
	bool photo = photo_look.x > 0.5;
	bool road = toned > 0.0 && is_ground(vc);
	if (photo) {
		float pixel = max(pixel_share * length(fwidth(VERTEX)) * 0.7, 0.002);
		base = photo_vehicle(vc, ic.rgb, own, brake, false, mp, mn, marks, normalize(mp - eye_in), pixel, rough, metal, em, open, bent);
		coat = 0.0; nudge = vec3(0.0);
		SPECULAR = coat_of(vc.a, rough);
		NORMAL = normalize(NORMAL + mat3(VIEW_MATRIX) * (bent + pressed(vc.a, mp, mn, marks.x, own, pixel, ahead)));
		if (mp.y < UNDER) { SPECULAR = road ? 0.5 : 0.0; rough = road ? 0.86 : 1.0; }
		if (road) base = ic.a * mix(vec3(1.0, 1.0, 1.02), vec3(1.07, 1.0, 0.89), smoothstep(0.08, 0.17, ic.a));      // (street.gdshader's, blue when new, cream when pale)
		if (is_ground(vc)) base *= road_grain((INV_VIEW_MATRIX * vec4(VERTEX, 1.0)).xyz, pixel);
	} else base = vehicle(vc, ic.rgb, brake, mp, mn, ic.r * 7.0 + ic.g, VERTEX.z > -90.0 ? marks.x : min(marks.x, 1.0) * 10.0, rough, metal, em, coat, nudge);
	// snow: a blanket on a parked car's roof, bonnet and boot; a thin film on a moving one
	float sn = snow_on(mp, mn, city_snow, parked);
	if (photo && parked) sn = max(sn, smoothstep(0.5, 0.85, mn.y) * step(0.55, mp.y) * smoothstep(0.35, 0.6, city_snow));      // (whole, where the plain look has it in spots)
	base = mix(base, vec3(0.9, 0.92, 0.95), sn);
	rough = mix(rough, 0.85, sn); metal = mix(metal, 0.0, sn); coat *= 1.0 - sn;
	ALBEDO = base;
	ROUGHNESS = rough;
	METALLIC = metal;
	EMISSION = em;
	CLEARCOAT = coat;
	CLEARCOAT_ROUGHNESS = 0.05;
	NORMAL = normalize(NORMAL + nudge);
	IRRADIANCE = city_shade(VERTEX, NORMAL, INV_VIEW_MATRIX);
	if (photo) {
		float day = day_on(vc, mp, mn, marks, spread(toned));
		if (is_ground(vc)) AO = day;
		else IRRADIANCE.rgb *= mix(day, 1.0, sn);
		if (road) {
			// (it mirrors as much sky as the road beside it: street.gdshader)
			vec4 sky = city_lit(VERTEX, NORMAL, VIEW, INV_VIEW_MATRIX, rough, 0.0, day)[1];
			RADIANCE = vec4(sky.rgb * day, sky.a);
		} else if (city_light_here(CAMERA_VISIBLE_LAYERS)) {
			vec3 at = (INV_VIEW_MATRIX * vec4(VERTEX, 1.0)).xyz;
			// (the engine dims what is mirrored in deep shade, by a guess, and metal far less: taken back, as city_lit_for has it)
			float dim = min(8.0 * dot(IRRADIANCE.rgb, vec3(0.3, 0.59, 0.11)), 1.0);
			dim = max(max(min(10.0 * (1.0 - rough) * metal * dim, 1.0), dim), 0.15);
			RADIANCE = vec4(car_mirror(at, normalize(mat3(INV_VIEW_MATRIX) * reflect(-VIEW, NORMAL)), ahead, is_pane(vc.a)) * (1.0 - sn) * step(UNDER, mp.y) / dim, 1.0);
			EMISSION += IRRADIANCE.rgb * open;      // (the street beyond it, in one tone: so little of it comes through)
		}
	}
}

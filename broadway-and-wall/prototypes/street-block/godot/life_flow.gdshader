// The town's cars (flow.gd): every one placed by this vertex shader, none by the CPU.
// Each drives a lap of a loop of streets that loops.gd worked out against the lamps, over and over.
// (life_place.gdshaderinc: the textures and the sums).
// Parts by vertex-colour alpha as in life_car.gdshader (blender/life_kit.py).
shader_type spatial;
#include "res://city_light.gdshaderinc"
#include "res://day_light.gdshaderinc"
render_mode cull_back;

#include "res://life_place.gdshaderinc"
#include "res://life_vehicle.gdshaderinc"
#include "res://car_under.gdshaderinc"
global uniform float city_snow;
varying vec4 vc;
varying vec3 mp;
varying vec3 mn;
varying vec2 marks;          // (the gaps between its panels, and letters: life_vehicle.gdshaderinc)
varying flat vec3 eye_in;    // the eye, in the car's own metres
varying vec3 paint;
varying float brake;
varying flat float own;
varying flat vec2 ahead;     // the way it points, in the world

void vertex() {
	vc = COLOR;
	mp = VERTEX;
	mn = NORMAL;
	Car c = car_now(INSTANCE_CUSTOM, TIME);
	paint = c.paint;
	brake = c.brake;
	own = c.own;
	ahead = normalize(c.fwd.xz);
	vec3 n = NORMAL;
	vec3 v = no_sign(pedal(VERTEX, n, UV, c.s * 1.2), UV, c.paint) * c.size;      // (a turn of the crank is 5.2 m of road)
	if (is_ground(COLOR)) {
		mp.xz += sign(mp.xz) * WIDE * spread(0.0);
		v = photo_look.x < 0.5 || photo_look.x > 0.75 && under_near(CAMERA_POSITION_WORLD, c.at) ? vec3(0.0, 0.5, 0.0) : mp * c.size;
	}
	// placed in the world; the node sits at its chunk's centre, so take that off again
	VERTEX = c.rt * v.x + vec3(0.0, 1.0, 0.0) * v.y - c.fwd * v.z + c.at - MODEL_MATRIX[3].xyz;
	marks = UV;
	vec3 to = CAMERA_POSITION_WORLD - c.at;
	eye_in = vec3(dot(to, c.rt), to.y, -dot(to, c.fwd)) / c.size;
	n = photo_swell(vc.a, mp, n, UV.x);
	NORMAL = c.rt * n.x + vec3(0.0, 1.0, 0.0) * n.y - c.fwd * n.z;
}

void fragment() {
	float rough; float metal; vec3 em; float coat; vec3 nudge;
	vec3 base; float open = 0.0; vec3 bent = vec3(0.0);
	bool photo = photo_look.x > 0.5;
	if (photo) {
		float pixel = max(pixel_share * length(fwidth(VERTEX)) * 0.7, 0.002);
		base = photo_vehicle(vc, paint, own, brake, true, mp, mn, marks, normalize(mp - eye_in), pixel, rough, metal, em, open, bent);
		coat = 0.0; nudge = vec3(0.0);
		SPECULAR = coat_of(vc.a, rough);
		NORMAL = normalize(NORMAL + mat3(VIEW_MATRIX) * (bent + pressed(vc.a, mp, mn, marks.x, own, pixel, ahead)));
		if (mp.y < UNDER) { SPECULAR = 0.0; rough = 1.0; }
		if (is_ground(vc)) base *= road_grain((INV_VIEW_MATRIX * vec4(VERTEX, 1.0)).xyz, pixel);
	} else base = vehicle(vc, paint, brake, mp, mn, paint.r * 7.0 + paint.g, VERTEX.z > -90.0 ? marks.x : min(marks.x, 1.0) * 10.0, rough, metal, em, coat, nudge);
	float sn = snow_on(mp, mn, city_snow, false);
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
		if (is_ground(vc)) AO = day_on(vc, mp, mn, marks, spread(0.0));
		else IRRADIANCE.rgb *= day_on(vc, mp, mn, marks, 0.0);
		if (city_light_here(CAMERA_VISIBLE_LAYERS)) {
			vec3 at = (INV_VIEW_MATRIX * vec4(VERTEX, 1.0)).xyz;
			// (the engine dims what is mirrored in deep shade, by a guess, and metal far less: taken back, as city_lit_for has it)
			float dim = min(8.0 * dot(IRRADIANCE.rgb, vec3(0.3, 0.59, 0.11)), 1.0);
			dim = max(max(min(10.0 * (1.0 - rough) * metal * dim, 1.0), dim), 0.15);
			RADIANCE = vec4(car_mirror(at, normalize(mat3(INV_VIEW_MATRIX) * reflect(-VIEW, NORMAL)), ahead, is_pane(vc.a)) * (1.0 - sn) * step(UNDER, mp.y) / dim, 1.0);
			EMISSION += IRRADIANCE.rgb * open;      // (the street beyond it, in one tone: so little of it comes through)
		}
	}
}

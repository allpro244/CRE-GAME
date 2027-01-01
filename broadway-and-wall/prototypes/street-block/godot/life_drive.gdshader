// A car someone drives, or has left (drive.gd): the same meshes and looks as the parked and the moving ones
// (life_vehicle.gdshaderinc), one car a material, and its wheels turn, steer and ride on their springs. A wheel is what lies in
// the tyre's own cylinder round an axle: nothing else of any model does (tools/check-drive.gd looks).
shader_type spatial;
#include "res://city_light.gdshaderinc"
#include "res://day_light.gdshaderinc"
render_mode cull_back;

#include "res://life_vehicle.gdshaderinc"
#include "res://car_under.gdshaderinc"
global uniform float city_snow;
uniform vec3 paint = vec3(0.5);
uniform float own = 1.0;      // (life_car.gdshader's, where it was parked)
uniform vec3 axles = vec3(-1.4, 1.4, 1.4); // front and rear, metres back from the middle; the rear of a mixer is two
uniform vec3 tyre = vec3(0.33, 0.66, 0.94); // its radius, and how near and far from the middle it stands
uniform vec4 lift = vec4(0.0);             // each wheel up in its arch: front left, front right, rear left, rear right
uniform vec4 tip = vec4(0.0);              // and a mixer's rear ones above that: the near axle's left and right, the far one's
uniform vec4 turned = vec4(0.0);           // and how far it has rolled, radians
uniform vec2 steer = vec2(0.0);            // the front wheels, left and right
uniform float braking = 0.0;
uniform float manned = 0.0;                // 1: whoever drives it sits in it, seen through its panes
uniform float blanket = 0.0;               // 1: the snow of a parked car still on it
uniform float seat = 0.0;                  // above 0: seen from the driver's seat, this high; the wheels and what hangs below are not drawn
uniform float shown = 1.0;                 // less than 1: the eye is in the way of it, or looks up past it
varying vec4 vc;
varying vec3 mp;
varying vec3 mn;
varying vec2 marks;          // (the gaps between its panels, and letters: life_vehicle.gdshaderinc)
varying flat vec3 eye_in;    // the eye, in the car's own metres
varying flat vec2 ahead;     // the way it points, in the world

void vertex() {
	vc = COLOR;
	if (is_ground(vc)) VERTEX = photo_look.x < 0.5 || photo_look.x > 0.75 && under_near(CAMERA_POSITION_WORLD, MODEL_MATRIX[3].xyz) ? vec3(0.0, 0.5, 0.0) : VERTEX + vec3(sign(VERTEX.x) * WIDE.x, 0.0, sign(VERTEX.z) * WIDE.y) * spread(0.0);
	VERTEX = no_sign(VERTEX, UV, paint);
	mp = VERTEX;
	mn = NORMAL;
	marks = UV;
	NORMAL = photo_swell(vc.a, mp, NORMAL, UV.x);
	eye_in = (CAMERA_POSITION_WORLD - MODEL_MATRIX[3].xyz) * mat3(MODEL_MATRIX);
	ahead = normalize(MODEL_MATRIX[2].xz);
	float far = abs(VERTEX.x);
	float rear = abs(VERTEX.z - axles.y) < abs(VERTEX.z - axles.z) ? axles.y : axles.z;
	bool front = abs(VERTEX.z - axles.x) < abs(VERTEX.z - rear);
	vec3 hub = vec3(sign(VERTEX.x) * (tyre.y + tyre.z) * 0.5, tyre.x, front ? axles.x : rear);
	vec3 d = VERTEX - hub;
	if (far > tyre.y && far < tyre.z && length(d.yz) < tyre.x + 0.004) {
		int i = (front ? 0 : 2) + (VERTEX.x > 0.0 ? 1 : 0);
		float c = cos(turned[i]); float s = sin(turned[i]);
		d.yz = vec2(d.y * c + d.z * s, d.z * c - d.y * s);
		NORMAL.yz = vec2(NORMAL.y * c + NORMAL.z * s, NORMAL.z * c - NORMAL.y * s);
		if (front) {
			float a = VERTEX.x > 0.0 ? steer.y : steer.x;
			c = cos(a); s = sin(a);
			d.xz = vec2(d.x * c + d.z * s, d.z * c - d.x * s);
			NORMAL.xz = vec2(NORMAL.x * c + NORMAL.z * s, NORMAL.z * c - NORMAL.x * s);
		}
		VERTEX = hub + d + vec3(0.0, lift[i] + (front ? 0.0 : tip[(rear == axles.y ? 0 : 2) + i - 2]), 0.0);
		if (seat > 0.0) VERTEX = vec3(0.0);
	}
}

void fragment() {
	if (seat > 0.0 && vc.a > 0.625 && vc.a < 0.875) discard;      // (a pane is looked through)
	if (seat > 0.0 && vc.a < 0.875 && (mp.y < seat - 0.22 || mp.y > seat + 0.45)) discard;      // (nor a sign on the roof)
	// (half there: a fine even grain, which the picture's own smoothing makes into glass)
	if (shown < 0.999 && fract(52.9829189 * fract(dot(FRAGCOORD.xy, vec2(0.06711056, 0.00583715)))) >= shown) discard;
	float rough; float metal; vec3 em; float coat; vec3 nudge;
	vec3 base; float open = 0.0; vec3 bent = vec3(0.0);
	bool photo = photo_look.x > 0.5;      // (as life_car.gdshader has it)
	if (photo) {
		float pixel = max(pixel_share * length(fwidth(VERTEX)) * 0.7, 0.002);
		base = photo_vehicle(vc, paint, own, braking, manned > 0.5, mp, mn, marks, normalize(mp - eye_in), pixel, rough, metal, em, open, bent);
		coat = 0.0; nudge = vec3(0.0);
		SPECULAR = coat_of(vc.a, rough);
		NORMAL = normalize(NORMAL + mat3(VIEW_MATRIX) * (bent + pressed(vc.a, mp, mn, marks.x, own, pixel, ahead)));
		if (mp.y < UNDER) { SPECULAR = 0.0; rough = 1.0; }
		if (is_ground(vc)) base *= road_grain((INV_VIEW_MATRIX * vec4(VERTEX, 1.0)).xyz, pixel);
	} else base = vehicle(vc, paint, braking, mp, mn, paint.r * 7.0 + paint.g, VERTEX.z > -90.0 ? marks.x : min(marks.x, 1.0) * 10.0, rough, metal, em, coat, nudge);
	float sn = mix(snow_on(mp, mn, city_snow, false), snow_on(mp, mn, city_snow, true), blanket);
	if (photo) sn = max(sn, blanket * smoothstep(0.5, 0.85, mn.y) * step(0.55, mp.y) * smoothstep(0.35, 0.6, city_snow));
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

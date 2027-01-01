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

// a cyclist's legs (blender/life_kit.py bike: UV part 1, side UV.x; glTF keeps V as 1 - v)
// swing about the hip over the crank, the two legs half a turn apart, by the metres ridden
vec3 pedal(vec3 v, vec2 uv, float s) {
	if (abs(uv.y) < 0.5 && uv.x != 0.0) {
		float ang = 0.5 * sin(s * 1.4 + (uv.x > 0.0 ? 0.0 : 3.14159));
		float y = v.y - 0.92;
		float z = v.z - 0.16;
		v.y = 0.92 + y * cos(ang) - z * sin(ang);
		v.z = 0.16 + y * sin(ang) + z * cos(ang);
	}
	return v;
}

void vertex() {
	vc = COLOR;
	mp = VERTEX;
	mn = NORMAL;
	Car c = car_now(INSTANCE_CUSTOM, TIME);
	paint = c.paint;
	brake = c.brake;
	own = c.own;
	ahead = normalize(c.fwd.xz);
	vec3 v = pedal(VERTEX, UV, c.s) * c.size;
	if (photo_look.x < 0.5 && is_ground(COLOR)) v = vec3(0.0, 0.5, 0.0);
	// placed in the world; the node sits at its chunk's centre, so take that off again
	VERTEX = c.rt * v.x + vec3(0.0, 1.0, 0.0) * v.y - c.fwd * v.z + c.at - MODEL_MATRIX[3].xyz;
	marks = UV;
	vec3 to = CAMERA_POSITION_WORLD - c.at;
	eye_in = vec3(dot(to, c.rt), to.y, -dot(to, c.fwd)) / c.size;
	vec3 n = photo_swell(vc.a, mp, NORMAL, UV.x);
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
		SPECULAR = is_pane(vc.a) ? PANE : COAT;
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
		if (is_ground(vc)) AO = day_on(vc, mp, marks);
		else IRRADIANCE.rgb *= day_on(vc, mp, marks);
		if (city_light_here(CAMERA_VISIBLE_LAYERS)) {
			vec3 at = (INV_VIEW_MATRIX * vec4(VERTEX, 1.0)).xyz;
			// (the engine dims what is mirrored in deep shade, by a guess: taken back)
			float dim = clamp(8.0 * dot(IRRADIANCE.rgb, vec3(0.3, 0.59, 0.11)), 0.15, 1.0);
			RADIANCE = vec4(car_mirror(at, normalize(mat3(INV_VIEW_MATRIX) * reflect(-VIEW, NORMAL) + bent), ahead) * (1.0 - sn) * step(UNDER, mp.y) / dim, 1.0);
			if (open > 0.0) EMISSION += car_mirror(at, normalize(mat3(INV_VIEW_MATRIX) * -VIEW), ahead) * open;
		}
	}
}

// Flow traffic (flow.gd): every car placed by this vertex shader, none by the CPU.
// route_tex: each route's centre line every step_m metres (RG = payload x, y).
// inst_tex, 3 texels a car from inst_base + INSTANCE_ID:
//   0: route start texel, route length, speed m/s, phase m
//   1: lane offset m (right of travel), direction +1/-1, hash 0-1, -
//   2: paint rgb, -
// Parts by vertex-colour alpha as in life_car.gdshader (blender/life_kit.py).
shader_type spatial;
render_mode cull_back;

uniform sampler2D route_tex : filter_nearest;
uniform sampler2D inst_tex : filter_nearest;
uniform int route_w = 4096;
uniform int inst_w = 3072;
instance uniform int inst_base = 0;   // this chunk's first car in inst_tex (flow.gd)
uniform float step_m = 2.0;
uniform float density = 1.0;
uniform float far = 1600.0;
uniform vec3 eye = vec3(0.0);              // the camera (set by life.gd: the shadow pass has its own view)
uniform vec3 hole = vec3(0.0, 0.0, 0.0);   // payload x, y, radius: traffic.gd's own cars

#include "res://life_vehicle.gdshaderinc"
global uniform float city_snow;
varying vec4 vc;
varying vec3 mp;
varying vec3 mn;
varying vec3 paint;

// a cyclist's legs (blender/life_kit.py bike: UV part 1, side UV.x; glTF keeps V as 1 - v)
// swing about the hip over the crank, the two legs half a turn apart
vec3 pedal(vec3 v, vec2 uv, float t) {
	if (abs(uv.y) < 0.5 && uv.x != 0.0) {
		float ang = 0.5 * sin(t * 7.0 + (uv.x > 0.0 ? 0.0 : 3.14159));
		float y = v.y - 0.92;
		float z = v.z - 0.16;
		v.y = 0.92 + y * cos(ang) - z * sin(ang);
		v.z = 0.16 + y * sin(ang) + z * cos(ang);
	}
	return v;
}

vec2 route_at(int i) {
	return texelFetch(route_tex, ivec2(i % route_w, i / route_w), 0).rg;
}

vec4 inst(int id, int k) {
	int t = id * 3 + k;
	return texelFetch(inst_tex, ivec2(t % inst_w, t / inst_w), 0);
}

void vertex() {
	vc = COLOR;
	int id = inst_base + INSTANCE_ID;
	vec4 a = inst(id, 0);
	vec4 b = inst(id, 1);
	paint = inst(id, 2).rgb;
	float L = a.y;
	float s = mod(TIME * a.z + a.w, L);
	float sr = b.y > 0.0 ? s : L - s;
	float f = sr / step_m;
	int i = int(floor(f));
	int base = int(a.x + 0.5);
	vec2 p0 = route_at(base + i);
	vec2 p1 = route_at(base + i + 1);
	vec2 p = mix(p0, p1, fract(f));
	// heading: a chord over a few samples, so a car eases round a bend
	vec2 d = route_at(base + min(i + 2, int(L / step_m))) - route_at(base + max(i - 1, 0));
	d = normalize(d + vec2(1e-5, 0.0)) * b.y;
	vec2 right = vec2(d.y, -d.x);
	p += right * b.x;
	// in and out over the route's last metres; hidden in traffic.gd's circle, past `far`,
	// and when the hour and the market send fewer out than this car's hash
	float k = smoothstep(0.0, 6.0, min(s, L - s));
	k *= step(hole.z, distance(p, hole.xy));
	k *= step(b.z, density);
	k *= step(distance(vec3(p.x, 0.0, -p.y), eye), far);
	vec3 fwd = vec3(d.x, 0.0, -d.y);
	vec3 rt = vec3(d.y, 0.0, d.x);
	VERTEX = pedal(VERTEX, UV, TIME + b.z * 9.0);
	mp = VERTEX;
	mn = NORMAL;
	vec3 v = VERTEX * k;
	// placed in the world; the node sits at its chunk's centre, so take that off again
	VERTEX = rt * v.x + vec3(0.0, 1.0, 0.0) * v.y - fwd * v.z + vec3(p.x, 0.04, -p.y) - MODEL_MATRIX[3].xyz;
	NORMAL = rt * NORMAL.x + vec3(0.0, 1.0, 0.0) * NORMAL.y - fwd * NORMAL.z;
}

void fragment() {
	float rough; float metal; vec3 em; float coat; vec3 nudge;
	vec3 base = vehicle(vc, paint, 0.0, mp, mn, paint.r * 7.0 + paint.g, rough, metal, em, coat, nudge);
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
}

// The town's cars (flow.gd): every one placed by this vertex shader, none by the CPU.
// Each drives a lap of a loop of streets that loops.gd worked out against the lamps, over and over.
// route_tex: the loops' paths, a point every 2 m (RG = payload x, y).
// drive_tex: the laps, (metres along the path, m/s) every second.
// inst_tex, 2 texels a row:
//   0: the lap's first texel in drive_tex, the path's first in route_tex, the path's length m, cycles a lap
//   1: its first car in car_tex, which minute of the lap this row draws (or -1 - n: always the
//      lap's car n), the lap's start in the lamps' cycle s, which of the two models it is
// car_tex, a texel a car: paint rgb, 0 off the street / 1 the first model / 2 the second.
// A row that draws a minute of the lap stays in one part of town (so the engine can cull it): the
// car it shows changes as the minute turns, at the very place where the next row takes it up.
// Parts by vertex-colour alpha as in life_car.gdshader (blender/life_kit.py).
shader_type spatial;
render_mode cull_back;

uniform sampler2D route_tex : filter_nearest;
uniform sampler2D drive_tex : filter_nearest;
uniform sampler2D inst_tex : filter_nearest;
uniform sampler2D car_tex : filter_nearest;
uniform float axle = 1.4;              // this model's: its middle to where it bears on the road
uniform float left = 0.0;              // and how far towards the middle of the road it keeps
uniform float clock = 0.0;             // city_clock.gd (only which cycle it is: the time itself is TIME)
uniform vec3 eye = vec3(0.0);          // the camera (life.gd: the shadow pass has its own view)
instance uniform int inst_base = 0;    // this chunk's first row; -1: the row is in the instance's custom data
instance uniform float from_m = 0.0;   // drawn from this far from the camera to this far
instance uniform float to_m = 1.0e9;
const float FADE = 1900.0;             // from here on a car shrinks away to nothing at FAR (2 to 3 pixels long)
const float FAR = 2600.0;
const float CYCLE = 60.0;

#include "res://life_vehicle.gdshaderinc"
global uniform float city_snow;
varying vec4 vc;
varying vec3 mp;
varying vec3 mn;
varying vec3 paint;
varying float brake;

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

vec4 texel(sampler2D t, int i) {
	int w = textureSize(t, 0).x;
	return texelFetch(t, ivec2(i % w, i / w), 0);
}

vec2 path(int base, float len, float s) {
	float f = mod(s, len) * 0.5;
	int i = int(f);
	return mix(texel(route_tex, base + i).rg, texel(route_tex, base + i + 1).rg, f - float(i));
}

void vertex() {
	vc = COLOR;
	mp = VERTEX;
	mn = NORMAL;
	int row = inst_base >= 0 ? inst_base + INSTANCE_ID : int(INSTANCE_CUSTOM.x + 0.5) * 1024 + int(INSTANCE_CUSTOM.y + 0.5);
	bool on = inst_base >= 0 || INSTANCE_CUSTOM.z > 0.5;
	vec4 a = texel(inst_tex, row * 2);
	vec4 b = texel(inst_tex, row * 2 + 1);
	// which cycle of the lamps, and how far into it, counted from this lap's own start
	float ph = mod(TIME, CYCLE);
	int cyc = int(round((clock - ph) / CYCLE));
	ph -= b.z;
	if (ph < 0.0) { ph += CYCLE; cyc -= 1; }
	int n = int(a.w + 0.5);
	int car = 0; int minute = 0;
	if (b.y >= 0.0) {
		minute = int(b.y + 0.5);
		car = (minute - cyc % n + n) % n;
	} else {
		car = int(-b.y - 0.5);
		minute = (car + cyc % n + n) % n;
	}
	vec4 look = texel(car_tex, int(b.x + 0.5) + car);
	paint = look.rgb;
	on = on && abs(look.a - 1.0 - b.w) < 0.5;
	// along the lap: between two seconds on a curve that meets both seconds' speeds
	int k = int(a.x + 0.5) + minute * 60 + int(ph);
	vec2 d0 = texel(drive_tex, k).rg;
	vec2 d1 = texel(drive_tex, k + 1).rg;
	float u = fract(ph);
	float u2 = u * u; float u3 = u2 * u;
	float s = d0.x * (2.0 * u3 - 3.0 * u2 + 1.0) + d0.y * (u3 - 2.0 * u2 + u) + d1.x * (3.0 * u2 - 2.0 * u3) + d1.y * (u3 - u2);
	brake = (d1.y - d0.y < -0.7 || mix(d0.y, d1.y, u) < 0.5) ? 1.0 : 0.0;
	// set down on the path by its two axles, so it turns as a car does
	int base = int(a.y + 0.5);
	vec2 q1 = path(base, a.z, s + axle);
	vec2 q0 = path(base, a.z, s - axle);
	vec2 p = (q0 + q1) * 0.5;
	vec2 d = normalize(q1 - q0 + vec2(1e-6, 0.0));
	p -= vec2(d.y, -d.x) * left;
	float away = distance(vec3(p.x, 0.0, -p.y), eye);
	on = on && away >= from_m && away < to_m;
	float size = on ? 1.0 - smoothstep(FADE, FAR, away) : 0.0;
	vec3 fwd = vec3(d.x, 0.0, -d.y);
	vec3 rt = vec3(d.y, 0.0, d.x);
	vec3 v = pedal(VERTEX, UV, s) * size;
	// placed in the world; the node sits at its chunk's centre, so take that off again
	VERTEX = rt * v.x + vec3(0.0, 1.0, 0.0) * v.y - fwd * v.z + vec3(p.x, 0.04, -p.y) - MODEL_MATRIX[3].xyz;
	NORMAL = rt * NORMAL.x + vec3(0.0, 1.0, 0.0) * NORMAL.y - fwd * NORMAL.z;
}

void fragment() {
	float rough; float metal; vec3 em; float coat; vec3 nudge;
	vec3 base = vehicle(vc, paint, brake, mp, mn, paint.r * 7.0 + paint.g, rough, metal, em, coat, nudge);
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

// Where a car is on its lap (loops.gd), for the car itself (life_flow.gdshader) and for the dark under it
// (life_under.gdshader).
// route_tex: the loops' paths, a point every 2 m (RG = payload x, y).
// drive_tex: the laps, (metres along the path, m/s) every second.
// inst_tex, 2 texels a row:
//   0: the lap's first texel in drive_tex, the path's first in route_tex, the path's length m, cycles a lap
//   1: its first car in car_tex, which minute of the lap this row draws (or -1 - n: always the
//      lap's car n), the lap's start in the lamps' cycle s, which of the two models it is
// car_tex, a texel a car: paint rgb, 0 off the street / 1 the first model / 2 the second; and 4 * n more if it is off the
// clock, for the player is in its way: then it stands where column n - 1 of live_tex says (flow_live.gd).
// live_tex, a column a car: (payload x, y, which way it points, metres along its lap), (how fast each of the first three
// changes, its brake lights)
// A row that draws a minute of the lap stays in one part of town (so the engine can cull it): the
// car it shows changes as the minute turns, at the very place where the next row takes it up.
uniform sampler2D route_tex : filter_nearest;
uniform sampler2D drive_tex : filter_nearest;
uniform sampler2D inst_tex : filter_nearest;
uniform sampler2D car_tex : filter_nearest;
uniform sampler2D live_tex : filter_nearest;
uniform float axle = 1.4;              // this model's: its middle to where it bears on the road
uniform float left = 0.0;              // and how far towards the middle of the road it keeps
uniform float clock = 0.0;             // city_clock.gd (only which cycle it is: the time itself is TIME)
uniform float beat = 0.0;              // the same, within the minute: what live_tex was written for
uniform vec3 eye = vec3(0.0);          // the camera (life.gd: the shadow pass has its own view)
uniform float from_m = 0.0;            // drawn from this far from the camera to this far
uniform float to_m = 1.0e9;
// The instance's custom data: its row (/ 1024, % 1024) and whether it is in use. (Not `instance uniform`s: Godot keeps
// room for about 4,000 meshes with those in all, and the cars of a 15,000 lot town are more.)
const float FADE = 1900.0;             // from here on a car shrinks away to nothing at FAR (2 to 3 pixels long)
const float FAR = 2600.0;
const float CYCLE = 60.0;

vec4 texel(sampler2D t, int i) {
	int w = textureSize(t, 0).x;
	return texelFetch(t, ivec2(i % w, i / w), 0);
}

vec2 path(int base, float len, float s) {
	float f = mod(s, len) * 0.5;
	int i = int(f);
	return mix(texel(route_tex, base + i).rg, texel(route_tex, base + i + 1).rg, f - float(i));
}

struct Car { vec3 at; vec3 fwd; vec3 rt; vec3 paint; float size; float brake; float s; float own; };

// the car of this row, at this instant (time: TIME); size 0: not to be drawn
Car car_now(vec4 custom, float time) {
	Car o;
	int row = int(custom.x + 0.5) * 1024 + int(custom.y + 0.5);
	bool on = custom.z > 0.5;
	vec4 a = texel(inst_tex, row * 2);
	vec4 b = texel(inst_tex, row * 2 + 1);
	// which cycle of the lamps, and how far into it, counted from this lap's own start
	float ph = mod(time, CYCLE);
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
	o.paint = look.rgb;
	o.own = fract(round(0.618034 * float(int(b.x + 0.5) + car) * 64.0) / 64.0);      // (life_car.gdshader's steps)
	int state = int(look.a + 0.5);
	int live = state >> 2;
	on = on && (state & 3) == int(b.w + 1.5) && (live == 0 || b.y < 0.0);
	// along the lap: between two seconds on a curve that meets both seconds' speeds
	int k = int(a.x + 0.5) + minute * 60 + int(ph);
	vec2 d0 = texel(drive_tex, k).rg;
	vec2 d1 = texel(drive_tex, k + 1).rg;
	float u = fract(ph);
	float u2 = u * u; float u3 = u2 * u;
	vec2 p; vec2 d;
	float s = d0.x * (2.0 * u3 - 3.0 * u2 + 1.0) + d0.y * (u3 - 2.0 * u2 + u) + d1.x * (3.0 * u2 - 2.0 * u3) + d1.y * (u3 - u2);
	o.brake = (d1.y - d0.y < -0.7 || mix(d0.y, d1.y, u) < 0.5) ? 1.0 : 0.0;
	// set down on the path by its two axles, so it turns as a car does
	if (live > 0) {
		// (the picture before this one is asked for too, for what moves: a little back along its way)
		vec4 l0 = texelFetch(live_tex, ivec2(live - 1, 0), 0);
		vec4 l1 = texelFetch(live_tex, ivec2(live - 1, 1), 0);
		float ago = clamp(mod(mod(time, CYCLE) - beat + 0.5 * CYCLE, CYCLE) - 0.5 * CYCLE, -0.25, 0.0);
		p = l0.xy + l1.xy * ago;
		float way = l0.z + l1.z * ago;
		d = vec2(cos(way), sin(way));
		s = l0.w;
		o.brake = l1.w;
	} else {
		int base = int(a.y + 0.5);
		vec2 q1 = path(base, a.z, s + axle);
		vec2 q0 = path(base, a.z, s - axle);
		p = (q0 + q1) * 0.5;
		d = normalize(q1 - q0 + vec2(1e-6, 0.0));
		p -= vec2(d.y, -d.x) * left;
	}
	float away = distance(vec3(p.x, 0.0, -p.y), eye);
	on = on && away >= from_m && away < to_m;
	o.size = on ? 1.0 - smoothstep(FADE, FAR, away) : 0.0;
	o.fwd = vec3(d.x, 0.0, -d.y);
	o.rt = vec3(d.y, 0.0, d.x);
	o.at = vec3(p.x, 0.04, -p.y);
	o.s = s;
	return o;
}

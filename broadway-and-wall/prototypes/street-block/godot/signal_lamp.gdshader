// A traffic signal's lenses (streets.gd swaps the kit's lamp_red/amber/green and
// ped_walk/ped_stop materials for this, one material per lens kind).
//
// The cycle, shared with anything that wants to agree with the lights (streets.gd
// signal_state(), for the life step's traffic): 60 s of TIME (city_clock.gd is the same clock for scripts). An approach
// belongs to group 0 or 1 by its heading folded to half a turn, so two crossing streets are
// always in different groups whatever the grid's angle. Group 0: green 0-24 s, amber
// 24-27 s, red 27-60 s; group 1 the same 30 s later. Pedestrians crossing the side street
// walk in the first 20 s of their parallel traffic's green.
shader_type spatial;

global uniform vec4 photo_look;       // z: the measured light of day (photo_look.gd)
uniform int which = 0;        // 0 red, 1 amber, 2 green, 3 walk, 4 don't walk
varying float lit;

const float CYCLE = 60.0;

void vertex() {
	// the way the lens looks, and with it the traffic it faces (of the two heads at the mast arm's tip one faces each street)
	vec3 ax = (MODEL_MATRIX * vec4(NORMAL, 0.0)).xyz;
	float a = atan(ax.z, ax.x);
	float g = step(1.5708, mod(a + 0.7854, 3.14159));
	float t = mod(TIME - g * 30.0, CYCLE);
	float green = step(t, 24.0);
	float amber = step(24.0, t) * step(t, 27.0);
	float red = step(27.0, t);
	float walk = step(t, 20.0);
	lit = which == 0 ? red : which == 1 ? amber : which == 2 ? green : which == 3 ? walk : 1.0 - walk;
}

void fragment() {
	vec3 c = which == 0 ? vec3(1.0, 0.08, 0.04) : which == 1 ? vec3(1.0, 0.55, 0.05) : which == 2 ? vec3(0.15, 1.0, 0.6) : which == 3 ? vec3(0.95, 0.95, 0.9) : vec3(1.0, 0.45, 0.08);
	ALBEDO = mix(c * 0.08, c * 0.4, lit);
	EMISSION = c * lit * (photo_look.z > 0.5 ? 1.1 : 4.0);      // (9,000 cd/m2, a real lens by day)
	ROUGHNESS = 0.2;
}

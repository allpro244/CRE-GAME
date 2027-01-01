// A driven car from the inside (drive.gd, the view from the seat): the far side of its own shell, plain and dark, with the
// windows open and the roof left out, so the driver sees the towers through it.
shader_type spatial;
render_mode cull_front;

uniform float seat = 1.1;                  // how high the eye is
uniform float belt = 1.0;                  // and the windows begin
uniform float top = 1.5;                   // and end
varying vec3 mp;
varying vec3 mn;
varying flat float part;

void vertex() {
	part = COLOR.a;
	mp = VERTEX;
	mn = NORMAL;
}

void fragment() {
	// paint alone is the shell: no window, no lamp, no wheel; and no roof
	if (part < 0.625 || part < 0.875 && mp.y > belt || mn.y > 0.45 && mp.y > seat + 0.08 || mp.y > top) discard;
	ALBEDO = vec3(0.03, 0.031, 0.034) * (mp.y > seat - 0.2 ? 0.7 : 1.0);
	ROUGHNESS = 0.9;
	SPECULAR = 0.2;
	NORMAL = -NORMAL;
}

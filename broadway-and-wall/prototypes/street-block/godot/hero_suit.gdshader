// The Rigger's work suit (hero.gd puts it on the hero's "hero_suit" and "hero_glove" surfaces).
// Everything is drawn from where a point sits on the body AT REST, which blender/hero_kit.py
// stores in UV (x, y) and UV2 (z): Blender axes, metres, x = the hero's right, y = forward,
// z = up. So panels, seams, stitching, quilting and the ripstop weave stay put on the cloth
// however the body moves, with crisp anti-aliased edges whatever the mesh density.
// Bump without tangents: the height field perturbs the normal through screen derivatives.
shader_type spatial;
render_mode cull_back;

uniform vec3 suit : source_color = vec3(0.18, 0.2, 0.25);
uniform vec3 panel : source_color = vec3(0.93, 0.55, 0.22);
uniform vec3 trim : source_color = vec3(0.6, 0.62, 0.64);
uniform vec3 thread_on_dark : source_color = vec3(0.85, 0.52, 0.25);
uniform vec3 glow : source_color = vec3(0.3, 1.0, 0.88);
uniform float glow_energy = 3.0;
uniform float panels = 1.0;        // 0 for gloves: fabric only
uniform float bump = 1.0;

// the rig at rest (blender/hero_kit.py)
const vec3 SH = vec3(0.2, -0.005, 1.445);
const vec3 EL = vec3(0.4118, -0.005, 1.2543);
const vec3 WR = vec3(0.6013, -0.005, 1.0837);
const vec3 HIP = vec3(0.097, 0.0, 0.935);
const vec3 KN = vec3(0.104, 0.012, 0.515);
const vec3 AN = vec3(0.106, -0.01, 0.095);

varying vec3 rest;

void vertex() {
	rest = vec3(UV.x, 1.0 - UV.y, UV2.x);   // glTF stores V flipped
}

vec2 seg(vec3 p, vec3 a, vec3 b) {   // (distance, t along a->b)
	vec3 ab = b - a;
	float t = clamp(dot(p - a, ab) / dot(ab, ab), 0.0, 1.0);
	return vec2(length(p - a - ab * t), t);
}

float hash(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
float noise(vec3 p) {
	vec3 i = floor(p), f = fract(p);
	f = f * f * (3.0 - 2.0 * f);
	return mix(mix(mix(hash(i), hash(i + vec3(1,0,0)), f.x), mix(hash(i + vec3(0,1,0)), hash(i + vec3(1,1,0)), f.x), f.y),
		mix(mix(hash(i + vec3(0,0,1)), hash(i + vec3(1,0,1)), f.x), mix(hash(i + vec3(0,1,1)), hash(i + vec3(1,1,1)), f.x), f.y), f.z);
}

// a seam groove on the zero line of a signed distance, and a row of stitches 4 mm inside it
float groove(float d, float w) { return exp(-(d * d) / (w * w)); }
float stitches(float d, float along, float w) {
	float row = 1.0 - smoothstep(0.35 * w, 0.9 * w, abs(d + 0.0045));
	return row * step(0.42, fract(along * 165.0));
}

// hero_kit.py draws the body on a first layout, then lengthens the thighs (LIFT 4 cm between
// z 0.52 and 0.95) and raises the torso; undo it so the rules below stay in that layout
float design_z(float z) {
	if (z >= 0.99) return z - 0.04;
	if (z > 0.52) return 0.52 + (z - 0.52) / (1.0 + 0.04 / 0.43);
	return z;
}

void fragment() {
	vec3 p = vec3(rest.x, rest.y, design_z(rest.z));
	vec3 q = vec3(abs(p.x), p.y, p.z);      // mirrored: every rule is written for the right side
	float aa = max(fwidth(p.z) + fwidth(p.x), 0.0006);
	float along = p.z * 0.9 + q.x * 0.6 + p.y * 0.4;

	// ---- panels as signed distances (negative inside), metres
	// orange outer-thigh panel, tapering toward the knee
	vec2 th = seg(q, HIP, KN);
	float legx = mix(HIP.x, KN.x, th.y);
	float thigh = max(max((0.18 - th.y) * 0.42, (th.y - 0.8) * 0.42), 0.035 + 0.02 * th.y - (q.x - legx));
	thigh = max(thigh, th.x - 0.13);
	vec2 ua = seg(q, SH, WR);
	// orange flank panels under the arms, narrowing to the waist
	float flank = max(max(1.06 - p.z, p.z - 1.37), max(abs(p.y + 0.005) - (0.045 + 0.14 * (p.z - 1.06)), 0.112 - q.x));
	// orange stripe along the top of the arm (shoulder to wrist)
	vec3 apt = SH + (WR - SH) * ua.y;
	vec3 out_dir = normalize(vec3(0.669, 0.0, 0.743));
	float arm_top = (0.93 - dot(normalize(q - apt), out_dir)) * 0.05;
	arm_top = max(arm_top, max(ua.x - 0.09, max((0.12 - ua.y) * 0.47, (ua.y - 0.78) * 0.47)));
	flank = max(flank, 0.085 - ua.x);    // the torso only, not the arms hanging beside it
	float orange = min(min(thigh, flank), arm_top);
	// grey yoke across the shoulders, front and back, a chevron at its lower edge
	float yoke = max(1.395 + q.x * 0.28 - p.z, p.z - 1.56);
	yoke = max(yoke, q.x - 0.17);
	// grey shin guard on the front of the shin
	vec2 sh = seg(q, KN, AN);
	float shin = max(max((0.15 - sh.y) * 0.42, (sh.y - 0.72) * 0.42), 0.02 - (p.y - mix(KN.y, AN.y, sh.y)));
	shin = max(shin, sh.x - 0.11);
	float grey = min(yoke, shin);
	// seams with no panel: princess lines down the torso, the inner leg, the sleeve underside
	float princess = (p.z > 0.98 && p.z < 1.4) ? abs(q.x - (0.062 + 0.05 * (1.4 - p.z))) : 1.0;
	vec3 lpt = HIP + (KN - HIP) * th.y;
	float inner = th.x < 0.13 ? (dot(normalize(q - lpt), vec3(-1.0, 0.0, 0.0)) - 0.96) * 0.05 : 1.0;
	inner = (sh.x < 0.11 && p.z < KN.z) ? min(inner, (dot(normalize(q - (KN + (AN - KN) * sh.y)), vec3(-1, 0, 0)) - 0.96) * 0.05) : inner;
	float sleeve = ua.x < 0.09 ? (dot(normalize(q - apt), -out_dir) - 0.97) * 0.05 : 1.0;
	// a glowing line of piping down the spine and along the yoke's lower edge
	float spine = (p.y < -0.05 && p.z > 1.0 && p.z < 1.3) ? q.x - 0.0035 : 1.0;
	float yoke_edge = abs(yoke) - 0.0016;

	float in_orange = (1.0 - smoothstep(-aa, aa, orange)) * panels;
	float in_grey = (1.0 - smoothstep(-aa, aa, grey)) * panels * (1.0 - in_orange);
	float w = max(0.0011, aa * 1.2);
	float seam = panels * max(max(groove(orange, w), groove(grey, w)), max(max(groove(princess, w), groove(inner, w)), groove(sleeve, w)));
	float stitch = panels * max(max(stitches(orange, along, w * 0.6), stitches(grey, along, w * 0.6)),
		max(stitches(-princess - 0.0045, along, w * 0.6) * 0.0, 0.0));
	float fade = 1.0 - smoothstep(0.0015, 0.004, aa);    // fine detail only near the camera
	stitch *= fade;
	float pipe = panels * max(1.0 - smoothstep(0.0, aa, spine), (1.0 - smoothstep(0.0, aa, yoke_edge)) * step(0.0, p.y) * step(q.x, 0.165));

	// ---- fabric
	vec3 g = abs(cos(p * 3.14159 * 150.0));                 // ripstop grid, 6.7 mm
	float rip = smoothstep(0.9, 1.0, max(g.x, max(g.y, g.z)));
	float grain = noise(p * 900.0);
	float quilt = in_orange * (0.5 + 0.5 * cos(p.z * 6.2832 / 0.03));   // padded ribs on the orange panels

	// ---- height (metres) and the bump
	float h = -seam * 0.0016 + quilt * 0.0014 + rip * 0.00025 * fade * (1.0 - in_orange) + grain * 0.00008 * fade + stitch * 0.0003;
	vec3 dpdx = dFdx(VERTEX), dpdy = dFdy(VERTEX);
	float hx = dFdx(h), hy = dFdy(h);
	vec3 r1 = cross(dpdy, NORMAL), r2 = cross(NORMAL, dpdx);
	float det = dot(dpdx, r1);
	vec3 grad = sign(det) * (hx * r1 + hy * r2);
	NORMAL = normalize(abs(det) * NORMAL - grad * bump);

	// ---- colour, roughness
	vec3 col = suit * (0.92 + 0.16 * noise(p * 40.0));
	col = mix(col, panel * (0.94 + 0.08 * noise(p * 60.0)), in_orange);
	col = mix(col, trim, in_grey);
	col *= 1.0 - 0.45 * seam;
	vec3 thread = mix(thread_on_dark, suit * 0.6, in_orange);
	col = mix(col, thread, stitch * 0.85);
	// dust from the street on the lower legs and boots, worn lighter on the knees
	float dust = smoothstep(0.42, 0.0, p.z) * (0.5 + 0.5 * noise(p * 25.0));
	col = mix(col, vec3(0.34, 0.31, 0.27), dust * 0.32);
	float knee = smoothstep(0.07, 0.0, length(q - KN - vec3(0.0, 0.05, 0.0)));
	col = mix(col, col * 1.35 + 0.02, knee * (1.0 - in_orange) * 0.6);
	ALBEDO = col;
	ROUGHNESS = mix(mix(0.74, 0.5, in_orange), 0.42, in_grey) + rip * 0.06 + dust * 0.15 - stitch * 0.1;
	METALLIC = in_grey * 0.25;
	SPECULAR = 0.45;
	EMISSION = glow * glow_energy * pipe;
	// a soft sheen at grazing angles: woven fabric scatters light along its edges
	float fres = pow(1.0 - clamp(dot(NORMAL, VIEW), 0.0, 1.0), 3.0);
	ALBEDO += vec3(0.05, 0.06, 0.08) * fres * (1.0 - in_orange);
}

// Job sites (world.gd's `if cons` branch): the hoarding round the lot and the scaffold up the frame.
// UV = (metres along the wall, metres above the street); UV2.x = the site's hash (0..1).
// kind 0: hoarding -- painted plywood panels, a coloured band, a few posters.
// kind 1: scaffold -- tubes and boards, with debris netting on the lower lifts (net_to, metres).
// kind 2: the excavation, drawn on a lid over the lot that traces the hole under it: UV = metres
//   from the pit's centre (along, across), UV2 = its half-size, COLOR = (depth / 20, hash, bearing /
//   TAU of its long axis). Soldier piles and timber lagging round the sides, a waler, a ramp down
//   one long side, the floor churned by tracks.
// kind 3: metal deck on a steel frame (galvanised ribs every 0.3 m).
shader_type spatial;
#include "res://city_light.gdshaderinc"
render_mode cull_disabled;

uniform int kind = 0;
uniform vec3 paint : source_color = vec3(0.16, 0.3, 0.45);
uniform vec3 band : source_color = vec3(0.92, 0.9, 0.85);
uniform vec3 net_col : source_color = vec3(0.1, 0.32, 0.26);

float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }

void fragment() {
	vec2 m = UV;
	float h = UV2.x;
	if (kind == 0) {
		// 1.22 m panels; the paint varies a little from panel to panel
		float panel = floor(m.x / 1.22);
		float pu = fract(m.x / 1.22);
		float r = hash(vec2(panel, h * 91.0));
		vec3 c = mix(paint, vec3(0.62, 0.52, 0.38), step(0.94, hash(vec2(h * 13.0, 0.0))));   // some sites bare ply
		c *= 0.92 + 0.12 * r;
		if (m.y > 1.75 && m.y < 2.05) c = band;
		if (m.y > 2.35) c = band * 0.7;                                                       // capping rail
		// a poster now and then, at eye height
		float slot = floor(m.x / 2.44);
		float pr = hash(vec2(slot, h * 37.0));
		vec2 pl = vec2(fract(m.x / 2.44), (m.y - 0.55) / 1.05);
		if (pr > 0.72 && pl.x > 0.12 && pl.x < 0.88 && pl.y > 0.0 && pl.y < 1.0) {
			vec3 pc = vec3(hash(vec2(slot, 1.0)), hash(vec2(slot, 2.0)), hash(vec2(slot, 3.0)));
			c = mix(vec3(0.9, 0.88, 0.8), pc, step(0.55, pl.y)) * (0.8 + 0.2 * step(0.2, fract(pl.y * 6.0)));
		}
		if (pu < 0.012 || pu > 0.988) c *= 0.55;                                              // seams
		if (m.y < 0.08) c *= 0.5;                                                             // grime at the foot
		ALBEDO = c;
		ROUGHNESS = 0.85;
	} else if (kind == 2) {
		float D = COLOR.r * 20.0;
		vec2 hs = UV2;
		float ang = COLOR.b * 6.2831853;
		vec3 dw = -normalize((INV_VIEW_MATRIX * vec4(VIEW, 0.0)).xyz);
		vec3 d = vec3(dot(dw.xz, vec2(cos(ang), sin(ang))), dw.y, dot(dw.xz, vec2(-sin(ang), cos(ang))));
		vec3 o = vec3(m.x, 0.0, m.y);
		if (d.y > -0.001) d.y = -0.001;
		float tx = ((d.x > 0.0 ? hs.x : -hs.x) - o.x) / d.x;
		float tz = ((d.z > 0.0 ? hs.y : -hs.y) - o.z) / d.z;
		float ty = -D / d.y;
		float t = min(min(tx, tz), ty);
		// the ramp: 4 m wide along the far long side, 1 in 6 down from the near end
		float Lr = D * 6.0;
		float tr = (-D * (o.x + hs.x) / Lr - o.y) / (d.y + D * d.x / Lr);
		vec3 pr = o + d * tr;
		bool ramp = tr > 0.0 && tr < t && pr.z > hs.y - 4.0 && pr.x < -hs.x + Lr;
		vec3 c;
		vec3 p3 = o + d * t;
		if (ramp) {
			p3 = pr; t = tr;
			c = vec3(0.34, 0.3, 0.25) * (0.85 + 0.2 * hash(floor(pr.xz * 3.0)));
			if (abs(fract(pr.z * 0.8) - 0.5) < 0.12) c *= 0.8;   // tracks down it
		} else if (t == ty) {
			c = vec3(0.32, 0.26, 0.2) * (0.8 + 0.25 * hash(floor(p3.xz * 1.3)));
			if (abs(fract((p3.x + p3.z * 0.3) * 0.7) - 0.5) < 0.1) c *= 0.82;   // track marks
			if (length(fract(p3.xz / 7.0) - 0.5) < 0.12) c = vec3(0.5, 0.5, 0.48);   // pile caps poured
		} else {
			// the shored sides: steel soldier piles every 2.4 m, timber lagging between, a waler
			float along = t == tx ? p3.z : p3.x;
			float pf = fract(along / 2.4);
			c = vec3(0.42, 0.32, 0.2) * (0.85 + 0.2 * hash(vec2(floor(p3.y / 0.25), floor(along / 2.4))));
			if (fract(p3.y / 0.25) < 0.08) c *= 0.6;                    // board joints
			if (pf < 0.06) c = vec3(0.18, 0.17, 0.16);                   // the piles
			if (abs(p3.y + D * 0.45) < 0.2) c = vec3(0.22, 0.2, 0.18);  // the waler
			if (p3.y > -0.4) c = vec3(0.35, 0.28, 0.2);                 // the dug edge above the lagging
		}
		c *= mix(0.55, 1.0, smoothstep(-D, 0.0, p3.y));                 // darker down in the hole
		ALBEDO = c;
		ROUGHNESS = 0.95;
	} else if (kind == 3) {
		float rib = fract(m.x / 0.3);
		ALBEDO = vec3(0.55, 0.56, 0.56) * (rib < 0.3 ? 0.8 : 1.0);
		METALLIC = 0.6;
		ROUGHNESS = 0.45;
	} else {
		// standards every 2.0 m, ledgers every 2.0 m lift, a board at each lift, a brace each bay
		float su = fract(m.x / 2.0);
		float lv = fract(m.y / 2.0);
		float d = abs(fract((m.x + m.y) / 4.0) - 0.5);
		bool tube = su < 0.025 || su > 0.975 || lv < 0.025 || lv > 0.975 || d < 0.006;
		bool board = lv < 0.09 && lv > 0.03;
		bool netted = m.y < UV2.y;
		if (tube) {
			ALBEDO = vec3(0.55, 0.56, 0.58);
			METALLIC = 0.6;
			ROUGHNESS = 0.4;
		} else if (board) {
			ALBEDO = vec3(0.55, 0.42, 0.26);
			ROUGHNESS = 0.9;
		} else if (netted) {
			// debris netting: fine weave, a little see-through
			float w = step(0.5, fract(m.x * 18.0)) * step(0.5, fract(m.y * 18.0));
			if (w > 0.5 && hash(floor(m * 18.0)) > 0.6) discard;
			ALBEDO = net_col * (0.85 + 0.15 * sin(m.x * 3.1));
			ROUGHNESS = 0.9;
		} else {
			discard;
		}
	}
	mat4 lit = city_lit(VERTEX, NORMAL, VIEW, INV_VIEW_MATRIX, ROUGHNESS, METALLIC, 1.0);
	IRRADIANCE = lit[0];
	RADIANCE = lit[1];
}

// Job sites (world.gd's `if cons` branch): the hoarding round the lot and the scaffold up the frame.
// UV = (metres along the wall, metres above the street); UV2.x = the site's hash (0..1).
// kind 0: hoarding -- painted plywood panels, a coloured band, a few posters.
// kind 1: scaffold -- tubes and boards, with debris netting on the lower lifts (net_to, metres).
shader_type spatial;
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
}

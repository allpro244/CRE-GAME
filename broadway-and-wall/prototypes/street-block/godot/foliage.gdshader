// Leaf cards for the kit's street tree (streets.gd swaps the 'leaves' material for this).
// Each card is a clump of leaves drawn here: a grid of cells, one leaf per cell at a random
// offset and angle, the clump fading out toward the card's rim so no square edge shows.
// Alpha-scissored (no sorting); the instance colour tints the planting.
shader_type spatial;
render_mode cull_disabled;

uniform vec4 leaf : source_color = vec4(0.27, 0.42, 0.16, 1.0);
uniform float cells = 7.0;

global uniform float city_season;   // 0 spring .. 0.25 summer .. 0.6 autumn .. 1 bare (atmosphere.gd)

varying vec3 tint;
varying flat float turn_offset;
varying float canopy_light;

void vertex() {
	tint = COLOR.rgb;
	// Match the distant crown by planting position. Local height is
	// independent of the orbit camera and stable when a tree is scaled.
	vec2 origin = MODEL_MATRIX[3].xz;
	turn_offset = (fract(dot(origin,vec2(0.1831,0.2719)))-0.5)*0.135;
	canopy_light = smoothstep(2.0,8.5,VERTEX.y);
}

float h1(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }

void fragment() {
	vec2 uv = UV;
	float rim = length(uv - 0.5) * 2.0;
	float best = 0.0;
	float shade = 0.0;
	vec2 g = uv * cells;
	vec2 id = floor(g);
	for (int dx = -1; dx <= 1; dx++) {
		for (int dy = -1; dy <= 1; dy++) {
			vec2 c = id + vec2(float(dx), float(dy));
			float r = h1(c);
			vec2 o = c + 0.5 + (vec2(h1(c + 3.7), h1(c + 9.1)) - 0.5) * 0.8;
			float a = r * 6.2832;
			vec2 d = g - o;
			d = mat2(vec2(cos(a), sin(a)), vec2(-sin(a), cos(a))) * d;
			// a leaf: an ellipse pointed at both ends
			float e = length(d / vec2(0.69, 0.365));
			float pt = abs(d.x) / 0.62;
			float inside = 1.0 - smoothstep(0.85, 1.0, e + pt * pt * 0.25);
			if (inside > best) { best = inside; shade = r; }
		}
	}
	// clumps thin toward the rim of the card
	float keep = step(rim, 0.98 - 0.26 * h1(id * 1.3));
	// Resolve distant leaves as clusters. Leave gaps at the edges and
	// let the seasonal mask strip the whole cluster in winter.
	float cluster = smoothstep(0.38, 1.25, length(fwidth(g)));
	float core = 1.0 - smoothstep(0.38, 0.82, rim);
	best = max(best, cluster * core * 0.78);
	// winter strips the crown leaf by leaf: the leaves whose shade is under the fall go first
	float fall = smoothstep(0.62, 0.95, city_season);
	keep *= step(fall * 1.05, shade);
	// and the card shows the crown's fine twigs instead: spokes from the card's middle that
	// wander, fork and thin toward the rim
	vec2 d = uv - 0.5;
	float ang = atan(d.y, d.x) / 6.2832 + 0.5;
	float r = length(d) * 2.0;
	float spokes = 7.0;
	float wob = (h1(floor(vec2(ang * spokes, r * 3.0)) + 1.7) - 0.5) * 0.25 * r;
	float a1 = fract(ang * spokes + wob);
	// the card's twigs only where they are wider than a pixel or so: smaller, the alpha cut
	// broke them into black specks; far off the crown is its modelled limbs and branches
	float px = fwidth(ang * spokes);
	float twig = 1.0 - smoothstep(0.0, 0.055 * (1.2 - r), min(a1, 1.0 - a1));
	float a2 = fract(ang * spokes * 2.0 + 0.5 + wob * 1.7);
	twig = max(twig, (1.0 - smoothstep(0.0, 0.038 * (1.1 - r), min(a2, 1.0 - a2))) * step(0.45, r));
	twig *= 1.0 - smoothstep(0.03, 0.06, px);
	twig *= step(r, 0.92) * step(0.08, r);
	float leafa = best * keep;
	ALPHA = max(leafa, twig * fall);
	ALPHA_SCISSOR_THRESHOLD = 0.5;
	float sunlit = mix(shade, 0.5, cluster);
	vec3 col = leaf.rgb * tint * (0.78 + 0.42 * sunlit) * (1.0 - 0.18 * core);
	// spring fresh yellow-green; autumn turns leaf by leaf to yellow, orange and russet
	col = mix(col * vec3(1.05, 1.15, 0.7), col, smoothstep(0.0, 0.22, city_season));
	float turn = smoothstep(0.38, 0.63, city_season + turn_offset + (sunlit - 0.5) * 0.10);
	vec3 autumn = mix(vec3(0.51, 0.35, 0.092), vec3(0.40, 0.16, 0.065), mix(h1(id * 2.1 + shade), 0.46, cluster));
	col = mix(col, autumn * tint * (0.73 + 0.25 * sunlit) * (1.0 - 0.2 * core), turn);
	// the lower, inner side of the crown is in its own shade
	float up = (INV_VIEW_MATRIX*vec4(NORMAL,0.0)).y;
	col *= (0.77+0.23*canopy_light)*(0.85+0.15*up);
	col = mix(col, vec3(0.12, 0.1, 0.085), step(leafa, 0.5) * fall);   // bare wood, grey-brown
	ALBEDO = col;
	ROUGHNESS = 0.75;
	SPECULAR = 0.3;
	BACKLIGHT = mix(vec3(0.105,0.155,0.062), vec3(0.15,0.095,0.038),turn)*(1.0-fall);
}

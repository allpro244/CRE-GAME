// Leaf cards for the kit's street tree (streets.gd swaps the 'leaves' material for this).
// Each card is a clump of leaves drawn here: a grid of cells, one leaf per cell at a random
// offset and angle, the clump fading out toward the card's rim so no square edge shows.
// Alpha-scissored (no sorting); the instance colour tints the planting.
shader_type spatial;
render_mode cull_disabled;

uniform vec4 leaf : source_color = vec4(0.27, 0.42, 0.16, 1.0);
uniform float cells = 7.0;

varying vec3 tint;

void vertex() {
	tint = COLOR.rgb;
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
			float e = length(d / vec2(0.62, 0.3));
			float pt = abs(d.x) / 0.62;
			float inside = 1.0 - smoothstep(0.85, 1.0, e + pt * pt * 0.25);
			if (inside > best) { best = inside; shade = r; }
		}
	}
	// clumps thin toward the rim of the card
	float keep = step(rim, 0.95 - 0.35 * h1(id * 1.3));
	ALPHA = best * keep;
	ALPHA_SCISSOR_THRESHOLD = 0.5;
	vec3 col = leaf.rgb * tint * (0.75 + 0.5 * shade);
	// the lower, inner side of the crown is in its own shade
	col *= mix(0.7, 1.05, clamp(NORMAL.y * 0.5 + 0.5, 0.0, 1.0));
	ALBEDO = col;
	ROUGHNESS = 0.75;
	SPECULAR = 0.3;
	BACKLIGHT = vec3(0.25, 0.32, 0.12);
}

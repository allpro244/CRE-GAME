// Leaf cards for the kit's street tree (streets.gd swaps the 'leaves' material for this).
// Each card is a clump of leaves drawn here: a grid of cells, one leaf per cell at a random
// offset and angle, the clump fading out toward the card's rim so no square edge shows.
// Alpha-scissored (no sorting); the instance colour tints the planting.
shader_type spatial;
render_mode cull_disabled;
global uniform float pixel_share;   // how much of a drawn pixel the picture resolves (city.gd _pixel_share)

uniform vec4 leaf : source_color = vec4(0.27, 0.42, 0.16, 1.0);
uniform float cells = 7.0;
uniform bool every_leaf = false;   // work out the leaves and twigs that cannot show too, as before (the benchmark's switch)

global uniform float city_season;   // 0 spring .. 0.25 summer .. 0.6 autumn .. 1 bare (atmosphere.gd)

varying vec3 tint;
varying flat float turn_offset;
varying float canopy_light;
varying flat float spray;
varying vec3 crown_normal;
varying float branch_light;

void vertex() {
	tint = COLOR.rgb;
	// Match the distant crown by planting position. Local height is
	// independent of the orbit camera and stable when a tree is scaled.
	vec2 origin = MODEL_MATRIX[3].xz;
	turn_offset = (fract(dot(origin,vec2(0.1831,0.2719)))-0.5)*0.135;
	// Change the fill and pigment of each spray without shifting its
	// vertices away from the branch tips, including during leaf fall.
	float form = fract(dot(origin,vec2(0.3721,0.1277)));
	spray = fract(dot(NORMAL,vec3(13.1,29.8,43.2))+form);
	canopy_light = smoothstep(2.0,8.5,VERTEX.y);
	// Let the same branch-sized patches fall in and out of shade
	// across adjacent sprays. Sample in tree space at both detail levels.
	vec3 limb = VERTEX*vec3(1.46,1.95,1.71);
	branch_light = sin(limb.x+limb.y+form*6.28)*cos(limb.y-limb.z);
	float rim_light = smoothstep(0.6,3.4,length(VERTEX.xz));
	branch_light = 0.80 + 0.16*rim_light + 0.22*branch_light;
	// Blend toward the envelope of the crown so little flat leaf cards
	// share a light and shadow gradient across adjacent sprays.
	vec3 outward = normalize(vec3(VERTEX.x,0.65+2.6*canopy_light,VERTEX.z));
	crown_normal = mat3(MODELVIEW_MATRIX)*outward;
	tint *= mix(vec3(0.90,0.92,0.94),vec3(1.07,1.04,0.94),form);
}

float h1(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }

void fragment() {
	vec2 uv = UV;
	float rim = length(uv - 0.5) * 2.0;
	// When the leaves are below a pixel, resolve a single irregular
	// spray instead of evaluating nine individual leaf candidates.
	vec2 g = uv * cells;
	float span = length(pixel_share*fwidth(g));
	float cluster = smoothstep(0.52,1.42,span);
	float fall = smoothstep(0.62,0.95,city_season);
	vec2 id = floor(g);
	float best = 0.0;
	float shade = 0.0;
	float fringe = h1(id*1.3);
	float keep = step(rim,1.0-0.15*fringe);
	// Outside the rim no leaf is kept, so none is looked for (but its shade still colours a clump, or a twig as leaves fall).
	if (cluster < 1.0 && (keep > 0.0 || cluster > 0.0 || fall > 0.0 || every_leaf)) {
		for (int dx = -1; dx <= 1; dx++) {
			for (int dy = -1; dy <= 1; dy++) {
				vec2 c = id + vec2(float(dx), float(dy));
				// a leaf lies within 0.4 of its cell's middle and reaches 0.69 from its own: further than both, it cannot be here
				vec2 away = abs(g - c - 0.5);
				if (max(away.x, away.y) > 1.095 && !every_leaf) { continue; }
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
	}
	float core = 1.0 - smoothstep(0.46,0.92,rim);
	float leaves = best*keep*step(fall*1.05,shade);
	// The edge varies per clump. Keep the gaps between branches open,
	// and drop clusters progressively instead of scattering black dots.
	// Gradually smooth the scalloped fringes as the entire card recedes.
	// Break the round card silhouette into branching lobes. The
	// broad lobes follow the card, while fine notches disappear
	// before the card is smaller than a few pixels.
	vec2 tip = (uv-0.5)*2.0;
	vec2 twice = vec2(tip.x*tip.x-tip.y*tip.y,2.0*tip.x*tip.y);
	vec2 lobes = vec2(dot(twice,vec2(tip.x,-tip.y)),dot(twice.yx,tip));
	float shape = dot(lobes,vec2(0.34,-0.23)*sign(vec2(spray-0.48,abs(spray-0.5)-0.26)));
	float edge = (fringe-0.5)*0.42*(1.0-smoothstep(1.2,3.1,span));
	float bound = rim+0.18*(spray-0.5)+edge+shape/max(1.0,rim*rim);
	float clump = (1.0-smoothstep(0.59,1.0,bound))*(1.0-smoothstep(0.87,1.03,rim));
	float leafa = mix(leaves,clump*step(fall*1.05,spray),cluster);
	// and the card shows the crown's fine twigs instead: spokes from the card's middle that
	// wander, fork and thin toward the rim
	vec2 d = uv - 0.5;
	float ang = atan(d.y, d.x) / 6.2832 + 0.5;
	float r = length(d) * 2.0;
	float spokes = 7.0;
	float px = pixel_share*fwidth(ang * spokes);
	float twig = 0.0;
	if (fall > 0.0 || every_leaf) {   // (in leaf they are not drawn at all)
		float wob = (h1(floor(vec2(ang * spokes, r * 3.0)) + 1.7) - 0.5) * 0.25 * r;
		float a1 = fract(ang * spokes + wob);
		// the card's twigs only where they are wider than a pixel or so: smaller, the alpha cut
		// broke them into black specks; far off the crown is its modelled limbs and branches
		twig = 1.0 - smoothstep(0.0, 0.055 * (1.2 - r), min(a1, 1.0 - a1));
		float a2 = fract(ang * spokes * 2.0 + 0.5 + wob * 1.7);
		twig = max(twig, (1.0 - smoothstep(0.0, 0.038 * (1.1 - r), min(a2, 1.0 - a2))) * step(0.45, r));
		twig *= 1.0 - smoothstep(0.03, 0.06, px);
		twig *= step(r, 0.92) * step(0.08, r);
	}

	ALPHA = max(leafa, twig * fall);
	ALPHA_SCISSOR_THRESHOLD = 0.5;
	float sunlit = mix(shade, 0.26+0.37*spray+0.20*fringe, cluster);
	vec3 col = leaf.rgb * tint * (0.78 + 0.42 * sunlit) * (1.0 - 0.18 * core);
	// spring fresh yellow-green; autumn turns leaf by leaf to yellow, orange and russet
	col = mix(col * vec3(1.05, 1.15, 0.7), col, smoothstep(0.0, 0.22, city_season));
	float turn = smoothstep(0.38, 0.63, city_season + turn_offset + (sunlit - 0.5) * 0.10);
	vec3 autumn = mix(vec3(0.51, 0.35, 0.092), vec3(0.40, 0.16, 0.065), mix(h1(id * 2.1 + shade), 0.46, cluster));
	col = mix(col, autumn * tint * (0.73 + 0.25 * sunlit) * (1.0 - 0.2 * core), turn);
	// the lower, inner side of the crown is in its own shade
	// Orient the lighting to the foliage volume on both sides. Some
	// card normal remains to model small, directional highlights.
	NORMAL = normalize(mix(NORMAL,normalize(crown_normal),mix(0.56,0.77,cluster)));
	float up = (INV_VIEW_MATRIX*vec4(NORMAL,0.0)).y;
	col = mix(col,vec3(dot(col,vec3(0.25,0.62,0.13))),0.26);
	col *= branch_light;
	col *= (0.77+0.23*canopy_light)*(0.85+0.15*up);
	col = mix(col, vec3(0.12, 0.1, 0.085), step(leafa, 0.5) * fall);   // bare wood, grey-brown
	ALBEDO = col;
	ROUGHNESS = 0.75;
	SPECULAR = 0.16;
	BACKLIGHT = mix(vec3(0.091,0.114,0.066), vec3(0.128,0.092,0.051),turn)*(1.0-fall);
}

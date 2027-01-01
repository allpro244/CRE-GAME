// A TREE OF ITS OWN (the photographic look). The kit has six trees and a town has thousands. On photographs of New York no two
// crowns are alike: one is half as wide again as the next, one yellow-green beside one of a dull blue-green, and each is a heap
// of leafy boughs 2 to 4 m wide, lit on top, with nearly black gaps between them. All of that comes from the tree's place here
// and takes no memory: the leaves, the wood, the copy seen from afar and every shadow call the same lines, so they stay one tree.

const float BOUGH = 3.0;    // metres between the middles of two boughs
const float TUFT = 0.85;    // ... and of two tufts of leaves

// a steady 0..1 from where a tree stands
float tree_dice(vec2 place, float salt) {
	vec3 q = fract(floor(place.xyx * 4.0 + 0.5) * vec3(0.1031, 0.1030, 0.0973) + salt);
	q += dot(q, q.yzx + 33.33);
	return fract((q.x + q.y) * q.z);
}

vec3 spot(vec3 cell) {
	vec3 q = fract(cell * vec3(0.1031, 0.1030, 0.0973));
	q += dot(q, q.yxz + 33.33);
	return fract((q.xxy + q.yxx) * q.zyx);
}

// The nearest of the middles strewn through a crown, one to a cube of `size` metres: xyz from it to p, w how far off in cubes
// (0 to about 0.85: from 0.5 on one is between two of them).
vec4 clump_at(vec3 p, float size, float own) {
	vec3 g = p / size + own * vec3(17.0, 5.0, 11.0);
	vec3 low = floor(g - 0.5);
	vec4 near = vec4(0.0, 0.0, 0.0, 9.0);
	for (int i = 0; i < 8; i++) {
		vec3 cell = low + vec3(float(i & 1), float((i >> 1) & 1), float(i >> 2));
		vec3 d = g - cell - 0.5 - 0.66 * (spot(cell) - 0.5);
		float off = dot(d, d);
		if (off < near.w) near = vec4(d, off);
	}
	return vec4(near.xyz * size, sqrt(near.w));
}

// how much wider than the kit's crown this one is, and how much taller
vec2 tree_size(vec2 place) {
	float a = tree_dice(place, 0.11);
	return vec2(mix(0.92, 1.40, a), mix(0.86, 1.20, tree_dice(place, 0.37)) - 0.08 * (a - 0.5));
}

// a point of the kit's tree (its own metres, the trunk at 0) in this tree: wider or taller, leaning, fuller on one side
vec3 tree_bend(vec3 v, vec2 place) {
	vec2 size = tree_size(place);
	float c = tree_dice(place, 0.71);
	float way = atan(v.z, v.x);
	float high = clamp((v.y - 3.0) / 6.0, 0.0, 1.0);
	float side = 0.13 * sin(way + 6.283 * c) + 0.10 * sin(2.0 * way + 21.0 * size.x + 0.35 * v.y) + 0.07 * sin(3.0 * way + 37.0 * size.y - 0.6 * v.y);
	float wide = size.x * (1.0 + side) * (1.0 + (0.55 * c - 0.30) * (0.5 - high));
	v.xz *= mix(1.0, wide, smoothstep(1.4, 4.6, v.y));      // (the trunk keeps its girth)
	v.y += max(v.y - 2.4, 0.0) * (size.y - 1.0);
	v.xz += (vec2(tree_dice(place, 0.53), tree_dice(place, 0.89)) - 0.5) * 0.13 * max(v.y - 0.4, 0.0);
	return v;
}

// How much of the sun comes through the leaves between a point of the crown and its skin. p is where it is, in halves of the
// crown from its middle (1 at the skin), sun the way to it in the same measure: two and a half metres in, half of it is left.
float through_crown(vec3 p, vec3 sun) {
	float a = dot(sun, sun);
	float b = dot(p, sun);
	float c = dot(p, p) - 1.0;
	return exp(-0.24 * max((-b + sqrt(max(b * b - a * c, 0.0))) / a, 0.0));
}

// THE LIGHT IN A CROWN, the same sums for every copy of the tree, so that nothing changes where one takes over from the next.
// at: a point, metres from the tree's foot; skin: the same in halves of the crown from its middle; way: toward the sun in that
// measure; pixel: what a pixel is there, metres; leaves: how much of them hangs (none in winter). Gives back x how much of the
// sun gets there, y how much of the sky, and n the way the leaves around it face.
vec2 crown_light(vec3 at, vec3 skin, vec3 way, vec3 sun, float seed, float pixel, float leaves, out vec3 n) {
	vec4 bough = clump_at(at * vec3(1.0, 1.35, 1.0), BOUGH, seed);
	vec4 tuft = clump_at(at * vec3(1.0, 1.5, 1.0), TUFT, seed);
	float seen = 1.0 - smoothstep(0.25, 0.8, pixel / TUFT);      // (too small to draw, they go to their mean)
	float between = smoothstep(0.42, 0.78, bough.w);
	float gap = smoothstep(0.36, 0.74, tuft.w);
	vec2 light;
	light.x = 1.45 * through_crown(skin * 0.90, way) * clamp(0.75 + 0.55 * dot(bough.xyz, sun) / (0.5 * BOUGH), 0.15, 1.25) * (1.0 - 0.55 * between)
		* mix(0.85, clamp(0.85 + 0.80 * dot(tuft.xyz, sun) / (0.5 * TUFT), 0.10, 1.7) * (1.0 - 0.65 * gap), seen);
	light.y = mix(0.22, 1.0, smoothstep(-1.0, 0.9, skin.y + 0.45 * (length(skin) - 0.6))) * (1.0 - 0.65 * between) * mix(0.72, 1.1 - 0.85 * gap, seen);
	n = normalize(normalize(skin + 0.001) * 0.9 + bough.xyz / (0.5 * BOUGH) * 0.6 + tuft.xyz / (0.5 * TUFT) * 0.4 * seen + vec3(0.0, 0.35, 0.0) + sun * 0.6);
	return mix(vec2(0.9), light, leaves);
}

// its own green, over what its kind has: from yellow-green to a dull blue-green, lighter and darker
vec3 tree_green(vec2 place) {
	float h = tree_dice(place, 0.23);
	float d = tree_dice(place, 0.61);
	vec3 c = h < 0.5 ? mix(vec3(0.80, 0.90, 1.12), vec3(1.0), h * 2.0) : mix(vec3(1.0), vec3(1.18, 1.10, 0.76), h * 2.0 - 1.0);
	return c * mix(0.74, 1.22, d);
}

// The year as this tree has it: in October one stands gold beside one still green, in November one bare beside one still brown.
// `season` is the town's: 0 spring, 0.25 summer, 0.6 autumn, 1 winter. x: when its leaves turn, y: how many have fallen.
vec2 tree_year(vec2 place, float season) {
	float early = tree_dice(place, 0.83) - 0.5;
	return vec2(season + 0.16 * early, smoothstep(0.64, 0.92, season + 0.10 * early));
}
float turned_by(float year) { return smoothstep(0.50, 0.68, year); }

// its leaves' colour once they have: its kind's, and from gold to russet by the tree
vec3 tree_gold(vec2 place, vec3 kind) {
	return kind * mix(vec3(1.25, 1.35, 1.1), vec3(0.85, 0.62, 0.85), tree_dice(place, 0.29)) * mix(0.8, 1.2, tree_dice(place, 0.61));
}

// A TREE OF ITS OWN (the photographic look). The kit has six trees and a town has thousands. On photographs of New York no two
// crowns are alike: one is half as wide again as the next, one yellow-green beside one of a dull blue-green, and each is a heap
// of leafy boughs 2 to 4 m wide, lit on top, with nearly black gaps between them. All of that comes from the tree's place here
// and takes no memory: the leaves, the wood, the copy seen from afar and every shadow call the same lines, so they stay one tree.

const float TUFT = 0.85;    // metres between the middles of two tufts of leaves
const vec3 SQUAT = vec3(1.0, 1.35, 1.0);      // both are flatter than they are wide

// Boughs and tufts are for High up: on Low and Medium `photo_look`.x is 0.6 (photo_look.gd).
#define FINE (photo_look.x > 0.75)

// Steady numbers, 0 to 1, from where a tree stands. form: how wide it is, how tall, and which way it leans; hue: how yellow its
// green, how light, how early its autumn, and how its boughs fall.
void tree_dice(vec2 place, out vec4 form, out vec4 hue) {
	vec4 q = fract(floor(place.xyxy * 4.0 + 0.5) * vec4(0.1031, 0.1030, 0.0973, 0.1099));
	q += dot(q, q.wzxy + 33.33);
	form = fract((q.xxyz + q.yzzw) * q.zywx);
	hue = fract((q.wxzy + q.zwyx) * q.yxwz + form.wzyx * 7.0);
}

vec3 spot(vec3 cell) {
	vec3 q = fract(cell * vec3(0.1031, 0.1030, 0.0973));
	q += dot(q, q.yxz + 33.33);
	return fract((q.xxy + q.yxx) * q.zyx);
}

// The nearest of the middles strewn through a crown, one to a cube of `size` metres: xyz from it to p, w how far off in cubes
// (0 to about 0.85: from 0.5 on one is between two of them).
vec4 clump_at(vec3 p, float size, float own) {
	vec3 g = p * SQUAT / size + own * vec3(17.0, 5.0, 11.0);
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

// metres between the middles of two boughs, in a crown that reaches so far from its middle: a young tree has small ones
float bough_size(float reach) { return clamp(0.68 * reach, 1.0, 3.0); }

// how much wider than the kit's crown this one is, and how much taller (wider still, and one street tree in thirty stood in the
// house beside it with a tenth of its leaves)
vec2 tree_size(vec4 form) {
	return vec2(mix(0.94, 1.28, form.x), mix(0.86, 1.20, form.y) - 0.08 * (form.x - 0.5));
}

// How far it has grown, against the kit's tree. Along a street (`place`, the alpha of its color: streets.gd) no two are of an age:
// every fifth is young, and one in twenty only just planted, 2 or 3 m tall. The city's count of 2015 (data.cityofnewyork.us
// uvpi-gqnh): of 684,000 street trees one in 22 was dead or a stump, of the living one in seven had a trunk of 8 cm or less, half had
// 25 cm or less and one in four more than 40. (No pit is left empty: cars and walkers would run into a trunk that nobody sees.)
float tree_grown(vec4 form, vec4 hue, float place) {
	float age = fract(form.x * 7.13 + hue.y * 3.71 + form.w * 5.3);
	if (place > 0.75) return mix(0.74, 1.14, age);
	if (age < 0.05) return 0.36;      // (only just planted)
	if (age < 0.20) return mix(0.52, 0.70, (age - 0.05) / 0.15);
	// (an old one grows up and not out: the houses are as near as tree_size says)
	float left = (1.0 - age) / 0.80;
	return min(mix(1.18, 0.74, left * left), 1.28 / tree_size(form).x);
}

// A young street tree carries its crown over people's heads, as the city prunes it: how many metres higher than its size alone would
// put it a point stands that is y metres up the kit's tree.
float tree_carried(float age, float y) { return age < 0.71 ? 1.9 * (1.0 - age) * min(y / 2.4, 1.0) : 0.0; }

// The place of a point back in the kit's own metres, whatever the instance turns and stretches it by.
vec3 tree_back(vec3 at, mat3 turned) {
	return at * turned / vec3(dot(turned[0], turned[0]), dot(turned[1], turned[1]), dot(turned[2], turned[2]));
}

// A point of the kit's tree (its own metres, the trunk at 0) in this tree: wider or taller, leaning, and fuller on the side it
// leans to, as a street tree grows toward the light.
vec3 tree_bend(vec3 v, vec4 form, vec4 hue) {
	vec2 size = tree_size(form);
	vec2 lean = form.zw - 0.5;
	vec2 way = v.xz / max(length(v.xz), 0.01);
	float high = clamp((v.y - 3.0) / 6.0, 0.0, 1.0);
	float side = 0.34 * dot(way, lean) + 0.24 * dot(vec2(way.x * way.x - way.y * way.y, 2.0 * way.x * way.y), hue.wx - 0.5)
		+ 0.06 * sin(0.9 * v.y + 3.0 * way.x + 37.0 * hue.y);
	float wide = size.x * (1.0 + side) * (1.0 + (0.55 * hue.w - 0.30) * (0.5 - high));
	v.xz *= mix(1.0, wide, smoothstep(1.4, 4.6, v.y));      // (the trunk keeps its girth)
	v.y += max(v.y - 2.4, 0.0) * (size.y - 1.0);
	v.xz += lean * 0.13 * max(v.y - 0.4, 0.0);
	return v;
}

// Where that puts the crown's middle. It stands over the trunk, so only how tall the tree is and its lean move it.
vec3 tree_mid(vec3 v, vec4 form) {
	v.y += max(v.y - 2.4, 0.0) * (tree_size(form).y - 1.0);
	v.xz += (form.zw - 0.5) * 0.13 * max(v.y - 0.4, 0.0);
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

// From farther off one does not see how deep in its bough a leaf hangs, one sees a mound of leaves. So it gets the light the mound's
// skin has in front of it, or the crown would be a heap of light and dark specks (photographs have half as much of those as the
// leaves each in their own light). d is the way to the eye, in `bough`'s measure: how far along it that skin lies.
float mound(vec3 bough, vec3 d) {
	float a = dot(d, d);
	float b = dot(bough, d);
	return (sqrt(max(b * b - a * (dot(bough, bough) - 0.27), 0.0)) - b) / a;
}

// THE LIGHT IN A CROWN, the same sums for every copy of the tree, so that nothing changes where one takes over from the next.
// bough: where a point is in its bough, in sizes of one; tuft: in its tuft (clump_at), and `shown` how much that counts: once it is
// too small to draw, its mean; skin: in halves of the crown from its middle; way: toward the sun in that measure; leaves: how much
// of them hangs (none in winter); fine: with boughs and tufts. Gives back x how much of the sun gets there, y how much of the sky,
// and n the way the leaves around it face.
vec2 crown_light(vec3 bough, vec4 tuft, float shown, vec3 skin, vec3 way, vec3 sun, float leaves, bool fine, out vec3 n) {
	vec2 light = vec2(1.28 * through_crown(skin * 0.90, way), mix(0.22, 1.0, smoothstep(-1.0, 0.9, skin.y + 0.45 * (length(skin) - 0.6))));
	n = normalize(skin + 0.001) * 0.9;
	if (fine) {
		float between = smoothstep(0.42, 0.78, length(bough));
		float gap = smoothstep(0.36, 0.74, tuft.w);
		light.x *= clamp(0.80 + 0.70 * dot(bough, sun), 0.10, 1.20) * (1.0 - 0.60 * between)
			* mix(0.82, clamp(1.00 + 0.60 * dot(tuft.xyz, sun) / (0.5 * TUFT), 0.10, 1.7) * (1.0 - 0.58 * gap), shown);
		// (The leaves pass light on to one another, so a crown between houses is as light as the photographs have it: on the screen half
		// of it is over 82 of 255 and a twentieth under 20, in 17 crowns of eleven of them. And the deeper the shade, the more a camera
		// holds of it, here as all over the town: photo_look.gd HOLD.)
		light.y = pow(light.y * 1.55 * (1.0 - 0.72 * between) * mix(0.78, 1.1 - 0.95 * gap, shown), 0.8);
		n += bough * 1.2 + tuft.xyz / (0.5 * TUFT) * 0.5 * shown;
	} else {
		light *= vec2(0.53, 0.62);
	}
	// Thin twigs show the sun as much shade as light from every side, so a bare crown has no light and dark half, and most of the
	// sky shines in between them.
	n = normalize(n * leaves + vec3(0.0, 0.35, 0.0) + sun * 0.6);
	// (What the sun gives the leaves deep inside they get from other leaves, and only where it reaches the tree at all: this used to be
	// counted with the sky, and crowns in the shade of houses shone lime. On photographs they are as dark as the road there, 25 to 35 of 255.)
	light.x += 0.07;
	return mix(vec2(0.30, 0.80), light, leaves);
}

// its own green, over what its kind has: from a dull green to a yellow olive (on photographs the middle of a crown has a hue of
// 60 to 100 degrees), and from dark to nearly twice as light
vec3 tree_green(vec4 hue) {
	vec3 c = hue.x < 0.5 ? mix(vec3(0.87, 0.97, 1.00), vec3(1.0), hue.x * 2.0) : mix(vec3(1.0), vec3(1.05, 1.04, 0.95), hue.x * 2.0 - 1.0);
	return c * mix(0.84, 1.46, hue.y);
}

// New leaves are lighter than summer's and yellower: in April (a season of 0.1). In May (0) New York's trees are in full leaf, an olive
// green (air photograph of Riverside Park), and by September (0.45) they are a dull olive again: hue 64 to 87 degrees on street and air photographs
// of both months, where June's and July's have 80 to 100.
vec3 tree_spring(float season) {
	float young = mix(0.25, 1.0, smoothstep(0.0, 0.08, season)) * (1.0 - smoothstep(0.12, 0.20, season));
	float olive = max(1.0 - smoothstep(0.10, 0.20, season), smoothstep(0.30, 0.45, season));
	return mix(vec3(1.0), vec3(1.14, 1.28, 0.96), young) * mix(vec3(1.0), vec3(1.00, 0.86, 0.84), olive);
}

// The year as this tree has it: in October one stands brown beside one still green, in November one bare beside one in all its
// leaves. `season` is the town's: 0 spring, 0.25 summer, 0.6 autumn, 1 winter. x: when its leaves turn, y: how many have fallen.
vec2 tree_year(vec4 hue, float season) {
	float early = hue.z - 0.5;
	return vec2(season + 0.30 * early, smoothstep(0.64, 0.86, season + 0.18 * early));
}
float turned_by(float year) { return smoothstep(0.55, 0.75, year); }      // (in October one tree in three has, as in New York)

// How much light gets to the wood at a point of the kit's tree (metres, the trunk at 0): the leaves' own shadow falls behind the tree
// (foliage.gdshader), so limbs in the sun shone white through a crown in full leaf.
float tree_wood(vec3 v, vec4 hue, float season) {
	float deep = mix(0.36, 0.85, clamp(length(v.xz) / 3.0, 0.0, 1.0));
	return mix(1.0, deep, smoothstep(2.6, 4.0, v.y) * (1.0 - tree_year(hue, season).y));
}

// Its leaves' colour once they have. An air photograph of the Harlem River in November: crowns of olive brown, tan and rust run
// into one another, and of thirty trees one is yellow, an orange gold at that. `kind`: what its species adds (photo_gold).
vec3 tree_gold(vec4 hue, vec3 kind) {
	float way = fract(hue.x * 3.0 + hue.w);
	vec3 c = mix(vec3(0.110, 0.087, 0.057), vec3(0.142, 0.092, 0.062), smoothstep(0.10, 0.45, way));
	c = mix(c, vec3(0.140, 0.065, 0.052), smoothstep(0.52, 0.74, way));
	if (way > 0.955) c = vec3(0.272, 0.160, 0.064);
	return mix(c, kind, 0.25) * mix(0.78, 1.28, hue.y);
}

// The town tints its trees too, for the other look: here a third of that, or in August one in ten stood brown.
vec3 tree_tint(vec3 c) { return mix(vec3(dot(c, vec3(0.3333))), c, 0.33); }

// The sky shines through the leaves as well as on them (Godot's BACKLIGHT is for the sun alone): a leaf lets through nearly as
// much as it gives back, and half of the crown hangs the other way up. What gets in has been from leaf to leaf, which take its
// blue: on photographs the shade in a crown is as yellow a green as its sunlit side (17 crowns in eleven of them: on the screen
// green is 1.2 times the red in the light and 1.3 in the dark, blue six tenths of the green in both).
const vec3 SKY_THROUGH = vec3(1.34, 1.37, 1.08);

#ifndef TREE      // (the bark's shader is not told the day's light)
// Below Max there is no light grid to multiply, only Godot's own even light from the sky: what that falls short of `sky` times itself.
// (1.8 times as much, for what the grid makes of a deep street: with 1 a crown in a street's shade was black, L* 10 to 13 for Ultra's 21.)
vec3 sky_short(vec3 sky) { return max(sky * 1.8 - 1.0, vec3(-0.4)) * (0.275 * day_dome.rgb + 0.36 * day_beam.rgb * max(day_sun.y, 0.2)); }
#endif

const vec3 TWIG = vec3(0.122, 0.102, 0.083);       // bare twigs, gray-brown; with snow on them
const vec3 TWIG_SNOW = vec3(0.38, 0.365, 0.355);

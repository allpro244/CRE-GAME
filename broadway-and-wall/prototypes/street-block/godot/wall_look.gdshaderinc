// THE WALLS in the photographic look (photo_look.x): what an upright face is made of, from the street up to the usual height.
// mason.gdshader, trim.gdshader and walls.gdshader draw their brick, stone, concrete and metal with it, so that old and new
// buildings look alike. No picture is read: every brick, block and joint comes from the metres it stands at, and each gives
// way to its own average before a pixel is too large to hold it. Needs snow.gdshaderinc (csn_hash, csn_noise) and the global
// photo_look: at 0.6 (Low and Medium) one slow noise, the bricks, blocks and joints, and nothing finer, which is the work a
// wall took before; at 1 (from High) a wall pixel near the camera takes up to three more noises.

const vec3 WALL_LIGHT = vec3(0.2126, 0.7152, 0.0722);

// three numbers from 0 to 1 for a cell
vec3 wall_dice(vec2 cell) {
	vec3 p = fract(vec3(cell.xyx) * vec3(0.1031, 0.1030, 0.0973));
	p += dot(p, p.yxz + 33.33);
	return fract((p.xxy + p.yzz) * p.zyx);
}

// csn_noise with its slope: how high, and how it climbs each way
vec3 wall_grit(vec2 p) {
	vec2 i = floor(p);
	vec2 f = fract(p);
	vec2 w = f * f * (3.0 - 2.0 * f);
	float a = csn_hash(i);
	float b = csn_hash(i + vec2(1.0, 0.0)) - a;
	float c = csn_hash(i + vec2(0.0, 1.0)) - a;
	float d = csn_hash(i + vec2(1.0, 1.0)) - a - b - c;
	return vec3(a + b * w.x + c * w.y + d * w.x * w.y, 6.0 * f * (1.0 - f) * (vec2(b, c) + d * w.yx));
}

// 1 while a pixel of f metres still holds a pattern whose parts are `size` metres, 0 where it would only flicker
float wall_holds(vec2 f, vec2 size) {
	return 1.0 - smoothstep(0.5, 1.15, max(f.x / size.x, f.y / size.y));
}

// WHAT COLOR THE WALLS ARE. In eight daylight air photographs of New York's districts where walls fill the picture, 29 to 67 in a
// hundred of all that is lit is tan or buff (middle L* 68, a* +3, b* +14), 4 to 19 white, 20 to 26 grey. Ours was 5 to 17 tan, 15
// to 34 white and 48 to 66 grey: the library's stones, written for an older and yellower light, have the yellow (b* 13) but no red
// (a* 0), so they came out greenish, and giving them blue until they were neutral made the town chalk white. They get red and
// keep their yellow. Grey stone leans the same way, as granite, cement and weathered limestone do.
// HOW LIGHT. In the sun of those photographs limestone has the code 209 of 255 and buff brick 203, concrete 134 to 206, and only
// what is painted white 235 and more; trim stands in the tone of its wall, 130 to 190. Ours had 0.37 (walls) and 0.44 (trim) of
// all light given back, codes 230 to 240: every sill, course and cornice was the whitest thing in its street. So what is over
// 0.16 is brought together: limestone comes to 0.24, trim to 0.25, white paint of 0.80 to 0.45. Cream is still paler than buff.
// A paint is changed by what it is alone, and all of them in their lightness by one rule, whatever their hue: a building's simpler
// shape from afar mixes its paints, writes its smooth trim as dull, and has to come out the same; and each building warms or cools
// its own paint a little, so a family must not fall on two sides of a limit.
// Red brick in the sun holds a chroma of 25 to 33 in the middle of 20 photographs of New York and hardly ever 40. Half of ours
// stood over 44, up to 60: what a red or orange wall has over a muted one is cut to four tenths, at the same lightness, and
// what the very reddest have more to an eighth: in the street they still burned (two thirds of their brightest channel was red
// alone, where 43 photographs of brick fronts have 0.3 to 0.6).
// Awnings, doors and all that is painted keep their reds (the library's grain `paint`, mats.rs; on the older walls they have as
// much blue as green), and all that is glazed or metal, greens, true blues, and the roofs' pavings. Brick and cut stone in slate
// blue (31 of the library's 1,800, half again as much blue as red) are navy under a blue sky: New York's is grey with a breath of
// it. They keep a third of their hue, green ones two thirds.
vec3 wall_paint(vec3 c, vec3 kind, bool upright) {
	bool clay = kind.z > 0.5 && kind.z < 1.5;
	bool stone = (kind.z > 1.5 && kind.z < 2.5) || (kind.z < 0.5 && kind.x > 0.72 && kind.x < (upright ? 0.93 : 0.88) && kind.y < 0.05);
	bool smooth_paint = kind.z < 0.5 && kind.x > 0.55 && kind.x <= 0.72 && kind.y < 0.05;      // (a shade only: its hue is its own)
	if (!(clay || stone || smooth_paint)) return c;
	float red = c.r / max(c.g, 0.0001);
	float blue = c.b / max(c.g, 0.0001);
	float light = dot(c, WALL_LIGHT);
	float less = (min(light, 0.16) + 0.34 * max(light - 0.16, 0.0) + 0.21 * max(light - 0.45, 0.0)) / max(light, 0.001);
	float slate = smoothstep(1.04, 1.16, blue / max(red, 1.0));
	float own = smooth_paint ? 1.0 : max(slate, (1.0 - smoothstep(0.94, 1.0, red)) * (1.0 - smoothstep(0.96, 1.02, blue)));
	vec3 mine = mix(c, vec3(light), kind.z < 0.5 ? 0.0 : mix(0.34, 0.66, slate));
	float pale = smoothstep(0.12, 0.28, light) * (1.0 - smoothstep(1.5, 2.2, red));
	blue = min(blue, mix(blue, 0.86, 0.5 * pale)) + (clay ? 0.02 : 0.03) * pale;
	blue = max(blue, mix(blue, clay ? 0.62 : 0.5, 0.6));
	red = red < 0.98 ? mix(red, 1.0, 0.5 * pale) : red * (1.0 + 0.05 * pale);
	vec3 o = vec3(red, 1.0, blue);
	o *= light / dot(o, WALL_LIGHT);
	red = (o.r - o.b) / max(light, 0.001);
	if (red > 0.85) o = light + (o - light) * mix((0.85 + 0.42 * (min(red, 1.3) - 0.85) + 0.12 * max(red - 1.3, 0.0)) / red, 1.0, kind.z < 0.5 ? smoothstep(0.76, 0.84, c.b / c.g) : 0.0);
	return mix(o, mine, own) * less;
}

// NO POSTER COLORS. Glazed brick, tile, enamel and panels in teal, green, blue, violet or pink stood in the town like painted blocks:
// one tower held a saturation of 0.41 on the screen from foot to crown, where the strongest wall in eight air photographs of New
// York has 0.2. Such a color keeps two thirds of its strength, and a loud one half, at the same lightness. What lies between red,
// brown and yellow stays as it is: there blue is least and red is most.
vec3 wall_calm(vec3 c) {
	float top = max(c.r, max(c.g, c.b));
	float spread = top - min(c.r, min(c.g, c.b));
	float strong = spread / max(top, 0.0001);
	float cool = clamp(1.6 * max(c.g - c.r, c.b - c.g) / max(spread, 0.0001), 0.0, 1.0);
	float keep = mix(1.0, (0.22 + 0.26 * (strong - 0.22)) / max(strong, 0.22), cool * step(0.22, strong));
	return mix(vec3(dot(c, WALL_LIGHT)), c, keep);
}

// Trim, cornices and copings take both rules, like the wall they sit on. But the green a player picks for the trim of their own
// building stays as they picked it (world.gd DESK_TRIM 5a7156, the one color there the rule would touch).
vec3 trim_paint(vec3 c, vec3 kind) {
	vec3 painted = wall_paint(c, kind, true);
	return all(lessThan(abs(c - vec3(0.102, 0.165, 0.094)), vec3(0.004))) ? painted : wall_calm(painted);
}

// Joints w wide every p metres, for a pixel of f metres. x: how much of the pixel they fill. y: which way they lean: up on
// the lower half of a joint and down on the upper half, so the one catches the light and the other holds the shade.
vec2 wall_joint(float x, float p, float w, float f) {
	float s = (fract(x / p + 0.5) - 0.5) * p;
	float fill = clamp((0.5 * (w + f) - abs(s)) / min(w, f), 0.0, 1.0) * min(1.0, w / f);
	return vec2(fill, -2.0 * s / w * fill * (1.0 - smoothstep(0.4, 1.2, f / w)));
}

// Where a course's bricks begin, in bricks: every second one is set half a brick over, and no two line up to the centimetre.
float wall_bond(float row) {
	return 0.5 * mod(row, 2.0) + 0.1 * fract(row * 0.618);
}

// One brick's own numbers, -0.5 to 0.5: tone, hue, polish. One in twenty is burnt darker.
vec3 wall_brick(vec2 cell, float burnt) {
	vec3 d = wall_dice(cell) - 0.5;
	d.x += burnt * (d.y < -0.45 ? -0.95 : 0.05);
	return d;
}

// The same for a pixel of f metres: the average of the bricks (h by l metres) it lies on, by how much it covers of each, over
// two courses and two bricks. Exact up to a pixel as large as a brick, so nothing flickers when the camera moves.
vec3 wall_bricks(vec2 u, vec2 f, float h, float l, bool heads, float burnt) {
	vec3 sum = vec3(0.0);
	float top = (u.y + 0.5 * f.y) / h;
	for (int i = 0; i < 2; i++) {
		float row = floor(top) - float(i);
		float share = (min(top, row + 1.0) - max(top - f.y / h, row)) * h / f.y;
		if (share <= 0.0) break;
		float len = heads && mod(row, 6.0) < 0.5 ? 0.5 * l : l;
		float end = (u.x + 0.5 * f.x) / len + wall_bond(row);
		float k = clamp((end - floor(end)) * len / f.x, 0.0, 1.0);
		vec3 d = wall_brick(vec2(floor(end), row), burnt);
		if (k < 1.0) d = mix(wall_brick(vec2(floor(end) - 1.0, row), burnt), d, k);
		sum += share * d;
	}
	return sum;
}

// Leaves, or sprays k times as wide, for a pixel of f metres: three layers, one leaf to a cell, the deeper the darker, and a
// third of it open between them. x: how much light they hold, 1 in the mean; yz: which way the face is turned.
vec3 wall_leaves(vec2 u, float f, float k) {
	float lit = 0.26;
	vec2 turn = vec2(0.0);
	u *= 23.0 / k;
	float soft = 0.015 + 11.5 * f / k;      // (half of it inside the leaf: one that only grew outward got brighter)
	for (int i = 2; i >= 0; i--) {
		float a = float(i) * 1.1 + 0.4;
		vec2 q = mat2(vec2(cos(a), sin(a)), vec2(-sin(a), cos(a))) * u + float(i) * vec2(5.3, 9.7);
		vec3 d = wall_dice(floor(q));
		q = fract(q) - 0.5;
		a = d.x * TAU;
		q = vec2(q.x * cos(a) + q.y * sin(a), q.y * cos(a) - q.x * sin(a));
		float in_it = 1.0 - smoothstep(-soft, soft, abs(q.y) - 0.24 * (1.0 - q.x * q.x * 4.3));
		lit = mix(lit, (1.75 - 0.5 * float(i)) * (0.75 + 0.5 * d.y), in_it);
		turn = mix(turn, 1.2 * (d.yz - 0.5) + vec2(0.0, 1.2 * q.y), in_it);
	}
	return vec3(lit, turn);
}

// Stone, concrete and render are never one even tone. In photographs of New York's fronts a plain stretch in the sun changes by 3
// to 5 parts in a hundred from one pixel to the next and by 2 to 4 in spots some ten times as large, from across the street as
// well as from close by; ours changed by half a part and read as card. So its grain is always as fine as the pixel, f metres wide,
// can hold: two noises an octave apart, each in its turn. Gives -0.5 to 0.5, and none past 0.35 m a pixel.
float wall_sand(vec2 u, float f) {
	float gone = 1.0 - smoothstep(0.12, 0.35, f);
	if (gone <= 0.0) return 0.0;
	float k = log2(2.2 * max(f, 0.002));
	float i = floor(k);
	k = smoothstep(0.0, 1.0, k - i);
	vec2 q = u * exp2(-i);
	float grain = (1.0 - k) * (csn_noise(q + 7.3 * i) - 0.5) + k * (csn_noise(0.5 * q + 7.3 * i + 7.3) - 0.5);
	return gone * grain / sqrt(1.0 - 2.0 * k * (1.0 - k));
}

// A band, a cornice or a coping is laid in stones some 1.4 m long: a joint between them through all its mouldings, and each
// stone from a bed of its own (4% in tone). In one piece the bands of a long front ran on for 60 m like planks. x: metres along
// it, f: metres a pixel. Gives its tone, and which way the joint's edges lean.
vec2 wall_stones(float x, float f) {
	float one = 1.0 - smoothstep(0.25, 0.7, f);
	if (one <= 0.0) return vec2(1.0, 0.0);
	float tone = 1.0 + 0.08 * one * (wall_dice(vec2(floor(x / 1.4), 11.0)).x - 0.5);
	float lines = 1.0 - smoothstep(0.03, 0.09, f);
	if (lines <= 0.0) return vec2(tone, 0.0);
	vec2 head = lines * wall_joint(x, 1.4, 0.008, f);
	return vec2(tone * (1.0 - 0.45 * head.x), 0.8 * head.y);
}

// A face: u the metres along it and up it, f the metres a pixel covers each way, kind = (roughness, metalness, grain),
// own a number from 0 to 1 that is this building's. Changes its color and roughness, gives back how far it leans (along, up).
vec2 wall_face(vec2 u, vec2 f, vec3 kind, float own, inout vec3 alb, inout float rough) {
	int grain = int(kind.z + 0.5);
	bool fine = photo_look.x > 0.75;
	vec2 lean = vec2(0.0);
	f = max(f, vec2(0.0004));
	float light = dot(alb, WALL_LIGHT);
	bool matt = kind.x > 0.72 && kind.y < 0.05;
	if (grain == 1) {
		// Courses of 0.0667 m (three to 0.2 m), stretchers of 0.21, in every second building a course of headers each sixth.
		// Measured: brick differs from brick by 6 to 8% in face brick, by 25% in the speckled kind; patches of 0.5 m by 3 to 5%,
		// and from the air a sunlit brick wall holds tones 6 to 7 steps of 255 either side of its middle, not 2.
		// (Far off every wall has the same: a building's simpler shape has other paints, so its brick would change with the shape.)
		float size = max(f.y / 0.0667, f.x / 0.107);
		float pale = smoothstep(0.16, 0.40, light);
		float spread = mix(0.11 + 0.17 * mix(own * own * own, 0.1, smoothstep(0.6, 1.8, size)), 0.12, pale);
		bool heads = fract(own * 7.0) > 0.5;
		float tone = 1.0 + 0.12 * (csn_noise(u * vec2(0.13, 0.31) + 3.7) - 0.5);
		float patches = fine ? wall_holds(f, vec2(1.4, 0.7)) : 0.0;
		if (patches > 0.0) tone += (0.10 + 0.6 * spread) * patches * (csn_noise(u * vec2(0.7, 1.4) + 11.0) - 0.5);
		vec3 brick = alb * tone;
		float row = floor(u.y / 0.0667);
		float len = heads && mod(row, 6.0) < 0.5 ? 0.105 : 0.21;
		// In a pixel larger than they are, larger stones stand in for the bricks, twice as high, then four times, each in its
		// turn. What is left of the contrast is measured too: 0.16 at 1 cm a pixel, 0.10 at 4, 0.057 at 8, 0.030 at 16.
		if (size < (fine ? 5.0 : 1.0)) {
			float burnt = mix(0.75, 0.3, pale);
			vec3 d;
			if (fine) {
				float k = exp2(ceil(log2(max(size, 1.0))));
				d = wall_bricks(u, f, 0.0667 * k, k < 1.5 ? 0.21 : 0.107 * k, heads && k < 1.5, burnt);
				float next = smoothstep(0.6, 1.0, size / k);
				if (next > 0.0) d = ((1.0 - next) * d + next * wall_bricks(u, f, 0.1334 * k, 0.214 * k, false, burnt)) / sqrt(1.0 - 2.0 * next * (1.0 - next));
				d *= pow(max(size, 1.0), -1.1) * (1.0 - smoothstep(3.0, 5.0, size));
			} else d = wall_brick(vec2(floor(u.x / len + wall_bond(row)), row), burnt) * (1.0 - smoothstep(0.6, 1.0, size));
			brick *= 1.0 + spread * (d.x * vec3(1.6, 2.1, 2.1) + d.y * vec3(0.8, 0.0, -0.8));      // (the darker, the redder)
			rough += 0.06 * d.z;
			lean = 0.03 * d.zy;
		}
		// The mortar is set back some 4 mm, so it lies in the shade of the brick above for about half its height. Pale lime
		// mortar, or in more than half of the red and brown walls one dyed to the brick. The paint is the whole wall's color:
		// what the mortar adds or takes, the bricks give back. In three close photographs of red fronts the joints are 2.0 to
		// 2.35 times as light as the bricks, on dark brick too (pure lime on it came to five times: a white grid).
		float lines = 1.0 - smoothstep(0.27, 0.48, f.y / 0.0667);
		if (lines > 0.0) {
			vec2 bed = wall_joint(u.y, 0.0667, 0.011, f.y);
			vec2 head = wall_joint(u.x + len * wall_bond(row), len, 0.009, f.x);
			bool dyed = fract(own * 13.0) < 0.6;
			vec3 mortar = mix(dyed ? alb * 0.7 : mix(alb, vec3(0.36, 0.335, 0.305), 0.75), min(alb * 0.72, vec3(0.38, 0.36, 0.33)), pale);
			mortar *= min(1.0, 1.95 * light / max(dot(mortar, WALL_LIGHT), 0.001));
			mortar *= mix(0.60, 0.85, 1.0 - smoothstep(0.4, 1.2, f.y / 0.011));
			alb = mix(max(brick - 0.16 * lines * (mortar - alb), 0.4 * brick), mortar, max(bed.x, 0.8 * head.x) * lines);
			lean += vec2(head.y, bed.y) * lines;
		} else alb = brick;
	} else if (grain == 2) {
		// Cut stone and terra cotta: blocks 0.45 m high and some 0.95 long, each its own piece (5% in tone, a hair in tilt and
		// polish), joints of 7 mm.
		float row = floor(u.y / 0.45);
		float x = u.x / 0.95 + 0.5 * mod(row, 2.0) + 0.22 * wall_dice(vec2(row, 7.0)).x;
		float tone = 1.0 + 0.07 * (csn_noise(u * vec2(0.17, 0.23) + 3.7) - 0.5);
		float soft = fine ? wall_holds(f, vec2(0.6, 0.4)) : 0.0;
		if (soft > 0.0) tone += 0.14 * soft * (csn_noise(u * vec2(1.7, 2.6) + 5.0) - 0.5);
		vec3 stone = vec3(tone);
		float one = wall_holds(f, vec2(0.95, 0.45));
		if (one > 0.0) {
			vec3 d = wall_dice(vec2(floor(x), row));
			stone *= 1.0 + one * ((d.x - 0.5) * 0.18 + (d.y - 0.5) * vec3(0.04, 0.0, -0.05));
			rough += one * 0.08 * (d.z - 0.5);
			lean = one * 0.014 * (d.zy - 0.5);
		}
		alb *= stone;
		float lines = 1.0 - smoothstep(0.25, 0.5, f.y / 0.45);
		if (lines > 0.0) {
			vec2 bed = wall_joint(u.y, 0.45, 0.008, f.y);
			vec2 head = wall_joint(x * 0.95, 0.95, 0.007, f.x);
			alb *= 1.0 - 0.45 * lines * max(bed.x, head.x);
			lean += 0.8 * lines * vec2(head.y, bed.y);
		}
	} else if (grain == 3) {
		// Boards, shingles and slates 0.14 m high, each lapping the one below; a tank's staves stand on end.
		bool staves = kind.x > 0.875;
		vec2 b = staves ? u.yx : u;
		vec2 g = staves ? f.yx : f;
		float row = floor(b.y / 0.14);
		float x = b.x / (staves ? 30.0 : 1.9) + wall_dice(vec2(row, 3.0)).x;
		float one = wall_holds(g, vec2(1.9, 0.14));
		vec3 d = wall_dice(vec2(floor(x), row));
		alb *= 1.0 + 0.04 * (csn_noise(u * vec2(0.19, 0.27) + 3.7) - 0.5) + one * 0.20 * (d.x - 0.5);
		vec2 lap = wall_joint(b.y, 0.14, 0.012, g.y);
		float lines = 1.0 - smoothstep(0.3, 0.6, g.y / 0.14);
		alb *= 1.0 - 0.5 * lines * lap.x;
		if (!staves) lean.y = 0.05 * one;
	} else if (grain == 0 && kind.x > 0.28) {
		float tone = (matt ? 0.07 : 0.025) * (csn_noise(u * vec2(0.19, 0.27) + 3.7) - 0.5);
		if (fine && !matt) {
			// (tile, enamel and sheet metal come in lots: each storey a little lighter or darker than the next, and in it each piece
			// 1.6 m wide. Real panels change by 13 to 46 parts in a hundred from one to the next, a tower of ours by 6 to 9. Not close
			// by: the pieces are cut by the town's own measure, and an edge ran across a door or along a window frame)
			vec2 piece = floor(u / vec2(1.6, 3.55));
			float off = smoothstep(0.01, 0.03, max(f.x, f.y));
			tone += 0.16 * off * (1.0 - smoothstep(1.0, 3.0, f.y)) * (wall_dice(vec2(piece.y, 17.0)).x - 0.5);
			tone += (kind.y < 0.05 ? 0.24 : 0.16) * off * wall_holds(f, vec2(1.6, 3.55)) * (wall_dice(piece).y - 0.5);
		}
		float soft = fine ? wall_holds(f, vec2(0.7, 0.5)) : 0.0;
		if (soft > 0.0) {
			if (matt) {      // stone trim, concrete, render: soft clouds
				tone += 0.15 * soft * (csn_noise(u * vec2(1.4, 2.1) + 5.0) - 0.5);
			} else {      // painted iron and sheet metal: smooth, its polish uneven by a few percent, never quite flat
				vec3 sheet = wall_grit(u * vec2(1.1, 0.9) + 9.0);
				rough *= 1.0 + 0.14 * soft * (sheet.x - 0.5);
				lean = -0.008 * soft * sheet.yz;
			}
		}
		alb *= 1.0 + tone;
	} else if (grain == 4) {
		// Hedges, planters, vines. A green leaf gives back 6 to 10 parts in a hundred of the light (the street trees' leaves), and
		// between the sprays it is nearly dark: 4 to 7 in all. The paints stand at 6 to 21 and are greener. Blossoms keep their
		// color. Clumps of 0.25 m, leaves of 4 cm, each turned its own way.
		float green = smoothstep(0.96, 1.12, alb.g / max(alb.r, alb.b));
		alb.rb = mix(alb.rb, alb.g * vec2(0.66, 0.36), 0.5 * green);
		alb *= mix(0.6, 0.2 + 0.03 / max(light, 0.03), green);
		float clumps = wall_holds(f, vec2(0.2));
		if (clumps > 0.0) {
			vec3 c = wall_grit(u * 4.1 + 7.0);
			alb *= 1.0 + clumps * 1.2 * (c.x - 0.5);
			lean = -0.2 * clumps * c.yz;
		}
		if (fine) {
			// Leaves of 4 cm, and in a pixel too large for them sprays twice as wide, then four times, each in its turn: without
			// them a tree in a planter was a smooth lump from 20 m on. What they keep of the contrast falls with their size.
			float size = max(f.x, f.y) * 23.0 * 1.7;
			if (size < 24.0) {
				float k = exp2(ceil(log2(max(size, 1.0))));
				vec3 leaf = wall_leaves(u, max(f.x, f.y), k);
				float next = smoothstep(0.6, 1.0, size / k);
				if (next > 0.0) leaf = mix(leaf, wall_leaves(u, max(f.x, f.y), 2.0 * k), next);
				float left = pow(max(size, 1.0), -0.3) * (1.0 - smoothstep(12.0, 24.0, size));
				alb = min(alb * mix(1.0, leaf.x, left), vec3(0.95));
				lean += left * leaf.yz;
			}
		}
	}
	float wide = max(f.x, f.y);
	if (fine && (grain == 0 && matt || grain == 2 && kind.x >= 0.66)) alb *= 1.0 + 0.32 * smoothstep(0.003, 0.012, wide) * wall_sand(u, wide);
	if (grain == 2 && kind.x < 0.66) {
		// Honed and polished granite: grains of 3 to 8 mm, pale feldspar and dark mica, lying across the stone at no angle of its own.
		rough *= 0.6;
		if (fine && wide < 0.006) {
			float near = 1.0 - smoothstep(0.002, 0.006, wide);
			vec2 g = mat2(vec2(0.78, 0.63), vec2(-0.63, 0.78)) * u;
			float mica = smoothstep(0.58, 0.80, csn_noise(g * 229.0 + 3.0));
			float spar = smoothstep(0.45, 0.75, csn_noise(g.yx * vec2(127.0, 101.0)));
			alb *= 1.0 + near * (0.018 + 0.20 * spar - 0.55 * mica * (1.0 - 0.8 * spar));
		}
	}
	// Close up: the sand in the face of a brick, the small pits and the tooling of stone.
	if (fine && matt && grain != 4 && wide < 0.012) {
		float near = 1.0 - smoothstep(0.004, 0.012, wide);
		vec3 pits = wall_grit(u * vec2(97.0, 117.0));
		alb *= 1.0 + near * 0.14 * (pits.x - 0.55);
		lean -= near * 0.07 * pits.yz;
		if (wide < 0.004) {
			near = 1.0 - smoothstep(0.0013, 0.004, wide);
			pits = wall_grit(u * vec2(331.0, 353.0));
			alb *= 1.0 + near * 0.12 * (pits.x - 0.5);
			lean -= near * 0.06 * pits.yz;
		}
	}
	return lean;
}

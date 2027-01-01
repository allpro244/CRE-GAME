// THE ROOFS in the photographic look (photo_look.x). Most of a picture from the air is roof, and New York's are two-sided: of
// 52 measured in six daylight photographs 46 in a hundred are white or pale coats, 29 black tar, cap sheet and rubber, 21 gray
// gravel, pavers and silver, 4 green or brick red. Hardly one is beige. mason.gdshader (the library's rooftops) and
// roofs.gdshader (world.gd _roof) share what is below. Needs snow.gdshaderinc (csn_hash, csn_noise).

const vec3 ROOF_LIGHT = vec3(0.2126, 0.7152, 0.0722);

// What a roofing is made of: it decides what the eye finds on it.
const float ROOF_NONE = 0.0;
const float ROOF_COAT = 1.0;      // sheets with a pale or silver coat
const float ROOF_TAR = 2.0;       // black sheets: tar, cap sheet, rubber
const float ROOF_GRIT = 3.0;      // gravel
const float ROOF_PLAIN = 4.0;     // a patch, a pad, the lid of a machine
const float ROOF_PAVE = 5.0;      // a stone face that lies flat: paving, if it is large enough
const float ROOF_OWN = 10.0;      // a whole flat roof in one face: 10 and more, what it is laid with by ROOF_MIX; the fraction is
                                  // this roof's own number

vec3 roof_gray(vec3 c, float light, float keep) {
	return light * mix(vec3(1.0), c / max(dot(c, ROOF_LIGHT), 0.0001), keep);
}

// The library's paint `s` (as on a screen), `c` (the same as light), `kind` = (roughness, metalness, grain), on a face that
// looks `up` (its normal's y), at height y. Gives the paint it has by daylight, and what it is made of.
//   The paints were picked for a yellower light and a softer picture, all near one pale tan. Each goes to where its own
//   material lies in the photographs, next to a white membrane that has seen some years (0.57 of the light: Cool Roof Rating
//   Council, aged): an old white coat 0.42, silver coat 0.33, gray cap sheet 0.24, pavers 0.22, gravel 0.15, tar 0.055,
//   rubber 0.045. Half of the library's roofings were gravel, a fifth of those in the photographs are: two of its three
//   gravels became a white coat and a black sheet.
// A building multiplies its paints by its own batch (mason.gd _tone: 6 in a hundred lighter or darker, 2 warmer or cooler),
// so a paint is known by its ratios, red to green and blue to green, and by how light it is, with room for that.
float roof_paint(vec3 s, inout vec3 c, inout vec3 kind, float up, float y) {
	if (kind.y > 0.01) return ROOF_NONE;
	float rg = s.r / max(s.g, 0.004);
	float bg = s.b / max(s.g, 0.004);
	float light = dot(c, ROOF_LIGHT);
	// shrubs in autumn gold (one of the library's ten garden palettes): this is a day in June
	if (abs(kind.z - 4.0) < 0.5) {
		if (rg > 1.1 && rg < 1.34 && bg < 0.45 && light < 0.26) c = vec3(0.62, 1.14, 0.4) * light * 0.75;
		return ROOF_NONE;
	}
	bool plain = kind.z < 0.5;
	if (plain && abs(kind.x - 0.8) < 0.01) {
		// red lead on a tank's legs and on a rig's frame: dark steel
		if (rg > 1.55 && rg < 1.67 && light < 0.11) {
			c = vec3(0.062, 0.058, 0.055);
			return ROOF_NONE;
		}
		// clay: the red lids of tanks are plywood, tile copings and chimney pots lose their orange
		if (rg > 1.4 && rg < 1.52 && bg > 0.75 && bg < 0.81) {
			if (light < 0.118 && up > 0.72 && up < 0.985) c = vec3(0.34, 0.255, 0.17);
			else if (s.g > 0.372 && s.g < 0.42) c = roof_gray(c, light * 0.85, 0.6);
			return ROOF_NONE;
		}
		// the gray lids of tanks: weathered boards
		if (up > 0.72 && up < 0.985 && rg > 1.03 && rg < 1.07 && bg > 0.9 && bg < 0.94 && light > 0.1 && light < 0.155) {
			c = roof_gray(c, light * 1.5, 0.4);
			return ROOF_NONE;
		}
	}
	// the brown machines are gray, as they are sold
	if (plain && abs(kind.x - 0.6) < 0.01 && rg > 1.025 && rg < 1.066 && bg > 0.85 && bg < 0.9 && light > 0.1 && light < 0.27) {
		c = roof_gray(c, light * 1.7, 0.3);
		return ROOF_NONE;
	}
	if (up < 0.985) {
		// the staves of a tank: cedar gone gray
		if (up < 0.5 && abs(kind.x - 0.8) < 0.01 && abs(kind.z - 3.0) < 0.5 && rg > 1.14 && rg < 1.27 && bg > 0.71 && bg < 0.87)
			c = roof_gray(c, light * 0.9 + 0.01, 0.42);
		return ROOF_NONE;
	}
	// from here on what lies flat
	if (kind.x > 0.89 && kind.x < 0.96 && abs(kind.z - 5.0) < 0.5) {
		if (kind.x < 0.93 || (s.g > 0.375 && rg > 1.008 && rg < 1.04 && bg > 0.92 && bg < 0.966)) {
			// A design's own flat roof: nearly all of them have one paint, the rest a row of their own. What this one is laid with
			// goes by its height, which all its faces share and its neighbours rarely do: each level of a building has its own roof.
			float h = csn_hash(vec2(floor(y * 20.0 + 0.5), 7.0));
			return ROOF_OWN + floor(h * 9.99) + 0.02 + 0.96 * fract(h * 137.0);
		}
		if (rg > 1.25) {
			if (bg < 0.8) return ROOF_NONE;                                   // (earth)
			c = roof_gray(c, light * 2.1, 0.04);                              // red cap sheet: the pale gray one most roofs have
			kind.x = 0.85;
			return ROOF_COAT;
		}
		if (rg < 0.94) {
			if (bg > 1.0) return ROOF_NONE;                                   // (a pit)
			c = roof_gray(c, light * 0.56, 0.5);                              // green cap sheet
			kind.x = 0.9;
			return ROOF_TAR;
		}
		if (rg > 1.09 && bg < 0.87) {
			c = roof_gray(c, light * 0.82, 0.42);                             // brown gravel: gray that leans to tan
			return ROOF_GRIT;
		}
		if (rg < 1.01) {
			c = roof_gray(c, light * 0.29, 0.3);                              // slag: a black sheet
			kind.x = 0.8;
			return ROOF_TAR;
		}
		if (light < 0.135) {
			c = roof_gray(c, light * 0.68, 0.4);                              // tar
			kind.x = 0.88;
			return ROOF_TAR;
		}
		// pale gravel has been coated white, concrete pavers are gray: their paints differ by half a hundredth of blue
		float coated = smoothstep(0.9545, 0.9625, rg * bg);
		c = roof_gray(c, mix(0.22, 0.42, coated) * pow(light / 0.31, mix(1.0, 0.5, coated)), 0.4);
		kind.x = mix(0.9, 0.6, coated);
		return coated > 0.5 ? ROOF_COAT : ROOF_GRIT;
	}
	if (plain && abs(kind.x - 0.6) < 0.01) {
		if (rg < 0.99 && bg > 0.985 && light < 0.52) light *= mix(0.38, 1.15, rg < 0.966 ? smoothstep(0.15, 0.17, light) : smoothstep(0.19, 0.225, light));  // rubber, or a cool pale gray
		else if (rg > 1.04 && rg < 1.105 && bg > 0.825 && bg < 0.9 && light < 0.5) light = 0.5 * pow(light / 0.338, 0.6);      // tan: a white that leans to cream
		else if (rg > 0.97 && rg < 1.036 && bg > 0.93 && bg < 0.99) light *= mix(1.0, pow(max(light, 0.16) / 0.226, 0.4), smoothstep(0.11, 0.15, light));      // silver, and white
		else return ROOF_NONE;
		light = min(light, 0.72);
		c = roof_gray(c, light, 0.4);
		kind.x = light > 0.15 ? 0.5 : 0.62;
		return light > 0.15 ? ROOF_COAT : ROOF_TAR;
	}
	if (plain && abs(kind.x - 0.8) < 0.01 && light > 0.12 && light < 0.4) {
		// the marks that standing water leaves go to the tone of their roof: clean
		float gain = 0.0;
		if (rg < 1.0 && bg > 0.95 && bg < 0.995) gain = light < 0.18 ? 0.36 : 1.4;
		else if (light > 0.19 && rg > 0.995 && rg < 1.045 && bg > 0.915 && bg < 0.95) gain = 1.5;
		else if (light > 0.19 && light < 0.32 && rg > 1.055 && rg < 1.1 && bg > 0.84 && bg < 0.878) gain = 1.78;
		if (gain > 0.0) {
			c = roof_gray(c, light * gain, 0.4);
			return ROOF_PLAIN;
		}
	}
	// a design's stone where it lies flat, for its terraces and the paving round its foot (the gardens of the library have the
	// row 0.85 and stay as they are)
	bool stone = plain ? kind.x > 0.69 && abs(kind.x - 0.85) > 0.01 : abs(kind.z - 2.0) < 0.5 && kind.x > 0.84;
	return stone && light > 0.2 && light < 0.62 && rg > 0.98 && rg < 1.2 && bg > 0.7 ? ROOF_PAVE : ROOF_NONE;
}

// Which corner of its face a vertex is. The library writes the corners of a face one after another, going round, and begins every
// triangle with the first, so their numbers alone say where a point lies on a rectangle: across it and along it, 0 to 1 each way.
// z: the number itself, by which a face of more than four corners gives itself away.
vec3 roof_corner(int id) {
	int k = id & 3;
	return vec3(k == 1 || k == 2 ? 1.0 : 0.0, k >= 2 ? 1.0 : 0.0, float(id & 4095));
}

// A repeating line `width` metres wide every `pitch` metres, as the share of a pixel of `px` metres that it fills.
float roof_line(float x, float pitch, float width, float px) {
	float d = abs(fract(x / pitch + 0.5) - 0.5) * pitch;
	float share = clamp((0.5 * width - d) / px + 0.5, 0.0, 1.0) - clamp((-0.5 * width - d) / px + 0.5, 0.0, 1.0);
	return mix(share, width / pitch, smoothstep(0.25, 0.5, px / pitch));
}

// Gravel, for a pixel of f metres: how light it is against its mean, and which way the top of a stone leans (town x and z).
// Stones of 2 to 5 cm, then the speckle they leave (a tenth lighter or darker from pixel to pixel in the photographs, at 5 to
// 10 cm a pixel), and the broad drift of a shovel. Each goes before it would flicker. p: metres from a corner of the roof,
// wide: metres in the town.
vec3 roof_grit(vec2 p, vec2 wide, float f) {
	vec3 o = vec3(1.0, 0.0, 0.0);
	float near = 1.0 - smoothstep(0.008, 0.024, f);
	if (near > 0.0) {
		// the nearest two of the nine stones round this spot
		vec2 g = p / 0.036;
		vec2 cell = floor(g);
		vec2 at = vec2(0.0);
		float d1 = 9.0;
		float d2 = 9.0;
		float tone = 0.0;
		for (int i = 0; i < 9; i++) {
			vec2 c = cell + vec2(float(i % 3) - 1.0, float(i / 3) - 1.0);
			float h = csn_hash(c + 0.37);
			vec2 r = c + 0.15 + 0.7 * vec2(h, fract(h * 57.31)) - g;
			float d = dot(r, r) * (0.7 + 0.9 * fract(h * 31.7));
			if (d < d1) { d2 = d1; d1 = d; at = r; tone = fract(h * 173.7); }
			else if (d < d2) d2 = d;
		}
		float gap = sqrt(d2) - sqrt(d1);
		o.x += near * (0.75 * (tone - 0.5) - 0.55 * (1.0 - smoothstep(0.0, 0.3, gap)) + 0.17);
		o.yz = -near * 0.75 * at;
	}
	// farther off a pixel holds several: what is left of them is a speckle, finer than the eye can follow
	float five = smoothstep(0.006, 0.02, f) * (1.0 - smoothstep(0.02, 0.055, f));
	if (five > 0.0) o.x += five * 0.62 * (csn_noise(p * 21.0) - 0.5);
	float ten = smoothstep(0.015, 0.045, f) * (1.0 - smoothstep(0.045, 0.12, f));
	if (ten > 0.0) o.x += ten * 0.42 * (csn_noise(p * 9.3 + 3.3) - 0.5);
	float thirty = smoothstep(0.04, 0.11, f) * (1.0 - smoothstep(0.12, 0.34, f));
	if (thirty > 0.0) o.x += thirty * 0.2 * (csn_noise(p * 3.1 + 9.1) - 0.5);
	o.x += 0.1 * (csn_noise(wide * 0.21 + 4.7) - 0.5);
	return o;
}

// A coated sheet or a cap sheet close up, q metres along it and across: the grain of its chips, and the strokes of the roller
// that run with it. Gone at 6 cm a pixel.
float roof_skin(vec2 q, float f) {
	float v = 1.0;
	float chips = 1.0 - smoothstep(0.004, 0.012, f);
	if (chips > 0.0) v += chips * 0.16 * (csn_noise(q * 130.0) - 0.5);
	float strokes = 1.0 - smoothstep(0.02, 0.06, f);
	if (strokes > 0.0) v += strokes * 0.1 * (csn_noise(q * vec2(1.9, 15.0) + 31.0) - 0.5);
	return v;
}

// A box of straight edges, 1 inside, for a pixel of w metres. lo, hi: its corners.
float roof_box(vec2 q, vec2 lo, vec2 hi, vec2 w) {
	vec2 a = clamp((q - lo) / w + 0.5, vec2(0.0), vec2(1.0)) - clamp((q - hi) / w + 0.5, vec2(0.0), vec2(1.0));
	return a.x * a.y;
}

// What a flat roof is laid with, by the share of each in the photographs (0 to 8 are the numbers of roofs.gdshader).
const int ROOF_MIX[10] = { 0, 0, 9, 5, 5, 1, 4, 6, 2, 2 };     // 9: a pale gray membrane

// A whole flat roof. q: metres along its longest side and across it; w: metres a pixel, each way; rim: metres in from the
// parapet; seed: 0 to 1, this roof's own; lined: 0 where its direction is not known, and nothing may run along it.
//   0 white membrane, 9 a pale gray one, 1 gravel, 2 tar, 4 pavers, 5 silver coat over tar, 6 rubber
void roof_deck(int laid, vec2 q, vec2 w, float rim, float seed, float lined, inout vec3 c, inout float rough, inout vec2 lean) {
	float f = max(w.x, w.y);
	float s1 = fract(seed * 17.63);
	float s2 = fract(seed * 91.37);
	vec2 off = vec2(seed, s1) * 97.0;
	vec2 cool = vec2(1.0 + 0.05 * (s2 - 0.45), 1.0 - 0.09 * (s2 - 0.4));      // red and blue against green: a little warm or cool
	float base;
	float sheet = 0.0;            // how wide a roll is, and how far one differs from the next
	float odd = 0.0;
	float lap = 0.0;
	float flash = 0.0;            // the strip that turns up at the parapet
	if (laid == 0) { base = mix(0.49, 0.62, s1); sheet = 1.95; odd = 0.09; lap = -0.24; flash = base * 0.8; rough = 0.5; }
	else if (laid == 9) { base = mix(0.33, 0.43, s1); sheet = 1.95; odd = 0.09; lap = -0.2; flash = mix(0.55, 0.16, step(0.5, s2)); rough = 0.52; }
	else if (laid == 5) { base = mix(0.27, 0.37, s1); sheet = 1.0; odd = 0.22; lap = -0.3; flash = base * 0.72; rough = 0.5; }
	else if (laid == 2) { base = mix(0.046, 0.072, s1); sheet = 1.0; odd = 0.26; lap = 0.28; flash = mix(0.27, 0.05, step(0.6, s2)); rough = 0.84; }
	else if (laid == 6) { base = mix(0.04, 0.056, s1); sheet = 3.05; odd = 0.1; lap = 0.3; flash = mix(0.05, 0.3, step(0.7, s2)); rough = 0.64; }
	else if (laid == 4) { base = mix(0.17, 0.28, s1); flash = 0.12; rough = 0.8; }
	else { base = mix(0.09, 0.2, s1); flash = mix(0.07, 0.3, step(0.5, s2)); rough = 0.93; }
	vec3 tint = vec3(cool.x, 1.0, cool.y);
	float v = 1.0;
	if (sheet > 0.0 && lined > 0.0) {
		float row = floor(q.y / sheet);
		float run = q.x + 7.0 * csn_hash(vec2(row, off.x)) + off.y;
		float batch = csn_hash(vec2(floor(run / 11.0), row) + off);
		float holds = lined * (1.0 - smoothstep(0.3, 0.75, w.y / sheet));
		v += holds * odd * (batch - 0.5);
		v += lined * lap * max(roof_line(q.y, sheet, 0.05, w.y), roof_line(run, 11.0, 0.05, w.x));
	} else if (laid == 4) {
		float holds = 1.0 - smoothstep(0.2, 0.5, f / 0.6);
		v += holds * 0.16 * (csn_hash(floor(q / 0.6) + off) - 0.5);
		v -= lined * 0.6 * max(roof_line(q.x, 0.6, 0.009, w.x), roof_line(q.y, 0.6, 0.009, w.y));
	} else if (laid == 1) {
		vec3 g = roof_grit(q, q + off, f);
		v = g.x;
		lean = g.yz * step(0.5, rim);
	}
	if (sheet > 0.0) v *= roof_skin(q, f);
	c = vec3(base * v) * tint;
	if (laid != 4 && laid != 1) {
		// a newer coat, rolled on with straight edges where something was mended: one in every other bay
		vec2 bay = vec2(9.5, 7.5);
		vec2 cell = floor((q + off) / bay);
		vec2 at = (q + off) - cell * bay;
		float has = csn_hash(cell + 3.1);
		if (has > 0.5 && lined > 0.0) {
			vec2 size = vec2(1.0 + 3.0 * csn_hash(cell + 11.7), 0.8 + 1.9 * csn_hash(cell + 23.9));
			vec2 lo = (bay - size) * vec2(csn_hash(cell + 5.3), csn_hash(cell + 7.9));
			float patch = roof_box(at, lo, lo + size, w);
			float new = laid == 0 || laid == 9 ? mix(0.66, 0.4, step(0.8, has)) : (laid == 5 ? mix(0.46, 0.07, step(0.8, has)) : mix(0.035, 0.28, step(0.85, has)));
			c = mix(c, vec3(new), patch * lined * 0.9);
		}
	}
	if (laid != 4) {
		// its drains, one in a bay of some 150 square metres, each in a shallow dip with a square of lead round it
		vec2 bay = vec2(12.0 + 5.0 * seed, 11.0 + 3.0 * s1);
		vec2 dg = (fract((q + off.yx) / bay) - 0.5) * bay;
		float d = length(dg);
		c *= 1.0 - 0.1 * (1.0 - smoothstep(0.3, 1.7, d)) * (1.0 - smoothstep(0.5, 1.5, f));
		float lead = roof_box(dg, vec2(-0.3), vec2(0.3), w) * smoothstep(0.5, 1.2, rim);
		c = mix(c, vec3(0.16), lead * lined * 0.8);
		c = mix(c, vec3(0.02), (1.0 - smoothstep(0.09 - 0.5 * f, 0.09 + 0.5 * f, d)) * min(1.0, 0.18 / f) * smoothstep(0.5, 1.2, rim));
	}
	// along the parapet: the flashing that turns up at the wall, and on a graveled roof the bare strip the stones are kept off
	float bare = laid == 1 ? 0.5 : (laid == 4 ? 0.3 : 0.24);
	c = mix(c, vec3(flash) * tint, clamp((bare - rim) / f + 0.5, 0.0, 1.0));
}

// The sheets and stones of one of the library's faces. what: roof_paint's answer; p: metres in the town; at: where on its face
// (roof_corner); first: its first corner, x and z in the town and its number; eye: the same point as the camera has it; f: metres
// a pixel; share: pixel_share; lean: how its surface tips (town x and z).
void roof_face(float what, vec2 p, vec3 at, vec3 first, vec3 eye, float f, float share, inout vec3 c, inout float rough, inout vec2 lean) {
	float kind = floor(what);
	vec2 near = p - first.xy;                                                 // (small numbers hold the small stones)
	if (kind == ROOF_GRIT) { vec3 g = roof_grit(near, p, f); c *= g.x; lean = g.yz; return; }
	if (kind == ROOF_PLAIN) return;
	// Where on its rectangle this is, 0 to 1 from the first corner towards the second and on towards the third.
	int turn = int(first.z + 0.5) & 3;
	vec2 on = at.xy - roof_corner(turn).xy;
	on = turn == 0 ? on : (turn == 1 ? vec2(on.y, -on.x) : (turn == 2 ? -on : vec2(-on.y, on.x)));
	// The rectangle's two sides in metres, out of how fast both change from pixel to pixel. Taken where the camera is, whose
	// numbers are small: in the town's they would tremble.
	vec3 px = dFdx(eye), py = dFdy(eye);
	vec2 ax = dFdx(on), ay = dFdy(on);
	float det = ax.x * ay.y - ax.y * ay.x;
	vec3 e1 = vec3(0.0);
	vec3 e2 = vec3(0.0);
	if (abs(det) > 1e-14) {
		e1 = (px * ay.y - py * ax.y) / det;
		e2 = (py * ax.x - px * ay.x) / det;
	}
	vec2 size = vec2(length(e1), length(e2));
	float lined = size.x * size.y > 0.0 && abs(dot(e1, e2)) < 0.12 * size.x * size.y ? 1.0 : 0.0;
	// the triangles of a rectangle are its corners 0 1 2 and 0 2 3: any other is a slice of a rounder face, where nothing lines up
	if (abs(at.z - first.z - (on.x > on.y ? on.x + on.y : 3.0 * on.y - on.x)) > 0.01) lined = 0.0;
	vec2 q = on * size;
	vec2 w = max(share * (abs(ax) + abs(ay)) * size, vec2(0.0001));
	if (size.x < size.y) { q = q.yx; w = w.yx; size = size.yx; }        // x runs along it, y across
	if (kind >= ROOF_OWN) {
		if (lined < 0.5) { q = near; w = vec2(max(f, 0.0001)); size = vec2(1e5); }
		vec2 rim = min(q, size - q);
		roof_deck(ROOF_MIX[int(kind - ROOF_OWN)], q, w, lined > 0.5 ? min(rim.x, rim.y) : 9.0, fract(what), lined, c, rough, lean);
		return;
	}
	if (lined < 0.5) return;
	float own = csn_hash(floor(first.xy * 4.0) + 0.5);
	if (kind == ROOF_PAVE) {
		if (size.y < 2.4) return;                                             // (a ledge, a coping)
		c = roof_gray(c, 0.22 * sqrt(dot(c, ROOF_LIGHT) / 0.33), 0.6);
		vec2 slab = size / max(vec2(1.0), round(size / 0.6));
		c *= 1.0 + 0.16 * (1.0 - smoothstep(0.12, 0.3, f)) * (csn_hash(floor(q / slab) + own * 91.0) - 0.5);
		c *= 1.0 - 0.6 * max(roof_line(q.x, slab.x, 0.009, w.x), roof_line(q.y, slab.y, 0.009, w.y));
		return;
	}
	bool dark = kind == ROOF_TAR;
	c *= roof_skin(q, f);
	if (size.y < 3.9) {
		c *= 1.0 + (dark ? 0.16 : 0.07) * (own - 0.5);      // one sheet: a tone of its own
		return;
	}
	float pitch = size.y / max(1.0, round(size.y / (dark ? 1.0 : 1.95)));
	float row = floor(q.y / pitch);
	float run = q.x + 11.0 * csn_hash(vec2(row, own * 91.0));
	float sheet = csn_hash(vec2(floor(run / 11.0) + 31.0 * own, row));
	float holds = 1.0 - smoothstep(0.3, 0.75, w.y / pitch);
	c *= 1.0 + holds * (dark ? 0.24 : 0.09) * (sheet - 0.5);
	c *= 1.0 + (dark ? 0.25 : -0.22) * max(roof_line(q.y, pitch, 0.05, w.y), roof_line(run, 11.0, 0.05, w.x));
}

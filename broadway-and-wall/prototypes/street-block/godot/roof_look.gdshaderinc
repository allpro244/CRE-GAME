// THE ROOFS in the photographic look (photo_look.x). Most of a picture from the air is roof, and New York's are black or white: of
// 127 places on roofs in seven daylight photographs 39 in a hundred are white or a pale gray, 17 silver, 22 black (tar, cap sheet,
// rubber), 19 gray or tan (gravel, pavers, cap sheet), 3 tile, copper, wood or metal. Hardly one is beige. mason.gdshader (the
// library's rooftops) and roofs.gdshader (world.gd _roof) share what is below. Needs snow.gdshaderinc (csn_hash, csn_noise).
// No texture is read.
// photo_look.x from 0.5 to 0.75 gives the tones alone, worked out at the corners of a face, for the low graphics settings.

const vec3 ROOF_LIGHT = vec3(0.2126, 0.7152, 0.0722);

// What a roofing is made of: it decides what the eye finds on it.
const float ROOF_SHINE = 0.42;    // how far a silver coat, aluminium flakes in tar, is a metal

const float ROOF_NONE = 0.0;
const float ROOF_COAT = 1.0;      // sheets with a pale or silver coat
const float ROOF_TAR = 2.0;       // black sheets: tar, cap sheet, rubber
const float ROOF_GRIT = 3.0;      // gravel
const float ROOF_PLAIN = 4.0;     // a patch, a pad, the lid of a machine
const float ROOF_PAVE = 5.0;      // a stone face that lies flat: paving, if it is large enough, else the top of a parapet or a cornice
const float ROOF_EDGE = 6.0;      // any other matt face that lies flat: the same, if it is narrow
const float ROOF_PATINA = 7.0;    // old copper, green
const float ROOF_GLASS = 8.0;     // the panes of a skylight
const float ROOF_OWN = 10.0;      // a whole flat roof in one face: 10 and more, what it is laid with by ROOF_MIX; the fraction is
                                  // this roof's own number

vec3 roof_gray(vec3 c, float light, float keep) {
	return light * mix(vec3(1.0), c / max(dot(c, ROOF_LIGHT), 0.0001), keep);
}

// A repeating line `width` metres wide every `pitch` metres, as the share of a pixel of `px` metres that it fills.
float roof_line(float x, float pitch, float width, float px) {
	float d = abs(fract(x / pitch + 0.5) - 0.5) * pitch;
	float share = clamp((0.5 * width - d) / px + 0.5, 0.0, 1.0) - clamp((-0.5 * width - d) / px + 0.5, 0.0, 1.0);
	return mix(share, width / pitch, smoothstep(0.25, 0.5, px / pitch));
}

// The green skin that copper has after some decades: pale and nearly gray, 0.29 red, 0.41 green, 0.32 blue (ECOSTRESS 0692). Darker
// here, as it is between rain and soot. light: of the paint that stood for it.
vec3 roof_patina(float light) { return vec3(0.84, 1.05, 0.91) * clamp(0.39 * sqrt(light), 0.12, 0.21); }

// It lies in pans half a metre wide between standing seams that run up the slope, and no two pans are quite alike. x: metres along
// the eave; y: up the slope; f: metres a pixel. Gives how light a spot is against the whole.
float roof_pans(float x, float y, float f) {
	float pan = floor(x / 0.5);
	float own = csn_hash(vec2(pan, floor(y / 2.4 + 7.0 * csn_hash(vec2(pan, 3.0)))));
	float v = 1.0 + 0.3 * (1.0 - smoothstep(0.2, 0.5, f)) * (own - 0.5) - 0.5 * roof_line(x, 0.5, 0.035, f);
	return v * (1.0 + 0.34 * (1.0 - smoothstep(0.7, 2.5, f)) * (csn_noise(vec2(x * 0.9, y * 0.16) + 7.0) - 0.5));
}

// A cornice of the same metal, or any face of it that stands upright: long sheets with a soldered joint every 2.4 m. Pans half a
// metre wide on one look like tiles.
float cornice_sheet(float x, float y, float f) {
	float v = 1.0 + 0.1 * (csn_hash(vec2(floor(x / 2.44), 3.0)) - 0.5) - 0.22 * roof_line(x, 2.44, 0.02, f);
	return v * (1.0 + 0.24 * (1.0 - smoothstep(0.5, 2.0, f)) * (csn_noise(vec2(x * 0.8, y * 2.3) + 11.0) - 0.5) + 0.2 * (1.0 - smoothstep(0.02, 0.1, f)) * (csn_noise(vec2(x * 9.0, y * 17.0)) - 0.5));
}

// What a design's own flat roof is laid with (0 to 8 are the numbers of roofs.gdshader):
//   0 white membrane, 9 a pale gray one, 1 gravel, 2 tar, 4 pavers, 5 silver coat over tar, 6 rubber
// One of the library's rooftops lies on nearly every roof and leaves a strip of this one along the parapet. Five strips in ten
// were white or silver, a pale rim round the roof within: now two are, and five are black, as flashing is.
const int ROOF_MIX[10] = { 0, 5, 1, 1, 4, 6, 6, 2, 2, 2 };

// How much a white roof gives back. New ones give back three quarters, and a picture of a town where they all did was paper white in
// 23 places of a thousand, photographs in 2 to 5. A year of city air takes half, and the rest goes to the camera: from the air 0.11
// comes out at 108 of 255 with the sun behind it and at 189 against the sun, and white has to pass in both. One roof in seven is new.
// (At 0.17 to 0.28, and one in ten new, the lightest even patches of three pictures had L* 74 to 88, and those of four photographs 85 to 95.)
float roof_white(float a) { return mix(0.19, 0.33, a) + 0.16 * smoothstep(0.85, 1.0, a); }

// Dust is brown. Of 66 sunlit roofs in two photographs half give back 1.14 times as much red as green and 0.82 times as much blue, the
// dark ones 1.27 and 0.78 times, as more of what one sees of them is dust. With less red than that a roof is olive.
vec3 roof_dust(float dusty) { return mix(vec3(1.05, 1.0, 0.94), vec3(1.22, 1.0, 0.78), dusty); }

// Aluminium in tar mirrors the sky, which makes it bluer than all other roofs, in every photograph: there it is gray among brown
// ones. Painted gray it was blue here (14 of 255 more blue than red), so its dust takes the sky's blue out again.
vec3 roof_silver(float dusty) { return mix(vec3(1.1, 1.0, 0.91), vec3(1.18, 1.0, 0.82), dusty); }

// Its tone and how rough it is, before anything is drawn on it. seed: 0 to 1, this roof's own.
void roof_base(int laid, float seed, out vec3 c, out float rough) {
	float a = fract(seed * 17.63);
	float b = fract(seed * 91.37);
	float light;
	if (laid == 0) { light = roof_white(a); rough = 0.5; }
	else if (laid == 9) { light = mix(0.13, 0.26, a); rough = 0.52; }
	else if (laid == 5) { light = mix(0.11, 0.26, a); rough = 0.42; }
	else if (laid == 2) { light = mix(0.019, 0.052, a); rough = 0.84; }
	else if (laid == 6) { light = mix(0.019, 0.042, a); rough = 0.64; }
	else if (laid == 4) { light = mix(0.1, 0.25, a); rough = 0.8; }
	else { light = mix(0.06, 0.18, a); rough = 0.93; }
	c = light * (laid == 5 ? roof_silver(b) : roof_dust(b));
}

// What a parasol is covered with: y, how high it stands, tells one terrace from the next.
vec3 roof_canvas(float y) {
	float h = csn_hash(vec2(floor(y * 0.125), 5.0));
	return h < 0.5 ? vec3(0.56, 0.54, 0.48) : (h < 0.75 ? vec3(0.4, 0.36, 0.28) : (h < 0.9 ? vec3(0.075, 0.1, 0.075) : vec3(0.2, 0.21, 0.22)));
}

// The library's paint `s` (as on a screen), `c` (the same as light), `kind` = (roughness, metalness, grain), on a face that
// looks `up` (its normal's y), at height y. Gives the paint it has by daylight, and what it is made of.
//   The paints were picked for a yellower light and a softer picture, all near one pale tan. Each goes to where its own
//   material lies in the sun in eight daylight photographs of New York, by 132 places on their roofs. The middle one of the
//   white roofs there has L* 86, of the silver ones 69, gray sheet and pavers 63, gravel 60, black 38. In this look's light (a
//   clear day, the sun at 44 degrees) a tone of 0.05 comes out at 39, 0.12 at 61, 0.18 at 72, 0.25 at 80, 0.35 at 88, 0.55 at 95.
//   Half of the library's roofings were gravel, a sixth of those in the photographs are: two of its three gravels became a
//   white coat and a silver one. How its sheets, patches and seams differ is kept, softer: the square root.
// A building multiplies its paints by its own batch (mason.gd _tone: 6 in a hundred lighter or darker, 2 warmer or cooler) and
// a corner holds them in 8 bits, so a paint is known by its ratios, red to green and blue to green, and by how light it is, with
// room for both. Two of them that could be taken for each other end near each other.
float roof_paint(vec3 s, inout vec3 c, inout vec3 kind, float up, float y) {
	// Machines and vents have a row of their own (mason/mats/roofplain.txt, `paint`), and are plain in all else. By their tones alone
	// the cream and white window frames of six fronts were taken for them.
	bool machine = kind.z > 6.5 && abs(kind.x - 0.6) < 0.01;
	if (machine) kind.z = 0.0;
	if (kind.z > 6.5) {
		// cloth, and other matt paint: a roof's parasols were striped orange, blue and yellow, its chairs and pots as loud
		if (y > 6.0) {
			if (up > 0.86 && up < 0.985) c = roof_canvas(y);
			else if (up > 0.3 || (s.r > s.g * 1.38 && s.b < s.g * 0.8)) c = roof_gray(c, dot(c, ROOF_LIGHT), 0.55);
		}
		return ROOF_NONE;
	}
	// the lit ceilings of glass over a daylight factory: panes by day like all others up there, and no mint (the lamp stays what it is)
	if (abs(kind.z - 6.0) < 0.5 && up > 0.25 && y > 6.0 && s.r < s.g) {
		c = roof_gray(c, 0.17, 0.3);      // (the mean of all panes: the low settings draw them all alike)
		return ROOF_GLASS;
	}
	if (up < 0.985 && (kind.z > 4.5 || abs(kind.z - 1.5) < 0.6)) {
		if (up > 0.25 && y > 3.0 && kind.y > 0.05) c = roof_gray(c, dot(c, ROOF_LIGHT) * 0.65, 0.55);      // (clay tiles are brown more than orange)
		return ROOF_NONE;      // (a wall of brick, stone or render: most corners end here)
	}
	float rg = s.r / max(s.g, 0.004);
	float bg = s.b / max(s.g, 0.004);
	float light = dot(c, ROOF_LIGHT);
	// (its building's number: what all its ledges of one paint share; none for the steps and stoops at its foot)
	float own = y < 3.0 ? 0.0 : 0.02 + 0.96 * csn_hash(vec2(dot(floor(s * 255.0 + 0.5), vec3(1.0, 7.0, 3.0)), 3.0));
	// Copings of aluminium and of sheet metal: a white line round every glass building from above. (roof_face leaves the lids of
	// machines, which have the same paint and are short. The topmost strips of a vault are not quite level, and keep its tone.)
	if (up > 0.9999 && y > 6.0 && kind.y > 0.05 && kind.x > 0.34 && abs(kind.x - 0.7) > 0.01 && light > 0.12 && rg > (kind.y < 0.55 ? 0.85 : 0.9)) return ROOF_EDGE + 0.27 + 0.7 * own;
	// the lanterns on domes and slate roofs: gilded all over, a yellow drop in every picture from the air. Bronze
	if (kind.y > 0.55 && y > 6.0 && rg > 1.28 && rg < 1.4 && bg < 0.45) {
		c = roof_gray(c, light * 0.4, 0.5);
		return ROOF_NONE;
	}
	if (kind.y > 0.21) {
		if (up < 0.2 || y < 3.0) return ROOF_NONE;
		if (rg > 1.4 && y > 6.0) c = roof_gray(c, light * 0.9, 0.45);                  // (bright metal: vaults in bronze sheet are brown, not orange)
		if (rg > 0.9 || kind.y < 0.55) return ROOF_NONE;
		c = roof_gray(c, 0.17, 0.3);                                                  // (the blue panes of a daylight factory's long skylight)
		return ROOF_GLASS;
	}
	// copper roofs, domes, cornices: a dark teal there. The sheds and monitors on flat roofs have a paint of their own, and two in three
	// of those are of zinc or of copper coated with lead: of 127 places on roofs in seven photographs four at most are green copper
	if (kind.z < 0.5 && kind.x > 0.54 && kind.x < 0.81 && (kind.x > 0.65 || kind.y > 0.05) && rg > 0.6 && rg < (kind.x > 0.75 ? 0.845 : 0.79) && bg > 0.83 && bg < 0.945 && light > 0.1) {
		c = kind.x > 0.75 && fract(own * 13.0) < 0.66 ? vec3(0.165, 0.174, 0.186) * sqrt(light * 4.3) : roof_patina(light);
		kind = vec3(0.75, 0.0, kind.z);
		return ROOF_PATINA;
	}
	// cornices of sheet metal and of cast iron, where they lie flat
	if (up > 0.9999 && y > 6.0 && (abs(kind.x - 0.7) < 0.01 ? kind.y > 0.05 && kind.y < 0.15 :
			abs(kind.x - 0.6) < 0.01 && kind.y < 0.05 && rg > 1.055 && rg < 1.12 && bg > 0.925 && light > 0.18 && light < 0.5)) {
		kind = vec3(0.75, 0.0, kind.z);
		return ROOF_EDGE + own;
	}
	// sloping roofs of zinc are hardly blue
	if (up > 0.25 && up < 0.9999 && y > 3.0 && kind.y > 0.05 && kind.y < 0.15 && abs(kind.x - 0.55) < 0.01) {
		c = roof_gray(c, light * 0.85, 0.5);
		return ROOF_NONE;
	}
	if (kind.y > 0.01) {
		// greenhouses: one looks through their panes, and they are no mint
		if (up > 0.2 && up < 0.985 && y > 6.0 && abs(kind.x - 0.1) < 0.01 && light > 0.2) c = roof_gray(c, light * 0.5, 0.4);
		// the panes of skylights: all one pale blue gray there
		if (up < 0.2 || y < 3.0 || abs(abs(kind.x - 0.25) - 0.05) > 0.01 || abs(kind.y - 0.1) > 0.01 || light < 0.05 || bg > 1.2) return ROOF_NONE;
		c = roof_gray(c, 0.17, 0.3);
		return ROOF_GLASS;
	}
	// Beds in autumn gold, mustard and straw (half of the library's ten garden palettes have them) and maples in scarlet are green,
	// as all summer. (wall_face gives green leaves the tone of real ones, and would take these for blossoms)
	if (abs(kind.z - 4.0) < 0.5) {
		if (up > 0.985 && y > 6.0 && ((bg > 0.575 && bg < 0.66 && rg > 0.83 && rg < 1.04) || (bg > 0.73 && bg < 0.77 && rg > 1.26 && rg < 1.34))) {
			// sedum in trays: olive, straw and rust side by side, as dull as it is in a dry month, and as rough as gravel
			c = mix(c, vec3(light), 0.3) * 0.42;
			kind = vec3(0.95, 0.0, 5.0);
			return ROOF_GRIT;
		}
		if (rg > 0.86) {
			if (bg < 0.8) c = mix(c / light, vec3(0.62, 1.14, 0.4), rg < 1.55 ? 0.75 : 0.93) * 0.28 * sqrt(light);
			else c = mix(c, vec3(0.05, 0.09, 0.03), 0.5);                         // (half of what one sees of a bed in flower is its leaves)
		}
		return ROOF_NONE;
	}
	bool plain = kind.z < 0.5;
	// the water of a pool, paler than paint
	if (plain && kind.x < 0.11 && up > 0.985 && rg < 0.5 && y > 3.0) {
		c = roof_gray(c, light, 0.45);
		return ROOF_NONE;
	}
	if (plain && abs(kind.x - 0.8) < 0.01) {
		// red lead on a tank's legs and on a rig's frame: dark steel
		if (rg > 1.55 && rg < 1.67 && light > 0.064 && light < 0.09) {
			c = vec3(0.062, 0.058, 0.055);
			return ROOF_NONE;
		}
		// clay: the red lids of tanks are plywood, tile copings and chimney pots lose their orange
		if (rg > 1.38 && rg < 1.54 && bg > 0.74 && bg < 0.82) {
			if (light > 0.08 && light < 0.118 && rg > 1.445 && bg > 0.76 && up > 0.45 && up < 0.985) c = vec3(0.27, 0.192, 0.108);      // (on photographs 190 145 110 to 215 170 110 in the sun: the tan dots by which one knows a tank from afar)
			else if (s.g > 0.372 && s.g < 0.42 && bg < 0.795) c = roof_gray(c, light * 0.85, 0.6);
			else return up > 0.985 && y > 4.0 ? ROOF_EDGE + own : ROOF_NONE;      // (and a coping of terracotta is flashed like any other)
			return ROOF_PLAIN;
		}
		// the gray lids of tanks: weathered boards
		if (up > 0.72 && up < 0.985 && rg > 1.02 && rg < 1.08 && bg > 0.89 && bg < 0.95 && light > 0.1 && light < 0.155) {
			c = roof_gray(c, light * 1.35, 0.4);
			return ROOF_PLAIN;
		}
	}
	// Machines. A building has one of four kinds, and all four were near white: the same white box with black fans on every roof.
	// Sheet metal under the same sun is half as light as a white roof: putty, beige, galvanized (and vents with it), white
	if (machine && light > 0.1) {
		bool putty = rg > 1.025 && rg < 1.066 && bg > 0.85 && bg < 0.9 && light < 0.27;
		if (putty || (rg > 1.006 && rg < 1.034 && bg > 0.9 && bg < 0.932)) {
			c = putty ? roof_gray(c, light * 0.7, 0.8) : c * 0.56;
			return ROOF_NONE;
		}
		if (up < 0.985 && light > 0.2 && rg > 0.94 && rg < 1.02 && bg > 0.94) c *= rg < 0.97 ? 0.55 : 0.64;      // (their lids have the paints of roofing, and are toned with it below)
	}
	if (up < 0.985) {
		// sheets painted red, as below
		if (plain && up > 0.25 && y > 6.0 && abs(kind.x - 0.6) < 0.01 && rg > 1.45 && rg < 1.9 && bg > 0.78 && bg < 0.9 && light > 0.05 && light < 0.17) c = roof_gray(c, light * 0.8, fract(own * 17.0) < 0.35 ? 0.5 : 0.1);
		// the sheds of roof gardens, all mint green
		if (plain && y > 6.0 && abs(kind.x - 0.85) < 0.01 && rg > 0.7 && rg < 0.78 && bg > 0.87 && bg < 0.95 && light > 0.2 && light < 0.33) c = roof_gray(c, light * 0.7, 0.35);
		if (up < 0.5 && abs(kind.z - 3.0) < 0.5 && kind.x > 0.74 && kind.x < 0.91 && rg > 1.14 && light > 0.075) {
			// the staves of a tank: cedar gone gray (the row 0.85 has the clapboards of houses, too, all paler than these)
			bool houses = abs(kind.x - 0.85) < 0.01;
			if (houses ? y > 6.0 && rg > 1.2 && rg < 1.42 && bg < 0.72 : rg < 1.36 && bg > 0.66 && bg < 0.87) c = roof_gray(c, min(light * 0.6 + 0.01, 0.11), 0.3);
			else if (y > 6.0 && rg > 1.22 && bg < 0.7) c = roof_gray(c, light * 0.65, 0.4);      // other wood up there: brown, not orange
		}
		return ROOF_NONE;
	}
	// wooden decks: gone gray, not orange
	if (abs(kind.z - 3.0) < 0.5 && y > 3.0) {
		c = roof_gray(c, light * 0.95, 0.42);
		return ROOF_NONE;
	}
	// terraces: terracotta is red brown and not orange, sandstone hardly tan, a planter not teal
	if (plain && abs(kind.x - 0.85) < 0.01 && y > 3.0 && (rg > 1.12 || (rg < 0.85 && bg > 0.85))) {
		c = roof_gray(c, light * (rg > 1.3 ? 0.55 : 0.88), 0.5);
		if (rg > 1.3) return ROOF_NONE;
	}
	// sand and paths of stone dust
	if (kind.x > 0.98 && abs(kind.z - 5.0) < 0.5 && y > 3.0) {
		c = roof_gray(c, light * 0.75, 0.5);
		return ROOF_NONE;
	}
	// from here on what lies flat. The library has one paint for each roofing; a coat put on last year is twice as light as one of
	// ten years ago, so each roof has its own, by the height it lies at (all its sheets share that, near enough, and neighbours don't),
	// and there are as many of one tone as of another
	float lot = abs(2.0 * fract(y * 0.46 + 0.21) - 1.0);
	float dusty = abs(2.0 * fract(y * 0.71 + 0.4) - 1.0);
	vec3 dust = roof_dust(dusty);
	vec3 dark = dust * vec3(1.1, 1.0, 0.92);
	// (its sheets, patches and seams are a tenth to a third lighter or darker than it: as far apart as on the photographs, where a roof
	// changes by 6 to 12 in a hundred from patch to patch)
	if (kind.x > 0.89 && kind.x < 0.96 && abs(kind.z - 5.0) < 0.5) {
		if (y < 0.5) return light > 0.2 ? ROOF_PAVE : ROOF_NONE;               // (the ground round a house: no house stands higher)
		if (kind.x < 0.93 || (s.g > 0.375 && s.g < 0.47 && rg > 1.005 && rg < 1.046 && bg > 0.92 && bg < 0.97)) {
			// A design's own flat roof: nearly all of them have one paint, the rest a row of their own. What this one is laid with
			// goes by its height and its building's batch of paint. All its faces share both, its neighbours do not, and each level
			// of a building has its own roof.
			float h = csn_hash(vec2(floor(y * 20.0 + 0.5), 7.0 + dot(floor(s * 255.0 + 0.5), vec3(1.0, 7.0, 3.0))));
			own = 0.02 + 0.96 * fract(h * 137.0);
			int laid = ROOF_MIX[int(h * 9.99)];
			roof_base(laid, own, c, kind.x);
			kind.y = laid == 5 ? ROOF_SHINE : 0.0;
			return ROOF_OWN + floor(h * 9.99) + own;
		}
		if (bg > 1.02 && light < 0.04) return ROOF_NONE;                      // (a pit)
		if (rg > 1.25) {
			if (bg < 0.8) return ROOF_NONE;                                   // (earth)
			c = roof_gray(c, mix(0.055, 0.15, lot) * (light / 0.11), 0.04) * dust;                   // red cap sheet: the gray one most roofs have
			kind.x = 0.85;
			return ROOF_COAT;
		}
		if (rg < 0.94) {
			if (bg > 1.0) return ROOF_NONE;
			c = roof_gray(c, 0.046 * (light / 0.148), 0.08) * dark;                  // green cap sheet: dark, and hardly green
			kind.x = 0.9;
			return ROOF_TAR;
		}
		if (rg > 1.09 && bg < (light < 0.11 ? 0.91 : 0.87)) {
			c = roof_gray(c, mix(0.055, 0.135, lot) * (light / 0.18), 0.55);                   // brown gravel, and its dark drifts: gray that leans to tan
			return ROOF_GRIT;
		}
		if (rg < 1.018) {
			c = roof_gray(c, mix(0.11, 0.26, lot) * pow(light / 0.18, 1.3), 0.3) * roof_silver(dusty);      // slag: coated silver
			kind = vec3(0.42, ROOF_SHINE, kind.z);
			return ROOF_COAT;
		}
		if (light < 0.135) {
			c = roof_gray(c, mix(0.019, 0.05, lot) * (light / 0.082), 0.3) * dark;          // tar
			kind.x = 0.88;
			return ROOF_TAR;
		}
		// pale gravel, the roofing of every third roof, is anything there between black and white; concrete pavers are gray: a
		// hundredth of blue lies between the two
		float coated = smoothstep(0.944, 0.972, rg * bg);
		c = roof_gray(c, min(mix(0.175, exp2(mix(-4.9, -1.5, lot)), coated) * mix(sqrt(light / 0.31), pow(light / 0.31, 1.3), coated), 0.6), 0.25) * dust;
		kind.x = mix(0.85, 0.6, coated);
		return ROOF_COAT;
	}
	if (plain && abs(kind.x - 0.6) < 0.01) {
		float paint = light;
		if (rg > 1.45 && rg < 1.9 && bg > 0.78 && bg < 0.9 && light > 0.05 && light < 0.17) {
			c = roof_gray(c, light * 0.8, 0.5);                                   // painted red: an old oxide, not orange
			return ROOF_PLAIN;
		}
		// The band along a black roof's parapet is black as well, on three in five: on the rest its batch of paint is too near to other
		// grays. (A warmer or cooler batch changes red and blue, and not red times blue)
		bool band = !machine && light > 0.225 && light < 0.3 && abs(rg * bg - 0.972) < 0.006 && abs(rg - bg) < 0.03;
		if (band) light = 0.07;
		if (band || rg < bg) {
			if (light < 0.055 || rg < 0.93 || bg > 1.05 || light > 0.52) return light > 0.3 && y > 6.0 ? ROOF_EDGE + own : ROOF_NONE;      // (black paint stays what it is)
			light *= mix(0.32, mix(0.5, 0.95, lot) * sqrt(light / 0.367), rg < 0.966 ? smoothstep(0.16, 0.18, light) : smoothstep(0.19, 0.225, light));      // rubber, or a cool pale gray
		} else if (rg > 1.04 && rg < 1.105 && bg > 0.825 && bg < 0.9 && light > 0.14 && light < 0.5) {
			light = mix(0.16, 0.31, lot) * pow(light / 0.338, 1.3);               // tan: a white that leans to cream
		} else if (rg > 0.965 && rg < 1.036 && bg > 0.925) {
			float white = smoothstep(0.33, 0.39, light);
			light = mix(light, mix(mix(0.11, 0.26, lot) * pow(max(light, 0.16) / 0.3, 1.5), roof_white(lot) * pow(light / 0.445, 1.5), white), smoothstep(0.11, 0.15, light));
			// (silver, and white. By the paint: its tone on this roof would part the sheets of one coat in metal and matt)
			kind.y = paint > 0.224 ? ROOF_SHINE * (1.0 - white) : 0.0;
		} else return light > 0.2 && y > 6.0 ? ROOF_EDGE + own : ROOF_NONE;      // (the tops of fronts painted cream and white)
		light = min(light, 0.6);
		c = roof_gray(c, light, 0.32) * mix(vec3(1.0), dust, kind.y > 0.05 ? 0.3 : 0.7);      // (least on silver)
		bool coat = light > 0.15 || kind.y > 0.05;
		kind.x = coat ? 0.5 : 0.62;
		return coat ? ROOF_COAT : ROOF_TAR;
	}
	bool rubber = abs(kind.x - 0.65) < 0.01;                                   // (the row of its marks alone, roofplain.txt RubW)
	if (plain && (rubber || abs(kind.x - 0.8) < 0.01) && light > 0.12 && light < 0.4) {
		// the marks that standing water leaves go to the tone of their roof: clean
		float gain = 0.0;
		if (rubber) gain = rg < 1.008 && bg > 0.95 && bg < 0.995 ? 0.34 : 0.0;
		else if (rg < 1.008 && bg > 0.95 && bg < 0.995) gain = light < 0.18 ? 0.0 : 1.03;
		else if (light > 0.19 && rg > 0.995 && rg < 1.045 && bg > 0.915 && bg < 0.95) gain = light < 0.28 ? 1.02 : 1.2;
		else if (light > 0.19 && light < 0.32 && rg > 1.055 && rg < 1.1 && bg > 0.84 && bg < 0.878) gain = 1.32;
		if (gain > 0.0) {
			c = roof_gray(c, light * gain, 0.4);
			return y > 6.0 ? ROOF_EDGE + 0.99 : ROOF_PLAIN;      // (pale copings have the same paint, and roof_face knows one by its length)
		}
	}
	// the flashing along a parapet: lead and felt, not olive
	if (plain && abs(kind.x - 0.8) < 0.01 && light > 0.08 && light < 0.2 && rg > 1.02 && rg < 1.085 && bg > 0.87 && bg < 0.96) {
		c = roof_gray(c, light, 0.35);
		return y < 3.0 ? ROOF_NONE : ROOF_PLAIN;
	}
	// a design's stone where it lies flat, for its terraces and the paving round its foot (the gardens of the library have the
	// row 0.85 and stay as they are)
	bool stone = plain ? kind.x > 0.69 && abs(kind.x - 0.85) > 0.01 : abs(kind.z - 2.0) < 0.5 && kind.x > 0.84;
	if (stone && light > 0.2 && light < 0.62 && rg > 0.98 && rg < 1.2 && bg > 0.7) return ROOF_PAVE + own;
	return (stone || plain && kind.x > 0.64 || abs(kind.z - 1.5) < 0.6) && light > (rg > 1.2 ? 0.03 : 0.12) && own > 0.0 ? ROOF_EDGE + own : ROOF_NONE;
}

// The top of a parapet, of a cornice, of a course: nearly every building showed a bright stone rim from above, as if it were drawn
// round its roof. On photographs hardly one does: they are capped or flashed, in lead, zinc and dark membrane, or coped in
// bluestone, and where they are of the wall's own stone they are as light as the wall. c: its paint; own: its building's number.
vec3 roof_edge(vec3 c, float own) {
	float light = dot(c, ROOF_LIGHT);
	if (own < 0.25) return roof_gray(c, min(light * 0.5, 0.19), 0.55);         // the wall's own stone, darker for the rain it lies in
	if (own < 0.55) return mix(0.12, 0.17, fract(own * 31.0)) * vec3(1.02, 1.0, 0.95);      // lead, zinc
	if (own < 0.8) return mix(0.085, 0.12, fract(own * 31.0)) * vec3(0.98, 1.0, 1.01);      // bluestone
	return mix(0.045, 0.07, fract(own * 31.0)) * vec3(1.0);                    // membrane, painted iron
}

// Which corner of its face a vertex is. The library writes the corners of a face one after another, going round, and begins every
// triangle with the first, so their numbers alone say where a point lies on a rectangle: across it and along it, 0 to 1 each way.
// z: the number itself, by which a face of more than four corners gives itself away.
vec3 roof_corner(int id) {
	int k = id & 3;
	return vec3(k == 1 || k == 2 ? 1.0 : 0.0, k >= 2 ? 1.0 : 0.0, float(id & 16383));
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

// No two metres of a roof are quite alike, however well it is kept: sun, rain and the last mending but one. On photographs from 300 to
// 700 m a roof has two or three tones, each some metres wide with an edge of its own, and wanders by 14 to 23 of 255 levels: where a
// coat has worn off or was never renewed, and where a puddle dried, its floor a little darker with a fine rim. at: metres in the
// town, so that sheets and patches share it; pale: 1 on a white or silver coat, where the specks show that grow in the last of the damp.
// Close by the eye has sheets and seams to go by, and the same wear at its full strength looks like marble: two fifths of it there.
// (No if round any of these noises: one alone made mason.gdshader three times as dear on a real card's compiler.)
float roof_worn(vec2 at, float f, float pale) {
	// (all of it goes together, before two pixels cover one of the broad patches: what is finer goes sooner. With the broad ones left
	// standing a roof had other stains from afar than close by, and far ones glittered as the camera moved)
	float holds = 1.0 - smoothstep(1.4, 3.2, f);
	if (holds <= 0.0) return 1.0;
	float deep = mix(0.42, 1.0, smoothstep(0.12, 0.5, f));
	float broad = csn_noise(at * 0.13 + 3.7);
	float v = 1.0 + 0.8 * deep * holds * (broad - 0.5);
	float patch = csn_noise(at * vec2(0.37, 0.43) + 1.3 * broad + 11.3);      // (bent a little round the broad ones, or both lie on one grid)
	float fine = csn_noise(at.yx * 1.1 + 1.5 * patch + 5.1);
	float small = 1.0 - smoothstep(0.5, 1.2, f);
	v += holds * 0.85 * deep * (patch - 0.5) + small * 0.28 * (fine - 0.5);
	float soft = 0.04 + 0.03 * f;
	float two = 0.5 * broad + 0.35 * patch + 0.15 * mix(0.5, fine, small);
	v -= holds * 0.5 * deep * smoothstep(0.5 - soft, 0.5 + soft, two);
	v -= small * 0.06 * smoothstep(0.0, 0.006, two - 0.62) * smoothstep(0.09, 0.0, two - 0.62);      // (dark at the rim, paler to the middle)
	// specks come in swarms: from afar a swarm is a darker stretch
	float swarm = holds * pale * smoothstep(0.42, 0.66, patch);
	float near = 1.0 - smoothstep(0.1, 0.25, f);
	float specks = mix(0.25, smoothstep(0.52, 0.8, csn_noise(at * vec2(5.3, 3.7) + 7.7)), near);
	return max(v - 0.38 * swarm * specks + holds * (0.25 * deep + 0.045 * pale), 0.35);
}

// A box of straight edges, 1 inside, for a pixel of w metres. lo, hi: its corners.
float roof_box(vec2 q, vec2 lo, vec2 hi, vec2 w) {
	vec2 a = clamp((q - lo) / w + 0.5, vec2(0.0), vec2(1.0)) - clamp((q - hi) / w + 0.5, vec2(0.0), vec2(1.0));
	return a.x * a.y;
}

// What is drawn on a whole flat roof of tone c (roof_base). q: metres along one side and across it; w: metres a pixel,
// each way; rim: metres in from the parapet; seed: this roof's own number; lined: 0 where its direction is not known, and nothing
// may run along it. lean: how its surface tips, along q.
void roof_deck(int laid, vec2 q, vec2 w, float rim, float seed, float lined, inout vec3 c, inout vec2 lean) {
	float f = max(w.x, w.y);
	float s1 = fract(seed * 17.63);
	float s2 = fract(seed * 91.37);
	vec2 off = vec2(seed, s1) * 97.0;
	float base = c.g;
	vec3 tint = c / base;
	bool pale = laid == 0 || laid == 9;
	bool dark = laid == 2 || laid == 6;
	// how wide a roll is, and how far one differs from the next
	float sheet = pale ? 1.95 : (laid == 6 ? 3.05 : 1.0);
	float odd = pale ? 0.2 : (laid == 6 ? 0.2 : 0.36);
	float flash = pale ? (laid == 0 ? base * 0.8 : mix(base * 1.25, 0.12, step(0.5, s2)))      // the strip that turns up at the parapet
		: (laid == 5 ? base * 0.72 : (laid == 2 ? mix(0.19, 0.05, step(0.35, s2)) : mix(0.05, 0.21, step(0.7, s2))));
	float v = 1.0;
	if (laid == 4) {
		float holds = 1.0 - smoothstep(0.2, 0.5, f / 0.6);
		v += holds * 0.1 * (csn_hash(floor(q / 0.6) + off) - 0.5);
		v -= lined * 0.6 * max(roof_line(q.x, 0.6, 0.009, w.x), roof_line(q.y, 0.6, 0.009, w.y));
		flash = 0.095;
	} else if (laid == 1) {
		vec3 g = roof_grit(q, q + off, f);
		v = g.x;
		lean = g.yz * step(0.5, rim);
		flash = mix(0.06, 0.21, step(0.5, s2));
	} else {
		if (lined > 0.5) {
			float row = floor(q.y / sheet);
			float run = q.x + 7.0 * csn_hash(vec2(row, off.x)) + off.y;
			float batch = csn_hash(vec2(floor(run / 11.0), row) + off);
			float holds = 1.0 - smoothstep(0.3, 0.75, w.y / sheet);
			v += holds * odd * (batch - 0.5);
			v += (dark ? 0.28 : -0.25) * max(roof_line(q.y, sheet, 0.05, w.y), roof_line(run, 11.0, 0.05, w.x));
		}
		v *= roof_skin(q, f);
	}
	float worn = roof_worn(q + off, f, laid == 1 || laid == 4 ? 0.0 : smoothstep(0.15, 0.4, base));
	v *= dark ? 1.4 * worn - 0.4 : worn;
	c *= v;
	if (laid != 4 && laid != 1 && lined > 0.5) {
		// a newer coat, rolled on with straight edges where something was mended: one in every other bay
		vec2 bay = vec2(9.5, 7.5);
		vec2 cell = floor((q + off) / bay);
		float has = csn_hash(cell + 3.1);
		if (has > 0.5) {
			vec2 size = vec2(1.2 + 4.6 * csn_hash(cell + 11.7), 1.0 + 3.0 * csn_hash(cell + 23.9));
			vec2 lo = (bay - size) * vec2(csn_hash(cell + 5.3), csn_hash(cell + 7.9));
			float new = pale ? base * mix(1.3, 0.66, step(0.75, has)) : (laid == 5 ? mix(base * 1.35, 0.06, step(0.8, has)) : mix(0.034, 0.17, step(0.85, has)));
			c = mix(c, vec3(new), 0.9 * roof_box(q + off - cell * bay, lo, lo + size, w));
		}
	}
	if (laid != 4) {
		// its drains, one in a bay of some 150 square metres, each in a shallow dip with a square of lead round it
		vec2 bay = vec2(12.0 + 5.0 * seed, 11.0 + 3.0 * s1);
		vec2 dg = (fract((q + off.yx) / bay) - 0.5) * bay;
		float d = length(dg);
		float clear = smoothstep(0.5, 1.2, rim);
		c *= 1.0 - 0.1 * (1.0 - smoothstep(0.3, 1.7, d)) * (1.0 - smoothstep(0.5, 1.5, f));
		c = mix(c, vec3(0.13), roof_box(dg, vec2(-0.3), vec2(0.3), w) * clear * lined * 0.8);
		c = mix(c, vec3(0.02), (1.0 - smoothstep(0.09 - 0.5 * f, 0.09 + 0.5 * f, d)) * min(1.0, 0.18 / f) * clear);
	}
	// along the parapet: the flashing that turns up at the wall, and on a graveled roof the bare strip the stones are kept off
	float bare = laid == 1 ? 0.5 : (laid == 4 ? 0.3 : 0.24);
	float from = max(rim - 0.5 * f, 0.0);      // (as much of it as the pixel has on the roof)
	c = mix(c, flash * tint, clamp((bare - from) / (rim + 0.5 * f - from), 0.0, 1.0));
}

// The sheets and stones of one of the library's faces. what: roof_paint's answer; p: metres in the town; at: where on its face
// (roof_corner); first: its first corner, x and z in the town and its number; eye: the same point as the camera has it; f: metres
// a pixel; share: pixel_share; fine: false on the settings that get the tones alone; lean: how its surface tips (town x and z).
// The two triangles of a rectangle whose corners are not square each work out their own sides. What is decided here goes by what
// both of them know: which corner is the first, and the line between them.
void roof_face(float what, vec2 p, vec3 at, vec3 first, vec3 eye, float f, float share, bool fine, inout vec3 c, inout float rough, inout float metal,
		inout vec2 lean) {
	float kind = floor(what);
	bool flat_stone = kind == ROOF_PAVE || kind == ROOF_EDGE;
	if (!fine && !flat_stone) return;
	if (kind == ROOF_GLASS) {
		// No two skylights are the same: one has been whitewashed against the sun, one is clean and shows the dark room under it,
		// most have a film of dust between the two. Their panes differ a little, each sits a little askew, and one in six is newer.
		float h = csn_hash(floor(first.xy * 8.0) + 0.5);
		float d = fract(h * 91.7);
		float all = csn_hash(floor(first.xy / 13.0) + 3.5);
		if (h > 0.84) all = d;
		bool white = all > 0.8;
		c = (white ? vec3(0.4, 0.41, 0.39) : mix(vec3(0.045, 0.053, 0.056), vec3(0.19, 0.2, 0.2), all * 1.25)) * (0.8 + 0.4 * d);
		rough = white ? 0.5 : mix(0.08, 0.4, all);
		metal = 0.0;
		lean = (vec2(h, d) - 0.5) * 0.1;
		return;
	}
	vec2 near = p - first.xy;                                                 // (small numbers hold the small stones)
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
	// (lots are bent to corners of 62 to 118 degrees; those of a hexagon or anything rounder are wider)
	float lined = size.x * size.y > 0.0 && abs(dot(e1, e2)) < 0.48 * size.x * size.y ? 1.0 : 0.0;
	// the triangles of a rectangle are its corners 0 1 2 and 0 2 3: any other is a slice of a rounder face, where nothing lines up
	// (either will do anywhere: at the line between them a pixel's middle may lie in the other one)
	float turned = at.z - first.z;
	bool whole = min(abs(turned - (on.x + on.y)), abs(turned - (3.0 * on.y - on.x))) < 0.01;
	if (!whole) lined = 0.0;
	// (how wide it is across, also where its ends are cut to a mitre)
	float across = length(cross(e1, e2)) / max(max(size.x, size.y), 0.001);
	bool edge = flat_stone && whole && across < 2.4;
	float whose = fract(what);
	bool sure = whose < 0.985 && (metal < 0.03 || (across < 0.55 && abs(metal - 0.4) < 0.05));
	if (edge && across > 0.26 && whose > 0.0 && (sure || max(size.x, size.y) > 5.0)) {      // (a window's sill stays what it is)
		c = roof_edge(c, whose < 0.985 ? whose : 0.4);
		metal = 0.0;
	}
	if (kind == ROOF_PLAIN || (kind == ROOF_EDGE && !edge)) return;
	if (fine && (edge || kind == ROOF_COAT || kind == ROOF_TAR || kind == ROOF_GRIT)) {
		float worn = roof_worn(p, f, edge || kind == ROOF_GRIT ? 0.0 : smoothstep(0.15, 0.4, c.g));
		c *= kind == ROOF_TAR ? 1.4 * worn - 0.4 : worn;      // (no coping is one even line either)
	}
	if (kind == ROOF_GRIT) { vec3 g = roof_grit(near, p, f); c *= g.x; lean = g.yz; return; }
	if (edge) return;
	vec2 q = on * size;
	vec2 w = max(share * (abs(ax) + abs(ay)) * size, vec2(0.0001));
	float narrow = min(size.x, size.y);
	if (fine && kind >= ROOF_OWN) {
		if (lined < 0.5 || narrow < 1.5) { lined = 0.0; q = near; w = vec2(max(f, 0.0001)); size = vec2(1e5); }
		int laid = ROOF_MIX[int(kind - ROOF_OWN)];
		float seed = fract(what);
		vec2 edge = min(q, size - q);
		float rim = lined > 0.5 ? min(edge.x, edge.y) : 9.0;
		// one large roof in three was laid in two goes, with a low curb between: silver beside bare tar, gravel beside pavers
		float from_cut = q.x - size.x * (0.36 + 0.28 * fract(seed * 57.0));
		if (lined > 0.5 && length(e1 + e2) > 19.2 && fract(seed * 43.0) < 0.34) {
			rim = min(rim, abs(from_cut));
			if (from_cut > 0.0) {
				laid = laid == 0 ? 9 : (laid == 9 ? 0 : (laid == 5 ? 2 : (laid == 1 ? 4 : (laid == 4 ? 1 : 5))));
				seed = fract(seed * 7.7);
				roof_base(laid, seed, c, rough);
				metal = laid == 5 ? ROOF_SHINE : 0.0;
			}
		}
		roof_deck(laid, q, w, rim, seed, lined, c, lean);
		return;
	}
	if (lined < 0.5) return;
	float own = csn_hash(floor(first.xy * 4.0) + 0.5);
	if (!fine || kind == ROOF_PAVE) {
		c = roof_gray(c, 0.16 * sqrt(dot(c, ROOF_LIGHT) / 0.33), 0.5);
		if (!fine) return;
		vec2 slab = size / max(vec2(1.0), round(size / 0.6));
		c *= 1.0 + 0.16 * (1.0 - smoothstep(0.12, 0.3, f)) * (csn_hash(floor(q / slab) + own * 91.0) - 0.5);
		c *= 1.0 - 0.6 * max(roof_line(q.x, slab.x, 0.009, w.x), roof_line(q.y, slab.y, 0.009, w.y));
		return;
	}
	bool dark = kind == ROOF_TAR;
	c *= roof_skin(q, f);
	if (narrow < 3.9) {
		c *= 1.0 + (dark ? 0.46 : 0.3) * (own - 0.5);      // one sheet: a tone of its own
		return;
	}
	float pitch = size.y / max(1.0, round(size.y / (dark ? 1.0 : 1.95)));
	float row = floor(q.y / pitch);
	float run = q.x + 11.0 * csn_hash(vec2(row, own * 91.0));
	float sheet = csn_hash(vec2(floor(run / 11.0) + 31.0 * own, row));
	float holds = 1.0 - smoothstep(0.3, 0.75, w.y / pitch);
	c *= 1.0 + holds * (dark ? 0.46 : 0.3) * (sheet - 0.5);
	c *= 1.0 + (dark ? 0.25 : -0.22) * max(roof_line(q.y, pitch, 0.05, w.y), roof_line(run, 11.0, 0.05, w.x));
}

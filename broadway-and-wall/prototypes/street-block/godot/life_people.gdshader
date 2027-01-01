// The crowd (people.gd), skinned on the GPU. The meshes and clips come from
// blender/people_kit.py (assets/life/people.bin): each vertex carries its four bones
// (CUSTOM0) and weights (CUSTOM1); `anim` holds every clip's bone matrices, one row a
// frame, three texels (the rows of a 3x4 matrix) a bone. UV = (side, part): part 3 bag,
// 4 phone, 5 umbrella, 6 long hair, 7 skirt, 8 backpack, 10 short hair may be hidden per
// person. UV2.x = whose colour a part wears (people_kit.py: TOP .. SLEEVE).
// INSTANCE_CUSTOM.rgb = the top's colour; .a = the seed (0..1), + 2 standing, + 4 talking.
// city_wet (atmosphere.gd's global): in the rain most walkers carry an umbrella.
shader_type spatial;
#include "res://city_light.gdshaderinc"
render_mode cull_back;

global uniform vec4 photo_look;      // (photo_look.gd)
global uniform float city_wet;
global uniform float pixel_share;      // (quality.gd)
global uniform float city_season;
global uniform float city_snow;      // atmosphere.gd: a dusting on shoulders, hats of snow   // atmosphere.gd: 1 deep winter .. 0 high summer (coats from 0.6)
uniform sampler2D anim : filter_nearest;
// the outfit's, hair's and shoes' own textures (MakeHuman's CC0 system assets), one layer each
uniform sampler2DArray cloth : source_color, filter_linear_mipmap, repeat_disable;
uniform bool fem = false;
uniform bool debug_all_hair = false;
uniform int debug_style = -1;
uniform int debug_coat = -1;
uniform float debug_time = -1.0;   // line-ups: a fixed moment of the clips (strips of a walk)       // line-ups: everyone in this coat (80, 81, 82)
uniform int skin_base = 0;
uniform int clip_start[7];
uniform int clip_len[7];

varying flat vec3 top_col;
varying flat float office;
varying flat float coat_k;     // which coat: 80 long overcoat, 81 quilted jacket, 82 pea coat
varying flat float winter;     // 1 when coats are out (city_season >= 0.6): no bare legs     // 1 on business blocks (people.gd stores it as a negative red)
varying flat float seed;
varying flat float region;
varying vec4 tuv;              // CUSTOM2: texture u, v, layer, 1 if textured
varying flat float shown;      // people.gd: a driver comes into sight as he gets out
varying float rest_y;          // the rest pose's height: the waistband and collar decided per pixel
varying vec3 rest_p;           // the rest pose's position: the cloth's weave and the hair's strands follow the body

float hash(float p) { return fract(sin(p * 127.1 + 3.7) * 43758.5453); }
vec3 srgb(vec3 c) { return pow(c, vec3(2.2)); }

mat4 bone(int b, int row) {
	vec4 r0 = texelFetch(anim, ivec2(b * 3, row), 0);
	vec4 r1 = texelFetch(anim, ivec2(b * 3 + 1, row), 0);
	vec4 r2 = texelFetch(anim, ivec2(b * 3 + 2, row), 0);
	return mat4(vec4(r0.x, r1.x, r2.x, 0.0), vec4(r0.y, r1.y, r2.y, 0.0), vec4(r0.z, r1.z, r2.z, 0.0), vec4(r0.w, r1.w, r2.w, 1.0));
}

void vertex() {
	top_col = abs(INSTANCE_CUSTOM.rgb);
	// (people.gd SHIRTS are as a screen shows them: taken for light, a black shirt was mid grey and the whole crowd washed out)
	// (and no cloth in the street is as pure as they are: a third of the way to grey)
	if (photo_look.x > 0.5) { top_col = 0.85 * srgb(top_col); top_col = mix(vec3(dot(top_col, vec3(0.3, 0.59, 0.11))), top_col, 0.66); }
	office = INSTANCE_CUSTOM.r < 0.0 ? 1.0 : 0.0;
	float a = INSTANCE_CUSTOM.a;
	bool leaping = a >= 16.0;              // people.gd _jump: out of a car's way
	if (leaping) a -= 16.0;
	shown = COLOR.a;
	bool sitting = a >= 8.0;               // people.gd SIT: on a bench
	bool talking = a >= 4.0 && !sitting;
	bool standing = a >= 2.0;
	float ph = fract(a);
	seed = ph;
	region = UV2.x;
	tuv = CUSTOM2;
	rest_y = VERTEX.y / (fem ? 0.95 : 1.0);
	rest_p = VERTEX;
	// who they are, from the seed (people.gd uses the same seed for the build and pace)
	bool skirt = fem && hash(ph * 2.3) < 0.45;
	bool long_hair = fem ? hash(ph * 4.1) < 0.72 : hash(ph * 4.1) < 0.07;
	bool bag = hash(ph * 8.9) < (fem ? 0.4 : 0.18);
	bool pack = !bag && hash(ph * 9.7) < 0.18;
	bool umbrella = !standing && city_wet > 0.35 && hash(ph * 12.1) < 0.75;
	bool phone = !umbrella && !talking && !sitting && hash(ph * 13.3) < (standing ? 0.4 : 0.14);
	float part = UV.y;
	bool hide = (part > 2.5 && part < 3.5 && !bag) || (part > 3.5 && part < 4.5 && !phone)
		|| (part > 4.5 && part < 5.5 && !umbrella) || (part > 5.5 && part < 6.5 && !long_hair)
		|| (part > 6.5 && part < 7.5 && !skirt) || (part > 7.5 && part < 8.5 && !pack)
		|| (part > 9.5 && part < 10.5 && long_hair);
	// real hair (40..) and shoes (60..): one style each, by the seed
	int nh = fem ? 4 : 4;
	int hair_style = debug_style >= 0 ? debug_style : int(hash(ph * 41.3) * float(nh));
	int shoe_style = int(hash(ph * 43.7) * 3.0);
	if (part > 39.5 && part < 59.5 && int(part + 0.5) - 40 != hair_style && !debug_all_hair) hide = true;
	if (part > 59.5 && part < 79.5 && int(part + 0.5) - 60 != shoe_style) hide = true;
	// winter coats: about half the people, an overcoat or a padded jacket
	bool coat_on = city_season >= 0.6 && hash(ph * 51.7) < 0.55;
	float ck = hash(ph * 53.9);
	int coat_kind = ck < 0.45 ? 80 : (ck < 0.72 ? 82 : 81);
	if (debug_coat > 0) { coat_on = true; coat_kind = debug_coat; }
	coat_k = float(coat_kind);
	winter = city_season >= 0.6 ? 1.0 : 0.0;
	if (part > 79.5 && part < 82.5 && (!coat_on || int(part + 0.5) != coat_kind)) hide = true;
	// a scarf with about one coat in three
	if (part > 82.5 && part < 83.5 && !(coat_on && hash(ph * 57.1) < 0.3)) hide = true;
	// the clip and where in it: a walk cycle is two steps, ~1.44 m; the pace is people.gd's
	int clip = sitting ? 6 : (standing ? (talking ? 4 : (phone ? 5 : 3)) : (umbrella ? 2 : (phone ? 1 : 0)));
	float pace = 1.1 + 0.45 * fract(ph * 7.0);
	float rate = standing ? (talking ? 0.22 : 0.12) : pace / 1.44;
	int n = clip_len[clip];
	float f = leaping ? 0.0 : fract((debug_time >= 0.0 ? debug_time : TIME) * rate + ph * 5.0) * float(n);
	int f0 = int(floor(f));
	int f1 = (f0 + 1) % n;
	float t = fract(f);
	int r0 = clip_start[clip] + f0;
	int r1 = clip_start[clip] + f1;
	vec4 v = vec4(VERTEX, 1.0);
	vec3 p = vec3(0.0);
	vec3 nn = vec3(0.0);
	for (int k = 0; k < 4; k++) {
		float w = CUSTOM1[k];
		if (w <= 0.0) continue;
		int b = int(CUSTOM0[k] + 0.5);
		mat4 m = bone(b, r0) * (1.0 - t) + bone(b, r1) * t;
		p += w * (m * v).xyz;
		nn += w * (mat3(m) * NORMAL);
	}
	// people are not all one height or one build
	float hs = 0.92 + 0.16 * hash(ph * 3.7);      // heights within about 8% either way
	float ws = 0.92 + 0.18 * hash(ph * 5.3);
	VERTEX = hide ? vec3(0.0, 1.0, 0.0) : p * vec3(ws, 1.0, ws) * hs;
	NORMAL = normalize(nn);
}

float h3(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
float vnoise(vec3 p) {
	vec3 i = floor(p); vec3 f = fract(p); f = f * f * (3.0 - 2.0 * f);
	return mix(mix(mix(h3(i), h3(i + vec3(1, 0, 0)), f.x), mix(h3(i + vec3(0, 1, 0)), h3(i + vec3(1, 1, 0)), f.x), f.y),
		mix(mix(h3(i + vec3(0, 0, 1)), h3(i + vec3(1, 0, 1)), f.x), mix(h3(i + vec3(0, 1, 1)), h3(i + vec3(1, 1, 1)), f.x), f.y), f.z);
}

// a height field to a bumped normal, from its slopes across the screen (`dh`: how much higher the next pixel lies, and the one below; no tangents needed)
vec3 bump(vec3 n, vec2 dh, vec3 pos) {
	vec3 dpx = dFdx(pos); vec3 dpy = dFdy(pos);
	vec3 r1 = cross(dpy, n); vec3 r2 = cross(n, dpx);
	float det = dot(dpx, r1);
	vec3 g = sign(det) * (dh.x * r1 + dh.y * r2);
	return det == 0.0 ? n : normalize(abs(det) * n - g);
}

// A PATTERN in one shirt of three: stripes round it, checks, or small flowers, as light on the whole as the plain ones. `px`: metres a pixel;
// gone before a stripe (3.4 cm) is as thin as one.
vec3 printed(vec3 c, vec3 at, float who, float px) {
	float k = fract(who * 13.7);
	float there = 1.0 - smoothstep(0.009, 0.021, px);
	if (k > 0.34 || there == 0.0) return c;
	vec2 line = smoothstep(vec2(-0.35), vec2(0.35), sin(at.xy * (k < 0.14 ? 92.0 : 64.0)));
	if (k < 0.14) return c * mix(1.0, 0.55 + 0.9 * line.y, there);
	if (k < 0.22) return c * mix(1.0, 0.55 + 0.45 * (line.x + line.y), there);
	float flower = smoothstep(0.56, 0.68, vnoise(at * 30.0 + who * 19.0));
	return mix(c, mix(c * 0.6, vec3(0.30, 0.17, 0.13), flower), there);
}

// CREASES in what somebody wears, by where on the body: long ones down the legs, which bunch over the knee and the shoe, and slanted ones
// across the back and round the sleeves, drawn together at the belt. 0 deep in one, 1 on its back. The small ones are 2.3 cm apart, and gone
// before a pixel is (`px`, metres).
float creases(vec3 at, float high, float who, float px) {
	float legs = smoothstep(1.02, 0.94, high);
	float knot = max(smoothstep(0.14, 0.0, abs(high - 0.50)), smoothstep(0.24, 0.06, high));
	float lean = at.x * mix(6.0, -2.0, legs) * (fract(who * 7.0) < 0.5 ? 1.0 : -1.0);
	float a = vnoise(vec3(at.x * 21.0, at.y * mix(11.0, 6.0, legs) + lean, at.z * 21.0) + who * 31.0);
	float b = mix(vnoise(vec3(at.x * 15.0, at.y * 44.0 + lean * 2.0, at.z * 15.0) + who * 57.0), 0.5, smoothstep(0.009, 0.020, px));
	float fold = mix(a, b, mix(0.35, 0.75 * knot + 0.1, legs));
	return smoothstep(0.12, 0.78, fold);
}

// what covers the legs in winter: tights (black, charcoal, navy, brown) or trousers
vec3 winter_legs(bool trousers, float sd) {
	float k = hash(sd * 67.3);
	if (trousers) {
		return srgb(k < 0.4 ? vec3(0.06) : (k < 0.65 ? vec3(0.13, 0.13, 0.14) : (k < 0.85 ? vec3(0.09, 0.1, 0.18) : vec3(0.5, 0.43, 0.3))));
	}
	return srgb(k < 0.55 ? vec3(0.09) : (k < 0.75 ? vec3(0.14) : (k < 0.9 ? vec3(0.1, 0.1, 0.16) : vec3(0.18, 0.12, 0.09))));
}

void fragment() {
	float pixel = pixel_share * length(fwidth(VERTEX)) * 0.7;      // (metres)
	if (shown < 0.999 && fract(52.9829 * fract(dot(FRAGCOORD.xy, vec2(0.06711, 0.00584)))) > shown) discard;
	int r = int(region + 0.5);
	// the trunk's edges run level: the waistband at 0.985 m, the collar at 1.465 m (rest pose)
	if (r == 0 || r == 1) r = rest_y < 0.985 ? 1 : (rest_y > 1.465 ? 2 : 0);
	else if (r == 2 && tuv.z > -1.5 && rest_y > 1.36 && rest_y < 1.465) r = 0;
	vec3 c = vec3(0.5);
	float rough = 0.85;
	float sh = 0.4;
	float h = 0.0;            // the cloth's (or hair's) relief, metres-ish
	float near = smoothstep(14.0, 4.0, length(VERTEX));   // the weave fades before it can shimmer
	vec3 q = rest_p;
	bool photo = photo_look.x > 0.5;
	float fold = 0.5;
	// (the large ones, a hand apart, go as a pixel grows from 2 to 4.5 cm: 26 to 59 m off on a screen 1920 wide)
	float crisp = photo_look.x > 0.75 ? 1.0 - smoothstep(0.020, 0.045, pixel) : 0.0;
	if (crisp > 0.0) fold = creases(q, rest_y, seed, pixel);      // (on skin too: where a sleeve ends its slopes must not)
	if (r == 2 || r == 3 || r == 4 || r >= 7 && r <= 10 || r == 21) crisp = 0.0;      // (nor the phone, the umbrella and its stick)
	float ang = atan(q.x, q.z);
	float lo = vnoise(q * 9.0 + seed * 50.0);              // a slow mottling: wear, light, folds
	// skin: six tones across the human range (sRGB albedo of real skin, measured ~0.15-0.7)
	float rs = hash(seed * 5.1);
	vec3 skin = srgb(rs < 0.17 ? vec3(0.86, 0.7, 0.6) : (rs < 0.34 ? vec3(0.8, 0.62, 0.5) : (rs < 0.5 ? vec3(0.7, 0.52, 0.4)
		: (rs < 0.67 ? vec3(0.56, 0.4, 0.3) : (rs < 0.84 ? vec3(0.4, 0.28, 0.21) : vec3(0.27, 0.19, 0.15))))));
	bool shirt_knit = hash(seed * 31.1) < 0.4;
	if (r == 0 || r == 12) {
		bool bare = r == 12 && hash(seed * 15.7) > 0.75;
		if (bare) {
			c = skin; rough = 0.5; sh = 0.35;
		} else {
			c = top_col * (0.88 + 0.2 * lo);
			if (shirt_knit) {
				// a knit: ribs running down, a soft fuzz
				h = 0.5 + 0.5 * sin(ang * 160.0) * 0.6 + vnoise(q * 300.0) * 0.4;
				rough = 0.95;
			} else {
				// cotton: a fine plain weave, a placket down the front, the collar band
				h = vnoise(q * 420.0) * 0.5 + 0.5 * sin(q.y * 1800.0) * sin(ang * 400.0) * 0.3;
				if (abs(q.x) < 0.01 && q.z < -0.05 && rest_y > 1.0 && r == 0) { c *= 0.8; h += 0.6; }
				rough = 0.8;
			}
			// hems: the collar, the cuffs, the shirt's edge over the waistband
			if (r == 0 && rest_y > 1.435) { c *= 0.85; h += 0.5; }
			if (r == 12 && rest_y < 0.93) { c *= 0.85; h += 0.5; }
			if (r == 0 && rest_y < 1.01) { c *= 0.9; h += 0.4; }
		}
	} else if (r == 1) {
		float b = hash(seed * 11.3);
		bool denim = b < 0.52;
		c = srgb(b < 0.3 ? vec3(0.27, 0.35, 0.5) : (b < 0.52 ? vec3(0.1, 0.1, 0.11) : (b < 0.68 ? vec3(0.3, 0.3, 0.32)
			: (b < 0.8 ? vec3(0.62, 0.56, 0.42) : (b < 0.92 ? vec3(0.13, 0.16, 0.27) : vec3(0.45, 0.18, 0.2))))));
		if (denim) {
			// a twill: diagonal ribs, lighter wear on the thighs and knees
			float tw = sin((q.y * 1.0 + ang * 0.035) * 3800.0);
			h = 0.5 + 0.4 * tw + 0.3 * vnoise(q * 250.0);
			float wear = smoothstep(0.55, 0.9, vnoise(vec3(q.x * 6.0, q.y * 3.0, q.z * 6.0) + seed)) * step(q.z, -0.02);
			c = mix(c, c * 1.6 + 0.03, wear * 0.5) * (0.92 + 0.12 * vnoise(q * 60.0));
			rough = 0.9;
		} else {
			// chinos and suiting: a fine twill, a pressed crease down the front of each leg
			h = 0.5 + 0.25 * sin((q.y + ang * 0.02) * 5200.0) + 0.2 * vnoise(q * 380.0);
			c *= 0.92 + 0.12 * lo;
			rough = 0.85;
		}
		// the waistband and the hem at the shoe; creases behind the knee
		if (rest_y > 0.95 && rest_y < 0.985) { c *= 0.82; h += 0.6; }
		if (rest_y < 0.15) { c *= 0.85; h += 0.5; }
		float knee = smoothstep(0.08, 0.0, abs(rest_y - 0.47));
		h += knee * 0.8 * (0.5 + 0.5 * sin(rest_y * 260.0 + vnoise(q * 30.0) * 4.0));
		c *= 1.0 - knee * 0.12 * vnoise(q * 40.0);
	} else if (r == 2) {
		// skin: MakeHuman's painted skins (young and middle-aged, three ethnicities a build),
		// a little blotch and pore, soft light through it
		c = skin * (0.94 + 0.1 * vnoise(q * 80.0));
		if (tuv.z < -1.5) {
			int k = int(hash(seed * 5.1) * 6.0);
			c = texture(cloth, vec3(tuv.x, 1.0 - tuv.y, float(skin_base + k))).rgb;
			if (photo) c = mix(vec3(dot(c, vec3(0.3, 0.59, 0.11))), c, 0.70);      // (the painted ones are as orange as in a studio's light)
			skin = c;
		}
		if (photo && rest_y > 1.45) {
			// A FACE is known across a street by its shade: the sockets of the eyes, under the nose, the mouth, the neck below the chin; and two
			// men in five wear a beard. (metres from between the eyes: out to the side, up)
			vec2 f = vec2(abs(q.x), q.y - (fem ? 1.554 : 1.641));
			vec2 eye = (f - vec2(0.033, 0.004)) / vec2(0.021, 0.011);
			vec2 nose = (f + vec2(0.0, 0.046)) / vec2(0.017, 0.008);
			vec2 lips = (f + vec2(0.0, 0.071)) / vec2(0.025, 0.006);
			float front = smoothstep(0.05, 0.10, -q.z);
			float shade = 0.55 * exp(-dot(eye, eye)) + 0.35 * exp(-dot(nose, nose)) + 0.45 * exp(-dot(lips, lips)) + 0.16 * smoothstep(0.045, 0.075, f.x);
			if (!fem && hash(seed * 87.3) < 0.4) c = mix(c, vec3(0.030, 0.023, 0.018), 0.62 * smoothstep(0.02, 0.07, -q.z) * smoothstep(-0.035, -0.058, f.y) * smoothstep(-0.140, -0.120, f.y));
			// (and the throat under the chin, run out above the collar: an open one shows skin to below it)
			c *= (1.0 - shade * front) * mix(1.0, 0.55, smoothstep(-0.108, -0.135, f.y) * smoothstep(1.45, 1.485, rest_y));
		}
		h = vnoise(q * 900.0) * 0.15;
		rough = 0.52; sh = 0.35;
		BACKLIGHT = skin * (photo ? 0.08 : 0.25);
		if (photo && rest_y > 0.92 && rest_y < 1.33 && abs(q.x) < 0.170 - 0.150 * (rest_y - 0.97)) {      // (not the inside of a bare arm)
			// (the running outfit ends below the ribs, and was worn by one in ten: a longer shirt under it)
			c = (hash(seed * 91.1) < 0.6 ? vec3(0.028, 0.029, 0.032) : vec3(0.36, 0.36, 0.35)) * (0.8 + 0.3 * lo);
			rough = 0.9; sh = 0.2; BACKLIGHT = vec3(0.0);
		}
		if (winter > 0.5 && tuv.z < -1.5 && tuv.w > 3.5) {
			// no bare legs in winter: opaque tights under a skirt; under shorts, the shorts
			// are trousers (people_kit.py SHORTS: the build's skin carries w 2)
			bool sh_build = mod(tuv.w, 4.0) > 1.5;
			c = winter_legs(sh_build, seed);
			rough = sh_build ? 0.85 : 0.7; sh = sh_build ? 0.3 : 0.3;
			h = 0.0;
			// (the face's own normal: the leg's vertex normals are a little noisy, and on a dark
			// cloth they glitter at grazing light)
			NORMAL = normalize(cross(dFdx(VERTEX), dFdy(VERTEX)));
			BACKLIGHT = vec3(0.0);
		}
	} else if (r == 3) {
		float hc = hash(seed * 7.7);
		c = srgb(hc < 0.3 ? vec3(0.05, 0.04, 0.04) : (hc < 0.55 ? vec3(0.16, 0.1, 0.07) : (hc < 0.72 ? vec3(0.32, 0.21, 0.13)
			: (hc < 0.84 ? vec3(0.66, 0.54, 0.34) : (hc < 0.94 ? vec3(0.55, 0.55, 0.55) : vec3(0.42, 0.17, 0.08))))));
		// strands: fine streaks running down and back over the head
		float st = vnoise(vec3(ang * 40.0, q.y * 3.0, ang * 13.0));
		c *= 0.7 + 0.6 * st;
		h = st;
		rough = 0.35 + 0.3 * st; sh = 0.65;
		// (black hair is brown in the light, and no mirror for the sky; fair hair in the shade is next to grey, not ginger)
		if (photo) { c = mix(vec3(dot(c, vec3(0.3, 0.59, 0.11))), c, 0.70) * vec3(1.0, 0.94, 0.88) * (0.45 + 0.70 * st); rough = 0.62; sh = 0.30; }
	} else if (r == 4) {
		float sz = hash(seed * 17.9);
		bool sneaker = sz > 0.75;
		c = srgb(sz < 0.45 ? vec3(0.05) : (sz < 0.75 ? vec3(0.26, 0.15, 0.08) : vec3(0.88, 0.88, 0.86)));
		// leather: a tight sheen; trainers: canvas and a pale sole
		rough = sneaker ? 0.7 : 0.28; sh = sneaker ? 0.3 : 0.6;
		if (rest_y < 0.025) c = sneaker ? vec3(0.8) : vec3(0.03);
		h = vnoise(q * 500.0) * 0.2;
	} else if (r == 5) {
		c = srgb(hash(seed * 19.1) < 0.5 ? vec3(0.33, 0.18, 0.09) : vec3(0.06)); rough = 0.35; sh = 0.55;
		h = vnoise(q * 400.0) * 0.3;
	} else if (r == 6) {
		c = srgb(hash(seed * 21.3) < 0.5 ? vec3(0.1, 0.12, 0.16) : vec3(0.32, 0.1, 0.08));
		h = 0.5 + 0.5 * sin(q.x * 3000.0) * sin(q.y * 3000.0);
		rough = 0.8;
	} else if (r == 7) {
		c = vec3(0.01); rough = 0.15; sh = 0.6;
	} else if (r == 8) {
		float u = hash(seed * 23.9);
		// a backpack: nylon in the usual colours, a slow mottling of wear and folds
		c = srgb(u < 0.3 ? vec3(0.07) : (u < 0.5 ? vec3(0.1, 0.12, 0.22) : (u < 0.65 ? vec3(0.22, 0.23, 0.25)
			: (u < 0.77 ? vec3(0.24, 0.26, 0.17) : (u < 0.89 ? vec3(0.45, 0.12, 0.1) : vec3(0.15, 0.3, 0.42))))));
		c *= 0.9 + 0.2 * lo;
		h = vnoise(q * 400.0) * 0.3;
		rough = 0.6; sh = 0.4;
	} else if (r == 9) {
		c = vec3(0.3); rough = 0.3;
	} else if (r == 10) {
		// eyes: a dark iris in a pale white, read as a glint at street distance
		c = srgb(vec3(0.16, 0.11, 0.08)); rough = 0.1; sh = 0.8;
	} else if (r == 11) {
		c = skin * vec3(0.9, 0.74, 0.72);
		rough = 0.4;
	} else if (r == 14) {
		c = srgb(vec3(0.86, 0.84, 0.8)); rough = 0.15; sh = 0.6;
	} else if (r == 13) {
		// brows take the hair's colour, a little darker
		float hc = hash(seed * 7.7);
		c = srgb(hc < 0.55 ? vec3(0.05, 0.04, 0.04) : (hc < 0.84 ? vec3(0.2, 0.13, 0.08) : vec3(0.35)));
	}
	if (r == 22) {
		// tailored wool: the long overcoat in camel, charcoal, navy, black, grey or loden; the
		// pea coat mostly navy. UV (people_kit.py tailored_coats): u round the body from the
		// front (0..1), 2.. the sleeves, 3.. the collar, 4.. the lapels; v the height
		float cc = hash(seed * 61.3);
		bool pea = coat_k > 81.5;
		// (navy no more than about one coat in six: charcoal, camel, black, grey and loden, a
		// few burgundy or rust)
		vec3 coatc = pea ? srgb(cc < 0.3 ? vec3(0.07, 0.08, 0.15) : (cc < 0.55 ? vec3(0.14, 0.14, 0.15) : (cc < 0.75 ? vec3(0.06)
				: (cc < 0.85 ? vec3(0.36, 0.36, 0.37) : (cc < 0.94 ? vec3(0.5, 0.4, 0.28) : vec3(0.32, 0.08, 0.1))))))
			: srgb(cc < 0.22 ? vec3(0.62, 0.48, 0.32) : (cc < 0.44 ? vec3(0.14, 0.14, 0.15) : (cc < 0.54 ? vec3(0.08, 0.1, 0.19)
			: (cc < 0.68 ? vec3(0.05) : (cc < 0.82 ? vec3(0.38, 0.38, 0.39) : (cc < 0.92 ? vec3(0.22, 0.24, 0.17)
			: (cc < 0.97 ? vec3(0.34, 0.08, 0.1) : vec3(0.48, 0.22, 0.1))))))));
		c = coatc * (0.93 + 0.1 * lo);
		// the wool: a fine twill (diagonal ribs) over a soft fulled nap
		float tw = sin((q.x * 0.7 + q.y + q.z * 0.7) * 2400.0);
		h = 0.3 + 0.18 * tw + 0.35 * vnoise(q * 320.0);
		rough = 0.9; sh = 0.25;
		float u = tuv.x;
		float yv = rest_y;
		if (u < 1.0) {
			float m = 1.1;                                   // metres round the body, about
			float fr = (1.0 - u) * m;                        // from the right front's edge
			// the right front laps over the left: its edge, and the stitching beside it
			float edge = smoothstep(0.006, 0.0, fr) + 0.5 * smoothstep(0.0015, 0.0, abs(fr - 0.012));
			c *= 1.0 - 0.3 * edge; h += edge;
			// buttons: one row beside the edge (overcoat), two rows (pea coat, double-breasted)
			float topb = pea ? 1.16 : 1.13;
			float sp = pea ? 0.1 : 0.11;
			int nb = pea ? 3 : 4;
			for (int b = 0; b < 4; b++) {
				if (b >= nb) break;
				float by = topb - float(b) * sp;
				float d1 = length(vec2(fr - (pea ? 0.075 : 0.025), yv - by));
				float d2 = pea ? length(vec2(u * m - 0.075, yv - by)) : 1.0;
				float d = min(d1, d2);
				if (d < 0.012) {
					float dome = 1.0 - d / 0.012;
					c = srgb(vec3(0.09, 0.07, 0.06)) * (0.7 + 0.6 * dome);
					h = 1.5 * dome; rough = 0.35; sh = 0.6;
				}
			}
			// pocket flaps at the hips, each side
			float pu = min(abs(u - 0.19), abs(u - 0.81)) * m;
			if (pu < 0.085 && yv > 0.82 && yv < 0.875) {
				float lip = smoothstep(0.004, 0.0, abs(yv - 0.822)) + smoothstep(0.003, 0.0, abs(pu - 0.083));
				c *= 0.96 - 0.3 * lip; h += 0.4 + lip;
			}
			// the back vent of the long coat
			if (!pea && yv < 0.74 && abs(u - 0.5) * m < 0.004) { c *= 0.6; h += 1.0; }
			// side seams
			if (abs(abs(u - 0.5) - 0.25) * m < 0.0015) { c *= 0.85; h += 0.4; }
		} else if (u < 3.0) {
			float t = u - 2.0;
			// the set-in seam at the shoulder; the cuff, turned back at the wrist
			if (t < 0.035) { c *= 0.82; h += 0.8; }
			if (t > 0.86) { c *= 0.93; h += 0.25; if (abs(t - 0.87) < 0.006) { c *= 0.75; h += 0.8; } }
		} else if (u < 4.0) {
			// the collar: its fold and edge
			float j = tuv.y;
			if (abs(j - 2.0) < 0.25) { c *= 0.85; h += 0.6; }
			if (j > 3.7) { c *= 0.85; }
		} else {
			// the lapels: the roll line at the edge, a stitched outer edge
			float a = u - 4.0;
			if (a < 0.06) { c *= 0.8; h += 0.8; }
			if (abs(a - 0.85) < 0.03) { c *= 0.88; h += 0.5; }
			c *= 1.03;
		}
	} else if (r == 23) {
		// the quilted jacket: nylon in the coats' colours, baffles across it
		float cc = hash(seed * 61.3);
		vec3 coatc = srgb(cc < 0.22 ? vec3(0.13, 0.13, 0.14) : (cc < 0.4 ? vec3(0.12, 0.15, 0.25) : (cc < 0.56 ? vec3(0.6, 0.48, 0.32)
			: (cc < 0.68 ? vec3(0.3, 0.32, 0.22) : (cc < 0.78 ? vec3(0.38, 0.1, 0.12) : (cc < 0.9 ? vec3(0.36, 0.36, 0.37) : vec3(0.05)))))));
		c = coatc * (0.92 + 0.12 * lo);
		float band = sin(q.y * 70.0); h = 0.7 * band * band; rough = 0.45; sh = 0.5; c *= 0.9 + 0.15 * band * band;
	} else if (r == 24) {
		// a knitted scarf: ribs along it, in winter colours
		float sc = hash(seed * 63.7);
		c = srgb(sc < 0.2 ? vec3(0.42, 0.08, 0.1) : (sc < 0.38 ? vec3(0.35, 0.35, 0.36) : (sc < 0.54 ? vec3(0.6, 0.47, 0.32)
			: (sc < 0.7 ? vec3(0.1, 0.12, 0.25) : (sc < 0.84 ? vec3(0.82, 0.78, 0.7) : vec3(0.18, 0.3, 0.2))))));
		float rib = sin((q.x + q.z) * 900.0);
		h = 0.5 + 0.5 * rib * rib + 0.3 * vnoise(q * 500.0);
		c *= 0.9 + 0.12 * rib * rib;
		rough = 0.97; sh = 0.2;
	} else if (r == 20) {
		// a garment or shoes in their own texture, tinted a little per person
		vec4 t = texture(cloth, vec3(tuv.x, 1.0 - tuv.y, tuv.z));
		vec3 hue = top_col / max(dot(top_col, vec3(0.333)), 0.04);
		rough = 0.8; sh = 0.35; h = vnoise(q * 300.0) * 0.3;
		if (rest_y > 0.97) {
			// the top, tinted a little per person; the outfits' plain blue tees take the
			// person's own shirt colour (four in five), keeping their folds and seams
			c = mix(t.rgb, clamp(t.rgb * hue, 0.0, 1.0), 0.5);
			float tlum = dot(t.rgb, vec3(0.3, 0.59, 0.11));
			bool blue_tee = t.b > t.r + 0.12 && t.b > t.g + 0.05;
			// most people's top in their own colour (the outfit's folds and seams kept through
			// its brightness): one outfit in many colourways; dark suit jackets stay dark
			if ((blue_tee && hash(seed * 79.1) > 0.2) || (tlum > 0.14 && hash(seed * 79.1) > 0.3)) {
				c = top_col * clamp(0.8 + 1.1 * (tlum - 0.3), 0.4, 1.4);
				if (crisp > 0.0) c = printed(c, q, seed, pixel);
			} else if (photo) c = 0.85 * mix(vec3(dot(c, vec3(0.3, 0.59, 0.11))), c, 0.60);      // (the pack's own dyes are poster paint)
		} else {
			c = t.rgb;
			if (rest_y < 0.14 && t.r > t.b + 0.06) {
				// leather shoes: the pack's are a bright orange tan (read as clay or bare feet);
				// most are black or dark brown, some oxblood, a few tan, a few grey
				float lum = dot(t.rgb, vec3(0.3, 0.59, 0.11));
				float k = hash(seed * 83.1);
				vec3 sc = srgb(k < 0.45 ? vec3(0.04) : (k < 0.7 ? vec3(0.12, 0.07, 0.045) : (k < 0.8 ? vec3(0.2, 0.05, 0.05)
					: (k < 0.9 ? vec3(0.32, 0.19, 0.09) : vec3(0.2)))));
				c = sc * clamp(0.7 + 1.2 * (lum - 0.3), 0.4, 1.4);
				rough = 0.35; sh = 0.55;
			}
			// trousers: the outfits' bottoms are mostly jeans; most people wear other trousers,
			// on business blocks three in four (charcoal, navy, grey, khaki), elsewhere about half
			bool denim = t.b > t.r + 0.05 && t.b >= t.g;
			if (winter > 0.5 && tuv.w > 1.5) {
				// shorts in winter: drawn as the trousers the legs below them are
				float lum = dot(t.rgb, vec3(0.3, 0.59, 0.11));
				c = winter_legs(true, seed) * (0.85 + 0.4 * (lum - 0.42));
				denim = false;
			}
			if (denim && hash(seed * 71.3) > (office > 0.5 ? 0.22 : 0.5)) {
				float tc = hash(seed * 73.9);
				vec3 tr = srgb(office > 0.5
					? (tc < 0.38 ? vec3(0.13, 0.13, 0.14) : (tc < 0.68 ? vec3(0.09, 0.11, 0.2) : (tc < 0.84 ? vec3(0.33, 0.33, 0.34) : vec3(0.55, 0.48, 0.34))))
					: (tc < 0.25 ? vec3(0.12, 0.12, 0.13) : (tc < 0.45 ? vec3(0.1, 0.12, 0.2) : (tc < 0.62 ? vec3(0.55, 0.48, 0.34)
						: (tc < 0.78 ? vec3(0.3, 0.31, 0.32) : (tc < 0.9 ? vec3(0.26, 0.27, 0.19) : vec3(0.05)))))));
				// keep the folds and seams, not the jeans' fading
				float lum = dot(t.rgb, vec3(0.3, 0.59, 0.11));
				c = tr * (0.8 + 0.5 * (lum - 0.42));
				rough = 0.85; sh = 0.3; h = vnoise(q * 500.0) * 0.15;
			} else if (photo && denim) {
				// (the pack's jeans are as blue as the sky, and in the shade they shone: real ones give back 3 to 12 parts in a hundred, indigo,
				// black or washed out to grey, with the picture's own seams and fading)
				float lum = dot(t.rgb, vec3(0.3, 0.59, 0.11));
				float k = hash(seed * 77.7);
				c = (k < 0.45 ? vec3(0.040, 0.050, 0.078) : (k < 0.70 ? vec3(0.022, 0.023, 0.027) : vec3(0.100, 0.120, 0.155))) * clamp(0.45 + 1.9 * lum, 0.5, 1.7);
				rough = 0.9; sh = 0.25;
			}
		}
	} else if (r == 21) {
		// hair cards: the texture's alpha cuts the strands; coloured as the person's hair
		vec4 t = texture(cloth, vec3(tuv.x, 1.0 - tuv.y, tuv.z));
		float hc = hash(seed * 7.7);
		vec3 hcol = srgb(hc < 0.3 ? vec3(0.05, 0.04, 0.04) : (hc < 0.55 ? vec3(0.16, 0.1, 0.07) : (hc < 0.72 ? vec3(0.32, 0.21, 0.13)
			: (hc < 0.84 ? vec3(0.66, 0.54, 0.34) : (hc < 0.94 ? vec3(0.55, 0.55, 0.55) : vec3(0.42, 0.17, 0.08))))));
		float lum = dot(t.rgb, vec3(0.333));
		c = hcol * (0.55 + 1.2 * lum);
		rough = 0.4; sh = 0.6; h = 0.0;
		ALPHA = t.a;
		ALPHA_SCISSOR_THRESHOLD = 0.3;
		if (photo) {
			// (from a few metres on a pixel holds many strands, and what was cut at a third of them was full of holes)
			ALPHA = min(t.a * mix(1.0, 3.5, smoothstep(2.0, 12.0, length(VERTEX))), 1.0);
			c = mix(vec3(dot(c, vec3(0.3, 0.59, 0.11))), c, 0.70) * vec3(1.0, 0.94, 0.88) * 0.82; rough = 0.62; sh = 0.30;
		}
	}
	float weave = h * 0.0012 * near;
	if (photo_look.x > 0.75) {
		// (for every pixel: in a branch that the next one does not take there would be nothing to compare with)
		NORMAL = bump(NORMAL, vec2(dFdx(weave), dFdy(weave)) + 0.014 * crisp * vec2(dFdx(fold), dFdy(fold)), VERTEX);
		// (and little light gets into them)
		c *= mix(1.0, 0.40 + 0.88 * fold, crisp);
	} else if (near > 0.0 && h != 0.0) NORMAL = bump(NORMAL, vec2(dFdx(weave), dFdy(weave)), VERTEX);
	if (city_snow > 0.3 && r != 2) {
		// falling snow settles a little on what faces the sky: shoulders, hair, the tops of bags
		float up = (INV_VIEW_MATRIX * vec4(NORMAL, 0.0)).y;
		float dust = smoothstep(0.55, 0.9, up) * 0.45 * smoothstep(0.3, 0.9, city_snow) * smoothstep(0.35, 0.65, vnoise(q * 60.0));
		c = mix(c, vec3(0.88, 0.9, 0.93), dust);
		rough = mix(rough, 0.9, dust);
	}
	ALBEDO = photo_look.x > 0.5 ? 0.012 + 0.94 * c : c;      // (black cloth and hair give back two parts in a hundred)
	ROUGHNESS = rough;
	SPECULAR = sh;
	if (photo) {
		// (cloth mirrors no more of the sky than its street sees)
		mat4 lit = city_lit(VERTEX, NORMAL, VIEW, INV_VIEW_MATRIX, ROUGHNESS, METALLIC, AO);
		IRRADIANCE = lit[0];
		RADIANCE = lit[1];
	} else IRRADIANCE = city_shade(VERTEX, NORMAL, INV_VIEW_MATRIX);
}

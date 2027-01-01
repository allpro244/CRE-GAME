// Shared by life_car.gdshader (streets.gd's parked cars) and life_flow.gdshader (flow.gd): how a vehicle's
// parts look. The mesh marks its parts by vertex-colour alpha (blender/life_kit.py):
// 1 paint, 0.75 glass, 0.5 headlamp, 0.25 tail lamp, 0 its own rgb (tyres, trim, rims).
// mp = the model-space position (x right, y up, z back), mn = the model-space normal.

float vh3(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
float vnoise3(vec3 p) {
	vec3 i = floor(p); vec3 f = fract(p); f = f * f * (3.0 - 2.0 * f);
	return mix(mix(mix(vh3(i), vh3(i + vec3(1, 0, 0)), f.x), mix(vh3(i + vec3(0, 1, 0)), vh3(i + vec3(1, 1, 0)), f.x), f.y),
		mix(mix(vh3(i + vec3(0, 0, 1)), vh3(i + vec3(1, 0, 1)), f.x), mix(vh3(i + vec3(0, 1, 1)), vh3(i + vec3(1, 1, 1)), f.x), f.y), f.z);
}

// A car's UV.x (blender/car_body.py): 1 and the metres to the nearest gap between two of its panels. 0: a truck or a bus, whose model has none.
float gap_far(float u) { return u > 0.5 ? u - 1.0 : 9.0; }
// ... and those, painted on at the doors of a car
float gap_old(vec3 mp, vec3 mn) { return abs(mn.x) > 0.6 && mp.y > 0.35 && mp.y < 1.05 ? min(min(abs(mp.z + 1.0), abs(mp.z - 0.05)), abs(mp.z - 1.1)) : 9.0; }

// returns albedo; writes roughness, metallic, emission, clearcoat and a normal nudge
vec3 vehicle(vec4 vc, vec3 paint, float braking, vec3 mp, vec3 mn, float seed, float u,
		out float rough, out float metal, out vec3 em, out float coat, out vec3 nudge) {
	float k = vc.a;
	vec3 base = vc.rgb;
	// (the paints are written as a screen shows them; read as light they came out pale: mint for
	// dark green, lemon for a cab's yellow, sky for navy)
	paint = pow(paint, vec3(2.2));
	rough = 0.8; metal = 0.0; em = vec3(0.0); coat = 0.0; nudge = vec3(0.0);
	// road grime: darker and duller towards the sills and behind the wheels
	float grime = smoothstep(0.6, 0.2, mp.y) * (0.5 + 0.5 * vnoise3(mp * vec3(6.0, 14.0, 3.0) + seed * 9.0));
	if (k > 0.875) {
		// paint: a base coat under a full clear coat (the coat carries the gloss: a clean,
		// unbroken reflection; the base under it a little rough), the coat's faint orange peel
		base = paint * (1.0 - 0.35 * grime);
		rough = 0.25 + 0.35 * grime;
		metal = 0.2;
		coat = 1.0 - 0.6 * grime;
		nudge = (vec3(vnoise3(mp * 140.0), vnoise3(mp * 140.0 + 7.1), vnoise3(mp * 140.0 + 3.3)) - 0.5) * 0.008;
		// the gaps round its panels, darker in the seam
		if (u > 0.5 ? u < 1.004 : gap_old(mp, mn) < 0.012) { base *= 0.25; rough = 0.6; }
	} else if (k > 0.625) {
		// glass: tinted and glossy; behind it the seats' and headrests' silhouettes
		// glass: a mirror of the sky at a glancing angle (metal, very smooth), dark straight on
		// (a tinted pane: dark straight on, the sky and street in it at a glance; it read
		// as plain blue paint when it was a pure mirror)
		base = vec3(0.02, 0.024, 0.028);
		rough = 0.07;
		metal = 0.5;
		float seat = step(0.95, mp.y) * step(mp.y, 1.25) * (step(abs(mp.z + 0.3), 0.18) + step(abs(mp.z - 0.6), 0.18)) * step(abs(mp.x), 0.6);
		base = mix(base, vec3(0.04, 0.035, 0.03), clamp(seat, 0.0, 1.0) * 0.8);
		metal = mix(metal, 0.2, clamp(seat, 0.0, 1.0));
	} else if (k > 0.375) {
		// lamps: a clear lens over a chrome reflector
		rough = 0.08; metal = 0.6;
		em = vc.rgb * 0.15;
	} else if (k > 0.125) {
		em = vec3(1.0, 0.04, 0.02) * (braking * 2.0);
		rough = 0.1;
	} else {
		// trim, tyres, rims: chrome and alloy shine, rubber stays matte
		float lum = dot(vc.rgb, vec3(0.33));
		if (lum > 0.6) { rough = 0.18; metal = 0.9; }                      // chrome
		else if (lum > 0.3) { rough = 0.32; metal = 0.85; }               // alloy rims
		else if (lum < 0.1) { rough = 0.92; base = max(base, vec3(0.022)); } // tyres: matte rubber
		base *= 1.0 - 0.3 * grime;
	}
	return base;
}


// A cyclist's legs (blender/life_kit.py bike): in the model they hang straight down from the hip, UV.x says which (its sign the side; 1 thigh, 2
// shin, 3 shoe) and UV.y is 0 on nothing else. The shoe goes round with its pedal, the other half a turn behind, and the knee follows.
// `turn`: how far the crank has turned. (In the plane they move in: up, back.)
const vec2 HIP = vec2(0.95, 0.17);
const float BONE = 0.42;      // (hip to knee, knee to ankle)
vec3 pedal(vec3 v, inout vec3 n, vec2 uv, float turn) {
	if (abs(uv.y) > 0.5 || uv.x == 0.0 || abs(uv.x) > 3.5) return v;
	float a = turn + (uv.x > 0.0 ? 0.0 : 3.14159);
	vec2 way = vec2(0.39, 0.11) + 0.17 * vec2(cos(a), sin(a)) - HIP;
	float far = min(length(way), 0.835);
	way = normalize(way);
	vec2 knee = HIP + way * 0.5 * far + sqrt(BONE * BONE - 0.25 * far * far) * vec2(-way.y, way.x);
	vec2 ankle = HIP + way * far;
	if (abs(uv.x) > 2.5) return vec3(v.x, v.yz + ankle - HIP + vec2(2.0 * BONE, 0.0));
	bool thigh = abs(uv.x) < 1.5;
	vec2 down = (thigh ? knee - HIP : ankle - knee) / BONE;
	vec2 front = vec2(-down.y, down.x);
	vec2 q = v.yz - HIP + vec2(thigh ? 0.0 : BONE, 0.0);
	v.yz = (thigh ? HIP : knee) - down * q.x - front * q.y;
	n.yz = -down * n.y - front * n.z;
	return v;
}


// The cab's body in any other paint is a family's people carrier: without the light on its roof (blender/car_body.py sign: UV.x 70, and 30 the
// number on it) and the letters on its doors: all corners of the light go to one point. `at` in the car's own metres.
bool is_cab(vec3 paint) { return paint.r - paint.b > 0.45; }
vec3 no_sign(vec3 at, vec2 uv, vec3 paint) { return uv.x > 29.0 && at.y > 1.75 && (uv.x > 65.0 || uv.x < 31.0) && !is_cab(paint) ? vec3(0.0, 0.5, 0.0) : at; }


// snow lying on a vehicle's upper faces (model normal up): above 0.3 of city_snow a parked car
// carries a blanket on its roof, bonnet and boot, a moving one only a thin film, patchy
float snow_on(vec3 mp, vec3 mn, float snow, bool parked) {
	if (snow < 0.3 || mp.y < 0.55) return 0.0;
	float up = smoothstep(0.5, 0.85, mn.y);
	float amt = parked ? smoothstep(0.3, 0.6, snow) : 0.35 * smoothstep(0.3, 0.9, snow);
	float pch = smoothstep(0.25, 0.6, vnoise3(mp * 4.0) + 0.3 * smoothstep(0.3, 1.0, snow));
	return up * amt * pch;
}


global uniform vec4 photo_look;      // (photo_look.gd)

// THE DARK UNDER IT: one face of every model, 2 cm over the road (blender/car_body.py C_GROUND, black without a trace of red). It mirrors nothing
// (UNDER: the height up to which nothing does), and the plain look folds it away.
const float UNDER = 0.04;
bool is_ground(vec4 c) { return c.a < 0.01 && c.r < 0.002 && c.g > 0.002 && c.g < 0.006; }
// How much of the shade's light reaches a part of a car. The road and the next car take it from the sills, the row it stands in half from its
// flanks: white cars shone at 156 to 190 in the shade, in photographs they have 104 to 116 there beside a sunlit road of 121. The dark face under it begins a foot in from the sills,
// where the sun never comes, and there photographs still have codes 30 to 55, with the asphalt's stones in it: the lit road round the car and its own
// underside hand on a third (the UV holds the face's half width and length). Where the road's tone is known (`known`: under a parked car)
// it goes out to the sills by WIDE, begins there as light as the road, or its edge is seen, and is dark half a metre in. (Less than 1: a road
// that is getting wet or white looks like no tone: the face draws back under the car.) On Low and Medium, whose roads are all of one tone, it goes out to
// the sills under every car (`spread`, for the vertex shaders, and what they hand to day_on).
const vec2 WIDE = vec2(0.27, 0.34);
float spread(float known) { return photo_look.x > 0.75 ? known : 1.0; }
float day_on(vec4 vc, vec3 mp, vec3 mn, vec2 uv, float known) {
	if (!is_ground(vc)) return mix(0.26, mix(0.38, 0.62, clamp(mn.y, 0.0, 1.0)), smoothstep(0.1, 0.75, mp.y));
	vec2 q = abs(mp.xz) - uv + vec2(50.5, 4.5) - WIDE * known;
	float in_ = 0.5 - length(max(q, vec2(0.0))) - min(max(q.x, q.y), 0.0);
	return mix(known > 0.0 ? 1.0 : 0.36, known > 0.0 ? 0.36 : 0.28, smoothstep(0.0, 0.5, in_));
}


// THE PHOTOGRAPHIC LOOK (photo_look.x). A car is a colour under a smooth coat of lacquer, and from above a good part of what it
// shows is the sky in that coat: black cars photograph as L* 23 and bluish (b* -13), never black (Herald Square from the air).
// Each roof, pane and flank mirrors its own piece of sky, or of the houses over the way. `pixel`: metres a pixel covers; `own`: a
// number of this car's, 0 to 1.
// Its glass is two sheets glued together and bent: it mirrors a twelfth of what it faces (PANE, for SPECULAR), more at a slant. In
// three daylight photos most panes give back 0.05 to 0.2 of what the road beside them does, and up to five times as much where
// they mirror the sky, with a sharp border between the two inside one pane.
global uniform float pixel_share;
const float PANE = 0.72;
const float COAT = 0.62;      // (and its lacquer a sixteenth; rubber and grained plastic, which are rough, next to nothing)
float coat_of(float k, float rough) { return rough > 0.7 ? 0.22 : (k > 0.625 && k < 0.875 ? PANE : COAT); }
bool is_pane(float k) { return k > 0.625 && k < 0.875; }

// The stones in the asphalt under a car, where the sun comes in to it: as light and dark as those beside it (a seventh up or down, about 1 cm
// each), gone before a pixel is as big. `at` in the world, or they would ride along.
float road_grain(vec3 at, float pixel) {
	return photo_look.x > 0.75 && pixel < 0.016 ? 1.0 + 0.9 * (vnoise3(at * 80.0) - 0.5) * (1.0 - smoothstep(0.006, 0.016, pixel)) : 1.0;
}

// the swell of panels that a mesh draws flat (trucks and buses; the cars' own are crowned: blender/car_body.py): for the vertices, `at` and
// `n` in the car's own metres, `u` its UV.x
vec3 photo_swell(float k, vec3 at, vec3 n, float u) {
	if (photo_look.x < 0.5 || k < 0.625 || u > 0.5) return n;
	if (abs(n.x) > 0.7) n.y += is_pane(k) ? 0.0 : clamp(0.5 * (at.y - 0.6), -0.16, 0.16);      // (the flanks: the upper half looks up, the lower at the road)
	else n.x += (is_pane(k) ? 0.30 : 0.20) * at.x;                                             // (panes, bonnet and roof across)
	return normalize(n);
}

// WHAT SHOWS THROUGH A PANE, which is little: the windows on the far side with the street's light in them, and dark before those the seats
// with their headrests, and in a car that drives whoever drives it. The glass's own color says where this car has them (blender/car_body.py): r the
// front headrests, g the back ones (metres back from the car's middle, / 4 + 0.5; 0: none), b how high they stand (/ 2.5). `at` on the pane and `way`,
// the look through it, in the car's own metres. Returns how much of what lies beyond comes through; `who` what is seen inside: 1 a seat, 2 a face,
// 3 a shirt, and up to 0.9 more the lighter that is there.
float edge_in(float far, float pixel) { return clamp(0.5 - far / pixel, 0.0, 1.0); }
float seat_in(vec2 q, vec2 head, vec2 back) {      // (q from the middle of the headrest: that, its back under it)
	vec2 a = abs(q) - head; vec2 b = abs(q - vec2(0.0, -0.13 - back.y)) - back;
	return min(length(max(a, 0.0)) + min(max(a.x, a.y), 0.0), length(max(b, 0.0)) + min(max(b.x, b.y), 0.0)) - 0.05;
}
float see_through(vec3 fit, vec3 at, vec3 way, float pixel, bool driven, out float who) {
	bool wall = fit.g < 0.02;      // (a van: behind the front seats)
	float front = (fit.r - 0.5) * 4.0; float rear = wall ? front : (fit.g - 0.5) * 4.0; float head = fit.b * 2.5;
	float sill = head - 0.17; float lid = head + 0.17;
	vec3 into = vec3(way.x < 0.0 ? min(way.x, -1e-4) : max(way.x, 1e-4), way.y, way.z < 0.0 ? min(way.z, -1e-4) : max(way.z, 1e-4));
	float side = (sign(into.x) * 0.70 - at.x) / into.x;
	float end = ((into.z > 0.0 ? rear + 0.60 : front - 1.15) - at.z) / into.z;
	float out_ = max(min(side, end), 0.0);
	vec3 q = at + into * out_;
	float soft = pixel * (1.0 + 0.4 * out_) + 0.05;
	float open = edge_in(sill - q.y, soft) * edge_in(q.y - lid, soft);
	if (side < end) open *= edge_in(0.045 - abs(q.z - 0.5 * (front + rear) + 0.10), soft) * edge_in(front - 0.95 - q.z, soft) * edge_in(q.z - rear - 0.40, soft);
	else open *= wall && into.z > 0.0 ? 0.0 : edge_in(abs(q.x) - 0.60, soft);
	// the seats, each a flat shape across the car
	float hid = 0.0; who = 0.0;
	for (int i = 0; i < 2; i++) {
		float t = ((i == 0 ? front : rear) - at.z) / into.z;
		vec3 a = at + into * t;
		if (t > 0.0 && t < out_) hid = max(hid, edge_in(seat_in(vec2(abs(a.x) - 0.36, a.y - head), vec2(0.075, 0.035), vec2(0.18, 0.28)), soft));
	}
	if (hid > 0.3) who = 1.0;
	// (on the left, a hand's breadth before the headrest; a flat shape too, across the car or along it, whichever faces the eye)
	if (driven) {
		bool aside = abs(into.x) > abs(into.z);
		float t = aside ? (-0.37 - at.x) / into.x : (front - 0.17 - at.z) / into.z;
		vec3 a = at + into * t;
		float across = aside ? a.z - front + 0.20 : a.x + 0.37;
		float up = a.y - head - 0.005;
		float face = length(vec2(across, up * 0.74)) - 0.082;
		float chest = length(vec2(across * (aside ? 1.25 : 0.92), max(a.y - head + 0.33, 0.0) * 1.15)) - 0.215;
		face = min(face, max(abs(across) - 0.048, abs(up + 0.13) - 0.06));      // (and the neck)
		if (t > 0.0 && t < out_ + 0.6 && min(face, chest) < 0.0) {
			// (a head is round and turns dark toward its rim, and has hair over the brow and behind the ears)
			who = face < 0.0 ? 2.0 + 0.9 * smoothstep(0.0, -0.05, face) * smoothstep(0.055, 0.030, up + (aside ? 0.9 * across : 0.0)) : 3.0 + 0.9 * smoothstep(0.0, -0.14, chest);
			hid = 1.0;
		}
	}
	return open * (1.0 - hid);
}

// A truck's cab. `fit` (blender/truck_body.py cab_glass): r how far its front is from the truck's middle (/ 8), b how high its panes begin (/ 4).
// Its panes have round corners in black rubber, a hand's breadth of the cab's own paint round them; the model has one sheet there. How far outside
// of its pane a place is:
float cab_rim(vec3 fit, vec3 at, vec3 n) {
	bool aside = abs(n.x) > 0.6;
	vec2 q = abs(vec2(aside ? at.z + fit.r * 8.0 - 0.60 : at.x, at.y - fit.b * 4.0 - 0.52)) - vec2(aside ? 0.27 : 0.96, 0.37);
	return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - 0.09;
}
// It is a room as wide as the truck, two meters long, with a wall behind its seats: one looks in over its doors and out at the other side, or
// through its windscreen at whoever drives.
float through_cab(vec3 fit, vec3 at, vec3 way, float pixel, bool driven, out float who) {
	float seats = 1.22 - fit.r * 8.0; float sill = fit.b * 4.0 + 0.05; float head = sill + 0.52;
	vec3 into = vec3(way.x < 0.0 ? min(way.x, -1e-4) : max(way.x, 1e-4), way.y, way.z < 0.0 ? min(way.z, -1e-4) : max(way.z, 1e-4));
	float side = (sign(into.x) * 1.10 - at.x) / into.x;
	float end = ((into.z > 0.0 ? seats + 0.45 : seats - 1.05) - at.z) / into.z;
	float out_ = max(min(side, end), 0.0);
	vec3 q = at + into * out_;
	float soft = pixel * (1.0 + 0.4 * out_) + 0.05;
	float open = edge_in(sill - q.y, soft) * edge_in(q.y - sill - 0.90, soft)
		* (side < end ? edge_in(seats - 0.92 - q.z, soft) * edge_in(q.z - seats - 0.05, soft) : (into.z > 0.0 ? 0.0 : edge_in(abs(q.x) - 0.95, soft)));
	float hid = 0.0; who = 0.0;
	float t = (seats - at.z) / into.z;
	vec3 a = at + into * t;
	if (t > 0.0 && t < out_ + 0.3) hid = edge_in(seat_in(vec2(abs(a.x) - 0.60, a.y - head), vec2(0.085, 0.045), vec2(0.20, 0.34)), soft);
	if (hid > 0.3) who = 1.0;
	if (driven) {
		bool aside = abs(into.x) > abs(into.z);
		t = aside ? (-0.60 - at.x) / into.x : (seats - 0.17 - at.z) / into.z;
		a = at + into * t;
		float across = aside ? a.z - seats + 0.20 : a.x + 0.60;
		float up = a.y - head - 0.005;
		float face = length(vec2(across, up * 0.74)) - 0.085;
		float chest = length(vec2(across * (aside ? 1.20 : 0.86), max(up + 0.33, 0.0) * 1.15)) - 0.225;
		face = min(face, max(abs(across) - 0.050, abs(up + 0.13) - 0.06));
		if (t > 0.0 && t < out_ + 0.6 && min(face, chest) < 0.0) {
			who = face < 0.0 ? 2.0 + 0.9 * smoothstep(0.0, -0.05, face) * smoothstep(0.055, 0.030, up + (aside ? 0.9 * across : 0.0)) : 3.0 + 0.9 * smoothstep(0.0, -0.14, chest);
			hid = 1.0;
		}
	}
	return open * (1.0 - hid);
}

// The gap between two panels is 5 mm wide and dark; where a pixel is wider it is as much fainter.
float panel_gap(float far, float pixel) { return clamp((0.0025 + 0.5 * pixel - far) / pixel, 0.0, 1.0) * min(1.0, 0.005 / pixel) * (1.0 - smoothstep(0.02, 0.05, pixel)); }

// LETTERS: a number plate (three letters, a dash, four digits), a cab's number (on its roof light and its back doors) and the word on its
// front doors. Each is 5 dots by 6, read between the dots, which rounds them; from where a dot is a pixel wide they fade to a grey band.
const int DOTS[20] = int[20](488162862, 474091716, 1042424366, 488124943, 301246856, 488127551, 488160302, 69345823, 488159790, 487540270,
	521715247, 521717295, 34651199, 588840497, 211034396, 588553521, 1041269793, 589092465, 35112495, 580372015);     // (B D F H J K L N P R)
float dot_at(int g, ivec2 c) { return c.x < 0 || c.x > 4 || c.y < 0 || c.y > 5 ? 0.0 : float((g >> (c.y * 5 + c.x)) & 1); }
float letters(vec2 uv, float own, float pixel) {
	int kind = int(floor(uv.x * 0.1 + 0.5));                          // (2 a plate, 3 a number, 4 the word)
	vec2 at = vec2(uv.x - float(kind) * 10.0, uv.y - 2.0);
	float tall = kind == 2 ? 0.066 : (kind == 3 ? 0.070 : 0.105);
	if (kind == 2) at.y += 0.004;
	float d = tall / 6.0; int n = kind == 2 ? 8 : 4;
	float w = kind == 2 ? 0.0054 : d;                                 // (a plate's are twice as tall as wide, or eight would not fit on 30 cm)
	float x = at.x / (w * 6.2) + 0.5 * float(n); int i = int(floor(x));
	vec2 p = vec2((x - float(i)) * 6.2 - 0.6, (0.5 * tall - at.y) / d);
	if (i < 0 || i >= n || p.y < -0.5 || p.y > 6.5) return 0.0;
	float h = fract(sin(own * 91.7 + float(i) * 12.99) * 437.58);
	if (kind == 4) {                                                  // (large enough to see its dots: T, A, X, I by their strokes, 1 dot wide)
		vec2 q = vec2(abs(p.x - 2.5), p.y - 3.0);
		float post = q.x; float bar = max(q.x - 2.5, abs(q.y + 2.5));
		float off = i == 0 ? min(post, bar) : (i == 1 ? min(abs(q.x - 0.38 * p.y) * 0.93, max(q.x - 1.6, abs(q.y - 1.0))) : (i == 2 ? abs(q.x - 0.70 * abs(q.y)) * 0.82 : post));
		return clamp(0.5 - max(off - 0.5, abs(q.y) - 3.0) * d / pixel, 0.0, 1.0);
	}
	int g = (kind == 2 ? i < 3 : i == 1) ? DOTS[10 + int(h * 9.99)] : DOTS[int(h * 9.99)];
	if (kind == 2 && i == 3) g = 14336;                               // (the dash)
	p -= 0.5; vec2 f = fract(p); ivec2 c = ivec2(floor(p));
	float v = mix(mix(dot_at(g, c), dot_at(g, c + ivec2(1, 0)), f.x), mix(dot_at(g, c + ivec2(0, 1)), dot_at(g, c + ivec2(1, 1)), f.x), f.y);
	return mix(clamp((v - 0.42) / clamp(1.4 * pixel / w, 0.25, 1.0) + 0.5, 0.0, 1.0), p.y < -0.5 || p.y > 5.5 ? 0.0 : 0.42, smoothstep(0.7, 1.5, pixel / w));
}

// NO TWO ALIKE. By its own number a car has other wheels, other lamps, a grille in chrome or in black, and its sills in
// black plastic or in its own paint: the models' colors say which part is which (blender/car_body.py C_RIM, C_PLASTIC ...).
float its(float own, float n) { return fract(own * n + 0.137 * n); }
bool near_to(float a, float b) { return abs(a - b) < 0.004; }
vec4 its_own(vec4 vc, vec3 mp, float own, float far) {
	if (vc.a < 0.1) {
		float w = its(own, 11.3);
		if (near_to(vc.r, 0.50) || near_to(vc.r, 0.34) && near_to(vc.g, 0.343) || near_to(vc.r, 0.20)) {      // (its wheels: silver, graphite, black)
			vc.rgb = w < 0.50 ? vec3(0.37, 0.374, 0.385) : (w < 0.78 ? vec3(0.17, 0.173, 0.18) : vec3(0.035, 0.036, 0.038));
		} else if (near_to(vc.r, 0.10) && mp.z < -1.9 && mp.y > 0.35 && abs(mp.x) < 0.6) {                                       // (the bars of its grille)
			if (its(own, 17.9) < 0.45) vc.rgb = vec3(0.72, 0.725, 0.74);
		} else if (near_to(vc.r, 0.042) && mp.y < 1.2 && its(own, 7.7) < 0.45) vc = vec4(1.0);               // (the sills and the edges of its arches)
	} else if (vc.a < 0.625) {
		// (its lamps, before and behind: a third are two fingers slimmer all round, and some lack their inner end)
		if (its(own, 21.7) < 0.35 && far < 0.018 && mp.y < 1.25) return vec4(1.0);
		float cut = its(own, 13.7);
		if (abs(mp.x) < 0.44 + 0.30 * cut && cut < 0.62 && mp.y < 1.2) vc = vc.a > 0.375 ? vec4(0.016, 0.016, 0.018, 0.0) : vec4(1.0);
	}
	return vc;
}

// cells of a lamp, each with a mirror of its own behind it: a number up to 1 either way in each axis
vec3 facet(vec3 mp, float size) {
	vec3 c = floor(mp / size);
	return fract(sin(vec3(dot(c, vec3(127.1, 311.7, 74.7)), dot(c, vec3(269.5, 183.3, 246.1)), dot(c, vec3(113.5, 271.9, 124.6)))) * 43758.5453) * 2.0 - 1.0;
}

// `driven`: somebody sits at the wheel. `bent`: how far its lacquer, its panes, lamps and chrome lean off the way the model faces.
vec3 photo_vehicle(vec4 vc, vec3 paint, float own, float braking, bool driven, vec3 mp, vec3 mn, vec2 uv, vec3 way, float pixel, out float rough, out float metal, out vec3 em, out float open, out vec3 bent) {
	float u = uv.x; float far = gap_far(u);
	if (pixel < 0.12 && abs(abs(u) - 3.0) > 0.001) vc = its_own(vc, mp, own, far);      // (3: a rider's shoes, as black as the sills)
	bool cab = is_pane(vc.a) && u < 0.5 && vc.b > 0.1;      // (a truck's: a bus's panes have no such color)
	float rim = cab ? cab_rim(vc.rgb, mp, mn) : -9.0;
	if (rim > 0.0) vc = vec4(0.0, 1.0, 1.0, 1.0);
	float k = vc.a;
	vec3 base = vc.rgb;
	metal = 0.0; em = vec3(0.0); open = 0.0;
	// (smooth up close; far off a pixel holds many ways a car faces, and their mean is no mirror)
	float far_off = smoothstep(0.015, 0.16, pixel);
	float gloss = mix(0.16, 0.32, far_off);      // (the sun's own image in it, a spark of two or three degrees: what it mirrors else is car_mirror's)
	// (no panel is as flat as it is drawn: what it mirrors swims, a hand's breadth up and down at the houses over the way)
	bent = (sin(mp.zxy * vec3(9.0, 13.0, 11.0) + own * 40.0) * 0.0035 + sin(mp.yzx * vec3(31.0, 23.0, 37.0) + own * 90.0) * 0.0012) * (1.0 - far_off);
	if (k > 0.875) {
		if (vc.r < 0.5 && its(own, 83.9) < 0.72) paint = vec3(0.86, 0.86, 0.85);      // (a truck's cab: most are white, whatever the company's color is)
		base = clamp(pow(max(paint, vec3(0.125)), vec3(2.2)), 0.0, 0.58);      // (no lacquer is blacker than 1 part in 100, or purer, or whiter than 3 in 5)
		if (is_cab(paint) && paint.g > 0.6) base = vec3(0.58, 0.345, 0.028);    // (its yellow cut there is a lemon's: a cab that drives had another than one that stands)
		rough = gloss;
		if (u > 55.0) {                                                       // (a rider's jacket: cloth, with folds across back and sleeves)
			rough = 0.85; base = base * 0.8 + 0.008;
			if (photo_look.x > 0.75 && pixel < 0.04) {
				vec3 at = mp * vec3(4.0, 15.0, 11.0) + own * 50.0;
				vec3 fold = (vec3(vnoise3(at), vnoise3(at + 17.0), vnoise3(at * 2.1)) - 0.5) * (1.0 - smoothstep(0.012, 0.04, pixel));
				base *= 1.0 + 0.9 * fold.y + 0.4 * fold.z; bent = fold * vec3(0.4, 1.0, 0.6);
			}
		} else {
			// (silver and grey paints have flakes of metal in them)
			float grey = dot(base, vec3(0.33));
			metal = grey > 0.03 && grey < 0.45 && abs(base.r - base.b) < 0.05 ? 0.22 : 0.0;
			if (!is_cab(paint)) base = mix(vec3(grey), base, 0.72);              // (and a dark blue or green one is next to black)
			base *= u > 0.5 ? 1.0 - 0.95 * panel_gap(far, pixel) : 1.0 - 0.8 * clamp((0.007 + 0.5 * pixel - gap_old(mp, mn)) / pixel, 0.0, 1.0) * min(1.0, 0.014 / pixel);
			if (u > 15.0 && u < 45.0 && is_cab(paint)) base = mix(base, vec3(0.012), letters(uv, own, pixel));      // (on a cab's doors)
			// a glass roof over the front seats of two in five (none on a cab or a van: their roofs are higher)
			if (mn.y > 0.9 && mp.y > 1.40 && mp.y < 1.745 && own < 0.4) {
				float over = mp.y > 1.6 ? 0.95 : 0.45;
				float pane = clamp((0.43 - abs(mp.x)) / pixel + 0.5, 0.0, 1.0) * clamp((min(mp.z + 0.16, over - mp.z)) / pixel + 0.5, 0.0, 1.0);
				base = mix(base, vec3(0.014, 0.015, 0.017), pane); bent *= 1.0 - 0.8 * pane;
			}
			// ribs pressed into the roofs of three in ten, a hand's breadth apart: a light flank and a dark one
			if (photo_look.x > 0.75 && own > 0.45 && own < 0.75 && mn.y > 0.92 && mp.y > 1.40) {
				float rib = (fract(mp.x / 0.17) - 0.5) * 0.17 / max(0.011, pixel);
				base *= 1.0 + 0.9 * rib * exp(-rib * rib) * min(1.0, 0.011 / pixel);
			}
			// and a strip along the doors of a quarter, black or chrome (not on a bus: its panels have no gaps)
			float strip = its(own, 67.3);
			if (photo_look.x > 0.75 && strip < 0.25 && u > 0.5 && abs(mn.x) > 0.6) {
				strip = strip < 0.10 ? -1.0 : 1.0;
				float here = edge_in(max(abs(mp.y - 0.53) - 0.016, abs(mp.z + 0.05) - 0.93), pixel);
				base = mix(base, strip < 0.0 ? vec3(0.62, 0.625, 0.64) : vec3(0.020), here);
				metal = mix(metal, strip < 0.0 ? 0.9 : 0.0, here);
			}
			// dust along the sills
			base = mix(base, vec3(0.15, 0.14, 0.125), 0.28 * smoothstep(0.75, 0.25, mp.y));
		}
	} else if (k > 0.625) {
		// almost all one sees in it is the street. Behind it, dark, the seats, black in most cars, grey or sand in some
		rough = gloss * 0.8; bent *= 0.25;
		float stuff = its(own, 7.13);
		vec3 inside = stuff < 0.6 ? vec3(0.016, 0.017, 0.017) : (stuff < 0.88 ? vec3(0.034, 0.036, 0.035) : vec3(0.052, 0.047, 0.037));
		bool dark = !cab && mp.z > (vc.r - 0.5) * 4.0 + 0.22 && its(own, 3.7) < 0.6;      // (behind the front seats more than half have dark glass)
		base = mix(vec3(0.006, 0.007, 0.007), vec3(0.016, 0.018, 0.018), smoothstep(1.45, 0.90, mp.y));
		if (vc.b > 0.1 && photo_look.x > 0.75 && pixel < 0.06) {
			float who;
			open = (cab ? through_cab(vc.rgb, mp, way, pixel, driven, who) : see_through(vc.rgb, mp, way, pixel, driven, who)) * (dark ? 0.032 : 0.145) * (1.0 - smoothstep(0.03, 0.06, pixel));
			// (whoever drives sits in the car's own shade: a face is two or three times as bright as the dark round it, and no more)
			if (who > 0.5) base = who > 2.95 ? mix(vec3(0.007), mix(vec3(0.008), vec3(0.026), mix(vec3(its(own, 31.1)), vec3(its(own, 31.1), its(own, 37.3), its(own, 41.9)), 0.15)), fract(who) * 1.1)
				: (who > 1.5 ? mix(vec3(0.014, 0.011, 0.009), mix(vec3(0.016, 0.010, 0.007), vec3(0.055, 0.034, 0.024), its(own, 29.3)), fract(who) * 1.1) : inside * 0.35);
			if (!cab && mn.z < -0.2 && abs(mn.x) < 0.7) {
				// What sticks to a windscreen: the stickers of the state and the city low down before the driver, on some a paper on the dashboard;
				// at the top the mirror, and in half of them beside it the white tag that pays the tolls. (`far`: how far in from its edge. Within half a
				// metre of the middle that is its foot, to 2 cm; in the corners, where it is its side too, what hung on it broke into shards)
				bool top = mp.y > vc.b * 2.5;
				float what = top ? max(abs(mp.x) - 0.11, abs(far - 0.080) - 0.028) : max(abs(abs(mp.x + 0.36) - 0.036) - 0.027, abs(far - 0.065) - 0.028);
				base = mix(base, top ? vec3(0.010) : (mp.x > -0.36 ? vec3(0.085, 0.115, 0.100) : vec3(0.12, 0.125, 0.13)), edge_in(what, pixel));
				float white = top ? max(abs(mp.x - 0.165) - 0.026, abs(far - 0.075) - 0.042) : max(abs(mp.x - 0.55 * its(own, 53.9) + 0.18) - 0.10, abs(far - 0.050) - 0.030);
				if (its(own, top ? 43.3 : 47.1) < (top ? 0.5 : 0.3)) base = mix(base, vec3(0.17, 0.17, 0.165), edge_in(white, pixel));
				// (and along its foot the two wipers, black against the sky in the pane)
				float arm = fract((mp.x + 0.70) / 0.69);
				arm = top ? 0.0 : edge_in(max(max(abs(far - 0.014 - 0.060 * arm) - 0.007, abs(arm - 0.45) - 0.44), abs(mp.x) - 0.50), pixel) * min(1.0, 0.014 / pixel);
				base = mix(base, vec3(0.012), arm); rough = mix(rough, 0.8, arm); open *= 1.0 - arm;
			}
		}
		// (the black edge a pane is glued in by; along the sill of the side windows it is a strip of chrome on two in five)
		if (cab) far = -0.5 * rim;
		float seal = clamp((0.016 + 0.5 * pixel - far) / pixel, 0.0, 1.0) * min(1.0, 0.016 / pixel);
		bool chrome = !cab && abs(mn.x) > 0.6 && mp.y < vc.b * 2.5 - 0.06 && its(own, 61.7) < 0.4;
		base = mix(base, chrome ? vec3(0.62, 0.625, 0.64) : vec3(0.008), seal); open *= 1.0 - seal;
		metal = chrome ? 0.9 * seal : 0.0;
	} else if (k > 0.375) {
		// (lamps: what the model has behind their lens, bright or dark, in a dark frame, and mirrors of many small faces)
		float bright = its(own, 19.3) < 0.45 && vc.r < 0.1 ? 0.45 : vc.r;
		bent = facet(mp, 0.028) * 0.10 * (1.0 - smoothstep(0.006, 0.014, pixel));
		rough = 0.22; base = mix(vc.rgb, vec3(0.45, 0.46, 0.48), clamp(bright - vc.r, 0.0, 1.0)) * (0.40 + 0.5 * bent.x) * mix(smoothstep(0.003, 0.010, far), 1.0, smoothstep(0.006, 0.02, pixel)); metal = bright > 0.3 ? 0.6 : 0.2;
	} else if (k > 0.125) {
		// (unlit they are a dull dark red, 104 to 161 in photographs, in bands: the light's own part, the reflector, a dark seam between)
		bent = facet(mp, 0.022) * 0.08 * (1.0 - smoothstep(0.005, 0.012, pixel));
		float band = abs(fract(mp.y / 0.034 + 0.15) - 0.5) * 2.0;
		rough = 0.18; base = vc.rgb * vec3(0.080, 0.072, 0.077) * mix((0.35 + 0.95 * smoothstep(0.15, 0.55, band) + 0.6 * bent.y) * smoothstep(0.002, 0.012, far), 0.78, smoothstep(0.008, 0.022, pixel));
		em = vec3(1.0, 0.04, 0.02) * (braking * 2.0);
	} else {
		float lum = dot(vc.rgb, vec3(0.33));
		bool shiny = lum > 0.16 && vc.b >= vc.r;      // (chrome and alloy are bluish in the models, number plates and box bodies are not)
		if (shiny) bent = facet(mp, 0.045) * 0.10 * (1.0 - smoothstep(0.02, 0.05, pixel));      // (and so they sparkle in the sun)
		rough = shiny ? (lum > 0.6 ? 0.20 : 0.34) : (lum < 0.018 && lum > 0.014 ? 0.10 : (lum < 0.13 ? 0.75 : 0.5));
		if (near_to(vc.r, 0.11)) base *= 0.35;              // (between the spokes: in the wheel's own shade)
		if (vc.r > 2.0 * vc.b) rough = 0.72;                // (a rider's skin)
		metal = shiny ? (lum > 0.6 ? 0.9 : 0.5) : 0.0;      // (alloy rims are painted silver: bright in the shade too)
		if (u > 15.0 && u < 45.0) {
			// (New York's plates: white since 2020, gold before; and a few of New Jersey's pale yellow ones)
			float from = its(own, 27.1);
			if (u < 25.0) base = from < 0.46 ? vec3(0.66, 0.67, 0.67) : (from < 0.80 ? vec3(0.66, 0.34, 0.045) : vec3(0.62, 0.56, 0.27));
			base = mix(base, u < 25.0 ? vec3(0.015, 0.025, 0.085) : vec3(0.012), letters(uv, own, pixel));
		}
		// (street.gdshader's asphalt; how dark it lies there: day_on. Low has no shadow under a car to stop the sun, and a darker road)
		if (is_ground(vc)) base = photo_look.x > 0.75 ? vec3(0.050, 0.050, 0.051) : vec3(0.058, 0.062, 0.070) * (day_on(vc, mp, mn, uv, spread(0.0)) - 0.08);
		// (tires: rubber with the street's dust on it, 30 to 60 in photographs beside a sunlit road of 150; their tread, in the car's own shade, is darker)
		else if (lum < 0.1 && !shiny) base = max(base * 0.7, vec3(0.015)) * (lum < 0.026 && mp.y < 0.75 && abs(mn.x) < 0.5 ? 0.6 : 1.0);
	}
	return base;
}

// THE LINES PRESSED INTO IT. A flank photographs in bands: above its shoulder line it leans up and has the sky and the roofs over the way in it, right
// under that line it leans down and has the road; once more above the sill. On the bonnet two run lengthwise. The models' faces are too large for
// that. In the world, to add to the way it faces; `ahead` as in car_mirror.
vec3 pressed(float k, vec3 mp, vec3 mn, float u, float own, float pixel, vec2 ahead) {
	if (k < 0.875 || u > 55.0 || photo_look.x < 0.75) return vec3(0.0);
	float soft = max(0.010, pixel);
	vec2 off = mp.y - vec2(0.72 + 0.12 * its(own, 5.9) + 0.035 * mp.z, 0.40 + 0.07 * its(own, 9.7));
	vec2 up = mix(-0.15 * exp(off / 0.16), 0.32 * exp(-off / 0.10), clamp(0.5 + 0.5 * off / soft, 0.0, 1.0));
	float x = abs(mp.x) - 0.40 - 0.14 * its(own, 15.1);
	float out_ = clamp(x / soft, -1.0, 1.0) * exp(-abs(x) / 0.08) * sign(mp.x) * 0.07 * step(0.85, mn.y) * step(mp.z, -0.95) * step(mp.y, 1.25);
	return (vec3(0.0, (up.x + 0.6 * up.y) * smoothstep(0.6, 0.85, abs(mn.x)), 0.0) + vec3(ahead.y, 0.0, -ahead.x) * out_) * (1.0 - smoothstep(0.04, 0.10, pixel));
}

// WHAT IT MIRRORS, looking along `r` from there (both in the world). On photographs one knows a car's coat by the sharp edges in it: the roofs
// over the way against the sky, rows of dark windows, a wall in the sun, the lit road and the dark line of cars along the other curb. So two rows of
// houses stand along its street, ROW metres off, in lots of 7.5 m. How high they are shows in the light that comes down: between two endless rows
// a street gets the cosine of the angle they stand at. `ahead` is the way the car points: as it drives, they run over it.
const float ROW = 11.0;
vec3 car_mirror(vec3 at, vec3 r, vec2 ahead, bool glass) {
	vec3 uvw = city_light_spot(at, vec3(r.x, 0.0, r.z));
	vec4 red = textureLod(city_light_r, uvw, 0.0); vec4 green = textureLod(city_light_g, uvw, 0.0); vec4 blue = textureLod(city_light_b, uvw, 0.0);
	float open = clamp((green.x + 2.0 * green.z) / city_light_hold.z, 0.16, 0.99);
	float tall = 1.7 * ROW * sqrt(1.0 - open * open) / open;      // (more by as much as pale walls hand on)
	vec3 walls = city_held(max(vec3(red.x, green.x, blue.x), vec3(0.0))) * 0.40;
	vec3 sky = sky_from(r);
	// where that ray meets the row on its side: how far along the street, and how high
	vec2 side = vec2(ahead.y, -ahead.x);
	float over = dot(r.xz, side);
	float far = ROW / max(abs(over), 0.05);
	vec2 hit = vec2(dot(at.xz, ahead) + dot(r.xz, ahead) * far, at.y + r.y * far);
	vec2 soft = pixel_share * fwidth(hit) + 0.04 + (glass ? 0.002 : 0.032) * far;      // (lacquer is not as smooth as glass)
	float lot = floor(hit.x / 7.5) + (over > 0.0 ? 57.0 : 0.0);
	vec4 one = fract(sin(vec4(12.9898, 78.233, 39.425, 24.117) * lot) * 43758.5453);
	// two to four windows a floor, each as dark or as light as it happens to be, a shop under them; until they are too small to tell apart
	vec2 bay = vec2(7.5 / floor(2.0 + 2.9 * one.z), 3.2 + 0.9 * one.w);
	bool shop = hit.y < 4.0;
	if (shop) bay = vec2(3.75, 4.0);
	vec2 wide = soft / bay;
	vec2 place = vec2(hit.x, hit.y - 4.0) / bay;
	float pane_own = fract(sin(dot(floor(place), vec2(12.9898, 78.233)) + lot) * 43758.5453);
	pane_own = pane_own > 0.84 ? (glass ? 1.7 : 0.9) : 0.16 + 0.42 * pane_own;
	vec2 off = abs(fract(place) - 0.5);
	vec2 pane = mix(clamp(((shop ? vec2(0.42, 0.36) : vec2(0.25, 0.29)) - off) / max(wide, vec2(0.02)) + 0.5, 0.0, 1.0), vec2(0.50, 0.56), smoothstep(vec2(0.35), vec2(0.9), wide));
	float wall = mix(0.45, 1.70, one.y);
	// (the sun on it, above the shadow of the row at the car's back)
	float facing = max(-sign(over) * dot(day_sun.xz, side), 0.0);
	float lit = facing * clamp((hit.y - tall + 2.0 * ROW * day_sun.y / max(facing, 0.05)) / (soft.y + 0.3) + 0.5, 0.0, 1.0);
	vec3 house = (walls + 0.42 * day_beam.rgb * lit) * mix(wall, mix(pane_own, 0.55, smoothstep(0.3, 0.8, max(wide.x, wide.y))), pane.x * pane.y * (glass ? 1.0 : 0.45));
	// (two lots in three have a tree before them, its crown from 3 to 8 m up, full of holes)
	vec2 crown = vec2(fract(hit.x / 7.5) - 0.5, (hit.y - 5.6) * 0.14) * 2.1;
	float leaves = 0.0;
	if (one.w < 0.66 && dot(crown, crown) < 1.3 && soft.x < 2.5) {
		float leaf = 0.55 * vnoise3(vec3(hit * 2.3, lot)) + 0.45 * vnoise3(vec3(hit * (glass ? 7.0 : 4.0), lot + 9.0));
		leaves = smoothstep(-0.10, 0.12, 0.42 - 0.36 * dot(crown, crown) + 1.5 * (leaf - 0.5)) * (1.0 - smoothstep(0.6, 2.5, soft.x)) * (glass ? 1.0 : 0.8);
		house = mix(house, walls * vec3(0.30, 0.42, 0.16) * (0.3 + 1.4 * leaf), leaves);
	}
	// (before it, in the dark between the cars parked there, their bodies)
	float car = clamp((1.45 - hit.y) / soft.y + 0.5, 0.0, 1.0);
	house = mix(house, walls * (fract(hit.x / 5.4) < 0.86 ? 0.9 * one.x : 0.15), car * step(soft.x, 3.0));
	// (the road, as bright as what comes up from it, and darker the nearer to the car that ray meets it: there it stands in its own light)
	vec4 m = vec4(1.0, 2.0 * r);
	float away = at.y * length(r.xz) / max(-r.y, 0.05);
	house = mix(city_held(max(vec3(dot(red, m), dot(green, m), dot(blue, m)), vec3(0.0))) * 0.65 * mix(0.35, 1.0, smoothstep(0.0, 2.5, away)), house, clamp(hit.y / soft.y + 0.5, 0.0, 1.0));
	return mix(house, sky, clamp((hit.y - tall * mix(0.45, 1.25, one.x)) / soft.y + 0.5, 0.0, 1.0) * (1.0 - leaves));
}

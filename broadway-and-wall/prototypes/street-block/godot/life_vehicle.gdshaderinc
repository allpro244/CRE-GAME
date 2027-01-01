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


// snow lying on a vehicle's upper faces (model normal up): above 0.3 of city_snow a parked car
// carries a blanket on its roof, bonnet and boot, a moving one only a thin film, patchy
float snow_on(vec3 mp, vec3 mn, float snow, bool parked) {
	if (snow < 0.3 || mp.y < 0.55) return 0.0;
	float up = smoothstep(0.5, 0.85, mn.y);
	float amt = parked ? smoothstep(0.3, 0.6, snow) : 0.35 * smoothstep(0.3, 0.9, snow);
	float pch = smoothstep(0.25, 0.6, vnoise3(mp * 4.0) + 0.3 * smoothstep(0.3, 1.0, snow));
	return up * amt * pch;
}


// THE DARK UNDER IT: one face of every model, 2 cm over the road (blender/car_body.py C_GROUND, black without a trace of red). It mirrors nothing
// (UNDER: the height up to which nothing does), and the plain look folds it away.
const float UNDER = 0.04;
bool is_ground(vec4 c) { return c.a < 0.01 && c.r < 0.002 && c.g > 0.002 && c.g < 0.006; }
// How much of the daylight reaches a part of a car. The road and the next car take it from the sills. And of the road under it, all at the edge,
// a third 0.2 m in, a twelfth 0.5 m in: what comes in under a sill 0.22 m high (the sun's own light its shadow stops).
float day_on(vec4 vc, vec3 mp, vec2 uv) {
	if (!is_ground(vc)) return mix(0.4, 1.0, smoothstep(0.1, 0.75, mp.y));
	vec2 in_ = max(uv - vec2(50.0, 4.0) - abs(mp.xz), vec2(0.0));      // (from its edges: the UV holds its half width and length)
	vec2 day = 1.0 - in_ / sqrt(in_ * in_ + 0.05);
	return max(day.x + day.y - day.x * day.y, 0.10);      // (a tenth comes off the lit road and the car's own underside: photos have codes 3 to 17 there, not 0)
}


// THE PHOTOGRAPHIC LOOK (photo_look.x). A car is a colour under a smooth coat of lacquer, and from above a good part of what it
// shows is the sky in that coat: black cars photograph as L* 23 and bluish (b* -13), never black (Herald Square from the air).
// Each roof, pane and flank mirrors its own piece of sky, or of the houses over the way. `pixel`: metres a pixel covers; `own`: a
// number of this car's, 0 to 1.
// Its glass is two sheets glued together and bent: it mirrors a twelfth of what it faces (PANE, for SPECULAR), more at a slant. In
// three daylight photos most panes give back 0.05 to 0.2 of what the road beside them does, and up to five times as much where
// they mirror the sky, with a sharp border between the two inside one pane.
global uniform vec4 photo_look;
global uniform float pixel_share;
const float PANE = 0.72;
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

// WHAT SHOWS THROUGH A PANE: the windows on the far side with the street's light in them, and dark before those the seats with their
// headrests, the dashboard and the steering wheel. The glass's own color says where this car has them (blender/car_body.py): r the front
// headrests, g the back ones (metres back from the car's middle, / 4 + 0.5; 0: none), b how high they stand (/ 2.5). `at` on the pane and `way`, the look
// through it, in the car's own metres. Returns how much of what lies beyond comes through; `lit` how much daylight falls on what is seen inside.
float edge_in(float far, float pixel) { return clamp(0.5 - far / pixel, 0.0, 1.0); }
float seat_in(vec2 q, vec2 head, vec2 back) {      // (q from the middle of the headrest: that, its back under it)
	vec2 a = abs(q) - head; vec2 b = abs(q - vec2(0.0, -0.13 - back.y)) - back;
	return min(length(max(a, 0.0)) + min(max(a.x, a.y), 0.0), length(max(b, 0.0)) + min(max(b.x, b.y), 0.0)) - 0.03;
}
float see_through(vec3 fit, vec3 at, vec3 way, float pixel, out float lit) {
	bool wall = fit.g < 0.02;      // (a van: behind the front seats)
	float front = (fit.r - 0.5) * 4.0; float rear = wall ? front : (fit.g - 0.5) * 4.0; float head = fit.b * 2.5;
	float sill = head - 0.17; float lid = head + 0.17;
	vec3 into = vec3(way.x < 0.0 ? min(way.x, -1e-4) : max(way.x, 1e-4), way.y, way.z < 0.0 ? min(way.z, -1e-4) : max(way.z, 1e-4));
	float side = (sign(into.x) * 0.70 - at.x) / into.x;
	float end = ((into.z > 0.0 ? rear + 0.60 : front - 1.15) - at.z) / into.z;
	float out_ = max(min(side, end), 0.0);
	vec3 q = at + into * out_;
	float soft = pixel * (1.0 + 0.4 * out_);
	float open = edge_in(sill - q.y, soft) * edge_in(q.y - lid, soft);
	if (side < end) open *= edge_in(0.045 - abs(q.z - 0.5 * (front + rear) + 0.10), soft) * edge_in(front - 0.95 - q.z, soft) * edge_in(q.z - rear - 0.40, soft);
	else open *= wall && into.z > 0.0 ? 0.0 : edge_in(abs(q.x) - 0.60, soft);
	// the dashboard, level under the windscreen; and the wheel over it
	float flat_ = (sill - 0.02 - at.y) / min(into.y, -1e-4);
	vec3 d = at + into * flat_;
	lit = into.y < 0.0 && flat_ < out_ && d.z < front - 0.50 ? 0.55 : 0.0;
	float ring = (front - 0.52 - at.z) / into.z;
	vec2 r = (at + into * ring).xy - vec2(-0.37, sill - 0.05);
	if (ring > 0.0 && ring < out_) open *= 1.0 - edge_in(abs(length(r) - 0.175) - 0.013, soft);
	// the seats, each a flat shape across the car and one along it
	float hid = 0.0;
	for (int i = 0; i < 2; i++) {
		float z = i == 0 ? front : rear;
		float t = (z - at.z) / into.z;
		vec3 a = at + into * t;
		if (t > 0.0 && t < out_) hid = max(hid, edge_in(seat_in(vec2(abs(a.x) - 0.36, a.y - head), vec2(0.095, 0.055), vec2(0.20, 0.30)), soft));
		for (int s = -1; s < 2; s += 2) {
			t = (float(s) * 0.36 - at.x) / into.x;
			a = at + into * t;
			if (t > 0.0 && t < out_) hid = max(hid, edge_in(seat_in(vec2(a.z - z + 0.25 * min(a.y - head + 0.08, 0.0), a.y - head), vec2(0.02, 0.055), vec2(0.04, 0.30)), soft));
		}
	}
	lit = max(lit, 0.45 * hid);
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

vec3 photo_vehicle(vec4 vc, vec3 paint, float own, float braking, vec3 mp, vec3 mn, vec2 uv, vec3 way, float pixel, out float rough, out float metal, out vec3 em, out float open) {
	float k = vc.a;
	vec3 base = vc.rgb;
	metal = 0.0; em = vec3(0.0); open = 0.0;
	float u = uv.x; float far = gap_far(u);
	// (smooth up close; far off a pixel holds many ways a car faces, and their mean is no mirror)
	float gloss = mix(0.06, 0.32, smoothstep(0.015, 0.16, pixel));
	if (k > 0.875) {
		base = clamp(pow(max(paint, vec3(0.125)), vec3(2.2)), 0.0, 0.74);      // (no lacquer is blacker than 1 part in 100, or purer, or whiter than 3 in 4)
		rough = gloss;
		base *= u > 0.5 ? 1.0 - 0.9 * panel_gap(far, pixel) : 1.0 - 0.8 * clamp((0.007 + 0.5 * pixel - gap_old(mp, mn)) / pixel, 0.0, 1.0) * min(1.0, 0.014 / pixel);
		if (u > 15.0 && u < 45.0) base = mix(base, vec3(0.012), letters(uv, own, pixel));      // (on a cab's doors)
		// a glass roof over the front seats of two in five (none on a cab or a van: their roofs are higher)
		if (mn.y > 0.9 && mp.y > 1.40 && mp.y < 1.745 && own < 0.4) {
			float over = mp.y > 1.6 ? 0.95 : 0.45;
			float pane = clamp((0.43 - abs(mp.x)) / pixel + 0.5, 0.0, 1.0) * clamp((min(mp.z + 0.16, over - mp.z)) / pixel + 0.5, 0.0, 1.0);
			base = mix(base, vec3(0.014, 0.015, 0.017), pane);
		}
		// dust along the sills
		base = mix(base, vec3(0.15, 0.14, 0.125), 0.22 * smoothstep(0.75, 0.25, mp.y));
	} else if (k > 0.625) {
		// behind it the dashboard and the seats, black in most cars, grey or sand in some, lit from the sill up and dark under the
		// roof; behind the front seats half the cars have dark glass
		rough = gloss * 0.8;
		float stuff = fract(own * 7.13);
		vec3 inside = stuff < 0.6 ? vec3(0.020, 0.021, 0.021) : (stuff < 0.88 ? vec3(0.052, 0.055, 0.053) : vec3(0.080, 0.072, 0.056));
		float front = u > 0.5 ? (vc.r - 0.5) * 4.0 : 0.0;
		bool dark = mp.z > front + 0.22 && fract(own * 3.7) < 0.5;
		if (dark) inside = vec3(0.011, 0.012, 0.013);
		base = mix(vec3(0.011, 0.012, 0.012), inside, smoothstep(1.45, 0.90, mp.y));
		if (u > 0.5 && vc.b > 0.1 && photo_look.x > 0.75 && pixel < 0.06) {
			float lit;
			open = see_through(vc.rgb, mp, way, pixel, lit) * (dark ? 0.10 : 0.55) * (1.0 - smoothstep(0.03, 0.06, pixel));
			base = mix(vec3(0.010), inside * (0.6 + 1.6 * lit), 0.25 + 0.75 * clamp(lit * 2.0, 0.0, 1.0));
		}
		// (the black edge a pane is glued in by)
		float seal = clamp((0.016 + 0.5 * pixel - far) / pixel, 0.0, 1.0) * min(1.0, 0.016 / pixel);
		base = mix(base, vec3(0.008), seal); open *= 1.0 - seal;
	} else if (k > 0.375) {
		// (lamps: what the model has behind their lens, bright or dark, in a dark frame)
		rough = 0.10; base = vc.rgb * 0.45 * mix(smoothstep(0.003, 0.010, far), 1.0, smoothstep(0.006, 0.02, pixel)); metal = 0.3;
	} else if (k > 0.125) {
		// (their lens has ribs, 12 mm apart)
		rough = 0.10; base = vc.rgb * vec3(0.343, 0.24, 0.25) * mix(smoothstep(0.002, 0.009, far) * (0.55 + 0.9 * abs(fract(mp.y / 0.012) - 0.5) * 2.0), 1.0, smoothstep(0.004, 0.012, pixel));
		em = vec3(1.0, 0.04, 0.02) * (braking * 2.0);
	} else {
		float lum = dot(vc.rgb, vec3(0.33));
		bool shiny = lum > 0.3 && vc.b >= vc.r;      // (chrome and alloy are bluish in the models, number plates and box bodies are not)
		rough = shiny ? (lum > 0.6 ? 0.15 : 0.3) : (lum < 0.018 && lum > 0.014 ? 0.10 : (lum < 0.1 ? 0.75 : 0.5));
		metal = shiny ? (lum > 0.6 ? 0.9 : 0.5) : 0.0;      // (alloy rims are painted silver: bright in the shade too)
		if (u > 15.0 && u < 45.0) base = mix(base, u < 25.0 ? vec3(0.015, 0.025, 0.085) : vec3(0.012), letters(uv, own, pixel));
		// (street.gdshader's asphalt; how dark it lies there: day_on. Low has no shadow under a car to stop the sun, and a darker road)
		if (is_ground(vc)) base = photo_look.x > 0.75 ? vec3(0.090, 0.090, 0.092) : vec3(0.058, 0.062, 0.070) * max(day_on(vc, mp, uv) - 0.08, 0.01);
		else if (lum < 0.1) base = max(base, vec3(0.022));      // (tires: rubber with the street's dust on it)
	}
	return base;
}

// WHAT IT MIRRORS, looking along `r` from there (both in the world). On photographs one knows a car's coat by the sharp edges in it: the roofs
// over the way against the sky, a row of dark windows, a wall in the sun. So two rows of houses stand along its street, ROW metres off, in lots
// of 7.5 m; how high they are shows in the light that comes from that side. `ahead` is the way the car points: as it drives, they run over it.
const float ROW = 11.0;
vec3 car_mirror(vec3 at, vec3 r, vec2 ahead) {
	vec3 from = city_light(at, r);
	float seen = clamp(dot(from, vec3(0.3, 0.59, 0.11)) / city_light_hold.z, 0.0, 1.0);
	float open = smoothstep(0.15, 0.75, seen);
	float roofs = mix(0.80, 0.12, open);
	vec3 walls = city_held(from) * 0.5;
	vec3 sky = sky_from(r);
	// where that ray meets the row on its side: how far along the street, and how high
	vec2 side = vec2(ahead.y, -ahead.x);
	float over = dot(r.xz, side);
	float far = ROW / max(abs(over), 0.05);
	vec2 hit = vec2(dot(at.xz, ahead) + dot(r.xz, ahead) * far, at.y + r.y * far);
	vec2 soft = pixel_share * fwidth(hit) + 0.05 + 0.004 * far;
	float lot = floor(hit.x / 7.5) + (over > 0.0 ? 57.0 : 0.0);
	vec4 its = fract(sin(vec4(12.9898, 78.233, 39.425, 24.117) * lot) * 43758.5453);
	float tall = ROW * roofs / sqrt(1.0 - roofs * roofs);
	// two to four windows a floor, a shop under them; until they are too small to tell apart
	vec2 bay = vec2(7.5 / floor(2.0 + 2.9 * its.z), 3.2 + 0.9 * its.w);
	bool shop = hit.y < 4.0;
	vec2 wide = soft / bay;
	vec2 off = abs(fract(vec2(hit.x, hit.y - 4.0) / bay) - 0.5);
	vec2 pane = mix(clamp((vec2(0.24, 0.27) - off) / max(wide, vec2(0.02)) + 0.5, 0.0, 1.0), vec2(0.48, 0.54), smoothstep(vec2(0.35), vec2(0.9), wide));
	if (shop) pane = vec2(0.8, clamp((hit.y - 0.6) / soft.y + 0.5, 0.0, 1.0));
	float wall = mix(0.50, 1.60, its.y);
	// (the sun on it, above the shadow of the row at the car's back)
	float facing = max(-sign(over) * dot(day_sun.xz, side), 0.0);
	float lit = facing * clamp((hit.y - mix(3.0, 1.3, open) * tall + 2.0 * ROW * day_sun.y / max(facing, 0.05)) / (soft.y + 0.3) + 0.5, 0.0, 1.0);
	vec3 house = (walls * 1.10 + 1.1 * day_beam.rgb * lit) * mix(wall, mix(0.25, 0.60, its.w), pane.x * pane.y);
	// (the road before it is darker than they are)
	house = mix(walls * 0.52, house, clamp(hit.y / soft.y + 0.5, 0.0, 1.0));
	return mix(house, sky, clamp((hit.y - tall * mix(0.72, 1.35, its.x)) / soft.y + 0.5, 0.0, 1.0));
}

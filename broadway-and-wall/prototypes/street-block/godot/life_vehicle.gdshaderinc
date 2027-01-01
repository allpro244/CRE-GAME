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

// How far it is to the nearest gap between two panels, metres: blender/car_body.py lays it in UV.x, from 1 up (trucks and buses have 0: no gaps).
float gap_far(float u) { return u > 0.5 ? u - 1.0 : 9.0; }

// returns albedo; writes roughness, metallic, emission, clearcoat and a normal nudge
vec3 vehicle(vec4 vc, vec3 paint, float braking, vec3 mp, vec3 mn, float seed, float gap,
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
		if (gap < 0.004) { base *= 0.25; rough = 0.6; }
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


// snow lying on a vehicle's upper faces (model normal up): above 0.3 of city_snow a parked car
// carries a blanket on its roof, bonnet and boot, a moving one only a thin film, patchy
float snow_on(vec3 mp, vec3 mn, float snow, bool parked) {
	if (snow < 0.3 || mp.y < 0.55) return 0.0;
	float up = smoothstep(0.5, 0.85, mn.y);
	float amt = parked ? smoothstep(0.3, 0.6, snow) : 0.35 * smoothstep(0.3, 0.9, snow);
	float pch = smoothstep(0.25, 0.6, vnoise3(mp * 4.0) + 0.3 * smoothstep(0.3, 1.0, snow));
	return up * amt * pch;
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
// headrests, g the back ones (metres back from the car's middle, / 4 + 0.5), b how high they stand (/ 2.5). `at` on the pane and `way`, the look
// through it, in the car's own metres. Returns how much of what lies beyond comes through; `lit` how much daylight falls on what is seen inside.
float edge_in(float far, float pixel) { return clamp(0.5 - far / pixel, 0.0, 1.0); }
float seat_in(vec2 q, vec2 head, vec2 back) {      // (q from the middle of the headrest: that, its back under it)
	vec2 a = abs(q) - head; vec2 b = abs(q - vec2(0.0, -0.13 - back.y)) - back;
	return min(length(max(a, 0.0)) + min(max(a.x, a.y), 0.0), length(max(b, 0.0)) + min(max(b.x, b.y), 0.0)) - 0.03;
}
float see_through(vec3 fit, vec3 at, vec3 way, float pixel, out float lit) {
	float front = (fit.r - 0.5) * 4.0; float rear = (fit.g - 0.5) * 4.0; float head = fit.b * 2.5;
	float sill = head - 0.17; float lid = head + 0.17;
	vec3 into = vec3(way.x < 0.0 ? min(way.x, -1e-4) : max(way.x, 1e-4), way.y, way.z < 0.0 ? min(way.z, -1e-4) : max(way.z, 1e-4));
	float side = (sign(into.x) * 0.70 - at.x) / into.x;
	float end = ((into.z > 0.0 ? rear + 0.60 : front - 1.15) - at.z) / into.z;
	float out_ = max(min(side, end), 0.0);
	vec3 q = at + into * out_;
	float soft = pixel * (1.0 + 0.4 * out_);
	float open = edge_in(sill - q.y, soft) * edge_in(q.y - lid, soft);
	if (side < end) open *= edge_in(0.045 - abs(q.z - 0.5 * (front + rear) + 0.10), soft) * edge_in(front - 0.95 - q.z, soft) * edge_in(q.z - rear - 0.40, soft);
	else open *= edge_in(abs(q.x) - 0.60, soft);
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

// `gap`: metres to the nearest one; `way`: the look from the eye to here, in the car's own metres; `open`: what share of the light beyond comes through its panes
vec3 photo_vehicle(vec4 vc, vec3 paint, float own, float braking, vec3 mp, vec3 mn, float u, vec3 way, float pixel, out float rough, out float metal, out vec3 em, out float open) {
	float k = vc.a;
	vec3 base = vc.rgb;
	metal = 0.0; em = vec3(0.0); open = 0.0;
	// (smooth up close; far off a pixel holds many ways a car faces, and their mean is no mirror)
	float gloss = mix(0.06, 0.32, smoothstep(0.015, 0.16, pixel));
	if (k > 0.875) {
		base = pow(max(paint, vec3(0.125)), vec3(2.2));      // (no lacquer is blacker than 1 part in 100, or purer)
		rough = gloss;
		base *= 1.0 - 0.9 * panel_gap(gap_far(u), pixel);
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
	} else if (k > 0.375) {
		// (lamps: what the model has behind their lens, bright or dark)
		rough = 0.10; base = vc.rgb * 0.45; metal = 0.3;
	} else if (k > 0.125) {
		rough = 0.10; base = vc.rgb * vec3(0.343, 0.24, 0.25);
		em = vec3(1.0, 0.04, 0.02) * (braking * 2.0);
	} else {
		float lum = dot(vc.rgb, vec3(0.33));
		bool shiny = lum > 0.3 && vc.b >= vc.r;      // (chrome and alloy are bluish in the models, number plates and box bodies are not)
		rough = shiny ? (lum > 0.6 ? 0.15 : 0.3) : (lum < 0.1 ? 0.75 : 0.5);
		metal = shiny ? (lum > 0.6 ? 0.9 : 0.75) : 0.0;
		if (lum < 0.1) base = max(base, vec3(0.022));      // (tires: rubber with the street's dust on it)
	}
	return base;
}

// what it mirrors, looking along `r` from there (in the world): the sky, and the houses and the road where those are in its way.
// How high their roofs stand over there shows in the light that comes from that side.
vec3 car_mirror(vec3 at, vec3 r) {
	vec3 from = city_light(at, r);
	float seen = clamp(dot(from, vec3(0.3, 0.59, 0.11)) / city_light_hold.z, 0.0, 1.0);
	float roofs = mix(0.80, 0.12, smoothstep(0.15, 0.75, seen));
	// (the road under the line where the houses stand is darker than they are)
	return mix(city_held(from) * mix(0.26, 0.5, smoothstep(-0.06, 0.02, r.y)), sky_from(r), smoothstep(roofs - 0.05, roofs + 0.05, r.y));
}

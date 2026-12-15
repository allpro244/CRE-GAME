// Building walls, drawn at run time from the game's footprints (world.gd).
// UV  = (metres along this wall segment, metres above the street)
// UV2 = (length of this wall segment, height of the volume's roof)
// COLOR.rgb = the building's wall colour (linear), COLOR.a = flags:
//   bit 7 a shop / lobby ground floor, bit 6 a party wall (no windows), bits 0-5 a per-building seed
// The windows are drawn here rather than modelled: one wall is two triangles. Each window
// is a recess with a frame and a room behind it (interior mapping: the view ray is traced
// through a box the size of one bay and one floor, so floors, ceilings and side walls move
// with the camera). One shader serves every style; the material's uniforms pick the style.
shader_type spatial;
render_mode cull_back;

uniform sampler2D tex_diff : source_color, filter_linear_mipmap_anisotropic, repeat_enable;
uniform sampler2D tex_nor : hint_normal, filter_linear_mipmap_anisotropic, repeat_enable;
uniform sampler2D tex_arm : hint_default_white, filter_linear_mipmap_anisotropic, repeat_enable;
uniform sampler2D tex_shutter : source_color, filter_linear_mipmap_anisotropic, repeat_enable;
uniform float tex_m = 3.0;        // metres per texture tile
uniform float recolor = 1.0;      // 1 = the wall's colour comes from COLOR, the texture gives only detail
uniform float bay = 3.3;          // window spacing along the wall
uniform float win_w = 0.5;        // window width, share of a bay
uniform float win_h = 0.55;       // window height, share of a floor
uniform float floor_h = 3.55;     // the game's storey (MapView FLOOR_M)
uniform float curtain = 0.0;      // 1 = glass curtain wall
uniform int style = 0;            // 0 brick walk-up, 1 cast-iron loft / warehouse, 2 stone, 3 art deco, 4 post-war ribbon, 5 curtain, 6 industrial shed
uniform vec3 glass_col : source_color = vec3(0.10, 0.13, 0.16);
uniform vec3 trim_col : source_color = vec3(0.74, 0.71, 0.64);   // lintels, sills, base courses
uniform vec3 frame_col : source_color = vec3(0.09, 0.1, 0.1);    // window frames (half the buildings paint them white)
uniform float panes_x = 1.0;      // vertical glazing bars per window + 1
uniform float panes_y = 2.0;      // horizontal bars + 1 (2 = a sash window's meeting rail)
uniform float reveal = 0.16;      // how deep the glass sits behind the wall face, metres
uniform float grime = 0.6;
uniform float rustic = 0.0;       // 1 = a rusticated ground floor
uniform float lintel = 1.0;       // brick: 1 = stone lintels and sills
uniform float mullion = 1.5;      // curtain wall: mullion spacing
uniform float night = 0.0;

varying vec3 w_n;

float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }

float vnoise(vec2 p) {
	vec2 i = floor(p); vec2 f = fract(p);
	f = f * f * (3.0 - 2.0 * f);
	return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}

float lum(vec3 c) { return dot(c, vec3(0.299, 0.587, 0.114)); }

float box2(vec2 p, vec2 lo, vec2 hi) { return step(lo.x, p.x) * step(p.x, hi.x) * step(lo.y, p.y) * step(p.y, hi.y); }

// A room behind the glass. o = point on the glass (x across the bay from its centre, y up from the
// floor), d = view ray in wall space (z into the building, > 0). Returns the colour seen.
vec3 room(vec2 o, vec3 d, float w, float h, float depth, float r, bool lit, bool office) {
	float tx = ((d.x > 0.0 ? w * 0.5 : -w * 0.5) - o.x) / d.x;
	float ty = ((d.y > 0.0 ? h - 0.35 : 0.0) - o.y) / d.y;
	float tz = depth / d.z;
	float t = min(min(tx, ty), tz);
	vec3 p = vec3(o, 0.0) + d * t;
	// a room's palette: plaster in cream, white, pale blue or sage; floors of wood or carpet
	vec3 plaster = mix(vec3(0.62, 0.58, 0.5), vec3(0.5, 0.55, 0.58), step(0.6, r));
	plaster = mix(plaster, vec3(0.7, 0.68, 0.64), step(0.82, r));
	if (office) plaster = vec3(0.62, 0.63, 0.64);
	vec3 c;
	if (t == tz) {
		c = plaster;
		// furniture against the back wall: a dark low block (a sofa, a desk, shelves)
		float fx = fract(r * 7.3);
		if (abs(p.x - (fx - 0.5) * w * 0.6) < w * 0.22 && p.y < 0.85 + 0.9 * step(0.7, fract(r * 3.1))) c = mix(vec3(0.22, 0.17, 0.14), vec3(0.3, 0.32, 0.36), fract(r * 5.7));
		if (abs(p.y - 1.7) < 0.35 && abs(p.x - (fract(r * 11.0) - 0.5) * w * 0.5) < 0.3 && fract(r * 13.0) > 0.5) c = vec3(0.5, 0.35, 0.25);   // a picture
	} else if (t == ty) {
		c = d.y > 0.0 ? vec3(0.75, 0.74, 0.72) : (office ? vec3(0.28, 0.29, 0.31) : mix(vec3(0.36, 0.24, 0.15), vec3(0.4, 0.38, 0.35), step(0.5, fract(r * 9.1))));
		if (d.y > 0.0 && office) c *= 0.85 + 0.25 * step(0.5, fract(p.z * 0.4)) * step(0.3, fract(p.x * 0.5));   // ceiling tiles and fittings
	} else {
		c = plaster * 0.82;
	}
	// light falls off into the room; at night a lamp near the ceiling lights it instead
	float fall = exp(-t * (lit ? 0.07 : 0.16));
	return c * fall;
}

void vertex() {
	w_n = normalize((MODEL_MATRIX * vec4(NORMAL, 0.0)).xyz);
	TANGENT = normalize(cross(vec3(0.0, 1.0, 0.0), NORMAL + vec3(1e-4, 0.0, 0.0)));
	BINORMAL = vec3(0.0, 1.0, 0.0);
}

void fragment() {
	vec2 m = UV;
	float len = UV2.x;
	float top = UV2.y;
	int flags = int(round(COLOR.a * 255.0));
	bool shopf = (flags & 128) != 0;
	bool party = (flags & 64) != 0;
	float seed = float(flags & 63) / 63.0;

	vec2 tuv = vec2(m.x, -m.y) / tex_m;
	vec3 tex = texture(tex_diff, tuv).rgb;
	vec3 avg = textureLod(tex_diff, vec2(0.5), 12.0).rgb;
	vec3 base = mix(tex, tex / max(avg, vec3(0.04)) * COLOR.rgb, recolor);
	vec3 arm = texture(tex_arm, tuv).rgb;
	vec3 nm = texture(tex_nor, tuv).rgb;
	vec3 flatn = vec3(0.5, 0.5, 1.0);

	// weathering that reads from afar: broad patches, rain streaks, a dirty base, soot under the roof
	float big = vnoise(vec2(m.x * 0.11 + seed * 37.0, m.y * 0.09 + seed * 13.0));
	float streak = vnoise(vec2(m.x * 1.9 + seed * 11.0, m.y * 0.07));
	float dirt = grime * (0.28 * smoothstep(1.6, 0.0, m.y) + 0.22 * smoothstep(0.55, 0.95, streak) * smoothstep(0.0, 6.0, top - m.y) + 0.14 * smoothstep(top - 5.0, top + 0.5, m.y));
	vec3 wall = base * (0.86 + 0.28 * big) * (1.0 - dirt);
	vec3 trim = trim_col * (0.85 + 0.3 * lum(tex / max(avg, vec3(0.04))) * 0.5) * (0.9 + 0.2 * big) * (1.0 - dirt * 0.8);

	ALBEDO = wall;
	AO = arm.r;
	ROUGHNESS = arm.g;
	METALLIC = 0.0;
	NORMAL_MAP = nm;

	// the view ray in wall space: x along the wall, y up, z into the building
	vec3 vw = normalize((INV_VIEW_MATRIX * vec4(VIEW, 0.0)).xyz);
	vec3 tw = normalize(cross(vec3(0.0, 1.0, 0.0), w_n + vec3(1e-4, 0.0, 0.0)));
	vec3 d = vec3(dot(-vw, tw), -vw.y, max(0.06, dot(vw, w_n)));
	float fres = pow(1.0 - clamp(dot(vw, w_n), 0.0, 1.0), 4.0);

	float fl = floor(m.y / floor_h);
	float fv = fract(m.y / floor_h);
	float py = fv * floor_h;
	bool under_roof = m.y < top - 1.1;
	bool lit_floor = hash(vec2(fl, seed * 17.0 + top)) > 0.25;

	if (curtain > 0.5 && !party) {
		// glass skin: mullions, a spandrel at every slab, the floors visible behind the glass
		float mu = fract(m.x / mullion);
		float mx = (mu - 0.5) * mullion;
		bool mull = abs(mx) > mullion * 0.5 - 0.05;
		bool spandrel = fv < 0.2;
		float r = hash(vec2(floor(m.x / (mullion * 2.0)) + seed * 91.0, fl + top));
		if (under_roof && !mull && !spandrel && !party) {
			bool lit = r > 0.4 && lit_floor;
			vec3 inside = room(vec2(mx, py), d, mullion * 4.0, floor_h, 9.0, r, lit, true);
			// blinds pulled to random heights
			float bl = step(0.55, fract(r * 3.7)) * fract(r * 13.3) * 0.7;
			if (py > floor_h - 0.35 - bl * (floor_h - 1.0)) inside = vec3(0.55, 0.55, 0.52) * (0.85 + 0.15 * step(0.5, fract(py * 12.0)));
			ALBEDO = glass_col * 0.5;
			ROUGHNESS = 0.03 + 0.05 * vnoise(m * 0.3);
			METALLIC = 0.9;
			SPECULAR = 0.8;
			NORMAL_MAP = flatn;
			AO = 1.0;
			EMISSION = inside * (1.0 - fres) * mix(0.18, lit ? 1.9 : 0.05, night) * mix(vec3(1.0), vec3(1.0, 0.85, 0.62), night);
		} else {
			vec3 sp = glass_col * 0.45 + vec3(0.03);
			ALBEDO = mull ? vec3(0.3, 0.31, 0.32) : sp;
			ROUGHNESS = mull ? 0.35 : 0.12;
			METALLIC = 0.7;
			NORMAL_MAP = flatn;
		}
		return;
	}

	float n = max(1.0, floor(len / bay));
	float b = len / n;
	float cell = floor(m.x / b);
	float lu = fract(m.x / b);
	float px = (lu - 0.5) * b;
	float r = hash(vec2(cell + seed * 91.0, fl + top));
	bool ground = m.y < floor_h * 1.02;
	bool shop = shopf && m.y < floor_h * 1.15;
	bool body = len > 1.6 && under_roof && !party;

	// ---- the wall itself, by style: piers, spandrels, courses, rustication
	if (style == 3 && body && !ground) {
		// art deco: the window columns read as recessed vertical strips, the piers between them stand proud
		if (abs(px) < b * win_w * 0.5 + 0.08) { wall *= 0.72; ALBEDO = wall; }
		else if (abs(px) > b * 0.5 - 0.18) { ALBEDO = mix(wall, trim, 0.35); }
	}
	if (style == 1 && body && (abs(px) > b * 0.5 - 0.28)) {
		// cast iron: a pilaster at every bay, a capital line at every floor
		ALBEDO = mix(wall, trim, 0.25) * (abs(px) > b * 0.5 - 0.06 ? 0.7 : 1.0);
		if (fv > 0.93) ALBEDO *= 0.75;
	}
	if (style == 4 && body && !ground) {
		// post-war ribbon: a continuous spandrel band, slightly lighter
		if (fv < 0.32 || fv > 0.92) ALBEDO = mix(wall, trim, 0.4);
	}
	if (style == 6 && body && fv > 0.94) ALBEDO = wall * 0.8;   // panel joints at each floor
	// a base course at the top of the ground floor (stone, deco, loft, slab)
	if (style >= 1 && style <= 4 && len > 1.6 && m.y > floor_h * 0.98 && m.y < floor_h * 0.98 + 0.42) {
		ALBEDO = trim * 0.95;
		NORMAL_MAP = flatn;
		ROUGHNESS = 0.8;
	}
	// rustication: deep horizontal joints every course of the ground floor
	if (rustic > 0.5 && ground && !shop && m.y < floor_h * 0.98) {
		float cy = fract(m.y / 0.55);
		float cx = fract(m.x / 1.4 + 0.5 * step(0.5, fract(m.y / 1.1)));
		ALBEDO = mix(wall, trim, 0.5) * (cy < 0.07 ? 0.45 : 1.0) * (cx < 0.015 ? 0.7 : 1.0);
		NORMAL_MAP = flatn;
	}
	// a frieze band under the roof line on masonry
	if ((style == 2 || style == 0) && len > 1.6 && m.y > top - 1.05 && m.y < top - 0.75) ALBEDO = trim * 0.92;

	if (!body) return;

	// ---- openings
	float hw, y0, y1;
	bool is_shop = shop;
	if (shop) {
		hw = b * 0.44; y0 = 0.42; y1 = floor_h * 0.74;
	} else if (style == 6) {
		// sheds: a high strip of wired glass, roll-up doors on the ground floor
		hw = b * win_w * 0.5; y0 = floor_h * 0.55; y1 = floor_h * 0.82;
		if (ground && fract(r * 5.1) < 0.45 && cell > 0.0 && cell < n - 1.0) {
			if (abs(px) < min(b * 0.42, 2.2) && m.y < 3.1) {
				ALBEDO = texture(tex_shutter, vec2(m.x / 3.0, -m.y / 3.0)).rgb * mix(vec3(0.6, 0.62, 0.62), vec3(0.55, 0.3, 0.2), step(0.7, seed));
				ROUGHNESS = 0.5; METALLIC = 0.4; NORMAL_MAP = flatn;
				return;
			}
		}
	} else {
		hw = b * win_w * 0.5; y0 = floor_h * (0.52 - win_h * 0.5); y1 = floor_h * (0.52 + win_h * 0.5);
	}
	vec2 q = vec2(px, py);
	bool in_open = abs(px) < hw && py > y0 && py < y1;

	// ---- surrounds: lintels, sills, keystones and stone architraves around the opening
	if (!in_open && !is_shop) {
		if (style == 0 && lintel > 0.5) {
			if (abs(px) < hw + 0.1 && py > y1 && py < y1 + 0.24) { ALBEDO = trim; NORMAL_MAP = flatn; ROUGHNESS = 0.8; }
			if (abs(px) < hw + 0.1 && py < y0 && py > y0 - 0.09) { ALBEDO = trim * 1.05; NORMAL_MAP = flatn; }
		} else if (style == 2) {
			float e = 0.16;
			if (abs(px) < hw + e && py > y0 - 0.1 && py < y1 + e) { ALBEDO = trim * (abs(px) < hw + 0.04 && py < y1 + 0.04 ? 0.8 : 1.0); NORMAL_MAP = flatn; }
			if (abs(px) < hw + 0.25 && py > y1 + e && py < y1 + e + 0.12 && fract(fl * 0.5) < 0.1) ALBEDO = trim * 1.08;   // a cornice head every other floor
			if (abs(px) < 0.12 && py > y1 && py < y1 + e) ALBEDO = trim * 1.12;   // keystone
		} else if (style == 1 || style == 6) {
			if (abs(px) < hw + 0.08 && py < y0 && py > y0 - 0.1) ALBEDO = trim * 0.9;
		}
		// shadow cast by the head onto the wall just below it and the sill's drip stain
		if (abs(px) < hw && py < y0 && py > y0 - 0.9) ALBEDO *= 1.0 - 0.16 * grime * smoothstep(y0 - 0.9, y0, py);
		return;
	}
	if (is_shop && !in_open) {
		// the sign band over the shopfront, the stall riser under it
		float sr = hash(vec2(seed * 31.0, cell * 0.0 + top));
		vec3 sign_c = vec3(0.08, 0.2, 0.14);
		if (sr > 0.25) sign_c = vec3(0.35, 0.07, 0.06);
		if (sr > 0.5) sign_c = vec3(0.06, 0.09, 0.2);
		if (sr > 0.75) sign_c = vec3(0.07, 0.07, 0.07);
		if (py > floor_h * 0.79 && py < floor_h * 1.02 && style != 2) {
			ALBEDO = sign_c; ROUGHNESS = 0.4; NORMAL_MAP = flatn;
			// lettering: short pale dashes in the middle of the band
			float lx = fract(m.x * 1.6); float ly = (py - floor_h * 0.79) / (floor_h * 0.23);
			if (abs(px) < b * 0.3 && ly > 0.35 && ly < 0.68 && lx < 0.55 && hash(vec2(floor(m.x * 1.6), seed)) > 0.2) {
				ALBEDO = vec3(0.85, 0.8, 0.6);
				EMISSION = night * vec3(1.0, 0.85, 0.6) * 1.5;
			}
		} else if (py < y0) {
			ALBEDO = mix(wall, trim, 0.4) * 0.7; NORMAL_MAP = flatn;
		} else if (abs(px) > hw) {
			ALBEDO = (style == 1 ? frame_col : mix(wall, trim, 0.4)); NORMAL_MAP = flatn;   // piers between shopfronts
		}
		return;
	}

	// ---- inside the opening: the reveal, then the glass at the back of it
	vec2 g = q + d.xy / d.z * reveal;
	bool on_glass = abs(g.x) < hw && g.y > y0 && g.y < y1;
	NORMAL_MAP = flatn;
	if (!on_glass) {
		// the jamb or the head: wall material turned in, in shade
		ALBEDO = (style == 2 || style == 3 ? trim : wall) * (g.y > y1 ? 0.35 : 0.6);
		ROUGHNESS = 0.85;
		return;
	}
	// frame and glazing bars
	float fw = is_shop ? 0.07 : 0.055;
	vec2 gl = vec2(g.x + hw, g.y - y0);
	vec2 gs = vec2(2.0 * hw, y1 - y0);
	bool frame = gl.x < fw || gl.x > gs.x - fw || gl.y < fw || gl.y > gs.y - fw;
	float px_n = is_shop ? 3.0 : panes_x;
	float py_n = is_shop ? 1.0 : panes_y;
	vec2 pc = gl / gs * vec2(px_n, py_n);
	vec2 pf = abs(fract(pc + 0.5) - 0.5) / vec2(px_n, py_n) * gs;
	bool bar = (px_n > 1.0 && pf.x < 0.022 && pc.x > 0.2 && pc.x < px_n - 0.2) || (py_n > 1.0 && pf.y < (style == 0 ? 0.035 : 0.022) && pc.y > 0.2 && pc.y < py_n - 0.2);
	vec3 fc = (style == 0 && seed > 0.45) ? vec3(0.78, 0.77, 0.73) : frame_col;
	if (frame || bar) {
		ALBEDO = fc;
		ROUGHNESS = 0.5;
		return;
	}
	// the glass: reflections from the sky on the surface, the room behind it emitted
	bool lit = r > (is_shop ? 0.2 : 0.45) && lit_floor;
	float depth = is_shop ? 7.0 : 4.5;
	vec3 inside = room(vec2(g.x, g.y), d, b, floor_h, depth, r, lit, style >= 2 && style != 6 && !is_shop ? r > 0.5 : is_shop);
	// blinds, shades and curtains (not in shops)
	if (!is_shop && style != 6) {
		float bl = step(0.35, fract(r * 3.7)) * (0.15 + 0.75 * fract(r * 13.3));
		vec3 blc = mix(vec3(0.78, 0.74, 0.64), vec3(0.62, 0.64, 0.66), step(0.5, fract(r * 23.0)));
		if (g.y > y1 - bl * (y1 - y0)) inside = blc * (0.55 + 0.1 * step(0.5, fract(g.y * 14.0))) * (lit ? 1.4 : 1.0);
		if (fract(r * 31.0) > 0.7 && abs(g.x) > hw * 0.55) inside = mix(vec3(0.5, 0.22, 0.18), vec3(0.6, 0.55, 0.42), step(0.5, fract(r * 41.0))) * 0.5;   // curtains
	}
	if (style == 6) inside = vec3(0.32, 0.36, 0.34) * (0.7 + 0.3 * vnoise(g * 6.0));   // wired, frosted glass
	ALBEDO = glass_col * 0.6;
	ROUGHNESS = 0.05;
	METALLIC = 0.6;
	SPECULAR = 0.7;
	AO = 1.0;
	float day = is_shop ? 0.45 : 0.22;
	vec3 lamp = mix(vec3(1.0), vec3(1.0, 0.8, 0.55), night);
	EMISSION = inside * (1.0 - fres * 0.8) * mix(day, lit ? (is_shop ? 2.4 : 1.7) : 0.04, night) * lamp;
}

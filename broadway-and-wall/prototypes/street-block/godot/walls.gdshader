// Building walls, drawn at run time from the game's footprints (world.gd).
//
// ONE material for every wall in the city, so a 120 m cell of buildings is one draw call
// for its walls. What a wall is made of comes from its vertices:
//   UV      = (metres along this wall segment, metres above the street)
//   UV2     = (length of this wall segment, height of the volume's roof)
//   COLOR   = the building's wall colour (linear); a = flags: bit 6 party wall (no windows),
//             bit 5 the wall looks onto the street, bit 4 a corner building
//   CUSTOM0 = (family id, ground floor kind, door position along the wall in m or -1, seed 0..1 plus 2 for Blender surrounds and 4 for offices)
//   CUSTOM1 = (trim colour rgb, wear 0..1 + 2 per upkeep band + 8 per window frame colour the player chose)
// and the family's numbers sit in the uniform tables fam_* (world.gd FAMS fills them), so a new
// family is a row in world.gd, not a new material.
//
// The windows are drawn here rather than modelled: one wall is two triangles. Each window is a
// recess with a frame and a room behind it (interior mapping: the view ray is traced through a
// box one bay wide and one floor high, so floors, ceilings and side walls move with the camera).
// Far away, where a bay covers a few pixels, the wall switches to its average look (glass share,
// lit rooms) so towers do not shimmer and distant walls cost little.
shader_type spatial;
#include "res://city_light.gdshaderinc"
render_mode cull_back;
global uniform float pixel_share;   // how much of a drawn pixel the picture resolves (city.gd _pixel_share)

uniform sampler2DArray tex_diff : source_color, filter_linear_mipmap_anisotropic, repeat_enable;
uniform sampler2DArray tex_nor : hint_normal, filter_linear_mipmap_anisotropic, repeat_enable;
uniform sampler2DArray tex_arm : hint_default_white, filter_linear_mipmap_anisotropic, repeat_enable;
uniform sampler2D tex_shutter : source_color, filter_linear_mipmap_anisotropic, repeat_enable;
uniform vec3 tex_avg[16];         // each layer's mean colour (recolouring divides by it)
uniform ivec2 revival_ids;
uniform ivec4 screen_ids;
uniform ivec2 district_range;
uniform float room_gain = 0.09;
uniform ivec4 ornate_base;
uniform ivec4 ornate_alt;
uniform int fam_fixed = -1;       // landmarks.gd lofts: one family for the whole surface, no per-vertex data

// Family tables, one row per family (world.gd FAMS):
uniform vec4 fam_a[100];   // bay, window width (share of bay), window height (share of floor), window centre (share of floor)
uniform vec4 fam_b[100];   // floor height, panes across, panes down, reveal depth
uniform vec4 fam_c[100];   // kind, window shape, lintel, shutters (share of buildings)
uniform vec4 fam_d[100];   // glass colour rgb (linear), mullion spacing (curtain walls)
uniform vec4 fam_e[100];   // frame colour rgb (linear), rusticated base (0/1)
uniform vec4 fam_f[100];   // texture layer, metres per texture tile, recolour (0..1), staggered windows (share of bay)
uniform vec4 fam_g[100];
uniform vec4 fam_glazing[100]; // three compatible finish indices and privacy flag
uniform vec4 glass_optics[12]; // specular, roughness, transmission, backing
uniform vec3 glass_filters[12];
uniform vec4 frost_optics;
uniform vec3 frost_tint;
uniform sampler2D ghost_atlas : hint_default_black, filter_linear_mipmap;   // ghost signs' painted words
const float GHOST_W[64] = float[](0.743, 0.597, 0.429, 0.696, 0.494, 0.525, 0.476, 0.401, 0.675, 0.707, 0.546, 0.804, 0.829, 0.575, 0.469, 0.775, 0.760, 0.883, 0.630, 0.946, 0.299, 0.601, 0.330, 0.675, 0.906, 0.737, 0.655, 0.381, 0.861, 0.741, 0.555, 0.397, 0.504, 0.413, 0.287, 0.502, 0.346, 0.360, 0.348, 0.274, 0.466, 0.501, 0.366, 0.556, 0.575, 0.369, 0.322, 0.508, 0.518, 0.592, 0.431, 0.656, 0.205, 0.428, 0.229, 0.457, 0.611, 0.512, 0.442, 0.261, 0.578, 0.512, 0.389, 0.269);
const float GHOST_ROWS = 64.0;   // 32 words a face: 0-11 the ghost signs' trades, 12-19 window lettering, 20-31 shop signs
global uniform float city_wet;   // atmosphere.gd: 0 dry .. 1 raining
#include "res://snow.gdshaderinc"   // light's city_snow (declares the global itself)   // accent colour rgb (linear: spandrels, panels, shutters), pier width (m)
global uniform vec4 photo_look;   // y: glass as it looks by day (photo_look.gd, glass_look.gdshaderinc)
global uniform float city_season; // the leaves' year: 0 in May .. 1 bare (atmosphere.gd LEAF_SEASON)
#include "res://wall_look.gdshaderinc"
// The photographic look's buildings are clean: a third of the stains that every wall has whatever its state. What the facade's
// own condition adds (wear) stays whole: it tells the player something.
#define STAINS (1.0 - 0.7 * step(0.5, photo_look.x))

// kinds
const int K_BRICK = 0;      // punched windows in brick: walk-ups, row houses, mid-century brick
const int K_CASTIRON = 1;   // the iron front: pilasters every bay, an entablature every floor
const int K_STONE = 2;      // limestone: architraves, rusticated base, quoins
const int K_DECO = 3;       // art deco: piers proud, recessed window strips, ornamented spandrels
const int K_RIBBON = 4;     // International Style: continuous glass bands between spandrel bands
const int K_CURTAIN = 5;    // the glass box: mullions, spandrels at each slab
const int K_SHED = 6;       // the industrial shed: clerestory glass, roll-up doors
const int K_GRID = 7;       // the expressed concrete frame
const int K_BRUTAL = 8;     // raw concrete, deep coffered openings
const int K_POMO = 9;       // postmodern granite: punched squares, contrasting bands
const int K_FINS = 10;      // glass with deep vertical fins
const int K_CLAP = 11;      // timber clapboard
const int K_STUCCO = 12;    // Spanish Revival stucco
const int K_TUDOR = 13;     // half-timber over a brick ground floor
const int K_DAYLIGHT = 14;  // the daylight factory: concrete frame filled with steel sash
const int K_MODERNE = 15;   // streamline moderne: speed lines, corner windows
const int K_PRECAST = 16;   // precast panels with punched windows
const int K_CONTEMP = 17;   // 2000s-10s panel/brick with staggered windows
const int K_TERRA = 18;     // glazed terra cotta: piers, ornate spandrels
const int K_ROMAN = 19;     // Romanesque: rock-faced, round arches in groups
const int K_DIAGRID = 20;   // glass behind a steel diagrid
const int K_MIDC = 21;      // mid-century: aluminium frames, coloured enamel spandrels
const int K_MILL = 22;      // brick mill / warehouse: piers proud, segmental arches, many panes
const int K_TIMBER = 23;    // contemporary timber slats
const int K_ORIEL = 25;     // aligned commercial bays, no walk-up attic or corner quoins
const int K_METAL = 24;     // metal panel with vertical seams

// window shapes
const int W_RECT = 0; const int W_ARCH = 1; const int W_SEG = 2; const int W_PAIR = 3;
const int W_POINT = 4; const int W_CHICAGO = 5; const int W_TRIPLE = 6;
// lintels
const int L_NONE = 0; const int L_FLAT = 1; const int L_PED = 2; const int L_KEY = 3; const int L_HOOD = 4;
// ground floors
const int G_NONE = 0; const int G_SHOP = 1; const int G_LOBBY = 2; const int G_DOOR = 3; const int G_LOADING = 4;
// The front door of a masonry or frame walk-up sits on a stoop; world.gd's _wall_kit uses the same rule.
#define STOOP_KIND(k) (k == K_BRICK || k == K_STONE || k == K_ROMAN || k == K_CLAP || k == K_STUCCO || k == K_TUDOR)
const float STOOP_H = 0.68;

// GLASS BY NAME: a design of the building library (mason/src/mats.rs COATS, BEHIND) says which coating of glass_optics its
// glass has and what stands behind it. Its corners carry both, with the colour of its thin metal.
const int BACK_HOME = 0; const int BACK_OFFICE = 1;
const int BACK_PANEL = 2;   // the opaque glass over a floor: its metal's colour is the colour behind it
const int BACK_SHOP = 3; const int BACK_LOBBY = 4;   // measured in metres: along the room, and up from its floor

varying vec3 w_n;
varying flat vec4 v_c0;
varying flat vec4 v_c1;
varying flat vec2 v_uv2;   // flat: an interpolated roof height differs in its last bits pixel to pixel, and the hashes amplify that into noise

// (glass, panel: how much of the pixel is a pane, and opaque glass before a floor. In the photographic look what those look like
// is worked out last, in one place, and `alb` and `emi` have everything but them)
struct Surf { vec3 alb; vec3 emi; float rough; float metal; float spec; vec3 nm; float ao; float glass; float panel; };

float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }

float wall_noise(vec2 p) {
	vec2 i = floor(p); vec2 f = fract(p);
	f = f * f * (3.0 - 2.0 * f);
	return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}

float lum(vec3 c) { return dot(c, vec3(0.299, 0.587, 0.114)); }

// A room behind the glass. o = point on the glass (x across the bay from its centre, y up from the
// floor), d = view ray in wall space (z into the building, > 0). Returns the colour seen.
vec3 room(vec2 o, vec3 d, float w, float h, float depth, float r, bool lit, bool office) {
	float tx = ((d.x > 0.0 ? w * 0.5 : -w * 0.5) - o.x) / d.x;
	float ty = ((d.y > 0.0 ? h - 0.35 : 0.0) - o.y) / d.y;
	float tz = depth / d.z;
	float t = max(0.0, min(min(tx, ty), tz));
	vec3 p = vec3(o, 0.0) + d * t;
	vec3 plaster = mix(vec3(0.62, 0.58, 0.5), vec3(0.5, 0.55, 0.58), step(0.6, r));
	plaster = mix(plaster, vec3(0.7, 0.68, 0.64), step(0.82, r));
	if (office) plaster = vec3(0.62, 0.63, 0.64);
	vec3 c;
	if (t == tz) {
		c = plaster;
		float fx = fract(r * 7.3);
		if (abs(p.x - (fx - 0.5) * w * 0.6) < w * 0.22 && p.y < 0.85 + 0.9 * step(0.7, fract(r * 3.1))) c = mix(vec3(0.22, 0.17, 0.14), vec3(0.3, 0.32, 0.36), fract(r * 5.7));
		if (abs(p.y - 1.7) < 0.35 && abs(p.x - (fract(r * 11.0) - 0.5) * w * 0.5) < 0.3 && fract(r * 13.0) > 0.5) c = vec3(0.5, 0.35, 0.25);
		if (office && abs(p.y - 0.75) < 0.04) c = vec3(0.3);   // desk line
	} else if (t == ty) {
		c = d.y > 0.0 ? vec3(0.75, 0.74, 0.72) : (office ? vec3(0.28, 0.29, 0.31) : mix(vec3(0.36, 0.24, 0.15), vec3(0.4, 0.38, 0.35), step(0.5, fract(r * 9.1))));
		if (d.y > 0.0 && office) c *= 0.85 + 0.25 * step(0.5, fract(p.z * 0.4)) * step(0.3, fract(p.x * 0.5));
		if (d.y > 0.0 && lit) c += vec3(0.6, 0.5, 0.35) * smoothstep(0.6, 0.0, length(p.xz - vec2(0.0, depth * 0.4)));   // the lamp
	} else {
		c = plaster * 0.82;
	}
	return c * exp(-t * (lit ? 0.07 : 0.16));
}

// Is q (x from the opening's centre, y from the floor) inside an opening of this shape?
bool in_shape(vec2 q, float hw, float y0, float y1, int shape) {
	if (q.y < y0 || abs(q.x) > hw) return false;
	if (shape == W_ARCH) {
		float yc = y1 - hw;
		return q.y < yc || length(vec2(q.x, q.y - yc)) < hw;
	}
	if (shape == W_SEG) return q.y < y1 - 0.22 * hw * (q.x / hw) * (q.x / hw);
	if (shape == W_POINT) {
		float yc = y1 - hw * 1.3;
		if (q.y < yc) return true;
		return length(vec2(abs(q.x) + hw * 0.5, q.y - yc)) < hw * 1.5 && q.y < y1;
	}
	return q.y < y1;
}

// Shared by the room ray and skyline approximation. About 40% of the
// opening is shaded on average, used when a floor is below pixel resolution.
float roller_fraction(float r) {
	float bh = fract(r * 13.3);
	return step(0.25, fract(r * 3.7)) * (bh < 0.3 ? 0.08 + bh : (bh < 0.8 ? 0.3 + 0.5 * bh : 0.95));
}

// Adjacent rollers share a suite setting. A manual override belongs to a
// particular track, independent of the camera and the room light circuit.
float track_drop(float suite, float track) {
	float group = fract(13.73*suite);
	float local = hash(vec2(track,37.0*suite));
	// Some occupants adjust a single roller. Keep the other tracks
	// on the same control and leave raised shades entirely in the pocket.
	float setting = local<0.26 ? fract(17.1*local) : group;
	if (setting<0.43) return 0.0;
	float drop = setting<0.82 ? mix(0.19,0.68,(setting-0.43)/0.39) : 0.92;
	return clamp(drop+0.13*(local-0.5),0.11,0.97);
}

// A second line of glazing 3-5 m behind the street. Ray/plane
// intersection keeps door frames behind desks as the eye moves.
vec3 partition(vec3 base, vec2 g, vec2 ray, float w, float h, float id, bool lit) {
	vec2 q = g+ray*(3.15+1.73*fract(id*9.57));
	if (abs(q.x)>0.5*w || q.y<0.0 || q.y>h-0.35) return base;
	float module = fract(q.x/1.42+id);
	float cap = h-0.69;
	float door = abs(q.x-(id-0.5)*0.56*w);
	vec3 panel = base*vec3(0.36,0.46,0.52);
	if (door>0.49 && abs(q.y-1.35)<0.24) panel += vec3(0.087,0.098,0.10);
	if (min(module,1.0-module)<0.021 || abs(q.y-cap)<0.042 || abs(door-0.49)<0.028)
		panel = vec3(0.027);
	if (lit && q.y>cap && abs(module-0.5)<0.35) panel += vec3(0.39,0.34,0.26);
	return panel;
}

Surf glass_pane(float lamp_share, vec2 g, vec2 lo, vec2 hi, vec3 d, float bw, float fh, float r, bool lit, bool office, vec4 fd, vec3 frame, float px, float py, float fw, bool blinds, float fres, float wear, float aa, bool workplace, float room_detail, float sky_access, float track, bool walkout) {
	Surf s;
	s.nm = vec3(0.5, 0.5, 1.0); s.ao = 1.0; s.glass = 0.0; s.panel = 0.0;
	vec2 gl = g - lo;
	vec2 gs = hi - lo;
	// frame and glazing bars as coverage (pix = metres a pixel spans): thin bars fade instead of aliasing
	float pix = max(0.004, (1.0 - aa) * 0.05 + 0.004);
	float edge = min(min(gl.x, gs.x - gl.x), min(gl.y, gs.y - gl.y));
	float cov = 1.0 - smoothstep(fw - pix, fw + pix, edge);
	vec2 pc = gl / gs * vec2(px, py);
	vec2 pf = abs(fract(pc + 0.5) - 0.5) / vec2(px, py) * gs;
	float barw = workplace || walkout ? 0.039 : 0.022;
	if (walkout) {
		// A sliding panel has a lock stile and pull behind the jamb.
		// The second channel overlaps the first at the meeting rail.
		float pos = gl.x-gs.x/px;
		float rail = 1.0-smoothstep(0.047-pix,0.047+pix,abs(pos));
		float handle = max(abs(pos+0.097)-0.023,abs(gl.y-0.97)-0.17);
		cov = max(cov,max(rail,1.0-smoothstep(-pix,pix,handle)));
	}
	if (px > 1.0 && pc.x > 0.2 && pc.x < px - 0.2) cov = max(cov, (1.0 - smoothstep(barw - pix, barw + pix, pf.x)) * mix(0.5, 1.0, aa));
	if (py > 1.0 && pc.y > 0.2 && pc.y < py - 0.2) cov = max(cov, (1.0 - smoothstep(barw * 1.3 - pix, barw * 1.3 + pix, pf.y)) * mix(0.5, 1.0, aa));
	if (cov > 0.98) {
		s.alb = frame; s.rough = 0.5; s.metal = 0.2; s.spec = 0.5; s.emi = vec3(0.0);
		return s;
	}
	// a window air conditioner in the lower sash of an old apartment
	// (in the photographic look a true one, 0.66 m wide and 0.40 m high, a grey grille in a pale case, and only in a window one can
	// lift: over three quarters of a wide pane it was a white board)
	vec2 unit = photo_look.x > 0.5 ? vec2(gs.x < 1.45 ? min(0.33, gs.x * 0.36) : -1.0, min(0.40, gs.y * 0.3)) : vec2(gs.x * 0.36, gs.y * 0.3);
	if (blinds && !walkout && !office && fract(r * 53.0) < 0.06 + 0.16 * wear && gl.y < unit.y && abs(g.x - (lo.x + hi.x) * 0.5) < unit.x) {
		s.alb = vec3(0.62, 0.62, 0.6) * (gl.y < gs.y * 0.27 ? 1.0 : 0.6) * (0.85 + 0.15 * step(0.5, fract(g.x * 18.0)));
		s.rough = 0.5; s.metal = 0.3; s.spec = 0.4; s.emi = vec3(0.0);
		if (photo_look.x > 0.5) {
			float rim = min(unit.x - abs(g.x - (lo.x + hi.x) * 0.5), min(gl.y, unit.y - gl.y));
			s.alb = mix(vec3(0.42, 0.42, 0.40), vec3(0.20) * (1.0 + 0.5 * cos(gl.y * 157.0) * (1.0 - smoothstep(0.01, 0.025, pix))), smoothstep(0.03 - pix, 0.03 + pix, rim));
			s.metal = 0.0;
		}
		return s;
	}
	if (photo_look.y > 0.5) {
		s.alb = frame * cov; s.rough = mix(0.07, 0.5, cov); s.metal = 0.2 * cov; s.spec = 0.5; s.emi = vec3(0.0);
		s.glass = 1.0 - cov;
		// a lower sash pushed up for air: no glass there
		float op = gs.y * (0.25 + 0.2 * fract(r * 71.0));
		if (!walkout && !office && blinds && fract(r * 67.0) < 0.045 && gs.y > 0.9 && gl.y < op) s.spec = 0.0;
		return s;
	}
	vec3 inside = room(vec2(g.x, g.y), d, bw, fh, office ? 8.0 : 4.5, r, lit, office);
	// Office fit-out behind the glazing. Clip the workstation at the
	// room boundary so it cannot bleed through a return wall.
	if (workplace) {
		// Fit the suite once in wall coordinates. Some bays have a
		// conference table or storage instead of a row of identical
		// monitors. Keep distant windows on the existing filtered mean.
		float bay = floor(track/max(1.0,px));
		float fit = hash(vec2(bay+1.0,r*31.7));
		float layout_id = fract(r*31.7);
		inside *= lit ? vec3(0.72,0.68,0.62) : vec3(0.40,0.45,0.51);
		if (layout_id<0.52) inside = partition(inside,g,d.xy/d.z,bw,fh,r,lit);
		float spacing = mix(1.42,1.93,fract(r*11.9));
		vec2 ray = d.xy/d.z;
		float front = 0.94+1.10*fit;
		vec2 q = g+ray*front;
		// Give desks depth from above. Intersect the 740 mm work
		// surface between its front lip and the chair, behind the screen.
		if (layout_id>=0.44) {
			vec2 seat = g+ray*(front+1.02);
			float offset = abs(fract(seat.x/spacing+0.5+fit)-0.5)*spacing;
			if (abs(seat.x)<bw*0.5 && seat.y>0.37 && seat.y<1.09 && offset<0.24)
				inside = vec3(0.054,0.061,0.062);
			if (ray.y < -0.001) {
				float depth = (0.74-g.y)/ray.y;
				float top_x = g.x+ray.x*depth;
				if (depth>front && depth<front+0.74 && abs(top_x)<0.46*bw)
					inside = mix(vec3(0.27,0.21,0.15),vec3(0.32,0.33,0.32),r);
			}
		}
		if (abs(q.x)<bw*0.5 && q.y>0.0 && q.y<fh-0.35) {
			float x = abs(fract(q.x/spacing+0.5+fit)-0.5)*spacing;
			if (layout_id<0.27) {
				// Meeting table and chair backs against a glazed partition.
				if (abs(q.y-0.76)<0.04 && abs(q.x)<0.42*bw) inside=vec3(0.52,0.42,0.32);
				if (x<0.24 && abs(q.y-0.83)<0.27) inside=vec3(0.065,0.08,0.09);
			} else if (layout_id<0.44) {
				if (q.y<1.05 && abs(q.x)<bw*0.36)
					inside = vec3(0.26,0.24,0.22)*(x<0.026 ? 0.48 : 1.0);
			} else {
				if (abs(q.x)<0.46*bw && abs(q.y-0.718)<0.022) inside=vec3(0.21,0.18,0.15);
				if (x>0.44*spacing && q.y<0.71) inside=vec3(0.074);
				vec2 screen = g+ray*(front+0.23);
				float station = screen.x/spacing+0.5+fit;
				float device = fract(floor(station)*0.71+fit*3.2);
				float dx = abs(fract(station)-0.5)*spacing;
				if (abs(screen.x)<0.45*bw && device<0.68) {
					float mid = 1.025+0.18*device;
					float rim = max(dx-0.27-0.035*device,abs(screen.y-mid)-0.167);
					if (rim<0.0) inside = vec3(rim < -0.018 ? 0.054 : 0.022);
					if (dx<0.032 && screen.y>0.74 && screen.y<mid) inside=vec3(0.036);
				}
				if (x>0.425*spacing && q.y<1.14 && q.y>0.74) inside=mix(vec3(0.14,0.18,0.21),vec3(0.32,0.26,0.21),r);
			}
			if (abs(q.y-fh+0.52)<0.055 && x<0.6 && lit) inside=vec3(1.22,1.19,1.1);
		}
	}
	// a room with nobody home and the lights off reads nearly black by day; a lamp left on glows faintly
	float dark = step(0.62, fract(r * 17.9));
	if (!lit) inside *= mix(1.0, 0.35, dark);
	float near = 0.0;   // 1 where a blind or curtain hangs right behind the glass, in daylight
	if (blinds) {
		// Office openings receive a shared suite seed. Homes retain individual blinds.
		float bl = workplace ? track_drop(r,track) : roller_fraction(r);
		vec3 blc = mix(vec3(0.80, 0.76, 0.66), vec3(0.64, 0.66, 0.68), step(0.5, fract(r * 23.0)));
		// The roller is mounted behind the sash. A raised blind
		// stays in the pocket even when seen from below.
		float blind_y = g.y + clamp(0.085*d.y/d.z,-0.25,0.25);
		float hem_y = hi.y - bl * gs.y;
		float feather = workplace ? pix+0.015 : 0.0;
		if (bl > 0.0 && blind_y > hem_y-feather) {
			float slat = office ? mix(0.955, 0.85 + 0.15 * step(0.3, fract(blind_y / 0.05)), aa) : 1.0;
			// Fabric sees sky through the glass. A lit room has little
			// influence on its exterior face in daylight.
			if (workplace) {
				// The roller sits behind both the head pocket and the
				// glazing gasket. Keep the same fabric across the floor.
				float rail_light = smoothstep(0.02,0.22,min(pf.x,hi.y-blind_y));
				blc = vec3(0.69,0.68,0.65)*mix(0.48,1.0,rail_light);
			}
			vec3 blind_face = blc * 0.75 * slat * (lit ? 1.0+0.3*lamp_share : 1.0);
			if (abs(blind_y - hem_y) < 0.025) blind_face *= 0.6;
			// Diffusing cloth still passes some of the deeper silhouette.
			// Filter the hem and leave clearance next to each jamb.
			near = workplace ? smoothstep(-feather,feather,blind_y-hem_y)*smoothstep(0.01,0.07,pf.x) : 1.0;
			inside = mix(inside,blind_face,near*(workplace ? 0.87 : 1.0));
		}
		// curtains drawn to the sides, or a sheer net across the lower sash of an apartment
		float cx = abs(g.x - (lo.x + hi.x) * 0.5) / (gs.x * 0.5);
		float ck = fract(r * 31.0);
		if (!office && ck > 0.55 && cx > 0.55 + 0.15 * fract(r * 7.7)) {
			vec3 cc = mix(vec3(0.55, 0.24, 0.2), vec3(0.66, 0.6, 0.46), step(0.5, fract(r * 41.0)));
			cc = mix(cc, vec3(0.32, 0.36, 0.42), step(0.8, fract(r * 61.0)));
			inside = cc * (0.8 + 0.2 * sin(g.x * 40.0)) * (lit ? 0.9 : 0.6);   // folds
			near = 1.0;
		} else if (!office && ck < 0.22 && gl.y < gs.y * 0.55) {
			inside = mix(inside, vec3(0.82, 0.8, 0.76), 0.65);   // a net curtain
			near = 1.0;
		}
	}
	// a lower sash pushed up for air: no glass there, the room seen straight, the meeting rails doubled
	if (!walkout && !office && blinds && fract(r * 67.0) < 0.045 && gs.y > 0.9) {
		float op = gs.y * (0.25 + 0.2 * fract(r * 71.0));
		if (gl.y < op) {
			if (gl.y > op - 0.05) { s.alb = frame; s.rough = 0.5; s.metal = 0.2; s.emi = vec3(0.0); return s; }
			s.alb = vec3(0.0); s.rough = 1.0; s.metal = 0.0; s.spec = 0.0;
			s.emi = inside * mix(0.065, 0.35, lamp_share);
			return s;
		}
		if (abs(gl.y - gs.y * 0.5 - op * 0.5) < 0.03) { s.alb = frame; s.rough = 0.5; s.metal = 0.2; s.emi = vec3(0.0); return s; }
	}
	// plain glass: dark, 4% reflective head-on, a mirror only at grazing angles (Fresnel does that)
	// the recess: the head and the jambs keep the sky off the glass near them
	float rec = smoothstep(0.0, 0.45, hi.y - g.y) * (0.75 + 0.25 * smoothstep(0.0, 0.2, min(g.x - lo.x, hi.x - g.x)));
	inside *= 0.5 + 0.5 * rec;
	s.alb = fd.rgb * 0.25 * (0.6 + 0.4 * rec);
	s.rough = 0.05 + 0.05 * wear;
	s.metal = 0.0;
	s.spec = 0.5;
	s.emi = inside * (1.0 - fres * 0.8) * mix(0.1, 0.28, near) * (1.0 - cov);
	if (!lit && dark < 0.5 && fract(r * 71.0) > 0.86 && near < 0.5) s.emi += vec3(0.05, 0.035, 0.015) * smoothstep(0.6, 0.0, length(vec2(g.x - (lo.x + hi.x) * 0.5, (g.y - lo.y) - gs.y * 0.3)));   // a lamp left on
	// Daylight reaches the roller even with the room circuit off.
	// Keep the colour and parallax of resolved rooms in daylight.
	// Unresolved bays use the same mean response as the distant facade.
	vec3 daylight = vec3(mix(0.11 + 0.08*r, 0.56, near));
	if (workplace) daylight = vec3(mix(lit ? 0.132 : 0.046,0.38,near));
	vec3 backing = min(inside, vec3(0.78)) * mix(0.62, 1.0, near);
	// Slats disappear before the room box and blind hem do. Use the
	// same skylight and room mean as the filtered opening at distance.
	vec3 sky = vec3(0.085,0.098,0.112) + vec3(0.245,0.26,0.28)*sky_access;
	vec3 bounce = sky * mix(daylight, backing, 0.72 * room_detail);
	if (workplace) {
		bounce += (backing-vec3(0.045))*0.16*room_detail*(1.0-near);
		if (lit) bounce += vec3(0.074,0.061,0.043)*min(3.0*backing,vec3(1.0))*(1.0-near);
	}
	s.emi = mix(max(bounce,vec3(0.0)) * (1.0 - fres) * (1.0 - cov) * (0.5 + 0.5*rec), s.emi, lamp_share);
	// A close shade catches diffuse light. Tint the reflected pane
	// independently, leaving metal bars, night lighting and factory glass alone.
	float day = (1.0-lamp_share)*(1.0-fres);
	float open_sky = smoothstep(0.08,0.96,gl.y/gs.y);
	if (blinds) {
		vec3 cloth = clamp(inside,vec3(0.0),vec3(0.85));
		s.alb += day*rec*((workplace ? 0.047 : 0.09)*near*cloth + vec3(0.009,0.018,0.028)*open_sky);
		s.alb *= 1.0-0.23*day*(1.0-near)*(1.0-open_sky);
	}
	s.alb *= mix(1.0, office ? 0.90 : 0.76, near);
	s.spec = mix((office ? 0.73 : 0.55) * (0.55 + 0.45 * rec), 0.5, cov);
	s.alb = mix(s.alb, frame, cov);
	s.rough = mix(s.rough, 0.5, cov);
	return s;
}

// Porcelain enamel or painted steel after decades outside: the colour chalks toward grey, and
// fades unevenly from panel to panel, with a rust-brown streak here and there from the fixings.
vec3 enamel(vec3 a, vec2 m, float seed) {
	float pn = hash(floor(m / vec2(1.5, 1.2)) + seed);
	vec3 g = mix(a, vec3(lum(a)), 0.4 + 0.15 * pn);
	g = mix(g, vec3(0.5, 0.5, 0.48), 0.12 + 0.12 * pn);   // chalking
	g *= 0.92 + 0.12 * wall_noise(m * vec2(4.0, 1.0) + seed);
	// most buildings keep their panels clean; the odd neglected one shows rust from its fixings
	float neglect = step(0.75, fract(seed * 13.7));
	return mix(g, vec3(0.22, 0.13, 0.08), 0.08 * neglect * smoothstep(0.75, 0.95, wall_noise(vec2(m.x * 6.0, m.y * 0.4) + seed * 3.0)));
}

// Graffiti on a closed roll-down gate: bubble-letter tags drawn from the iso-lines of a noise
// field, filled in one spray colour with a black outline and a white highlight -- shapes, no words.
// Returns rgb in .rgb and coverage in .a.
float sd_seg(vec2 p, vec2 a, vec2 b) { vec2 pa = p - a, ba = b - a; return length(pa - ba * clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0)); }

vec4 graffiti(vec2 p, float seed) {
	// pieces 1.5-3 m long along a band at about 1.2 m, gaps between them
	float slot = floor(p.x / 3.2 + seed * 3.7);
	float sh = hash(vec2(slot, seed));
	float sx = fract(p.x / 3.2 + seed * 3.7) * 3.2;
	float len = 1.4 + 1.6 * sh;
	float yc = 0.95 + 0.6 * fract(sh * 7.3);
	float hh = 0.42;   // half the letters' height
	if (sh < 0.25 || sx > len || abs(p.y - yc) > hh * 1.4) {
		// thin hand-style scribbles elsewhere on the gate
		float sc = abs(wall_noise(p * vec2(5.0, 3.2) + seed * 11.0) - 0.5);
		if (sc < 0.012 && p.y > 0.5 && p.y < 2.0 && hash(vec2(floor(p.x / 1.5), seed + 3.0)) < 0.5) return vec4(vec3(0.05), 0.9);
		return vec4(0.0);
	}
	// bubble letters: each 0.42 m cell a stem, a bowl or a bar from its hash, fat-stroked and
	// leaning, merged with its neighbours so they touch; no letter is meant to be read
	vec2 q = vec2(sx - (p.y - yc) * 0.3, p.y - yc);
	float cwid = 0.42;
	float dmin = 9.0;
	for (int k = -1; k <= 1; k++) {
		float ci = floor(q.x / cwid) + float(k);
		if (ci < 0.0 || (ci + 1.0) * cwid > len) continue;
		vec2 l = vec2(q.x - (ci + 0.5) * cwid, q.y);
		float h1 = hash(vec2(ci, slot + seed)), h2 = hash(vec2(ci * 1.7, slot - seed));
		float d = sd_seg(l, vec2(-0.08, -hh * 0.75), vec2(-0.08, hh * 0.75));                        // a stem
		if (h1 > 0.35) d = min(d, abs(length(l - vec2(0.02, hh * (h2 > 0.5 ? 0.3 : -0.3))) - hh * 0.38));   // a bowl
		if (h1 < 0.6) d = min(d, sd_seg(l, vec2(-0.1, hh * (h2 - 0.5)), vec2(0.12, hh * (h2 - 0.5) + 0.06)));   // a bar
		if (h2 > 0.7) d = min(d, sd_seg(l, vec2(-0.08, hh * 0.75), vec2(0.14, -hh * 0.75)));       // a diagonal
		dmin = min(dmin, d - 0.075);   // the fat stroke
	}
	vec3 fill = sh < 0.45 ? vec3(0.85, 0.2, 0.55) : (sh < 0.62 ? vec3(0.78, 0.79, 0.8) : (sh < 0.8 ? vec3(0.95, 0.75, 0.1) : vec3(0.15, 0.55, 0.85)));
	if (dmin < 0.0) return vec4(fill * (dmin > -0.025 ? 1.25 : 1.0), 0.95);   // the fill, a highlight inside the edge
	if (dmin < 0.035) return vec4(0.03, 0.03, 0.03, 1.0);                        // the outline
	if (dmin < 0.09) return vec4(fill * 0.4, 0.35);                              // the overspray
	return vec4(0.0);
}

// Everything a fragment of wall needs to know, worked out once in fragment().
struct Ctx {
	bool revival;
	bool unobstructed;
	bool walkout;
	bool clear_lite;
	bool smoked_lite;
	bool fitted;
	bool office_use;
	int back;        // what stands behind glass by name (BACK_*); 0 on every wall of the game's own
	float lamp_share;
	float sky_access;
	float room_detail;
	float shade_detail;
	int ornament;
	vec2 m; float len; float top; float fh; float b; float n; float cell; float px; float py; float fl; float fv;
	float hw; float y0; float y1; float r; float seed; float wear; vec3 d; float fres; float jit;
	int kind; int shape; int lint; int gk; float door_at; bool shutters; bool body; bool street; bool lit_floor; float occ; bool corner0; bool corner1; bool quoins;
	vec3 sun; vec2 pixel;      // toward the sun in the wall's axes (along, up, out), and the metres a pixel covers along it and up it
	vec3 wall; vec3 tr; vec3 frame; vec3 accent; vec4 FB; vec4 FD; float rustic; float pier; float aa; float vac; bool party;
};

Surf flat_surf(vec3 alb, float rough) {
	Surf s; s.alb = alb; s.emi = vec3(0.0); s.rough = rough; s.metal = 0.0; s.spec = 0.5; s.nm = vec3(0.5, 0.5, 1.0); s.ao = 1.0;
	s.glass = 0.0; s.panel = 0.0;
	return s;
}

// A shop's interior seen through the window: a box (side walls, floor, ceiling, back wall) traced
// along the view ray, and a layer of furniture 2.2 m in (tables, a shelf island, a counter) traced
// first, so what is near the glass moves against what is at the back. Five fit-outs by the unit's
// own number: grocery, cafe, boutique, restaurant, bank. Warm light (about 2800 K) that falls off
// toward the back; dark floors and walls so it glows through the glass rather than glaring.
vec3 item_tex(vec2 p, float r) {
	// many small packages on a shelf: each its own muted colour and height, a shadow between
	vec2 cell = vec2(floor(p.x * 11.0), floor(p.y / 0.32));
	float h = hash(cell + r * 17.0);
	vec3 col = mix(vec3(0.55, 0.5, 0.42), vec3(hash(cell + 3.1), hash(cell + 7.7), hash(cell + 1.9)), 0.55);
	float top = 0.12 + 0.17 * h;
	float fy = fract(p.y / 0.32) * 0.32;
	float fx = fract(p.x * 11.0);
	if (fy < 0.025) return vec3(0.62, 0.6, 0.56);                // the shelf's edge
	if (fy > top + 0.03 || fx < 0.08) return vec3(0.1, 0.09, 0.08);   // the dark gap behind
	return col * (0.75 + 0.25 * fy / top);
}

// a seven-segment digit in q (x -1..1, y -1..1): stencils, house numbers
bool seg7(vec2 q, int dd) {
	int segs = dd == 0 ? 63 : (dd == 1 ? 6 : (dd == 2 ? 91 : (dd == 3 ? 79 : (dd == 4 ? 102 : (dd == 5 ? 109 : (dd == 6 ? 125 : (dd == 7 ? 7 : (dd == 8 ? 127 : 111))))))));
	float tw = 0.2;
	q = vec2(q.x / 0.6, q.y / 0.9);
	bool hz = abs(q.x) < 0.75;
	bool vl = abs(q.x + 0.75) < tw * 1.3, vr = abs(q.x - 0.75) < tw * 1.3;
	return ((segs & 1) != 0 && hz && abs(q.y - 1.0) < tw) || ((segs & 64) != 0 && hz && abs(q.y) < tw) || ((segs & 8) != 0 && hz && abs(q.y + 1.0) < tw)
		|| ((segs & 2) != 0 && vr && q.y > 0.0 && q.y < 1.0) || ((segs & 4) != 0 && vr && q.y < 0.0 && q.y > -1.0)
		|| ((segs & 32) != 0 && vl && q.y > 0.0 && q.y < 1.0) || ((segs & 16) != 0 && vl && q.y < 0.0 && q.y > -1.0);
}

// a restaurant's walls: a dark timber dado, warm plaster over it (cream, ochre, oxblood or bare
// brick, by the room), gilt-framed pictures, a glowing sconce between them; one room in three has
// a back bar instead: lit shelves of bottles before a mirror
vec3 rest_wall(vec2 p, float r, bool back) {
	float wk = fract(r * 17.3);
	vec3 pl = wk < 0.3 ? vec3(0.78, 0.62, 0.42) : (wk < 0.55 ? vec3(0.7, 0.45, 0.22) : (wk < 0.8 ? vec3(0.5, 0.16, 0.12) : vec3(0.52, 0.26, 0.17)));
	if (wk >= 0.8) {   // bare brick
		vec2 bc = vec2(p.x / 0.215 + 0.5 * mod(floor(p.y / 0.067), 2.0), p.y / 0.067);
		pl *= min(fract(bc.x), fract(bc.y)) < 0.08 ? 0.6 : 0.85 + 0.3 * hash(floor(bc));
	}
	if (p.y < 1.0) return p.y > 0.94 ? vec3(0.3, 0.17, 0.09) : vec3(0.2, 0.11, 0.06) * (fract(p.x / 0.6) < 0.05 ? 0.6 : 1.0);   // the dado
	if (back && fract(r * 29.0) < 0.33) {
		// the back bar: three lit shelves of bottles, a mirror between them, above the dado
		if (p.y < 1.1) return vec3(0.25, 0.14, 0.07);
		float sy = fract((p.y - 1.1) / 0.4);
		if (p.y < 2.3) {
			if (sy < 0.06) return vec3(0.9, 0.75, 0.5) * 1.4;   // the shelf, lit along its edge
			float bx = fract(p.x / 0.09);
			float bh = hash(floor(vec2(p.x / 0.09, (p.y - 1.1) / 0.4)) + r);
			if (sy < 0.55 + 0.3 * bh && bx > 0.2 && bx < 0.8 && bh > 0.15)
				return mix(vec3(0.5, 0.3, 0.08), vec3(0.15, 0.4, 0.2), step(0.6, bh)) * (1.2 + 0.6 * (1.0 - abs(bx - 0.5) * 2.0));   // the bottles, backlit
			return vec3(0.35, 0.3, 0.25);   // the mirror behind them
		}
	}
	float fx = fract(p.x / 1.8) * 1.8 - 0.9;
	if (abs(fx) < 0.36 && p.y > 1.35 && p.y < 2.05) {   // a picture in a gilt frame
		if (abs(fx) > 0.31 || p.y < 1.4 || p.y > 2.0) return vec3(0.8, 0.6, 0.25);
		float ph = hash(vec2(floor(p.x / 1.8), r));
		return mix(vec3(0.15, 0.12, 0.08), vec3(0.35, 0.3, 0.2) + 0.2 * vec3(ph, fract(ph * 7.0), 0.3), 0.5 + 0.5 * wall_noise(p * 9.0));
	}
	float sx = abs(fract(p.x / 1.8 + 0.5) * 1.8 - 0.9);
	float glow = exp(-dot(vec2(sx, p.y - 1.95), vec2(sx, p.y - 1.95)) / 0.08);   // the sconce's pool of light
	if (sx < 0.06 && abs(p.y - 1.95) < 0.07) return vec3(3.0, 2.2, 1.2);   // its lamp
	return pl * (0.85 + 0.9 * glow);
}

vec3 shop_inside(vec2 g, vec3 d, float w, int kind, float r, bool lit) {
	float depth = 7.5;
	float H = 3.3;
	vec3 o = vec3(g, 0.0);
	float tx = ((d.x > 0.0 ? w * 0.5 : -w * 0.5) - o.x) / d.x;
	float ty = ((d.y > 0.0 ? H : 0.0) - o.y) / d.y;
	float tz = depth / d.z;
	float t = max(0.0, min(min(tx, ty), tz));
	vec3 p = o + d * t;
	vec3 wallc = kind == 0 ? vec3(0.5, 0.5, 0.48) : (kind == 1 ? vec3(0.3, 0.2, 0.14) : (kind == 2 ? vec3(0.62, 0.6, 0.57) : (kind == 3 ? vec3(0.28, 0.14, 0.1) : vec3(0.58, 0.57, 0.55))));
	vec3 floorc = kind == 2 ? vec3(0.45, 0.33, 0.22) : (kind == 4 ? vec3(0.42, 0.41, 0.4) : vec3(0.22, 0.18, 0.15));
	vec3 c;
	if (t == tz) {
		c = wallc;
		if (kind == 0 && p.y > 0.2 && p.y < 2.2) c = item_tex(p.xy, r);
		if (kind == 1 && p.y < 1.1) c = p.y > 1.02 ? vec3(0.12) : vec3(0.36, 0.22, 0.14);   // the counter
		if (kind == 1 && p.y > 1.1 && p.y < 1.5 && abs(p.x - 0.4) < 0.35) c = vec3(0.7, 0.7, 0.68);   // the espresso machine
		if (kind == 1 && p.y > 1.6 && p.y < 2.4) c = vec3(0.12, 0.1, 0.08) + 0.5 * step(0.8, hash(floor(p.xy * vec2(6.0, 8.0))));   // the menu board
		if (kind == 2 && p.y > 0.55 && p.y < 1.65) {
			float gx = fract(p.x * 4.0);
			vec3 cloth = mix(vec3(0.45, 0.42, 0.4), vec3(hash(vec2(floor(p.x * 4.0), r)), hash(vec2(r, floor(p.x * 4.0))), 0.4), 0.5);
			if (gx > 0.12 && p.y > 0.55 + 0.4 * hash(vec2(floor(p.x * 4.0), 2.0))) c = cloth * (0.8 + 0.2 * gx);
			if (abs(p.y - 1.62) < 0.02) c = vec3(0.7);   // the rail
		}
		if (kind == 3) c = rest_wall(p.xy, r, true);
		if (kind == 4 && p.y < 1.15) c = p.y > 1.08 ? vec3(0.15, 0.13, 0.12) : vec3(0.48, 0.44, 0.38);   // the bank counter
	} else if (t == ty) {
		c = d.y > 0.0 ? (kind == 3 ? vec3(0.62, 0.5, 0.36) : vec3(0.6, 0.58, 0.55)) : floorc;   // a restaurant's pressed-tin ceiling, painted cream
		if (d.y > 0.0) {
			if (kind == 0 || kind == 4) {
				// fluorescent strips, front to back, cool white
				float st = abs(fract(p.x / 1.4 + 0.5) - 0.5) * 1.4;
				c = mix(c, vec3(2.2, 2.3, 2.3), (1.0 - smoothstep(0.05, 0.08, st)) * step(0.4, fract(p.z / 2.4)));
			} else {
				float lamp = 1.0 - smoothstep(0.0, 0.35, length(fract(p.xz / vec2(1.8, 1.8)) - 0.5) * 1.8);
				c += vec3(1.4, 1.1, 0.75) * lamp * 0.6;   // recessed downlights
			}
		}
	} else {
		c = kind == 3 ? rest_wall(vec2(p.z, p.y), r, false) * 0.85 : wallc * 0.85;
		if (kind == 0 && p.y > 0.2 && p.y < 2.2) c = item_tex(vec2(p.z, p.y), r) * 0.85;
	}
	// light falls from the ceiling: walls brighter at the top, darker into the floor's corners
	if (t != ty) c *= 0.7 + 0.4 * clamp(p.y / H, 0.0, 1.0);
	if (t == tz) c *= 0.8 + 0.2 * smoothstep(0.0, 0.6, min(abs(p.x - w * 0.5), abs(p.x + w * 0.5)));
	// the furniture layer, 2.2 m in from the glass; a cafe or restaurant has two rows of tables,
	// 1.2 and 3.2 m in, so a window seen at a slant shows the near row before the side wall
	bool tables = kind == 1 || kind == 3;
	for (int row = 0; row < 2; row++) {
		if (row == 1 && !tables) break;
		float tm = (tables ? (row == 0 ? 1.2 : 3.2) : 2.2) / d.z;
		if (tm >= t) break;
		vec3 q = o + d * tm;
		q.x += float(row) * 0.75;   // the rows staggered
		bool hit = false;
		vec3 fc = vec3(0.0);
		if (kind == 0 && q.y < 1.55 && abs(q.x) < w * 0.28) { hit = true; fc = q.y > 0.15 ? item_tex(q.xy + vec2(3.3, 0.0), r) : vec3(0.3); }
		if ((kind == 1 || kind == 3) && w > 2.5) {
			float tx2 = (fract(q.x / 1.5 + 0.5) - 0.5) * 1.5;
			if (q.y < 0.78 && q.y > 0.72 && abs(tx2) < 0.4) { hit = true; fc = kind == 3 ? vec3(0.85, 0.84, 0.8) : vec3(0.3, 0.2, 0.12); }   // table top
			if (q.y < 0.72 && abs(tx2) < 0.04) { hit = true; fc = vec3(0.1); }   // its leg
			if (kind == 3 && q.y < 0.78 && q.y > 0.5 && abs(tx2) < 0.4) { hit = true; fc = vec3(0.8, 0.79, 0.76); }   // the cloth
			if (q.y < 0.95 && abs(abs(tx2) - 0.55) < 0.06) { hit = true; fc = vec3(0.12, 0.08, 0.06); }   // chair backs
			// diners at most tables: a head and shoulders over the chair, turned to the table
			float dh = hash(vec2(floor(q.x / 1.5 + 0.5) * 2.0 + step(0.0, tx2), r * 11.0 + float(row) * 7.0));
			float ddx = abs(tx2) - 0.5;
			if (dh < 0.65 && ((length(vec2(ddx, (q.y - 1.25) * 0.85)) < 0.1) || (q.y > 0.78 && q.y < 1.13 && abs(ddx) < 0.19 - 0.06 * smoothstep(0.95, 1.13, q.y)))) {
				hit = true;
				fc = q.y > 1.14 ? vec3(0.5, 0.36, 0.28) * (0.6 + 0.6 * fract(dh * 9.0)) : mix(vec3(0.15), vec3(hash(vec2(dh, 1.0)), hash(vec2(dh, 2.0)), hash(vec2(dh, 3.0))) * 0.7, 0.6);
			}
		}
		if (kind == 2 && q.y < 0.85 && abs(q.x) < w * 0.18) { hit = true; fc = q.y > 0.78 ? mix(vec3(0.5), vec3(hash(vec2(floor(q.x * 5.0), r)), 0.4, 0.5), 0.4) : vec3(0.35, 0.27, 0.2); }
		if (hit) { c = fc; t = tm; break; }
	}
	// a customer or two, 3.4 m in (the staff behind the counter at the back): a head, a body, legs
	float tp = 3.4 / d.z;
	if (tp < t && fract(r * 37.0) < 0.6) {
		vec3 q = o + d * tp;
		for (int k = 0; k < 2; k++) {
			float hk = hash(vec2(r * 13.0, float(k)));
			if (k == 1 && hk < 0.5) break;
			float px = (hk - 0.5) * w * 0.7;
			float ht = 1.6 + 0.2 * fract(hk * 7.0);
			float dx = q.x - px;
			bool body = (length(vec2(dx, (q.y - ht + 0.11) * 0.8)) < 0.1)
				|| (q.y > 0.85 && q.y < ht - 0.22 && abs(dx) < 0.2 - 0.05 * smoothstep(ht - 0.5, ht - 0.22, q.y))
				|| (q.y < 0.85 && abs(abs(dx) - 0.08) < 0.065);
			if (body) {
				vec3 cl = mix(vec3(0.12, 0.12, 0.14), vec3(hash(vec2(hk, 1.0)), hash(vec2(hk, 2.0)), hash(vec2(hk, 3.0))) * 0.6, 0.5);
				c = q.y > ht - 0.22 ? vec3(0.45, 0.32, 0.25) * (0.6 + 0.6 * fract(hk * 3.0)) : (q.y < 0.85 ? vec3(0.1, 0.11, 0.14) : cl);
				t = tp;
			}
		}
	}
	// cafe and restaurant pendants, 1.6 m in: a warm shade on a cord
	float tl = 1.6 / d.z;
	if ((kind == 1 || kind == 3) && tl < t) {
		vec3 q = o + d * tl;
		float lx = (fract(q.x / 1.5 + 0.5) - 0.5) * 1.5;
		if (q.y > 2.15 && q.y < 2.4 && abs(lx) < 0.16 * (q.y - 2.1) / 0.3) { c = vec3(2.4, 1.7, 0.9) * (q.y < 2.2 ? 1.0 : 0.35); t = tl * 0.2; }
		else if (q.y > 2.4 && abs(lx) < 0.01) { c = vec3(0.05); t = tl; }
	}
	// A shallow display ledge behind the glass, clipped by the first
	// interior hit. Keep the entrance path and vacant bays clear.
	float display_t = 0.48 / d.z;
	if (display_t < t && w > 4.4 && (kind == 0 || kind == 2)) {
		vec3 display_p = o + d * display_t;
		if (abs(display_p.x) < min(1.3, w * 0.5 - 1.7)) {
			float shelf = kind == 0 ? 0.84 : 0.68;
			float u = display_p.y - shelf;
			if (u > -0.16 && u < 0.0) {
				c = u > -0.035 ? vec3(0.62,0.48,0.30) : vec3(0.16,0.09,0.055);
				t = display_t;
			} else if (u >= 0.0 && kind == 0 && u < 0.32) {
				c = item_tex(display_p.xy, r);
				t = display_t;
			}
		}
	}
	// A window display one plane behind the glass. Preserve the sightline
	// down either door aisle and the deeper room between displays.
	if (display_t < t && w>4.4) {
		vec2 dp = (o+d*display_t).xy;
		if (abs(dp.x)<min(1.45,w*0.5-1.65)) {
			if (kind==0 && dp.y>0.95 && dp.y<1.85) {
				float row = fract((dp.y-0.95)/0.45);
				float box = floor(dp.x*3.5);
				float batch = hash(vec2(box,r+floor(dp.y*2.22)));
				if (row<0.09) c=vec3(0.54,0.36,0.19);
				else if (row<0.54+0.40*batch && fract(dp.x*3.5)<0.93) {
					c=mix(vec3(0.17,0.34,0.38),vec3(0.88,0.47,0.15),batch);
					if (row>0.30 && row<0.42) c=vec3(0.9,0.86,0.76);
				}
			}
			if (kind==2) {
				vec2 form = vec2(abs(dp.x)-0.62,dp.y-1.34);
				float width = 0.16+0.08*smoothstep(0.03,0.35,abs(form.y));
				if (abs(form.x)<0.025 && dp.y<1.2) c=vec3(0.35,0.28,0.19);
				if (length(form-vec2(0.0,0.55))<0.115) c=vec3(0.83,0.75,0.61);
				if (abs(form.x)<width && form.y > -0.38 && form.y<0.43-0.6*abs(form.x))
					c=(dp.x<0.0 ? vec3(0.63,0.17,0.10) : vec3(0.12,0.28,0.37))*(1.0-0.28*abs(form.x)/width);
			}
		}
	}
	// Warm dining rooms, neutral merchandise lighting and cool service counters.
	vec3 light = tables ? vec3(1.0,0.78,0.52) : (kind == 2 ? vec3(1.0,0.91,0.79) : vec3(0.87,0.94,1.0));
	light *= lit ? 1.0 : 0.35;
	return c * light * exp(-t * 0.07);
}

// The ground floor: shopfronts, a lobby, a front door or loading doors.
// A pre-war office lobby seen through its doors: a marble floor in a check, veined marble walls,
// a coffered ceiling lit from the coffers, a security desk 3.5 m in, and at the back (11 m) a bank
// of bronze elevator doors with a lit indicator over each.
// Distance to the first visible face, for furniture inside a shared lobby.
// Coordinates are metres from the lobby centre, behind its glazing.
float furnishing(vec3 origin, vec3 inverse_ray, vec3 centre, vec3 radius) {
	vec3 m = (centre-origin)*inverse_ray;
	vec3 span = abs(inverse_ray)*radius;
	vec3 lo = m-span;
	vec3 hi = m+span;
	float enter = max(max(lo.x,lo.y),lo.z);
	return enter>0.0 && enter<min(min(hi.x,hi.y),hi.z) ? enter : 1e5;
}

vec3 reception(vec3 o, vec3 d, float width, float height, float seed, float limit, vec3 background) {
	vec3 inv = 1.0/mix(d,vec3(0.00001),lessThan(abs(d),vec3(0.00001)));
	vec3 walnut = mix(vec3(0.200,0.102,0.052),vec3(0.350,0.222,0.125),seed);
	vec3 textile = mix(vec3(0.08,0.18,0.20),vec3(0.34,0.155,0.07),step(0.55,seed));
	vec3 col = background;
	float hit = limit;
	// Reception counter, recessed toe kick, solid surface cap and monitor.
	float t = furnishing(o,inv,vec3(0.0,0.51,3.45),vec3(1.84,0.51,0.54));
	if (t<hit) {
		vec3 p = o+d*t;
		col = p.y<0.12 ? vec3(0.045) : walnut*(0.68+0.32*smoothstep(0.0,0.16,fract(p.x*8.0)));
		hit=t;
	}
	t = furnishing(o,inv,vec3(0.0,1.08,3.45),vec3(1.91,0.065,0.6));
	if (t<hit) { col=vec3(0.88,0.8,0.66); hit=t; }
	t = furnishing(o,inv,vec3(0.75,1.31,3.62),vec3(0.31,0.19,0.045));
	if (t<hit) { col=vec3(0.045,0.05,0.057); hit=t; }
	if (width>10.0) {
		// Mirrored lounge bays with upholstered seats and a timber screen.
		float side = o.x+d.x*2.3/d.z<0.0 ? -1.0 : 1.0;
		float x = min(width*0.30,6.7)*side;
		t = furnishing(o,inv,vec3(x,0.27,2.35),vec3(1.43,0.27,0.48));
		if (t<hit) { col=textile*((o+d*t).y>0.51 ? 1.4 : 0.72); hit=t; }
		t = furnishing(o,inv,vec3(x,0.71,2.73),vec3(1.43,0.31,0.13));
		if (t<hit) { col=textile*(0.88+0.18*step(0.03,fract((o+d*t).x+0.5))); hit=t; }
		t = furnishing(o,inv,vec3(x,0.22,1.18),vec3(0.78,0.22,0.30));
		if (t<hit) { col=(o+d*t).y>0.38 ? vec3(0.76,0.71,0.63) : walnut*0.54; hit=t; }
		t = furnishing(o,inv,vec3(x,height*0.5,5.3),vec3(1.95,height*0.5,0.12));
		if (t<hit) {
			vec3 p = o+d*t;
			// Timber slats or slabs of stone, and on two of three a canvas of two quiet colour fields: no two lobbies alike.
			float pick = fract(seed*5.31);
			col = pick<0.42 ? vec3(0.42,0.395,0.35)*(0.91+0.09*sin(p.x*2.3+p.y*3.1+2.0*sin(p.y*1.7)))*(fract(p.y/1.35)<0.012 || abs(p.x-x)<0.008 ? 0.6 : 1.0)
				: walnut*(0.52+0.48*smoothstep(0.02,0.23,fract(p.x*5.0)));
			vec2 art = (p.xy-vec2(x,2.14))/vec2(1.19,0.79);
			if (pick>0.25 && max(abs(art.x),abs(art.y))<1.0) {
				float hue = fract(pick*7.7);
				col = mix(vec3(0.60,0.55,0.46),vec3(0.33,0.33,0.31),step(0.6,hue));
				if (abs(art.x)<0.88) {
					if (art.y>0.04 && art.y<0.86) col = mix(vec3(0.27,0.115,0.075),vec3(0.105,0.145,0.18),fract(hue*3.3));
					if (art.y<-0.06 && art.y>-0.86) col = mix(vec3(0.40,0.27,0.13),vec3(0.19,0.18,0.155),fract(hue*5.9));
				}
			}
			hit=t;
		}
	}
	return hit<limit ? col*exp(-hit*0.055) : col;
}

vec3 lobby_inside(vec2 g, vec3 d, float w, float H, float r, bool office) {
	float depth = 11.0;
	vec3 o = vec3(g, 0.0);
	float tx = ((d.x > 0.0 ? w * 0.5 + 1.5 : -w * 0.5 - 1.5) - o.x) / d.x;
	float ty = ((d.y > 0.0 ? H : 0.0) - o.y) / d.y;
	float tz = depth / d.z;
	float t = max(0.0, min(min(tx, ty), tz));
	vec3 p = o + d * t;
	vec3 marble = vec3(0.78, 0.74, 0.66) * (0.9 + 0.1 * sin(p.x * 3.0 + p.y * 7.0 + 4.0 * sin(p.y * 2.0 + p.z)));   // veined
	vec3 c;
	if (t == tz) {
		c = marble;
		float ex = fract(p.x / 2.0 + 0.5) - 0.5;
		if (abs(ex) * 2.0 < 0.58 && p.y < 2.4) c = vec3(0.42, 0.28, 0.12) * (abs(ex) < 0.006 ? 0.5 : 1.0) * (0.85 + 0.3 * step(0.5, fract(p.y * 2.0)));   // bronze doors
		if (abs(ex) * 2.0 < 0.62 && p.y > 2.4 && p.y < 2.7) c = abs(ex) * 2.0 < 0.2 && p.y > 2.5 && p.y < 2.6 ? vec3(2.0, 1.4, 0.6) : vec3(0.35, 0.24, 0.1);   // the indicator
	} else if (t == ty) {
		if (d.y > 0.0) {
			vec2 cf = abs(fract(p.xz / 1.6) - 0.5);
			c = max(cf.x, cf.y) > 0.42 ? vec3(0.55, 0.5, 0.42) : vec3(1.6, 1.4, 1.1);   // coffers, lit from within
		} else {
			vec2 ck = floor(p.xz / 0.6);
			c = mod(ck.x + ck.y, 2.0) < 1.0 ? vec3(0.8, 0.77, 0.7) : vec3(0.18, 0.15, 0.13);
			c *= 0.9 + 0.2 * smoothstep(1.0, 0.0, abs(fract(p.z / 1.6) - 0.5) * 3.0);   // the ceiling's light shining in it
		}
	} else {
		c = marble * 0.9;
		if (abs(fract(p.z / 3.0) - 0.5) < 0.06) c = vec3(0.5, 0.42, 0.3);   // pilasters
	}
	if (office && w>4.2) {
		if (t==ty && d.y<0.0) {
			vec2 joint = abs(fract(p.xz/1.25)-0.5);
			c = vec3(0.53,0.50,0.46)*(0.94+0.09*hash(floor(p.xz/1.25)));
			if (max(joint.x,joint.y)>0.487) c*=0.77;
			c*=1.0-0.47*exp(-length(vec2(max(abs(p.x)-1.82,0.0),p.z-3.45))*1.8);
		}
		if (t==tz && abs(p.x)>3.0) c=marble*0.72;
		return reception(o,d,w,H,r,t,c*exp(-t*0.065));
	}
	// the security desk, 3.5 m in: a dark wood front with a marble top, a lamp on it
	float td = 3.5 / d.z;
	if (td < t) {
		vec3 q = o + d * td;
		if (abs(q.x) < 1.4 && q.y < 1.05) { c = q.y > 0.98 ? vec3(0.7, 0.66, 0.6) : vec3(0.2, 0.12, 0.07) * (abs(fract(q.x / 0.7) - 0.5) < 0.45 ? 1.0 : 0.6); t = td; }
		else if (abs(q.x - 0.9) < 0.12 && q.y > 1.05 && q.y < 1.4) { c = vec3(1.8, 1.4, 0.8); t = td; }
	}
	return c * vec3(1.0, 0.92, 0.8) * exp(-t * 0.05);
}

// The base of a pre-war stone office or bank (a lobby wall on a stone, deco, terra-cotta or
// Romanesque building): banded rustication over a polished granite plinth, tall arched windows
// between, and at the door a two-storey-feeling entrance arch with voussoirs and a keystone, a
// bronze grille in the fanlight, a revolving door in the middle and brass doors either side.
Surf grand_lobby(Ctx c, Surf S, float py, float fh) {
	vec3 stone = c.tr * 0.95;
	vec3 bronze = vec3(0.3, 0.19, 0.08);
	float dx = c.m.x - c.door_at;
	float aw = 1.95;                                   // the entrance arch's half-width
	float atop = min(fh * 0.94, 6.2);
	float spring = atop - aw;
	bool at_door = c.door_at >= 0.0 && abs(dx) < aw + 0.6;
	// the openings: the entrance arch at the door, tall arched windows in bays elsewhere
	float hw; float y0; float x; float ytop; float rev;
	if (at_door) { hw = aw; y0 = 0.0; x = dx; ytop = atop; rev = 0.7; }
	else {
		float pb = 3.4;
		float pn = max(1.0, floor(c.len / pb));
		float pw = c.len / pn;
		x = (fract(c.m.x / pw) - 0.5) * pw;
		hw = min(0.95, pw * 0.5 - 0.6); y0 = 0.75; ytop = min(fh * 0.86, 5.2); rev = 0.35;
		if (c.door_at >= 0.0 && abs(dx) < aw + 0.6 + pw * 0.5) hw = 0.0;   // no window crowding the entrance
	}
	float yc = ytop - hw;
	bool in_open = hw > 0.0 && abs(x) < hw && py > y0 && (py < yc || length(vec2(x, py - yc)) < hw);
	if (!in_open) {
		// voussoirs round the arch, the keystone proud and lit
		float rr = length(vec2(x, py - yc));
		if (hw > 0.0 && py > yc && rr > hw && rr < hw + 0.5) {
			float ang = atan(x, py - yc);
			if (abs(x) < 0.22 && at_door) return flat_surf(stone * 1.15, 0.7);
			return flat_surf(stone * (fract(ang * (at_door ? 2.6 : 1.9) + 0.5) < 0.07 ? 0.55 : 1.0), 0.7);
		}
		if (py < 0.55) {   // the granite plinth, polished, a lit top edge
			Surf s = flat_surf(vec3(0.1, 0.095, 0.095) * (0.85 + 0.3 * wall_noise(c.m * 7.0)), 0.12);
			if (py > 0.5) s.alb = stone;
			return s;
		}
		if (py > fh - 0.35) return flat_surf(stone * (py > fh - 0.08 ? 1.15 : (py < fh - 0.3 ? 0.55 : 1.0)), 0.7);   // the band course
		// banded rustication: courses 0.5 m, a deep V joint, each block's top catching the sky
		float cy = fract((py - 0.55) / 0.5);
		float k = cy > 0.9 ? 0.32 : (cy > 0.85 ? 0.62 : (cy > 0.8 ? 1.15 : (cy < 0.06 ? 0.55 : 1.0)));   // the V joint: shade above, the block's chamfered top lit
		float blk = hash(vec2(floor(c.m.x / 1.3 + 0.5 * floor((py - 0.55) / 0.5)), floor((py - 0.55) / 0.5)) + c.seed);
		Surf s = flat_surf(stone * k * (0.94 + 0.1 * blk), 0.75);
		s.nm = vec3(0.5, cy > 0.88 ? 0.35 : 0.5, 1.0);
		return s;
	}
	// inside the opening: the reveal, then what stands at the back of it
	vec2 g = vec2(x, py) + c.d.xy / c.d.z * rev;
	bool inside_g = abs(g.x) < hw && g.y > y0 && (g.y < yc || length(vec2(g.x, g.y - yc)) < hw);
	if (!inside_g) return flat_surf(stone * (g.y > yc ? 0.4 : 0.62), 0.8);
	vec3 hall = lobby_inside(vec2(g.x, g.y), c.d, hw * 2.0, max(ytop, 4.2), c.seed, c.office_use);
	if (!at_door) {
		bool bar = abs(fract(g.x / 0.62 + 0.5) - 0.5) > 0.45 || abs(fract((g.y - y0) / 0.9) - 0.5) > 0.46;
		if (bar) { Surf s = flat_surf(bronze, 0.35); s.metal = 0.85; return s; }
		Surf s = flat_surf(c.FD.rgb * 0.2, 0.05); s.spec = 0.5; s.emi = hall * (1.0 - c.fres * 0.8) * 0.4; return s;
	}
	float dtop = 2.75;
	if (g.y > dtop) {
		// the fanlight: a bronze grille, squares with a ring in each, the lit hall behind
		if (g.y < dtop + 0.2) { Surf s = flat_surf(bronze * 1.2, 0.3); s.metal = 0.9; return s; }   // the transom bar
		vec2 gc = fract(vec2(g.x, g.y - dtop) / 0.45) - 0.5;
		bool gr = max(abs(gc.x), abs(gc.y)) > 0.44 || abs(length(gc) - 0.28) < 0.04;
		if (gr) { Surf s = flat_surf(bronze, 0.35); s.metal = 0.85; return s; }
		Surf s = flat_surf(c.FD.rgb * 0.2, 0.05); s.emi = hall * (1.0 - c.fres * 0.8) * 0.5; return s;
	}
	float ax = abs(g.x);
	if (ax < 1.0) {
		// the revolving door: a bronze canopy, a drum of curved glass 2 m across standing proud of
		// the doors, and inside it four glazed wings at 45 degrees, traced in plan
		if (g.y > dtop - 0.35) { Surf s = flat_surf(bronze * (g.y > dtop - 0.06 ? 1.35 : (g.y < dtop - 0.3 ? 0.6 : 1.0)), 0.3); s.metal = 0.9; return s; }
		if (ax > 0.94 || g.y < 0.08) { Surf s = flat_surf(bronze * (ax > 0.97 ? 0.7 : 1.0), 0.3); s.metal = 0.9; return s; }
		float R = 1.0;
		float zf = R - sqrt(max(0.0, R * R - g.x * g.x));   // where the ray meets the drum's curved front
		vec2 pp = vec2(g.x, zf);
		vec2 dd = normalize(vec2(c.d.x, c.d.z));
		float tw = 99.0; float wr = 0.0;
		for (int k = 0; k < 2; k++) {
			vec2 nrm = k == 0 ? vec2(0.7071, -0.7071) : vec2(0.7071, 0.7071);   // the wing planes through the axis (0, R)
			float den = dot(dd, nrm);
			if (abs(den) > 1e-3) {
				float tt = -dot(pp - vec2(0.0, R), nrm) / den;
				vec2 h = pp + dd * tt;
				float rr = length(h - vec2(0.0, R));
				if (tt > 0.0 && tt < tw && rr < R) { tw = tt; wr = rr; }
			}
		}
		float curv = sqrt(max(0.0, 1.0 - ax * ax));
		Surf s = flat_surf(c.FD.rgb * 0.18, 0.03); s.spec = 0.6 + 0.4 * (1.0 - curv);
		vec3 behind = hall * 0.5;
		if (tw < 90.0) {
			if (wr > R - 0.07 || abs(g.y - 1.0) < 0.04) { s.alb = bronze; s.metal = 0.9; s.rough = 0.3; s.emi = vec3(0.0); return s; }   // the wing's bronze edge and push bar
			behind *= 0.6;   // seen through two panes
		}
		if (abs(g.x) < 0.03) { s.alb = bronze * 0.8; s.metal = 0.9; s.emi = vec3(0.0); return s; }   // the central post
		s.emi = behind * (1.0 - c.fres * 0.8) * curv;
		return s;
	}
	// brass doors either side: polished, panelled, the upper panel glazed, a push bar across
	float lx = ax - 1.0;
	float lw = hw - 1.0;
	if (lx < 0.06 || lx > lw - 0.06 || g.y < 0.08 || g.y > dtop - 0.06) { Surf s = flat_surf(bronze, 0.3); s.metal = 0.9; return s; }
	if (abs(g.y - 1.05) < 0.03) { Surf s = flat_surf(vec3(0.8, 0.62, 0.3), 0.2); s.metal = 1.0; return s; }   // the push bar
	if (g.y > 1.25 && g.y < dtop - 0.25 && lx > 0.18 && lx < lw - 0.18) {
		Surf s = flat_surf(c.FD.rgb * 0.2, 0.04); s.spec = 0.5; s.emi = hall * (1.0 - c.fres * 0.8) * 0.45; return s;
	}
	Surf s = flat_surf(vec3(0.62, 0.45, 0.2) * (g.y < 1.0 && lx > 0.18 && lx < lw - 0.18 ? 0.8 : 1.0), 0.25);
	s.metal = 1.0;
	return s;
}

Surf ground_floor(Ctx c, Surf S) {
	vec3 flatn = vec3(0.5, 0.5, 1.0);
	float fh = c.fh;
	float py = c.m.y;
	bool masonry = c.kind != K_CURTAIN && c.kind != K_FINS && c.kind != K_DIAGRID;
	if (c.gk == G_SHOP) {
		float ns = max(1.0, floor((c.len + 0.001) / 5.6));
		float sb = c.len / ns;
		float si = floor(c.m.x / sb);
		float sx = (fract(c.m.x / sb) - 0.5) * sb;
		float sr = hash(vec2(si + c.seed * 41.0, c.top));
		float sth = hash(vec2(si * 1.7 + c.seed * 5.0, 9.1));
		// the trade: 0 deli, 1 bank, 2 cafe, 3 dry cleaner, 4 pharmacy, 5 boutique, 6 restaurant, 7 other
		int trade = sth < 0.16 ? 0 : (sth < 0.24 ? 1 : (sth < 0.38 ? 2 : (sth < 0.48 ? 3 : (sth < 0.58 ? 4 : (sth < 0.74 ? 5 : (sth < 0.86 ? 6 : 7))))));
		bool leased = c.door_at < -1.5;
		if (leased) {
			int runs = int(-c.door_at)-1;
			float bay = (si+0.5)*15.0/max(ns,15.0);
			int index = int(bay >= float((runs>>12)&15)) + int(bay >= float((runs>>16)&15)) + int(bay >= float((runs>>20)&15));
			trade = (runs >> (index*3)) & 7;
		} else if (trade == 1 && !masonry) trade = 4;
		// a street corner carries a broad pier (the building's corner, often in stone)
		float cpw = masonry ? 0.75 : 0.3;
		bool pier = abs(sx) > sb * 0.5 - (masonry ? 0.32 : 0.12) || c.m.x < (c.corner0 ? cpw : 0.4) || c.m.x > c.len - (c.corner1 ? cpw : 0.4);
		// which units are empty: the building's vacant share, spread over its units by a fixed order
		// (world.gd _shop_front uses the same rule, so an empty unit has no awning either)
		bool vacant = fract((si + 1.0) * 0.618034 + c.seed) < c.vac - 0.001;
		float vk = hash(vec2(si * 3.7, c.seed * 13.0));   // how this empty unit is closed up
		float sy0 = fh * 0.79;
		if (py > sy0) {
			// the sign band: a painted fascia, lettered
			vec3 sc = vec3(0.08, 0.2, 0.14);
			if (sr > 0.2) sc = vec3(0.35, 0.07, 0.06);
			if (sr > 0.4) sc = vec3(0.06, 0.09, 0.2);
			if (sr > 0.6) sc = vec3(0.06, 0.06, 0.06);
			if (sr > 0.78) sc = vec3(0.55, 0.42, 0.12);
			if (sr > 0.9) sc = c.tr * 0.9;
			if (trade == 1) sc = c.tr * 1.05;   // a bank: a stone frieze, nothing painted on it
			if (trade == 4) sc = vec3(0.6, 0.62, 0.6);
			if (pier && masonry) return flat_surf(c.kind == K_CASTIRON ? c.frame : mix(c.wall, c.tr, 0.4), 0.8);
			if (vacant) sc = mix(c.wall, vec3(0.5, 0.49, 0.47), 0.6) * (0.85 + 0.15 * wall_noise(c.m * vec2(3.0, 9.0)));   // the last tenant's board, painted out
			// a blank painted board (the tenant's name is the life step's): a moulded frame top and
			// bottom, a fillet inside it, the paint a little glossy and a little sun-faded at the top
			Surf s = flat_surf(sc * (0.92 + 0.12 * smoothstep(sy0, fh, py)), 0.35);
			float ly = (py - sy0) / (fh - sy0);
			if (ly < 0.1 || ly > 0.88) s.alb = mix(sc, c.frame, 0.5) * (ly > 0.94 || ly < 0.04 ? 1.25 : 0.7);
			else if (ly < 0.14 || ly > 0.84) s.alb = sc * 0.55;   // the fillet's shadow line
			float ex = sb * 0.5 - abs(sx);
			if (ex < 0.5) s.alb *= ex < 0.42 ? (ex < 0.36 ? 1.0 : 0.6) : 1.0;
			// a trade emblem at one end of an occupied band (signs.gd centres the tenant's name):
			// a coffee cup, a pharmacy's cross, a hanger, a knife and fork, or the street number
			float bh = fh - sy0;
			vec2 e = vec2(sx + sb * 0.5 - 0.6 - bh * 0.5, py - sy0 - bh * 0.5) / (bh * 0.36);   // -1..1 in the emblem
			if (!vacant && trade != 1 && max(abs(e.x), abs(e.y)) < 1.05 && ly > 0.15 && ly < 0.85) {
				vec3 ink = lum(sc) < 0.25 ? vec3(0.85, 0.7, 0.35) : vec3(0.06);   // gold leaf on dark paint, black on light
				bool on = false;
				if (trade == 2) {   // the cup: a bowl, a handle, two wisps of steam
					on = (e.y < 0.1 && e.y > -0.75 && abs(e.x + 0.15) < 0.5 - 0.15 * max(0.0, -e.y - 0.4))
						|| abs(length(vec2(e.x - 0.42, e.y + 0.3)) - 0.2) < 0.07
						|| (e.y > 0.3 && e.y < 0.95 && abs(e.x + 0.15 - 0.12 * sin(e.y * 9.0) + 0.2) < 0.05)
						|| (e.y > 0.3 && e.y < 0.95 && abs(e.x + 0.15 - 0.12 * sin(e.y * 9.0 + 1.5) - 0.2) < 0.05);
				} else if (trade == 4) {
					on = (abs(e.x) < 0.28 && abs(e.y) < 0.85) || (abs(e.y) < 0.28 && abs(e.x) < 0.85);
					ink = vec3(0.1, 0.6, 0.25);
				} else if (trade == 3) {   // a hanger: the hook, the shoulders, the bar
					on = (abs(length(vec2(e.x, e.y - 0.62)) - 0.2) < 0.06 && e.y > 0.55)
						|| (e.y < 0.45 && e.y > -0.5 && abs(e.y - (0.45 - 0.95 * abs(e.x) / 0.9)) < 0.08 && abs(e.x) < 0.9)
						|| (abs(e.y + 0.5) < 0.07 && abs(e.x) < 0.9);
				} else if (trade == 6) {   // a knife and a fork
					on = (abs(e.x + 0.35) < 0.07 && abs(e.y) < 0.9) || (e.y > 0.2 && abs(e.x + 0.25) < 0.16 && e.x < -0.25 + 0.16 * (e.y - 0.2) / 0.7)
						|| (abs(e.x - 0.35) < 0.07 && e.y < 0.35 && e.y > -0.9)
						|| (e.y > 0.35 && e.y < 0.9 && abs(fract((e.x - 0.15) / 0.2) - 0.5) < 0.2 && abs(e.x - 0.35) < 0.22) || (abs(e.y - 0.35) < 0.07 && abs(e.x - 0.35) < 0.22);
				} else {   // the street number, two digits in a seven-segment hand
					float num = 10.0 + floor(hash(vec2(si, c.seed * 61.0)) * 89.0);
					float dg = e.x < 0.0 ? floor(num / 10.0) : mod(num, 10.0);
					vec2 q2 = vec2((e.x < 0.0 ? e.x + 0.5 : e.x - 0.5) / 0.38, e.y / 0.85);
					int dd = int(dg);
					// segments a..g as bits: 0 0x3F, 1 0x06, 2 0x5B, 3 0x4F, 4 0x66, 5 0x6D, 6 0x7D, 7 0x07, 8 0x7F, 9 0x6F
					int segs = dd == 0 ? 63 : (dd == 1 ? 6 : (dd == 2 ? 91 : (dd == 3 ? 79 : (dd == 4 ? 102 : (dd == 5 ? 109 : (dd == 6 ? 125 : (dd == 7 ? 7 : (dd == 8 ? 127 : 111))))))));
					float tw = 0.18;
					bool hz = abs(q2.x) < 0.6;
					bool vl = abs(q2.x + 0.6) < tw, vr = abs(q2.x - 0.6) < tw;
					on = ((segs & 1) != 0 && hz && abs(q2.y - 0.9) < tw) || ((segs & 64) != 0 && hz && abs(q2.y) < tw) || ((segs & 8) != 0 && hz && abs(q2.y + 0.9) < tw)
						|| ((segs & 2) != 0 && vr && q2.y > 0.0 && q2.y < 0.9) || ((segs & 4) != 0 && vr && q2.y < 0.0 && q2.y > -0.9)
						|| ((segs & 32) != 0 && vl && q2.y > 0.0 && q2.y < 0.9) || ((segs & 16) != 0 && vl && q2.y < 0.0 && q2.y > -0.9);
				}
				if (on) { s.alb = ink; s.metal = lum(sc) < 0.25 && trade != 4 ? 0.7 : 0.0; s.rough = 0.3; }
			}
			// the trade, sign-written along the band in gilt or white (a slab serif or a condensed
			// grotesque), sometimes inside a painted line; the life step's tenant boards cover it
			// where the game names the tenant (signs.gd). A bank's stone frieze stays plain.
			if (!leased && !vacant && trade != 1 && ly > 0.14 && ly < 0.86) {
				float wh = hash(vec2(si * 7.1, c.seed * 29.0));
				int word = trade == 0 ? (wh < 0.6 ? 20 : 21) : (trade == 2 ? (wh < 0.65 ? 22 : 5)
					: (trade == 3 ? (wh < 0.6 ? 23 : 24) : (trade == 4 ? 25 : (trade == 5 ? (wh < 0.7 ? 26 : 31)
					: (trade == 6 ? (wh < 0.55 ? 27 : 28) : (wh < 0.3 ? 29 : (wh < 0.55 ? 30 : (wh < 0.8 ? 31 : 14))))))));
				int row = (hash(vec2(si * 2.9, c.seed * 31.0)) < 0.5 ? 0 : 32) + word;
				vec3 ink = lum(sc) < 0.25 ? (hash(vec2(si, c.seed * 37.0)) < 0.6 ? vec3(0.85, 0.68, 0.32) : vec3(0.9, 0.88, 0.82)) : vec3(0.05);
				if (trade == 4) ink = vec3(0.08, 0.45, 0.2);
				bool gilt = ink.r > 0.8 && ink.b < 0.5;
				float x0 = -sb * 0.5 + 0.8 + bh, x1 = sb * 0.5 - 0.6;   // clear of the emblem
				float lh = min(bh * 0.56, (x1 - x0) / (GHOST_W[row] * 8.0));
				float ww = GHOST_W[row] * 8.0 * lh;
				vec2 gq = vec2((sx - (x0 + x1) * 0.5) / ww + 0.5, (py - sy0 - bh * 0.5) / lh + 0.5);
				if (gq.x > 0.0 && gq.x < 1.0 && gq.y > 0.0 && gq.y < 1.0) {
					float mk = texture(ghost_atlas, vec2(gq.x * GHOST_W[row], (float(row) + 1.0 - gq.y) / GHOST_ROWS)).r;
					if (mk > 0.5) { s.alb = ink; s.metal = gilt ? 0.8 : 0.0; s.rough = gilt ? 0.25 : 0.4; }
					else if (mk > 0.15 && gilt) s.alb = mix(s.alb, ink * 0.4, 0.6);   // the letters' dark outline
				}
				// a painted line around the lettering, on some boards
				if (hash(vec2(si * 3.3, c.seed * 43.0)) < 0.4) {
					float bx = min(sx - (-sb * 0.5 + 0.48), sb * 0.5 - 0.48 - sx);
					float by = min(ly - 0.2, 0.8 - ly);
					if (bx > 0.0 && by > 0.0 && (bx < 0.035 || by < 0.05)) { s.alb = ink * 0.9; s.metal = gilt ? 0.7 : 0.0; }
				}
			}
			return s;
		}
		if (pier) {
			if (c.kind == K_CASTIRON) return flat_surf(c.frame * (abs(sx) > sb * 0.5 - 0.08 ? 0.7 : 1.0), 0.5);
			Surf s = S;
			s.alb = masonry ? mix(c.wall, c.tr, 0.25) : c.frame;
			return s;
		}
		// an empty unit closed with its roller shutter
		if (vacant && vk < 0.25) {
			Surf s = flat_surf(texture(tex_shutter, vec2(c.m.x / 3.0, -py / 3.0)).rgb * 0.55, 0.5);
			s.metal = 0.4;
			vec4 gr = graffiti(vec2(c.m.x, py), c.seed + si);   // a gate left down for long gets tagged
			if (gr.a > 0.0) { s.alb = mix(s.alb, gr.rgb, gr.a); s.metal = 0.1; }
			return s;
		}
		// each tenant fits out its own front: 0 a traditional painted timber front with a transom,
		// 1 an aluminium storefront (thin frame, glass nearly to the pavement), 2 a bodega (a
		// shutter box under the sign, posters on the glass, a tiled riser), 3 a cafe (a panelled
		// timber wainscot, a half curtain behind the glass)
		// its front: 0 painted timber, 1 aluminium, 2 bodega, 3 cafe wainscot, 4 bank (stone and
		// bronze), 5 folding glass doors
		int sty = trade == 0 ? 2 : (trade == 1 ? 4 : (trade == 2 ? 5 : (trade == 3 || trade == 4 ? 1 : (trade == 6 ? 3 : (trade == 5 ? 0 : (hash(vec2(si, c.seed * 3.0)) < 0.5 ? 0 : 1))))));
		if (c.kind == K_CASTIRON && sty == 1) sty = 0;
		// a roll-down security gate, part way down (opening up, or the shop between shifts)
		float gate = hash(vec2(si * 4.1, c.seed * 9.0)) < 0.14 ? 0.4 + 1.2 * hash(vec2(si, c.seed * 23.0)) : 0.0;
		float pk = hash(vec2(si * 2.3, c.seed * 17.0));
		vec3 paint = pk < 0.2 ? vec3(0.03, 0.09, 0.05) : (pk < 0.4 ? vec3(0.18, 0.03, 0.03) : (pk < 0.55 ? vec3(0.02, 0.04, 0.1) : (pk < 0.7 ? vec3(0.02) : (pk < 0.85 ? vec3(0.55, 0.5, 0.4) : vec3(0.12, 0.16, 0.18)))));
		vec3 fc = sty == 0 ? paint : (sty == 1 ? (pk < 0.5 ? vec3(0.5, 0.52, 0.53) : vec3(0.07, 0.06, 0.05)) : (sty == 2 ? vec3(0.4, 0.42, 0.43) : (sty == 4 ? vec3(0.32, 0.2, 0.08) : (sty == 5 ? vec3(0.04) : vec3(0.1, 0.06, 0.035)))));
		if (trade == 4) fc = vec3(0.75, 0.76, 0.76);   // a pharmacy's white frame
		float fwid = sty == 1 || sty == 5 ? 0.035 : 0.06;
		float rh = sty == 1 ? 0.12 : (sty == 3 ? 0.95 : (sty == 5 ? 0.06 : (sty == 4 ? 0.7 : 0.5)));
		bool tran = sty == 0 || sty == 3 || sty == 4;
		if (gate > 0.0 && !vacant && py > sy0 - gate && py < sy0) {
			Surf s = flat_surf(texture(tex_shutter, vec2(c.m.x / 3.0, -py / 3.0)).rgb * 0.6, 0.5);
			s.metal = 0.4;
			if (py < sy0 - gate + 0.05) s.alb = vec3(0.15);   // the bottom bar
			vec4 gr = graffiti(vec2(c.m.x, py), c.seed + si * 1.7);
			if (gr.a > 0.0 && hash(vec2(si, c.seed * 41.0)) < 0.6) { s.alb = mix(s.alb, gr.rgb, gr.a); s.metal = 0.1; }
			return s;
		}
		float sbox = sty == 2 ? 0.38 : 0.0;   // the roller-shutter housing
		if (sty == 2 && py > sy0 - sbox) {
			Surf s = flat_surf(vec3(0.42, 0.43, 0.44) * (fract(py / 0.06) < 0.15 ? 0.8 : 1.0), 0.45); s.metal = 0.5;
			if (py < sy0 - sbox + 0.03) s.alb *= 0.5;
			return s;
		}
		// the door: recessed at one side of the shopfront (aluminium fronts set it almost flush)
		float dx = (sr > 0.5 ? 1.0 : -1.0) * (sb * 0.5 - 1.1);
		// the corner shop's door is at the corner, beside the corner pier (the bodega on the corner)
		if (si == 0.0 && c.corner0) dx = -(sb * 0.5 - 1.45);
		if (si == ns - 1.0 && c.corner1) dx = sb * 0.5 - 1.45;
		bool in_door = abs(sx - dx) < 0.55 && py < 2.5 && sb > 3.4;
		if (py < rh && !in_door) {
			Surf s = flat_surf((sty == 0 ? fc : mix(c.frame, c.accent, 0.5)) * 0.8, 0.5);   // the stall riser
			if (sty == 2) {   // glazed tile, a dark band at the top
				vec2 tl = fract(vec2(c.m.x, py) / 0.15);
				s.alb = (py > rh - 0.08 ? vec3(0.08, 0.1, 0.12) : mix(vec3(0.55, 0.55, 0.52), c.accent, 0.3)) * (min(tl.x, tl.y) < 0.06 ? 0.75 : 1.0);
				s.rough = 0.25;
			}
			if (sty == 3) {   // panels: a sunk field inside a frame of stiles and rails
				float lx = fract((sx + sb) / 0.9) * 0.9;
				bool field = lx > 0.1 && lx < 0.8 && py > 0.15 && py < rh - 0.15;
				s.alb = fc * (field ? (abs(py - rh + 0.17) < 0.02 ? 0.5 : 0.9) : 1.15);
			}
			if (sty == 1) s.alb = fc * 0.9;
			if (sty == 4) { s.alb = vec3(0.09, 0.08, 0.08) * (0.9 + 0.2 * wall_noise(c.m * 9.0)); s.rough = 0.15; if (abs(py - rh + 0.06) < 0.03) s.alb = c.tr; }
			if (abs(py - rh + 0.08) < 0.03 && sty == 0) s.alb *= 1.5;
			return s;
		}
		vec2 q = vec2(sx, py);
		float rev = in_door ? (sty == 1 ? 0.25 : 1.1) : (sty == 1 ? 0.06 : 0.12);
		vec2 g = q + c.d.xy / c.d.z * rev;
		// Trade determines furniture, not the seed. Two cafes should not
		// have the same diners, menus and window displays.
		float fr = hash(vec2(si+17.0, c.seed*53.0+c.len));
		int fitout = 0; // General stores have shelves, never randomly assigned dining tables.
		if (trade == 0 || trade == 4) fitout = 0;
		if (trade == 1) fitout = 4;
		if (trade == 2) fitout = 1;
		if (trade == 3 || trade == 5) fitout = 2;
		if (trade == 6) fitout = 3;
		if (in_door) {
			// the entry, traced as a box: its floor, its two side returns, a soffit, and the door
			// at the back of it
			float kx = c.d.x / c.d.z, ky = c.d.y / c.d.z;
			float zs = rev; int hk = 0;   // 0 the door, 1 a side return, 2 the floor, 3 the soffit
			if (kx > 1e-4) { float z = (dx + 0.55 - sx) / kx; if (z < zs) { zs = z; hk = 1; } }
			if (kx < -1e-4) { float z = (dx - 0.55 - sx) / kx; if (z < zs) { zs = z; hk = 1; } }
			if (ky < -1e-4) { float z = -py / ky; if (z < zs) { zs = z; hk = 2; } }
			if (ky > 1e-4) { float z = (2.5 - py) / ky; if (z < zs) { zs = z; hk = 3; } }
			zs = max(zs, 0.0);
			vec2 h = q + vec2(kx, ky) * zs;
			bool lit_in = hash(vec2(si, c.seed)) < 0.85;
			if (hk == 2) {
				// the recessed entry's floor: a mosaic threshold (black and white, or terrazzo)
				vec2 fp = vec2(h.x, zs);
				vec2 tl = floor(fp / 0.06);
				float tk = pk < 0.5 ? mod(tl.x + tl.y, 2.0) : 0.5 + 0.3 * hash(tl);
				vec3 tc = pk < 0.5 ? mix(vec3(0.06), vec3(0.75, 0.74, 0.7), tk) : vec3(0.55, 0.5, 0.45) * tk;
				if (sty == 1) tc = vec3(0.4, 0.39, 0.37);
				if (abs(fp.y - 0.04) < 0.04) tc = vec3(0.45, 0.4, 0.3);   // the brass nosing
				return flat_surf(tc * 0.7, 0.3);
			}
			if (hk == 3) {   // the soffit: painted boards, a lamp in a small dish over the door
				Surf s = flat_surf(fc * 0.5 + 0.04, 0.7);
				if (length(vec2(h.x - dx, zs - rev * 0.5)) < 0.09) s.emi = vec3(1.0, 0.85, 0.6) * 0.8;
				return s;
			}
			if (hk == 1) {
				// a side return: on a traditional front the display window turns into the entry
				// (glass over a riser, framed at both ends); on the others, the frame's material
				bool glazed = (sty == 0 || sty == 3 || sty == 2) && rev > 0.5;
				if (glazed && h.y > rh && h.y < 2.35 && zs > 0.07 && zs < rev - 0.07) {
					Surf s = flat_surf(c.FD.rgb * 0.12, 0.04); s.spec = 0.5;
					if (!vacant) s.emi = shop_inside(vec2(h.x, h.y), c.d, sb, fitout, fr, lit_in) * (1.0 - c.fres * 0.5) * 0.9;   // the shop through the side glass
					return s;
				}
				return flat_surf(fc * (h.y < rh ? 0.6 : 0.85), 0.45);
			}
			// the door: a glazed leaf in a stile-and-rail frame with a kickplate, a transom over it;
			// now and then a solid painted service door
			float lx = h.x - dx;
			if (abs(lx) > 0.55 - fwid * 1.3 || h.y > 2.5 - fwid * 1.3 || h.y < 0.04) return flat_surf(fc, 0.4);
			bool solid = hash(vec2(si * 5.3, c.seed * 77.0)) < 0.1;
			float st = sty == 1 || sty == 5 ? 0.06 : 0.11;   // aluminium stiles are narrow
			float ax = 0.55 - fwid * 1.3 - abs(lx);
			if (abs(h.y - 2.08) < 0.04) return flat_surf(fc, 0.4);   // the transom bar
			if (h.y > 2.12) {   // the transom light, the street number gilded on it
				Surf s = flat_surf(c.FD.rgb * 0.12, 0.04); s.spec = 0.5;
				if (lit_in && !vacant) s.emi = vec3(0.45, 0.38, 0.27) * 0.3;
				return s;
			}
			vec3 lc = solid ? fc * 0.85 : fc;
			if (solid) {   // two sunk panels in a painted steel or timber leaf
				bool fld = ax > 0.12 && (abs(h.y - 1.5) < 0.42 || abs(h.y - 0.6) < 0.32);
				Surf s = flat_surf(lc * (fld ? 0.82 : 1.0), 0.5);
				if (abs(lx - (sr > 0.5 ? -0.38 : 0.38)) < 0.025 && abs(h.y - 1.05) < 0.04) { s.alb = vec3(0.6, 0.55, 0.45); s.metal = 0.9; }
				return s;
			}
			if (ax < st || h.y < 0.1) return flat_surf(lc, 0.4);   // the stiles, the bottom rail
			if (h.y < 0.38) {   // the kickplate: brass on timber, brushed steel on aluminium
				Surf s = flat_surf(sty == 1 || sty == 5 ? vec3(0.62, 0.63, 0.64) : vec3(0.6, 0.45, 0.2), 0.3); s.metal = 1.0;
				if (h.y > 0.36) s.alb *= 0.6;
				return s;
			}
			if (h.y < 0.44) return flat_surf(lc, 0.4);   // the lock rail under the glass
			if (sty == 1 || sty == 5) {   // a pull bar down the leaf's free edge
				if (abs(lx - (sr > 0.5 ? -0.32 : 0.32)) < 0.02 && abs(h.y - 1.1) < 0.35) { Surf s = flat_surf(vec3(0.75), 0.2); s.metal = 0.9; return s; }
			} else if (abs(h.y - 1.05) < 0.035 && ax > st) { Surf s = flat_surf(vec3(0.62, 0.48, 0.22), 0.25); s.metal = 1.0; return s; }   // a brass push bar
			if (vacant) return flat_surf(vec3(0.7, 0.7, 0.66) * (0.8 + 0.2 * wall_noise(h * vec2(2.5, 0.6) + si * 7.0)), 0.75);   // whitewashed
			g = h;   // the door's glass: the shop seen through it, as through its window
		}
		float tz = fh * 0.66;
		float top_g = sy0 - sbox;
		bool frame = abs(abs(sx) - (sb * 0.5 - 0.42)) < fwid || abs(py - rh - 0.03) < fwid * 0.7 || abs(py - top_g + 0.03) < fwid * 0.7;
		if (tran) frame = frame || abs(py - tz) < 0.05;
		if (sty == 1 && sb > 4.2) frame = frame || abs(abs(sx) - sb * 0.22) < fwid * 0.6;   // the storefront's mullions
		if (sty == 5) frame = frame || abs(fract((sx + sb) / 0.62) - 0.5) > 0.47 || abs(py - 1.0) < 0.02;   // folding glass doors, leaf by leaf
		if (sty == 4) frame = frame || abs(fract((sx + sb) / 1.2) - 0.5) > 0.47;   // the bank's bronze bars
		if (tran && !frame && py > tz) frame = abs(fract((sx + sb) / 0.9) - 0.5) > 0.47;   // the transom's bars
		if (frame) {
			// The storefront extrusion has a narrow light-catching lip
			// above a shadowed rubber seal.
			float edge = min(abs(abs(sx)-(sb*0.5-0.42)),abs(py-rh-0.03));
			if (tran) edge = min(edge,abs(py-tz));
			float bead = 1.0-smoothstep(0.006,0.018,abs(edge-0.022));
			Surf rail = flat_surf(fc*(0.80+0.42*bead),sty==1 ? 0.30 : 0.45);
			rail.metal = sty==1 || sty==4 || sty==5 ? 0.55 : 0.0;
			return rail;
		}
		if (vacant && vk < 0.6) {
			// whitewashed glass, brushed on unevenly
			float br = wall_noise(vec2(c.m.x * 2.5, py * 0.6) + si * 7.0);
			return flat_surf(vec3(0.78, 0.78, 0.74) * (0.78 + 0.25 * br) * (0.9 + 0.1 * wall_noise(c.m * 12.0)), 0.75);
		}
		if (vacant && vk < 0.8) {
			// brown paper taped inside the glass, sheet by sheet
			vec2 sh = vec2(c.m.x / 0.9, py / 1.2);
			float sheet = hash(floor(sh) + si);
			vec3 pc = vec3(0.55, 0.43, 0.3) * (0.85 + 0.25 * sheet);
			if (min(fract(sh.x), fract(sh.y)) < 0.03) pc *= 0.75;   // the overlaps
			return flat_surf(pc * (0.9 + 0.1 * wall_noise(c.m * 20.0)), 0.85);
		}
		if (sty == 2 && !vacant && py > 1.0 && py < top_g - 0.2) {
			// the bodega's window: posters and price cards stuck inside the glass
			vec2 pc = vec2(sx / 0.55, (py - 1.0) / 0.7);
			float ph = hash(floor(pc) + si * 3.1 + c.seed);
			vec2 pf = fract(pc);
			if (ph > 0.55 && pf.x > 0.08 && pf.x < 0.92 && pf.y > 0.06 && pf.y < 0.94) {
				vec3 pcol = ph > 0.85 ? vec3(0.8, 0.12, 0.08) : (ph > 0.75 ? vec3(0.9, 0.75, 0.1) : (ph > 0.65 ? vec3(0.85, 0.85, 0.82) : vec3(0.1, 0.3, 0.6)));
				if (abs(pf.y - 0.6) < 0.08 || abs(pf.y - 0.35) < 0.04) pcol = mix(pcol, vec3(0.95), 0.6);   // the print
				return flat_surf(pcol, 0.6);
			}
		}
		if (sty == 3 && !vacant && py > rh && py < rh + 0.55 && abs(sx) < sb * 0.5 - 0.48 && hash(vec2(si * 6.1, c.seed * 53.0)) < 0.5) {
			// a half curtain on a brass rod, gathered in folds
			if (abs(py - rh - 0.55) < 0.015) { Surf s = flat_surf(vec3(0.6, 0.45, 0.2), 0.3); s.metal = 0.8; return s; }
			return flat_surf(vec3(0.75, 0.72, 0.64) * (0.85 + 0.15 * sin(sx * 45.0)), 0.8);
		}
		bool lit = hash(vec2(si, c.seed)) < 0.85 && !vacant;
		Surf s = flat_surf(c.FD.rgb * 0.15, 0.04);
		s.spec = 0.5;   // plate glass: the street caught faintly over the interior (SSR and the probe)
		if (vacant) {
			// an empty unit seen through clean glass: bare walls, a concrete floor, nothing on it
			float t = 6.0 / c.d.z;
			vec3 pb = vec3(g, 0.0) + c.d * min(t, (c.d.y < 0.0 ? -g.y / c.d.y : 99.0));
			vec3 bare = pb.y < 0.02 ? vec3(0.3, 0.3, 0.29) : vec3(0.42, 0.41, 0.39);
			s.emi = bare * exp(-t * 0.12) * (1.0 - c.fres * 0.8) * 0.45;
			return s;
		}
		// a layer 0.6 m behind the glass: a boutique's mannequins, a dry cleaner's bagged garments
		if ((trade == 5 || trade == 3) && py > rh) {
			float zl = 0.6;
			vec2 lp = vec2(sx, py) + c.d.xy / c.d.z * zl;
			if (trade == 5) {
				float mx = fract(lp.x / 1.4 + si * 0.3) * 1.4 - 0.7;
				float mh = hash(vec2(floor(lp.x / 1.4 + si * 0.3), si));
				bool fig = (length(vec2(mx, (lp.y - 1.68) * 0.85)) < 0.1)                                 // the head
					|| (lp.y > 0.95 && lp.y < 1.55 && abs(mx) < 0.17 - 0.06 * smoothstep(1.2, 0.95, lp.y))   // the torso
					|| (lp.y > 0.35 && lp.y < 0.95 && abs(mx) < 0.2 + 0.08 * (0.95 - lp.y))                 // the dress or coat
					|| (lp.y < 0.35 && abs(mx) < 0.015);                                                      // the stand
				if (fig && mh > 0.25) {
					vec3 cl = vec3(hash(vec2(mh, 1.0)), hash(vec2(mh, 2.0)), hash(vec2(mh, 3.0))) * 0.5;
					vec3 fcol = lp.y > 1.55 ? vec3(0.85, 0.83, 0.8) : cl;
					Surf s = flat_surf(c.FD.rgb * 0.1, 0.05); s.spec = 0.3; s.emi = fcol * 0.8 * (1.0 - c.fres * 0.8); return s;
				}
			} else if (lp.y > 1.0 && lp.y < 2.2) {
				float bx = fract(lp.x / 0.12);
				vec3 bag = vec3(0.7, 0.72, 0.74) * (0.8 + 0.2 * hash(vec2(floor(lp.x / 0.12), 1.0)));
				if (abs(lp.y - 2.15) < 0.02) bag = vec3(0.3);   // the rail
				if (bx > 0.1) { Surf s = flat_surf(c.FD.rgb * 0.1, 0.05); s.spec = 0.4; s.emi = bag * 0.7 * (1.0 - c.fres * 0.8); return s; }
			}
		}
		if (trade == 4 && py > top_g - 0.95 && py < top_g - 0.25 && abs(sx) < 0.35) {
			// a pharmacy's green cross, lit, hung in the window
			vec2 cp = vec2(sx, py - (top_g - 0.6));
			if ((abs(cp.x) < 0.1 && abs(cp.y) < 0.3) || (abs(cp.y) < 0.1 && abs(cp.x) < 0.3)) { Surf s = flat_surf(vec3(0.05, 0.5, 0.15), 0.4); s.emi = vec3(0.05, 0.6, 0.15) * 0.8; return s; }
		}
		vec3 inside = shop_inside(vec2(g.x, g.y), c.d, sb, fitout, fr, lit);
		// The head and jambs shade the perimeter of display glazing.
		float reveal = min(top_g - py, sb * 0.5 - 0.42 - abs(sx));
		float exposure = smoothstep(0.04, 0.30, reveal);
		s.alb *= mix(0.58, 1.0, exposure);
		s.emi = inside * (1.0 - c.fres * 0.8) * mix(0.58, 0.90, exposure);
		return s;
	}
	if (c.gk == G_LOADING) {
		// a loading front: dock-high doors (the floor 1.2 m up at a truck's bed) in bays of ~4.6 m
		float lb = 4.6;
		float ln = max(1.0, floor(c.len / lb));
		float lbb = c.len / ln;
		float li = floor(c.m.x / lbb);
		float lx = (fract(c.m.x / lbb) - 0.5) * lbb;
		float ax = abs(lx);
		// Trade Court pairs each front office with one drive-in. Reserve the
		// final bay so a partial group never gets an orphan office or door.
		bool flex = abs(c.door_at + 4.0) < 0.5;
		bool occupied = c.door_at < -1.5 ? mod(li,3.0) != 0.0 : hash(vec2(li,c.seed*7.0)) < 0.55;
		if (flex) occupied = mod(li,3.0) == 1.0;
		bool dock = occupied && li > 0.0 && li < ln - 1.0;
		float dtop = min(4.0, fh - 0.45);
		// See World._freight_code. -4 denotes drive-in suites, -5/-6 a distribution office.
		bool suite = flex && mod(li, 3.0) == 0.0 && li < ln - 2.0;
		bool dispatch = c.door_at < -4.5 && li == 0.0 && ln >= 3.0;
		if ((suite || dispatch) && ax < 1.96 && py < 2.98) {
			// Glazed entrance with sidelights, transom and a kick plate.
			if (ax > 1.87 || abs(ax - 0.59) < 0.05 || abs(py - 2.30) < 0.06 || py > 2.88 || py < (ax < 0.59 ? 0.17 : 0.56))
				return flat_surf(c.frame, 0.43);
			Surf pane = flat_surf(c.FD.rgb * (ax < 0.59 ? 0.39 : 0.57), 0.14);
			pane.spec = 0.65;
			return pane;
		}
		float DH = c.door_at < -2.5 && c.door_at > -5.5 ? 0.15 : 1.2;   // grade-level roll-up or dock-high
		if (dock) {
			// Order one door specification per building. Only use and wear
			// vary by bay. Grade-level doors have no truck seals.
			bool shelter = DH > 1.0 && hash(vec2(2.3, c.seed * 11.0)) < 0.35;
			float dk = hash(vec2(li * 3.7, c.seed * 13.0));
			bool open = dk < 0.1;
			float raised = dk < 0.22 && !open ? 0.5 + 1.2 * fract(dk * 37.0) : 0.0;   // a door left part way up
			vec3 doorc = mix(vec3(0.62, 0.63, 0.62), c.accent * 1.5, step(0.5, fract(c.seed * 5.3)) * 0.7);
			// the opening: the roll door, or the warehouse behind it
			if (ax < 1.7 && py > DH && py < dtop) {
				float db = DH + raised;
				if (open || py < db) {
					// inside: racking going back into the dark, pallets on the floor
					float zd = 3.0;
					vec2 g = vec2(lx, py - DH) + c.d.xy / c.d.z * zd;
					vec3 col = vec3(0.07, 0.07, 0.065);
					if (g.y > 0.0 && g.y < 6.0) {
						float rx = fract(g.x / 2.7);
						if (rx < 0.04) col = vec3(0.1, 0.2, 0.45) * 0.6;                                    // the uprights
						else if (fract(g.y / 1.5) < 0.07) col = vec3(0.75, 0.35, 0.08) * 0.55;              // the beams
						else if (fract(g.y / 1.5) < 0.6 && hash(floor(vec2(g.x / 0.9, g.y / 1.5))) < 0.7)
							col = vec3(0.45, 0.34, 0.22) * (0.4 + 0.25 * hash(floor(vec2(g.x / 0.9, g.y / 1.5)) + 3.0));   // cartons
					}
					float fall = exp(-max(0.0, py - DH) * 0.15);
					Surf s = flat_surf(col * fall, 0.8); s.emi = col * 0.25; return s;
				}
				// the roll door: a rubber seal along its foot, a bottom bar, the guides either side,
				// and ribbed slats every 9 cm, each with a lit top edge and a dark joint under it
				if (py < db + 0.06) return flat_surf(vec3(0.04), 0.7);
				if (py < db + 0.18) { Surf s = flat_surf(vec3(0.5, 0.51, 0.52) * (py > db + 0.15 ? 1.25 : 1.0), 0.35); s.metal = 0.8; return s; }
				if (ax > 1.56) {
					Surf s = flat_surf(vec3(0.28, 0.29, 0.3) * (ax < 1.6 ? 1.5 : (ax > 1.66 ? 0.6 : 1.0)), 0.45); s.metal = 0.7;
					return s;
				}
				float vp = py - raised - DH;
				float sp = fract(vp / 0.09);
				Surf s = flat_surf(texture(tex_shutter, vec2(lx / 3.4, -(py - raised) / 3.4)).rgb * doorc, 0.45);
				s.metal = 0.5;
				// Fade the nine-centimetre relief before it becomes a striped pattern.
				s.alb *= mix(0.98, sp < 0.1 ? 0.45 : (sp > 0.82 ? 1.3 : 0.92 + 0.1 * sp), c.aa);
				s.nm = vec3(0.5, clamp(0.5 + 0.38 * c.aa * cos(sp * 6.2832), 0.0, 1.0), 1.0);
				s.alb *= 0.9 + 0.15 * wall_noise(vec2(lx * 0.8, py * 0.5) + li * 5.0);   // dented, dirtier low down
				if (vp < 0.8) s.alb *= 0.8 + 0.25 * vp;
				if (hash(vec2(1.0, c.seed * 17.0)) < 0.6 && vp > 1.35 && vp < 1.6 && abs(fract(lx / 0.68) - 0.5) < 0.38) { s.alb = vec3(0.04, 0.05, 0.06); s.rough = 0.1; s.metal = 0.0; s.spec = 0.6; }
				s.alb *= 0.85 + 0.15 * smoothstep(dtop, dtop - 0.4, py);   // in the head's shadow at the top
				return s;
			}
			// a dock shelter: black vinyl pads round the opening, a yellow guide line down each side
			if (shelter && ax < 2.05 && py > DH - 0.1 && py < dtop + 0.35) {
				vec3 vc = vec3(0.045, 0.045, 0.05) * (0.85 + 0.15 * step(0.5, fract(c.m.y * 3.0)));
				if (ax > 1.7 && ax < 1.78 && py < dtop - 0.2) vc = vec3(0.8, 0.65, 0.1);
				return flat_surf(vc, 0.75);
			}
			// steel jamb guards, painted safety yellow (scuffed where trucks have backed in)
			if (ax > 1.7 && ax < 1.84 && py > DH && py < dtop + 0.08) {
				vec3 gc = vec3(0.82, 0.66, 0.12) * (0.75 + 0.25 * wall_noise(c.m * vec2(4.0, 1.5)));
				if (py < DH + 1.2 && wall_noise(c.m * vec2(9.0, 3.0)) > 0.62) gc = vec3(0.3, 0.27, 0.22);
				Surf s = flat_surf(gc, 0.6); s.metal = 0.3; return s;
			}
			if (ax < 1.9 && py > dtop - 0.02 && py < dtop + 0.42) {
				// the hood: the steel box the curtain rolls up into, its lip lit, its foot in shadow
				Surf s = flat_surf(mix(vec3(0.5, 0.51, 0.5), doorc, 0.4) * (py > dtop + 0.38 ? 1.3 : (py < dtop + 0.05 ? 0.4 : 0.95 + 0.1 * wall_noise(c.m * 3.0))), 0.4);
				s.metal = 0.7;
				if (ax > 1.86) s.alb *= 0.6;   // its end plates
				return s;
			}
			if (ax < 1.9 && py > dtop + 0.42 && py < dtop + 0.6) return flat_surf(S.alb * 0.6, 0.8);   // the hood's shadow on the wall
			// the bay's number, stencilled white on a black plate over the hood
			vec2 np = vec2(lx, py - dtop - 0.85);
			if (abs(np.x) < 0.3 && abs(np.y) < 0.2 && fh - dtop > 1.1) {
				float num = li + 1.0;
				vec2 q2 = vec2((np.x < 0.0 ? np.x + 0.13 : np.x - 0.13) / 0.1, np.y / 0.16);
				if (num < 10.0) q2 = vec2(np.x / 0.11, np.y / 0.16);
				float dg = num < 10.0 ? num : (np.x < 0.0 ? floor(num / 10.0) : mod(num, 10.0));
				bool on = seg7(q2, int(dg)) && abs(q2.x) < 1.0;
				return flat_surf(on ? vec3(0.88) : vec3(0.05), 0.6);
			}
			// a dock light on a swing arm beside the door: the hood, a warm lamp
			vec2 lp = vec2(lx - 2.05, py - (dtop - 0.1));
			if (lx > 0.0 && abs(lp.x) < 0.12 && lp.y > -0.1 && lp.y < 0.06) {
				Surf s = flat_surf(vec3(0.15, 0.2, 0.17), 0.5); s.metal = 0.6;
				if (lp.y < -0.06 && abs(lp.x) < 0.08) s.emi = vec3(1.2, 1.0, 0.7) * 0.6;
				return s;
			}
			if (lx > 0.0 && abs(lp.x + 0.0) < 0.015 && lp.y > 0.06 && lp.y < 0.35) return flat_surf(vec3(0.1), 0.5);   // its arm
			if (py < DH) {
				// the dock face: rubber bumpers either side, the leveler's steel lip, a yellow edge
				if (ax > 1.1 && ax < 1.42 && py > 0.72 && py < 1.12) {
					// the bumpers: laminated rubber, the faces worn grey where tailgates strike
					float wear = smoothstep(0.4, 0.8, wall_noise(vec2(lx * 9.0, py * 14.0) + li));
					return flat_surf(mix(vec3(0.035), vec3(0.16, 0.155, 0.15), wear * 0.7) * (fract(py / 0.05) < 0.2 ? 0.6 : 1.0), 0.85);
				}
				if (ax < 1.1 && py > 1.08) { Surf s = flat_surf(vec3(0.3, 0.31, 0.31), 0.45); s.metal = 0.8; if (fract(lx / 0.06) < 0.3) s.alb *= 0.7; return s; }
				if (py > 1.13) return flat_surf(vec3(0.82, 0.66, 0.12), 0.6);
				float scuff = smoothstep(0.6, 0.85, wall_noise(vec2(lx * 4.0, py * 10.0) + li * 3.0)) * step(ax, 1.5) * step(0.35, py);
				// rust and grease run down from the leveler's lip; black rubber smeared round the bumpers
				float stain = ax < 1.2 ? smoothstep(0.45, 0.75, wall_noise(vec2(lx * 7.0, py * 0.6) + li * 2.0)) * smoothstep(0.2, 1.05, py) : 0.0;
				float tyre = smoothstep(0.55, 0.9, wall_noise(vec2(lx * 3.0, py * 11.0) + li * 7.0)) * step(0.95, ax) * step(ax, 1.7) * step(0.55, py);
				vec3 dc = vec3(0.36, 0.35, 0.33) * (0.9 + 0.15 * wall_noise(c.m * 5.0)) * (1.0 - 0.25 * scuff) * (py < 0.15 ? 0.7 : 1.0);
				dc = mix(dc, vec3(0.22, 0.15, 0.09), stain * 0.6);
				dc = mix(dc, vec3(0.05), tyre * 0.7);
				return flat_surf(dc, 0.9);
			}
			return S;
		}
		// the end bays: the plant's office, with the storey's own windows (handed back to storey())
		if (li == 0.0 || li == ln - 1.0) { Surf n = S; n.alb = vec3(-1.0); return n; }
		// between the docks: glass-block clerestories that light the floor and keep the street out
		// (only in a masonry or concrete wall: a metal or glass skin carries its own glazing on)
		bool solid_wall = c.kind == K_MILL || c.kind == K_DAYLIGHT || c.kind == K_PRECAST || c.kind == K_BRICK || c.kind == K_STONE || c.kind == K_ROMAN || c.kind == K_BRUTAL;
		if (!solid_wall && py >= DH) { Surf n = S; n.alb = vec3(-1.0); return n; }
		if (solid_wall && py > 2.5 && py < min(3.7, fh - 0.4) && ax < lbb * 0.3) {
			vec2 gb = vec2(lx, py) / 0.2;
			vec2 gf = fract(gb);
			if (min(gf.x, gf.y) < 0.1 || ax > lbb * 0.3 - 0.06 || py < 2.56 || py > min(3.7, fh - 0.4) - 0.06) return flat_surf(vec3(0.42, 0.41, 0.38) * (1.0 - 0.3 * c.wear), 0.85);   // mortar and frame, grimed
			float rip = 0.5 + 0.5 * sin(gf.x * 12.0) * sin(gf.y * 12.0);
			vec2 cg = gf - 0.5;
			Surf s = flat_surf(mix(vec3(0.16, 0.2, 0.2), vec3(0.36, 0.42, 0.4), rip) * (0.75 + 0.35 * hash(floor(gb))) * (1.0 - 0.6 * dot(cg, cg)), 0.12);
			s.spec = 0.6; s.emi = vec3(0.05, 0.06, 0.055) * rip;
			return s;
		}
		if (solid_wall && py > 2.44 && py < 2.5 && ax < lbb * 0.3 + 0.05) return flat_surf(c.tr * 0.9, 0.7);   // the sill
		if (py < DH && li > 0.0 && li < ln - 1.0) {   // the dock platform runs on under the bays between the doors
			if (py > 1.13) return flat_surf(vec3(0.82, 0.66, 0.12) * 0.9, 0.6);
			return flat_surf(vec3(0.36, 0.35, 0.33) * (0.9 + 0.15 * wall_noise(c.m * 5.0)) * (py < 0.15 ? 0.7 : 1.0), 0.9);
		}
		return S;   // other bays: the floor above's windows carry on
	}
	if (c.gk == G_LOBBY && (c.kind == K_STONE || c.kind == K_DECO || c.kind == K_TERRA || c.kind == K_ROMAN)) return grand_lobby(c, S, py, fh);
	if (c.gk == G_LOBBY || c.gk == G_DOOR) {
		// a walk-up's front door stands at the top of a stoop (four 17 cm risers, kit part "stoop")
		bool stoop = c.gk == G_DOOR && STOOP_KIND(c.kind);
		float sh = stoop ? STOOP_H : 0.0;
		float dw = c.gk == G_LOBBY ? 2.6 : 0.62;
		float dh = c.gk == G_LOBBY ? min(fh * 0.86, 3.4) : min(2.75, fh - sh - 0.55);
		float dx = c.m.x - c.door_at;
		float py0 = py;
		py -= sh;
		if (c.door_at >= 0.0 && abs(dx) < dw + 0.4 && py0 < dh + sh + 0.7) {
			vec2 q = vec2(dx, py);
			// the surround: a moulded stone frame round a front door, a metal frame round a lobby
			if (abs(dx) > dw || py > dh || py < 0.0) {
				if (c.gk == G_DOOR) {
					if (py < 0.0) return flat_surf(c.tr * 0.8, 0.85);   // the plinth behind the stoop
					// a pediment on grand fronts; otherwise a flat hood on two little brackets
					if (c.lint == L_PED && py > dh + 0.28 && py < dh + 0.28 + 0.5 * (1.0 - abs(dx) / (dw + 0.4))) return flat_surf(c.tr * (py > dh + 0.2 + 0.5 * (1.0 - abs(dx) / (dw + 0.4)) ? 1.12 : 1.0), 0.7);
					if (py > dh + 0.18 && py < dh + 0.32) return flat_surf(c.tr * (py < dh + 0.21 ? 0.5 : (py > dh + 0.29 ? 1.15 : 1.0)), 0.7);   // the hood: lit top, dark underside
					if (py > dh + 0.32) return S;
					if (py > dh && abs(abs(dx) - dw - 0.2) < 0.08) return flat_surf(c.tr * 0.85, 0.7);   // the brackets
					if (py > dh && py < dh + 0.18) return flat_surf(c.tr * 0.7, 0.8);   // the frieze, shaded by the hood
					if (abs(dx) > dw + 0.32) {
						// the intercom panel beside the door: brushed steel, a speaker grille, the buttons
						vec2 ip = vec2(abs(dx) - dw - 0.52, py - 1.35);
						if (dx > 0.0 && abs(ip.x) < 0.09 && abs(ip.y) < 0.17) {
							Surf s = flat_surf(vec3(0.55, 0.56, 0.57), 0.35); s.metal = 0.8;
							if (ip.y > 0.06 && fract(ip.x * 60.0) < 0.4) s.alb *= 0.4;   // the grille
							if (ip.y < 0.02 && abs(fract(ip.y / 0.045) - 0.5) < 0.22 && abs(ip.x) < 0.05) s.alb = vec3(0.15);   // buttons
							if (abs(ip.x) > 0.08 || abs(ip.y) > 0.16) s.alb *= 0.6;
							return s;
						}
						return S;
					}
					// the architrave: three fasciae stepping back, the innermost in shade
					float ad = max(abs(dx) - dw, py - dh);
					float k = ad < 0.06 ? 0.55 : (ad < 0.16 ? 0.9 : (ad < 0.19 ? 0.7 : 1.05));
					if (abs(abs(dx) - dw - 0.33) < 0.02 && py < dh) k *= 0.75;   // its shadow on the brick
					return flat_surf(c.tr * k, 0.7);
				}
				Surf s = flat_surf(masonry ? c.tr * 0.85 : c.frame, 0.4);
				if (py > dh + 0.15 && py < dh + 0.55 && abs(dx) < 1.2 && fract(dx * 2.5) < 0.6) {   // the street number
					s.alb = vec3(0.85, 0.75, 0.5); s.metal = 0.8; s.rough = 0.3;
				}
				return s;
			}
			vec2 g = q + c.d.xy / c.d.z * 0.35;
			if (abs(g.x) > dw || g.y > dh) return flat_surf(c.wall * (g.y > dh ? 0.3 : 0.45), 0.8);   // the door's reveal, the head darkest
			if (c.gk == G_DOOR) {
				// a panelled door (a pair on a wide stoop), the upper panels glazed, a transom light above
				float tz = dh - 0.5;
				// Federal fanlight, Queen Anne leaded glass and paired brownstone doors.
				if (c.kind == K_BRICK && !c.revival && g.y > tz) {
					vec2 fan = vec2(g.x / dw, (g.y - tz) / 0.5);
					if (length(fan) > 0.91 || fan.y < 0.08 || abs(sin(6.0 * atan(fan.y,fan.x))) < 0.09) return flat_surf(c.tr,0.5);
					return flat_surf(c.FD.rgb,0.12);
				}
				if (c.kind == K_ROMAN && g.y > tz) {
					vec2 pane = vec2(g.x,g.y-tz)*4.0;
					float lead = abs(fract(pane.x+pane.y)-0.5)+abs(fract(pane.x-pane.y)-0.5);
					return flat_surf(lead < 0.44 ? c.accent : (lead < 0.54 ? c.frame : c.tr*0.6),0.23);
				}
				if (c.kind == K_STONE && abs(g.x)<0.035 && g.y<tz) return flat_surf(c.frame*0.6,0.65);
				if (g.y > tz) {
					if (abs(g.y - tz) < 0.05 || abs(g.x) > dw - 0.05 || g.y > dh - 0.05) return flat_surf(c.frame * 1.2 + 0.05, 0.5);
					if (abs(fract(g.x / (dw * 0.5)) - 0.5) > 0.46) return flat_surf(c.frame * 1.2 + 0.05, 0.5);   // the transom's bars
					Surf s = flat_surf(c.FD.rgb * 0.3, 0.05); s.spec = 0.5;
					s.emi = vec3(1.0, 0.8, 0.5) * 0.08 * step(0.3, c.seed);   // the hall light behind it
					// the house number gilded on the transom glass, centred
					vec2 tq = vec2(g.x / 0.11, (g.y - tz - 0.25) / 0.17);
					if (abs(tq.y) < 1.0 && abs(tq.x) < 2.0) {
						float num = 100.0 + floor(hash(vec2(c.seed, 77.0)) * 800.0);
						float di = clamp(floor(tq.x + 1.5), 0.0, 2.0);
						int dd = int(mod(floor(num / pow(10.0, 2.0 - di)), 10.0));
						vec2 q2 = vec2((fract(tq.x + 1.5) - 0.5) / 0.32, tq.y / 0.85);
						int segs = dd == 0 ? 63 : (dd == 1 ? 6 : (dd == 2 ? 91 : (dd == 3 ? 79 : (dd == 4 ? 102 : (dd == 5 ? 109 : (dd == 6 ? 125 : (dd == 7 ? 7 : (dd == 8 ? 127 : 111))))))));
						float tw = 0.2;
						bool hz = abs(q2.x) < 0.6, vl = abs(q2.x + 0.6) < tw, vr = abs(q2.x - 0.6) < tw;
						bool on = ((segs & 1) != 0 && hz && abs(q2.y - 0.9) < tw) || ((segs & 64) != 0 && hz && abs(q2.y) < tw) || ((segs & 8) != 0 && hz && abs(q2.y + 0.9) < tw)
							|| ((segs & 2) != 0 && vr && q2.y > 0.0 && q2.y < 0.9) || ((segs & 4) != 0 && vr && q2.y < 0.0 && q2.y > -0.9)
							|| ((segs & 32) != 0 && vl && q2.y > 0.0 && q2.y < 0.9) || ((segs & 16) != 0 && vl && q2.y < 0.0 && q2.y > -0.9);
						if (on && abs(tq.x) < 1.5) { s.alb = vec3(0.8, 0.6, 0.25); s.metal = 0.9; s.rough = 0.25; s.emi = vec3(0.0); }
					}
					return s;
				}
				vec3 dc = c.accent;
				bool pair = stoop && c.seed > 0.5;
				float lx = pair ? abs(abs(g.x) - dw * 0.5) : abs(g.x);
				float lw = pair ? dw * 0.5 : dw;
				Surf s = flat_surf(dc, 0.45);
				if (pair && abs(g.x) < 0.015) s.alb *= 0.4;   // the meeting stiles
				// stiles and rails, the panels sunk with a shaded top edge and a lit bottom one
				float rl = mod(g.y, tz * 0.5);
				bool panel = lx < lw - 0.14 && rl > 0.12 && rl < tz * 0.5 - 0.1;
				if (panel) {
					s.alb *= rl > tz * 0.5 - 0.13 ? 0.6 : (rl < 0.15 ? 1.15 : 0.88);
					if (abs(lx) < lw - 0.16 && g.y > tz * 0.5 && rl > 0.15 && rl < tz * 0.5 - 0.13) { s.alb = c.FD.rgb * 0.2; s.rough = 0.05; s.spec = 0.5; }   // glass in the upper panels
				}
				if (abs(g.x - (pair ? 0.06 : dw - 0.1)) < 0.025 && abs(g.y - 1.0) < 0.04) { s.alb = vec3(0.6, 0.5, 0.25); s.metal = 0.9; s.rough = 0.3; }   // the knob
				if (g.y < 0.25 && g.y > 0.03 && lx < lw - 0.03) { s.alb = vec3(0.55, 0.42, 0.2) * (0.85 + 0.2 * wall_noise(g * 30.0)); s.metal = 0.9; s.rough = 0.35; }   // the brass kick plate
				return s;
			}
			// the lobby: bright, a stone floor, a desk; doors in the glass
			bool fr = abs(fract((g.x + dw) / 1.3) - 0.5) > 0.47 || g.y < 0.08 || abs(g.y - 2.4) < 0.05;
			if (fr) return flat_surf(c.frame * 1.3, 0.3);
			Surf s = flat_surf(c.FD.rgb * 0.25, 0.04); s.metal = 0.1;
			vec3 inside = room(vec2(g.x, g.y), c.d, dw * 2.0, dh, 10.0, 0.95, true, true) * vec3(1.1, 1.0, 0.85);
			s.emi = inside * (1.0 - c.fres * 0.8) * 0.6;
			return s;
		}
		if (c.gk == G_LOBBY && !masonry) {
			// the rest of a glass tower's base: tall glass, deep mullions
			float mu = 3.0;
			float lx = (fract(c.m.x / mu) - 0.5) * mu;
			if (abs(lx) > mu * 0.5 - 0.08 || py < 0.1 || py > fh - 0.3) return flat_surf(c.frame, 0.35);
			Surf s = flat_surf(c.FD.rgb * 0.25, 0.04); s.metal = 0.1;
			vec2 g = vec2(lx, py) + c.d.xy / c.d.z * 0.2;
			s.emi = room(g, c.d, mu, fh, 9.0, c.r, true, true) * (1.0 - c.fres * 0.8) * 0.35;
			return s;
		}
		if (c.gk == G_LOBBY) {
			// an office or bank's base: polished granite, tall recessed windows between pilasters,
			// a plinth at the foot and a band at the top
			float pb = 3.6;
			float pn = max(1.0, floor(c.len / pb));
			float pw = c.len / pn;
			float lx = (fract(c.m.x / pw) - 0.5) * pw;
			vec3 granite = mix(vec3(0.16, 0.15, 0.15), c.tr * 0.55, 0.35) * (0.9 + 0.2 * wall_noise(c.m * 6.0));
			float wy0 = 0.75, wy1 = fh * 0.86;
			float whw = pw * 0.5 - 0.45;
			if (py < 0.45 || py > fh - 0.25) return flat_surf(granite * (py < 0.45 ? 0.8 : 1.15), 0.25);
			if (abs(lx) > whw) {
				Surf s = flat_surf(granite * (abs(abs(lx) - whw) < 0.05 ? 0.55 : 1.0), 0.2);
				s.spec = 0.7;
				return s;
			}
			if (py < wy0) return flat_surf(granite * 0.85, 0.2);
			vec2 g = vec2(lx, py) + c.d.xy / c.d.z * 0.3;
			if (abs(g.x) > whw || g.y > wy1 || g.y < wy0) return flat_surf(granite * 0.45, 0.4);   // the reveal
			if (py > wy1) return flat_surf(granite * 1.05, 0.2);
			if (abs(g.x) > whw - 0.06 || abs(g.y - (wy0 + (wy1 - wy0) * 0.72)) < 0.04 || abs(g.x) < 0.03) return flat_surf(vec3(0.12, 0.12, 0.11), 0.35);
			Surf s = flat_surf(c.FD.rgb * 0.22, 0.04);
			s.spec = 0.35;
			s.emi = room(g, c.d, pw, fh, 8.0, c.r, true, true) * (1.0 - c.fres * 0.8) * 0.45;
			return s;
		}
	}
	S.alb.r = -1.0;   // not handled: the caller draws an ordinary storey
	return S;
}

bool bronze_wall(Ctx c) {
	return c.kind == K_CURTAIN && abs(c.pier - 0.31) < 0.001;
}

// Fraction of a pixel inside a strip. Integrating both edges keeps a
// sub-pixel gasket from widening as the camera pulls back.
float strip_coverage(float x, float half_width, float pixel) {
	return clamp((half_width - x) / pixel + 0.5, 0.0, 1.0)
		- clamp((-half_width - x) / pixel + 0.5, 0.0, 1.0);
}

// How much of the day's light falls on a spot of a window's sash or on the cloth behind it, `spot` metres from the middle of a
// hole that reaches `open` metres to each side, `deep` metres behind the wall: the stone over the hole and the jamb on the sun's
// side throw their shade on it. That is the black line under every lintel. Where no sun falls only the head is darker. `afar`: a
// pixel may hold the whole hole, and then gets the mean.
float hole_light(vec2 spot, vec2 open, float deep, vec3 sun, vec2 pixel, bool afar) {
	if (sun.z < 0.04) return mix(0.60, 1.0, clamp((open.y - spot.y)/(0.15 + 2.0*deep), 0.0, 1.0));
	vec2 line = deep*vec2(abs(sun.x), max(sun.y, 0.0))/sun.z;
	vec2 lit = clamp((vec2(open.x - sign(sun.x)*spot.x, open.y - spot.y) - line)/max(pixel, vec2(0.01)) + 0.5, 0.0, 1.0);
	if (afar) {
		open = max(open, vec2(0.05));
		lit = mix(lit, clamp(1.0 - 0.5*line/open, 0.0, 1.0), smoothstep(vec2(0.8), vec2(1.8), pixel/open));
	}
	return mix(0.40, 1.0, lit.x*lit.y);
}

Surf clad(Surf s, float cover, vec3 paint, vec2 slope, float polish) {
	s.alb = mix(s.alb, paint, cover);
	s.metal = mix(s.metal, 0.68, cover);
	s.spec = mix(s.spec, 0.54, cover);
	s.emi *= 1.0 - cover;
	s.glass *= 1.0 - cover;
	s.panel *= 1.0 - cover;
	s.rough = mix(s.rough, polish, cover);
	s.nm.xy = mix(s.nm.xy, vec2(0.5) + slope, cover);
	return s;
}

// Concealed spandrel shadow box. The face of the vertical pressure cap
// carries two brass lips. Only the narrow glazing beads catch the light.
Surf bronze_detail(Ctx c, Surf s, float pixel) {
	float x = (fract(c.m.x/c.FD.w + 0.5) - 0.5) * c.FD.w;
	float head = c.py - 0.29 * c.fh;
	float joint = min(c.py,c.fh-c.py);
	float resolved = 1.0 - smoothstep(0.3,0.85,pixel/c.FD.w);
	float shade = 1.0 - smoothstep(-0.5*pixel,0.5*pixel,head);
	float recess = 0.64 + 0.36*smoothstep(0.0,0.19,min(abs(head),abs(x)));
	vec3 backing = mix(c.frame,c.FD.rgb,0.36)*0.43*recess;
	float box = mix(0.29,shade,resolved);
	s.alb = mix(s.alb,backing,box);
	s.emi *= 1.0-box;
	s.glass *= 1.0-box;
	s.panel *= 1.0-box;
	s.rough = mix(s.rough,0.21,box);
	s.metal = mix(s.metal,0.44,box);
	float cap = max(strip_coverage(x,0.058,pixel),strip_coverage(joint,0.046,pixel));
	s = clad(s,cap*resolved,c.frame,vec2(0.0),0.34);
	float bead = strip_coverage(x+0.048,0.010,pixel)+strip_coverage(x-0.048,0.010,pixel);
	float sill = strip_coverage(head,0.012,pixel);
	return clad(s,max(bead,sill)*resolved,c.accent,vec2(sign(x)*0.075,0.0)*bead,0.24);
}

// Folded stainless covers on a four-storey brace. Distances are measured
// perpendicular to the two diagonals in metres, even on narrow elevations.
Surf lattice_detail(Ctx c, Surf s, float pixel) {
	float pitch = c.len / max(1.0,round(c.len/18.24));
	// Fitted tiers carry a local transfer elevation. The stock city and
	// fixed landmark materials retain the continuous grade datum.
	float origin = fract(v_c0.y)*4096.0;
	float rise = 4.0*c.fh;
	if (origin>0.0 && c.top>origin) {
		float height = c.top-origin;
		rise = height/max(1.0,floor(height/rise+0.5));
	}
	float slope = pitch/(2.0*rise);
	float scale = inversesqrt(1.0+slope*slope);
	float spacing = pitch*scale;
	vec2 plane = vec2(c.m.x) + vec2(slope,-slope)*(c.m.y-origin);
	vec2 gap = (fract(plane/pitch+0.5)-0.5)*spacing;
	float pick = abs(gap.x) < abs(gap.y) ? 1.0 : -1.0;
	float line = pick > 0.0 ? gap.x : gap.y;
	vec2 across = vec2(1.0,slope*pick)*scale;
	float joint = max(abs(gap.x),abs(gap.y));
	float resolved = 1.0-smoothstep(0.18,0.58,pixel/spacing);
	float detail = 1.0-smoothstep(0.07,0.46,pixel);
	float node = 1.0-smoothstep(0.69-0.5*pixel,0.69+0.5*pixel,joint);
	float radius = min(0.395,spacing*0.15);
	float width = radius*(1.0+0.30*node*resolved);
	float coverage = strip_coverage(line,width,pixel);
	// A projected steel return, darker where the glass disappears behind it.
	float side = clamp(dot(c.d.xy,across)*0.27/c.d.z,-0.65,0.65);
	float rebate = strip_coverage(line-0.5*side,width+abs(side)*0.5+0.055,pixel);
	s = clad(s,rebate*resolved,c.accent*0.20,vec2(0.0),0.42);
	float bevel = smoothstep(width-0.105,width-0.025,abs(line))*detail;
	float seam = strip_coverage(joint-0.69,0.017,pixel)*resolved;
	vec3 plate = c.accent * (0.86+0.10*node*resolved-0.47*seam);
	vec2 tilt = across*sign(line)*(0.027+0.17*bevel)*(1.0-node)*detail;
	// At long range average the union of both brace families.
	float fill = 2.0*radius/spacing;
	return clad(s,mix(fill*(2.0-fill),coverage,resolved),plate,tilt,0.30-0.07*bevel);
}

// The same low-E coating from street to skyline. Reflection colour comes from
// Godot's sky, reflection probes and SSR. Keep a narrow variation in polish
// and normal so a neighbour's silhouette stays legible across adjacent panes.
Surf coated_pane(Ctx c, float resolved, float depth_scale) {
	if (photo_look.y > 0.5) {
		Surf bare = flat_surf(vec3(0.0), 0.07);
		bare.glass = 1.0;
		return bare;
	}
	float mu = c.FD.w;
	vec2 grid = vec2(c.m.x / mu, c.m.y / c.fh);
	vec2 pid = floor(grid) + c.seed * vec2(51.0, 37.0);
	vec2 tilt = vec2(hash(pid), hash(pid + 11.7)) - 0.5;
	vec2 bow = fract(grid) - 0.5;
	float coating = smoothstep(0.04, 0.34, lum(c.FD.rgb));
	// Keep the coating neutral enough to reflect low sun without a
	// blue diffuse veil. Roughness integrates the unresolved pane tilt.
	vec3 tint = c.FD.rgb * 0.46 + vec3(0.052);
	if (bronze_wall(c)) tint = c.FD.rgb * 0.73 + vec3(0.060,0.047,0.036);
	// Keep a finite GGX lobe even on resolved units. Once individual
	// panes merge, transfer the spread of their normals to roughness.
	Surf s = flat_surf(tint, mix(0.205,0.13 + 0.018 * tilt.y,resolved));
	// Float glass on a unitized curtain wall can catch a narrow sun
	// reflection on one panel while the adjacent panel misses it.
	float alignment = (c.kind == K_FINS || c.kind == K_DIAGRID || bronze_wall(c)) ? 0.011 : 0.016;
	// The slope of a pressure-loaded pane vanishes at its centre and
	// corners. The two axes share one load per panel, fixed in wall space.
	vec2 uv_panel = 2.0*bow;
	vec2 edge = 1.0-uv_panel*uv_panel;
	float load_bow = mix(-0.010,0.015,hash(pid+45.1));
	vec2 slope = uv_panel*edge.yx*vec2(1.0,min(mu/c.fh,1.0));
	vec2 normal_delta = tilt*alignment*0.64 + slope*load_bow;
	s.nm.xy += normal_delta * (0.5 * resolved / depth_scale);
	// Dielectric outer lite. Leave reflections entirely to the renderer
	// (probes, SSR or future traced rays). Only interior light uses emission.
	s.alb *= mix(0.47, 0.32, coating);
	s.metal = 0.0;
	// F0 = 0.16 * spec^2 for a dielectric. This gives 12.7–14.7%
	// normal reflectance for the coated assembly, independent of blinds.
	s.spec = mix(0.89, 0.96, coating);
	// A clear outer lite over silver backing and a low-reflectance smoked
	// unit. Apply identical optics to the resolved and filtered pane.
	if (c.clear_lite || c.smoked_lite) {
		s.alb = c.FD.rgb * (c.clear_lite ? 0.34 : 0.15);
		s.spec = c.clear_lite ? 0.98 : 0.68;
		s.nm.xy = mix(vec2(0.5), s.nm.xy, 0.52);
	}
	return s;
}

// A six-pane office suite shares a light circuit and roller setting.
// Apartments have separate curtains and lamps in each two-pane room.
// This is a visual occupancy pattern, independent of the leasing simulation.
float room_width(Ctx c) {
	return c.FD.w * (c.office_use ? 6.0 : 2.0);
}

float suite_id(Ctx c) {
	return hash(vec2(floor(c.m.x / room_width(c)) + c.seed * 91.0 + floor(c.len*10.0), c.fl + c.top));
}

bool suite_lit(Ctx c, float id) {
	return c.office_use ? c.lit_floor && id < c.occ : id < 0.52 * c.occ;
}

float shade_drop(Ctx c, float id) {
	float drop = fract(id * 13.3);
	if (c.office_use) {
		return track_drop(id,floor(c.m.x / (2.0*c.FD.w)));
	}
	return step(0.38, fract(id * 3.7)) * drop;
}

// Suppress short horizontal detail as floors shrink from 18 to 3 pixels.
// Vertical joints stay independently filtered by their horizontal footprint.
float slab_filter(Ctx c, float dy) {
	return smoothstep(0.055,0.32,dy/c.fh);
}

// Adjacent stacked offices share the same depth of backing. Preserve that
// larger scale change when the individual shades become subpixel.
float backing_gain(Ctx c, float dx) {
	float width = 2.0*c.b;
	float stack = hash(vec2(floor(c.m.x/width)+c.seed*19.0,c.len));
	return 1.0 + (stack-0.5)*0.26*(1.0-smoothstep(0.3,0.7,dx/width));
}

vec3 transmitted(Ctx c, vec3 inside, float lit) {
	vec3 lamp = c.office_use ? vec3(0.30,0.243,0.172) : vec3(0.36,0.234,0.135);
	// The room box and roller still catch cool skylight when lamps fade.
	// Spread daylight over the same roller, desk and room samples at
	// both detail levels. Preserve the evening circuit and grazing tint.
	vec3 sky = vec3(0.085,0.098,0.112) + vec3(0.245,0.26,0.28)*c.sky_access;
	vec3 light = mix(sky, mix(vec3(0.068,0.077,0.083), lamp, lit), c.lamp_share);
	if (c.office_use) {
		float close_view = (1.0-c.lamp_share)*c.room_detail;
		light += vec3(0.17,0.155,0.145)*close_view;
	}
	// Upper sky light falls off rapidly inside a deep unlit room.
	// Shade cloth sits immediately behind the glass and stays bright.
	float deep = 1.0-smoothstep(0.10,0.42,lum(inside));
	float attenuation = 1.0-0.47*deep*(1.0-c.lamp_share);
	return light * inside * (1.0 - c.fres)*attenuation;
}

// A raised office shade is inside its pocket. Use the same rail and
// daylight response for close rooms and their filtered representation.
float shade_rail(Ctx c, float drop) {
	if (c.office_use) return c.fh - drop * (0.78*c.fh);
	return c.fh - 0.35 - drop * (c.fh - 1.0);
}

vec3 glazed_room(Ctx c, vec3 inside, float soft) {
	// Furniture and fabric share the same filtered daylight signal in
	// both detail paths. Homes keep a little more curtain contrast.
	float day = 1.0-smoothstep(0.15,0.84,c.lamp_share);
	float detail = mix(c.office_use ? 0.14 : 0.25,1.0,c.shade_detail)*(1.0-c.fres);
	float visibility = mix(1.0,detail,day)*(1.0-0.45*soft);
	float mean = c.office_use ? 0.119 : 0.168;
	return mix(vec3(mean),inside,visibility);
}

// Ray samples in front of the room box give desks and furniture parallax.
// Clip against the room so a foreground object cannot cross its partition.
vec3 suite_interior(Ctx c, vec2 g, float id, bool lit) {
	float w = room_width(c);
	vec3 inside = room(g,c.d,w,c.fh,c.office_use ? 8.5 : 5.2,id,lit,c.office_use);
	vec2 ray = c.d.xy / c.d.z;
	vec2 p = g + ray * (1.25 + fract(id*23.7));
	if (c.office_use) {
		inside *= lit ? vec3(0.69,0.64,0.55) : vec3(0.26,0.30,0.34);
		if (fract(id*13.2)<0.54) inside = partition(inside,g,ray,w,c.fh,id,lit);
	}
	if (abs(p.x) < w*0.5 && p.y > 0.0 && p.y < c.fh-0.35) {
		if (c.office_use) {
			// Desk, monitor backs and a low fabric partition.
			float spacing = 1.48 + fract(id*9.6)*0.61;
			float dx = abs(fract(p.x/spacing + fract(id*7.8))-0.5)*spacing;
			if (p.y < 0.91) inside *= 0.39;
			if (dx<0.043 && p.y>0.8 && p.y<1.13) inside=vec3(0.058);
			if (dx>spacing*0.42 && p.y<1.31) inside=mix(vec3(0.09,0.14,0.17),vec3(0.32,0.22,0.13),id);
			if (abs(p.y-0.79)<0.045) inside=vec3(0.43,0.38,0.33);
			if (fract(id*31.0)>0.31 && dx < 0.30 && abs(p.y-1.15)<0.18) inside=vec3(0.055);
			if (lit && fract(id*12.0)>0.35 && abs(p.y-c.fh+0.49)<0.045 && dx<0.52) inside+=vec3(0.8);
		} else {
			float dx = abs(p.x - (fract(id*17.9)-0.5)*w*0.57);
			if (p.y<0.98 && dx<0.77) inside*=0.34;
			if (lit && dx < 0.23 && abs(p.y-1.46)<0.17) inside=vec3(1.35,1.10,0.84);
		}
	}
	// A blind is just inside the glass and occludes the deeper furniture.
	vec2 blind = g + ray * 0.07;
	float drop = shade_drop(c,id);
	float rail = shade_rail(c,drop);
	if (!c.unobstructed && (!c.office_use || drop>0.0) && blind.y > rail) {
		float slat = 0.94 + c.aa * 0.06 * step(0.5, fract(blind.y * 12.0));
		vec3 fabric = c.office_use ? vec3(0.38,0.375,0.36) : vec3(0.62,0.61,0.57);
		// One roller behind each pair of lites. A recessed pocket at
		// the jamb, soft penumbra below the head and narrow hem bar.
		float track_w = 2.0*c.FD.w;
		float jamb = abs(fract((blind.x+0.5*w)/track_w+0.5)-0.5)*track_w;
		float gap = min(c.fh-blind.y,jamb);
		float cloth = mix(0.58,1.0,smoothstep(0.02,0.27,gap));
		cloth *= mix(0.62,1.0,smoothstep(0.022,0.065,blind.y-rail));
		float coverage = smoothstep(0.0,0.035,blind.y-rail);
		if (c.office_use) coverage *= 0.88*smoothstep(0.009,0.057,jamb);
		inside = mix(inside,fabric*slat*mix(1.0,cloth,c.room_detail),coverage);
	} else if (!c.unobstructed && !c.office_use && fract(id*8.9)>0.42 && abs(blind.x)>w*(0.28+id*0.16)) {
		inside = vec3(0.52,0.46,0.39) * (0.92+0.08*c.aa*sin(blind.x*36.0));
	}
	return inside;
}

// PW3 has three lites per bay and a rail 44 cm above the sill.
// Keep suite coordinates continuous through adjacent modules.
Surf avenue_band(Ctx facade, float dx, float dy, float far_mix) {
	Ctx c = facade;
	c.FD.w = c.b / 3.0;
	float pane_avg = smoothstep(0.32,0.72,dx/c.FD.w);
	float floor_avg = smoothstep(0.32,0.72,dy/c.fh);
	float h = c.y1-c.y0;
	float band = strip_coverage(c.py-c.y0-0.5*h,0.5*h,dy);
	band = mix(band,h/c.fh,floor_avg);
	if (photo_look.y > 0.5) {
		Surf sheet = flat_surf(vec3(0.0),0.07);
		sheet.glass = band;
		sheet.panel = 1.0-band;
		float joint = min(abs(abs(c.px)-c.hw),abs(abs(c.px)-c.hw/3.0));
		float cap = mix(strip_coverage(joint,0.024,dx),0.192/c.b,pane_avg);
		float rail = mix(strip_coverage(c.py-c.y0-0.44,0.021,dy),0.042/h,floor_avg);
		sheet = clad(sheet,rail*band,c.frame*0.22,vec2(0.0),0.31);
		return clad(sheet,cap*band,c.frame*0.52,vec2(0.0),0.31);
	}
	float soft = slab_filter(c,dy);
	float gain = mix(1.0,backing_gain(c,dx),soft);
	// Enamel sits behind the same outer lite as the vision glass.
	// Preserve the coating across the floor edge, including unresolved bands.
	Surf lite = coated_pane(c,1.0-pane_avg,mix(1.8,1.0,far_mix));
	// Neutral silver-blue low-e backing. The sun still reflects at its own
	// color, but very little direct diffuse light returns through the pane.
	lite.alb *= vec3(0.17,0.32,0.46);
	Surf panel = lite;
	// Once the enamel spans only a few pixels, its dark backing and the
	// vision panel share the outer pane's specular lobe. Keep the joints
	// legible without turning a 40 cm fascia into a bright full-width stripe.
	float unified = smoothstep(0.055,0.23,dy/c.fh);
	// The enamel is behind the same exterior pane. Attenuate it
	// on the way in and out, keeping a cool continuous reflection.
	vec3 enamel_back = mix(lite.alb,c.accent*vec3(0.065,0.076,0.088),0.59);
	panel.alb = mix(enamel_back,lite.alb*1.12,unified)*gain;
	panel.rough = mix(0.142,lite.rough,unified);
	if (band <= 0.0) return panel;

	float id = suite_id(c);
	bool lit = suite_lit(c,id);
	float w = room_width(c);
	float avg = max(floor_avg,smoothstep(0.3,0.7,dx/w));
	float mean_lit = c.occ * (c.office_use ? 0.55+0.4*c.occ : 0.52);
	float drop = shade_drop(c,id);
	float blind = smoothstep(-dy,dy,c.py+0.18*c.d.y/c.d.z-shade_rail(c,drop));
	blind = c.unobstructed || (c.office_use && drop==0.0) ? 0.0 : mix(blind,drop,soft);
	vec3 inside = vec3(mix(0.12+0.12*id+0.24*blind,0.22,avg));
	if (far_mix < 1.0) {
		vec2 g = vec2(mod(c.m.x,w)-0.5*w,c.py) + c.d.xy/c.d.z*0.11;
		inside = mix(suite_interior(c,g,id,lit),inside,far_mix);
	}
	inside = glazed_room(c,inside,soft);
	Surf pane = lite;
	if (c.office_use) {
		float clear = (1.0-far_mix)*(1.0-c.fres)*(1.0-soft);
		inside = mix(inside,max(vec3(0.018),inside*1.45-0.065),clear);
	}
	float occupancy = mix(lit ? 1.0 : 0.0,mean_lit,max(avg,0.47*soft));
	pane.emi = transmitted(c,inside,occupancy*(1.0-0.65*soft))*vec3(0.56,0.68,0.82);
	// Allow the office roller to show through on bright floors. Keep
	// the shade on the transmitted side of the glass, never the normal.
	float fabric = mix(blind,0.21,max(avg,0.86*(1.0-c.shade_detail)))*(1.0-c.fres);
	pane.alb *= gain*(0.38+0.52*smoothstep(0.0,0.65,lum(inside)));
	pane.alb += vec3(0.061,0.059,0.055)*fabric;
	float joint = min(abs(abs(c.px)-c.hw),abs(abs(c.px)-c.hw/3.0));
	float cap = mix(strip_coverage(joint,0.024,dx),0.192/c.b,pane_avg);
	float rail = mix(strip_coverage(c.py-c.y0-0.44,0.021,dy),0.042/h,floor_avg);
	pane = clad(pane,rail,c.frame*0.22,vec2(0.0),0.31);
	pane = clad(pane,cap,c.frame*0.52,vec2(0.0),0.31);
	pane.alb = mix(panel.alb,pane.alb,band);
	pane.metal = mix(panel.metal,pane.metal,band);
	pane.spec = mix(panel.spec,pane.spec,band);
	pane.rough = mix(panel.rough,pane.rough,band);
	pane.nm = mix(panel.nm,pane.nm,band);
	pane.emi *= band;
	return pane;
}

// A glass wall: mullions, spandrels at each slab, the floors behind; fins and a diagrid in front.
Surf curtain_wall(Ctx c, Surf S) {
	float fh = c.fh;
	float mu = c.FD.w;
	float mx = (fract(c.m.x / mu) - 0.5) * mu;
	bool mull = abs(mx) > mu * 0.5 - 0.05;
	bool span = c.py < (c.walkout ? 0.23 : 0.22 * fh);
	vec3 glass = c.FD.rgb;
	// pressure caps stand 10 cm proud of the glass: seen at an angle, a cap's side shows beside it
	// (the side facing the eye), and under the transom at each slab its soffit or top
	float sm = mx > 0.0 ? mx - mu * 0.5 : mx + mu * 0.5;   // signed distance from the nearest mullion
	float side = 0.1 * abs(c.d.x / max(c.d.z, 0.05));
	bool cap_side = !mull && sm * c.d.x < 0.0 && abs(sm) < 0.05 + side;
	float sy = c.py < c.fh * 0.5 ? c.py : c.py - c.fh;
	float tside = 0.1 * abs(c.d.y / max(c.d.z, 0.05));
	bool cap_top = abs(sy) > 0.04 && sy * c.d.y < 0.0 && abs(sy) < 0.04 + tside;
	if (abs(sy) < 0.04) mull = true;   // the transom cap at the slab line
	if (c.kind == K_FINS) {
		// a fin every bay standing 0.6 m proud: seen edge-on it is a thin line, obliquely a broad face
		float fx = fract(c.m.x / c.b) * c.b;
		float side = c.d.x / c.d.z * 0.6;
		float lo = min(0.0, side) - 0.09;
		float hi = max(0.0, side) + 0.09;
		float dx = fx > c.b * 0.5 ? fx - c.b : fx;
		if (dx > lo && dx < hi) {
			Surf s = flat_surf(c.accent * (abs(dx) < 0.09 ? 1.0 : 0.75), 0.4);
			s.metal = 0.5;
			return s;
		}
	}
	if (!c.body) {
		Surf s = flat_surf(c.frame, 0.35); s.metal = 0.6;
		return s;
	}
	if ((cap_side || cap_top) && c.body && c.kind != K_FINS) {
		Surf s = flat_surf(c.frame * (cap_top && c.d.y > 0.0 ? 0.45 : 0.7), 0.35); s.metal = 0.6;
		return s;
	}
	if (mull) {
		Surf cap = flat_surf(c.frame,0.31);
		cap.metal = 0.6;
		return cap;
	}
	// The shadow box changes the backing, not the exposed pane normal.
	Surf s = coated_pane(c,1.0,1.8);
	if (photo_look.y > 0.5) {
		if (span) { s.glass = 0.0; s.panel = 1.0; }
		return s;
	}
	if (span) {
		// Opaque slab backing behind the same continuous outer pane.
		s.alb = mix(glass,c.frame,0.38) * 0.24;
		if (c.office_use) {
			s.alb = mix(s.alb,c.FD.rgb*0.09,0.60);
			if (abs(c.fv-0.21)<0.008) s.alb *= 0.88;
		} else {
			s.rough = 0.17;
			if (abs(c.fv - 0.21) < 0.008) s.alb = c.frame;
		}
		return s;
	}
	float id = suite_id(c);
	bool lit = suite_lit(c,id);
	float w = room_width(c);
	vec2 g = vec2(mod(c.m.x,w)-0.5*w,c.py) + c.d.xy / c.d.z * 0.12;
	vec3 inside = glazed_room(c,suite_interior(c,g,id,lit),0.0);
	s.alb *= mix(0.63,1.0,smoothstep(0.0,0.65,lum(inside)));
	s.emi = transmitted(c,inside,lit ? 1.0 : 0.0);
	if (c.smoked_lite) s.emi *= 0.48;
	return s;
}

// The sheets by name that have no storey of rooms behind them: a coloured backing, a shop or a lobby. UV2 is how long the
// room is, and 64 times its number plus how high it is.
Surf hall_pane(Ctx c, float blur) {
	Surf s = coated_pane(c,1.0-blur,1.8);
	if (c.back == BACK_PANEL) {
		if (photo_look.y > 0.5) { s.glass = 0.0; s.panel = 1.0; }
		else s.alb = c.frame;
		return s;
	}
	float high = max(3.2,mod(c.top,64.0));
	float id = hash(vec2(floor(c.top/64.0)*0.731,floor(c.len*4.0)*0.173+c.frame.r));   // (its length and metal: another building's first shop is not this one's)
	vec2 g = c.m + c.d.xy/c.d.z*0.06;
	vec3 inside;
	if (c.back == BACK_LOBBY) inside = lobby_inside(g,c.d,c.len,max(high,4.0),id,true)*0.52;
	else {
		g.y *= 3.3/high;
		int kind = id<0.26 ? 2 : (id<0.52 ? 1 : (id<0.72 ? 3 : (id<0.90 ? 0 : 4)));
		inside = shop_inside(vec2(g.x-0.5*c.len,g.y),c.d,max(c.len,4.6),kind,fract(id*7.3),true)*0.80;
	}
	// The head of the opening shades the top of the pane.
	inside *= mix(0.62,1.0,smoothstep(0.02,0.45,high-c.m.y));
	s.emi = mix(inside,vec3(0.235,0.200,0.158),blur)*(1.0-0.8*c.fres);
	return s;
}

// The solid wall between the windows, by kind: piers, spandrels, bands, joints, siding.
Surf wall_between(Ctx c, Surf S, vec2 q) {
	float b = c.b;
	float px = c.px;
	float fv = c.fv;
	float py = c.py;
	float hw = c.hw;
	if (c.kind == K_CASTIRON) {
		if (abs(px) > b * 0.5 - 0.3) {
			S.alb = mix(c.wall, c.tr, 0.2) * (abs(px) > b * 0.5 - 0.06 ? 0.68 : (fract(px * 12.0) < 0.3 ? 0.88 : 1.0));
			S.nm = vec3(0.5, 0.5, 1.0);
		}
		if (fv > 0.86) { S.alb = mix(c.wall, c.tr, 0.3) * (fv > 0.97 ? 1.15 : (fract(c.m.x * 4.0) < 0.4 && fv < 0.9 ? 0.7 : 1.0)); S.nm = vec3(0.5, 0.5, 1.0); }
	} else if (c.kind == K_DECO || c.kind == K_TERRA) {
		bool col = abs(px) < hw + 0.12;
		if (col) {
			// the spandrel between windows, recessed and ornamented
			vec3 sp = c.accent;
			float o = abs(fract(c.m.x * 1.4) - 0.5);
			float zig = abs(fract((py * 2.2 + o) ) - 0.5);
			S.alb = sp * (zig < 0.12 ? 1.35 : 1.0) * (c.kind == K_TERRA ? 1.1 : 0.9);
			S.rough = c.kind == K_TERRA ? 0.35 : 0.7;
			S.nm = vec3(0.5, 0.5, 1.0);
		} else {
			S.alb = mix(c.wall, c.tr, 0.25) * (abs(abs(px) - (hw + 0.12)) < 0.04 ? 0.6 : 1.04);   // the pier, its edge in shade
			if (c.kind == K_TERRA) { S.rough = 0.3; S.alb *= fract(px * 8.0) < 0.15 ? 0.9 : 1.0; }
		}
	} else if (c.kind == K_RIBBON || c.kind == K_METAL) {
		float jt = fract(c.m.x / (c.kind == K_METAL ? 0.6 : 1.5));
		S.alb = c.kind == K_RIBBON ? enamel(c.accent, c.m, c.seed) * (jt < 0.015 ? 0.7 : 1.0) : c.wall * (jt < 0.04 ? 0.6 : (jt < 0.08 ? 1.1 : 1.0));
		S.rough = 0.35; S.metal = 0.4; S.nm = vec3(0.5, 0.5, 1.0);
	} else if (c.kind == K_GRID || c.kind == K_DAYLIGHT || c.kind == K_BRUTAL) {
		bool colm = abs(px) > b * 0.5 - (c.kind == K_GRID ? 0.3 : 0.42);
		bool slab = py < (c.kind == K_DAYLIGHT ? 0.95 : 0.55);
		S.alb = c.wall * (colm || slab ? 1.08 : 0.8);
		if (colm && abs(abs(px) - (b * 0.5 - 0.42)) < 0.05) S.alb *= 0.7;
		if (c.kind == K_BRUTAL) S.alb *= 0.92 + 0.08 * step(0.5, fract(c.m.y / 0.15));   // board marks
	} else if (c.kind == K_PRECAST || c.kind == K_CONTEMP) {
		float pw = c.kind == K_PRECAST ? b : b * 0.5;
		float jx = fract(c.m.x / pw);
		float jy = fract(c.m.y / (c.fh * (c.kind == K_PRECAST ? 1.0 : 0.5)));
		float ph = hash(vec2(floor(c.m.x / pw), floor(c.m.y / (c.fh * 0.5))) + c.seed);
		if (c.kind == K_CONTEMP) S.alb *= 0.95 + 0.1 * ph;   // panel to panel within ±5%, on the window grid
		if (c.kind == K_PRECAST && abs(px) < hw + 0.06 && py < c.y0 - 0.04 && py > 0.35) {
			// a ribbed metal spandrel panel under the window, in the window's frame
			S.alb = mix(c.accent, c.frame, 0.3) * (fract(c.m.x / 0.15) < 0.2 ? 0.75 : 1.0) * (abs(abs(px) - hw - 0.03) < 0.03 ? 0.6 : 1.0);
			S.rough = 0.45; S.metal = 0.4; S.nm = vec3(0.5, 0.5, 1.0);
			return S;
		}
		if (c.kind == K_PRECAST && abs(abs(px) - b * 0.5) < 0.07) { S.alb = c.frame * 0.9; S.metal = 0.3; S.nm = vec3(0.5, 0.5, 1.0); return S; }
		// each panel cast on its own day: a little lighter or darker, a little warmer or cooler
		vec3 pt = vec3(0.9 + 0.2 * ph, 0.9 + 0.2 * fract(ph * 7.3), 0.9 + 0.2 * fract(ph * 3.7));
		S.alb *= (jx < 0.012 || jy < 0.012) ? vec3(0.5) : mix(vec3(0.97 + 0.06 * ph), pt, 0.5);
	} else if (c.kind == K_CLAP) {
		float lap = fract(c.m.y / 0.19);
		S.alb = c.wall * (0.82 + 0.2 * lap) * (lap < 0.08 ? 0.65 : 1.0);
		S.nm = vec3(0.5, 0.5, 1.0);
		S.rough = 0.7;
		if (c.m.x < 0.14 || c.m.x > c.len - 0.14) S.alb = c.tr;   // corner boards
	} else if (c.kind == K_TUDOR && c.fl >= 1.0) {
		// half-timbering: posts, rails at sill and head, a brace in every other panel
		float pw = 0.9;
		float tx = fract(c.m.x / pw) * pw;
		float pi = floor(c.m.x / pw);
		bool post = tx < 0.17;
		bool rail = abs(py - (c.y0 - 0.1)) < 0.09 || abs(py - (c.y1 + 0.1)) < 0.09 || py < 0.15;
		float u = tx / pw;
		float vv = clamp((py - c.y1 - 0.1) / max(0.01, c.fh - c.y1 - 0.1), 0.0, 1.0);
		bool brace = mod(pi, 2.0) < 1.0 && py < c.y0 - 0.1 && abs(u - py / max(0.3, c.y0 - 0.1)) < 0.12;
		S.alb = (post || rail || brace) ? vec3(0.13, 0.09, 0.07) : vec3(0.86, 0.82, 0.72) * (0.92 + 0.08 * wall_noise(c.m * 3.0));
		S.nm = vec3(0.5, 0.5, 1.0);
		S.rough = 0.85;
	} else if (c.kind == K_MILL) {
		if (abs(px) > b * 0.5 - c.pier) S.alb = c.wall * (abs(abs(px) - (b * 0.5 - c.pier)) < 0.05 ? 0.62 : 1.06);
	} else if (c.kind == K_TIMBER) {
		float sl = fract(c.m.x / 0.11);
		S.alb = c.wall * (sl < 0.25 ? 0.5 : 0.95 + 0.1 * hash(vec2(floor(c.m.x / 0.11), 3.0)));
		S.nm = vec3(0.5, 0.5, 1.0);
	} else if (c.kind == K_MIDC) {
		// A single back-painted band crosses the slab. Exposing the
		// generic corrugated siding here broke the grid at every floor.
		float edge = min(abs(py-c.y0),abs(py-c.y1));
		float panel = hash(vec2(c.cell+c.seed, c.fl+step(c.y1,py)));
		S = flat_surf(mix(c.frame,c.accent,0.65)*(0.72+0.19*panel),0.30);
		if (edge<0.053 || abs(px)>hw) S.alb=c.frame*0.64;
		S.metal = 0.32;
	} else if (c.kind == K_MODERNE) {
		for (int k = 0; k < 3; k++) {
			if (abs(py - (c.y1 + 0.18 + float(k) * 0.16)) < 0.035) S.alb = c.accent;
		}
	} else if (c.kind == K_ROMAN) {
		float rk = wall_noise(c.m * 4.0 + c.seed * 9.0);
		S.alb = c.wall * (0.75 + 0.45 * rk) * (fract(c.m.y / 0.5) < 0.06 ? 0.6 : 1.0);
	} else if (c.kind == K_BRICK && c.seed > 0.55 && c.fl == 1.0 && fv > 0.95) {
		S.alb = c.tr; S.nm = vec3(0.5, 0.5, 1.0);   // a belt course over the first floor
	} else if (c.kind == K_POMO) {
		S.rough = 0.3;
		if (mod(c.fl, 3.0) == 2.0 && fv > 0.92) S.alb = mix(S.alb, c.tr, 0.32);
	}
	return S;
}

Surf storey(Ctx c, Surf S) {
	vec3 flatn = vec3(0.5, 0.5, 1.0);
	float fh = c.fh;
	vec2 q = vec2(c.px - c.jit, c.py);
	float hw = c.hw; float y0 = c.y0; float y1 = c.y1;
	int shape = c.shape;
	// the ground floor of a walk-up or row house: its windows raised over a basement, low basement
	// windows at the pavement, iron grilles over the ground-floor glass on most of them
	bool walkup_gf = c.gk == G_DOOR && c.fl == 0.0 && (c.kind == K_BRICK || c.kind == K_STONE || c.kind == K_ROMAN || c.kind == K_CLAP || c.kind == K_STUCCO || c.kind == K_TUDOR);
	if (walkup_gf) {
		if (abs(c.m.x - c.px - c.door_at) < 0.01) return S;
		y0 = max(y0, 1.15);
		y1 = max(y1, y0 + 1.3);
		float bq = abs(c.px - c.jit);
		if (c.py > 0.12 && c.py < 0.72 && bq < hw * 0.85) {
			// a basement window at the pavement, barred, dark behind
			float bx = fract((c.px - c.jit) / 0.11);
			if (bx < 0.18 || c.py > 0.68 || c.py < 0.16) return flat_surf(vec3(0.06, 0.06, 0.06), 0.5);
			return flat_surf(vec3(0.03, 0.035, 0.04), 0.2);
		}
		if (c.py < 0.12 || (c.py > 0.72 && c.py < 0.82 && bq < hw * 0.95)) return flat_surf(mix(c.wall, c.tr, 0.5) * 0.8, 0.8);   // its sill and the plinth
	}
	// pomo arches its top floor; Romanesque and stucco arch the first floor
	if (c.kind == K_POMO && c.m.y > c.top - fh * 1.2) shape = W_ARCH;
	if ((c.kind == K_STUCCO || c.kind == K_ROMAN) && c.fl == 0.0) { shape = W_ARCH; hw = min(c.b * 0.36, 1.4); y1 = fh * 0.88; }
	// rustication: deep joints every course of the base
	if (c.rustic > 0.5 && c.fl == 0.0) {
		float cy = fract(c.m.y / 0.55);
		float cx = fract(c.m.x / 1.4 + 0.5 * step(0.5, fract(c.m.y / 1.1)));
		S.alb = mix(c.wall, c.tr, 0.5) * (cy < 0.08 ? 0.42 : 1.0) * (cx < 0.015 ? 0.7 : 1.0);
		S.nm = flatn;
	}
	// a pair or a triple: the opening is split into two or three with a mullion pier between
	float sub = 0.0;
	if (shape == W_PAIR) { sub = sign(q.x) * hw * 0.5; q.x -= sub; hw = hw * 0.5 - 0.09; shape = W_RECT; }
	if (shape == W_TRIPLE) { float tw = 2.0 * hw / 3.0; sub = clamp(round(q.x / tw), -1.0, 1.0) * tw; q.x -= sub; hw = tw * 0.5 - 0.06; shape = W_RECT; }
	if (shape == W_CHICAGO) shape = W_RECT;
	bool in_open = in_shape(q, hw, y0, y1, shape);
	// Twin lancets and an oculus under the main pointed arch.
	if (shape == W_POINT && in_open && c.fl >= 1.0) {
		vec2 tracery = vec2(abs(q.x), q.y-y1) / hw;
		float eye = length(tracery - vec2(0.0,-0.55));
		float head = length(vec2(abs(tracery.x-0.5)+0.25, max(0.0,tracery.y+1.47)));
		if (abs(eye-0.245)<0.045 || (tracery.y > -1.47 && abs(head-0.72)<0.045)
				|| (tracery.y < -1.4 && tracery.x<0.055)) {
			return flat_surf(c.tr * (eye < 0.24 ? 0.65 : 0.94),0.72);
		}
	}
	// a window box on the sill of the odd apartment: a painted or terra-cotta trough, and what grows
	// in it spilling over the lower glass (geraniums, ivy)
	bool homey = c.kind == K_BRICK || c.kind == K_STONE || c.kind == K_STUCCO || c.kind == K_CLAP || c.kind == K_ROMAN || c.kind == K_TUDOR || c.kind == K_MODERNE;
	if (homey && !c.walkout && !(c.fitted && c.kind == K_STONE) && c.fl >= 1.0 && hash(vec2(c.cell * 1.3 + c.seed * 11.0, c.fl * 3.7)) < 0.09 && abs(c.px - c.jit) < c.hw + 0.06 && c.py > y0 - 0.12 && c.py < y0 + 0.36) {
		float bk = hash(vec2(c.cell, c.fl + c.seed));
		if (photo_look.x > 0.5) {
			// As they stand on sills: troughs of some 0.9 m side by side, leaves over their front, flowers in clumps and only from April to October.
			// (One trough as wide as the window, with pink in every third square of a lawn's green, was a plank with a zigzag on it.)
			float wide = 2.0 * c.hw + 0.12;
			float each = wide / max(floor(wide / 0.95 + 0.5), 1.0);
			float at = c.px - c.jit + 0.5 * wide;
			float nth = floor(at / each);
			float x = at - (nth + 0.5) * each;      // from the trough's middle
			float one = nth + c.cell * 7.0 + c.fl * 3.0;
			float y = c.py - y0;
			float fine = 1.0 - smoothstep(0.012, 0.045, max(c.pixel.x, c.pixel.y));
			vec2 m = vec2(c.m.x, c.py);
			float heap = wall_noise(vec2(c.m.x * 6.0, one));
			float lv = mix(0.5, wall_noise(m * 27.0), fine);
			bool leafy = y < 0.14 + 0.2 * heap - 0.1 * smoothstep(0.3, 0.5, abs(x) / each) && y > 0.1 - 0.17 * wall_noise(vec2(c.m.x * 9.0, one + 4.0));
			if (leafy && lv > 0.2) {
				vec3 leaf = mix(vec3(0.012, 0.021, 0.007), vec3(0.060, 0.088, 0.030), lv) * mix(0.55, 1.0, smoothstep(0.0, 0.2, y));
				vec3 petal = bk < 0.5 ? vec3(0.42, 0.035, 0.04) : (bk < 0.75 ? vec3(0.50, 0.19, 0.28) : vec3(0.60, 0.58, 0.53));
				float flower = step(0.72, hash(floor(m * 25.0) + one)) * step(0.45, wall_noise(m * 5.0 + 9.0));
				if (bk > 0.25) leaf = mix(leaf, petal, mix(0.12, flower, fine) * (1.0 - step(0.65, city_season)));
				return flat_surf(leaf, 0.8);
			}
			if (abs(x) < 0.5 * each - 0.03 && y < 0.1) {
				vec3 bc = bk < 0.35 ? vec3(0.27, 0.115, 0.07) : (bk < 0.6 ? vec3(0.022, 0.036, 0.027) : (bk < 0.8 ? vec3(0.03, 0.03, 0.032) : vec3(0.46, 0.45, 0.42)));
				return flat_surf(bc * (y > 0.075 ? 1.15 : mix(0.6, 1.0, smoothstep(-0.12, -0.06, y)) * mix(0.72, 1.0, smoothstep(0.07, 0.0, y))), 0.7);
			}
		} else {
		if (c.py < y0 + 0.12) {
			vec3 bc = bk < 0.4 ? vec3(0.42, 0.18, 0.1) : (bk < 0.7 ? vec3(0.025, 0.06, 0.035) : vec3(0.16, 0.16, 0.15));
			Surf s = flat_surf(bc * (c.py > y0 + 0.09 ? 1.2 : (c.py < y0 - 0.09 ? 0.6 : 1.0)), 0.7);
			return s;
		}
		float lv = wall_noise(vec2(c.m.x * 14.0, c.py * 14.0) + c.cell * 5.0);
		float top_ = y0 + 0.2 + 0.22 * wall_noise(vec2(c.m.x * 5.0, c.fl) + c.seed);
		if (c.py < top_ && lv > 0.22) {
			vec3 leaf = mix(vec3(0.05, 0.14, 0.04), vec3(0.12, 0.25, 0.06), lv);
			if (bk > 0.3 && hash(floor(vec2(c.m.x, c.py) * 18.0)) > 0.7) leaf = bk > 0.65 ? vec3(0.6, 0.06, 0.05) : vec3(0.75, 0.35, 0.5);   // the flowers
			return flat_surf(leaf, 0.8);
		}
		}
	}
	if (!in_open) {
		Surf W = wall_between(c, S, q);
		float qx = c.px - c.jit;
		float ow = c.hw;   // surrounds run round the whole group
		// sills on everything masonry; lintels by family
		if (c.kind != K_RIBBON && c.kind != K_GRID && c.kind != K_DAYLIGHT && c.kind != K_MIDC && c.kind != K_METAL) {
			// a stone sill ~12 cm proud: a lit top edge, its face, then the shadow it casts, deepest right under it
			if (abs(qx) < ow + 0.1 && c.py < y0 && c.py > y0 - 0.1) { W.alb = c.tr * (c.py > y0 - 0.025 ? 1.18 : 0.95); W.nm = flatn; }
			if (abs(qx) < ow + 0.13 && c.py < y0 - 0.1 && c.py > y0 - 0.24) W.alb *= mix(0.45, 1.0, smoothstep(y0 - 0.1, y0 - 0.24, c.py) * 1.0 + smoothstep(ow + 0.04, ow + 0.13, abs(qx)) * 0.6);
		}
		if (c.lint == L_FLAT && abs(qx) < ow + 0.1 && c.py > y1 && c.py < y1 + 0.24) {
			// a stone lintel standing ~15 cm proud: its lit face, a dark underside line, its shadow on the brick each side
			W.alb = c.tr * (c.py < y1 + 0.035 ? 0.45 : (c.py > y1 + 0.21 ? 1.12 : 1.0)); W.nm = flatn; W.rough = 0.8;
		}
		if ((c.lint == L_FLAT || c.lint == L_KEY) && abs(qx) > ow + 0.1 && abs(qx) < ow + 0.28 && c.py > y1 - 0.1 && c.py < y1 + 0.2) W.alb *= 0.82;
		if (c.lint == L_KEY) {
			if (abs(qx) < ow + 0.14 && c.py > y1 && c.py < y1 + 0.28) { W.alb = c.tr * (fract((qx + ow) / 0.3) < 0.08 ? 0.75 : 1.0); W.nm = flatn; }
			if (abs(qx) < 0.16 && c.py > y1 && c.py < y1 + 0.38) { W.alb = c.tr * 1.12; W.nm = flatn; }
		}
		if (c.lint == L_PED) {
			if (abs(qx) < ow + 0.16 && c.py > y1 && c.py < y1 + 0.16) { W.alb = c.tr; W.nm = flatn; }
			float ph = 0.42 * (1.0 - abs(qx) / (ow + 0.22));
			if (c.py > y1 + 0.16 && c.py < y1 + 0.16 + ph) { W.alb = c.tr * (c.py > y1 + 0.16 + ph - 0.07 ? 1.1 : 0.94); W.nm = flatn; }
		}
		if (c.lint == L_HOOD) {
			float arc = 0.12 * (1.0 - (qx / (ow + 0.18)) * (qx / (ow + 0.18)));
			if (abs(qx) < ow + 0.18 && c.py > y1 + arc - 0.02 && c.py < y1 + arc + 0.26) { W.alb = c.tr * (c.py < y1 + arc + 0.05 ? 0.7 : 1.0); W.nm = flatn; }
			if (abs(abs(qx) - ow - 0.12) < 0.07 && c.py > y1 - 0.3 && c.py < y1 + 0.1) { W.alb = c.tr * 0.85; W.nm = flatn; }   // the ears
		}
		if (!c.fitted && c.kind == K_STONE && shape != W_POINT && abs(qx) < ow + 0.16 && c.py > y0 - 0.1 && c.py < y1 + 0.16) { W.alb = c.tr * (abs(qx) < ow + 0.04 && c.py < y1 + 0.04 ? 0.82 : 1.0); W.nm = flatn; }   // the architrave
		if (!c.fitted && shape == W_ARCH && c.kind != K_STUCCO) {
			// voussoirs round the arch
			float yc = y1 - hw;
			float rr = length(vec2(q.x, c.py - yc));
			if (c.py > yc && rr > hw && rr < hw + 0.24) { W.alb = (c.kind == K_ROMAN ? c.wall * 0.8 : c.tr) * (fract(atan(q.x, c.py - yc) * 3.0) < 0.1 ? 0.7 : 1.0); W.nm = flatn; }
		}
		if (shape == W_SEG && (c.kind == K_MILL || c.kind == K_BRICK)) {
			float ya = y1 - 0.22 * hw * (q.x / hw) * (q.x / hw);
			if (abs(q.x) < hw + 0.06 && c.py > ya && c.py < ya + 0.24) { W.alb = c.wall * 0.88 * (fract(q.x * 9.0) < 0.15 ? 0.7 : 1.0); }   // a brick arch, headers on end
		}
		// Renaissance Revival: limestone drip caps over recessed lintels and paired sill consoles.
		if (!c.fitted && c.revival && c.fl >= 1.0) {
			float x = abs(qx);
			float h = c.py - y1;
			float drop = y0 - c.py;
			vec3 stone = c.tr * vec3(1.0, 0.93, 0.81);
			if (h > 0.0 && h < 0.36 && x < ow + 0.19) {
				float edge = ow + 0.19 - x;
				if (h > 0.26) {
					W = flat_surf(stone * (h > 0.33 ? 1.2 : (h < 0.29 ? 0.36 : 0.93)), 0.73);
				} else if (edge > 0.05) {
					float inset = min(edge - 0.05, min(h, 0.26 - h));
					float relief = inset < 0.035 ? 0.59 : (inset < 0.07 ? 0.94 : 0.68);
					if (x < 0.09 + h * 0.22) relief = 1.03;
					W = flat_surf(stone * relief, 0.8);
				}
			}
			if (drop > 0.09 && drop < 0.32 && abs(x - ow + 0.09) < 0.09 - drop * 0.12) {
				W = flat_surf(stone * (drop < 0.15 ? 0.38 : 0.75), 0.8);
			}
			// String course above the stone base, with a shadow below the lip.
			if (c.fl == 1.0 && c.py < 0.18) {
				W = flat_surf(stone * (c.py < 0.04 ? 0.34 : (c.py > 0.145 ? 1.15 : 0.82)), 0.78);
			}
		}
		// shutters either side of the window
		if (c.shutters && c.py > y0 && c.py < y1 && abs(qx) > ow + 0.04 && abs(qx) < ow * 1.95) {
			W.alb = c.accent * (fract(c.py / 0.07) < 0.3 ? 0.65 : 1.0) * (abs(abs(qx) - ow * 1.5) < 0.02 ? 0.6 : 1.0);
			W.nm = flatn; W.rough = 0.6;
		}
		// rain off each sill carries dirt down the wall below it in uneven tails
		float sd = y0 - 0.1 - c.py;
		if (sd < 0.0) sd += fh;
		float tail = exp(-sd * 0.75) * smoothstep(ow + 0.15, ow * 0.2, abs(qx));
		float stripe = smoothstep(0.35, 0.85, wall_noise(vec2(qx * 7.0 + c.cell * 13.0 + c.seed * 31.0, sd * 0.35 + c.fl * 3.1)));
		// painted metal and glazed panels shed the rain clean: a third of masonry's staining
		float shed = (c.kind == K_MIDC || c.kind == K_RIBBON || c.kind == K_METAL || c.kind == K_CURTAIN || c.kind == K_CONTEMP) ? 0.33 : 1.0;
		W.alb *= 1.0 - (0.22 + 0.45 * stripe) * (0.35 * STAINS + c.wear) * tail * shed;
		return W;
	}
	// a balconette: wrought-iron bars across the lower window on some floors
	if ((c.kind == K_STUCCO || c.kind == K_MODERNE || c.lint == L_HOOD) && c.fl >= 1.0 && hash(vec2(c.cell + c.seed * 3.0, c.fl)) < 0.35 && q.y < y0 + 0.95) {
		float bx = fract(q.x / 0.12);
		if (bx < 0.22 || q.y < y0 + 0.06 || abs(q.y - y0 - 0.92) < 0.03) return flat_surf(vec3(0.05), 0.5);
	}
	// iron security grilles over the walk-up's ground-floor windows, a little scroll band at the top
	if (walkup_gf && c.seed > 0.3 && shape != W_ARCH) {
		float gx = fract((q.x + hw) / 0.13);
		bool gb = gx < 0.14 || abs(q.y - y0 - 0.05) < 0.03 || abs(q.y - (y1 - 0.25)) < 0.025;
		if (q.y > y1 - 0.25 && abs(fract((q.x + hw) / 0.26) - 0.5) < 0.12 && abs(fract((q.y - y1) / 0.25) - 0.5) < 0.2) gb = true;
		if (gb) return flat_surf(vec3(0.05, 0.05, 0.055), 0.45);
	}
	// ---- inside the opening: the reveal, then the glass at the back of it
	float rev = c.FB.w;
	vec2 g = q + c.d.xy / c.d.z * rev;
	if (!in_shape(g, hw, y0, y1, shape)) {
		// the reveal: the sill catches the sky (a pale stone or painted sill, lit), the jambs are in
		// half shade, the head in deep shade, darkest right under it where the glass meets it
		bool head = g.y > y1 - (shape == W_RECT ? 0.0 : 0.3);
		bool sill = g.y < y0;
		vec3 jc = (c.kind == K_STONE || c.kind == K_DECO || c.kind == K_TERRA ? c.tr : c.wall);
		float k = head ? 0.25 + 0.15 * smoothstep(y1 + rev, y1, g.y) : (sill ? 1.05 : 0.55);
		Surf s = flat_surf((sill ? mix(jc, c.tr, 0.7) : jc) * k, sill ? 0.6 : 0.85);
		if (sill) s.nm = vec3(0.5, 0.5, 1.0);
		return s;
	}
	bool lit = c.r < c.occ && c.lit_floor;
	bool office = c.office_use || (c.kind >= K_RIBBON && c.kind != K_CLAP && c.kind != K_STUCCO && c.kind != K_TUDOR && c.kind != K_TERRA && c.kind != K_ROMAN && c.kind != K_MILL);
	float pxn = c.FB.y; float pyn = c.FB.z;
	if (c.shape == W_CHICAGO) pxn = 3.0;
	float track = c.cell*pxn+clamp(floor((0.5+g.x/max(0.01,2.0*hw))*pxn),0.0,pxn-1.0);
	Surf s = glass_pane(c.lamp_share, g, vec2(-hw, y0), vec2(hw, y1), c.d, c.b, fh, c.r, lit, office, c.FD, c.frame, pxn, pyn, 0.055, !c.unobstructed && c.kind != K_SHED && c.kind != K_DAYLIGHT && c.kind != K_MILL, c.fres, c.wear, c.aa, c.office_use, c.room_detail, c.sky_access, track, c.walkout);
	if (photo_look.x > 0.75) s.alb *= hole_light(g-vec2(0.0,0.5*(y0+y1)),vec2(hw,0.5*(y1-y0)),rev,c.sun,c.pixel,false);      // (its frame: the glass has no color yet)
	if (c.ornament>0 && c.fl>=1.0) {
		// Recessed sashes, a meeting rail and a cool reflected sky at the window head.
		vec2 uv=(g-vec2(-hw,y0))/vec2(2.0*hw,y1-y0);
		float rail=abs(uv.y-0.63);
		float jamb=min(uv.x,1.0-uv.x);
		if (rail<0.013 || jamb<0.035 || abs(g.x)<0.028) {
			s.alb=c.frame*(rail<0.005 ? 1.4 : 0.74); s.emi=vec3(0.0); s.glass=0.0;
		} else if (photo_look.y < 0.5) {
			s.alb+=vec3(0.035,0.060,0.079)*smoothstep(0.19,1.0,uv.y);
			s.alb*=mix(0.84,1.07,hash(vec2(c.cell,c.fl)));
		}
	}
	if (shape == W_ARCH) {
		float yc = y1 - hw;
		if (g.y > yc && length(vec2(g.x, g.y - yc)) > hw - 0.06) { s.alb = c.frame; s.emi = vec3(0.0); s.metal = 0.2; s.rough = 0.5; s.glass = 0.0; }
		if (abs(g.y - yc) < 0.03) { s.alb = c.frame; s.emi = vec3(0.0); s.glass = 0.0; }
	}
	if (photo_look.y < 0.5 && (c.kind == K_SHED || c.kind == K_DAYLIGHT || c.kind == K_MILL)) {
		// wired factory glass: a few panes dusty, a few dark
		float pane = hash(floor(g * vec2(c.FB.y / (2.0 * hw), c.FB.z / (y1 - y0))) + c.seed);
		if (pane < 0.35 * c.wear) s.emi *= 0.2;
		// a few panes dulled by dust, not a checkerboard
		float milky = smoothstep(0.75, 1.0, pane) * 0.35 * c.wear;
		s.alb = mix(s.alb, vec3(0.30, 0.32, 0.30), milky);
		s.rough = mix(0.08, 0.2, milky);
	}
	// over a shop, the odd upstairs tenant (a tailor, a dentist, a lawyer) gilds its trade on the
	// glass in sign-writer's letters, one word across the middle of the window
	if (c.gk == G_SHOP && c.fl == 1.0 && hash(vec2(floor(c.m.x / (c.b * 3.0)), c.seed * 19.0)) < 0.3) {
		float tr = floor(hash(vec2(floor(c.m.x / (c.b * 3.0)), c.seed * 23.0)) * 8.0);
		int row = (hash(vec2(c.seed, 33.0)) < 0.5 ? 0 : 32) + 12 + int(tr);
		float lw = (2.0 * hw - 0.3);
		float lh = min(0.22, lw / (GHOST_W[row] * 8.0));   // the word's height: as big as fits
		float ww = GHOST_W[row] * 8.0 * lh;
		vec2 gq = vec2((g.x + ww * 0.5) / ww, (g.y - (y0 + (y1 - y0) * 0.45) + lh * 0.5) / lh);
		if (gq.x > 0.0 && gq.x < 1.0 && gq.y > 0.0 && gq.y < 1.0) {
			float mk = texture(ghost_atlas, vec2(gq.x * GHOST_W[row], (float(row) + 1.0 - gq.y) / GHOST_ROWS)).r;
			if (mk > 0.5) { s.alb = vec3(0.8, 0.6, 0.25); s.metal = 0.9; s.rough = 0.25; s.emi = vec3(0.0); s.glass = 0.0; }
		}
	}
	return s;
}

// An exposed party wall (the side of a building whose neighbour is lower, or gone). The common
// brick shows the history of what stood against it: the outline of a demolished neighbour's roof
// (flat with a parapet, or a row house's gable) with the tar flashing that sealed it, the old
// rooms' plaster and paint inside that outline, joist pockets at its floors, a flue's soot; and,
// higher up on some, a painted advertisement faded nearly back into the brick (a ghost sign:
// colour blocks and bands, nothing to read).
Surf party_wall(Ctx c, Surf S) {
	float x = c.m.x, y = c.m.y;
	float h1 = hash(vec2(c.seed * 3.3, c.top));
	float h2 = hash(vec2(c.seed * 5.7, c.len));
	// the demolished neighbour
	if (h1 < 0.5) {
		// the old neighbour stood taller than what is there now: its outline is in the exposed brick,
		// one to three storeys under this roof
		float hn = c.top - c.fh * (1.0 + floor(hash(vec2(c.seed, 9.0)) * 3.0)) - 1.0;
		bool gable = h1 < 0.2;
		float u = x / max(c.len, 1.0);
		float prof = gable ? hn + 2.2 * (1.0 - abs(2.0 * u - 1.0)) : hn + (abs(u - 0.5) < 0.48 ? 0.0 : 0.0);
		if (y < prof + 0.08 && y > prof - 0.12) { S.alb = vec3(0.05, 0.05, 0.05) * (0.8 + 0.4 * wall_noise(vec2(x * 3.0, y))); S.rough = 0.4; S.nm = vec3(0.5, 0.5, 1.0); return S; }   // tar flashing
		if (y < prof - 0.12) {
			// the rooms that were here: parged and plastered, patches of paint, the floors' lines
			float pl = wall_noise(vec2(x * 0.7, y * 0.5) + c.seed * 9.0);
			vec3 room = mix(vec3(0.55, 0.53, 0.5), mix(vec3(0.6, 0.52, 0.42), vec3(0.42, 0.5, 0.5), step(0.5, hash(vec2(floor(x / 4.0), floor(y / c.fh))))), 0.35);
			// a thin wash of the old rooms' plaster and paint over the brick, uneven but never in blobs
			S.alb = mix(S.alb, mix(S.alb, room, 0.6) * (0.9 + 0.15 * pl), 0.3 + 0.25 * smoothstep(0.3, 0.8, pl));
			float fy = mod(y, c.fh);
			if (fy < 0.25 && abs(fract(x / 0.41) - 0.5) < 0.18) S.alb *= 0.45;   // joist pockets
			if (abs(fy - 0.26) < 0.03) S.alb *= 0.8;
			float fx = c.len * (0.3 + 0.4 * hash(vec2(c.seed, 4.0)));
			if (abs(x - fx) < 0.3) S.alb *= 0.55 + 0.25 * wall_noise(vec2(x * 4.0, y * 2.0));   // the flue's soot
			S.nm = mix(S.nm, vec3(0.5, 0.5, 1.0), 0.6);
		}
	}
	// the ghost sign: a trade's name painted on the brick a lifetime ago, in sign-writer's letters
	// (tools/bake-ghost-words.py: two OFL faces, twelve period trades, baked into ghost_atlas)
	if (h1 >= 0.5 && h2 < 0.45 && c.top > 11.0) {
		float x0 = c.len * 0.1, x1 = c.len * 0.9;
		float y1 = c.top - 1.4, y0 = max(c.top - 10.0, c.fh * 2.5);
		if (x > x0 && x < x1 && y > y0 && y < y1) {
			float u = (x - x0) / (x1 - x0), v = (y - y0) / (y1 - y0);
			float gk = hash(vec2(c.seed, 21.0));
			bool dark = gk < 0.7;   // cream letters on oxblood, deep green or black; else dark on cream
			vec3 ground = gk < 0.25 ? vec3(0.17, 0.035, 0.03) : (gk < 0.5 ? vec3(0.03, 0.08, 0.05) : (gk < 0.7 ? vec3(0.03, 0.03, 0.03) : vec3(0.62, 0.56, 0.42)));
			vec3 ink = dark ? vec3(0.78, 0.74, 0.62) : vec3(0.05, 0.04, 0.035);
			float paint = 1.0;   // ground everywhere in the panel
			vec3 col = ground;
			float bw = 0.035 * (y1 - y0);
			if (min(min(x - x0, x1 - x), min(y - y0, y1 - y)) < bw) col = ink;   // the border
			// one to three lines: the big word on top, smaller under it
			int face = hash(vec2(c.seed, 33.0)) < 0.5 ? 0 : 32;
			int nl = 1 + int(floor(hash(vec2(c.seed, 41.0)) * 3.0));
			float slot = 1.0 / float(nl);
			for (int k = 0; k < 3; k++) {
				if (k >= nl) break;
				float lv0 = 1.0 - slot * float(k + 1), lv1 = 1.0 - slot * float(k);
				if (v < lv0 || v > lv1) continue;
				float sh = (k == 0 ? 0.8 : 0.62) * slot * (y1 - y0);       // letter height in metres
				int word = int(floor(hash(vec2(c.seed * 7.0, float(k))) * 12.0));
				int row = face + word;
				float ww = GHOST_W[row] * 8.0 * sh;                      // the word's width: a row is 8 heights wide
				float lw = (x1 - x0) * 0.86;
				if (ww > lw) { sh *= lw / ww; ww = lw; }
				float cx = (x0 + x1) * 0.5;
				float cy = y0 + (y1 - y0) * (lv0 + lv1) * 0.5;
				vec2 g = vec2((x - (cx - ww * 0.5)) / ww, (y - (cy - sh * 0.5)) / sh);
				if (g.x > 0.0 && g.x < 1.0 && g.y > 0.0 && g.y < 1.0) {
					vec2 auv = vec2(g.x * GHOST_W[row], (float(row) + 1.0 - g.y) / GHOST_ROWS);
					float m = texture(ghost_atlas, auv).r;
					col = mix(col, ink, m);
				}
				// a painted rule between lines, an arrow under the last on some
				if (k < nl - 1 && abs(v - lv0) < 0.012 && abs(u - 0.5) < 0.38) col = ink;
				if (k == nl - 1 && nl > 1 && hash(vec2(c.seed, 51.0)) < 0.4) {
					float ay = lv0 + slot * 0.12;
					float ax = u - 0.2;
					if ((abs(v - ay) < 0.01 && ax > 0.0 && ax < 0.5) || (ax > 0.47 && ax < 0.56 && abs(v - ay) < (0.56 - ax) * 0.5)) col = ink;
				}
			}
			// weathering: the paint holds on the brick faces and is gone from the mortar; it flakes in
			// patches; the lower part of the panel washes out
			vec2 bc = vec2(x / 0.215 + 0.5 * mod(floor(y / 0.067), 2.0), y / 0.067);
			vec2 bf = fract(bc);
			bool mortar = bf.x < 0.05 || bf.y < 0.14;
			float flake = smoothstep(0.3, 0.5, wall_noise(vec2(x * 3.5, y * 3.5) + c.seed * 5.0) * 0.55 + wall_noise(vec2(x * 16.0, y * 16.0)) * 0.45);
			float keep = (mortar ? 0.15 : 1.0) * flake * smoothstep(0.0, 0.45, v) * (0.55 + 0.25 * wall_noise(vec2(x * 0.4, y * 0.15)));
			vec3 brick_tone = S.alb / max(lum(c.wall), 0.05);
			S.alb = mix(S.alb, col * clamp(lum(brick_tone), 0.6, 1.2), clamp(keep, 0.0, 0.85));
		}
	}
	return S;
}

// The base of a post-war tower: a double-height glass lobby set back 3.5 m behind its column line,
// the recess traced (a lit soffit with downlights, granite paving, the glass wall at the back with
// the lobby inside it), a deep fascia over the columns where the tower's frame is carried.
#define MODERN_LOBBY(k) (k == K_CURTAIN || k == K_FINS || k == K_DIAGRID || k == K_RIBBON || k == K_GRID || k == K_PRECAST || k == K_BRUTAL || k == K_CONTEMP || k == K_MIDC || k == K_POMO || k == K_METAL)
Surf modern_lobby(Ctx c, Surf S) {
	float H = 2.0 * c.fh;
	float py = c.m.y;
	float nb = max(1.0, floor(c.len / 9.0 + 0.5));
	// An odd column spacing count puts the central door inside a clear bay.
	if (c.door_at >= 0.0 && mod(nb,2.0) == 0.0) nb += 1.0;
	float cb = c.len / nb;
	float lx = (fract(c.m.x / cb) - 0.5) * cb;
	bool concrete = c.kind == K_BRUTAL || c.kind == K_PRECAST || c.kind == K_GRID || c.kind == K_POMO;
	vec3 colc = concrete ? c.wall * 1.05 : mix(c.frame, vec3(0.7, 0.71, 0.72), 0.5);   // stainless or concrete
	// Keep floor-height joints on the actual column and its returns.
	float course = floor(py/1.18);
	float grain = hash(vec2(floor(c.m.x/cb+0.5),course)+c.seed);
	float reveal = abs(fract(py/1.18+0.5)-0.5)*1.18;
	float gap = strip_coverage(reveal,0.011,max(0.001,c.fh*(1.0-c.aa)*0.1));
	colc *= (0.94+0.10*grain)*(1.0-0.52*gap);
	if (py<0.48) colc=mix(colc,c.frame*0.42,0.77);
	if (py<0.11) colc*=0.54;
	float cw = concrete ? 0.45 : 0.4;
	float soff = H - 1.0;
	if (py > soff) {   // the fascia: a deep band over the recess, a reveal under it
		Surf s = flat_surf((concrete ? c.wall : c.frame) * (py < soff + 0.08 ? 0.4 : 1.0), 0.4);
		s.metal = concrete ? 0.0 : 0.5;
		return s;
	}
	if (abs(lx) > cb * 0.5 - cw || c.m.x < cw || c.m.x > c.len - cw) {   // the columns
		Surf s = flat_surf(colc * (0.87 + 0.13 * smoothstep(0.0,0.08,cb*0.5-abs(lx))), concrete ? 0.8 : 0.25);
		s.metal = concrete ? 0.0 : 0.8;
		// the fire department connection on the first column: a brass Siamese, two capped inlets
		vec2 fp = vec2(c.m.x - cb, py - 0.75);
		if (abs(fp.x) < 0.3 && abs(fp.y) < 0.2) {
			bool brass = length(vec2(abs(fp.x) - 0.13, fp.y)) < 0.085 || (abs(fp.x) < 0.04 && fp.y < 0.0) || (abs(fp.y + 0.02) < 0.04 && abs(fp.x) < 0.13);
			if (brass) { s.alb = vec3(0.62, 0.45, 0.18) * (length(vec2(abs(fp.x) - 0.13, fp.y)) < 0.05 ? 0.7 : 1.0); s.metal = 0.9; s.rough = 0.3; }
		}
		return s;
	}
	// the recess, traced from the column line: x across the bay, y up, z in
	float R = c.kind==K_MIDC ? 1.55 : 3.5;
	vec3 d = c.d;
	vec3 o = vec3(lx, py, 0.0);
	float hw = cb * 0.5 - cw;
	float tx = ((d.x > 0.0 ? hw : -hw) - o.x) / d.x;
	float ty = d.y > 0.0 ? (soff - o.y) / d.y : -o.y / d.y;
	float tz = R / d.z;
	float t = min(min(tx, ty), tz);
	vec3 p = o + d * t;
	if (t == tz) {
		// the lobby's glass wall: tall panes, a door pair in the middle of the door bay
		float gx = fract((p.x + 0.75) / 1.5);
		bool fr = gx < 0.03 || p.y < 0.08 || abs(p.y - 2.6) < 0.04 || p.y > soff - 0.08;
		if (fr) { Surf s = flat_surf(c.frame * 1.2, 0.3); s.metal = 0.7; return s; }
		Surf s = flat_surf(c.FD.rgb * 0.2, 0.04); s.spec = 0.6;
		// one lobby behind all the bays: its desk faces the door, the elevators run along the back
		float bx = c.m.x - lx + p.x - (c.door_at >= 0.0 ? c.door_at : c.len * 0.5);
		s.emi = lobby_inside(vec2(bx, p.y), d, c.len, H - 0.5, c.seed, c.office_use) * (1.0 - c.fres * 0.8) * 0.5;
		// Dark gasket, paired transom and a low kick plate.
		if (c.kind==K_MIDC) {
			if (p.y<0.27 || abs(p.y-3.13)<0.066 || min(gx,1.0-gx)<0.036) return flat_surf(c.frame*0.72,0.30);
			s.emi*=0.66;
			s.spec=0.78;
		}
		return s;
	}
	if (t == ty && d.y > 0.0) {   // the soffit: aluminium panels, downlights in rows
		vec2 dl = fract(vec2(p.x / 1.5, p.z / 1.2)) - 0.5;
		Surf s = flat_surf(vec3(0.62, 0.62, 0.6) * (fract(p.z / 0.6) < 0.04 ? 0.7 : 1.0), 0.4);
		if (length(dl) < 0.07) s.emi = vec3(1.6, 1.45, 1.2);
		return s;
	}
	if (t == ty) {   // the granite paving under the canopy of the tower
		vec2 tl = fract(p.xz / vec2(0.9, 0.6));
		// The deeper the paving is behind the lintel, the less open
		// sky it sees. The projected floor would otherwise be sunlit.
		float shelter = mix(0.80,0.26,smoothstep(0.0,R,p.z));
		return flat_surf(shelter*vec3(0.28, 0.27, 0.27) * (min(tl.x, tl.y) < 0.03 ? 0.7 : 1.0) * (0.9 + 0.15 * hash(floor(p.xz / vec2(0.9, 0.6)))), 0.3);
	}
	Surf s = flat_surf(colc * 0.75, concrete ? 0.8 : 0.3);   // the column's side, in the recess
	s.metal = concrete ? 0.0 : 0.8;
	return s;
}

// quoins: long and short stones up the street corners (not where a neighbour abuts) of stone,
// Georgian and Romanesque fronts, and of about half the brick and stucco ones, the full height
// from the base (or from over the shopfront) to the frieze under the cornice
bool quoined(Ctx c) {
	// a brick front that keys its piano nobile's lintels (fragment(): tiered) dresses its corners too
	bool keyed_pn = c.kind == K_BRICK && c.lint == L_FLAT && c.top > c.fh * 4.0 && c.seed > 0.3;
	return c.kind == K_STONE || (c.kind == K_BRICK && c.lint == L_KEY) || keyed_pn || c.kind == K_ROMAN
		|| ((c.kind == K_BRICK || c.kind == K_STUCCO) && hash(vec2(c.seed, 57.0)) < 0.5);
}
vec4 quoin(Ctx c) {
	if (!c.street || c.party || !(c.corner0 || c.corner1) || !c.quoins) return vec4(-1.0);
	float y0 = c.gk == G_NONE || c.gk == G_DOOR ? 0.0 : c.fh;
	if (c.m.y < y0 || c.m.y > c.top - 1.05) return vec4(-1.0);
	float qd = min(c.corner0 ? c.m.x : 1e6, c.corner1 ? c.len - c.m.x : 1e6);
	float qc = fract((c.m.y - y0) / 0.62);
	float qw = qc < 0.5 ? 0.85 : 0.55;
	if (qd >= qw) return vec4(-1.0);
	bool joint = qc < 0.04 || abs(qc - 0.5) < 0.04 || abs(qd - qw) < 0.03;
	return vec4(c.tr * (joint ? 0.6 : 1.0 - 0.06 * hash(vec2(floor((c.m.y - y0) / 0.31), c.seed))), 1.0);
}

bool masonry_skin(int kind) {
	return kind <= K_STONE || kind == K_DECO || kind == K_TERRA || kind == K_ROMAN || kind == K_MILL || kind == K_STUCCO;
}

Surf masonry_cap(Ctx c, Surf s) {
	if (c.len>1.6 && c.m.y>c.top-1.05 && c.m.y<c.top-0.75) {
		s.alb = c.tr*0.92;
		s.nm = vec3(0.5,0.5,1.0);
	} else if (c.party && c.len>3.0) return party_wall(c,s);
	return s;
}

Surf detail(Ctx c, Surf S) {
	// a leader (downpipe) down the end of a walk-up's street front: from the gutter under the
	// cornice to a shoe at the pavement, strapped every 2 m, painted dark or gone green with copper
	if (c.street && !c.party && c.len > 6.0 && (c.kind == K_BRICK || c.kind == K_STUCCO || c.kind == K_CLAP || c.kind == K_ROMAN || c.kind == K_TUDOR) && hash(vec2(c.seed, 91.0)) < 0.7) {
		// at the end that meets a neighbour, or well clear of a quoined street corner
		float px0 = hash(vec2(c.seed, 92.0)) < 0.5 ? 0.22 : c.len - 0.22;
		if (c.corner0 && !c.corner1) px0 = c.len - 0.22;
		else if (c.corner1 && !c.corner0) px0 = 0.22;
		else if (c.corner0 && c.corner1) px0 = px0 < 1.0 ? 1.2 : c.len - 1.2;
		float u = (c.m.x - px0) / 0.06;
		if (abs(u) < 1.0 && c.m.y < c.top - 0.9) {
			float cyl = sqrt(1.0 - u * u);
			vec3 pc = hash(vec2(c.seed, 93.0)) < 0.25 ? vec3(0.18, 0.32, 0.26) : vec3(0.09, 0.09, 0.1);
			Surf s = flat_surf(pc * (0.55 + 0.6 * cyl), 0.4); s.metal = 0.3;
			if (abs(fract(c.m.y / 2.0) - 0.5) < 0.02) s.alb *= 0.6;   // the straps
			if (c.m.y < 0.3) s.alb *= 0.7;                              // the shoe
			return s;
		}
		if (abs(c.m.x - px0) < 0.1 && abs(fract(c.m.y / 2.0) - 0.5) < 0.02 && c.m.y < c.top - 0.9) return flat_surf(vec3(0.08), 0.5);   // strap ears
	}
	if (c.gk == G_LOBBY && MODERN_LOBBY(c.kind) && c.m.y < 2.0 * c.fh && c.top > 4.0 * c.fh) return modern_lobby(c, S);
	if (c.gk != G_NONE && c.m.y < c.fh && !(c.gk == G_LOADING && c.m.y > c.fh)) {
		Surf G = ground_floor(c, S);
		if (G.alb.r >= 0.0) return G;
	}
	bool curtain = c.kind == K_CURTAIN || c.kind == K_FINS || c.kind == K_DIAGRID;
	if (curtain) return curtain_wall(c, S);
	// a frieze under the roof line of masonry fronts
	if (masonry_skin(c.kind) && (c.party || c.m.y>c.top-1.05 && c.m.y<c.top-0.75 && c.len>1.6)) return masonry_cap(c,S);
	if (!c.body) return S;
	if (c.kind == K_RIBBON || c.kind == K_METAL) {
		// a continuous band of glass the wall's whole length
		if (c.py > c.y0 && c.py < c.y1 && c.m.x > 0.3 && c.m.x < c.len - 0.3) {
			float mu = 1.5;
			float mx = (fract(c.m.x / mu) - 0.5) * mu;
			vec2 g = vec2(mx, c.py) + c.d.xy / c.d.z * 0.1;
			bool lit = hash(vec2(floor(c.m.x / 3.0) + c.seed * 9.0, c.fl)) < c.occ && c.lit_floor;
			return glass_pane(c.lamp_share, g, vec2(-mu * 0.5, c.y0), vec2(mu * 0.5, c.y1), c.d, mu * 3.0, c.fh, c.r, lit, true, c.FD, c.frame, 1.0, 1.0, 0.03, true, c.fres, c.wear, c.aa, c.office_use, c.room_detail, c.sky_access, floor(c.m.x/mu), false);
		}
		return wall_between(c, S, vec2(c.px, c.py));
	}
	return storey(c, S);
}

// Coarse skyline occlusion for specular light. Trace just the envelope of
// nearby lots. Fine detail remains with the engine's sky, probes and SSR.
uniform sampler2D city_heights : filter_linear, repeat_disable;
uniform sampler2D city_boxes : filter_nearest, repeat_disable;
uniform bool has_city_boxes = false;
uniform sampler2D city_bays : filter_nearest, repeat_disable;
uniform sampler2D city_ground : filter_linear_mipmap, repeat_disable;
uniform bool has_city_ground = false;
uniform sampler2D city_canopy : filter_linear_mipmap, repeat_disable;
uniform bool has_city_canopy = false;
uniform vec4 field_bounds = vec4(0.0);
uniform vec2 field_texel = vec2(2.0);
uniform vec3 district_horizon : source_color = vec3(0.75,0.8,0.9);
uniform vec3 district_sun = vec3(0.0,1.0,0.0);
uniform float district_clear = 0.0;
uniform float district_mix = 0.0;
uniform int district_steps = 8;
uniform vec3 district_zenith : source_color = vec3(0.16,0.38,0.8);
uniform float district_cover = 0.0;
#include "res://harbor_clouds.gdshaderinc"

vec4 district_reflection(vec3 pos, vec3 ray, vec3 normal, float rough, float footprint, bool detailed) {
	vec2 extent = field_bounds.zw;
	vec2 axis = vec2(ray.x,-ray.z);
	float horizontal = max(length(axis),0.001);
	vec2 along = axis/horizontal;
	vec2 across = vec2(-along.y,along.x);
	float cell = max(field_texel.x,field_texel.y);
	vec2 origin = vec2(pos.x,-pos.z) + vec2(normal.x,-normal.z)*cell*1.2;
	float weight = 0.0;
	// A narrow office across an alley can fall entirely between the
	// origin and the first old tap. Spend the first four samples on
	// the near street for sharp glass. Preserve the preset tap budget.
	float near_street = detailed ? 1.0-smoothstep(0.125,0.20,rough) : 0.0;
	float distance_m = mix(10.0,4.5,near_street);
	float previous = 0.0;
	float previous_roof = 0.0;
	float strongest = 0.0;
	float reach = 0.0;
	float spread = 0.0;
	float summit = 0.0;
	vec3 finish = vec3(0.0);
	float interval = 0.0;
	float step_end = 0.0;
	float roof_share = 0.0;
	// Eight to sixteen visibility taps, then two lateral taps for the dominant
	// obstruction. Keep partial skyline coverage soft across a roof edge.
	for (int j=0; j<district_steps; j++) {
		vec2 st = (origin + distance_m*axis-field_bounds.xy)/extent;
		float h = pos.y + ray.y*distance_m;
		if (h<0.0 || any(lessThan(st,vec2(0.0))) || any(greaterThan(st,vec2(1.0)))) break;
		vec4 surface = textureLod(city_heights,st,0.0);
		float roof = surface.r;
		float blur = 1.5+distance_m*rough*rough;
		if (detailed) blur = max(0.62,0.24*cell + 0.44*footprint) + distance_m*rough*rough;
		float hit = smoothstep(-blur,blur,roof-h)*smoothstep(3.0,10.0,roof);
		float contribution = hit*(1.0-weight);
		if (contribution>strongest) {
			strongest = contribution;
			// Crossing a level roof from above differs from entering a
			// taller vertical wall. Estimate the crossing inside the step.
			float gap = max(0.0,pos.y+ray.y*previous-previous_roof);
			float t = gap/max(0.001,gap+max(0.0,roof-h));
			reach = mix(previous,distance_m,clamp(t,0.25,0.95));
			spread = max(cell,(distance_m-previous)*horizontal*0.45);
			summit = roof;
			finish = surface.gba;
			interval = distance_m - previous;
			step_end = distance_m;
			roof_share = smoothstep(0.02,0.22,-ray.y)*(1.0-smoothstep(1.0,5.0,abs(roof-previous_roof)));
		}
		weight += contribution;
		if (weight>0.98) break;
		previous = distance_m;
		previous_roof = roof;
		float stride_m = j == 0 ? 8.0 : min(36.0,12.0 + 4.0*float(j));
		stride_m = mix(stride_m,min(36.0,5.5+2.0*float(j)+max(0.0,float(j)-2.0)*4.0),near_street);
		distance_m += stride_m;
	}
	// A miss leaves Godot's own sun, sky and street reflections intact.
	if (weight<=0.0) return vec4(0.0);
	// A coarse step can land 36 m behind the facade. Locate the
	// first edge before estimating orientation, otherwise alternating
	// roof and road samples make a flat wall swivel as the camera pans.
	if (roof_share < 0.5 && interval > 2.0*cell && rough < 0.2) {
		float lo = step_end-interval;
		float hi = step_end;
		float low_gap = 0.0;
		float high_gap = summit - max(3.0,pos.y+ray.y*hi);
		int refinements = detailed && district_steps>=10 ? 5 : 3;
		for (int j=0; j<refinements; j++) {
			float mid = (lo+hi)*0.5;
			vec2 test_uv = (origin+axis*mid-field_bounds.xy)/extent;
			vec4 edge = textureLod(city_heights,test_uv,0.0);
			float gap_at_mid = edge.r - max(3.0,pos.y+ray.y*mid);
			if (gap_at_mid>0.0) {
				high_gap = gap_at_mid;
				hi = mid;
				finish = edge.gba;
				summit = edge.r;
			}
			else {
				lo = mid;
				low_gap = gap_at_mid;
			}
		}
		// Sub-step crossing avoids a stair-step in reflected floor lines.
		reach = hi;
		if (detailed && low_gap<0.0 && high_gap>0.0) {
			reach = mix(lo,hi,-low_gap/(high_gap-low_gap));
		}
		spread = max(cell,(hi-lo)*horizontal);
	}
	vec2 uv = (origin+axis*reach-field_bounds.xy)/extent;
	vec2 offset = across*spread/extent;
	float left_h = textureLod(city_heights,uv-offset,0.0).r;
	float right_h = textureLod(city_heights,uv+offset,0.0).r;
	// A taller neighbour on the right turns the exposed face left.
	// Approximate the face orientation from the local height gradient.
	float slope = clamp((right_h-left_h)/max(summit,10.0),-1.0,1.0);
	vec2 outward = (-along-across*slope)*inversesqrt(1.0+slope*slope);
	// The atlas is sampled at roughly two metres per texel. Its
	// gradient alone makes a long flat wall change direction with
	// the eye. Favor the two surveyed wall axes away from corners.
	vec2 corner = vec2(0.0);
	vec4 bays = vec4(0.0);
	vec2 major = vec2(1.0,0.0);
	vec2 minor = vec2(0.0,1.0);
	if (detailed && roof_share<1.0) {
		vec2 layout_uv = uv+along*(0.65*cell)/extent;
		bays = textureLod(city_bays,layout_uv,0.0);
		if (bays.a<0.12) bays = vec4(1.0,1.0,1.0,0.0);      // (a design's outline, for the photographic look alone: mason.gd field)
		float angle = bays.r*PI;
		major = vec2(cos(angle),sin(angle));
		minor = vec2(-major.y,major.x);
		vec2 axes = vec2(dot(outward,major),dot(outward,minor));
		float confidence = smoothstep(0.04,0.46,abs(abs(axes.x)-abs(axes.y)));
		vec2 cardinal = abs(axes.x)>abs(axes.y) ? major*sign(axes.x) : minor*sign(axes.y);
		float facing = smoothstep(0.0,0.18,-dot(cardinal,along));
		if (bays.a>0.0) outward = normalize(mix(outward,cardinal,0.94*confidence*facing));
		// Re-intersect from the actual glass, removing the self-hit
		// bias used for the coarse search. Reject a different footprint
		// behind a thin wall or a grazing hit that missed the rectangle.
		if (has_city_boxes && bays.a>0.0 && rough<0.20) {
			vec4 box = textureLod(city_boxes,layout_uv,0.0);
			// The coarse sample can blend a pale low roof with a dark tower.
			// For a fitted wall, take its own height and pigment together.
			ivec2 city_size = textureSize(city_heights,0);
			ivec2 cell_id = clamp(ivec2(layout_uv*vec2(city_size)),ivec2(0),city_size-ivec2(1));
			vec4 plate = texelFetch(city_heights,cell_id,0);
			float entry = -1.0;
			float width = 0.0;
			vec2 fitted = outward;
			vec2 from = vec2(pos.x,-pos.z)-box.xy;
			if (min(box.z,box.w)>0.0) {
				vec2 start = vec2(dot(from,major),dot(from,minor));
				vec2 dir = vec2(dot(axis,major),dot(axis,minor));
				vec2 inv = mix(vec2(-1.0),vec2(1.0),step(vec2(0.0),dir))/max(abs(dir),vec2(0.00001));
				vec2 mid = -start*inv;
				vec2 span = box.zw*abs(inv);
				vec2 front = mid-span;
				entry = max(front.x,front.y);
				float exit_d = min(mid.x+span.x,mid.y+span.y);
				if (entry<exit_d) {
					fitted = front.x>front.y ? -major*sign(dir.x) : -minor*sign(dir.y);
					width = front.x>front.y ? 2.0*box.w : 2.0*box.z;
				}
			} else if (box.z < -0.25) {
				// An angled or re-entrant edge. Reject the extension of the
				// plane beyond either end, including across an open court.
				vec2 tangent = vec2(cos(box.w),sin(box.w));
				vec2 normal2 = vec2(-tangent.y,tangent.x);
				float speed = dot(axis,normal2);
				if (abs(speed)>0.05) {
					entry = -dot(from,normal2)/speed;
					if (abs(dot(from+entry*axis,tangent))<=-box.z) {
						fitted = -sign(speed)*normal2;
						width = -2.0*box.z;
					}
				}
			}
			if (width>0.0 && entry>0.4 && abs(entry-reach)*horizontal<4.0*cell && pos.y+entry*ray.y<plate.r+0.8) {
				outward = fitted;
				reach = entry;
				origin = vec2(pos.x,-pos.z);
				uv = (origin+axis*entry-field_bounds.xy)/extent;
				summit = plate.r;
				finish = plate.gba;
				if (box.z<0.0) {
					major = vec2(-outward.y,outward.x);
					minor = outward;
					corner = box.xy+major*box.z;
				} else {
					corner = box.xy-major*box.z-minor*box.w;
				}
				// Fit a whole number of bays on the short return too.
				bays.g = width/(8.0*max(1.0,round(width/max(1.0,bays.g*8.0))));
			}
		}
	}
	vec2 sun = vec2(district_sun.x,-district_sun.z);
	float diffuse = mix(max(dot(outward,sun),0.0),max(district_sun.y,0.0),roof_share);
	float hit_y = max(0.0,pos.y+ray.y*reach);
	float exposure = smoothstep(4.0,60.0,hit_y);
	// The lateral taps used for the normal usually see this same wall.
	// Measure its sky access in the street instead. Keep the probe
	// between the reflector and the hit, including in narrow alleys.
	float run_back = min(18.0,0.52*reach*horizontal);
	float obstruction = textureLod(city_heights,uv-along*run_back/extent,0.0).r;
	float openness = 1.0-smoothstep(0.0,12.0+2.0*run_back,obstruction-hit_y);
	openness = mix(openness,1.0,roof_share);
	// Recover the adjacent facade's linear palette from its filtered
	// height-weighted color. Rooftops are more neutral than masonry.
	vec3 wall = clamp(finish/max(summit,0.01),vec3(0.025),vec3(0.85));
	// A top plane gets direct sun and is typically lighter than
	// its wall. Keep a stable per-roof value across the whole image.
	float roof_value = clamp(0.20+0.52*lum(wall),0.23,0.49);
	vec3 albedo = mix(wall,roof_value*vec3(1.02,1.0,0.96),roof_share);
	// Sample the sun path from the reflected hit, not the viewing pane.
	// Test both the alley and the opposite street on detailed faces.
	float visibility = mix(0.16,1.0,exposure);
	if (detailed && district_clear*diffuse>0.01) {
		float run = max(26.0,cell*4.0);
		vec2 sample_uv = uv + sun*run/extent;
		if (all(greaterThanEqual(sample_uv,vec2(0.0))) && all(lessThanEqual(sample_uv,vec2(1.0)))) {
			float above = textureLod(city_heights,sample_uv,0.0).r-hit_y-run*district_sun.y;
			float penumbra = max(4.0,cell);
			float occlusion = smoothstep(-penumbra,penumbra,above);
			float near_run = max(8.0,cell*1.6);
			float near_h = textureLod(city_heights,uv+sun*near_run/extent,0.0).r;
			float near_gap = near_h-hit_y-near_run*district_sun.y;
			occlusion = max(occlusion,smoothstep(-cell,cell,near_gap));
			visibility = mix(0.48,1.0,exposure)*(1.0-0.84*occlusion);
		}
	}
	float lit = district_clear*diffuse*visibility;
	vec3 fill = district_horizon * (0.055 + 0.68*albedo) * mix(0.38,1.0,openness);
	vec3 sunlight = mix(vec3(1.0,0.66,0.39),vec3(1.0,0.94,0.85),smoothstep(0.04,0.58,district_sun.y));
	vec3 daylight = 3.05*sunlight*lit*albedo;
	// Keep facade detail in the reflected world, independent of the
	// receiving pane. Read one unfiltered layout just inside the hit, so
	// adjacent buildings never interpolate angles or bay spacing.
	if (detailed && roof_share<1.0) {
		// Integrate the wider reflected footprint on grazing walls.
		float facing = max(0.28,-dot(along,outward));
		float blur_m = (footprint + 0.55*reach*rough*rough)/facing;
		float detail = (1.0-smoothstep(0.45,2.4,blur_m))*(1.0-roof_share);
		vec2 hit = origin+axis*reach-corner;
		float floor_pitch = 3.55;
		float row = abs(fract(hit_y/floor_pitch)-0.53)*floor_pitch;
		if (bays.a<=0.0) bays = vec4(0.0,0.4,0.66,0.59);
		vec2 plan = vec2(dot(hit,major),dot(hit,minor));
		vec2 face = vec2(dot(outward,minor),dot(outward,major));
		float pitch = max(1.0,8.0*bays.g);
		vec2 bay = abs(fract(plan/pitch)-0.5)*pitch;
		float hw = 0.5*pitch*min(0.91,bays.b);
		float hh = 0.5*floor_pitch*bays.a;
		float w = clamp(0.12+0.46*blur_m,0.15,0.92);
		vec2 lights = 1.0-smoothstep(vec2(hw-w),vec2(hw+w),bay);
		float window = (1.0-smoothstep(hh-w,hh+w,row))*dot(lights,face*face);
		// Pressure caps and the shade of the head remain aligned
		// with the reflected facade, even across several receiving lites.
		float across_bay = dot(bay,face*face);
		float cap = (1.0-smoothstep(0.0,w+0.05,across_bay))*min(0.56,0.09/w);
		float head = fract(hit_y/floor_pitch)*floor_pitch - 0.53*floor_pitch;
		float reveal = smoothstep(hh-0.48-w,hh+w,head);
		window *= 1.0-cap;
		// Group shades in pairs on the reflected building's own grid.
		vec2 suites = floor(plan/(2.0*pitch));
		float floor_id = floor(hit_y/floor_pitch);
		vec2 shades = vec2(hash(vec2(suites.x,floor_id)),hash(vec2(suites.y,floor_id)));
		float roller = dot(shades,face*face);
		// A recessed window sees less sky below a projecting head.
		// Filter the rail with the same footprint as the glazing grid.
		float local_y = fract(hit_y/floor_pitch)*floor_pitch;
		float lowered = smoothstep(-w,w,local_y-(0.53*floor_pitch+hh-1.9*hh*roller));
		float sunshade = lowered*(1.0-smoothstep(0.4,1.5,blur_m));
		// Facing glass returns more of the sky on exposed upper floors.
		// Down near the street its opposite rooms stay dark.
		// Track the recessed glass separately from the painted facade.
		// The street wall catches diffuse sky even when the sun is behind it.
		float sky_view = mix(0.24,1.0,openness)*(0.44+0.56*exposure);
		fill += district_horizon * albedo * (0.32+0.66*sky_view)*detail;
		// Carry the neighbour's coating through the vision panels too.
		// Keep punched openings independent of brick and stone color.
		float curtain = smoothstep(0.92,0.99,bays.b);
		vec3 film = clamp(wall/max(0.03,lum(wall)),vec3(0.48),vec3(1.42));
		vec3 reflected_window = district_horizon*mix(0.014,0.14,exposure*openness);
		reflected_window *= mix(vec3(1.0),film,curtain);
		reflected_window *= 0.80 + 0.54*sunshade + (roller-0.5)*0.24*detail;
		// A pale blind faces the sun even when its frame is dark.
		daylight = mix(daylight, 0.065*daylight + 0.24*sunlight*lit*sunshade,window*detail);
		fill = mix(fill,reflected_window,0.90*window*detail);
		// A shallow continuous sill casts a shadow on the wall below,
		// while the upward-facing lip catches a strip of skylight.
		float sill = head+hh;
		float lip = 1.0-smoothstep(0.0,w+0.06,abs(sill+0.045));
		float under = 1.0-smoothstep(0.0,w+0.14,abs(sill+0.22));
		float falloff = detail*min(1.0,0.19/w)*dot(lights,face*face);
		fill += district_horizon * (0.14+0.26*openness)*lip*falloff;
		float shadow = 1.0-0.58*reveal*detail*window-0.32*under*falloff;
		fill *= shadow;
		daylight *= shadow;
	}
	float veil = 1.0-exp(-0.00085*reach);
	vec3 reflected = mix(fill+daylight,district_horizon,veil);
	return vec4(reflected,district_mix*weight);
}

#include "res://day_light.gdshaderinc"
#include "res://glass_look.gdshaderinc"

void vertex() {
	w_n = normalize((MODEL_MATRIX * vec4(NORMAL, 0.0)).xyz);
	TANGENT = normalize(cross(vec3(0.0, 1.0, 0.0), NORMAL + vec3(1e-4, 0.0, 0.0)));
	BINORMAL = vec3(0.0, 1.0, 0.0);
	v_c0 = CUSTOM0;
	v_c1 = CUSTOM1;
	v_uv2 = UV2;
	if (photo_look.x > 0.5 && fam_fixed < 0) {      // the photographic look's stone and brick (wall_look.gdshaderinc)
		int layer = int(fam_f[int(round(CUSTOM0.x))].x);
		bool brick = layer < 3 || layer == 5;
		// (planks, metal and painted brick keep their paint)
		if (layer != 8 && layer != 9 && layer != 11) COLOR.rgb = wall_paint(COLOR.rgb, vec3(0.8, 0.0, brick ? 1.0 : 2.0), true);
		v_c1.rgb = trim_paint(v_c1.rgb, vec3(0.8, 0.0, 0.0));
		COLOR.rgb = wall_calm(COLOR.rgb);
	}
}

// Fraction of the local sky blocked in one direction. Heights live in
// east/north metres. Normalizing by slant distance avoids an angle lookup.
uniform float canyon_strength = 0.0;
uniform float indirect_fill = 1.0;
float skyline_mask(vec2 origin, vec2 offset_m, float elevation) {
	vec2 st = (origin+offset_m)/field_bounds.zw;
	if (any(lessThan(st,vec2(0.0))) || any(greaterThan(st,vec2(1.0)))) return 0.0;
	float dz = max(0.0,textureLod(city_heights,st,0.0).r-elevation-0.6);
	return dz * inversesqrt(dot(offset_m,offset_m)+dz*dz);
}

void fragment() {
	vec2 m = UV;
	float len = v_uv2.x;
	float top = v_uv2.y;
	int flags = int(round(COLOR.a * 255.0));
	bool party = (flags & 64) != 0;
	int fid = fam_fixed >= 0 ? fam_fixed : int(round(v_c0.x));
	vec4 FA = fam_a[fid]; vec4 FB = fam_b[fid]; vec4 FC = fam_c[fid]; vec4 FD = fam_d[fid];
	vec4 FE = fam_e[fid]; vec4 FF = fam_f[fid]; vec4 FG = fam_g[fid];

	Ctx c;
	c.ornament = 0;
	for (int oi=0; oi<4; oi++) {
		if (fid==ornate_base[oi] || fid==ornate_alt[oi]) c.ornament=oi+1;
	}
	// Retain open display windows on the historic ornamented families.
	// The same catalogue range also includes apartments and office suites.
	c.unobstructed = fid >= district_range.x && fid <= district_range.y
		&& (int(FC.x)==K_TERRA || int(FC.x)==K_CASTIRON);
	c.clear_lite = fid == screen_ids.x || fid == screen_ids.z;
	c.smoked_lite = fid == screen_ids.y || fid == screen_ids.w;
	c.revival = fid == revival_ids.x || fid == revival_ids.y;
	c.m = m; c.len = len; c.top = top;
	c.kind = int(FC.x); c.shape = int(FC.y); c.lint = int(FC.z);
	c.gk = int(round(v_c0.y)); c.door_at = v_c0.z; c.office_use = fam_fixed < 0 && v_c0.w > 3.5;
	float wall_seed = v_c0.w - (c.office_use ? 4.0 : 0.0);
	c.fitted = fam_fixed < 0 && wall_seed > 1.5;
	c.seed = wall_seed - (c.fitted ? 2.0 : 0.0);
	bool named = fam_fixed >= 0 && (flags & 1) != 0;
	ivec3 by_name = named ? ivec3(round(COLOR.rgb*255.0)) : ivec3(0);
	int coating = by_name.r & 15;
	c.back = by_name.r >> 4;
	if (named) c.office_use = c.back == BACK_OFFICE;
	float grade_band = floor(v_c1.a*0.5);
	c.wear = v_c1.a-2.0*grade_band;
	// the player's window frames (facades.gd FRAMES, in linear light)
	if (grade_band >= 4.0) {
		int frame = int(grade_band) / 4;
		grade_band -= 4.0 * float(frame);
		if (frame == 1) FE.rgb = vec3(0.0252,0.0296,0.0343);
		else if (frame == 2) FE.rgb = vec3(0.1746,0.0865,0.0382);
		else if (frame == 3) FE.rgb = vec3(0.3372,0.3712,0.3813);
		else if (frame == 4) FE.rgb = vec3(0.5271,0.4020,0.2232);
		else FE.rgb = vec3(0.7157,0.6867,0.6172);
	}
	vec3 trim_in = v_c1.rgb;
	if (fam_fixed >= 0) { c.gk = 0; c.door_at = -1.0; c.seed = fract(top * 0.137); c.wear = 0.3; trim_in = vec3(0.75, 0.72, 0.66); }
	// One coating per building. Keep the family palette, with a small
	// neutral-to-cool manufacturing variation shared by every elevation.
	FD.rgb *= mix(vec3(1.06,1.01,0.94),vec3(0.91,1.00,1.08),c.seed);
	if (named) {
		int metal = by_name.g*256+by_name.b;
		FE.rgb = pow(vec3(float(metal>>11)/31.0,float((metal>>5)&63)/63.0,float(metal&31)/31.0),vec3(2.2));
		FD.rgb = glass_filters[coating]*0.30;
	}
	c.fh = FB.x; c.FB = FB; c.FD = FD;
	c.frame = FE.rgb; c.rustic = FE.a; c.accent = FG.rgb; c.pier = FG.a;
	c.shutters = c.seed < FC.w;
	c.street = (flags & 32) != 0;
	c.vac = fam_fixed >= 0 ? 0.0 : float(flags & 15) / 15.0;   // share of this building's shop units standing empty (the game's leases)

	// ---- the wall material: a tiling texture recoloured to the building's own colour
	float layer = FF.x;
	// (an accent of the same stone as the trim: vertex() gives that its color by daylight)
	if (photo_look.x > 0.5 && fam_fixed < 0 && layer != 8.0 && layer != 9.0 && layer != 11.0) c.accent = wall_paint(c.accent, vec3(0.8, 0.0, 0.0), true);
	if (photo_look.x > 0.5) { c.accent = wall_calm(c.accent); c.frame = wall_calm(c.frame); }
	// (and no sheet of glass is framed in sky blue: aluminum, bronze or black. A blue frame keeps a quarter of its blue; navy,
	// teal and blue-green keep all, as in mason.gdshader)
	if (photo_look.y > 0.5 && (c.kind==K_CURTAIN || c.kind==K_FINS || c.kind==K_DIAGRID || c.kind==K_RIBBON || c.kind==K_MIDC)) {
		float grey = lum(c.frame), blue = c.frame.b-c.frame.r;
		if (c.frame.b-c.frame.g>0.25*blue) c.frame = mix(c.frame,vec3(0.97,1.0,1.04)*grey,0.75*clamp(2.0*blue/max(grey,0.01),0.0,1.0)*smoothstep(0.04,0.08,grey));
	}
	vec3 tuv = vec3(m.x / FF.y, -m.y / FF.y, layer);
	// render and stucco: the photographed grain is about 4x too coarse at the family's tile size, so
	// the grain (colour, normal, roughness) comes from a tile a quarter the size, and the tile at full
	// size, blurred, carries only the broad patchiness of the render
	bool all_glass = photo_look.y > 0.5 && fam_fixed >= 0 && c.kind == K_CURTAIN;      // (a sheet by name has no stone in it to look up)
	// The photographic look lays brick itself, as on the houses of the library (wall_look.gdshaderinc). The photographed brick came
	// round again every 2 m or less, blotched and with green in its joints; without it a wall reads three pictures fewer.
	int li = int(layer);
	bool laid = photo_look.x > 0.5 && fam_fixed < 0 && (li < 3 || li == 5);
	bool render_l = !all_glass && (int(layer) == 3 || int(layer) == 10 || int(layer) == 7);
	vec3 broad = vec3(1.0);
	if (render_l) {
		vec3 bl = textureLod(tex_diff, tuv, 4.0).rgb;
		if (OUTPUT_IS_SRGB) bl = pow(bl, vec3(2.2));
		// render's broad patchiness up to 25%; stone panels (layer 7) only 5%, they come from one quarry
		float bk = int(layer) == 7 ? 0.05 : 0.25;
		broad = vec3(clamp(lum(bl) / max(lum(tex_avg[int(layer)]), 0.04), 1.0 - bk, 1.0 + bk));
		tuv.xy *= 4.0;
	}
	vec3 tex = vec3(0.2);
	if (!all_glass && !laid) tex = texture(tex_diff, tuv).rgb;
	// Compatibility samples sRGB directly. Match the linear texture averages and palette.
	if (OUTPUT_IS_SRGB) tex = pow(tex, vec3(2.2));
	tex *= broad;
	vec3 avg = tex_avg[int(layer)];
	vec3 base = mix(tex, tex / max(avg, vec3(0.04)) * COLOR.rgb, FF.z);
	bool factory = int(FC.x)==K_MILL || int(FC.x)==K_SHED || int(FC.x)==K_DAYLIGHT || int(FC.x)==K_METAL;
	if (laid) base = COLOR.rgb;
	else if (factory) {
		float grain = clamp(lum(tex)/max(lum(avg),0.04),0.65,1.35);
		base = mix(base,COLOR.rgb*grain,0.85);
	}
	vec3 arm = vec3(1.0, 0.5, 0.0);
	vec2 brick_lean = vec2(0.0);
	if (laid) {
		float rough = 0.88;
		vec2 wide = vec2(length(vec2(pixel_share*dFdx(m.x), pixel_share*dFdy(m.x))), length(vec2(pixel_share*dFdx(m.y), pixel_share*dFdy(m.y))));
		brick_lean = wall_face(m, wide, vec3(0.88, 0.0, 1.0), c.seed, base, rough);
		arm.g = rough;
	} else if (!all_glass) arm = texture(tex_arm, tuv).rgb;
	vec2 wall_pixel = max(pixel_share*fwidth(m),vec2(0.001));
	if (li == 7) {
		// dressed ashlar (limestone, brownstone): the photo's courses read as logs, so its grain
		// alone is kept (sampled 4x finer, above) and the blocks are laid here: courses 0.6 m,
		// blocks 0.9-1.5 m, a thin recessed joint, each block cut from a slightly different bed
		// courses a sixth of a storey, blocks a half or a third of a bay, broken bond course to
		// course: the joints line up with the window grid
		float ch = FB.x / 6.0;
		float crs = floor(m.y / ch);
		float bayw = len / max(1.0, floor(len / FA.x));
		float bl = bayw / (mod(crs, 2.0) < 1.0 ? 2.0 : 3.0);
		float bx = (m.x + (mod(crs, 2.0) < 1.0 ? 0.0 : bl * 0.5)) / bl;
		float bid = hash(vec2(floor(bx), crs) + c.seed * 13.0);
		base = COLOR.rgb * mix(1.0, clamp(lum(tex) / max(lum(tex_avg[7]), 0.04), 0.5, 1.5), c.fitted ? 0.07 : 0.25);   // the family's stone, the photo's grain only faintly
		float bed = hash(vec2(crs,c.seed*19.0));
		float courses = 1.0-smoothstep(0.22,0.85,wall_pixel.y/ch);
		float blocks = courses*(1.0-smoothstep(0.25,0.90,wall_pixel.x/bl));
		float tone = (bid-0.5)*(0.115+0.075*c.wear)*blocks*(photo_look.x>0.5 ? 1.5 : 1.0);
		base *= vec3(1.0+tone,1.0+tone*0.89,1.0+tone*0.74)*(1.0+0.07*(bed-0.5)*courses);
		float jx = min(fract(bx), 1.0 - fract(bx)) * bl, jy = min(fract(m.y / ch), 1.0 - fract(m.y / ch)) * ch;
		// Integrate the actual joint width before the course goes subpixel.
		float radius = c.fitted ? 0.003 : 0.008;
		float vertical = mix(2.0*radius/bl,strip_coverage(jx,radius,wall_pixel.x),blocks);
		float horizontal = mix(2.0*radius/ch,strip_coverage(jy,radius,wall_pixel.y),courses);
		if (c.fitted) base *= 1.0-max(0.085*vertical,0.14*horizontal);
		else {
			float lip = strip_coverage(jy-0.014,0.006,wall_pixel.y)*courses;
			base *= 1.0-0.4*(vertical+horizontal-vertical*horizontal)
				+ 0.06*lip*step(fract(m.y/ch),0.5);
		}
	}
	if (!laid && (li == 0 || li == 1 || li == 2 || li == 5 || li == 11)) {
		// every brick fired a little differently: lighter, darker, a little redder or browner
		vec2 bc = vec2(m.x / 0.215 + 0.5 * mod(floor(m.y / 0.067), 2.0), m.y / 0.067);
		float bh = hash(floor(bc) + c.seed * 31.0);
		float resolve = 1.0-smoothstep(0.30,0.95,max(wall_pixel.x/0.215,wall_pixel.y/0.067));
		vec3 fired = vec3(0.9 + 0.2 * bh, 0.9 + 0.18 * fract(bh * 7.3), 0.9 + 0.16 * fract(bh * 3.1));
		base *= mix(vec3(1.0,0.99,0.98),fired,resolve);
	}
	// (stone, concrete and render: the grain of the design library's, wall_look.gdshaderinc)
	if (photo_look.x > 0.75 && !all_glass && (li == 3 || li == 4 || li == 6 || li == 7 || li == 10)) {
		float wide = max(wall_pixel.x, wall_pixel.y);
		base *= 1.0 + 0.30 * smoothstep(0.003, 0.012, wide) * wall_sand(m, wide);
	}
	float grime = 0.3 * STAINS + 0.6 * c.wear;
	float big = wall_noise(vec2(m.x * 0.11 + c.seed * 37.0, m.y * 0.09 + c.seed * 13.0));
	float streak = wall_noise(vec2(m.x * 1.9 + c.seed * 11.0, m.y * 0.07));
	// Long streaks and soot under the cornice. Ground contact follows below.
	float soot = wall_noise(vec2(m.x * 0.9 + c.seed * 7.0, m.y * 0.25));
	float shed_k = (int(FC.x) == K_MIDC || int(FC.x) == K_RIBBON || int(FC.x) == K_METAL || int(FC.x) == K_CONTEMP) ? 0.33 : 1.0;   // panels shed streaks
	float dirt = grime * (0.22 * shed_k * smoothstep(0.55, 0.95, streak) * smoothstep(0.0, 6.0, top - m.y)
		+ (0.12 + 0.16 * soot) * smoothstep(top - 4.0, top - 0.6, m.y) * (1.0-smoothstep(top - 0.6, top + 0.5, m.y)));
	// Cast concrete, not glass or trim. Tie holes sit inside the
	// form panels. Weathering follows the completed facade's own wear.
	bool cast_panel = c.kind==K_BRUTAL || c.kind==K_PRECAST || c.kind==K_GRID;
	if (cast_panel) {
		float span = len/max(1.0,floor(len/FA.x));
		vec2 panel_size = vec2(span,FB.x);
		vec2 cell = m/panel_size;
		vec2 edge = abs(fract(cell+0.5)-0.5)*panel_size;
		float batch = hash(floor(cell)+c.seed*24.0);
		float pixel = max(0.001,length(pixel_share*fwidth(m)));
		float visible = 1.0-smoothstep(0.045,0.19,pixel);
		float joint = 1.0-smoothstep(0.008,0.017+pixel*0.6,min(edge.x,edge.y));
		float tie = 1.0-smoothstep(0.018,0.029+pixel*0.5,length(edge-vec2(0.19,0.22)));
		base *= 1.0+(batch-0.5)*(0.105+0.13*c.wear);
		base *= 1.0-visible*(0.44*joint+0.55*tie);
		float run = (1.0-smoothstep(0.025,0.38,edge.x))*smoothstep(0.33,0.75,streak);
		dirt += c.wear*(0.29*run+0.13*smoothstep(0.42,0.80,soot));
	}
	if (c.fitted && li != 7 && !laid) {
		// Temper colour cast from the original brick photograph.
		base = mix(COLOR.rgb * clamp(lum(base)/max(lum(COLOR.rgb),0.01),0.68,1.32), base, 0.42);
	}
	c.wall = base * (0.88 + 0.24 * big) * (1.0 - dirt);
	c.tr = trim_in * (0.9 + 0.2 * big) * (1.0 - dirt * 0.7);

	Surf S;
	S.alb = c.wall; S.emi = vec3(0.0); S.rough = arm.g; S.metal = 0.0; S.spec = 0.5; S.glass = 0.0; S.panel = 0.0;
	S.nm = vec3(0.5, 0.5, 1.0); S.ao = arm.r;
	if (laid) S.nm.xy += 0.28 * brick_lean;      // (NORMAL_MAP_DEPTH is 1.8 where a brick can be seen)
	else if (!all_glass) S.nm = texture(tex_nor, tuv).rgb;
	if (cast_panel || li==7) S.rough=clamp(S.rough+0.2*c.wear+0.10*(big-0.5),0.36,0.96);
	if (c.fitted && !laid) {
		// Smooth dressed stone retains fine grain without a second set of
		// horizontal grooves from the source texture's normal and AO maps.
		float strength = li == 7 ? 0.065 : 0.52;
		S.nm = mix(vec3(0.5,0.5,1.0), S.nm, strength);
		S.ao = mix(1.0, S.ao, strength);
	}

	vec3 vw = normalize((INV_VIEW_MATRIX * vec4(VIEW, 0.0)).xyz);
	vec3 face_normal = normalize(w_n);
	vec3 tw = normalize(cross(vec3(0.0, 1.0, 0.0), face_normal + vec3(1e-4, 0.0, 0.0)));
	c.d = vec3(dot(-vw, tw), -vw.y, max(0.06, dot(vw, face_normal)));
	// (the Build desk turns the sun onto the street front, desk_preview.gd SUN_LEFT)
	bool desk = (CAMERA_VISIBLE_LAYERS & 5120u) == 4096u;      // (layers.gd: DESK, and not REFLECTION_ONLY)
	c.sun = vec3(0.0);
	if (photo_look.x > 0.75) c.sun = desk ? vec3(-0.51,0.66,0.55) : vec3(dot(day_sun.xyz,tw),day_sun.y,dot(day_sun.xyz,face_normal));
	c.fres = pow(1.0 - clamp(dot(vw, face_normal), 0.0, 1.0), 4.0);
	// The forward horizon includes both the alley and the opposite block.
	// Side samples let sky into corners at intersections. Skip the field on
	// lower presets, and never treat one coarse map texel as a whole street.
	// Under cloud the sky supplies light from both sides of the street.
	// Reflection probes control the specular blend, never room exposure.
	float shade = mix(0.68,1.0-smoothstep(-0.25,0.44,dot(face_normal,district_sun)),district_clear);
	float daylight = smoothstep(0.06,0.52,district_sun.y);
	float exposure = smoothstep(0.0,32.0,m.y);
	float blocked = 0.0;
	bool day_rooms = photo_look.y > 0.5 && canyon_strength <= 0.0 && indirect_fill <= 0.0;      // (then nothing below needs to know)
	if (!day_rooms && daylight>0.0 && district_mix>0.0 && field_bounds.z>0.0 && field_bounds.w>0.0) {
		vec3 pos = (INV_VIEW_MATRIX*vec4(VERTEX,1.0)).xyz;
		vec2 origin = vec2(pos.x,-pos.z)-field_bounds.xy;
		vec2 across = vec2(face_normal.x,-face_normal.z);
		vec2 along = vec2(-across.y,across.x);
		float radius = max(9.0,2.2*max(field_texel.x,field_texel.y));
		float forward = skyline_mask(origin,across*max(24.0,radius),pos.y);
		if (canyon_strength>0.0) {
			// An avenue may be wider than the first probe. The more
			// distant skyline subtends a smaller angle across the street.
			if (district_steps >= 8) {
				float opposite = skyline_mask(origin,across*max(49.0,radius*2.0),pos.y);
				forward = max(forward,0.82*opposite);
			}
			float near_wall = skyline_mask(origin,across*radius,pos.y);
			float left = skyline_mask(origin,(across+along)*max(17.0,radius),pos.y);
			float right = skyline_mask(origin,(across-along)*max(17.0,radius),pos.y);
			blocked = 0.48*max(forward,near_wall)+0.26*(left+right);
		}
		exposure = mix(smoothstep(0.0,32.0,pos.y),1.0-max(blocked,0.45*forward),0.55);
	}
	float sky_view = mix(0.30,1.0,exposure);
	c.sky_access = daylight*sky_view*mix(0.55,0.94,shade);

	// Filter along the wall and up it independently. A foreshortened
	// side elevation still resolves the full vertical rhythm of the floors.
	float pixel_x = max(0.001, length(vec2(pixel_share*dFdx(m.x), pixel_share*dFdy(m.x))));
	float pixel_y = max(0.001, length(vec2(pixel_share*dFdx(m.y), pixel_share*dFdy(m.y))));
	float fw = max(pixel_x, pixel_y);
	c.pixel = vec2(pixel_x,pixel_y);
	float far = smoothstep(0.07, 0.16, fw);
	// A suite stays readable well after a narrow pressure cap disappears.
	float room_far = smoothstep(0.12,0.41,fw);
	c.room_detail = 1.0-room_far;
	// Resolve fabric separately from the larger suite. A long lens or
	// supersampling can resolve floors many blocks away. Fade individual
	// shades there too, keeping their mean light behind the glass.
	float fabric_range = 1.0-smoothstep(38.0,158.0,length(VERTEX));
	c.shade_detail = fabric_range*(1.0-smoothstep(0.014,0.062,pixel_y/c.fh));
	c.aa = 1.0 - smoothstep(0.012, 0.035, fw);   // stripes finer than a few cm fade before they alias   // past this the window detail aliases: antialiased windows take over

	c.fl = floor(m.y / c.fh);
	c.fv = fract(m.y / c.fh);
	c.py = c.fv * c.fh;
	// The Madison head is 355 mm below the slab. A metre of opaque
	// frieze would cut through the top row of glass and its roller.
	c.body = len > (c.kind == K_CURTAIN ? 0.45 : 1.6) && m.y < top - (c.kind == K_ORIEL ? 0.42 : (c.kind==K_MIDC ? 0.35 : 1.0)) && !party;
	c.party = party;
	c.corner0 = (flags & 16) != 0; c.corner1 = (flags & 128) != 0;   // street corners at the wall's start and end
	c.quoins = !c.fitted && c.ornament==0 && quoined(c);   // judged on the family's own lintels, before a piano nobile keys its floor's
	c.occ = 0.5 + 0.4 * c.seed;
	c.lit_floor = hash(vec2(c.fl, c.seed * 17.0 + top)) < 0.55 + 0.4 * c.occ;
	float bay = FA.x;
	c.n = max(1.0, floor((len + (c.kind == K_STUCCO && c.gk == G_SHOP ? 0.001 : 0.0)) / bay));
	// Reserve a complete central bay for a residential portal, including basement glazing.
	if (c.gk == G_DOOR && c.fl == 0.0 && abs(c.door_at - len*0.5) < 0.01 && mod(c.n,2.0) == 0.0) c.n += 1.0;
	c.b = len / c.n;
	// Whole lites between physical caps and across each half diamond.
	if (c.kind == K_CURTAIN || c.kind == K_DIAGRID || c.kind == K_FINS) {
		float panes = max(1.0, round(len / FD.w));
		if (bronze_wall(c) || c.kind == K_FINS) panes = 2.0 * c.n;
		// Three lights per residential bay align the slider and its
		// fixed sidelights to the actual edges of the balcony slab.
		if (c.kind==K_CURTAIN && abs(v_c0.y-float(c.gk))>0.0001) panes = 3.0*c.n;
		if (c.kind == K_DIAGRID && len > 10.0) {
			float halves = 2.0 * max(1.0, round(len / 18.24));
			panes = halves * max(1.0, round(len / (halves * FD.w)));
		}
		FD.w = max(len, 0.05) / panes;
		c.FD.w = FD.w;
	}
	c.cell = floor(m.x / c.b);
	c.px = (fract(m.x / c.b) - 0.5) * c.b;
	// Shared electrical circuits and blinds across whole structural
	// bays. Use a single deterministic ID on both sides of the LOD blend.
	// Offset suite divisions on different leases. Otherwise an entire
	// narrow office can get a single blind setting across the floor.
	float suite_offset = c.office_use ? step(0.5,hash(vec2(c.fl,c.seed*11.0))) : 0.0;
	float room_cell = c.office_use ? floor((c.cell+suite_offset)/2.0) : c.cell;
	c.r = hash(vec2(room_cell + c.seed * 91.0, c.fl + top));
	c.jit = FF.w * c.b * (hash(vec2(c.cell * 3.1 + c.seed, c.fl * 1.7)) - 0.5);
	c.hw = c.b * FA.y * 0.5;
	float wcen = FA.w * c.fh;
	c.y0 = wcen - FA.z * c.fh * 0.5;
	c.y1 = wcen + FA.z * c.fh * 0.5;
	if (c.kind == K_MODERNE && (c.cell == 0.0 || c.cell == c.n - 1.0)) { c.hw = c.b * 0.5; c.px = (c.cell == 0.0 ? c.px + c.b * 0.25 : c.px - c.b * 0.25); }   // corner windows
	// the elevation's hierarchy on masonry fronts: a wider centre bay, a piano nobile over the
	// ground floor (taller windows, a pediment), a squat attic storey under the cornice
	bool period_brick = c.kind == K_BRICK && abs(FA.x-3.6)<0.001;
	bool tiered = c.kind == K_BRICK || c.kind == K_STONE || c.kind == K_TERRA || c.kind == K_ROMAN || c.kind == K_STUCCO || c.kind == K_CASTIRON;
	float attic = floor((top - 1.05) / c.fh);
	// A tall first residential level, quieter middle storeys and a distinct attic.
	if (c.ornament>0 && c.fl>=1.0) {
		c.frame = mix(c.frame,c.tr,0.18);
		if (c.ornament==3 && c.fl!=attic) {
			c.shape=W_RECT;
			c.y0=0.70; c.y1=2.96;
			c.hw*=0.90;
			c.lint=L_FLAT;
		}
		if (c.ornament==1 && c.fl!=attic && c.fl>1.0) {
			c.shape=W_SEG; c.y0=0.76; c.y1=2.97;
			c.hw*=0.84;
		}
		if (c.ornament==2) {
			c.lint=L_NONE;
			if (c.fl==attic) { c.y0=0.32; c.y1=2.35; }
			else if (c.fl==1.0) { c.y0=0.34; c.y1=3.0; c.shape=W_ARCH; }
		}
	}
	// The cast iron archivolts and paired terra-cotta reveals fit fixed openings.
	if (tiered && c.kind != K_CASTIRON && c.kind != K_TERRA && c.ornament==0 && len > 12.0 && !period_brick) {
		if (c.n >= 5.0 && mod(c.n, 2.0) == 1.0 && c.cell == floor(c.n * 0.5)) c.hw = min(c.hw * 1.35, c.b * 0.36);
		if (c.fl == 1.0 && top > c.fh * 4.0 && c.seed > 0.3) { c.y1 += 0.22; if (c.lint == L_FLAT) c.lint = L_KEY; }
		if (c.fl == attic && attic >= 3.0 && c.seed < 0.7) { c.y0 = c.y1 - (c.y1 - c.y0) * 0.55; if (c.lint != L_NONE) c.lint = L_FLAT; }
	}

	// The first bay course on the recessed face opens onto a real deck.
	// Keep the original bay grid, low thresholds and a full door head even
	// where a historic attic would otherwise shorten the opening.
	c.walkout = c.gk==G_NONE && c.door_at < -10.0 && abs(c.fl*c.fh+c.door_at)<0.05;
	if (c.kind==K_CURTAIN) {
		// _city_decks stores the first unobstructed floor, number of
		// bays and side in the fractional ground code. Keep a terrace
		// door at the setback and no door on a flush return wall.
		int deck = int(round((v_c0.y-float(c.gk))*4096.0));
		if (deck>0) {
			int run = deck % 8;
			float index = run>4 ? c.n-1.0-c.cell : c.cell;
			c.walkout = c.fl>=float(deck/8) && (c.fl*c.fh+2.8)<=top
				&& index>=1.0 && index<=float(run>4 ? run-3 : run);
		}
		// One operable panel per bay. On a terrace use the nearest
		// actual pane centre since the glass grid can span the return.
		float center = (floor((c.cell+0.5)*c.b/c.FD.w)+0.5)*c.FD.w;
		c.walkout = c.walkout && abs(m.x-center)<0.5*c.FD.w;
	}
	if (c.walkout && c.shape==W_RECT) {
		c.y0 = 0.11;
		c.y1 = min(2.83,top-c.fl*c.fh-0.36);
		c.lint = L_NONE;
	}
	// A masonry roof line can fall halfway through a nominal storey.
	// Keep a short attic window if it fits, otherwise leave a solid frieze.
	// Never move the openings under fitted stone or applied ornament.
	if (tiered && c.fl>=1.0 && !c.fitted && c.ornament==0 && c.kind!=K_CASTIRON && c.kind!=K_TERRA) {
		float head = top - (c.walkout ? 0.36 : 1.16) - c.fl*c.fh;
		c.y1 = min(c.y1,max(head,c.y0));
		c.body = c.body && c.y1-c.y0>=0.78;
	}

	// Avoid a cut-off strip of glass under a non-integral concrete
	// parapet. Retain a complete last row right up to its cast head.
	if ((c.kind==K_PRECAST || c.kind==K_BRUTAL) && !party && len>1.6 && c.fl>=1.0) {
		float clear = top-c.fl*c.fh;
		c.body = m.y<top-0.10 && clear>=c.y1+0.10;
	}

	// Retain filtered glass area. Recovering it from mixed roughness
	// below rejects partially covered lites along the edges of a pier.
	float punched_glass = 0.0;
	bool day_glass = photo_look.y > 0.5;
	bool sealed = day_glass && named && (flags & 2) != 0;      // mason/src/mats.rs UNIT
	Surf R = S;
	// Blender supplies the sill, arch stones and lintel. Match _row_windows.
	if (c.fitted && c.fl >= 1.0) {
		c.lint = L_NONE;
		if (c.fl == attic && attic >= 2.0) { c.y0 = 0.47; c.y1 = c.fh - 1.37; }
	}
	float gfh = (c.gk == G_LOBBY && MODERN_LOBBY(c.kind) && top > 4.0 * c.fh) ? 2.0 * c.fh : c.fh;   // a modern lobby is double height
	if (named) gfh = 0.0;
	// Keep double-height lobbies and ground-floor glazing at authored strength.
	c.lamp_share = c.body && m.y >= gfh && c.back < BACK_SHOP ? min(1.0, room_gain * (c.office_use ? 0.92 : 1.12)) : 1.0;
	bool avenue = c.kind == K_RIBBON && c.body && !(m.y < gfh && c.gk != 0);
	// Fold the last spandrel over the head. The frieze and returns
	// would otherwise pick up the industrial wall texture at the eave.
	if (c.kind==K_MIDC && !c.body && !c.party && m.y>=top-1.0 && top>gfh+1.0) {
		float seam = strip_coverage(c.px,0.046,pixel_x)+strip_coverage(c.b*0.5-abs(c.px),0.055,pixel_x);
		R = flat_surf(mix(c.accent*0.82,c.frame*0.6,min(1.0,seam)),0.34);
		R.metal=0.35;
	} else if (sealed) R = unit_skin(c);
	else if (c.back >= BACK_PANEL) R = hall_pane(c,smoothstep(0.07,0.34,fw));
	else if (avenue) R = avenue_band(c,pixel_x,pixel_y,room_far);
	else if (far < 1.0 || (m.y < gfh && c.gk != 0)) R = detail(c, S);
	// Match detail() on parapets and party walls at the LOD boundary.
	// A glazed cap keeps its frame finish. Painted signs stay on masonry.
	else if (!c.body) {
		if (c.kind==K_CURTAIN || c.kind==K_FINS || c.kind==K_DIAGRID) {
			R = flat_surf(c.frame,0.35);
			R.metal = 0.6;
		} else if (masonry_skin(c.kind)) R = masonry_cap(c,S);
	}
	// A shopfront or a lobby: its panes are the smooth black ones, and what is lit behind them stays in `emi`.
	bool front = c.back >= BACK_SHOP;
	if (day_glass && m.y < gfh && c.gk != 0 && R.glass < 0.01 && R.rough < 0.055 && R.metal < 0.15) {
		front = true;
		R.alb = vec3(0.0);
		R.glass = 1.0;
	}
	if (!avenue && !sealed && far > 0.0 && c.body && !(m.y < gfh && c.gk != 0) && c.back < BACK_PANEL) {
		// the middle and far look: each window a box-filtered rectangle (no shimmer), lit or dark
		// as a whole; once a bay is a few pixels wide, the wall's average
		bool curtain = c.kind == K_CURTAIN || c.kind == K_FINS || c.kind == K_DIAGRID;
		float cover = curtain ? 0.78 : clamp((2.0 * c.hw * (c.y1 - c.y0)) / (c.b * c.fh), 0.0, 1.0);
		float qx = c.px - c.jit;
		float wx = clamp((c.hw - abs(qx)) / pixel_x + 0.5, 0.0, 1.0);
		float wy = clamp(min(c.py - c.y0, c.y1 - c.py) / pixel_y + 0.5, 0.0, 1.0);
		if (c.kind == K_CONTEMP && c.shape == W_ARCH) {
			// Signed distance to the semicircle above the spring line and
			// the jambs below. Remove the two shoulders from average cover.
			float head = c.hw - length(vec2(qx,max(0.0,c.py - (c.y1 - c.hw))));
			wx = smoothstep(-0.5*fw,0.5*fw,head);
			wy = clamp((c.py - c.y0) / pixel_y + 0.5,0.0,1.0);
			cover = max(0.0,cover - (2.0 - 0.5*PI)*c.hw*c.hw/(c.b*c.fh));
		}
		if (c.kind == K_RIBBON || c.kind == K_METAL) { wx = 1.0; cover = (c.y1 - c.y0) / c.fh; }
		if (curtain) {
			float mx = abs(fract(m.x / FD.w) - 0.5) * FD.w;
			wx = 1.0 - strip_coverage(FD.w * 0.5 - mx,0.05,pixel_x);
			// Integrate the opaque strip on a repeating floor. A pixel
			// straddling the slab also sees glass from the floor below.
			float half_slab = c.walkout ? 0.115 : 0.11*c.fh;
			float slab_offset = (fract(c.fv+0.5-half_slab/c.fh)-0.5)*c.fh;
			wy = 1.0 - strip_coverage(slab_offset,half_slab,pixel_y);
		}
		// A floor is still legible after its individual panes disappear.
		float avg = curtain ? smoothstep(0.34,0.72,pixel_y/c.fh) : smoothstep(0.25,0.6,fw/min(c.b,c.fh));
		float pane_avg = curtain ? smoothstep(0.33,0.74,pixel_x/FD.w) : avg;
		// Curtain pressure caps are composited once, after the spandrel.
		float mask = mix(curtain ? wy : wx * wy, cover, avg);
		// A foreshortened bay can cover less than one pixel while a floor
		// still spans ten. Preserve each resolved axis independently.
		bool fluted = c.kind == K_DECO || c.kind == K_TERRA;
		bool paired = fluted && c.shape == W_PAIR && photo_look.x > 0.5;      // (between and around these stands the same dark panel)
		float column = 0.0;
		if (!curtain && c.kind != K_MIDC && c.kind != K_METAL && c.kind != K_RIBBON && c.shape == W_RECT) {
			float bay_avg = smoothstep(0.25,0.6,pixel_x/c.b);
			float floor_avg = smoothstep(0.25,0.6,pixel_y/c.fh);
			float width = mix(wx,clamp(2.0*c.hw/c.b,0.0,1.0),bay_avg);
			mask = width * mix(wy,clamp((c.y1-c.y0)/c.fh,0.0,1.0),floor_avg);
			if (c.office_use && (c.kind == K_BRUTAL || c.kind == K_PRECAST || c.kind == K_GRID)) {
				punched_glass = mask * far;
			}
			if (fluted) {
				// Match detail()'s 120 mm returns. Glass occupies part of
				// this recess. Only the remaining area is opaque spandrel.
				float radius = c.hw + 0.12;
				column = mix(strip_coverage(c.px,radius,pixel_x),min(1.0,2.0*radius/c.b),bay_avg);
			}
		} else if (c.kind == K_METAL) {
			mask = mix(wy,cover,smoothstep(0.25,0.6,pixel_y/c.fh));
		} else if (paired) {
			column = mix(strip_coverage(c.px,c.hw+0.12,pixel_x),min(1.0,2.0*(c.hw+0.12)/c.b),smoothstep(0.25,0.6,pixel_x/c.b));
		}
		vec3 g = FD.rgb * (curtain ? 0.7 : 0.3) + vec3(0.008);
		if (lum(FD.rgb) > 0.2) g = FD.rgb * 0.55;
		vec3 room_light = vec3(0.03) * (1.0 + c.seed);
		if (factory) {
			// Steel sash and transoms replace residential blinds in distant workshops.
			float sash = strip_coverage(c.px-c.jit,0.055,pixel_x);
			float rail = strip_coverage(c.py-mix(c.y0,c.y1,0.68),0.055,pixel_y);
			g = mix(FD.rgb*mix(0.42,0.8,c.r),c.frame,max(sash,rail));
		} else if (c.kind == K_MIDC) {
			// Madison has smoked glass across a continuous office floor.
			// Keep daylight reflections in the dielectric response. A blind
			// changes only the faint transmitted colour behind the glazing.
			float shade = mix(c.r,0.5,avg);
			g = FD.rgb * mix(0.065,0.20,shade);
		} else if (!curtain && !day_glass) {
			// The glass reflects the actual sky. A blind behind it contributes
			// transmitted light only, never a white diffuse reflection patch.
			float track = c.cell*FB.y+clamp(floor((0.5+qx/max(0.01,2.0*c.hw))*FB.y),0.0,FB.y-1.0);
			float drop = c.unobstructed ? 0.0 : (c.office_use ? track_drop(c.r,track) : roller_fraction(c.r));
			float edge = mix(c.y1,c.y0,drop);
			float roller_y = c.py+clamp(0.085*c.d.y/c.d.z,-0.25,0.25)-edge;
			float blind = step(0.001,drop)*smoothstep(-0.5*pixel_y,0.5*pixel_y,roller_y);
			blind = c.unobstructed ? 0.0 : mix(blind,0.4,avg);
			float lit_room = c.lit_floor && c.r < c.occ ? 1.0 : 0.0;
			float light_share = mix(lit_room,c.occ*(0.55+0.4*c.occ),avg);
			// Open rooms recede behind the glass. Keep the shadow of the head
			// even after the close ray has faded into a filtered rectangle.
			float vertical = clamp((c.py-c.y0)/max(0.01,c.y1-c.y0),0.0,1.0);
			float room_mean = mix(0.032,0.123,c.r);
			room_mean *= mix(1.12,0.54,smoothstep(0.32,1.0,vertical));
			room_mean = mix(room_mean,0.095,avg);
			vec3 shade_cloth = c.office_use ? vec3(0.34,0.335,0.31) : vec3(0.56,0.54,0.50);
			room_light = transmitted(c,mix(vec3(room_mean),shade_cloth,blind),light_share);
			g = FD.rgb * mix(0.16,0.20,blind);
		}
		float pane_share = 1.0;      // (of an opening: the rest is its frame and its reveal)
		if (day_glass) {
			float bars = factory ? max(strip_coverage(c.px-c.jit,0.055,pixel_x),strip_coverage(c.py-mix(c.y0,c.y1,0.68),0.055,pixel_y)) : 0.0;
			g = c.frame*bars;
			pane_share = 1.0-bars;
			room_light = vec3(0.0);
		}
		// At map distance the close reveal geometry is smaller than a
		// pixel. Project the recessed lite onto the face and integrate its
		// overlap with the rough opening. A jamb stays on the camera side
		// of the recess and changes sides when the player orbits the block.
		float stone = 0.0, under = 0.0;
		bool holes = day_glass && photo_look.x > 0.75 && !factory && !curtain && c.kind!=K_MIDC && c.kind!=K_RIBBON && c.kind!=K_METAL && c.kind!=K_MODERNE;
		if (holes && (avg > 0.0 || (abs(qx) < c.hw+0.1+pixel_x && c.py > c.y0-0.24-pixel_y && c.py < c.y1+0.3+pixel_y))) {
			// A WINDOW IN ITS HOLE. What a photograph keeps of one from afar is dark at its head, where the stone above throws its shade
			// on sash and cloth, and light at its foot, where one looks down on a sill in the sun; sashes, rail and bars between.
			// Each part by how much of the pixel it fills, in the measures of storey() and glass_pane(), which draw it near by.
			float n = c.shape==W_PAIR ? 2.0 : (c.shape==W_TRIPLE ? 3.0 : 1.0);
			float unit = 2.0*c.hw/n;
			vec2 half_open = max(vec2(0.5*unit-(n==2.0 ? 0.09 : (n==3.0 ? 0.06 : 0.0)),0.5*(c.y1-c.y0)),vec2(0.05));
			vec2 at = vec2((fract((qx+c.hw)/max(unit,0.05))-0.5)*unit,c.py-c.y0-half_open.y);
			vec2 slide = clamp(c.d.xy/c.d.z*c.FB.w,-half_open,half_open);      // (from the wall's face to the sash, along the look)
			vec2 sash = at+slide;
			float held = max(mask,0.001);
			vec2 inner = max(half_open-0.5*abs(slide)-0.05,vec2(0.0));
			float lite = strip_coverage(at.x+0.5*slide.x,inner.x,pixel_x)*strip_coverage(at.y+0.5*slide.y,inner.y,pixel_y);
			float rest = mix(clamp(1.0-lite/held,0.0,1.0),1.0-n*inner.x*inner.y/max(c.hw*half_open.y,0.001),avg);
			vec2 cells = cast_panel || c.walkout ? vec2(1.0) : max(vec2(c.shape==W_CHICAGO ? 3.0 : c.FB.y,c.FB.z),vec2(1.0));
			vec2 cell = 2.0*half_open/cells;
			vec2 nth = sash/cell+0.5*cells;
			vec2 off = (0.5-abs(fract(nth)-0.5))*cell;
			vec2 bar = vec2(strip_coverage(off.x,0.022,pixel_x),strip_coverage(off.y,0.029,pixel_y))*step(vec2(0.3),nth)*step(nth,cells-0.3);
			bar = mix(bar,vec2(0.022,0.029)*(cells-1.0)/half_open,smoothstep(vec2(0.35),vec2(0.85),c.pixel/cell));
			float bars = 1.0-(1.0-bar.x)*(1.0-bar.y);
			bool none = c.office_use || c.unobstructed || c.walkout || (c.kind>=K_RIBBON && c.kind!=K_CLAP && c.kind!=K_STUCCO && c.kind!=K_TUDOR && c.kind!=K_TERRA && c.kind!=K_ROMAN && c.kind!=K_MILL);      // (storey()'s `office`)
			float tall = min(0.20,0.3*half_open.y);      // (half as high as it is: glass_pane)
			float cooler = none || half_open.x>0.725 ? 0.0 : step(fract(c.r*53.0),0.06+0.16*c.wear)*(1.0-avg)
				*strip_coverage(sash.x,min(0.33,0.72*half_open.x),pixel_x)*strip_coverage(sash.y+half_open.y-tall,tall,pixel_y);
			float lit = hole_light(sash,half_open,c.FB.w,c.sun,c.pixel,true);
			float seen = max(-slide.y,0.0);
			float sill = min(mix(strip_coverage(at.y+half_open.y-0.5*seen,0.5*seen,pixel_y)*wx/held,0.5*seen/half_open.y,avg),rest);
			vec3 edge = mix(c.frame*lit,c.wall*(slide.y>0.0 ? 0.35 : 0.5),abs(slide.x)/(abs(slide.x)+0.10));
			if (n>1.5) edge = mix(edge,paired ? c.accent*1.19 : c.wall,clamp(mix(1.0-strip_coverage(at.x,half_open.x,pixel_x)/max(wx,0.001),1.0-n*half_open.x/max(c.hw,0.05),avg)/max(rest-sill,0.001),0.0,1.0));
			g = sill*mix(c.wall,c.tr,0.7)*1.05+(rest-sill)*edge
				+(1.0-rest)*lit*mix(0.25*cooler*vec3(1.0,1.0,0.98),c.frame,bars);
			pane_share = (1.0-rest)*(1.0-bars)*(1.0-cooler);
			if (c.kind!=K_GRID) {
				// the sill that stands out under it, the shade of that on the wall, and the lintel
				float high = c.lint==L_FLAT ? 0.24 : (c.lint==L_KEY ? 0.28 : (c.lint==L_PED || c.lint==L_HOOD ? 0.30 : 0.0));
				float along = mix(strip_coverage(qx,c.hw+0.1,pixel_x),min(2.0*(c.hw+0.1)/c.b,1.0),avg);
				vec3 up = vec3(strip_coverage(c.py-c.y0+0.05,0.05,pixel_y),strip_coverage(c.py-c.y0+0.17,0.07,pixel_y),strip_coverage(c.py-c.y1-0.5*high,0.5*high,pixel_y));
				up = mix(up,vec3(0.10,0.14,high)/c.fh,avg);
				stone = along*min(up.x+up.z,1.0);
				under = 0.3*along*up.y;
			}
		} else if (!holes && !factory && !curtain && c.shape==W_RECT && !c.fitted && c.ornament==0 &&
			c.kind!=K_MIDC && c.kind!=K_RIBBON && c.kind!=K_PRECAST && c.kind!=K_MODERNE) {
			// Use the same family-specific depth as the close room ray.
			float inset = c.FB.w;
			vec2 shift = clamp(c.d.xy/c.d.z*inset,vec2(-0.85),vec2(0.85));
			vec2 half_open = vec2(c.hw,(c.y1-c.y0)*0.5);
			vec2 inner = max(vec2(0.0),half_open-0.5*abs(shift)-0.045);
			vec2 centre = vec2(qx,c.py-0.5*(c.y0+c.y1))+shift*0.5;
			float lite = strip_coverage(centre.x,inner.x,pixel_x)*strip_coverage(centre.y,inner.y,pixel_y);
			float reveal = clamp(1.0-lite/max(mask,0.001),0.0,1.0)*(1.0-avg);
			float shade = c.unobstructed ? 0.0 : mix(roller_fraction(c.r),0.4,avg);
			if (day_glass) {
				// (frames and reveals keep their share when a pixel holds more than a window)
				reveal = mix(reveal,1.0-inner.x*inner.y/max(half_open.x*half_open.y,0.001),avg);
				float bar = c.kind==K_CONTEMP && c.FB.y==2.0 ? strip_coverage(qx+shift.x,0.028,pixel_x)*(1.0-avg) : 0.0;
				g = c.frame*0.5*bar;
				pane_share *= (1.0-bar)*(1.0-reveal);
				shade = 0.654;      // (makes 1 of the mix below: here the day itself lights what is behind the glass)
			} else if (c.kind==K_CONTEMP) {
				// Keep the two-light sash and the suite's roller visible
				// through the switch from parallax to area coverage.
				float bar = c.FB.y==2.0 ? strip_coverage(qx+shift.x,0.028,pixel_x) : 0.0;
				float hem = c.py+shift.y-mix(c.y1,c.y0,shade);
				float fabric = step(0.001,shade)*smoothstep(-0.5*pixel_y,0.5*pixel_y,hem);
				g += vec3(0.044,0.041,0.035)*mix(fabric,shade,avg);
				g = mix(g,c.frame*0.5,bar*(1.0-avg));
			}
			float jamb = mix(0.29,0.56,step(centre.y,0.0));
			vec3 lining = mix(c.wall*jamb,c.frame*0.41,0.43);
			g = mix(g*mix(0.66,1.18,shade),lining,reveal);
			room_light *= 1.0-reveal;
			punched_glass *= 1.0-reveal;
		}
		vec3 wavg = (c.kind == K_RIBBON || c.kind == K_MIDC) ? mix(c.wall, c.accent, 0.3 * avg) : c.wall;
		if (paired || (fluted && c.shape == W_RECT)) {
			float opaque_share = clamp((column-mask)/max(1.0-mask,0.001),0.0,1.0);
			// Average the close ornament's 24% raised chevron coverage.
			vec3 spandrel = c.accent * (1.084 * (c.kind == K_TERRA ? 1.1 : 0.9));
			wavg = mix(mix(c.wall,c.tr,0.25),spandrel,opaque_share);
		}
		if (!curtain) {
			// weathering that reads from afar: dirt tails under each window, the top floors sun-faded
			float sd = c.y0 - c.py;
			if (sd < 0.0) sd += c.fh;
			float tail = exp(-sd * 0.9) * clamp((c.hw + 0.2 - abs(c.px - c.jit)) / max(fw, 0.05), 0.0, 1.0);
			wavg *= (1.0 - 0.28 * (0.3 * STAINS + c.wear) * mix(tail, 0.25, avg)) * (1.0 + 0.1 * smoothstep(top - 9.0, top - 1.0, m.y));
		}
		if (c.kind == K_MIDC && !day_glass) {
			g *= mix(1.0,backing_gain(c,pixel_x),slab_filter(c,pixel_y));
		}
		// (shutters beside each window, as storey() hangs them)
		if (holes && c.shutters) wavg = mix(wavg,c.accent*0.88,mix(strip_coverage(abs(qx)-1.475*c.hw-0.02,0.475*c.hw-0.02,pixel_x)*wy,(1.9*c.hw-0.08)/c.b*(c.y1-c.y0)/c.fh,avg));
		if (stone+under > 0.0) wavg = mix(wavg*(1.0-under),c.tr,stone);
		Surf F = flat_surf(mix(wavg, g, mask), mix(arm.g, 0.1, mask));
		if (paired || (fluted && c.shape == W_RECT)) {
			F.rough = mix(c.kind == K_TERRA ? mix(0.30,0.35,column) : 0.70,0.10,mask);
		}
		F.metal = 0.0;
		F.spec = mix(0.5, c.office_use ? 0.75 : 0.64, mask);
		F.emi = mask * room_light;
		if (day_glass) F.glass = mask*pane_share;
		if (c.kind == K_PRECAST && !day_glass) {
			// PW5 has a 62 mm divider and a 253 mm splayed reveal.
			// Group blinds by suite. Unresolved panes converge to the
			// stack's mean instead of flickering between unrelated rooms.
			float suite = c.r;
			float resolved = 1.0-smoothstep(0.24,0.63,max(pixel_x/c.b,pixel_y/c.fh));
			float shade = mix(0.4,roller_fraction(suite),resolved);
			float depth = backing_gain(c,pixel_x);
			vec3 lite = FD.rgb * (0.15 + 0.15*shade) * depth;
			float reveal = strip_coverage(c.py-c.y1+0.12,0.12,pixel_y);
			lite *= 1.0 - 0.38*reveal*resolved;
			F.alb = mix(wavg,lite,mask);
			F.spec = mix(0.5,0.84,mask);
			F.rough = mix(0.79,mix(0.17,0.12,resolved),mask);
			F.nm.xy += (vec2(hash(vec2(c.cell,c.fl)),suite)-0.5)*0.012*mask*resolved;
			F.emi *= mix(0.64,1.0,shade);
		}
		if ((cast_panel || (c.walkout && !curtain)) && mask>0.0 && c.shape==W_RECT) {
			// Continue the close sash beyond the ray-box LOD. Integrate each
			// divider in metres at the recessed glass plane. The divider
			// masks both transmitted daylight and specular coverage.
			float pitch = max(0.01,2.0*c.hw)/max(1.0,c.FB.y);
			float offset = clamp(c.d.x/c.d.z*c.FB.w,-0.85,0.85);
			float x = qx + offset;
			float bar = abs(fract((x+c.hw)/pitch+0.5)-0.5)*pitch;
			float seam = strip_coverage(bar,0.039,pixel_x);
			float lod = smoothstep(0.36,0.86,pixel_x/pitch);
			float cap = mix(seam,0.078/pitch,lod)*mask;
			F.alb = mix(F.alb,c.frame*0.48,cap);
			F.rough = mix(F.rough,0.42,cap);
			F.spec = mix(F.spec,0.5,cap);
			F.emi *= 1.0-cap;
			F.glass *= 1.0-cap;
			punched_glass *= 1.0-cap;
		}
		if (c.kind == K_MIDC) {
			// Continue the Blender sash at 1.8 m centers. Composite the
			// shadowed bronze cap once over both panes in each bay.
			float bay_avg = smoothstep(0.25,0.6,pixel_x/c.b);
			float floor_avg = smoothstep(0.25,0.6,pixel_y/c.fh);
			float bar = mix(strip_coverage(c.px,0.047,pixel_x),0.094/c.b,bay_avg);
			float lite = clamp(mix(wx,2.0*c.hw/c.b,bay_avg)-bar,0.0,1.0);
			float vision = mix(wy,(c.y1-c.y0)/c.fh,floor_avg);
			float pane_resolved = 1.0-smoothstep(0.35,0.8,pixel_x/(0.5*c.b));
			float blind = 0.0;
			if (!day_glass) {
				float roller = track_drop(c.r,2.0*c.cell+step(0.0,c.px));
				float edge = mix(c.y1,c.y0,roller);
				float hem = c.py+clamp(0.255*c.d.y/c.d.z,-0.55,0.55)-edge;
				blind = mix(step(0.001,roller)*smoothstep(-pixel_y,pixel_y,hem),0.32,max(avg,0.86*(1.0-c.shade_detail)));
			}
			// The enamel is a backing behind the outer lite. Only the
			// aluminum jamb and pressure cap interrupt its reflection.
			vec3 backing = mix(g,c.accent*0.18,0.42);
			F.alb = mix(c.frame*0.68,day_glass ? vec3(0.0) : mix(backing,g,vision),lite);
			if (day_glass) { F.glass = lite*vision; F.panel = lite*(1.0-vision); }
			F.metal = 0.54*(1.0-lite);
			F.spec = mix(0.5,0.92,lite);
			F.rough = mix(0.36,mix(0.15,0.115,pane_resolved),lite);
			if (day_glass) F.emi = vec3(0.0);
			else {
				// Match the close pane's floor circuit and occupancy at distance.
				float occupied = c.lit_floor && c.r < c.occ ? 1.0 : 0.0;
				float mean = c.occ * (0.55 + 0.4*c.occ);
				float soft = slab_filter(c,pixel_y);
				float occupancy = mix(occupied,mean,max(avg,0.47*soft));
				F.emi = lite*vision*transmitted(c,mix(vec3(0.032+0.066*occupancy),vec3(0.38,0.37,0.35),blind),occupancy*(1.0-0.52*soft));
			}
			// Match postwar.py PW4. Integrate the 51 mm head and the sill
			// with its folded drip over the pixel. Fade to their true area
			// before individual floor edges fall below sampling resolution.
			float rail = strip_coverage(c.py-c.y1,0.0255,pixel_y)
				+ strip_coverage(c.py-c.y0+0.023,0.048,pixel_y);
			rail = mix(rail,0.147/c.fh,floor_avg);
			F = clad(F,rail*lite,c.frame*0.54,vec2(0.0,0.065),0.34);
		}
		if (curtain) {
			F = coated_pane(c, 1.0 - pane_avg, 1.0);
			// Filter the spandrel, pressure cap and fins separately so the
			// floor edge persists without turning an entire bay opaque.
			vec3 back = mix(FD.rgb, c.frame, 0.38) * 0.24;
			float framing = mix(1.0 - wx, min(0.10/FD.w,1.0), pane_avg);
			float transom = strip_coverage(min(c.py,c.fh-c.py),0.04,pixel_y);
			transom = mix(transom,0.08/c.fh,avg);
			framing += (1.0 - framing) * transom;
			vec3 trim = c.frame * mix(1.0,0.54,slab_filter(c,pixel_y));
			if (c.kind == K_FINS) {
				float fin = strip_coverage(c.b * 0.5 - abs(c.px),0.09,pixel_x);
				// A projecting fin covers a pressure cap, including on an
				// elevation seen edge-on. Integrate across the bay, not the floor.
				float fin_avg = smoothstep(0.34,0.78,pixel_x/c.b);
				fin = mix(fin,0.18/c.b,fin_avg);
				float under = mix(min(fin,framing),0.10/c.b,fin_avg);
				framing = min(1.0,framing + fin - under);
				trim = mix(trim,c.accent,min(1.0,fin/max(framing,0.001)));
			}
			if (day_glass) {
				F.alb = trim*framing;
				F.glass = mask*(1.0-framing);
				F.panel = (1.0-mask)*(1.0-framing);
				F.metal = 0.6*framing;
				F.rough = mix(0.07,0.31,framing);
			} else {
			float id = suite_id(c);
			float mean_lit = c.occ * (c.office_use ? 0.55+0.4*c.occ : 0.52);
			// Office suites span several panes. Average the room only when
			// its own width or the floor height becomes unresolved.
			float suite_avg = max(avg,smoothstep(0.33,0.74,pixel_x/room_width(c)));
			float soft = slab_filter(c,pixel_y);
			float litk = mix(suite_lit(c,id) ? 1.0 : 0.0,mean_lit,max(suite_avg,0.47*soft));
			float drop = shade_drop(c,id);
			float blind = smoothstep(-pixel_y,pixel_y,c.py+0.19*c.d.y/c.d.z-shade_rail(c,drop));
			blind = c.unobstructed || (c.office_use && drop==0.0) ? 0.0 : mix(blind,drop,soft);
			vec3 room_tone = vec3(0.054+0.14*id+0.41*blind);
			if (c.office_use) {
				room_tone = mix(vec3(0.026+0.09*id),vec3(0.34,0.335,0.31),blind);
			}
			if (room_far<1.0 && mask>0.0) {
				float width = room_width(c);
				vec2 g = vec2(mod(c.m.x,width)-0.5*width,c.py) + c.d.xy/c.d.z*0.12;
				room_tone = mix(suite_interior(c,g,id,suite_lit(c,id)),room_tone,room_far);
			}
			vec3 interior = glazed_room(c,mix(room_tone,vec3(0.25),suite_avg),soft);
			// Restore the backing color lost when the frame and shade merge.
			// Keep the dielectric highlight and reflected sky neutral.
			if (!bronze_wall(c) && !c.smoked_lite && !c.clear_lite) {
				F.alb = mix(F.alb,FD.rgb*0.255+vec3(0.009),0.72*soft);
			}
			F.alb *= mix(0.55,1.13,smoothstep(0.0,0.59,lum(interior)));
			F.emi = transmitted(c,interior,litk*(1.0-0.45*soft)) * mask * (1.0-framing);
			if (c.smoked_lite) F.emi *= 0.48;
			F.alb *= mix(1.0,backing_gain(c,pixel_x),soft);
			if (c.office_use) back = mix(back,FD.rgb*0.09,0.60);
			back = mix(back,F.alb,0.83*soft);
			F.alb = mix(mix(back, F.alb, mask), trim, framing);
			F.metal = mix(mix(0.0, F.metal, mask), 0.6, framing);
			F.spec = mix(F.spec, 0.5, framing);
			F.rough = mix(c.office_use ? F.rough : mix(0.17, F.rough, mask), 0.31, framing);
			F.nm.xy = mix(vec2(0.5), F.nm.xy, 1.0 - framing);
			}
		}
		R.alb = mix(R.alb, F.alb, far); R.emi = mix(R.emi, F.emi, far); R.rough = mix(R.rough, F.rough, far);
		R.metal = mix(R.metal, F.metal, far); R.nm = mix(R.nm, F.nm, far); R.ao = mix(R.ao, 1.0, far); R.spec = mix(R.spec, F.spec, far);
		R.glass = mix(R.glass, F.glass, far); R.panel = mix(R.panel, F.panel, far);
	}
	// Evaluate the outer skin once after the near/far blend. Keep the lobby,
	// shop fronts, blank party walls and parapets clear.
	if (c.body && !(m.y < gfh && c.gk != 0)) {
		if (c.kind==K_CURTAIN && c.walkout) {
			float local = fract(m.x/c.FD.w)*c.FD.w;
			float stile = strip_coverage(local-0.078,0.03,pixel_x);
			float pull = strip_coverage(local-0.152,0.022,pixel_x)*strip_coverage(c.py-1.27,0.2,pixel_y);
			float head = strip_coverage(c.py-2.65,0.041,pixel_y);
			float hardware = max(head,max(stile,pull)*step(c.py,2.65));
			R = clad(R,hardware*(1.0-room_far),mix(c.frame*0.58,c.accent,pull),vec2(0.06,0.02),0.36);
		}
		if (bronze_wall(c)) R = bronze_detail(c,R,max(fw,0.001));
		if (c.kind == K_DIAGRID) R = lattice_detail(c,R,max(fw,0.001));
	}
	// quoins read from any distance: over the near detail and the far average alike
	vec4 qn = quoin(c);
	if (qn.a > 0.0) { R.alb = qn.rgb; R.nm = vec3(0.5, 0.5, 1.0); R.rough = 0.8; R.metal = 0.0; R.emi = vec3(0.0); R.spec = 0.5; R.glass = 0.0; R.panel = 0.0; }
	// Runoff follows the two sill ends on porous masonry. A wider
	// sheltered band under the stone stays dry. Use the finished bay
	// geometry, including changed attic and piano nobile dimensions.
	if (tiered && c.kind != K_CASTIRON && c.body && m.y >= gfh && R.rough>0.40 && R.metal<0.25 && R.spec<0.63) {
		float below = c.y0-c.py;
		float side = abs(c.px)-c.hw;
		float wear = clamp(c.wear,0.0,1.0);
		float width = 0.065 + 0.10*soot;
		float drip = strip_coverage(side-0.045,width,pixel_x);
		float wash = smoothstep(-pixel_y,pixel_y,below)*(1.0-smoothstep(0.06,0.45+0.62*big,below));
		float dry = (1.0-smoothstep(-0.07,0.20,side))*(1.0-smoothstep(0.06,0.23,below));
		float stain = wash*(0.18*STAINS+0.82*wear)*(0.36+0.64*streak)*(0.52*drip-0.11*dry);
		stain *= 1.0-smoothstep(0.18,0.53,fw);
		// Larger quarry and brick firing lots still read at map scale,
		// after individual courses and narrow streaks have disappeared.
		float lot = wall_noise(vec2(m.x*0.046,m.y*0.105)+c.seed*51.0)-0.5;
		float patina = lot*(0.17+0.29*wear);
		R.alb *= vec3(1.0)+vec3(0.67,0.91,1.16)*patina-vec3(0.83,0.95,1.0)*stain;
		R.rough = clamp(R.rough+0.10*patina+0.16*stain,0.36,1.0);
	}
	// Ground contact: local splash, rising damp and mineral deposits on
	// stone. Resolve the ground-floor material first: dressed plinths
	// replace the underlying wall in detail(). Skip glass and doors.
	bool entrance = (c.gk==G_DOOR || c.gk==G_LOBBY) && c.door_at>=0.0 && abs(m.x-c.door_at)<1.4;
	bool opaque_base = R.rough>=0.44 && R.metal<0.35 && R.spec<0.65;
	bool siding = c.kind==K_METAL && c.gk==G_NONE && c.py<c.y0;
	if (m.y<1.65 && fam_fixed<0 && !party && !entrance && (opaque_base || siding)) {
		float upkeep = grade_band==1.0 ? 1.14 : (grade_band==2.0 ? 0.83 : (grade_band==3.0 ? 0.71 : 1.0));
		float damage = clamp(c.wear*upkeep,0.0,1.0);
		float y = max(0.0,m.y-0.15);
		vec2 speck = mat2(vec2(0.8,0.6),vec2(-0.6,0.8))*m;
		float grain = 0.56*wall_noise(speck*vec2(24.0,31.0)+c.seed*29.0)
			+ 0.44*wall_noise(m*vec2(51.0,43.0)+c.seed*13.0);
		float bloom = wall_noise(m*vec2(0.73,2.1)+c.seed*17.0);
		float edge = (0.14+damage*(0.18+0.55*bloom+0.19*soot))*(0.88+0.24*grain);
		float wet = (1.0-smoothstep(0.04,edge+0.14,y))*(0.44+0.38*bloom+0.18*grain);
		float contact = 1.0-smoothstep(0.0,0.18,y);
		float scale = 1.0-smoothstep(0.035,0.18,max(pixel_x,pixel_y));
		float splash = smoothstep(0.46,0.81,grain)*(1.0-smoothstep(0.08,edge+0.44,y));
		float intensity = (0.065+0.62*damage)*wet+0.11*contact+0.13*splash*damage*scale;
		R.alb *= vec3(1.0)-vec3(0.91,1.0,1.09)*min(intensity,0.78);
		if (cast_panel || li==7 || li<=2 || li==5 || li==11) {
			float rim = 1.0-smoothstep(0.0,0.13,abs(y-edge*0.80));
			float salts = rim*smoothstep(0.42,0.72,bloom)*grain*damage*scale;
			R.alb = mix(R.alb,vec3(0.60,0.55,0.46),0.28*salts);
		}
	}
	// rain: masonry and render darken and go glossy where they soak, darkest in streaks under
	// sills and copings; glass gets droplets near the eye
	vec3 drops = vec3(0.0);      // which way the glass under a drop leans, and how much of a drop is there
	if (city_wet > 0.0) {
		float w = city_wet;
		bool glassy = R.rough < 0.12 && R.metal > 0.2 || R.spec > 0.75 || R.glass + R.panel > 0.5;
		if (!glassy) {
			float sd = fract(m.y / max(c.fh, 1.0));
			float wstreak = smoothstep(0.45, 0.8, wall_noise(vec2(m.x * 3.5 + c.seed * 17.0, m.y * 0.18))) * (exp(-(1.0 - sd) * 4.0) + smoothstep(top - 3.0, top - 0.3, m.y));
			R.alb *= mix(1.0, 0.75, w) * (1.0 - 0.18 * w * wstreak);
			R.rough *= mix(1.0, 0.6, w) * (1.0 - 0.25 * w * wstreak);
		} else if (fw < 0.035) {
			vec2 dc = m / 0.035;
			vec2 di = floor(dc);
			float dh = hash(di + c.seed);
			vec2 dp = fract(dc) - 0.5 - (vec2(hash(di + 3.3), hash(di + 7.1)) - 0.5) * 0.4;
			float dr = 0.18 + 0.2 * hash(di + 1.7);
			if (dh < 0.35 * w && length(dp) < dr) {
				float drop = 1.0-smoothstep(0.008,0.035,fw);
				R.nm = mix(R.nm,vec3(0.5 + dp / dr * 0.35, 1.0),drop);
				drops = vec3(dp/dr*1.26,drop);
				R.rough = mix(R.rough,0.02,drop);
				R.alb *= 1.0-0.2*drop;
			}
		}
	}
	// snow on the ledges this shader paints (sills, flat and keyed lintels): the face of the wall
	// itself is vertical and takes none; parapets and cornices are geometry and take it there
	if (city_snow > 0.001 && pixel_y < 0.14) {
		bool punched = !(c.kind == K_CURTAIN || c.kind == K_FINS || c.kind == K_DIAGRID) && (c.fl >= 1.0 || c.gk == G_NONE);
		float qx = abs(c.px - c.jit);
		bool sill = punched && qx < c.hw + 0.1 && c.py > c.y0 - 0.04 && c.py < c.y0;
		bool head = punched && (c.lint == L_FLAT || c.lint == L_KEY) && qx < c.hw + 0.1 && c.py > c.y1 + 0.2 && c.py < c.y1 + 0.27;
		if (sill || head) {
			vec3 wp = (INV_VIEW_MATRIX * vec4(VERTEX, 1.0)).xyz;
			float sn = city_snow_amount(vec3(0.0, 1.0, 0.0), wp) * (1.0-smoothstep(0.035,0.14,pixel_y));
			R.alb = mix(R.alb, vec3(0.86, 0.88, 0.92), sn);
			R.rough = mix(R.rough, 0.75, sn);
			R.nm = mix(R.nm, vec3(0.5, 0.5, 1.0), sn);
		}
	}
	RADIANCE = vec4(0.0);
	float panes = clamp(R.glass+R.panel,0.0,1.0);
	// (a design's window fills its sheet whatever its size: how many metres one metre of the sheet really is, for the coolers)
	float real = 1.0;
	if (photo_look.x>0.75) {
		float along_wall = dot(VERTEX,(VIEW_MATRIX*vec4(tw,0.0)).xyz);
		real = length(vec2(pixel_share*dFdx(along_wall),pixel_share*dFdy(along_wall)))/max(length(vec2(pixel_share*dFdx(m.x),pixel_share*dFdy(m.x))),0.000001);
	}
	if (day_glass && panes>0.004) {
		// GLASS BY DAY (glass_look.gdshaderinc), and how well a pixel tells one pane from the next
		Pane p = pane_of(c,factory,fw);
		if (sealed && c.back != BACK_PANEL) {
			// curtain.rs sheet maps the clear opening to 0.80..3.46. Its lower edge
			// here is at the floor, so a look down sees the floor at the sill.
			p.size.y = c.fh - 0.48;
			p.over = 0.11 + p.at.y*p.size.y;
			p.keen = mix(0.61, p.keen, 0.45);
		}
		// (a shop's sheet and a lobby's hang no shades, in a design neither; one that calls all its windows pane 0 of storey 0 has blinds of its own)
		if (front || (fam_fixed>=0 && ((!p.hole && p.room==vec2(0.0)) || (c.office_use && c.top<2.0*c.fh)))) { p.bare = true; p.drapes = 0.0; p.sash = false; }
		p.id.y += c.top;      // (and one that starts every window at 0 tells them apart by this alone)
		p.room.y += c.top;
		float panes_seen = 1.0-smoothstep(0.35,0.85,max(pixel_x/p.size.x,0.6*pixel_y/p.size.y));
		// what kind of glass: what it lets through, and what its coating throws back. By name, by the building's finish, or clear
		vec3 through = vec3(0.80,0.823,0.812);
		float coat = 0.0, green = 0.0;
		if (c.kind==K_CURTAIN || c.kind==K_FINS || c.kind==K_DIAGRID || c.kind==K_MIDC || c.kind==K_RIBBON) {
			vec4 choices = fam_glazing[fid];
			int finish = named ? coating : int(c.seed<0.30 ? choices.x : (c.seed<0.70 ? choices.y : choices.z));
			vec3 tint = glass_filters[finish];
			// (green glass is blue-green here: a white shade behind that of the MetLife tower on Bryant Park has 0.36 of its green in
			// red and 1.09 of it in blue, and a third of the light of a white wall beside it. Blue glass is grey, hardly blue: two
			// slabs of it seen from above hold 60, 60, 51 and 54, 55, 49 on the screen. Bronze glass is a brownish grey, not orange)
			green = smoothstep(0.20,0.34,tint.g-tint.r)*step(tint.b,tint.g);
			tint = mix(tint,vec3(tint.r*(1.0-0.35*(tint.g-tint.r)),tint.g,min(1.07*tint.g,1.0)),green);
			through = mix(vec3(lum(tint)),tint,0.8+0.1*green-0.56*(1.0-green)*clamp(3.5*abs(tint.b-tint.r),0.0,1.0))*min((0.82-0.08*green)*glass_optics[finish].z,0.81);
			coat = 0.20*smoothstep(0.86,1.0,glass_optics[finish].x);
			// A light solar coating keeps the smoked units from going black and
			// the silver units from losing their rooms behind the reflected sky.
			if (sealed) coat = mix(0.026,0.119,smoothstep(0.74,1.0,glass_optics[finish].x));
		}
		float clear = lum(through);
		vec2 lean = mix(pane_leans(p,c.seed)*panes_seen,drops.xy,drops.z);
		vec3 out_of = normalize(face_normal+tw*lean.x+vec3(0.0,lean.y,0.0));
		float slant = clamp(dot(vw,out_of),0.03,1.0);
		float straight = pane_gives_back(1.0,clear,coat);
		float mirror = pane_gives_back(slant,clear,coat);
		// (the light comes in through the glass and goes out through it again, both at a slant: from the sun, or as from 57 degrees from all the sky)
		bool card = desk && (CAMERA_VISIBLE_LAYERS & 8192u) != 0u;      // (CARD: kept, so always in the same afternoon)
		float beam = card ? CARD_BEAM.g : day_beam.g;
		vec3 sun = desk ? vec3(-0.51,0.66,0.55) : vec3(dot(day_sun.xyz,tw),day_sun.y,dot(day_sun.xyz,face_normal));
		float enters = mix(0.55,max(sun.z,0.05),smoothstep(0.0,0.3,sun.z)*clamp(10.0*beam,0.0,1.0));
		float inward = (1.0-mirror)*(1.0-pane_gives_back(enters,clear,coat))/((1.0-straight)*(1.0-straight));
		vec3 twice = pow(through,vec3(slant_way(slant)+slant_way(enters)));
		// (behind strong green glass hangs grey cloth more often than white, and what one sees of it is paler than the glass is green)
		twice = mix(twice,vec3(lum(twice)),0.25*green);
		vec3 behind = vec3(0.0);
		if (R.glass>0.004) {
			float grain = pixel_y/p.size.y;
			vec3 hangs = p.bare ? vec3(0.0,1.0,0.0) : shade_hangs(p,c.seed,c.office_use,vec2(pixel_x,pixel_y),smoothstep(0.03,0.30,sun.z)*clamp(10.0*beam,0.0,1.0));
			// a hand behind the glass: the eye sees a little under its hem from above, and over it from below
			float at = p.at.y+clamp(0.09*c.d.y/c.d.z,-0.3,0.3)/p.size.y;
			float hung = hangs.x>0.985 ? 1.0 : clamp((at-1.0+hangs.x)/max(grain,0.004)+0.5,0.0,1.0)*step(0.01,hangs.x);
			hung = mix(hung,hangs.x,smoothstep(0.5,1.0,grain));
			hung = mix(hangs.z,hung,hangs.y);
			vec3 cloth = shade_cloth(p,c.seed,c.office_use,panes_seen,1.0-smoothstep(0.012,0.030,pixel_y));
			// Open-weave roller shades let some daylight past. An office uses the same
			// neutral fabric across a floor. At home the fabrics vary more.
			if (sealed) cloth = mix(cloth*(c.office_use ? 0.52 : 0.70), vec3(0.11,0.108,0.105), c.office_use ? 0.62 : 0.35);
			// at home one window in ten has curtains drawn to its sides as well: from afar all of them together
			if (p.hole && !c.office_use && !p.bare) hung = mix(1.0-(1.0-hung)*0.97,hung,panes_seen);
			cloth *= 1.0-0.25*green;
			if (p.drapes>0.0) {
				float side = min(p.at.x,1.0-p.at.x)*p.size.x;
				hung = max(hung,clamp((p.drapes*p.size.x-side)/max(pixel_x,0.01)+0.5,0.0,1.0)*panes_seen);
				cloth *= 1.0+0.10*sin(57.0*side)*(1.0-smoothstep(0.02,0.05,pixel_x));
			}
			// the frame's own shade on it: a thin line under the head and along the jamb the sun stands behind
			cloth *= hole_light((p.at-0.5)*p.size,0.5*p.size,p.back+0.09,sun,vec2(pixel_x,pixel_y),true);
			float lamp = 0.0;
			vec3 room = vec3(0.0);
			float by_sky = card ? 0.38*CARD_DOME.g+0.2*CARD_BEAM.g : wall_shade(0.38).g;
			by_sky /= by_sky+4.0*beam*max(sun.z,0.0);
			if (hung<0.995 && !front) room = room_gives_back(p,c.d,sun,by_sky,c.fh-0.35,c.office_use,c.seed,hangs.x,max(pixel_x,pixel_y),lamp);
			// (a shop or a lobby comes laid out and lit in `emi`: by day the light from the street does most of that, its lamps the rest)
			if (front) room = (0.012+0.05*min(R.emi,vec3(1.2)))*mix(0.35,1.0,by_sky);
			// a window in a wall has a pale stool behind its foot, lit over the sill: looked down on, a line of light under the dark
			if (p.hole && !front && c.d.y<0.0 && photo_look.x>0.75) {
				float high = min((fam_fixed>=0 ? 0.20 : 0.13)*-c.d.y/c.d.z,0.25*p.size.y);
				room = mix(room,vec3(0.36,0.353,0.335)*(0.45*by_sky+(1.0-by_sky)*min(0.7*sun.y/max(sun.z,0.1),0.9)),strip_coverage(p.at.y*p.size.y-0.5*high,0.5*high,pixel_y));
			}
			behind = mix(room,cloth,hung)*twice*inward*R.glass;
			if (p.sash && photo_look.x>0.75) {
				// insect screens in the lower sashes, a dark mesh of which a third is wire, and seen along the wall nearly all: in half the
				// houses most windows have one, in the others one in three; and one window in twenty has a cooler there
				float screened = fract(c.seed*91.0)<0.5 ? 0.90 : 0.35;
				float mesh = mix(screened,step(fract(p.who*61.0),screened),panes_seen)*clamp((0.5-p.at.y)/max(grain,0.004)+0.5,0.0,1.0);
				float wire = mesh*min(0.38/slant,0.92);
				behind = mix(behind,vec3(0.045)*R.glass,wire);
				mirror *= (1.0-wire)*(1.0-wire);
				// (0.66 m wide, in windows one can open: over the whole foot of a wide pane it was a white board)
				float cooler = fam_fixed>=0 && !p.bare && p.size.x*real<1.45 ? step(abs(p.who-0.9),0.025)*panes_seen*strip_coverage((p.at.x-0.5)*p.size.x,0.33/max(real,0.3),pixel_x)*strip_coverage((p.at.y-0.13)*p.size.y,0.12*p.size.y,pixel_y) : 0.0;
				cooler *= 1.0-smoothstep(0.10,0.20,max(pixel_x,pixel_y));      // (gone before the front goes over to one sheet, which has none)
				behind = mix(behind,vec3(0.33,0.33,0.315)*(1.0+0.35*cos(p.over*157.0)*(1.0-smoothstep(0.01,0.025,pixel_y)))*R.glass,cooler);
				mirror *= 1.0-cooler;
			}
			// lamps by day: a ceiling panel is a sixth as bright as a white wall in the sun (2500 candela a square metre)
			R.emi = front ? R.emi*0.05*through : lamp*float(c.lit_floor)*(1.0-hung)*0.30*vec3(1.04,1.0,0.92)*through*inward*R.glass;
			if (sealed && !card && room_gain>0.25) R.emi += unit_lamps(p,c,hung)*through*inward*R.glass;
		}
		if (R.panel>0.004) {
			// (before a floor of offices: a grey board behind the same glass, a third as bright as a white shade there)
			vec3 paint = c.back==BACK_PANEL ? c.frame : (c.kind==K_MIDC || c.kind==K_RIBBON ? c.accent*0.5 : twice*mix(vec3(0.30),c.frame,0.25));
			// A recessed tray in shadow behind the outer glass. Where a fold
			// has no separate tray at a distance, derive its paint from the metal.
			if (sealed) paint = twice*c.frame*(c.back==BACK_PANEL ? 0.45 : 0.30);
			paint.b = mix(paint.b,max(paint.b,1.17*paint.g),green);
			paint = mix(vec3(lum(paint)),paint,0.75)*(1.0+0.08*panes_seen*(p.who-0.5));
			behind += paint*inward*R.panel;
		}
		// (the sheet scatters a fiftieth of the light, what hangs close behind it included: in the sun no pane is quite black, the
		// darkest in photographs of fronts from the air have the code 45 of 255 where the wall has 200)
		R.alb += behind+0.02*panes;
		R.rough = mix(R.rough,mix(0.125,0.07,panes_seen),panes);
		float whole = smoothstep(0.6,1.0,panes);
		if (R.glass>0.5 && R.spec<0.01) mirror = 0.0;      // (an open sash)
		// panes in a wall are seen past sash and jamb, which hide part of the street they mirror, the more so along the wall: they held
		// its sunny side so well that a dark house had windows five times as light as its brick, and a sunny one as light as its stone.
		// And from pane to pane of a sheet the coating differs by a hair
		float dull = p.hole ? 0.32+0.38*smoothstep(0.15,0.6,slant) : 1.0+0.20*panes_seen*(fract(p.who*29.0)-0.5);
		if (sealed) dull = mix(1.0,dull,0.45);
		R.spec = mix(0.5,sqrt(min(straight,0.16)/0.16),whole);
		R.nm.xy = mix(R.nm.xy,vec2(0.5)+0.5*lean/mix(1.8,1.0,far),panes);
		vec3 wp = (INV_VIEW_MATRIX*vec4(VERTEX,1.0)).xyz;
		// how fast the mirrored look widens, metres a metre: by a pixel's own angle and the bow of the pane under it; panes too
		// small to tell apart, each leaning its own way, smear it, and so does the old glass of a window in a wall (fewer steps, too)
		float widens = p.hole ? 0.011 : mix(0.011,0.001+min(pixel_x,pixel_y)/length(VERTEX)+0.03*max(pixel_x,pixel_y),panes_seen);
		vec3 ray = reflect(-vw,out_of), env = vec3(0.0);
		// (far windows in walls mirror a street like any other, without the search and its twenty reads: a floor of them looks alike.
		// Not where they mirror what is above: there the search finds the real sky, and the roofs before it)
		float afar = p.hole && !desk && photo_look.x>0.75 ? smoothstep(0.045,0.07,max(pixel_x,pixel_y))*(1.0-smoothstep(-0.05,0.0,ray.y)) : 0.0;
		// (a sheet of glass goes over to its soft picture some 75 to 100 m off. Pane by pane at once, the sharp ones left over stood
		// among the soft like holes. In between both are worked out: the shorter that stretch, the better)
		float soft = !p.hole && !desk && photo_look.x>0.75 ? smoothstep(0.05,0.065,max(pixel_x,pixel_y)) : 0.0;
		if (afar<1.0 && soft<1.0) env = seen_in_glass(wp,ray,face_normal,widens,max(pixel_x,pixel_y),desk,card,false);
		if (soft>0.0) env = mix(env,seen_in_glass(wp,ray,face_normal,widens,max(pixel_x,pixel_y),false,false,true),soft);
		// (each of them leans its own way, and holds more or less of the light side of that street)
		if (afar>0.0) env = mix(env,seen_from_afar(wp,ray,face_normal)*mix(1.0,0.45+1.1*fract(p.who*29.0),panes_seen),afar);
		// On the desk a broad downward look meets shaded paving near the base
		// and sunlit ground beyond. The card's fair sky deepens toward the zenith.
		if (sealed && desk) {
			env = mix(0.36*(card ? CARD_DOME : day_dome.rgb),env,smoothstep(-0.54,0.02,ray.y));
			if (card) env *= mix(vec3(1.0),vec3(0.45,0.59,0.78),smoothstep(0.02,0.82,ray.y));
		}
		mirror *= mix(dull,1.0,afar);      // (from the air one looks past no jamb, and the far street is a dull mean already)
		RADIANCE = vec4(env*mirror/engine_gives_back(mix(0.16*R.spec*R.spec,lum(R.alb),R.metal),R.rough,slant),panes);
	} else if (!day_glass && c.body && ((R.rough<0.32 && R.spec>0.53) || punched_glass>0.04) && R.metal<0.5 && m.y>=gfh) {
		float glass = smoothstep(0.53,0.69,R.spec)*(1.0-smoothstep(0.17,0.32,R.rough));
		// Ease in at the noise floor, then use linear area coverage.
		glass = max(glass, punched_glass*smoothstep(0.04,0.16,punched_glass));
		float resolved = 1.0-smoothstep(0.25,0.75,max(pixel_x/c.b,pixel_y/c.fh));
		bool unitized = c.kind==K_CURTAIN || c.kind==K_FINS || c.kind==K_DIAGRID;
		bool sheet = unitized || c.kind==K_MIDC || c.kind==K_RIBBON;
		bool broad = sheet || (cast_panel && c.office_use);
		float polish = sheet ? 1.0 : (c.office_use ? 0.72 : 0.30);
		float coat = (c.smoked_lite ? 0.25 : polish) * glass;
		vec3 coating_tint = vec3(1.0);
		// The seed is flat across a parcel, including returns and tiers.
		// Only sheet glass reads the finish table. No per-pane tint noise.
		vec4 optics = vec4(0.0);
		vec3 filter_rgb = vec3(1.0);
		float privacy = 0.0;
		if (sheet) {
			vec4 choices = fam_glazing[fid];
			int finish = named ? coating : int(c.seed<0.30 ? choices.x : (c.seed<0.70 ? choices.y : choices.z));
			optics = glass_optics[finish];
			filter_rgb = glass_filters[finish];
			privacy = choices.w;
		}
		if (unitized) {
			float pane = 1.0-smoothstep(0.33,0.74,pixel_x/c.FD.w);
			float polish_lod = min(pane,resolved);
			float frost = 0.0;
			if (privacy>0.0 && !c.office_use) {
				// A 55 cm privacy apron immediately above the spandrel.
				float apron = strip_coverage(c.py-0.22*c.fh-0.275,0.275,pixel_y);
				frost = mix(apron,0.55/c.fh,slab_filter(c,pixel_y));
				optics = mix(optics,frost_optics,frost);
			}
			// The exterior reflection sees less of the colored interlayer
			// than light coming through both panes from the room.
			vec3 transmission = mix(mix(filter_rgb,frost_tint,frost),vec3(1.0),c.fres);
			// Grazing reflections trend toward the incident light. Pale
			// silver coatings return more of the surrounding street.
			coating_tint = mix(transmission,vec3(1.0),0.16)
				* mix(0.88,1.28,smoothstep(0.72,1.0,optics.x));
			float weather = clamp(c.wear,0.0,1.0);
			float width = mix(max(0.15,optics.y),optics.y,polish_lod);
			R.spec = mix(R.spec,optics.x,glass);
			R.rough = mix(R.rough,width+weather*0.032,glass);
			// Avoid multiplying the old blue substrate into bronze and
			// neutral coatings. Preserve the value of the spandrel.
			vec3 substrate = mix(R.alb,vec3(lum(R.alb)),0.76);
			vec3 backing = mix(substrate,vec3(0.19,0.21,0.22),frost);
			// Keep opaque slab edges and etched aprons distinct from
			// the much darker transparent vision panel.
			// Use the same periodic coverage as the window mask. A slab
			// crossing the pixel boundary must also shade the floor below.
			float half_band = c.walkout ? 0.115 : 0.11*c.fh;
			float band_y = (fract(c.fv+0.5-half_band/c.fh)-0.5)*c.fh;
			float slab = mix(strip_coverage(band_y,half_band,pixel_y),
				2.0*half_band/c.fh,smoothstep(0.32,0.68,pixel_y/c.fh));
			if (c.back >= BACK_PANEL) slab = c.back == BACK_PANEL ? 1.0 : 0.0;
			// Direct light on the outer skin already comes from Godot.
			// At map scale retain the recessed floor and ceiling behind
			// the pane, even after individual rooms are no longer visible.
			float depth = daylight*(1.0-frost)*(0.45+0.55*shade);
			float recess_offset = clamp(0.46*c.d.y/c.d.z,-0.85,0.85);
			float sill = c.py-2.0*half_band;
			float inside_y = sill+recess_offset;
			float floor_edge = 1.0-smoothstep(-0.16-pixel_y,0.19+pixel_y,inside_y);
			float head = smoothstep(c.fh-0.90-pixel_y,c.fh+pixel_y,c.py+recess_offset);
			float ledge = (1.0-slab)*(1.0-slab_filter(c,pixel_y));
			float soffit = c.back >= BACK_PANEL ? 0.0 : (0.54*head+0.78*floor_edge)*ledge;
			float body_gain = mix(0.34,0.68,max(slab,frost));
			// The outer sheet is clear. The backing in a vision panel is
			// deeper and receives less diffuse light than the slab cover.
			// Keep the lighter privacy glass separate from this recess.
			float clear_panel = (1.0-frost)*(1.0-slab);
			float mirror = smoothstep(0.63,1.0,optics.x);
			body_gain *= 1.0-depth*(0.45*slab+0.52*soffit);
			body_gain *= 1.0-daylight*clear_panel*mix(0.32,0.66,mirror);
			if (c.back == BACK_PANEL) R.alb *= 1.0-c.fres;
			else R.alb = mix(R.alb,backing*transmission*optics.w*(1.0-c.fres)*body_gain,glass);
			// The pale side of a lowered roller reflects sunlight back
			// through both panes. Put it in the diffuse pass so a tower
			// casting a shadow onto this office also shades its blinds.
			if (c.office_use && !c.unobstructed) {
				float drop = shade_drop(c,suite_id(c));
				float hem = c.py+0.18*c.d.y/c.d.z-shade_rail(c,drop);
				float cloth = step(0.001,drop)*smoothstep(-pixel_y,pixel_y,hem);
				cloth = mix(cloth,drop,slab_filter(c,pixel_y));
				cloth = mix(0.24,cloth,resolved*mix(0.09,0.88,c.shade_detail))*(1.0-slab);
				vec3 through = transmission*min(1.0,optics.z);
				R.alb += vec3(0.035,0.034,0.032)*through*through*cloth*glass*(1.0-c.fres);
			}
			// Daylight passes through the coating twice, on the way to
			// the suite and back out. Lamps make only the outward trip.
			// Limit incoming diffuse light for angle and frame losses.
			float inward = mix(0.91*min(1.0,optics.z),1.0,c.lamp_share);
			float cavity = 1.0-depth*(0.29*(1.0-c.shade_detail)+0.53*soffit);
			R.emi *= mix(vec3(1.0),inward*optics.z*transmission*cavity,glass);
		} else if (c.kind==K_RIBBON || c.kind==K_MIDC) {
			// Continuous office glass is a dielectric, including the
			// enamel over each slab. Keep the polished neck of the lobe
			// across the joints without chroming the opaque trim.
			float resolved_lite = 1.0-smoothstep(0.3,0.76,pixel_x/(c.b/(c.kind==K_RIBBON ? 3.0 : 2.0)));
			coating_tint = mix(filter_rgb,vec3(1.0),0.16+0.84*c.fres);
			R.alb = mix(R.alb,mix(R.alb,vec3(lum(R.alb)),0.76)*coating_tint,glass);
			R.alb *= 1.0-(c.kind==K_MIDC ? 0.44 : 0.21)*glass;
			R.emi *= 1.0-(c.kind==K_MIDC ? 0.19 : 0.33)*glass*(1.0-c.lamp_share);
			R.rough = mix(R.rough,mix(0.15,0.069,resolved_lite)+0.023*c.wear,glass);
			// Use the same lite spacing on both sides of the LOD blend.
			// Bow vanishes at the corners and changes sign across the
			// center. Keep the frame and exterior caps straight.
			if (c.kind==K_MIDC) {
				vec2 grid = vec2(2.0*c.m.x/c.b,c.m.y/c.fh);
				vec2 pane_uv = 2.0*fract(grid)-1.0;
				vec2 load = pane_uv*(1.0-pane_uv.yx*pane_uv.yx);
				float bow = hash(floor(grid)+vec2(c.seed*33.0,11.0))-0.36;
				// Installation tilt belongs to the pane at both LODs. Keep
				// its reflected image slightly out of register with its neighbour.
				vec2 tilt = vec2(hash(floor(grid)+c.seed*23.0),bow+0.36)-0.5;
				vec2 bend = load*vec2(0.009,0.006)*bow + tilt*vec2(0.008,0.005);
				R.nm.xy += bend*glass*resolved_lite;
				R.alb *= 1.0-0.60*glass;
				// Two passes through the smoke tint dim the daylight
				// behind the roller. Office lights cross it only once.
				filter_rgb = mix(filter_rgb*filter_rgb,filter_rgb,c.lamp_share);
				R.emi *= mix(vec3(1.0),filter_rgb,glass);
			}
			R.spec = mix(R.spec,mix(0.94,optics.x,0.76),glass);
		} else {
			// Retain the existing finish on punched windows.
			// Uncoated panes have a darker cavity. Avoid a diffuse
			// blue film over the recess, particularly on sunlit precast.
			R.alb *= 1.0-0.33*glass;
			R.metal = mix(R.metal,0.0,glass);
			R.spec = mix(R.spec,0.715,coat);
			R.rough = mix(R.rough,mix(0.155,0.088,resolved)+0.028*c.wear,coat);
			vec2 bow = vec2(c.px/c.b,c.fv-0.5);
			R.nm.xy += bow*vec2(0.009,0.005)*resolved*coat;
		}
		if (district_mix>0.0 && field_bounds.z>0.0 && field_bounds.w>0.0 && top>14.0) {
			vec3 wp = (INV_VIEW_MATRIX*vec4(VERTEX,1.0)).xyz;
			vec2 bend = (R.nm.xy*2.0-1.0)*mix(1.8,1.0,far);
			vec3 pane_normal = normalize(face_normal + tw*bend.x + vec3(0.0,bend.y,0.0));
			vec3 reflected = reflect(-vw,pane_normal);
			float footprint = max(pixel_x,pixel_y);
			vec4 local = district_reflection(wp,reflected,face_normal,R.rough,footprint,broad);
			// Broad etched areas scatter the skyline into the native rough
			// environment. Preserve the existing SSR and probe mix on misses.
			if (sheet) {
				// Add the inner surface return for polished, coated units.
				// The far wall has its own sun visibility. A bright facade
				// can reflect into a pane entirely in shadow and vice versa.
				float polish_gain = smoothstep(0.60,1.0,optics.x);
				float second = mix(0.36,1.40,polish_gain)*(1.0-c.fres);
				local.rgb *= coating_tint*(1.0+daylight*second);
				local.a *= 1.0-smoothstep(0.17,0.38,R.rough);
			}
			// Retain the native probe for the street and near the horizon.
			// On exposed lites restore the sky colour lost when the ambient
			// cubemap is desaturated for rough materials.
			float weight = local.a;
			// Mix sky, walls and paving in linear light. Only Compatibility
			// needs sRGB encoding at the final probe blend.
			vec3 incident = local.rgb;
			if (sheet && reflected.y>0.0 && local.a<0.99 && R.rough<0.24) {
				float up = smoothstep(0.0,0.64,reflected.y);
				vec3 dome = mix(district_horizon,district_zenith,sqrt(up));
				// A mason design's panes give back a paler sky than the deep zenith, as thin coatings do.
				if (named) dome = mix(dome,vec3(lum(dome)),0.42);
				// Three octaves from the sky's drifting cloud field, no
				// second volume march. Frosted glass keeps the native blur.
				if (district_cover>0.01 && district_steps>=10) {
					float bank = cloud_bank(cloud_plane(reflected,TIME));
					float bias = mix(0.535,0.27,district_cover);
					float cloud = smoothstep(bias-0.09,bias+0.12,bank);
					dome = mix(dome,district_horizon*1.12,cloud*up);
				}
				float clear = 1.0-smoothstep(0.095,0.24,R.rough);
				float share = (1.0-local.a)*district_mix*clear*smoothstep(0.0,0.12,reflected.y);
				weight += share;
				incident = mix(incident,dome*coating_tint*1.6,share/max(weight,0.0001));
			}
			if (broad && has_city_ground && reflected.y < -0.03 && local.a<0.99 && R.rough<0.30) {
				// Follow a downward miss to the actual street plan. The
				// ray widens in world space at shallow incidence. An
				// explicit footprint keeps adjacent panes from sharing
				// derivatives across a mullion or corner.
				float run = wp.y/-reflected.y;
				vec2 ground = (wp.xz+run*reflected.xz)*vec2(1.0,-1.0)-field_bounds.xy;
				vec2 edge = min(ground,field_bounds.zw-ground);
				float coverage = smoothstep(0.03,0.22,-reflected.y)*smoothstep(0.0,20.0,min(edge.x,edge.y));
				if (coverage>0.0) {
					vec2 uv = ground/field_bounds.zw;
					vec2 density = vec2(textureSize(city_ground,0))/field_bounds.zw;
					// Resolve the core of the reflection separately from
					// its rough tail, already blended into the sky probe.
					float spread = run*R.rough*R.rough;
					float blur = length(vec2(footprint,0.58*spread))/max(0.15,-reflected.y);
					float lod = log2(max(1.0,blur*max(density.x,density.y)));
					vec4 land = textureLod(city_ground,uv,lod);
					// Low-frequency shadow of the actual skyline. Keep the
					// sun sample out of the lower presets and overcast sky.
					float sun = max(district_sun.y,0.0)*district_clear;
					if (sun>0.01) {
						vec2 light_dir = vec2(district_sun.x,-district_sun.z)/field_bounds.zw;
						float blocker = textureLod(city_heights,uv+light_dir*24.0,0.0).r;
						sun *= 1.0-0.88*smoothstep(-3.0,5.0,blocker-24.0*district_sun.y);
					}
					// Intersect canopy layers at 6 and 12 metres before
					// reaching the ground. Elevated crowns move relative
					// to a gravel path as the viewing angle changes.
					vec2 crown = vec2(0.0);
					float shade_tree = 0.0;
					float foliage = 1.0-smoothstep(0.62,0.95,city_season);
					if (has_city_canopy) {
						vec2 step_uv = vec2(reflected.x,-reflected.z)*(6.0/-reflected.y)/field_bounds.zw;
						// Closer reflectors subtend a larger solid angle than
						// the paving. Use the shorter path for their filter.
						float tree_lod = max(0.0,lod+log2(max(0.35,1.0-7.0/wp.y)));
						vec2 low = textureLod(city_canopy,uv-step_uv,tree_lod).rg*smoothstep(3.0,6.0,wp.y);
						vec2 high = textureLod(city_canopy,uv-step_uv*2.0,tree_lod).ba*smoothstep(8.0,12.0,wp.y);
						high.x *= foliage;
						low.x *= foliage;
						crown = high + low*(1.0-max(high.x,high.y));
						if (sun>0.01) {
							vec2 drift = vec2(district_sun.x,-district_sun.z)*(7.0/max(district_sun.y,0.24))/field_bounds.zw;
							vec4 cover = textureLod(city_canopy,uv+drift,lod+0.35);
							shade_tree = max(max(cover.r,cover.b)*foliage,max(cover.g,cover.a));
						}
					}
					vec3 direct = vec3(2.3,2.14,1.95)*sun;
					vec3 paving = land.rgb*(0.74*district_horizon+direct*(1.0-0.85*shade_tree));
					float cover = clamp(crown.x+crown.y,0.0,1.0);
					if (cover>0.0) {
						vec3 leaf = mix(vec3(0.044,0.091,0.031),vec3(0.18,0.092,0.023),smoothstep(0.38,0.63,city_season));
						vec3 needles = vec3(0.036,0.075,0.048);
						vec3 pigment = mix(leaf,needles,crown.y/max(0.001,crown.x+crown.y));
						// Tree crowns present a mix of leaf angles and shaded
						// gaps rather than a flat sun-facing ground plane.
						paving = mix(paving,pigment*(0.47*district_horizon+direct*(0.52-0.22*cover)),cover);
					}
					vec3 water = mix(district_horizon,district_zenith,0.36)*vec3(0.35,0.49,0.54);
					vec3 bounce = (paving+water*(1.0-land.a)*(1.0-cover))*coating_tint;
					coverage *= (1.0-weight)*district_mix*(1.0-smoothstep(0.15,0.30,R.rough));
					weight += coverage;
					incident = mix(incident,bounce,coverage/max(weight,0.0001));
				}
			}
			if (!sheet && (!broad || reflected.y>=-0.03)) {
				float near_horizon = exp(-abs(reflected.y)*7.0);
				float glint = pow(max(dot(reflected,district_sun),0.0),96.0);
				vec3 haze = district_horizon * (1.04+0.4*near_horizon);
				haze += vec3(1.0,0.80,0.56)*glint*district_clear*2.4;
				float sky_share = (0.26*near_horizon+0.46*glint*district_clear)*coat*district_mix;
				weight += sky_share*(1.0-local.a);
				incident = mix(haze,incident,local.a/max(weight,0.0001));
			}
			if (OUTPUT_IS_SRGB) incident = pow(max(incident,vec3(0.0)),vec3(1.0/2.2));
			RADIANCE = vec4(incident,weight*glass*smoothstep(14.0,broad ? 20.0 : 28.0,top));
		}
	}
	// The clear glass in punched openings also attenuates transmitted
	// light. Model two passes for sky and one for lamps. Apply it to
	// the integrated signal, including partial coverage at map zoom.
	bool ordinary = !day_glass && !factory && c.ornament==0 && c.body && m.y>=gfh;
	if (ordinary && !avenue && c.kind!=K_MIDC && c.kind!=K_CURTAIN && c.kind!=K_FINS && c.kind!=K_DIAGRID) {
		vec3 tau = vec3(0.70,0.75,0.77);
		R.emi *= tau*mix(tau,vec3(1.0),c.lamp_share);
	}
	// The underside of a reveal catches warm paving bounce while
	// the upper floors pick up more cool sky. Leave polished glass alone.
	float diffuse = (1.0-R.metal)*smoothstep(0.13,0.44,R.rough);
	vec3 bounce = mix(vec3(0.43,0.37,0.32),district_horizon*0.80,exposure);
	float relief = clamp(1.0+0.8*(R.nm.y-0.5),0.65,1.25);
	ALBEDO = OUTPUT_IS_SRGB ? pow(max(R.alb, vec3(0.0)), vec3(1.0 / 2.2)) : R.alb;
	vec3 fill = OUTPUT_IS_SRGB ? ALBEDO*0.31 : R.alb;
	// Keep direct sun, reflected glass and interior light independent.
	float shelter = canyon_strength*blocked;
	// Compatibility converts EMISSION from sRGB. Transmitted daylight is
	// already linear, just like the reflection in RADIANCE.
	// Encode after blending near and far windows, including partially
	// covered edges. Preserve authored signs, factory and lobby lighting.
	if (OUTPUT_IS_SRGB && (ordinary || (day_glass && panes>0.004))) {
		vec3 e = max(R.emi,vec3(0.0));
		R.emi = mix(12.92*e,1.055*pow(e,vec3(1.0/2.4))-0.055,step(vec3(0.0031308),e));
	}
	EMISSION = R.emi + fill*bounce*(shade*daylight*diffuse*R.ao*relief*indirect_fill*(1.0-0.78*shelter));
	ROUGHNESS = R.rough;
	METALLIC = R.metal;
	SPECULAR = R.spec;
	NORMAL_MAP = R.nm;
	NORMAL_MAP_DEPTH = mix(1.8, 1.0, far);
	AO = R.ao*(1.0-0.57*shelter*diffuse);
	vec3 faces = NORMAL;
	if (photo_look.x > 0.5 && diffuse > 0.0 && city_light_grid.w > 0.0) {      // the shade falls on the bricks and joints too, not on a flat sheet
		vec3 grain = vec3(R.nm.xy * 2.0 - 1.0, 0.0);
		grain.z = sqrt(max(0.0, 1.0 - dot(grain.xy, grain.xy)));
		faces = normalize(mix(NORMAL, TANGENT * grain.x + BINORMAL * grain.y + NORMAL * grain.z, NORMAL_MAP_DEPTH));
	}
	// (the glass has its own mirror, above; what of the wall is stone or brick mirrors what its street holds)
	mat4 lit = city_lit(VERTEX, faces, VIEW, INV_VIEW_MATRIX, R.rough, R.metal, AO);
	IRRADIANCE = lit[0];
	// (the engine dims what a surface in the dark mirrors, down from 8 times the light on it: a window in a dark street keeps its sky)
	if (day_glass && panes>0.004 && (IRRADIANCE.a>0.0 || (CAMERA_VISIBLE_LAYERS & 4096u)==0u)) {
		// (below Max one shade serves the whole town, photo_look.gd shade(day,0.5); the Build desk lights its own)
		vec3 around = IRRADIANCE.a>0.0 ? IRRADIANCE.rgb : 0.275*day_dome.rgb+0.36*day_beam.rgb*max(day_sun.y,0.2);
		RADIANCE.rgb /= clamp(8.0*AO*dot(around,vec3(0.3,0.59,0.11)),0.04,1.0);
	}
	lit[1].a *= 1.0 - RADIANCE.a;
	RADIANCE = vec4((RADIANCE.rgb * RADIANCE.a + lit[1].rgb * lit[1].a) / max(RADIANCE.a + lit[1].a, 1e-4), RADIANCE.a + lit[1].a);
}

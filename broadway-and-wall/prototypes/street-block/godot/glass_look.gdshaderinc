// GLASS BY DAY (the photographic look, photo_look.y): what a photograph of New York shows in a window. Three things lie over
// each other there. In front the mirror: seen straight on, clear double glass gives back 11 parts in 100 of the light, tinted
// glass 6, a coated tower 25, and seen edge on nearly all of it. Behind it the shades, half of them or so drawn to some height,
// white in the sun. And where they are up, a room that gives back a few parts in 100 of the daylight: black, with the sun's
// patch on the floor by the window and a row of ceiling lamps in it.
// walls.gdshader works out which pane a pixel is on and how much of the pixel is glass (Surf: glass, panel); what it looks
// like is here, one answer for every kind of window, near and far. Nothing is added light but the lamps: shades, rooms and
// backings are colours, so the sun, its shadows and the street's own shade light them as they light the wall around.

struct Pane {
	vec2 id;       // which pane of its wall it is
	vec2 room;     // and which room it belongs to: neighbours of one room keep their shades alike
	vec2 at;       // the spot on it, 0 to 1 across and up
	vec2 size;     // in metres
	float over;    // the spot's height over its floor, metres
	float across;  // and its place along the room
	float wide;    // how wide that room is
	float back;    // how far behind the wall's face the glass is only drawn to lie (a modelled recess casts its own shade)
	float drapes;  // curtains drawn to its sides: how far in, as a part of its width
	float keen;    // how many of the shades a town would draw this house does draw
	float who;     // its own number, 0 to 1
	float last;    // in a sheet: three panes before the end of its wall
	bool hole;     // a window in a wall, not a pane of a sheet: the sun comes in through it alone
	bool sash;     // two lights, one over the other
	bool bare;     // nobody hangs a shade here: a workshop, a shop, a stair
};

// In a unitized wall (mats.rs UNIT) Mason builds the projecting metal and the slab covers.
// The joints between the sealed units sit flush. The old 100 mm pressure caps drawn in front
// of the modelled ones would hide two or three times as much of a pane at a slant.
// Integrate the joint and its dark rubber edges, separately by axis, right out to their mean.
Surf unit_skin(Ctx c) {
	vec2 pitch = vec2(c.FD.w, c.fh);
	vec2 seam = (fract(c.m / pitch + vec2(0.5, 0.39)) - 0.5)*pitch;
	vec2 seen = 1.0 - smoothstep(vec2(0.34), vec2(0.74), c.pixel / pitch);
	float metal = mix(0.046 / pitch.x, strip_coverage(seam.x, 0.023, c.pixel.x), seen.x);
	float seal = mix(0.070 / pitch.x, strip_coverage(seam.x, 0.035, c.pixel.x), seen.x);
	float band = c.back == BACK_PANEL ? 1.0 : mix(0.22, strip_coverage(seam.y, 0.11*c.fh, c.pixel.y), seen.y);
	Surf s = flat_surf(c.frame*metal + vec3(0.018)*(seal - metal), mix(0.07, 0.34, seal));
	s.metal = 0.62*metal;
	s.glass = (1.0 - band)*(1.0 - seal);
	s.panel = band*(1.0 - seal);
	return s;
}

// The same circuit as the ceiling panels seen from below in room_gives_back.
float lamp_circuit(Pane p, float seed) { return hash(p.room + seed*17.0 + 31.0); }
const float OFFICE_LIT = 0.82;

// Light reflected by a room as the daylight falls. One circuit and lamp colour across an
// office suite, a warmer pair of panes at home. Beyond a room's resolution hold the floor's
// mean first, and only beyond that the building's. A blind catches some of the light.
vec3 unit_lamps(Pane p, Ctx c, float hung) {
	float suite = lamp_circuit(p, c.seed);
	float on = c.office_use ? float(c.lit_floor) : 1.0;
	float chance = c.office_use ? OFFICE_LIT : 0.39;
	float rooms = 1.0 - smoothstep(0.35, 0.85, c.pixel.x/p.wide);
	float floors = 1.0 - smoothstep(0.34, 0.74, c.pixel.y/c.fh);
	float glow = mix(c.office_use ? (0.55 + 0.4*c.occ)*chance : chance, on*mix(chance, step(suite, chance), rooms), floors);
	float own = mix(0.5, fract(suite*37.0), rooms*floors);
	vec3 white = mix(vec3(1.0, 0.64, 0.36), vec3(0.96, 0.92, 0.84), c.office_use ? 0.42 + 0.56*own : 0.3*own);
	float ceiling = smoothstep(0.55, 0.95, p.at.y + clamp(0.48*c.d.y/c.d.z, -0.45, 0.55));
	float light = mix(0.052, 0.033 + 0.059*ceiling, floors)*(0.65 + 0.70*own);
	return white*glow*light*(1.0 - 0.54*hung)*smoothstep(0.25, 1.0, room_gain);
}

// The share of the light a pane gives back at a slant whose cosine is `c`: Fresnel's law for glass of index 1.52, the mean of
// the two ways light can swing. One face of it, and as far as the outer sheet lets light through, all four of a double pane.
float pane_gives_back(float c, float clear, float coat) {
	float g = sqrt(1.3104 + c*c);
	float a = (g - c)/(g + c);
	float b = (c*(g + c) - 1.0)/(c*(g - c) + 1.0);
	float face = 0.5*a*a*(1.0 + b*b);
	float r = mix(face, 4.0*face/(1.0 + 3.0*face), clear*clear);
	return 1.0 - (1.0 - r)*(1.0 - coat);
}

// How much longer the way through a pane is at a slant than straight on: light bends nearer to the normal in glass.
float slant_way(float c) { return inversesqrt(1.0 - (1.0 - c*c)/2.31); }

// What the engine makes of RADIANCE on a surface of this gloss and roughness (Karis 2014, the usual fit to its table): divided
// out again, so that the pane gives back what the line above says.
float engine_gives_back(float f0, float rough, float c) {
	vec4 r = rough*vec4(-1.0, -0.0275, -0.572, 0.022) + vec4(1.0, 0.0425, 1.04, -0.04);
	float a = min(r.x*r.x, exp2(-9.28*c))*r.x + r.y;
	vec2 ab = vec2(-1.04, 1.04)*a + r.zw;
	return max(f0*ab.x + min(50.0*f0, 1.0)*ab.y, 0.01);
}

// How far down a shade hangs in a window of its own. On a front photographed from above (Midtown East from the Empire State
// Building) hardly two windows side by side are alike: two or three in five open, as many with a shade to some height, most
// often to the rail across the middle, and one in fourteen shut. Where the sun comes in (`sunny`, 0 to 1) people pull them: two in
// three of the windows of its sunny fronts have one, and one in five is shut.
float own_way(float u, float sunny) {
	vec2 ends = mix(vec2(0.36, 0.93), vec2(0.27, 0.83), sunny);      // (open up to here, shut from there on)
	return u < ends.x ? 0.0 : (u < ends.y ? 0.12 + 0.62*smoothstep(ends.x, ends.y, u) : 1.0);
}

// x: a shade's drop, 0 to 1 of the pane. y: how well a pixel still tells it from the next. z: how much hangs at this height in
// the mean, for the pixel that does not: rooms go over to the mean of their floor, and floors to that of the house.
vec3 shade_hangs(Pane p, float seed, bool office, vec2 pixel, float sunny) {
	float floors_seen = 1.0 - smoothstep(0.3, 0.8, pixel.y/p.size.y);
	float alike = p.hole || office ? p.size.x : p.wide;      // (metres that hang alike)
	float seen = 1.0 - smoothstep(0.35, 0.85, max(pixel.x/alike, 0.6*pixel.y/p.size.y));
	if (p.hole || !office) {
		// a window each, and behind a sheet of glass all the panes of a room
		float which = hash((p.hole ? p.id : p.room) + seed*71.0 + 3.7);
		float high = mix(0.43, clamp((p.at.y - 0.26)/0.62, 0.0, 1.0), floors_seen);
		float keen = min(p.keen + 0.15*sunny, 1.0);
		return vec3(own_way(which, sunny)*step(fract(which*57.0), keen), seen, mix(0.07 + 0.57*high, 0.17 + 0.56*high, sunny)*keen);
	}
	// Behind a sheet of glass offices go by the floor and by the tenant, but each pane has a shade of its own, and no two people pull
	// theirs to one height. (Three, five and eight panes in a row shut alike read as labels stuck on a tower.) One floor in
	// fourteen is shut for the most part, a third of them are open.
	float way = hash(vec2(p.room.y*1.3, seed*37.0 + 9.1));
	float few = way < 0.07 ? 0.62 : (way < 0.38 ? 0.05 : 0.27);
	float i = min(p.id.x, p.last);
	float own = hash(vec2(p.id.x, p.room.y*1.7) + seed*53.0);      // (not by `i`: the last three panes of every floor hung alike)
	float let = few*(0.45 + 1.1*step(0.5, hash(vec2(floor(i/6.0 + way), p.room.y*2.3) + seed*19.0)));
	float much = fract(own*57.0);
	// (hardly any of them hangs to the floor: one in twenty. One in seven, each a storey high, lay on a black tower like tiles)
	float drop = way < 0.07 ? 0.72 + 0.28*much : (much > 0.95 ? 1.0 : 0.10 + 0.55*much);
	float high = mix(0.36, clamp((p.at.y - 0.38)/0.52, 0.0, 1.0), floors_seen);
	return vec3(drop*step(own, let*p.keen), seen, mix(0.22, few, floors_seen)*p.keen*(0.05 + 0.95*high));
}

// What the shades are made of: cream, grey and sand cloth, a few white, some dark, blinds whose slats show from near by. A house
// manager buys one for all, at home everybody buys his own. They hang behind the glass, back from the light and yellowed by it: in
// the sun the palest window of a front has the code 140 to 160 of 255 where its white wall has 216. `fine`: how much of a slat 5 cm high
// a pixel still holds.
//   That was a white tower. On sunny fronts of tan brick and stone 17 to 48 windows in a hundred are as light as the wall, in three
// photographs from the air (L* 83 beside a wall of 79). Ours were 0 to 8, as half of the cloth was grey: in a wall two in five are white now.
vec3 shade_cloth(Pane p, float seed, bool office, float panes_seen, float fine) {
	float which = office ? fract(seed*43.0) : fract(p.who*17.0);
	vec3 white = vec3(0.50, 0.49, 0.46), cream = vec3(0.40, 0.38, 0.335), grey = vec3(0.29, 0.29, 0.284);
	vec3 cloth = office ? (which < 0.45 ? grey : (which < 0.72 ? cream : (which < 0.80 ? white : vec3(0.35, 0.344, 0.326))))
		: (which < 0.20 ? white : (which < 0.54 ? cream : (which < 0.80 ? grey : vec3(0.33, 0.32, 0.293))));
	if (p.hole) cloth = which < 0.40 ? vec3(0.57, 0.56, 0.53) : (which < 0.72 ? vec3(0.49, 0.467, 0.41) : (which < 0.84 ? vec3(0.34, 0.34, 0.333) : vec3(0.42, 0.41, 0.38)));
	float slats = 1.0 + 0.30*fine*cos(p.over*125.7);
	// (no two alike, and from afar less so yet: there the sun, a stain or a crooked slat makes one of them half as light as the next)
	cloth *= 1.0 + (p.hole ? 0.6 : 1.0)*(1.0 - 0.44*fine)*(fract(p.who*131.0) - 0.5)*panes_seen;
	if (office) return which > 0.92 ? vec3(0.14, 0.142, 0.145) : (which > 0.80 ? cloth*slats : cloth);
	if (which > 0.80) cloth *= slats;
	if (which > 0.91) cloth *= vec3(0.44, 0.37, 0.30);      // wooden blinds
	return mix(p.hole ? vec3(0.47, 0.455, 0.415) : vec3(0.36, 0.347, 0.32), cloth, panes_seen);
}

// Daylight on a level surface `z` metres into a room, under a window `h` metres high over it, as a part of what falls on the
// window: how much of the surface's half sphere the window fills (an opening much wider than high).
float window_fills(float z, float h) { return 0.5*(1.0 - z*inversesqrt(z*z + h*h + 0.0001)); }

// A room seen through its window: what it gives back of the light that falls on the glass, in the glass's own units. `d` the
// look, in the wall's axes (along, up, in), `sun` toward the sun in the same (its z out of the wall), `grain` a pixel in metres.
// `by_sky` is the share of that light the sun has no part in: it alone fills a room, the sun lays a patch on the floor. That is
// why a window in a sunny wall is black: 2 to 6 parts in 100 of its wall, in photographs taken 20 and 45 degrees down. Curtains,
// books and furniture stand before its walls, so these give back half of what their paint does; no two rooms the same.
vec3 room_gives_back(Pane p, vec3 d, vec3 sun, float by_sky, float high, bool office, float seed, float drop, float grain, out float lamp) {
	float chance = lamp_circuit(p, seed);
	float deep = office ? 8.5 : 4.4;
	vec3 at = vec3(p.across, p.over, 0.0);
	float head = p.over + (1.0 - p.at.y)*p.size.y;
	float sill = p.over - p.at.y*p.size.y;
	// the far wall, in the dark, or before it a side wall, paler the nearer the window
	float back = deep/d.z;
	float side = max(d.x > 0.0 ? p.wide - p.across : p.across, 0.0)/max(abs(d.x), 0.001);
	vec3 wall = vec3(0.27, 0.262, 0.245)*(0.55 + 0.9*fract(chance*71.0))*(side < back ? 0.6*window_fills(side*d.z + 0.9, max(head - sill, 0.5)) + 0.03 : 0.05);
	back = min(back, side);
	float t = back;
	lamp = 0.0;
	vec3 seen;
	if (d.y > 0.0) {
		// the ceiling, pale, lit from the street below; the lamps in it run with the windows
		t = min((high - p.over)/max(d.y, 0.001), back);
		vec3 q = at + d*t;
		float by_day = window_fills(q.z, max(head - sill, 0.5));
		seen = (t < back ? vec3(0.50, 0.49, 0.47)*(0.38*by_day + 0.025) : wall)*by_sky;
		if (office && t < back) {
			// (each floor its own: long boxes, square panels or thin lines)
			float make = hash(vec2(p.room.y*0.7, seed*31.0 + 5.0));
			vec2 every = make < 0.45 ? vec2(2.4, 2.1) : (make < 0.75 ? vec2(1.8, 2.4) : vec2(3.0, 1.5));
			vec2 half_lamp = make < 0.45 ? vec2(0.60, 0.15) : (make < 0.75 ? vec2(0.30, 0.30) : vec2(1.20, 0.05));
			vec2 tile = (fract(q.xz/every + vec2(0.3, 0.2)) - 0.5)*every;
			vec2 far = max(vec2(grain)*vec2(1.0, d.z/max(d.y, 0.05)), vec2(0.02));
			vec2 on = clamp((half_lamp - abs(tile))/far + 0.5, 0.0, 1.0)*min(2.0*half_lamp/far, 1.0);
			lamp = mix(on.x*on.y, 4.0*half_lamp.x*half_lamp.y/(every.x*every.y), smoothstep(0.5, 1.6, far.y));
		}
		lamp *= step(chance, OFFICE_LIT)*step(0.0, high - p.over);
	} else {
		// the floor, or a desk or a table that stands in the way
		float bench = 0.74;
		float down = max(-d.y, 0.001);
		t = min(p.over/down, back);
		vec3 q = at + d*t;
		// (an office floor is laid and furnished alike all along; at home it is oak everywhere, paler here and darker there)
		float laid = office ? fract(p.room.y*0.618 + seed*29.0) : chance;
		vec3 wood = office ? mix(vec3(0.075, 0.08, 0.085), vec3(0.15, 0.14, 0.125), step(0.6, laid)) : vec3(0.147, 0.132, 0.115)*(0.85 + 0.3*laid);
		float level = 0.0;
		if (p.over > bench && grain < 0.9) {
			float td = (p.over - bench)/down;
			vec3 k = at + d*td;
			vec2 set = office ? vec2(1.9, 2.5) : vec2(2.3, 2.0);
			vec2 grid = k.xz/set + vec2(hash(p.room + 2.0), 0.13);
			vec2 own = fract(grid)*set;
			float taken = step(hash(floor(grid) + p.room*3.0 + seed), office ? 0.72 : 0.38);
			vec2 reach = office ? vec2(1.6, 0.8) : vec2(1.1, 0.75);
			vec2 cover = clamp((own - 0.12)/max(grain, 0.02) + 0.5, 0.0, 1.0)*clamp((reach + 0.12 - own)/max(grain, 0.02) + 0.5, 0.0, 1.0);
			float top = taken*cover.x*cover.y*step(td, back)*(1.0 - smoothstep(0.4, 0.9, grain));
			if (top > 0.5) { q = k; t = td; level = bench; }
			vec3 board = mix(vec3(0.20, 0.196, 0.185), vec3(0.12, 0.103, 0.084), step(0.5, fract(laid*7.0 + floor(grid.x)*0.37)));
			wood = mix(wood, board, top);
		}
		bool level_ground = t < back;
		float by_day = window_fills(q.z, max(head - level, 0.3));
		seen = (level_ground ? wood*(by_day + 0.03) : wall)*by_sky;
		// the sun comes in through the glass the shade leaves free, and lies on the floor (a third of it: sashes, screens, sills and
		// whatever stands by a window take the rest)
		if (level_ground && sun.z > 0.05 && sun.y > 0.03) {
			float up = level + q.z*sun.y/sun.z;
			float low_edge = max(sill, 0.0), high_edge = head - drop*(head - sill);
			float soft = max(grain, 0.03);
			float patch_lit = clamp((up - low_edge)/soft + 0.5, 0.0, 1.0)*clamp((high_edge - up)/soft + 0.5, 0.0, 1.0)*step(drop, 0.97);
			if (p.hole) {
				// (as wide as the window, slanted the way the sun shines, and the rail across its middle leaves a line)
				float x = q.x - p.across + p.at.x*p.size.x + q.z*sun.x/sun.z;
				patch_lit *= clamp(x/soft + 0.5, 0.0, 1.0)*clamp((p.size.x - x)/soft + 0.5, 0.0, 1.0);
				if (p.sash) patch_lit *= 1.0 - min(clamp((0.03 - abs(up - 0.5*(sill + head)))/soft + 0.5, 0.0, 1.0), 0.06/soft);
			}
			seen += wood*patch_lit*0.33*min(sun.y/sun.z, 1.5);
		}
	}
	return seen;
}

// The sky in the glass, with its fair-weather clouds: a cloud in the sun is half as bright again as white paper on the ground.
vec3 sky_in_glass(vec3 r) {
	vec3 sky = sky_from(normalize(vec3(r.x, max(r.y, 0.0), r.z)));
	if (district_mix > 0.0 && district_cover > 0.01 && r.y > 0.0) {      // (the lower looks do without: 12 noises)
		float heaps = 1.0 - smoothstep(0.36, 0.60, district_cover);
		float bank = cloud_bank(cloud_plane(r, TIME)*mix(1.0, 1.9, heaps));
		float from = mix(0.535, 0.27, district_cover) + 0.03*heaps + 0.15*(1.0 - smoothstep(0.0, 0.34, district_cover));
		sky = mix(sky, 2.0*day_beam.rgb + 0.6*day_sky_level.rgb, 0.85*smoothstep(from - 0.03, from + 0.10, bank)*smoothstep(0.0, 0.12, r.y));
	}
	return sky;
}

// How much of the sun reaches a spot of the map `high` metres up: whatever stands on the way to it, looked for at a few
// distances that grow threefold.
float sun_reaches(vec2 uv, float high, int looks) {
	if (day_sun.y < 0.02) return 0.0;
	vec2 to_sun = vec2(day_sun.x, -day_sun.z)/field_bounds.zw;
	float open = 1.0, run = 12.0;
	for (int k = 0; k < looks; k++) {
		float above = textureLod(city_heights, uv + to_sun*run, 0.0).r - high - run*day_sun.y;
		float soft = 2.0 + 0.03*run;
		open *= 1.0 - smoothstep(-soft, soft, above);
		run *= 2.8;
	}
	return open;
}

// What falls on a wall in the shade: the part of the sky it sees, and light off the sunlit street before it.
vec3 wall_shade(float sky) { return sky*day_dome.rgb + 0.3*day_beam.rgb*max(day_sun.y, 0.0); }

// The light that falls on a surface out there, facing n: the sun as far as it reaches, and the shade of its own street (read
// in green alone: a pane gives back a tenth of it, and nobody sees there whether that shade was a little bluer).
vec3 light_there(vec3 at, vec3 n, float sunlit) {
	float shade = mix(wall_shade(0.38).g, 0.75*day_dome.g, max(n.y, 0.0));
	if (city_light_grid.w > 0.0) shade = max(dot(textureLod(city_light_g, city_light_spot(at, n), 0.0), vec4(1.0, 2.0*n)), 0.0);
	vec3 held = city_held(shade*mix(vec3(1.0), day_dome.rgb/max(day_dome.g, 0.01), 0.55));
	return held + 4.0*day_beam.rgb*max(dot(n, day_sun.xyz), 0.0)*sunlit;
}

// Where a look passes the near sides of a house's rectangle `box` (middle, half its lengths), turned by `turn` half turns: x, y, the
// later of both is the way in. And z where it is out again.
vec3 goes_through(vec2 eye, vec2 axis, vec4 box, float turn) {
	vec2 major = vec2(cos(turn*PI), sin(turn*PI)), minor = vec2(-major.y, major.x), rel = eye - box.xy;
	vec2 dir = vec2(dot(axis, major), dot(axis, minor));
	vec2 inv = mix(vec2(-1.0), vec2(1.0), step(vec2(0.0), dir))/max(abs(dir), vec2(0.00001));
	vec2 mid = -vec2(dot(rel, major), dot(rel, minor))*inv, span = box.zw*abs(inv);
	return vec3(mid - span, min(mid.x + span.x, mid.y + span.y));
}

// What the far side of a street looks like in a pane: the walls of the town's height map, in their own colours and the light
// that is on them, with their windows. Colour, and how much of the ray they stop. `cone` how fast the look widens, a metre
// of width a metre of way; `pixel` how wide it starts. `calm`: a sheet of glass seen from the air. There one pane met a roof, the
// next a wall, a third the dark street between, and a front fell to crumbs of black, tan and orange. Photographs show one soft
// picture running on over all of it, for no sheet is flat to a tenth of a degree. So every wall and roof on the way counts by how
// much of a wide look it stops, in the light of the place they lie round in the mean, and nothing is drawn sharp.
vec4 town_in_glass(vec3 pos, vec3 ray, vec3 normal, float cone, float pixel, bool calm) {
	vec2 extent = field_bounds.zw;
	vec2 axis = vec2(ray.x, -ray.z);
	float level = max(length(axis), 0.001);
	vec2 along = axis/level;
	float cell = max(field_texel.x, field_texel.y);
	vec2 eye = vec2(pos.x, -pos.z);
	vec2 origin = eye + vec2(normal.x, -normal.z)*cell*1.2;
	float weight = 0.0, strongest = 0.0, previous = 0.0, previous_roof = 0.0;
	float from = 0.0, to = 0.0, summit = 0.0, beside = 0.0;
	vec3 finish = vec3(0.0);
	vec3 paints = vec3(0.0);
	vec2 mean = vec2(0.0);             // how far off all of it stands, and how much of it is roof
	float way = 4.5;
	// (panes too far off to tell apart take a quarter fewer steps, and longer ones)
	bool near = cone < 0.009;
	int steps = near ? district_steps : district_steps - district_steps/4;
	float stretch = float(district_steps)/float(steps);
	// (a look that comes down shares its steps over the way to the street, the first ones short: across the street stands the
	// house that is seen best, and a look nearly level would step over it)
	float fall = ray.y < 0.0 ? 1.02*pos.y/(-ray.y*float(steps)) : 100.0;
	for (int j = 0; j < steps; j++) {
		vec2 st = (origin + way*axis - field_bounds.xy)/extent;
		float h = pos.y + ray.y*way;
		if (h < 0.0 || any(lessThan(st, vec2(0.0))) || any(greaterThan(st, vec2(1.0)))) break;
		vec2 aside = calm ? vec2(-along.y, along.x)*(2.5 + 0.06*way)/extent : vec2(0.0);
		vec4 there = textureLod(city_heights, st + aside, 0.0);
		if (calm) there = 0.5*(there + textureLod(city_heights, st - aside, 0.0));
		float blur = calm ? 3.0 + 0.07*way : max(0.5, 0.2*cell + 0.44*pixel) + way*cone;
		float hit = smoothstep(-blur, blur, there.r - h)*smoothstep(5.0, 8.0, there.r)*(1.0 - weight);
		if (calm) {
			paints += hit*there.gba/max(there.r, 1.0);
			mean += hit*vec2(way, 1.0 - smoothstep(0.0, 0.35, (there.r - previous_roof)/max(there.r, 1.0)));
		}
		if (hit > strongest) {
			strongest = hit;
			from = previous;
			to = way;
			summit = there.r;
			finish = there.gba;
			beside = previous_roof;
		}
		weight += hit;
		if (weight > 0.98) break;
		previous = way;
		previous_roof = there.r;
		float stride = stretch*min(36.0, 5.5 + 2.0*float(j) + max(0.0, float(j) - 2.0)*4.0);
		if (fall < 36.0) stride = max(fall > 12.0 ? min(fall, stride) : fall, 4.5);
		way += stride;
	}
	if (weight <= 0.0) return vec4(0.0);
	// the strides are long: halve the last one until it ends at the wall, or on the roof
	float free = min(0.0, beside - pos.y - ray.y*from), over = max(0.0, summit - pos.y - ray.y*to);
	int halvings = calm ? 0 : (district_steps < 10 ? 3 : (near ? 5 : 4));
	for (int j = 0; j < halvings; j++) {
		float mid = 0.5*(from + to);
		vec4 there = textureLod(city_heights, (origin + axis*mid - field_bounds.xy)/extent, 0.0);
		float gap = there.r - max(2.0, pos.y + ray.y*mid);
		if (gap > 0.0) { to = mid; over = gap; summit = there.r; finish = there.gba; }
		else { from = mid; free = gap; beside = there.r; }
	}
	float reach = calm ? mean.x/weight : (free < 0.0 && over > 0.0 ? mix(from, to, free/(free - over)) : to);
	// (the map steps up at a wall, and lies level under a look that lands on the roof)
	float roof_share = calm ? mean.y/weight : (ray.y < -0.01 ? 1.0 - smoothstep(0.04, 0.14, (summit - beside)/max(summit, 1.0)) : 0.0);
	vec2 spot = origin + axis*reach;
	vec2 out_of = -along;              // the way that wall faces
	float from_end = 0.0;              // how far along it the look lands
	vec4 bays = vec4(0.0);
	float bay = 3.2;
	float glazed = 0.0;                // and for a design, how much of its wall is window
	bool fitted = false;
	float torn = 0.05;                 // how small a window may be and still be told, metres
	if (!calm) {
		// The map's walls are ramps a cell wide: of the four cells around the spot, the tallest is the house the look ran into. If it
		// only brushed that one's ramp, past a corner or over the roof, it is the next tallest: two houses stand wall to wall.
		ivec2 size = textureSize(city_heights, 0);
		ivec2 low = ivec2(floor((spot - field_bounds.xy)/extent*vec2(size) - 0.5));
#if CURRENT_RENDERER == RENDERER_COMPATIBILITY
		vec4 four = vec4(texelFetch(city_heights, clamp(low + ivec2(0, 1), ivec2(0), size - 1), 0).r, texelFetch(city_heights, clamp(low + 1, ivec2(0), size - 1), 0).r,
			texelFetch(city_heights, clamp(low + ivec2(1, 0), ivec2(0), size - 1), 0).r, texelFetch(city_heights, clamp(low, ivec2(0), size - 1), 0).r);
#else
		vec4 four = textureGather(city_heights, (vec2(low) + 1.0)/vec2(size), 0);
#endif
		vec4 box = vec4(0.0), plate = vec4(0.0);
		vec3 past = vec3(0.0);
		for (int chance = 0; chance < 2; chance++) {
			vec2 tall = max(four.xw, four.yz);
			bool upper = tall.x > tall.y;
			ivec2 house = clamp(low + ivec2(upper ? int(four.y > four.x) : int(four.z > four.w), int(upper)), ivec2(0), size - 1);
			bays = texelFetch(city_bays, house, 0);
			bool thin = bays.a < 0.12;      // (a design's: mason.gd field. The other look leaves it out)
			if (thin) bays.a *= 10.0;
			glazed = thin ? bays.a*bays.b : 0.0;
			bool outlined = false;
			if (bays.a > 0.0 && has_city_boxes) {
				box = texelFetch(city_boxes, house, 0);
				plate = texelFetch(city_heights, house, 0);
				outlined = min(box.z, box.w) > 0.0;
			}
			if (!outlined) {
				if (chance > 0) return vec4(0.0);
				break;
			}
			past = goes_through(eye, axis, box, bays.r);
			float enters = max(past.x, past.y);
			if (enters < past.z && past.z >= 0.4 && pos.y + ray.y*(ray.y > 0.0 ? enters : past.z) <= plate.r + 0.8) break;
			four *= step(four, vec4(plate.r - 0.01));
			if (chance > 0 || max(max(four.x, four.y), max(four.z, four.w)) < 2.0) return vec4(0.0);
		}
		if (bays.a > 0.0 && has_city_boxes) {
			// Its true outline, where the map has it: a rectangle or its nearest edge, to hit in the pane's own straight line.
			vec2 major = vec2(cos(bays.r*PI), sin(bays.r*PI)), minor = vec2(-major.y, major.x);
			vec2 rel = eye - box.xy;
			float entry = -1.0, leaves = 1000.0, wide = 0.0;
			vec2 faces = out_of;
			if (min(box.z, box.w) > 0.0) {
				bool first = past.x > past.y;
				entry = max(past.x, past.y);
				leaves = past.z;
				faces = first ? -major*sign(dot(axis, major)) : -minor*sign(dot(axis, minor));
				wide = 2.0*(first ? box.w : box.z);
			} else if (box.z < -0.25) {
				vec2 tangent = vec2(cos(box.w), sin(box.w)), square = vec2(-tangent.y, tangent.x);
				float speed = dot(axis, square);
				if (abs(speed) > 0.05) {
					entry = -dot(rel, square)/speed;
					if (abs(dot(rel + entry*axis, tangent)) <= -box.z) { faces = -sign(speed)*square; wide = -2.0*box.z; }
				}
			}
			float landing = ray.y < 0.0 ? (pos.y - plate.r)/max(-ray.y, 0.0001) : 0.0;
			if (wide > 0.0 && landing > entry && landing < leaves && abs(landing - reach)*level < 4.0*cell) {
				fitted = true;
				roof_share = 1.0;
				reach = landing;
				spot = eye + axis*landing;
				summit = plate.r;
				finish = plate.gba;
			} else if (wide > 0.0 && entry > 0.4 && abs(entry - reach)*level < 4.0*cell && pos.y + entry*ray.y < plate.r + 0.8) {
				fitted = true;
				roof_share = 0.0;
				reach = entry;
				spot = eye + axis*entry;
				summit = plate.r;
				finish = plate.gba;
				out_of = faces;
				vec2 run = vec2(-faces.y, faces.x);
				from_end = dot(spot - box.xy, run) + 0.5*wide;
				bay = wide/max(1.0, round(wide/max(1.0, bays.g*8.0)));
			}
		}
		if (!fitted && roof_share < 1.0) {
			// no outline: the lie of the wall from the heights on either side
			vec2 across = vec2(-along.y, along.x);
			vec2 side = across*max(cell, (to - from)*level);
			float left = textureLod(city_heights, (spot - side - field_bounds.xy)/extent, 0.0).r;
			float right = textureLod(city_heights, (spot + side - field_bounds.xy)/extent, 0.0).r;
			out_of = normalize(-along - across*clamp((right - left)/max(summit, 10.0), -1.0, 1.0));
			if (bays.a > 0.0) {
				vec2 major = vec2(cos(bays.r*PI), sin(bays.r*PI)), minor = vec2(-major.y, major.x);
				vec2 part = vec2(dot(out_of, major), dot(out_of, minor));
				vec2 square = abs(part.x) > abs(part.y) ? major*sign(part.x) : minor*sign(part.y);
				if (dot(square, along) < -0.05) out_of = square;
				bay = max(1.0, bays.g*8.0);
			}
			from_end = dot(spot, vec2(-out_of.y, out_of.x));
		}
		// (a wall the map has no lines of, a landmark's: its windows in the mean, as its slopes would tear them)
		if (bays.a <= 0.0) { bays = vec4(0.0, 0.4, 0.5, 0.56); torn = 8.0; }
	}
	float high = max(0.0, pos.y + ray.y*reach);
	vec2 uv = (spot - field_bounds.xy)/extent;
	vec3 wall = calm ? paints/weight : finish/max(summit, 0.01);
	// (a design's colour is that of its whole wall, its dark windows in it, mason.gd _wall_seen: take them out, they are drawn below)
	float dark = min(glazed, 0.8);
	wall = clamp((wall - dark*vec3(0.075, 0.09, 0.10))/(1.0 - dark), vec3(0.025), vec3(0.85));
	float tone = dot(wall, vec3(0.2126, 0.7152, 0.0722));      // (in the tones the walls are drawn in, wall_look.gdshaderinc wall_paint)
	wall *= (min(tone, 0.16) + 0.34*max(tone - 0.16, 0.0) + 0.21*max(tone - 0.45, 0.0))/max(tone, 0.001);
	wall = wall_calm(wall);      // (nor in poster colors, as they stand in the street)
	// roofs are tar, gravel, membrane and paint: pale or dark, each its own, a fifth of white in the mean (roof_look.gdshaderinc)
	float pale = hash(vec2(floor(summit*3.0), 3.0));
	pale = calm ? 0.19 : 0.07 + 0.42*pale*pale;
	vec3 n = normalize(mix(vec3(out_of.x, 0.0, -out_of.y), vec3(0.0, 1.0, 0.0), roof_share));
	float facing = dot(n, day_sun.xyz);
	float sunlit = facing > 0.01 ? sun_reaches(uv, high, district_steps >= 10 ? 3 : 2) : 0.0;
	if (calm) sunlit = 0.12 + 0.6*sunlit;
	vec3 light = light_there(vec3(spot.x, high, -spot.y), n, sunlit);
	vec3 seen = mix(wall, pale*vec3(1.02, 1.0, 0.96), roof_share)*light;
	if (calm) return vec4(mix(0.75, 1.0, roof_share)*seen, weight);      // (a quarter of a wall is dark glass)
	if (roof_share < 1.0) {
		// its windows: dark rooms and white shades, as on this side of the street
		float square_on = clamp(-dot(along, out_of), 0.15, 1.0);      // (rounding takes it a hair past 1, and the root below is of 1 less its square)
		float smear = max((pixel + reach*cone)/max(0.28, square_on), torn);
		float storey = 3.55;
		float sheet = smoothstep(0.40, 0.55, glazed);
		vec2 grid = vec2(from_end/bay, high/storey);
		vec2 half_open = 0.5*vec2(bay*min(0.93, bays.b), storey*min(0.9, bays.a));
		// (a window sits a hand's length deep in its wall: looked at along the street the jambs hide most of it, and the front across
		// the way is wall. With its windows left open all its floors ran through the panes as stripes)
		half_open.x *= mix(clamp(1.0 - 0.17*sqrt(1.0 - square_on*square_on)/square_on, 0.2, 1.0), 1.0, sheet);
		vec2 off = (abs(fract(grid) - 0.5))*vec2(bay, storey);
		vec2 open = clamp((half_open - off)/smear + 0.5, 0.0, 1.0);
		open = mix(open, 2.0*half_open/vec2(bay, storey), smoothstep(vec2(0.5), vec2(1.1), vec2(smear)/vec2(bay, storey)));
		float crisp = 1.0 - smoothstep(0.5, 1.4, smear/bay);
		float keen = mix(0.62, 0.73, sheet), which = hash(floor(grid) + floor(summit)*1.7);
		float drop = mix(0.31*keen, own_way(which, 0.0)*step(fract(which*57.0), keen), crisp);
		float hung = mix(0.31*keen, clamp(((fract(grid.y) - 0.5)*storey + half_open.y - 2.0*half_open.y*(1.0 - drop))/smear + 0.5, 0.0, 1.0)*step(0.01, drop), crisp);
		// (a wall that is nearly all glass has its tint by its metal: the shades of a black tower are dark as well)
		// (and like those on this side no two are the same white: all alike they were cut out of paper)
		float cloth = mix(0.36, mix(0.09, 0.36, clamp(lum(wall)*2.5, 0.0, 1.0)), sheet)*mix(1.0, 0.45 + 1.1*fract(which*31.0), crisp);
		vec3 pane = mix(0.045*light + 0.06*day_sky_level.rgb, cloth*light, hung);
		seen = mix(seen, pane, open.x*open.y*(1.0 - roof_share));
	}
	return vec4(seen, weight);
}

// The ground in the glass: paving, lawn and trees from the map of the town's ground, in the light that is on them.
vec3 ground_in_glass(vec3 pos, vec3 ray, float cone, float pixel, bool calm) {
	float way = pos.y/max(-ray.y, 0.002);
	vec2 spot = vec2(pos.x + way*ray.x, -(pos.z + way*ray.z));
	vec2 uv = (spot - field_bounds.xy)/field_bounds.zw;
	vec2 edge = min(uv, 1.0 - uv);
	vec3 off_the_map = sea_from(normalize(vec3(ray.x, min(ray.y, -0.02), ray.z)));
	if (min(edge.x, edge.y) <= 0.0 || !has_city_ground) return off_the_map;
	vec2 density = vec2(textureSize(city_ground, 0))/field_bounds.zw;
	// (along the ground one look takes in a long piece of it, the longer the flatter: past 30 m its mean. Shadows, sheds and lots laid
	// over each other there as sharp as near by were a smear of cream and black stripes in every window of a street)
	float piece = (pixel + way*cone)/max(0.012, -ray.y);
	float told = calm ? 0.0 : 1.0 - smoothstep(6.0, 30.0, piece);
	float lod = log2(max(1.0, piece*max(density.x, density.y)));
	vec4 land = textureLod(city_ground, uv, lod);
	// (that map was painted for the other look: paving as light and lawns twice as green as they are, photo_look.gd GROUND)
	float shine = lum(land.rgb);
	float lawn = smoothstep(0.045, 0.07, land.g - max(land.r, land.b));
	land.rgb *= mix(mix(vec3(0.82, 0.76, 0.67), vec3(0.56, 0.55, 0.52), smoothstep(0.14, 0.34, shine)), vec3(0.52, 0.43, 0.38), lawn);
	// a shed or a low house is too flat for the march to meet: seen from up here it is its roof
	vec4 low_house = textureLod(city_heights, uv, 0.0);
	float shed = smoothstep(2.0, 3.0, low_house.r)*(calm ? 1.0 : told);
	land = mix(land, vec4(clamp(low_house.gba/max(low_house.r, 0.1), vec3(0.03), vec3(0.6)), 1.0), shed);
	float sunlit = 0.45;      // (streets and yards, half in the sun)
	if (told > 0.0) sunlit = mix(sunlit, sun_reaches(uv, low_house.r, district_steps >= 10 ? 3 : 2), told);
	vec3 light = light_there(vec3(spot.x, 0.5, -spot.y), vec3(0.0, 1.0, 0.0), sunlit);
	vec3 seen = land.rgb*light;
	if (has_city_canopy && way > 7.0) {
		// (crowns at two heights, in front of the ground they hide; the map has leaf trees in red and blue, firs in green and alpha)
		vec2 step_uv = vec2(ray.x, -ray.z)*(6.0/max(-ray.y, 0.05))/field_bounds.zw;
		vec2 low = textureLod(city_canopy, uv - step_uv, lod).rg*smoothstep(3.0, 6.0, pos.y);
		vec2 tall = textureLod(city_canopy, uv - step_uv*2.0, lod).ba*smoothstep(8.0, 12.0, pos.y);
		float leaves = 1.0 - smoothstep(0.64, 0.92, city_season);
		float crown = clamp(max(low.x, tall.x)*leaves + max(low.y, tall.y), 0.0, 1.0);
		vec3 leaf = mix(vec3(0.045, 0.07, 0.026), vec3(0.14, 0.092, 0.032), smoothstep(0.50, 0.68, city_season));      // (tree_form.gdshaderinc, the year)
		seen = mix(seen, leaf*light*0.8, crown);
	}
	return mix(off_the_map, seen, land.a*smoothstep(0.0, 0.01, min(edge.x, edge.y)));
}

// Without the map of the town. On the lower looks, and for far windows in walls: sky over the houses across a street of 24 m,
// each `wide` metres wide and as high as it likes, and the street. At the Build desk: sky over a pale ground, though only half as
// pale as the desk's own (desk_preview.gd, 0.70): in the town the same glass mirrors streets. Its cards are kept, so they have
// one sky whatever the weather is when they are drawn: photo_look.gd day() with the sun of desk_preview.gd FAIR. (The colour, and
// how much of the sky it hides.)
const vec3 CARD_DOME = vec3(0.356, 0.489, 0.785);
const vec3 CARD_BEAM = vec3(0.899, 0.895, 0.842);
const vec3 CARD_SKY = vec3(0.345, 0.437, 0.615);
vec4 plain_in_glass(vec3 pos, vec3 r, vec3 normal, float wide, float pixel, bool desk, bool card) {
	float one_over = inversesqrt(max(dot(r.xz, r.xz), 0.0001));
	float slope = r.y*one_over;
	float ground = 1.0 - smoothstep(-0.06, 0.06, slope);
	if (card) return vec4(mix(CARD_SKY, 0.3*(CARD_DOME + 2.6*CARD_BEAM), ground), 1.0);
	if (desk) return vec4(0.3*(day_dome.rgb + 2.6*day_beam.rgb), ground);
	vec2 level = r.xz*one_over;
	float reach = 24.0/max(dot(level, normal.xz), 0.2);
	float along = dot(pos.xz + level*reach, vec2(normal.z, -normal.x));
	float house = mix(hash(vec2(floor(along/wide), 5.0)), 0.5, smoothstep(2.0, 6.0, pixel));
	float tall = 12.0 + 24.0*house;
	if (wide > 20.0) tall += 110.0*smoothstep(0.72, 0.95, house);      // (one in four a tower)
	float line = clamp((tall - pos.y)/reach, 0.0, 2.5);
	float pale = mix(0.18, 0.14 + 0.08*fract(house*13.0), 1.0 - smoothstep(2.0, 6.0, pixel));      // (in the tones walls are drawn in, wall_look.gdshaderinc wall_paint)
	vec3 shade = city_held(wall_shade(0.38));
	float toward = max(-dot(normalize(vec3(r.x, 0.0, r.z)), day_sun.xyz), 0.0);      // (walls that face the sun stand away from it)
	vec3 walls = pale*(shade + 2.0*day_beam.rgb*toward);
	// (where a look down goes past that house, under it or over it, it ends on a street or on roofs, half of them in the sun)
	vec3 open = 0.18*(shade + 2.0*day_beam.rgb*max(day_sun.y, 0.0));
	if (wide > 20.0) {
		// (to a wall far off these are fields of one tone, pale or dark, in the sun or not: each runs over several floors and windows,
		// so that the windows of a tower are not all one black. A flat look crosses too many of them, and keeps the mean. Before a
		// wall with its back to the sun most of them lie in its shade.)
		float field = hash(floor((pos.xz + level*(pos.y - 16.0)/max(-slope, 0.1))/wide));
		vec3 there = (0.08 + 0.20*fract(field*13.0))*(shade + 4.0*day_beam.rgb*max(day_sun.y, 0.0)*step(dot(normal, day_sun.xyz) < 0.0 ? 0.8 : 0.5, field));
		open = mix(open, there, smoothstep(0.15, 0.35, -slope));
	}
	float lands = pos.y + slope*reach;
	vec3 below = mix(open, walls, smoothstep(-3.0, 6.0, lands)*(1.0 - smoothstep(tall - 6.0, tall + 6.0, lands)));
	return vec4(below, 1.0 - smoothstep(line - 0.06, line + 0.06, slope));      // (from above nearly every look ends below the roofs)
}

// Which way a pane leans, as the slope of its face along the wall and up: set up to 0.2 degrees off true, and bowed by the air
// shut in between its sheets, up to half a degree of turn near its edges. What stands across the street runs on from pane to pane.
// A sash in a wall hangs looser, up to 0.6 degrees, and each has its own piece of the street in it.
vec2 pane_leans(Pane p, float seed) {
	vec2 which = p.id + seed*vec2(51.0, 37.0);
	vec2 at = p.at;
	if (p.sash) { which.y += 0.5*step(0.5, at.y); at.y = fract(at.y*2.0); }
	float own = hash(which);
	vec2 tilt = vec2(own, fract(own*57.0)) - 0.5;
	vec2 uv = 2.0*at - 1.0;
	vec2 edge = 1.0 - uv*uv;
	float load = mix(-0.005, 0.008, fract(own*131.0));
	// (old rolled glass is never quite flat either: a straight edge in it comes out a little bent. In a wide new pane it stays straight)
	if (p.sash) uv += 0.16*sin(uv.yx*vec2(5.0, 4.0) + own*vec2(40.0, 90.0));
	else if (p.id.y < 1.0) tilt += 0.7*sin(uv.yx*vec2(3.0, 2.3) + own*vec2(70.0, 40.0));      // (nor a big shop window down in the street)
	return tilt*(p.hole ? 0.021 : 0.0065) + uv*edge.yx*vec2(1.0, min(p.size.x/p.size.y, 1.0))*load*(p.hole ? 1.6 : 1.0);
}

// What a ray from the glass meets, and how bright it is. (`desk`: the Build desk's picture, whose building stands by itself.)
vec3 seen_in_glass(vec3 pos, vec3 ray, vec3 normal, float cone, float pixel, bool desk, bool card, bool calm) {
	bool plain = desk || district_mix <= 0.0 || field_bounds.z <= 0.0;
	vec4 town;
	if (plain) town = plain_in_glass(pos, ray, normal, 12.0, pixel, desk, card);
	else town = town_in_glass(pos, ray, normal, cone, pixel, calm);
	if (town.a < 0.98) {
		vec3 behind;
		if (plain || ray.y > 0.0) behind = sky_in_glass(ray);
		else behind = ground_in_glass(pos, ray, calm ? 0.12 : cone, pixel, calm);
		// (from afar the land ends in haze, not in a line cut through the panes)
		if (calm && ray.y <= 0.0) behind = mix(sky_from(normalize(vec3(ray.x, 0.0, ray.z))), behind, smoothstep(0.0, 0.09, -ray.y));
		town.rgb = mix(behind, town.rgb, town.a);
	}
	if (calm && !plain) {
		// half of it is the whole quarter of the town that way, as the light grid has it (without one, roofs and streets half in the
		// sun): soft, and never black. And glass from afar has the sky's color: the coating's, and the air's on the way
		vec3 around = city_light_grid.w > 0.0 ? city_held(city_light(pos, ray)) : 0.2*light_there(pos, vec3(0.0, 1.0, 0.0), 0.35);
		town.rgb = mix(town.rgb, around, 0.5);
		town.rgb = mix(vec3(lum(town.rgb)), town.rgb, 0.6)*mix(vec3(1.0), day_dome.rgb/max(day_dome.g, 0.01), 0.35);
	}
	return town.rgb;
}

// The same for a window in a wall too far off to tell what it mirrors: no search through the town, but a street of houses 30 m
// wide, so that two or three tones stand side by side on a wall and run down it over many floors.
vec3 seen_from_afar(vec3 pos, vec3 ray, vec3 normal) {
	vec4 town = plain_in_glass(pos, ray, normal, 30.0, 0.0, false, false);
	return town.a > 0.98 ? town.rgb : mix(sky_from(normalize(vec3(ray.x, max(ray.y, 0.0), ray.z))), town.rgb, town.a);
}

// Which pane of this wall the spot is on, for every way walls.gdshader draws glass.
Pane pane_of(Ctx c, bool works, float pixel) {
	Pane p;
	p.sash = false;
	p.hole = false;
	p.bare = works || c.unobstructed || c.back >= BACK_SHOP;
	p.back = 0.05;
	p.over = c.py;
	p.last = 0.0;
	if (c.kind == K_CURTAIN || c.kind == K_FINS || c.kind == K_DIAGRID) {
		// (a window of a masonry design is a pane of such a sheet by itself)
		float sill = c.back >= BACK_PANEL ? 0.0 : (c.walkout ? 0.23 : 0.22*c.fh);
		bool below = c.py < sill;
		float x = c.m.x/c.FD.w;
		p.wide = room_width(c);
		p.id = vec2(floor(x), c.fl + (below ? 0.5 : 0.0));
		p.room = vec2(floor(c.m.x/p.wide), c.fl);
		p.size = vec2(c.FD.w, below ? sill : c.fh - 0.04 - sill);
		p.at = vec2(fract(x), clamp((below ? c.py : c.py - sill)/p.size.y, 0.0, 1.0));
		p.across = mod(c.m.x, p.wide);
		p.last = max(floor(c.len/c.FD.w) - 3.0, 0.0);
		// (such a window lies 15 cm deep in its wall. Near by that is modelled; the sun's shadow map has lost it where a pixel is that big)
		p.hole = fam_fixed >= 0 && abs(c.len - 156.8) < 0.1;      // (mason/src/kit.rs ROOMS: 98 rooms of 1.6 m)
		// (they are numbered up each column, 7 rooms apart: each has a room of its own)
		if (p.hole) {
			p.back = mix(0.05, 0.20, smoothstep(0.05, 0.14, pixel));
			p.sash = !c.office_use;
		}
	} else if (c.kind == K_RIBBON || c.kind == K_MIDC || c.kind == K_METAL) {
		float w = c.kind == K_METAL ? 1.5 : c.b/(c.kind == K_RIBBON ? 3.0 : 2.0);
		p.wide = w*(c.office_use ? 6.0 : 3.0);
		p.id = vec2(floor(c.m.x/w), c.fl);
		p.room = vec2(floor(c.m.x/p.wide), c.fl);
		p.size = vec2(w, c.y1 - c.y0);
		p.last = max(floor(c.len/w) - 3.0, 0.0);
		p.at = vec2(fract(c.m.x/w), clamp((c.py - c.y0)/p.size.y, 0.0, 1.0));
		p.across = mod(c.m.x, p.wide);
	} else {
		float n = !c.office_use && !works ? 1.0 : (c.shape == W_PAIR ? 2.0 : (c.shape == W_TRIPLE || c.shape == W_CHICAGO ? 3.0 : max(1.0, c.FB.y)));
		vec2 q = vec2(c.px - c.jit, c.py) + clamp(c.d.xy/c.d.z*c.FB.w, vec2(-0.85), vec2(0.85));
		vec2 open = vec2(2.0*c.hw, max(c.y1 - c.y0, 0.1));
		float x = clamp(q.x/open.x + 0.5, 0.0, 0.999)*n;
		float bays = c.office_use ? 2.0 : 1.0;
		p.wide = c.b*bays;
		p.id = vec2(c.cell*8.0 + floor(x), c.fl);
		p.room = vec2(floor(c.cell/bays), c.fl);
		p.size = vec2(open.x/n, open.y);
		p.at = vec2(fract(x), clamp((q.y - c.y0)/open.y, 0.0, 1.0));
		p.across = q.x + (mod(c.cell, bays) + 0.5)*c.b;
		p.over = q.y;
		p.back = c.FB.w;
		p.sash = !c.office_use && !works;
		p.hole = true;
	}
	p.who = hash(p.id*vec2(3.7, 1.9) + c.seed*23.0 + c.top);
	p.drapes = p.hole && !c.office_use && !p.bare && p.who < 0.10 ? mix(0.10, 0.20, fract(p.who*83.0)) : 0.0;
	// Houses differ, in photographs from the air (Midtown, the Battery) from few shades to one in every second window.
	float house = fract(c.seed*61.0 + 0.27);
	p.keen = min(1.0, !p.hole ? 0.3 + 0.9*house : 0.55 + 0.6*house);
	return p;
}

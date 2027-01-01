// Flat roofs of the run-time city (world.gd _roof). One material for every roof; the finish comes
// from the vertex: COLOR.rgb the roof's tone (linear), COLOR.a the finish:
//   0 single-ply membrane (white or grey, welded seams every metre, ponding stains)
//   1 gravel ballast over built-up roofing
//   2 tar and patched asphalt (the pre-war roof)
//   3 a green roof (sedum in drifts of green, ochre and red)
//   4 pavers on pedestals (a roof terrace)
//   5 aluminium roof coating over old tar (the silver roofs of pre-war New York)
//   6 black EPDM rubber, glued in wide sheets
//   7 dark standing-seam metal (sheds and warehouses)
//   8 coursed slate (civic hips and spires)
// UV.y = 0 at the parapet to 1 inside it (edge grime); UV2.x the building's seed (drains), UV2.y
// the bearing of its longest edge / TAU (cladding runs square to the parapets)
// Patterns are in world metres, so they line up across one building's volumes, and fade to their
// average with distance so the overview does not crawl.
shader_type spatial;
#include "res://city_light.gdshaderinc"
#include "res://day_light.gdshaderinc"
global uniform float pixel_share;   // how much of a drawn pixel the picture resolves (city.gd _pixel_share)
#include "res://snow.gdshaderinc"
#include "res://roof_look.gdshaderinc"
global uniform vec4 photo_look;     // x: the photographic look's roofs, clean and in measured tones (roof_look.gdshaderinc)
render_mode cull_back;

varying vec2 deck_m;
// Seed and heading are constant per roof. Interpolation noise in the seed
// changes the hash inside a single planting bed, producing scan lines.
varying flat vec2 roof_params;
varying flat float service_y;

float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }

float vnoise(vec2 p) {
	vec2 i = floor(p); vec2 f = fract(p);
	f = f * f * (3.0 - 2.0 * f);
	return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}

float fbm(vec2 p) { return 0.5 * vnoise(p) + 0.3 * vnoise(p * 2.1 + 3.1) + 0.2 * vnoise(p * 4.3 + 7.7); }

void vertex() {
	roof_params = UV2;
	service_y = UV.x;
	// One rigid frame for the entire plate, including the edge strips.
	vec2 w = (MODEL_MATRIX * vec4(VERTEX, 1.0)).xz;
	float a = UV2.y * TAU;
	vec2 along = vec2(cos(a),sin(a));
	deck_m = vec2(dot(w,along),dot(w,vec2(-along.y,along.x)));
}

// Box-integrate a repeating band in metres. At grazing angles use
// its mean coverage before a whole repeat fits inside one pixel.
float band(float position, float pitch, float width, float pixel) {
	float x = abs(fract(position / pitch + 0.5) - 0.5) * pitch;
	float coverage = clamp((0.5*width-x)/pixel+0.5,0.0,1.0)
		- clamp((-0.5*width-x)/pixel+0.5,0.0,1.0);
	return mix(coverage,width/pitch,smoothstep(0.25,0.5,pixel/pitch));
}

uniform sampler2D city_heights : filter_linear, repeat_disable;
uniform vec4 field_bounds = vec4(0.0);
uniform float canyon_strength = 0.0;

// Local horizon against a taller setback or the adjoining party wall.
// A level roof never shades itself. Fade out at the edge of the height map.
float wall_above(vec2 pt, float z) {
	if (any(lessThan(pt,vec2(0.0))) || any(greaterThan(pt,vec2(1.0)))) return 0.0;
	return smoothstep(0.5,10.0,textureLod(city_heights,pt,0.0).r-z);
}

void fragment() {
	vec2 p = deck_m;
	int kind = int(round(COLOR.a * 255.0));
	vec3 tone = COLOR.rgb;
	vec2 pixel = max(pixel_share*fwidth(p),vec2(0.0001));
	float fw = max(pixel.x,pixel.y);
	// Stop resolving individual 35 mm stones before they jump between pixels.
	float grain = 1.0-smoothstep(0.012,0.048,fw);
	float fine = 1.0 - smoothstep(0.03, 0.25, fw);    // small detail fades out with distance
	float mid = 1.0 - smoothstep(0.4, 2.5, fw);
	float id = roof_params.x;
	vec2 offset = vec2(id,fract(id*7.31))*97.0;
	bool clean = photo_look.x > 0.5 && (kind < 3 || kind == 4 || kind == 5 || kind == 6);
	float blot = 0.0;
	float runoff = 0.0;
	if (!clean) {
		blot = fbm(p * 0.12 + offset);
		// Broad drying patterns survive a zoom after aggregate and fasteners vanish.
		runoff = vnoise(p*vec2(0.14,0.036)+offset);
	}
	float age = mix(0.34,1.0,fract(id*17.63));
	vec3 c = tone;
	float rough = 0.85;
	METALLIC = 0.0;
	if (clean) {
		vec2 lean = vec2(0.0);
		roof_base(kind, roof_params.x, c, rough);
		if (kind == 5) METALLIC = ROOF_SHINE * (1.0 - city_snow);
		if (photo_look.x > 0.75) roof_deck(kind, p, pixel, UV.y * 1.2, roof_params.x, 1.0, c, lean);      // (the low settings have the tones alone)
		if (service_y != 0.0 && kind != 4) {      // the walk past the machines: pads laid end to end
			float pad = roof_box(p, vec2(-1e6, service_y - 0.38), vec2(1e6, service_y + 0.38), pixel) * smoothstep(0.5, 0.99, UV.y);
			pad *= 1.0 - roof_line(p.x, 0.92, 0.06, pixel.x);
			c = mix(c, kind == 2 || kind == 6 ? vec3(0.15) : vec3(0.22), pad);
			rough = mix(rough, 0.85, pad);
		}
		if (photo_look.x > 0.75) {
			vec2 along = vec2(cos(roof_params.y * TAU), sin(roof_params.y * TAU));
			vec2 tip = along * lean.x + vec2(-along.y, along.x) * lean.y;
			vec3 up = normalize(vec3(tip.x, 1.0, tip.y));
			if (kind != 4) {
				roof_stand((INV_VIEW_MATRIX * vec4(VERTEX, 1.0)).xz, roof_way(along), (INV_VIEW_MATRIX * vec4(VIEW, 0.0)).xyz, roof_pixel(VERTEX, PROJECTION_MATRIX, VIEWPORT_SIZE, pixel_share),
					length(VERTEX), 0.5 + 0.5 * fract(roof_params.x * 29.3), c, up, rough, METALLIC);
			}
			NORMAL = normalize((VIEW_MATRIX * vec4(up, 0.0)).xyz);
		}
	} else if (kind == 0) {
		// Sun-exposed sheets chalk and darken unevenly. Keep a few bright
		// membranes, but preserve the surface pattern in full sun.
		c *= mix(0.79,0.42,age);
		rough = 0.79;
	} else if (kind == 1) {
		// Distant pixels see clusters of stones. Keep the pattern tied to
		// the roof, with a fixed frequency per band so zoom never rescales it.
		float stones = hash(floor(p * 28.0)) - 0.5;
		float groups = (vnoise(p * 5.0) - 0.5) * (1.0-smoothstep(0.09,0.29,fw));
		float patches = (vnoise(p * 1.8) - 0.5) * (1.0-smoothstep(0.24,0.75,fw));
		float variation = mix(0.37*groups+0.22*patches,0.5*stones,grain);
		c = tone * (1.0+variation) * (0.9+0.2*blot);
		rough = 0.95;
	} else if (kind == 2) {
		// patches of fresh tar 1-3 m across, a little darker and glossier than the old roof round them
		float patch = vnoise(p * 0.75 + 11.0) * vnoise(p * 0.31 + 3.0);
		float fresh = smoothstep(0.38, 0.60, patch) * mid;
		c = tone * (1.0 - 0.16 * fresh) * (0.94 + 0.12 * blot);
		float crack = abs(vnoise(p * 1.7) - 0.5);
		c *= 1.0 - 0.3 * fine * (1.0 - smoothstep(0.0, 0.025, crack));
		rough = 0.85 - 0.3 * fresh;
	} else if (kind == 3) {
		// a sedum roof covers part of the deck only: trays in beds between paver walkways (the service
		// paths to the drains and the plant), a gravel border along the parapet for the fire code
		// rectangular beds of trays, 6 m by 4 m, a 0.8 m paver path between them; one in five left
		// out for the plant and the hatch
		vec2 bc = p / vec2(6.8, 4.8);
		vec2 bf = abs(fract(bc) - 0.5) * vec2(6.8, 4.8);
		float bed = step(bf.x, 3.0) * step(bf.y, 2.0) * step(0.2, hash(floor(bc) + roof_params.x * 13.0));
		bed *= smoothstep(0.55, 0.9, UV.y);
		// (linear albedo, as the rest of this shader) sedum: mottled green, red-brown where it is stressed, grey-green, each tray a little different
		float s1 = fbm(p * 0.9);
		float tray = hash(floor(p / 0.6));
		vec3 sedum = mix(vec3(0.042, 0.057, 0.034), vec3(0.085, 0.098, 0.064), s1);
		sedum = mix(sedum, vec3(0.087, 0.065, 0.045), smoothstep(0.62, 0.8, fbm(p * 0.45 + 5.0)));   // red-brown
		sedum = mix(sedum, vec3(0.05, 0.06, 0.045), smoothstep(0.6, 0.78, fbm(p * 0.7 + 19.0)));  // grey-green
		sedum *= 0.85 + 0.3 * mix(0.5, tray, fine) * (mix(1.0, 0.8 + 0.4 * hash(floor(p * 14.0)), 1.0-smoothstep(0.025,0.09,fw)));
		vec2 pv = fract(p / 0.6);
		vec3 pavers = vec3(0.22, 0.21, 0.19) * (0.92 + 0.12 * hash(floor(p / 0.6) + 3.0)) * mix(1.0, (min(pv.x, pv.y) < 0.04 ? 0.6 : 1.0), fine);
		vec3 grav = vec3(0.17, 0.17, 0.16) * (0.85 + 0.3 * mix(0.5, hash(floor(p * 25.0)), grain));
		vec3 deck = UV.y < 0.9 ? grav : pavers;
		// Blend to average planted coverage once the paths become subpixel.
		bed = mix(0.59 * smoothstep(0.55, 0.9, UV.y), bed, mid);
		c = mix(deck, sedum, bed);
		rough = 0.95;
	} else if (kind == 5) {
		float brush = vnoise(vec2(p.x * 0.8, p.y * 6.0));
		c = tone * (0.85 + 0.25 * mix(0.5, brush, fine)) * (1.0 - 0.3 * mid * smoothstep(0.6, 0.85, blot));
		// Aged aluminium coating over bitumen dulls unevenly. Use the
		// existing runoff field so broad weathering survives a zoom out.
		float wear = age * (0.58 + 0.42 * runoff);
		c *= mix(0.88, 0.57, wear);
		rough = mix(0.49, 0.78, wear);
		METALLIC = mix(0.32, 0.12, wear);
	} else if (kind == 6) {
		rough = 0.72;
	} else if (kind == 8) {
		// Offset every second course. The aggregate tone survives
		// after individual slates and nail shadows become subpixel.
		float course = floor(p.y/0.24);
		float run = p.x+mod(course,2.0)*0.16;
		float tile = hash(vec2(floor(run/0.32),course)+offset);
		float joint = max(band(run,0.32,0.011,pixel.x),band(p.y,0.24,0.021,pixel.y));
		if (photo_look.x > 0.5) tone = roof_gray(tone, dot(tone, ROOF_LIGHT), 0.45);      // green and brown slates are nearly gray
		c = tone*(0.87+0.25*blot+0.16*(runoff-0.5));
		c *= 1.0-0.31*joint+0.27*(tile-0.5)*(1.0-smoothstep(0.038,0.15,fw));
		rough = 0.71;
	} else if (kind == 7 && photo_look.x > 0.5 && tone.g > tone.r * 1.5) {      // old copper (_civic_roof)
		c = roof_patina(dot(tone, ROOF_LIGHT));
		if (photo_look.x > 0.75) c *= roof_pans(p.x, p.y, fw);
		rough = 0.75;
	} else if (kind == 7) {
		// Keep the original rib and shadow widths, including their
		// separate centres, so the colour converges to the same mean.
		float rib = band(p.x-0.022,0.55,0.044,pixel.x);
		float shadow = band(p.x-0.0605,0.55,0.033,pixel.x);
		float sheet = hash(vec2(floor(p.x/0.55),id*71.0));
		float gauge = (sheet-0.5)*(1.0-smoothstep(0.15,0.53,pixel.x));
		c = tone * (1.0 + 0.52*rib - 0.48*shadow + 0.13*gauge);
		// Unequal weathering down the slope of each rolled zinc sheet.
		float streak = vnoise(vec2(p.x*0.84,p.y*0.13)+offset);
		c *= 0.86 + age*(0.32*(runoff-0.5)+0.24*(blot-0.5)+0.30*(streak-0.5));
		// Long runs of architectural metal have expansion breaks.
		// Stagger adjacent end laps. Each run weathers differently.
		float bay = floor(p.x/0.55);
		float fall = p.y+3.25*mod(bay,2.0)+id*11.0;
		float overlap = band(fall,10.5,0.055,pixel.y);
		float batch = hash(vec2(bay,floor(fall/10.5))+offset);
		float dull = age*(0.3+0.7*streak);
		c *= 1.0+gauge*0.18+0.14*(batch-0.5)*mid-0.38*overlap;
		c *= mix(vec3(1.0),vec3(0.70,0.76,0.80),dull);
		rough = 0.43+0.21*dull+0.16*(blot-0.5);
		METALLIC = 0.40;
	} else {
		float jx = band(p.x-0.009,0.6,0.018,pixel.x);
		float jy = band(p.y-0.009,0.6,0.018,pixel.y);
		float j = (jx+jy-jx*jy)*fine;
		c = tone * (1.0 - 0.35 * j) * (0.92 + 0.16 * mix(0.5, hash(floor(p / 0.6)), mid));
		c *= 0.89 + 0.19 * blot;
		rough = 0.8;
	}
	// Roll goods run along the long edge. Stagger the end laps and
	// allow individual sections to have been renewed at different times.
	if (!clean && (kind == 0 || kind == 6 || kind == 2 || kind == 5)) {
		float width = kind == 6 ? 3.05 : (kind == 0 ? 1.83 : 1.0);
		float row = floor(p.y/width);
		float x = p.x + 6.0*mod(row,2.0);
		float batch = hash(vec2(floor(x/12.0),row)+offset);
		float resolved = 1.0-smoothstep(0.21,0.85,pixel.y/width);
		float lap = max(band(p.y,width,0.046,pixel.y),band(x,12.0,0.058,pixel.x));
		float replacement = smoothstep(0.91,0.96,batch)*resolved;
		float dark = (kind == 2 || kind == 6) ? 1.0 : 0.0;
		float repair = (0.18*(batch-0.5)+mix(0.25,-0.27,dark)*replacement)*resolved;
		c *= 1.0 + age*repair + mix(-0.42,0.41,dark)*lap;
		rough -= replacement*0.09;
	}
	if (!clean && kind < 7 && kind != 3 && kind != 4) {
		// A shallow, uneven catchment instead of identical circular stains.
		vec2 pitch = vec2(10.0+7.0*id,9.5+4.5*fract(id*5.7));
		// Real sumps vary by bay. Warp the edge of the damp area,
		// keeping the drain and its square flashing aligned to the sheet.
		vec2 cell = (p+offset)/pitch;
		float low = hash(floor(cell)+offset);
		vec2 dg = (fract(cell)-0.5)*pitch;
		dg -= vec2(low-0.5,fract(7.3*low)-0.5)*1.7;
		float grit = vnoise(p*1.47+offset);
		float stain = (blot-0.5)*1.8 + (runoff-0.5)*1.2 + (grit-0.5)*0.6*mid;
		float basin = length(dg*vec2(0.76+0.45*low,1.24-0.42*low)) + stain;
		float margin = smoothstep(0.28,0.91,UV.y);
		float water = (1.0-smoothstep(0.15,1.15+2.0*low,basin))*age*mid*margin;
		float visible = (1.0-smoothstep(0.18,0.90,fw))*margin;
		float collar = max(abs(dg.x),abs(dg.y));
		float patch = (1.0-smoothstep(0.48-0.5*fw,0.48+0.5*fw,collar))*visible;
		float drain = (1.0-smoothstep(0.135-0.5*fw,0.135+0.5*fw,length(dg))) *
			(1.0-smoothstep(0.12,0.44,fw))*margin;
		// Oxidation runs along the deck. On lighter membranes collect
		// warm dust where the drying front breaks up, away from repairs.
		float dust = smoothstep(0.04,0.83,-stain)*age;
		float chalk = (kind == 2 || kind == 6) ? 0.28 : 1.0;
		c *= 1.0 + age*(0.49*(blot-0.5)+0.34*(runoff-0.5)) - 0.23*water;
		c *= 1.0-vec3(0.33,0.39,0.44)*dust*chalk;
		c *= 1.0-0.31*patch;
		c = mix(c,vec3(0.025),drain);
		rough -= 0.14*water;

		// Concrete walk pads follow actual generated equipment rows.
		// Clip to the inner roof so the strip never crosses the coping.
		if (service_y!=0.0) {
			float d = abs(p.y-service_y);
			float path = (1.0-smoothstep(0.43-0.5*pixel.y,0.43+0.5*pixel.y,d))
				*smoothstep(0.50,0.99,UV.y)*mid;
			float joint = band(p.x,0.92,0.047,pixel.x);
			float pad = 0.125+0.04*runoff-0.071*joint;
			c = mix(c,vec3(pad,pad*0.98,pad*0.92),path);
			rough = mix(rough,0.87,path);
		}
	}
	// grime along the parapet: water and soot collect where the roof meets the wall (UV.y 0 there)
	float edge = UV.y;
	float pale = (kind == 0 || kind == 1 || kind == 4 || kind == 5) ? 1.0 : 0.58;
	// Soot accumulates in the lee of the coping and dries unevenly.
	float sheltered = 1.0-smoothstep(0.03,0.72+0.24*runoff,edge);
	if (!clean) {
	c *= mix(vec3(1.0),vec3(0.79,0.75,0.70),sheltered*age);
	c *= 1.0 - pale * 0.32 * (1.0 - smoothstep(0.0, 1.0, edge)) * (0.6 + 0.4 * blot);
	}
	if (!clean && kind<7 && kind!=3) {
		float grime = 1.0-smoothstep(0.10,0.91,edge);
		float dirt = 0.31*grime + 0.54*max(0.0,0.6-runoff);
		c *= vec3(1.0)-vec3(0.92,0.96,1.0)*dirt*age;
	}
	// The vertex palette is already linear. The Compatibility renderer
	// expects sRGB, just like the adjacent wall shader.
	ALBEDO = OUTPUT_IS_SRGB ? pow(max(c,vec3(0.0)),vec3(1.0/2.2)) : c;
	ROUGHNESS = rough;
	float occlusion = 0.0;
	if (canyon_strength>0.0 && field_bounds.z>0.0 && kind<7) {
		vec3 world = (INV_VIEW_MATRIX*vec4(VERTEX,1.0)).xyz;
		vec2 st = (vec2(world.x,-world.z)-field_bounds.xy)/field_bounds.zw;
		vec2 r = vec2(6.0)/field_bounds.zw;
		occlusion = wall_above(st+vec2(r.x,0),world.y)+wall_above(st-vec2(r.x,0),world.y)
			+wall_above(st+vec2(0,r.y),world.y)+wall_above(st-vec2(0,r.y),world.y);
	}
	AO = 1.0-canyon_strength*(0.12*occlusion+0.14*sheltered);
	city_snow_apply(ALBEDO, ROUGHNESS, NORMAL, INV_VIEW_MATRIX, MODEL_MATRIX, VERTEX);   // light's snow.gdshaderinc
	mat4 lit = city_lit(VERTEX, NORMAL, VIEW, INV_VIEW_MATRIX, ROUGHNESS, METALLIC, AO);
	IRRADIANCE = lit[0];
	RADIANCE = lit[1];
}

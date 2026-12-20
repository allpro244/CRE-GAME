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
// UV.y = 0 at the parapet to 1 inside it (edge grime); UV2.x the building's seed (drains), UV2.y
// the bearing of its longest edge / TAU (a green roof's beds run square to the parapets)
// Patterns are in world metres, so they line up across one building's volumes, and fade to their
// average with distance so the overview does not crawl.
shader_type spatial;
#include "res://snow.gdshaderinc"
render_mode cull_back;

varying vec3 wpos;
// Seed and heading are constant per roof. Interpolation noise in the seed
// changes the hash inside a single planting bed, producing scan lines.
varying flat vec2 roof_params;

float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }

float vnoise(vec2 p) {
	vec2 i = floor(p); vec2 f = fract(p);
	f = f * f * (3.0 - 2.0 * f);
	return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}

float fbm(vec2 p) { return 0.5 * vnoise(p) + 0.3 * vnoise(p * 2.1 + 3.1) + 0.2 * vnoise(p * 4.3 + 7.7); }

void vertex() {
	roof_params = UV2;
	wpos = (MODEL_MATRIX * vec4(VERTEX, 1.0)).xyz;
}

// Box-integrate a repeating band in metres. At grazing angles use
// its mean coverage before a whole repeat fits inside one pixel.
float band(float position, float pitch, float width, float pixel) {
	float x = abs(fract(position / pitch + 0.5) - 0.5) * pitch;
	float coverage = clamp((0.5*width-x)/pixel+0.5,0.0,1.0)
		- clamp((-0.5*width-x)/pixel+0.5,0.0,1.0);
	return mix(coverage,width/pitch,smoothstep(0.25,0.5,pixel/pitch));
}

void fragment() {
	vec2 p = wpos.xz;
	int kind = int(round(COLOR.a * 255.0));
	vec3 tone = COLOR.rgb;
	vec2 pixel = max(fwidth(p),vec2(0.0001));
	float fw = max(pixel.x,pixel.y);
	// Stop resolving individual 35 mm stones before they jump between pixels.
	float grain = 1.0-smoothstep(0.012,0.048,fw);
	float fine = 1.0 - smoothstep(0.03, 0.25, fw);    // small detail fades out with distance
	float mid = 1.0 - smoothstep(0.4, 2.5, fw);
	float blot = fbm(p * 0.12);
	vec3 c = tone;
	float rough = 0.85;
	METALLIC = 0.0;
	if (kind == 0) {
		float seam = abs(fract(p.x / 1.0 + 0.5 * step(0.5, fract(p.y / 9.0))) - 0.5);
		c = tone * (1.0 - 0.06 * fine * smoothstep(0.47, 0.5, seam));
		c *= 1.0 - 0.18 * mid * smoothstep(0.55, 0.8, blot);   // ponding stains
		rough = 0.79;
		c *= 0.88;
	} else if (kind == 1) {
		// Distant pixels see clusters of stones. Keep the pattern tied to
		// the roof, with a fixed frequency per band so zoom never rescales it.
		float stones = hash(floor(p * 28.0)) - 0.5;
		float groups = (vnoise(p * 5.0) - 0.5) * (1.0-smoothstep(0.09,0.29,fw));
		float patches = (vnoise(p * 1.8) - 0.5) * (1.0-smoothstep(0.24,0.75,fw));
		float variation = mix(0.22*groups+0.09*patches,0.5*stones,grain);
		c = tone * (1.0+variation) * (0.9+0.2*blot);
		rough = 0.95;
	} else if (kind == 2) {
		// patches of fresh tar 1-3 m across, a little darker and glossier than the old roof round them
		float patch = vnoise(p * 0.75 + 11.0) * vnoise(p * 0.31 + 3.0);
		float fresh = smoothstep(0.42, 0.5, patch) * mix(1.0, 0.5, 1.0 - mid);
		c = tone * (1.0 - 0.22 * fresh) * (0.94 + 0.12 * blot);
		float crack = abs(vnoise(p * 1.7) - 0.5);
		c *= 1.0 - 0.3 * fine * (1.0 - smoothstep(0.0, 0.025, crack));
		rough = 0.85 - 0.3 * fresh;
	} else if (kind == 3) {
		// a sedum roof covers part of the deck only: trays in beds between paver walkways (the service
		// paths to the drains and the plant), a gravel border along the parapet for the fire code
		float ca = cos(roof_params.y * 6.2831853), sa = sin(roof_params.y * 6.2831853);
		vec2 pr = vec2(ca * p.x + sa * p.y, -sa * p.x + ca * p.y);   // along and across the roof
		// rectangular beds of trays, 6 m by 4 m, a 0.8 m paver path between them; one in five left
		// out for the plant and the hatch
		vec2 bc = pr / vec2(6.8, 4.8);
		vec2 bf = abs(fract(bc) - 0.5) * vec2(6.8, 4.8);
		float bed = step(bf.x, 3.0) * step(bf.y, 2.0) * step(0.2, hash(floor(bc) + roof_params.x * 13.0));
		bed *= smoothstep(0.55, 0.9, UV.y);
		// (linear albedo, as the rest of this shader) sedum: mottled green, red-brown where it is stressed, grey-green, each tray a little different
		float s1 = fbm(p * 0.9);
		float tray = hash(floor(pr / 0.6));
		vec3 sedum = mix(vec3(0.042, 0.057, 0.034), vec3(0.085, 0.098, 0.064), s1);
		sedum = mix(sedum, vec3(0.087, 0.065, 0.045), smoothstep(0.62, 0.8, fbm(p * 0.45 + 5.0)));   // red-brown
		sedum = mix(sedum, vec3(0.05, 0.06, 0.045), smoothstep(0.6, 0.78, fbm(p * 0.7 + 19.0)));  // grey-green
		sedum *= 0.85 + 0.3 * mix(0.5, tray, fine) * (mix(1.0, 0.8 + 0.4 * hash(floor(p * 14.0)), 1.0-smoothstep(0.025,0.09,fw)));
		vec2 pv = fract(pr / 0.6);
		vec3 pavers = vec3(0.22, 0.21, 0.19) * (0.92 + 0.12 * hash(floor(pr / 0.6) + 3.0)) * mix(1.0, (min(pv.x, pv.y) < 0.04 ? 0.6 : 1.0), fine);
		vec3 grav = vec3(0.17, 0.17, 0.16) * (0.85 + 0.3 * mix(0.5, hash(floor(p * 25.0)), grain));
		vec3 deck = UV.y < 0.9 ? grav : pavers;
		// Blend to average planted coverage once the paths become subpixel.
		bed = mix(0.59 * smoothstep(0.55, 0.9, UV.y), bed, mid);
		c = mix(deck, sedum, bed);
		rough = 0.95;
	} else if (kind == 5) {
		float brush = vnoise(vec2(p.x * 0.8, p.y * 6.0));
		c = tone * (0.85 + 0.25 * mix(0.5, brush, fine)) * (1.0 - 0.3 * mid * smoothstep(0.6, 0.85, blot));
		rough = 0.45;
		METALLIC = 0.35;
	} else if (kind == 6) {
		float seam = abs(fract(p.y / 3.0 + 0.5 * step(0.5, fract(p.x / 15.0))) - 0.5);
		c = tone * (1.0 + 0.5 * fine * smoothstep(0.485, 0.5, seam)) * (0.9 + 0.2 * blot);
		rough = 0.7;
	} else if (kind == 7) {
		// Keep the original rib and shadow widths, including their
		// separate centres, so the colour converges to the same mean.
		float rib = band(p.x-0.022,0.55,0.044,pixel.x);
		float shadow = band(p.x-0.0605,0.55,0.033,pixel.x);
		c = tone * (1.0 + 0.35*rib - 0.30*shadow) * mix(1.0, 0.92 + 0.16 * blot, mid);
		rough = 0.45;
		METALLIC = 0.6;
	} else {
		float jx = band(p.x-0.009,0.6,0.018,pixel.x);
		float jy = band(p.y-0.009,0.6,0.018,pixel.y);
		float j = (jx+jy-jx*jy)*fine;
		c = tone * (1.0 - 0.35 * j) * (0.92 + 0.16 * mix(0.5, hash(floor(p / 0.6)), mid));
		c *= 0.89 + 0.19 * blot;
		rough = 0.8;
	}
	// every roof's own drains (a dark ring, a stain spreading round it), from its seed (UV2)
	vec2 sd = vec2(roof_params.x, fract(roof_params.x * 7.31)) * 97.0;
	if (kind != 3 && kind != 4) {
		vec2 dg = (fract((p + sd * 13.0) / 11.0) - 0.5) * 11.0;
		float dr = length(dg);
		c *= 1.0 - 0.3 * mid * (1.0-smoothstep(0.4,2.2,dr)) * (0.5 + 0.5 * blot);
		float drain = (1.0-smoothstep(0.18-0.5*fw,0.18+0.5*fw,dr)) * (1.0-smoothstep(0.16,0.52,fw));
		c = mix(c,vec3(0.05),drain);
	}
	// grime along the parapet: water and soot collect where the roof meets the wall (UV.y 0 there)
	float edge = UV.y;
	float pale = (kind == 0 || kind == 1 || kind == 4 || kind == 5) ? 1.0 : 0.4;
	c *= 1.0 - pale * 0.32 * (1.0 - smoothstep(0.0, 1.0, edge)) * (0.6 + 0.4 * blot);
	ALBEDO = c;
	ROUGHNESS = rough;
	city_snow_apply(ALBEDO, ROUGHNESS, NORMAL, INV_VIEW_MATRIX, MODEL_MATRIX, VERTEX);   // light's snow.gdshaderinc
}

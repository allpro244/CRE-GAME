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
// UV.y = 0 at the parapet to 1 inside it (edge grime); UV2 = the building's seed (drains)
// Patterns are in world metres, so they line up across one building's volumes, and fade to their
// average with distance so the overview does not crawl.
shader_type spatial;
render_mode cull_back;

varying vec3 wpos;

float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }

float vnoise(vec2 p) {
	vec2 i = floor(p); vec2 f = fract(p);
	f = f * f * (3.0 - 2.0 * f);
	return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}

float fbm(vec2 p) { return 0.5 * vnoise(p) + 0.3 * vnoise(p * 2.1 + 3.1) + 0.2 * vnoise(p * 4.3 + 7.7); }

void vertex() {
	wpos = (MODEL_MATRIX * vec4(VERTEX, 1.0)).xyz;
}

void fragment() {
	vec2 p = wpos.xz;
	int kind = int(round(COLOR.a * 255.0));
	vec3 tone = COLOR.rgb;
	float fw = length(vec2(dFdx(p.x), dFdy(p.x)));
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
		rough = 0.55;
	} else if (kind == 1) {
		float g = hash(floor(p * 28.0));
		c = tone * mix(1.0, 0.75 + 0.5 * g, fine) * (0.9 + 0.2 * blot);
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
		float s = fbm(p * 0.6);
		vec3 sedum = mix(vec3(0.16, 0.24, 0.07), vec3(0.32, 0.3, 0.1), smoothstep(0.35, 0.7, s));
		sedum = mix(sedum, vec3(0.3, 0.12, 0.08), smoothstep(0.72, 0.85, fbm(p * 0.3 + 5.0)));
		c = sedum * (0.8 + 0.4 * mix(0.5, hash(floor(p * 14.0)), fine));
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
		float rib = fract(p.x / 0.55);
		c = tone * (rib < 0.08 ? 1.35 : (rib < 0.14 ? 0.7 : 1.0)) * mix(1.0, 0.92 + 0.16 * blot, mid);
		rough = 0.45;
		METALLIC = 0.6;
	} else {
		vec2 t = fract(p / 0.6);
		float j = step(min(t.x, t.y), 0.03) * fine;
		c = tone * (1.0 - 0.35 * j) * (0.92 + 0.16 * mix(0.5, hash(floor(p / 0.6)), mid));
		rough = 0.8;
	}
	// every roof's own drains (a dark ring, a stain spreading round it), from its seed (UV2)
	vec2 sd = UV2 * 97.0;
	if (kind != 3 && kind != 4) {
		vec2 dg = (fract((p + sd * 13.0) / 11.0) - 0.5) * 11.0;
		float dr = length(dg);
		c *= 1.0 - 0.3 * mid * smoothstep(2.2, 0.4, dr) * (0.5 + 0.5 * blot);
		if (dr < 0.18) c = vec3(0.05);
	}
	// grime along the parapet: water and soot collect where the roof meets the wall (UV.y 0 there)
	float edge = UV.y;
	float pale = (kind == 0 || kind == 1 || kind == 4 || kind == 5) ? 1.0 : 0.4;
	c *= 1.0 - pale * 0.32 * (1.0 - smoothstep(0.0, 1.0, edge)) * (0.6 + 0.4 * blot);
	ALBEDO = c;
	ROUGHNESS = rough;
}

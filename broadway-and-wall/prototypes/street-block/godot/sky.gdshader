// The city's sky (atmosphere.gd sets every uniform from the time of day, season and weather).
// A sky gradient that follows the sun (deep blue at noon, warm horizon at golden hour),
// the sun's disc and haze, drifting clouds lit from the sun's side, the far shore.
// Daylight only: the game has no night (owner, 2026-12-15).
// Cheap: no ray marching. The radiance (reflections, ambient) is drawn from the same
// function at low resolution; the sun's sharp disc only in the visible sky.
shader_type sky;
render_mode use_debanding;

uniform vec3 zenith_col : source_color = vec3(0.16, 0.38, 0.8);
uniform vec3 horizon_col : source_color = vec3(0.7, 0.8, 0.92);
uniform vec3 glow_col : source_color = vec3(1.0, 0.7, 0.45);   // the haze round the sun
uniform vec3 ground_col : source_color = vec3(0.25, 0.27, 0.3);
uniform vec3 sun_col : source_color = vec3(1.0, 0.95, 0.85);
uniform vec3 sun_dir = vec3(0.0, 0.5, -0.8);                   // towards the sun (may be below the horizon)
uniform float glow_amt = 0.5;          // haze round the sun, stronger low in the sky
uniform float cover = 0.35;            // cloud cover 0 clear .. 1 overcast
uniform float cloud_dark = 0.0;        // rain clouds
uniform vec3 cloud_lit : source_color = vec3(1.0, 0.97, 0.92);
uniform vec3 cloud_shade : source_color = vec3(0.55, 0.6, 0.7);
uniform float intensity = 1.0;
uniform vec2 wind = vec2(0.004, 0.0015);
// the sky as reflections and ambient see it (the radiance cubemap) is less saturated than
// the sky you look at: a rough road or wall reflects the whole bright dome, which averages
// toward white, not the deep zenith blue (a saturated cubemap turned every street navy)
uniform float radiance_sat = 0.55;
// the far shore: a mainland across the water, two ridges greyed by the air between
uniform float shore_seed = 3.0;
uniform float shore_az = 4.2;          // radians from north towards east: where the mainland lies
uniform float shore_amt = 1.0;         // 0 open sea all round
uniform vec3 shore_col : source_color = vec3(0.32, 0.36, 0.36);   // the near ridge's colour in this light


float hash12(vec2 p) {
	vec3 p3 = fract(vec3(p.xyx) * 0.1031);
	p3 += dot(p3, p3.yzx + 33.33);
	return fract((p3.x + p3.y) * p3.z);
}

float vnoise(vec2 p) {
	vec2 i = floor(p);
	vec2 f = fract(p);
	vec2 u = f * f * (3.0 - 2.0 * f);
	return mix(mix(hash12(i), hash12(i + vec2(1, 0)), u.x), mix(hash12(i + vec2(0, 1)), hash12(i + vec2(1, 1)), u.x), u.y);
}

float fbm(vec2 p, int oct) {
	float a = 0.5, s = 0.0;
	mat2 r = mat2(vec2(0.8, 0.6), vec2(-0.6, 0.8));
	for (int i = 0; i < oct; i++) {
		s += a * vnoise(p);
		p = r * p * 2.03 + 11.7;
		a *= 0.5;
	}
	return s;
}

void sky() {
	vec3 d = normalize(EYEDIR);
	float h = d.y;
	vec3 sd = normalize(sun_dir);
	float mu = dot(d, sd);
	float sun_up = clamp(sd.y * 4.0 + 0.6, 0.0, 1.0);

	// sky: horizon to zenith, the horizon band thickening as it nears the ground
	float t = pow(clamp(h, 0.0, 1.0), 0.42);
	vec3 col = mix(horizon_col, zenith_col, t);
	// a pale band hugging the horizon (the long path through the air), and a deeper zenith
	col = mix(col, horizon_col * 1.08, exp(-max(h, 0.0) * 22.0) * 0.6);
	col *= mix(1.0, 0.94, smoothstep(0.35, 1.0, h));
	// haze lit by the sun: the warm half of the sky at sunrise and sunset
	// the warm glow stays near the sun (within ~20 deg) and in the horizon band; the sky
	// above ~25 deg and away from the sun stays blue (low sun is golden hour, never sunset)
	float az_glow = pow(max(mu * 0.5 + 0.5, 0.0), 12.0);
	float low = exp(-max(h, 0.0) * 8.0);
	col += glow_col * glow_amt * az_glow * low;
	col += glow_col * glow_amt * 0.6 * pow(max(mu, 0.0), 24.0) * sun_up;
	// below the horizon: the far ground and sea in haze
	col = mix(col, ground_col, smoothstep(0.0, -0.08, h));

	// the far shore, in front of the sky (also in the radiance, so the sea reflects it)
	if (shore_amt > 0.0 && h > -0.02 && h < 0.06) {
		float az = atan(d.x, -d.z);
		vec2 ring = vec2(cos(az), sin(az));
		float land = smoothstep(-0.25, 0.35, cos(az - shore_az)) * shore_amt;
		// fbm sits near 0.5; stretch it so the hills rise and fall rather than run level
		float n1 = clamp((fbm(ring * 3.0 + shore_seed, 5) - 0.32) * 2.6, 0.0, 1.0);
		float n2 = clamp((fbm(ring * 8.0 + shore_seed * 1.7, 5) - 0.3) * 2.4, 0.0, 1.0);
		float far_r = (0.004 + 0.034 * n1 * n1) * land;
		float near_r = (0.0025 + 0.016 * n2 * n2) * smoothstep(0.1, 0.6, cos(az - shore_az)) * shore_amt;
		float aa = 0.0012;
		// the far ridge is mostly haze; the near one keeps a little of its own colour
		vec3 far_c = mix(col, shore_col, 0.35);
		vec3 near_c = mix(col, shore_col, 0.6);
		col = mix(col, far_c, smoothstep(far_r + aa, far_r - aa, h) * step(0.0005, far_r));
		float in_near = smoothstep(near_r + aa, near_r - aa, h) * step(0.0005, near_r);
		col = mix(col, near_c, in_near);
	}

	// clouds on a plane above the city: fair-weather cumulus. Warped noise gives puffy heaps
	// rather than streaks; a coverage threshold from `cover`; sunlit tops (sampled a step
	// toward the sun), flat grey bases, bright thin edges, a silver lining near the sun.
	if (h > 0.0 && cover > 0.01) {
		int oct = AT_CUBEMAP_PASS ? 3 : 5;
		vec2 drift = wind * TIME;
		// clouds on a plane ~2 km up: features small enough that even straight overhead a
		// cloud is a cloud, not one magnified blur filling the view
		vec2 uv = d.xz / (h + 0.1) * 2.4 + drift;
		vec2 w = vec2(fbm(uv * 0.6 + 3.1, 3), fbm(uv * 0.6 - 1.7, 3)) - 0.5;
		float big = fbm(uv * 0.22 + 7.0, 2);
		float n = fbm(uv * 1.3 + w * 1.6, oct);
		float bias = mix(0.7, 0.3, cover);                  // fair (0.38): heaps over a third of the sky
		// fine billows on the edges and inside: overhead a cloud shows its lumps, not a smear
		float fine = AT_CUBEMAP_PASS ? 0.5 : fbm(uv * 5.5 + w * 2.0, 4);
		float dens = n * 0.65 + big * 0.55 - bias + (fine - 0.5) * 0.22;
		float c = smoothstep(0.0, 0.05, dens);              // crisp, billowing edges
		float thick = smoothstep(0.0, 0.35, dens);
		float n2 = fbm(uv * 1.3 + w * 1.6 + sd.xz * 0.25, oct) * 0.65 + big * 0.55 - bias;
		float lit = clamp(0.62 + (dens - n2) * 5.0 + (fine - 0.5) * 0.6, 0.0, 1.0);
		// golden-hour colour on clouds only toward the sun; elsewhere they stay near white,
		// so a low sun never turns the whole sky peach
		vec3 c_lit = mix(vec3(dot(cloud_lit, vec3(0.2126, 0.7152, 0.0722))) * vec3(0.97, 0.98, 1.0),
				cloud_lit, smoothstep(0.45, 0.95, mu));
		vec3 cc = mix(cloud_shade, c_lit, lit);
		cc = mix(cc, c_lit * 1.05, (1.0 - thick) * 0.6);   // thin edges catch the light
		cc += glow_col * glow_amt * 0.9 * pow(max(mu, 0.0), 6.0) * (1.0 - thick * 0.6);   // silver lining
		cc *= 1.0 - cloud_dark * 0.55;
		float fade = smoothstep(0.0, 0.12, h) * (1.0 - smoothstep(0.75, 1.0, h) * 0.3);
		col = mix(col, cc, c * fade * 0.97);
		// overcast: the whole sky flattens to grey
		col = mix(col, cloud_shade * (0.8 + 0.4 * t), smoothstep(0.6, 1.0, cover) * 0.7);
	}

	if (!AT_CUBEMAP_PASS) {
		float clear = 1.0 - smoothstep(0.3, 0.8, cover);
		// the sun: a warm, blinding disc (bright enough to bloom) in a warm glare that fills
		// the sky round it at any height, so it can never read as a pale moon
		float disc = smoothstep(0.99985, 0.99993, mu);
		vec3 warm = sun_col * vec3(1.0, 0.9, 0.72);
		float m = max(mu, 0.0);
		col += warm * (disc * 60.0 + pow(m, 1800.0) * 4.0 + pow(m, 64.0) * 0.9 + pow(m, 8.0) * 0.25) * sun_up * clear * smoothstep(-0.02, 0.02, h);
	}
	if (AT_CUBEMAP_PASS) {
		col = mix(vec3(dot(col, vec3(0.2126, 0.7152, 0.0722))), col, radiance_sat);
	}
	COLOR = col * intensity;
}

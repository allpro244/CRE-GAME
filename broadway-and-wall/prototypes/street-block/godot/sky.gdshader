// The city's sky (atmosphere.gd sets every uniform from the time of day, season and weather).
// A sky gradient that follows the sun (warm horizon at golden hour, blue hour, night),
// the sun's disc and haze, drifting clouds lit from the sun's side, stars and the moon.
// Cheap: no ray marching. The radiance (reflections, ambient) is drawn from the same
// function at low resolution; stars and the sun's sharp disc only in the visible sky.
shader_type sky;
render_mode use_debanding;

uniform vec3 zenith_col : source_color = vec3(0.16, 0.38, 0.8);
uniform vec3 horizon_col : source_color = vec3(0.7, 0.8, 0.92);
uniform vec3 glow_col : source_color = vec3(1.0, 0.7, 0.45);   // the haze round the sun
uniform vec3 ground_col : source_color = vec3(0.25, 0.27, 0.3);
uniform vec3 sun_col : source_color = vec3(1.0, 0.95, 0.85);
uniform vec3 sun_dir = vec3(0.0, 0.5, -0.8);                   // towards the sun (may be below the horizon)
uniform vec3 moon_dir = vec3(0.3, 0.6, 0.7);
uniform float glow_amt = 0.5;          // haze round the sun, stronger low in the sky
uniform float night = 0.0;             // 0 day .. 1 full night (stars, moon)
uniform float cover = 0.35;            // cloud cover 0 clear .. 1 overcast
uniform float cloud_dark = 0.0;        // rain clouds
uniform vec3 cloud_lit : source_color = vec3(1.0, 0.97, 0.92);
uniform vec3 cloud_shade : source_color = vec3(0.55, 0.6, 0.7);
uniform float intensity = 1.0;
uniform vec2 wind = vec2(0.004, 0.0015);
// the far shore: a mainland across the water, two ridges greyed by the air between
uniform float shore_seed = 3.0;
uniform float shore_az = 4.2;          // radians from north towards east: where the mainland lies
uniform float shore_amt = 1.0;         // 0 open sea all round
uniform vec3 shore_col : source_color = vec3(0.32, 0.36, 0.36);   // the near ridge's colour in this light
uniform float shore_lights = 0.0;      // the far towns' lights at night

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
	// haze lit by the sun: the warm half of the sky at sunrise and sunset
	float az_glow = pow(max(mu * 0.5 + 0.5, 0.0), 3.0);
	float low = exp(-max(h, 0.0) * 5.0);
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
		// lights of the towns along the near shore at night
		if (shore_lights > 0.0 && !AT_CUBEMAP_PASS) {
			vec2 cell = floor(vec2(az * 900.0, h * 1400.0));
			float r = hash12(cell + shore_seed);
			// towns, not a string of beads: lights gather where a town is, along the water
			float town = smoothstep(0.55, 0.7, fbm(ring * 40.0 + shore_seed * 2.3, 3));
			float lit = step(0.9, r) * town * in_near * smoothstep(near_r, 0.0, h);
			col += vec3(1.0, 0.75, 0.45) * lit * shore_lights * (0.5 + r);
		}
	}

	// clouds on a plane above the city
	if (h > 0.0 && cover > 0.01) {
		int oct = AT_CUBEMAP_PASS ? 3 : 5;
		vec2 uv = d.xz / (h + 0.06) * 0.9;
		vec2 drift = wind * TIME;
		float n = fbm(uv + drift, oct);
		float c = smoothstep(1.0 - cover - 0.1, 1.0 - cover + 0.35, n * 0.55 + fbm(uv * 0.35 + drift * 0.5, 2) * 0.55);
		// light: sample a step towards the sun; thinner there means lit edge
		float n2 = fbm(uv + drift + sd.xz * 0.12, oct);
		float lit = clamp(0.55 + (n - n2) * 3.0, 0.0, 1.0);
		vec3 cc = mix(cloud_shade, cloud_lit, lit);
		cc += glow_col * glow_amt * 0.9 * pow(max(mu, 0.0), 6.0) * (1.0 - c * 0.5);   // silver lining
		cc *= 1.0 - cloud_dark * 0.55;
		float fade = smoothstep(0.0, 0.18, h);
		col = mix(col, cc, c * fade * 0.95);
		// overcast: the whole sky flattens to grey
		col = mix(col, cloud_shade * (0.8 + 0.4 * t), smoothstep(0.6, 1.0, cover) * 0.7);
	}

	if (!AT_CUBEMAP_PASS) {
		float clear = 1.0 - smoothstep(0.3, 0.8, cover);
		// the sun's disc and its tight bloom
		float disc = smoothstep(0.99985, 0.99993, mu);
		col += sun_col * (disc * 24.0 + pow(max(mu, 0.0), 1800.0) * 1.5) * sun_up * clear * smoothstep(-0.02, 0.02, h);
		// stars, twinkling, gone near the haze of the horizon
		if (night > 0.01 && h > 0.0) {
			vec3 q = floor(d * 380.0);
			vec2 cellp = vec2(q.x + q.y * 157.0, q.z - q.y * 91.0);
			float s = hash12(cellp);
			float star = step(0.9965, s) * (0.4 + 0.6 * hash12(cellp * 1.3)) * (0.75 + 0.25 * sin(TIME * 3.0 + s * 90.0));
			col += vec3(0.9, 0.93, 1.0) * star * 1.6 * night * smoothstep(0.05, 0.35, h) * clear;
		}
		// the moon
		float mm = dot(d, normalize(moon_dir));
		col += vec3(0.85, 0.88, 0.95) * (smoothstep(0.99990, 0.99995, mm) * 6.0 + pow(max(mm, 0.0), 300.0) * 0.25) * night * clear;
	}
	COLOR = col * intensity;
}

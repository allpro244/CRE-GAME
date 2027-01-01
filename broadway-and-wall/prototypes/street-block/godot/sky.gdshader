// The city's sky (atmosphere.gd sets every uniform from the time of day, season and weather).
// A sky gradient that follows the sun (deep blue at noon, warm horizon at golden hour),
// the sun's disc and haze, drifting clouds lit from the sun's side, the far shore.
// Daylight only: the game has no night (owner, 2026-12-15).
// The high tier integrates a short cloud volume. Radiance uses the same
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
// the sky as reflections and ambient see it (the radiance cubemap) is less saturated than
// the sky you look at: a rough road or wall reflects the whole bright dome, which averages
// toward white, not the deep zenith blue (a saturated cubemap turned every street navy)
uniform float radiance_sat = 0.55;
// the far shore: a mainland across the water, two ridges greyed by the air between
uniform float shore_seed = 3.0;
uniform float shore_az = 4.2;          // radians from north towards east: where the mainland lies
uniform float shore_amt = 1.0;         // 0 open sea all round
uniform vec3 shore_col : source_color = vec3(0.32, 0.36, 0.36);   // the near ridge's colour in this light


#include "res://harbor_clouds.gdshaderinc"
#include "res://day_light.gdshaderinc"
global uniform vec4 photo_look;   // z: the measured sun and sky (photo_look.gd)
uniform vec3 shore_seen = vec3(0.3);   // what 11 km of air leave of the far shore's light

uniform bool volume_enabled = false;
uniform float aerosol_depth = 0.095;
uniform int cloud_steps = 6;

// Single scattering in a homogeneous air column. Limit the optical
// path at grazing angles to approximate the curvature of the atmosphere.
// Phase functions are relative to isotropic scattering.
vec3 air_light(float h, float mu, vec3 sun, vec3 beam) {
	float path = inversesqrt(h*h + 0.008);
	float sun_path = inversesqrt(sun.y*sun.y + 0.008);
	vec3 rayleigh = vec3(0.052,0.118,0.268);
	float g = 0.81;
	float mie_phase = (1.0-g*g)*pow(max(0.05,1.0+g*g-2.0*g*mu),-1.5);
	float ray_phase = 0.75*(1.0 + mu*mu);
	vec3 tau = rayleigh + vec3(aerosol_depth);
	vec3 incident = exp(-0.46 * sun_path * tau);
	vec3 scatter = (rayleigh*ray_phase + vec3(aerosol_depth*mie_phase))/tau;
	vec3 transmittance = exp(-tau*path);
	vec3 single = incident * scatter * (1.0-transmittance);
	// Broad indirect sky light fills the shadow of the low sun.
	return 0.85*single + horizon_col*(1.0-transmittance)*0.31 + 0.07*beam*max(mu,0.0);
}

// Sample a thin layer between two heights above the camera. Height-dependent
// shear and erosion keep the lower and upper surfaces from being identical.
float cloud_density(vec2 xz, float z, float bias) {
	float profile = 4.0 * z * (1.0 - z);
	vec2 p = xz * 1.15 + vec2(0.18, -0.12) * z;
	float shape = mix(fbm(p, 3), cloud_bank(xz), 0.38);
	float erosion = vnoise(p * 5.0 + vec2(z * 1.9, -z)) - 0.5;
	return smoothstep(-0.05, 0.1, shape + erosion * 0.11 - bias - 0.085 * (1.0 - profile)) * profile;
}

// Front-to-back transmittance and sunlight integrated through the layer.
// The cubemap retains the cheap approximation to bound reflection cost.
vec2 cloud_volume(vec2 uv, vec3 ray, vec3 sun, float bias) {
	vec2 travel = ray.xz * (0.32 / (ray.y + 0.135));
	float extinction = 2.16 / (float(cloud_steps) * (ray.y + 0.36));
	float transmission = 1.0;
	float light = 0.0;
	for (int i = 0; i < cloud_steps; i++) {
		float z = (float(i) + 0.5) / float(cloud_steps);
		vec2 p = uv + travel * (z - 0.5);
		float density = cloud_density(p, z, bias);
		if (density > 0.001) {
			float opacity = 1.0 - exp(-density * extinction);
			float blocker = cloud_density(p + sun.xz * 0.19, min(1.0, z + sun.y * 0.48), bias);
			if (cloud_steps > 6) {
				float outer = cloud_density(p + sun.xz*0.42,min(1.0,z+sun.y*0.94),bias);
				blocker += 0.55 * outer;
			}
			light += transmission * opacity * (0.16 + 0.84 * exp(-1.76 * blocker));
			transmission *= 1.0 - opacity;
		}
	}
	return vec2(1.0 - transmission, light / max(0.001, 1.0 - transmission));
}

// The sky one looks at, as cameras draw it. In 23 clear photos of New York, from streets and from the air, its red lies twice as far
// under the green as this air has it and its blue some three times as far over it, in every month and at every height; and against
// the sunlit road it is darker by a quarter and more. Not all of the way; and haze, cloud and the glow round a low sun stay as they are.
vec3 sky_drawn(vec3 v) {
	vec3 c = day_sky(v, day_sun.xyz, day_beam.rgb, day_sky_level.rgb, day_sky_top.rgb, day_beam.w, day_sun.w, day_dome.w);
	float blue = clamp(2.0 * c.b / max(c.r, 1e-4) - 2.3, 0.0, 1.0) * smoothstep(0.0, 0.25, day_dome.w);
	c.r += min(c.r - c.g, 0.0) * 0.9 * blue;
	c.b += max(c.b - c.g, 0.0) * 1.3 * blue;
	return max(c, vec3(0.0)) * (1.0 - 0.15 * blue);
}

// A clear day's cloud: ice high up, combed out by the wind, the blue showing through it nearly everywhere. Heaps made of the noise
// below, drawn out toward one point of the horizon, were what three reviewers named first beside photos of New York's streets; of
// those one in four has this veil and the rest next to nothing. much: 0 none to 1 as much as a clear day has. Gives back how much of
// the sky behind it it hides, as a part of the most it can.
float veil(vec3 ray, float much) {
	vec2 p = ray.xz / (ray.y + 0.12) + wind * TIME * 0.4;      // (ten times as high as the heaps: it seems to go slower)
	p = vec2(0.88 * p.x - 0.48 * p.y, 0.48 * p.x + 0.88 * p.y);
	bool far = AT_CUBEMAP_PASS;      // (what a reflection cannot show)
	vec2 w = vec2(fbm(p * 0.45 + 3.1, 3), fbm(p * 0.45 - 1.7, 3)) - 0.47;
	float lies = fbm(vec2(p.x * 0.34, p.y * 0.70) + w * 0.8 + 4.0, far ? 3 : 5);
	lies += 0.30 * (fbm(vec2(p.x + w.x * 1.5, p.y * 5.0 + w.y * 3.0), far ? 2 : 5) - 0.47);      // its fibres
	if (!far) lies += 0.22 * (fbm(vec2(p.x * 3.2 + w.y * 1.5, p.y * 4.4 + w.x * 1.5) + 9.0, 4) - 0.47);      // and curds
	return smoothstep(0.50 - 0.22 * much, 0.95, lies) * smoothstep(0.0, 0.10, ray.y);
}

void sky() {
	vec3 d = normalize(EYEDIR);
	float h = d.y;
	vec3 sd = normalize(sun_dir);
	float mu = clamp(dot(d, sd),-1.0,1.0);
	float sun_up = clamp(sd.y * 4.0 + 0.6, 0.0, 1.0);

	// sky: horizon to zenith, the horizon band thickening as it nears the ground
	float t = 1.0 - exp(-max(h, 0.0) * 6.4);
	float clear_air = 1.0-smoothstep(0.42,0.91,cover);
	vec3 col;
	bool measured = photo_look.z > 0.5;
	if (measured) {
		// The measured sky. At the horizon it is the haze that stands before the far streets (city_air.gd): they fade into it.
		col = AT_CUBEMAP_PASS ? sky_from(d) : sky_drawn(d);
		if (h < 0.07) col = mix(air_from(normalize(vec3(d.x, 0.0, d.z))), col, smoothstep(0.0, 0.07, h));
	} else {
		col = mix(horizon_col, zenith_col, t * 0.89);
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
		// Keep the palette at the waterline and in dense overcast. The
		// cubemap uses the same phase response as the background.
		// The authored solar aureole already carries the tight forward peak.
		// Limit the additional path radiance near the disc and at low sun.
		float phase_mix = mix(0.25,0.46,smoothstep(0.12,0.53,sd.y))*clear_air*smoothstep(-0.015,0.09,h);
		phase_mix *= 1.0-0.68*smoothstep(0.84,1.0,mu);
		col = mix(col, air_light(max(0.0,h),mu,sd,sun_col),phase_mix);
	}
	col = mix(col,ground_col,smoothstep(0.035,0.16,-h));
	// The shore is 11 km away, beyond the camera's 9 km far plane.
	// Project its base downward with altitude so the exposed continuation
	// of the ocean never grows into a horizontal stripe at map zoom.
	float elevation = max(POSITION.y+0.7,0.0);
	float coast_h = h + elevation*inversesqrt(121000000.0+elevation*elevation);
	if (shore_amt>0.0 && coast_h>-0.005 && coast_h<0.065) {
		float az = atan(d.x,-d.z);
		vec2 ring = vec2(cos(az),sin(az));
		vec2 coast = ring*2.7 + shore_seed;
		float land = smoothstep(0.26,0.58,fbm(coast,3))*shore_amt;
		float inland = smoothstep(-0.65,0.55,cos(az-shore_az))*shore_amt;
		float n1 = clamp((fbm(ring*3.0+shore_seed,5)-0.32)*2.6,0.0,1.0);
		float n2 = clamp((fbm(ring*8.0+shore_seed,5)-0.30)*2.4,0.0,1.0);
		// Break the long smooth ridgelines at a smaller angular scale.
		float detail = fbm(ring*48.0+shore_seed,3)-0.5;
		float far_r = (0.011+0.036*n1*n1+0.009*detail)*land;
		float near_r = (0.006+0.020*n2*n2+0.007*detail)*inland;
		float aa = AT_CUBEMAP_PASS ? 0.004 : 0.00085;
		if (measured) {
			// New York lies among low hills: nothing on its horizon stands a degree high, and the towns there end in a ragged line
			float roofs = AT_CUBEMAP_PASS ? 0.5 : vnoise(ring * 420.0) * vnoise(ring * 1130.0 + 9.0);
			far_r = (0.0022 + 0.0042 * n1 * n1 + 0.0008 * detail) * land;
			near_r = (0.0012 + 0.0016 * n2 + 0.0030 * roofs) * inland;
			aa = AT_CUBEMAP_PASS ? 0.004 : 0.00035;
		}
		float haze = smoothstep(0.40,0.95,cover);
		float far_mask = (1.0-smoothstep(far_r-aa,far_r+aa,coast_h))*smoothstep(0.0,0.004,far_r);
		float near_mask = (1.0-smoothstep(near_r-aa,near_r+aa,coast_h))*smoothstep(0.0,0.003,near_r);
		if (measured) {
			col = mix(col, shore_col, far_mask * shore_seen * shore_seen);
			col = mix(col, shore_col * (0.8 + detail * 0.5), near_mask * shore_seen);
		} else {
			col = mix(col,shore_col,far_mask*mix(0.41,0.20,haze));
			col = mix(col,shore_col*(0.88+detail*0.24),near_mask*mix(0.69,0.34,haze));
		}
	}
	// Below the visible waterline the sky continues the sea past the
	// camera clip. Preserve the ground color deeper in the radiance map.
	if (coast_h < 0.001) {
		vec3 sea = measured ? sea_from(normalize(vec3(d.x, min(d.y, -0.002), d.z))) : sea_at_distance(d,sd);
		col = mix(col,sea,(1.0-smoothstep(-0.0015,0.0010,coast_h))*(1.0-smoothstep(0.05,0.16,-coast_h)));
	}

	// Broad banks with finer wisps on the edges. Compress the projection near
	// the horizon so a low gameplay camera still sees the shape of each bank.
	float occlusion = 0.0;
	float heaped = measured ? smoothstep(0.30, 0.42, cover) : 1.0;
	if (h > 0.0 && cover > 0.01 && heaped < 1.0) {
		// (ice passes light on forward: brightest round the sun)
		float ice = veil(d, smoothstep(0.0, 0.30, cover)) * (1.0 - heaped);
		occlusion = ice * (0.42 + 0.16 * pow(max(mu, 0.0), 4.0));
		col = mix(col, cloud_lit, occlusion);
	}
	if (h > 0.0 && cover > 0.01 && heaped > 0.0) {
		int oct = AT_CUBEMAP_PASS ? 3 : 5;
		// Fair weather has cumulus: many small heaps with blue between them, crisp on the sunny side. Banks a third as many and
		// three times as wide belong to a closing sky.
		float heaps = 1.0-smoothstep(0.36,0.60,cover);
		vec2 uv = cloud_plane(d, TIME)*mix(1.0,1.9,heaps);
		vec2 w = vec2(fbm(uv * 0.6 + 3.1, 3), fbm(uv * 0.6 - 1.7, 3)) - 0.5;
		float bank = cloud_bank(uv);
		vec2 billow = uv * 1.15 + w * 1.2;
		float n = fbm(billow, oct);
		float fine = AT_CUBEMAP_PASS ? 0.5 : fbm(uv * 6.0 + w * 2.0, 3);
		float dens = mix(n, bank, 0.38) + (fine - 0.5) * 0.13 - mix(0.535, 0.27, cover) - 0.060*heaps;
		// (a clear day's few heaps: the noise alone covers a third of the sky however little cloud there is)
		float few = measured ? 0.15 * (1.0 - smoothstep(0.0, 0.34, cover)) : 0.0;
		dens -= few;
		// Open patches between cloud banks. Widen the optical transition
		// at shallow angles so distant clouds resolve into a receding layer.
		dens -= 0.016 * clear_air;
		// A fair-weather sky has a few distinct, sunlit banks. Keep
		// distant wisps translucent and avoid dark, hard gaps overhead.
		float fair = 1.0-smoothstep(0.34,0.69,cover);
		float c = smoothstep(-0.046+0.03*heaps, 0.098+0.052*fair-0.085*heaps, dens-0.036*fair);
		float thick = smoothstep(0.015, 0.17, dens);
		// Look toward the light for self-shadowing. Leave a cool underside
		// under dense patches even when the sun is high.
		float toward_sun = fbm(billow + sd.xz * 0.28, oct);
		float lit = clamp(0.73 - thick * 0.55 + (n - toward_sun) * 2.2, 0.0, 1.0);
		if (volume_enabled && !AT_CUBEMAP_PASS && h > 0.014) {
			vec2 volume = cloud_volume(uv + w * 0.9, d, sd, mix(0.49, 0.21, cover)+0.075*heaps+few);
			c = mix(c, volume.x, 0.72);
			lit = mix(lit, volume.y, smoothstep(0.04, 0.55, volume.x) * 0.67);
			thick = mix(thick, volume.x, 0.65);
		}
		// golden-hour colour on clouds only toward the sun; elsewhere they stay near white,
		// so a low sun never turns the whole sky peach
		vec3 c_lit = mix(vec3(dot(cloud_lit, vec3(0.2126, 0.7152, 0.0722))) * vec3(0.97, 0.98, 1.0),
				cloud_lit, smoothstep(0.45, 0.95, mu));
		float rim = smoothstep(0.0,0.11,dens)*(1.0-smoothstep(0.09,0.20,dens));
		vec3 underside = cloud_shade * mix(0.86,0.58,thick);
		underside = mix(underside,mix(cloud_shade,c_lit,0.24),0.68*fair);
		vec3 cc = mix(underside,c_lit*1.16,lit);
		cc += c_lit*rim*(0.12 + 0.32*pow(max(mu,0.0),5.0))*clear_air;
		cc = mix(cc, c_lit, (1.0 - thick) * 0.36);   // thin edges catch the light
		if (!measured) cc += glow_col * glow_amt * 0.9 * pow(max(mu, 0.0), 6.0) * (1.0 - thick * 0.6);   // silver lining
		cc *= 1.0 - cloud_dark * 0.55;
		// Blend the lower cloud deck into the illuminated air above the shore.
		float fade = smoothstep(0.008, 0.135, h) * heaped;
		cc = mix(col,cc,0.68+0.32*smoothstep(0.035,0.24,h));
		occlusion = max(occlusion, fade * c * (0.42 + 0.56 * thick));
		col = mix(col, cc, c * fade * 0.97);
		// overcast: the whole sky flattens to grey
		col = mix(col, cloud_shade * (0.8 + 0.4 * t), smoothstep(0.6, 1.0, cover) * 0.34 * fade);
	}

	if (!AT_CUBEMAP_PASS) {
		float clear = (1.0 - occlusion) * (1.0 - smoothstep(0.3, 0.8, cover));
		// the sun: a warm, blinding disc (bright enough to bloom) in a warm glare that fills
		// the sky round it at any height, so it can never read as a pale moon
		float disc = smoothstep(0.99985, 0.99993, mu);
		vec3 warm = sun_col * vec3(1.0, 0.9, 0.72);
		float m = max(mu, 0.0);
		// (the measured sky has its own brightness round the sun)
		float glare = measured ? pow(m, 1800.0) * 4.0 : pow(m, 1800.0) * 4.0 + pow(m, 64.0) * 0.9 + pow(m, 8.0) * 0.12;
		col += warm * (disc * 60.0 + glare) * sun_up * clear * smoothstep(-0.02, 0.02, h);
	}
	if (AT_CUBEMAP_PASS && !measured) {
		col = mix(vec3(dot(col, vec3(0.2126, 0.7152, 0.0722))), col, radiance_sat);
	}
	COLOR = col * intensity;
}

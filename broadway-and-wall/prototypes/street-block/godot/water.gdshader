// Harbour water (world.gd's sea and shallows; atmosphere.gd sets wind and colour).
// One flat quad: the waves are normals only, two scrolling noise layers in world
// space, so the sky, the sun's glitter and (tier 2) the city in SSR ride on them.
shader_type spatial;
render_mode cull_back;

uniform vec3 deep_col : source_color = vec3(0.105, 0.205, 0.245);
uniform vec3 shallow_col : source_color = vec3(0.175, 0.285, 0.295);
uniform vec3 sky_tint : source_color = vec3(0.32, 0.46, 0.66);
uniform vec3 horizon : source_color = vec3(0.66, 0.78, 0.92);
uniform float shallow = 0.0;      // 1 = the lighter shallows band
uniform float rough = 0.04;
uniform float chop = 0.55;        // wave strength (wind)
uniform float wave_m = 9.0;       // metres per large wave
// the shore (atmosphere.gd _shore_field): R near (~8 m), G far (~30 m), B soft shore, A tight (~4 m)
uniform sampler2D shore_near : hint_default_black, filter_linear, repeat_disable;
uniform sampler2D shore_far : hint_default_black, filter_linear, repeat_disable;
uniform sampler2D shore_soft : hint_default_black, filter_linear, repeat_disable;
uniform sampler2D shore_tight : hint_default_black, filter_linear, repeat_disable;
uniform vec4 shore_rect = vec4(-1000.0, -1000.0, 2000.0, 2000.0);   // payload metres x0, y0 (north), w, h
uniform vec3 foam_col : source_color = vec3(0.92, 0.94, 0.95);
uniform float ice = 0.0;          // winter: 0 open water .. 1 ponds frozen hard, shelf ice on soft shores (atmosphere.gd)
uniform float ice_snow = 0.0;     // snow lying on the ice

varying vec3 wpos;

#include "res://harbor_clouds.gdshaderinc"
uniform bool local_reflections = false;
uniform float cloud_cover = 0.15;
uniform vec3 sun_direction;
uniform vec3 sun_tint : source_color = vec3(1.0,0.94,0.83);
uniform bool cross_swell = false;

float waves(vec2 p) {
	// ripples only (in units of wave_m): the swell is analytic, below
	float t = TIME;
	return vnoise(p * 2.3 - vec2(t * 0.11, -t * 0.21)) * 0.5
		+ vnoise(p * 5.1 + vec2(-t * 0.3, t * 0.25)) * 0.3
		+ vnoise(p * 11.7 + vec2(t * 0.45, -t * 0.38)) * 0.2;
}

// Long, soft swell: four sine trains (x, z in metres) with deep-water speeds
// (c = sqrt(g L / 2 pi)), in different directions so they never line up into a grid.
// Returns the surface slope (d height / dx, d height / dz).
vec2 swell(vec2 x, vec2 footprint) {
	vec2 g = vec2(0.0);
	vec4 L = vec4(38.0, 23.0, 14.0, 9.0);           // wavelengths, m
	vec4 A = vec4(0.22, 0.12, 0.06, 0.03);          // amplitudes, m
	vec2 D[4] = vec2[](normalize(vec2(1.0, 0.35)), normalize(vec2(0.8, -0.6)), normalize(vec2(0.2, 1.0)), normalize(vec2(-0.7, 0.7)));
	for (int i = 0; i < 4; i++) {
		float k = 6.2832 / L[i];
		float w = sqrt(9.81 * k);
		// Integrate unresolved waves into the specular lobe instead of
		// sampling them as alternating bright and dark bands.
		float pixels = dot(abs(D[i]),footprint)/L[i];
		float resolved = 1.0-smoothstep(0.18,0.56,pixels);
		g += resolved * A[i] * k * cos(k * dot(D[i], x) - w * TIME + float(i) * 1.7) * D[i];
	}
	if (cross_swell) {
		// Longer oblique trains survive at aerial viewing distances.
		vec2 d = vec2(0.6,-0.8);
		float span = dot(abs(d),footprint);
		g += d*0.018*cos(dot(d,x)*0.0967-TIME*0.974)*(1.0-smoothstep(12.0,34.0,span));
		g += d.yx*0.012*cos(dot(d.yx,x)*0.1532-TIME*1.226)*(1.0-smoothstep(8.0,20.0,dot(abs(d.yx),footprint)));
	}
	return g;
}

void vertex() {
	wpos = (MODEL_MATRIX * vec4(VERTEX, 1.0)).xyz;
}

void fragment() {
	vec2 p = wpos.xz / wave_m;
	float e = 0.02;
	float dist = length(wpos - CAMERA_POSITION_WORLD);
	// ripples on top of the swell, soft and fading with distance (far water reads calm, no mottling)
	vec2 footprint = fwidth(wpos.xz);
	float rk = (1.0-smoothstep(0.12,1.4,length(footprint))) * chop * 0.35 * mix(0.5, 1.0, smoothstep(30.0, 200.0, dist)) * (1.0 - smoothstep(60.0, 600.0, dist));   // gentle up close
	// the swell fades out with distance (a pixel there spans whole wavelengths: it would
	// alias into stripes); far water gets rougher instead, so it keeps a soft sheen
	float far_w = smoothstep(180.0, 1100.0, dist);
	// Beyond the small waves, groups of wind ripples break up the reflection.
	// Filter their slopes as the pixel footprint grows toward the horizon.
	vec2 q = wpos.xz * vec2(0.032, 0.11) + TIME * vec2(0.042, -0.1);
	float gust = vnoise(wpos.xz*0.005 - TIME*vec2(0.023,-0.009));
	gust = mix(gust,0.5,smoothstep(45.0,145.0,length(footprint)));
	float wave = vnoise(q + gust * 2.0) - 0.5;
	float detail = 1.0 - smoothstep(0.45, 2.8, length(fwidth(q)));
	float wind_strength = 0.72+0.56*gust;
	vec2 slope = swell(wpos.xz,footprint)*chop*wind_strength*1.42;
	if (rk > 0.0) {
		float h0 = waves(p);
		float hx = waves(p + vec2(e, 0.0));
		float hz = waves(p + vec2(0.0, e));
		slope += vec2(hx - h0, hz - h0) * (rk * 4.0 / (wave_m * e));
	}
	slope += chop * far_w * vec2(wave, vnoise(q.yx * 0.56) - 0.5) * (0.19 * detail);
	vec3 n_world = normalize(vec3(-slope.x, 1.0, -slope.y));
	NORMAL = normalize((VIEW_MATRIX * vec4(n_world, 0.0)).xyz);
	// payload metres (x east, y north) from world (x east, z south)
	vec2 sp = (vec2(wpos.x, -wpos.z) - shore_rect.xy) / shore_rect.zw;
	vec4 sh = vec4(texture(shore_near, sp).r, texture(shore_far, sp).r, texture(shore_soft, sp).r, texture(shore_tight, sp).r);
	// lighter, greener water over the shelf near the shore
	float shelf_depth = smoothstep(0.015,0.38,sh.g*(0.8+0.4*gust));
	vec3 base = mix(deep_col,shallow_col,max(shallow,shelf_depth*0.92));
	base *= mix(vec3(0.82,0.94,0.98),vec3(0.96,1.10,1.02),gust);
	float lap = 0.5 + 0.5 * sin(TIME * 0.8 - sh.r * 14.0);
	float broken = vnoise(wpos.xz * 0.35 + vec2(TIME * 0.15, 0.0)) * 0.6 + vnoise(wpos.xz * 1.3 - TIME * 0.2) * 0.4;
	// surf only on soft shores (beach, rock, marsh): a broken band lapping in and out
	float soft = smoothstep(0.005, 0.06, sh.b);   // beach strips are thin: any trace of one nearby counts
	float band = max(sh.r, sh.g * 0.6);                  // a beach's surf zone is wider than a wall's
	// broken lines of white water rolling in: the noise decides where, the band how far out
	float rollers = 0.5 + 0.5 * sin(TIME * 0.9 - band * 30.0 + broken * 3.0);
	float surf = smoothstep(0.1, 0.4, band) * smoothstep(0.55, 0.85, broken * 0.7 + rollers * 0.45) * soft;
	surf = max(surf, smoothstep(0.42, 0.55, sh.r) * soft * 0.8);   // the wash right at the sand
	// at a sea wall or quay: a thin lapping line right at the stone, and the water darker
	// in its lee; no surf
	float hard = 1.0 - soft;
	float line = smoothstep(0.32, 0.48, sh.a) * (0.55 + 0.45 * lap) * hard;
	base *= 1.0 - 0.25 * smoothstep(0.1, 0.45, sh.a) * hard;
	// Broken wash over short fetches at a quay. Keep wall shadows visible.
	float foam = max(surf,line*(0.15+0.42*smoothstep(0.28,0.74,broken)));
	foam *= 1.0-smoothstep(2.0,10.0,length(footprint));
	foam *= 1.0 - smoothstep(600.0, 2000.0, dist);
	ALBEDO = mix(base, foam_col, foam * 0.85);
	float unresolved = smoothstep(0.45,12.0,length(footprint));
	ROUGHNESS = mix(rough + 0.055*far_w + 0.105*unresolved + 0.042*gust,0.6,foam);
	// ice. Ponds and the stream (shallow) freeze from the edges in, in irregular sheets;
	// the harbour only grows shelf ice over the flats along soft shores (beach, marsh) in
	// the hardest weeks, never against a sea wall where the tide keeps it broken
	float frozen = 0.0;
	if (ice > 0.001) {
		float blot = vnoise(wpos.xz * 0.08) * 0.6 + vnoise(wpos.xz * 0.5) * 0.3 + vnoise(wpos.xz * 2.1) * 0.1;
		float pond = step(0.5, shallow) * smoothstep(1.05 - ice, 1.15 - ice, blot + 0.25);
		float shelf = (1.0 - step(0.5, shallow)) * soft * smoothstep(0.6, 1.0, ice)
				* smoothstep(0.6, 0.9, band * 1.6 + blot * 0.5 - (1.0 - ice) * 0.6);
		frozen = max(pond, shelf);
		// grey-green clear ice with white cracks and frost, and snow on it where snow lies
		float crack = smoothstep(0.02, 0.0, abs(vnoise(wpos.xz * 0.9) - 0.5)) * 0.6;
		vec3 ice_c = mix(vec3(0.2, 0.25, 0.26), vec3(0.42, 0.47, 0.48), blot) + crack * 0.3;   // dark clear ice, paler where frosted
		float sn = ice_snow * smoothstep(0.35, 0.6, blot + ice_snow * 0.3);
		ice_c = mix(ice_c, vec3(0.86, 0.88, 0.92), sn);
		ALBEDO = mix(ALBEDO, ice_c, frozen);
		ROUGHNESS = mix(ROUGHNESS, mix(0.3, 0.8, sn), frozen);
		NORMAL = normalize(mix(NORMAL, (VIEW_MATRIX * vec4(0.0, 1.0, 0.0, 0.0)).xyz, frozen));
	}
	METALLIC = 0.0;
	// Water F0 is about 0.02 (Godot uses 0.16 * specular squared).
	SPECULAR = mix(0.36, 0.25, foam);
	// Keep local reflections, but blend out the finite city probe before its box
	// boundary. At grazing angles the pale horizon otherwise fills the entire sea.
	float grazing = 1.0 - clamp(dot(NORMAL, VIEW), 0.0, 1.0);
	float sheen = smoothstep(0.55, 1.0, grazing);
	// Rough reflection samples the large cloud shapes, with fine detail dispersed by waves.
	vec3 ray = normalize(wpos - CAMERA_POSITION_WORLD);
	vec3 r = reflect(ray, n_world);
	r.y = abs(r.y) + 0.035 + 0.09*gust;
	float bank = cloud_bank(cloud_plane(r, TIME));
	float sky_light = smoothstep(0.48, 0.68, bank + cloud_cover * 0.11);
	vec3 reflected = mix(sky_tint*0.67,horizon*0.78,sky_light);
	reflected *= 0.84 + gust*0.32 + wave*detail*0.39;
	vec3 distant = sea_at_distance(ray,sun_direction);
	reflected = mix(reflected,distant,smoothstep(0.72,1.0,grazing)*0.60);
	// Leave the quayside probe visible under the screen-space reflection.
	float local = local_reflections ? 1.0 - smoothstep(40.0, 380.0, dist) : 0.0;
	float sky_weight = max(0.86 * sheen, smoothstep(700.0, 3200.0, dist));
	RADIANCE = vec4(reflected, sky_weight * (1.0 - 0.78 * local) * (1.0 - frozen));
	// Narrow path of light on the sunward facets, extinguished under cloud.
	float glint = pow(clamp(dot(reflect(ray, n_world), sun_direction), 0.0, 1.0), 420.0);
	EMISSION = sun_tint * 0.46 * glint * (1.0 - smoothstep(0.3, 0.8, cloud_cover)) * detail * (1.0 - foam) * (1.0 - frozen);
	// Hide the map camera's 9 km clip while keeping a defined waterline.
	FOG = vec4(distant,smoothstep(1850.0,8050.0,dist));
}

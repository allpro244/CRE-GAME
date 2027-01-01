// Harbour water (world.gd's sea and shallows; atmosphere.gd sets wind and colour).
// One flat quad: analytic swell and wind ripples perturb the normal in world
// space, so the sky, the sun's glitter and (tier 2) the city in SSR ride on them.
shader_type spatial;
render_mode cull_back;
global uniform float pixel_share;   // how much of a drawn pixel the picture resolves (city.gd _pixel_share)
global uniform vec4 photo_look;

uniform vec3 deep_col : source_color = vec3(0.105, 0.205, 0.245);
uniform vec3 shallow_col : source_color = vec3(0.175, 0.285, 0.295);
uniform vec3 sky_tint : source_color = vec3(0.32, 0.46, 0.66);
uniform vec3 horizon : source_color = vec3(0.66, 0.78, 0.92);
uniform bool park_pond = false;
uniform float shallow = 0.0;      // 1 = the lighter shallows band
uniform float rough = 0.04;
uniform float chop = 0.55;        // wave strength (wind)
uniform float wave_m = 9.0;       // reference scale for the ripple spectrum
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
#include "res://day_light.gdshaderinc"
uniform bool local_reflections = false;
uniform float cloud_cover = 0.15;
uniform vec3 sun_direction;
uniform vec3 sun_tint : source_color = vec3(1.0,0.94,0.83);
uniform bool cross_swell = false;
uniform float sun_power = 1.6;    // the sun's light_energy (atmosphere.gd), none under a grey sky

// Analytic gradient of a smooth noise cell. Each band costs four hashes
// instead of evaluating the full height field three times per normal.
vec2 ripple_slope(vec2 p, float span) {
	float keep = 1.0-smoothstep(0.24,1.35,span);
	if (keep<=0.0) return vec2(0.0);
	vec2 i = floor(p);
	vec2 f = fract(p);
	vec2 u = f*f*(3.0-2.0*f);
	float a = hash12(i);
	float b = hash12(i+vec2(1.0,0.0));
	float c = hash12(i+vec2(0.0,1.0));
	float d = hash12(i+vec2(1.0));
	vec2 delta = vec2(mix(b-a,d-c,u.y),mix(c-a,d-b,u.x));
	return keep*delta*6.0*f*(1.0-f);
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
	if (photo_look.x > 0.5) VERTEX = sea_out(VERTEX);
	wpos = (MODEL_MATRIX * vec4(VERTEX, 1.0)).xyz;
}

void fragment() {
	vec2 p = wpos.xz / wave_m;
	vec2 dx = pixel_share*dFdx(p);
	vec2 dy = pixel_share*dFdy(p);
	float dist = length(wpos - CAMERA_POSITION_WORLD);
	// Use the longest projected edge of a pixel. The near capillary
	// waves fade first, while broader wind ripples still break up swell.
	vec2 footprint = pixel_share*fwidth(wpos.xz);
	float span = max(length(dx),length(dy));
	float far_w = smoothstep(180.0, 1100.0, dist);
	// Beyond the small waves, groups of wind ripples break up the reflection.
	// Filter their slopes as the pixel footprint grows toward the horizon.
	vec2 q = wpos.xz * vec2(0.032, 0.11) + TIME * vec2(0.042, -0.1);
	float gust = vnoise(wpos.xz*0.005 - TIME*vec2(0.023,-0.009));
	gust = mix(gust,0.5,smoothstep(45.0,145.0,length(footprint)));
	float wave = vnoise(q + gust * 2.0) - 0.5;
	float detail = 1.0 - smoothstep(0.45, 2.8, length(pixel_share*fwidth(q)));
	float wind_strength = 0.72+0.56*gust;
	vec2 slope = swell(wpos.xz,footprint)*chop*wind_strength*mix(1.23,0.84,far_w);
	vec2 ripple = ripple_slope(p*11.7+vec2(0.45,-0.38)*TIME,span*11.7)*0.18;
	ripple += ripple_slope(p*5.1+vec2(-0.30,0.25)*TIME,span*5.1)*0.15;
	ripple += ripple_slope(p*2.3-vec2(0.11,-0.21)*TIME,span*2.3)*0.12;
	// Rotate the longer band so its crests do not follow the grid.
	mat2 turn = mat2(vec2(0.8,-0.6),vec2(0.6,0.8));
	vec2 drift = vec2(0.135,-0.063)*TIME;
	ripple += transpose(turn)*ripple_slope(turn*p*1.13-drift,span*1.13)*0.082;
	ripple += ripple_slope(p*0.54-drift*0.65,span*0.54)*0.047;
	slope += ripple*wind_strength*chop*mix(0.55,0.88,smoothstep(32.0,190.0,dist));
	slope += chop*far_w*vec2(wave,vnoise(q.yx*0.56)-0.5)*(0.115*detail);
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
	// Suspended sediment over a soft shelf. Fade again at the wet
	// edge and leave deep water and quay shadows alone.
	float silt = soft * shelf_depth * (1.0 - smoothstep(0.08, 0.44, sh.r));
	base = mix(base, shallow_col * vec3(1.26, 1.04, 0.76), silt * (0.22 + 0.38 * broken));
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
	foam *= 1.0 - step(0.5, shallow);      // (a pond or a stream lies inside the shore field's land: all of it read as the wash at a wall)
	ALBEDO = mix(base, foam_col, foam * 0.85);
	float unresolved = smoothstep(0.45,12.0,length(footprint));
	ROUGHNESS = mix(rough + 0.048*far_w + 0.062*unresolved + 0.046*gust,0.6,foam);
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
		// Shallow ponds retain a little blue-grey ice through windblown snow.
		if (park_pond) sn *= 0.68;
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
	// The reflected sky pales toward the horizon as the sky does; clouds are a hint in it, not patches of another sea.
	vec3 dome = mix(sky_tint*0.78,horizon*0.92,exp(-5.0*r.y));
	vec3 reflected = mix(dome,horizon*0.86,sky_light*0.32);
	reflected *= 0.80 + gust*0.40 + wave*detail*0.23;
	vec3 distant = sea_at_distance(ray,sun_direction);
	reflected = mix(reflected,distant,smoothstep(0.72,1.0,grazing)*0.60);
	// Leave the quayside probe visible under the screen-space reflection.
	float local = local_reflections ? 1.0 - smoothstep(40.0, 380.0, dist) : 0.0;
	float sky_weight = max(0.86 * sheen, smoothstep(700.0, 3200.0, dist));
	RADIANCE = vec4(reflected, sky_weight * (1.0 - 0.78 * local) * (1.0 - frozen));
	// The sun on the water: every facet turned the right way flashes, and from the air they run together into a sheet of light
	// under the sun, wide in a breeze. The share of facets at each slope is Cox and Munk's (1954), measured from photographs
	// of the sea: a mean square slope of 0.003 + 0.00512 x the wind in m/s.
	// The lower looks (no cross_swell) keep a narrow glint of the sunward facets.
	if (cross_swell) {
		vec3 facet = normalize(sun_direction - ray);
		float tilt = dot(facet.xz,facet.xz)/max(0.01,facet.y*facet.y);
		float spread = 0.003 + 0.00512*(1.6 + 5.0*chop*wind_strength);
		float facets = exp(-tilt/spread)/(PI*spread*pow(max(facet.y,0.1),4.0));
		float mirror = 0.02 + 0.98*pow(1.0-clamp(dot(facet,sun_direction),0.0,1.0),5.0);
		float sheet = mirror*facets/(4.0*max(0.12,-ray.y))*PI*0.32;
		// Near by it is single flashes with dark water between; farther off than a flash is wide, their mean.
		float single = 1.0-smoothstep(0.10,0.55,length(footprint));
		float flash = single>0.0 ? vnoise(wpos.xz*2.9+TIME*vec2(0.8,-0.5))*vnoise(wpos.zx*4.3-TIME*vec2(0.6,0.7)) : 0.0;
		float streak = 0.55+0.9*smoothstep(0.30,0.70,gust+wave*detail*0.8);
		sheet *= mix(streak,smoothstep(0.34,0.62,flash)*5.0,single);
		EMISSION = sun_tint*sun_power*min(sheet,1.6)*(1.0-0.6*step(0.5,shallow))*(1.0-smoothstep(0.45,0.8,cloud_cover));
	} else {
		float glint = pow(clamp(dot(reflect(ray, n_world), sun_direction), 0.0, 1.0), 420.0);
		EMISSION = sun_tint * 0.46 * glint * (1.0 - smoothstep(0.3, 0.8, cloud_cover)) * detail;
	}
	EMISSION *= (1.0 - foam) * (1.0 - frozen);
	// Hide the map camera's 9 km clip while keeping a defined waterline.
	// Feather the transition through wind patches before the far clip.
	float path = dist*(1.0+0.24*(gust-0.5));
	FOG = haze_to(ray,dist,vec4(distant,smoothstep(1150.0,7700.0,path)));
}

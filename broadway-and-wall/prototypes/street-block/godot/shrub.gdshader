// Clipped shrubs (street kit planter, plaza planter): a mass of small leaves, read from the
// world position at two scales: leaf-sized mottling and dark gaps between them, a bumpy
// normal, the colour from the part's own green (two greens per shrub), with the season.
shader_type spatial;
#include "res://city_light.gdshaderinc"
#include "res://day_light.gdshaderinc"
#include "res://snow.gdshaderinc"

uniform vec4 green : source_color = vec4(0.17, 0.3, 0.12, 1.0);
uniform sampler2D noise : filter_linear_mipmap, repeat_enable;
global uniform float city_season;
global uniform float pixel_share;   // how much of a drawn pixel the picture resolves (city.gd _pixel_share)
global uniform vec4 photo_look;     // x: the shrubs as photographs have them
uniform bool fir = false;
varying float exposure;
varying vec3 wp;
varying vec3 wn;

void vertex() {
	exposure = 1.0;
	if (fir) {
		// Boughs are separate closed sprays. Stagger the tips without
		// moving their shared attachments at the trunk. Every tier keeps
		// the original material split, including its shaded underside.
		vec2 p = VERTEX.xz;
		float spread = length(p);
		float seed = fract(dot(MODEL_MATRIX[3].xz,vec2(0.2757,0.3171)));
		float limb = sin(dot(VERTEX,vec3(7.14,5.37,3.16))+seed*26.0);
		float reach = smoothstep(0.0,1.4,spread);
		VERTEX.xz *= 0.96 + 0.11*limb + 0.28*(seed-0.5);
		VERTEX.y += reach*(0.13*limb-0.036*spread);
		// Upper shoots and outer branch tips catch the light.
		exposure = 0.65 + 0.27*smoothstep(1.0,8.5,VERTEX.y) + 0.28*reach;
		NORMAL = normalize(mix(NORMAL,normalize(vec3(p.x,1.0,p.y)),photo_look.x > 0.5 ? 0.75 : 0.36));
	}
	wp = (MODEL_MATRIX * vec4(VERTEX, 1.0)).xyz;
	wn = normalize((MODEL_MATRIX * vec4(NORMAL, 0.0)).xyz);
}

float tri(vec3 p, float s) {
	vec3 w = abs(wn);
	w /= (w.x + w.y + w.z);
	return texture(noise, p.yz / s).r * w.x + texture(noise, p.xz / s).r * w.y + texture(noise, p.xy / s).r * w.z;
}

// The photographic look. A clipped box or yew gives back 3 to 5 parts in a hundred of red light, 5 to 8 of green and 2 to 3 of
// blue, a spruce less and greyer; the strong greens of the other look are no plant's. It is light on the tufts that stand out
// and nearly black between them: tuft and bough are what the two pictures say at the size of each.
void as_photographed(float tuft, float bough, vec2 place, out vec3 col, out vec3 n, out vec2 light) {
	float px = pixel_share*max(length(dFdx(wp)), length(dFdy(wp)));
	float fine = fir ? 0.13 : 0.035;         // metres across a tuft
	float seen = 1.0-smoothstep(0.25,0.9,px/fine);
	float open = mix(0.58,smoothstep(0.36,0.62,tuft),seen);
	float full = mix(0.5,smoothstep(0.30,0.70,bough),1.0-smoothstep(0.25,0.9,px/(fir ? 0.75 : 0.25)));
	light = vec2((0.34+0.78*open)*(0.62+0.72*full),(0.40+0.50*open)*(0.70+0.45*full));
	float of_it = 0.016+0.62*dot(green.rgb,vec3(0.25,0.62,0.13));      // (a fir's new shoots are lighter than its old needles, but not by three times)
	col = of_it*(fir ? vec3(0.98,1.20,0.68) : vec3(0.86,1.14,0.44))*(0.82+0.36*full);
	if (fir) {
		float pigment = fract(dot(place,vec2(0.31,0.147)));
		col *= mix(vec3(0.90,0.99,1.12),vec3(1.10,1.05,0.78),pigment);
		light *= exposure*exposure;
	} else {
		col = mix(col,col*vec3(1.30,1.02,0.66),0.5*smoothstep(0.5,0.8,city_season));
	}
	n = normalize(wn+day_sun.xyz*0.35+(vec3(tuft,bough,tuft*bough*2.0)-0.5)*0.7*seen);
}

void fragment() {
	bool photo = photo_look.x > 0.5;
	float sky = 1.0;
	// (both looks read two sizes of the one picture, each its own)
	float leaf = tri(wp, photo ? (fir ? 2.6 : 0.7) : (fir ? 0.55 : 0.09));
	float big = tri(wp + 0.37, photo ? (fir ? 15.0 : 5.0) : (fir ? 6.0 : 0.6));
	if (photo) {
		vec3 col;
		vec3 n;
		vec2 light;
		as_photographed(leaf, big, MODEL_MATRIX[3].xz, col, n, light);
		light = max(light,vec2(0.03));
		float snow = city_snow_amount(wn,wp);
		if (fir) snow *= 0.8*smoothstep(0.25,0.9,light.x);      // (it lies on the boughs that stand out)
		ALBEDO = mix(col*light.x,vec3(0.80,0.82,0.86),snow);
		light = mix(light,vec2(1.0),snow);
		NORMAL = normalize((VIEW_MATRIX*vec4(n,0.0)).xyz);
		ROUGHNESS = 0.7;
		SPECULAR = 0.3*sqrt(min(light.x,1.0));
		// Snow lets no light through. Asked of the town and not of the pixel: every lamp's sums carry this number along, and as
		// one a pixel it made the shader a tenth dearer on a card of 2022, in both looks (96 registers in place of 84).
		BACKLIGHT = city_snow > 0.3 ? vec3(0.0) : vec3(0.40,0.40,0.18);
		sky = light.y/light.x;      // (ALBEDO carries the sun's share, so the sky's light is divided by it)
	} else {
		// Keep fine needle noise out of the distance. The coarser layer
		// tracks groups of shoots at the map camera.
		vec3 c = green.rgb * (0.65 + 0.6 * leaf) * (0.85 + 0.3 * big);
		c = mix(c, c * vec3(1.15, 1.05, 0.7), smoothstep(0.5, 0.8, city_season) * 0.5);
		float gap = smoothstep(0.42, 0.3, leaf);
		c *= 1.0 - gap * 0.55;
		if (fir) {
			// The dense, permanently green interior is more neutral than
			// the growing tips. Avoid near-black cones in heavy shadow.
			c = mix(c,vec3(dot(c,vec3(0.24,0.60,0.16))),0.23);
			float pigment = fract(dot(MODEL_MATRIX[3].xz,vec2(0.31,0.147)));
			c *= mix(vec3(0.84,0.93,1.12),vec3(1.06,1.04,0.83),pigment);
			c *= exposure*(1.04+0.73*(big-0.5));
		}
		ALBEDO = c;
		ROUGHNESS = 0.85;
		NORMAL_MAP = vec3(0.5 + dFdx(leaf) * 6.0, 0.5 + dFdy(leaf) * 6.0, 1.0);
		NORMAL_MAP_DEPTH = fir ? 0.48 : 1.5;
		BACKLIGHT = vec3(0.08, 0.12, 0.04);
	}
	IRRADIANCE = city_shade(VERTEX, NORMAL, INV_VIEW_MATRIX);
	IRRADIANCE.rgb *= sky;
	// (Low and Medium have no light grid to multiply: what Godot's own even light falls short of it, as tree_form.gdshaderinc sky_short)
	if (photo && IRRADIANCE.a == 0.0) EMISSION = ALBEDO*max(sky-1.0,-0.4)*(0.275*day_dome.rgb+0.36*day_beam.rgb*max(day_sun.y,0.2));
}

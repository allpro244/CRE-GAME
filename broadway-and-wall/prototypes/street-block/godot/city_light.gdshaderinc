// THE LIGHT IN THE STREETS as a surface reads it (city_light.gd): the sky and the sunlit walls that light the shade at this
// spot, for the way it faces. `city_light_grid.w` is 0 where the town has no such grid (the lower looks): then IRRADIANCE
// is written with no weight and Godot's own ambient light stands.
global uniform sampler3D city_light_r : filter_linear, repeat_disable;
global uniform sampler3D city_light_g : filter_linear, repeat_disable;
global uniform sampler3D city_light_b : filter_linear, repeat_disable;
global uniform vec4 city_light_box;    // the grid's corner and size, metres (east, north)
global uniform vec4 city_light_grid;   // its top in metres, its levels, how far off a wall it is read, its strength

global uniform vec4 city_light_hold;   // how a photograph holds the shade (photo_look.gd HOLD): gain, power, an open place's light

// where the three textures are read for a point of the world whose surface faces n (both in world space)
vec3 city_light_spot(vec3 at, vec3 n) {
	at.xz += n.xz * city_light_grid.z;
	float levels = city_light_grid.y;
	float up = (sqrt(clamp(at.y / city_light_grid.x, 0.0, 1.0)) * (levels - 1.0) + 0.5 + 0.6 * max(n.y, 0.0)) / levels;
	return vec3((vec2(at.x, -at.z) - city_light_box.xy) / city_light_box.zw, up);
}

vec3 city_light(vec3 at, vec3 n) {
	vec3 uvw = city_light_spot(at, n);
	vec4 m = vec4(1.0, 2.0 * n);
	return max(vec3(dot(textureLod(city_light_r, uvw, 0.0), m), dot(textureLod(city_light_g, uvw, 0.0), m),
		dot(textureLod(city_light_b, uvw, 0.0), m)), vec3(0.0));
}

// (the Build desk's picture is a small world of its own in the town's materials: its camera sees layer DESK and not
// REFLECTION_ONLY, layers.gd, and there the grid has no say)
bool city_light_here(uint layers) { return city_light_grid.w > 0.0 && (layers & 5120u) != 4096u; }

// Within a cell the piers, sills and walls of one front throw light at each other, so from face to face the shade differs in strength
// and much less in color. Without this a limestone front was slate blue toward the street (2.0 times as much blue to red as in the sun)
// and warm grey on the sides of its own piers (1.3 times), with a ruled line between them; the same wall in photographs: 1.2 to 1.9.
// What lies flat looks up at the sky alone and keeps its blue (`up` its normal's y).
vec3 city_even(vec3 shade, vec3 all, float up) {
	const vec3 Y = vec3(0.3, 0.59, 0.11);
	return mix(shade, all * (dot(shade, Y) / max(dot(all, Y), 1e-4)), 0.6 - 0.6 * up * up);
}

vec3 city_held(vec3 shade) {
	float seen = clamp(dot(shade, vec3(0.3, 0.59, 0.11)) / city_light_hold.z, 0.02, 1.0);
	return shade * city_light_hold.x * pow(seen, -city_light_hold.y);
}

// for a fragment's last line: IRRADIANCE = city_shade(VERTEX, NORMAL, INV_VIEW_MATRIX);
#define city_shade(V, N, M) city_shade_for(V, N, M, CAMERA_VISIBLE_LAYERS)
vec4 city_shade_for(vec3 vertex, vec3 normal, mat4 inv_view, uint layers) {
	if (!city_light_here(layers)) return vec4(0.0);
	return vec4(city_held(city_light((inv_view * vec4(vertex, 1.0)).xyz, normalize((inv_view * vec4(normal, 0.0)).xyz))), city_light_grid.w);
}

// The same with what the surface mirrors, for the last lines of a fragment whose surface is rough:
//   mat4 lit = city_lit(VERTEX, NORMAL, VIEW, INV_VIEW_MATRIX, ROUGHNESS, METALLIC, AO);
//   IRRADIANCE = lit[0];
//   RADIANCE = lit[1];
// A dull surface mirrors no more of the sky than its spot sees: with the whole sky in it, a road deep between towers came out
// half as bright again, and blue. The engine dims what is mirrored by how dark the shade is ("specular occlusion",
// scene_forward_clustered.glsl), a guess at the same thing: it is taken back here. Smooth surfaces keep their own (glass, water).
#define city_lit(V, N, E, M, R, T, A) city_lit_for(V, N, E, M, R, T, A, CAMERA_VISIBLE_LAYERS)
mat4 city_lit_for(vec3 vertex, vec3 normal, vec3 view, mat4 inv_view, float rough, float metal, float ao, uint layers) {
	mat4 lit = mat4(0.0);
	if (!city_light_here(layers)) return lit;
	vec3 n = normalize((inv_view * vec4(normal, 0.0)).xyz);
	vec3 r = normalize((inv_view * vec4(reflect(-view, normal), 0.0)).xyz);
	vec3 uvw = city_light_spot((inv_view * vec4(vertex, 1.0)).xyz, n);
	vec4 red = textureLod(city_light_r, uvw, 0.0);
	vec4 green = textureLod(city_light_g, uvw, 0.0);
	vec4 blue = textureLod(city_light_b, uvw, 0.0);
	vec4 m = vec4(1.0, 2.0 * n);
	vec3 shade = city_even(max(vec3(dot(red, m), dot(green, m), dot(blue, m)), vec3(0.0)), vec3(red.x, green.x, blue.x), n.y);
	vec3 held = city_held(shade);
	m = vec4(1.0, mix(3.0, 2.0, rough) * r);
	vec3 mirror = max(vec3(dot(red, m), dot(green, m), dot(blue, m)), vec3(0.0)) * (held.g / max(shade.g, 1e-4));
	shade = held;
	float dim = min(8.0 * ao * dot(shade, vec3(0.3, 0.59, 0.11)), 1.0);
	dim = max(min(10.0 * (1.0 - rough) * metal * dim, 1.0), dim);
	lit[0] = vec4(shade, city_light_grid.w);
	lit[1] = vec4(mirror / max(dim, 0.05), city_light_grid.w * smoothstep(0.3, 0.6, rough));
	return lit;
}

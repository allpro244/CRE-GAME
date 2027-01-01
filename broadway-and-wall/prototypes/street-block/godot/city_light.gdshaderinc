// THE LIGHT IN THE STREETS as a surface reads it (city_light.gd): the sky and the sunlit walls that light the shade at this
// spot, for the way it faces. `city_light_grid.w` is 0 where the town has no such grid (the lower looks): then IRRADIANCE
// is written with no weight and Godot's own ambient light stands.
global uniform sampler3D city_light_r : filter_linear, repeat_disable;
global uniform sampler3D city_light_g : filter_linear, repeat_disable;
global uniform sampler3D city_light_b : filter_linear, repeat_disable;
global uniform vec4 city_light_box;    // the grid's corner and size, metres (east, north)
global uniform vec4 city_light_grid;   // its top in metres, its levels, how far off a wall it is read, its strength

// at a point of the world, for a surface facing n (both in world space)
vec3 city_light(vec3 at, vec3 n) {
	at.xz += n.xz * city_light_grid.z;
	float levels = city_light_grid.y;
	float up = (sqrt(clamp(at.y / city_light_grid.x, 0.0, 1.0)) * (levels - 1.0) + 0.5 + 0.6 * max(n.y, 0.0)) / levels;
	vec3 uvw = vec3((vec2(at.x, -at.z) - city_light_box.xy) / city_light_box.zw, up);
	vec4 m = vec4(1.0, 2.0 * n);
	return max(vec3(dot(textureLod(city_light_r, uvw, 0.0), m), dot(textureLod(city_light_g, uvw, 0.0), m),
		dot(textureLod(city_light_b, uvw, 0.0), m)), vec3(0.0));
}

// for a fragment's last line: IRRADIANCE = city_shade(VERTEX, NORMAL, INV_VIEW_MATRIX);
vec4 city_shade(vec3 vertex, vec3 normal, mat4 inv_view) {
	if (city_light_grid.w <= 0.0) return vec4(0.0);
	return vec4(city_light((inv_view * vec4(vertex, 1.0)).xyz, normalize((inv_view * vec4(normal, 0.0)).xyz)), city_light_grid.w);
}

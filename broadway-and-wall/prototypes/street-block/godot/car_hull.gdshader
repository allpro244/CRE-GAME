// What parked cars far off throw their shadows with (the photographic look from High up; streets.gd _shade_far_cars): a plain body with a
// cabin on it, in the size of its own kind. Only the sun sees it, where the cars' own copies throw none any more.
shader_type spatial;
render_mode unshaded, cull_disabled;
uniform vec4 forms[10];          // two for each kind (CAR_FORMS)
uniform float from = 450.0;      // metres from the eye to the middle of a car's cell: nearer, its own copy throws it
uniform float to = 1100.0;       // metres from the eye to the car

void vertex() {
	// (the instance's colour: the way to the middle of its cell, metres, and its kind)
	vec3 eye = MAIN_CAM_INV_VIEW_MATRIX[3].xyz;
	int kind = int(COLOR.a + 0.5);
	vec4 body = forms[2 * kind];
	vec4 cabin = forms[2 * kind + 1];
	int up = int(VERTEX.y + 0.5);      // 0 the sill, 1 the waist, 2 the cabin's foot, 3 its roof
	float along = up < 2 ? body.w * (2.0 * VERTEX.z - 1.0) : (up == 2 ? mix(cabin.x, cabin.w, VERTEX.z) : mix(cabin.y, cabin.z, VERTEX.z));
	float high = up == 0 ? 0.12 : (up == 3 ? body.z : body.y);
	bool wanted = distance(MODEL_MATRIX[3].xyz + COLOR.rgb, eye) >= from && distance(MODEL_MATRIX[3].xyz, eye) < to;
	VERTEX = wanted ? vec3(VERTEX.x * body.x * (up == 3 ? 0.78 : 1.0), high, along) : vec3(0.0);
}

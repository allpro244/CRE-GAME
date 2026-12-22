// Shared by life_car.gdshader (streets.gd's parked cars) and life_flow.gdshader (flow.gd): how a vehicle's
// parts look. The mesh marks its parts by vertex-colour alpha (blender/life_kit.py):
// 1 paint, 0.75 glass, 0.5 headlamp, 0.25 tail lamp, 0 its own rgb (tyres, trim, rims).
// mp = the model-space position (x right, y up, z back), mn = the model-space normal.

float vh3(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
float vnoise3(vec3 p) {
	vec3 i = floor(p); vec3 f = fract(p); f = f * f * (3.0 - 2.0 * f);
	return mix(mix(mix(vh3(i), vh3(i + vec3(1, 0, 0)), f.x), mix(vh3(i + vec3(0, 1, 0)), vh3(i + vec3(1, 1, 0)), f.x), f.y),
		mix(mix(vh3(i + vec3(0, 0, 1)), vh3(i + vec3(1, 0, 1)), f.x), mix(vh3(i + vec3(0, 1, 1)), vh3(i + vec3(1, 1, 1)), f.x), f.y), f.z);
}

// returns albedo; writes roughness, metallic, emission, clearcoat and a normal nudge
vec3 vehicle(vec4 vc, vec3 paint, float braking, vec3 mp, vec3 mn, float seed,
		out float rough, out float metal, out vec3 em, out float coat, out vec3 nudge) {
	float k = vc.a;
	vec3 base = vc.rgb;
	// (the paints are written as a screen shows them; read as light they came out pale: mint for
	// dark green, lemon for a cab's yellow, sky for navy)
	paint = pow(paint, vec3(2.2));
	rough = 0.8; metal = 0.0; em = vec3(0.0); coat = 0.0; nudge = vec3(0.0);
	// road grime: darker and duller towards the sills and behind the wheels
	float grime = smoothstep(0.6, 0.2, mp.y) * (0.5 + 0.5 * vnoise3(mp * vec3(6.0, 14.0, 3.0) + seed * 9.0));
	if (k > 0.875) {
		// paint: a base coat under a full clear coat (the coat carries the gloss: a clean,
		// unbroken reflection; the base under it a little rough), the coat's faint orange peel
		base = paint * (1.0 - 0.35 * grime);
		rough = 0.25 + 0.35 * grime;
		metal = 0.2;
		coat = 1.0 - 0.6 * grime;
		nudge = (vec3(vnoise3(mp * 140.0), vnoise3(mp * 140.0 + 7.1), vnoise3(mp * 140.0 + 3.3)) - 0.5) * 0.008;
		// panel gaps down the sides (doors) and under the waist, darker in the seam
		if (abs(mn.x) > 0.6 && mp.y > 0.35 && mp.y < 1.05) {
			float zz = mp.z;
			float g = min(min(abs(zz + 1.0), abs(zz - 0.05)), abs(zz - 1.1));
			if (g < 0.012) { base *= 0.25; rough = 0.6; }
		}
	} else if (k > 0.625) {
		// glass: tinted and glossy; behind it the seats' and headrests' silhouettes
		// glass: a mirror of the sky at a glancing angle (metal, very smooth), dark straight on
		// (a tinted pane: dark straight on, the sky and street in it at a glance; it read
		// as plain blue paint when it was a pure mirror)
		base = vec3(0.02, 0.024, 0.028);
		rough = 0.07;
		metal = 0.5;
		float seat = step(0.95, mp.y) * step(mp.y, 1.25) * (step(abs(mp.z + 0.3), 0.18) + step(abs(mp.z - 0.6), 0.18)) * step(abs(mp.x), 0.6);
		base = mix(base, vec3(0.04, 0.035, 0.03), clamp(seat, 0.0, 1.0) * 0.8);
		metal = mix(metal, 0.2, clamp(seat, 0.0, 1.0));
	} else if (k > 0.375) {
		// lamps: a clear lens over a chrome reflector
		rough = 0.08; metal = 0.6;
		em = vc.rgb * 0.15;
	} else if (k > 0.125) {
		em = vec3(1.0, 0.04, 0.02) * (braking * 2.0);
		rough = 0.1;
	} else {
		// trim, tyres, rims: chrome and alloy shine, rubber stays matte
		float lum = dot(vc.rgb, vec3(0.33));
		if (lum > 0.6) { rough = 0.18; metal = 0.9; }                      // chrome
		else if (lum > 0.3) { rough = 0.32; metal = 0.85; }               // alloy rims
		else if (lum < 0.1) { rough = 0.92; base = max(base, vec3(0.022)); } // tyres: matte rubber
		base *= 1.0 - 0.3 * grime;
	}
	return base;
}


// snow lying on a vehicle's upper faces (model normal up): above 0.3 of city_snow a parked car
// carries a blanket on its roof, bonnet and boot, a moving one only a thin film, patchy
float snow_on(vec3 mp, vec3 mn, float snow, bool parked) {
	if (snow < 0.3 || mp.y < 0.55) return 0.0;
	float up = smoothstep(0.5, 0.85, mn.y);
	float amt = parked ? smoothstep(0.3, 0.6, snow) : 0.35 * smoothstep(0.3, 0.9, snow);
	float pch = smoothstep(0.25, 0.6, vnoise3(mp * 4.0) + 0.3 * smoothstep(0.3, 1.0, snow));
	return up * amt * pch;
}

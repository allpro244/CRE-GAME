// The Build Desk's unitized curtain wall. Keep the existing family, lobby,
// silhouette and district reflections. Only the upper glazed faces opt in.
// One aligned strip per bay or storey. When the pitch becomes subpixel,
// integrate the strip by area independently along the two projected axes.
float unit_strip(float p, float pitch, float width, float pixel, float unresolved) {
	float x = (fract(p / pitch + 0.5) - 0.5) * pitch;
	return mix(strip_coverage(x, width * 0.5, pixel), width / pitch, unresolved);
}

Surf designed_glass(Ctx c, int code, float dx, float dy, float far_mix) {
	// Mixed-radix order matches world.gd. Each setting is constant across a
	// quad, even at extreme zoom, because CUSTOM0 is a flat varying.
	int tint = code % 6;
	float reflectivity = float((code / 6) % 3);
	float clarity = float((code / 18) % 3);
	float ratio = 0.40 + 0.15 * float((code / 54) % 4);
	int gauge = (code / 216) % 3;
	int finish = (code / 648) % 4;
	// Pattern has already set c.FD.w before the pane coordinates were formed.
	int bands = (code / 7776) % 3;
	int fins = (code / 23328) % 3;
	float recess = float(code / 69984);
	vec3 body = vec3(0.058,0.081,0.089);                    // clear
	if (tint == 1) body = vec3(0.093,0.106,0.105);          // low iron
	if (tint == 2) body = vec3(0.036,0.041,0.050);          // smoke
	if (tint == 3) body = vec3(0.104,0.063,0.038);          // bronze
	if (tint == 4) body = vec3(0.042,0.077,0.116);          // blue grey
	if (tint == 5) body = vec3(0.017,0.022,0.026);          // charcoal
	vec3 metal = vec3(0.46,0.48,0.50);
	if (finish == 1) metal = vec3(0.035,0.037,0.040);
	if (finish == 2) metal = vec3(0.235,0.129,0.069);
	if (finish == 3) metal = vec3(0.50,0.388,0.255);

	float pitch = c.FD.w;
	float ax = smoothstep(0.32,0.75,dx/pitch);
	float ay = smoothstep(0.32,0.75,dy/c.fh);
	float resolved = 1.0-max(ax,ay);
	float gauge_m = gauge == 0 ? 0.048 : (gauge == 1 ? 0.092 : 0.16);
	float cap = min(0.24*pitch, gauge_m + (fins == 0 ? 0.0 : (fins == 1 ? 0.045 : 0.095)));
	float depth = (fins == 0 ? 0.045 : (fins == 1 ? 0.22 : 0.52)) + recess*0.14;
	// The projected return is behind the cap, with its edge bonded to it.
	// Integrate the combined width and subtract the face, avoiding doubled
	// dark outlines when both edges fall into the same pixel.
	float side = clamp(depth*c.d.x/c.d.z,-0.66*pitch,0.66*pitch);
	float face = unit_strip(c.m.x,pitch,cap,dx,ax);
	float pier = unit_strip(c.m.x-0.5*side,pitch,cap+abs(side),dx,ax);
	float rail = (bands == 0 ? 0.02 : (bands == 1 ? 0.08 : 0.225)) + 0.25*gauge_m;
	float soffit = clamp((0.036+0.17*recess)*c.d.y/c.d.z,-0.4*c.fh,0.4*c.fh);
	float lip = unit_strip(c.py,c.fh,rail,dy,ay);
	float transom = unit_strip(c.py-0.5*soffit,c.fh,rail+abs(soffit),dy,ay);
	float framing = pier+(1.0-pier)*transom;
	float caps = face+(1.0-pier)*lip;
	// Vision area is set on the front elevation, allowing for the caps.
	float vision = min(ratio/(1.0-cap/pitch),1.0-rail/c.fh);
	float slab = (1.0-vision)*c.fh;
	float glass = 1.0-unit_strip(c.py-0.24*slab,c.fh,slab,dy,ay);

	// Shared pane distortion and electrical circuits. Keep interior light
	// behind the glass, independently of its specular reflectance.
	Surf s = coated_pane(c,resolved,mix(1.8,1.0,far_mix));
	float id = suite_id(c);
	bool lit = suite_lit(c,id);
	float avg = max(ay,smoothstep(0.33,0.74,dx/room_width(c)));
	float drop = shade_drop(c,id);
	float soft = slab_filter(c,dy);
	float blind = smoothstep(-dy,dy,c.py+0.19*c.d.y/c.d.z-c.fh+0.35+drop*(c.fh-1.0));
	blind = mix(blind,drop,soft);
	vec3 inside = vec3(mix(0.1+0.16*id+0.36*blind,0.25,avg));
	if (far_mix<1.0 && glass>0.0) {
		float w = room_width(c);
		vec2 g = vec2(mod(c.m.x,w)-0.5*w,c.py)+c.d.xy/c.d.z*(0.12+recess*0.14);
		inside = mix(suite_interior(c,g,id,lit),inside,far_mix);
	}
	float glow = mix(lit ? 1.0 : 0.0,c.occ*(c.office_use ? 0.55+0.4*c.occ : 0.52),avg);
	float transmission = (0.25+0.46*clarity)*(1.0-0.14*reflectivity);
	if (tint == 2 || tint == 5) transmission *= 0.64;
	// Preserve the visible roller and room groups beneath the coating.
	// Only occupied rooms receive the evening exposure adjustment.
	s.emi = transmitted(c,inside,glow)*transmission*glass*(1.0+1.6*glow*c.lamp_share);
	// Less transparent spandrels still have an outer glass lite. A visible
	// slab has a metal backing behind it. Keep both tied to the same tint.
	vec3 backing = mix(body*0.53,metal*0.32,bands == 0 ? 0.11 : (bands == 1 ? 0.33 : 0.72));
	// Bare glass reflects the environment. Return less diffuse color
	// from the tint, with a lighter backing where a shade is down.
	float shade = mix(0.32,0.87,blind);
	vec3 vision_back = body*shade*(1.0-0.12*clarity)*backing_gain(c,dx);
	s.alb = mix(backing,vision_back,glass);
	s.spec = (0.615+0.185*reflectivity)*mix(0.74,1.0,glass);
	s.rough = 0.169-0.042*reflectivity+0.045*(1.0-resolved)+0.05*(1.0-glass);
	s.metal = 0.035+0.07*reflectivity;
	s.ao = 1.0-0.12*recess;
	float face_share = caps/max(framing,0.001);
	return clad(s,framing,metal*mix(0.39,0.94,face_share),vec2(0.0),0.31);
}

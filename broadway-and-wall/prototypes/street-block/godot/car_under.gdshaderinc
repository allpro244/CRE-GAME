// Where the shade under a car is a sheet over the real road (car_shade.gdshader for a parked one, life_under.gdshader and
// life_drive_under.gdshader for one that drives) and where the dark face in its model: within UNDER_M of the eye the one, farther off the
// other. (The same two numbers stand in streets.gd, over _under_car.)
const float UNDER_M = 110.0;
const float UNDER_OUT = 1.3;      // metres the sheet reaches out from sills and bumpers
bool under_near(vec3 seen_from, vec3 stands_at) { return distance(seen_from, stands_at) < UNDER_M; }

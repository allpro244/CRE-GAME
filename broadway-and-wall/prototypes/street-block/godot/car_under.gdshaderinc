// Where a parked car's shade on the road is a sheet of its own (car_shade.gdshader) and where the dark face in its model (life_car.gdshader):
// within UNDER_M of the eye the one, farther off the other. (The same two numbers stand in streets.gd, over _under_car.)
const float UNDER_M = 110.0;
const float UNDER_OUT = 1.3;      // metres the sheet reaches out from sills and bumpers
bool under_near(vec3 eye, vec3 car) { return distance(eye, car) < UNDER_M; }

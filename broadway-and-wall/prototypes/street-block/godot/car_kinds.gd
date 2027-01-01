# What each kind of car is: real figures, and where each comes from (car_body.gd turns them into how it drives).
#
# The wheels stand where the model has them (blender/life_kit.py draws some wheelbases a little longer or shorter than the
# real car's, given beside each), so a car turns about the wheels you see. Turning circles are the maker's, kerb to kerb.
# The weight's height comes from the US crash agency's rollover figures: half the track over the "static stability
# factor" (DOT HS 812 444, crashstats.nhtsa.dot.gov/Api/Public/ViewPublication/812444).
# Grip: peak friction of a real car tyre on dry asphalt is about 1.17 along and 1.05 across, a truck's 0.8 and 0.7
# (Pacejka tyre files of Project Chrono, github.com/projectchrono/chrono, data/vehicle/*/tire). Grip along is
# set so each stops in the distance measured for it.
# Marked (~): no published figure found, set from a sister car or by eye.
#
#   mass kg, front = its share on the front wheels, axle = front axle ahead of the model's middle, track, wheel = tyre radius,
#   tall = the weight's height, circle = turning circle, power W, torque Nm, rpm = where the power peaks, low = where full
#   torque starts, cda = drag area m2, brake = the most the pedal asks for (g), top m/s,
#   bounce = ride frequency front and rear (Hz), lean = degrees of roll at one g, bar = the front sway bar's share,
#   seat = the driver's eyes, cowl = the foot of the windscreen (up, along) and brow = its top corner, in the model; helm = the
#   steering wheel, below and ahead of the eyes, where it is not just under the windscreen; long, wide, high = the body, for what it hits. stop, quick, real = measured stopping distance from 50 km/h (m), 0 to 100 km/h (s).
extends RefCounted

const EVERY := {"brake": 1.3, "grip": 1.22, "hold": 1.1, "stiff_x": 20.0, "stiff_y": 17.0, "front_give": 0.85, "relax": 0.45, "load_loss": 0.15,
	"spin": 0.97, "damping": 0.32, "travel": 0.09, "bar": 0.58, "tyre_k": 2.3e5, "hub": 40.0, "rim": 21.0, "fly": 1.0, "through": 0.9, "shift": 0.22,
	"back_speed": 9.0, "hands": 8.5, "yaw_i": 1.02, "calm": 3.0, "stall": 2300.0, "easy": 2100.0, "idle": 700.0, "low": 1700.0}

const KINDS := {
	# 2019 Mazda3 sedan 2.5: mass, share, 0 to 60 mph 7.0 s and 34.1 m from 60 mph, MotorTrend test (lovingmycars.blogspot.com/2019/05);
	# engine and gears, mazdausa.com 2019 Mazda3 specifications; turning circle 10.6 m and track, km77.com. Real wheelbase 2.725.
	"car_sedan": {"mass": 1480.0, "front": 0.61, "axle": 1.475, "wheelbase": 2.83, "track": 1.59, "wheel": 0.33, "tall": 0.544, "circle": 10.6,
		"drive": [1.0, 0.0], "power": 139000.0, "torque": 252.0, "rpm": 6000.0, "redline": 6500.0,
		"gears": [3.552, 2.022, 1.347, 1.0, 0.745, 0.599], "reverse": 3.052, "final": 3.68, "cda": 0.588, "top": 60.0,
		"bounce": [1.25, 1.45], "lean": 4.2, "long": 4.86, "wide": 1.82, "high": 1.48, "stop": 9.1, "quick": 7.4,
		"seat": Vector3(-0.38, 1.17, 0.05), "cowl": Vector2(1.01, -1.06), "brow": Vector3(0.64, 1.43, -0.34)},
	# VW Polo 1.0 TSI 115: TCS test (tcs.ch vw-polo-1-0-tsi-highline.pdf), 36.6 m from 100 km/h, 8.9 s to 100, circle 10.7;
	# road speeds in the gears, km77.com. Weight's height from the Honda Fit's 1.35 (~). Real wheelbase 2.551.
	"car_hatch": {"mass": 1225.0, "front": 0.62, "axle": 1.23, "wheelbase": 2.60, "track": 1.51, "wheel": 0.31, "tall": 0.561, "circle": 10.7,
		"drive": [1.0, 0.0], "power": 85000.0, "torque": 200.0, "rpm": 5500.0, "redline": 6200.0, "low": 1800.0,
		"gears": [3.769, 1.955, 1.281, 0.973, 0.778, 0.642], "reverse": 3.181, "final": 3.77, "cda": 0.703, "top": 55.5,
		"bounce": [1.4, 1.6], "lean": 4.6, "bar": 0.54, "hands": 9.5, "hub": 34.0, "long": 4.14, "wide": 1.74, "high": 1.5, "stop": 9.2, "quick": 9.2,
		"seat": Vector3(-0.36, 1.19, 0.12), "cowl": Vector2(1.01, -0.93), "brow": Vector3(0.62, 1.46, -0.26)},
	# 2012 Toyota Camry Hybrid: mass and drag, edmunds.com; track and circle 11.2 m, media.toyota.ca specifications; 0 to 60 mph 7.2 s and
	# 39.3 m from 60 mph, motorweek.org. Engine and motor work as one pull up to a power limit: no gears. Share on the front (~). Real wheelbase 2.775.
	"car_taxi": {"mass": 1640.0, "front": 0.60, "axle": 1.55, "wheelbase": 3.0, "track": 1.71, "wheel": 0.34, "tall": 0.60, "circle": 11.2,
		"drive": [1.0, 0.0], "power": 149000.0, "torque": 300.0, "rpm": 15000.0, "through": 0.95, "redline": 15500.0, "low": 1.0, "idle": 0.0, "stall": 1.0, "easy": 15000.0,
		"gears": [1.0], "reverse": 1.0, "final": 9.4, "cda": 0.61, "top": 50.0, "grip": 1.1, "fly": 0.3,
		"bounce": [1.15, 1.3], "lean": 5.2, "hands": 7.5, "long": 5.0, "wide": 1.94, "high": 1.98, "stop": 10.5, "quick": 7.6,
		"seat": Vector3(-0.4, 1.24, -0.2), "cowl": Vector2(1.06, -1.5), "brow": Vector3(0.72, 1.74, -0.74)},
	# 2019 Ford Edge 2.0 AWD: mass, auto123.com; power and torque, noln.net; circle 12.0 m and drag, km77.com; 0 to 60 mph 7.5 s and
	# 36.3 m from 60 mph, edmunds.com. Share on the front (~). Real wheelbase 2.85.
	"car_suv": {"mass": 1950.0, "front": 0.58, "axle": 1.425, "wheelbase": 2.70, "track": 1.66, "wheel": 0.37, "tall": 0.653, "circle": 12.0,
		"drive": [0.6, 0.4], "power": 186000.0, "torque": 380.0, "rpm": 5500.0, "redline": 6300.0, "low": 2200.0,
		"gears": [4.69, 3.31, 3.01, 1.92, 1.45, 1.0, 0.75, 0.62], "reverse": 2.96, "final": 3.74, "cda": 0.945, "top": 60.0,
		"grip": 1.2, "hold": 1.03, "stiff_y": 15.5, "bounce": [1.3, 1.5], "lean": 5.4, "hands": 7.2, "travel": 0.11, "hub": 48.0, "rim": 30.0,
		"long": 4.68, "wide": 1.9, "high": 1.78, "stop": 9.7, "quick": 7.9, "seat": Vector3(-0.4, 1.38, 0.0), "cowl": Vector2(1.13, -1.03), "brow": Vector3(0.68, 1.69, -0.48)},
	# 2018 Ford Transit Custom L2 130 PS, empty: mass and circle 12.8 m, autoexpress.co.uk; engine and track, ultimatespecs.com; gears of the
	# 2023 automatic, fordpers.be; 11 s to 100 and 45.9 m from 100, eftm.com. Weight's height (~) from other vans' share of the roof's. Real wheelbase 3.30.
	"car_van": {"mass": 2050.0, "front": 0.60, "axle": 1.85, "wheelbase": 3.4, "track": 1.76, "wheel": 0.36, "tall": 0.75, "circle": 12.8,
		"drive": [1.0, 0.0], "power": 96000.0, "torque": 385.0, "rpm": 3500.0, "redline": 4300.0, "low": 1500.0, "easy": 1700.0, "stall": 2200.0, "through": 0.96, "shift": 0.15,
		"gears": [4.484, 3.146, 2.872, 1.842, 1.414, 1.0, 0.742, 0.616], "reverse": 2.882, "final": 3.83, "cda": 1.155, "top": 45.8,
		"brake": 1.0, "grip": 1.08, "hold": 0.94, "stiff_y": 13.5, "bounce": [1.45, 1.75], "lean": 6.0, "bar": 0.62, "hands": 6.4, "travel": 0.1,
		"hub": 50.0, "rim": 30.0, "long": 5.42, "wide": 2.0, "high": 2.09, "stop": 11.5, "quick": 11.0, "helm": Vector2(0.31, 0.46), "seat": Vector3(-0.45, 1.5, -0.95), "cowl": Vector2(1.22, -1.92), "brow": Vector3(0.84, 2.05, -1.54)},
	# Isuzu FTR box truck, empty: engine, axle and gears, the maker's brochure (base.parameter1.com isuzu_ftr_brochure) and Allison 2500;
	# mass with a body (~) between its chassis and the 7,108 kg International 4300 of DOT HS 813 177, which gives the weight's place;
	# circle 15.0 m and 54.9 m from 55 mph, fleetowner.com's test. Real wheelbase 4.318, for which the circle is scaled.
	"car_truck": {"mass": 6500.0, "front": 0.53, "axle": 2.4, "wheelbase": 4.5, "track": 1.94, "wheel": 0.5, "tall": 1.09, "circle": 15.6,
		"drive": [0.0, 1.0], "power": 160000.0, "torque": 705.0, "rpm": 2500.0, "redline": 2800.0, "low": 1400.0, "easy": 1500.0, "stall": 1700.0,
		"gears": [3.51, 1.90, 1.44, 1.0, 0.74, 0.64], "reverse": 5.09, "final": 5.61, "cda": 5.4, "top": 31.5, "shift": 0.45,
		"brake": 0.62, "grip": 0.85, "hold": 0.7, "stiff_x": 16.0, "stiff_y": 7.5, "load_loss": 0.1, "bounce": [1.6, 2.0], "damping": 0.28, "lean": 6.0, "bar": 0.55,
		"hands": 4.6, "travel": 0.11, "tyre_k": 8.0e5, "hub": 260.0, "rim": 130.0, "fly": 4.0, "back_speed": 5.0,
		"long": 7.5, "wide": 2.44, "high": 3.57, "stop": 17.4, "quick": 0.0, "helm": Vector2(0.33, 0.45), "seat": Vector3(-0.55, 2.05, -2.45), "cowl": Vector2(1.66, -3.48), "brow": Vector3(1.05, 2.84, -3.33)},
	# A concrete mixer on three axles, its drum empty: 26,000 lb, sanyglobal.com/blog/concrete-truck-weight; engine, the Mercedes-Benz OM 936
	# of 235 kW, 1,300 Nm and 2,200 rpm in its Arocs (automotiveworld.com, "Arocs: the new force in construction"); gears, Allison 3000 (~). The two
	# rear axles drive as one, in their middle (twin = how far each is from it). Share on the front, the weight's height, and the circle, the
	# box truck's for this wheelbase (~); final gear, top speed and track (~). No test of its brakes was found: it is held to the bus's (~).
	"car_mixer": {"mass": 11800.0, "front": 0.42, "axle": 2.8, "wheelbase": 4.65, "twin": 0.65, "track": 1.96, "wheel": 0.5, "tall": 1.3, "circle": 16.1,
		"drive": [0.0, 1.0], "power": 235000.0, "torque": 1300.0, "rpm": 2200.0, "redline": 2500.0, "low": 1200.0, "easy": 1300.0, "stall": 1500.0,
		"gears": [3.49, 1.86, 1.41, 1.0, 0.75, 0.65], "reverse": 5.03, "final": 5.6, "cda": 5.4, "top": 27.0, "shift": 0.5,
		"brake": 0.5, "grip": 0.8, "hold": 0.7, "stiff_x": 15.0, "stiff_y": 6.6, "load_loss": 0.1, "bounce": [1.5, 1.8], "damping": 0.26, "lean": 7.0, "bar": 0.5,
		"hands": 4.2, "travel": 0.1, "tyre_k": 1.0e6, "hub": 380.0, "rim": 160.0, "fly": 6.0, "yaw_i": 1.1, "back_speed": 4.5,
		"long": 8.3, "wide": 2.45, "high": 3.3, "stop": 21.9, "quick": 0.0, "helm": Vector2(0.33, 0.45), "seat": Vector3(-0.55, 2.05, -2.85), "cowl": Vector2(1.66, -3.88), "brow": Vector3(1.05, 2.84, -3.73)},
	# New Flyer Xcelsior XD40, no riders: mass, share, track and brakes, the Altoona bus test 1211-P (altoonabustest.psu.edu); engine, Cummins
	# ISL9; gears, Allison 3000 (~); how hard it is to turn, a 12 m bus measured at Penn State (2007 Yu PhD); circle 23.0 m, a Mercedes Citaro,
	# whose wheelbase (5.9) is nearer this model's than the XD40's 7.195. Drag (~).
	"car_bus": {"mass": 12650.0, "front": 0.33, "axle": 3.4, "wheelbase": 6.0, "track": 2.08, "wheel": 0.5, "tall": 1.15, "circle": 23.0,
		"drive": [0.0, 1.0], "power": 208000.0, "torque": 1220.0, "rpm": 2000.0, "redline": 2250.0, "low": 1200.0, "easy": 1300.0, "stall": 1500.0,
		"gears": [3.49, 1.86, 1.41, 1.0, 0.75, 0.65], "reverse": 5.03, "final": 4.64, "cda": 5.1, "top": 29.0, "shift": 0.5,
		"brake": 0.5, "grip": 0.78, "hold": 0.7, "stiff_x": 15.0, "stiff_y": 6.2, "front_give": 0.9, "load_loss": 0.1, "bounce": [1.1, 1.25], "damping": 0.25, "lean": 6.5, "bar": 0.5,
		"hands": 3.8, "travel": 0.1, "tyre_k": 1.0e6, "hub": 360.0, "rim": 150.0, "fly": 6.0, "yaw_i": 1.2, "back_speed": 4.0,
		"long": 12.1, "wide": 2.54, "high": 3.01, "stop": 21.9, "quick": 0.0, "helm": Vector2(0.33, 0.45), "seat": Vector3(-0.7, 1.75, -4.85), "cowl": Vector2(1.38, -5.84), "brow": Vector3(1.15, 2.9, -5.72)},
}


# a kind's whole sheet
static func of(model: String) -> Dictionary:
	var k := EVERY.duplicate()
	k.merge(KINDS.get(model, KINDS["car_sedan"]), true)
	k["model"] = model
	return k


static func drives(model: String) -> bool:
	return KINDS.has(model)

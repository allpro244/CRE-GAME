# WHOLE BUILDINGS FROM RULES in the city (broadway-and-wall/mason/README.md: what a design is and who draws it).
# The library (mason_gd, class BwMason) draws a block's designed buildings into shared surfaces on Godot's worker
# threads, at three levels of detail. This node holds them for the city:
#   far     every block, always there
#   middle  blocks within reach of the camera, and near  those close to it: drawn as the camera comes, dropped behind it
#   fine    the near level's smallest pieces, only right by the camera and without shadows
# A block that is being drawn again keeps what stands until the new one is whole. Where the library is missing (`on()`
# is false) nothing here runs and world.gd draws every building the way it did before.
extends Node3D

enum {NEAR, MIDDLE, FAR}
# metres from the camera to a block's middle: where near ends and where middle ends, and where the fine pieces end
const REACH := {"low": [170.0, 480.0, 0.0], "medium": [230.0, 620.0, 90.0], "high": [330.0, 900.0, 150.0], "max": [380.0, 1050.0, 170.0],
	"extreme": [440.0, 1200.0, 190.0], "ultra": [520.0, 1400.0, 230.0]}
const AHEAD := 110.0          # drawn this long before it is needed ...
const KEEP := 260.0           # ... and kept this long after
const LENS := 72.0            # the city camera's angle of view, which the distances above are for
const Layers := preload("res://layers.gd")
const LongFrames := preload("res://long_frames.gd")
const FAC := preload("res://facades.gd")
const Bushes := preload("res://bushes.gd")
const PhotoLook := preload("res://photo_look.gd")

var lib: Object = null
var paint: ShaderMaterial
var world: Node3D
var town: Node3D = null       # the city's own, for the Build desk's little world
var blocks := {}              # key -> {list, box, mid (its middle), gen, node, m: [near, middle, far], fine, busy: [..]}
var _done: Array = []         # [key, level, gen, mesh, fine] handed over by the workers
var _lock := Mutex.new()
var _tasks := {}              # task id -> true
var _since := 1.0
var _lens := 1.0
var grain := 1.0              # how wide its picture is beside a screen's (the desk's cards need no more detail than they show)
var _gen := 0                 # every drawing order has a number of its own, so an old one is never taken for the new
var triangles := [0, 0, 0]    # drawn so far, by level (tests)


# Every city, and the Build desk's own little world, has one of these: `city` is the town's, whose lots and paint the
# desk's shares.
func begin(for_world: Node3D, city: Node3D = null) -> void:
	world = for_world
	_photo = PhotoLook.has("tones")
	if city != null:
		town = city
		lib = city.lib
		paint = city.paint
		designs = city.designs
	elif ClassDB.class_exists(&"BwMason"):
		lib = ClassDB.instantiate(&"BwMason")
		paint = ShaderMaterial.new()
		paint.shader = load("res://mason.gdshader")
		var k: PackedVector3Array = lib.kinds()
		k.resize(128)
		paint.set_shader_parameter("kinds", k)
		Bushes.begin(k)
	else: print("MASON is not in this build (addons/mason): the older walls and roofs are drawn")


func on() -> bool:
	return lib != null


# ---------------------------------------------------------------------------------------------------- who gets one
# A lot's building and its rooftop are chosen once, as the town is built, from the lot itself: the same rules answer for
# a building the game puts up later, so nothing changes its looks because it was bought, renovated or drawn again.
var designs := {}             # the designs the library has -> true
var of := {}                  # bbl -> the building that stands there (a dictionary for BwMason.draw)
var roofs := {}               # bbl -> [the rooftops of the town's own building, the same way]
var mine := {}                # bbl -> the building on a lot the game changed (built)
var roofs_now := {}           # bbl -> [its rooftops], on a lot the game changed (crown)

# What a design can stand on: its least width and depth, from how many floors to how many, how many times its least side it
# may be tall, and how deep from the street it is at least. It fills a lot of any length as one block
# (owner, 2026-12-22). (mason/tests/designs.rs builds each one all over its range.)
const FITS := {
	"mainst": [8.9, 1, 4], "saw": [10.4, 1, 4], "prewar": [9.0, 4, 30, 6.0], "tenement": [6.0, 3, 8], "infill": [6.0, 3, 20, 6.0],
	"steps": [9.0, 4, 22, 5.0], "liner": [8.0, 1, 20, 5.5], "precast": [9.0, 3, 30, 6.0],
	"frames": [10.5, 5, 60, 18.0], "rods": [8.5, 6, 90, 21.0], "arches": [9.0, 3, 90, 18.0], "gothic": [9.0, 9, 60, 20.0],
	"lofts": [8.9, 1, 7, 3.0], "ladies": [7.0, 1, 6, 3.0], "manor": [9.0, 3, 30, 6.0],
	"brown": [4.8, 2, 7], "flats": [9.0, 3, 14, 4.5], "mansard": [9.0, 4, 24, 5.0], "shades": [9.0, 4, 40, 6.0],
	"deco": [8.5, 9, 90, 20.0], "stairs": [8.0, 6, 90, 21.0], "stone": [10.0, 7, 90, 21.0, 13.0], "bronze": [9.5, 7, 90, 20.0, 13.0],
	"spiral": [9.5, 12, 80, 17.0], "blades": [9.5, 12, 80, 17.0], "copper": [10.0, 12, 80, 17.0],
	"ripple": [10.0, 12, 80, 17.0],
	"bank": [9.0, 1, 4, 3.0],
	"georgian": [8.0, 3, 36, 8.0],
	"palazzo": [9.0, 5, 50, 8.0],
	"whiteloft": [8.0, 4, 32, 6.0],
	"store": [9.0, 2, 16, 4.0],
	"daylight": [8.0, 1, 14, 4.0],
	"bowed": [7.0, 2, 7, 4.0],
	"townhouse": [6.0, 2, 6, 4.0],
	"concourse": [7.0, 3, 16, 6.0],
	"market": [7.0, 1, 4, 3.0],
	"meat": [7.0, 1, 7, 4.5],
	"flex": [9.0, 1, 5, 3.0],
	"white": [9.0, 5, 40, 7.0],
	"kips": [9.0, 4, 40, 7.0],
	"battery": [10.0, 6, 45, 9.0],
	"eastend": [8.0, 5, 55, 12.0],
	"fitzroy": [8.0, 4, 35, 8.0],
	"laureate": [8.0, 5, 40, 9.0],
	"granite": [9.5, 6, 90, 17.0],
	"pinstripe": [9.5, 6, 90, 17.0],
	"banded": [9.5, 6, 80, 17.0],
	"steelskin": [9.0, 4, 60, 14.0],
	"greenglass": [9.0, 4, 60, 14.0],
	"glassbank": [8.0, 1, 6, 5.0],
	"ludlow": [9.0, 4, 40, 7.0],
	"hudson": [8.0, 2, 35, 6.0],
	"hilton": [8.0, 5, 60, 10.0],
	"parkglass": [8.5, 2, 24, 8.0],
	"whiteframe": [8.5, 3, 24, 6.0],
	"clearglass": [10.0, 8, 80, 17.0],
	"bottle": [8.5, 3, 16, 6.0],
	"greyglass": [8.5, 2, 18, 6.0],
	"marbleslab": [9.5, 5, 60, 14.0],
	"fintower": [10.0, 10, 90, 20.0],
	"bronzeglass": [9.0, 5, 60, 13.0],
	"blueglass": [9.0, 8, 70, 15.0],
	"stripeglass": [9.5, 10, 90, 20.0],
	"radius": [9.5, 4, 80, 18.0], "champagne": [9.5, 4, 80, 18.0], "graphite": [9.5, 4, 80, 18.0], "porcelain": [9.5, 4, 80, 18.0],
	"stonegrid": [9.5, 4, 80, 18.0], "loggia": [9.5, 4, 80, 18.0], "pleats": [9.5, 4, 80, 18.0],
	"castiron": [6.0, 2, 8, 3.0],
	"puck": [7.0, 3, 12, 4.5],
	"chelsea": [7.0, 4, 14, 4.5],
	"tudor": [8.0, 5, 35, 9.0],
	"garment": [8.0, 6, 40, 10.0],
	"ribbon": [9.0, 5, 45, 12.0],
	"pyramid": [10.0, 12, 70, 16.0],
	"rosehill": [8.5, 8, 60, 17.0],
	"corinth": [9.0, 7, 60, 16.0],
	"ford": [8.0, 3, 22, 8.0],
	"basket": [8.0, 6, 60, 12.0],
	"squares": [8.0, 6, 60, 12.0],
	"arched": [9.0, 10, 75, 12.0],
	"franklin": [8.0, 6, 36, 6.0],
	"canal": [7.0, 5, 30, 8.0],
	"speckle": [8.0, 8, 55, 13.0],
	"rounded": [9.0, 7, 55, 10.0],
	"deepgrid": [8.0, 5, 30, 7.0],
	"banker": [9.0, 12, 55, 10.0],
	"lantern": [9.0, 12, 50, 10.0],
	"wallst": [10.0, 18, 85, 14.0],
	"steeple": [9.0, 14, 50, 11.0],
	"tankhouse": [8.0, 10, 42, 11.0],
	"bluetile": [10.0, 8, 60, 16.0], "sunpyre": [12.0, 8, 45, 11.0], "telephone": [14.0, 10, 60, 9.0], "clocktower": [12.0, 12, 55, 15.0], "dome": [12.0, 12, 72, 17.0],
	"sweep": [16.0, 14, 60, 14.0], "pediment": [14.0, 12, 55, 15.0], "cornice": [9.0, 12, 75, 17.0], "octagon": [16.0, 12, 60, 12.0],
}
const ANY := [8.5, 1, 90]
# How narrow a step of a player's own may be, in metres (../../mason fuzz: every design is whole down to it).
const STEP := 6.5
const LONGEST := 190.0        # metres: no lot of the towns is longer
# THE SIGNATURE TOWERS. One stands alone on its lot, upright, and what it leaves of the lot is its plaza: [its least side and
# its most, how many times as long as wide, from how many floors to how many, the least floors for each metre of its middle
# side and the most for each metre of its narrow one (else it is a block, or a needle), the years its kind was built].
const NOW := 9999
const TOWERS := {
	"t_gilt": [18.0, 50.0, 2.0, 18, 100, 0.9, 4.0, 1915, 1945], "t_spire": [19.0, 60.0, 2.5, 20, 100, 0.8, 3.5, 1924, 1955],
	"t_split": [18.0, 55.0, 2.5, 22, 90, 0.7, 3.75, 1972, NOW], "t_granite": [18.0, 55.0, 2.5, 22, 90, 0.7, 3.75, 1928, 1965],
	"t_lattice": [18.0, 55.0, 2.5, 22, 90, 0.7, 3.75, 1990, NOW], "t_bronze": [18.0, 90.0, 3.0, 30, 100, 0.85, 5.0, 2000, NOW],
	"t_shards": [14.0, 60.0, 2.5, 28, 100, 1.0, 4.0, 2000, NOW], "t_woven": [18.0, 50.0, 2.5, 30, 100, 0.85, 4.0, 2000, NOW],
	"t_houses": [14.0, 50.0, 2.6, 28, 90, 1.0, 4.0, 2000, NOW], "t_feather": [15.0, 40.0, 1.7, 45, 110, 1.3, 7.0, 2000, NOW],
	"t_petals": [18.0, 42.0, 2.0, 22, 90, 0.9, 4.0, 1958, 1982], "t_sunburst": [18.0, 55.0, 2.5, 28, 100, 0.85, 3.9, 1928, 1945],
}
const LIVED_IN := ["t_petals", "t_houses"]      # (all balconies: the town gives neither to an office)
# The street levels of a design that have shops (1 to 3), where some have none; the other designs trade on every one.
const SHOPS := {"palazzo": [2], "georgian": [2], "battery": [2, 3], "laureate": [2, 3], "fitzroy": [2, 3], "eastend": [2], "concourse": [2, 3], "townhouse": [2], "bowed": [2], "ludlow": [2, 3], "glassbank": [2], "greenglass": [2], "steelskin": [2], "banded": [2], "pinstripe": [2], "granite": [2], "kips": [2], "white": [2], "daylight": [2], "store": [1, 2], "whiteloft": [2], "hilton": [2], "hudson": [2, 3], "flex": [2], "bank": [2], "saw": [2], "prewar": [2], "tenement": [1, 2], "infill": [2, 3], "steps": [1, 2], "liner": [2], "precast": [2], "frames": [2], "rods": [2], "arches": [2], "gothic": [2],
	"deco": [2], "stairs": [2], "stone": [2], "bronze": [2], "lofts": [2], "ladies": [2], "brown": [2], "manor": [2], "flats": [2], "mansard": [2], "shades": [2, 3],
	"spiral": [2], "blades": [2], "copper": [2], "ripple": [2], "parkglass": [2], "whiteframe": [2], "clearglass": [2], "bottle": [2], "greyglass": [2], "marbleslab": [2], "fintower": [2], "bronzeglass": [2], "blueglass": [2], "stripeglass": [2],
	"radius": [2], "champagne": [2], "graphite": [2], "porcelain": [2], "stonegrid": [2], "loggia": [2], "pleats": [2],
	"castiron": [2, 3], "puck": [2], "chelsea": [2, 3], "tudor": [2], "garment": [2], "ribbon": [2, 3], "pyramid": [2], "rosehill": [2, 3], "corinth": [2, 3], "ford": [2],
	"basket": [2, 3], "squares": [2, 3], "arched": [2, 3], "franklin": [2, 3], "canal": [2, 3], "speckle": [2, 3], "rounded": [2, 3], "deepgrid": [2, 3],
	"banker": [2], "lantern": [2], "wallst": [2], "steeple": [2], "tankhouse": [2],
	"bluetile": [2, 3], "sunpyre": [2, 3], "telephone": [2, 3], "clocktower": [2], "dome": [2], "sweep": [2], "pediment": [2], "cornice": [2], "octagon": [2]}

# How often the town has each finish of a design, one share a finish: brick and stone fill a street, the bold ones stay a surprise.
const COMMON := {
	"infill": [5, 3, 3, 3, 1, 2], "eastend": [3, 3, 3, 3, 2, 1], "battery": [5, 3, 3, 2, 1, 2], "white": [5, 2, 3, 3, 1, 1], "laureate": [5, 3, 2, 3, 2, 1], "fitzroy": [3, 3, 3, 1, 1, 2], "townhouse": [3, 3, 3, 3, 2, 1], "ludlow": [5, 3, 2, 3, 2, 2],
	"manor": [3, 3, 3, 2, 2, 1], "kips": [5, 3, 2, 1, 1, 1], "shades": [4, 3, 2, 2, 2, 1], "market": [3, 3, 3, 2, 1, 2], "meat": [3, 3, 3, 3, 1, 2], "glassbank": [3, 3, 3, 2, 1], "flex": [3, 3, 3, 2, 2, 1], "pinstripe": [5, 3, 2, 2, 1, 1],
	"granite": [3, 3, 3, 2, 2, 1], "steelskin": [5, 2, 3, 3, 1, 1], "greenglass": [3, 3, 3, 2, 2, 1], "bronze": [4, 2, 3, 2, 1, 1], "banded": [3, 3, 3, 2, 2, 2], "hudson": [4, 3, 2, 3, 2, 1], "hilton": [3, 3, 3, 2, 2, 1], "steps": [3, 3, 3, 3, 2, 1],
	"stone": [3, 3, 3, 3, 2, 2], "frames": [4, 3, 2, 2, 1, 1], "arches": [4, 4, 2, 3, 1, 2], "precast": [3, 3, 3, 2, 1, 1], "stairs": [3, 3, 3, 2, 2, 1], "copper": [3, 3, 3, 1, 2, 1], "ripple": [5, 3, 2, 2, 2, 2], "rods": [4, 3, 2, 2, 1, 1],
	"spiral": [3, 3, 3, 2, 2, 1], "blades": [3, 3, 3, 3, 1, 1], "prewar": [5, 3, 2, 3, 2, 2], "tenement": [5, 2, 3, 2, 3, 1], "brown": [4, 4, 2, 4, 2, 1], "palazzo": [5, 3, 2, 3, 2, 1], "whiteloft": [5, 3, 2, 3, 2, 2], "georgian": [5, 3, 2, 2, 3, 2],
	"flats": [5, 3, 3, 3, 2, 1], "mansard": [4, 3, 2, 2, 2, 2], "bowed": [5, 3, 3, 3, 2, 2], "concourse": [5, 3, 2, 3, 1, 1], "mainst": [5, 3, 2, 2, 2, 3], "bank": [5, 3, 2, 3, 2, 1], "store": [4, 3, 3, 3, 2, 2], "deco": [6, 3, 1, 1, 3, 1],
	"gothic": [3, 3, 3, 2, 3, 1], "lofts": [5, 3, 3, 3, 2, 2], "ladies": [4, 2, 3, 3, 2, 1], "daylight": [3, 3, 3, 3, 2, 1], "saw": [3, 3, 3, 2, 2, 2], "liner": [5, 2, 3, 3, 1, 1],
	"t_gilt": [4, 2, 2, 2], "t_spire": [5, 2, 1, 2], "t_lattice": [4, 2, 1, 2], "t_split": [3, 3, 2, 2], "t_granite": [5, 2, 1, 2], "t_bronze": [3, 3, 1, 2], "t_shards": [4, 2, 2, 1], "t_woven": [4, 2, 2, 1], "t_houses": [3, 2, 2, 1], "t_feather": [3, 2, 2, 2], "t_petals": [4, 2, 2, 2], "t_sunburst": [4, 2, 1, 2],
	"parkglass": [4, 3, 2, 2, 2, 2], "whiteframe": [5, 3, 2, 2, 2, 1], "clearglass": [4, 3, 2, 1, 1, 3], "bottle": [3, 3, 3, 2, 2, 2],
	"greyglass": [4, 2, 2, 3, 2, 2], "marbleslab": [4, 3, 2, 2, 2, 1], "fintower": [4, 3, 2, 2, 2, 1], "bronzeglass": [4, 3, 2, 2, 2, 2], "blueglass": [4, 3, 2, 1, 3, 1], "stripeglass": [4, 2, 2, 3, 2, 1],
	"radius": [5, 3, 2, 2, 2, 1], "champagne": [6, 3, 2, 2, 1, 2], "graphite": [6, 3, 2, 2, 2, 1], "porcelain": [5, 3, 2, 2, 2, 1],
	"stonegrid": [5, 3, 2, 2, 2, 1], "loggia": [5, 3, 2, 2, 2, 1], "pleats": [5, 3, 2, 2, 2, 1],
	"castiron": [5, 3, 3, 2, 1, 2], "puck": [5, 3, 3, 3, 1, 1], "chelsea": [5, 3, 3, 2, 2, 1], "tudor": [5, 3, 3, 2, 2, 1], "garment": [5, 3, 3, 2, 2, 1],
	"ribbon": [5, 3, 3, 3, 2, 1], "pyramid": [5, 3, 3, 2, 2, 1], "rosehill": [4, 3, 3, 2, 2, 2], "corinth": [5, 3, 2, 3, 2, 1], "ford": [4, 3, 3, 2, 2, 2],
	"basket": [5, 3, 3, 2, 2, 1], "squares": [4, 3, 3, 2, 2, 1], "arched": [5, 3, 3, 2, 2, 1], "franklin": [5, 3, 3, 2, 2, 1], "canal": [5, 3, 3, 2, 2, 1], "speckle": [5, 3, 3, 2, 2, 1], "rounded": [4, 3, 3, 2, 2, 1], "deepgrid": [5, 3, 3, 2, 2, 1],
	"banker": [5, 3, 3, 2, 2, 1], "lantern": [5, 3, 3, 2, 2, 1], "wallst": [5, 3, 3, 2, 2, 1], "steeple": [5, 3, 3, 2, 2, 1], "tankhouse": [5, 3, 3, 2, 2, 1],
	"bluetile": [5, 2, 3, 2, 2, 1], "sunpyre": [5, 3, 3, 2, 2, 2], "telephone": [4, 2, 2, 4, 3, 1], "clocktower": [4, 3, 3, 2, 1, 2], "dome": [4, 3, 2, 2, 2, 2],
	"sweep": [4, 3, 2, 1, 3, 3], "pediment": [3, 2, 3, 3, 3, 1], "cornice": [4, 2, 3, 3, 1, 3], "octagon": [4, 3, 2, 1, 3, 1],
}

# THE COLOURS OF A SKYLINE (owner, 2026-12-31: first too many red and brown towers, then "worse due to a lack of color"). What
# colour each finish is, by the design's own wall: 0 cream, white or black, 1 buff or tan, 2 red or brown, 3 grey, 4 blue or
# green (test/godot-mason.mjs holds it to the desk's paints).
const TINT := {
	"infill": [2, 3, 0, 1, 0, 0], "eastend": [0, 3, 2, 2, 0, 0], "battery": [2, 1, 2, 3, 2, 0], "white": [0, 3, 1, 2, 4, 0], "laureate": [0, 1, 1, 2, 3, 0], "fitzroy": [4, 2, 0, 0, 3, 1], "townhouse": [2, 1, 0, 2, 0, 2],
	"ludlow": [2, 0, 0, 1, 2, 3], "manor": [3, 2, 1, 0, 2, 4], "kips": [3, 0, 2, 0, 2, 3], "shades": [2, 3, 1, 0, 2, 0], "market": [2, 1, 2, 0, 4, 3], "meat": [2, 0, 2, 1, 0, 2], "glassbank": [3, 2, 0, 0, 2],
	"flex": [2, 1, 3, 0, 0, 0], "pinstripe": [0, 2, 3, 0, 2, 0], "granite": [0, 2, 3, 0, 2, 0], "steelskin": [3, 0, 3, 2, 0, 4], "greenglass": [4, 0, 4, 2, 3, 2], "bronze": [2, 3, 1, 3, 2, 0], "banded": [0, 1, 3, 2, 2, 3],
	"hudson": [2, 2, 3, 1, 0, 3], "hilton": [0, 1, 0, 3, 2, 0], "steps": [2, 3, 1, 0, 2, 0], "stone": [1, 2, 3, 1, 2, 0], "frames": [0, 2, 3, 0, 0, 1], "arches": [0, 2, 3, 1, 0, 2], "precast": [0, 0, 3, 3, 2, 2],
	"stairs": [2, 3, 1, 0, 0, 3], "copper": [2, 0, 3, 0, 0, 2], "ripple": [0, 0, 3, 3, 2, 2], "rods": [3, 2, 3, 0, 4, 1], "spiral": [0, 2, 0, 0, 0, 2], "blades": [3, 2, 0, 0, 2, 4], "prewar": [2, 1, 3, 2, 0, 2],
	"tenement": [2, 1, 2, 0, 2, 3], "brown": [2, 2, 0, 2, 0, 0], "palazzo": [0, 3, 1, 2, 2, 0], "whiteloft": [0, 0, 3, 2, 3, 1], "georgian": [2, 2, 1, 0, 2, 3], "flats": [2, 1, 2, 3, 2, 0], "mansard": [0, 2, 1, 2, 3, 2],
	"bowed": [1, 0, 2, 2, 0, 3], "concourse": [1, 2, 3, 2, 0, 3], "mainst": [2, 1, 2, 0, 4, 2], "bank": [0, 3, 2, 2, 2, 0], "store": [0, 1, 2, 3, 0, 2], "deco": [0, 2, 3, 0, 1, 0], "gothic": [0, 2, 3, 2, 1, 0],
	"lofts": [2, 2, 2, 1, 0, 3], "ladies": [1, 2, 3, 0, 2, 4], "daylight": [3, 0, 0, 2, 3, 3], "saw": [2, 1, 3, 0, 2, 3], "liner": [2, 1, 3, 2, 0, 0], "parkglass": [4, 3, 0, 0, 4, 0], "whiteframe": [0, 2, 0, 1, 3, 2],
	"clearglass": [3, 4, 0, 2, 4, 0], "bottle": [4, 3, 3, 2, 4, 0], "greyglass": [3, 0, 2, 0, 4, 1], "marbleslab": [4, 4, 0, 0, 0, 3], "fintower": [4, 3, 0, 2, 2, 0], "bronzeglass": [2, 2, 0, 3, 0, 2], "blueglass": [4, 3, 0, 2, 4, 4],
	"radius": [4, 4, 2, 4, 0, 4], "champagne": [2, 2, 0, 4, 0, 4], "graphite": [0, 0, 2, 4, 4, 2], "porcelain": [0, 1, 3, 4, 2, 0],
	"stonegrid": [0, 0, 3, 3, 2, 4], "loggia": [0, 0, 1, 4, 2, 3], "pleats": [4, 4, 0, 2, 4, 2],
	"stripeglass": [3, 0, 1, 0, 4, 3], "castiron": [0, 3, 2, 0, 2, 2], "puck": [2, 1, 2, 2, 0, 3], "chelsea": [2, 2, 2, 1, 3, 2], "tudor": [2, 2, 1, 0, 3, 0], "garment": [1, 2, 3, 0, 2, 2], "ribbon": [0, 0, 0, 2, 3, 0],
	"pyramid": [2, 2, 0, 3, 2, 1], "rosehill": [3, 2, 3, 0, 2, 1], "corinth": [1, 2, 0, 3, 2, 0], "ford": [2, 0, 3, 2, 0, 1], "basket": [2, 0, 2, 0, 3, 2], "squares": [0, 1, 3, 2, 3, 2], "arched": [1, 0, 2, 2, 3, 2],
	"franklin": [2, 2, 0, 0, 2, 3], "canal": [2, 2, 0, 0, 0, 0], "speckle": [2, 2, 1, 3, 2, 0], "rounded": [2, 1, 3, 0, 2, 2], "deepgrid": [0, 2, 3, 2, 2, 0], "banker": [3, 0, 3, 0, 1, 2], "lantern": [0, 0, 3, 1, 3, 2],
	"wallst": [0, 3, 0, 0, 3, 2], "steeple": [0, 3, 0, 3, 0, 2], "tankhouse": [0, 3, 0, 0, 3, 2],
	"bluetile": [4, 4, 4, 1, 0, 0], "sunpyre": [1, 2, 2, 1, 2, 4], "telephone": [2, 2, 2, 1, 0, 2], "clocktower": [0, 2, 1, 2, 2, 3], "dome": [1, 2, 2, 2, 0, 3],
	"sweep": [0, 1, 2, 0, 3, 4], "pediment": [2, 2, 1, 4, 1, 0], "cornice": [2, 2, 0, 1, 2, 1], "octagon": [2, 0, 2, 2, 3, 0],
}
# From how many floors, how much of its share a finish of each of these colours keeps: a tall tower is seldom red, and seldom
# grey, and more often buff or glass, so that every part of a skyline has some of each. A low street keeps its red brick.
const MIX := [[30, [1.0, 1.3, 0.45, 0.45, 1.7]], [20, [1.0, 1.3, 0.6, 0.5, 1.7]], [12, [1.0, 1.1, 0.85, 0.7, 1.4]]]
const SKY := 20               # floors: from here the red ones are never brought in only to tell two towers apart


# How often each finish of design `key` comes up on a building of so many floors. A signature tower's are as they stand.
func _shares(key: String, floors: int) -> Array:
	for row in MIX if TINT.has(key) else []:
		if floors >= row[0]: return range(COMMON[key].size()).map(func(i): return COMMON[key][i] * row[1][TINT[key][i]])
	return COMMON[key]


# How much of design `key` is left on that building: one that is nearly all brown brick is seldom so tall.
func _suits(key: String, floors: int) -> float:
	var sum := func(a, b): return a + b
	return float(_shares(key, floors).reduce(sum)) / float(COMMON[key].reduce(sum))


# which of the shares `share` the number `r` (0 to 1) falls in, counted from 1
static func _falls(share: Array, r: float) -> int:
	r *= float(share.reduce(func(a, b): return a + b))
	for i in share.size():
		r -= share[i]
		if r < 0.0: return i + 1
	return share.size()


# The finish of design `key` on a lot. One of the first three is drawn as it was before the others came, and the others take
# their part of the lots after it: so most of a town keeps the colours it had. `later` false: never one of the others.
func _finish(key: String, bbl: String, later := true) -> int:
	var share: Array = COMMON[key]
	var i := _falls(share, 1.0 - world._h(bbl + ":later"))
	return i if later and i > 3 else _falls(share.slice(0, 3), world._h(bbl + ":finish"))


# THE BUILDINGS A CITY IS MADE OF (owner, 2026-12-22: "focus on more typical normal buildings, less crazy modern
# buildings"). For each use the designs that suit it: [from which year to which, from how many floors to how many it looks
# best, how often it comes up beside the others]. The ordinary ones come up most, the bold ones are the exception.
const USUAL := {
	"retail": {
		"mainst": [0, 1950, 1, 3, 5.5], "brown": [0, 1915, 2, 5, 0.1], "ladies": [0, 1915, 2, 3, 0.4], "bank": [1885, 1940, 1, 3, 2.2],
		"store": [1890, 1945, 2, 8, 2.4], "tenement": [1865, 1920, 3, 5, 0.6], "whiteloft": [1890, 1930, 4, 10, 1.0], "meat": [1900, NOW, 1, 4, 1.8],
		"market": [1925, NOW, 1, 3, 2.8], "liner": [1929, 1955, 2, 8, 0.8], "glassbank": [1952, NOW, 1, 4, 1.2], "infill": [1990, NOW, 4, 10, 1.5],
		"ludlow": [1995, NOW, 5, 14, 1.0], "greyglass": [1956, 1988, 2, 5, 0.12],
		"castiron": [0, 1898, 2, 6, 0.9], "puck": [1884, 1915, 4, 9, 0.4],
	},
	"homes": {
		"brown": [0, 1930, 2, 5, 3.0], "ladies": [0, 1925, 2, 4, 1.0], "mainst": [0, 1950, 1, 3, 1.2], "tenement": [1865, 1922, 4, 6, 4.0],
		"flats": [1880, 1940, 3, 9, 1.6], "mansard": [1880, 1932, 5, 18, 0.9], "bowed": [1895, 1932, 2, 5, 2.5], "prewar": [1900, 1950, 6, 22, 4.0],
		"georgian": [1905, 1948, 6, 20, 1.0], "deco": [1925, 1948, 10, 40, 0.8], "concourse": [1928, 1958, 3, 10, 3.0],
		"townhouse": [1946, NOW, 2, 4, 4.0], "market": [1946, NOW, 1, 3, 0.8], "manor": [1946, 1985, 5, 20, 2.0], "white": [1952, 1985, 6, 28, 3.0],
		"shades": [1955, 1995, 5, 24, 2.0], "kips": [1958, 1988, 6, 24, 1.6], "hilton": [1960, 1990, 8, 30, 0.4], "precast": [1962, 1992, 5, 20, 0.6],
		"battery": [1978, NOW, 7, 40, 3.0], "infill": [1985, NOW, 3, 14, 3.5], "laureate": [1995, NOW, 6, 34, 2.2], "ludlow": [1998, NOW, 5, 22, 1.2],
		"eastend": [2000, NOW, 6, 45, 3.0], "fitzroy": [2000, NOW, 5, 20, 1.5], "stone": [1990, NOW, 10, 60, 1.2], "steps": [1995, NOW, 4, 9, 0.7],
		"frames": [1998, NOW, 6, 40, 0.6], "arches": [2002, NOW, 8, 70, 0.5], "bronze": [1958, NOW, 12, 60, 0.3], "copper": [2002, NOW, 14, 60, 0.35],
		"ripple": [2002, NOW, 14, 60, 0.35], "rods": [1998, NOW, 10, 60, 0.3], "spiral": [2002, NOW, 20, 70, 0.2], "blades": [1990, NOW, 20, 70, 0.15],
		"stairs": [1978, NOW, 12, 60, 0.2], "whiteframe": [2002, NOW, 4, 18, 1.1], "bottle": [2004, NOW, 4, 12, 0.7], "bronzeglass": [1970, 1995, 10, 45, 0.6],
		"blueglass": [2000, NOW, 16, 60, 1.1], "stripeglass": [2009, NOW, 22, 75, 0.6],
		"radius": [2006, NOW, 18, 60, 0.35], "champagne": [2010, NOW, 14, 55, 0.5], "porcelain": [2013, NOW, 16, 48, 0.25],
		"stonegrid": [2012, NOW, 12, 36, 0.35], "loggia": [2005, NOW, 12, 60, 1.0],
		"chelsea": [1880, 1912, 5, 12, 0.8], "tudor": [1922, 1942, 8, 30, 1.0], "corinth": [1980, 2003, 12, 50, 0.8], "rosehill": [2014, NOW, 14, 55, 0.9],
		"arched": [2018, NOW, 18, 75, 0.5], "franklin": [2012, NOW, 8, 32, 0.9], "canal": [2012, NOW, 6, 26, 0.8], "speckle": [2010, NOW, 14, 50, 0.9], "rounded": [2012, NOW, 12, 48, 0.8], "deepgrid": [2014, NOW, 7, 24, 0.8],
		"tankhouse": [1922, 1942, 12, 38, 1.5], "steeple": [1922, 1938, 18, 48, 0.5],
		"sunpyre": [1926, 1940, 9, 28, 0.5], "dome": [1984, 2008, 20, 70, 0.7], "cornice": [1988, NOW, 14, 70, 1.1], "octagon": [1963, 1984, 14, 40, 0.3],
	},
	"office": {
		"lofts": [0, 1915, 3, 6, 1.5], "brown": [0, 1915, 2, 5, 0.1], "bank": [0, 1940, 1, 4, 1.0], "palazzo": [1890, 1940, 7, 26, 3.0],
		"whiteloft": [1890, 1932, 5, 16, 2.5], "gothic": [1900, 1936, 11, 40, 1.0], "georgian": [1905, 1945, 6, 16, 0.3], "deco": [1925, 1948, 10, 60, 1.8],
		"liner": [1929, 1952, 3, 12, 0.7], "steelskin": [1950, 1985, 6, 36, 2.2], "greenglass": [1950, 1992, 4, 32, 2.4], "glassbank": [1952, NOW, 1, 6, 1.4],
		"bronze": [1955, NOW, 10, 50, 1.8], "precast": [1960, 1992, 4, 20, 1.0], "kips": [1960, 1985, 5, 16, 0.5], "granite": [1962, NOW, 10, 60, 1.8],
		"pinstripe": [1964, NOW, 12, 60, 2.2], "hudson": [1975, NOW, 3, 18, 2.4], "banded": [1978, 2012, 9, 45, 2.4], "stairs": [1978, NOW, 10, 70, 0.6],
		"blades": [1990, NOW, 20, 80, 0.4], "infill": [1995, NOW, 4, 10, 0.5], "frames": [1995, NOW, 6, 40, 0.5], "ludlow": [1998, NOW, 5, 18, 0.9],
		"rods": [1998, NOW, 8, 60, 0.6], "fitzroy": [2000, NOW, 5, 16, 0.4], "stone": [1990, NOW, 10, 60, 0.3], "arches": [2002, NOW, 8, 70, 0.3],
		"spiral": [2002, NOW, 20, 80, 0.4], "copper": [2002, NOW, 14, 60, 0.25], "parkglass": [1951, 1992, 3, 18, 0.45], "clearglass": [2004, NOW, 14, 60, 1.1],
		"bottle": [2005, NOW, 4, 10, 0.3], "greyglass": [1955, 1988, 2, 13, 0.4], "marbleslab": [1950, 1985, 12, 45, 0.6], "fintower": [2010, NOW, 20, 75, 0.9],
		"bronzeglass": [1970, 1990, 10, 35, 0.2],
		"radius": [2006, NOW, 14, 70, 0.85], "champagne": [2010, NOW, 12, 55, 0.4], "graphite": [2008, NOW, 18, 70, 0.65],
		"porcelain": [2013, NOW, 16, 60, 0.35], "stonegrid": [2012, NOW, 12, 45, 0.6], "pleats": [2016, NOW, 22, 75, 0.3],
		"castiron": [0, 1898, 3, 7, 0.8], "puck": [1884, 1915, 4, 10, 1.0], "garment": [1919, 1942, 9, 34, 1.7], "ribbon": [1946, 1966, 7, 36, 1.6],
		"ford": [1964, 1990, 4, 14, 0.8], "pyramid": [1984, 2005, 20, 60, 0.9],
		"basket": [2015, NOW, 10, 55, 0.8], "squares": [2012, NOW, 12, 55, 0.7], "arched": [2018, NOW, 20, 75, 0.4], "canal": [2012, NOW, 6, 22, 0.5],
		"banker": [1906, 1934, 18, 52, 2.2], "lantern": [1913, 1937, 16, 48, 1.8], "wallst": [1924, 1940, 24, 85, 2.6],
		"bluetile": [1929, 1948, 14, 55, 1.4], "sunpyre": [1924, 1940, 8, 42, 1.6], "telephone": [1924, 1940, 14, 58, 1.9], "clocktower": [1907, 1932, 14, 52, 1.3], "dome": [1984, 2004, 18, 60, 0.5],
		"sweep": [1970, 1990, 16, 58, 1.2], "pediment": [1982, 2004, 16, 52, 1.2], "cornice": [1988, NOW, 14, 60, 0.7], "octagon": [1962, 1985, 16, 58, 1.2],
	},
	"hotel": {
		"mainst": [0, 1930, 1, 3, 0.4], "mansard": [0, 1932, 4, 18, 1.4], "palazzo": [1895, 1940, 7, 22, 1.2], "prewar": [1905, 1948, 6, 20, 1.2],
		"georgian": [1905, 1948, 6, 24, 3.0], "deco": [1925, 1948, 10, 40, 1.0], "liner": [1929, 1962, 2, 9, 1.0], "townhouse": [1946, NOW, 2, 4, 0.8],
		"white": [1952, 1985, 6, 25, 0.6], "steelskin": [1950, 1985, 8, 30, 0.3], "greenglass": [1950, 1992, 6, 28, 0.4], "hilton": [1955, NOW, 8, 45, 2.4],
		"kips": [1958, 1988, 6, 22, 0.6], "granite": [1962, NOW, 12, 50, 0.5], "bronze": [1958, NOW, 10, 50, 0.6], "pinstripe": [1964, NOW, 14, 50, 0.4],
		"battery": [1978, NOW, 7, 32, 0.8], "infill": [1990, NOW, 4, 12, 1.0], "ludlow": [1995, NOW, 5, 28, 3.0], "laureate": [1995, NOW, 6, 30, 1.0],
		"eastend": [2000, NOW, 6, 40, 1.2], "fitzroy": [2000, NOW, 5, 24, 1.2], "stone": [1990, NOW, 10, 60, 0.5], "frames": [1995, NOW, 6, 40, 0.5],
		"arches": [2002, NOW, 8, 70, 0.5], "ripple": [2002, NOW, 14, 60, 0.5], "copper": [2002, NOW, 14, 60, 0.4], "rods": [1998, NOW, 10, 60, 0.3],
		"spiral": [2002, NOW, 20, 70, 0.2], "blades": [1990, NOW, 20, 70, 0.2], "stairs": [1978, NOW, 12, 60, 0.2], "parkglass": [1955, 1990, 6, 18, 0.2],
		"whiteframe": [2004, NOW, 5, 16, 0.4], "clearglass": [2006, NOW, 14, 45, 0.3], "bottle": [2005, NOW, 4, 12, 0.3], "marbleslab": [1955, 1985, 12, 35, 0.2],
		"fintower": [2012, NOW, 20, 50, 0.2], "bronzeglass": [1972, 1998, 10, 40, 0.3], "blueglass": [2002, NOW, 16, 45, 0.4], "stripeglass": [2010, NOW, 22, 60, 0.4],
		"radius": [2006, NOW, 14, 50, 0.4], "champagne": [2010, NOW, 12, 50, 0.6], "graphite": [2008, NOW, 16, 45, 0.2],
		"porcelain": [2013, NOW, 14, 48, 0.35], "stonegrid": [2012, NOW, 12, 35, 0.25], "loggia": [2005, NOW, 12, 45, 0.55], "pleats": [2016, NOW, 22, 60, 0.2],
		"chelsea": [1880, 1912, 5, 12, 1.4], "tudor": [1924, 1942, 10, 32, 0.7], "ribbon": [1948, 1966, 9, 30, 0.2], "corinth": [1982, 2003, 12, 45, 0.25],
		"pyramid": [1986, 2006, 18, 50, 0.25], "rosehill": [2014, NOW, 12, 45, 0.5],
		"arched": [2018, NOW, 18, 60, 0.4], "franklin": [2012, NOW, 8, 28, 0.5],
		"steeple": [1922, 1938, 15, 48, 2], "tankhouse": [1922, 1942, 12, 34, 0.8], "lantern": [1913, 1937, 16, 40, 0.6],
		"bluetile": [1930, 1948, 14, 45, 0.5], "clocktower": [1924, 1936, 14, 40, 0.6], "dome": [1984, 2008, 16, 60, 0.5], "cornice": [1988, NOW, 14, 60, 0.5], "octagon": [1963, 1985, 14, 44, 0.4],
	},
	"industrial": {
		"lofts": [0, 1925, 3, 7, 4.0], "saw": [0, NOW, 1, 3, 2.4], "daylight": [1903, 1990, 2, 9, 2.2], "whiteloft": [1895, 1930, 4, 10, 0.6],
		"liner": [1928, 1950, 4, 12, 0.9], "flex": [1946, NOW, 1, 3, 4.0], "meat": [1946, NOW, 1, 4, 1.2], "hudson": [1975, NOW, 3, 8, 0.8],
		"castiron": [0, 1900, 3, 7, 0.8], "puck": [1882, 1915, 4, 9, 1.0], "garment": [1916, 1942, 6, 14, 0.7],
	},
}
const LATE := 0.1             # how likely a design is after its time, and
const ODD := 0.2              # at a height it is less good at, beside what `USUAL` says

# The wall styles that are still drawn (facades.gd) stand among them: how often a building of each keeps its own.
const KEPT := {"lincoln": 0.5, "beaux": 0.5, "bayard": 0.5, "haughwout": 0.5, "roman": 0.45, "federal": 0.45, "italianate": 0.4, "queenanne": 0.4, "oriel": 0.4,
	"brick": 0.35, "rivercourt": 0.35, "sutton": 0.3, "parksouth": 0.3, "civic": 0.3, "kent": 0.3, "ind1": 0.35}
const KEPT_ELSE := 0.15
const KEPT_TO := 24           # floors: a taller one is always designed

# The design named for a wall style the designs took over (facades.gd RETIRED), for a building saved with it.
const HEIRS := {"strip": "market", "streamline": "liner", "motel": "liner", "flex": "flex", "distribution": "flex", "ind2": "daylight", "ind3": "flex", "ind4": "flex",
	"garden": "townhouse", "podium": "infill", "waffle": "kips", "breuer": "precast", "artdeco": "deco", "gothic": "gothic", "madison": "bronze", "avenue": "steelskin",
	"exchange": "granite", "postmodern": "banded", "parkstone": "stone", "petal": "stone", "recessed": "frames", "terraces": "steps", "screen": "rods", "clinic": "greenglass", "vault": "arches"}


# SHOWY DESIGNS (owner, 2026-12-31). One such building is a sight and ten are wallpaper: how many of each a town has at most,
# the tallest first. All of them are towers: no block under TALL floors gets one.
const FEW := {"banded": 2, "pyramid": 2, "stairs": 2, "spiral": 2, "blades": 2, "copper": 2, "ripple": 2, "rods": 2, "arches": 2, "arched": 2, "basket": 2, "corinth": 2,
	"radius": 4, "champagne": 4, "graphite": 4, "porcelain": 2, "stonegrid": 4, "loggia": 4, "pleats": 2,
	"banker": 4, "lantern": 4, "wallst": 4, "steeple": 4,
	"bluetile": 3, "telephone": 4, "clocktower": 3, "dome": 3, "sweep": 2, "pediment": 2, "octagon": 2}


# The design of a building nobody gave one, on the plot `s` (_plot), or "" where the walls of its style `fam` stay (never
# where `fam` is ""): chosen by the lot among those that suit its use, age and height and fit there, so no design stands on
# every corner.
func pick(cls: String, year: int, floors: int, fam: String, bbl: String, at: Vector2, s: Dictionary) -> String:
	var k := fam.get_slice("#", 0)
	if k != "" and floors <= KEPT_TO and not FAC.RETIRED.has(k) and world._h(bbl + ":mason") < KEPT.get(k, KEPT_ELSE): return ""
	var kinds := _kinds(cls, year, floors, bbl, at, s)
	return "" if kinds.is_empty() else (kinds[0] if floors < TALL else _clearest(kinds, bbl, at, floors))


# Those that suit it, the likeliest first; of the tall ones those the town has the fewest of, the near ones counting most.
func _kinds(cls: String, year: int, floors: int, bbl: String, at: Vector2, s: Dictionary) -> Array:
	var book: Dictionary = USUAL.get(cls, USUAL.homes)
	var all := []
	for d in book:
		var row: Array = book[d]
		if year < int(row[0]) or not designs.has(d) or not _bar(d, s, floors).is_empty() or not _room(d, bbl, floors, s): continue
		if year > int(row[1]) and FEW.has(d) and TOPPED.has(d): continue      # (its few places are for towers of its own years)
		var often: float = row[4] * _suits(d, floors) * (LATE if year > int(row[1]) else 1.0) * (ODD if floors < int(row[2]) or floors > int(row[3]) else 1.0)
		var n := -log(maxf(world._h(bbl + ":" + d), 0.000001))
		if floors >= TALL:
			for other in _twins.get(d, {}):
				if other != bbl: n += minf(1.0, SEEN * floors / maxf(1.0, at.distance_to(_twins[d][other][2])))
		all.append([n / often, d])
	all.sort()
	return all.map(func(a): return a[1])


# The town may have one more of design `key`, and a famous top has the lot for it: one that stands on the middle of a tower
# is lost on a long slab.
const LONG := 2.2
func _room(key: String, bbl: String, floors: int, s: Dictionary) -> bool:
	if not FEW.has(key): return true
	if TOPPED.has(key) and maxf(s.w, s.d) > LONG * minf(s.w, s.d): return false
	return floors >= TALL and _twins.get(key, {}).keys().filter(func(b): return b != bbl).size() < FEW[key]


# A building of the town that stands as it did, though the game has it on its list now: what it is, or {}.
func _town_own(it: Dictionary) -> Dictionary:
	var was: Dictionary = of.get(str(it.bbl), {})
	if was.is_empty() or was.floors != int(it.get("floors", 1)) or was.year != int(it.get("year", 0)): return {}
	return {"key": was.key, "shape": was.shape, "ground": was.ground, "finish": was.finish}


# The design named for the style the player once gave this building, where it has room there, or "".
func _heir(it: Dictionary, fam: String, bbl: String, ring: PackedVector2Array, floors: int, site: PackedVector2Array) -> String:
	if not it.get("design") is Dictionary or str(it.design.get("facade", "")) == "": return ""
	var key: String = HEIRS.get(fam.get_slice("#", 0), "")
	return key if _has_room(key, it, ring, floors, site) else ""


# ---------------------------------------------------------------------------------------------------- no two alike
# A skyline is known by its tall buildings, so no two look the same while another look is free. The town's own are told
# apart as it is planned. Those that go up in a game get their looks as they are begun: a signature tower only while none of
# its kind stands in the town, any other design in the shape and colours whose nearest twin is the farthest away. What the
# player picked stands as picked. What a competitor builds, where and how high is its own business: this settles only what it looks like. The save knows nothing
# of looks, so each campaign's are kept on this computer (BOOKS), and a loaded game shows the towers it was saved with.
const TALL := 12              # floors
const SEEN := 25.0            # metres for each floor: how far off a building is told from another
const ALIKE := 0.3            # and of that, how far off the same shape in other colours still looks like a copy
const TOPPED := ["banker", "lantern", "wallst", "steeple", "gothic", "deco", "clocktower", "dome", "pediment"]            # the designs whose shapes each have a famous top of their own
const BOOKS := "user://looks"
var looks := {}               # bbl -> {key ("" = older walls), shape, finish, floors, asked}: a game's tall buildings
var _twins := {}              # design -> {bbl: [shape, finish, where it stands, floors]}: every tall one, the town's own too
var _book := ""               # the campaign played,
var _kept := {}               # and the look of every tall building it ever had: bbl -> [floors, key, shape, finish]


# world.gd set_dyn: the lots the game changed are other ones now. What still stands keeps its look.
func hand_out(book := "") -> void:
	if lib == null or designs.is_empty(): return
	_forget()
	for bbl in looks.keys():
		var it = world.dyn.get(bbl)
		if book == _book and it is Dictionary and float(it.h) > 0.0 and int(it.floors) == looks[bbl].floors and _wish(it) == looks[bbl].asked: continue
		if _twins.has(looks[bbl].key): _twins[looks[bbl].key].erase(bbl)
		looks.erase(bbl)
	if book != _book:
		_book = book
		var had = JSON.parse_string(FileAccess.get_file_as_string(_page())) if book != "" and FileAccess.file_exists(_page()) else null
		_kept = had if had is Dictionary else {}
	var fresh := []
	for bbl in world.dyn:
		var it: Dictionary = world.dyn[bbl]
		if int(it.get("floors", 0)) < TALL or float(it.h) <= 0.0 or looks.has(bbl): continue
		# (the player's choices first, then what the campaign remembers, then the oldest)
		fresh.append([int(_wish(it) == ""), int(_had(bbl, int(it.floors)).is_empty()), int(it.get("year", 2000)), bbl])
	if fresh.is_empty(): return
	fresh.sort()
	for f in fresh:
		var bbl: String = f[3]
		var it: Dictionary = world.dyn[bbl]
		var site: PackedVector2Array = world._ccw(world._ring2(it.site)) if it.has("site") else PackedVector2Array()
		var ring := _plain_ground(it, site)
		if ring.size() < 3: continue
		var look := _look(it, ring, world._design_fam(it, world._family(str(it.cls), int(it.get("year", 2000)), int(it.floors), 0, bbl, "", float(it.h))), site)
		look.erase("clear")
		looks[bbl] = look.merged({"floors": int(it.floors), "asked": _wish(it)})
		if look.key != "": _note(bbl, look.key, look.shape, look.finish, world._centroid(ring), int(it.floors))
		if f[0] == 1: _kept[bbl] = [int(it.floors), look.key, look.get("shape", 1), look.get("finish", 1)]
	if _book == "": return
	DirAccess.make_dir_recursive_absolute(BOOKS)
	var out := FileAccess.open(_page(), FileAccess.WRITE)
	if out: out.store_string(JSON.stringify(_kept))


func _page() -> String:
	return "%s/%s.json" % [BOOKS, _book.validate_filename()]


# What the campaign remembers of a tall building of `floors` floors on this lot: [floors, key, shape, finish], or [].
func _had(bbl: String, floors: int) -> Array:
	var had = _kept.get(bbl)
	return had if had is Array and had.size() == 4 and int(had[0]) == floors else []


# The design the player chose for it, or "".
static func _wish(it: Dictionary) -> String:
	return "%s:%s:%s" % [it.mason.key, it.mason.get("shape", 1), it.mason.get("finish", 1)] if it.get("mason") is Dictionary and str(it.mason.get("key", "")) != "" else ""


# What a tall building was given. The Build desk's scheme is not on the list yet: it is shown what it would get today.
func _given(it: Dictionary, ring: PackedVector2Array, fam: String, site: PackedVector2Array) -> Dictionary:
	var book: Node3D = self if town == null else town
	var bbl := str(it.bbl)
	if town == null and not looks.has(bbl): hand_out(_book)
	var had: Dictionary = book.looks.get(bbl, {})
	return had if had.get("floors", 0) == int(it.floors) and had.asked == _wish(it) else book._look(it, ring, fam, site)


# The ground that chooses how a building of the game looks: what its floor area was reckoned on. It stands on all of its lot
# (world.gd _footing), and is still the building it was before every one did.
func _plain_ground(it: Dictionary, site: PackedVector2Array) -> PackedVector2Array:
	var lot: PackedVector2Array = site if it.has("site") else world.lot_ring.get(str(it.bbl), PackedVector2Array())
	return world._priced_ground(it, lot) if lot.size() > 2 else lot


func _look(it: Dictionary, ring: PackedVector2Array, fam: String, site: PackedVector2Array) -> Dictionary:
	var bbl := str(it.bbl)
	var floors := int(it.floors)
	var year := int(it.get("year", 2000))
	var own: Dictionary = it.mason if it.get("mason") is Dictionary else {}
	if _has_room(str(own.get("key", "")), it, ring, floors, site):
		return {"key": own.key, "shape": int(own.get("shape", 1)), "finish": int(own.get("finish", 1))}
	if _old_walls(it): return {"key": ""}
	var key := _heir(it, fam, bbl, ring, floors, site)
	var was := _town_own(it) if key == "" else {}
	if not was.is_empty(): return was
	var had := _had(bbl, floors)
	if not had.is_empty() and key in ["", had[1]]:
		if had[1] == "": return {"key": ""}
		if _has_room(had[1], it, ring, floors, site) and (not TOWERS.has(had[1]) or _free(had[1], bbl)):
			return {"key": had[1], "shape": int(had[2]), "finish": int(had[3])}
	var at: Vector2 = world._centroid(ring)
	if key == "": key = _signature(bbl, ring, floors, str(it.cls), year, site)
	if key == "": key = pick(str(it.cls), year, floors, fam, bbl, at, _plot("", bbl, ring, site))
	if key == "": return {"key": ""}
	return _told_apart(key, bbl, at, floors).merged({"key": key})


func _takes(key: String, bbl: String, ring: PackedVector2Array, floors: int, site: PackedVector2Array) -> bool:
	return designs.has(key) and _bar(key, _plot(key, bbl, ring, site, floors), floors).is_empty()


# Design `key` stands on all of the building's lot, or on `ring`, the part its floor area was reckoned on.
func _has_room(key: String, it: Dictionary, ring: PackedVector2Array, floors: int, site: PackedVector2Array) -> bool:
	var bbl := str(it.bbl)
	return designs.has(key) and (_takes(key, bbl, world._footing(it, world.lot_ring.get(bbl, site)), floors, site) or _takes(key, bbl, ring, floors, site))


func _note(bbl: String, key: String, shape: int, finish: int, at: Vector2, floors: int) -> void:
	if not _twins.has(key): _twins[key] = {}
	_twins[key][bbl] = [shape, finish, at, floors]


# The shape and the colours of design `key` on this lot: its own by the lot, or where a twin of that stands within sight the
# first without one, or the one whose twin is the farthest away. `clear` is 1 where no twin is in sight, less the nearer.
# The same tower in other colours is a twin too when it stands close by (ALIKE), and one with a famous top (TOPPED) from as far
# as the top is seen.
func _told_apart(key: String, bbl: String, at: Vector2, floors: int) -> Dictionary:
	var share := _shares(key, floors)
	var shapes: Array = [1] if TOWERS.has(key) else [1, 2, 3]
	var first := [1 if TOWERS.has(key) else 1 + int(world._h(bbl + ":shape") * 3.0), _finish(key, bbl) if share == COMMON[key] else _falls(share, world._h(bbl + ":finish"))]
	var other_colour := 1.0 if TOPPED.has(key) else ALIKE
	var all := []
	for f in range(1, share.size() + 1):
		if floors >= SKY and f != first[1] and TINT.has(key) and TINT[key][f - 1] == 2: continue
		# (its own finish in another shape first, then the others, the common ones sooner)
		for s in shapes: all.append([0.0 if [s, f] == first else world._h("%s:%d:%d" % [bbl, s, f]) if f == first[1] else 1.0 - log(maxf(world._h("%s:%d:%d" % [bbl, s, f]), 0.000001)) / share[f - 1], s, f])
	all.sort()
	var best := first
	var far := -1.0
	for o in all:
		var clear := 1.0
		for other in _twins.get(key, {}):
			var t: Array = _twins[key][other]
			# (of another height it is less of a twin)
			if other != bbl and t[0] == o[1]: clear = minf(clear, at.distance_to(t[2]) / (SEEN * sqrt(maxf(floors, t[3]) * minf(floors, t[3])) * (1.0 if t[1] == o[2] else other_colour)))
		if clear > far:
			far = clear
			best = [o[1], o[2]]
		if clear >= 1.0: break
	return {"shape": best[0], "finish": best[1], "clear": far}


# The first of the designs `kinds` that has a look with no twin in sight, or the one whose twin is the farthest away.
func _clearest(kinds: Array, bbl: String, at: Vector2, floors: int) -> String:
	var best := ""
	var far := -1.0
	for k in kinds:
		var clear: float = _told_apart(k, bbl, at, floors).clear
		if clear > far:
			far = clear
			best = k
		if clear >= 1.0: break
	return best


# The signature tower of a tall building nobody designed, or "": the taller it is the likelier, and only one of its kind in
# the whole town, those the town had from the start among them.
func _signature(bbl: String, ring: PackedVector2Array, floors: int, cls: String, year: int, site: PackedVector2Array) -> String:
	if floors < 20 or world._h(bbl + ":signature") >= (0.75 if floors >= 40 else (0.30 if floors >= 30 else 0.06)): return ""
	var kinds := _of_their_time(cls, year).filter(func(k): return _free(k, bbl))
	kinds.sort_custom(func(a, b): return world._h(bbl + ":" + a) < world._h(bbl + ":" + b))
	for key in kinds:
		if _takes(key, bbl, ring, floors, site): return key
	return ""


# No other building of the town is signature tower `key`, nor was one when the town began.
func _free(key: String, bbl: String) -> bool:
	return not _landmarks.has(key) and _twins.get(key, {}).keys().all(func(b): return b == bbl)


func _of_their_time(cls: String, year: int) -> Array:
	return TOWERS.keys().filter(func(k): return designs.has(k) and year >= int(TOWERS[k][7]) and year <= int(TOWERS[k][8]) and (cls != "office" or not LIVED_IN.has(k)))


# The town's own signature towers, each at most once: its tallest buildings of the right years, a little over half of them.
var _landmarks := {}          # the tower -> the lot it stands on

func _towers(vols: Dictionary) -> void:
	var tall := []
	for bbl in vols:
		var g: Dictionary = vols[bbl][0]
		if int(g.floors) >= 18: tall.append(bbl)
	tall.sort_custom(func(a, b): return [int(vols[a][0].floors), a] > [int(vols[b][0].floors), b])
	for i in tall.size():
		var bbl: String = tall[i]
		var g: Dictionary = vols[bbl][0]
		if i > 0 and world._h(bbl + ":signature") >= 0.6: continue
		await world.breathe("signature towers")
		var kinds := _of_their_time(str(g.cls), int(g.year)).filter(func(k): return not _landmarks.has(k))
		for j in kinds.size():
			var key: String = kinds[(int(world._h(bbl + ":kind") * kinds.size()) + j) % kinds.size()]
			var was := seat(key, bbl, _ground_was(vols[bbl], bbl), int(g.floors))
			if was.is_empty(): continue
			var b := seat(key, bbl, _ground(vols[bbl], bbl), int(g.floors))
			_landmarks[key] = bbl
			_own(bbl, was if b.is_empty() else b, g, was)
			break


# The ground a building of the town covers. Wings round a court and towers side by side on one lot are one block: what lies
# between them is built on too (owner, 2026-12-22: "Make all the dual buildings into one block").
# Where the town was drawn out to its lots (src/godot/fillLots.ts) that is `fill2`, or its own ring.
func _ground(vols: Array, bbl: String) -> PackedVector2Array:
	return vols[0].fill2 if vols[0].has("fill2") else _joined(vols, bbl)


# The ground its plan gave it before that, which chooses how it looks: a building that fills its lot is still the same one.
func _ground_was(vols: Array, bbl: String) -> PackedVector2Array:
	return vols[0].was2 if vols[0].has("was2") else _joined(vols, bbl)


func _joined(vols: Array, bbl: String) -> PackedVector2Array:
	if _single(vols): return vols[0].r2
	var all := PackedVector2Array()
	for v in vols:
		if float(v.base) < 0.5: all.append_array(v.r2)
	var hull := Geometry2D.convex_hull(all)
	hull.remove_at(hull.size() - 1)      # (its first point again)
	var there := Geometry2D.intersect_polygons(hull, world.lot_ring.get(bbl, hull))
	return world._ccw(there[0] if there.size() == 1 else hull)


func _single(vols: Array) -> bool:
	return not vols.any(func(v): return float(v.base) < 0.5 and not Geometry2D.is_point_in_polygon(world._centroid(v.r2), vols[0].r2))


# `was` is where it stood before it was drawn out to its lot: its rooftop goes by that, as its design does.
func _own(bbl: String, b: Dictionary, g: Dictionary, was: Dictionary) -> void:
	b["year"] = int(g.year)
	_cover(bbl, [b], str(g.cls), int(g.year), int(g.floors), float(was.w) * float(was.d), Vector2(was.x, was.y), b.key)
	of[bbl] = b


# The wall style drawn where no design stands: `fam` itself, or for one the designs took over the wall that is left for it.
func wall(fam: String) -> String:
	var k := fam.get_slice("#", 0)
	var left := str(FAC.RETIRED.get(k, k)) if lib != null else k
	if left == k: return fam
	return str(world._alternates.get(left, left)) if "#" in fam else left


# The rooftop a flat-topped building of the town has (mason/src/roofs.rs) and its number, which sets its layout and
# colours: "garden:48213". Most are a city's ordinary roofs, by the building's age and use. A few of the taller homes,
# hotels and offices have one that people use; which kind goes by the block of town it stands in, so two of a kind never
# stand side by side.
const USED := ["garden", "pool", "cafe", "court", "farm"]
const USED_CELL := 48.0       # metres

func rooftop(cls: String, year: int, floors: int, area: float, bbl: String, at: Vector2) -> String:
	var kind := _used(cls, year, floors, area, bbl, at)
	return numbered(kind if kind != "" else _ordinary(cls, year, floors, area), bbl)


# the kind people use, for `part` of those that may have one, or ""
func _used(cls: String, year: int, floors: int, area: float, bbl: String, at: Vector2, part := 1.0) -> String:
	var r: float = world._h(bbl + ":rooftop")
	var share := 0.0
	var can := ["garden", "cafe"]
	match cls:
		"multifamily", "residential", "mixed":
			share = (0.42 if floors >= 8 else 0.20) if year >= 1980 else (0.10 if floors >= 5 else 0.0)
			can = ["garden", "pool", "court", "farm"] if year >= 1980 else ["garden", "farm"]
		"hotel":
			share = 0.5 if floors >= 5 else 0.0
			can = ["pool", "cafe", "garden"]
		"office":
			share = 0.30 if year >= 1985 and floors >= 6 else (0.08 if floors >= 6 else 0.0)
			can = ["garden", "cafe", "court"]
		"retail":
			share = 0.06 if floors <= 3 else 0.12
			can = ["cafe", "farm"]
		"industrial":
			share = 0.05
			can = ["farm"]
	if r < share * part:
		var k: String = USED[posmod(floori(at.x / USED_CELL) + 2 * floori(at.y / USED_CELL), USED.size())]
		if k in can and not (k == "pool" and area < 420.0) and not (k == "court" and area < 700.0): return k
	return ""


static func _ordinary(cls: String, year: int, floors: int, area: float) -> String:
	if cls == "industrial" or (cls == "retail" and area > 900.0): return "works"
	if cls in ["multifamily", "residential"] and floors <= 3: return "home"
	return "old" if year < 1942 else ("mid" if year < 1982 else "late")


# THE ROOFS OF THE PHOTOGRAPHIC LOOK. In two photographs of New York from the air 12 and some 25 wooden water tanks stand in one
# part of the picture; the same part of a grown town had one. Its towers are young by their deeds and wear the fronts of every age,
# so above six floors a roof goes by the front. Every front of before the war has the roof of its time: tar or a silver coat, a
# brick stair house and a tank. So have two in three of the brick and concrete blocks of after it, whose tanks stand in the open as
# often. Glass and metal have none. There are a third as many gardens as in the other look, and none of the mats of sedum that the
# library lays on one young roof in three: from afar they were lawns on a white floor.
const MASONRY := ["white", "manor", "kips", "shades", "ribbon", "ford", "battery", "infill", "ludlow", "laureate", "precast", "rosehill",
	"franklin", "canal", "speckle", "rounded", "corinth", "stone", "sutton", "rivercourt", "kent", "civic", "lincoln", "parksouth"]
const TANKED := 6             # floors: water from the main gets no higher
const TANKS := 0.85           # how many of those old roofs have a tank, where the library finds room for one
const TANK_ROOM := 170.0      # square metres: where it does
const PLANTED := 0.33

# The library leaves tanks and mats to chance: another number of this lot's, until one has what is wanted, or has it not.
func _picky(kind: String, bbl: String, size: Vector2, tank: bool) -> String:
	var n := int(world._h(bbl + ":roofno") * 999983.0)
	if kind == "late" or (kind == "old" and tank and size.x * size.y > TANK_ROOM and world._h(bbl + ":tank") < TANKS):
		for i in 24:      # (a large roof in three parts is without a mat one time in six)
			var r := "%s:%d" % [kind, n + 7919 * i]
			if _shows(r, size, LIDS) if kind == "old" else not _shows(r, size, SEDUM): return r
	return "%s:%d" % [kind, n]


static func _aged(front: String, cls: String, year: int, floors: int, area: float, bbl: String) -> String:
	var kind := _ordinary(cls, year, floors, area)
	if floors <= TANKED or kind == "works" or kind == "old": return kind
	if _until.is_empty():
		for use in USUAL: for d in USUAL[use]: _until[d] = maxi(_until.get(d, 0), USUAL[use][d][1])
		for fam in FAC.FIT: _until[fam] = maxi(_until.get(fam, 0), FAC.FIT[fam][5])
	var style := front.get_slice("#", 0)
	if _until.get(style, NOW) < 1960: return "old"
	# On a low terrace block a mid-century service tower can rise another
	# four floors above the loggias. Keep the modern mechanical roof here.
	if style == "loggia" and floors <= 12: return kind
	var r := (hash(bbl + ":aged") % 1000) / 1000.0
	if style in MASONRY: return "old" if r < (0.65 if kind == "mid" else 0.4) else ("mid" if r < 0.7 else kind)
	return "mid" if r < 0.6 else kind

static var _until := {}       # a design or a wall style -> the last year it was built in


# Does the library put one of these paints on this roof? What it draws for afar says so, in a tenth of a millisecond.
# [roughness, metalness, grain of the paint's row, then its colours]
const LIDS := [Vector3(0.8, 0.0, 0.0), Color8(0x6a, 0x65, 0x5d), Color8(0x77, 0x50, 0x3f)]      # of wooden tanks
const SEDUM := [Vector3(0.95, 0.0, 4.0), Color8(0x6b, 0x76, 0x46)]

func _shows(roof: String, size: Vector2, paints: Array) -> bool:
	if _rows.is_empty(): _rows = lib.kinds()
	var row := 0
	while row < _rows.size() and not _rows[row].is_equal_approx(paints[0]): row += 1
	var h := size * 0.5
	for s in lib.draw([{"key": "roof", "roof": roof, "w": size.x, "d": size.y, "x": 0.0, "y": 0.0, "z": 30.0, "rot": 0.0, "floors": 1, "tone": Color.WHITE,
			"top": 38.0, "quad": PackedVector2Array([-h, Vector2(h.x, -h.y), h, Vector2(-h.x, h.y)])}], FAR):
		for c in paints.slice(1):
			if s.arrays[Mesh.ARRAY_COLOR].has(Color(c, row / 255.0)): return true
	return false

var _rows := PackedVector3Array()


# What lies on the flat roofs of one building (`tops`, the largest first; `pick`: the player's own choice for that one). The look may
# be switched in a running game, and then every roof is asked for again.
var _covered := {}            # lot, or lot + "+" for what the game put there -> [what _choose was told, ...]
var _photo := false           # the look they are for
func _cover(lot: String, tops: Array, cls: String, year: int, floors: int, area: float, at: Vector2, front: String, pick := "") -> void:
	var told := [lot.trim_suffix("+"), tops, cls, year, floors, area, at, front, pick]
	_covered.get_or_add(lot, []).append(told)
	_lay(tops, _choose.callv(told))


func _lay(tops: Array, chosen: PackedStringArray) -> void:
	for i in tops.size(): tops[i]["roof"] = chosen[i]


func _choose(bbl: String, tops: Array, cls: String, year: int, floors: int, area: float, at: Vector2, front: String, pick: String) -> PackedStringArray:
	var out := PackedStringArray()
	for i in tops.size():
		var b: Dictionary = tops[i]
		if i == 0 and pick != "": out.append(pick)
		elif not _photo: out.append(rooftop(cls, year, floors, area, bbl, at) if i == 0 else numbered(_ordinary(cls, year, floors, area), bbl))
		else:
			var size := Vector2.ZERO      # (the library puts it on the first roof that the design leaves free)
			if b.key == "roof": size = Vector2(b.w, b.d)
			elif not b.trays.is_empty(): size = Vector2(b.trays[0][2] - b.trays[0][0], b.trays[0][3] - b.trays[0][1])
			var kind := _used(cls, year, floors, area, bbl, at, PLANTED) if i == 0 else ""
			var tank: bool = i == 0 and floors > TANKED and b.key != "chelsea"      # (a chelsea has other ones from afar than close by)
			out.append(_picky(kind if kind != "" else _aged(front, cls, year, floors, area, bbl), bbl, size, tank))
	return out


# The look was switched: every roof is chosen again. For the largest town that takes 0.36 s, nearly all of it _picky's drawings, so
# it goes a few milliseconds a frame. All the new ones are laid at once, and then every block is drawn again.
var _changing := false
var _to_choose := []          # what _choose was told for the roofs still to come
var _chosen := []             # [tops, their new roofs]
func _change_roofs(most := 3000) -> bool:
	if _photo != PhotoLook.has("tones"):
		_photo = not _photo
		_changing = true
		_to_choose.clear()
		_chosen.clear()
		for lot in _covered: _to_choose.append_array(_covered[lot])
	if not _changing: return false
	var t := Time.get_ticks_usec()
	while not _to_choose.is_empty() and Time.get_ticks_usec() - t < most:
		var told: Array = _to_choose.pop_back()
		_chosen.append([told[1], _choose.callv(told)])
	if not _to_choose.is_empty(): return false
	_changing = false
	for c in _chosen: _lay(c[0], c[1])
	_chosen.clear()
	for key in blocks: _draw_again(key)
	return true


# A building of the game's that is gone is forgotten, and found anew should it come back with an earlier save. Those of the town
# are kept: that save brings them back as they are.
func _forget() -> void:
	for bbl in _found:
		var it = world.dyn.get(bbl)
		if it is Dictionary and float(it.get("h", 0.0)) > 0.0 and not it.has("foldedInto"): continue
		_found[bbl][1] = null
		_covered.erase(bbl + "+")


# `kind` with this lot's own number (its plan, colours, paving, planting); `plan`, from 1, is the player's own choice.
func numbered(kind: String, bbl: String, plan := 0) -> String:
	var n := int(world._h(bbl + ":roofno") * 999983.0)
	return "%s:%d" % [kind, n] if plan < 1 else "%s:%d:%d" % [kind, n, plan - 1]


# a player's pick ("pool", "pool3", "none") as the library reads it
func _picked(roof: String, bbl: String) -> String:
	if roof in ["", "none"]: return roof
	var kind := roof.rstrip("0123456789")
	return numbered(kind, bbl, int(roof.trim_prefix(kind)) if kind != roof else 1)


# its own batch of paint: a little lighter, darker, warmer or cooler than its neighbour of the same design
func _tone(bbl: String) -> Color:
	var v: float = 0.93 + 0.12 * world._h(bbl + ":light")
	var w: float = 0.035 * (world._h(bbl + ":warm") - 0.5)
	return Color(v * (1.0 + w), v, v * (1.0 - w))


# The town's lots, before any building asks which of its sides are streets.
func lots(rings: Dictionary) -> void:
	designs.clear()
	of.clear()
	roofs.clear()
	mine.clear()
	_found.clear()
	roofs_now.clear()
	_covered.clear()
	_photo = PhotoLook.has("tones")
	_changing = false
	_to_choose.clear()
	_chosen.clear()
	looks.clear()
	_twins.clear()
	_book = ""
	_kept = {}
	_landmarks.clear()
	if lib == null: return
	for k in lib.designs(): designs[k] = true
	var ids := PackedStringArray()
	var all := []
	for bbl in rings:
		ids.append(bbl)
		all.append(rings[bbl])
	lib.set_lots(ids, all)


const PAVED := 0.155          # metres: the block's own paving lies at 0.14


const COVERED := 0.58         # the least share of its footprint a design covers: what is left of a wedge is planted
const MAIN := 0.45            # the least of it that its main block covers, where it has legs too
const SHAFT := 0.28           # the same of a signature tower, which has low wings on the rest


# Where design `key` stands on lot `bbl`, whose building may cover `ring`: lib.seat, the same for all but the signature towers.
# A tower of `floors` floors is no wider than its height carries (TOWERS): on a larger lot more of it is wings.
func _plot(key: String, bbl: String, ring: PackedVector2Array, site: PackedVector2Array, floors := 0) -> Dictionary:
	if not TOWERS.has(key): return lib.seat(bbl, ring, 0.15, site)
	return _as_high(key, lib.tower(bbl, ring, 0.15, site, TOWERS[key][1], TOWERS[key][2]), bbl, ring, site, floors)


func _as_high(key: String, s: Dictionary, bbl: String, ring: PackedVector2Array, site: PackedVector2Array, floors: int) -> Dictionary:
	if s.is_empty() or not TOWERS.has(key) or floors < int(TOWERS[key][3]) or _least(key, s) <= floors: return s
	var side: float = floors / float(TOWERS[key][5])
	return lib.tower(bbl, ring, 0.15, site, maxf(side, side * side / minf(s.w, s.d)), TOWERS[key][2])


# The fewest floors of tower `key` on the plot `s`. (It may be a little wider than that where the strip beside it was too
# thin for a wing: mason/src/fit.rs STRIP.)
func _least(key: String, s: Dictionary) -> int:
	return maxi(int(TOWERS[key][3]), ceili((sqrt(s.w * s.d) - 1.4) * float(TOWERS[key][5])))


# THE PLAYER'S OWN STEPS (`it.tiers`, src/godot/dynItems.ts) on the plot `s`, as lib.draw takes them: from the ground up the
# floors to the top of each and its rectangle on the plot. [] for a plain block, null where they are no nest of rectangles.
static func _steps(tiers: Variant, s: Dictionary, floors: int) -> Variant:
	if not tiers is Array or tiers.size() < 2 or s.is_empty(): return []
	var storey: float = float(tiers[-1].top) / floors
	var on_plot := Transform2D(s.rot, Vector2(s.x, s.y)).affine_inverse()
	var last := Rect2(-s.w * 0.5, -s.d * 0.5, s.w, s.d)
	var from := 0.0
	var out := []
	for t in tiers:
		if absf(float(t.base) - from) > 0.1: return null      # (it stands beside another)
		from = float(t.top)
		var r := last
		if t.has("inset"): r = Rect2(-s.w * 0.5, -s.d * 0.5, s.w, s.d).grow(-float(t.inset))
		elif not out.is_empty():
			var ring := PackedVector2Array(t.ring.map(func(p): return on_plot * Vector2(p[0], p[1])))
			var all := Rect2(ring[0], Vector2.ZERO)
			var area := 0.0
			for i in ring.size():
				all = all.expand(ring[i])
				area += ring[i - 1].cross(ring[i]) * 0.5
			if absf(area) < 0.86 * all.get_area(): return null
			r = last.intersection(all)
		if out.is_empty() or maxf(last.size.x - r.size.x, last.size.y - r.size.y) > 0.6:
			out.append(PackedFloat64Array([0.0, r.position.x, r.position.y, r.end.x, r.end.y]))
			last = r
		var top: PackedFloat64Array = out[-1]
		top[0] = roundf(from / storey)
		out[-1] = top
	return out if out.size() > 1 else []


# What keeps design `key` with `floors` floors and the player's own `steps` off the plot `s`, or [] where it fits, for the
# Build desk (src/godot/masonDesign.ts Bar): ["from" or "to", floors], ["width", "deep" or "large", metres], ["shape", 0]
# or ["steps", 0].
func _bar(key: String, s: Dictionary, floors: int, steps: Variant = []) -> Array:
	var tower: Array = TOWERS.get(key, [])
	var fit: Array = [tower[0], tower[3], tower[4]] if not tower.is_empty() else FITS.get(key, ANY)
	# (a tower the lot has no room for says so before it asks for floors)
	if not tower.is_empty() and not s.is_empty():
		var low := _least(key, s)
		var high := mini(int(fit[2]), floori(minf(s.w, s.d) * tower[6]))
		if minf(s.w, s.d) < tower[0]: return ["width", tower[0]]
		if s.fill < SHAFT or s.fill + s.legs < COVERED: return ["large", tower[1]] if maxf(s.w, s.d) > tower[1] - 0.5 else ["shape", 0]
		if high < low: return ["to", 0]
		return ["from", low] if floors < low else (["to", high] if floors > high else [])
	if floors < int(fit[1]): return ["from", int(fit[1])]
	if floors > int(fit[2]): return ["to", int(fit[2])]
	if s.is_empty(): return ["shape", 0]
	var least := minf(s.w, s.d)
	if s.fill < MAIN or s.fill + s.legs < COVERED: return ["shape", 0]
	if maxf(s.w, s.d) > LONGEST: return ["large", LONGEST]
	if least < fit[0]: return ["width", fit[0]]
	if fit.size() > 4 and s.d < fit[4]: return ["deep", fit[4]]
	if fit.size() > 3 and floors * 3.6 > least * float(fit[3]): return ["to", floori(least * float(fit[3]) / 3.6)]
	return [] if steps != null and steps.all(func(t): return minf(t[3] - t[1], t[4] - t[2]) > STEP) else ["steps", 0]


# The designs and signature towers that stand on a lot at this height, in these steps (`tiers`: _steps) ("fits": their
# keys), and what is in the way of the others ("bars": key -> _bar).
func fitting(bbl: String, ring: PackedVector2Array, floors: int, site := PackedVector2Array(), tiers: Variant = null) -> Dictionary:
	var out := {"fits": [], "bars": {}}
	if not on(): return out
	var asked := hash([bbl, ring, site])
	if _asked != asked:
		_asked = asked
		var plain: Dictionary = lib.seat(bbl, ring, 0.15, site)      # (one plot for every plain design)
		for k in FITS: _plots[k] = plain
		for k in TOWERS: _plots[k] = _plot(k, bbl, ring, site)
	for k in _plots:
		if not designs.has(k): continue
		var s := _as_high(k, _plots[k], bbl, ring, site, floors)
		var bar := _bar(k, s, floors, _steps(tiers, s, floors))
		if bar.is_empty(): out.fits.append(k)
		else: out.bars[k] = bar
	return out

var _asked := 0        # the lot last asked for (the desk asks again for every floor)
var _plots := {}       # and where each of them stands on it


# Design `key` on lot `bbl`, whose building may cover `ring`: its dictionary, or {} when it does not fit there.
# `site` is the outline of a site put together from several lots, `tiers` the player's own steps (_steps).
func seat(key: String, bbl: String, ring: PackedVector2Array, floors: int, picks := {}, site := PackedVector2Array(), tiers: Variant = null) -> Dictionary:
	return _set_down(key, bbl, _plot(key, bbl, ring, site, floors), floors, picks, tiers) if on() and designs.has(key) else {}


func _set_down(key: String, bbl: String, s: Dictionary, floors: int, picks: Dictionary, tiers: Variant = null) -> Dictionary:
	var steps: Variant = _steps(tiers, s, floors)
	if not _bar(key, s, floors, steps).is_empty(): return {}
	var out := {"key": key, "w": s.w, "d": s.d, "x": s.x, "y": s.y, "rot": s.rot, "quad": s.quad, "corner": s.corner, "floors": floors, "tone": _tone(bbl), "wings": s.wings, "yards": s.rest}
	for part in ["shape", "ground", "finish"]:
		if TOWERS.has(key) and part != "finish": out[part] = 1      # (a signature tower has one shape and one street level)
		else: out[part] = int(picks[part]) if picks.has(part) else _finish(key, bbl) if part == "finish" else 1 + int(world._h(bbl + ":" + part) * 3.0)
	out["roof"] = str(picks.get("roof", "")).replace("none", "")
	if not steps.is_empty(): out["steps"] = steps
	if stepped: out["stepped"] = 1
	var size: Dictionary = lib.measure(out)
	out["z"] = PAVED - float(size.get("pave", 0.0))              # its own paving just over the block's
	out["h"] = float(size.get("top", float(out.floors) * 3.6))   # its highest point
	out["wings"] = _legs(out, size.get("wings", PackedFloat32Array()))      # the legs of an odd lot it stands on too, each with its height
	out["trays"] = size.get("roofs", [])                         # its free roofs, in its own metres,
	out["eaves"] = float(size.get("eaves", 0.0))                 # or the height of the one it finishes itself
	out["doors"] = size.get("doors", PackedVector2Array())       # and its doors, the main one first,
	out["boards"] = size.get("boards", [])                       # and the boards over its shops [x, y, z, face, w, h]
	if size.has("masses"):
		out["masses"] = size.masses                              # how it steps back [corners in the town, height],
		out["walls"] = size.walls                                # and the colour of its walls, with the share of them that is glass
	return out


# What it adds to the reflections' map (world.gd ReflectionField): its plan from above, [ring, height]. The light in the streets
# (atmosphere.gd, Max and up) wants more: how it steps back, and the colour its walls have from afar, which is their paint and
# the dark of their windows by their share. The windows go with it where the glass across the street shows them (from High up).
static var stepped := false
static var windowed := false
func field(b: Dictionary) -> Array:
	var seen: Dictionary = {} if not stepped else b if b.has("masses") else lib.measure(b.merged({"stepped": 1}))
	if seen.get("masses", []).is_empty():
		if b.has("steps"): return b.steps.map(func(t): return [t[0], t[2], UNSEEN, _windows(0.4, t[0])])
		return parts(b).map(func(p): return [p[0], p[1], UNSEEN, _windows(0.4, p[0])])
	var c: Color = seen.walls
	var glazed := c.a
	c = Color(c.r, c.g, c.b).lerp(Color(0.075, 0.09, 0.1), c.a)
	var out := []
	for m in seen.masses: out.append([m[0], float(m[1]), c, _windows(glazed, m[0])])
	for w in b.get("wings", []): out.append([w.quad, float(w.h), c, _windows(glazed, w.quad)])
	return out


const UNSEEN := Color(0.25, 0.23, 0.21)      # (the colour world.gd ReflectionField gives a plate that brings none)

# Which way its walls run and how its windows lie on them, for the glass of the photographic look (glass_look.gdshaderinc).
# Their height is given as a tenth of itself: by that the other look knows a design's and leaves it out, as it never had them.
static func _windows(glazed: float, ring: PackedVector2Array) -> Color:
	if not windowed: return Color.TRANSPARENT
	var share := clampf(glazed, 0.06, 0.88)
	var wide := clampf(sqrt(share), 0.4, 0.94)
	return load("res://world.gd").ReflectionField.bay_grid(ring, {"bay": 3.2, "ww": wide, "wh": share / wide * 0.1})


# The designed building that stands on a lot now, or {}.
func stands(bbl: String) -> Dictionary:
	if not world.dyn.has(bbl): return of.get(bbl, {})
	return mine.get(bbl, {}) if float(world.dyn[bbl].get("h", 0.0)) > 0.0 else {}


# The upper edge of the design on a lot, for the gold line of a player's own (lot_marks.gd): runs of points in the city's
# own metres. Kept, as it is asked for every month.
var _edges := {}

func edge(b: Dictionary, bbl: String) -> Array:
	var was: Array = _edges.get(bbl, [])
	if was.is_empty() or was[0] != b:
		was = [b, lib.crest(b)]
		_edges[bbl] = was
	return was[1]


# The rooftops of the library's on a lot now, where the old walls stand under them.
func tops(bbl: String) -> Array:
	return roofs_now.get(bbl, []) if world.dyn.has(bbl) else roofs.get(bbl, [])


func topped(bbl: String) -> bool:
	return not tops(bbl).is_empty() or not stands(bbl).is_empty()


# A number that changes when a changed lot gets, moves or loses its rooftop (shell.gd _blocks_stand).
func tops_now() -> int:
	var n := 0
	for bbl in roofs_now:
		for r in roofs_now[bbl]: n += hash([bbl, r.z])
	return n


# The legs of building `b` that are built on (mason/src/wing.rs), with how high each is: `tops`, its own metres. One its main
# block stands too far from is a garden as before.
static func _legs(b: Dictionary, tops: PackedFloat32Array) -> Array:
	var legs := []
	var free: Array = b.yards.duplicate()
	for i in b.wings.size():
		var w: Dictionary = b.wings[i]
		if tops[i] > 0.0: legs.append({"quad": w.quad, "front": w.front, "h": tops[i]})
		else: free.append(w.quad)
	b["yards"] = free
	return legs


# A building's plan from above: its main block and its legs, [[four corners, height], ...], the main block first.
static func parts(b: Dictionary) -> Array:
	var wings: Array = b.get("wings", [])
	return [[_ring(b), float(b.get("h", 0.0))]] + wings.map(func(w: Dictionary) -> Array: return [w.quad, float(w.h)])


# a point of a design (its own metres from its middle) in the town, bent as mason/src/out.rs Place::stand bends it
static func spot(b: Dictionary, p: Vector2) -> Vector2:
	var s: float = p.x / b.w + 0.5
	var t: float = p.y / b.d + 0.5
	return b.quad[0] * (1.0 - s) * (1.0 - t) + b.quad[1] * s * (1.0 - t) + b.quad[2] * s * t + b.quad[3] * (1.0 - s) * t


# Its doors in the town, the main one first: [the middle of the threshold, which way the street runs there]. The middle of
# its front where the design names none.
static func doors(b: Dictionary) -> Array:
	var front: Vector2 = (b.quad[1] - b.quad[0]).normalized()
	if b.doors.is_empty(): return [[(b.quad[0] + b.quad[1]) * 0.5, front]]
	return Array(b.doors).map(func(p):
		var side: bool = b.corner and b.w * 0.5 - p.x < p.y + b.d * 0.5
		return [spot(b, p), (b.quad[2] - b.quad[1]).normalized() if side else front])


# The boards over its shops in the town: [middle, height, the way it looks, width, height of the board].
static func boards(b: Dictionary) -> Array:
	return b.boards.map(func(o):
		var at := Vector2(o[0], o[1])
		var along := Vector2(-sin(o[3]), cos(o[3])) * 0.25
		var t := (spot(b, at + along) - spot(b, at - along)).normalized()
		return [spot(b, at), float(b.z) + o[2], Vector2(t.y, -t.x), o[4], o[5]])


# The rooftop on a flat roof at height `top`, [] where none fits: one piece on a roof with four corners, up to three on an
# L or a U, the largest first. _cover says what goes on them.
func dress(bbl: String, ring: PackedVector2Array, top: float) -> Array:
	var out := []
	if lib == null or ring.size() < 3: return out
	var fill := 0.0
	for s in lib.seats(bbl, ring, 0.7, 3):   # (inside the parapet)
		if minf(s.w, s.d) < 5.5: continue
		fill += s.fill
		out.append({"key": "roof", "w": s.w, "d": s.d, "x": s.x, "y": s.y, "z": top + 0.02, "rot": s.rot, "quad": s.quad, "floors": 1,
			"roof": "", "tone": _tone(bbl), "top": top + 8.0})
	return out if fill > 0.35 else []


# world.gd _roof_kit: this flat roof gets a rooftop of the library's in place of the old kit
func top(bbl: String, ring: PackedVector2Array, z: float, cls: String, year: int, floors: int, front: String) -> bool:
	if lib == null or bbl == "": return false
	var r := dress(bbl, ring, z)
	if r.is_empty(): return false
	_cover(bbl, r, cls, year, floors, world._area(ring), world._centroid(ring), front)
	if not roofs.has(bbl): roofs[bbl] = []
	roofs[bbl].append_array(r)
	return true


func has_top(bbl: String, z: float) -> bool:
	for r in tops(bbl):
		if absf(float(r.z) - z) < 0.1: return true
	return false


# world.gd _cell_volume: what the library draws for a volume of the town goes to `whole`, the list of the cell being
# built, and its roof to the reflections' map (`plates`, or null). True when the library draws the volume's walls too.
func stock(b: Dictionary, whole: Array, plates) -> bool:
	var bbl := str(b.bbl)
	if of.has(bbl):
		if float(b.base) < 0.5 and not whole.has(of[bbl]):
			whole.append(of[bbl])
			if plates is Array: plates.append(of[bbl])
		return true
	for r in roofs.get(bbl, []):
		var off := absf(float(r.z) - float(b.height))
		if (off < 0.1 or (off < 6.0 and int(b.roof) == 1)) and not whole.has(r): whole.append(r)      # (a set-back top may lie lower)
	return false


# A LOT THE GAME CHANGED (a dyn item: src/godot/dynItems.ts). Its building, where a design draws it: the one the player
# picked (`it.mason`), or for a building nobody designed the one a building of the town like it has (`fam`, its wall
# style). {} where the old walls stand.
func built(it: Dictionary, ring: PackedVector2Array, fam: String) -> Dictionary:
	var bbl := str(it.bbl)
	mine.erase(bbl)
	roofs_now.erase(bbl)
	if lib == null: return {}
	var asked := it.duplicate()
	for k in PROGRESS: asked.erase(k)
	var had: Array = _found.get(bbl, [])
	if town != null or had.is_empty() or had[1] != asked or had[2] != ring or had[3] != fam or had[4] != looks.get(bbl):
		had = [_building(it, ring, fam), asked, ring, fam, looks.get(bbl), INF, []]
		_found[bbl] = had
	if not had[0].is_empty(): mine[bbl] = had[0]
	return had[0]


# What `built` found for a lot and what it was told, kept until it is told something else: every site asks each month, and every
# lot of the game when its block is drawn again, and only how far the work is has changed.
const PROGRESS := ["cons", "prog", "stopped", "fresh"]
var _found := {}              # lot -> [its building, the item, its ring, the wall style, its look, the height of its floors, its floors]

# the floors (`tiers`) of the building `built` last found for a lot
func floors_of(bbl: String, h: float) -> Array:
	var had: Array = _found[bbl]
	if had[5] != h:
		had[5] = h
		had[6] = tiers(had[0], h)
	return had[6]


func _building(it: Dictionary, ring: PackedVector2Array, fam: String) -> Dictionary:
	var bbl := str(it.bbl)
	var own: Dictionary = it.mason if it.get("mason") is Dictionary else {}
	var floors := int(it.get("floors", 1))
	var key := str(own.get("key", ""))
	var picks := own.duplicate()
	var site: PackedVector2Array = world.lot_ring[bbl] if it.has("site") else PackedVector2Array()
	var plain := _plain_ground(it, site)
	if key == "":
		if _old_walls(it): return {}
		var look := {}
		if floors >= TALL: look = _given(it, plain, fam, site)
		else:
			look = {"key": _heir(it, fam, bbl, plain, floors, site)}
			if look.key == "": look = _town_own(it)
			if look.is_empty(): look = {"key": pick(str(it.cls), int(it.get("year", 2000)), floors, fam, bbl, world._centroid(plain), _plot("", bbl, plain, site))}
		key = look.key
		# (a save doesn't say what it looks like, so it keeps the colours it had when there were three)
		if key != "": picks["finish"] = _finish(key, bbl, false)
		for part in ["shape", "ground", "finish"]:
			if look.has(part): picks[part] = look[part]
	picks["roof"] = _picked(str(own.get("roof", "")), bbl)
	var b := _seat_mine(key, it, ring, picks, site)
	if b.is_empty(): b = _seat_mine(key, it, plain, picks, site)
	_covered.erase(bbl + "+")
	if not b.is_empty() and picks.roof == "": _cover(bbl + "+", [b], str(it.cls), int(it.get("year", 2000)), floors, world._area(plain), world._centroid(plain), key)
	if b.is_empty() and str(own.get("key", "")) != "":
		# (the player's design has no room here: the street's choice stands, as the Build desk says)
		var street_s := it.duplicate()
		street_s["mason"] = {"roof": own.get("roof", "")}
		return _building(street_s, ring, fam)
	return b


func _seat_mine(key: String, it: Dictionary, ring: PackedVector2Array, picks: Dictionary, site: PackedVector2Array) -> Dictionary:
	if key == "": return {}
	var bbl := str(it.bbl)
	# (nobody chose its street level: one with shops or without, as its plan has it)
	if not picks.has("ground") and it.has("shops"): picks = picks.merged({"ground": street(key, bool(it.shops), bbl)})
	return seat(key, bbl, ring, int(it.get("floors", 1)), picks, site, it.get("tiers"))


# a street level of design `key` with shops, or without, by the lot
func street(key: String, shops: bool, bbl: String) -> int:
	var all: Array = SHOPS.get(key, [1, 2, 3])
	if not shops and all.size() < 3: all = [1, 2, 3].filter(func(g): return not SHOPS[key].has(g))
	return all[mini(int(world._h(bbl + ":ground") * all.size()), all.size() - 1)]


# What stands on a lot the game changed, for the Build desk's page (src/godot/masonDesign.ts Stands): a design with its
# options and its largest open roof in metres (none where it finishes every roof itself), or the wall style `fam`.
func shown(bbl: String, fam: String) -> Dictionary:
	var b: Dictionary = mine.get(bbl, {})
	if b.is_empty(): return {"wall": fam}
	var out := {"key": b.key, "shape": b.shape, "ground": b.ground, "finish": b.finish}
	var most := 0.0
	for r in b.trays:
		var w: float = r[2] - r[0]
		var d: float = r[3] - r[1]
		if w * d > most:
			most = w * d
			out["tray"] = [snappedf(w, 0.1), snappedf(d, 0.1)]
	return out


# Walls of the old kind, by the player's own design.
static func _old_walls(it: Dictionary) -> bool:
	return it.get("sig") is Dictionary or it.get("tiers") is Array or _reworked(it.get("design")) or _named(it.get("design"))


# the parts of an older design that belong to its own walls: such a building keeps them
static func _reworked(d) -> bool:
	return d is Dictionary and d.keys().any(func(k): return k != "facade")


# walls the player picked by name, of a style the game still draws: they stand as picked (one the designs took over goes to
# the design that did)
static func _named(d) -> bool:
	var fam := str(d.get("facade", "")).get_slice("#", 0) if d is Dictionary else ""
	return fam != "" and not FAC.RETIRED.has(fam)


# The rooftop of such a lot where the old walls stand, on its highest flat roof: the player's pick (`it.mason.roof`), or
# what a building of the town like it has. Before the walls are drawn: their roof leaves room for it (has_top). Nothing on
# a lot that was cleared.
func crown(it: Dictionary, ring: PackedVector2Array, z: float, any: bool, front: String) -> Array:
	if lib == null or z < 2.0: return []
	var bbl := str(it.bbl)
	var own: Dictionary = it.mason if it.get("mason") is Dictionary else {}
	var recipe := _picked(str(own.get("roof", "")), bbl)
	_covered.erase(bbl + "+")
	if recipe == "none" or (recipe == "" and not any): return []
	var r := dress(bbl, ring, z)
	if r.is_empty(): return r
	_cover(bbl + "+", r, str(it.cls), int(it.get("year", 2000)), int(it.get("floors", 1)), world._area(ring), world._centroid(ring), front, recipe)
	roofs_now[bbl] = r
	return r


# Its floors from the ground up as world.gd has a form's tiers: [ring, from, to] in metres of the game's storeys.
func tiers(b: Dictionary, h: float) -> Array:
	var out := []
	var storey: float = h / float(b.floors)
	var all: Array = lib.plates(b, height(b) / float(b.floors))
	var last: int = all.size() - 1 - all.filter(func(p): return p.leg).size()
	for i in all.size():
		var p: Dictionary = all[i]
		# (the first reaches the ground, the last the top; the legs of an odd lot come after them)
		out.append([world._ccw(p.ring), 0.0 if i == 0 else float(p.from) * storey, h if i == last else float(p.to) * storey])
	return out


# metres to its highest floor's roof
func height(b: Dictionary) -> float:
	if float(b.get("eaves", 0.0)) > 0.0: return b.eaves
	var z := 0.0
	for r in b.trays: z = maxf(z, r[4])
	return float(b.h) if z <= 0.0 else maxf(z, minf(float(b.h), float(b.floors) * 3.55))


# world.gd _job_site: the walls of a building going up, as far as `up` of `h` metres
func rising(b: Dictionary, up: float, h: float) -> Dictionary:
	var part := b.duplicate()
	part["upto"] = height(b) * up / h
	part["roof"] = ""
	return part


static func _ring(b: Dictionary) -> PackedVector2Array:
	if b.has("quad"): return b.quad
	var f := Transform2D(b.rot, Vector2(b.x, b.y))
	var h := Vector2(b.w, b.d) * 0.5
	return PackedVector2Array([f * -h, f * Vector2(h.x, -h.y), f * h, f * Vector2(-h.x, h.y)])


func _seat_town(key: String, bbl: String, g: Dictionary, s: Dictionary, wide: Dictionary) -> Dictionary:
	if key == "": return {}
	var picks := {"ground": street(key, true, bbl)} if str(g.cls) == "retail" else {}
	var tall: bool = int(g.floors) >= TALL
	if tall: picks.merge(_told_apart(key, bbl, Vector2(s.x, s.y), int(g.floors)))
	var b := _set_down(key, bbl, wide, int(g.floors), picks)
	if b.is_empty(): b = _set_down(key, bbl, s, int(g.floors), picks)
	if tall and not b.is_empty(): _note(bbl, key, b.shape, b.finish, Vector2(s.x, s.y), int(g.floors))
	return b


# The generated town: `vols` is every lot's volumes (world.gd P.buildings, with their rings), lowest first.
# Where a plain design stands on each of these lots (_plot): a third of a millisecond for each, so on every core at once.
const SEATS_A_TURN := 32

func _seats(ids: Array, rings: Array) -> Array:
	var out := []
	out.resize(ids.size())
	if ids.is_empty(): return out
	_seat_some(0, ids, rings, out)       # (here first: threads that run a line for the first time together can fail in it, flow.gd _work)
	var turns := ceili(float(ids.size()) / SEATS_A_TURN)
	if turns < 2: return out
	var id := WorkerThreadPool.add_group_task(func(i): _seat_some(i + 1, ids, rings, out), turns - 1, -1, true, "where the town's designs stand")
	while world.slice_ms > 0.0 and world.at_home() and not WorkerThreadPool.is_group_task_completed(id): await world.get_tree().process_frame
	WorkerThreadPool.wait_for_group_task_completion(id)
	return out


func _seat_some(turn: int, ids: Array, rings: Array, out: Array) -> void:
	for i in range(turn * SEATS_A_TURN, mini((turn + 1) * SEATS_A_TURN, ids.size())):
		out[i] = lib.seat(ids[i], rings[i], 0.15, PackedVector2Array())


func plan(vols: Dictionary) -> void:
	if lib == null or designs.is_empty(): return
	await _towers(vols)
	# (the tall ones first, from the top down: what a skyline has few of goes to the towers that make it)
	var ids := vols.keys().filter(func(b): return not of.has(b))
	var high := ids.filter(func(b): return int(vols[b][0].floors) >= TALL)
	high.sort_custom(func(a, b): return [int(vols[a][0].floors), a] > [int(vols[b][0].floors), b])
	ids = high + ids.filter(func(b): return int(vols[b][0].floors) < TALL)
	var rings := ids.map(func(b): return _ground_was(vols[b], b))
	var seats := await _seats(ids, rings)
	var wide := await _seats(ids, ids.map(func(b): return _ground(vols[b], b)))
	for i in ids.size():
		var bbl: String = ids[i]
		await world.breathe("designs")
		var g: Dictionary = vols[bbl][0]
		var top := 0.0
		for v in vols[bbl]: top = maxf(top, float(v.height))
		var fam: String = world._stock_family(str(g.cls), int(g.year), int(g.floors), int(g.tone), bbl, "", top)
		var ring: PackedVector2Array = rings[i]
		var s: Dictionary = seats[i]
		var b := _seat_town(pick(str(g.cls), int(g.year), int(g.floors), fam if _single(vols[bbl]) else "", bbl, world._centroid(ring), s), bbl, g, s, wide[i])
		if b.is_empty():
			var left := wall(fam)
			if left != fam: world._block_families[bbl] = left
			continue
		_own(bbl, b, g, s)


# The lower roofs of a stepped building: the open part beside what stands on them, once it is large enough to use.
func decks(vols: Dictionary) -> void:
	if lib == null: return
	for bbl in vols:
		if vols[bbl].size() < 2 or of.has(bbl): continue
		await world.breathe("lower roofs")
		for v in vols[bbl]:
			if int(v.roof) == 1: continue
			var open := [v.r2]
			for u in vols[bbl]:
				if is_same(u, v) or float(u.height) < float(v.height) + 1.0 or float(u.base) > float(v.height) + 0.6: continue
				var left := []
				for p in open: left.append_array(Geometry2D.clip_polygons(p, u.r2))
				open = left
			# (a tower in the middle of its base leaves a ring, which has no room for much)
			if open.is_empty() or open.any(func(p): return Geometry2D.is_polygon_clockwise(p)): continue
			open.sort_custom(func(a, c): return world._area(a) > world._area(c))
			if world._area(open[0]) > 120.0: top(bbl, open[0], float(v.height), str(v.cls), int(v.year), int(v.floors), world._stock_family(str(v.cls), int(v.year), int(v.floors), int(v.tone), bbl, "", world._top_of(v)))


# The buildings of a block: dictionaries for BwMason.draw. An empty list clears it.
func place(key: String, list: Array) -> void:
	if list.is_empty():
		if blocks.has(key):
			if is_instance_valid(blocks[key].node): blocks[key].node.queue_free()
			blocks.erase(key)
		return
	var b: Dictionary = blocks.get(key, {})
	if not b.is_empty() and b.list == list: return      # (only the old walls beside them changed)
	if b.is_empty():
		var node := Node3D.new()
		add_child(node)
		b = {"node": node, "gen": 0, "m": [null, null, null], "fine": null, "mirror": null, "busy": [-1, -1, -1], "old": [false, false, false]}
		blocks[key] = b
	b.list = list
	var box := AABB()
	for i in list.size():
		var s: Dictionary = list[i]
		var r: float = Vector2(s.w, s.d).length() * 0.5 + 1.5
		var one := AABB(Vector3(s.x - r, 0.0, -s.y - r), Vector3(2.0 * r, float(s.get("top", float(s.get("h", 0.0)) + 14.0)), 2.0 * r))
		for w in s.get("wings", []):
			for p in w.quad: one = one.merge(AABB(Vector3(p.x - 2.0, 0.0, -p.y - 2.0), Vector3(4.0, float(w.h) + 9.0, 4.0)))
		for y in s.get("yards", []):
			for p in y: one = one.merge(AABB(Vector3(p.x - 2.0, 0.0, -p.y - 2.0), Vector3(4.0, 9.0, 4.0)))      # (its trees too)
		box = one if i == 0 else box.merge(one)
	b.box = box
	b.mid = box.get_center()
	_draw_again(key)


# (what the camera is close to is drawn again at once, and what stands is seen until then)
func _draw_again(key: String) -> void:
	var b: Dictionary = blocks[key]
	_gen += 1
	b.gen = _gen
	b.old = [true, true, true]
	for l in [FAR, MIDDLE, NEAR]:
		if l == FAR or b.m[l] != null: _ask(key, l)


# Does this block still show what it was, at a distance the camera is at or may soon be?
func drawing(key: String) -> bool:
	if not blocks.has(key): return false
	var b: Dictionary = blocks[key]
	if b.m[FAR] == null or b.old[FAR]: return true
	var cam := get_viewport().get_camera_3d() if is_inside_tree() else null
	if cam == null: return false
	var d: float = cam.global_position.distance_to(b.mid)
	return [NEAR, MIDDLE].any(func(l): return d < _reach()[l] * _lens + AHEAD and b.m[l] != null and b.old[l])


func _ask(key: String, level: int) -> void:
	var b: Dictionary = blocks[key]
	if b.busy[level] == b.gen: return
	b.busy[level] = b.gen
	# (copies: when the look is switched, _lay puts other roofs on the buildings themselves, and this worker may still be reading)
	var list: Array = b.list.map(func(s): return s.duplicate())
	var id := WorkerThreadPool.add_task(_draw_block.bind(key, level, b.gen, list), level == FAR or key.begins_with(world.SITE), "a block's designed buildings")
	_tasks[id] = true


# on a worker thread
func _draw_block(key: String, level: int, gen: int, list: Array) -> void:
	var mesh := ArrayMesh.new()
	var fine := ArrayMesh.new()
	for s in lib.draw(list, level):
		var to := fine if s.fine else mesh
		to.add_surface_from_arrays(Mesh.PRIMITIVE_TRIANGLES, s.arrays)
		to.surface_set_material(to.get_surface_count() - 1, paint if s.fam == "" else world.wall_mats.get(s.fam, world.wall_mat))
		if level == NEAR and s.fam == "": Bushes.add(fine, s.arrays)
	_lock.lock()
	_done.append([key, level, gen, mesh, fine if fine.get_surface_count() > 0 else null])
	_lock.unlock()


func _node(b: Dictionary, mesh: Mesh) -> MeshInstance3D:
	var mi := MeshInstance3D.new()
	mi.mesh = mesh
	mi.custom_aabb = b.box
	b.node.add_child(mi)
	return mi


# what the workers finished takes its place; at most `most` blocks a frame, so none is felt (a site is a quarter of one)
func _stand(most: int) -> void:
	_lock.lock()
	var n := 0
	var sum := 0.0
	while n < _done.size() and sum < most:
		sum += 0.25 if _done[n][0].begins_with(world.SITE) else 1.0
		n += 1
	var got := _done.slice(0, n)
	_done = _done.slice(n)
	_lock.unlock()
	for d in got:
		var b: Dictionary = blocks.get(d[0], {})
		if b.is_empty(): continue
		var level: int = d[1]
		if b.busy[level] == d[2]: b.busy[level] = -1
		if d[2] != b.gen: continue
		for m in [d[3], d[4]]:
			if m != null:
				for i in m.get_surface_count(): triangles[level] += m.surface_get_array_index_len(i) / 3
		if b.m[level] != null: b.m[level].queue_free()
		b.m[level] = _node(b, d[3])
		b.old[level] = false
		b.m[level].gi_mode = GeometryInstance3D.GI_MODE_STATIC if level == FAR else GeometryInstance3D.GI_MODE_DISABLED
		b.m[level].layers = Layers.SMALL
		if level == NEAR:
			if b.fine != null: b.fine.queue_free()
			b.fine = null
			if d[4] != null:
				b.fine = _node(b, d[4])
				b.fine.layers = Layers.SMALL
				b.fine.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
				b.fine.gi_mode = GeometryInstance3D.GI_MODE_DISABLED
		if level == FAR:
			# the city's reflection has the far shape of every building, near ones too (layers.gd)
			if b.mirror != null: b.mirror.queue_free()
			b.mirror = _node(b, d[3])
			b.mirror.layers = Layers.REFLECTION_ONLY
			b.mirror.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
			b.mirror.gi_mode = GeometryInstance3D.GI_MODE_DISABLED
			# a finer level of the old list that nobody is drawing again goes with it
			for l in [NEAR, MIDDLE]:
				if b.old[l] and b.m[l] != null and b.busy[l] != b.gen: _drop(b, l)
		_range(b)


func _drop(b: Dictionary, level: int) -> void:
	if b.m[level] != null: b.m[level].queue_free()
	b.m[level] = null
	if level == NEAR and b.fine != null:
		b.fine.queue_free()
		b.fine = null


func _reach() -> Array:
	return REACH.get(world.finish_quality, REACH["high"])


# Each level is drawn from where the finer one ends, as long as the finer one is there. No margins: inside a margin Godot
# keeps what it showed before, and a block that has just been made there showed nothing.
func _range(b: Dictionary) -> void:
	var r := _reach()
	var ends := [r[NEAR] * _lens, r[MIDDLE] * _lens, 0.0]
	var from := 0.0
	for l in 3:
		var mi: MeshInstance3D = b.m[l]
		if mi == null: continue
		mi.visibility_range_begin = from
		mi.visibility_range_end = ends[l]
		from = ends[l]
	_shade(b, ends)
	if b.fine != null:
		b.fine.visible = r[2] > 0.0
		b.fine.visibility_range_end = maxf(1.0, r[2] * _lens)


# THE SUN'S SHADOW OF A FAR BLOCK COMES FROM THE NEXT LEVEL DOWN, while the picture keeps the one it has: past SHADE_M the middle
# one casts for the near, past SHADE_FAR_M the far one for the middle. Each step is a third to a quarter of the triangles, and each
# of the sun's shadow layers draws them again: from the air it was the largest single thing in a frame. That far off, what
# the simpler level leaves out is less than the shadow map can hold. Two more nodes a step over the meshes that are there
# anyway: the finer one, seen but casting nothing, and the simpler one's shadow.
const SHADE_M := 380.0
const SHADE_FAR_M := 1000.0
var shade_cut := true         # false: the near level casts at any distance (the benchmark's switch `farprops`)
var shade_far := true         # false: the middle one does (`blockshade`)
func _shade(b: Dictionary, ends: Array) -> void:
	_shade_step(b, NEAR, SHADE_M * _lens, ends[NEAR], shade_cut, "bright", "shade")
	_shade_step(b, MIDDLE, maxf(SHADE_FAR_M * _lens, ends[NEAR]), ends[MIDDLE], shade_far, "bright2", "shade2")


func _shade_step(b: Dictionary, l: int, from: float, end: float, cut: bool, bright: String, shade: String) -> void:
	var on: bool = b.m[l] != null and b.m[l + 1] != null and not b.old[l] and not b.old[l + 1] and end > from and cut
	for k in [bright, shade]:
		var mesh: Mesh = b.m[l if k == bright else l + 1].mesh if on else null
		var mi = b.get(k)
		if mi != null and (mesh == null or mi.mesh != mesh):
			mi.queue_free()
			mi = null
		if mesh != null and mi == null:
			mi = _node(b, mesh)
			mi.gi_mode = GeometryInstance3D.GI_MODE_DISABLED
			mi.layers = Layers.SMALL
			mi.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF if k == bright else GeometryInstance3D.SHADOW_CASTING_SETTING_SHADOWS_ONLY
		b[k] = mi
		if mi != null:
			mi.visibility_range_begin = from
			mi.visibility_range_end = end
	if on: b.m[l].visibility_range_end = from


func requality() -> void:
	for key in blocks: _range(blocks[key])


func _want(cam: Camera3D) -> void:
	var lens := clampf(grain * tan(deg_to_rad(LENS) * 0.5) / maxf(0.01, tan(deg_to_rad(_wide(cam)) * 0.5)), 0.05, 6.0)
	if absf(lens - _lens) > 0.03 * _lens:
		_lens = lens
		requality()
	var r := _reach()
	var eye := cam.global_position
	var asks := []
	for key in blocks:
		var b: Dictionary = blocks[key]
		var d: float = eye.distance_to(b.mid)
		for l in [NEAR, MIDDLE]:
			var end: float = r[l] * _lens
			if d < end + AHEAD:
				if (b.m[l] == null or b.old[l]) and b.busy[l] != b.gen: asks.append([d + 500.0 * l, key, l])
			elif d > end + KEEP and b.m[l] != null:
				_drop(b, l)
				_range(b)
	if asks.is_empty(): return
	asks.sort_custom(func(a, c): return a[0] < c[0])
	var room := maxi(2, OS.get_processor_count() - 2) * 2 - _tasks.size()
	for a in asks:
		if room <= 0: break
		_ask(a[1], a[2])
		room -= 1


static func _wide(cam: Camera3D) -> float:
	if cam.keep_aspect == Camera3D.KEEP_WIDTH: return cam.fov
	var s := cam.get_viewport().get_visible_rect().size
	return rad_to_deg(2.0 * atan(tan(deg_to_rad(cam.fov) * 0.5) * s.x / maxf(1.0, s.y)))


func _reap() -> void:
	for id in _tasks.keys():
		if WorkerThreadPool.is_task_completed(id):
			WorkerThreadPool.wait_for_task_completion(id)
			_tasks.erase(id)


func _init() -> void: process_priority = -1      # (before world.gd _frame_work: what it has drawn is shown in the same frame)


func _process(delta: float) -> void:
	if lib == null or blocks.is_empty(): return
	var t := Time.get_ticks_usec()
	_turn(delta)
	LongFrames.add("designed buildings", t)


func _turn(delta: float) -> void:
	_reap()
	_stand(3)
	_change_roofs()
	_since += delta
	if _since < 0.12: return
	_since = 0.0
	var cam := get_viewport().get_camera_3d()
	if cam != null: _want(cam)
	var gain = world.wall_mat.get_shader_parameter("room_gain")
	if gain is float: paint.set_shader_parameter("lamp_gain", gain)


# Everything the camera needs is there when this returns (the first picture of a town, tests).
func settle(cam: Camera3D = null) -> void:
	if lib == null: return
	for _k in 60:
		for id in _tasks.keys(): WorkerThreadPool.wait_for_task_completion(id)
		_tasks.clear()
		_stand(1 << 20)
		if _change_roofs(1 << 40): continue
		if cam == null: return
		_want(cam)
		if _tasks.is_empty(): return


# The box round what a block shows, for the Build desk's camera.
func bounds(key: String) -> AABB:
	return blocks[key].m[FAR].mesh.get_aabb() if blocks.has(key) and blocks[key].m[FAR] != null else AABB()


func _exit_tree() -> void:
	for id in _tasks.keys(): WorkerThreadPool.wait_for_task_completion(id)
	_tasks.clear()

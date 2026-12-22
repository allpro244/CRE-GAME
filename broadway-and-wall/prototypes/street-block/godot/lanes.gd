# WORK ON EVERY CORE, TAKEN IN ORDER (CPU_SCALING_PLAN.md). A new city's blocks are worked out alone and then put in the
# scene. Threads (lanes) work them out; the main thread takes them in the order they would have been made in, so the city
# is the same on any number of lanes, none included (tools/city-hash.gd compares them).
#
# Each lane runs its OWN COPY of the scripts, res://lanes/<n>/ (tools/lanes.py writes them when the game is packaged).
# Two threads must not run one GDScript function: Godot notes down how to work out an untyped line (x * y) the first time
# it is run, in two steps, and a thread that comes between them gets nothing for an answer. It stopped the cars' loops
# about 1 start in 20. A project without the copies has no lanes, and builds the city on the main thread.
# Threads of its own and not WorkerThreadPool: load() on the main thread needs the pool's, and these wait for room.
extends RefCounted

const MOST := 6
static var use := MOST         # how many at most (the tools ask for 0, 1, ...)
static var scripts: Array = [] # each lane's own world.gd

var count := 0
var made: Array = []           # per piece: [what its maker returned], until it is taken
var threads: Array[Thread] = []
var next := 0
var lock := Mutex.new()
var room := Semaphore.new()    # pieces that may be made ahead of the taking, so they are never all held at once
var done := Semaphore.new()    # one post a finished piece


static func paths() -> Array:
	var out := []
	for i in mini(use, maxi(1, OS.get_processor_count() - 1)):
		var f := "res://lanes/%d/world.gd" % i
		if ResourceLoader.exists(f): out.append(f)
	return out


static func ready_scripts() -> Array:
	var want := paths()
	while scripts.size() < want.size(): scripts.append(load(want[scripts.size()]))
	return scripts.slice(0, want.size())


# Piece i is makers[j].call(i), on thread j. A maker writes nothing another thread or the main one reads.
func start(pieces: int, makers: Array) -> void:
	count = pieces
	made.resize(count)
	for i in makers.size() * 3: room.post()
	for maker in makers:
		var t := Thread.new()
		threads.append(t)
		t.start(_run.bind(maker))


# (the one function here that the lanes share: every line of it is typed, or a call)
func _run(maker: Callable) -> void:
	while true:
		room.wait()
		lock.lock()
		var i: int = next
		next = i + 1
		var over: bool = i >= count
		lock.unlock()
		if over:
			room.post()   # the next thread waiting for room finds nothing left either
			return
		var piece: Array = [maker.call(i)]
		lock.lock()
		made[i] = piece
		lock.unlock()
		done.post()


func is_made(i: int) -> bool:
	lock.lock()
	var yes: bool = made[i] != null
	lock.unlock()
	return yes


# piece i, once it is made (waits for it)
func take(i: int):
	while not is_made(i): done.wait()
	lock.lock()
	var piece: Array = made[i]
	made[i] = null
	lock.unlock()
	room.post()
	return piece[0]


# After the last piece, or to give up half way: no thread takes another.
func finish() -> void:
	lock.lock()
	next = maxi(next, count)
	lock.unlock()
	room.post()
	for t in threads: t.wait_to_finish()
	threads.clear()
	made.clear()

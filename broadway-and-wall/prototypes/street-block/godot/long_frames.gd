# Which of our own systems made a frame long. Each says what its turn took (add); when a frame's sum goes over LIMIT_MS,
# the one that took the most is named. At most one line in EVERY_S seconds goes to the log, and none when all is well:
#   LONG FRAMES 9 over 12 ms of script in the last 10 s: changed blocks 7 (worst 31.2 ms), page dyn 2 (worst 14.0 ms)
# It counts the scripts' time on the main thread, never the graphics card's or the engine's own.
extends RefCounted

const LIMIT_MS := 12.0
const EVERY_S := 10.0

static var frame := {}      # system -> microseconds this frame
static var blamed := {}     # system -> [frames, the worst one's ms]
static var over := 0
static var since := 0


# what: who; t0: Time.get_ticks_usec() when its turn began
static func add(what: String, t0: int) -> void:
	frame[what] = int(frame.get(what, 0)) + Time.get_ticks_usec() - t0


# Has a month just landed in this frame? The page's messages then take most of it, and what is spread over frames anyway (the
# changed blocks, the signs) starts with the next. `who` waits one frame at most, then works whatever comes.
static var waited := {}
static func landing(who: String) -> bool:
	var us := 0
	for k: String in frame:
		if k.begins_with("page "): us += frame[k]
	waited[who] = us > 3000 and not waited.get(who, false)
	return waited[who]


# While a month's blocks are being rebuilt (4 ms a frame of it), the smaller jobs that follow a month take turns, `mine` 0 or 1, not all of
# them in every frame. Each is done a few frames later.
static func turn(mine: int, blocks_due: bool) -> bool:
	return not blocks_due or Engine.get_process_frames() % 2 == mine


# once a frame, before anything has its turn (SceneTree.process_frame): the frame that just ended
static func close() -> void:
	var sum := 0
	var most := ""
	for k in frame:
		sum += frame[k]
		if most == "" or frame[k] > frame[most]: most = k
	if sum > LIMIT_MS * 1000.0:
		var b: Array = blamed.get(most, [0, 0.0])
		blamed[most] = [b[0] + 1, maxf(b[1], sum / 1000.0)]
		over += 1
	frame.clear()
	var now := Time.get_ticks_msec()
	if over == 0:
		since = now
	elif now - since >= EVERY_S * 1000.0:
		print(line())
		blamed.clear()
		over = 0
		since = now


static func line() -> String:
	var ks := blamed.keys()
	ks.sort_custom(func(a, b): return blamed[a][0] > blamed[b][0])
	return "LONG FRAMES %d over %d ms of script in the last %d s: %s" % [over, LIMIT_MS, EVERY_S,
		", ".join(ks.map(func(k): return "%s %d (worst %.1f ms)" % [k, blamed[k][0], blamed[k][1]]))]

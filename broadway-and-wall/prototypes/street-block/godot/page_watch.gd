# A DEAD PAGE IS OPENED AGAIN (shell.gd). The panels' page runs in the browser's own process and can die alone, out of
# memory for one: the city still stands and the native engine still holds the game, but the add-on (godot_wry) says
# nothing. A page at work is just as silent, for 25 s at a time, and must never be taken for a dead one. So:
#   - a page that has been quiet is asked for a sign of life (`_ask`);
#   - quiet for QUIET_S, it is sent to its own address with a new #mark. A living page, however busy, only notes the
#     mark in its address when it gets to it, and nothing is loaded. A dead one has nobody to note it, so the browser
#     loads the page afresh and says so (page_load_started): that load is the death, and nothing else is;
#   - the browser itself gone is a death too: it keeps a file called `lockfile` in its folder for as long as it runs.
# The page is then made new, not loaded again: the add-on forwards the keys only to a page it has just made.
extends RefCounted

const ASK_S := 2.0
const QUIET_S := 5.0
const UP_S := 30.0        # a page opened again that has not begun to load by then never will
const SOON_S := 180.0     # dead again this soon after it was opened again (its loading counts)...
const SOON_MAX := 2       # ...more than this many times running: it is left closed

var web: Control
var died: Callable        # (keep: bool): make the page new; keep false: it dies every time, leave it closed
var folder := ""          # the browser's own folder
var locked := false       # its lockfile was seen there
var missed := 0           # ...and then was not, this many looks running
var here := ""            # the page's own address
var quiet := -1.0         # seconds since the page said anything, in frames (a stalled Godot hears nothing either); below 0: not up yet
var asked := 0.0
var marks := 0            # sent so far
var heard := 0            # those it had been sent when it last spoke: a page that loads itself again is at one of these
var closing := false      # it died: the page the browser loaded in its place is not listened to
var age := 0.0            # since the page was made
var opened_again := false
var soon := 0


func _init(on_died: Callable) -> void:
	died = on_died


func watch(page: Control, data_folder: String) -> void:
	web = page
	folder = data_folder.path_join("EBWebView")
	locked = false
	missed = 0
	here = ""
	asked = ASK_S
	quiet = -1.0
	heard = marks
	closing = false
	age = 0.0
	web.connect("page_load_started", _loading)


# Every message from the page passes here first. True: it is not for the shell (the answer to `_ask`, or a page about
# to be closed).
func hear(msg: String) -> bool:
	if closing:
		return true
	quiet = 0.0
	heard = marks
	if here != "":
		asked = 0.0
	if not msg.begins_with('{"t":"alive"'):
		return false
	here = str(JSON.parse_string(msg).get("at", "")).get_slice("#", 0)
	locked = locked or _lockfile()
	return true


# (looked for in the folder's list: the browser holds the file so tightly that it cannot be opened)
func _lockfile() -> bool:
	return DirAccess.dir_exists_absolute(folder) and DirAccess.get_files_at(folder).has("lockfile")


func poll(delta: float) -> void:
	if web == null or closing:
		return
	var d := minf(delta, 0.1)
	age += d
	if quiet < 0.0:
		if opened_again and age > UP_S:     # (the browser still held its folder, and the add-on made no page)
			_dead("it never came up")
		return
	quiet += d
	asked += d
	if asked >= ASK_S:
		_ask()
	if quiet < QUIET_S or here == "":
		return
	quiet = 0.0
	if locked and not _lockfile():
		missed += 1
		if missed > 1:            # (one look can fail on its own)
			_dead("the browser is gone")
		return
	missed = 0
	marks += 1
	web.call("load_url", "%s#alive-%d" % [here, marks])


func _ask() -> void:
	asked = 0.0
	web.call("eval", "window.ipc.postMessage(JSON.stringify({t:'alive',at:location.href}))")


func _loading(url: String) -> void:
	if int(url.get_slice("#alive-", 1)) > heard:
		_dead("the page is gone")
	elif here == "" and url.contains("index.html"):     # it has begun: from now on it is expected to speak
		here = url.get_slice("#", 0)
		quiet = 0.0


func _dead(why: String) -> void:
	if closing:
		return
	closing = true
	soon = soon + 1 if opened_again and age < SOON_S else 0
	opened_again = true
	var keep := soon <= SOON_MAX
	print("PAGE died after %.0f s (%s), %s" % [age, why, "opened again" if keep else "left closed: it dies every time"])
	died.call_deferred(keep)     # (the add-on may be in the middle of telling us)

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
const SOON_S := 60.0      # dead again this soon after it was opened again...
const SOON_MAX := 2       # ...more than this many times running: it is left closed

var web: Control
var died: Callable        # (keep: bool): make the page new; keep false: it dies every time, leave it closed
var folder := ""          # the browser's own folder
var locked := false       # its lockfile was seen there
var here := ""            # the page's own address, from its last answer
var quiet := -1.0         # seconds since the page said anything, in frames (a stalled Godot hears nothing either); below 0: not up yet
var asked := 0.0
var marks := 0
var probing := false
var age := 0.0            # since the page was made
var opened_again := false
var soon := 0


func _init(on_died: Callable) -> void:
	died = on_died


func watch(page: Control, data_folder: String) -> void:
	web = page
	folder = data_folder.path_join("EBWebView")
	locked = false
	here = ""
	asked = ASK_S
	quiet = -1.0
	probing = false
	age = 0.0
	web.connect("page_load_started", _loading)


# Every message from the page passes here first. True: it was the answer to `_ask`, and nobody else's.
func hear(msg: String) -> bool:
	quiet = 0.0
	probing = false
	if here != "":
		asked = 0.0
	if not msg.begins_with('{"t":"alive"'):
		return false
	here = str(JSON.parse_string(msg).get("at", "")).get_slice("#", 0)
	locked = locked or _lockfile()
	return true


# (looked for in the folder's list: the browser holds the file so tightly that it cannot be opened)
func _lockfile() -> bool:
	return DirAccess.get_files_at(folder).has("lockfile")


func poll(delta: float) -> void:
	if web == null or quiet < 0.0:
		return
	var d := minf(delta, 0.1)
	age += d
	quiet += d
	asked += d
	if asked >= ASK_S:
		_ask()
	if quiet < QUIET_S or here == "":
		return
	quiet = 0.0
	if locked and not _lockfile():
		_dead("the browser is gone")
		return
	marks += 1
	probing = true
	web.call("load_url", "%s#alive-%d" % [here, marks])


func _ask() -> void:
	asked = 0.0
	web.call("eval", "window.ipc.postMessage(JSON.stringify({t:'alive',at:location.href}))")


func _loading(url: String) -> void:
	if probing and url.contains("#alive-"):
		_dead.call_deferred("the page is gone")     # (the add-on is in the middle of telling us)


func _dead(why: String) -> void:
	if web == null:
		return
	soon = soon + 1 if opened_again and age < SOON_S else 0
	opened_again = true
	var keep := soon <= SOON_MAX
	print("PAGE died after %.0f s (%s), %s" % [age, why, "opened again" if keep else "left closed: it dies every time"])
	web = null
	died.call(keep)

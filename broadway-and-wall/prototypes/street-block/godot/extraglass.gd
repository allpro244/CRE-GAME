extends RefCounted

# Suspended screens after the New York Times Building. The ventilation
# floors of 425 Park Avenue and the exposed frame of 3 WTC inform the
# second assembly. All dimensions are metres in the wall's local plane.
static func detail(w, p: Vector2, e: Vector2, base: float, top: float, fam: String, g: int, entrance: bool) -> void:
	var key := fam.get_slice("#", 0)
	var length := e.length()
	if length < 2.0 or key not in ["screen", "outrigger"]:
		return
	var axis := e / length
	var floor_m: float = w.FLOOR_M
	var lobby: bool = g == w.G_LOBBY
	var first := maxi(ceili(base / floor_m - 0.001), 2 if lobby and top > 4.0 * floor_m else 1)
	var bottom := first * floor_m
	var last := floori(top / floor_m + 0.001)
	var tone := Color.WHITE
	if fam == "screen#graphite":
		tone = Color("adb7bf")
	elif fam == "outrigger#titanium":
		tone = Color("9fb6c6")
	var center := p + 0.5 * e
	if entrance and lobby and base < 0.5 and length >= 6.6 and top >= 2.0 * floor_m:
		w._finish("GlassPortal",w.g3(center.x,center.y,3.44),axis,minf(length * 0.14,1.36),1.0,tone)
	if last <= first:
		return
	var nominal: float = w.style_info[fam].bay
	var bays := maxi(1, floori(length / nominal))
	if key == "screen":
		# Clear end returns and open corner glazing. The field of rods
		# passes in front of the spandrel, leaving the seated view clear.
		var spacing := length / bays
		var margin := 1 if bays >= 5 else 0
		var panels := ceili((bays - margin * 2) * 0.5)
		var span := (length - 2.0 * spacing * margin) / panels
		for i in range(panels + 1):
			var at := p + axis * (margin * spacing + i * span)
			w._finish("ScreenPier",w.g3(at.x,at.y,bottom),axis,1.0,top-bottom,tone)
		for i in panels:
			var mid := p + axis * (margin * spacing + (i + 0.5) * span)
			for f in range(first + 1, last):
				w._finish("ScreenShade",w.g3(mid.x,mid.y,f*floor_m),axis,span/6.1,1.0,tone)
		return

	# The outrigger steel stands just inside the corners. Continuous piers
	# terminate at each setback, with a two-storey transfer frame at the head
	# of each long run. Center the steel even on a narrow or oblique face.
	if length < 4.0:
		return
	var inset := minf(1.15,0.12*length)
	var width := length - 2.0 * inset
	var modules := maxi(1,roundi(width / 16.0))
	var span := width / modules
	var start := p + axis * inset
	for i in range(modules + 1):
		var at := start + axis * (span*i)
		w._finish("OutriggerPier",w.g3(at.x,at.y,bottom),axis,1.0,top-bottom,tone)
	if span < 5.0 or last-first < 4:
		return
	var rise := floor_m * (2.0 if span >= 10.0 else 1.0)
	var frame_top := top - 0.42
	while frame_top - rise >= bottom + 0.3:
		var foot := frame_top - rise
		for z in [foot,frame_top]:
			w._finish("OutriggerBelt",w.g3(center.x,center.y,z),axis,width,1.0,tone)
		for i in modules:
			var mid := start + axis * ((i + 0.5)*span)
			for side in [-1.0,1.0]:
				var delta: float = 0.5 * span * side
				var node := mid - axis * delta
				var run := Vector2(delta,rise)
				# Rotate the prefabricated I-section about the wall normal
				# before scaling its length, preserving its flange width.
				w._finish("OutriggerTruss",w.g3(node.x,node.y,foot),axis,1.0,1.0,tone)
				var item: Array = w.finish_batch["OutriggerTruss"][-1]
				var xf: Transform3D = item[0]
				xf.basis = xf.basis * Basis(Vector3.BACK,-atan2(delta,rise)).scaled_local(Vector3(1,run.length(),1))
				item[0] = xf
		frame_top -= 14.0 * floor_m

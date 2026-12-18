extends RefCounted

# Suspended screens after the New York Times Building. The ventilation
# floors of 425 Park Avenue and the exposed frame of 3 WTC inform the
# second assembly. All dimensions are metres in the wall's local plane.
static func detail(w, p: Vector2, e: Vector2, base: float, top: float, fam: String, g: int, entrance: bool, final_tier: bool = true) -> void:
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
	var crown := final_tier and top >= 8.0*floor_m and length >= 7.0
	if key == "screen":
		var dark := fam == "screen#graphite"
		var margin := length/bays if bays >= 5 else minf(0.3,length*0.1)
		var panels := maxi(1,roundi((length-2.0*margin)/6.1))
		var span := (length-2.0*margin)/panels
		# White ceramic spans the centre. Graphite has deep vertical banks
		# on the flanks and a clear strip of glass over the entrance.
		var crest := minf(7.4,top*0.082) if crown else 0.0
		for i in range(panels + 1):
			var at := p + axis * (margin+i*span)
			var edge := i == 0 or i == panels
			var extra := crest*(1.32 if dark and edge else 1.0)
			w._finish("ScreenBlade" if edge else "ScreenPier",w.g3(at.x,at.y,bottom),axis,1.0,top-bottom+extra,tone)
		for i in panels:
			var mid := p + axis * (margin+(i+0.5)*span)
			var wing := mini(i,panels-1-i) < maxi(1,roundi(panels*0.28))
			if crown:
				var height := crest*(1.26 if dark and wing else 1.0)
				w._finish("ScreenCrest",w.g3(mid.x,mid.y,top),axis,span/6.1,height,tone)
			if dark and not wing:
				continue
			for f in range(first if dark else first+1,last):
				if dark and f>first and f%12==0:
					continue
				w._finish("ScreenGraphite" if dark else "ScreenShade",w.g3(mid.x,mid.y,f*floor_m),axis,span/6.1,1.0,tone)
		return

	if length < 4.0:
		return
	var dark := fam == "outrigger#titanium"
	var inset := minf(1.15,0.14*length)
	var width := length-2.0*inset
	var modules := maxi(1,roundi(width/(12.0 if dark else 18.0)))
	var span := width/modules
	var start := p+axis*inset
	var pier := "OutriggerTitanium" if dark else "OutriggerPier"
	var head := minf(9.0,top*0.08) if crown else 0.0
	var lantern := head*(0.84 if dark else 0.61)
	if crown:
		var racks := maxi(1,roundi(width/5.0))
		var pitch := width/racks
		for j in racks:
			var at := start+axis*(pitch*(j+0.5))
			w._finish("OutriggerLantern",w.g3(at.x,at.y,top),axis,pitch/5.0,lantern,tone)
	for i in range(modules+1):
		var at := start+axis*(span*i)
		var edge := i==0 or i==modules
		var extra := head*(1.3 if edge else 0.82) if dark else head*(1.03 if edge else 1.53)
		w._finish(pier,w.g3(at.x,at.y,bottom),axis,1.0,top-bottom+extra,tone)
	if span < 5.0 or last-first < 4:
		return
	# Nickel uses transfer Vs at mechanical levels. Titanium carries the
	# bracing up the two outer shafts, leaving the middle bays uninterrupted.
	var rise := floor_m*(3.0 if span>=10.0 and last-first>=5 else 2.0)
	var frame_top := top-0.67
	var course := 0
	while frame_top-rise >= bottom+0.3:
		var foot := frame_top-rise
		if not dark or course%4==0:
			w._finish("OutriggerBelt",w.g3(center.x,center.y,frame_top),axis,width,1.0,tone)
		if not dark:
			w._finish("OutriggerBelt",w.g3(center.x,center.y,foot),axis,width,1.0,tone)
		for i in modules:
			if dark:
				if i!=0 and i!=modules-1:
					continue
				var reverse := (i==0) != (course%2==0)
				var node := start+axis*(span*(i+1 if reverse else i))
				_brace(w,node,axis,foot,-span if reverse else span,rise,tone)
				w._finish("OutriggerNode",w.g3(node.x,node.y,foot),axis,1.0,1.0,tone)
			else:
				var mid := start+axis*((i+0.5)*span)
				for side in [-1.0,1.0]:
					_brace(w,mid,axis,foot,0.5*span*side,rise,tone)
				w._finish("OutriggerNode",w.g3(mid.x,mid.y,foot),axis,1.0,1.0,tone)
		frame_top -= rise if dark else 15.0*floor_m
		course += 1

static func _brace(w, node: Vector2, axis: Vector2, foot: float, delta: float, rise: float, tone: Color) -> void:
	# Rotate about the outward normal before stretching the I-section.
	w._finish("OutriggerTruss",w.g3(node.x,node.y,foot),axis,1.0,1.0,tone)
	var item: Array = w.finish_batch["OutriggerTruss"][-1]
	var xf: Transform3D = item[0]
	var run := Vector2(delta,rise)
	xf.basis = xf.basis * Basis(Vector3.BACK,-atan2(delta,rise)).scaled_local(Vector3(1,run.length(),1))
	item[0] = xf

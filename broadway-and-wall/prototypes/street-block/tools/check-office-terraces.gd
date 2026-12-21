extends SceneTree
const World = preload("res://world.gd")

func _initialize() -> void:
	var w := World.new()
	var si := {"bay":3.35,"fh":3.55}
	w.style_info["fluted"]=si
	var ring := PackedVector2Array([Vector2.ZERO,Vector2(40,0),Vector2(40,24),Vector2(0,24)])
	var b := {"cls":"office","year":1979,"bbl":"example","base":0.0,"height":71.0,"floors":20,"roof":1,"deco":"","r2":ring}
	var original := b.duplicate(true)
	var cp := w._office_terrace(b,"fluted")
	assert(b==original and cp.screen.size()==3)
	var area := w._area(cp.tiers[0][0])
	assert(area<960 and area>=470 and cp.tiers[0][2]==b.height)
	assert(is_equal_approx(cp.cut/si.fh,roundf(cp.cut/si.fh)))
	for i in ring.size():
		ring[i]=ring[i].rotated(0.31)+Vector2(-53,87)
	ring.reverse()
	b.r2=ring
	assert(is_equal_approx(area,w._area(w._office_terrace(b,"fluted").tiers[0][0])))
	for edit in [{"base":3.0},{"cls":"retail"},{"height":36.0},{"floors":8},{"deco":"custom"}]:
		assert(w._office_terrace(b.merged(edit,true),"fluted").is_empty())
	assert(w._office_terrace(b,"brick").is_empty())
	ring.insert(2,Vector2(-38,99))
	b.r2=ring
	assert(w._office_terrace(b,"fluted").is_empty())
	ring=PackedVector2Array([Vector2.ZERO,Vector2(76,0),Vector2(76,18),Vector2(0,18)])
	b.r2=ring
	var plant := w._service_spine(b,ring)
	cp=w._office_terrace(b,"fluted",plant)
	assert(cp.screen.is_empty())
	var upper: PackedVector2Array=cp.tiers[0][0]
	w._service_risers(ring[0],ring[1],cp.cut,si,plant)
	var below: Array=w.finish_batch.SpineRiser
	assert(below.size()==4 and not w.finish_batch.has("SpineHead"))
	w.finish_batch.clear()
	for i in upper.size():
		if is_zero_approx(upper[i].y) and is_zero_approx(upper[i-1].y):
			w._service_risers(upper[i-1],upper[i]-upper[i-1],b.height,si,plant,cp.cut)
	assert(w.finish_batch.SpineRiser.size()==4 and w.finish_batch.SpineHead.size()==2)
	for i in below.size():
		var t: Transform3D=below[i][0]
		assert((t.origin+t.basis.y).is_equal_approx(w.finish_batch.SpineRiser[i][0].origin))
	w._curtain_posts("fluted",Vector2.ZERO,Vector2(34,0),0,71,si)
	assert(w.finish_batch.FoldedSunFin.size()==9)
	w.free()
	print("PASS office tiers, protected plates, pier continuity and folded bays")
	quit()

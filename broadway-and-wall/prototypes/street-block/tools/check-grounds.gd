# godot --headless --path godot --script ../tools/check-grounds.gd
extends SceneTree
const World = preload("res://world.gd")
const Streets = preload("res://streets.gd")

func _initialize() -> void:
	var w = World.new()
	var s = Streets.new()
	w.add_child(s)
	s.W=w
	w.streets=s
	var lot := Streets._rect(Vector2.ZERO,Vector2.RIGHT,60,45)
	# Interpolated distances must agree across the diagonal, and travel
	# with their vertices when the mesh builder reverses a triangle.
	var coords := Streets._verge(lot)
	assert(coords.size()==4)
	var center: Vector4 = (coords[0]+coords[2])*0.5
	assert(center.is_equal_approx((coords[1]+coords[3])*0.5))
	assert(is_equal_approx(center[center.min_axis_index()],22.5))
	var mb = World.MB.new()
	var mat := StandardMaterial3D.new()
	mb.tri(mat,Vector3.ZERO,Vector3.RIGHT,Vector3.FORWARD,Vector3.UP,
		Vector2.ZERO,Vector2.RIGHT,Vector2.UP,Vector2.ZERO,Color.WHITE,Vector2.RIGHT,Vector2.UP)
	assert(mb.surf[mat].uv==mb.surf[mat].uv2)
	assert(mb.surf[mat].uv2[1]==Vector2.UP)
	w.lot_ring["x"]=lot
	var walk := Streets._rect(Vector2(-1,-3),Vector2.RIGHT,62,3)
	for i in 2: s.sw_cells[Vector2i(i,-1)]=[[walk]]
	var notch := World._ring2([[0,0],[60,0],[60,45],[31,45],[31,9],[29,9],[29,45],[0,45]])
	assert(not s._fits(Streets._rect(Vector2(5,5),Vector2.RIGHT,50,15),notch,[]))
	w.dyn.x={"h":0}
	assert(s._yard("x").mode==3)
	w.dyn.x={"cons":true,"h":0}
	assert(s._yard("x").is_empty())
	var ring := [[5,21],[55,21],[55,40],[5,40]]
	w.dyn.x={"cls":"multifamily","h":12,"tiers":[{"ring":ring,"base":0,"top":8},{"ring":ring,"base":8,"top":12}]}
	var feet: Array = s._lot_footprints("x")
	assert(feet.size()==1)
	var y: Dictionary = s._yard("x")
	assert(y.parts.size()>=4)
	for p in y.parts:
		assert(s._fits(Streets._rect(p[0],p[1],p[2],p[3]),lot,feet))
	w.dyn.x.cls="office"
	w.set_finishes([{"bbl":"x","grade":"C","lobbyCondition":0.3,"facadeCondition":0.5}])
	s._dress_some(0)
	assert(is_equal_approx(s.yards.x.condition,0.4))
	var basic: int = s.yards.x.parts.size()
	w.set_finishes([{"bbl":"x","grade":"A","lobbyCondition":1.0,"facadeCondition":1.0}])
	s._dress_some(0)
	assert(s.yards.x.condition==1 and s.yards.x.parts.size()>basic)
	w.dyn.x.cls="retail"
	w.dyn.x.stalls=12
	var parking: Dictionary = s._yard("x")
	assert(parking.stalls>0 and parking.stalls<=12)
	for p in parking.parts:
		assert(s._fits(Streets._rect(p[0],p[1],p[2],p[3]),lot,feet))
	w.dyn.x.stalls=0
	assert(not s._yard("x").has("stalls"))
	w.dyn.x={"h":10,"cls":"industrial","fp":[[4,17],[40,17],[40,41],[4,41]],"product":"bulk"}
	var yard: Dictionary = s._yard("x")
	assert(yard.parts.size()>30)
	var court := Streets._rect(Vector2(5,1),Vector2.RIGHT,34,16)
	for p in yard.parts:
		assert(s._fits(Streets._rect(p[0],p[1],p[2],p[3]),lot,s._lot_footprints("x")+[court]))
	w.dyn.x.product="flex"
	assert(s._yard("x").parts.size()<yard.parts.size())
	# Rotated yards, both gate orientations, all widths and the smallest
	# and largest supported runs. All cargo stays inside the fence.
	var axis := Vector2.RIGHT.rotated(0.78)
	for wide in [8.5,11.0,15.0]:
		for length in [14.0,22.0,35.0]:
			for right in [true,false]:
				var seen := {}
				var bounds := Streets._rect(Vector2.ZERO,axis,wide,length)
				for product in ["flex","manufacturing","bulk","shallowbay",""]:
					var parts := []
					var items := []
					s._stock(parts,items,Vector2.ZERO,axis,wide,length,product,right,33)
					assert(not parts.is_empty())
					var again := []
					s._stock(again,[],Vector2.ZERO,axis,wide,length,product,right,33)
					assert(again==parts)
					seen[hash(parts)]=true
					for part in parts:
						var r := Streets._rect(part[0],part[1],part[2],part[3])
						assert(Geometry2D.clip_polygons(r,bounds).is_empty())
						for corner in r:
							assert((corner.dot(axis) if right else wide-corner.dot(axis))>5.5)
				assert(seen.size()>=3)
	# The equipment corner is usable only in wide yards.
	for product in ["bulk","manufacturing","flex"]:
		for width in [8.5,11.0,15.0]:
			for right in [false,true]:
				var scene: Dictionary = s._storage("x",Vector2.ZERO,axis,width,14,product,right)
				var skids := 0
				for prop in scene.items:
					if prop[0] not in ["genset","receiver"]: continue
					skids+=1
					assert(prop[0]==("receiver" if product=="manufacturing" else "genset"))
					var pos: Vector3 = prop[1].origin
					var pt := Vector2(pos.x,-pos.z)
					assert((pt.dot(axis) if right else width-pt.dot(axis))>7.2)
					assert(pt.dot(-axis.orthogonal())<3.1)
				assert(skids==int(width==15.0 and product!="flex"))
	var scrub := 0
	for prop in s._vacant_items("x",[],[lot],1):
		if prop[0]!="weedbrush": continue
		scrub+=1
		var at: Vector3 = prop[1].origin
		assert(Geometry2D.is_point_in_polygon(Vector2(at.x,-at.z),lot))
	assert(scrub>0)
	w.free()
	print("PASS site geometry")
	quit()

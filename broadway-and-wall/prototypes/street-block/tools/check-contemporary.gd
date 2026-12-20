# Run with godot --headless --path <imported project> --script <absolute path to this file>
extends SceneTree
const World = preload("res://world.gd")

func _initialize() -> void:
	run.call_deferred()

func run() -> void:
	var world = World.new()
	root.add_child(world)
	world.P = {"buildings": [], "parcels": []}
	world._make_materials()
	var parts := {
		"parkstone":"ParkCase", "fluted":"BladeJoint", "recessed":"GridReveal",
		"terraces":"RailClamp", "sculpted":"FoldEdge", "veil":"ScreenFixing",
		"vault":"VaultLiner", "petal":"PetalSill", "exchange":"BronzeCap",
		"prism":"DiagridNode", "harbor":"HarborTransom", "facet":"FacetFin",
	}
	var cases := 0
	for key in world.style_info:
		if key.get_slice("#",0) not in World.TOWERS: continue
		for size in [Vector2(17,67),Vector2(46,36)]:
			world.lot_ring["test"] = PackedVector2Array([Vector2.ZERO,Vector2(size.x,0),
				Vector2(size.x,24),Vector2(0,24)])
			for shops in [false,true]:
				var mb = World.MB.new()
				world._dyn_building(mb, {"bbl":"test","cls":"multifamily","design":{"facade":key},
					"h":size.y*3.55,"floors":int(size.y),"year":2026,"shops":shops,"cov":1})
				var attributes = mb.surf[world.wall_mat].c0
				var found := false
				for j in range(0,attributes.size(),4):
					if attributes[j]==world.fam_id[key] and roundi(attributes[j+1])==(World.G_SHOP if shops else World.G_LOBBY):
						found = true
						break
				assert(found, key)
				for surface in mb.surf.values():
					for point in surface.v: assert(point.is_finite())
				var style: String = key.get_slice("#",0)
				assert(world.finish_batch.has(parts[style]), key)
				if style=="vault": assert(world.finish_batch.has("VaultLegs"))
				var marquee := "StoneMarquee" if style in ["vault","parkstone","recessed","petal"] else "CableMarquee"
				assert(world.finish_batch.has(marquee)==(not shops),key)
				assert(world.finish_batch.has("RoofFins") or world.finish_batch.has("RoofVent"),key)
				var chunk := MeshInstance3D.new()
				var batches: int = world.finish_batch.size()
				world._finish_cell(chunk)
				assert(chunk.get_child_count()==batches,key)
				for instance in chunk.get_children():
					assert(instance.multimesh.mesh.get_surface_count()>0)
					var part: String = instance.get_meta("italianate")
					if part=="HarborTransom":
						assert(instance.material_override is ShaderMaterial)
						assert(instance.cast_shadow==GeometryInstance3D.SHADOW_CASTING_SETTING_OFF)
					for quality in ["low","medium","high","max","extreme","ultra"]:
						world.finish_quality=quality
						world._finish_range(instance)
						assert(instance.visible==(quality in ["high","max","extreme","ultra"]))
						if instance.visible and part in World.TOWER_PARTS:
							assert(instance.visibility_range_end>=400.0,key)
							if part in ["HarborTransom","BronzeCap",marquee]:
								assert(instance.visibility_range_end>=550.0,key)
				chunk.free()
				cases += 1
	assert(cases==96)
	_check_prism(world)
	print("PASS ",cases," contemporary and glass tower cases")
	quit()

# A half-width upper volume leaves two half-ledges and one full ledge.
# The other side is flush and must have no metal belt across its windows.
func _check_prism(world) -> void:
	var lower := PackedVector2Array([Vector2.ZERO,Vector2(36.48,0),Vector2(36.48,18.24),Vector2(0,18.24)])
	var upper := PackedVector2Array([Vector2.ZERO,Vector2(18.24,0),Vector2(18.24,18.24),Vector2(0,18.24)])
	world.P.buildings = [{"r2":lower,"base":0,"height":35.5,"bbl":"p"},
		{"r2":upper,"base":35.5,"height":85.2,"bbl":"p"}]
	world.bidx.clear()
	world.top_of_bbl["p"] = 85.2
	for key in ["prism","prism#ink"]:
		var mb = World.MB.new()
		for i in 2:
			var b = world.P.buildings[i]
			world._volume(mb,b.r2,b.base,b.height,key,Color.WHITE,false,false,i==1,0,2025,"p",i)
		var caps: Array = world.finish_batch.PrismCoping
		var nodes: Array = world.finish_batch.DiagridNode
		assert(caps.size()==14 and nodes.size()==16)
		var seen := {}
		for entry in caps+nodes:
			var xf: Transform3D = entry[0]
			var p := xf.origin
			assert(not seen.has(p))
			seen[p] = true
			if xf.basis.x.length()>2.0:
				assert(absf(xf.basis.x.length()-9.12)<0.001)
				assert(is_equal_approx(p.y,85.2) or (is_equal_approx(p.y,35.5) and p.x>18.24))
			else:
				# Lattice phase stays anchored to grade after each setback.
				var row := roundi(p.y/14.2)
				assert(absf(p.y-row*14.2)<0.001)
				var u := p.dot(xf.basis.x.normalized())/18.24-row%2*0.5
				assert(absf(u-roundf(u))<0.001)
		var chunk := MeshInstance3D.new()
		world._finish_cell(chunk)
		assert(chunk.get_child_count()==2)
		for instance in chunk.get_children():
			var coping: bool = instance.get_meta("italianate")=="PrismCoping"
			for quality in ["low","medium","high","max","extreme","ultra"]:
				world.finish_quality = quality
				world._finish_range(instance)
				assert(instance.visible==(coping or quality not in ["low","medium"]))
				if coping: assert(instance.visibility_range_end==0.0)
				elif instance.visible: assert(instance.visibility_range_end>=550.0)
		chunk.free()
	print("PASS generated Prism coping and lattice on stepped roofs")

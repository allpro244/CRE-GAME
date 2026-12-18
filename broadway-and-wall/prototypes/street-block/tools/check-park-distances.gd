# Godot headless geometry + visibility-range regression. No raster or occlusion claims.
extends SceneTree
const World = preload("res://world.gd")
const H = World.FLOOR_M
var checks := 0
var errors := 0
var worst := INF
var tested := 0
var unguarded := 0

func _initialize():
	run.call_deferred()

func expect(ok: bool, label: String):
	checks += 1
	if not ok:
		errors += 1
		if errors<8: printerr("FAIL ",label)

func run():
	var w = World.new()
	root.add_child(w)
	w.P={"buildings":[],"parcels":[]}
	w._make_materials()
	for key in ["parksouth","parksouth#slate"]:
		for width in [17.0,46.0]:
			for shops in [false,true]:
				for stepped in [false,true]:
					var label := "%s width=%s retail=%s stepped=%s" % [key,width,shops,stepped]
					var ring := [[0,0],[width,0],[width,24],[0,24]]
					w.lot_ring["test"]=w._pts(ring)
					var data := {"bbl":"test","cls":"multifamily","design":{"facade":key},
						"h":24*H,"floors":24,"year":2026,"shops":shops,"cov":1}
					if stepped:
						data.tiers=[{"ring":ring,"base":0,"top":8*H},
							{"ring":[[2,2],[width-2,2],[width-2,22],[2,22]],"base":8*H,"top":16*H},
							{"ring":[[4,4],[width-4,4],[width-4,20],[4,20]],"base":16*H,"top":24*H}]
					var mb = World.MB.new()
					w._dyn_building(mb,data)
					var first := 1 if shops else 2
					var decks := {}
					var rails := {}
					for pt in mb.surf[w.band_mat].v:
						var f := roundi((pt.y-0.055)/H)
						if absf(pt.y-f*H-0.055)<0.001:
							decks[f]=minf(decks.get(f,INF),pt.x)
					for row in w.finish_batch.get("PWLoggia1",[]):
						var xf: Transform3D = row[0]
						var f := roundi((xf.origin.y-0.09)/H)
						rails[f]=minf(rails.get(f,INF),xf.origin.x)
					for f in range(first,25):
						var inset := (4.0 if f>=16 else (2.0 if f>=8 else 0.0)) if stepped else 0.0
						var lower := (inset-2 if stepped and f in [8,16] else inset)
						expect(absf(decks.get(f,INF)-(lower-1.65))<0.005,label+" slab %s"%f)
						if f<24:
							var rail_min: float = rails.get(f,INF)
							var outer := absf(rail_min-(lower-1.51))<0.005
							var recessed := lower!=inset and absf(rail_min-(inset-1.51))<0.005
							if recessed: unguarded+=1
							expect(outer or recessed,label+" rail %s"%f)
					expect(rails.size()==24-first,label+" rail levels")
					if stepped and width==46 and not shops:
						print(label," setback x at f8, f16. slab min=",decks[8],", ",decks[16]," rail min=",rails[8],", ",rails[16])
					var chunk := MeshInstance3D.new()
					root.add_child(chunk)
					chunk.mesh=mb.commit()
					w._finish_cell(chunk)
					expect(chunk.visibility_range_end==0.0,label+" uncapped slab")
					var found := false
					for node in chunk.get_children():
						if node.get_meta("italianate") not in ["PWLoggia1","PWCurve1"]: continue
						found=true
						var mm = node.multimesh
						expect(mm.instance_count>0 and mm.mesh.get_surface_count()>0,label+" rail mesh")
						var aabb: AABB = mm.get_aabb()
						if tested==0: print("AABB on this renderer ",aabb," rail count ",mm.instance_count)
						var target := Vector3(width*0.5,12*H,-12)
						for quality in ["high","max","extreme","ultra"]:
							w.finish_quality=quality
							w._finish_range(node)
							for d in [300.0,500.0]:
								for view in [Vector3.FORWARD,Vector3.RIGHT,Vector3(1,0.75,1).normalized()]:
									var eye: Vector3 = target+view*d
									var margin: float = node.visibility_range_end-node.visibility_range_end_margin-eye.distance_to(aabb.get_center() if aabb.has_volume() else target)
									worst=minf(worst,margin)
									expect(node.is_visible_in_tree() and margin>0,label+" "+quality+" "+str(d))
									tested+=1
					expect(found,label+" missing imported rail")
					chunk.free()
	print("Setback levels without outer guardrails=",unguarded)
	expect(unguarded==0,"unguarded terrace")
	print("Cases=16 checks=",checks," errors=",errors," visibility checks=",tested," smallest range headroom=",worst)
	quit(1 if errors else 0)

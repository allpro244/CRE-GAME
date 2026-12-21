# godot --headless --path <imported project> --script <absolute path to this file>
extends SceneTree
const World = preload("res://world.gd")

func _initialize() -> void:
	run.call_deferred()

func sample(field, east: float, north: float) -> float:
	var px := Vector2i((Vector2(east,north)-field.bounds.position)/field.texel)
	return field.image.get_pixelv(px).r

func check_landscape() -> void:
	var field := World.ReflectionField.new(Rect2(-64,-64,128,128))
	var garden := preload("res://park.gd").new()
	garden.loop = World._ring2([[-39,-39],[39,-39],[39,39],[-39,39]])
	garden.walks.append(PackedVector2Array([Vector2(1,1),Vector2(39,1)]))
	garden.centre = Vector2(1,1)
	garden.court = 10
	garden.fountain = garden.centre
	var site := {"r":[[-64,-64,64,-64,64,64,-64,64]]}
	var terrain := field.ground_image({"land":[site],"park":[site]},[garden])
	assert(terrain.get_pixel(32,32).b>0.33) # basin
	assert(terrain.get_pixel(35,32).r>0.38) # stone apron
	assert(terrain.get_pixel(44,32).r>0.45 and terrain.get_pixel(51,43).r>0.45)
	assert(terrain.get_pixel(42,42).r<0.2) # untouched grass
	var mature := Transform3D(Basis.IDENTITY.scaled(Vector3.ONE*1.8),Vector3(1,0,-1))
	var young := Transform3D(Basis.IDENTITY,Vector3(-31,0,31))
	var fir := Transform3D(Basis.IDENTITY,Vector3(-31,0,-31))
	var plants := {"tree_plane":{0:[[mature,Color.WHITE]]},"tree_locust_y":{1:[[young,Color.WHITE]]},
		"park_fir":{2:[[fir,Color.WHITE]]}}
	var crowns := field.canopy_image(plants)
	assert(crowns.has_mipmaps() and crowns.get_size()==terrain.get_size())
	assert(crowns.get_pixel(32,32).b>0.95 and crowns.get_pixel(32,32).a==0.0)
	assert(crowns.get_pixel(16,16).r>0.95 and crowns.get_pixel(16,16).b==0.0)
	assert(crowns.get_pixel(16,47).g>0.95 and crowns.get_pixel(16,47).r==0.0)
	assert(crowns.get_pixel(47,16)==Color(0,0,0,0))
	assert(crowns.get_data()==field.canopy_image(plants).get_data())
	print("PASS reflected walks, fountain and low, high and evergreen crown layers")

func run() -> void:
	check_landscape()
	var w = World.new()
	root.add_child(w)
	for source in [null,{},{"extent":[]},{"extent":[0,0,0,30]},{"extent":[1,2,null,8]}]:
		w.P = {"source":source}
		w._start_field()
		assert(w.reflection_field==null)
	var large = World.ReflectionField.new(Rect2(0,0,6000,2400))
	assert(large.image.get_size()==Vector2i(1024,1024))
	assert(large.texel==Vector2(6000.0/1024,2400.0/1024))
	assert(large.ground_image({})==null)
	assert(large.grid.get_size()==large.image.get_size() and large.grid.get_format()==Image.FORMAT_RGBA8)
	var diagonal := World._ring2([[0,0],[20,20],[10,30],[-10,10]])
	var bays := World.ReflectionField.bay_grid(diagonal,{"bay":3.2,"ww":0.48,"wh":0.63})
	assert(is_equal_approx(bays.r,0.25) and is_equal_approx(bays.g*8.0,sqrt(800.0)/8.0))
	assert(is_equal_approx(bays.b,0.48) and is_equal_approx(bays.a,0.63))
	var map := {"land":[{"r":[[0,0,3000,0,3000,2400,0,2400]]}],
		"sidewalk":[{"r":[[200,100,1900,100,1900,1000,200,1000],
			[400,200,1600,200,1600,800,400,800]]}],
		"park":[{"r":[[100,1200,1400,1200,1400,2000,100,2000]]}]}
	var terrain: Image = large.ground_image(map)
	assert(terrain.get_size()==Vector2i(512,512) and terrain.has_mipmaps())
	assert(terrain.get_pixel(400,60).a==0.0) # offshore
	assert(terrain.get_pixel(22,90).r>0.35) # pavement
	assert(terrain.get_pixel(76,90).r<0.19 and terrain.get_pixel(76,90).a==1.0) # sidewalk hole
	assert(terrain.get_pixel(40,330).g>terrain.get_pixel(40,330).r) # north park
	var box := World.ReflectionField.facade_box(diagonal,bays)
	assert(is_equal_approx(box.r,5) and is_equal_approx(box.g,15))
	assert(is_equal_approx(box.b,sqrt(200.0)) and is_equal_approx(box.a,sqrt(50.0)))
	var skew := World._ring2([[0,0],[20,20],[2,30],[-10,10]])
	assert(World.ReflectionField.facade_box(skew,bays)==Color.TRANSPARENT)
	assert(World.ReflectionField.facade_box(diagonal,Color.TRANSPARENT)==Color.TRANSPARENT)
	# Two variants sharing the same base family have different coatings.
	var neutral := Color(0.2,0.2,0.2)
	var bronze := World.ReflectionField.pane_color("madison#bronze",0.5,neutral)
	var smoke := World.ReflectionField.pane_color("madison",0.5,neutral)
	assert(bronze.r>bronze.b and smoke.r<smoke.b)
	assert(World.ReflectionField.pane_color("madison#bronze",0.8,neutral)!=bronze)
	assert(World.ReflectionField.pane_color("brick",0.5,neutral)==neutral)
	var a := [[98,18],[126,18],[126,44],[98,44]]
	var b := [[120,20],[144,20],[144,42],[120,42]]
	var l := [[-112,94],[-76,94],[-76,104],[-102,104],[-102,120],[-112,120]]
	w.P={"source":{"extent":[-128,-64,256,192]},"buildings":[],"parcels":[]}
	for row in [["a",a,24.5],["b",b,11.0],["l",l,16.0]]:
		w.P.parcels.append({"bbl":row[0],"ring":row[1]})
		w.P.buildings.append({"bbl":row[0],"cls":"office","deco":"","year":1988,"tone":0,
			"base":0,"height":row[2],"floors":6,"roof":1,"ring":row[1]})
	w.P.ground = map
	w.P.landmarks=[{"parts":[{"t":"vol","r":[8,8,32,8,32,32,8,32],"z1":24.0},
		{"t":"loft","secs":[{"r":[12,12,24,12,24,24,12,24],"z":82.0}]}]}]
	w._make_materials()
	w._build_buildings()
	var f = w.reflection_field
	assert(f.image.get_format()==Image.FORMAT_RGBAH and f.image.get_size()==Vector2i(192,128))
	assert(w.roofs_mat.get_shader_parameter("city_heights")==f.texture)
	assert(w.roofs_mat.get_shader_parameter("field_bounds")==Vector4(-128,-64,384,256))
	assert(f.uploads==1)
	assert(sample(f,15,15)==82.0 and sample(f,29,29)==24.0)
	for mat in [w.wall_mat]+w.wall_mats.values():
		assert(mat.get_shader_parameter("city_heights")==f.texture)
		assert(mat.get_shader_parameter("city_bays")==f.grid_texture)
		assert(mat.get_shader_parameter("has_city_boxes") and mat.get_shader_parameter("city_boxes")==f.boxes_texture)
		assert(mat.get_shader_parameter("has_city_ground") and mat.get_shader_parameter("city_ground")==f.ground_texture)
		assert(mat.get_shader_parameter("field_bounds")==Vector4(-128,-64,384,256))
		assert(mat.get_shader_parameter("field_texel")==Vector2(2,2))
	assert(sample(f,-107,113)==16 and sample(f,-83,113)==0 and sample(f,-83,99)==16)
	# The two sides of the narrow return have distinct finite segments.
	var outer: Color = f.boxes.get_pixel(9,87)
	var court: Color = f.boxes.get_pixel(11,87)
	assert(outer.r==-112 and outer.g==107 and outer.b==-13)
	assert(court.r==-102 and court.g==112 and court.b==-8)
	assert(absf(cos(outer.a))<0.002 and absf(cos(court.a))<0.002)
	assert(f.boxes.get_pixel(22,87)==Color.TRANSPARENT)
	assert(sample(f,123,29)==24.5 and sample(f,131,29)==11)
	assert(w.cell_of_bbl.a!=w.cell_of_bbl.b)
	var initial_ground = f.ground_texture
	var initial_boxes = f.boxes_texture
	var box_a: Color = f.boxes.get_pixel(117,46)
	assert(box_a==Color(112,31,14,13))
	assert(f.boxes.get_pixel(71,39)==Color.TRANSPARENT)
	var initial_grid = f.grid_texture
	var original: Color = f.grid.get_pixel(117,46)
	assert(original.a>0.0 and f.grid.get_pixel(71,39).a==0.0) # Landmark has no facade layout.
	w.set_shop_vacancy([{"bbl":"a","vacant":1}])
	w.rebuild_due_cells(false)
	assert(f.uploads==1)
	var player := {"bbl":"a","cls":"office","h":71.0,"floors":20,"year":2026,"cov":1,
		"design":{"facade":"avenue"},"tiers":[{"ring":a,"base":0,"top":14.0},
		{"ring":[[102,22],[114,22],[114,34],[102,34]],"base":14,"top":71.0}]}
	w.set_dyn([player])
	w.rebuild_due_cells(false)
	assert(f.uploads==2 and sample(f,107,29)==71 and sample(f,123,29)==14)
	assert(f.grid.get_pixel(117,46)!=original)
	assert(f.boxes.get_pixel(117,46)==Color(108,28,6,6))
	var finish: Color = f.image.get_pixelv(Vector2i(117,46))
	var paint_only := player.duplicate(true)
	paint_only.design.facade="avenue#blue"
	w.set_dyn([paint_only])
	w.rebuild_due_cells(false)
	var painted: Color = f.image.get_pixelv(Vector2i(117,46))
	print("COLOR ",finish," ",painted," uploads ",f.uploads)
	assert(painted.r==71 and painted!=finish and f.uploads==3)
	w.set_dyn([{"bbl":"a","cls":"office","h":0,"floors":0}])
	w.rebuild_due_cells(false)
	assert(f.uploads==4 and sample(f,107,29)==0 and sample(f,123,29)==11)
	assert(f.boxes.get_pixel(117,46)==Color.TRANSPARENT)
	assert(f.grid.get_pixel(117,46)==Color.TRANSPARENT and f.grid.get_pixel(125,46).a>0.0)
	w.set_dyn([])
	w.rebuild_due_cells(false)
	assert(f.uploads==5 and sample(f,107,29)==24.5 and sample(f,123,29)==24.5)
	assert(sample(f,-107,113)==16)
	assert(f.ground_texture==initial_ground)
	assert(f.grid_texture==initial_grid and f.grid.get_pixel(117,46)==original)
	assert(f.boxes_texture==initial_boxes and f.boxes.get_pixel(117,46)==box_a)
	# A second owner can hide a return in the same tile. Removing it
	# must restore all the cached spans, including the empty courtyard.
	var initial_faces: PackedByteArray = f.boxes.get_data()
	var cover := World._ring2([[-116,90],[-80,90],[-80,122],[-116,122]])
	f.replace("temporary",[[cover,86.0,Color.WHITE,original]])
	f.flush()
	assert(f.boxes.get_pixel(11,87).b>0.0)
	f.replace("temporary",[])
	f.flush()
	assert(f.boxes.get_data()==initial_faces)
	print("PASS reflection field bounds, orientation, concavity, material bindings, overlap, player tiers, vacancy, demolition and restoration")
	quit()

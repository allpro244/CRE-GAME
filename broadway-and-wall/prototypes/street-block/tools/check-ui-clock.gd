# Run with --script against a shell-dev project with a renderer. Exercise
# the two viewport clocks without loading the city or needing WebView2.
extends SceneTree

class TestShell extends "res://shell.gd":
	func _ready() -> void:
		set_process(false)
		transit.free() # The production _ready attaches it to the city.

func _initialize() -> void:
	run.call_deferred()

func run() -> void:
	var shell := TestShell.new()
	root.add_child(shell)
	var city := ColorRect.new()
	city.size = Vector2(64,64)
	root.add_child(city)
	var preview := SubViewport.new()
	preview.size = Vector2i(64,64)
	root.add_child(preview)
	var building := ColorRect.new()
	building.size = city.size
	preview.add_child(building)
	await process_frame

	shell.paused = true
	shell._apply_pause()
	var hz := int(round(DisplayServer.screen_get_refresh_rate()))
	assert(Engine.max_fps == (mini(hz,240) if hz > 0 else 240))
	city.color = Color.RED
	shell._update_paused_city(0)
	await RenderingServer.frame_post_draw
	assert(root.get_texture().get_image().get_pixel(32,32).r > 0.9)

	await process_frame
	city.color = Color.BLUE
	building.color = Color.GREEN
	preview.render_target_update_mode = SubViewport.UPDATE_ONCE
	shell._update_paused_city(5000)
	await RenderingServer.frame_post_draw
	assert(root.get_texture().get_image().get_pixel(32,32).r > 0.9)
	assert(preview.get_texture().get_image().get_pixel(32,32).g > 0.9)

	await process_frame
	shell._update_paused_city(84000)
	await RenderingServer.frame_post_draw
	assert(root.get_texture().get_image().get_pixel(32,32).b > 0.9)

	await process_frame
	shell.paused = false
	shell._apply_pause()
	city.color = Color.GREEN
	await RenderingServer.frame_post_draw
	assert(root.get_texture().get_image().get_pixel(32,32).g > 0.9)
	print("PASS UI clock, paused city, independent preview and live city resume")
	quit()

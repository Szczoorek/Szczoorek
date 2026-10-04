extends SceneTree
func _initialize():
	var stack := ["res://"]
	while stack.size() > 0:
		var d: String = stack.pop_back()
		for f in DirAccess.get_files_at(d):
			if f.ends_with(".gd"):
				var s = load(d.path_join(f))
				if s == null or not s.can_instantiate():
					print("BROKEN: ", d.path_join(f))
		for sub in DirAccess.get_directories_at(d):
			if not sub.begins_with("."):
				stack.append(d.path_join(sub))
	print("compile check done")
	quit()

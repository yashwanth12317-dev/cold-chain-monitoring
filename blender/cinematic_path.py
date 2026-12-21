"""Camera and truck animation for the intro film (one continuous take).

Frame 1  : low hero shot, the truck comes at the camera out of the fog
Frame 34 : tracking alongside, the livery reads
Frame 62 : rear three-quarter, the camera starts to climb
Frame 96 : straight above the road, ready to hand over to the live map
"""
import bpy

FRAMES = 96
SPEED = 0.45          # metres the truck moves per frame


def animate(scene, rig, cam, LB, X0):
    scene.render.fps = 24
    scene.render.use_motion_blur = True
    scene.render.motion_blur_shutter = 0.5
    scene.render.use_persistent_data = True

    target = bpy.data.objects.new("CamTarget", None)
    scene.collection.objects.link(target)
    con = cam.constraints.new("TRACK_TO")
    con.target = target
    con.track_axis = "TRACK_NEGATIVE_Z"
    con.up_axis = "UP_Y"

    # camera (relative to the truck), look-at point (relative to the truck), lens, focus
    keys = [
        (1, (X0 + 6.8, -4.6, 0.5), (X0 - 0.2, 0.2, 1.9), 24),
        (34, (0.6, -10.5, 1.4), (0.3, 0, 1.9), 32),
        (62, (-LB / 2 - 7.5, -6.5, 4.6), (0.2, 0, 1.4), 30),
        (FRAMES, (0.4, -1.5, 42.0), (0.4, 0, 0), 28),
    ]
    for f, c, l, lens in keys:
        dx = SPEED * (f - 1)
        rig.location = (dx, 0, 0)
        rig.keyframe_insert("location", frame=f)
        cam.location = (c[0] + dx, c[1], c[2])
        cam.keyframe_insert("location", frame=f)
        target.location = (l[0] + dx, l[1], l[2])
        target.keyframe_insert("location", frame=f)
        cam.data.lens = lens
        cam.data.keyframe_insert("lens", frame=f)
        cam.data.dof.focus_distance = ((c[0] - l[0]) ** 2 + (c[1] - l[1]) ** 2 + (c[2] - l[2]) ** 2) ** 0.5
        cam.data.dof.keyframe_insert("focus_distance", frame=f)
    # the truck drives at a steady speed; the camera eases between its marks
    for fc in _fcurves(rig):
        for kp in fc.keyframe_points:
            kp.interpolation = "LINEAR"
    _extend_linear(rig)
    # a wide dark field below the road so the top-down view isn't empty
    bpy.ops.mesh.primitive_plane_add(size=1, location=(20, 0, -0.02))
    g = bpy.context.object
    g.scale = (700, 400, 1)
    m = bpy.data.materials.new("Field"); m.use_nodes = True
    b = m.node_tree.nodes["Principled BSDF"]
    b.inputs["Base Color"].default_value = (0.012, 0.016, 0.012, 1); b.inputs["Roughness"].default_value = 0.95
    g.data.materials.append(m)


def _fcurves(obj):
    ad = obj.animation_data
    if not ad or not ad.action:
        return []
    act = ad.action
    if hasattr(act, "fcurves"):
        return list(act.fcurves)
    # Blender 5 layered actions
    out = []
    for layer in act.layers:
        for strip in layer.strips:
            for bag in strip.channelbags:
                out.extend(bag.fcurves)
    return out


def _extend_linear(obj):
    for fc in _fcurves(obj):
        fc.extrapolation = "LINEAR"

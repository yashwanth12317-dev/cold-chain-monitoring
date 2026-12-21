"""
FrostGuard reefer truck parts, modelled in Blender and exported as one GLB for Three.js.

Run headless (no Blender UI needed):
    blender --background --python blender/build_reefer_truck.py
or with the `bpy` wheel from PyPI:
    python blender/build_reefer_truck.py

Output: frontend/public/models/reefer_truck.glb with three named parts:
    Cab         cab-over cab, back face at x=0, front axle at x=0.95, ground at z=0
    Wheel       one wheel, centre at origin, outer face toward -Y (Three.js +Z)
    ReeferUnit  front-mounted refrigeration unit, back face at x=0

Units are metres. Blender X = truck forward, Z = up. The glTF exporter turns Z-up into Y-up.
The cargo box, doors and interior stay procedural in ReeferTruck.jsx (they drive the heat map,
cutaway and tap-to-probe), so the box length can still change per truck.
"""
import math
import os

import bpy  # noqa: E402  (import bpy first: it registers bmesh/mathutils)
import bmesh
from mathutils import Matrix, Vector

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, "..", "frontend", "public", "models", "reefer_truck.glb")


# --------------------------------------------------------------------------- scene + materials
def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def material(name, color, metallic=0.0, rough=0.5, coat=0.0, emit=None, emit_strength=0.0, alpha=1.0):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    b = m.node_tree.nodes["Principled BSDF"]
    b.inputs["Base Color"].default_value = (*color, 1.0)
    b.inputs["Metallic"].default_value = metallic
    b.inputs["Roughness"].default_value = rough
    if coat:
        b.inputs["Coat Weight"].default_value = coat
        b.inputs["Coat Roughness"].default_value = 0.08
    if emit:
        b.inputs["Emission Color"].default_value = (*emit, 1.0)
        b.inputs["Emission Strength"].default_value = emit_strength
    if alpha < 1.0:
        b.inputs["Alpha"].default_value = alpha
        try:
            m.surface_render_method = "BLENDED"
        except AttributeError:
            m.blend_method = "BLEND"
    return m


def srgb(h):
    h = h.lstrip("#")
    c = [int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    return tuple(x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in c)


MATS = {}


def make_materials():
    MATS.update({
        # CabPaint and Accent are recoloured per truck in Three.js.
        "CabPaint": material("CabPaint", srgb("#F2F4F6"), metallic=0.25, rough=0.28, coat=1.0),
        "Accent": material("Accent", srgb("#FFC400"), metallic=0.2, rough=0.35, coat=0.8),
        "Glass": material("Glass", srgb("#0B1A26"), metallic=0.1, rough=0.03, alpha=0.82),
        "Chrome": material("Chrome", srgb("#EEF3F6"), metallic=1.0, rough=0.1),
        "Alu": material("Alu", srgb("#C9D2D9"), metallic=0.9, rough=0.3),
        "Steel": material("Steel", srgb("#AEB6BD"), metallic=0.6, rough=0.38),
        "Rubber": material("Rubber", srgb("#16191C"), rough=0.9),
        "Plastic": material("Plastic", srgb("#1C2024"), metallic=0.1, rough=0.6),
        "Trim": material("Trim", srgb("#2E343A"), metallic=0.3, rough=0.55),
        "Lamp": material("Lamp", srgb("#FFF7E6"), rough=0.08, emit=srgb("#FFF1C9"), emit_strength=2.0),
        "Lens": material("Lens", srgb("#DDE6EE"), metallic=0.0, rough=0.02, alpha=0.45),
        "Amber": material("Amber", srgb("#FFB000"), rough=0.2, emit=srgb("#FF9A00"), emit_strength=1.5),
        "Red": material("Red", srgb("#B01020"), rough=0.25, emit=srgb("#D01828"), emit_strength=0.8),
        "Housing": material("Housing", srgb("#E9EEF2"), metallic=0.15, rough=0.4, coat=0.4),
    })


# --------------------------------------------------------------------------- mesh helpers
PARTS = {}  # root name -> list of objects


def link(obj, root, mat):
    obj.data.materials.clear()
    obj.data.materials.append(MATS[mat])
    PARTS.setdefault(root, []).append(obj)
    return obj


def new_obj(name, bm):
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    ob = bpy.data.objects.new(name, me)
    bpy.context.collection.objects.link(ob)
    return ob


def box(root, mat, size, loc, rot=(0, 0, 0), bevel=0.0, segs=3):
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    bmesh.ops.scale(bm, vec=Vector(size), verts=bm.verts)
    ob = new_obj(f"{root}_{mat}_box", bm)
    ob.location = loc
    ob.rotation_euler = rot
    if bevel:
        mod = ob.modifiers.new("bevel", "BEVEL")
        mod.width = bevel
        mod.segments = segs
        mod.limit_method = "ANGLE"
    return link(ob, root, mat)


def cyl(root, mat, r, depth, loc, rot=(0, 0, 0), segs=32, bevel=0.0, r2=None):
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, segments=segs, radius1=r, radius2=r if r2 is None else r2, depth=depth)
    ob = new_obj(f"{root}_{mat}_cyl", bm)
    ob.location = loc
    ob.rotation_euler = rot
    if bevel:
        mod = ob.modifiers.new("bevel", "BEVEL")
        mod.width = bevel
        mod.segments = 2
        mod.limit_method = "ANGLE"
    return link(ob, root, mat)


def prism(root, mat, pts, y0, y1, bevel=0.0, segs=3, name="prism"):
    """Extrude a side profile [(x, z), …] across Y from y0 to y1."""
    bm = bmesh.new()
    a = [bm.verts.new((x, y0, z)) for x, z in pts]
    b = [bm.verts.new((x, y1, z)) for x, z in pts]
    bm.faces.new(a[::-1])
    bm.faces.new(b)
    n = len(pts)
    for i in range(n):
        j = (i + 1) % n
        bm.faces.new((a[i], a[j], b[j], b[i]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    ob = new_obj(f"{root}_{mat}_{name}", bm)
    if bevel:
        mod = ob.modifiers.new("bevel", "BEVEL")
        mod.width = bevel
        mod.segments = segs
        mod.limit_method = "ANGLE"
        mod.angle_limit = math.radians(25)
        mod.harden_normals = True
    return link(ob, root, mat)


def lathe(root, mat, profile, segs=64, name="lathe"):
    """Spin a profile [(radius, y), …] around the Y axis."""
    bm = bmesh.new()
    verts = [bm.verts.new((r, y, 0)) for r, y in profile]
    edges = [bm.edges.new((verts[i], verts[i + 1])) for i in range(len(verts) - 1)]
    bmesh.ops.spin(bm, geom=verts + edges, cent=(0, 0, 0), axis=(0, 1, 0), angle=math.tau, steps=segs, use_duplicate=False)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    ob = new_obj(f"{root}_{mat}_{name}", bm)
    return link(ob, root, mat)


def cut(target, cutter):
    mod = target.modifiers.new("cut", "BOOLEAN")
    mod.operation = "DIFFERENCE"
    mod.solver = "EXACT"
    mod.object = cutter
    cutter.hide_render = True
    cutter.hide_set(True)
    return mod


def cutter_cyl(r, depth, loc, rot=(math.pi / 2, 0, 0), segs=48):
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, segments=segs, radius1=r, radius2=r, depth=depth)
    ob = new_obj("cutter", bm)
    ob.location = loc
    ob.rotation_euler = rot
    return ob


def cutter_box(size, loc, rot=(0, 0, 0)):
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    bmesh.ops.scale(bm, vec=Vector(size), verts=bm.verts)
    ob = new_obj("cutter", bm)
    ob.location = loc
    ob.rotation_euler = rot
    return ob


def on_line(a, b, t):
    return (a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t)


# --------------------------------------------------------------------------- cab
W = 1.05            # half width of the cab
AXLE_X, AXLE_Z, ARCH_R = 0.95, 0.52, 0.64
WS_TOP, WS_BOT = (1.60, 3.00), (1.84, 2.08)      # windshield edge in the side profile
NOSE_BOT = (1.94, 1.18)


def nose_x(z):
    """x of the front face at height z (between windshield base and bumper)."""
    t = (WS_BOT[1] - z) / (WS_BOT[1] - NOSE_BOT[1])
    return WS_BOT[0] + (NOSE_BOT[0] - WS_BOT[0]) * t


def build_cab():
    R = "Cab"
    profile = [
        (0.0, 0.66), (0.0, 2.98), (0.04, 3.06), (0.12, 3.09),
        (1.40, 3.09), (1.52, 3.07), WS_TOP, WS_BOT, NOSE_BOT,
        (1.96, 0.98), (1.96, 0.66),
    ]
    body = prism(R, "CabPaint", profile, -W, W, bevel=0.13, segs=8, name="body")
    cut(body, cutter_cyl(ARCH_R, 2.6, (AXLE_X, 0, AXLE_Z)))
    # flat floor pan under the cab
    box(R, "Trim", (1.9, 2.0, 0.08), (0.96, 0, 0.66))

    # wheel-arch trim (black mudguard lip), both sides
    for s in (1, -1):
        ring = cyl(R, "Plastic", ARCH_R + 0.045, 0.16, (AXLE_X, s * (W - 0.04), AXLE_Z), rot=(math.pi / 2, 0, 0), segs=56)
        cut(ring, cutter_cyl(ARCH_R - 0.01, 0.5, (AXLE_X, s * (W - 0.04), AXLE_Z)))
        cut(ring, cutter_box((2.0, 0.6, 2.0), (AXLE_X, s * (W - 0.04), 0.66 - 1.0)))
        # mud flap behind the wheel
        box(R, "Rubber", (0.02, 0.36, 0.42), (AXLE_X - 0.7, s * 0.86, 0.38))

    # windshield: rubber frame + glass, following the rake
    d = Vector((WS_BOT[0] - WS_TOP[0], 0, WS_BOT[1] - WS_TOP[1]))
    L = d.length
    ang = math.atan2(-d.z, d.x)          # rotation about Y so the box's X runs down the glass
    mid = Vector(((WS_TOP[0] + WS_BOT[0]) / 2, 0, (WS_TOP[1] + WS_BOT[1]) / 2))
    nrm = Vector((-d.z, 0, d.x)).normalized()
    if nrm.x < 0:
        nrm.negate()
    box(R, "Plastic", (L - 0.02, 1.96, 0.02), mid + nrm * 0.068, rot=(0, ang, 0), bevel=0.01)
    box(R, "Glass", (L - 0.1, 1.86, 0.012), mid + nrm * 0.08, rot=(0, ang, 0), bevel=0.005)
    # centre strip, wipers
    for y in (-0.48, 0.36):
        p = Vector((WS_BOT[0] - 0.02, y, WS_BOT[1] + 0.1)) + nrm * 0.09
        box(R, "Plastic", (0.02, 0.58, 0.018), p, rot=(0.0, ang, 0.12))

    # side windows, door shut lines, handles, steps
    for s in (1, -1):
        y = s * (W + 0.002)
        win = [(0.24, 2.9), (1.46, 2.9), (1.62, 2.26), (0.24, 2.26)]
        prism(R, "Plastic", [(x - 0.03 if i in (0, 3) else x + 0.02, z + (0.03 if i < 2 else -0.03)) for i, (x, z) in enumerate(win)], y, y + s * 0.01, name="winframe")
        prism(R, "Glass", win, y + s * 0.006, y + s * 0.014, name="window")
        # quarter glass behind the door
        prism(R, "Glass", [(0.06, 2.88), (0.16, 2.88), (0.16, 2.3), (0.06, 2.3)], y, y + s * 0.012, name="quarter")
        for (x0, z0, x1, z1) in ((0.19, 1.0, 0.19, 2.96), (1.0, 1.0, 1.62, 1.0)):
            box(R, "Plastic", (max(abs(x1 - x0), 0.008), 0.006, max(abs(z1 - z0), 0.008)), ((x0 + x1) / 2, y, (z0 + z1) / 2))
        # door front shut line follows the A-pillar
        a, b = (1.66, 2.26), (1.78, 1.0)
        dl = math.hypot(b[0] - a[0], b[1] - a[1])
        box(R, "Plastic", (0.008, 0.006, dl), ((a[0] + b[0]) / 2, y, (a[1] + b[1]) / 2), rot=(0, math.atan2(a[0] - b[0], a[1] - b[1]), 0))
        box(R, "Chrome", (0.2, 0.03, 0.04), (0.42, y + s * 0.012, 2.08), bevel=0.012)
        box(R, "Plastic", (0.26, 0.02, 0.07), (0.42, y + s * 0.004, 2.08), bevel=0.01)
        # access steps behind the front wheel
        for z in (0.48, 0.86):
            box(R, "Alu", (0.26, 0.28, 0.04), (0.17, s * (W - 0.12), z), bevel=0.01)
        box(R, "Plastic", (0.03, 0.3, 0.5), (0.03, s * (W - 0.12), 0.66))
        # grab handle on the A-pillar
        cyl(R, "Chrome", 0.016, 0.7, (1.62, s * (W + 0.05), 2.05), rot=(0, -0.2, 0), segs=12)
        # side indicator
        box(R, "Amber", (0.1, 0.02, 0.045), (1.74, y + s * 0.006, 1.6), bevel=0.01)

        # mirrors: arm + main mirror + wide-angle mirror
        cyl(R, "Plastic", 0.018, 0.34, (1.58, s * (W + 0.16), 2.72), rot=(math.pi / 2, 0, 0), segs=12)
        cyl(R, "Plastic", 0.018, 0.34, (1.58, s * (W + 0.16), 2.14), rot=(math.pi / 2, 0, 0), segs=12)
        cyl(R, "Plastic", 0.018, 0.62, (1.58, s * (W + 0.32), 2.43), segs=12)
        box(R, "Plastic", (0.09, 0.2, 0.42), (1.6, s * (W + 0.36), 2.48), bevel=0.03)
        box(R, "Chrome", (0.01, 0.17, 0.38), (1.555, s * (W + 0.36), 2.48))
        box(R, "Plastic", (0.08, 0.18, 0.18), (1.6, s * (W + 0.34), 2.12), bevel=0.03)
        box(R, "Chrome", (0.01, 0.15, 0.15), (1.558, s * (W + 0.34), 2.12))

    # front: grille, logo bar, headlamps, indicators, bumper, fog lamps
    slope = math.atan2(NOSE_BOT[0] - WS_BOT[0], WS_BOT[1] - NOSE_BOT[1])
    gz0, gz1 = 1.32, 1.92
    gx = nose_x((gz0 + gz1) / 2)
    box(R, "Plastic", (0.05, 1.22, gz1 - gz0), (gx + 0.01, 0, (gz0 + gz1) / 2), rot=(0, -slope, 0), bevel=0.02)
    box(R, "Chrome", (0.02, 1.28, 0.035), (nose_x(gz1) + 0.035, 0, gz1 + 0.02), rot=(0, -slope, 0), bevel=0.01)
    box(R, "Chrome", (0.02, 1.28, 0.035), (nose_x(gz0) + 0.035, 0, gz0 - 0.02), rot=(0, -slope, 0), bevel=0.01)
    for i in range(6):
        z = gz0 + 0.07 + i * (gz1 - gz0 - 0.14) / 5
        box(R, "Chrome" if i % 2 else "Trim", (0.02, 1.16, 0.03), (nose_x(z) + 0.04, 0, z), rot=(0, -slope, 0), bevel=0.006)
    # accent bar above the grille (recoloured per truck)
    box(R, "Accent", (0.02, 0.9, 0.05), (nose_x(2.0) + 0.04, 0, 2.0), rot=(0, -slope, 0), bevel=0.01)
    for s in (1, -1):
        # headlamp cluster: housing, reflector, lens
        hz = 1.62
        hx = nose_x(hz)
        box(R, "Plastic", (0.06, 0.34, 0.22), (hx + 0.01, s * 0.8, hz), rot=(0, -slope, 0), bevel=0.03)
        box(R, "Chrome", (0.02, 0.3, 0.18), (hx + 0.035, s * 0.8, hz), rot=(0, -slope, 0), bevel=0.02)
        cyl(R, "Lamp", 0.06, 0.03, (hx + 0.05, s * 0.86, hz + 0.01), rot=(0, math.pi / 2 - slope, 0), segs=24)
        cyl(R, "Lamp", 0.045, 0.03, (hx + 0.05, s * 0.72, hz + 0.01), rot=(0, math.pi / 2 - slope, 0), segs=24)
        box(R, "Lens", (0.012, 0.32, 0.2), (hx + 0.065, s * 0.8, hz), rot=(0, -slope, 0), bevel=0.02)
        box(R, "Amber", (0.03, 0.12, 0.06), (nose_x(1.45) + 0.03, s * 0.86, 1.45), rot=(0, -slope, 0), bevel=0.01)
        # wrap-around corner panel
        box(R, "Trim", (0.24, 0.05, 0.6), (nose_x(1.5) - 0.12, s * (W - 0.005), 1.5), bevel=0.02)

    # bumper with step pads and fog lamps
    box(R, "Trim", (0.2, 2.14, 0.34), (1.93, 0, 0.82), bevel=0.05, segs=4)
    box(R, "Plastic", (0.05, 0.6, 0.1), (2.03, 0, 0.72), bevel=0.01)
    for s in (1, -1):
        cyl(R, "Chrome", 0.055, 0.04, (2.03, s * 0.74, 0.8), rot=(0, math.pi / 2, 0), segs=24)
        cyl(R, "Lamp", 0.042, 0.042, (2.035, s * 0.74, 0.8), rot=(0, math.pi / 2, 0), segs=24)
        box(R, "Plastic", (0.06, 0.3, 0.03), (2.0, s * 0.42, 0.98), bevel=0.01)
    # tow hook
    box(R, "Plastic", (0.06, 0.1, 0.06), (2.05, -0.4, 0.68), bevel=0.01)

    # roof: sun visor + three marker lamps + antenna
    box(R, "Plastic", (0.34, 1.96, 0.03), (1.5, 0, 3.08), rot=(0, 0.42, 0), bevel=0.01)
    for y in (-0.5, 0, 0.5):
        box(R, "Amber", (0.08, 0.12, 0.04), (1.44, y, 3.1), bevel=0.012)
    cyl(R, "Plastic", 0.006, 0.4, (0.3, 0.8, 3.28), segs=8)

    # rear of cab: back panel detail + air intake snorkel
    box(R, "Trim", (0.02, 1.7, 1.6), (-0.005, 0, 1.9), bevel=0.01)
    cyl(R, "Plastic", 0.09, 1.7, (0.08, W - 0.08, 2.2), segs=20)
    cyl(R, "Plastic", 0.11, 0.18, (0.08, W - 0.08, 3.1), segs=20, bevel=0.02)


# --------------------------------------------------------------------------- wheel
TYRE = [
    (0.30, -0.15), (0.36, -0.156), (0.44, -0.162), (0.495, -0.155), (0.52, -0.135),
    (0.532, -0.1), (0.535, -0.05), (0.535, 0.05), (0.532, 0.1), (0.52, 0.135),
    (0.495, 0.155), (0.44, 0.162), (0.36, 0.156), (0.30, 0.15),
]


def build_wheel():
    R = "Wheel"
    lathe(R, "Rubber", TYRE, segs=72, name="tyre")
    # tread blocks in two staggered rows plus a centre rib
    n = 44
    for i in range(n):
        a = i / n * math.tau
        for row, off in ((-1, 0.0), (1, 0.5)):
            aa = a + off * math.tau / n
            r = 0.54
            y = row * 0.075
            b = box(R, "Rubber", (0.052, 0.11, 0.02), (math.cos(aa) * r, y, math.sin(aa) * r), rot=(0, -aa + math.pi / 2, 0))
            b.rotation_euler = (0, math.pi / 2 - aa, 0)
    # steel rim barrel + dish with hand holes
    lathe(R, "Steel", [(0.29, 0.13), (0.3, 0.1), (0.3, -0.1), (0.29, -0.13)], segs=48, name="barrel")
    dish = cyl(R, "Steel", 0.29, 0.03, (0, -0.1, 0), rot=(math.pi / 2, 0, 0), segs=48)
    for i in range(6):
        a = i / 6 * math.tau
        cut(dish, cutter_cyl(0.045, 0.2, (math.cos(a) * 0.2, -0.1, math.sin(a) * 0.2), segs=20))
    # hub, cap, nuts
    cyl(R, "Steel", 0.13, 0.06, (0, -0.13, 0), rot=(math.pi / 2, 0, 0), segs=32, bevel=0.01)
    cyl(R, "Chrome", 0.075, 0.05, (0, -0.17, 0), rot=(math.pi / 2, 0, 0), segs=32, r2=0.05)
    for i in range(8):
        a = i / 8 * math.tau
        cyl(R, "Chrome", 0.019, 0.04, (math.cos(a) * 0.1, -0.165, math.sin(a) * 0.1), rot=(math.pi / 2, 0, 0), segs=6)
    # dark inner face so you can't see through the rim
    cyl(R, "Plastic", 0.29, 0.01, (0, 0.06, 0), rot=(math.pi / 2, 0, 0), segs=48)


# --------------------------------------------------------------------------- refrigeration unit
def build_reefer():
    R = "ReeferUnit"
    D, H, Wd = 0.44, 0.6, 0.84     # depth, half height … half width
    body = prism(R, "Housing", [(0.0, -0.3), (D - 0.04, -0.3), (D, -0.24), (D, 0.24), (D - 0.06, 0.3), (0.0, 0.3)], -Wd, Wd, bevel=0.04, segs=4, name="housing")
    # recessed grille with two fans
    for y in (-0.38, 0.38):
        cut(body, cutter_cyl(0.2, 0.2, (D, y, -0.02), rot=(0, math.pi / 2, 0), segs=48))
        cyl(R, "Plastic", 0.2, 0.08, (D - 0.07, y, -0.02), rot=(0, math.pi / 2, 0), segs=48)
        # fan blades
        for k in range(5):
            b = box(R, "Trim", (0.01, 0.17, 0.05), (D - 0.03, y, -0.02), rot=(k * math.tau / 5, 0.0, 0.0))
            b.rotation_euler = (k * math.tau / 5, 0.35, 0)
        cyl(R, "Alu", 0.04, 0.03, (D - 0.025, y, -0.02), rot=(0, math.pi / 2, 0), segs=20)
        # guard: concentric rings + cross bars
        for r in (0.07, 0.13, 0.19):
            ring = cyl(R, "Alu", r + 0.006, 0.01, (D - 0.005, y, -0.02), rot=(0, math.pi / 2, 0), segs=48)
            cut(ring, cutter_cyl(r - 0.006, 0.1, (D - 0.005, y, -0.02), rot=(0, math.pi / 2, 0), segs=48))
        for k in range(2):
            box(R, "Alu", (0.01, 0.4, 0.012), (D - 0.004, y, -0.02), rot=(k * math.pi / 2, 0, 0))
    # louvres on the ends, accent band, control panel, sight glass
    for s in (1, -1):
        for i in range(5):
            box(R, "Trim", (0.24, 0.006, 0.018), (0.22, s * (Wd + 0.002), -0.16 + i * 0.07), bevel=0.004)
    box(R, "Accent", (D - 0.06, Wd * 2 - 0.08, 0.04), ((D - 0.06) / 2 + 0.01, 0, 0.29), bevel=0.012)
    box(R, "Plastic", (0.02, 0.16, 0.1), (D + 0.005, 0, 0.17), bevel=0.01)
    box(R, "Lamp", (0.01, 0.1, 0.03), (D + 0.016, 0, 0.18))
    box(R, "Trim", (0.03, Wd * 2, 0.04), (0.02, 0, -0.32))


# --------------------------------------------------------------------------- finish + export
def finalize():
    view = bpy.context.view_layer
    for root, objs in PARTS.items():
        empty = bpy.data.objects.new(root, None)
        bpy.context.collection.objects.link(empty)
        # apply modifiers, then join everything that shares a material (fewer draw calls)
        by_mat = {}
        for ob in objs:
            view.objects.active = ob
            for o in view.objects:
                o.select_set(False)
            ob.select_set(True)
            for mod in list(ob.modifiers):
                bpy.ops.object.modifier_apply(modifier=mod.name)
            by_mat.setdefault(ob.data.materials[0].name, []).append(ob)
        for mat, group in by_mat.items():
            for o in view.objects:
                o.select_set(False)
            for o in group:
                o.select_set(True)
            view.objects.active = group[0]
            if len(group) > 1:
                bpy.ops.object.join()
            ob = group[0]
            bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
            ob.name = f"{root}_{mat}"
            ob.data.name = ob.name
            me = ob.data
            me.shade_smooth()
            try:
                me.set_sharp_from_angle(angle=math.radians(32))
            except AttributeError:
                pass
            ob.parent = empty
    # remove boolean cutters
    for ob in list(bpy.data.objects):
        if ob.name.startswith("cutter"):
            bpy.data.objects.remove(ob, do_unlink=True)


def export():
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    bpy.ops.export_scene.gltf(
        filepath=os.path.abspath(OUT), export_format="GLB", export_apply=True, export_yup=True,
        export_materials="EXPORT", export_normals=True, export_cameras=False, export_lights=False,
    )
    print("wrote", os.path.abspath(OUT), os.path.getsize(OUT), "bytes")


def main():
    reset()
    make_materials()
    build_cab()
    build_wheel()
    build_reefer()
    finalize()
    export()


if __name__ == "__main__":
    main()

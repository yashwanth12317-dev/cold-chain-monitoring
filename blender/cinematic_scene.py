"""
FrostGuard cinematic: a night highway shot of the reefer truck, rendered in Cycles.

    python blender/cinematic_scene.py --still out.png [--samples 64] [--res 1920x1080] [--shot hero]
    python blender/cinematic_scene.py --frames out_dir/ --start 1 --end 120 [--samples 24] [--res 1600x900]

Uses the parts in frontend/public/models/reefer_truck.glb (run build_reefer_truck.py first) and adds the
cargo box, chassis details, grime, a wet road, street lamps, fog and film lighting.
"""
import argparse
import math
import os
import sys

import bpy  # noqa: E402
from mathutils import Vector

HERE = os.path.dirname(os.path.abspath(__file__))
GLB = os.path.join(HERE, "..", "frontend", "public", "models", "reefer_truck.glb")

LB = 6.2                 # cargo box length
X0 = LB / 2 + 0.25       # back of the cab
REAR_AXLE, FRONT_AXLE = -LB / 2 + 1.25, X0 + 0.95


# --------------------------------------------------------------------------- materials
def nodes_mat(name):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    return m, m.node_tree.nodes, m.node_tree.links, m.node_tree.nodes["Principled BSDF"]


def grime(m, nt, lk, bsdf, base, dirt=(0.16, 0.13, 0.1), height=0.9, amount=0.75, rough=(0.3, 0.75)):
    """Base colour mixed with road grime that builds up toward the bottom, broken up with noise."""
    geo = nt.new("ShaderNodeNewGeometry")
    sep = nt.new("ShaderNodeSeparateXYZ"); lk.new(geo.outputs["Position"], sep.inputs[0])
    ramp = nt.new("ShaderNodeMapRange"); ramp.inputs["From Min"].default_value = 0.35; ramp.inputs["From Max"].default_value = height
    ramp.inputs["To Min"].default_value = amount; ramp.inputs["To Max"].default_value = 0.0
    lk.new(sep.outputs["Z"], ramp.inputs["Value"])
    noise = nt.new("ShaderNodeTexNoise"); noise.inputs["Scale"].default_value = 7; noise.inputs["Detail"].default_value = 12
    lk.new(geo.outputs["Position"], noise.inputs["Vector"])
    streak = nt.new("ShaderNodeTexNoise"); streak.inputs["Scale"].default_value = 3
    mapv = nt.new("ShaderNodeMapping"); mapv.inputs["Scale"].default_value = (6, 6, 0.4)
    lk.new(geo.outputs["Position"], mapv.inputs["Vector"]); lk.new(mapv.outputs[0], streak.inputs["Vector"])
    mul = nt.new("ShaderNodeMath"); mul.operation = "MULTIPLY"
    lk.new(ramp.outputs[0], mul.inputs[0]); lk.new(noise.outputs["Fac"], mul.inputs[1])
    mul2 = nt.new("ShaderNodeMath"); mul2.operation = "MULTIPLY_ADD"; mul2.inputs[2].default_value = 0.0
    lk.new(mul.outputs[0], mul2.inputs[0]); lk.new(streak.outputs["Fac"], mul2.inputs[1])
    clampn = nt.new("ShaderNodeClamp"); lk.new(mul2.outputs[0], clampn.inputs[0])
    mix = nt.new("ShaderNodeMix"); mix.data_type = "RGBA"
    mix.inputs[6].default_value = (*base, 1); mix.inputs[7].default_value = (*dirt, 1)
    lk.new(clampn.outputs[0], mix.inputs[0]); lk.new(mix.outputs[2], bsdf.inputs["Base Color"])
    rr = nt.new("ShaderNodeMapRange"); rr.inputs["To Min"].default_value = rough[0]; rr.inputs["To Max"].default_value = rough[1]
    lk.new(clampn.outputs[0], rr.inputs["Value"]); lk.new(rr.outputs[0], bsdf.inputs["Roughness"])
    bump = nt.new("ShaderNodeBump"); bump.inputs["Strength"].default_value = 0.08
    lk.new(noise.outputs["Fac"], bump.inputs["Height"]); lk.new(bump.outputs[0], bsdf.inputs["Normal"])


def simple(name, col, metal=0.0, rough=0.5, coat=0.0, emit=None, strength=0.0):
    m, nt, lk, b = nodes_mat(name)
    b.inputs["Base Color"].default_value = (*col, 1)
    b.inputs["Metallic"].default_value = metal
    b.inputs["Roughness"].default_value = rough
    if coat:
        b.inputs["Coat Weight"].default_value = coat
    if emit:
        b.inputs["Emission Color"].default_value = (*emit, 1)
        b.inputs["Emission Strength"].default_value = strength
    return m


def upgrade_imported():
    """Give the imported parts film-grade materials."""
    for m in list(bpy.data.materials):
        if not m.use_nodes:
            continue
        b = m.node_tree.nodes.get("Principled BSDF")
        if not b:
            continue
        nt, lk = m.node_tree.nodes, m.node_tree.links
        if m.name.startswith("CabPaint"):
            b.inputs["Coat Weight"].default_value = 1.0
            b.inputs["Metallic"].default_value = 0.35
            grime(m, nt, lk, b, (0.82, 0.84, 0.86), height=1.4, amount=0.6, rough=(0.22, 0.7))
        elif m.name.startswith("Rubber"):
            grime(m, nt, lk, b, (0.03, 0.03, 0.032), dirt=(0.12, 0.1, 0.08), height=1.1, amount=0.5, rough=(0.82, 0.95))
        elif m.name.startswith("Steel") or m.name.startswith("Trim"):
            grime(m, nt, lk, b, tuple(b.inputs["Base Color"].default_value[:3]), height=1.2, amount=0.55, rough=(0.35, 0.8))
        elif m.name.startswith("Lamp"):
            b.inputs["Emission Strength"].default_value = 60
        elif m.name.startswith("Amber"):
            b.inputs["Emission Strength"].default_value = 12
        elif m.name.startswith("Glass"):
            b.inputs["Roughness"].default_value = 0.02
            b.inputs["Base Color"].default_value = (0.01, 0.015, 0.02, 1)


# --------------------------------------------------------------------------- geometry helpers
def cube(size, loc, mat, bevel=0.0, rot=(0, 0, 0), name="part"):
    bpy.ops.mesh.primitive_cube_add(size=1, location=loc, rotation=rot)
    o = bpy.context.object
    o.name = name
    o.scale = size
    bpy.ops.object.transform_apply(scale=True)
    if bevel:
        md = o.modifiers.new("b", "BEVEL"); md.width = bevel; md.segments = 3; md.limit_method = "ANGLE"
    o.data.materials.append(mat)
    bpy.ops.object.shade_smooth()
    return o


def cyl(r, depth, loc, mat, rot=(0, 0, 0), verts=32, name="cyl"):
    bpy.ops.mesh.primitive_cylinder_add(radius=r, depth=depth, location=loc, rotation=rot, vertices=verts)
    o = bpy.context.object
    o.name = name
    o.data.materials.append(mat)
    bpy.ops.object.shade_smooth()
    return o


def text(body, loc, size, mat, side, extrude=0.003):
    bpy.ops.object.text_add(location=loc, rotation=(math.pi / 2, 0, 0 if side < 0 else math.pi))
    t = bpy.context.object
    t.data.body = body; t.data.size = size; t.data.extrude = extrude; t.data.align_x = "CENTER"; t.data.align_y = "CENTER"
    t.data.materials.append(mat)
    return t


def place_parts(rig):
    bpy.ops.import_scene.gltf(filepath=os.path.abspath(GLB))
    objs = {o.name: o for o in bpy.data.objects}
    objs["Cab"].location = (X0, 0, 0)
    objs["ReeferUnit"].location = (LB / 2, 0, 3.4)
    wheel = objs["Wheel"]

    def wheel_at(loc, flip):
        new = wheel.copy(); bpy.context.collection.objects.link(new)
        for c in wheel.children:
            cc = c.copy(); bpy.context.collection.objects.link(cc); cc.parent = new
        new.location = loc
        new.rotation_euler = (0, 0, math.pi if flip else 0)
        return new
    wheels = [wheel_at((FRONT_AXLE, 0.97, 0.52), True)]
    for y, f in ((-1.02, False), (-0.68, False), (0.68, True), (1.02, True)):
        wheels.append(wheel_at((REAR_AXLE, y, 0.52), f))
    wheel.location = (FRONT_AXLE, -0.97, 0.52)
    wheels.append(wheel)
    for o in (objs["Cab"], objs["ReeferUnit"], *wheels):
        o.parent = rig
    return wheels


def build_body(rig, band=(0.01, 0.02, 0.05)):
    box_w = simple("FRP", (0.85, 0.86, 0.87), 0.05, 0.35, coat=0.4)
    m, nt, lk, b = nodes_mat("FRP_grime"); b.inputs["Coat Weight"].default_value = 0.3
    grime(m, nt, lk, b, (0.84, 0.85, 0.86), height=2.2, amount=0.55, rough=(0.28, 0.75)); box_w = m
    navy = simple("Navy", (0.01, 0.02, 0.05), 0.2, 0.3, coat=0.8)
    bandm = simple("Band", band, 0.2, 0.3, coat=0.8)
    yellow = simple("Yellow", (0.95, 0.6, 0.0), 0.1, 0.3, coat=0.8)
    alu = simple("AluB", (0.7, 0.72, 0.74), 0.95, 0.25)
    blk = simple("Chassis", (0.015, 0.015, 0.017), 0.4, 0.55)
    m2, nt2, lk2, b2 = nodes_mat("ChassisGrime"); grime(m2, nt2, lk2, b2, (0.02, 0.02, 0.022), height=1.3, amount=0.7, rough=(0.45, 0.85)); blk = m2
    red = simple("TailRed", (0.4, 0.0, 0.0), 0, 0.2, emit=(1, 0.02, 0.02), strength=30)
    reflect = simple("Reflective", (0.9, 0.9, 0.9), 0.6, 0.15)
    parts = []
    # cargo box with corrugated sides
    parts.append(cube((LB, 2.44, 2.5), (0, 0, 2.43), box_w, 0.03, name="box"))
    n = int(LB / 0.55)
    for i in range(n + 1):
        x = -LB / 2 + 0.06 + i * (LB - 0.12) / n
        for s in (1, -1):
            parts.append(cube((0.04, 0.025, 2.32), (x, s * 1.228, 2.43), box_w, 0.01))
    for s in (1, -1):
        # livery: navy band with a yellow pin-stripe, brand text, reflective tape
        parts.append(cube((LB - 0.2, 0.015, 0.42), (0, s * 1.245, 1.62), bandm, 0.004))
        parts.append(cube((LB - 0.2, 0.015, 0.05), (0, s * 1.246, 1.87), yellow, 0.004))
        parts.append(text("FrostGuard", (0.35 * -s, s * 1.248, 2.62), 0.62, navy, s, 0.006))
        parts.append(text("COLD CHAIN  ·  −18 °C  ·  LIVE MONITORED", (0.35 * -s, s * 1.248, 2.18), 0.12, navy, s))
        for k in range(8):
            parts.append(cube((0.32, 0.01, 0.05), (-LB / 2 + 0.4 + k * (LB - 0.8) / 7, s * 1.25, 1.33), yellow if k % 2 else red))
        parts.append(cube((LB, 0.07, 0.09), (0, s * 1.22, 1.18), alu, 0.01))
        parts.append(cube((LB, 0.07, 0.07), (0, s * 1.22, 3.68), alu, 0.01))
        for k in range(6):
            parts.append(cube((0.12, 0.05, 0.04), (-LB / 2 + 0.4 + k * (LB - 0.8) / 5, s * 1.24, 3.6), yellow))
        # side underrun rails between the axles
        for z in (0.5, 0.78):
            parts.append(cube((REAR_AXLE + 0.6 - (FRONT_AXLE - 0.9) + 2.0, 0.05, 0.09), ((REAR_AXLE + FRONT_AXLE) / 2 - 0.2, s * 1.12, z), alu, 0.01))
    # rear: doors, hinges, locking bars, lights, plate, underrun bar
    parts.append(cube((0.03, 0.02, 2.3), (-LB / 2 - 0.02, 0, 2.43), blk))
    for s in (1, -1):
        for z in (1.5, 2.4, 3.3):
            parts.append(cube((0.06, 0.18, 0.08), (-LB / 2 - 0.04, s * 1.12, z), alu, 0.01))
        for yy in (0.35, 0.75):
            parts.append(cyl(0.02, 2.3, (-LB / 2 - 0.06, s * yy, 2.43), alu, verts=12))
        parts.append(cube((0.08, 0.15, 0.38), (-LB / 2 - 0.04, s * 1.1, 1.0), red, 0.01))
    parts.append(cube((0.1, 2.1, 0.12), (-LB / 2 - 0.25, 0, 0.62), reflect, 0.01))
    # chassis: rails, crossmembers, fuel tank, air tanks, battery box, spare wheel carrier, exhaust
    for s in (1, -1):
        parts.append(cube((LB + 2.3, 0.1, 0.24), (1.1, s * 0.52, 0.92), blk, 0.01))
    for x in (-LB / 2 + 0.4, -1.2, 0.4, 2.0, LB / 2 - 0.2):
        parts.append(cube((0.1, 1.04, 0.14), (x, 0, 0.95), blk))
    parts.append(cyl(0.3, 1.1, (LB / 2 - 0.6, -0.82, 0.74), alu, rot=(0, math.pi / 2, 0), verts=40))
    for x in (0.2, 0.75):
        parts.append(cyl(0.13, 0.5, (x, 0.82, 0.78), blk, rot=(0, math.pi / 2, 0)))
    parts.append(cube((0.55, 0.4, 0.38), (-0.6, -0.82, 0.78), blk, 0.02))
    parts.append(cube((0.36, 2.24, 0.16), (LB / 2 + 0.12, 0, 1.12), blk))
    parts.append(cyl(0.06, 0.9, (X0 + 0.05, 0.85, 0.9), alu, rot=(0, math.pi / 2, 0)))
    for p in parts:
        p.parent = rig
    return box_w


def build_world(wet=True):
    # wet asphalt: dark, puddles of low roughness, fine bump
    m, nt, lk, b = nodes_mat("Asphalt")
    b.inputs["Base Color"].default_value = (0.02, 0.02, 0.022, 1)
    noise = nt.new("ShaderNodeTexNoise"); noise.inputs["Scale"].default_value = 0.35; noise.inputs["Detail"].default_value = 6
    cr = nt.new("ShaderNodeValToRGB"); cr.color_ramp.elements[0].position = 0.52; cr.color_ramp.elements[1].position = 0.6
    cr.color_ramp.elements[0].color = (0.04, 0.04, 0.04, 1); cr.color_ramp.elements[1].color = (0.55, 0.55, 0.55, 1)
    lk.new(noise.outputs["Fac"], cr.inputs[0]); lk.new(cr.outputs[0], b.inputs["Roughness"])
    fine = nt.new("ShaderNodeTexNoise"); fine.inputs["Scale"].default_value = 180; fine.inputs["Detail"].default_value = 4
    bump = nt.new("ShaderNodeBump"); bump.inputs["Strength"].default_value = 0.25
    lk.new(fine.outputs["Fac"], bump.inputs["Height"]); lk.new(bump.outputs[0], b.inputs["Normal"])
    bpy.ops.mesh.primitive_plane_add(size=1, location=(0, 0, 0)); road = bpy.context.object; road.scale = (600, 40, 1)
    road.data.materials.append(m)
    paint = simple("LinePaint", (0.75, 0.73, 0.68), 0, 0.45)
    ypaint = simple("YellowPaint", (0.8, 0.55, 0.05), 0, 0.45)
    for y in (-2.0, 5.3):
        cube((600, 0.15, 0.004), (0, y, 0.002), ypaint if y < 0 else paint)
    for i in range(-40, 40):
        cube((3.0, 0.14, 0.004), (i * 9.0, 1.7, 0.002), paint)
    # street lamps on the far side, sodium-orange
    pole = simple("Pole", (0.08, 0.08, 0.09), 0.8, 0.4)
    head = simple("LampHead", (1, 0.75, 0.4), 0, 0.3, emit=(1.0, 0.55, 0.18), strength=80)
    for i in range(-6, 9):
        for side in (1, -1):
            x = i * 28.0 + (0 if side > 0 else 14.0)
            y0 = 7.2 if side > 0 else -5.6
            cyl(0.11, 9.5, (x, y0, 4.75), pole, verts=12)
            cube((0.1, 2.4, 0.1), (x, y0 - side * 1.1, 9.4), pole)
            cube((0.8, 0.35, 0.12), (x, y0 - side * 2.2, 9.32), head, 0.02)
            bpy.ops.object.light_add(type="SPOT", location=(x, y0 - side * 2.2, 9.2))
            L = bpy.context.object; L.data.energy = 4500; L.data.color = (1.0, 0.58, 0.25); L.data.spot_size = math.radians(110)
            L.data.spot_blend = 0.6; L.data.shadow_soft_size = 0.4
    # distant skyline silhouettes with a few lit windows
    sil = simple("Skyline", (0.005, 0.006, 0.01), 0, 0.9)
    win = simple("Windows", (1, 0.8, 0.5), 0, 0.5, emit=(1.0, 0.7, 0.4), strength=4)
    import random
    random.seed(4)
    for i in range(60):
        w, h = random.uniform(6, 16), random.uniform(8, 45)
        x, y = random.uniform(-200, 250), random.uniform(60, 110)
        cube((w, 6, h), (x, y, h / 2), sil)
        for k in range(int(h / 6)):
            if random.random() < 0.35:
                cube((w * 0.15, 0.1, 0.8), (x + random.uniform(-w / 3, w / 3), y - 3.05, 2 + k * 5.5), win)
    # world: deep blue night with a faint city glow, plus thin fog so light beams show
    sc = bpy.context.scene
    w = bpy.data.worlds.new("Night"); sc.world = w; w.use_nodes = True
    bg = w.node_tree.nodes["Background"]; bg.inputs["Color"].default_value = (0.004, 0.007, 0.016, 1); bg.inputs["Strength"].default_value = 1.0
    bpy.ops.mesh.primitive_cube_add(size=1, location=(10, 0, 8)); fog = bpy.context.object; fog.scale = (120, 80, 16); fog.name = "Fog"
    fm = bpy.data.materials.new("FogVol"); fm.use_nodes = True
    fnt = fm.node_tree.nodes; fnt.remove(fnt["Principled BSDF"])
    vol = fnt.new("ShaderNodeVolumePrincipled"); vol.inputs["Density"].default_value = 0.005; vol.inputs["Anisotropy"].default_value = 0.55
    vol.inputs["Color"].default_value = (0.75, 0.8, 0.9, 1)
    fm.node_tree.links.new(vol.outputs[0], fnt["Material Output"].inputs["Volume"])
    fog.data.materials.append(fm)
    # moon rim light from behind
    bpy.ops.object.light_add(type="SUN", rotation=(math.radians(70), 0, math.radians(160)))
    s = bpy.context.object; s.data.energy = 0.12; s.data.color = (0.55, 0.68, 1.0)
    bpy.ops.object.light_add(type="AREA", location=(-14, -10, 10))
    a = bpy.context.object; a.data.energy = 2500; a.data.size = 8; a.data.color = (0.4, 0.55, 1.0)
    a.rotation_euler = (Vector((0, 0, 2)) - a.location).to_track_quat("-Z", "Y").to_euler()
    # soft key on the near side so the livery reads
    bpy.ops.object.light_add(type="AREA", location=(1.5, -9, 4.5))
    k = bpy.context.object; k.data.energy = 1800; k.data.size = 6; k.data.color = (1.0, 0.86, 0.7)
    k.rotation_euler = (Vector((0.5, 0, 2.2)) - k.location).to_track_quat("-Z", "Y").to_euler()


def headlights(rig):
    for y in (-0.8, 0.8):
        bpy.ops.object.light_add(type="SPOT", location=(X0 + 2.1, y, 1.62))
        L = bpy.context.object; L.data.energy = 5000; L.data.color = (1.0, 0.95, 0.86)
        L.data.spot_size = math.radians(48); L.data.spot_blend = 0.35; L.data.shadow_soft_size = 0.05
        L.rotation_euler = (0, math.radians(-88), 0)
        L.parent = rig
    for y in (-1.1, 1.1):
        bpy.ops.object.light_add(type="POINT", location=(-LB / 2 - 0.3, y, 1.0))
        L = bpy.context.object; L.data.energy = 30; L.data.color = (1, 0.05, 0.05); L.parent = rig


# --------------------------------------------------------------------------- camera shots
SHOTS = {
    # name: (camera location, look-at, lens mm)
    "hero": ((X0 + 6.5, -4.6, 0.55), (X0 - 0.2, 0.2, 1.9), 24),
    "side": ((0.0, -11.0, 1.3), (0.5, 0, 1.9), 35),
    "rear": ((-LB / 2 - 7, 3.8, 3.2), (0.5, 0, 1.6), 28),
}


def aim(cam, target):
    cam.rotation_euler = (Vector(target) - cam.location).to_track_quat("-Z", "Y").to_euler()


def setup_render(samples, res):
    sc = bpy.context.scene
    sc.render.engine = "CYCLES"
    sc.cycles.device = "CPU"
    sc.cycles.samples = samples
    sc.cycles.use_denoising = True
    sc.cycles.volume_step_rate = 4.0
    sc.cycles.max_bounces = 6
    rx, ry = res.split("x")
    sc.render.resolution_x, sc.render.resolution_y = int(rx), int(ry)
    sc.view_settings.view_transform = "AgX"
    sc.view_settings.look = "AgX - High Contrast"
    sc.view_settings.exposure = 0.3


def hash_str(v):
    """Same FNV-1a hash as frontend/src/three/variant.js, so the box length matches the 3D view."""
    h = 2166136261
    for ch in v:
        h ^= ord(ch)
        h = (h * 16777619) & 0xFFFFFFFF
    return h


def srgb(hexc):
    c = [int(hexc[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    return tuple(x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in c)


def studio(hdr):
    """Bright studio for the fleet card pictures: transparent background, soft shadow on a catcher."""
    sc = bpy.context.scene
    sc.render.film_transparent = True
    w = bpy.data.worlds.new("Studio"); sc.world = w; w.use_nodes = True
    nt = w.node_tree; env = nt.nodes.new("ShaderNodeTexEnvironment"); env.image = bpy.data.images.load(hdr)
    nt.links.new(env.outputs["Color"], nt.nodes["Background"].inputs["Color"]); nt.nodes["Background"].inputs["Strength"].default_value = 0.45
    bpy.ops.mesh.primitive_plane_add(size=60); g = bpy.context.object; g.is_shadow_catcher = True
    for loc, e, sz in (((6, -8, 9), 1100, 8), ((-8, -4, 6), 450, 6), ((2, 8, 7), 350, 6)):
        bpy.ops.object.light_add(type="AREA", location=loc); L = bpy.context.object; L.data.energy = e; L.data.size = sz
        L.rotation_euler = (Vector((0, 0, 1.5)) - L.location).to_track_quat("-Z", "Y").to_euler()


def main():
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else sys.argv[1:]
    ap = argparse.ArgumentParser()
    ap.add_argument("--still"); ap.add_argument("--frames"); ap.add_argument("--shot", default="hero")
    ap.add_argument("--samples", type=int, default=64); ap.add_argument("--res", default="1920x1080")
    ap.add_argument("--start", type=int, default=1); ap.add_argument("--end", type=int, default=120)
    ap.add_argument("--card", help="VEHICLE_ID:RRGGBB, renders one fleet card picture to --still")
    a = ap.parse_args(argv)
    global LB, X0, REAR_AXLE, FRONT_AXLE
    band = (0.01, 0.02, 0.05)
    if a.card:
        vid, col = a.card.split(":")
        LB = [5.4, 6.0, 6.6][hash_str(vid) % 3]
        X0 = LB / 2 + 0.25; REAR_AXLE, FRONT_AXLE = -LB / 2 + 1.25, X0 + 0.95
        band = srgb(col)
    bpy.ops.wm.read_factory_settings(use_empty=True)
    rig = bpy.data.objects.new("TruckRig", None); bpy.context.collection.objects.link(rig)
    place_parts(rig)
    upgrade_imported()
    build_body(rig, band)
    setup_render(a.samples, a.res)
    if a.card:
        studio(os.path.join(HERE, "..", "frontend", "public", "hdr", "park.hdr"))
        bpy.context.scene.view_settings.look = "AgX - Medium High Contrast"
        bpy.context.scene.view_settings.exposure = -0.2
        bpy.ops.object.camera_add(location=(8.6, -9.4, 2.6)); cam = bpy.context.object; bpy.context.scene.camera = cam
        cam.data.sensor_fit = "VERTICAL"; cam.data.sensor_height = 24; cam.data.lens = 12 / math.tan(math.radians(15))
        aim(cam, (1.3, 0, 1.6))
        bpy.context.scene.render.filepath = os.path.abspath(a.still)
        bpy.ops.render.render(write_still=True)
        return
    headlights(rig)
    build_world()
    bpy.ops.object.camera_add(); cam = bpy.context.object; bpy.context.scene.camera = cam
    cam.data.dof.use_dof = True; cam.data.dof.aperture_fstop = 2.8
    loc, tgt, lens = SHOTS[a.shot]
    cam.location = loc; cam.data.lens = lens; aim(cam, tgt)
    cam.data.dof.focus_distance = (Vector(tgt) - Vector(loc)).length
    if a.still:
        bpy.context.scene.render.filepath = os.path.abspath(a.still)
        bpy.ops.render.render(write_still=True)
    if a.frames:
        import cinematic_path  # noqa: F401  (camera + truck animation lives in its own file)
        cinematic_path.animate(bpy.context.scene, rig, cam, LB, X0)
        sc = bpy.context.scene
        sc.frame_start, sc.frame_end = a.start, a.end
        sc.render.filepath = os.path.join(os.path.abspath(a.frames), "f_")
        sc.render.image_settings.file_format = "JPEG"; sc.render.image_settings.quality = 88
        bpy.ops.render.render(animation=True)


if __name__ == "__main__":
    sys.path.insert(0, HERE)
    main()

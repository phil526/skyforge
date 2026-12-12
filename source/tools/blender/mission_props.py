"""Rocket Ronnie Version 28: mission and workshop objects modelled in Blender, replacing
the shapes that used to be drawn in code (balloons, target drones, rescue people,
parcels, race-ring blocks, gate hoops, collectible stars, the workshop target stand
and test drone).

Each prop is one joined object at the origin, exported to assets/models/mission_props.glb.
Materials are SF_W_<name> so src/props.ts turns them into the game's toon / real looks.
Recolourable materials (tinted per copy in code): mp_tint (balloon rubber, shirt).

    /home/user/bvenv/bin/python tools/blender/mission_props.py
"""
import math
import os
import random
import sys

import bpy
import bmesh
from mathutils import Vector

sys.path.insert(0, os.path.dirname(__file__))
from sf_common import MODEL_DIR, BLEND_DIR, cyl, ell, join, reset_scene, save_blend, tbox, torus  # noqa: E402

PI = math.pi
reset_scene()

COL = {
    'holo': '#ffffff', 'holo_tower': '#ffffff', 'medal': '#ffffff', 'medal_rim': '#ffffff', 'ribbon_b': '#2456c8',
    'mp_tint': '#ffffff', 'white': '#ffffff', 'red': '#d8282e', 'orange': '#ff8514', 'yellow': '#ffd23a',
    'dark': '#2b2f3a', 'grey': '#7b8292', 'steel': '#aeb6c4', 'black': '#1a1c22', 'glow': '#40f2ff',
    'lamp': '#fff3a0', 'redlight': '#ff3030', 'ribbon': '#f4f4f4',
    'skin': '#d79a72', 'hair': '#4a3020', 'jeans': '#2a3c6b', 'shoe': '#2a2a30', 'hivis': '#e8f23a', 'reflect': '#d8dde6',
    'card': '#b8844a', 'card_dark': '#8f6234', 'tape': '#ff8514', 'label': '#f6f3ea', 'pizza_box': '#f2e2c0', 'pizza_red': '#cc1a1a',
    'ring_a': '#ff8514', 'ring_b': '#ffb347', 'star_gold': '#ffd84a', 'hoop': '#e9eef5',
}


def hexrgb(h):
    h = h.lstrip('#')
    return tuple(int(h[i:i + 2], 16) / 255 for i in (0, 2, 4))


def M(name):
    full = 'SF_W_' + name
    m = bpy.data.materials.get(full)
    if m:
        return m
    m = bpy.data.materials.new(full)
    m.use_nodes = True
    lin = [c ** 2.2 for c in hexrgb(COL[name])]
    b = m.node_tree.nodes.get('Principled BSDF')
    b.inputs['Base Color'].default_value = (*lin, 1.0)
    b.inputs['Roughness'].default_value = 0.5
    if name in ('glow', 'lamp', 'redlight'):
        b.inputs['Emission Color'].default_value = (*lin, 1.0)
        b.inputs['Emission Strength'].default_value = 3.0
    m.diffuse_color = (*lin, 1.0)
    return m


OUT = []


def smooth(ob, level=1):
    md = ob.modifiers.new('Sub', 'SUBSURF')
    md.levels = level
    md.render_levels = level
    return ob


def shade(objs):
    for o in objs:
        if o.type == 'MESH':
            for p in o.data.polygons:
                p.use_smooth = True
            try:
                o.data.set_sharp_from_angle(angle=math.radians(40))
            except Exception:
                pass
    return objs


def finish(name, parts):
    ob = join(name, shade(parts))
    OUT.append(ob)
    return ob


def box(name, size, loc, m, bevel=0.0, **kw):
    return tbox(name, size, loc, M(m), bevel=bevel, **kw)


def mesh_from(name, verts, faces, m):
    me = bpy.data.meshes.new(name)
    me.from_pydata(verts, [], faces)
    me.update()
    ob = bpy.data.objects.new(name, me)
    bpy.context.collection.objects.link(ob)
    ob.data.materials.append(M(m))
    return ob


def lathe(name, prof, m, segs=24, loc=(0, 0, 0)):
    """Surface of revolution about Z from a list of (r, z) points (bottom to top)."""
    verts, faces = [], []
    n = len(prof)
    for s in range(segs):
        a = 2 * PI * s / segs
        for r, z in prof:
            verts.append((loc[0] + r * math.cos(a), loc[1] + r * math.sin(a), loc[2] + z))
    for s in range(segs):
        s2 = (s + 1) % segs
        for i in range(n - 1):
            faces.append((s * n + i, s2 * n + i, s2 * n + i + 1, s * n + i + 1))
    return mesh_from(name, verts, faces, m)


def tube(name, pts, r, m, segs=6):
    """A thin tube along a polyline of points."""
    bm = bmesh.new()
    rings = []
    for i, p in enumerate(pts):
        p = Vector(p)
        t = (Vector(pts[min(i + 1, len(pts) - 1)]) - Vector(pts[max(i - 1, 0)])).normalized()
        up = Vector((0, 0, 1)) if abs(t.z) < 0.9 else Vector((1, 0, 0))
        a = t.cross(up).normalized()
        b = t.cross(a).normalized()
        rings.append([bm.verts.new(p + (a * math.cos(2 * PI * k / segs) + b * math.sin(2 * PI * k / segs)) * r) for k in range(segs)])
    for i in range(len(rings) - 1):
        for k in range(segs):
            bm.faces.new((rings[i][k], rings[i][(k + 1) % segs], rings[i + 1][(k + 1) % segs], rings[i + 1][k]))
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    ob = bpy.data.objects.new(name, me)
    bpy.context.collection.objects.link(ob)
    ob.data.materials.append(M(m))
    return ob


# ======================================================================= balloon target
# game: a 2.2 m balloon centred at the origin, knot below, a curly ribbon hanging 6 m
def balloon():
    prof = []
    for i in range(19):
        t = i / 18
        a = -PI / 2 + t * PI
        r = math.cos(a)
        z = math.sin(a)
        # teardrop: narrower and longer underneath
        k = 1.0 if z > 0 else (1 - 0.32 * (-z) ** 1.6)
        prof.append((max(0.0, 2.2 * r * k), 2.5 * z if z > 0 else 2.75 * z))
    prof[0] = (0.0, prof[0][1])
    ball = lathe('bl_ball', prof, 'mp_tint', segs=28)
    knot = lathe('bl_knot', [(0.0, -3.22), (0.22, -3.12), (0.34, -2.98), (0.2, -2.86), (0.28, -2.74), (0.0, -2.66)], 'mp_tint', segs=12)
    pts = []
    for i in range(40):
        t = i / 39
        pts.append((0.18 * math.sin(t * 9 * PI) * (1 - 0.5 * t), 0.18 * math.cos(t * 9 * PI) * (1 - 0.5 * t), -3.2 - t * 5.6))
    ribbon = tube('bl_ribbon', pts, 0.035, 'ribbon', segs=5)
    return finish('m_balloon', [ball, knot, ribbon])


# ======================================================================= target drone
# game: about 4.4 m wide, eye looking +Z (Blender -Y); target roundel on top
def target_drone():
    p = []
    p.append(ell('td_body', (1.05, 1.15, 0.72), (0, 0, 0), M('white'), segs=28, rings=16))
    p.append(torus('td_band', 1.1, 0.16, (0, 0, -0.02), M('red'), maj=40, mn=8))
    # visor + eye
    p.append(ell('td_visor', (0.62, 0.3, 0.38), (0, -0.98, 0.04), M('dark'), segs=18, rings=10))
    p.append(ell('td_eye', (0.3, 0.1, 0.3), (0, -1.22, 0.04), M('glow'), segs=16, rings=8))
    # roundel on top
    for i, (r, c) in enumerate([(0.62, 'red'), (0.46, 'white'), (0.3, 'red'), (0.14, 'white')]):
        p.append(cyl('td_rd%d' % i, r, r, 0.03, (0, 0, 0.68 + i * 0.012), M(c), verts=32))
    # four arms with guarded rotors
    for k in range(4):
        a = PI / 4 + k * PI / 2
        cx, cy = math.cos(a) * 1.85, math.sin(a) * 1.85
        p.append(box('td_arm%d' % k, (1.25, 0.2, 0.14), (math.cos(a) * 1.15, math.sin(a) * 1.15, 0.1), 'red', bevel=0.05, rot=(0, 0, a)))
        p.append(cyl('td_mot%d' % k, 0.16, 0.18, 0.3, (cx, cy, 0.18), M('dark'), verts=14))
        p.append(torus('td_guard%d' % k, 0.68, 0.06, (cx, cy, 0.24), M('white'), maj=24, mn=5))
        for b in range(2):
            p.append(box('td_blade%d_%d' % (k, b), (1.15, 0.13, 0.02), (cx, cy, 0.36), 'dark', bevel=0.01, rot=(0.12, 0, a + b * PI / 2)))
        p.append(ell('td_led%d' % k, (0.07, 0.07, 0.05), (cx, cy, -0.06), M('redlight' if k < 2 else 'glow'), segs=8, rings=4))
    # landing skids
    for s in (-1, 1):
        p.append(tube('td_skid%d' % s, [(s * 0.55, -0.7, -0.4), (s * 0.7, -0.6, -0.9), (s * 0.7, 0.6, -0.9), (s * 0.55, 0.7, -0.4)], 0.05, 'dark'))
    return finish('m_drone', p)


# ======================================================================= rescue person
# feet at the origin, about 1.85 m (the game scales by 1.3). Right arm is its own prop
# (m_person_arm) hinged at the shoulder (0.3, 1.35) and pointing UP at rest (waving).
def person():
    p = []
    torso = lathe('ps_torso', [(0.0, 0.88), (0.19, 0.9), (0.21, 1.0), (0.22, 1.18), (0.25, 1.34), (0.22, 1.42), (0.08, 1.47), (0.0, 1.47)], 'mp_tint', segs=16)
    torso.scale = (1.0, 0.68, 1.0)
    p.append(smooth(torso))
    # hi-vis vest band + reflective strips
    vest = lathe('ps_vest', [(0.225, 1.02), (0.235, 1.12), (0.25, 1.3), (0.24, 1.36)], 'hivis', segs=16)
    vest.scale = (1.03, 0.71, 1.0)
    p.append(vest)
    strip = lathe('ps_strip', [(0.238, 1.17), (0.24, 1.21)], 'reflect', segs=16)
    strip.scale = (1.05, 0.73, 1.0)
    p.append(strip)
    # hips + legs + shoes
    hips = ell('ps_hips', (0.19, 0.13, 0.12), (0, 0, 0.88), M('jeans'), segs=14, rings=8)
    p.append(hips)
    for s in (-1, 1):
        p.append(cyl('ps_thigh%d' % s, 0.085, 0.07, 0.46, (s * 0.1, 0, 0.64), M('jeans'), verts=12))
        p.append(cyl('ps_shin%d' % s, 0.068, 0.055, 0.4, (s * 0.1, 0, 0.27), M('jeans'), verts=12))
        shoe = ell('ps_shoe%d' % s, (0.07, 0.14, 0.06), (s * 0.1, -0.04, 0.05), M('shoe'), segs=12, rings=6, cut_below=-0.3)
        p.append(shoe)
    # left arm hanging
    p.append(cyl('ps_uarm', 0.06, 0.05, 0.3, (-0.29, 0, 1.22), M('mp_tint'), verts=10, rot=(0, -0.12, 0)))
    p.append(cyl('ps_farm', 0.045, 0.04, 0.28, (-0.32, -0.01, 0.94), M('skin'), verts=10, rot=(0, -0.06, 0)))
    p.append(ell('ps_hand', (0.045, 0.035, 0.06), (-0.33, -0.01, 0.77), M('skin'), segs=10, rings=6))
    # neck, head, face, hair, cap
    p.append(cyl('ps_neck', 0.055, 0.06, 0.12, (0, 0, 1.5), M('skin'), verts=10))
    head = ell('ps_head', (0.11, 0.125, 0.14), (0, -0.01, 1.64), M('skin'), segs=18, rings=12)
    p.append(smooth(head))
    p.append(ell('ps_nose', (0.022, 0.03, 0.03), (0, -0.135, 1.63), M('skin'), segs=8, rings=5))
    for s in (-1, 1):
        p.append(ell('ps_ear%d' % s, (0.02, 0.03, 0.04), (s * 0.11, 0, 1.64), M('skin'), segs=8, rings=5))
        p.append(ell('ps_eye%d' % s, (0.016, 0.01, 0.018), (s * 0.042, -0.122, 1.665), M('black'), segs=8, rings=5))
    p.append(ell('ps_hair', (0.118, 0.13, 0.1), (0, 0.012, 1.66), M('hair'), segs=16, rings=8, cut_below=-0.1))
    p.append(ell('ps_cap', (0.122, 0.135, 0.085), (0, 0, 1.72), M('orange'), segs=18, rings=8, cut_below=0.0))
    p.append(ell('ps_brim', (0.1, 0.11, 0.012), (0, -0.13, 1.72), M('orange'), segs=14, rings=4, rot=(0.1, 0, 0)))
    p.append(ell('ps_capbtn', (0.02, 0.02, 0.012), (0, 0, 1.805), M('orange'), segs=8, rings=4))
    return finish('m_person', p)


def person_arm():
    # origin = right shoulder; arm points up +Z (game +Y), hand open, waving
    p = [cyl('pa_uarm', 0.06, 0.05, 0.3, (0, 0, 0.12), M('mp_tint'), verts=10),
         cyl('pa_farm', 0.045, 0.04, 0.28, (0, 0, 0.4), M('skin'), verts=10),
         ell('pa_palm', (0.05, 0.022, 0.065), (0, 0, 0.6), M('skin'), segs=10, rings=6)]
    for k in range(4):
        p.append(cyl('pa_f%d' % k, 0.011, 0.01, 0.07, (-0.033 + k * 0.022, 0, 0.68), M('skin'), verts=6))
    p.append(cyl('pa_thumb', 0.012, 0.011, 0.06, (0.06, 0, 0.6), M('skin'), verts=6, rot=(0, 0.8, 0)))
    return finish('m_person_arm', p)


# ======================================================================= parcels
def pizza():
    p = [box('pz_base', (1.6, 1.6, 0.18), (0, 0, -0.06), 'pizza_box', bevel=0.02),
         box('pz_lid', (1.62, 1.62, 0.12), (0, 0, 0.09), 'pizza_box', bevel=0.03),
         cyl('pz_logo', 0.5, 0.5, 0.012, (0, 0, 0.155), M('pizza_red'), verts=28),
         cyl('pz_logo2', 0.36, 0.36, 0.014, (0, 0, 0.158), M('pizza_box'), verts=28)]
    for k in range(6):
        a = k * PI / 3
        p.append(cyl('pz_pep%d' % k, 0.06, 0.06, 0.016, (math.cos(a) * 0.2, math.sin(a) * 0.2, 0.162), M('pizza_red'), verts=10))
    p.append(box('pz_vent', (0.5, 0.06, 0.01), (0, -0.55, 0.155), 'card_dark'))
    return finish('m_pizza', p)


def parcel():
    p = [box('pc_box', (1.1, 1.1, 0.9), (0, 0, 0), 'card', bevel=0.03),
         box('pc_flap', (1.1, 0.012, 0.012), (0, 0, 0.452), 'card_dark'),
         box('pc_tape', (0.26, 1.14, 0.94), (0, 0, 0), 'tape', bevel=0.005),
         box('pc_tape2', (1.14, 0.26, 0.012), (0, 0, 0.452), 'tape'),
         box('pc_label', (0.012, 0.42, 0.3), (0.553, 0.22, -0.12), 'label'),
         box('pc_lbar', (0.014, 0.3, 0.05), (0.556, 0.22, -0.08), 'black'),
         box('pc_lbar2', (0.014, 0.2, 0.03), (0.556, 0.17, -0.18), 'black')]
    return finish('m_parcel', p)


# ======================================================================= race ring block
# one of the 16 blocks round a race ring (placed in code at radius r); radial = +X
def ring_block(name, m):
    p = [box('rb_core', (0.9, 1.6, 2.2), (0, 0, 0), m, bevel=0.12, top=(0.88, 0.9), bot=(0.88, 0.9)),
         box('rb_light', (0.12, 1.66, 1.4), (-0.42, 0, 0), 'lamp', bevel=0.03),
         box('rb_cap', (0.95, 1.7, 0.14), (0, 0, 1.0), 'white', bevel=0.04),
         box('rb_cap2', (0.95, 1.7, 0.14), (0, 0, -1.0), 'white', bevel=0.04),
         box('rb_bolt', (0.3, 1.64, 0.3), (0.3, 0, 0), 'dark', bevel=0.05)]
    # Blender: X radial, Y = through-axis (game -Z), Z = along the ring (game Y)
    return finish(name, p)


# ======================================================================= gate hoop (sky gates)
# 7 m inner glow is drawn in code; this is the white hoop frame (r 8.2) with four emitter pods
def gate_hoop():
    p = [torus('gh_ring', 8.2, 0.32, (0, 0, 0), M('hoop'), rot=(PI / 2, 0, 0), maj=64, mn=10),
         torus('gh_inner', 7.6, 0.12, (0, 0, 0), M('steel'), rot=(PI / 2, 0, 0), maj=64, mn=6)]
    for k in range(4):
        a = PI / 4 + k * PI / 2
        x, z = math.cos(a) * 8.2, math.sin(a) * 8.2
        p.append(ell('gh_pod%d' % k, (0.75, 0.9, 0.75), (x, 0, z), M('hoop'), segs=16, rings=10))
        p.append(cyl('gh_lens%d' % k, 0.42, 0.42, 0.12, (x, -0.88, z), M('glow'), verts=16, rot=(PI / 2, 0, 0)))
        p.append(cyl('gh_lensb%d' % k, 0.42, 0.42, 0.12, (x, 0.88, z), M('glow'), verts=16, rot=(PI / 2, 0, 0)))
        p.append(box('gh_fin%d' % k, (0.18, 1.6, 1.3), (math.cos(a) * 9.1, 0, math.sin(a) * 9.1), 'orange', bevel=0.05, rot=(0, -a, 0)))
    return finish('m_gate', p)


# ======================================================================= collectible star
# about 2.6 m tip to tip, 0.65 thick, faceted like a cut gem (bright faces catch the light)
def star():
    verts = [(0, 0.34, 0), (0, -0.34, 0)]  # front apex (Blender +Y = game -Z), back apex
    rim = []
    for i in range(10):
        a = PI / 2 + i * PI / 5
        r = 1.3 if i % 2 == 0 else 0.56
        rim.append(len(verts))
        verts.append((math.cos(a) * r, 0, math.sin(a) * r))
    faces = []
    for i in range(10):
        a, b = rim[i], rim[(i + 1) % 10]
        faces.append((0, a, b))
        faces.append((1, b, a))
    ob = mesh_from('m_star_g', verts, faces, 'star_gold')
    ob.rotation_euler = (0, 0, 0)
    return finish('m_star', [ob])


# ======================================================================= workshop target stand + test drone
def ws_target():
    p = [cyl('wt_base', 0.36, 0.42, 0.08, (0, 0, 0.04), M('dark'), verts=24),
         cyl('wt_pole', 0.05, 0.07, 1.36, (0, 0, 0.74), M('steel'), verts=12)]
    for s in range(3):
        a = s * 2 * PI / 3
        p.append(box('wt_leg%d' % s, (0.5, 0.06, 0.04), (math.cos(a) * 0.3, math.sin(a) * 0.3, 0.1), 'dark', bevel=0.01, rot=(0, -0.25, a)))
    p.append(cyl('wt_back', 0.6, 0.6, 0.06, (0, 0.04, 1.42), M('dark'), verts=40, rot=(PI / 2, 0, 0)))
    for i, c in enumerate(['white', 'red', 'white', 'red', 'yellow']):
        r = 0.55 - i * 0.11
        p.append(cyl('wt_d%d' % i, r, r, 0.03, (0, -0.005 - i * 0.008, 1.42), M(c), verts=40, rot=(PI / 2, 0, 0)))
    p.append(box('wt_clamp', (0.16, 0.1, 0.12), (0, 0.08, 1.42), 'steel', bevel=0.02))
    return finish('ws_target', p)


def ws_testdrone():
    p = [smooth(ell('wd_body', (0.16, 0.2, 0.08), (0, 0, 0), M('white'), segs=16, rings=10)),
         ell('wd_eye', (0.06, 0.02, 0.04), (0, -0.2, 0), M('glow'), segs=10, rings=6)]
    for k in range(4):
        a = PI / 4 + k * PI / 2
        cx, cy = math.cos(a) * 0.3, math.sin(a) * 0.3
        p.append(box('wd_arm%d' % k, (0.22, 0.04, 0.025), (math.cos(a) * 0.18, math.sin(a) * 0.18, 0.01), 'dark', rot=(0, 0, a)))
        p.append(torus('wd_g%d' % k, 0.1, 0.012, (cx, cy, 0.03), M('orange'), maj=20, mn=5))
        p.append(cyl('wd_m%d' % k, 0.025, 0.025, 0.05, (cx, cy, 0.03), M('dark'), verts=8))
    return finish('ws_testdrone', p)


# ======================================================================= lair holo table: a little model of the islands
# (the game draws it with its hologram shader). Radius ~1.3, base at 0, the Rocket Tower is its own piece.
def holo_islands():
    rnd = random.Random(3)
    p = []
    # coastline: a wobbly disc in two steps (beach + hills)
    prof = []
    for k in range(40):
        a = 2 * PI * k / 40
        prof.append(1.18 + 0.1 * math.sin(a * 3 + 0.4) + 0.06 * math.sin(a * 7))
    verts, faces = [(0, 0, 0.0), (0, 0, 0.12)], []
    for k, r in enumerate(prof):
        a = 2 * PI * k / 40
        verts += [(r * 1.08 * math.cos(a), r * 1.08 * math.sin(a), 0.0), (r * math.cos(a), r * math.sin(a), 0.1)]
    for k in range(40):
        k2 = (k + 1) % 40
        b0, t0, b1, t1 = 2 + k * 2, 3 + k * 2, 2 + k2 * 2, 3 + k2 * 2
        faces += [(b0, b1, t1, t0), (1, t0, t1), (0, b1, b0)]
    p.append(mesh_from('hi_land', verts, faces, 'holo'))
    # hills on the west, a jungle valley ridge in the north
    for (x, y, rx, ry, rz) in ((-0.62, 0.2, 0.32, 0.4, 0.22), (-0.35, 0.62, 0.26, 0.22, 0.16), (0.1, 0.85, 0.3, 0.16, 0.12)):
        p.append(ell('hi_hill', (rx, ry, rz), (x, y, 0.1), M('holo'), segs=14, rings=7, cut_below=0.0))
    # city blocks (east): towers with setbacks on a grid, a bridge to the west
    for gx in range(-2, 3):
        for gy in range(-2, 3):
            if rnd.random() < 0.2 or (gx == 0 and gy == 0):
                continue
            x, y = 0.45 + gx * 0.13, -0.25 + gy * 0.13
            h = 0.08 + rnd.random() ** 2 * 0.42
            w = 0.05 + rnd.random() * 0.03
            p.append(box('hi_b', (w * 2, w * 2, h), (x, y, 0.1 + h / 2), 'holo', bevel=0.004))
            if h > 0.25:
                p.append(box('hi_bt', (w * 1.3, w * 1.3, h * 0.25), (x, y, 0.1 + h + h * 0.125), 'holo', bevel=0.004))
                p.append(cyl('hi_ant', 0.004, 0.004, 0.06, (x, y, 0.1 + h * 1.25 + 0.03), M('holo'), verts=4))
    p.append(box('hi_bridge', (0.5, 0.04, 0.012), (0.0, -0.3, 0.17), 'holo'))
    for x in (-0.12, 0.12):
        p.append(box('hi_bt', (0.02, 0.02, 0.14), (x, -0.3, 0.17), 'holo'))
    # little hangar + runway near the middle
    p.append(box('hi_run', (0.06, 0.5, 0.006), (-0.15, 0.2, 0.103), 'holo'))
    p.append(cyl('hi_hangar', 0.07, 0.07, 0.14, (-0.05, 0.05, 0.12), M('holo'), verts=10, rot=(PI / 2, 0, 0)))
    finish('holo_islands', p)
    # Rocket Tower miniature (own colour in the game)
    t = [cyl('ht_shaft', 0.06, 0.085, 0.9, (0, 0, 0.45), M('holo_tower'), verts=12),
         cyl('ht_ring', 0.11, 0.11, 0.04, (0, 0, 0.72), M('holo_tower'), verts=16),
         cyl('ht_pad', 0.13, 0.1, 0.03, (0, 0, 0.92), M('holo_tower'), verts=16),
         cyl('ht_spire', 0.012, 0.004, 0.22, (0, 0, 1.04), M('holo_tower'), verts=6)]
    for k in range(3):
        a = k * 2 * PI / 3
        t.append(box('ht_fin', (0.03, 0.12, 0.4), (math.cos(a) * 0.08, math.sin(a) * 0.08, 0.2), 'holo_tower', bevel=0.005, rot=(0, 0, a + PI / 2)))
    finish('holo_tower', t)


# ======================================================================= trophy medal (tinted gold/silver/bronze in code)
def medal():
    p = [cyl('md_disc', 0.17, 0.17, 0.035, (0, 0, 0), M('medal'), verts=32, rot=(PI / 2, 0, 0)),
         torus('md_rim', 0.165, 0.014, (0, 0, 0), M('medal'), rot=(PI / 2, 0, 0), maj=32, mn=6)]
    verts = [(0, -0.024, 0)]
    for i in range(10):
        a = PI / 2 + i * PI / 5
        r = 0.1 if i % 2 == 0 else 0.042
        verts.append((math.cos(a) * r, -0.024, math.sin(a) * r))
    faces = [(0, 1 + i, 1 + (i + 1) % 10) for i in range(10)]
    st = mesh_from('md_star', verts, faces, 'medal')
    p.append(st)
    p.append(box('md_loop', (0.05, 0.02, 0.04), (0, 0, 0.185), 'medal', bevel=0.006))
    p.append(box('md_rib', (0.09, 0.012, 0.22), (0, 0.01, 0.32), 'ribbon_b', bevel=0.002, top=(1.0, 1.0), bot=(0.6, 1.0)))
    finish('m_medal', p)


balloon()
target_drone()
holo_islands()
medal()
person()
person_arm()
pizza()
parcel()
ring_block('m_ring_a', 'ring_a')
ring_block('m_ring_b', 'ring_b')
gate_hoop()
star()
ws_target()

path = os.path.join(MODEL_DIR, 'mission_props.glb')
bpy.ops.object.select_all(action='DESELECT')
for o in OUT:
    o.select_set(True)
bpy.ops.export_scene.gltf(
    filepath=path, export_format='GLB', use_selection=True, export_extras=True,
    export_apply=True, export_yup=True, export_texcoords=False, export_normals=True,
    export_materials='EXPORT', export_animations=False, export_cameras=False, export_lights=False,
)
x = 0
for o in OUT:
    o.location.x = x
    x += max(o.dimensions.x, 3) + 3
save_blend(os.path.join(BLEND_DIR, 'mission_props.blend'))
for o in OUT:
    print(o.name, sum(len(p.vertices) - 2 for p in o.data.polygons), tuple(round(d, 2) for d in o.dimensions))
print('exported', path, os.path.getsize(path) // 1024, 'KB')

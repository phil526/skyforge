"""SKYFORGE suit parts in Philip's approved comic-book art direction
(concept/05-red-mark-series-weapons.jpg for look and colours,
 concept/06-comic-parts-catalogue-blue.jpg for the shapes of each part).

Heroic proportions (about 8 heads tall, broad shoulders, V-taper), angular
armour plates in red / white / orange over a dark grey undersuit, cyan visor
and hexagon core.

Every piece is a separate object named  <slot>__<option>__<segment>
so the game can show one option per slot and hang each piece on its joint.

    python tools/blender/suit_parts.py            # build, save .blend, export GLB + joints.json
    python tools/blender/suit_parts.py --render   # also render preview sheets to assets/renders/
"""
import json
import math
import os
import sys

import bpy
from mathutils import Vector

sys.path.insert(0, os.path.dirname(__file__))
from sf_common import (BLEND_DIR, MODEL_DIR, PALETTE, RENDER_DIR, cyl, ell, export_glb,  # noqa: E402
                       hexprism, join, mat, mirror_x, reset_scene, save_blend, tbox, torus)

PALETTE.update({
    'primary': (0.80, 0.10, 0.10),    # red
    'secondary': (0.94, 0.94, 0.95),  # white
    'accent': (1.0, 0.52, 0.08),      # orange
    'dark': (0.20, 0.21, 0.25),       # undersuit grey
    'glow': (0.25, 0.95, 1.0),
    'visor': (0.25, 0.95, 1.0),
})

reset_scene()
P, S, A, D, G, V = (mat(n) for n in ('primary', 'secondary', 'accent', 'dark', 'glow', 'visor'))
PI = math.pi
BV = 0.012  # small bevel: crisp comic plates

# ---------------------------------------------------------------- joints (Blender coords, Z up, facing -Y)
J = {
    'pelvis': (0, 0, 1.0),
    'torso': (0, 0, 1.1),
    'head': (0, 0, 1.66),
    'upperarm_L': (0.26, 0, 1.55), 'forearm_L': (0.31, 0, 1.25),
    'upperarm_R': (-0.26, 0, 1.55), 'forearm_R': (-0.31, 0, 1.25),
    'thigh_L': (0.11, 0, 0.98), 'shin_L': (0.12, 0, 0.56), 'foot_L': (0.13, 0, 0.13),
    'thigh_R': (-0.11, 0, 0.98), 'shin_R': (-0.12, 0, 0.56), 'foot_R': (-0.13, 0, 0.13),
    'wing_L': (0.08, 0.2, 1.48), 'wing_R': (-0.08, 0.2, 1.48),
}
PARENT = {
    'pelvis': None, 'torso': 'pelvis', 'head': 'torso',
    'upperarm_L': 'torso', 'forearm_L': 'upperarm_L', 'upperarm_R': 'torso', 'forearm_R': 'upperarm_R',
    'thigh_L': 'pelvis', 'shin_L': 'thigh_L', 'foot_L': 'shin_L',
    'thigh_R': 'pelvis', 'shin_R': 'thigh_R', 'foot_R': 'shin_R',
    'wing_L': 'torso', 'wing_R': 'torso',
}

pieces = []


def piece(name, objs, scale_about=None, k=1.0):
    if scale_about is not None and k != 1.0:
        c = Vector(scale_about)
        for o in objs:
            o.location = c + (o.location - c) * k
            o.scale = (o.scale[0] * k, o.scale[1] * k, o.scale[2] * k)
    pieces.append(join(name, objs))


def lr(slot, option, seg, build_left):
    left = build_left()
    right = mirror_x(left)
    piece(f'{slot}__{option}__{seg}_L', left)
    piece(f'{slot}__{option}__{seg}_R', right)


def seg_box(name, a, b, w, d, m, top=(1, 1), bot=(1, 1), bevel=BV, off=(0, 0, 0)):
    """A plate spanning from point a (top) to b (bottom) along a limb."""
    a, b = Vector(a), Vector(b)
    c = (a + b) / 2 + Vector(off)
    ln = (a - b).length
    ang = math.atan2(a.x - b.x, a.z - b.z)  # lean in the X-Z plane
    return tbox(name, (w, d, ln), c, m, top=top, bot=bot, bevel=bevel, rot=(0, ang, 0))


def seg_ell(name, a, b, rx, ry, m, off=(0, 0, 0), grow=1.0, segs=8, rings=8):
    """Faceted ellipsoid along a limb from a to b (comic armour plate)."""
    a, b = Vector(a), Vector(b)
    c = (a + b) / 2 + Vector(off)
    ln = (a - b).length
    ang = math.atan2(a.x - b.x, a.z - b.z)
    return ell(name, (rx, ry, ln / 2 * grow), c, m, segs=segs, rings=rings, rot=(0, ang, 0), flat=True)


# ================================================================ BASE undersuit (always shown)
# ---- Version 15: a more detailed under-suit. Ribbed flex rings, hip and shoulder actuators, knee and
# elbow pistons, spine plates with a glow strip, and hoses down the back.
def tube(name, pts, r, m):
    """Hose through Blender-space points."""
    cu = bpy.data.curves.new(name, 'CURVE')
    cu.dimensions = '3D'
    sp = cu.splines.new('POLY')
    sp.points.add(len(pts) - 1)
    for i, q in enumerate(pts):
        sp.points[i].co = (*q, 1)
    cu.bevel_depth = r
    cu.bevel_resolution = 1
    ob = bpy.data.objects.new(name, cu)
    bpy.context.collection.objects.link(ob)
    bpy.ops.object.select_all(action='DESELECT')
    ob.select_set(True)
    bpy.context.view_layer.objects.active = ob
    bpy.ops.object.convert(target='MESH')
    ob = bpy.context.active_object
    ob.data.materials.clear()
    ob.data.materials.append(m)
    return ob


def bend(a, b, out, n=6):
    """Points of a hose from a to b bowing out by the vector out."""
    pts = []
    for i in range(n + 1):
        t = i / n
        k = 4 * t * (1 - t)
        pts.append(tuple(a[j] + (b[j] - a[j]) * t + out[j] * k for j in range(3)))
    return pts


piece('base__suit__pelvis', [
    tbox('pel', (0.3, 0.2, 0.18), (0, 0, 1.0), D, bot=(0.7, 0.8), bevel=0.03),
    tbox('belt', (0.32, 0.22, 0.05), (0, 0, 1.08), D, bevel=0.015),
    tbox('buckle', (0.08, 0.02, 0.05), (0, -0.115, 1.08), A, bevel=0.006),
    *[cyl('hipact', 0.055, 0.055, 0.04, (0.155 * sx, 0, 0.98), D, verts=12, rot=(0, PI / 2, 0), smooth=False) for sx in (1, -1)],
    *[torus('hipring', 0.045, 0.008, (0.177 * sx, 0, 0.98), A, rot=(0, PI / 2, 0), maj=12, mn=4) for sx in (1, -1)],
    *[cyl('hipglow', 0.018, 0.018, 0.01, (0.178 * sx, 0, 0.98), G, verts=8, rot=(0, PI / 2, 0), smooth=False) for sx in (1, -1)],
    *[tbox('beltpouch', (0.06, 0.04, 0.05), (0.12 * sx, 0.06, 1.07), D, bevel=0.008) for sx in (1, -1)],
])
piece('base__suit__torso', [
    tbox('waist', (0.25, 0.17, 0.22), (0, 0, 1.2), D, top=(1.15, 1.1), bevel=0.03),
    tbox('ribs', (0.38, 0.22, 0.3), (0, 0, 1.42), D, top=(1.15, 1.05), bot=(0.8, 0.9), bevel=0.04),
    # flex rings round the waist
    *[tbox('flex', (0.27 + k * 0.012, 0.185 + k * 0.008, 0.016), (0, 0, 1.13 + k * 0.045), D, bevel=0.007) for k in range(4)],
    # spine plates with a glow strip down the middle
    *[tbox('spine', (0.07, 0.03, 0.05), (0, 0.118, 1.24 + k * 0.07), S if k % 2 else D, bevel=0.008) for k in range(5)],
    tbox('spineglow', (0.012, 0.012, 0.3), (0, 0.135, 1.38), G, bevel=0.0),
    # hoses from the shoulders down to the belt
    *[tube('hose', bend((0.12 * sx, 0.1, 1.56), (0.1 * sx, 0.09, 1.12), (0.05 * sx, 0.03, 0)), 0.013, D) for sx in (1, -1)],
    *[cyl('hosecap', 0.02, 0.02, 0.03, (0.1 * sx, 0.09, 1.12), A, verts=8, smooth=False) for sx in (1, -1)],
])
piece('base__suit__head', [
    cyl('neck', 0.065, 0.075, 0.12, (0, 0, 1.68), D, verts=10),
    *[torus('neckring', 0.068 + k * 0.004, 0.009, (0, 0, 1.655 + k * 0.035), D, maj=14, mn=4) for k in range(2)],
])
for side in ('L', 'R'):
    sx = 1 if side == 'L' else -1
    piece(f'base__suit__upperarm_{side}', [
        ell('sh', (0.08, 0.08, 0.08), (0.25 * sx, 0, 1.55), D, segs=10, rings=6),
        seg_box('ua', (0.25 * sx, 0, 1.55), (0.31 * sx, 0, 1.25), 0.1, 0.1, D, bevel=0.03),
        # shoulder actuator and an elbow piston on the back of the arm
        cyl('shact', 0.05, 0.05, 0.03, (0.33 * sx, 0, 1.55), D, verts=12, rot=(0, PI / 2, 0), smooth=False),
        torus('shring', 0.04, 0.007, (0.345 * sx, 0, 1.55), A, rot=(0, PI / 2, 0), maj=12, mn=4),
        cyl('epist', 0.012, 0.012, 0.18, (0.29 * sx, 0.06, 1.36), S, verts=8, rot=(0, -0.2 * sx, 0), smooth=False),
        cyl('epistc', 0.02, 0.02, 0.07, (0.275 * sx, 0.06, 1.44), D, verts=8, rot=(0, -0.2 * sx, 0), smooth=False)])
    piece(f'base__suit__forearm_{side}', [
        ell('elb', (0.06, 0.06, 0.06), (0.31 * sx, 0, 1.25), D, segs=10, rings=6),
        seg_box('fa', (0.31 * sx, 0, 1.25), (0.33 * sx, 0, 0.99), 0.085, 0.085, D, bevel=0.025),
        *[torus('wring', 0.05, 0.008, (0.325 * sx, 0, 1.02 + k * 0.03), D, maj=12, mn=4) for k in range(2)]])
    piece(f'base__suit__thigh_{side}', [
        seg_box('th', (0.11 * sx, 0, 0.98), (0.12 * sx, 0, 0.56), 0.15, 0.15, D, bot=(0.8, 0.8), bevel=0.03),
        # side hose and a knee piston at the back of the thigh
        tube('thhose', bend((0.17 * sx, 0.02, 0.94), (0.175 * sx, 0.02, 0.62), (0.03 * sx, 0, 0)), 0.011, D),
        cyl('kpist', 0.014, 0.014, 0.2, (0.115 * sx, 0.075, 0.7), S, verts=8, smooth=False),
        cyl('kpistc', 0.022, 0.022, 0.09, (0.113 * sx, 0.075, 0.8), D, verts=8, smooth=False)])
    piece(f'base__suit__shin_{side}', [
        ell('knee', (0.065, 0.065, 0.065), (0.12 * sx, 0, 0.56), D, segs=10, rings=6),
        seg_box('sh', (0.12 * sx, 0, 0.56), (0.13 * sx, 0, 0.15), 0.12, 0.12, D, bot=(0.75, 0.75), bevel=0.025),
        *[torus('kring', 0.07 + k * 0.002, 0.009, (0.12 * sx, 0, 0.6 - k * 0.04), D, maj=14, mn=4) for k in range(2)],
        cyl('calfglow', 0.008, 0.008, 0.16, (0.125 * sx, 0.062, 0.36), G, verts=6, smooth=False)])

# ================================================================ HELMETS (segment: head)
H = Vector((0, 0, 1.81))


def ear_discs(r=0.05, m=S):
    out = []
    for sx in (1, -1):
        out.append(cyl('ear', r, r * 0.85, 0.05, (0.128 * sx, 0.01, H.z - 0.01), m, verts=12, rot=(0, PI / 2, 0), smooth=False))
        out.append(cyl('earg', r * 0.45, r * 0.45, 0.055, (0.13 * sx, 0.01, H.z - 0.01), G, verts=8, rot=(0, PI / 2, 0), smooth=False))
    return out


# Falcon (MK1): sleek shell, swept-back crest, wraparound visor, white faceplate
piece('helmet__falcon__head', [
    ell('shell', (0.13, 0.15, 0.15), H, P, segs=14, rings=10, flat=True),
    tbox('crest', (0.03, 0.26, 0.06), H + Vector((0, 0.05, 0.14)), S, top=(0.6, 0.6), shift_top=(0, 0.06), bevel=0.006, rot=(-0.35, 0, 0)),
    tbox('crest2', (0.034, 0.2, 0.03), H + Vector((0, 0.12, 0.15)), A, top=(0.5, 0.4), shift_top=(0, 0.07), bevel=0.005, rot=(-0.45, 0, 0)),
    tbox('visor', (0.25, 0.05, 0.06), H + Vector((0, -0.125, 0.0)), V, top=(1, 1), bot=(0.86, 1), bevel=0.012, rot=(0.05, 0, 0)),
    *[tbox('visw', (0.04, 0.12, 0.05), H + Vector((0.105 * s, -0.07, 0.0)), V, bevel=0.01, rot=(0, 0, 0.6 * s)) for s in (1, -1)],
    tbox('face', (0.17, 0.08, 0.1), H + Vector((0, -0.105, -0.085)), S, top=(1, 1), bot=(0.6, 0.8), bevel=0.012),
    tbox('brow', (0.22, 0.05, 0.03), H + Vector((0, -0.115, 0.055)), P, bevel=0.008),
    *ear_discs(),
], scale_about=H + Vector((0, 0, -0.12)), k=0.86)

# Titan: chunky angular helmet, thick jaw, narrow visor slot
piece('helmet__titan__head', [
    tbox('shell', (0.27, 0.29, 0.27), H + Vector((0, 0, 0.01)), P, top=(0.78, 0.8), bot=(0.9, 0.92), bevel=0.03, segs=2),
    tbox('stripe', (0.07, 0.28, 0.04), H + Vector((0, 0, 0.14)), S, top=(0.9, 0.85), bevel=0.01),
    tbox('brow', (0.24, 0.05, 0.05), H + Vector((0, -0.14, 0.04)), S, bevel=0.01),
    tbox('visor', (0.2, 0.03, 0.04), H + Vector((0, -0.15, -0.005)), V, bevel=0.008),
    tbox('jaw', (0.24, 0.14, 0.1), H + Vector((0, -0.08, -0.095)), S, bot=(0.75, 0.8), bevel=0.02),
    tbox('vent', (0.08, 0.02, 0.03), H + Vector((0, -0.155, -0.095)), D, bevel=0.005),
    *[tbox('ear', (0.04, 0.1, 0.1), H + Vector((0.135 * s, 0.01, -0.01)), A, bevel=0.012) for s in (1, -1)],
], scale_about=H + Vector((0, 0, -0.12)), k=0.86)

# Nova: round dome with a big bubble visor
piece('helmet__nova__head', [
    ell('shell', (0.145, 0.155, 0.15), H + Vector((0, 0.005, 0.005)), S, segs=18, rings=12),
    ell('stripe', (0.04, 0.16, 0.157), H + Vector((0, 0.005, 0.005)), P, segs=10, rings=10, cut_below=0.1),
    ell('bubble', (0.12, 0.1, 0.095), H + Vector((0, -0.07, -0.005)), V, segs=18, rings=12),
    torus('rim', 0.105, 0.014, H + Vector((0, -0.07, -0.005)), P, rot=(PI / 2, 0, 0), maj=20, mn=6),
    torus('collar', 0.09, 0.025, H + Vector((0, 0, -0.13)), P, maj=16, mn=6),
    *ear_discs(0.055, A),
], scale_about=H + Vector((0, 0, -0.12)), k=0.86)

# ================================================================ CHEST (segment: torso)


def hex_core(y, z, r=0.055):
    return [hexprism('hexo', r * 1.75, 0.025, (0, y + 0.012, z), A), hexprism('hexf', r * 1.35, 0.032, (0, y + 0.004, z), S),
            hexprism('hexg', r, 0.04, (0, y - 0.006, z), G)]


def shoulder_pads(k=1.2, top_col=S, stripe=True):
    out = []
    for s in (1, -1):
        c = Vector((0.28 * s, 0, 1.585))
        out.append(ell('pad', (0.1 * k, 0.11 * k, 0.09 * k), c, P, segs=12, rings=8, cut_below=-0.25, flat=True, rot=(0, -0.3 * s, 0)))
        out.append(ell('padt', (0.075 * k, 0.1 * k, 0.05 * k), c + Vector((0.01 * s, 0, 0.055 * k)), top_col, segs=10, rings=6, cut_below=0, flat=True, rot=(0, -0.3 * s, 0)))
        if stripe:
            out.append(tbox('pads', (0.02, 0.09 * k, 0.05 * k), c + Vector((0.085 * k * s, 0, -0.03)), A, bevel=0.005, rot=(0, -0.55 * s, 0)))
    return out


# Vanguard (MK1): red chest with white pec plates, hexagon core, segmented abs
piece('chest__vanguard__torso', [
    tbox('plate', (0.46, 0.27, 0.28), (0, -0.005, 1.47), P, top=(1.15, 1.0), bot=(0.62, 0.82), bevel=BV),
    *[tbox('pec', (0.17, 0.05, 0.13), (0.1 * s, -0.135, 1.5), S, top=(1.05, 1), bot=(0.7, 1), bevel=BV, rot=(0.15, 0, 0.18 * s)) for s in (1, -1)],
    *hex_core(-0.152, 1.47),
    tbox('collar', (0.24, 0.18, 0.05), (0, 0, 1.62), S, bevel=0.008),
    *[tbox('ab', (0.075, 0.04, 0.05), (x, -0.095, z), S if x == 0 else P, bevel=0.006) for z in (1.3, 1.24, 1.18) for x in (-0.042, 0.042)],
    *[tbox('flank', (0.03, 0.12, 0.14), (0.2 * s, -0.05, 1.4), A, bot=(1, 0.6), bevel=0.006, rot=(0, 0.25 * s, 0)) for s in (1, -1)],
    *shoulder_pads(),
])

# Bulwark: heavy layered white chest with red sides and twin glow lights
piece('chest__bulwark__torso', [
    tbox('plate', (0.52, 0.32, 0.3), (0, -0.005, 1.46), S, top=(1.08, 1.0), bot=(0.75, 0.88), bevel=0.02),
    tbox('upper', (0.42, 0.06, 0.1), (0, -0.165, 1.53), S, bevel=0.012),
    tbox('lower', (0.32, 0.06, 0.09), (0, -0.155, 1.4), S, bevel=0.012),
    tbox('stripe', (0.05, 0.04, 0.22), (0, -0.19, 1.47), P, bevel=0.006),
    *[tbox('glowp', (0.06, 0.02, 0.04), (0.12 * s, -0.19, 1.4), G, bevel=0.005) for s in (1, -1)],
    *[tbox('sidep', (0.06, 0.24, 0.22), (0.25 * s, 0, 1.44), P, bevel=0.012) for s in (1, -1)],
    *[tbox('sidea', (0.02, 0.12, 0.08), (0.285 * s, -0.04, 1.44), A, bevel=0.005) for s in (1, -1)],
    tbox('collar', (0.28, 0.22, 0.06), (0, 0, 1.63), P, bevel=0.012),
    tbox('abs', (0.22, 0.06, 0.15), (0, -0.11, 1.24), S, bevel=0.01),
    *shoulder_pads(1.5, top_col=S),
])

# Swift: slim red chest with orange V stripes and a small core
piece('chest__swift__torso', [
    tbox('plate', (0.4, 0.25, 0.26), (0, -0.005, 1.47), P, top=(1.08, 1.0), bot=(0.65, 0.8), bevel=BV),
    *[tbox('v', (0.04, 0.02, 0.22), (0.075 * s, -0.128, 1.46), A, bevel=0.005, rot=(0.1, 0.6 * s, 0)) for s in (1, -1)],
    *[tbox('vw', (0.03, 0.02, 0.16), (0.14 * s, -0.125, 1.52), S, bevel=0.005, rot=(0.1, 0.6 * s, 0)) for s in (1, -1)],
    hexprism('core', 0.03, 0.03, (0, -0.135, 1.37), G),
    tbox('collar', (0.22, 0.17, 0.04), (0, 0, 1.62), S, bevel=0.008),
    tbox('abs', (0.16, 0.04, 0.12), (0, -0.095, 1.24), S, bevel=0.008),
    *shoulder_pads(1.0, stripe=False),
])

# ================================================================ ARMS (segments: upperarm, forearm incl. fist)
SH, EL, WR = Vector((0.26, 0, 1.55)), Vector((0.31, 0, 1.25)), Vector((0.33, 0, 0.99))


def fist(c, k=1.0, m=P):
    s = 0.1 * k
    return [tbox('fist', (s, s * 1.15, s * 1.05), c, m, bot=(0.9, 0.9), bevel=s * 0.2),
            tbox('knuck', (s * 0.95, s * 0.35, s * 0.3), c + Vector((0, -s * 0.5, -s * 0.15)), S, bevel=s * 0.08),
            tbox('thumb', (s * 0.3, s * 0.5, s * 0.35), c + Vector((-s * 0.5, -s * 0.2, 0.0)), m, bevel=s * 0.08)]


def arm_set(k=1.0, fins=False):
    def up():
        return [
            seg_ell('ua', SH + Vector((0, 0, -0.05)), EL, 0.078 * k, 0.082 * k, P, off=(0.005, 0, 0), grow=1.2),
            seg_box('uaw', SH + Vector((0, 0, -0.1)), EL + Vector((0, 0, 0.06)), 0.04, 0.1 * k, S, off=(0.06 * k, 0, 0)),
        ]

    def lo():
        out = [
            seg_ell('fa', EL + Vector((0, 0, -0.02)), WR, 0.075 * k, 0.08 * k, P, grow=1.2),
            seg_ell('faw', EL + Vector((0, 0, -0.05)), WR + Vector((0, 0, 0.05)), 0.06 * k, 0.06 * k, S, off=(0.012 * k, -0.012 * k, 0), grow=1.0),
            seg_box('fas', EL + Vector((0, 0, -0.06)), WR + Vector((0, 0, 0.04)), 0.02, 0.07 * k, A, off=(0.065 * k, 0, 0)),
            seg_box('cuff', WR + Vector((0, 0, 0.03)), WR + Vector((0, 0, -0.01)), 0.13 * k, 0.14 * k, P),
            *fist(WR + Vector((0.005, -0.005, -0.055 * k)), k),
        ]
        if k > 1.2:
            out.append(seg_box('fag', EL + Vector((0, 0, -0.07)), EL + Vector((0, 0, -0.13)), 0.02, 0.05, G, off=(0.09, 0, 0)))
        if fins:
            out += [
                tbox('fin', (0.015, 0.22, 0.24), (0.41, 0.05, 1.12), A, top=(1, 0.4), shift_top=(0, 0.08), bevel=0.004, rot=(0, -0.08, 0)),
                tbox('fin2', (0.015, 0.16, 0.18), (0.4, 0.06, 1.02), P, top=(1, 0.4), shift_top=(0, 0.06), bevel=0.004, rot=(0, -0.08, 0)),
            ]
        return out
    return up, lo


for opt, (k, fins) in (('standard', (1.0, False)), ('heavy', (1.35, False)), ('fins', (1.0, True))):
    up, lo = arm_set(k, fins)
    lr('arms', opt, 'upperarm', up)
    lr('arms', opt, 'forearm', lo)

# ================================================================ LEGS (segments: pelvis hip guard, thigh, shin)
HP, KN, AN = Vector((0.11, 0, 0.98)), Vector((0.12, 0, 0.56)), Vector((0.13, 0, 0.13))


def legs(opt, k, knee_boost=False):
    piece(f'legs__{opt}__pelvis', [
        *[tbox('hip', (0.1 * k, 0.2 * k, 0.14), (0.15 * s * min(k, 1.15), 0, 0.99), P, bot=(0.7, 0.9), bevel=BV, rot=(0, -0.2 * s, 0)) for s in (1, -1)],
        tbox('cod', (0.1, 0.05, 0.12), (0, -0.1, 0.96), S, bot=(0.5, 1), bevel=0.008),
    ])
    lr('legs', opt, 'thigh', lambda: [
        seg_ell('th', HP + Vector((0, 0, -0.02)), KN + Vector((0, 0, 0.04)), 0.105 * k, 0.11 * k, S, grow=1.28),
        seg_ell('thr', HP + Vector((0, 0, -0.06)), KN + Vector((0, 0, 0.1)), 0.085 * k, 0.08 * k, P, off=(0.005, -0.035 * k, 0), grow=1.12),
        seg_box('ths', HP + Vector((0, 0, -0.1)), KN + Vector((0, 0, 0.14)), 0.05 * k, 0.02, A, off=(0.02, -0.088 * k, 0)),
        seg_box('thp', HP + Vector((0, 0, -0.08)), KN + Vector((0, 0, 0.1)), 0.03, 0.13 * k, P, off=(0.085 * k, 0, 0)),
    ])

    def shin():
        out = [
            seg_ell('sh', KN + Vector((0, 0, -0.02)), AN + Vector((0, 0, 0.08)), 0.088 * k, 0.098 * k, S, grow=1.22),
            seg_ell('shr', KN + Vector((0, 0, -0.05)), AN + Vector((0, 0, 0.14)), 0.08 * k, 0.08 * k, P, off=(0, 0.015 * k, 0), grow=1.12),
            seg_box('shf', KN + Vector((0, 0, -0.08)), AN + Vector((0, 0, 0.16)), 0.09 * k, 0.03, S, bot=(0.6, 1), off=(0, -0.085 * k, 0)),
            tbox('kn', (0.1 * k, 0.05, 0.09), KN + Vector((0, -0.07 * k, 0)), S if not knee_boost else P, top=(0.7, 1), bot=(0.7, 1), bevel=0.012),
            seg_box('calf', KN + Vector((0, 0, -0.08)), AN + Vector((0, 0, 0.2)), 0.1 * k, 0.04, A, off=(0, 0.08 * k, 0)),
        ]
        if knee_boost:
            out += [cyl('kb', 0.04, 0.04, 0.03, KN + Vector((0.075, -0.02, 0)), G, verts=12, rot=(0, PI / 2, 0), smooth=False),
                    torus('kbr', 0.045, 0.012, KN + Vector((0.07, -0.02, 0)), S, rot=(0, PI / 2, 0), maj=12, mn=5)]
        return out
    lr('legs', opt, 'shin', shin)


legs('runner', 1.0)
legs('tank', 1.3)
legs('striker', 1.0, knee_boost=True)

# ================================================================ BOOTS (segment: foot, pivot at ankle)


def boot_hover():
    return [
        tbox('boot', (0.14, 0.27, 0.12), (0.13, -0.04, 0.07), S, top=(0.9, 0.7), shift_top=(0, 0.03), bevel=BV),
        tbox('toe', (0.13, 0.1, 0.08), (0.13, -0.15, 0.05), P, top=(0.85, 0.6), bevel=BV),
        tbox('band', (0.15, 0.18, 0.035), (0.13, -0.0, 0.13), A, bevel=0.006),
        tbox('cuff', (0.13, 0.15, 0.08), (0.13, 0.01, 0.18), P, bevel=BV),
        tbox('sole', (0.135, 0.26, 0.02), (0.13, -0.04, 0.008), G, bevel=0.005),
    ]


def boot_jet():
    return [
        tbox('boot', (0.17, 0.29, 0.17), (0.13, -0.03, 0.09), P, top=(0.9, 0.75), shift_top=(0, 0.03), bevel=BV),
        tbox('cuff', (0.18, 0.2, 0.07), (0.13, 0.01, 0.2), A, bevel=0.01),
        tbox('toe', (0.15, 0.09, 0.07), (0.13, -0.15, 0.05), S, bevel=BV),
        cyl('noz', 0.06, 0.05, 0.04, (0.13, 0.0, 0.0), D, verts=12, smooth=False),
        cyl('nozg', 0.045, 0.045, 0.02, (0.13, 0.0, -0.02), G, verts=12, smooth=False),
        tbox('front', (0.08, 0.02, 0.05), (0.13, -0.16, 0.11), G, bevel=0.005),
    ]


def boot_mag():
    return [
        tbox('boot', (0.16, 0.28, 0.12), (0.13, -0.04, 0.07), S, top=(0.92, 0.75), bevel=BV),
        tbox('cuff', (0.14, 0.16, 0.08), (0.13, 0.01, 0.17), P, bevel=BV),
        tbox('sole', (0.17, 0.31, 0.04), (0.13, -0.04, 0.015), D, bevel=0.008),
        *[tbox('pad', (0.11, 0.06, 0.015), (0.13, y, -0.005), G, bevel=0.004) for y in (-0.12, 0.05)],
        tbox('toe', (0.14, 0.08, 0.07), (0.13, -0.15, 0.06), P, bevel=BV),
    ]


for opt, fn in (('hover', boot_hover), ('jet', boot_jet), ('mag', boot_mag)):
    lr('boots', opt, 'foot', fn)

# ================================================================ BACK PACKS (segment: torso, wings own joints)


def jet_can(x, z, r, length, m=P):
    return [
        cyl('can', r, r, length, (x, 0.22, z), m, verts=12),
        ell('cap', (r, r, r * 0.6), (x, 0.22, z + length / 2), m, segs=12, rings=6, cut_below=0),
        torus('band', r, r * 0.18, (x, 0.22, z + length * 0.15), S, maj=12, mn=5),
        cyl('noz', r * 0.9, r * 1.08, 0.06, (x, 0.22, z - length / 2 - 0.02), D, verts=12, smooth=False),
        cyl('glow', r * 0.75, r * 0.75, 0.015, (x, 0.22, z - length / 2 - 0.05), G, verts=12, smooth=False),
    ]


piece('pack__twinjets__torso', [
    tbox('plate', (0.3, 0.08, 0.28), (0, 0.13, 1.46), S, bevel=0.012),
    *jet_can(0.09, 1.38, 0.065, 0.3),
    *jet_can(-0.09, 1.38, 0.065, 0.3),
])

piece('pack__rocket__torso', [
    tbox('plate', (0.26, 0.08, 0.26), (0, 0.13, 1.46), S, bevel=0.012),
    cyl('can', 0.12, 0.12, 0.32, (0, 0.25, 1.38), S, verts=16),
    ell('cap', (0.12, 0.12, 0.08), (0, 0.25, 1.54), P, segs=16, rings=6, cut_below=0),
    torus('band', 0.122, 0.022, (0, 0.25, 1.49), A, maj=16, mn=5),
    tbox('stripe', (0.04, 0.02, 0.24), (0, 0.375, 1.38), P, bevel=0.004),
    *[tbox('fin', (0.015, 0.1, 0.12), (0.12 * s, 0.27, 1.25), P, top=(1, 0.4), bevel=0.004) for s in (1, -1)],
    cyl('noz', 0.1, 0.13, 0.08, (0, 0.25, 1.18), D, verts=16, smooth=False),
    cyl('glow', 0.095, 0.095, 0.015, (0, 0.25, 1.135), G, verts=16, smooth=False),
])

piece('pack__wings__torso', [
    tbox('plate', (0.24, 0.08, 0.24), (0, 0.13, 1.47), S, bevel=0.01),
    hexprism('hub', 0.07, 0.06, (0, 0.19, 1.48), P),
    hexprism('hubg', 0.04, 0.065, (0, 0.195, 1.48), G),
])


def wing_left():
    root = Vector(J['wing_L'])
    out = []
    specs = [(0.6, -0.35, P), (0.52, 0.15, S), (0.42, 0.6, A)]  # length, angle down from horizontal (neg = up)
    for i, (ln, ang, m) in enumerate(specs):
        c = root + Vector((math.cos(ang) * ln / 2, 0.015 * i, -math.sin(ang) * ln / 2))
        out.append(tbox(f'blade{i}', (ln, 0.025, 0.07), c, m, top=(0.4, 1), bevel=0.006, rot=(0, ang, 0)))
        gc = root + Vector((math.cos(ang) * ln * 0.55, 0.015 * i - 0.004, -math.sin(ang) * ln * 0.55 - 0.035))
        out.append(tbox(f'glow{i}', (ln * 0.65, 0.02, 0.022), gc, G, bevel=0.004, rot=(0, ang, 0)))
    out.append(tbox('root', (0.07, 0.06, 0.09), root + Vector((0.02, 0, 0)), D, bevel=0.01))
    return out


lr('pack', 'wings', 'wing', wing_left)

# ================================================================ WEAPONS (snap-on hardpoints) - target range only
# arm mounts sit on the RIGHT forearm, shoulder mounts on the RIGHT shoulder (game mirrors nothing).
FA_R = Vector((-0.33, 0, 1.12))   # outer right forearm
SH_R = Vector((-0.24, 0.06, 1.7))  # above right shoulder

piece('weapon__laser__forearm_R', [
    tbox('body', (0.08, 0.3, 0.09), FA_R + Vector((-0.075, -0.06, 0)), P, bevel=0.012),
    tbox('top', (0.06, 0.2, 0.03), FA_R + Vector((-0.075, -0.04, 0.055)), S, bevel=0.006),
    cyl('barrel', 0.035, 0.035, 0.14, FA_R + Vector((-0.075, -0.26, 0)), D, verts=10, rot=(PI / 2, 0, 0), smooth=False),
    cyl('muzzle', 0.028, 0.028, 0.02, FA_R + Vector((-0.075, -0.335, 0)), G, verts=10, rot=(PI / 2, 0, 0), smooth=False),
    tbox('stripe', (0.085, 0.04, 0.02), FA_R + Vector((-0.075, 0.03, 0.04)), A, bevel=0.004),
])

piece('weapon__rockets__forearm_R', [
    tbox('body', (0.1, 0.26, 0.12), FA_R + Vector((-0.085, -0.05, 0)), P, bevel=0.012),
    *[cyl(f'tube{i}', 0.025, 0.025, 0.06, FA_R + Vector((-0.085 + dx, -0.2, dz)), D, verts=8, rot=(PI / 2, 0, 0), smooth=False)
      for i, (dx, dz) in enumerate(((-0.025, 0.03), (0.025, 0.03), (-0.025, -0.03), (0.025, -0.03)))],
    *[cyl(f'tip{i}', 0.016, 0.016, 0.01, FA_R + Vector((-0.085 + dx, -0.232, dz)), A, verts=8, rot=(PI / 2, 0, 0), smooth=False)
      for i, (dx, dz) in enumerate(((-0.025, 0.03), (0.025, 0.03), (-0.025, -0.03), (0.025, -0.03)))],
    tbox('side', (0.02, 0.16, 0.06), FA_R + Vector((-0.14, -0.04, 0)), S, bevel=0.004),
])

piece('weapon__missiles__torso', [
    tbox('arm', (0.05, 0.05, 0.1), SH_R + Vector((0, 0.04, -0.06)), D, bevel=0.008),
    tbox('pod', (0.16, 0.18, 0.13), SH_R + Vector((0, -0.02, 0.03)), P, bevel=0.015),
    tbox('face', (0.14, 0.02, 0.11), SH_R + Vector((0, -0.115, 0.03)), D, bevel=0.004),
    *[cyl(f'm{i}', 0.016, 0.016, 0.012, SH_R + Vector((-0.045 + 0.045 * (i % 3), -0.127, 0.06 - 0.055 * (i // 3))), A, verts=8, rot=(PI / 2, 0, 0), smooth=False) for i in range(6)],
    tbox('top', (0.12, 0.14, 0.02), SH_R + Vector((0, -0.02, 0.1)), S, bevel=0.005),
])

piece('weapon__plasma__torso', [
    tbox('arm', (0.05, 0.05, 0.1), SH_R + Vector((0, 0.04, -0.06)), D, bevel=0.008),
    tbox('body', (0.1, 0.26, 0.1), SH_R + Vector((0, -0.04, 0.03)), P, top=(0.8, 1), bevel=0.012),
    cyl('coil', 0.05, 0.05, 0.08, SH_R + Vector((0, -0.12, 0.03)), S, verts=12, rot=(PI / 2, 0, 0), smooth=False),
    cyl('glow', 0.04, 0.04, 0.02, SH_R + Vector((0, -0.17, 0.03)), G, verts=12, rot=(PI / 2, 0, 0), smooth=False),
    tbox('stripe', (0.03, 0.18, 0.02), SH_R + Vector((0, -0.03, 0.085)), A, bevel=0.004),
])

# ================================================================ GADGETS (back / chest modules)
piece('gadget__shield__torso', [
    tbox('base', (0.16, 0.06, 0.1), (0, 0.2, 1.58), D, bevel=0.01),
    cyl('emit', 0.05, 0.06, 0.06, (0, 0.2, 1.65), S, verts=12, smooth=False),
    ell('orb', (0.045, 0.045, 0.045), (0, 0.2, 1.7), G, segs=12, rings=8),
    torus('ring', 0.06, 0.012, (0, 0.2, 1.67), P, maj=14, mn=5),
])
piece('gadget__cargo__torso', [
    tbox('box', (0.26, 0.12, 0.16), (0, 0.22, 1.18), S, bevel=0.015),
    tbox('band', (0.27, 0.125, 0.03), (0, 0.22, 1.18), A, bevel=0.005),
    *[tbox('clamp', (0.03, 0.08, 0.2), (0.12 * s, 0.17, 1.2), D, bevel=0.006) for s in (1, -1)],
    tbox('light', (0.06, 0.02, 0.03), (0, 0.285, 1.22), G, bevel=0.004),
])
piece('gadget__afterburner__torso', [
    *[part for s in (1, -1) for part in (
        cyl('can', 0.04, 0.04, 0.2, (0.17 * s, 0.17, 1.2), P, verts=10),
        cyl('noz', 0.04, 0.05, 0.04, (0.17 * s, 0.17, 1.08), D, verts=10, smooth=False),
        cyl('glow', 0.035, 0.035, 0.01, (0.17 * s, 0.17, 1.055), G, verts=10, smooth=False),
        torus('band', 0.04, 0.008, (0.17 * s, 0.17, 1.26), A, maj=10, mn=4))],
])

# ---------------------------------------------------------------- export
os.makedirs(MODEL_DIR, exist_ok=True)
save_blend(os.path.join(BLEND_DIR, 'suit_parts.blend'))
export_glb(os.path.join(MODEL_DIR, 'suit_parts.glb'))


def to_gltf(v):
    return [round(v[0], 4), round(v[2], 4), round(-v[1], 4)]


joints = {k: {'pos': to_gltf(v), 'parent': PARENT[k]} for k, v in J.items()}
with open(os.path.join(MODEL_DIR, 'suit_joints.json'), 'w') as f:
    json.dump(joints, f, indent=1)

tris = sum(sum(len(p.vertices) - 2 for p in o.data.polygons) for o in pieces)
print('pieces', len(pieces), 'triangles', tris)

# ---------------------------------------------------------------- preview render
if '--render' in sys.argv:
    LOADOUTS = {
        'mk1': dict(helmet='falcon', chest='vanguard', arms='standard', legs='runner', boots='hover', pack='twinjets'),
        'heavy': dict(helmet='titan', chest='bulwark', arms='heavy', legs='tank', boots='jet', pack='rocket', weapon='missiles', gadget='shield'),
        'swift': dict(helmet='nova', chest='swift', arms='fins', legs='striker', boots='mag', pack='wings', weapon='laser', gadget='afterburner'),
    }
    scene = bpy.context.scene
    scene.render.engine = 'CYCLES'
    scene.cycles.device = 'CPU'
    scene.cycles.samples = 24
    scene.cycles.use_denoising = False
    scene.view_settings.view_transform = 'Standard'
    for name, rot, energy in (('key', (0.9, 0.2, -0.6), 3.0), ('rim', (1.2, 0, 2.6), 2.0)):
        sl = bpy.data.objects.new(name, bpy.data.lights.new(name, 'SUN'))
        sl.data.energy = energy
        sl.rotation_euler = rot
        scene.collection.objects.link(sl)
    scene.render.resolution_x = 1500
    scene.render.resolution_y = 700
    world = bpy.data.worlds.new('w'); scene.world = world
    world.use_nodes = True
    world.node_tree.nodes['Background'].inputs[0].default_value = (0.55, 0.57, 0.62, 1)
    world.node_tree.nodes['Background'].inputs[1].default_value = 0.9
    cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam'))
    scene.collection.objects.link(cam)
    scene.camera = cam
    cam.data.type = 'ORTHO'
    cam.data.ortho_scale = 4.6
    os.makedirs(RENDER_DIR, exist_ok=True)
    for lname, lo in LOADOUTS.items():
        shown = [o for o in pieces if o.name.split('__')[0] == 'base' or lo.get(o.name.split('__')[0]) == o.name.split('__')[1]]
        copies = []
        for i, rotz in enumerate((0, PI / 2, PI)):
            for o in shown:
                c = o.copy(); scene.collection.objects.link(c)
                c.rotation_euler = (0, 0, rotz)
                c.location = ((i - 1) * 1.4, 0, 0)
                copies.append(c)
        for o in pieces:
            o.hide_render = True
        cam.location = (0, -10, 1.05)
        cam.rotation_euler = (PI / 2, 0, 0)
        scene.render.filepath = os.path.join(RENDER_DIR, f'suit_{lname}.png')
        bpy.ops.render.render(write_still=True)
        for c in copies:
            bpy.data.objects.remove(c)
        for o in pieces:
            o.hide_render = False
        print('rendered', lname)

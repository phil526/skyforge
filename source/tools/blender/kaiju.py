"""Version 33: three huge ROBOT kaiju for Rocket Ronnie (friendly game: they are giant runaway machines, nothing alive).

    TIDEJAW    a giant robot crab that rises out of the sea         (prefix kA_)
    MOSSBACK   a moss-covered robot dinosaur on the jungle island   (prefix kB_)
    BOLTHORN   a giant robot beetle that bursts out of the city     (prefix kC_)

Every kaiju has four glowing orange cores to shoot (kX_core0..3; core3 is the heart, behind a hatch or wing cases
that open once the other three are out). Parts the game moves are separate objects with their origin on the joint:
legs, arms, claws, head, jaw, tail, hatch, wings. Built at real size in metres (+Z up, facing -Y = game forward).

    python tools/blender/kaiju.py            # export assets/models/kaiju.glb
    python tools/blender/kaiju.py --render   # also render assets/renders/kaiju.png
"""
import math
import os
import sys

import bpy
from mathutils import Matrix, Vector

sys.path.insert(0, os.path.dirname(__file__))
from sf_common import (BLEND_DIR, MODEL_DIR, RENDER_DIR, cyl, ell, join,  # noqa: E402
                       reset_scene, save_blend, tbox, torus)

reset_scene()
PI = math.pi


def smat(name, rgb, rough=0.45, metal=0.0, emit=0.0):
    m = bpy.data.materials.new('KJ_' + name)
    m.use_nodes = True
    lin = [c ** 2.2 for c in rgb]
    b = m.node_tree.nodes.get('Principled BSDF')
    b.inputs['Base Color'].default_value = (*lin, 1.0)
    b.inputs['Roughness'].default_value = rough
    b.inputs['Metallic'].default_value = metal
    if emit:
        b.inputs['Emission Color'].default_value = (*lin, 1.0)
        b.inputs['Emission Strength'].default_value = emit
    m.diffuse_color = (*lin, 1.0)
    return m


CORE = smat('core', (1.0, 0.5, 0.08), 0.2, 0.0, 6.0)
GUN = smat('gun', (0.16, 0.17, 0.2), 0.45, 0.8)
DARK = smat('dark', (0.05, 0.05, 0.06), 0.6, 0.3)
STEEL = smat('steel', (0.6, 0.62, 0.66), 0.3, 0.9)
HAZ = smat('haz', (1.0, 0.74, 0.1), 0.4, 0.1)
# Tidejaw: deep sea blue armour, yellow stripes, aqua eyes
NAVY = smat('navy', (0.08, 0.2, 0.42), 0.32, 0.6)
TEAL = smat('teal', (0.1, 0.48, 0.55), 0.35, 0.5)
AQUA = smat('aqua', (0.3, 1.0, 0.95), 0.15, 0.0, 5.0)
# Mossback: olive armour plates, moss, bronze trims, green eyes
MOSS = smat('moss', (0.17, 0.25, 0.12), 0.55, 0.5)
OLIVE = smat('olive', (0.36, 0.4, 0.2), 0.4, 0.6)
VINE = smat('vine', (0.22, 0.52, 0.14), 0.85, 0.0)
BRONZE = smat('bronze', (0.72, 0.46, 0.2), 0.3, 0.9)
LIME = smat('lime', (0.75, 1.0, 0.25), 0.15, 0.0, 5.0)
# Bolthorn: violet chrome shell, yellow lightning stripes, white-violet eyes
VIOLET = smat('violet', (0.36, 0.13, 0.58), 0.22, 0.85)
PLUM = smat('plum', (0.16, 0.07, 0.24), 0.4, 0.6)
ZAP = smat('zap', (1.0, 0.9, 0.3), 0.2, 0.0, 4.0)
LILAC = smat('lilac', (0.85, 0.7, 1.0), 0.15, 0.0, 5.0)

parts = []


def seg(name, a, b, r1, r2, material, verts=12):
    """a tapered cylinder from point a to point b"""
    a, b = Vector(a), Vector(b)
    d = b - a
    rot = Vector((0, 0, 1)).rotation_difference(d.normalized()).to_euler()
    return cyl(name, r1, r2, d.length, (a + b) / 2, material, verts=verts, rot=rot)


def part(name, objs, pivot=(0, 0, 0)):
    """join objs into one object whose origin sits on the pivot (the joint the game turns it about)"""
    ob = join(name, objs)
    pv = Vector(pivot)
    ob.data.transform(Matrix.Translation(-pv))
    ob.location = pv
    parts.append(ob)
    return ob


def core(name, loc, r, housing):
    c = ell(name, (r, r, r * 1.1), loc, CORE, segs=18, rings=10)
    part(name, [c], loc)
    ring = torus(name + '_ring', r * 1.15, r * 0.22, loc, housing, maj=24, mn=6)
    return ring


def mirror(fn):
    """build a left part with fn(sx, tag) for sx = +1 (left, +X) and -1 (right)"""
    return [fn(1, 'L'), fn(-1, 'R')]


# ======================================================================== TIDEJAW (sea crab)
def tidejaw():
    P = 'kA_'
    body = [
        ell('shell', (15, 11, 5.5), (0, 0, 15), NAVY, segs=28, rings=14, cut_below=-0.1),
        ell('under', (13.5, 10, 4.2), (0, 0.5, 11.8), GUN, segs=24, rings=12),
        tbox('ridge', (3, 18, 2.2), (0, 1, 20.3), TEAL, top=(0.5, 0.9), bevel=0.4),
        tbox('face', (12, 2.4, 5.5), (0, -10.2, 13), GUN, top=(0.85, 1), bevel=0.4),
        tbox('brow', (13, 3, 1.6), (0, -9.8, 16.6), NAVY, top=(0.8, 0.8), bevel=0.4),
        cyl('stack_L', 1.2, 1.0, 5, (6.5, 6, 20), GUN, verts=14),
        cyl('stack_R', 1.2, 1.0, 5, (-6.5, 6, 20), GUN, verts=14),
        cyl('stackTop_L', 1.35, 1.35, 0.7, (6.5, 6, 22.6), DARK, verts=14),
        cyl('stackTop_R', 1.35, 1.35, 0.7, (-6.5, 6, 22.6), DARK, verts=14),
        cyl('reactorBase', 3.6, 3.2, 1.6, (0, 4.5, 20.2), GUN, verts=24),
        seg('stalk_L', (3.4, -7.5, 17), (4.2, -8.5, 22.5), 0.55, 0.45, GUN),
        seg('stalk_R', (-3.4, -7.5, 17), (-4.2, -8.5, 22.5), 0.55, 0.45, GUN),
        ell('eye_L', (1.3, 1.3, 1.3), (4.3, -8.7, 23.2), AQUA, segs=14, rings=8),
        ell('eye_R', (1.3, 1.3, 1.3), (-4.3, -8.7, 23.2), AQUA, segs=14, rings=8),
        ell('eyeCap_L', (1.5, 1.5, 0.8), (4.3, -8.4, 24.0), NAVY, segs=14, rings=8, cut_below=0),
        ell('eyeCap_R', (1.5, 1.5, 0.8), (-4.3, -8.4, 24.0), NAVY, segs=14, rings=8, cut_below=0),
        ell('mouthHole', (3.2, 0.8, 2.4), (0, -11.2, 12), DARK, segs=16, rings=8),
    ]
    # yellow hazard stripes round the shell's rim and little armour bumps
    for i in range(9):
        a = PI * (0.12 + 0.76 * i / 8)
        for sx in (1, -1):
            body.append(tbox(f'stripe{i}{sx}', (2.2, 0.9, 0.5), (sx * 14.2 * math.sin(a), -10.2 * math.cos(a), 14.2), HAZ,
                             bevel=0.15, rot=(0, 0, -sx * (PI / 2 - a))))
    for i, (x, y) in enumerate([(7, -3), (-7, -3), (9, 3), (-9, 3), (4, 8), (-4, 8)]):
        body.append(ell(f'bump{i}', (2.4, 2.4, 1.0), (x, y, 19.2 - abs(x) * 0.25), TEAL, segs=12, rings=6, cut_below=0))
    housing = core(P + 'core2', (0, 4.5, 22.6), 2.6, STEEL)
    body.append(housing)
    # heart core behind the mouth hatch
    body.append(core(P + 'core3', (0, -10.6, 12.2), 2.2, DARK))
    part(P + 'body', body)
    part(P + 'hatch', [tbox('hatch', (7.5, 1.3, 5.0), (0, -12.0, 12.0), NAVY, top=(1.1, 1), bevel=0.35),
                       tbox('hatchStripe', (6, 0.4, 0.8), (0, -12.7, 12.8), HAZ, bevel=0.1)], (0, -11.8, 14.6))

    def arm(sx, t):
        sh = (sx * 9.5, -7, 13)
        el_ = (sx * 15, -16, 15)
        hand = (sx * 13.5, -25, 16.5)
        objs = [
            ell('shoulder' + t, (3, 3, 3), sh, GUN, segs=14, rings=8),
            seg('upper' + t, sh, el_, 2.2, 1.9, NAVY),
            ell('elbow' + t, (2.4, 2.4, 2.4), el_, TEAL, segs=14, rings=8),
            seg('fore' + t, el_, (sx * 13.8, -22, 16), 2.0, 2.4, NAVY),
            ell('palm' + t, (4.6, 6.5, 3.6), hand, NAVY, segs=20, rings=10),
            ell('pincer' + t, (3.4, 5.5, 2.2), (sx * 13.5, -30.5, 17.6), TEAL, segs=16, rings=8),
            tbox('clawStripe' + t, (0.8, 6, 0.6), (sx * 16.6, -25, 17), HAZ, bevel=0.15),
        ]
        ring = core(P + 'core' + ('0' if sx > 0 else '1'), (sx * 13.5, -24, 20.0), 2.1, STEEL)
        objs.append(ring)
        part(P + 'arm' + t, objs, sh)
        # the moving lower jaw of the claw
        part(P + 'claw' + t, [ell('jaw' + t, (3.0, 5.6, 1.6), (sx * 13.5, -30, 13.6), TEAL, segs=16, rings=8),
                               tbox('tooth' + t, (2.4, 1.2, 1.4), (sx * 13.5, -34.5, 14.6), STEEL, bevel=0.2)],
             (sx * 13.5, -26, 14.2))
    mirror(arm)

    for i, y in enumerate((-3.5, 0.5, 4.5, 8.5)):
        for sx, t in ((1, 'L'), (-1, 'R')):
            hip = (sx * 11.5, y, 12.5)
            knee = (sx * 20, y * 1.35 + 1, 18.5)
            foot = (sx * 25, y * 1.6 + 1.5, -5)
            part(f'{P}leg{i}{t}', [
                ell('hip%d%s' % (i, t), (2.0, 2.0, 2.0), hip, GUN, segs=12, rings=6),
                seg('thigh%d%s' % (i, t), hip, knee, 2.0, 1.8, NAVY, verts=10),
                ell('knee%d%s' % (i, t), (2.1, 2.1, 2.1), knee, TEAL, segs=12, rings=6),
                seg('shin%d%s' % (i, t), knee, foot, 1.8, 0.6, NAVY, verts=10),
                tbox('legStripe%d%s' % (i, t), (0.5, 0.5, 4), ((knee[0] + foot[0]) / 2 + sx * 0.9, (knee[1] + foot[1]) / 2, 10), HAZ,
                     bevel=0.1, rot=(0, -sx * 0.3, 0)),
            ], hip)


# ======================================================================== MOSSBACK (jungle robot dino)
def mossback():
    P = 'kB_'
    body = [
        ell('torso', (8.5, 17, 7.5), (0, 0, 16), MOSS, segs=28, rings=14),
        ell('belly', (7, 15, 5), (0, 0, 12.5), GUN, segs=24, rings=12),
        ell('chest', (6.5, 5, 6), (0, -14, 15), MOSS, segs=20, rings=10),
        tbox('chestPlate', (7, 3, 6), (0, -16.5, 14.5), OLIVE, top=(0.9, 1), bevel=0.4),
        seg('neck', (0, -15, 18), (0, -21, 21.5), 4.0, 3.0, MOSS, verts=16),
    ]
    # armour plates down the back
    for i in range(7):
        y = -13 + i * 4.3
        w = 7.5 - abs(i - 3) * 0.7
        body.append(tbox(f'plate{i}', (w * 2, 4.2, 1.8), (0, y, 22.6 - abs(i - 3) * 0.55), OLIVE, top=(0.75, 0.85), bevel=0.5))
        body.append(tbox(f'trim{i}', (w * 2 + 0.3, 0.5, 0.5), (0, y - 2.0, 22.0 - abs(i - 3) * 0.55), BRONZE, bevel=0.1))
    # moss clumps and hanging vines
    import random
    rnd = random.Random(7)
    for i in range(22):
        y = rnd.uniform(-15, 15)
        x = rnd.uniform(-6, 6)
        z = 16 + 7.3 * math.sqrt(max(0.0, 1 - (x / 8.5) ** 2 - (y / 17) ** 2))
        body.append(ell(f'moss{i}', (rnd.uniform(1.2, 2.4), rnd.uniform(1.2, 2.6), rnd.uniform(0.5, 0.9)), (x, y, z), VINE, segs=8, rings=5))
    for i in range(10):
        y = -12 + i * 2.8
        sx = 1 if i % 2 else -1
        body.append(seg(f'vine{i}', (sx * 8, y, 16.5), (sx * 8.4, y + 0.4, 10.5 - (i % 3)), 0.35, 0.2, VINE, verts=6))
    # three back crystals = cores 0-2, on bronze stands
    for i, y in enumerate((-7.5, 1, 9.5)):
        body.append(cyl(f'stand{i}', 2.4, 3.0, 2.4, (0, y, 24.3), BRONZE, verts=16))
        body.append(core(f'{P}core{i}', (0, y, 27.4), 2.3, BRONZE))
    body.append(core(P + 'core3', (0, -16.5, 14.2), 2.2, DARK))
    part(P + 'body', body)
    part(P + 'hatch', [tbox('hatch', (7.4, 1.4, 6.2), (0, -18.4, 14.4), OLIVE, top=(0.85, 1), bevel=0.4),
                       tbox('hatchTrim', (6.4, 0.4, 0.6), (0, -19.1, 16.6), BRONZE, bevel=0.1)], (0, -18.2, 17.6))
    head = [
        tbox('skull', (6.2, 9.5, 5), (0, -26, 23.2), MOSS, top=(0.8, 0.85), bot=(0.95, 1), bevel=0.8),
        tbox('snout', (5.0, 4.5, 3.6), (0, -31.2, 22.6), OLIVE, top=(0.8, 0.8), bevel=0.6),
        tbox('brow', (6.8, 2.4, 1.4), (0, -27.5, 25.8), BRONZE, top=(0.8, 1), bevel=0.3),
        ell('eye_L', (0.9, 0.9, 0.7), (2.6, -29.5, 24.6), LIME, segs=12, rings=6),
        ell('eye_R', (0.9, 0.9, 0.7), (-2.6, -29.5, 24.6), LIME, segs=12, rings=6),
        seg('horn_L', (2.4, -24, 25.5), (3.4, -21, 28.5), 0.8, 0.15, BRONZE, verts=8),
        seg('horn_R', (-2.4, -24, 25.5), (-3.4, -21, 28.5), 0.8, 0.15, BRONZE, verts=8),
        ell('mossHead', (2.2, 2.6, 0.7), (0, -24.5, 25.8), VINE, segs=8, rings=5),
        tbox('teethTop', (4.2, 6, 0.8), (0, -30.2, 20.6), STEEL, top=(0.9, 0.9), bevel=0.15),
    ]
    part(P + 'head', head, (0, -21, 21.5))
    part(P + 'jaw', [tbox('jaw', (5.0, 9, 1.8), (0, -27.6, 19.6), MOSS, top=(1, 1), bot=(0.8, 0.9), bevel=0.4),
                     tbox('teethLow', (4.0, 6, 0.7), (0, -29.4, 20.6), STEEL, bevel=0.15)], (0, -23, 20.6))
    for t, sx in (('L', 1), ('R', -1)):
        for end, y in (('f', -10), ('b', 10)):
            hip = (sx * 7, y, 14)
            knee = (sx * 9.5, y + (1.5 if end == 'f' else -1.5), 6.5)
            foot = (sx * 9.5, y - 0.5, 1.4)
            part(f'{P}leg{end}{t}', [
                ell('hip' + end + t, (3.6, 4.2, 4.2), hip, MOSS, segs=14, rings=8),
                seg('thigh' + end + t, hip, knee, 3.2, 2.5, OLIVE, verts=14),
                ell('knee' + end + t, (2.6, 2.6, 2.6), knee, BRONZE, segs=12, rings=6),
                seg('shin' + end + t, knee, foot, 2.4, 2.8, MOSS, verts=14),
                ell('foot' + end + t, (3.4, 4.0, 1.4), (foot[0], foot[1] - 1.0, 1.0), GUN, segs=14, rings=6),
                ell('mossLeg' + end + t, (1.6, 1.6, 0.6), (hip[0] + sx * 3, hip[1], hip[2] + 1.5), VINE, segs=8, rings=5),
            ], hip)
    part(P + 'tail0', [seg('tailA', (0, 15, 16), (0, 28, 12.5), 4.4, 2.6, MOSS, verts=16)]
         + [tbox(f'tspA{i}', (0.6, 1.8, 2.2), (0, 17 + i * 3.4, 19.4 - i * 1.1), BRONZE, top=(0.3, 0.4), bevel=0.1) for i in range(3)],
         (0, 15, 16))
    part(P + 'tail1', [seg('tailB', (0, 28, 12.5), (0, 40, 9.5), 2.6, 1.0, MOSS, verts=14),
                       ell('club', (2.6, 3.2, 2.2), (0, 40.5, 9.4), OLIVE, segs=14, rings=8)]
         + [seg(f'clubSpike{i}', (0, 40.5, 9.4), (2.6 * math.cos(i * PI / 2), 41.5, 9.4 + 2.6 * math.sin(i * PI / 2)), 0.6, 0.05, BRONZE, verts=6) for i in range(4)],
         (0, 28, 12.5))


# ======================================================================== BOLTHORN (city beetle)
def bolthorn():
    P = 'kC_'
    body = [
        ell('thorax', (8, 7, 6), (0, -6, 12.5), VIOLET, segs=24, rings=12),
        ell('abdomen', (9.5, 13, 6.5), (0, 8, 12), PLUM, segs=26, rings=12),
        ell('underside', (8.5, 17, 4), (0, 2, 9.5), DARK, segs=24, rings=10),
        tbox('collar', (13, 3, 3), (0, -11.5, 15), VIOLET, top=(0.8, 1), bevel=0.5),
        ell('vent_L', (1.4, 3, 1.0), (6.5, 12, 16.5), DARK, segs=10, rings=6),
        ell('vent_R', (1.4, 3, 1.0), (-6.5, 12, 16.5), DARK, segs=10, rings=6),
    ]
    body.append(core(P + 'core0', (6.4, -6, 17.2), 2.0, STEEL))
    body.append(core(P + 'core1', (-6.4, -6, 17.2), 2.0, STEEL))
    body.append(core(P + 'core3', (0, 8, 16.4), 2.4, DARK))
    part(P + 'body', body)

    def wing(sx, t):
        objs = [ell('case' + t, (5.4, 13, 5.0), (sx * 4.4, 8, 16.5), VIOLET, segs=22, rings=10, cut_below=-0.2)]
        for i in range(3):
            objs.append(tbox(f'bolt{i}{t}', (0.9, 3.2, 0.5), (sx * (4.4 + (i % 2) * 1.6), 2 + i * 5, 20.0 - abs(i - 1) * 0.5), ZAP,
                             bevel=0.12, rot=(0, 0, sx * (0.5 if i % 2 else -0.5))))
        part(P + 'wing' + t, objs, (sx * 0.6, -4, 18.5))
    mirror(wing)
    head = [
        ell('head', (5.2, 5, 4.2), (0, -15, 12.5), VIOLET, segs=20, rings=10),
        ell('eye_L', (1.3, 1.1, 1.3), (3.6, -18, 13.3), LILAC, segs=12, rings=6),
        ell('eye_R', (1.3, 1.1, 1.3), (-3.6, -18, 13.3), LILAC, segs=12, rings=6),
        seg('mand_L', (2.4, -18.5, 10), (1.0, -22.5, 9.4), 0.9, 0.2, STEEL, verts=8),
        seg('mand_R', (-2.4, -18.5, 10), (-1.0, -22.5, 9.4), 0.9, 0.2, STEEL, verts=8),
        seg('hornA', (0, -17, 14), (0, -20.5, 18.5), 2.0, 1.6, STEEL, verts=14),
        seg('hornB', (0, -20.5, 18.5), (0, -22.5, 23.5), 1.6, 1.1, STEEL, verts=14),
        seg('hornC', (0, -22.5, 23.5), (0, -22.0, 26.5), 1.1, 0.7, STEEL, verts=12),
        tbox('hornBolt', (0.5, 0.6, 5), (0, -21.9, 20.5), ZAP, bevel=0.1, rot=(0.55, 0, 0)),
    ]
    head.append(core(P + 'core2', (0, -21.8, 27.6), 1.9, STEEL))
    part(P + 'head', head, (0, -12, 12.5))
    for i, y in enumerate((-7.5, 0.5, 8.5)):
        for sx, t in ((1, 'L'), (-1, 'R')):
            hip = (sx * 7.4, y, 10.5)
            knee = (sx * 14.5, y * 1.2, 14.5)
            foot = (sx * 19.0, y * 1.45, 0.6)
            part(f'{P}leg{i}{t}', [
                ell('hip%d%s' % (i, t), (1.9, 1.9, 1.9), hip, PLUM, segs=12, rings=6),
                seg('femur%d%s' % (i, t), hip, knee, 2.0, 1.7, VIOLET, verts=10),
                ell('knee%d%s' % (i, t), (2.0, 2.0, 2.0), knee, STEEL, segs=10, rings=6),
                seg('tibia%d%s' % (i, t), knee, foot, 1.7, 0.6, PLUM, verts=10),
                seg('spur%d%s' % (i, t), ((knee[0] * 2 + foot[0]) / 3, (knee[1] * 2 + foot[1]) / 3, 11), ((knee[0] * 2 + foot[0]) / 3 + sx * 1.6, (knee[1] * 2 + foot[1]) / 3, 9), 0.4, 0.05, ZAP, verts=6),
            ], hip)


tidejaw()
mossback()
bolthorn()

# lay them out side by side for the preview render; the game reads each part's position relative to its kaiju
OFF = {'kA_': -60, 'kB_': 0, 'kC_': 60}
save_blend(os.path.join(BLEND_DIR, 'kaiju.blend'))
# no normals in the file (the game makes creased normals at load time), to keep the single-file build small
bpy.ops.object.select_all(action='DESELECT')
bpy.ops.export_scene.gltf(filepath=os.path.join(MODEL_DIR, 'kaiju.glb'), export_format='GLB', export_apply=True, export_yup=True,
                          export_texcoords=False, export_normals=False, export_materials='EXPORT', export_animations=False,
                          export_cameras=False, export_lights=False)
tris = {k: 0 for k in OFF}
for o in parts:
    tris[o.name[:3]] += sum(len(p.vertices) - 2 for p in o.data.polygons)
print('kaiju parts', len(parts), 'triangles', tris)

if '--render' in sys.argv:
    for o in parts:
        o.location.x += OFF[o.name[:3]]
    cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam'))
    bpy.context.collection.objects.link(cam)
    cam.location = (40, -140, 70)
    cam.rotation_euler = (math.radians(68), 0, math.radians(16))
    cam.data.lens = 32
    bpy.context.scene.camera = cam
    sun = bpy.data.objects.new('sun', bpy.data.lights.new('sun', 'SUN'))
    bpy.context.collection.objects.link(sun)
    sun.rotation_euler = (0.7, 0.2, 0.6)
    sun.data.energy = 3.5
    w = bpy.data.worlds.new('w'); w.use_nodes = True
    w.node_tree.nodes['Background'].inputs['Color'].default_value = (0.5, 0.6, 0.75, 1)
    bpy.context.scene.world = w
    sc = bpy.context.scene
    sc.render.engine = 'CYCLES'
    sc.cycles.samples = 12
    sc.cycles.use_denoising = False
    sc.render.resolution_x, sc.render.resolution_y = 1200, 520
    sc.render.filepath = os.path.join(RENDER_DIR, 'kaiju.png')
    bpy.ops.render.render(write_still=True)

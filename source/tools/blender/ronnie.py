"""Rocket Ronnie Version 28: Ronnie himself, rebuilt in Blender from the ChatGPT character
sheet (art/v28/ronnie_turnaround_gpt.jpg in the project files).

One smooth skinned mesh on a 13-bone skeleton with the same joint names the game already
animates (pelvis, torso, head, upperarm_L ... foot_R). The flight suit is painted into a
1024 texture atlas here (red suit, white yoke, orange piping, zip, belt), and the face is
projected from the ChatGPT front view (ref_ronnie_face.jpg). Hair, headset, gloves,
boots, shoulder and knee pads are modelled pieces weighted to their bone.

Writes assets/models/ronnie.glb (skinned) and assets/models/pilot_joints.json.

    /home/user/bvenv/bin/python tools/blender/ronnie.py [--render]
"""
import json
import math
import os
import random
import sys

import bpy
import bmesh  # noqa: F401
import numpy as np
from mathutils import Vector
from PIL import Image

sys.path.insert(0, os.path.dirname(__file__))
from sf_common import MODEL_DIR, BLEND_DIR, RENDER_DIR, cyl, ell, reset_scene, save_blend, torus  # noqa: E402

PI = math.pi
HERE = os.path.dirname(__file__)
random.seed(28)
reset_scene()


def srgb2lin(c):
    return tuple(((x / 255) ** 2.2) for x in c)


# ---------------------------------------------------------------- reference face (ChatGPT front view)
FACE = Image.open(os.path.join(HERE, 'ref_ronnie_face.jpg')).convert('RGB')
FW, FH = FACE.size  # 1037 x 717 screenshot of the sheet's face
# planar mapping from the screenshot to the model: x_m = (sx - FCX) / FS, z_m = FEZ - (sy - FEY) / FS
FCX, FEY, FEZ, FS = 528.0, 400.0, 1.30, 1820.0
fa = np.asarray(FACE).astype(np.float32)
SKIN_RGB = tuple(int(v) for v in fa[540:580, 600:650].reshape(-1, 3).mean(0))   # right cheek
print('sampled skin', SKIN_RGB)


# ---------------------------------------------------------------- materials
def pmat(name, rgb, rough=0.6, metal=0.0, emit=0.0, image=None):
    m = bpy.data.materials.new('PL_' + name)
    m.use_nodes = True
    b = m.node_tree.nodes.get('Principled BSDF')
    b.inputs['Base Color'].default_value = (*rgb, 1.0)
    b.inputs['Roughness'].default_value = rough
    b.inputs['Metallic'].default_value = metal
    if emit:
        b.inputs['Emission Color'].default_value = (*rgb, 1.0)
        b.inputs['Emission Strength'].default_value = emit
    if image:
        tn = m.node_tree.nodes.new('ShaderNodeTexImage')
        tn.image = image
        m.node_tree.links.new(tn.outputs['Color'], b.inputs['Base Color'])
    m.diffuse_color = (*rgb, 1.0)
    return m


SKIN = pmat('skin', srgb2lin(SKIN_RGB), 0.55)
HAIR = pmat('hair', srgb2lin((112, 68, 34)), 0.72)
HAIR2 = pmat('hairlite', srgb2lin((136, 86, 45)), 0.72)
WHITE = pmat('white', srgb2lin((236, 232, 228)), 0.5)
ORANGE = pmat('orange', srgb2lin((246, 128, 30)), 0.5)
SUITD = pmat('suitdark', srgb2lin((150, 32, 36)), 0.6)
BOOT = pmat('boot', srgb2lin((82, 85, 92)), 0.55)
BOOTD = pmat('bootdark', srgb2lin((44, 46, 52)), 0.7)
STRAP = pmat('strap', srgb2lin((112, 116, 124)), 0.5)
GLOVE = pmat('glove', srgb2lin((70, 72, 78)), 0.55)
GLOVEP = pmat('glovepad', srgb2lin((134, 138, 146)), 0.45)
SET = pmat('headset', srgb2lin((46, 49, 56)), 0.35)
GLOW = pmat('glow', (0.25, 0.95, 1.0), 0.2, emit=3.0)


# ---------------------------------------------------------------- joints (Blender coords: +X = his left, front = -Y)
J = {
    'pelvis': Vector((0, 0, 0.74)), 'torso': Vector((0, 0, 0.814)), 'head': Vector((0, 0, 1.14)),
    'upperarm_L': Vector((0.158, 0, 1.075)), 'forearm_L': Vector((0.178, 0, 0.85)),
    'upperarm_R': Vector((-0.158, 0, 1.075)), 'forearm_R': Vector((-0.178, 0, 0.85)),
    'thigh_L': Vector((0.074, 0, 0.725)), 'shin_L': Vector((0.078, 0, 0.414)), 'foot_L': Vector((0.081, 0, 0.096)),
    'thigh_R': Vector((-0.074, 0, 0.725)), 'shin_R': Vector((-0.078, 0, 0.414)), 'foot_R': Vector((-0.081, 0, 0.096)),
}
PARENT = {
    'pelvis': None, 'torso': 'pelvis', 'head': 'torso',
    'upperarm_L': 'torso', 'forearm_L': 'upperarm_L', 'upperarm_R': 'torso', 'forearm_R': 'upperarm_R',
    'thigh_L': 'pelvis', 'shin_L': 'thigh_L', 'foot_L': 'shin_L',
    'thigh_R': 'pelvis', 'shin_R': 'thigh_R', 'foot_R': 'shin_R',
}
BONES = list(J.keys())


def sstep(a, b, x):
    t = min(1.0, max(0.0, (x - a) / (b - a)))
    return t * t * (3 - 2 * t)


# ---------------------------------------------------------------- texture atlas (1024), painted in (theta, z) per part
AT = 1024
atlas = np.zeros((AT, AT, 3), np.float32)
REG = {  # x0, y0, w, h in pixels
    'torso': (0, 0, 512, 512), 'arm_L': (512, 0, 256, 512), 'arm_R': (768, 0, 256, 512),
    'leg_L': (0, 512, 256, 512), 'leg_R': (256, 512, 256, 512), 'face': (512, 512, 512, 354),
}
RED = np.array((178, 38, 43), np.float32)
REDD = np.array((140, 27, 32), np.float32)
WHT = np.array((238, 234, 230), np.float32)
ORG = np.array((246, 128, 30), np.float32)
DGR = np.array((60, 63, 70), np.float32)
LGR = np.array((120, 124, 132), np.float32)
rng = np.random.default_rng(5)


def region_grid(key, z0, z1):
    x0, y0, w, h = REG[key]
    u = (np.arange(w) + 0.5) / w
    v = 1 - (np.arange(h) + 0.5) / h
    U, V = np.meshgrid(u, v)
    TH = U * 2 * PI - PI           # u 0 = back (-pi), 0.5 = front (0)
    Z = z0 + V * (z1 - z0)
    return TH, Z


def put(key, img):
    x0, y0, w, h = REG[key]
    noise = rng.normal(0, 4.0, img.shape[:2])[..., None]
    atlas[y0:y0 + h, x0:x0 + w] = np.clip(img + noise, 0, 255)


def paint(img, mask, col):
    img[mask] = col


Z_T = (0.68, 1.135)
Z_A = (0.655, 1.105)
Z_L = (0.19, 0.75)


def paint_torso():
    TH, Z = region_grid('torso', *Z_T)
    A = np.abs(TH)
    img = np.empty(TH.shape + (3,), np.float32)
    img[:] = RED
    yoke = np.interp(A, [0, 0.35, 1.1, 1.6, 2.2, PI], [0.985, 1.0, 1.05, 1.06, 1.035, 1.02])
    paint(img, Z > yoke, WHT)
    paint(img, (Z > yoke - 0.014) & (Z <= yoke - 0.002), ORG)
    # front piping down to the belt, back piping on the shoulder blades
    paint(img, (np.abs(A - 0.62) < 0.035) & (Z > 0.805) & (Z < yoke - 0.002), ORG)
    paint(img, (np.abs(A - 2.45) < 0.03) & (Z > 0.83) & (Z < yoke - 0.002), ORG)
    # side seams and chest panel seams
    paint(img, (np.abs(A - PI / 2) < 0.012) & (Z < yoke), REDD)
    paint(img, (np.abs(A - 0.33) < 0.01) & (Z > 0.87) & (Z < yoke), REDD)
    paint(img, (np.abs(Z - 0.93) < 0.0025) & (A < 0.55), REDD)
    # zip
    paint(img, (A < 0.03) & (Z > 0.805), DGR)
    paint(img, (A < 0.012) & (Z > 0.805) & ((Z * 900).astype(int) % 2 == 0), LGR)
    # belt
    paint(img, (Z > 0.772) & (Z < 0.808), DGR)
    paint(img, (np.abs(Z - 0.774) < 0.002) | (np.abs(Z - 0.806) < 0.002), LGR)
    # trouser seam below the belt
    paint(img, (A < 0.01) & (Z < 0.772), REDD)
    put('torso', img)


def paint_arm(side):
    TH, Z = region_grid('arm_' + side, *Z_A)
    s = 1 if side == 'L' else -1
    out = TH * s                     # +pi/2 = outer side
    D = np.abs(out - PI / 2)
    img = np.empty(TH.shape + (3,), np.float32)
    img[:] = RED
    paint(img, (D < 0.75) & (Z > 0.875) & (Z < 1.03), WHT)
    paint(img, (np.abs(D - 0.75) < 0.07) & (Z > 0.875) & (Z < 1.03), ORG)
    paint(img, (np.abs(Z - 0.875) < 0.006) & (D < 0.82), ORG)
    paint(img, (np.abs(out - (PI / 2 - 0.82)) < 0.06) & (Z > 0.70) & (Z < 0.875), ORG)
    paint(img, (Z < 0.70), REDD)
    paint(img, np.abs(Z - 0.70) < 0.002, RED * 0.6)
    paint(img, (np.abs(out + PI / 2) < 0.012) & (Z > 0.70), REDD)   # inner seam
    put('arm_' + side, img)


def paint_leg(side):
    TH, Z = region_grid('leg_' + side, *Z_L)
    s = 1 if side == 'L' else -1
    out = TH * s
    img = np.empty(TH.shape + (3,), np.float32)
    img[:] = RED
    paint(img, np.abs(out - 1.05) < 0.11, ORG)                       # front-outer stripe
    paint(img, np.abs(out - 2.25) < 0.08, ORG)                       # back-outer stripe
    paint(img, np.abs(out + PI / 2) < 0.012, REDD)                   # inner seam
    paint(img, (np.abs(out) < 0.012) & (Z > 0.5), REDD)              # front crease
    paint(img, (np.abs(Z - 0.6) < 0.0025) & (np.abs(out - 1.6) < 0.4), REDD)   # pocket line
    paint(img, (np.abs(out - 1.6) < 0.4) & (np.abs(Z - 0.55) < 0.05), REDD * 1.06)
    put('leg_' + side, img)


def paint_face():
    x0, y0, w, h = REG['face']
    img = np.asarray(FACE.resize((w, h), Image.LANCZOS)).astype(np.float32)
    atlas[y0:y0 + h, x0:x0 + w] = img


paint_torso()
paint_arm('L')
paint_arm('R')
paint_leg('L')
paint_leg('R')
paint_face()
os.makedirs(MODEL_DIR, exist_ok=True)
ATLAS_PATH = os.path.join(MODEL_DIR, 'ronnie_atlas.jpg')
Image.fromarray(atlas.astype(np.uint8)).save(ATLAS_PATH, quality=86)
ATLAS_IMG = bpy.data.images.load(ATLAS_PATH)
SUIT = pmat('atlas', (1, 1, 1), 0.62, image=ATLAS_IMG)


def reg_uv(key, u, v):
    x0, y0, w, h = REG[key]
    return ((x0 + u * w) / AT, 1 - (y0 + (1 - v) * h) / AT)


# ---------------------------------------------------------------- mesh builders
PARTS = []          # (object, weight function)


def add_part(ob, wf):
    PARTS.append((ob, wf))
    return ob


def loft(name, rings, mat, segs=24, cx=0.0, region=None, zr=None, expo=2.0, cap=True, uvfun=None):
    """Rings of (z, rx, ry[, cy[, cx]]) from bottom to top. Shared seam verts, per-loop UVs.
    region: atlas region painted in (theta, z); uvfun(x, y, z) -> (u, v) overrides."""
    me = bpy.data.meshes.new(name)
    verts, ring_idx, ring_th = [], [], []
    for r in rings:
        z, rx, ry = r[0], r[1], r[2]
        cy = r[3] if len(r) > 3 else 0.0
        rcx = r[4] if len(r) > 4 else cx
        idx = []
        for k in range(segs):
            th = -PI + 2 * PI * k / segs
            sn, cs = math.sin(th), math.cos(th)
            e = 2.0 / expo
            sx = math.copysign(abs(sn) ** e, sn)
            sy = math.copysign(abs(cs) ** e, cs)
            idx.append(len(verts))
            verts.append((rcx + rx * sx, cy - ry * sy, z))
        ring_idx.append(idx)
        ring_th.append(z)
    faces, fuv = [], []
    zr = zr or (rings[0][0], rings[-1][0])

    def uvof(vi, k, wrap=False):
        x, y, z = verts[vi]
        if uvfun:
            return uvfun(x, y, z)
        u = (segs if wrap else k) / segs
        v = (z - zr[0]) / (zr[1] - zr[0])
        return reg_uv(region, u, min(1, max(0, v))) if region else (u, v)

    for i in range(len(rings) - 1):
        a, b = ring_idx[i], ring_idx[i + 1]
        for k in range(segs):
            k2 = (k + 1) % segs
            w2 = k2 == 0
            faces.append((a[k], a[k2], b[k2], b[k]))
            fuv.append((uvof(a[k], k), uvof(a[k2], k2, w2), uvof(b[k2], k2, w2), uvof(b[k], k)))
    if cap:
        for ri, top in ((0, False), (len(rings) - 1, True)):
            z = rings[ri][0]
            cy = rings[ri][3] if len(rings[ri]) > 3 else 0.0
            rcx = rings[ri][4] if len(rings[ri]) > 4 else cx
            c = len(verts)
            verts.append((rcx, cy, z))
            ring = ring_idx[ri]
            for k in range(segs):
                k2 = (k + 1) % segs
                faces.append((ring[k], ring[k2], c) if top else (ring[k2], ring[k], c))
                cu = uvof(c, k)
                fuv.append((uvof(ring[k], k), uvof(ring[k2], k2, k2 == 0), cu) if top else (uvof(ring[k2], k2, k2 == 0), uvof(ring[k], k), cu))
    me.from_pydata(verts, [], faces)
    me.update()
    uvl = me.uv_layers.new(name='UVMap')
    for p, uvs in zip(me.polygons, fuv):
        for li, uv in zip(p.loop_indices, uvs):
            uvl.data[li].uv = uv
    ob = bpy.data.objects.new(name, me)
    bpy.context.collection.objects.link(ob)
    ob.data.materials.append(mat)
    for p in me.polygons:
        p.use_smooth = True
    return ob


def subsurf(ob, lv=1):
    md = ob.modifiers.new('Sub', 'SUBSURF')
    md.levels = lv
    md.render_levels = lv
    md.uv_smooth = 'PRESERVE_BOUNDARIES'
    return ob


def smooth_all(ob):
    for p in ob.data.polygons:
        p.use_smooth = True
    return ob


def tube(name, pts, r, mat, segs=6, flat=None):
    rings = []
    verts, faces = [], []
    for i, p in enumerate(pts):
        p = Vector(p)
        t = (Vector(pts[min(i + 1, len(pts) - 1)]) - Vector(pts[max(i - 1, 0)])).normalized()
        up = Vector((0, 0, 1)) if abs(t.z) < 0.9 else Vector((1, 0, 0))
        if flat is not None:
            b = (Vector(flat) - t * Vector(flat).dot(t)).normalized()
            a = t.cross(b).normalized()
        else:
            a = t.cross(up).normalized()
            b = t.cross(a).normalized()
        rr = r(i / (len(pts) - 1)) if callable(r) else r
        fa, fb = (1.7, 0.55) if flat is not None else (1.0, 1.0)
        ring = []
        for k in range(segs):
            ring.append(len(verts))
            verts.append(tuple(p + (a * fa * math.cos(2 * PI * k / segs) + b * fb * math.sin(2 * PI * k / segs)) * rr))
        rings.append(ring)
    for i in range(len(rings) - 1):
        for k in range(segs):
            k2 = (k + 1) % segs
            faces.append((rings[i][k], rings[i][k2], rings[i + 1][k2], rings[i + 1][k]))
    tip = len(verts)
    verts.append(tuple(Vector(pts[-1]) + (Vector(pts[-1]) - Vector(pts[-2])).normalized() * 0.002))
    for k in range(segs):
        faces.append((rings[-1][k], rings[-1][(k + 1) % segs], tip))
    me = bpy.data.meshes.new(name)
    me.from_pydata(verts, [], faces)
    me.update()
    ob = bpy.data.objects.new(name, me)
    bpy.context.collection.objects.link(ob)
    ob.data.materials.append(mat)
    return smooth_all(ob)


# ---------------------------------------------------------------- weight functions
def W(**kw):
    return lambda co: kw


def w_torso(co):
    p = sstep(0.835, 0.775, co.z)
    return {'pelvis': p, 'torso': 1 - p}


def w_neck(co):
    h = sstep(1.12, 1.17, co.z)
    return {'head': h, 'torso': 1 - h}


def w_arm(side):
    def f(co):
        t = 0.55 * sstep(1.02, 1.105, co.z)
        fo = sstep(0.885, 0.815, co.z)
        u = max(0.0, 1 - t - fo)
        return {'torso': t, 'upperarm_' + side: u, 'forearm_' + side: fo}
    return f


def w_leg(side):
    def f(co):
        p = sstep(0.67, 0.75, co.z)
        sh = sstep(0.45, 0.375, co.z)
        return {'pelvis': p, 'thigh_' + side: max(0.0, 1 - p - sh), 'shin_' + side: sh}
    return f


# ================================================================ BODY
# torso (slightly boxy), hips to neck
torso = loft('torso', [
    (0.68, 0.118, 0.082), (0.70, 0.128, 0.087), (0.74, 0.132, 0.089), (0.775, 0.126, 0.086), (0.81, 0.118, 0.082),
    (0.85, 0.116, 0.081), (0.90, 0.121, 0.083), (0.95, 0.129, 0.087), (1.00, 0.139, 0.089), (1.04, 0.146, 0.088),
    (1.07, 0.149, 0.084), (1.095, 0.138, 0.076), (1.115, 0.10, 0.062), (1.135, 0.058, 0.048),
], SUIT, segs=32, region='torso', zr=Z_T, expo=2.4)
add_part(subsurf(torso), w_torso)

# arms, shoulder to wrist (hanging), left then right
for side, s in (('L', 1), ('R', -1)):
    def acx(z):
        return s * (0.158 + (1.10 - z) / 0.45 * 0.03)
    rings = [(1.105, 0.03, 0.032, 0, acx(1.105)), (1.085, 0.046, 0.048, 0, acx(1.085)), (1.04, 0.045, 0.047, 0, acx(1.04)),
             (0.96, 0.041, 0.043, 0, acx(0.96)), (0.89, 0.038, 0.040, 0, acx(0.89)), (0.85, 0.037, 0.039, 0, acx(0.85)),
             (0.80, 0.038, 0.039, 0, acx(0.80)), (0.74, 0.035, 0.036, 0, acx(0.74)), (0.705, 0.032, 0.033, 0, acx(0.705)),
             (0.69, 0.037, 0.038, 0, acx(0.69)), (0.66, 0.036, 0.037, 0, acx(0.66))]
    arm = loft('arm_' + side, rings, SUIT, segs=20, region='arm_' + side, zr=Z_A)
    add_part(subsurf(arm), w_arm(side))

# legs, hips to the boot top
for side, s in (('L', 1), ('R', -1)):
    def lcx(z):
        return s * (0.074 + (0.745 - z) / 0.55 * 0.008)
    rings = [(0.19, 0.043, 0.046), (0.24, 0.044, 0.047), (0.29, 0.047, 0.05), (0.35, 0.05, 0.055), (0.40, 0.051, 0.056),
             (0.44, 0.053, 0.057), (0.52, 0.059, 0.062), (0.62, 0.067, 0.069), (0.70, 0.073, 0.076), (0.75, 0.074, 0.078)]
    rings = [(z, rx, ry, 0.0, lcx(z)) for z, rx, ry in rings]
    leg = loft('leg_' + side, rings, SUIT, segs=20, region='leg_' + side, zr=Z_L)
    add_part(subsurf(leg), w_leg(side))

# collar + neck
add_part(subsurf(loft('collar', [(1.105, 0.062, 0.052, 0.004), (1.125, 0.062, 0.052, 0.004), (1.158, 0.056, 0.048, 0.006)], SUITD, segs=20, cap=False)), W(torso=1.0))
add_part(cyl('neck', 0.04, 0.042, 0.1, (0, 0.008, 1.16), SKIN, verts=14), w_neck)

# belt buckle + chest light
bk = loft('buckle', [(0.773, 0.026, 0.006, -0.088), (0.807, 0.026, 0.006, -0.088)], STRAP, segs=8, expo=6)
add_part(bk, w_torso)
hexl = cyl('chestlight', 0.022, 0.022, 0.012, (0, -0.091, 1.03), GLOW, verts=6, rot=(PI / 2, 0, 0), smooth=False)
add_part(hexl, W(torso=1.0))
add_part(cyl('chestframe', 0.029, 0.029, 0.008, (0, -0.087, 1.03), SET, verts=6, rot=(PI / 2, 0, 0), smooth=False), W(torso=1.0))

# shoulder pads (white with orange rims)
for side, s in (('L', 1), ('R', -1)):
    pad = ell('pad_' + side, (0.058, 0.066, 0.042), (s * 0.155, 0, 1.088), WHITE, segs=16, rings=10, cut_below=-0.35)
    pad.rotation_euler = (0, s * 0.35, 0)
    add_part(pad, W(**{'upperarm_' + side: 0.75, 'torso': 0.25}))

# knee pads
for side, s in (('L', 1), ('R', -1)):
    kp = ell('knee_' + side, (0.043, 0.022, 0.05), (s * 0.078, -0.052, 0.415), SUITD, segs=14, rings=10)
    add_part(subsurf(kp), W(**{'shin_' + side: 0.6, 'thigh_' + side: 0.4}))


# gloves
def glove(side):
    s = 1 if side == 'L' else -1
    x = s * 0.19
    f = 'forearm_' + side
    parts = [
        cyl('gcuff', 0.039, 0.041, 0.04, (x, 0, 0.655), GLOVE, verts=16),
        subsurf(ell('palm', (0.024, 0.042, 0.046), (x + s * 0.002, -0.004, 0.6), GLOVE, segs=14, rings=10)),
        ell('kpad', (0.008, 0.032, 0.022), (x + s * 0.024, -0.006, 0.6), GLOVEP, segs=10, rings=6),
    ]
    for k in range(4):
        fy = -0.03 + k * 0.02
        ln = 0.05 if k in (1, 2) else 0.044
        parts.append(tube('fing%d' % k, [(x + s * 0.004, fy, 0.565), (x + s * 0.0, fy - 0.002, 0.565 - ln * 0.6), (x - s * 0.008, fy - 0.006, 0.565 - ln)], 0.0105, GLOVE, segs=7))
    parts.append(tube('thumb', [(x - s * 0.012, -0.03, 0.605), (x - s * 0.018, -0.05, 0.585), (x - s * 0.02, -0.058, 0.565)], 0.011, GLOVE, segs=7))
    for p in parts:
        add_part(p, W(**{f: 1.0}))


glove('L')
glove('R')


# boots
def boot(side):
    s = 1 if side == 'L' else -1
    x = s * 0.082
    f = 'foot_' + side
    sh = loft('bshaft', [(0.06, 0.056, 0.07, 0.0), (0.12, 0.058, 0.066), (0.2, 0.058, 0.064), (0.27, 0.06, 0.064), (0.285, 0.056, 0.06)], BOOT, segs=18, cx=x)
    parts = [subsurf(sh)]
    # foot: toe box forward (-Y)
    toe = loft('btoe', [(0.025, 0.056, 0.105, -0.04), (0.06, 0.056, 0.105, -0.04), (0.095, 0.05, 0.085, -0.03), (0.11, 0.03, 0.05, -0.02)], BOOT, segs=18, cx=x, expo=2.6)
    parts.append(subsurf(toe))
    parts.append(loft('bsole', [(0.0, 0.062, 0.118, -0.042), (0.03, 0.062, 0.118, -0.042)], BOOTD, segs=20, cx=x, expo=3.0))
    for k in range(5):
        parts.append(loft('btread%d' % k, [(-0.004, 0.058, 0.007, -0.13 + k * 0.045), (0.002, 0.058, 0.007, -0.13 + k * 0.045)], BOOTD, segs=8, cx=x, expo=6))
    for z in (0.135, 0.215):
        parts.append(loft('bstrap', [(z - 0.014, 0.062, 0.068), (z + 0.014, 0.062, 0.068)], STRAP, segs=18, cx=x, cap=False))
        parts.append(loft('bbuckle', [(z - 0.012, 0.012, 0.006, -0.068, x + s * 0.03), (z + 0.012, 0.012, 0.006, -0.068, x + s * 0.03)], BOOTD, segs=8, expo=6))
    # orange chevron on the outer side
    for k, dz in enumerate((0.0, 0.02)):
        for a in (1, -1):
            parts.append(cyl('bchev', 0.004, 0.004, 0.034, (x + s * 0.062, a * 0.012, 0.17 + dz), ORANGE, verts=6, rot=(a * 0.9, 0, 0)))
    for p in parts:
        add_part(p, W(**{f: 1.0}))


boot('L')
boot('R')


# ================================================================ HEAD
def face_uv(x, y, z):
    sx = FCX + x * FS
    sy = FEY + (FEZ - z) * FS
    return reg_uv('face', min(1, max(0, sx / FW)), min(1, max(0, 1 - sy / FH)))


HEAD_RINGS = [
    (1.155, 0.015, 0.02, -0.062), (1.163, 0.042, 0.048, -0.048), (1.183, 0.07, 0.074, -0.028), (1.208, 0.086, 0.092, -0.014),
    (1.235, 0.095, 0.101, -0.006), (1.265, 0.101, 0.108, 0.0), (1.30, 0.103, 0.112, 0.003), (1.34, 0.101, 0.113, 0.005),
    (1.38, 0.094, 0.108, 0.007), (1.41, 0.08, 0.095, 0.009), (1.435, 0.055, 0.068, 0.01), (1.447, 0.02, 0.025, 0.01),
]
head = loft('head', HEAD_RINGS, SUIT, segs=32, uvfun=face_uv)
# nose, cheeks and brow: nudge the front forward
for v in head.data.vertices:
    c = v.co
    if c.y < 0:
        dn = math.exp(-((c.x / 0.016) ** 2 + ((c.z - 1.262) / 0.02) ** 2))
        dc = sum(math.exp(-(((c.x - sx) / 0.03) ** 2 + ((c.z - 1.24) / 0.025) ** 2)) for sx in (-0.05, 0.05))
        db = math.exp(-((c.x / 0.07) ** 2 + ((c.z - 1.345) / 0.012) ** 2))
        c.y -= 0.014 * dn + 0.004 * dc + 0.003 * db
# back half of the head uses the plain skin material (it sits under the hair)
head.data.materials.append(SKIN)
for p in head.data.polygons:
    if p.center.y > 0.035:
        p.material_index = 1
add_part(subsurf(head), W(head=1.0))

for s in (1, -1):
    ear = ell('ear', (0.016, 0.026, 0.036), (s * 0.104, 0.012, 1.262), SKIN, segs=12, rings=8)
    ear.rotation_euler = (0, 0, -s * 0.25)
    add_part(ear, W(head=1.0))


# ---- hair: a shell over the skull plus messy clumps (lighter tips on top)
def hair_bound(th):
    a = abs(th)
    return float(np.interp(a, [0, 0.5, 1.0, 1.35, 1.9, PI], [1.372, 1.37, 1.33, 1.255, 1.205, 1.19]))


shell = loft('hairshell', [(z, rx * 1.06 + 0.004, ry * 1.06 + 0.004, cy + 0.004) for z, rx, ry, cy in HEAD_RINGS[3:]], HAIR, segs=32)
bm = bmesh.new()
bm.from_mesh(shell.data)
kill = []
for v in bm.verts:
    th = math.atan2(v.co.x, -(v.co.y - 0.004))
    if v.co.z < hair_bound(th) - 0.004:
        kill.append(v)
bmesh.ops.delete(bm, geom=kill, context='VERTS')
bm.to_mesh(shell.data)
bm.free()
add_part(subsurf(shell), W(head=1.0))


def head_surface(th, z):
    """Point on the hair shell at angle th, height z (interpolating HEAD_RINGS)."""
    zs = [r[0] for r in HEAD_RINGS]
    rx = float(np.interp(z, zs, [r[1] for r in HEAD_RINGS])) * 1.08 + 0.004
    ry = float(np.interp(z, zs, [r[2] for r in HEAD_RINGS])) * 1.08 + 0.004
    cy = float(np.interp(z, zs, [r[3] for r in HEAD_RINGS]))
    return Vector((rx * math.sin(th), cy - ry * math.cos(th), z))


clumps = []
centre = Vector((0, 0.005, 1.29))
for i in range(58):
    th = random.uniform(-PI, PI)
    zmin = hair_bound(th) + 0.006
    z = zmin + (1.448 - zmin) * random.random() ** 0.8
    base = head_surface(th, z)
    out = (base - centre).normalized()
    front = abs(th) < 0.85
    if front and z < 1.415:
        # fringe: soft clumps sweeping forward, down and to his right over the forehead
        sweep = Vector((-0.45, -0.55, -0.6))
        ln = random.uniform(0.05, 0.08)
        lift = 0.35
    elif z > 1.41:
        # crown: tufts flicking up and back
        sweep = Vector((random.uniform(-0.4, 0.4), 0.45, 0.75))
        ln = random.uniform(0.05, 0.085)
        lift = 0.6
    else:
        # sides and back: lie down and back, tips flicking out
        sweep = Vector((0.0, 0.5, -0.7)) + Vector((base.x, 0, 0)).normalized() * 0.2
        ln = random.uniform(0.045, 0.075)
        lift = 0.3
    t = (sweep - out * sweep.dot(out)).normalized()          # along the scalp
    p0 = base - out * 0.01
    p1 = base + t * ln * 0.4 + out * 0.008
    p2 = base + t * ln * 0.8 + out * (0.012 + 0.02 * lift)
    p3 = base + t * ln + out * (0.02 + 0.045 * lift)
    r0 = random.uniform(0.026, 0.04)
    mat = HAIR2 if (z > 1.42 or random.random() < 0.25) else HAIR
    clumps.append(tube('clump%d' % i, [tuple(p) for p in (p0, p1, p2, p3)], lambda q, r0=r0: r0 * (1 - 0.8 * q ** 1.3), mat, segs=6, flat=tuple(out)))
for c in clumps:
    add_part(c, W(head=1.0))

# ---- headset: band, two ear cups with cyan rings, mic boom on his left
band_pts = []
for k in range(17):
    a = PI * k / 16
    band_pts.append((0.122 * math.cos(a), 0.012, 1.27 + 0.19 * math.sin(a)))
add_part(tube('hsband', band_pts, 0.008, SET, segs=6), W(head=1.0))
for s in (1, -1):
    add_part(cyl('hscup', 0.04, 0.04, 0.034, (s * 0.12, 0.012, 1.262), SET, verts=18, rot=(0, PI / 2, 0)), W(head=1.0))
    add_part(torus('hsring', 0.026, 0.0045, (s * 0.1375, 0.012, 1.262), GLOW, rot=(0, PI / 2, 0), maj=20, mn=5), W(head=1.0))
add_part(tube('hsmic', [(0.13, -0.005, 1.245), (0.118, -0.06, 1.215), (0.08, -0.1, 1.2), (0.055, -0.112, 1.198)], 0.0045, SET, segs=6), W(head=1.0))
add_part(ell('hsmictip', (0.012, 0.012, 0.01), (0.05, -0.112, 1.198), SET, segs=10, rings=6), W(head=1.0))


# ================================================================ apply, join, weight, rig
for i, (ob, wf) in enumerate(PARTS):
    ob['wid'] = i
    a = ob.data.attributes.new('wid', 'FLOAT', 'POINT')
    for k in range(len(ob.data.vertices)):
        a.data[k].value = float(i)
    if not ob.data.uv_layers:
        ob.data.uv_layers.new(name='UVMap')

bpy.ops.object.select_all(action='DESELECT')
objs = [p[0] for p in PARTS]
for o in objs:
    bpy.context.view_layer.objects.active = o
    o.select_set(True)
    for md in list(o.modifiers):
        bpy.ops.object.modifier_apply(modifier=md.name)
bpy.context.view_layer.objects.active = objs[0]
bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
bpy.ops.object.join()
body = bpy.context.active_object
body.name = 'ronnie'
body.data.name = 'ronnie'
dm = body.modifiers.new('Dec', 'DECIMATE')
dm.ratio = 0.55
bpy.ops.object.modifier_apply(modifier='Dec')

groups = {b: body.vertex_groups.new(name=b) for b in BONES}
wid = body.data.attributes['wid']
for v in body.data.vertices:
    i = int(round(wid.data[v.index].value))
    ws = PARTS[i][1](v.co)
    tot = sum(ws.values()) or 1.0
    for b, w in ws.items():
        if w > 1e-3:
            groups[b].add([v.index], w / tot, 'REPLACE')
body.data.attributes.remove(body.data.attributes['wid'])

arm_data = bpy.data.armatures.new('ronnie_rig')
rig = bpy.data.objects.new('ronnie_rig', arm_data)
bpy.context.collection.objects.link(rig)
bpy.context.view_layer.objects.active = rig
bpy.ops.object.mode_set(mode='EDIT')
eb = {}
CHILD = {'pelvis': 'torso', 'torso': 'head', 'upperarm_L': 'forearm_L', 'upperarm_R': 'forearm_R',
         'thigh_L': 'shin_L', 'shin_L': 'foot_L', 'thigh_R': 'shin_R', 'shin_R': 'foot_R'}
for b in BONES:
    e = arm_data.edit_bones.new(b)
    e.head = J[b]
    if b in CHILD:
        e.tail = J[CHILD[b]]
    elif b.startswith('forearm'):
        e.tail = J[b] + Vector((0.01 * (1 if b.endswith('L') else -1), 0, -0.2))
    elif b.startswith('foot'):
        e.tail = J[b] + Vector((0, -0.12, -0.05))
    else:
        e.tail = J[b] + Vector((0, 0, 0.2))
    eb[b] = e
for b in BONES:
    if PARENT[b]:
        eb[b].parent = eb[PARENT[b]]
bpy.ops.object.mode_set(mode='OBJECT')
body.parent = rig
md = body.modifiers.new('Armature', 'ARMATURE')
md.object = rig

tris = sum(len(p.vertices) - 2 for p in body.data.polygons)
print('ronnie verts', len(body.data.vertices), 'tris', tris)

path = os.path.join(MODEL_DIR, 'ronnie.glb')
bpy.ops.object.select_all(action='DESELECT')
body.select_set(True)
rig.select_set(True)
bpy.ops.export_scene.gltf(
    filepath=path, export_format='GLB', use_selection=True, export_apply=False, export_yup=True,
    export_texcoords=True, export_normals=True, export_skins=True, export_materials='EXPORT',
    export_animations=False, export_cameras=False, export_lights=False, export_image_format='AUTO',
)
print('exported', path, os.path.getsize(path) // 1024, 'KB')
with open(os.path.join(MODEL_DIR, 'pilot_joints.json'), 'w') as f:
    json.dump({k: {'pos': [round(v.x, 4), round(v.z, 4), round(-v.y, 4)], 'parent': PARENT[k]} for k, v in J.items()}, f, indent=1)
save_blend(os.path.join(BLEND_DIR, 'ronnie.blend'))

if '--render' in sys.argv:
    s = bpy.context.scene
    s.render.engine = 'BLENDER_EEVEE_NEXT' if 'BLENDER_EEVEE_NEXT' in [e.identifier for e in bpy.types.RenderSettings.bl_rna.properties['engine'].enum_items] else 'CYCLES'
    if s.render.engine == 'CYCLES':
        s.cycles.samples = 16
        s.cycles.device = 'CPU'
    w = bpy.data.worlds.new('w')
    s.world = w
    w.use_nodes = True
    w.node_tree.nodes['Background'].inputs['Color'].default_value = (0.6, 0.62, 0.66, 1)
    w.node_tree.nodes['Background'].inputs['Strength'].default_value = 1.0
    sun = bpy.data.objects.new('sun', bpy.data.lights.new('sun', 'SUN'))
    sun.data.energy = 3.0
    sun.rotation_euler = (0.8, 0.2, -0.5)
    s.collection.objects.link(sun)
    s.render.resolution_x, s.render.resolution_y = 600, 800
    cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam'))
    cam.data.lens = 70
    s.collection.objects.link(cam)
    s.camera = cam
    os.makedirs(RENDER_DIR, exist_ok=True)
    views = [(0.0, 'front', 0.78, 4.4), (PI / 2, 'side', 0.78, 4.4), (PI, 'back', 0.78, 4.4), (-0.4, 'face', 1.3, 1.6)]
    for az, nm, tz, r in views:
        cam.location = (math.sin(az) * r, -math.cos(az) * r, tz + 0.05)
        d = Vector((0, 0, tz)) - cam.location
        cam.rotation_euler = d.to_track_quat('-Z', 'Y').to_euler()
        s.render.filepath = os.path.join(RENDER_DIR, f'ronnie_{nm}.png')
        bpy.ops.render.render(write_still=True)

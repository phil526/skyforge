"""Rocket Ronnie's Adventures, Version 23: street detail and people extras for Harbour City, modelled in Blender.

Small props the game instances by the hundred, so every one is kept to a few dozen triangles:
  street:   hydrant, phone box, cafe set (table, two chairs, parasol), bike rack, tree grate, planter,
            manhole, kerb drain, wall air-con unit
  facades:  fire escape (one 3.5 m storey, stacked by the game), balcony, window-cleaner cradle
  people:   hair and hats (cap, beanie, ponytail, long hair, bun), backpack, handbag, glasses, phone
  dogs:     dog body (head, ears, tail) + one leg the game swings four times

Same conventions as world_props.py: one joined object per prop at the origin, facing -Y (game +Z),
SF_W_<name> materials the game turns into toon materials. "ped_*" and "tint" materials are white:
the game colours each copy. Normals are left out to save space (the game rebuilds them).

    /home/user/bvenv/bin/python tools/blender/city_detail.py
    node tools/quantize.mjs assets/models assets/models/q
"""
import math
import os
import sys

import bpy

sys.path.insert(0, os.path.dirname(__file__))
from sf_common import MODEL_DIR, cyl, ell, join, reset_scene, tbox, torus  # noqa: E402

PI = math.pi
reset_scene()

COL = {
    'hydrant': '#e0302c', 'hydrant_cap': '#f2c230', 'phone_red': '#d01f26', 'win_sky': '#9fc8ec', 'white': '#ffffff',
    'iron': '#3a3d44', 'iron_hi': '#5a5e68', 'dark': '#2b2f3a', 'wood': '#a8743f', 'tint': '#ffffff',
    'leaf': '#2f9e4a', 'flower_r': '#ff4f6a', 'flower_y': '#ffd23a', 'planter': '#c9b48e', 'grey': '#7b8292',
    'ped_hair': '#ffffff', 'ped_cloth': '#ffffff', 'ped_skin': '#ffffff', 'black': '#1a1c22', 'glass_g': '#b8e0ff',
    'dog_fur': '#ffffff', 'dog_nose': '#1a1c22', 'metal': '#c8ccd4', 'bike_blue': '#2f7fe0', 'tyre': '#22242a',
    'screen': '#9fe0ff',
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
    b.inputs['Roughness'].default_value = 0.6
    m.diffuse_color = (*lin, 1.0)
    return m


def box(name, size, loc, m, **kw):
    kw.setdefault('bevel', 0.0)
    return tbox(name, size, loc, M(m), **kw)


def C(name, r1, r2, depth, z, m, verts=10, x=0.0, y=0.0, rot=(0, 0, 0)):
    """cylinder/cone standing on z (bottom at z)"""
    return cyl(name, r1, r2, depth, (x, y, z + depth / 2), M(m), verts=verts, rot=rot, smooth=False)


def beam(name, a, b, r, m, verts=4):
    ax, ay, az = a
    bx, by, bz = b
    dx, dy, dz = bx - ax, by - ay, bz - az
    L = math.sqrt(dx * dx + dy * dy + dz * dz)
    ob = cyl(name, r, r, L, ((ax + bx) / 2, (ay + by) / 2, (az + bz) / 2), M(m), verts=verts, smooth=False)
    ob.rotation_mode = 'QUATERNION'
    from mathutils import Vector
    ob.rotation_quaternion = Vector((0, 0, 1)).rotation_difference(Vector((dx, dy, dz)).normalized())
    return ob


OUT = []


def finish(name, parts, **props):
    for o in parts:
        if o.type == 'MESH':
            for p in o.data.polygons:
                p.use_smooth = False
    ob = join(name, parts)
    for k, v in props.items():
        ob[k] = v
    OUT.append(ob)
    return ob


# ======================================================================= street
def hydrant():
    p = [C('hy_base', 0.17, 0.17, 0.08, 0, 'hydrant', 8), C('hy_body', 0.12, 0.12, 0.52, 0.08, 'hydrant', 8),
         C('hy_ring', 0.15, 0.15, 0.06, 0.5, 'hydrant_cap', 8), C('hy_cap', 0.12, 0.04, 0.14, 0.56, 'hydrant_cap', 8)]
    for s in (-1, 1):
        p.append(C(f'hy_nz{s}', 0.05, 0.05, 0.12, 0, 'hydrant_cap', 6, rot=(0, PI / 2, 0)))
        p[-1].location = (s * 0.16, 0, 0.36)
    p.append(C('hy_front', 0.06, 0.06, 0.1, 0, 'hydrant_cap', 6, rot=(PI / 2, 0, 0)))
    p[-1].location = (0, -0.15, 0.3)
    return finish('hydrant', p)


def phone_box():
    w, H = 1.0, 2.5
    p = [box('pbx_base', (w + 0.1, w + 0.1, 0.12), (0, 0, 0.06), 'phone_red'),
         box('pbx_body', (w, w, H - 0.3), (0, 0, 0.12 + (H - 0.3) / 2), 'phone_red'),
         box('pbx_glass_f', (w - 0.3, w + 0.02, 1.4), (0, 0, 1.15), 'win_sky'),
         box('pbx_glass_s', (w + 0.02, w - 0.3, 1.4), (0, 0, 1.15), 'win_sky'),
         box('pbx_sign', (w + 0.04, w + 0.04, 0.18), (0, 0, H - 0.32), 'white'),
         box('pbx_roof', (w + 0.08, w + 0.08, 0.16), (0, 0, H - 0.12), 'phone_red', top=(0.6, 0.6)),
         box('pbx_crown', (0.3, 0.3, 0.1), (0, 0, H + 0.0), 'phone_red')]
    return finish('phone_box', p)


def cafe_set():
    p = [C('cf_tbase', 0.22, 0.22, 0.03, 0, 'dark', 8), C('cf_tleg', 0.03, 0.03, 0.7, 0.03, 'dark', 6),
         C('cf_top', 0.38, 0.38, 0.04, 0.72, 'white', 10),
         C('cf_pole', 0.025, 0.025, 2.2, 0.76, 'white', 6),
         C('cf_shade', 1.25, 0.05, 0.45, 2.3, 'tint', 8)]
    for s in (-1, 1):
        x = s * 0.62
        p += [box(f'cf_seat{s}', (0.38, 0.38, 0.05), (x, 0, 0.45), 'wood'),
              box(f'cf_back{s}', (0.05, 0.38, 0.4), (x + s * 0.17, 0, 0.68), 'wood')]
        for lx in (-1, 1):
            for ly in (-1, 1):
                p.append(box(f'cf_l{s}{lx}{ly}', (0.03, 0.03, 0.44), (x + lx * 0.16, ly * 0.16, 0.22), 'dark'))
    return finish('cafe_set', p)


def bike_rack():
    p = []
    for k, x in enumerate((-0.6, 0.6)):
        p.append(beam(f'br_hoop{k}a', (x, -0.35, 0), (x, -0.35, 0.75), 0.03, 'metal'))
        p.append(beam(f'br_hoop{k}b', (x, 0.35, 0), (x, 0.35, 0.75), 0.03, 'metal'))
        p.append(beam(f'br_hoop{k}c', (x, -0.35, 0.75), (x, 0.35, 0.75), 0.03, 'metal'))
    # two bikes leaning in the rack
    for k, x in enumerate((-0.3, 0.9)):
        for y in (-0.55, 0.55):
            p.append(torus(f'bk_w{k}{y}', 0.32, 0.03, (x, y, 0.34), M('tyre'), rot=(0, PI / 2, 0), maj=10, mn=3))
        p += [beam(f'bk_f1{k}', (x, -0.55, 0.34), (x, 0, 0.62), 0.025, 'bike_blue'), beam(f'bk_f2{k}', (x, 0, 0.62), (x, 0.55, 0.34), 0.025, 'bike_blue'),
              beam(f'bk_f3{k}', (x, -0.05, 0.34), (x, 0, 0.62), 0.025, 'bike_blue'), beam(f'bk_f4{k}', (x, -0.05, 0.34), (x, 0.55, 0.34), 0.025, 'bike_blue'),
              box(f'bk_seat{k}', (0.08, 0.2, 0.05), (x, 0.05, 0.72), 'black'), beam(f'bk_bar{k}', (x - 0.22, -0.48, 0.8), (x + 0.22, -0.48, 0.8), 0.02, 'black'),
              beam(f'bk_stem{k}', (x, -0.55, 0.34), (x, -0.48, 0.8), 0.02, 'bike_blue')]
    return finish('bike_rack', p)


def tree_grate():
    p = [box('tg_frame', (1.6, 1.6, 0.05), (0, 0, 0.025), 'iron'), box('tg_soil', (1.1, 1.1, 0.06), (0, 0, 0.03), 'dark')]
    for k in range(-3, 4):
        p.append(box(f'tg_bar{k}', (1.5, 0.05, 0.06), (0, k * 0.2, 0.04), 'iron_hi'))
    return finish('tree_grate', p)


def planter():
    p = [box('pl_box', (1.6, 0.8, 0.55), (0, 0, 0.275), 'planter', top=(1.06, 1.1)),
         box('pl_rim', (1.7, 0.9, 0.06), (0, 0, 0.58), 'white')]
    for k, (x, y, s) in enumerate([(-0.5, 0, 0.32), (0.05, 0.05, 0.36), (0.55, -0.05, 0.3)]):
        p.append(ell(f'pl_bush{k}', (s, s * 0.9, s * 0.8), (x, y, 0.62 + s * 0.4), M('leaf'), segs=7, rings=5))
    for k, (x, y) in enumerate([(-0.35, -0.3), (0.25, -0.32), (0.6, 0.25), (-0.65, 0.22)]):
        p.append(ell(f'pl_fl{k}', (0.08, 0.08, 0.06), (x, y, 0.95), M('flower_r' if k % 2 else 'flower_y'), segs=5, rings=3))
    return finish('planter', p)


def manhole():
    p = [C('mh_lid', 0.42, 0.42, 0.035, 0, 'iron', 12), torus('mh_ring', 0.3, 0.02, (0, 0, 0.035), M('iron_hi'), maj=12, mn=3)]
    for k in range(-1, 2):
        p.append(box(f'mh_bar{k}', (0.5, 0.04, 0.02), (0, k * 0.13, 0.04), 'iron_hi'))
    return finish('manhole', p)


def drain():
    p = [box('dr_frame', (0.9, 0.42, 0.03), (0, 0, 0.015), 'iron')]
    for k in range(-3, 4):
        p.append(box(f'dr_slot{k}', (0.06, 0.34, 0.035), (k * 0.11, 0, 0.02), 'black'))
    return finish('drain', p)


def wall_ac():
    p = [box('ac_body', (0.9, 0.5, 0.6), (0, -0.25, 0), 'white', bevel=0.03), C('ac_fan', 0.22, 0.22, 0.04, 0, 'grey', 10, rot=(PI / 2, 0, 0))]
    p[-1].location = (0.12, -0.51, 0)
    p.append(box('ac_brk', (0.8, 0.5, 0.05), (0, -0.25, -0.33), 'dark'))
    return finish('wall_ac', p)


# ======================================================================= facades
def fire_escape():
    """One storey (3.5 m) of a fire escape: a landing, rails and a stair down to the next landing. The game
    stacks them up a wall. Origin at the wall face at the bottom of the storey; it sticks out towards -Y."""
    W, D, Hs = 5.0, 1.2, 3.5
    p = [box('fe_deck', (W, D, 0.06), (0, -D / 2, Hs - 0.05), 'iron'),
         box('fe_rail', (W, 0.04, 0.05), (0, -D, Hs + 0.95), 'iron'),
         box('fe_rail_l', (0.04, D, 0.05), (-W / 2, -D / 2, Hs + 0.95), 'iron'),
         box('fe_rail_r', (0.04, D, 0.05), (W / 2, -D / 2, Hs + 0.95), 'iron')]
    for k in range(6):
        x = -W / 2 + k * W / 5
        p.append(box(f'fe_post{k}', (0.04, 0.04, 1.0), (x, -D + 0.02, Hs + 0.45), 'iron'))
    # the stair runs from the right end of this landing down to the left end of the one below
    p.append(beam('fe_str1', (W / 2 - 0.4, -D + 0.15, Hs), (-W / 2 + 1.2, -D + 0.15, 0.05), 0.05, 'iron'))
    p.append(beam('fe_str2', (W / 2 - 0.4, -0.25, Hs), (-W / 2 + 1.2, -0.25, 0.05), 0.05, 'iron'))
    for k in range(8):
        u = (k + 0.5) / 8
        x = (W / 2 - 0.4) + ((-W / 2 + 1.2) - (W / 2 - 0.4)) * u
        p.append(box(f'fe_step{k}', (0.28, 0.75, 0.03), (x, -D / 2 - 0.05, Hs - (Hs - 0.05) * u), 'iron_hi'))
    p.append(beam('fe_hand', (W / 2 - 0.4, -D + 0.1, Hs + 0.9), (-W / 2 + 1.2, -D + 0.1, 0.95), 0.025, 'iron'))
    for x in (-W / 2 + 0.2, W / 2 - 0.2):
        p.append(box(f'fe_brk{x}', (0.06, D, 0.06), (x, -D / 2, Hs - 0.3), 'iron'))
    return finish('fire_escape', p)


def balcony():
    """A small balcony: slab, glass front and two side rails. Origin at the wall face, floor level."""
    W, D = 3.2, 1.1
    p = [box('bc_slab', (W, D, 0.14), (0, -D / 2, 0.07), 'white'),
         box('bc_glass', (W - 0.1, 0.04, 0.95), (0, -D + 0.03, 0.62), 'glass_g'),
         box('bc_rail', (W, 0.07, 0.05), (0, -D + 0.03, 1.1), 'metal')]
    for s in (-1, 1):
        p.append(box(f'bc_side{s}', (0.04, D, 0.95), (s * (W / 2 - 0.02), -D / 2, 0.62), 'glass_g'))
    p.append(ell('bc_plant', (0.22, 0.22, 0.3), (W / 2 - 0.4, -D / 2, 0.42), M('leaf'), segs=6, rings=4))
    return finish('balcony', p)


def cradle():
    """A window cleaners' cradle: platform, rails, a bucket and two cleaners (tinted overalls)."""
    W = 4.0
    p = [box('cr_floor', (W, 0.8, 0.08), (0, -0.4, 0), 'grey'),
         box('cr_rail_f', (W, 0.05, 0.05), (0, -0.8, 1.0), 'metal'),
         box('cr_rail_b', (W, 0.05, 0.05), (0, 0, 1.0), 'metal'),
         box('cr_kick', (W, 0.03, 0.25), (0, -0.8, 0.14), 'hydrant_cap')]
    for x in (-W / 2, 0, W / 2):
        p.append(box(f'cr_post{x}', (0.05, 0.05, 1.0), (x, -0.8, 0.5), 'metal'))
        p.append(box(f'cr_postb{x}', (0.05, 0.05, 1.0), (x, 0, 0.5), 'metal'))
    for s in (-1, 1):
        x = s * 1.0
        # cleaner: overalls (tint), head, helmet, an arm up with a squeegee towards the glass
        p += [box(f'cl_legs{s}', (0.3, 0.2, 0.8), (x, -0.4, 0.45), 'tint', bevel=0.04),
              box(f'cl_body{s}', (0.4, 0.24, 0.55), (x, -0.4, 1.12), 'tint', bevel=0.05),
              ell(f'cl_head{s}', (0.12, 0.13, 0.15), (x, -0.42, 1.55), M('ped_skin'), segs=8, rings=6),
              ell(f'cl_hat{s}', (0.14, 0.15, 0.08), (x, -0.42, 1.65), M('hydrant_cap'), segs=8, rings=4, cut_below=0.0),
              box(f'cl_arm{s}', (0.1, 0.1, 0.55), (x + s * 0.25, -0.2, 1.5), 'tint', rot=(0.6, 0, 0)),
              box(f'cl_sq{s}', (0.4, 0.04, 0.06), (x + s * 0.25, -0.02, 1.78), 'black')]
    p.append(C('cr_bucket', 0.14, 0.17, 0.25, 0.04, 'bike_blue', 8, x=0.0, y=-0.4))
    return finish('cradle', p)


# ======================================================================= people extras (body origin = feet, head ~1.6 m)
def accessories():
    finish('acc_cap', [ell('ac_cap', (0.135, 0.145, 0.085), (0, 0.0, 1.68), M('ped_cloth'), segs=10, rings=5, cut_below=0.0),
                       box('ac_brim', (0.2, 0.14, 0.02), (0, -0.16, 1.69), 'ped_cloth')])
    finish('acc_beanie', [ell('ab_hat', (0.14, 0.15, 0.12), (0, 0.01, 1.66), M('ped_cloth'), segs=10, rings=6, cut_below=-0.1),
                          ell('ab_bob', (0.04, 0.04, 0.04), (0, 0.01, 1.79), M('white'), segs=6, rings=4)])
    finish('acc_ponytail', [ell('ap_tie', (0.05, 0.05, 0.05), (0, 0.14, 1.66), M('ped_hair'), segs=6, rings=4),
                            ell('ap_tail', (0.06, 0.05, 0.16), (0, 0.18, 1.52), M('ped_hair'), segs=6, rings=5, rot=(-0.3, 0, 0))])
    finish('acc_longhair', [box('al_back', (0.27, 0.08, 0.34), (0, 0.11, 1.48), 'ped_hair', bevel=0.03, bot=(0.85, 1.0)),
                            ell('al_top', (0.14, 0.15, 0.11), (0, 0.02, 1.67), M('ped_hair'), segs=10, rings=6, cut_below=-0.3)])
    finish('acc_bun', [ell('au_bun', (0.08, 0.08, 0.07), (0, 0.06, 1.8), M('ped_hair'), segs=8, rings=5)])
    finish('acc_backpack', [box('bp_bag', (0.32, 0.16, 0.42), (0, 0.2, 1.12), 'ped_cloth', bevel=0.05),
                            box('bp_pocket', (0.24, 0.05, 0.16), (0, 0.29, 1.02), 'ped_cloth', bevel=0.02),
                            box('bp_strap_l', (0.04, 0.3, 0.04), (-0.12, 0.05, 1.36), 'dark'), box('bp_strap_r', (0.04, 0.3, 0.04), (0.12, 0.05, 1.36), 'dark')])
    finish('acc_bag', [box('hb_bag', (0.08, 0.28, 0.22), (-0.33, 0, 0.88), 'ped_cloth', bevel=0.03),
                       beam('hb_strap', (-0.32, 0, 1.0), (-0.24, 0, 1.4), 0.012, 'dark')])
    finish('acc_glasses', [box('gl_bar', (0.2, 0.02, 0.02), (0, -0.135, 1.63), 'black'),
                           box('gl_l', (0.07, 0.015, 0.05), (-0.05, -0.14, 1.615), 'black'), box('gl_r', (0.07, 0.015, 0.05), (0.05, -0.14, 1.615), 'black')])
    # a phone held in the right hand (attached to the arm, origin at the shoulder like ped_arm)
    finish('acc_phone', [box('ph_body', (0.08, 0.02, 0.15), (0, -0.07, -0.6), 'black'), box('ph_scr', (0.065, 0.005, 0.12), (0, -0.081, -0.6), 'screen')])


def dog():
    """A friendly dog, 0.55 m at the back, facing -Y. Legs are a separate prop (dog_leg) swung by the game."""
    p = [box('dg_body', (0.26, 0.62, 0.26), (0, 0, 0.42), 'dog_fur', bevel=0.07),
         box('dg_neck', (0.16, 0.16, 0.2), (0, -0.3, 0.55), 'dog_fur', bevel=0.04, rot=(0.5, 0, 0)),
         box('dg_head', (0.22, 0.24, 0.2), (0, -0.4, 0.66), 'dog_fur', bevel=0.06),
         box('dg_snout', (0.12, 0.14, 0.1), (0, -0.55, 0.62), 'dog_fur', bevel=0.03),
         ell('dg_nose', (0.035, 0.03, 0.03), (0, -0.62, 0.65), M('dog_nose'), segs=6, rings=4),
         box('dg_collar', (0.18, 0.04, 0.17), (0, -0.28, 0.56), 'hydrant', rot=(0.5, 0, 0))]
    for s in (-1, 1):
        p += [box(f'dg_ear{s}', (0.05, 0.08, 0.14), (s * 0.11, -0.36, 0.68), 'dog_fur', rot=(0, s * 0.3, 0)),
              ell(f'dg_eye{s}', (0.02, 0.015, 0.022), (s * 0.06, -0.52, 0.71), M('black'), segs=5, rings=3)]
    p.append(box('dg_tail', (0.05, 0.05, 0.26), (0, 0.36, 0.56), 'dog_fur', bevel=0.02, rot=(-0.6, 0, 0)))
    finish('dog_body', p)
    finish('dog_leg', [box('dl_leg', (0.07, 0.08, 0.3), (0, 0, -0.15), 'dog_fur', bevel=0.02)])


for fn in (hydrant, phone_box, cafe_set, bike_rack, tree_grate, planter, manhole, drain, wall_ac, fire_escape, balcony, cradle, accessories, dog):
    fn()
    print('built', fn.__name__)

path = os.path.join(MODEL_DIR, 'city_detail.glb')
os.makedirs(MODEL_DIR, exist_ok=True)
bpy.ops.object.select_all(action='DESELECT')
for o in OUT:
    o.select_set(True)
bpy.ops.export_scene.gltf(
    filepath=path, export_format='GLB', use_selection=True, export_extras=True,
    export_apply=True, export_yup=True, export_texcoords=False, export_normals=False,
    export_materials='EXPORT', export_animations=False, export_cameras=False, export_lights=False,
)
for o in OUT:
    print(o.name, sum(len(p.vertices) - 2 for p in o.data.polygons), 'tris')
print('exported', path, os.path.getsize(path) // 1024, 'KB')

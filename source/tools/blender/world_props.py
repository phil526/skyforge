"""SKYFORGE world props, modelled in Blender: the Skyforge hangar, eight Harbour City
towers, the suspension bridge, the lighthouse, four boats, cars, a seagull, trees,
rocks, wind turbines, harbour cranes and the target-range platform.

Every prop is one joined object at the origin (base centre on the ground) exported to
assets/models/world_props.glb. The game turns each SF_W_<name> material into a comic
toon material; names starting with "win_" get a window texture, "glow"/"lamp" glow.
Custom properties (exported as glTF extras, already in game axes x, y-up, z):
  roof = [x, y, z]   a flat rooftop spot people can stand on (city towers)

    /home/user/bvenv/bin/python tools/blender/world_props.py
"""
import math
import os
import random
import sys


import bpy

sys.path.insert(0, os.path.dirname(__file__))
from sf_common import MODEL_DIR, BLEND_DIR, cyl, ell, join, reset_scene, save_blend, tbox, torus  # noqa: E402

PI = math.pi
random.seed(11)
reset_scene()

COL = {
    'wall': '#eef1f5', 'red': '#d8282e', 'navy': '#1d2b6b', 'orange': '#ff8514', 'yellow': '#ffd23a',
    'dark': '#2b2f3a', 'grey': '#7b8292', 'concrete': '#b9bcc2', 'asphalt': '#4a5260', 'white': '#ffffff',
    'glow': '#40f2ff', 'lamp': '#fff3a0', 'redlight': '#ff3030', 'green': '#3fa34d', 'leaf': '#2f9e4a',
    'leaf2': '#5cc05a', 'trunk': '#8a5a33', 'rock': '#8d8680', 'sand': '#e9d9a6', 'black': '#1a1c22',
    'win_cream': '#f2e8d6', 'win_salmon': '#f2c4ac', 'win_teal': '#bfe3e6', 'win_white': '#f4f6fa',
    'win_sky': '#9fc8ec', 'win_glass': '#7fb3e6', 'win_lemon': '#fbe9b7', 'win_dark': '#3b4a66',
    'car_paint': '#e23a3a', 'tyre': '#22242a', 'sail': '#fbfbf7', 'hull_blue': '#2456c8', 'hull_yellow': '#ffd23f',
    'beak': '#ffa21f', 'gull': '#f6f7fa', 'gullwing': '#9aa4b4', 'deck_wood': '#b98a55', 'pine': '#2b7d46',
    'cont_red': '#c8463a', 'cont_blue': '#2f6fb8', 'cont_green': '#3f9a5a', 'cont_orange': '#e8832a', 'cont_teal': '#2aa6a0',
    'deck_grey': '#5d6470', 'grass': '#5cae4a', 'isle_rock': '#9a8a7c', 'isle_dark': '#6f645c', 'rope': '#c9a56a',
    'plank': '#9b6b3e', 'arch_rock': '#c98a5e', 'jet_white': '#f6f7fa', 'jet_tail': '#d8282e',
    'ped_cloth': '#ffffff', 'ped_skin': '#ffffff', 'ped_hair': '#ffffff', 'ped_pants': '#ffffff', 'ped_shoe': '#2a2a30',
    'streetlight': '#f3efdc', 'bus_red': '#d42a2a', 'water_f': '#8fd8ff', 'stone': '#d9cbb0',
    # Version 14 city life
    'shop_glass': '#9fd0e8', 'awning': '#ffffff', 'sign_board': '#1d2b6b', 'tl_red': '#ffffff', 'tl_amber': '#ffffff',
    'tl_green': '#ffffff', 'tail': '#ff2a2a', 'brick': '#a9553c', 'paint': '#ffffff', 'balloon': '#ffffff',
    'pigeon': '#8d93a3', 'pigeon_neck': '#5f7d88', 'fruit_o': '#ff9a2a', 'fruit_g': '#7cc24a', 'fruit_r': '#e23a3a',
    'mortar': '#e9dfcf', 'solar': '#23345e', 'soil': '#6b4a2e', 'screen_frame': '#22252e',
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
    rgb = hexrgb(COL[name])
    lin = [c ** 2.2 for c in rgb]
    b = m.node_tree.nodes.get('Principled BSDF')
    b.inputs['Base Color'].default_value = (*lin, 1.0)
    b.inputs['Roughness'].default_value = 0.6
    if name in ('glow', 'lamp', 'redlight'):
        b.inputs['Emission Color'].default_value = (*lin, 1.0)
        b.inputs['Emission Strength'].default_value = 3.0
    m.diffuse_color = (*lin, 1.0)
    return m


def box(name, size, loc, m, bevel=0.0, **kw):
    return tbox(name, size, loc, M(m), bevel=bevel, **kw)


def flat(objs):
    for o in objs:
        if o.type == 'MESH':
            for p in o.data.polygons:
                p.use_smooth = False
    return objs


def curve_tube(name, pts, r, m):
    cu = bpy.data.curves.new(name, 'CURVE')
    cu.dimensions = '3D'
    sp = cu.splines.new('POLY')
    sp.points.add(len(pts) - 1)
    for i, p in enumerate(pts):
        sp.points[i].co = (*p, 1)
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
    ob.data.materials.append(M(m))
    return ob


def poly_mesh(name, verts, faces, m, thick=0.0):
    me = bpy.data.meshes.new(name)
    me.from_pydata(verts, [], faces)
    me.update()
    ob = bpy.data.objects.new(name, me)
    bpy.context.collection.objects.link(ob)
    ob.data.materials.append(M(m))
    if thick:
        md = ob.modifiers.new('Solid', 'SOLIDIFY')
        md.thickness = thick
        md.offset = 0
    return ob


def hull(name, L, W, H, m, bow=0.4, stern=0.85):
    """Boat hull along Y with the bow at -Y (game forward +Z). Deck at z = H, keel at z = 0."""
    st = 14
    verts, faces = [], []
    for i in range(st + 1):
        s = i / st                      # 0 bow .. 1 stern
        y = -L / 2 + s * L
        if s < bow:
            k = s / bow
            w = W / 2 * math.sqrt(max(0.0, 1 - (1 - k) ** 2))
        else:
            w = W / 2 * (1 - max(0.0, s - stern) * 0.8)
        keel = H * 0.35 * (1 - s) ** 3   # bow rises
        verts += [(-w, y, H), (-w * 0.78, y, keel + H * 0.3), (0, y, keel), (w * 0.78, y, keel + H * 0.3), (w, y, H)]
    for i in range(st):
        a, b = i * 5, (i + 1) * 5
        for k in range(4):
            faces.append((a + k, a + k + 1, b + k + 1, b + k))
    # deck and transom
    faces.append(tuple(range(0, (st + 1) * 5, 5)) + tuple(range((st + 1) * 5 - 1, 0, -5)))
    faces.append(tuple(range(st * 5, st * 5 + 5)))
    ob = poly_mesh(name, verts, faces, m)
    return ob


def wedge_roof(name, w, d, h, loc, m):
    """Gable roof prism: ridge along Y."""
    x, y, z = loc
    v = [(-w / 2, -d / 2, 0), (w / 2, -d / 2, 0), (0, -d / 2, h), (-w / 2, d / 2, 0), (w / 2, d / 2, 0), (0, d / 2, h)]
    v = [(a + x, b + y, c + z) for a, b, c in v]
    f = [(0, 1, 2), (5, 4, 3), (0, 3, 4, 1), (1, 4, 5, 2), (0, 2, 5, 3)]
    return poly_mesh(name, v, f, m)


OUT = []


def finish(name, parts, **props):
    ob = join(name, flat(parts))
    for k, v in props.items():
        ob[k] = v
    OUT.append(ob)
    return ob


# ======================================================================= hangar
# local frame: door faces -Y (game +Z). W 60, D 50, walls 18 high, arched roof to ~27.
def hangar():
    p = []
    W, D, H = 60, 50, 18
    p.append(box('h_walls', (W, D, H), (0, 0, H / 2), 'wall'))
    roof = cyl('h_roof', W / 2, W / 2, D, (0, 0, H), M('wall'), verts=40, rot=(PI / 2, 0, 0), smooth=False)
    roof.scale = (1, 0.3, 1)
    p.append(roof)
    for i, y in enumerate([-D / 2 + 1, -12, 0, 12, D / 2 - 1]):
        r = cyl(f'h_rib{i}', W / 2 + 0.5, W / 2 + 0.5, 1.4, (0, y, H), M('red' if i in (0, 4) else 'navy'), verts=40, rot=(PI / 2, 0, 0), smooth=False)
        r.scale = (1, 0.31, 1)
        p.append(r)
    p.append(box('h_band', (W + 0.8, D + 0.8, 1.6), (0, 0, H), 'red'))
    p.append(box('h_skylight', (3, D - 4, 0.6), (0, 0, H + 9.0), 'glow'))
    # door: dark recess, orange frame with hazard stripes
    p.append(box('h_door', (42, 1.0, 16.5), (0, -D / 2 - 0.3, 8.25), 'black'))
    p.append(box('h_lintel', (47, 2.4, 2.6), (0, -D / 2 - 1.0, 17.6), 'orange'))
    for i in range(12):
        p.append(box(f'h_haz{i}', (1.6, 0.4, 2.0), (-20.5 + i * 3.7, -D / 2 - 2.25, 17.6), 'dark', rot=(0, 0.6, 0)))
    for s in (-1, 1):
        p.append(box(f'h_post{s}', (2.6, 2.6, 18), (s * 22.6, -D / 2 - 1.0, 9), 'orange'))
        p.append(box(f'h_postcap{s}', (3.4, 3.4, 1.2), (s * 22.6, -D / 2 - 1.0, 0.6), 'dark'))
        # side sheds with windows
        p.append(box(f'h_shed{s}', (7, 38, 9), (s * (W / 2 + 3.5), 2, 4.5), 'win_white'))
        p.append(box(f'h_shedroof{s}', (8, 39, 0.8), (s * (W / 2 + 3.5), 2, 9.2), 'navy', rot=(0, s * -0.12, 0)))
        # floodlights on the facade
        p.append(box(f'h_flood{s}', (2.4, 1.2, 1.0), (s * 27, -D / 2 - 0.9, 21.5), 'lamp'))
    # sign board (the game puts the SKYFORGE lettering in front of it)
    p.append(box('h_signboard', (34, 1.0, 7.2), (0, -D / 2 - 0.4, 23.6), 'navy'))
    # control tower on the back-right corner
    tx, ty = 24, 19
    p.append(box('h_tower', (8, 8, 30), (tx, ty, 15), 'wall'))
    p.append(box('h_tstripe', (8.4, 8.4, 1.4), (tx, ty, 22), 'red'))
    p.append(box('h_cab', (12, 12, 5), (tx, ty, 32.5), 'win_glass', top=(1.12, 1.12)))
    p.append(box('h_cabroof', (14.2, 14.2, 0.9), (tx, ty, 35.4), 'navy'))
    p.append(cyl('h_dishpost', 0.4, 0.4, 3, (tx, ty, 37.4), M('grey'), verts=8))
    dish = ell('h_dish', (2.6, 2.6, 1.0), (tx, ty, 39.4), M('white'), segs=16, rings=8, cut_below=0.0, rot=(1.1, 0, 0.6))
    p.append(dish)
    p.append(cyl('h_mast', 0.25, 0.12, 9, (tx - 3, ty - 3, 40.5), M('grey'), verts=6))
    p.append(ell('h_mastlight', (0.5, 0.5, 0.5), (tx - 3, ty - 3, 45.2), M('redlight'), segs=8, rings=6))
    # apron in front: slab, orange guide lines, yellow chevrons, pad ring
    p.append(box('h_apron', (W, 40, 0.4), (0, -D / 2 - 20, 0.2), 'asphalt'))
    for x in (-12, 12):
        p.append(box(f'h_line{x}', (1.2, 38, 0.1), (x, -D / 2 - 20, 0.45), 'orange'))
    for i in range(5):
        y = -D / 2 - 4 - i * 8
        for s in (-1, 1):
            p.append(box(f'h_chev{i}{s}', (3.2, 0.9, 0.1), (s * 1.3, y, 0.46), 'yellow', rot=(0, 0, s * 0.6)))
    for i in range(10):
        a = i / 10 * 2 * PI
        p.append(box(f'h_edge{i}', (0.8, 0.8, 0.3), (math.cos(a) * 0 + (-28 + i * 6.2), -D / 2 - 39.6, 0.5), 'glow'))
    return finish('hangar', p)


# ======================================================================= city towers
def windows_band(prefix, w, d, z0, z1, m='win_white'):
    return box(prefix, (w, d, z1 - z0), (0, 0, (z0 + z1) / 2), m)


def tower_glass_tall():
    p = []
    w, H = 18, 118
    p.append(box('tg_body', (w, w, H), (0, 0, H / 2), 'win_glass'))
    for sx in (-1, 1):
        for sy in (-1, 1):
            p.append(box(f'tg_col{sx}{sy}', (1.6, 1.6, H + 1), (sx * w / 2, sy * w / 2, (H + 1) / 2), 'white'))
    for z in range(12, int(H), 22):
        p.append(box(f'tg_ring{z}', (w + 0.8, w + 0.8, 1.0), (0, 0, z), 'white'))
    p.append(box('tg_top', (12, 12, 10), (0, 0, H + 5), 'win_glass'))
    p.append(box('tg_roof', (13, 13, 0.8), (0, 0, H + 10.4), 'grey'))
    p.append(box('tg_crown', (w + 1, w + 1, 1.4), (0, 0, H + 0.7), 'glow'))
    p.append(cyl('tg_spire', 0.6, 0.15, 22, (3.5, 3.5, H + 21.5), M('white'), verts=6))
    p.append(ell('tg_light', (0.7, 0.7, 0.7), (3.5, 3.5, H + 33), M('redlight'), segs=8, rings=6))
    return finish('tower_glass', p, roof=[0, H + 10.8, 0])


def tower_stepped():
    p = []
    tiers = [(24, 0, 42), (18, 42, 74), (12, 74, 98)]
    for i, (w, z0, z1) in enumerate(tiers):
        p.append(box(f'ts_t{i}', (w, w, z1 - z0), (0, 0, (z0 + z1) / 2), 'win_cream'))
        p.append(box(f'ts_c{i}', (w + 1.2, w + 1.2, 1.4), (0, 0, z1), 'orange' if i == 2 else 'grey'))
    p.append(box('ts_cap', (8, 8, 4), (0, 0, 100), 'win_cream'))
    p.append(box('ts_roof', (9, 9, 0.6), (0, 0, 102.3), 'grey'))
    p.append(cyl('ts_ant', 0.3, 0.1, 12, (0, 0, 108.5), M('grey'), verts=6))
    return finish('tower_stepped', p, roof=[6.5, 75, 6.5])


def tower_round():
    p = []
    r, H = 10, 92
    p.append(cyl('tr_body', r, r, H, (0, 0, H / 2), M('win_sky'), verts=20, smooth=False))
    for z in range(10, H, 12):
        p.append(cyl(f'tr_ring{z}', r + 0.5, r + 0.5, 0.9, (0, 0, z), M('white'), verts=20, smooth=False))
    p.append(cyl('tr_crown', r + 1.0, r + 0.2, 3, (0, 0, H + 1.5), M('navy'), verts=20, smooth=False))
    p.append(cyl('tr_roof', r + 0.2, r + 0.2, 0.6, (0, 0, H + 3.2), M('grey'), verts=20, smooth=False))
    p.append(torus('tr_glow', r + 1.05, 0.35, (0, 0, H + 0.3), M('glow'), maj=24, mn=4))
    return finish('tower_round', p, roof=[0, H + 3.6, 0])


def tower_twist():
    p = []
    w, fl, n = 16, 3.6, 28
    for i in range(n):
        a = i / n * PI / 2.2
        p.append(box(f'tw_f{i}', (w, w, fl - 0.5), (0, 0, i * fl + (fl - 0.5) / 2), 'win_teal', rot=(0, 0, a)))
        p.append(box(f'tw_s{i}', (w + 0.9, w + 0.9, 0.5), (0, 0, i * fl + fl - 0.25), 'white', rot=(0, 0, a)))
    H = n * fl
    p.append(box('tw_roof', (w - 2, w - 2, 0.6), (0, 0, H + 0.3), 'grey', rot=(0, 0, PI / 2.2)))
    return finish('tower_twist', p, roof=[0, H + 0.6, 0])


def tower_mid_a():
    p = []
    w, d, H = 20, 18, 52
    p.append(box('ta_body', (w, d, H), (0, 0, H / 2), 'win_salmon'))
    for sx in (-1, 1):
        p.append(box(f'ta_pil{sx}', (1.4, d + 0.6, H + 2), (sx * (w / 2 - 0.3), 0, (H + 2) / 2), 'white'))
    p.append(box('ta_parapet', (w + 0.6, d + 0.6, 1.2), (0, 0, H + 0.6), 'white'))
    p.append(box('ta_roof', (w - 1, d - 1, 0.4), (0, 0, H + 0.2), 'grey'))
    p.append(box('ta_garden', (7, 6, 0.8), (-5, -4, H + 0.6), 'green'))
    p.append(cyl('ta_tank', 2.2, 2.2, 4, (6, 4, H + 4.5), M('deck_wood'), verts=12, smooth=False))
    p.append(wedge_roof('ta_tankroof', 4.6, 4.6, 1.6, (6, 4, H + 6.5), 'dark'))
    for sx in (-1, 1):
        for sy in (-1, 1):
            p.append(box(f'ta_leg{sx}{sy}', (0.3, 0.3, 2.5), (6 + sx * 1.5, 4 + sy * 1.5, H + 1.25), 'dark'))
    return finish('tower_mid_a', p, roof=[0, H + 0.4, 0])


def tower_mid_b():
    p = []
    w, d, H = 18, 22, 46
    p.append(box('tb_body', (w, d, H), (0, 0, H / 2), 'win_white'))
    for z in range(8, H, 8):
        p.append(box(f'tb_band{z}', (w + 0.5, d + 0.5, 0.6), (0, 0, z), 'navy'))
    p.append(box('tb_roof', (w + 0.6, d + 0.6, 0.8), (0, 0, H + 0.4), 'grey'))
    # rooftop helipad
    p.append(cyl('tb_pad', 7, 7, 0.4, (0, 0, H + 1.0), M('dark'), verts=24, smooth=False))
    p.append(torus('tb_padring', 6.2, 0.25, (0, 0, H + 1.25), M('yellow'), maj=24, mn=4))
    p.append(box('tb_h1', (0.9, 5, 0.1), (-1.6, 0, H + 1.25), 'white'))
    p.append(box('tb_h2', (0.9, 5, 0.1), (1.6, 0, H + 1.25), 'white'))
    p.append(box('tb_h3', (3.2, 0.9, 0.1), (0, 0, H + 1.25), 'white'))
    return finish('tower_mid_b', p, roof=[0, H + 1.2, 0])


def tower_low_a():
    p = []
    w, d, H = 24, 20, 24
    p.append(box('la_body', (w, d, H), (0, 0, H / 2), 'win_lemon'))
    p.append(box('la_shop', (w + 0.4, d + 0.4, 5), (0, 0, 2.5), 'win_dark'))
    for i in range(8):
        p.append(box(f'la_awn{i}', (w / 8 + 0.02, 2.6, 0.4), (-w / 2 + w / 16 + i * w / 8, -d / 2 - 1.2, 5.6), 'red' if i % 2 else 'white', rot=(-0.35, 0, 0)))
    p.append(box('la_parapet', (w + 0.6, d + 0.6, 1.0), (0, 0, H + 0.5), 'orange'))
    p.append(box('la_roof', (w - 1, d - 1, 0.3), (0, 0, H + 0.15), 'grey'))
    p.append(box('la_ac', (4, 3, 2), (6, 5, H + 1.0), 'grey'))
    return finish('tower_low_a', p, roof=[-4, H + 0.3, -3])


def tower_low_b():
    p = []
    w, H = 16, 32
    p.append(box('lb_body', (w, w, H), (0, 0, H / 2), 'win_teal'))
    p.append(box('lb_top', (w + 0.8, w + 0.8, 1.6), (0, 0, H + 0.8), 'white'))
    p.append(box('lb_roof', (w - 1, w - 1, 0.3), (0, 0, H + 0.15), 'grey'))
    p.append(box('lb_sign', (10, 0.6, 3), (0, -w / 2 - 0.4, H - 4), 'orange'))
    return finish('tower_low_b', p, roof=[0, H + 0.3, 0])


# ======================================================================= bridge
def bridge():
    p = []
    L = 189.0
    T = L * 0.28
    p.append(box('b_deck', (14, L, 2), (0, 0, 16), 'white'))
    p.append(box('b_road', (9.6, L, 0.15), (0, 0, 17.05), 'asphalt'))
    for x in (-2.4, 2.4):
        pass
    for i in range(int(L // 8)):
        p.append(box(f'b_dash{i}', (0.3, 3.2, 0.05), (0, -L / 2 + 4 + i * 8, 17.15), 'yellow'))
    p.append(box('b_girder', (12, L, 2.4), (0, 0, 13.8), 'orange'))
    for s in (-1, 1):
        p.append(box(f'b_rail{s}', (0.3, L, 1.1), (s * 6.85, 0, 17.6), 'red'))
    for ty in (-T, T):
        for s in (-1, 1):
            p.append(box(f'b_leg{ty}{s}', (2.8, 3.2, 60), (s * 7.6, ty, 20), 'orange', top=(0.7, 0.8)))
        for z in (32, 48):
            p.append(box(f'b_beam{ty}{z}', (17, 2.4, 2.6), (0, ty, z), 'orange'))
        p.append(box(f'b_pier{ty}', (20, 8, 14), (0, ty, -5), 'concrete'))
    # main cables (catenary) + hangers
    for s in (-1, 1):
        x = s * 7.4
        pts = []
        for i in range(41):
            y = -L / 2 + L * i / 40
            ay = abs(y)
            if ay >= T:
                k = (ay - T) / (L / 2 - T)
                z = 49 - (49 - 18.5) * (k ** 0.9)
            else:
                k = ay / T
                z = 20 + (49 - 20) * k * k
            pts.append((x, y, z))
        p.append(curve_tube(f'b_cable{s}', pts, 0.42, 'red'))
        for (cx, cy, cz) in pts[1:-1]:
            if cz > 19.5:
                p.append(box(f'b_hang{s}{cy:.0f}', (0.15, 0.15, cz - 17.6), (cx, cy, (cz + 17.6) / 2), 'dark'))
    for s in (-1, 1):
        p.append(box(f'b_end{s}', (16, 6, 6), (0, s * (L / 2 - 2), 14), 'concrete'))
    return finish('bridge', p)


# ======================================================================= lighthouse
def lighthouse():
    p = []
    p.append(cyl('l_base', 8, 8.5, 2, (0, 0, 1), M('concrete'), verts=16, smooth=False))
    p.append(cyl('l_body', 6, 4, 32, (0, 0, 18), M('white'), verts=16, smooth=False))
    for i, z in enumerate([7, 17, 27]):
        r0 = 6 - (z - 2) / 32 * 2
        p.append(cyl(f'l_band{i}', r0 + 0.12, r0 - 0.4, 4.5, (0, 0, z), M('red'), verts=16, smooth=False))
    p.append(cyl('l_gallery', 5.8, 5.8, 0.7, (0, 0, 34.3), M('dark'), verts=16, smooth=False))
    p.append(torus('l_rail', 5.6, 0.12, (0, 0, 35.7), M('dark'), maj=16, mn=4))
    for i in range(12):
        a = i / 12 * 2 * PI
        p.append(box(f'l_post{i}', (0.15, 0.15, 1.4), (math.cos(a) * 5.6, math.sin(a) * 5.6, 35.0), 'dark'))
    p.append(cyl('l_lamp', 3.3, 3.3, 4, (0, 0, 36.7), M('lamp'), verts=12, smooth=False))
    for i in range(8):
        a = i / 8 * 2 * PI
        p.append(box(f'l_bar{i}', (0.3, 0.3, 4.2), (math.cos(a) * 3.35, math.sin(a) * 3.35, 36.7), 'dark'))
    p.append(cyl('l_capring', 3.9, 3.9, 0.6, (0, 0, 38.9), M('red'), verts=12, smooth=False))
    p.append(ell('l_dome', (3.8, 3.8, 2.8), (0, 0, 39.1), M('red'), segs=12, rings=8, cut_below=0.0, flat=True))
    p.append(ell('l_ball', (0.6, 0.6, 0.6), (0, 0, 42.2), M('dark'), segs=8, rings=6))
    p.append(box('l_door', (2.2, 1.0, 3.6), (0, -5.8, 3.8), 'navy'))
    # keeper's cottage
    p.append(box('l_cottage', (8, 7, 4.5), (11, 3, 2.25), 'win_white'))
    p.append(wedge_roof('l_croof', 9, 8, 3, (11, 3, 4.5), 'red'))
    return finish('lighthouse', p)


# ======================================================================= boats
def boat_fish():
    p = [hull('bf_hull', 12, 5, 2.2, 'hull_yellow')]
    p.append(box('bf_stripe', (5.05, 9, 0.35), (0, 1, 1.75), 'red'))
    p.append(box('bf_deck', (4.4, 10, 0.2), (0, 0.6, 2.25), 'deck_wood'))
    p.append(box('bf_cab', (3.6, 3.6, 2.4), (0, 0.5, 3.5), 'win_white'))
    p.append(box('bf_cabroof', (4.2, 4.2, 0.4), (0, 0.5, 4.9), 'navy'))
    p.append(cyl('bf_mast', 0.15, 0.12, 6, (0, -1.8, 5.2), M('dark'), verts=6))
    p.append(box('bf_boom', (0.15, 5, 0.15), (0, 1.5, 6.5), 'dark', rot=(0.4, 0, 0)))
    p.append(box('bf_net', (2.6, 2.2, 0.9), (0, 4.2, 2.8), 'green'))
    return finish('boat_fish', p)


def boat_ferry():
    p = [hull('bfe_hull', 34, 9, 3.2, 'white', bow=0.3)]
    p.append(box('bfe_stripe', (9.05, 28, 0.7), (0, 2, 2.4), 'hull_blue'))
    p.append(box('bfe_lvl1', (8, 22, 3), (0, 3, 4.7), 'win_white'))
    p.append(box('bfe_lvl2', (7, 14, 2.6), (0, 4, 7.5), 'win_white'))
    p.append(box('bfe_bridge', (6.4, 3, 2), (0, -3.6, 9.8), 'win_glass'))
    p.append(box('bfe_top', (7.6, 15, 0.4), (0, 4, 8.9), 'hull_blue'))
    p.append(cyl('bfe_funnel', 1.3, 1.1, 4, (0, 8, 10.6), M('orange'), verts=10, smooth=False))
    p.append(cyl('bfe_fband', 1.35, 1.3, 0.8, (0, 8, 12.0), M('dark'), verts=10, smooth=False))
    return finish('boat_ferry', p)


def boat_sail():
    p = [hull('bs_hull', 10, 3.4, 1.5, 'white')]
    p.append(box('bs_stripe', (3.45, 8, 0.3), (0, 0.6, 1.2), 'red'))
    p.append(box('bs_deck', (2.8, 8, 0.15), (0, 0.6, 1.55), 'deck_wood'))
    p.append(cyl('bs_mast', 0.12, 0.08, 14, (0, -0.8, 8.5), M('grey'), verts=6))
    p.append(poly_mesh('bs_main', [(0, -0.6, 2.4), (0, -0.6, 15), (0, 3.8, 2.4)], [(0, 1, 2)], 'sail', thick=0.06))
    p.append(poly_mesh('bs_jib', [(0, -1.0, 13), (0, -4.8, 1.6), (0, -1.0, 2.2)], [(0, 1, 2)], 'sail', thick=0.06))
    p.append(box('bs_boom', (0.12, 4.4, 0.12), (0, 1.6, 2.4), 'grey'))
    return finish('boat_sail', p)


def boat_speed():
    p = [hull('bp_hull', 8, 3, 1.2, 'red', bow=0.45)]
    p.append(box('bp_deck', (2.6, 5.6, 0.15), (0, 0.8, 1.25), 'white'))
    p.append(box('bp_screen', (2.4, 0.15, 0.8), (0, -0.6, 1.7), 'win_glass', rot=(0.5, 0, 0)))
    p.append(box('bp_seat', (2.0, 1.2, 0.6), (0, 1.2, 1.6), 'navy'))
    p.append(box('bp_motor', (0.7, 0.7, 1.1), (0, 4.1, 1.1), 'dark'))
    return finish('boat_speed', p)


# ======================================================================= cars
def car():
    p = []
    p.append(box('c_body', (1.9, 4.2, 0.8), (0, 0, 0.75), 'car_paint', bevel=0.12))
    p.append(box('c_cab', (1.7, 2.3, 0.75), (0, 0.25, 1.5), 'car_paint', top=(0.82, 0.7), bevel=0.08))
    p.append(box('c_win', (1.74, 2.0, 0.5), (0, 0.25, 1.52), 'win_dark', top=(0.8, 0.66)))
    for sx in (-1, 1):
        for sy in (-1.35, 1.35):
            p.append(cyl(f'c_wh{sx}{sy}', 0.38, 0.38, 0.3, (sx * 0.85, sy, 0.38), M('tyre'), verts=10, rot=(0, PI / 2, 0), smooth=False))
        p.append(box(f'c_head{sx}', (0.4, 0.1, 0.2), (sx * 0.6, -2.1, 0.85), 'lamp'))
        p.append(box(f'c_tail{sx}', (0.4, 0.1, 0.18), (sx * 0.62, 2.1, 0.88), 'tail'))
    return finish('car', p)


def van():
    p = []
    p.append(box('v_body', (2.1, 5.4, 2.2), (0, 0.3, 1.5), 'win_white', bevel=0.1))
    p.append(box('v_nose', (2.0, 1.2, 1.1), (0, -2.8, 0.95), 'white', bevel=0.1))
    p.append(box('v_stripe', (2.15, 5.0, 0.35), (0, 0.4, 1.3), 'orange'))
    for sx in (-1, 1):
        for sy in (-2.2, 1.8):
            p.append(cyl(f'v_wh{sx}{sy}', 0.42, 0.42, 0.3, (sx * 0.95, sy, 0.42), M('tyre'), verts=10, rot=(0, PI / 2, 0), smooth=False))
        p.append(box(f'v_head{sx}', (0.4, 0.1, 0.22), (sx * 0.65, -3.42, 0.95), 'lamp'))
        p.append(box(f'v_tail{sx}', (0.25, 0.1, 0.5), (sx * 0.85, 3.02, 1.2), 'tail'))
    return finish('van', p)


# ======================================================================= seagull
def gull():
    p = []
    p.append(ell('g_body', (0.13, 0.38, 0.13), (0, 0, 0), M('gull'), segs=8, rings=6, flat=True))
    p.append(ell('g_head', (0.1, 0.11, 0.1), (0, -0.36, 0.08), M('gull'), segs=8, rings=6, flat=True))
    p.append(cyl('g_beak', 0.035, 0.0, 0.14, (0, -0.5, 0.07), M('beak'), verts=5, rot=(PI / 2, 0, 0), smooth=False))
    p.append(box('g_tail', (0.18, 0.18, 0.03), (0, 0.42, 0.02), 'gullwing', top=(0.6, 1)))
    for s in (-1, 1):
        p.append(box(f'g_wing{s}', (0.55, 0.22, 0.03), (s * 0.36, -0.02, 0.04), 'gull', rot=(0, s * -0.15, 0)))
        p.append(box(f'g_tip{s}', (0.42, 0.16, 0.025), (s * 0.82, 0.03, 0.1), 'gullwing', rot=(0, s * 0.25, s * -0.12)))
    return finish('gull', p)


# ======================================================================= trees and rocks
def palm():
    p = []
    z = 0
    x = 0
    for i in range(6):
        r = 0.42 - i * 0.04
        p.append(cyl(f'p_tr{i}', r + 0.04, r, 1.3, (x, 0, z + 0.65), M('trunk'), verts=7, rot=(0, 0.06 * i, 0), smooth=False))
        z += 1.25
        x += 0.08 * i
    top = (x, 0, z)
    for k in range(7):
        a = k / 7 * 2 * PI + 0.3
        ca, sa = math.cos(a), math.sin(a)
        verts, faces = [], []
        for j in range(6):
            t = j / 5
            reach = 0.2 + t * 3.4
            droop = -t * t * 1.9 + t * 0.5
            w = 0.55 * math.sin(PI * min(1, t * 1.1 + 0.08))
            cx, cy, cz = top[0] + ca * reach, top[1] + sa * reach, top[2] + droop
            verts += [(cx - sa * w, cy + ca * w, cz), (cx + sa * w, cy - ca * w, cz + 0.12)]
        for j in range(5):
            faces.append((j * 2, j * 2 + 1, j * 2 + 3, j * 2 + 2))
        p.append(poly_mesh(f'p_fr{k}', verts, faces, 'leaf' if k % 2 else 'leaf2', thick=0.06))
    for k in range(3):
        a = k * 2.1
        p.append(ell(f'p_nut{k}', (0.2, 0.2, 0.2), (top[0] + math.cos(a) * 0.3, math.sin(a) * 0.3, top[2] - 0.25), M('trunk'), segs=6, rings=4, flat=True))
    return finish('palm', p)


def round_tree():
    p = [cyl('rt_trunk', 0.35, 0.28, 3.2, (0, 0, 1.6), M('trunk'), verts=6, smooth=False)]
    for i, (x, y, z, r) in enumerate([(0, 0, 4.6, 2.3), (1.1, 0.4, 3.9, 1.5), (-0.9, -0.6, 4.0, 1.6), (0.2, 0.3, 5.9, 1.4)]):
        bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=1, radius=r, location=(x, y, z))
        o = bpy.context.active_object
        o.name = f'rt_leaf{i}'
        o.data.materials.append(M('leaf' if i % 2 else 'leaf2'))
        p.append(o)
    return finish('round_tree', p)


def pine():
    p = [cyl('pn_trunk', 0.3, 0.22, 2, (0, 0, 1), M('trunk'), verts=6, smooth=False)]
    for i in range(3):
        p.append(cyl(f'pn_c{i}', 2.4 - i * 0.6, 0.15, 3.0, (0, 0, 2.6 + i * 1.6), M('pine'), verts=7, smooth=False))
    return finish('pine', p)


def rock():
    bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=2, radius=1.0, location=(0, 0, 0.35))
    o = bpy.context.active_object
    o.name = 'rock_raw'
    for v in o.data.vertices:
        n = 0.75 + random.random() * 0.45
        v.co.x *= n * 1.3
        v.co.y *= n
        v.co.z *= n * 0.7
    o.data.materials.append(M('rock'))
    return finish('rock', [o])


# ======================================================================= turbines, cranes
def turbine():
    p = [cyl('tb_tower', 1.2, 0.6, 38, (0, 0, 19), M('white'), verts=10, smooth=False)]
    p.append(box('tb_nac', (2.2, 5.0, 2.2), (0, 0.8, 38.6), 'white', bevel=0.3))
    p.append(box('tb_band', (2.25, 1.2, 2.25), (0, 1.8, 38.6), 'red'))
    p.append(box('tb_baseband', (2.6, 2.6, 1.0), (0, 0, 0.5), 'concrete'))
    tower = finish('turbine', p)
    r = [ell('tr_hub', (0.8, 1.0, 0.8), (0, 0, 0), M('white'), segs=10, rings=6, flat=True)]
    for k in range(3):
        a = k / 3 * 2 * PI
        b = box(f'tr_blade{k}', (0.5, 0.25, 15), (0, 0, 0), 'white', top=(0.3, 0.5))
        b.location = (math.sin(a) * 7.6, 0, math.cos(a) * 7.6)
        b.rotation_euler = (0, a, 0)
        r.append(b)
        t = box(f'tr_tip{k}', (0.3, 0.2, 1.6), (0, 0, 0), 'red')
        t.location = (math.sin(a) * 14.4, 0, math.cos(a) * 14.4)
        t.rotation_euler = (0, a, 0)
        r.append(t)
    finish('turbine_rotor', r)
    return tower


def crane():
    p = []
    for sx in (-1, 1):
        for sy in (-1, 1):
            p.append(box(f'cr_leg{sx}{sy}', (1.2, 1.2, 22), (sx * 5, sy * 4, 11), 'red'))
        p.append(box(f'cr_brace{sx}', (0.6, 8, 0.8), (sx * 5, 0, 8), 'red'))
    p.append(box('cr_top', (12, 10, 2.4), (0, 0, 23), 'red'))
    p.append(box('cr_boom', (2.2, 46, 2.0), (0, -8, 26), 'red'))
    p.append(box('cr_cab', (3, 3, 2.5), (0, -6, 23.5), 'win_white'))
    p.append(box('cr_trolley', (2.8, 2.4, 1.2), (0, -20, 24.5), 'yellow'))
    p.append(box('cr_rope', (0.15, 0.15, 10), (0, -20, 19), 'dark'))
    p.append(box('cr_box', (2.4, 6, 2.4), (0, -20, 12.8), 'hull_blue'))
    return finish('crane', p)


# ======================================================================= target range platform
def range_platform():
    p = []
    p.append(box('rp_deck', (34, 18, 2), (0, 0, 0), 'grey'))
    p.append(box('rp_trim', (34.4, 18.4, 0.8), (0, 0, -0.8), 'yellow'))
    for i in range(16):
        p.append(box(f'rp_haz{i}', (1.0, 0.3, 0.6), (-16 + i * 2.13, -9.25, -0.8), 'dark', rot=(0, 0.5, 0)))
    for (x, y) in [(-14, -7), (14, -7), (-14, 7), (14, 7)]:
        p.append(cyl(f'rp_jet{x}{y}', 1.2, 0.8, 2, (x, y, -2), M('dark'), verts=10, smooth=False))
        p.append(cyl(f'rp_glow{x}{y}', 0.78, 0.78, 0.1, (x, y, -3.0), M('glow'), verts=10, smooth=False))
    for s in (-1, 1):
        p.append(box(f'rp_rail{s}', (34, 0.2, 0.2), (0, s * 8.8, 2.1), 'yellow'))
        for i in range(9):
            p.append(box(f'rp_rp{s}{i}', (0.2, 0.2, 1.2), (-16 + i * 4, s * 8.8, 1.6), 'dark'))
    p.append(box('rp_booth', (5, 4, 3), (-12, 4, 2.5), 'win_white'))
    p.append(box('rp_boothroof', (5.6, 4.6, 0.4), (-12, 4, 4.2), 'red'))
    p.append(box('rp_post', (20.5, 0.4, 4.2), (0, -9.05, 3.2), 'dark'))
    p.append(cyl('rp_beacon', 0.4, 0.4, 0.8, (12, 4, 1.4), M('redlight'), verts=8))
    return finish('range_platform', p)


# ======================================================================= v12: traffic and landmarks
def cargo_ship():
    """Container ship, ~96 m: hull, stacks of boxes, bridge block at the stern."""
    p = [hull('cs_hull', 96, 18, 8, 'hull_blue', bow=0.22, stern=0.9)]
    p.append(box('cs_belt', (18.1, 84, 1.0), (0, 4, 6.6), 'red'))
    p.append(box('cs_deck', (16.6, 88, 0.4), (0, 3, 8.1), 'deck_grey'))
    cols = ['cont_red', 'cont_blue', 'cont_green', 'cont_orange', 'cont_teal']
    rnd = random.Random(5)
    for row in range(9):
        y = -30 + row * 7.6
        for col in range(5):
            x = -6.4 + col * 3.2
            n = 1 + rnd.randint(0, 2) if row not in (0, 8) else 1
            for k in range(n):
                p.append(box(f'cs_c{row}_{col}_{k}', (3.0, 7.2, 2.7), (x, y, 9.7 + k * 2.75), cols[rnd.randint(0, 4)], bevel=0))
    p.append(box('cs_bridge', (15, 8, 12), (0, 39, 14), 'win_white'))
    p.append(box('cs_bridge_top', (17, 3, 2.4), (0, 36.5, 21), 'win_glass'))
    p.append(cyl('cs_funnel', 1.6, 1.4, 6, (0, 42, 23), M('orange'), verts=10, smooth=False))
    p.append(cyl('cs_mast', 0.2, 0.15, 10, (0, -40, 13), M('grey'), verts=6))
    return finish('cargo_ship', p)


def carrier():
    """Flat-top ship with a landing deck (deck top at z = 14), island tower on the right."""
    L, W = 150, 22
    p = [hull('ca_hull', L, W, 11, 'deck_grey', bow=0.2, stern=0.92)]
    p.append(box('ca_flight', (32, 140, 1.2), (2, 2, 13.4), 'asphalt'))
    p.append(box('ca_flightside', (31, 138, 2.6), (2, 2, 11.6), 'deck_grey'))
    # deck markings: centre line, landing pad squares, edge lines
    p.append(box('ca_centre', (0.6, 120, 0.06), (2, 4, 14.03), 'white'))
    for i, y in enumerate((-40, 0, 40)):
        p.append(box(f'ca_pad{i}', (12, 12, 0.05), (2, y, 14.03), 'yellow'))
        p.append(box(f'ca_padin{i}', (10, 10, 0.06), (2, y, 14.04), 'asphalt'))
    for sx in (-1, 1):
        p.append(box(f'ca_edge{sx}', (0.5, 136, 0.06), (2 + sx * 15, 2, 14.03), 'white'))
    p.append(box('ca_island', (6, 22, 10), (16, 18, 19), 'deck_grey'))
    p.append(box('ca_islandwin', (6.2, 18, 1.8), (16, 18, 21.5), 'win_glass'))
    p.append(box('ca_islandtop', (5, 10, 5), (16, 16, 26.5), 'deck_grey'))
    p.append(cyl('ca_radar', 0.25, 0.2, 7, (16, 14, 32), M('grey'), verts=6))
    p.append(box('ca_radarbar', (6, 0.4, 0.4), (16, 14, 35), 'grey'))
    p.append(box('ca_light', (0.6, 0.6, 0.6), (16, 14, 35.8), 'redlight'))
    return finish('carrier', p)


def airliner():
    """Passenger jet ~38 m long, nose at -Y (game +Z), wheels up."""
    p = [cyl('al_body', 2.0, 2.0, 30, (0, 0, 0), M('jet_white'), verts=14, rot=(PI / 2, 0, 0))]
    p.append(ell('al_nose', (2.0, 5.0, 2.0), (0, -15, 0), M('jet_white'), segs=14, rings=8))
    p.append(cyl('al_tailcone', 2.0, 0.5, 8, (0, 19, 0.6), M('jet_white'), verts=14, rot=(-PI / 2, 0, 0)))
    p.append(box('al_stripe', (4.06, 30, 0.5), (0, 0, 0.2), 'navy'))
    p.append(box('al_winds', (3.0, 1.2, 0.6), (0, -16.8, 0.9), 'win_dark', rot=(0.6, 0, 0)))
    for sx in (-1, 1):
        p.append(poly_mesh(f'al_wing{sx}', [(sx * 1.8, -4, -0.6), (sx * 18, 4, 0.4), (sx * 18, 6.5, 0.4), (sx * 1.8, 5.5, -0.6)], [(0, 1, 2, 3)], 'jet_white', thick=0.5))
        p.append(cyl(f'al_eng{sx}', 1.1, 1.0, 4.4, (sx * 7.5, -1.5, -1.8), M('grey'), verts=12, rot=(PI / 2, 0, 0)))
        p.append(poly_mesh(f'al_tailw{sx}', [(sx * 0.6, 17, 1.0), (sx * 7, 21.5, 1.4), (sx * 7, 23, 1.4), (sx * 0.6, 22.5, 1.0)], [(0, 1, 2, 3)], 'jet_white', thick=0.3))
    p.append(poly_mesh('al_fin', [(0, 15, 1.6), (0, 21.5, 9), (0, 24, 9), (0, 23, 1.6)], [(0, 1, 2, 3)], 'jet_tail', thick=0.4))
    p.append(box('al_beacon', (0.4, 0.4, 0.4), (0, 23, 9.3), 'redlight'))
    return finish('airliner', p)


def _rough(ob, amt, seed, keep_top=None):
    """Push vertices in and out a little so rock shapes look chipped."""
    r = random.Random(seed)
    for v in ob.data.vertices:
        if keep_top is not None and v.co.z > keep_top:
            continue
        k = 1 + (r.random() - 0.5) * amt
        v.co.x *= k; v.co.y *= k
        v.co.z += (r.random() - 0.5) * amt * 3
    return ob


def sky_island():
    """Floating island: grassy top (z 0) on an upside-down rocky cone ~55 m deep. Radius ~34 m."""
    p = []
    top = cyl('si_top', 34, 33, 3, (0, 0, -1.5), M('grass'), verts=18, smooth=False)
    p.append(_rough(top, 0.08, 3, keep_top=-0.1))
    rock = cyl('si_rock', 33, 7, 30, (0, 0, -18), M('isle_rock'), verts=18, smooth=False)
    p.append(_rough(rock, 0.22, 4))
    rock2 = cyl('si_rock2', 7, 1.2, 26, (0, 0, -46), M('isle_dark'), verts=10, smooth=False)
    p.append(_rough(rock2, 0.3, 5))
    for i, (x, y, s) in enumerate(((22, 10, 9), (-18, -16, 7), (-6, 22, 8))):
        b = ell(f'si_boulder{i}', (s, s * 0.8, s * 0.6), (x, y, -1), M('isle_rock'), segs=8, rings=5, flat=True)
        p.append(b)
    # the stream channel the waterfall pours from (the water itself is animated in the game)
    p.append(box('si_lip', (6, 4, 1), (0, 33, -0.8), 'isle_dark'))
    return finish('sky_island', p)


def rock_arch():
    """Giant sea arch: two legs and a span, ~70 m wide, ~48 m tall."""
    p = []
    pts = []
    for i in range(13):
        a = PI * i / 12
        pts.append((math.cos(a) * 26, 0, math.sin(a) * 30 + 8))
    span = curve_tube('ra_span', pts, 9, 'arch_rock')
    p.append(_rough(span, 0.12, 8))
    for sx in (-1, 1):
        leg = cyl(f'ra_leg{sx}', 12, 10, 22, (sx * 26, 0, 5), M('arch_rock'), verts=9, smooth=False)
        p.append(_rough(leg, 0.15, 9 + sx))
    cap = ell('ra_grass', (16, 9, 3), (0, 0, 46), M('grass'), segs=10, rings=5, flat=True)
    p.append(cap)
    return finish('rock_arch', p)


def rope_bridge():
    """Rope bridge 40 m long along Y, sagging 3 m in the middle; deck at z = 0 at the ends."""
    p = []
    L, n = 40, 30
    def sag(t):
        return -3.0 * math.sin(PI * t)
    for i in range(n):
        t = (i + 0.5) / n
        y = -L / 2 + t * L
        p.append(box(f'rb_pl{i}', (3.0, L / n * 0.8, 0.18), (0, y, sag(t)), 'plank'))
    for sx in (-1, 1):
        for h, nm in ((0.15, 'lo'), (1.2, 'hi')):
            pts = [(sx * 1.6, -L / 2 + L * k / 16, sag(k / 16) + h) for k in range(17)]
            p.append(curve_tube(f'rb_rope{nm}{sx}', pts, 0.07, 'rope'))
        for e in (-1, 1):
            p.append(cyl(f'rb_post{sx}{e}', 0.25, 0.25, 3, (sx * 1.7, e * L / 2, 0.8), M('trunk'), verts=6))
    return finish('rope_bridge', p)


# ======================================================================= city life (Version 13)
def _lathe(name, prof, m, segs=12, sy=1.0, loc=(0, 0, 0)):
    """Surface of revolution about Z from (r, z) points, squashed front-to-back by sy (Version 28 people)."""
    verts, faces = [], []
    n = len(prof)
    for k in range(segs):
        a = 2 * PI * k / segs
        for r, z in prof:
            verts.append((loc[0] + r * math.cos(a), loc[1] + r * math.sin(a) * sy, loc[2] + z))
    for k in range(segs):
        k2 = (k + 1) % segs
        for i in range(n - 1):
            faces.append((k * n + i, k2 * n + i, k2 * n + i + 1, k * n + i + 1))
    top = len(verts)
    verts.append((loc[0], loc[1], loc[2] + prof[-1][1]))
    for k in range(segs):
        faces.append((k * n + n - 1, ((k + 1) % segs) * n + n - 1, top))
    me = bpy.data.meshes.new(name)
    me.from_pydata(verts, [], faces)
    me.update()
    ob = bpy.data.objects.new(name, me)
    bpy.context.collection.objects.link(ob)
    ob.data.materials.append(M(m))
    for f in me.polygons:
        f.use_smooth = True
    return ob


def ped_body():
    """A person, 1.75 m, facing -Y (game +Z). Clothes/skin/hair are white: the game tints each person.
    The legs and the waving right arm are separate props (ped_leg, ped_arm) that swing at the hip/shoulder.
    Version 28: rounded body (shoulders, chest, waist), shaped head with ears, hair and shoes."""
    p = [_lathe('pb_torso', [(0.17, 0.86), (0.18, 0.95), (0.17, 1.08), (0.2, 1.24), (0.22, 1.36), (0.17, 1.43), (0.07, 1.47)], 'ped_cloth', segs=12, sy=0.62),
         _lathe('pb_hips', [(0.17, 0.8), (0.185, 0.86), (0.175, 0.93)], 'ped_pants', segs=12, sy=0.66),
         cyl('pb_neck', 0.055, 0.06, 0.1, (0, 0, 1.48), M('ped_skin'), verts=8),
         ell('pb_head', (0.105, 0.12, 0.135), (0, -0.01, 1.62), M('ped_skin'), segs=12, rings=8),
         ell('pb_jaw', (0.085, 0.09, 0.06), (0, -0.03, 1.55), M('ped_skin'), segs=10, rings=5),
         ell('pb_hair', (0.115, 0.13, 0.1), (0, 0.015, 1.67), M('ped_hair'), segs=12, rings=6, cut_below=-0.25),
         ell('pb_nose', (0.02, 0.028, 0.03), (0, -0.13, 1.6), M('ped_skin'), segs=6, rings=4),
         # left arm hangs by the side
         cyl('pb_uarm', 0.055, 0.048, 0.32, (-0.25, 0, 1.24), M('ped_cloth'), verts=8, rot=(0, 0.1, 0)),
         cyl('pb_farm', 0.045, 0.04, 0.28, (-0.275, -0.01, 0.95), M('ped_skin'), verts=8, rot=(0, 0.06, 0)),
         ell('pb_hand', (0.042, 0.03, 0.06), (-0.285, -0.01, 0.78), M('ped_skin'), segs=8, rings=5)]
    for s in (-1, 1):
        p.append(ell(f'pb_eye{s}', (0.016, 0.01, 0.02), (s * 0.04, -0.118, 1.635), M('black'), segs=6, rings=4))
        p.append(ell(f'pb_ear{s}', (0.018, 0.026, 0.036), (s * 0.103, 0.0, 1.62), M('ped_skin'), segs=6, rings=4))
    return finish('ped_body', p)


def ped_leg():
    """One leg, origin at the hip, hanging down to the ground (0.88 m)."""
    p = [_lathe('pl_leg', [(0.06, -0.8), (0.058, -0.6), (0.068, -0.42), (0.072, -0.4), (0.085, -0.15), (0.09, -0.02), (0.07, 0.03)], 'ped_pants', segs=8),
         ell('pl_shoe', (0.065, 0.135, 0.055), (0, -0.045, -0.83), M('ped_shoe'), segs=10, rings=6, cut_below=-0.45)]
    return finish('ped_leg', p)


def ped_arm():
    """Right arm, origin at the shoulder, hanging down; the game swings it or waves it."""
    p = [cyl('pa_uarm', 0.055, 0.048, 0.32, (0, 0, -0.14), M('ped_cloth'), verts=8),
         cyl('pa_farm', 0.045, 0.04, 0.28, (0, -0.005, -0.43), M('ped_skin'), verts=8),
         ell('pa_hand', (0.042, 0.03, 0.06), (0, -0.01, -0.6), M('ped_skin'), segs=8, rings=5)]
    return finish('ped_arm', p)


def bus():
    """Red double-decker bus, 10 m long, facing -Y."""
    p = [box('bu_body', (2.5, 10, 3.9), (0, 0, 2.35), 'bus_red', bevel=0.18),
         box('bu_win1', (2.54, 8.6, 0.9), (0, 0.3, 1.95), 'win_dark'),
         box('bu_win2', (2.54, 9.4, 0.9), (0, 0.1, 3.45), 'win_dark'),
         box('bu_band', (2.56, 10.02, 0.22), (0, 0, 2.72), 'white'),
         box('bu_screen', (2.2, 0.06, 0.9), (0, -5.0, 1.95), 'win_dark'),
         box('bu_dest', (1.6, 0.08, 0.32), (0, -5.02, 3.0), 'lamp'),
         box('bu_roof', (2.3, 9.6, 0.12), (0, 0, 4.32), 'white')]
    for sx in (-1, 1):
        for sy in (-3.4, 3.2):
            p.append(cyl(f'bu_wh{sx}{sy}', 0.55, 0.55, 0.35, (sx * 1.15, sy, 0.55), M('tyre'), verts=12, rot=(0, PI / 2, 0), smooth=False))
        p.append(box(f'bu_head{sx}', (0.36, 0.1, 0.22), (sx * 0.85, -5.02, 0.9), 'lamp'))
        p.append(box(f'bu_tail{sx}', (0.3, 0.1, 0.4), (sx * 1.0, 5.02, 1.0), 'tail'))
    return finish('bus', p)


def street_lamp():
    """Street lamp, 6.5 m, the arm reaching out over the road (towards -Y)."""
    p = [cyl('sl_base', 0.22, 0.18, 0.5, (0, 0, 0.25), M('dark'), verts=8),
         cyl('sl_pole', 0.09, 0.07, 6.3, (0, 0, 3.4), M('dark'), verts=8),
         box('sl_arm', (0.1, 1.6, 0.1), (0, -0.75, 6.45), 'dark'),
         box('sl_head', (0.42, 0.7, 0.18), (0, -1.5, 6.38), 'dark', bevel=0.05),
         box('sl_light', (0.34, 0.6, 0.04), (0, -1.5, 6.27), 'streetlight')]
    return finish('street_lamp', p)


def fountain():
    """City plaza fountain: round basin, two tiers, water."""
    p = [cyl('fo_basin', 5.2, 5.2, 0.7, (0, 0, 0.35), M('stone'), verts=24, smooth=False),
         cyl('fo_rim', 5.5, 5.5, 0.18, (0, 0, 0.79), M('white'), verts=24, smooth=False),
         cyl('fo_water', 4.9, 4.9, 0.1, (0, 0, 0.66), M('water_f'), verts=24, smooth=False),
         cyl('fo_col', 0.6, 0.45, 2.2, (0, 0, 1.6), M('stone'), verts=12, smooth=False),
         cyl('fo_bowl', 1.2, 2.2, 0.5, (0, 0, 2.7), M('white'), verts=16, smooth=False),
         cyl('fo_bwater', 2.0, 2.0, 0.08, (0, 0, 2.92), M('water_f'), verts=16, smooth=False),
         cyl('fo_col2', 0.3, 0.22, 1.3, (0, 0, 3.55), M('stone'), verts=10, smooth=False),
         cyl('fo_bowl2', 0.5, 1.0, 0.3, (0, 0, 4.3), M('white'), verts=12, smooth=False),
         cyl('fo_jet', 0.18, 0.05, 1.6, (0, 0, 5.2), M('water_f'), verts=8)]
    for k in range(8):
        a = k * PI / 4
        p.append(cyl(f'fo_spout{k}', 0.12, 0.04, 1.4, (math.cos(a) * 1.7, math.sin(a) * 1.7, 2.0), M('water_f'), verts=6,
                     rot=(math.sin(a) * 0.5, -math.cos(a) * 0.5, 0)))
    return finish('fountain', p)


def bench():
    p = [box('be_seat', (1.8, 0.5, 0.08), (0, 0, 0.45), 'deck_wood'),
         box('be_back', (1.8, 0.08, 0.4), (0, 0.24, 0.75), 'deck_wood', rot=(0.15, 0, 0))]
    for x in (-0.75, 0.75):
        p.append(box(f'be_leg{x}', (0.08, 0.5, 0.45), (x, 0, 0.22), 'dark'))
    return finish('bench', p)


# ======================================================================= city life (Version 14)
def shop_front():
    """Ground-floor shop, 6 m wide, 3.2 m deep, 4.4 m tall. Origin = front bottom centre; the shop
    window faces -Y (game +Z) and the block reaches back into the tower above it. The game tints the
    awning per shop and lays the shop's name on the sign board."""
    W, D, H = 6.0, 3.2, 4.4
    p = [box('sf_block', (W, D, H), (0, D / 2, H / 2), 'concrete'),
         box('sf_base', (W + 0.04, 0.12, 0.35), (0, -0.04, 0.175), 'dark'),
         box('sf_win', (3.6, 0.1, 2.3), (-0.9, -0.02, 1.55), 'shop_glass'),
         box('sf_door', (1.1, 0.1, 2.5), (1.95, -0.02, 1.25), 'shop_glass'),
         box('sf_sign', (5.6, 0.14, 0.75), (0, -0.07, 3.9), 'sign_board'),
         box('sf_awn', (5.7, 1.5, 0.1), (0, -0.7, 3.12), 'awning', rot=(-0.38, 0, 0)),
         box('sf_awnlip', (5.7, 0.06, 0.3), (0, -1.42, 2.72), 'awning')]
    for x in (-2.75, 0.9, 2.55):
        p.append(box(f'sf_mull{x}', (0.12, 0.14, 2.6), (x, -0.05, 1.3), 'white'))
    p.append(box('sf_sill', (3.8, 0.3, 0.12), (-0.9, -0.1, 0.38), 'white'))
    return finish('shop_front', p)


def traffic_light():
    """Traffic light on a pole by the kerb; the lamps face -Y. The game tints each lamp on or off."""
    p = [cyl('tl_pole', 0.08, 0.08, 3.4, (0, 0, 1.7), M('dark'), verts=6, smooth=False),
         box('tl_box', (0.42, 0.3, 1.2), (0, 0, 3.6), 'dark'),
         box('tl_back', (0.6, 0.04, 1.4), (0, 0.17, 3.6), 'black')]
    for i, (m, z) in enumerate((('tl_red', 4.0), ('tl_amber', 3.6), ('tl_green', 3.2))):
        p.append(cyl(f'tl_l{i}', 0.13, 0.13, 0.06, (0, -0.16, z), M(m), verts=8, rot=(PI / 2, 0, 0), smooth=False))
    p.append(box('tl_btn', (0.16, 0.12, 0.24), (0, -0.1, 1.1), 'yellow'))
    return finish('traffic_light', p)


def bus_stop():
    """Bus shelter 3.2 m long, glass back, red roof, bench and a stop sign; open side faces -Y (the road)."""
    p = [box('bs_roof', (3.4, 1.5, 0.12), (0, 0.1, 2.5), 'bus_red'),
         box('bs_back', (3.2, 0.06, 1.9), (0, 0.75, 1.35), 'win_sky'),
         box('bs_side', (0.06, 1.3, 1.9), (-1.6, 0.1, 1.35), 'win_sky'),
         box('bs_bench', (2.2, 0.4, 0.07), (0.2, 0.5, 0.48), 'deck_wood'),
         box('bs_ad', (0.05, 1.1, 1.6), (1.62, 0.1, 1.3), 'lamp')]
    for x in (-1.6, 1.6):
        for y in (-0.55, 0.75):
            p.append(cyl(f'bs_post{x}{y}', 0.04, 0.04, 2.5, (x, y, 1.25), M('dark'), verts=6))
    p.append(cyl('bs_signpole', 0.05, 0.05, 2.8, (2.2, -0.4, 1.4), M('grey'), verts=6))
    p.append(cyl('bs_sign', 0.32, 0.32, 0.06, (2.2, -0.4, 2.85), M('bus_red'), verts=14, rot=(PI / 2, 0, 0), smooth=False))
    p.append(box('bs_signbar', (0.5, 0.08, 0.1), (2.2, -0.44, 2.85), 'white'))
    return finish('bus_stop', p)


def post_box():
    p = [cyl('pb_body', 0.28, 0.28, 1.25, (0, 0, 0.625), M('red'), verts=14, smooth=False),
         ell('pb_cap', (0.32, 0.32, 0.18), (0, 0, 1.25), M('red'), segs=14, rings=6, cut_below=0.0),
         box('pb_slot', (0.3, 0.05, 0.05), (0, -0.28, 1.0), 'black'),
         box('pb_plate', (0.22, 0.04, 0.16), (0, -0.28, 0.78), 'white'),
         cyl('pb_foot', 0.32, 0.32, 0.1, (0, 0, 0.05), M('dark'), verts=14, smooth=False)]
    return finish('post_box', p)


def litter_bin():
    p = [cyl('lb_body', 0.26, 0.22, 0.9, (0, 0, 0.45), M('green'), verts=12, smooth=False),
         cyl('lb_lid', 0.29, 0.29, 0.08, (0, 0, 0.94), M('dark'), verts=12, smooth=False),
         box('lb_band', (0.56, 0.56, 0.08), (0, 0, 0.7), 'yellow', top=(0.95, 0.95))]
    return finish('litter_bin', p)


def bollard():
    p = [cyl('bo_post', 0.12, 0.12, 0.85, (0, 0, 0.425), M('dark'), verts=10, smooth=False),
         ell('bo_cap', (0.13, 0.13, 0.08), (0, 0, 0.85), M('dark'), segs=10, rings=4, cut_below=0.0),
         cyl('bo_band', 0.125, 0.125, 0.1, (0, 0, 0.7), M('white'), verts=10, smooth=False)]
    return finish('bollard', p)


def market_stall():
    """Plaza market stall 3 m wide: table of fruit crates and a canopy the game tints."""
    p = [box('ms_table', (2.8, 1.2, 0.08), (0, 0, 0.9), 'deck_wood'),
         box('ms_front', (2.8, 0.06, 0.85), (0, -0.6, 0.45), 'awning'),
         box('ms_canopy', (3.2, 1.9, 0.08), (0, 0.1, 2.45), 'awning', rot=(-0.2, 0, 0))]
    for x in (-1.4, 1.4):
        for y in (-0.6, 0.6):
            p.append(cyl(f'ms_pole{x}{y}', 0.04, 0.04, 2.5, (x, y, 1.25), M('dark'), verts=6))
    rnd = random.Random(3)
    for i, m in enumerate(('fruit_o', 'fruit_g', 'fruit_r', 'fruit_o')):
        x = -1.05 + i * 0.7
        p.append(box(f'ms_crate{i}', (0.6, 0.5, 0.22), (x, -0.15, 1.05), 'plank'))
        for k in range(5):
            p.append(ell(f'ms_f{i}{k}', (0.09, 0.09, 0.09), (x - 0.18 + (k % 3) * 0.18, -0.25 + (k // 3) * 0.2, 1.2 + rnd.random() * 0.03), M(m), segs=6, rings=4))
    return finish('market_stall', p)


def roof_tank():
    """Old wooden water tank on legs, 4.5 m tall."""
    p = [cyl('rt_tank', 1.5, 1.5, 2.4, (0, 0, 2.6), M('plank'), verts=14, smooth=False),
         ell('rt_cap', (1.6, 1.6, 0.8), (0, 0, 3.8), M('dark'), segs=14, rings=5, cut_below=0.0)]
    for i in range(3):
        p.append(cyl(f'rt_hoop{i}', 1.53, 1.53, 0.08, (0, 0, 1.7 + i * 0.9), M('dark'), verts=14, smooth=False))
    for sx in (-1, 1):
        for sy in (-1, 1):
            p.append(box(f'rt_leg{sx}{sy}', (0.16, 0.16, 1.4), (sx * 0.9, sy * 0.9, 0.7), 'dark'))
    return finish('roof_tank', p)


def roof_aerial():
    p = [cyl('ra_mast', 0.07, 0.04, 9, (0, 0, 4.5), M('grey'), verts=6)]
    for i, (z, w) in enumerate(((5, 2.2), (6.6, 1.6), (8.0, 1.0))):
        p.append(box(f'ra_bar{i}', (w, 0.05, 0.05), (0, 0, z), 'grey'))
    p.append(ell('ra_dish', (0.7, 0.7, 0.25), (0.5, 0, 2.2), M('white'), segs=10, rings=5, cut_below=0.0, rot=(0, 1.2, 0)))
    p.append(box('ra_foot', (0.8, 0.8, 0.2), (0, 0, 0.1), 'dark'))
    return finish('roof_aerial', p)


def roof_solar():
    p = []
    for i in range(3):
        y = -2.2 + i * 2.2
        p.append(box(f'rs_panel{i}', (5, 1.6, 0.08), (0, y, 0.8), 'solar', rot=(0.5, 0, 0)))
        p.append(box(f'rs_leg{i}', (4.6, 0.1, 0.6), (0, y + 0.55, 0.3), 'grey'))
    return finish('roof_solar', p)


def roof_garden():
    p = [box('rg_bed', (6, 4, 0.5), (0, 0, 0.25), 'plank'),
         box('rg_soil', (5.7, 3.7, 0.1), (0, 0, 0.5), 'soil')]
    rnd = random.Random(8)
    for k in range(7):
        x, y = rnd.uniform(-2.4, 2.4), rnd.uniform(-1.4, 1.4)
        p.append(ell(f'rg_bush{k}', (0.5, 0.5, 0.45), (x, y, 0.85), M('leaf2' if k % 2 else 'leaf'), segs=8, rings=5))
    for k in range(4):
        p.append(ell(f'rg_fl{k}', (0.12, 0.12, 0.12), (-2 + k * 1.3, -1.6, 0.68), M(('red', 'yellow', 'orange', 'white')[k]), segs=6, rings=4))
    return finish('roof_garden', p)


def roof_ac():
    p = []
    for i in range(2):
        x = -1.1 + i * 2.2
        p.append(box(f'rc_unit{i}', (1.8, 1.8, 1.1), (x, 0, 0.55), 'concrete', bevel=0.05))
        p.append(cyl(f'rc_fan{i}', 0.7, 0.7, 0.06, (x, 0, 1.12), M('dark'), verts=12, smooth=False))
        p.append(box(f'rc_blade{i}', (1.2, 0.18, 0.04), (x, 0, 1.17), 'grey', rot=(0, 0, 0.4 + i)))
    return finish('roof_ac', p)


def pigeon():
    """Pigeon, 0.32 m long, facing -Y; wings folded (the game adds flapping wings when it flies)."""
    p = [ell('pg_body', (0.09, 0.16, 0.09), (0, 0.02, 0.16), M('pigeon'), segs=8, rings=6),
         ell('pg_neck', (0.06, 0.06, 0.07), (0, -0.1, 0.24), M('pigeon_neck'), segs=8, rings=5),
         ell('pg_head', (0.045, 0.05, 0.045), (0, -0.14, 0.3), M('pigeon'), segs=8, rings=5),
         ell('pg_beak', (0.015, 0.03, 0.015), (0, -0.19, 0.29), M('beak'), segs=5, rings=3),
         box('pg_tail', (0.1, 0.12, 0.03), (0, 0.19, 0.15), 'gullwing', rot=(0.3, 0, 0))]
    for s in (-1, 1):
        p.append(cyl(f'pg_leg{s}', 0.01, 0.01, 0.08, (s * 0.03, 0, 0.04), M('beak'), verts=4))
    return finish('pigeon', p)


def pigeon_wing():
    """One wing, origin at the shoulder, spread out along +X."""
    p = [box('pw_wing', (0.2, 0.12, 0.02), (0.1, 0.02, 0), 'gullwing', top=(0.6, 0.8))]
    return finish('pigeon_wing', p)


def balloon():
    p = [ell('bl_ball', (0.32, 0.32, 0.4), (0, 0, 1.4), M('balloon'), segs=12, rings=8),
         ell('bl_knot', (0.05, 0.05, 0.05), (0, 0, 0.98), M('balloon'), segs=6, rings=4),
         cyl('bl_string', 0.006, 0.006, 0.95, (0, 0, 0.5), M('white'), verts=4)]
    return finish('balloon', p)


def flagpole():
    p = [cyl('fp_pole', 0.07, 0.05, 9, (0, 0, 4.5), M('white'), verts=8),
         ell('fp_ball', (0.14, 0.14, 0.14), (0, 0, 9.05), M('yellow'), segs=8, rings=5),
         cyl('fp_foot', 0.3, 0.3, 0.3, (0, 0, 0.15), M('dark'), verts=10, smooth=False)]
    return finish('flagpole', p)


def big_screen():
    """Plaza screen frame, 16 x 9 m picture; the game puts the moving picture in front at y -0.35."""
    p = [box('bsc_frame', (17, 0.6, 10), (0, 0.1, 0), 'screen_frame', bevel=0.2),
         box('bsc_trim', (17.3, 0.3, 0.4), (0, -0.15, 5.1), 'red'),
         box('bsc_trim2', (17.3, 0.3, 0.4), (0, -0.15, -5.1), 'red')]
    for x in (-6, 6):
        p.append(box(f'bsc_arm{x}', (0.5, 1.6, 0.5), (x, 0.9, 3.5), 'dark'))
        p.append(box(f'bsc_arm2{x}', (0.5, 1.6, 0.5), (x, 0.9, -3.5), 'dark'))
    for x in (-7.8, 7.8):
        p.append(box(f'bsc_spk{x}', (1.0, 0.5, 2.2), (x * 1.13, -0.1, -3.5), 'black'))
    return finish('big_screen', p)


def street_vent():
    p = [cyl('sv_ring', 0.75, 0.75, 0.06, (0, 0, 0.03), M('dark'), verts=14, smooth=False)]
    for i in range(5):
        p.append(box(f'sv_slot{i}', (1.1, 0.08, 0.03), (0, -0.4 + i * 0.2, 0.07), 'black'))
    return finish('street_vent', p)


def _brick_building(name, H, wall, win, trim, roof):
    W = 22.0
    p = [box(f'{name}_body', (W, W, H), (0, 0, H / 2), wall),
         box(f'{name}_parapet', (W + 0.5, W + 0.5, 0.9), (0, 0, H + 0.45), trim),
         box(f'{name}_roof', (W - 0.4, W - 0.4, 0.2), (0, 0, H + 0.1), 'grey'),
         box(f'{name}_plinth', (W + 0.2, W + 0.2, 0.6), (0, 0, 0.3), 'dark')]
    floors = int((H - 5) // 3.4)
    for f in range(floors):
        z = 6.2 + f * 3.4
        p.append(box(f'{name}_cor{f}', (W + 0.24, W + 0.24, 0.18), (0, 0, z - 1.0), trim))
        for side in range(4):
            for k in range(5):
                u = -8 + k * 4
                if side == 0:   loc, sz = (u, -W / 2 - 0.04, z), (1.6, 0.1, 1.9)
                elif side == 1: loc, sz = (u, W / 2 + 0.04, z), (1.6, 0.1, 1.9)
                elif side == 2: loc, sz = (-W / 2 - 0.04, u, z), (0.1, 1.6, 1.9)
                else:           loc, sz = (W / 2 + 0.04, u, z), (0.1, 1.6, 1.9)
                p.append(box(f'{name}_w{f}{side}{k}', sz, loc, win))
    # chimney and roof door hut
    p.append(box(f'{name}_chim', (1.2, 1.2, 2.4), (7.5, 7.5, H + 1.2), wall))
    p.append(box(f'{name}_hut', (3, 3, 2.6), (-7, 7, H + 1.3), trim))
    return finish(name, p, roof=[0, H + 0.2, 0])


def brick_a():
    return _brick_building('brick_a', 19.6, 'brick', 'win_lemon', 'mortar', 'grey')


def brick_b():
    """Painted block (the game tints the paint per building)."""
    return _brick_building('brick_b', 16.2, 'paint', 'win_dark', 'white', 'grey')


for fn in (hangar, tower_glass_tall, tower_stepped, tower_round, tower_twist, tower_mid_a, tower_mid_b,
           tower_low_a, tower_low_b, bridge, lighthouse, boat_fish, boat_ferry, boat_sail, boat_speed,
           car, van, gull, palm, round_tree, pine, rock, turbine, crane, range_platform,
           cargo_ship, carrier, airliner, rock_arch, rope_bridge,
           ped_body, ped_leg, ped_arm, bus, street_lamp, fountain, bench,
           shop_front, traffic_light, bus_stop, post_box, litter_bin, bollard, market_stall, roof_tank, roof_aerial,
           roof_solar, roof_garden, roof_ac, pigeon, pigeon_wing, balloon, flagpole, big_screen, street_vent, brick_a, brick_b):
    fn()
    print('built', fn.__name__)

# lay props out in a row in the .blend for viewing; export from the origin
path = os.path.join(MODEL_DIR, 'world_props.glb')
os.makedirs(MODEL_DIR, exist_ok=True)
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
    x += max(o.dimensions.x, 10) + 8
save_blend(os.path.join(BLEND_DIR, 'world_props.blend'))
tris = sum(sum(len(p.vertices) - 2 for p in o.data.polygons) for o in OUT)
for o in OUT[-6:]:
    print(o.name, sum(len(p.vertices) - 2 for p in o.data.polygons))
print('exported', path, len(OUT), 'props', tris, 'tris', os.path.getsize(path) // 1024, 'KB')

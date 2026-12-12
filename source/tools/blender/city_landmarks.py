"""Rocket Ronnie's Adventures, Version 22: Harbour City landmarks, modelled in Blender.

Big, easy-to-spot places for the three-times-bigger city: the Sky Needle observation tower,
the stadium, a Ferris wheel (stand, wheel and cabin are separate so the game can turn the
wheel and keep the cabins hanging upright), the Rocket monument and the glass Garden Dome.

Same conventions as world_props.py: one joined object per prop at the origin (base centre on
the ground), SF_W_<name> materials the game turns into toon materials ("win_" gets a window
texture, "glow"/"lamp"/"redlight" glow), custom props exported as glTF extras in game axes.
Normals are left out to save space (the game rebuilds them flat).
  roof = [x, y, z]   a flat spot to land on (Sky Needle deck, stadium pitch)

    /home/user/bvenv/bin/python tools/blender/city_landmarks.py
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
    'wall': '#eef1f5', 'red': '#d8282e', 'navy': '#1d2b6b', 'orange': '#ff8514', 'yellow': '#ffd23a',
    'dark': '#2b2f3a', 'grey': '#7b8292', 'concrete': '#b9bcc2', 'white': '#ffffff', 'glow': '#40f2ff',
    'lamp': '#fff3a0', 'redlight': '#ff3030', 'grass': '#5cae4a', 'win_glass': '#7fb3e6', 'win_sky': '#9fc8ec',
    'deck_grey': '#5d6470', 'stone': '#d9cbb0', 'cont_blue': '#2f6fb8', 'cont_teal': '#2aa6a0',
    'cont_orange': '#e8832a', 'leaf': '#2f9e4a', 'trunk': '#8a5a33', 'black': '#1a1c22',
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
    if name in ('glow', 'lamp', 'redlight'):
        b.inputs['Emission Color'].default_value = (*lin, 1.0)
        b.inputs['Emission Strength'].default_value = 3.0
    m.diffuse_color = (*lin, 1.0)
    return m


def box(name, size, loc, m, **kw):
    kw.setdefault('bevel', 0.0)
    return tbox(name, size, loc, M(m), **kw)


def C(name, r1, r2, depth, z, m, verts=16, x=0.0, y=0.0, rot=(0, 0, 0)):
    """cylinder/cone standing on z (bottom at z)"""
    return cyl(name, r1, r2, depth, (x, y, z + depth / 2), M(m), verts=verts, rot=rot, smooth=False)


def poly(name, verts, faces, m):
    me = bpy.data.meshes.new(name)
    me.from_pydata(verts, [], faces)
    me.update()
    ob = bpy.data.objects.new(name, me)
    bpy.context.collection.objects.link(ob)
    ob.data.materials.append(M(m))
    return ob


def beam(name, a, b, r, m, verts=6):
    """a straight round beam from point a to point b"""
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


# ======================================================================= Sky Needle
def sky_needle():
    p = [C('sn_plaza', 22, 22, 0.6, 0, 'concrete', 24), C('sn_plaza_rim', 22.4, 22.4, 0.3, 0, 'stone', 24),
         C('sn_core', 4.6, 3.0, 112, 0.6, 'wall', 12), C('sn_lobby', 8, 8, 5, 0.6, 'win_glass', 12),
         C('sn_lobby_roof', 8.6, 8.6, 0.6, 5.6, 'red', 12)]
    # three curved legs that lean in towards the core, tied by two rings
    for k in range(3):
        a = k * 2 * PI / 3 + PI / 2
        pts = [(math.cos(a) * r, math.sin(a) * r, z) for r, z in ((15, 0.6), (11, 30), (7.5, 62), (5, 92), (3.6, 110))]
        for i in range(len(pts) - 1):
            p.append(beam(f'sn_leg{k}_{i}', pts[i], pts[i + 1], 1.5 - i * 0.18, 'white', 5))
        p.append(box(f'sn_foot{k}', (4, 4, 1.4), (pts[0][0], pts[0][1], 1.3), 'grey'))
    p.append(torus('sn_ring1', 11.2, 0.55, (0, 0, 30), M('red'), maj=24, mn=6))
    p.append(torus('sn_ring2', 7.6, 0.45, (0, 0, 62), M('red'), maj=20, mn=6))
    # the pod: saucer underside, a ring of windows, a red top and a flat deck to land on
    p += [C('sn_pod_under', 6, 17, 6, 110, 'white', 28), C('sn_pod_win', 17, 17, 4.2, 116, 'win_glass', 28),
          C('sn_pod_band', 17.4, 17.4, 0.5, 115.9, 'red', 28), C('sn_pod_top', 17.4, 12.5, 3.4, 120.2, 'red', 28),
          C('sn_deck', 12.5, 12.5, 0.35, 123.6, 'deck_grey', 24), C('sn_rail', 12.6, 12.6, 1.1, 123.95, 'white', 24),
          C('sn_rail_in', 12.1, 12.1, 1.15, 123.95, 'white', 24)]
    p.append(torus('sn_glow', 17.6, 0.32, (0, 0, 118.1), M('glow'), maj=32, mn=4))
    # the spire with the red warning light
    p += [C('sn_hut', 3.2, 3.2, 3.2, 123.9, 'white', 10), C('sn_spire', 1.4, 0.25, 26, 127.1, 'white', 8)]
    p.append(ell('sn_beacon', (0.9, 0.9, 0.9), (0, 0, 153.6), M('redlight'), segs=8, rings=6, flat=True))
    return finish('sky_needle', p, roof=[0, 124.0, 7.5])


# ======================================================================= stadium
def stadium():
    p = []
    A0, B0 = 40.0, 28.0          # inner edge of the stands (half length, half width)
    A1, B1 = 56.0, 43.0          # outer wall
    N = 36
    cols = ['cont_blue', 'cont_blue', 'cont_teal', 'cont_orange']
    for i in range(N):
        t0, t1 = i / N * 2 * PI, (i + 1) / N * 2 * PI
        def e(a, A, B):
            return (math.cos(a) * A, math.sin(a) * B)
        (x0, y0), (x1, y1) = e(t0, A0, B0), e(t1, A0, B0)
        (X0, Y0), (X1, Y1) = e(t0, A1, B1), e(t1, A1, B1)
        lo, hi = 2.2, 17.0
        v = [(x0, y0, 0), (x1, y1, 0), (X1, Y1, 0), (X0, Y0, 0),
             (x0, y0, lo), (x1, y1, lo), (X1, Y1, hi), (X0, Y0, hi)]
        f = [(0, 3, 2, 1), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)]
        side = int(((t0 + PI / N) % (2 * PI)) / (PI / 2))
        p.append(poly(f'st_seg{i}', v, f, cols[side]))
    # the pitch, its markings and the goals
    p.append(box('st_pitch', (2 * A0 + 1, 2 * B0 + 1, 0.5), (0, 0, 0.25), 'grass'))
    W, H = 30.0, 19.0
    for nm, sz, loc in (('st_l1', (2 * W, 0.35, 0.06), (0, H, 0.53)), ('st_l2', (2 * W, 0.35, 0.06), (0, -H, 0.53)),
                        ('st_l3', (0.35, 2 * H, 0.06), (W, 0, 0.53)), ('st_l4', (0.35, 2 * H, 0.06), (-W, 0, 0.53)),
                        ('st_l5', (0.35, 2 * H, 0.06), (0, 0, 0.53))):
        p.append(box(nm, sz, loc, 'white'))
    p.append(torus('st_circle', 5.5, 0.17, (0, 0, 0.53), M('white'), maj=24, mn=3))
    for s in (-1, 1):
        x = s * W
        p += [box(f'st_post{s}a', (0.25, 0.25, 2.4), (x, 3.6, 1.7), 'white'), box(f'st_post{s}b', (0.25, 0.25, 2.4), (x, -3.6, 1.7), 'white'),
              box(f'st_bar{s}', (0.25, 7.4, 0.25), (x, 0, 2.9), 'white'),
              box(f'st_box{s}', (0.3, 14, 0.06), (x - s * 5.5, 0, 0.53), 'white')]
    # four floodlight masts
    for sx in (-1, 1):
        for sy in (-1, 1):
            x, y = sx * (A1 - 4), sy * (B1 - 3)
            p += [C(f'st_mast{sx}{sy}', 0.8, 0.5, 34, 0, 'grey', 8, x=x, y=y),
                  box(f'st_lamp{sx}{sy}', (6, 1.0, 3.2), (x, y, 35), 'lamp', rot=(0, 0, math.atan2(-sy, -sx) + PI / 2)),
                  box(f'st_lampbk{sx}{sy}', (6.4, 0.5, 3.6), (x + sx * 0.6, y + sy * 0.6, 35), 'dark', rot=(0, 0, math.atan2(-sy, -sx) + PI / 2))]
    # a big scoreboard over one end
    p += [box('st_board', (0.8, 16, 7), (A1 + 1.2, 0, 21), 'dark'), box('st_board_face', (0.2, 14.6, 5.8), (A1 + 0.7, 0, 21), 'glow'),
          box('st_board_leg1', (0.6, 0.6, 18), (A1 + 1.4, 6, 9), 'grey'), box('st_board_leg2', (0.6, 0.6, 18), (A1 + 1.4, -6, 9), 'grey')]
    return finish('stadium', p, roof=[0, 0.55, 0])


# ======================================================================= Ferris wheel (hub 31 m up, wheel radius 27)
HUB = 31.0
WR = 27.0


def ferris_stand():
    p = [box('fs_deck', (22, 30, 1.0), (0, 0, 0.5), 'concrete'), box('fs_booth', (4, 5, 3), (8, -10, 2.5), 'red'),
         box('fs_booth_roof', (4.8, 5.8, 0.4), (8, -10, 4.2), 'white'), box('fs_ramp', (6, 5, 0.6), (0, -HUB + WR + 1, 1.3), 'grey')]
    for s in (-1, 1):
        x = s * 3.4
        for fy in (-1, 1):
            p.append(beam(f'fs_leg{s}{fy}', (x * 1.9, fy * 13, 1.0), (x, 0, HUB), 0.75, 'white'))
        p.append(beam(f'fs_brace{s}', (x * 1.6, -6.5, 15), (x * 1.6, 6.5, 15), 0.4, 'white'))
    p.append(cyl('fs_axle', 1.0, 1.0, 8.6, (0, 0, HUB), M('grey'), verts=10, rot=(0, PI / 2, 0), smooth=False))
    return finish('ferris_stand', p)


def ferris_wheel():
    """Centred on its hub; turns about the game's X axis."""
    p = [cyl('fw_hub', 2.6, 2.6, 3.4, (0, 0, 0), M('red'), verts=14, rot=(0, PI / 2, 0), smooth=False)]
    for s in (-1, 1):
        x = s * 1.6
        p.append(torus(f'fw_rim{s}', WR, 0.45, (x, 0, 0), M('white'), rot=(0, PI / 2, 0), maj=40, mn=4))
    for k in range(16):
        a = k / 16 * 2 * PI
        y, z = math.cos(a) * WR, math.sin(a) * WR
        for s in (-1, 1):
            p.append(beam(f'fw_spoke{k}{s}', (s * 1.4, 0, 0), (s * 1.6, y, z), 0.2, 'white', 4))
        p.append(beam(f'fw_cross{k}', (-1.6, y, z), (1.6, y, z), 0.22, 'grey', 4))
        p.append(box(f'fw_bulb{k}', (0.9, 0.9, 0.9), (0, math.cos(a + PI / 16) * (WR + 0.7), math.sin(a + PI / 16) * (WR + 0.7)), 'lamp'))
    return finish('ferris_wheel', p)


def ferris_cab():
    """A gondola hanging from its pivot (the origin)."""
    p = [beam('fc_hang', (0, 0, 0), (0, 0, -1.6), 0.14, 'grey', 4),
         C('fc_roof', 1.9, 0.5, 0.9, -2.2, 'red', 10), C('fc_body', 1.7, 1.7, 2.0, -4.3, 'win_sky', 10),
         C('fc_floor', 1.8, 1.8, 0.4, -4.6, 'yellow', 10)]
    return finish('ferris_cab', p)


# ======================================================================= Rocket monument
def rocket_monument():
    p = [C('rm_base', 18, 18, 0.5, 0, 'concrete', 24), C('rm_ring', 18.3, 18.3, 0.25, 0, 'stone', 24),
         box('rm_step', (16, 16, 1.2), (0, 0, 1.1), 'stone'), box('rm_plinth', (12, 12, 3.4), (0, 0, 3.4), 'stone'),
         box('rm_plaque', (5, 0.3, 1.6), (0, -6.1, 3.4), 'yellow')]
    z0 = 5.1
    p += [C('rm_nozzle', 2.0, 2.8, 2.4, z0, 'dark', 16), C('rm_body', 3.3, 3.3, 30, z0 + 2.4, 'white', 16),
          C('rm_band1', 3.45, 3.45, 1.6, z0 + 6, 'red', 16), C('rm_band2', 3.45, 3.45, 1.0, z0 + 25, 'red', 16),
          C('rm_nose', 3.3, 0.0, 10, z0 + 32.4, 'red', 16)]
    p.append(ell('rm_window', (1.3, 0.5, 1.3), (0, -3.1, z0 + 21), M('win_glass'), segs=12, rings=8, flat=True))
    p.append(torus('rm_window_rim', 1.35, 0.18, (0, -3.25, z0 + 21), M('yellow'), rot=(PI / 2, 0, 0), maj=14, mn=4))
    for k in range(4):
        a = k * PI / 2 + PI / 4
        ca, sa = math.cos(a), math.sin(a)
        r0 = 3.0
        v = [(ca * r0, sa * r0, z0 + 1.0), (ca * (r0 + 4.6), sa * (r0 + 4.6), z0 - 0.6), (ca * (r0 + 3.8), sa * (r0 + 3.8), z0 + 4.2), (ca * r0, sa * r0, z0 + 11)]
        nx, ny = -sa * 0.35, ca * 0.35
        vv = [(x + nx, y + ny, z) for x, y, z in v] + [(x - nx, y - ny, z) for x, y, z in v]
        f = [(0, 1, 2, 3), (7, 6, 5, 4), (0, 4, 5, 1), (1, 5, 6, 2), (2, 6, 7, 3), (3, 7, 4, 0)]
        p.append(poly(f'rm_fin{k}', vv, f, 'red'))
    # lamps round the base light the rocket up at night
    for k in range(4):
        a = k * PI / 2
        x, y = math.cos(a) * 12, math.sin(a) * 12
        p += [C(f'rm_lamppost{k}', 0.2, 0.2, 4, 0.5, 'dark', 6, x=x, y=y), ell(f'rm_lamp{k}', (0.5, 0.5, 0.5), (x, y, 4.7), M('lamp'), segs=8, rings=6, flat=True)]
    return finish('rocket_monument', p)


# ======================================================================= Garden Dome
def garden_dome():
    p = [C('gd_base', 26, 26, 1.6, 0, 'stone', 28), C('gd_path', 30, 30, 0.4, 0, 'concrete', 28)]
    p.append(ell('gd_glass', (23.5, 23.5, 21), (0, 0, 1.6), M('win_glass'), segs=20, rings=12, cut_below=0.0))
    for k in range(6):
        a = k / 6 * PI
        pts = []
        for i in range(9):
            t = i / 8 * PI
            pts.append((math.cos(a) * math.cos(t) * 23.8, math.sin(a) * math.cos(t) * 23.8, 1.6 + math.sin(t) * 21.3))
        for i in range(8):
            p.append(beam(f'gd_rib{k}_{i}', pts[i], pts[i + 1], 0.34, 'white', 4))
    p.append(torus('gd_belt', 21.2, 0.3, (0, 0, 12.5), M('white'), maj=32, mn=4))
    p += [C('gd_lantern', 3, 3, 2.4, 22.2, 'white', 10), C('gd_lantern_top', 3.3, 0.4, 2.2, 24.6, 'cont_teal', 10),
          box('gd_door', (7, 4, 6), (0, -23.5, 4.6), 'white'), box('gd_door_glass', (5, 0.3, 4.4), (0, -25.55, 4.2), 'win_sky')]
    # palms poking up round the outside
    for k in range(6):
        a = k / 6 * 2 * PI + 0.3
        x, y = math.cos(a) * 28, math.sin(a) * 28
        p.append(C(f'gd_trunk{k}', 0.4, 0.3, 7, 0.4, 'trunk', 6, x=x, y=y))
        p.append(ell(f'gd_crown{k}', (2.6, 2.6, 1.3), (x, y, 7.6), M('leaf'), segs=8, rings=5, flat=True))
    return finish('garden_dome', p)


# ======================================================================= Rocket Tower (Version 25)
def rocket_tower():
    """Ronnie's own skyscraper in the middle of the city: a tall glass shaft, a landing pad sticking
    out at 170 m with the lair door behind it, a big glowing emblem, a crown and a spire."""
    p = [box('rt_plaza', (62, 62, 0.6), (0, 0, 0.3), 'concrete'), box('rt_plaza_rim', (63, 63, 0.3), (0, 0, 0.15), 'stone'),
         box('rt_podium', (40, 40, 10), (0, 0, 5.6), 'win_glass'), box('rt_podium_roof', (41.5, 41.5, 1.0), (0, 0, 11.1), 'navy'),
         box('rt_podium_band', (40.6, 40.6, 0.8), (0, 0, 1.4), 'white'),
         box('rt_canopy', (16, 6, 0.6), (0, -23, 6.2), 'red'), box('rt_doors', (10, 0.4, 5), (0, -20.2, 3.1), 'glow')]
    # the shaft: an eight-sided glass tower that narrows as it rises, white fins on its corners
    p.append(C('rt_shaft', 15, 12, 160, 11.6, 'win_glass', 8))
    p.append(C('rt_shaft2', 12, 10.5, 40, 171.6, 'win_glass', 8))
    for k in range(8):
        a = (k + 0.5) * 2 * PI / 8
        for (r0, z0, r1, z1) in ((15.3, 11.6, 12.3, 171.6), (12.3, 171.6, 10.8, 211.6)):
            p.append(beam(f'rt_fin{k}_{z0}', (math.cos(a) * r0, math.sin(a) * r0, z0), (math.cos(a) * r1, math.sin(a) * r1, z1), 0.6, 'white', 4))
    for i, z in enumerate((51.6, 91.6, 131.6)):
        r = 15 - 3 * (z - 11.6) / 160
        p.append(C(f'rt_band{i}', r + 0.5, r + 0.5, 1.2, z, 'red', 8))
        p.append(C(f'rt_glowband{i}', r + 0.6, r + 0.6, 0.3, z + 1.3, 'glow', 8))
    # the landing pad sticks out towards the middle of town (Blender -y = game +z), with struts under it
    p += [C('rt_pad', 11, 11, 1.0, 170, 'deck_grey', 28, y=-22), C('rt_pad_edge', 11.4, 11.4, 0.5, 169.8, 'white', 28, y=-22)]
    p.append(torus('rt_pad_glow', 10.2, 0.28, (0, -22, 171.05), M('glow'), maj=32, mn=4))
    p.append(torus('rt_pad_ring', 4.5, 0.22, (0, -22, 171.05), M('yellow'), maj=24, mn=4))
    p.append(box('rt_pad_bridge', (8, 6, 1.0), (0, -12.5, 170.5), 'deck_grey'))
    for sx in (-1, 1):
        p.append(beam(f'rt_strut{sx}', (sx * 5, -11, 150), (sx * 4, -28, 169.8), 0.7, 'white', 5))
        p.append(beam(f'rt_strut_b{sx}', (sx * 6, -11, 158), (sx * 7, -20, 169.8), 0.5, 'white', 5))
    # the lair door behind the pad: a glowing frame round dark glass
    p += [box('rt_door_frame', (7, 0.6, 7), (0, -11.2, 174.6), 'glow'), box('rt_door', (5.6, 0.7, 5.8), (0, -11.35, 174.2), 'dark')]
    # a big glowing emblem high on the tower, then the crown, red top and spire with its beacon
    p += [C('rt_emblem', 6.5, 6.5, 0.8, 0, 'orange', 24, y=-10.6, rot=(PI / 2, 0, 0)),
          torus('rt_emblem_ring', 6.6, 0.45, (0, -11.1, 196), M('glow'), maj=28, mn=4, rot=(PI / 2, 0, 0)),
          box('rt_emblem_bolt', (1.6, 0.6, 7.5), (0, -11.3, 196), 'white', rot=(0, 0.45, 0))]
    p[-3].location.z = 196
    p += [C('rt_crown', 10.5, 7.5, 14, 211.6, 'win_sky', 8), C('rt_crown_top', 8, 6, 2.5, 225.6, 'red', 8),
          C('rt_crown_glow', 10.8, 10.8, 0.5, 211.4, 'glow', 8), C('rt_spire', 2.2, 0.3, 34, 228.1, 'white', 8)]
    p.append(ell('rt_beacon', (1.0, 1.0, 1.0), (0, 0, 262.6), M('redlight'), segs=8, rings=6, flat=True))
    return finish('rocket_tower', p, roof=[0, 171.0, 22.0])


for fn in (sky_needle, stadium, ferris_stand, ferris_wheel, ferris_cab, rocket_monument, garden_dome, rocket_tower):
    fn()
    print('built', fn.__name__)

path = os.path.join(MODEL_DIR, 'city_landmarks.glb')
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

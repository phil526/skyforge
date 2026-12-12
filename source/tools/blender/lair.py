"""Rocket Ronnie's Adventures, Version 26: the Rocket Tower lair, modelled in Blender.

A walkable hideout at the top of the Rocket Tower: the Atrium (holo mission table), the Machine Hall
(suit bay, fabricators, conveyor, lift, launch door), the Lounge (sofa, TV, arcade machines, jukebox,
kitchen), Ronnie's Room, the Trophy Room and the Training Deck control room (glass wall onto the
hologram deck). The floor plan comes from assets/models/lair_layout.json, which the game reads too.

Exports assets/models/lair_props.glb:
  lr_shell       floors, walls (doorways and window openings cut), ceilings and light panels, in place
  lr_<thing>     furniture, each at the origin facing game +Z (the game places them from the layout)
Same conventions as workshop_props.py, with SF_L_<name> materials: they become comic toon materials, the light
materials glow; "glass" turns see-through. Custom props: screen = [x, y, z, w, h, tiltX, rotY].

    /home/user/bvenv/bin/python tools/blender/lair.py
"""
import json
import math
import os
import sys

import bpy

sys.path.insert(0, os.path.dirname(__file__))
from sf_common import MODEL_DIR, cyl, ell, join, reset_scene, tbox, torus  # noqa: E402

PI = math.pi
reset_scene()
HERE = os.path.dirname(__file__)
L = json.load(open(os.path.join(HERE, '..', '..', 'assets', 'models', 'lair_layout.json')))

COL = {
    'wall': '#e6ebf2', 'wall2': '#c3ccd9', 'trim': '#2b3140', 'navy': '#1d2b6b', 'orange': '#ff8514', 'red': '#d8282e',
    'yellow': '#ffc21a', 'black': '#17191f', 'steel': '#8a92a3', 'dsteel': '#3b404d', 'white': '#f4f4f6',
    'tile': '#3a4152', 'tile2': '#2c3241', 'concrete': '#6f7684', 'wood': '#b07a48', 'wood2': '#8a5a33',
    'carpet': '#3d6fb5', 'navyfloor': '#22305e', 'dark': '#20242e', 'ceiling': '#d5dbe5', 'fabric': '#c8382e',
    'fabric2': '#2f5fb0', 'cushion': '#ffd23a', 'rug': '#efe3c8', 'leaf': '#3aa14e', 'leaf2': '#2a7d3c',
    'pot': '#eceff3', 'screen': '#0d1420', 'rubber': '#22242a', 'gold': '#ffcc33', 'silver': '#d8dde6',
    'bronze': '#d98a4a', 'cream': '#fff4dc', 'teal': '#2a9d9a', 'pink': '#ff6fa8', 'purple': '#7a4de0',
    'glow': '#40f2ff', 'lamp': '#fff3d0', 'red_l': '#ff3030', 'green_l': '#3dff6a', 'amber_l': '#ffb020',
    'glass': '#9fd8ff', 'win': '#a8d8ff',
}
GLOWS = ('glow', 'lamp', 'red_l', 'green_l', 'amber_l', 'win')


def hexrgb(h):
    h = h.lstrip('#')
    return tuple(int(h[i:i + 2], 16) / 255 for i in (0, 2, 4))


def M(name):
    full = 'SF_L_' + name
    m = bpy.data.materials.get(full)
    if m:
        return m
    m = bpy.data.materials.new(full)
    m.use_nodes = True
    lin = [c ** 2.2 for c in hexrgb(COL[name])]
    b = m.node_tree.nodes.get('Principled BSDF')
    b.inputs['Base Color'].default_value = (*lin, 1.0)
    b.inputs['Roughness'].default_value = 0.5
    if name in GLOWS:
        b.inputs['Emission Color'].default_value = (*lin, 1.0)
        b.inputs['Emission Strength'].default_value = 3.0
    m.diffuse_color = (*lin, 1.0)
    return m


def gl(x, y, z):
    return (x, -z, y)


def B(name, size, loc, m, bevel=0.0, ry=0.0, rx=0.0, rz=0.0, **kw):
    sx, sy, sz = size
    return tbox(name, (sx, sz, sy), gl(*loc), M(m), bevel=bevel, rot=(rx, rz, ry), **kw)


def CY(name, r1, r2, length, loc, m, axis='y', verts=12, smooth=True, bevel=0.0, sx=1.0, sy=1.0):
    rot = {'y': (0, 0, 0), 'x': (0, PI / 2, 0), 'z': (-PI / 2, 0, 0)}[axis]
    if axis == 'x':
        r1, r2 = r2, r1
    return cyl(name, r1, r2, length, gl(*loc), M(m), verts=verts, rot=rot, smooth=smooth, bevel=bevel, sx=sx, sy=sy)


def SPH(name, radii, loc, m, segs=12, rings=8, **kw):
    rx, ry, rz = radii
    return ell(name, (rx, rz, ry), gl(*loc), M(m), segs=segs, rings=rings, **kw)


def TOR(name, R, r, loc, m, axis='y', maj=24, mn=6):
    rot = {'y': (0, 0, 0), 'x': (0, PI / 2, 0), 'z': (PI / 2, 0, 0)}[axis]
    return torus(name, R, r, gl(*loc), M(m), rot=rot, maj=maj, mn=mn)


def text(name, body, size, loc, m, depth=0.02, ry=0.0):
    bpy.ops.object.text_add(location=(0, 0, 0))
    t = bpy.context.active_object
    t.data.body = body
    t.data.extrude = depth
    t.data.size = size
    t.data.align_x = 'CENTER'
    t.data.align_y = 'CENTER'
    t.data.shear = 0.18
    t.data.resolution_u = 2
    bpy.ops.object.convert(target='MESH')
    ob = bpy.context.active_object
    ob.name = name
    ob.data.materials.clear()
    ob.data.materials.append(M(m))
    ob.rotation_euler = (PI / 2, 0, ry)
    ob.location = gl(*loc)
    return ob


OUT = []


def finish(name, parts, **props):
    ob = join(name, parts)
    for k, v in props.items():
        ob[k] = v
    OUT.append(ob)
    return ob


# ============================================================================== shell
T = 0.3  # wall thickness


def wall_lines():
    """Every room edge, grouped by the line it sits on, so a wall two rooms share is built once."""
    lines = {}
    for r in L['rooms']:
        for axis, at, a0, a1 in (('z', r['z0'], r['x0'], r['x1']), ('z', r['z1'], r['x0'], r['x1']),
                                 ('x', r['x0'], r['z0'], r['z1']), ('x', r['x1'], r['z0'], r['z1'])):
            lines.setdefault((axis, at), []).append((a0, a1, r['h']))
    return lines


def piece(name, axis, at, a0, a1, y0, y1, m='wall'):
    """A wall block on a line: axis 'z' = wall at z=at running along x; axis 'x' = wall at x=at along z."""
    if a1 - a0 < 0.01 or y1 - y0 < 0.01:
        return None
    c, L_ = (a0 + a1) / 2, a1 - a0
    if axis == 'z':
        return B(name, (L_ + (T if m == 'wall' else 0), y1 - y0, T), (c, (y0 + y1) / 2, at), m)
    return B(name, (T, y1 - y0, L_ + (T if m == 'wall' else 0)), (at, (y0 + y1) / 2, c), m)


def strip(name, axis, at, a0, a1, y, hgt, m, proud=0.03):
    """A thin band on both faces of a wall (skirting, glow line)."""
    out = []
    if a1 - a0 < 0.05:
        return out
    c, L_ = (a0 + a1) / 2, a1 - a0
    for s in (-1, 1):
        off = s * (T / 2 + proud / 2)
        if axis == 'z':
            out.append(B(f'{name}{s}', (L_, hgt, proud), (c, y, at + off), m))
        else:
            out.append(B(f'{name}{s}', (proud, hgt, L_), (at + off, y, c), m))
    return out


def shell():
    p = []
    n = [0]

    def nm(s):
        n[0] += 1
        return f'{s}{n[0]}'

    # floors and ceilings
    for r in L['rooms']:
        w, d = r['x1'] - r['x0'], r['z1'] - r['z0']
        cx, cz = (r['x0'] + r['x1']) / 2, (r['z0'] + r['z1']) / 2
        p.append(B(nm('floor'), (w, 0.2, d), (cx, -0.1, cz), r['floor']))
        p.append(B(nm('ceil'), (w, 0.2, d), (cx, r['h'] + 0.1, cz), 'ceiling'))
    # floor details: atrium tiles + emblem, hall walkway lines, lounge planks
    a = next(r for r in L['rooms'] if r['id'] == 'atrium')
    for i in range(1, 10):
        x = a['x0'] + i * 2
        p.append(B(nm('tl'), (0.05, 0.012, 20), (x, 0.006, 0), 'tile2'))
        p.append(B(nm('tl'), (20, 0.012, 0.05), (0, 0.006, a['z0'] + i * 2), 'tile2'))
    p.append(CY('emb_ring', 3.2, 3.2, 0.02, (0, 0.01, 0), 'navy', verts=40, smooth=False))
    p.append(TOR('emb_glow', 3.25, 0.04, (0, 0.02, 0), 'glow', maj=48, mn=4))
    p.append(CY('emb_disc', 2.5, 2.5, 0.03, (0, 0.02, 0), 'orange', verts=40, smooth=False))
    h = next(r for r in L['rooms'] if r['id'] == 'hall')
    for z in (-6.5, 6.5):
        p.append(B(nm('hl'), (h['x1'] - h['x0'] - 2, 0.012, 0.18), ((h['x0'] + h['x1']) / 2, 0.007, z), 'yellow'))
    for k in range(10):
        p.append(B(nm('hz'), (0.5, 0.012, 1.6), (26.5 + k * 1.1 - 4, 0.007, -3.6 if k % 2 else 3.6), 'yellow', ry=0.6))
    lo = next(r for r in L['rooms'] if r['id'] == 'lounge')
    zz = lo['z0'] + 0.6
    while zz < lo['z1']:
        p.append(B(nm('pl'), (lo['x1'] - lo['x0'], 0.01, 0.025), ((lo['x0'] + lo['x1']) / 2, 0.005, zz), 'wood2'))
        zz += 0.6
    # walls
    doors = L['doors']
    wins = L['windows']
    for (axis, at), ivs in wall_lines().items():
        cuts = sorted({v for a0, a1, _ in ivs for v in (a0, a1)} |
                      {v for d in doors if d['axis'] == axis and d['at'] == at for v in (d['a0'], d['a1'])} |
                      {v for w in wins if w['axis'] == axis and w['at'] == at for v in (w['a0'], w['a1'])})
        for s0, s1 in zip(cuts, cuts[1:]):
            mid = (s0 + s1) / 2
            H = max([hh for a0, a1, hh in ivs if a0 <= mid <= a1] or [0])
            if H <= 0:
                continue
            door = next((d for d in doors if d['axis'] == axis and d['at'] == at and d['a0'] <= mid <= d['a1']), None)
            win = next((w for w in wins if w['axis'] == axis and w['at'] == at and w['a0'] <= mid <= w['a1']), None)
            if door:
                p.append(piece(nm('lintel'), axis, at, s0, s1, door['h'], H))
                # door frame: glowing posts and a header strip
                for e in (s0, s1):
                    if axis == 'z':
                        p.append(B(nm('df'), (0.16, door['h'], T + 0.12), (e, door['h'] / 2, at), 'trim'))
                        p.append(B(nm('dg'), (0.04, door['h'] - 0.2, T + 0.16), (e + (0.08 if e == s0 else -0.08), door['h'] / 2, at), 'glow'))
                    else:
                        p.append(B(nm('df'), (T + 0.12, door['h'], 0.16), (at, door['h'] / 2, e), 'trim'))
                        p.append(B(nm('dg'), (T + 0.16, door['h'] - 0.2, 0.04), (at, door['h'] / 2, e + (0.08 if e == s0 else -0.08)), 'glow'))
                if axis == 'z':
                    p.append(B(nm('dh'), (s1 - s0 + 0.3, 0.2, T + 0.12), (mid, door['h'] + 0.1, at), 'orange'))
                else:
                    p.append(B(nm('dh'), (T + 0.12, 0.2, s1 - s0 + 0.3), (at, door['h'] + 0.1, mid), 'orange'))
            elif win:
                p.append(piece(nm('sill'), axis, at, s0, s1, 0, win['y0']))
                p.append(piece(nm('head'), axis, at, s0, s1, win['y1'], H))
                p += strip(nm('sk'), axis, at, s0, s1, 0.08, 0.16, 'trim')
                # frame round the opening, mullions every ~2.6 m
                n_ = max(1, round((s1 - s0) / 2.6))
                for i in range(n_ + 1):
                    e = s0 + (s1 - s0) * i / n_
                    if axis == 'z':
                        p.append(B(nm('mu'), (0.14, win['y1'] - win['y0'], T + 0.06), (e, (win['y0'] + win['y1']) / 2, at), 'trim'))
                    else:
                        p.append(B(nm('mu'), (T + 0.06, win['y1'] - win['y0'], 0.14), (at, (win['y0'] + win['y1']) / 2, e), 'trim'))
                for y in (win['y0'], win['y1']):
                    if axis == 'z':
                        p.append(B(nm('wf'), (s1 - s0, 0.14, T + 0.1), (mid, y, at), 'trim'))
                    else:
                        p.append(B(nm('wf'), (T + 0.1, 0.14, s1 - s0), (at, y, mid), 'trim'))
                if win.get('glass'):
                    if axis == 'z':
                        p.append(B(nm('gl'), (s1 - s0, win['y1'] - win['y0'], 0.04), (mid, (win['y0'] + win['y1']) / 2, at), 'glass'))
                    else:
                        p.append(B(nm('gl'), (0.04, win['y1'] - win['y0'], s1 - s0), (at, (win['y0'] + win['y1']) / 2, mid), 'glass'))
            else:
                p.append(piece(nm('wall'), axis, at, s0, s1, 0, H))
                p += strip(nm('sk'), axis, at, s0, s1, 0.08, 0.16, 'trim')
                p += strip(nm('gs'), axis, at, s0, s1, 2.7, 0.05, 'glow', proud=0.02)
    p = [o for o in p if o]
    return finish('lr_shell', p)


# ============================================================================== furniture
def fab():
    p = [B('fb_base', (2.6, 1.0, 1.8), (0, 0.5, 0), 'dsteel', bevel=0.04),
         B('fb_band', (2.62, 0.12, 1.82), (0, 0.9, 0), 'orange'),
         B('fb_bed', (2.0, 0.06, 1.3), (0, 1.03, 0), 'glow'),
         B('fb_top', (2.6, 0.45, 1.8), (0, 2.85, 0), 'dsteel', bevel=0.04),
         B('fb_topband', (2.62, 0.08, 1.82), (0, 2.66, 0), 'yellow'),
         B('fb_lamp', (1.8, 0.04, 0.2), (0, 2.6, 0.5), 'lamp')]
    for x in (-1.25, 1.25):
        for z in (-0.85, 0.85):
            p.append(B(f'fb_post{x}{z}', (0.1, 1.6, 0.1), (x, 1.8, z), 'trim'))
    for x, w in ((-1.27, 0.02), (1.27, 0.02)):
        p.append(B(f'fb_gs{x}', (w, 1.5, 1.6), (x, 1.8, 0), 'glass'))
    p.append(B('fb_gf', (2.4, 1.5, 0.02), (0, 1.8, 0.87), 'glass'))
    p.append(B('fb_gb', (2.4, 1.5, 0.02), (0, 1.8, -0.87), 'dsteel'))
    p.append(B('fb_rail', (2.3, 0.06, 0.06), (0, 2.5, 0), 'steel'))
    p.append(B('fb_pan', (0.5, 0.7, 0.1), (1.0, 0.55, 0.92), 'black', bevel=0.02))
    for k in range(6):
        p.append(B(f'fb_btn{k}', (0.08, 0.06, 0.04), (0.86 + (k % 3) * 0.14, 0.45 + (k // 3) * 0.18, 0.98), ['red_l', 'green_l', 'amber_l'][k % 3]))
    finish('lr_fab', p)
    q = [B('fh_car', (0.4, 0.18, 0.3), (0, 0, 0), 'steel', bevel=0.02),
         CY('fh_noz', 0.03, 0.08, 0.22, (0, -0.2, 0), 'dsteel', verts=8),
         CY('fh_tip', 0.02, 0.02, 0.03, (0, -0.32, 0), 'glow', verts=8)]
    finish('lr_fab_head', q)


def conveyor():
    p = []
    Lz = 13.0
    p.append(B('cv_belt', (1.3, 0.08, Lz), (0, 0.92, 0), 'rubber'))
    for s in (-1, 1):
        p.append(B(f'cv_side{s}', (0.1, 0.25, Lz + 0.2), (s * 0.72, 0.9, 0), 'yellow', bevel=0.02))
    n = 18
    for i in range(n):
        z = -Lz / 2 + 0.4 + i * (Lz - 0.8) / (n - 1)
        p.append(CY(f'cv_rl{i}', 0.07, 0.07, 1.3, (0, 0.84, z), 'steel', axis='x', verts=6, smooth=False))
    for z in (-Lz / 2 + 0.3, -2, 2, Lz / 2 - 0.3):
        for s in (-1, 1):
            p.append(B(f'cv_leg{z}{s}', (0.1, 0.8, 0.1), (s * 0.6, 0.4, z), 'dsteel'))
    p.append(B('cv_box', (1.6, 1.4, 1.2), (0, 0.7, -Lz / 2 - 0.6), 'dsteel', bevel=0.04))
    p.append(B('cv_hood', (1.5, 0.9, 0.2), (0, 1.5, -Lz / 2 - 0.05), 'orange', bevel=0.03))
    p.append(B('cv_slot', (1.2, 0.5, 0.05), (0, 1.25, -Lz / 2 + 0.06), 'black'))
    p.append(B('cv_lamp', (0.2, 0.2, 0.2), (0.6, 2.05, -Lz / 2 - 0.6), 'amber_l'))
    finish('lr_conveyor', p)


def lift():
    p = [B('lf_frame', (3.2, 3.8, 0.4), (0, 1.9, 0), 'trim', bevel=0.03),
         B('lf_dl', (1.2, 3.1, 0.12), (-0.61, 1.6, 0.2), 'steel', bevel=0.01),
         B('lf_dr', (1.2, 3.1, 0.12), (0.61, 1.6, 0.2), 'steel', bevel=0.01),
         B('lf_st1', (1.2, 0.18, 0.13), (-0.61, 1.6, 0.21), 'orange'),
         B('lf_st2', (1.2, 0.18, 0.13), (0.61, 1.6, 0.21), 'orange'),
         B('lf_sign', (2.4, 0.5, 0.06), (0, 3.45, 0.22), 'navy'),
         B('lf_pan', (0.24, 0.5, 0.06), (1.85, 1.3, 0.05), 'black', bevel=0.02),
         CY('lf_btn', 0.06, 0.06, 0.04, (1.85, 1.4, 0.1), 'glow', axis='z', verts=12),
         CY('lf_btn2', 0.06, 0.06, 0.04, (1.85, 1.2, 0.1), 'amber_l', axis='z', verts=12)]
    finish('lr_lift', p)


def bigdoor():
    p = [B('bd_frame', (9.4, 7.6, 0.6), (0, 3.8, 0), 'trim', bevel=0.05)]
    for s in (-1, 1):
        p.append(B(f'bd_half{s}', (4.3, 6.6, 0.2), (s * 2.17, 3.3, 0.3), 'steel', bevel=0.02))
        for k in range(6):
            p.append(B(f'bd_ch{s}{k}', (0.5, 1.4, 0.02), (s * (0.6 + k * 0.7), 0.8, 0.41), 'yellow' if k % 2 else 'black', ry=0, rz=s * 0.5))
    p.append(B('bd_seam', (0.08, 6.6, 0.24), (0, 3.3, 0.32), 'glow'))
    p.append(B('bd_sign', (4.2, 0.8, 0.08), (0, 7.1, 0.34), 'orange'))
    for s in (-1, 1):
        p.append(CY(f'bd_lamp{s}', 0.18, 0.18, 0.3, (s * 4.3, 7.0, 0.4), 'red_l', axis='z', verts=12))
    finish('lr_bigdoor', p)


def holotable():
    p = [CY('ht_base', 1.3, 1.6, 0.25, (0, 0.125, 0), 'dsteel', verts=32, smooth=False),
         CY('ht_col', 0.6, 0.9, 0.55, (0, 0.52, 0), 'trim', verts=24, smooth=False),
         CY('ht_top', 1.75, 1.6, 0.18, (0, 0.88, 0), 'dsteel', verts=40, smooth=False),
         TOR('ht_rim', 1.72, 0.05, (0, 0.98, 0), 'glow', maj=48, mn=4),
         CY('ht_disc', 1.45, 1.45, 0.02, (0, 0.975, 0), 'black', verts=40, smooth=False),
         CY('ht_lens', 0.3, 0.3, 0.03, (0, 0.99, 0), 'glow', verts=20, smooth=False),
         TOR('ht_band', 1.0, 0.04, (0, 0.42, 0), 'orange', maj=32, mn=4)]
    finish('lr_holotable', p)


def plant():
    p = [CY('pt_pot', 0.38, 0.3, 0.6, (0, 0.3, 0), 'pot', verts=16, smooth=False),
         CY('pt_soil', 0.36, 0.36, 0.02, (0, 0.6, 0), 'wood2', verts=16, smooth=False),
         CY('pt_band', 0.385, 0.385, 0.07, (0, 0.5, 0), 'orange', verts=16, smooth=False)]
    for k in range(7):
        a = k * 2 * PI / 7
        r = 0.18 + 0.1 * (k % 2)
        p.append(SPH(f'pt_lf{k}', (0.16, 0.55, 0.08), (math.cos(a) * r, 1.05 + 0.15 * (k % 3), math.sin(a) * r), 'leaf' if k % 2 else 'leaf2', segs=8, rings=6))
        p[-1].rotation_euler = (math.sin(a) * 0.5, -math.cos(a) * 0.5, 0)
    finish('lr_plant', p)


def tv():
    p = [B('tv_frame', (6.4, 3.6, 0.16), (0, 2.5, 0.08), 'black', bevel=0.03),
         B('tv_rim', (6.44, 0.06, 0.18), (0, 0.72, 0.08), 'orange'),
         B('tv_cab', (4.4, 0.55, 0.55), (0, 0.275, 0.3), 'wood', bevel=0.03),
         B('tv_cabd', (4.2, 0.04, 0.02), (0, 0.3, 0.58), 'trim')]
    for x in (-1.4, 0, 1.4):
        p.append(B(f'tv_k{x}', (0.2, 0.04, 0.03), (x, 0.42, 0.58), 'steel'))
    for s in (-1, 1):
        p.append(B(f'tv_spk{s}', (0.5, 1.4, 0.4), (s * 3.6, 0.7, 0.3), 'black', bevel=0.04))
        p.append(CY(f'tv_cone{s}', 0.17, 0.17, 0.02, (s * 3.6, 0.9, 0.51), 'dsteel', axis='z', verts=16))
        p.append(CY(f'tv_cone2{s}', 0.1, 0.1, 0.02, (s * 3.6, 0.45, 0.51), 'dsteel', axis='z', verts=16))
    finish('lr_tv', p, screen=[0, 2.5, 0.17, 6.1, 3.35, 0, 0])


def sofa():
    p = [B('sf_base', (4.8, 0.42, 1.1), (0, 0.21, 0), 'fabric', bevel=0.06, segs=1),
         B('sf_back', (4.8, 0.8, 0.3), (0, 0.75, -0.42), 'fabric', bevel=0.08, segs=1),
         B('sf_armL', (0.3, 0.62, 1.1), (-2.55, 0.42, 0), 'fabric', bevel=0.08, segs=1),
         B('sf_lbase', (1.2, 0.42, 2.4), (1.8, 0.21, 1.7), 'fabric', bevel=0.06, segs=1),
         B('sf_lback', (0.3, 0.8, 3.4), (2.55, 0.75, 1.2), 'fabric', bevel=0.08, segs=1),
         B('sf_lend', (1.2, 0.62, 0.3), (1.8, 0.42, 2.95), 'fabric', bevel=0.08, segs=1)]
    for i in range(3):
        p.append(B(f'sf_cush{i}', (1.15, 0.16, 0.95), (-1.65 + i * 1.2, 0.5, 0.06), 'fabric', bevel=0.06, segs=1))
        p.append(B(f'sf_bk{i}', (1.1, 0.6, 0.18), (-1.65 + i * 1.2, 0.85, -0.22), 'fabric2', bevel=0.07, rx=-0.15, segs=1))
    p.append(B('sf_lcush', (1.1, 0.16, 2.2), (1.8, 0.5, 1.75), 'fabric', bevel=0.06, segs=1))
    p.append(B('sf_pil1', (0.5, 0.45, 0.16), (-2.1, 0.8, -0.05), 'cushion', bevel=0.08, ry=0.3, segs=1))
    p.append(B('sf_pil2', (0.16, 0.45, 0.5), (2.2, 0.8, 2.2), 'cushion', bevel=0.08, segs=1))
    for x in (-2.5, 2.5):
        p.append(CY(f'sf_ft{x}', 0.05, 0.04, 0.06, (x, 0.03, 0.4), 'wood2', verts=8))
    finish('lr_sofa', p)


def coffee():
    p = [B('ct_top', (1.3, 0.08, 2.3), (0, 0.42, 0), 'wood', bevel=0.02),
         B('ct_shelf', (1.1, 0.04, 2.0), (0, 0.15, 0), 'wood2')]
    for x in (-0.55, 0.55):
        for z in (-1.05, 1.05):
            p.append(B(f'ct_leg{x}{z}', (0.07, 0.4, 0.07), (x, 0.2, z), 'trim'))
    p.append(CY('ct_mug', 0.06, 0.06, 0.12, (0.2, 0.52, 0.5), 'red', verts=10))
    p.append(B('ct_pad', (0.5, 0.06, 0.25), (-0.15, 0.49, -0.4), 'black', bevel=0.02, ry=0.3))
    p.append(B('ct_book', (0.35, 0.05, 0.5), (0.25, 0.485, -0.6), 'fabric2'))
    finish('lr_coffee', p)


def rugs():
    finish('lr_rug', [B('rg_b', (4.6, 0.02, 3.4), (0, 0.01, 0), 'navy', bevel=0.0),
                      B('rg_i', (4.2, 0.022, 3.0), (0, 0.012, 0), 'rug'),
                      B('rg_s', (4.2, 0.024, 0.2), (0, 0.013, 0), 'orange')])
    finish('lr_rug2', [CY('r2_a', 1.9, 1.9, 0.02, (0, 0.01, 0), 'orange', verts=32, smooth=False),
                       CY('r2_b', 1.5, 1.5, 0.022, (0, 0.012, 0), 'cream', verts=32, smooth=False),
                       CY('r2_c', 0.8, 0.8, 0.024, (0, 0.013, 0), 'fabric2', verts=32, smooth=False)])


def beanbag():
    p = [SPH('bb_body', (0.62, 0.42, 0.6), (0, 0.38, 0), 'orange', segs=14, rings=10, cut_below=-0.6),
         SPH('bb_dent', (0.45, 0.12, 0.42), (0, 0.72, 0.08), 'orange', segs=12, rings=6)]
    finish('lr_beanbag', p)


def arcade():
    p = [B('ar_body', (0.8, 1.9, 0.8), (0, 0.95, 0), 'navy', bevel=0.03),
         B('ar_screenb', (0.72, 0.62, 0.1), (0, 1.38, 0.32), 'black', rx=-0.25),
         B('ar_deck', (0.82, 0.08, 0.4), (0, 1.0, 0.5), 'trim', rx=0.15),
         B('ar_kick', (0.78, 0.9, 0.06), (0, 0.45, 0.39), 'dark'),
         B('ar_coin', (0.2, 0.14, 0.03), (0, 0.6, 0.43), 'amber_l'),
         B('ar_marq', (0.8, 0.26, 0.12), (0, 1.86, 0.36), 'lamp'),
         B('ar_top', (0.84, 0.06, 0.86), (0, 1.93, 0), 'orange')]
    for s in (-1, 1):
        p.append(B(f'ar_st{s}', (0.04, 1.7, 0.1), (s * 0.41, 0.95, 0.2), 'orange'))
        p.append(B(f'ar_st2{s}', (0.04, 0.12, 0.7), (s * 0.41, 1.5, 0), 'yellow'))
    p.append(CY('ar_stick', 0.015, 0.015, 0.14, (-0.18, 1.12, 0.52), 'black', verts=6))
    p.append(SPH('ar_ball', (0.04, 0.04, 0.04), (-0.18, 1.2, 0.52), 'red', segs=8, rings=6))
    for k in range(3):
        p.append(CY(f'ar_b{k}', 0.03, 0.03, 0.03, (0.05 + k * 0.1, 1.07, 0.54), ['red', 'yellow', 'glow'][k], verts=8))
    finish('lr_arcade', p, screen=[0, 1.38, 0.38, 0.62, 0.5, -0.25, 0])


def jukebox():
    p = [B('jb_body', (1.2, 1.2, 0.8), (0, 0.6, 0), 'wood', bevel=0.04),
         CY('jb_arch', 0.6, 0.6, 0.8, (0, 1.2, 0), 'wood', axis='z', verts=24, smooth=False),
         CY('jb_glass', 0.45, 0.45, 0.82, (0, 1.2, 0), 'amber_l', axis='z', verts=24, smooth=False),
         B('jb_grill', (0.9, 0.55, 0.05), (0, 0.45, 0.41), 'dsteel'),
         B('jb_pan', (0.9, 0.25, 0.06), (0, 0.95, 0.41), 'cream')]
    p[2].scale = (1, 1, 1)
    for s in (-1, 1):
        p.append(B(f'jb_tube{s}', (0.08, 1.1, 0.08), (s * 0.56, 0.75, 0.38), 'glow'))
    for k in range(6):
        p.append(B(f'jb_k{k}', (0.08, 0.06, 0.04), (-0.3 + k * 0.12, 0.95, 0.45), ['red_l', 'green_l', 'amber_l'][k % 3]))
    finish('lr_jukebox', p)


def counter():
    p = [B('kc_body', (4.0, 0.9, 0.75), (0, 0.45, 0), 'white', bevel=0.02),
         B('kc_top', (4.1, 0.06, 0.82), (0, 0.93, 0.02), 'wood', bevel=0.01),
         B('kc_sink', (0.6, 0.02, 0.4), (-1.0, 0.965, 0.0), 'steel'),
         CY('kc_tap', 0.025, 0.025, 0.3, (-1.0, 1.1, -0.25), 'steel', verts=8),
         B('kc_toe', (4.0, 0.1, 0.05), (0, 0.05, 0.36), 'trim')]
    for k in range(4):
        p.append(B(f'kc_door{k}', (0.95, 0.75, 0.02), (-1.5 + k, 0.48, 0.38), 'wall2'))
        p.append(B(f'kc_h{k}', (0.3, 0.03, 0.03), (-1.5 + k, 0.78, 0.4), 'steel'))
    p.append(CY('kc_bowl', 0.2, 0.12, 0.1, (0.9, 1.01, 0.05), 'fabric2', verts=12))
    for k, (dx, c) in enumerate(((-0.07, 'orange'), (0.07, 'red'), (0, 'leaf'))):
        p.append(SPH(f'kc_fr{k}', (0.07, 0.07, 0.07), (0.9 + dx, 1.1 + (0.05 if k == 2 else 0), 0.05 + (0.04 if k == 2 else 0)), c, segs=8, rings=6))
    p.append(B('kc_micro', (0.6, 0.36, 0.4), (1.5, 1.14, -0.1), 'black', bevel=0.02))
    p.append(B('kc_microd', (0.38, 0.26, 0.02), (1.43, 1.14, 0.11), 'glass'))
    p.append(B('kc_shelf', (2.4, 0.05, 0.3), (-0.2, 1.9, -0.25), 'wood'))
    for k in range(5):
        p.append(CY(f'kc_jar{k}', 0.07, 0.07, 0.2, (-1.2 + k * 0.45, 2.03, -0.25), ['cushion', 'red', 'leaf', 'orange', 'glass'][k], verts=10))
    finish('lr_counter', p)


def fridge():
    p = [B('fr_body', (1.0, 2.0, 0.8), (0, 1.0, 0), 'white', bevel=0.05),
         B('fr_split', (1.01, 0.03, 0.81), (0, 1.35, 0), 'trim'),
         B('fr_h1', (0.04, 0.5, 0.05), (0.38, 1.7, 0.43), 'steel'),
         B('fr_h2', (0.04, 0.6, 0.05), (0.38, 0.95, 0.43), 'steel'),
         B('fr_dsp', (0.25, 0.15, 0.02), (-0.2, 1.5, 0.41), 'glow'),
         B('fr_stk1', (0.18, 0.18, 0.01), (-0.15, 1.0, 0.41), 'orange', ry=0.2),
         B('fr_stk2', (0.14, 0.2, 0.01), (0.1, 0.8, 0.41), 'fabric2', rz=0.3)]
    finish('lr_fridge', p)


def stool():
    p = [CY('st_seat', 0.24, 0.24, 0.08, (0, 0.74, 0), 'red', verts=16, smooth=False),
         CY('st_pole', 0.035, 0.035, 0.7, (0, 0.36, 0), 'steel', verts=8),
         TOR('st_ring', 0.18, 0.015, (0, 0.28, 0), 'steel', maj=16, mn=4),
         CY('st_base', 0.22, 0.24, 0.04, (0, 0.02, 0), 'trim', verts=16, smooth=False)]
    finish('lr_stool', p)


def floorlamp():
    p = [CY('fl_base', 0.22, 0.25, 0.05, (0, 0.025, 0), 'trim', verts=16, smooth=False),
         CY('fl_pole', 0.025, 0.025, 1.6, (0, 0.8, 0), 'steel', verts=8),
         CY('fl_shade', 0.3, 0.2, 0.35, (0, 1.75, 0), 'lamp', verts=16, smooth=False)]
    finish('lr_floorlamp', p)


def bed():
    p = [B('bd_frame', (1.9, 0.35, 2.3), (0, 0.18, 0.05), 'wood', bevel=0.03),
         B('bd_matt', (1.8, 0.22, 2.15), (0, 0.46, 0.05), 'white', bevel=0.05),
         B('bd_duvet', (1.86, 0.12, 1.55), (0, 0.6, 0.35), 'fabric2', bevel=0.05),
         B('bd_stripe', (1.88, 0.125, 0.25), (0, 0.6, 0.15), 'orange', bevel=0.02),
         B('bd_pillow', (1.2, 0.18, 0.45), (0, 0.66, -0.8), 'cream', bevel=0.08),
         B('bd_head', (2.0, 1.1, 0.12), (0, 0.6, -1.12), 'navy', bevel=0.04),
         B('bd_headg', (1.6, 0.05, 0.13), (0, 1.0, -1.1), 'glow')]
    for s in (-1, 1):
        p.append(B(f'bd_side{s}', (0.5, 0.5, 0.45), (s * 1.3, 0.25, -0.85), 'white', bevel=0.03))
    p.append(CY('bd_lampb', 0.08, 0.1, 0.05, (1.3, 0.53, -0.85), 'trim', verts=10))
    p.append(CY('bd_rocket', 0.07, 0.07, 0.3, (1.3, 0.7, -0.85), 'red', verts=10))
    p.append(CY('bd_nose', 0.07, 0.0, 0.14, (1.3, 0.92, -0.85), 'lamp', verts=10))
    finish('lr_bed', p)


def desk():
    p = [B('dk_top', (2.0, 0.06, 0.8), (0, 0.75, 0), 'white', bevel=0.02),
         B('dk_ped', (0.5, 0.72, 0.75), (0.72, 0.36, 0), 'navy', bevel=0.02),
         B('dk_leg', (0.06, 0.72, 0.7), (-0.94, 0.36, 0), 'trim'),
         B('dk_mon', (0.9, 0.55, 0.05), (0, 1.15, -0.25), 'black', bevel=0.02),
         B('dk_monst', (0.08, 0.3, 0.06), (0, 0.92, -0.28), 'trim'),
         B('dk_kb', (0.5, 0.03, 0.16), (0, 0.79, 0.12), 'dsteel'),
         CY('dk_globe', 0.12, 0.12, 0.02, (-0.75, 0.79, -0.1), 'trim', verts=10),
         SPH('dk_globes', (0.12, 0.12, 0.12), (-0.75, 0.95, -0.1), 'fabric2', segs=10, rings=8)]
    finish('lr_desk', p, screen=[0, 1.15, -0.22, 0.82, 0.47, 0, 0])


def chair():
    p = [B('ch_seat', (0.55, 0.1, 0.55), (0, 0.5, 0), 'black', bevel=0.04),
         B('ch_back', (0.5, 0.75, 0.1), (0, 0.95, 0.27), 'black', bevel=0.04),
         B('ch_stripe', (0.12, 0.7, 0.11), (0, 0.95, 0.28), 'orange'),
         CY('ch_pole', 0.03, 0.03, 0.4, (0, 0.27, 0), 'steel', verts=8)]
    for k in range(5):
        a = k * 2 * PI / 5
        p.append(B(f'ch_leg{k}', (0.06, 0.04, 0.32), (math.sin(a) * 0.15, 0.04, math.cos(a) * 0.15), 'trim', ry=a))
    finish('lr_chair', p)


def shelf():
    p = [B('sh_back', (2.1, 2.0, 0.05), (0, 1.0, -0.2), 'wood2')]
    for s in (-1, 1):
        p.append(B(f'sh_side{s}', (0.06, 2.0, 0.42), (s * 1.05, 1.0, 0), 'wood'))
    cols = ['red', 'fabric2', 'cushion', 'leaf', 'orange', 'purple', 'teal', 'pink']
    for i in range(4):
        y = 0.05 + i * 0.62
        p.append(B(f'sh_sh{i}', (2.1, 0.05, 0.42), (0, y, 0), 'wood'))
        if i == 3:
            continue
        for k in range(4):
            x = -0.75 + k * 0.5
            c = cols[(i * 4 + k) % len(cols)]
            if (i + k) % 3 == 0:  # little rocket
                p.append(CY(f'sh_r{i}{k}', 0.07, 0.07, 0.28, (x, y + 0.17, 0), c, verts=10))
                p.append(CY(f'sh_rn{i}{k}', 0.07, 0.0, 0.12, (x, y + 0.37, 0), 'white', verts=10))
            elif (i + k) % 3 == 1:
                p.append(B(f'sh_b{i}{k}', (0.24, 0.24, 0.24), (x, y + 0.15, 0), c, bevel=0.02, ry=0.3))
            else:
                for b in range(4):
                    p.append(B(f'sh_bk{i}{k}{b}', (0.06, 0.32, 0.28), (x - 0.1 + b * 0.07, y + 0.19, 0), cols[(b + k) % len(cols)]))
    finish('lr_shelf', p)


def trophyshelf():
    p = [B('ts_back', (4.1, 2.6, 0.06), (0, 1.3, -0.25), 'navy'),
         B('ts_glow', (4.1, 0.04, 0.02), (0, 2.55, -0.2), 'glow')]
    for s in (-1, 1):
        p.append(B(f'ts_side{s}', (0.08, 2.6, 0.55), (s * 2.05, 1.3, 0), 'dsteel'))
    for i in range(4):
        y = 0.05 + i * 0.8
        p.append(B(f'ts_sh{i}', (4.1, 0.06, 0.55), (0, y, 0), 'dsteel'))
        p.append(B(f'ts_lip{i}', (4.1, 0.04, 0.03), (0, y + 0.02, 0.28), 'orange'))
        if i == 3:
            continue
        for k in range(5):
            x = -1.6 + k * 0.8
            c = ['gold', 'silver', 'bronze'][(i + k) % 3]
            sc = 1.0 - 0.15 * ((i + k) % 3)
            p.append(CY(f'ts_base{i}{k}', 0.12 * sc, 0.14 * sc, 0.08, (x, y + 0.07, 0), 'trim', verts=6, smooth=False))
            p.append(CY(f'ts_stem{i}{k}', 0.03, 0.04, 0.16 * sc, (x, y + 0.11 + 0.08 * sc, 0), c, verts=6, smooth=False))
            p.append(CY(f'ts_cup{i}{k}', 0.06 * sc, 0.13 * sc, 0.2 * sc, (x, y + 0.27 + 0.1 * sc, 0), c, verts=8, smooth=False))
    finish('lr_trophyshelf', p)


def pedestal():
    p = [B('pd_col', (0.6, 1.0, 0.6), (0, 0.5, 0), 'white', bevel=0.03),
         B('pd_band', (0.62, 0.08, 0.62), (0, 0.9, 0), 'orange'),
         B('pd_top', (0.7, 0.06, 0.7), (0, 1.03, 0), 'trim'),
         B('pd_glass', (0.56, 0.6, 0.56), (0, 1.36, 0), 'glass'),
         B('pd_cap', (0.6, 0.04, 0.6), (0, 1.68, 0), 'trim'),
         B('pd_plate', (0.4, 0.14, 0.02), (0, 0.7, 0.31), 'gold')]
    finish('lr_pedestal', p)


def deckconsole():
    p = [B('dc_base', (3.2, 0.9, 0.9), (0, 0.45, 0), 'dsteel', bevel=0.04),
         B('dc_desk', (3.3, 0.1, 1.0), (0, 0.95, 0.05), 'trim', bevel=0.02, rx=-0.2),
         B('dc_band', (3.22, 0.1, 0.92), (0, 0.75, 0), 'orange'),
         B('dc_glow', (3.0, 0.03, 0.04), (0, 1.0, 0.52), 'glow'),
         B('dc_mon', (2.4, 0.9, 0.06), (0, 1.75, -0.3), 'black', bevel=0.02, rx=0.12),
         B('dc_monst', (0.3, 0.6, 0.1), (0, 1.25, -0.32), 'dsteel')]
    for k in range(10):
        p.append(B(f'dc_btn{k}', (0.1, 0.04, 0.08), (-1.3 + k * 0.29, 1.03, 0.2), ['red_l', 'green_l', 'amber_l', 'glow'][k % 4], rx=-0.2))
    p.append(CY('dc_dial', 0.14, 0.14, 0.05, (1.1, 1.06, -0.05), 'glow', verts=16))
    finish('lr_deckconsole', p, screen=[0, 1.75, -0.26, 2.3, 0.82, -0.12, 0])


def deckdoor():
    p = [B('dd_frame', (4.6, 3.8, 0.4), (0, 1.9, 0), 'trim', bevel=0.03),
         B('dd_sign', (2.2, 0.32, 0.06), (0, 3.6, -0.22), 'navy'),
         B('dd_glowL', (0.06, 3.3, 0.42), (-2.15, 1.65, 0), 'glow'),
         B('dd_glowR', (0.06, 3.3, 0.42), (2.15, 1.65, 0), 'glow')]
    finish('lr_deckdoor', p)


def bench2():
    p = [B('bn_seat', (2.3, 0.1, 0.6), (0, 0.45, 0), 'navy', bevel=0.03),
         B('bn_back', (2.3, 0.5, 0.08), (0, 0.75, -0.27), 'navy', bevel=0.03)]
    for x in (-1.0, 1.0):
        p.append(B(f'bn_leg{x}', (0.08, 0.42, 0.5), (x, 0.21, 0), 'steel'))
    finish('lr_bench2', p)


shell()
for fn in (fab, conveyor, lift, bigdoor, holotable, plant, tv, sofa, coffee, rugs, beanbag, arcade, jukebox, counter,
           fridge, stool, floorlamp, bed, desk, chair, shelf, trophyshelf, pedestal, deckconsole, deckdoor, bench2):
    fn()

path = os.path.join(MODEL_DIR, 'lair_props.glb')
bpy.ops.object.select_all(action='DESELECT')
for o in OUT:
    o.select_set(True)
bpy.ops.export_scene.gltf(
    filepath=path, export_format='GLB', use_selection=True, export_extras=True,
    export_apply=True, export_yup=True, export_texcoords=False, export_normals=True,
    export_materials='EXPORT', export_animations=False, export_cameras=False, export_lights=False,
)
tris = 0
for o in OUT:
    n = sum(len(p.vertices) - 2 for p in o.data.polygons)
    tris += n
    print(f'  {o.name:18s} {n:6d} tris')
print('exported', path, len(OUT), 'objects', tris, 'tris', os.path.getsize(path) // 1024, 'KB')

# the same normal-stripping step as workshop_props.py (the game rebuilds normals)
src = open(os.path.join(HERE, 'workshop_props.py')).read()
fn_src = src[src.index('def strip_normals'):src.index('\nstrip_normals(path)')]
ns = {'os': os}
exec(fn_src, ns)
ns['strip_normals'](path)
print('without normals', os.path.getsize(path) // 1024, 'KB')

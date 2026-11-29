"""SKYFORGE workshop (the suit lab inside the hangar), modelled in Blender.

Exports assets/models/workshop_props.glb. Objects:
  ws_shell        the hangar room in place (world coords): riveted wall panels, steel I-beam columns,
                  roof trusses, pipes with valves, cable trays, catwalk + stairs, door frame, high windows,
                  crane rails, lamp housings
  ws_rig          the suit rig in place: two lattice towers with arm rails, cross beam, overhead ring,
                  paint sprayer heads
  ws_door         one big sliding hangar door panel (the game uses two)
  ws_arm_mount / ws_arm_upper / ws_arm_fore / ws_arm_hand   robot arm pieces (pivot at each joint, pointing +Z)
  ws_rivet / ws_rivet_arm   Rivet the helper robot (face screen is added by the game)
  ws_drone        crew drone (rotors are added by the game)
  ws_crane_bridge / ws_crane_hook   overhead crane
  ws_bench, ws_chest, ws_welder, ws_console, ws_wallscreen, ws_crate, ws_barrel, ws_rack, ws_feeder,
  ws_holo, ws_dock, ws_bay, ws_vent, ws_lamp
Materials are SF_K_<name>; the game turns them into comic toon materials ("glow*", "lamp", "red", "green",
"amber", "win" shine). Custom properties (glTF extras, game axes): screen = [x, y, z, w, h, tiltX, rotY].

Game axes: x right, y up, z towards the camera. Blender: (x, -z, y).

    /home/user/bvenv/bin/python tools/blender/workshop_props.py
"""
import math
import os
import sys

import bpy

sys.path.insert(0, os.path.dirname(__file__))
from sf_common import MODEL_DIR, BLEND_DIR, cyl, ell, join, reset_scene, save_blend, tbox, torus  # noqa: E402

PI = math.pi
reset_scene()

COL = {
    'wall': '#56607a', 'wall2': '#434b60', 'seam': '#323949', 'rivet': '#9aa3b5', 'beam': '#283044', 'red': '#c9242a',
    'orange': '#ff8514', 'yellow': '#ffc21a', 'black': '#17191f', 'steel': '#8a92a3', 'dsteel': '#3b404d',
    'grate': '#2d323d', 'pipe_red': '#d23a2e', 'pipe_white': '#e4e7ee', 'pipe_yel': '#f2b21b', 'white': '#f4f4f6',
    'wood': '#b98a55', 'rubber': '#22242a', 'cable': '#1c1f26', 'screen': '#0d1420', 'navy': '#1d2b6b',
    'glow': '#40f2ff', 'lamp': '#fff3d0', 'red_l': '#ff3030', 'green_l': '#3dff6a', 'amber_l': '#ffb020',
    'win': '#a8d8ff', 'ceiling': '#2a3040', 'concrete': '#5d6473', 'teal': '#2a9d9a', 'blue': '#2f6fe0',
}


def hexrgb(h):
    h = h.lstrip('#')
    return tuple(int(h[i:i + 2], 16) / 255 for i in (0, 2, 4))


def M(name):
    full = 'SF_K_' + name
    m = bpy.data.materials.get(full)
    if m:
        return m
    m = bpy.data.materials.new(full)
    m.use_nodes = True
    lin = [c ** 2.2 for c in hexrgb(COL[name])]
    b = m.node_tree.nodes.get('Principled BSDF')
    b.inputs['Base Color'].default_value = (*lin, 1.0)
    b.inputs['Roughness'].default_value = 0.5
    if name in ('glow', 'lamp', 'red_l', 'green_l', 'amber_l', 'win'):
        b.inputs['Emission Color'].default_value = (*lin, 1.0)
        b.inputs['Emission Strength'].default_value = 3.0
    m.diffuse_color = (*lin, 1.0)
    return m


# ---- game-axis helpers ---------------------------------------------------------------------------
def gl(x, y, z):
    return (x, -z, y)


def B(name, size, loc, m, bevel=0.0, ry=0.0, rx=0.0, rz=0.0, **kw):
    """Box: size and loc in game axes (x, y, z). ry rotates about game Y, rx about game X, rz about game Z."""
    sx, sy, sz = size
    return tbox(name, (sx, sz, sy), gl(*loc), M(m), bevel=bevel, rot=(rx, rz, ry), **kw)


def CY(name, r1, r2, length, loc, m, axis='y', verts=12, smooth=True, bevel=0.0, sx=1.0, sy=1.0):
    """Cylinder along a game axis. r1 at the - end (bottom for 'y')."""
    rot = {'y': (0, 0, 0), 'x': (0, PI / 2, 0), 'z': (-PI / 2, 0, 0)}[axis]
    if axis == 'x':
        r1, r2 = r2, r1
    return cyl(name, r1, r2, length, gl(*loc), M(m), verts=verts, rot=rot, smooth=smooth, bevel=bevel, sx=sx, sy=sy)


def SPH(name, radii, loc, m, segs=16, rings=10, **kw):
    rx, ry, rz = radii
    return ell(name, (rx, rz, ry), gl(*loc), M(m), segs=segs, rings=rings, **kw)


def TOR(name, R, r, loc, m, axis='y', maj=24, mn=8):
    rot = {'y': (0, 0, 0), 'x': (0, PI / 2, 0), 'z': (PI / 2, 0, 0)}[axis]
    return torus(name, R, r, gl(*loc), M(m), rot=rot, maj=maj, mn=mn)


def tube(name, pts, r, m):
    """Pipe through game-axis points."""
    cu = bpy.data.curves.new(name, 'CURVE')
    cu.dimensions = '3D'
    sp = cu.splines.new('POLY')
    sp.points.add(len(pts) - 1)
    for i, p in enumerate(pts):
        sp.points[i].co = (*gl(*p), 1)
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


def sag(a, b, drop, n=8):
    """Points of a hanging cable between a and b."""
    out = []
    for i in range(n + 1):
        t = i / n
        out.append(tuple(a[k] + (b[k] - a[k]) * t for k in range(3)))
        out[-1] = (out[-1][0], out[-1][1] - drop * 4 * t * (1 - t), out[-1][2])
    return out


def text(name, body, size, loc, m, depth=0.03, ry=0.0, flat_on_floor=False):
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
    # text is made in Blender's XY plane facing +Z (blender up); stand it up so it faces game +Z
    ob.rotation_euler = (0 if flat_on_floor else PI / 2, 0, ry)
    ob.location = gl(*loc)
    return ob


def rivets(prefix, x0, x1, y, z, step=0.45, axis='x', m='rivet', face=1):
    """Row of rivet heads on a wall. axis: the direction the row runs. face: wall normal sign."""
    out = []
    n = int(abs(x1 - x0) / step)
    for i in range(n + 1):
        a = x0 + (x1 - x0) * i / max(1, n)
        if axis == 'x':
            out.append(CY(f'{prefix}{i}', 0.035, 0.03, 0.04, (a, y, z + face * 0.02), m, axis='z', verts=6, smooth=False))
        else:
            out.append(CY(f'{prefix}{i}', 0.035, 0.03, 0.04, (x0 if False else z + face * 0.02, y, a), m, axis='x', verts=6, smooth=False))
    return out


def ibeam(prefix, x, z, h, m='beam', face='z'):
    """Vertical I-beam column standing on the floor."""
    p = []
    if face == 'z':
        p.append(B(prefix + 'w', (0.08, h, 0.36), (x, h / 2, z), m))
        p.append(B(prefix + 'f1', (0.34, h, 0.06), (x, h / 2, z - 0.18), m))
        p.append(B(prefix + 'f2', (0.34, h, 0.06), (x, h / 2, z + 0.18), m))
    else:
        p.append(B(prefix + 'w', (0.36, h, 0.08), (x, h / 2, z), m))
        p.append(B(prefix + 'f1', (0.06, h, 0.34), (x - 0.18, h / 2, z), m))
        p.append(B(prefix + 'f2', (0.06, h, 0.34), (x + 0.18, h / 2, z), m))
    p.append(B(prefix + 'base', (0.6, 0.12, 0.6), (x, 0.06, z), 'orange', bevel=0.02))
    for i in range(4):
        p.append(B(prefix + f'bolt{i}', (0.06, 0.06, 0.06), (x + (0.22 if i % 2 else -0.22), 0.15, z + (0.22 if i > 1 else -0.22)), 'steel'))
    return p


OUT = []


def finish(name, parts, **props):
    for o in parts:
        if o.type == 'MESH' and not any(p.use_smooth for p in o.data.polygons):
            pass
    ob = join(name, parts)
    for k, v in props.items():
        ob[k] = v
    OUT.append(ob)
    return ob


# ============================================================================== shell
X0, X1, Z0, Z1, H = -9.0, 11.0, -8.0, 12.0, 10.0
DOOR0, DOOR1, DOORH = -2.0, 10.0, 6.0


def wall_panels(prefix, axis, fixed, a0, a1, y0, y1, face):
    """A riveted panel wall. axis 'x': wall runs along x at z=fixed; axis 'z': runs along z at x=fixed."""
    p = []
    L = a1 - a0
    mid = (a0 + a1) / 2
    T = 0.4
    if axis == 'x':
        p.append(B(prefix + 'w', (L, y1 - y0, T), (mid, (y0 + y1) / 2, fixed - face * T / 2), 'wall'))
    else:
        p.append(B(prefix + 'w', (T, y1 - y0, L), (fixed - face * T / 2, (y0 + y1) / 2, mid), 'wall'))
    # darker dado band at the bottom
    if y0 < 0.1:
        if axis == 'x':
            p.append(B(prefix + 'dado', (L, 1.2, 0.06), (mid, 0.6, fixed + face * 0.03), 'wall2'))
        else:
            p.append(B(prefix + 'dado', (0.06, 1.2, L), (fixed + face * 0.03, 0.6, mid), 'wall2'))
    # horizontal seams with rivets
    for j, y in enumerate([1.2, 2.6, 4.0, 5.4, 6.8, 8.2]):
        if y <= y0 + 0.1 or y >= y1 - 0.1:
            continue
        if axis == 'x':
            p.append(B(f'{prefix}hs{j}', (L, 0.07, 0.05), (mid, y, fixed + face * 0.02), 'seam'))
        else:
            p.append(B(f'{prefix}hs{j}', (0.05, 0.07, L), (fixed + face * 0.02, y, mid), 'seam'))
        if y in (1.2, 2.6, 5.4):
            n = int(L / 0.8)
            for i in range(n + 1):
                a = a0 + 0.15 + (L - 0.3) * i / max(1, n)
                if axis == 'x':
                    p.append(B(f'{prefix}r{j}_{i}', (0.05, 0.05, 0.05), (a, y + 0.09, fixed + face * 0.02), 'rivet', rz=PI / 4))
                else:
                    p.append(B(f'{prefix}r{j}_{i}', (0.05, 0.05, 0.05), (fixed + face * 0.02, y + 0.09, a), 'rivet', rx=PI / 4))
    # vertical seams
    a = a0 + 1.6
    k = 0
    while a < a1 - 0.3:
        if axis == 'x':
            p.append(B(f'{prefix}vs{k}', (0.05, y1 - y0, 0.04), (a, (y0 + y1) / 2, fixed + face * 0.02), 'seam'))
        else:
            p.append(B(f'{prefix}vs{k}', (0.04, y1 - y0, 0.05), (fixed + face * 0.02, (y0 + y1) / 2, a), 'seam'))
        a += 1.6
        k += 1
    return p


def shell():
    p = []
    # walls: back wall with the door opening, two side walls, a front wall far behind the camera
    p += wall_panels('bwl', 'x', Z0, X0, DOOR0 - 0.5, 0, H, 1)
    p += wall_panels('bwr', 'x', Z0, DOOR1 + 0.5, X1, 0, H, 1)
    p += wall_panels('bwt', 'x', Z0, DOOR0 - 0.5, DOOR1 + 0.5, DOORH + 0.6, H, 1)
    p += wall_panels('swl', 'z', X0, Z0, Z1, 0, H, 1)
    p += wall_panels('swr', 'z', X1, Z0, Z1, 0, H, -1)
    p.append(B('fw', (X1 - X0, H, 0.4), ((X0 + X1) / 2, H / 2, Z1 + 0.2), 'wall2'))
    # ceiling
    p.append(B('ceil', (X1 - X0 + 1, 0.3, Z1 - Z0 + 1), ((X0 + X1) / 2, H + 0.15, (Z0 + Z1) / 2), 'ceiling'))
    # high windows along the side walls (light pours in)
    for side, x in (('l', X0 + 0.03), ('r', X1 - 0.03)):
        for i, z in enumerate([-5.5, -1.5, 2.5, 6.5]):
            p.append(B(f'win{side}{i}', (0.05, 1.3, 2.6), (x, 8.0, z), 'win'))
            p.append(B(f'winf{side}{i}', (0.12, 1.5, 0.12), (x, 8.0, z), 'beam'))
            p.append(B(f'wint{side}{i}', (0.14, 0.12, 2.8), (x, 8.7, z), 'beam'))
            p.append(B(f'winb{side}{i}', (0.14, 0.12, 2.8), (x, 7.3, z), 'beam'))
    # I-beam columns
    for i, z in enumerate([-7.75, -4, 0, 4, 8]):
        p += ibeam(f'cl{i}', X0 + 0.2, z, H, face='x')
        p += ibeam(f'cr{i}', X1 - 0.2, z, H, face='x')
    for i, x in enumerate([-6, DOOR1 + 0.75]):
        p += ibeam(f'cb{i}', x, Z0 + 0.2, H)
    # roof trusses spanning x at several z
    for i, z in enumerate([-6.5, -2.5, 1.5, 5.5, 9.5]):
        p.append(B(f'tt{i}', (X1 - X0, 0.18, 0.18), ((X0 + X1) / 2, 9.75, z), 'beam'))
        p.append(B(f'tb{i}', (X1 - X0, 0.16, 0.16), ((X0 + X1) / 2, 8.85, z), 'beam'))
        n = 10
        for k in range(n):
            xa = X0 + (X1 - X0) * k / n
            xb = X0 + (X1 - X0) * (k + 1) / n
            dx = xb - xa
            ln = math.hypot(dx, 0.9)
            ang = math.atan2(0.9, dx) * (1 if k % 2 else -1)
            p.append(B(f'td{i}_{k}', (ln, 0.07, 0.07), ((xa + xb) / 2, 9.3, z), 'beam', rz=ang))
        p.append(B(f'tred{i}', (X1 - X0, 0.05, 0.2), ((X0 + X1) / 2, 8.75, z), 'red'))
    # long purlins
    for i, x in enumerate([-6, -2, 2, 6, 10]):
        p.append(B(f'pl{i}', (0.14, 0.14, Z1 - Z0), (x, 9.9, (Z0 + Z1) / 2), 'beam'))
    # crane rails along both side walls
    for side, x in (('l', X0 + 0.55), ('r', X1 - 0.55)):
        p.append(B(f'crail{side}', (0.3, 0.3, Z1 - Z0 - 0.5), (x, 8.0, (Z0 + Z1) / 2), 'yellow'))
        p.append(B(f'crailb{side}', (0.4, 0.08, Z1 - Z0 - 0.5), (x, 7.82, (Z0 + Z1) / 2), 'beam'))
        for k in range(7):
            z = Z0 + 1 + k * 3
            p.append(B(f'cbr{side}{k}', (0.55, 0.12, 0.12), (x - 0.25 * (1 if side == 'r' else -1) + (0.25 if side == 'r' else -0.25), 7.75, z), 'beam'))
    # door frame: orange posts, lintel with hazard stripes, track rail
    for s, x in (('l', DOOR0 - 0.25), ('r', DOOR1 + 0.25)):
        p.append(B(f'dpost{s}', (0.5, DOORH + 0.6, 0.6), (x, (DOORH + 0.6) / 2, Z0 + 0.1), 'orange', bevel=0.03))
        for k in range(8):
            p.append(B(f'dph{s}{k}', (0.52, 0.18, 0.62), (x, 0.25 + k * 0.42, Z0 + 0.1), 'black', rx=0.0, rz=0.5))
    p.append(B('dlintel', (DOOR1 - DOOR0 + 1.0, 0.6, 0.6), ((DOOR0 + DOOR1) / 2, DOORH + 0.3, Z0 + 0.1), 'orange', bevel=0.03))
    for k in range(22):
        p.append(B(f'dlh{k}', (0.22, 0.62, 0.62), (DOOR0 - 0.1 + k * 0.57, DOORH + 0.3, Z0 + 0.1), 'black', rz=0.6))
    p.append(B('dtrack', (DOOR1 - DOOR0 + 14, 0.2, 0.2), ((DOOR0 + DOOR1) / 2, DOORH + 0.05, Z0 - 0.55), 'dsteel'))
    # a floor sill under the door
    p.append(B('dsill', (DOOR1 - DOOR0, 0.06, 0.6), ((DOOR0 + DOOR1) / 2, 0.03, Z0), 'dsteel'))
    # catwalk along the back-left wall and the left wall, with railings and stairs
    CW = 4.2
    p.append(B('cw_deck', (DOOR0 - 0.5 - X0, 0.1, 1.2), ((X0 + DOOR0 - 0.5) / 2, CW, Z0 + 0.6), 'grate'))
    p.append(B('cw_deck2', (1.2, 0.1, 9.0), (X0 + 0.6, CW, Z0 + 1.2 + 4.5), 'grate'))
    p.append(B('cw_edge', (DOOR0 - 0.5 - X0 - 1.2, 0.18, 0.06), ((X0 + 1.2 + DOOR0 - 0.5) / 2, CW - 0.04, Z0 + 1.2), 'yellow'))
    p.append(B('cw_edge2', (0.06, 0.18, 9.0), (X0 + 1.2, CW - 0.04, Z0 + 1.2 + 4.5), 'yellow'))
    # railings
    xa, xb = X0 + 1.2, DOOR0 - 0.5
    p.append(B('cw_rail', (xb - xa, 0.05, 0.05), ((xa + xb) / 2, CW + 1.0, Z0 + 1.17), 'yellow'))
    p.append(B('cw_rail_m', (xb - xa, 0.04, 0.04), ((xa + xb) / 2, CW + 0.55, Z0 + 1.17), 'yellow'))
    x = xa
    k = 0
    while x <= xb + 0.01:
        p.append(B(f'cw_post{k}', (0.05, 1.0, 0.05), (x, CW + 0.5, Z0 + 1.17), 'yellow'))
        x += 1.1
        k += 1
    za, zb = Z0 + 1.2, Z0 + 1.2 + 9.0
    p.append(B('cw_rail2', (0.05, 0.05, zb - za), (X0 + 1.17, CW + 1.0, (za + zb) / 2), 'yellow'))
    p.append(B('cw_rail2m', (0.04, 0.04, zb - za), (X0 + 1.17, CW + 0.55, (za + zb) / 2), 'yellow'))
    z = za
    k = 0
    while z <= zb + 0.01:
        p.append(B(f'cw_post2{k}', (0.05, 1.0, 0.05), (X0 + 1.17, CW + 0.5, z), 'yellow'))
        z += 1.1
        k += 1
    # catwalk brackets
    for k in range(4):
        p.append(B(f'cw_br{k}', (0.08, 0.6, 1.0), (X0 + 1.2 + k * 1.6, CW - 0.35, Z0 + 0.55), 'beam', rx=0.5))
    # stairs down from the end of the side catwalk to the floor (towards +z)
    steps = 14
    for k in range(steps):
        y = CW - (k + 1) * CW / steps
        p.append(B(f'st{k}', (1.0, 0.06, 0.32), (X0 + 0.6, y + 0.03, zb + 0.15 + k * 0.3), 'grate'))
    sl = math.hypot(CW, steps * 0.3)
    sa = math.atan2(CW, steps * 0.3)
    for s, x in (('a', X0 + 0.08), ('b', X0 + 1.12)):
        p.append(B(f'stringer{s}', (0.06, 0.25, sl), (x, CW / 2, zb + steps * 0.15), 'yellow', rx=-sa))
    # pipes along the back wall (left) and down into the floor
    PZ = Z0 + 0.25
    for i, (y, r, m) in enumerate([(5.6, 0.12, 'pipe_red'), (6.0, 0.08, 'pipe_white'), (3.2, 0.1, 'pipe_yel')]):
        xd = X0 + 0.55 + i * 0.3
        p.append(tube(f'pipe{i}', [(DOOR0 - 0.9, y, PZ + i * 0.05), (xd, y, PZ + i * 0.05), (xd, 0.0, PZ + i * 0.05)], r, m))
        for k in range(5):
            xx = X0 + 1.2 + k * 1.5
            p.append(TOR(f'fl{i}{k}', r + 0.02, 0.025, (xx, y, PZ + i * 0.05), 'dsteel', axis='x', maj=12, mn=6))
            p.append(B(f'pclip{i}{k}', (0.06, 0.06, 0.25), (xx + 0.3, y, PZ - 0.1), 'dsteel'))
    # valve wheel on the red pipe
    p.append(TOR('valve', 0.18, 0.025, (X0 + 0.55, 2.2, PZ + 0.2), 'red', axis='z', maj=16, mn=6))
    p.append(CY('valvestem', 0.03, 0.03, 0.2, (X0 + 0.55, 2.2, PZ + 0.1), 'steel', axis='z', verts=8))
    for k in range(4):
        a = k * PI / 2
        p.append(B(f'vsp{k}', (0.34, 0.025, 0.025), (X0 + 0.55, 2.2, PZ + 0.2), 'red', rz=a))
    # pipes along the left wall too
    for i, (y, r, m) in enumerate([(6.3, 0.1, 'pipe_white'), (6.6, 0.07, 'pipe_red')]):
        p.append(tube(f'lpipe{i}', [(X0 + 0.25 + i * 0.05, y, Z0 + 0.4), (X0 + 0.25 + i * 0.05, y, Z1 - 0.5)], r, m))
    # cable trays along the right wall
    for i, y in enumerate([6.6]):
        TX = X1 - 0.45
        p.append(B(f'tray{i}', (0.5, 0.04, Z1 - Z0 - 1), (TX, y, (Z0 + Z1) / 2), 'dsteel'))
        p.append(B(f'trayl{i}', (0.04, 0.15, Z1 - Z0 - 1), (TX - 0.25, y + 0.07, (Z0 + Z1) / 2), 'dsteel'))
        p.append(B(f'trayr{i}', (0.04, 0.15, Z1 - Z0 - 1), (TX + 0.25, y + 0.07, (Z0 + Z1) / 2), 'dsteel'))
        for k, (dx, m) in enumerate([(-0.12, 'cable'), (-0.02, 'red'), (0.08, 'cable'), (0.16, 'blue')]):
            p.append(CY(f'cab{i}{k}', 0.035, 0.035, Z1 - Z0 - 1, (TX + dx, y + 0.06, (Z0 + Z1) / 2), m, axis='z', verts=6))
        for k in range(8):
            p.append(B(f'trayb{i}{k}', (0.5, 0.3, 0.05), (TX, y - 0.15, Z0 + 1 + k * 2.6), 'dsteel'))
    # cable tray across the back wall top (left part)
    p.append(B('btray', (DOOR0 - 0.5 - X0, 0.04, 0.45), ((X0 + DOOR0 - 0.5) / 2, 7.3, Z0 + 0.3), 'dsteel'))
    for k, (dz, m) in enumerate([(0.1, 'cable'), (0.2, 'orange'), (0.3, 'cable')]):
        p.append(CY(f'bcab{k}', 0.035, 0.035, DOOR0 - 0.5 - X0, ((X0 + DOOR0 - 0.5) / 2, 7.36, Z0 + dz), m, axis='x', verts=6))
    # big wall number + stripes
    p.append(B('wstripe1', (DOOR0 - 0.5 - X0, 0.25, 0.03), ((X0 + DOOR0 - 0.5) / 2, 1.45, Z0 + 0.03), 'red'))
    p.append(B('wstripe2', (DOOR0 - 0.5 - X0, 0.08, 0.03), ((X0 + DOOR0 - 0.5) / 2, 1.7, Z0 + 0.03), 'orange'))
    p.append(B('rwstripe1', (0.03, 0.25, Z1 - Z0), (X1 - 0.03, 1.45, (Z0 + Z1) / 2), 'red'))
    p.append(B('lwstripe1', (0.03, 0.25, Z1 - Z0), (X0 + 0.03, 1.45, (Z0 + Z1) / 2), 'red'))
    p.append(text('bay_no', 'BAY 07', 0.9, (-6.0, 6.2, Z0 + 0.05), 'white', depth=0.02))
    p.append(text('logo_wall', "ROCKET RONNIE'S", 0.7, (X0 + 0.05, 7.1, 1.0), 'white', depth=0.03, ry=PI / 2))
    # lamp housings on the trusses (the game adds the glowing bars)
    return finish('ws_shell', p)


# ============================================================================== suit rig
def rig():
    p = []
    for s in (-1, 1):
        x, z = s * 2.1, -0.9
        h = 3.9
        for dx in (-0.16, 0.16):
            for dz in (-0.16, 0.16):
                p.append(B(f'tp{s}{dx}{dz}', (0.06, h, 0.06), (x + dx, h / 2, z + dz), 'dsteel'))
        for k in range(8):
            y = 0.3 + k * 0.5
            p.append(B(f'trf{s}{k}', (0.34, 0.04, 0.04), (x, y, z + 0.16), 'dsteel'))
            p.append(B(f'trb{s}{k}', (0.34, 0.04, 0.04), (x, y, z - 0.16), 'dsteel'))
            p.append(B(f'trs{s}{k}', (0.04, 0.04, 0.34), (x - s * 0.16, y, z), 'dsteel'))
            p.append(B(f'tdg{s}{k}', (0.04, 0.04, 0.58), (x - s * 0.16, y + 0.25, z), 'dsteel', rx=0.95 * (1 if k % 2 else -1)))
        # rail the arm carriage rides on (inner face)
        p.append(B(f'rail{s}', (0.08, h - 0.4, 0.14), (x - s * 0.2, h / 2 + 0.1, z), 'orange'))
        p.append(B(f'railc{s}', (0.04, h - 0.4, 0.04), (x - s * 0.25, h / 2 + 0.1, z), 'steel'))
        # base plate with hazard stripes
        p.append(B(f'tbase{s}', (0.7, 0.1, 0.7), (x, 0.05, z), 'yellow', bevel=0.02))
        for k in range(4):
            p.append(B(f'tbh{s}{k}', (0.1, 0.11, 0.72), (x - 0.27 + k * 0.18, 0.055, z), 'black', ry=0.6))
        # little status light
        p.append(SPH(f'tled{s}', (0.04, 0.04, 0.04), (x, 3.95, z + 0.18), 'green_l', segs=8, rings=6))
    # cross beam on top and the overhead ring
    p.append(B('xbeam', (4.6, 0.3, 0.3), (0, 4.05, -0.9), 'red', bevel=0.02))
    p.append(B('xbeam2', (4.6, 0.06, 0.32), (0, 3.87, -0.9), 'black'))
    p.append(B('xarm', (0.3, 0.2, 0.9), (0, 4.05, -0.45), 'dsteel'))
    p.append(TOR('ring', 1.1, 0.1, (0, 3.3, 0), 'dsteel', maj=40, mn=8))
    p.append(TOR('ring2', 1.1, 0.04, (0, 3.42, 0), 'orange', maj=40, mn=6))
    for k in range(6):
        a = k * PI / 3
        p.append(B(f'rspoke{k}', (1.0, 0.08, 0.08), (math.cos(a) * 0.55, 3.45, math.sin(a) * 0.55), 'dsteel', ry=-a))
    p.append(CY('rhub', 0.25, 0.3, 0.3, (0, 3.5, 0), 'dsteel', verts=12))
    p.append(CY('rcol', 0.18, 0.18, 6.2, (0, 6.7, 0), 'dsteel', verts=10))
    # paint sprayer heads hanging from the ring
    for k in range(4):
        a = PI / 4 + k * PI / 2
        x, z = math.cos(a) * 1.1, math.sin(a) * 1.1
        p.append(CY(f'spb{k}', 0.07, 0.07, 0.22, (x, 3.12, z), 'dsteel', verts=8))
        p.append(CY(f'spn{k}', 0.035, 0.07, 0.12, (x * 0.93, 2.96, z * 0.93), 'orange', verts=8))
        p.append(TOR(f'spr{k}', 0.07, 0.015, (x, 3.05, z), 'yellow', maj=10, mn=4))
    # cables from the ring up to the roof
    p.append(tube('rcab1', sag((0.3, 3.6, 0.1), (2.0, 9.5, -0.9), 0.4), 0.03, 'cable'))
    p.append(tube('rcab2', sag((-0.3, 3.6, 0.1), (-2.0, 9.5, -0.9), 0.4), 0.03, 'cable'))
    return finish('ws_rig', p)


# ============================================================================== sliding door
def door():
    p = []
    W, Hh, T = 6.1, 6.0, 0.3
    p.append(B('dp', (W, Hh, T), (0, Hh / 2, 0), 'wall2'))
    for k in range(13):
        p.append(B(f'rib{k}', (0.12, Hh - 0.8, 0.08), (-W / 2 + 0.3 + k * 0.46, Hh / 2 + 0.3, T / 2 + 0.03), 'wall'))
    for k in range(3):
        p.append(B(f'band{k}', (W, 0.14, 0.12), (0, 1.0 + k * 2.0, T / 2 + 0.05), 'dsteel'))
    # window row
    for k in range(4):
        p.append(B(f'dwin{k}', (1.0, 0.55, 0.06), (-2.1 + k * 1.4, 4.6, T / 2 + 0.09), 'win'))
        p.append(B(f'dwinf{k}', (1.16, 0.7, 0.05), (-2.1 + k * 1.4, 4.6, T / 2 + 0.07), 'black'))
    # hazard base
    p.append(B('dhz', (W, 0.5, 0.1), (0, 0.25, T / 2 + 0.05), 'yellow'))
    for k in range(14):
        p.append(B(f'dhzs{k}', (0.18, 0.52, 0.11), (-W / 2 + 0.2 + k * 0.44, 0.25, T / 2 + 0.06), 'black', rz=0.6))
    p.append(text('dsf', 'SF', 1.6, (0, 2.6, T / 2 + 0.1), 'red', depth=0.04))
    # rollers on top
    for x in (-2.3, 2.3):
        p.append(CY(f'roll{x}', 0.12, 0.12, 0.14, (x, Hh + 0.05, -0.0), 'dsteel', axis='z', verts=10))
    # handle
    p.append(B('dhandle', (0.08, 0.9, 0.08), (W / 2 - 0.3, 1.6, T / 2 + 0.12), 'steel'))
    return finish('ws_door', p)


# ============================================================================== robot arm pieces
def arm():
    # mount: the carriage that rides the tower rail, with the shoulder yoke; pivot = shoulder joint
    p = [B('am_box', (0.42, 0.5, 0.42), (0, 0, 0), 'dsteel', bevel=0.03),
         B('am_str', (0.43, 0.08, 0.43), (0, 0.12, 0), 'yellow'),
         B('am_str2', (0.43, 0.08, 0.43), (0, -0.12, 0), 'black'),
         CY('am_cap', 0.2, 0.16, 0.12, (0, -0.3, 0), 'dsteel', verts=12),
         SPH('am_led', (0.04, 0.04, 0.04), (0, 0.15, 0.22), 'amber_l', segs=8, rings=6)]
    finish('ws_arm_mount', p)
    # upper arm: from the shoulder (0) out to the elbow (z 1.1)
    p = [B('au_main', (0.22, 0.22, 1.0), (0, 0, 0.55), 'pipe_yel', bevel=0.04),
         B('au_side1', (0.03, 0.16, 0.7), (0.125, 0, 0.55), 'dsteel'),
         B('au_side2', (0.03, 0.16, 0.7), (-0.125, 0, 0.55), 'dsteel'),
         CY('au_j', 0.17, 0.17, 0.3, (0, 0, 0), 'dsteel', axis='x', verts=16),
         CY('au_jc', 0.1, 0.1, 0.34, (0, 0, 0), 'steel', axis='x', verts=12),
         CY('au_pis', 0.035, 0.035, 0.7, (0, 0.15, 0.5), 'steel', axis='z', verts=8),
         CY('au_pisc', 0.05, 0.05, 0.35, (0, 0.15, 0.3), 'black', axis='z', verts=8),
         B('au_hz', (0.23, 0.23, 0.08), (0, 0, 0.95), 'black'),
         tube('au_hose', sag((0.1, 0.12, 0.1), (0.1, 0.12, 1.0), -0.1, 6), 0.02, 'cable')]
    finish('ws_arm_upper', p)
    p = [B('af_main', (0.17, 0.17, 0.85), (0, 0, 0.47), 'pipe_yel', bevel=0.035),
         CY('af_j', 0.14, 0.14, 0.26, (0, 0, 0), 'dsteel', axis='x', verts=16),
         CY('af_jc', 0.08, 0.08, 0.3, (0, 0, 0), 'steel', axis='x', verts=12),
         B('af_str', (0.18, 0.18, 0.06), (0, 0, 0.8), 'black'),
         CY('af_end', 0.09, 0.1, 0.1, (0, 0, 0.92), 'dsteel', axis='z', verts=12)]
    finish('ws_arm_fore', p)
    # hand: wrist, gripper fingers and a small welding torch
    p = [CY('ah_w', 0.09, 0.09, 0.12, (0, 0, 0.0), 'dsteel', axis='z', verts=12),
         CY('ah_plate', 0.12, 0.12, 0.04, (0, 0, 0.07), 'steel', axis='z', verts=12),
         CY('ah_torch', 0.03, 0.018, 0.2, (0, -0.06, 0.18), 'orange', axis='z', verts=8),
         CY('ah_tip', 0.014, 0.01, 0.04, (0, -0.06, 0.3), 'steel', axis='z', verts=6)]
    for s in (-1, 1):
        p.append(B(f'ah_f{s}', (0.035, 0.06, 0.16), (s * 0.06, 0.03, 0.15), 'dsteel', bevel=0.01))
        p.append(B(f'ah_ft{s}', (0.03, 0.05, 0.06), (s * 0.045, 0.03, 0.24), 'pipe_yel', bevel=0.01, ry=-s * 0.4))
    finish('ws_arm_hand', p)


# ============================================================================== Rivet
def rivet():
    p = []
    body = SPH('rv_body', (0.32, 0.33, 0.31), (0, 0, 0), 'white', segs=28, rings=18)
    p.append(body)
    p.append(TOR('rv_band', 0.318, 0.028, (0, -0.06, 0), 'orange', maj=32, mn=8))
    # face screen housing (dark, flat front at z 0.34; the game puts the glowing face on it)
    p.append(CY('rv_face', 0.2, 0.2, 0.2, (0, 0.05, 0.245), 'black', axis='z', verts=28, sx=1.18, sy=0.95, bevel=0.03))
    p.append(TOR('rv_faceRim', 0.205, 0.018, (0, 0.05, 0.345), 'orange', axis='z', maj=28, mn=6))
    # ears with glowing tips
    for s in (-1, 1):
        ear = CY(f'rv_ear{s}', 0.07, 0.02, 0.26, (s * 0.2, 0.33, 0), 'orange', verts=10)
        ear.rotation_euler = (0, s * 0.55, 0)  # tilt outward (about Blender Y = game -Z)
        p.append(ear)
        p.append(SPH(f'rv_eart{s}', (0.035, 0.035, 0.035), (s * 0.27, 0.44, 0), 'glow', segs=8, rings=6))
        # side thruster pods
        p.append(CY(f'rv_pod{s}', 0.08, 0.07, 0.16, (s * 0.33, -0.04, -0.02), 'orange', axis='x', verts=12, bevel=0.015))
        p.append(TOR(f'rv_podr{s}', 0.06, 0.015, (s * 0.41, -0.04, -0.02), 'black', axis='x', maj=12, mn=4))
        # shoulder sockets
        p.append(SPH(f'rv_sock{s}', (0.05, 0.05, 0.05), (s * 0.29, -0.13, 0.08), 'dsteel', segs=10, rings=8))
    # antenna
    p.append(CY('rv_ant', 0.012, 0.008, 0.16, (0.05, 0.38, -0.05), 'dsteel', verts=6))
    p.append(SPH('rv_antb', (0.03, 0.03, 0.03), (0.05, 0.47, -0.05), 'red_l', segs=8, rings=6))
    # jet nozzle underneath
    p.append(CY('rv_jet', 0.06, 0.1, 0.12, (0, -0.35, 0), 'dsteel', verts=14))
    p.append(TOR('rv_jetr', 0.1, 0.02, (0, -0.4, 0), 'orange', maj=14, mn=4))
    # battery pack on the back
    p.append(B('rv_pack', (0.26, 0.24, 0.12), (0, 0.0, -0.28), 'dsteel', bevel=0.03))
    p.append(B('rv_pack2', (0.2, 0.05, 0.13), (0, 0.06, -0.29), 'green_l'))
    # bolt dots around the face
    for k in range(6):
        a = k * PI / 3 + PI / 6
        p.append(SPH(f'rv_bolt{k}', (0.015, 0.015, 0.015), (math.cos(a) * 0.29, 0.05 + math.sin(a) * 0.23, 0.17 + 0.0 * k), 'steel', segs=6, rings=4))
    finish('ws_rivet', p)
    # arm hanging down from the shoulder (pivot at origin)
    p = [SPH('ra_sh', (0.045, 0.045, 0.045), (0, 0, 0), 'orange', segs=10, rings=8),
         CY('ra_up', 0.028, 0.024, 0.13, (0, -0.08, 0), 'white', verts=8),
         SPH('ra_el', (0.032, 0.032, 0.032), (0, -0.155, 0), 'dsteel', segs=8, rings=6),
         CY('ra_lo', 0.024, 0.03, 0.12, (0, -0.22, 0), 'white', verts=8),
         SPH('ra_hand', (0.05, 0.045, 0.05), (0, -0.3, 0), 'orange', segs=10, rings=8)]
    for k in range(3):
        a = k * 2 * PI / 3
        f = CY(f'ra_f{k}', 0.014, 0.008, 0.07, (math.cos(a) * 0.03, -0.35, math.sin(a) * 0.03), 'dsteel', verts=6)
        p.append(f)
    finish('ws_rivet_arm', p)


# ============================================================================== flight weapons
def weapons():
    # wrist blaster, strapped on a forearm; barrel points along game +Z, muzzle at z 0.2 (extras)
    p = [B('wb_body', (0.085, 0.075, 0.2), (0, 0, 0), 'white', bevel=0.018),
         B('wb_top', (0.05, 0.03, 0.15), (0, 0.045, -0.01), 'red', bevel=0.01),
         B('wb_stripe', (0.088, 0.02, 0.05), (0, -0.01, 0.06), 'orange'),
         CY('wb_barrel', 0.022, 0.022, 0.09, (0, 0, 0.13), 'dsteel', axis='z', verts=10),
         TOR('wb_ring', 0.026, 0.008, (0, 0, 0.175), 'glow', axis='z', maj=12, mn=4),
         B('wb_cell', (0.03, 0.03, 0.06), (0.046, 0.0, -0.05), 'glow'),
         B('wb_strap1', (0.11, 0.02, 0.025), (0, -0.045, -0.06), 'black'),
         B('wb_strap2', (0.11, 0.02, 0.025), (0, -0.045, 0.04), 'black')]
    finish('ws_blaster', p, muzzle=[0, 0, 0.2])
    # homing missile: nose along game +Z, length 0.8
    p = [CY('ms_body', 0.06, 0.06, 0.5, (0, 0, 0), 'white', axis='z', verts=12),
         SPH('ms_nose', (0.06, 0.06, 0.16), (0, 0, 0.25), 'orange', segs=12, rings=8),
         CY('ms_band', 0.062, 0.062, 0.05, (0, 0, 0.12), 'red', axis='z', verts=12),
         CY('ms_tail', 0.055, 0.045, 0.08, (0, 0, -0.29), 'dsteel', axis='z', verts=12),
         SPH('ms_glow', (0.04, 0.04, 0.03), (0, 0, -0.335), 'glow', segs=8, rings=6)]
    for k in range(4):
        a = k * PI / 2 + PI / 4
        fin = B(f'ms_fin{k}', (0.012, 0.11, 0.13), (math.cos(a) * 0.08, math.sin(a) * 0.08, -0.2), 'red', rz=-a + PI / 2)
        p.append(fin)
        p.append(B(f'ms_cfin{k}', (0.008, 0.05, 0.05), (math.cos(a) * 0.07, math.sin(a) * 0.07, 0.08), 'dsteel', rz=-a + PI / 2))
    finish('ws_missile', p)


# ============================================================================== drone
def drone():
    p = [SPH('dr_body', (0.17, 0.08, 0.2), (0, 0, 0), 'white', segs=16, rings=10),
         B('dr_top', (0.12, 0.05, 0.16), (0, 0.07, -0.02), 'orange', bevel=0.02),
         SPH('dr_eye', (0.045, 0.03, 0.02), (0, 0.0, 0.195), 'glow', segs=10, rings=6),
         SPH('dr_led', (0.02, 0.02, 0.02), (0, 0.1, -0.08), 'red_l', segs=6, rings=4)]
    for k, (x, z) in enumerate([(0.22, 0.22), (-0.22, 0.22), (0.22, -0.22), (-0.22, -0.22)]):
        p.append(B(f'dr_arm{k}', (0.32, 0.03, 0.04), (x / 2, 0.02, z / 2), 'dsteel', ry=-math.atan2(z, x)))
        p.append(TOR(f'dr_guard{k}', 0.11, 0.012, (x, 0.04, z), 'orange', maj=16, mn=4))
        p.append(CY(f'dr_mot{k}', 0.025, 0.025, 0.05, (x, 0.04, z), 'dsteel', verts=8))
    for s in (-1, 1):
        p.append(B(f'dr_claw{s}', (0.02, 0.12, 0.03), (s * 0.08, -0.12, 0), 'dsteel', rz=s * 0.3))
    finish('ws_drone', p)


# ============================================================================== crane
def crane():
    span = X1 - X0 - 1.1
    p = [B('cb_beam', (span, 0.5, 0.36), (0, 0, 0), 'yellow', bevel=0.02),
         B('cb_beam2', (span, 0.08, 0.5), (0, -0.27, 0), 'beam'),
         B('cb_beam3', (span, 0.08, 0.5), (0, 0.27, 0), 'beam')]
    for s in (-1, 1):
        p.append(B(f'cb_truck{s}', (0.5, 0.45, 1.4), (s * span / 2, 0.1, 0), 'dsteel', bevel=0.02))
        for k in range(6):
            p.append(B(f'cb_hz{s}{k}', (0.1, 0.52, 0.38), (s * (span / 2 - 0.45 - k * 0.22), 0, 0), 'black', rz=0.6))
    p.append(text('cb_txt', 'SWL 5T', 0.28, (2.0, 0, 0.19), 'black', depth=0.01))
    finish('ws_crane_bridge', p)
    p = [B('ch_trolley', (0.8, 0.3, 0.7), (0, 0.42, 0), 'dsteel', bevel=0.02),
         CY('ch_drum', 0.15, 0.15, 0.6, (0, 0.42, 0), 'steel', axis='x', verts=12)]
    finish('ws_crane_trolley', p)
    p = [B('ch_block', (0.32, 0.4, 0.2), (0, -0.2, 0), 'yellow', bevel=0.03),
         CY('ch_sheave', 0.12, 0.12, 0.22, (0, -0.1, 0), 'dsteel', axis='z', verts=12),
         CY('ch_shank', 0.04, 0.04, 0.2, (0, -0.48, 0), 'steel', verts=8)]
    hook = TOR('ch_hook', 0.1, 0.03, (0, -0.65, 0), 'red', axis='z', maj=14, mn=6)
    p.append(hook)
    # the crate it carries hangs from four straps (crate itself separate)
    finish('ws_crane_hook', p)


# ============================================================================== props
def bench():
    p = [B('bn_top', (2.0, 0.08, 0.85), (0, 0.9, 0), 'wood', bevel=0.01),
         B('bn_edge', (2.02, 0.04, 0.87), (0, 0.85, 0), 'dsteel'),
         B('bn_shelf', (1.9, 0.04, 0.75), (0, 0.25, 0), 'dsteel')]
    for x in (-0.95, 0.95):
        for z in (-0.38, 0.38):
            p.append(B(f'bn_leg{x}{z}', (0.06, 0.88, 0.06), (x, 0.44, z), 'red'))
    # pegboard with tools
    p.append(B('bn_peg', (2.0, 1.1, 0.04), (0, 1.55, -0.42), 'dsteel'))
    p.append(B('bn_pegf', (2.04, 0.06, 0.06), (0, 2.1, -0.42), 'red'))
    for k in range(7):
        x = -0.8 + k * 0.27
        if k % 3 == 0:  # wrench
            p.append(B(f'bn_wr{k}', (0.04, 0.4, 0.02), (x, 1.5, -0.39), 'steel', rz=0.15))
            p.append(TOR(f'bn_wrh{k}', 0.05, 0.015, (x + 0.03, 1.72, -0.39), 'steel', axis='z', maj=8, mn=4))
        elif k % 3 == 1:  # hammer
            p.append(B(f'bn_hh{k}', (0.03, 0.36, 0.03), (x, 1.45, -0.39), 'wood'))
            p.append(B(f'bn_hd{k}', (0.16, 0.06, 0.05), (x, 1.65, -0.38), 'dsteel'))
        else:  # screwdriver
            p.append(B(f'bn_sd{k}', (0.04, 0.14, 0.04), (x, 1.62, -0.38), 'orange'))
            p.append(B(f'bn_sb{k}', (0.015, 0.2, 0.015), (x, 1.45, -0.38), 'steel'))
    # vice
    p.append(B('bn_vice', (0.25, 0.14, 0.18), (0.7, 1.01, 0.25), 'blue', bevel=0.02))
    p.append(B('bn_vj', (0.25, 0.1, 0.04), (0.7, 1.12, 0.32), 'dsteel'))
    p.append(CY('bn_vh', 0.012, 0.012, 0.3, (0.7, 1.0, 0.42), 'steel', axis='x', verts=6))
    # lamp on an arm
    p.append(CY('bn_lp', 0.02, 0.02, 0.5, (-0.8, 1.15, -0.25), 'dsteel', verts=6))
    p.append(B('bn_la', (0.4, 0.03, 0.03), (-0.62, 1.4, -0.2), 'dsteel', rz=-0.3))
    p.append(CY('bn_lh', 0.06, 0.1, 0.12, (-0.44, 1.32, -0.15), 'orange', verts=10))
    p.append(CY('bn_lb', 0.07, 0.07, 0.01, (-0.44, 1.26, -0.15), 'lamp', verts=10))
    # bits on the top: a helmet shell being repaired, a box of parts, a coffee mug
    p.append(SPH('bn_helm', (0.17, 0.16, 0.19), (-0.15, 1.05, 0.05), 'red', segs=14, rings=8, cut_below=-0.1))
    p.append(B('bn_box', (0.35, 0.14, 0.25), (0.25, 1.01, -0.15), 'orange', bevel=0.01))
    p.append(CY('bn_mug', 0.045, 0.045, 0.1, (0.95, 0.99, 0.2), 'white', verts=10))
    p.append(B('bn_tab', (0.3, 0.02, 0.22), (-0.6, 0.95, 0.2), 'black', ry=0.3))
    p.append(B('bn_tabs', (0.27, 0.021, 0.19), (-0.6, 0.955, 0.2), 'glow', ry=0.3))
    finish('ws_bench', p)


def chest():
    p = [B('tc_body', (0.95, 1.0, 0.55), (0, 0.6, 0), 'red', bevel=0.02),
         B('tc_top', (1.0, 0.06, 0.6), (0, 1.13, 0), 'dsteel')]
    for k in range(6):
        y = 0.2 + k * 0.155
        p.append(B(f'tc_dr{k}', (0.88, 0.13, 0.02), (0, y + 0.07, 0.28), 'red', bevel=0.005))
        p.append(B(f'tc_h{k}', (0.6, 0.025, 0.03), (0, y + 0.11, 0.3), 'steel'))
    for x in (-0.4, 0.4):
        for z in (-0.2, 0.2):
            p.append(CY(f'tc_w{x}{z}', 0.05, 0.05, 0.04, (x, 0.05, z), 'rubber', axis='x', verts=10))
    p.append(B('tc_handle', (0.04, 0.04, 0.5), (0.52, 0.95, 0), 'steel'))
    # loose tools on top
    p.append(B('tc_t1', (0.3, 0.03, 0.05), (-0.15, 1.18, 0.05), 'steel', ry=0.4))
    p.append(B('tc_t2', (0.22, 0.04, 0.06), (0.2, 1.18, -0.1), 'orange', ry=-0.2))
    finish('ws_chest', p)


def welder():
    p = [B('wd_unit', (0.6, 0.55, 0.45), (0, 0.65, 0), 'blue', bevel=0.02),
         B('wd_front', (0.5, 0.35, 0.02), (0, 0.7, 0.23), 'black'),
         B('wd_cart', (0.7, 0.06, 0.55), (0, 0.33, 0), 'dsteel'),
         B('wd_cart2', (0.7, 0.04, 0.55), (0, 0.08, 0), 'dsteel')]
    for k in range(3):
        p.append(CY(f'wd_dial{k}', 0.04, 0.04, 0.03, (-0.15 + k * 0.15, 0.75, 0.25), 'white', axis='z', verts=10))
    p.append(B('wd_disp', (0.18, 0.07, 0.01), (0, 0.6, 0.245), 'amber_l'))
    for x in (-0.3, 0.3):
        for z in (-0.22, 0.22):
            p.append(B(f'wd_post{x}{z}', (0.04, 0.32, 0.04), (x, 0.2, z), 'dsteel'))
            p.append(CY(f'wd_wh{x}{z}', 0.06, 0.06, 0.04, (x, 0.06, z), 'rubber', axis='x', verts=10))
    # gas bottles behind
    for k, (x, m) in enumerate([(-0.17, 'teal'), (0.17, 'red')]):
        p.append(CY(f'wd_b{k}', 0.12, 0.12, 1.1, (x, 0.65, -0.42), m, verts=14))
        p.append(SPH(f'wd_bt{k}', (0.12, 0.08, 0.12), (x, 1.2, -0.42), m, segs=12, rings=6))
        p.append(CY(f'wd_bv{k}', 0.03, 0.03, 0.1, (x, 1.3, -0.42), 'steel', verts=8))
    p.append(B('wd_chain', (0.5, 0.03, 0.03), (0, 1.0, -0.3), 'steel'))
    # hose coil and torch
    p.append(TOR('wd_coil', 0.16, 0.025, (0.33, 0.7, 0.1), 'cable', axis='x', maj=16, mn=6))
    p.append(TOR('wd_coil2', 0.13, 0.025, (0.35, 0.7, 0.1), 'cable', axis='x', maj=16, mn=6))
    p.append(CY('wd_torch', 0.025, 0.02, 0.25, (0.37, 0.5, 0.25), 'orange', verts=8))
    # welding mask hanging on the side
    p.append(SPH('wd_mask', (0.13, 0.16, 0.06), (-0.33, 0.75, 0.05), 'dsteel', segs=12, rings=8))
    p.append(B('wd_maskw', (0.012, 0.06, 0.12), (-0.4, 0.78, 0.05), 'green_l'))
    finish('ws_welder', p)


def console():
    p = [B('co_base', (0.6, 0.08, 0.5), (0, 0.04, 0), 'dsteel', bevel=0.02),
         B('co_stand', (0.22, 0.9, 0.22), (0, 0.5, 0), 'dsteel', bevel=0.02),
         B('co_desk', (1.2, 0.12, 0.55), (0, 0.95, 0.1), 'dsteel', bevel=0.02, rx=-0.25),
         B('co_desks', (1.1, 0.02, 0.4), (0, 1.02, 0.12), 'black', rx=-0.25)]
    for k in range(8):
        p.append(B(f'co_btn{k}', (0.06, 0.03, 0.06), (-0.4 + k * 0.11, 1.04, 0.24), ['red_l', 'green_l', 'amber_l', 'glow'][k % 4], rx=-0.25))
    # monitor (the game adds the screen picture)
    p.append(B('co_mon', (1.1, 0.7, 0.07), (0, 1.55, -0.1), 'black', bevel=0.02, rx=0.12))
    p.append(B('co_monb', (0.16, 0.4, 0.1), (0, 1.15, -0.15), 'dsteel'))
    p.append(B('co_monr', (1.14, 0.04, 0.09), (0, 1.9, -0.13), 'orange', rx=0.12))
    finish('ws_console', p, screen=[0, 1.55, -0.06, 1.0, 0.6, -0.12, 0])


def wallscreen():
    p = [B('wsc_frame', (2.6, 1.5, 0.12), (0, 0, 0), 'black', bevel=0.03),
         B('wsc_rim', (2.66, 0.06, 0.14), (0, 0.78, 0), 'orange'),
         B('wsc_rim2', (2.66, 0.06, 0.14), (0, -0.78, 0), 'orange'),
         B('wsc_br1', (0.1, 0.5, 0.3), (-0.9, 0, -0.18), 'dsteel'),
         B('wsc_br2', (0.1, 0.5, 0.3), (0.9, 0, -0.18), 'dsteel')]
    finish('ws_wallscreen', p, screen=[0, 0, 0.065, 2.45, 1.35, 0, 0])


def crate():
    p = [B('cr_body', (0.9, 0.7, 0.7), (0, 0.35, 0), 'wood', bevel=0.01)]
    for y in (0.04, 0.66):
        p.append(B(f'cr_h{y}', (0.94, 0.08, 0.74), (0, y, 0), 'dsteel'))
    for x in (-0.43, 0.43):
        p.append(B(f'cr_v{x}', (0.08, 0.7, 0.74), (x, 0.35, 0), 'dsteel'))
    p.append(B('cr_lbl', (0.4, 0.2, 0.02), (0, 0.35, 0.36), 'orange'))
    p.append(B('cr_arrow', (0.08, 0.14, 0.021), (0.12, 0.35, 0.365), 'black'))
    finish('ws_crate', p)
    p = [CY('ba_body', 0.28, 0.28, 0.85, (0, 0.425, 0), 'blue', verts=16)]
    for y in (0.18, 0.67):
        p.append(TOR(f'ba_r{y}', 0.285, 0.02, (0, y, 0), 'dsteel', maj=16, mn=4))
    p.append(CY('ba_top', 0.27, 0.27, 0.02, (0, 0.86, 0), 'dsteel', verts=16))
    p.append(B('ba_lbl', (0.25, 0.25, 0.02), (0, 0.45, 0.28), 'yellow', ry=0))
    finish('ws_barrel', p)


def rack():
    p = []
    for i in range(4):
        y = 0.6 + i * 1.15
        p.append(B(f'rk_sh{i}', (4.2, 0.08, 0.8), (0, y, 0), 'dsteel'))
        p.append(B(f'rk_lip{i}', (4.2, 0.06, 0.06), (0, y + 0.03, 0.4), 'yellow'))
        for k in range(5):
            p.append(SPH(f'rk_led{i}{k}', (0.025, 0.025, 0.025), (-1.6 + k * 0.8, y - 0.06, 0.42), 'green_l' if (i + k) % 3 else 'amber_l', segs=6, rings=4))
    for x in (-2.1, 2.1):
        for z in (-0.38, 0.38):
            p.append(B(f'rk_p{x}{z}', (0.08, 4.6, 0.08), (x, 2.3, z), 'red'))
        p.append(B(f'rk_x{x}', (0.04, 4.0, 0.04), (x, 2.3, 0), 'dsteel', rx=0.18))
        p.append(B(f'rk_ft{x}', (0.3, 0.06, 0.95), (x, 0.03, 0), 'dsteel'))
    p.append(B('rk_back', (4.2, 4.4, 0.03), (0, 2.4, -0.4), 'wall2'))
    p.append(B('rk_sign', (1.6, 0.35, 0.04), (0, 4.75, 0.38), 'navy'))
    p.append(text('rk_txt', 'SPARE PARTS', 0.22, (0, 4.75, 0.41), 'white', depth=0.01))
    finish('ws_rack', p)


def feeder():
    p = [CY('fd_col', 0.16, 0.2, 0.9, (0, 0.45, 0), 'dsteel', verts=12),
         CY('fd_ring', 0.22, 0.22, 0.1, (0, 0.5, 0), 'orange', verts=12),
         CY('fd_tray', 0.34, 0.3, 0.08, (0, 0.95, 0), 'dsteel', verts=6, smooth=False),
         CY('fd_trayr', 0.35, 0.35, 0.03, (0, 0.995, 0), 'yellow', verts=6, smooth=False),
         CY('fd_glow', 0.26, 0.26, 0.012, (0, 1.0, 0), 'glow', verts=6, smooth=False),
         CY('fd_base', 0.35, 0.38, 0.06, (0, 0.03, 0), 'dsteel', verts=12)]
    p.append(tube('fd_chute', [(0.0, 0.6, -0.15), (0, 0.6, -0.5), (0, 0.0, -0.6)], 0.08, 'pipe_white'))
    finish('ws_feeder', p)


def holo():
    p = [CY('ho_base', 0.4, 0.42, 0.08, (0, 0.04, 0), 'dsteel', verts=16),
         CY('ho_col', 0.22, 0.32, 0.75, (0, 0.45, 0), 'dsteel', verts=16, bevel=0.01),
         CY('ho_band', 0.3, 0.3, 0.06, (0, 0.6, 0), 'orange', verts=16),
         CY('ho_top', 0.36, 0.3, 0.1, (0, 0.87, 0), 'black', verts=16),
         CY('ho_lens', 0.14, 0.14, 0.02, (0, 0.92, 0), 'glow', verts=16)]
    for k in range(6):
        a = k * PI / 3
        p.append(B(f'ho_fin{k}', (0.05, 0.25, 0.1), (math.cos(a) * 0.27, 0.35, math.sin(a) * 0.27), 'dsteel', ry=-a))
    finish('ws_holo', p)


def dock():
    p = [CY('dk_base', 0.4, 0.45, 0.1, (0, 0.05, 0), 'dsteel', verts=16),
         CY('dk_col', 0.12, 0.16, 1.0, (0, 0.6, 0), 'dsteel', verts=12),
         CY('dk_band', 0.17, 0.17, 0.08, (0, 0.4, 0), 'orange', verts=12),
         TOR('dk_cradle', 0.3, 0.05, (0, 1.12, 0), 'orange', maj=24, mn=8),
         CY('dk_cup', 0.12, 0.3, 0.12, (0, 1.06, 0), 'dsteel', verts=16),
         TOR('dk_glow', 0.24, 0.015, (0, 1.14, 0), 'glow', maj=24, mn=4)]
    p.append(tube('dk_cab', sag((0.1, 0.2, -0.05), (0.7, 0.0, -0.4), 0.0, 4), 0.03, 'cable'))
    p.append(B('dk_sign', (0.34, 0.2, 0.03), (0, 0.8, 0.15), 'navy'))
    p.append(text('dk_txt', 'RIVET', 0.09, (0, 0.8, 0.17), 'white', depth=0.005))
    finish('ws_dock', p, seat=[0, 1.45, 0])


def bay():
    p = [CY('by_base', 1.5, 1.6, 0.35, (0, 0.175, 0), 'dsteel', verts=28),
         TOR('by_ring', 1.4, 0.04, (0, 0.36, 0), 'yellow', maj=36, mn=6)]
    for s in (-1, 1):
        x = s * 1.9
        p.append(B(f'by_post{s}', (0.3, 5.2, 0.3), (x, 2.6, -0.6), 'red', bevel=0.02))
        p.append(B(f'by_foot{s}', (0.6, 0.1, 0.6), (x, 0.05, -0.6), 'dsteel'))
        for k in range(5):
            p.append(B(f'by_hz{s}{k}', (0.32, 0.1, 0.32), (x, 0.3 + k * 0.2, -0.6), 'black' if k % 2 else 'yellow'))
        # umbilical cables down to the suit
        p.append(tube(f'by_cab{s}', sag((x * 0.9, 5.0, -0.6), (s * 0.55, 2.7, -0.4), 0.6, 8), 0.035, 'cable'))
        p.append(tube(f'by_cab2{s}', sag((x * 0.8, 5.0, -0.5), (s * 0.35, 3.2, -0.5), 0.4, 8), 0.025, 'orange'))
    p.append(B('by_top', (4.3, 0.35, 0.35), (0, 5.2, -0.6), 'red', bevel=0.02))
    p.append(B('by_topb', (4.3, 0.06, 0.37), (0, 5.0, -0.6), 'black'))
    for k in range(3):
        p.append(SPH(f'by_lamp{k}', (0.06, 0.06, 0.06), (-1.0 + k, 5.0, -0.4), 'amber_l', segs=8, rings=6))
    # front safety rail
    for dx in (-1.6, 1.6):
        p.append(B(f'by_r{dx}', (0.08, 1.0, 0.08), (dx, 0.85, 1.2), 'yellow'))
    p.append(B('by_rt', (3.3, 0.08, 0.08), (0, 1.35, 1.2), 'yellow'))
    p.append(B('by_rm', (3.3, 0.06, 0.06), (0, 0.95, 1.2), 'yellow'))
    finish('ws_bay', p)


def vent():
    p = [B('vt_frame', (0.9, 0.06, 0.9), (0, 0.03, 0), 'dsteel', bevel=0.01)]
    for k in range(7):
        p.append(B(f'vt_slat{k}', (0.8, 0.04, 0.04), (0, 0.06, -0.36 + k * 0.12), 'black'))
    for k in range(4):
        p.append(B(f'vt_hz{k}', (0.92, 0.065, 0.06), (0, 0.03, -0.45 if k < 2 else 0.45), 'yellow' if k % 2 else 'black'))
    finish('ws_vent', p)


def lamp():
    p = [B('lp_house', (1.8, 0.2, 0.45), (0, 0.12, 0), 'dsteel', bevel=0.02),
         B('lp_lip', (1.84, 0.05, 0.49), (0, 0.0, 0), 'black')]
    for x in (-0.7, 0.7):
        p.append(CY(f'lp_ch{x}', 0.01, 0.01, 0.9, (x, 0.65, 0), 'cable', verts=4))
    finish('ws_lamp', p)


# ============================================================================== Version 12 additions
def case():
    """Hall of Armour display case (glass panes added by the game). Front faces +Z."""
    p = [B('dc_plinth', (0.96, 0.32, 0.86), (0, 0.16, 0), 'dsteel', bevel=0.02),
         B('dc_trim', (0.99, 0.04, 0.89), (0, 0.34, 0), 'orange'),
         B('dc_foot', (1.02, 0.05, 0.92), (0, 0.025, 0), 'black'),
         B('dc_plate', (0.72, 0.15, 0.02), (0, 0.17, 0.435), 'black'),
         CY('dc_hex', 0.32, 0.32, 0.02, (0, 0.37, 0), 'grate', verts=6, smooth=False),
         CY('dc_hexg', 0.2, 0.2, 0.024, (0, 0.37, 0), 'glow', verts=6, smooth=False),
         B('dc_cap', (0.98, 0.12, 0.88), (0, 2.28, 0), 'dsteel', bevel=0.015),
         B('dc_capt', (1.0, 0.035, 0.9), (0, 2.21, 0), 'red'),
         CY('dc_lamp', 0.05, 0.08, 0.06, (0, 2.165, 0.1), 'dsteel', verts=10),
         CY('dc_bulb', 0.05, 0.05, 0.012, (0, 2.13, 0.1), 'lamp', verts=10)]
    for x in (-0.465, 0.465):
        for z in (-0.415, 0.415):
            p.append(B(f'dc_post{x}{z}', (0.035, 1.86, 0.035), (x, 1.29, z), 'white'))
    p.append(B('dc_back', (0.9, 1.84, 0.02), (0, 1.29, -0.41), 'navy'))
    finish('ws_case', p, plate=[0, 0.17, 0.447, 0.68, 0.13], glass=[0, 1.29, 0, 0.93, 1.86, 0.83])


def blueprint():
    """Drafting board on wall brackets; the game draws the live blueprint on it."""
    p = [B('bp_back', (3.0, 1.9, 0.06), (0, 0, 0), 'navy'),
         B('bp_ft', (3.12, 0.08, 0.1), (0, 0.99, 0.02), 'wood', bevel=0.01),
         B('bp_fb', (3.12, 0.08, 0.1), (0, -0.99, 0.02), 'wood', bevel=0.01),
         B('bp_fl', (0.08, 1.9, 0.1), (-1.54, 0, 0.02), 'wood', bevel=0.01),
         B('bp_fr', (0.08, 1.9, 0.1), (1.54, 0, 0.02), 'wood', bevel=0.01),
         B('bp_tray', (2.4, 0.04, 0.16), (0, -1.06, 0.1), 'dsteel'),
         B('bp_lip', (2.4, 0.06, 0.02), (0, -1.03, 0.18), 'dsteel'),
         B('bp_br1', (0.1, 0.6, 0.3), (-1.1, 0, -0.18), 'dsteel'),
         B('bp_br2', (0.1, 0.6, 0.3), (1.1, 0, -0.18), 'dsteel')]
    for k, x in enumerate((-1.3, -0.45, 0.45, 1.3)):
        p.append(B(f'bp_clip{k}', (0.14, 0.1, 0.05), (x, 0.93, 0.06), 'steel', bevel=0.01))
    for k, (x, m) in enumerate([(-0.9, 'red'), (-0.75, 'orange'), (-0.6, 'blue'), (-0.45, 'white')]):
        p.append(CY(f'bp_pen{k}', 0.015, 0.015, 0.22, (x, -1.02, 0.1), m, axis='x', verts=6))
    for k, x in enumerate((0.55, 0.85)):
        p.append(CY(f'bp_roll{k}', 0.045, 0.045, 0.5, (x, -0.99, 0.08 + k * 0.01), 'pipe_white', axis='x', verts=10))
    # a small lamp clamped over the top
    p.append(B('bp_la', (0.04, 0.04, 0.4), (0, 1.1, 0.18), 'dsteel'))
    p.append(CY('bp_lh', 0.06, 0.12, 0.12, (0, 1.06, 0.4), 'orange', verts=10))
    p.append(CY('bp_lb', 0.11, 0.11, 0.01, (0, 1.0, 0.4), 'lamp', verts=10))
    finish('ws_blueprint', p, screen=[0, 0, 0.035, 2.9, 1.8, 0, 0])


def sweeper():
    """Little cleaning bot (the brush discs are a separate model that spins)."""
    p = [CY('sw_skirt', 0.3, 0.28, 0.13, (0, 0.1, 0), 'orange', verts=22),
         SPH('sw_dome', (0.27, 0.17, 0.27), (0, 0.165, 0), 'white', segs=18, rings=8),
         TOR('sw_bump', 0.3, 0.028, (0, 0.06, 0), 'rubber', axis='y', maj=24, mn=6),
         B('sw_face', (0.26, 0.09, 0.06), (0, 0.24, 0.215), 'black', bevel=0.02),
         SPH('sw_eye1', (0.035, 0.03, 0.015), (-0.055, 0.245, 0.25), 'glow', segs=8, rings=5),
         SPH('sw_eye2', (0.035, 0.03, 0.015), (0.055, 0.245, 0.25), 'glow', segs=8, rings=5),
         CY('sw_hex', 0.07, 0.07, 0.012, (0, 0.335, 0), 'orange', verts=6, smooth=False),
         CY('sw_ant', 0.008, 0.008, 0.2, (0.12, 0.38, -0.1), 'dsteel', verts=5),
         SPH('sw_antt', (0.025, 0.025, 0.025), (0.12, 0.49, -0.1), 'red_l', segs=8, rings=5)]
    for s in (-1, 1):
        p.append(B(f'sw_arm{s}', (0.12, 0.025, 0.04), (s * 0.24, 0.05, 0.17), 'dsteel', ry=s * 0.5))
        p.append(CY(f'sw_wh{s}', 0.045, 0.045, 0.04, (s * 0.25, 0.045, -0.05), 'rubber', axis='x', verts=10))
    finish('ws_sweeper', p)
    q = [CY('swb_disc', 0.08, 0.08, 0.025, (0, 0.02, 0), 'dsteel', verts=10)]
    for k in range(8):
        a = k * PI / 4
        q.append(B(f'swb_t{k}', (0.12, 0.012, 0.022), (math.cos(a) * 0.09, 0.012, math.sin(a) * 0.09), 'yellow', ry=-a))
    finish('ws_sweeper_brush', q)


def weldbench():
    """Welding bench: a gauntlet clamped on a steel table, a little welding robot arm, a spark curtain."""
    p = [B('wb_top', (1.6, 0.1, 0.9), (0, 0.85, 0), 'dsteel', bevel=0.01),
         B('wb_shelf', (1.5, 0.04, 0.8), (0, 0.25, 0), 'grate')]
    for x in (-0.74, 0.74):
        for z in (-0.4, 0.4):
            p.append(B(f'wb_leg{x}{z}', (0.08, 0.85, 0.08), (x, 0.425, z), 'beam'))
    # the gauntlet being welded, held in a clamp
    p.append(B('wb_clamp', (0.3, 0.12, 0.2), (0.15, 0.96, 0.05), 'blue', bevel=0.02))
    p.append(CY('wb_arm', 0.11, 0.09, 0.5, (-0.15, 1.04, 0.05), 'red', axis='x', verts=14))
    p.append(CY('wb_cuff', 0.12, 0.12, 0.08, (-0.42, 1.04, 0.05), 'white', axis='x', verts=14))
    p.append(B('wb_fist', (0.16, 0.16, 0.18), (-0.52, 1.04, 0.05), 'white', bevel=0.03))
    p.append(B('wb_plate', (0.2, 0.02, 0.14), (-0.1, 1.15, 0.05), 'orange'))
    # welding robot: base, two links, torch pointing down at the seam (weld point in extras)
    p.append(CY('wb_rb', 0.11, 0.13, 0.1, (0.5, 0.95, -0.25), 'orange', verts=14))
    p.append(B('wb_r1', (0.08, 0.5, 0.08), (0.5, 1.22, -0.25), 'orange', rz=0.0, bevel=0.01))
    p.append(SPH('wb_rj', (0.07, 0.07, 0.07), (0.5, 1.47, -0.25), 'dsteel', segs=10, rings=6))
    p.append(B('wb_r2', (0.5, 0.07, 0.07), (0.25, 1.47, -0.1), 'orange', ry=-0.55, bevel=0.01))
    p.append(CY('wb_torch', 0.02, 0.035, 0.24, (0.02, 1.33, 0.05), 'steel', verts=8))
    p.append(CY('wb_tip', 0.012, 0.02, 0.05, (0.02, 1.19, 0.05), 'black', verts=6))
    # gas bottles and the spark curtain behind
    for k, (x, m) in enumerate([(-0.9, 'teal'), (-1.12, 'red')]):
        p.append(CY(f'wb_b{k}', 0.11, 0.11, 1.0, (x, 0.5, -0.3), m, verts=12))
        p.append(SPH(f'wb_bt{k}', (0.11, 0.07, 0.11), (x, 1.0, -0.3), m, segs=10, rings=5))
    p.append(B('wb_cf', (1.9, 0.05, 0.05), (0, 1.55, -0.6), 'dsteel'))
    for x in (-0.95, 0.95):
        p.append(B(f'wb_cp{x}', (0.05, 1.55, 0.05), (x, 0.775, -0.6), 'dsteel'))
        p.append(B(f'wb_cfoot{x}', (0.1, 0.04, 0.5), (x, 0.02, -0.6), 'dsteel'))
    for k in range(6):
        p.append(B(f'wb_cs{k}', (0.29, 1.1, 0.01), (-0.78 + k * 0.31, 0.95, -0.6 + (k % 2) * 0.012), 'orange'))
    # a stool
    p.append(CY('wb_st', 0.17, 0.17, 0.05, (0.55, 0.6, 0.65), 'red', verts=14))
    p.append(CY('wb_stl', 0.03, 0.03, 0.58, (0.55, 0.29, 0.65), 'dsteel', verts=6))
    p.append(CY('wb_stb', 0.2, 0.22, 0.03, (0.55, 0.015, 0.65), 'dsteel', verts=12))
    finish('ws_weldbench', p, weld=[0.02, 1.15, 0.05])


def floorbits():
    """Lived-in floor, in world coords: cables snaking to the walls, cable ramps, mop bucket, wet-floor sign."""
    y = 0.025
    p = [tube('fb_c1', [(-2.3, y, 1.55), (-2.9, y, 2.05), (-3.9, y, 2.2), (-5.6, y, 1.9), (-7.0, y, 2.4), (-8.95, y, 2.5), (-8.95, 0.6, 2.5)], 0.03, 'cable'),
         tube('fb_c2', [(-2.25, y, 1.6), (-2.7, y, 2.3), (-3.3, y, 3.4), (-3.0, y, 5.0), (-3.6, y, 6.8)], 0.025, 'pipe_yel'),
         tube('fb_c3', [(3.4, y, -2.5), (3.9, y, -2.9), (5.2, y, -2.75), (7.0, y, -2.55), (8.6, y, -2.6), (10.95, y, -2.6), (10.95, 0.8, -2.6)], 0.03, 'cable'),
         tube('fb_c4', [(-1.45, y, -6.2), (-2.1, y, -5.6), (-2.6, y, -4.6), (-4.6, y, -4.7), (-6.2, y, -5.5), (-7.6, y, -5.7), (-8.95, y, -5.8), (-8.95, 1.0, -5.8)], 0.028, 'pipe_red')]
    # yellow cable ramps where the cables cross the walkway
    for k, (x, z, ry) in enumerate([(-3.9, 2.2, 0.15), (5.9, -2.65, 0.1), (-2.6, -4.6, 1.4)]):
        p.append(B(f'fb_rp{k}', (0.7, 0.05, 0.28), (x, 0.025, z), 'yellow', ry=ry, bevel=0.02))
        p.append(B(f'fb_rs{k}', (0.12, 0.052, 0.29), (x, 0.026, z), 'black', ry=ry))
    # mop bucket and the wet floor sign next to the puddle by the door
    mx, mz = 9.4, -6.4
    p.append(CY('fb_bk', 0.2, 0.24, 0.34, (mx, 0.2, mz), 'yellow', verts=16))
    p.append(B('fb_bkw', (0.36, 0.05, 0.3), (mx, 0.37, mz + 0.05), 'dsteel'))
    for x in (-0.18, 0.18):
        p.append(CY(f'fb_bkwh{x}', 0.04, 0.04, 0.03, (mx + x, 0.04, mz + 0.18), 'rubber', axis='x', verts=8))
    p.append(CY('fb_mop', 0.018, 0.018, 1.3, (mx + 0.05, 0.85, mz - 0.05), 'wood', verts=6))
    p.append(SPH('fb_mopf', (0.1, 0.06, 0.1), (mx + 0.05, 0.42, mz - 0.05), 'white', segs=8, rings=5))
    sx, sz = 8.5, -5.3
    for s in (-1, 1):
        p.append(B(f'fb_sign{s}', (0.42, 0.62, 0.02), (sx, 0.3, sz + s * 0.08), 'yellow', rx=s * 0.27))
        p.append(B(f'fb_signm{s}', (0.16, 0.16, 0.022), (sx, 0.35, sz + s * 0.081), 'black', rx=s * 0.27, ry=0.785))
    finish('ws_floorbits', p)


for fn in (shell, rig, door, arm, rivet, drone, crane, bench, chest, welder, console, wallscreen, crate, rack,
           feeder, holo, dock, bay, vent, lamp, weapons, case, blueprint, sweeper, weldbench, floorbits):
    fn()
    print('built', fn.__name__)

path = os.path.join(MODEL_DIR, 'workshop_props.glb')
bpy.ops.object.select_all(action='DESELECT')
for o in OUT:
    o.select_set(True)
bpy.ops.export_scene.gltf(
    filepath=path, export_format='GLB', use_selection=True, export_extras=True,
    export_apply=True, export_yup=True, export_texcoords=False, export_normals=True,
    export_materials='EXPORT', export_animations=False, export_cameras=False, export_lights=False,
)
save_blend(os.path.join(BLEND_DIR, 'workshop_props.blend'))
tris = sum(sum(len(p.vertices) - 2 for p in o.data.polygons) for o in OUT)
for o in OUT:
    print(f'  {o.name:20s} {sum(len(p.vertices) - 2 for p in o.data.polygons):6d} tris')
print('exported', path, len(OUT), 'objects', tris, 'tris', os.path.getsize(path) // 1024, 'KB')


def strip_normals(path):
    """Drop NORMAL from every primitive and repack the GLB (the game recomputes normals; the exporter
    already split vertices along sharp edges, so flat and smooth shading both come back right)."""
    import json
    import struct
    b = open(path, 'rb').read()
    jl = struct.unpack('<I', b[12:16])[0]
    j = json.loads(b[20:20 + jl])
    bin_off = 20 + jl + 8
    blob = b[bin_off:bin_off + struct.unpack('<I', b[20 + jl:24 + jl])[0]]
    drop = set()
    for m in j['meshes']:
        for p in m['primitives']:
            if 'NORMAL' in p['attributes']:
                drop.add(p['attributes'].pop('NORMAL'))
    keep_acc = [i for i in range(len(j['accessors'])) if i not in drop]
    amap = {old: new for new, old in enumerate(keep_acc)}
    used_bv = sorted({j['accessors'][i]['bufferView'] for i in keep_acc})
    bmap, out = {}, bytearray()
    new_bvs = []
    for old in used_bv:
        bv = dict(j['bufferViews'][old])
        while len(out) % 4:
            out.append(0)
        chunk = blob[bv.get('byteOffset', 0):bv.get('byteOffset', 0) + bv['byteLength']]
        bv['byteOffset'] = len(out)
        out += chunk
        bmap[old] = len(new_bvs)
        new_bvs.append(bv)
    j['accessors'] = [dict(j['accessors'][i], bufferView=bmap[j['accessors'][i]['bufferView']]) for i in keep_acc]
    j['bufferViews'] = new_bvs
    for m in j['meshes']:
        for p in m['primitives']:
            p['attributes'] = {k: amap[v] for k, v in p['attributes'].items()}
            if 'indices' in p:
                p['indices'] = amap[p['indices']]
    while len(out) % 4:
        out.append(0)
    j['buffers'] = [{'byteLength': len(out)}]
    js = json.dumps(j, separators=(',', ':')).encode()
    while len(js) % 4:
        js += b' '
    total = 12 + 8 + len(js) + 8 + len(out)
    with open(path, 'wb') as f:
        f.write(struct.pack('<III', 0x46546C67, 2, total))
        f.write(struct.pack('<II', len(js), 0x4E4F534A) + js)
        f.write(struct.pack('<II', len(out), 0x004E4942) + bytes(out))


strip_normals(path)
print('without normals', os.path.getsize(path) // 1024, 'KB')

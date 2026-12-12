"""Rocket Ronnie's Adventures, Version 27: tech and robots for the Rocket Tower lair, modelled in Blender.

Philip (12 Dec): "more detail to the lair. It should be full of tech, some robots, very stylish, lots going on."
Uses the same helpers and SF_L_<name> materials as lair.py (shared with the game's lair materials).

Exports assets/models/lair_tech.glb:
  lr_server            a server rack (blinking lights are added in the game)
  lr_reactor           the power core in the Machine Hall (base, glass tube, struts, cap)
  lr_reactor_core      the glowing column inside it (pulses in the game)
  lr_reactor_ring      a ring that spins round the core
  lr_capsule           a suit display pod (a hologram suit turns inside it in the game)
  lr_wallscreen        a wall monitor (screen prop for the game's animated pictures)
  lr_bot, lr_bot_head  CARGO the carry robot (head turns)
  lr_sweeper           a floor-cleaning robot
  lr_drone             a helper drone with see-through rotor blurs
  lr_dog + head/leg/tail  SPROCKET the robot pup (the game moves the legs)
  lr_hoist             the trolley and hook on the gantry crane
  lr_hallpipes         ceiling pipes, cable trays and the gantry, in place in the Machine Hall
  lr_halo              the light ring over the Atrium, in place

    /home/user/bvenv/bin/python tools/blender/lair_tech.py
"""
import math
import os

HERE = os.path.dirname(os.path.abspath(__file__))
_src = open(os.path.join(HERE, 'lair.py')).read()
exec(_src[:_src.index('# ============================================================================== shell')])  # noqa: S102

COL.update({'core': '#7ff8ff', 'chrome': '#c9d1de', 'magenta_l': '#ff4fd8'})


def ring_pts(n, r, a0=0.0):
    return [(math.cos(a0 + i * 2 * PI / n) * r, math.sin(a0 + i * 2 * PI / n) * r) for i in range(n)]


def server():
    p = [B('sv_body', (0.8, 2.3, 0.9), (0, 1.15, 0), 'dsteel', bevel=0.02),
         B('sv_face', (0.68, 2.0, 0.04), (0, 1.15, 0.44), 'black'),
         B('sv_glowL', (0.03, 2.1, 0.03), (-0.37, 1.15, 0.46), 'glow'),
         B('sv_glowR', (0.03, 2.1, 0.03), (0.37, 1.15, 0.46), 'glow'),
         B('sv_top', (0.8, 0.05, 0.9), (0, 2.325, 0), 'trim')]
    for i in range(9):
        p.append(B(f'sv_slot{i}', (0.58, 0.05, 0.02), (0, 0.35 + i * 0.2, 0.47), 'trim'))
    finish('lr_server', p)


def reactor():
    p = [CY('rc_base', 1.85, 1.75, 0.35, (0, 0.175, 0), 'dsteel', verts=24),
         CY('rc_step', 1.35, 1.35, 0.2, (0, 0.45, 0), 'trim', verts=24),
         TOR('rc_floorglow', 1.55, 0.05, (0, 0.36, 0), 'glow', maj=32),
         CY('rc_glass', 0.66, 0.66, 3.8, (0, 2.45, 0), 'glass', verts=20),
         CY('rc_cap', 1.4, 1.5, 0.4, (0, 4.55, 0), 'dsteel', verts=24),
         TOR('rc_capglow', 1.2, 0.04, (0, 4.32, 0), 'glow', maj=32),
         CY('rc_crown', 0.65, 0.8, 0.6, (0, 5.05, 0), 'trim', verts=16),
         CY('rc_collarB', 0.85, 0.85, 0.25, (0, 0.65, 0), 'chrome', verts=20),
         CY('rc_collarT', 0.85, 0.85, 0.25, (0, 4.25, 0), 'chrome', verts=20)]
    for i, (x, z) in enumerate(ring_pts(6, 1.2, PI / 6)):
        p.append(B(f'rc_strut{i}', (0.16, 3.9, 0.16), (x, 2.45, z), 'steel', ry=-math.atan2(z, x)))
        p.append(B(f'rc_light{i}', (0.05, 3.2, 0.05), (x * 1.07, 2.45, z * 1.07), 'amber_l', ry=-math.atan2(z, x)))
    finish('lr_reactor', p)
    finish('lr_reactor_core', [CY('rcc', 0.3, 0.3, 3.6, (0, 0, 0), 'core', verts=12),
                               CY('rcc2', 0.42, 0.42, 0.12, (0, 1.2, 0), 'core', verts=16),
                               CY('rcc3', 0.42, 0.42, 0.12, (0, -1.2, 0), 'core', verts=16)])
    finish('lr_reactor_ring', [TOR('rr', 0.98, 0.06, (0, 0, 0), 'amber_l', maj=32, mn=6)])


def capsule():
    p = [CY('cp_base', 0.95, 1.02, 0.3, (0, 0.15, 0), 'dsteel', verts=24),
         TOR('cp_baseglow', 0.86, 0.03, (0, 0.31, 0), 'glow', maj=32),
         B('cp_spine', (0.5, 3.3, 0.24), (0, 1.75, -0.9), 'trim', bevel=0.03),
         B('cp_spineglow', (0.06, 2.8, 0.26), (0, 1.75, -0.9), 'glow'),
         CY('cp_cap', 0.95, 0.9, 0.35, (0, 3.22, 0), 'dsteel', verts=24),
         TOR('cp_capglow', 0.82, 0.03, (0, 3.03, 0), 'glow', maj=32),
         CY('cp_glass', 0.86, 0.86, 2.7, (0, 1.68, 0), 'glass', verts=24),
         B('cp_plate', (0.7, 0.16, 0.05), (0, 0.18, 1.0), 'navy', bevel=0.01)]
    finish('lr_capsule', p)


def wallscreen():
    p = [B('wsc_bezel', (3.0, 1.75, 0.1), (0, 0, 0.05), 'trim', bevel=0.02),
         B('wsc_glow', (2.6, 0.03, 0.04), (0, -0.9, 0.08), 'glow'),
         B('wsc_bkL', (0.12, 0.5, 0.08), (-1.2, 0, -0.02), 'dsteel'),
         B('wsc_bkR', (0.12, 0.5, 0.08), (1.2, 0, -0.02), 'dsteel')]
    finish('lr_wallscreen', p, screen=[0, 0, 0.101, 2.84, 1.6, 0, 0])


def bot():
    p = [CY('bt_base', 0.32, 0.34, 0.26, (0, 0.17, 0), 'dsteel', verts=16),
         TOR('bt_glow', 0.335, 0.025, (0, 0.1, 0), 'glow', maj=20, mn=4),
         CY('bt_neck', 0.1, 0.1, 0.45, (0, 0.52, 0), 'steel', verts=8),
         B('bt_torso', (0.62, 0.55, 0.42), (0, 1.0, 0), 'white', bevel=0.07),
         B('bt_chest', (0.3, 0.16, 0.02), (0, 1.04, 0.215), 'glow'),
         B('bt_stripe', (0.64, 0.06, 0.44), (0, 0.8, 0), 'orange'),
         SPH('bt_shL', (0.1, 0.1, 0.1), (-0.36, 1.16, 0), 'dsteel'),
         SPH('bt_shR', (0.1, 0.1, 0.1), (0.36, 1.16, 0), 'dsteel')]
    for s in (-1, 1):
        p += [B(f'bt_up{s}', (0.09, 0.09, 0.4), (s * 0.36, 1.1, 0.2), 'steel', rx=0.15),
              B(f'bt_fo{s}', (0.11, 0.11, 0.36), (s * 0.36, 1.05, 0.5), 'white', bevel=0.03),
              B(f'bt_hd{s}', (0.07, 0.14, 0.1), (s * 0.31, 1.05, 0.7), 'dsteel')]
    finish('lr_bot', p)
    h = [SPH('bh_dome', (0.24, 0.2, 0.22), (0, 0, 0), 'white', segs=14, rings=8),
         B('bh_visor', (0.36, 0.1, 0.05), (0, 0.02, 0.19), 'black', bevel=0.02),
         SPH('bh_eyeL', (0.035, 0.035, 0.02), (-0.075, 0.025, 0.218), 'glow', segs=8, rings=4),
         SPH('bh_eyeR', (0.035, 0.035, 0.02), (0.075, 0.025, 0.218), 'glow', segs=8, rings=4),
         CY('bh_ant', 0.012, 0.012, 0.18, (0, 0.27, 0), 'steel', verts=6),
         SPH('bh_tip', (0.03, 0.03, 0.03), (0, 0.37, 0), 'red_l', segs=8, rings=4)]
    finish('lr_bot_head', h)


def sweeper():
    p = [CY('sw_body', 0.36, 0.36, 0.1, (0, 0.07, 0), 'white', verts=20),
         CY('sw_top', 0.3, 0.3, 0.03, (0, 0.135, 0), 'dsteel', verts=20),
         TOR('sw_glow', 0.31, 0.015, (0, 0.15, 0), 'glow', maj=20, mn=4),
         B('sw_bump', (0.5, 0.06, 0.06), (0, 0.06, 0.32), 'orange'),
         SPH('sw_eye', (0.04, 0.03, 0.04), (0, 0.16, 0.2), 'red_l', segs=8, rings=4)]
    finish('lr_sweeper', p)


def drone():
    p = [SPH('dr_body', (0.22, 0.08, 0.22), (0, 0, 0), 'white', segs=12, rings=6),
         SPH('dr_cam', (0.06, 0.06, 0.06), (0, -0.07, 0.1), 'black', segs=8, rings=4),
         B('dr_a1', (0.86, 0.03, 0.05), (0, 0, 0), 'dsteel', ry=PI / 4),
         B('dr_a2', (0.86, 0.03, 0.05), (0, 0, 0), 'dsteel', ry=-PI / 4),
         B('dr_front', (0.16, 0.02, 0.02), (0, 0.02, 0.21), 'glow'),
         B('dr_back', (0.16, 0.02, 0.02), (0, 0.02, -0.21), 'red_l')]
    for i, (x, z) in enumerate(((0.3, 0.3), (-0.3, 0.3), (0.3, -0.3), (-0.3, -0.3))):
        p.append(CY(f'dr_m{i}', 0.05, 0.05, 0.06, (x, 0.03, z), 'dsteel', verts=8))
        p.append(CY(f'dr_r{i}', 0.18, 0.18, 0.006, (x, 0.07, z), 'glass', verts=16))
    finish('lr_drone', p)


def dog():
    p = [B('dg_body', (0.32, 0.24, 0.56), (0, 0.42, 0), 'white', bevel=0.08),
         B('dg_stripe', (0.2, 0.02, 0.42), (0, 0.545, 0), 'orange'),
         B('dg_belly', (0.26, 0.04, 0.4), (0, 0.3, 0), 'dsteel'),
         SPH('dg_light', (0.045, 0.045, 0.02), (0, 0.45, 0.282), 'glow', segs=8, rings=4),
         CY('dg_neck', 0.06, 0.07, 0.14, (0, 0.56, 0.24), 'dsteel', verts=8)]
    finish('lr_dog', p)
    finish('lr_dog_head', [B('dh_head', (0.26, 0.22, 0.28), (0, 0, 0.06), 'white', bevel=0.07),
                           B('dh_snout', (0.16, 0.1, 0.14), (0, -0.05, 0.24), 'dsteel', bevel=0.03),
                           B('dh_visor', (0.22, 0.07, 0.02), (0, 0.03, 0.205), 'black', bevel=0.01),
                           SPH('dh_eyeL', (0.028, 0.028, 0.015), (-0.05, 0.035, 0.216), 'glow', segs=8, rings=4),
                           SPH('dh_eyeR', (0.028, 0.028, 0.015), (0.05, 0.035, 0.216), 'glow', segs=8, rings=4),
                           B('dh_earL', (0.05, 0.15, 0.08), (-0.1, 0.16, -0.02), 'orange', rz=0.3),
                           B('dh_earR', (0.05, 0.15, 0.08), (0.1, 0.16, -0.02), 'orange', rz=-0.3)])
    finish('lr_dog_leg', [CY('dl_leg', 0.045, 0.04, 0.2, (0, -0.1, 0), 'dsteel', verts=8),
                          SPH('dl_foot', (0.055, 0.04, 0.07), (0, -0.21, 0.015), 'white', segs=8, rings=4)])
    finish('lr_dog_tail', [CY('dt_tail', 0.025, 0.02, 0.18, (0, 0.09, 0), 'dsteel', verts=6),
                           SPH('dt_tip', (0.035, 0.035, 0.035), (0, 0.19, 0), 'glow', segs=8, rings=4)])


def hoist():
    p = [B('ho_trolley', (1.0, 0.45, 0.9), (0, 0, 0), 'yellow', bevel=0.03),
         B('ho_stripe', (1.02, 0.1, 0.92), (0, -0.12, 0), 'black'),
         CY('ho_cable', 0.02, 0.02, 2.6, (0, -1.5, 0), 'black', verts=6),
         B('ho_block', (0.3, 0.3, 0.2), (0, -2.85, 0), 'orange', bevel=0.03),
         TOR('ho_hook', 0.12, 0.03, (0, -3.12, 0), 'steel', axis='z', maj=12, mn=4)]
    finish('lr_hoist', p)


def hallpipes():
    """Machine Hall ceiling: three pipes and a cable tray along the hall, drops into the power core, the gantry."""
    p = []
    for i, (z, r, m) in enumerate(((-10.6, 0.16, 'steel'), (-10.1, 0.11, 'orange'), (-9.7, 0.11, 'navy'))):
        p.append(CY(f'hp_p{i}', r, r, 29.4, (25, 8.6, z), m, axis='x', verts=10))
    p.append(B('hp_tray', (29.4, 0.08, 0.7), (25, 8.1, 9.6), 'dsteel'))
    for x in range(12, 40, 4):
        p.append(B(f'hp_hang{x}', (0.08, 1.8, 0.08), (x, 9.1, 9.6), 'dsteel'))
        p.append(B(f'hp_clamp{x}', (0.12, 0.5, 1.3), (x, 8.6, -10.15), 'dsteel'))
        p.append(B(f'hp_cable{x}', (3.6, 0.1, 0.5), (x + 2, 8.17, 9.6), 'black'))
    # pipes into the top of the power core (core at 19, 4.5)
    for i, (dx, dz) in enumerate(((-0.5, 0), (0.5, 0))):
        p.append(CY(f'hp_drop{i}', 0.12, 0.12, 4.2, (19 + dx, 7.5, 4.5 + dz), 'chrome', verts=10))
    # gantry crane over the suit bay: rails along the side walls, a bridge across
    for z in (-12.6, 12.6):
        p.append(B(f'hp_rail{z}', (29.4, 0.3, 0.3), (25, 9.3, z), 'dsteel'))
    p.append(B('hp_bridge', (0.5, 0.55, 25.2), (31, 9.3, 0), 'yellow', bevel=0.03))
    for z in range(-11, 12, 2):
        p.append(B(f'hp_bstripe{z}', (0.52, 0.57, 0.3), (31, 9.3, z), 'black'))
    for z in (-12.6, 12.6):
        p.append(B(f'hp_truck{z}', (1.4, 0.5, 0.6), (31, 9.3, z), 'orange', bevel=0.03))
    finish('lr_hallpipes', p)


def halo():
    p = [TOR('hl_outer', 4.6, 0.08, (0, 6.55, 0), 'glow', maj=48, mn=6),
         TOR('hl_inner', 1.8, 0.06, (0, 6.6, 0), 'glow', maj=32, mn=6),
         CY('hl_hub', 0.5, 0.5, 0.3, (0, 6.75, 0), 'trim', verts=12)]
    for i in range(8):
        a = i * PI / 4
        p.append(B(f'hl_spoke{i}', (2.8, 0.1, 0.14), (math.cos(a) * 3.2, 6.6, math.sin(a) * 3.2), 'trim', ry=-a))
    finish('lr_halo', p)


for fn in (server, reactor, capsule, wallscreen, bot, sweeper, drone, dog, hoist, hallpipes, halo):
    fn()

path = os.path.join(MODEL_DIR, 'lair_tech.glb')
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
src = open(os.path.join(HERE, 'workshop_props.py')).read()
fn_src = src[src.index('def strip_normals'):src.index('\nstrip_normals(path)')]
ns = {'os': os}
exec(fn_src, ns)  # noqa: S102
ns['strip_normals'](path)
print('without normals', os.path.getsize(path) // 1024, 'KB')

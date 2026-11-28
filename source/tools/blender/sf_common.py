"""Shared helpers for SKYFORGE Blender scripts.

Run with the standalone Blender Python module (pip install bpy):
    python tools/blender/suit_parts.py [--render]

Conventions:
  * 1 Blender unit = 1 metre = 1 game unit.
  * Models face -Y in Blender, which the glTF exporter turns into +Z (game forward).
  * Character's left is +X.
  * Materials are named SF_<slot> so the game can repaint them:
      SF_primary (blue plates), SF_secondary (white plates), SF_accent (orange),
      SF_dark (undersuit / joints), SF_glow (thruster + core glow), SF_visor.
"""
import math
import os

import bmesh
import bpy
from mathutils import Matrix, Vector

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
BLEND_DIR = os.path.join(ROOT, 'assets', 'blender')
MODEL_DIR = os.path.join(ROOT, 'assets', 'models')
RENDER_DIR = os.path.join(ROOT, 'assets', 'renders')

PALETTE = {
    'primary': (0.16, 0.29, 0.80),
    'secondary': (0.93, 0.94, 0.97),
    'accent': (1.0, 0.50, 0.10),
    'dark': (0.11, 0.13, 0.22),
    'glow': (0.25, 0.95, 1.0),
    'visor': (0.25, 0.95, 1.0),
    'metal': (0.55, 0.58, 0.64),
}


def reset_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    s = bpy.context.scene
    s.unit_settings.system = 'METRIC'
    bpy.context.preferences.filepaths.save_version = 0
    return s


def mat(name):
    full = 'SF_' + name
    m = bpy.data.materials.get(full)
    if m:
        return m
    m = bpy.data.materials.new(full)
    m.use_nodes = True
    rgb = PALETTE[name]
    lin = [c ** 2.2 for c in rgb]
    b = m.node_tree.nodes.get('Principled BSDF')
    b.inputs['Base Color'].default_value = (*lin, 1.0)
    b.inputs['Roughness'].default_value = 0.35 if name in ('primary', 'secondary', 'accent') else 0.6
    b.inputs['Metallic'].default_value = 0.15 if name in ('primary', 'accent') else 0.0
    if name in ('glow', 'visor'):
        b.inputs['Emission Color'].default_value = (*lin, 1.0)
        b.inputs['Emission Strength'].default_value = 2.0
        b.inputs['Roughness'].default_value = 0.1
    m.diffuse_color = (*lin, 1.0)  # workbench preview colour
    return m


def _obj_from_bm(name, bm, material):
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    ob = bpy.data.objects.new(name, me)
    bpy.context.collection.objects.link(ob)
    ob.data.materials.append(material)
    return ob


def _bevel(ob, width, segs=2, angle=None):
    if width <= 0:
        return
    md = ob.modifiers.new('Bevel', 'BEVEL')
    md.width = width
    md.segments = segs
    md.limit_method = 'ANGLE'
    md.angle_limit = math.radians(angle or 40)
    md.harden_normals = False


def tbox(name, size, loc, material, top=(1, 1), bot=(1, 1), bevel=0.02, rot=(0, 0, 0), shift_top=(0, 0), segs=2):
    """Box of size (x,y,z) centred at loc. top/bot scale the +Z / -Z faces in x,y.
    shift_top moves the top face in x,y (to lean a shape)."""
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    for v in bm.verts:
        if v.co.z > 0:
            v.co.x *= top[0]; v.co.y *= top[1]
            v.co.x += shift_top[0] / size[0]; v.co.y += shift_top[1] / size[1]
        else:
            v.co.x *= bot[0]; v.co.y *= bot[1]
        v.co.x *= size[0]; v.co.y *= size[1]; v.co.z *= size[2]
    ob = _obj_from_bm(name, bm, material)
    ob.rotation_euler = rot
    ob.location = loc
    _bevel(ob, bevel, segs)
    return ob


def ell(name, radii, loc, material, segs=16, rings=10, rot=(0, 0, 0), cut_below=None, flat=False):
    """Ellipsoid. cut_below: drop vertices with local z < value (fraction of radius)."""
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=segs, v_segments=rings, radius=1.0)
    if cut_below is not None:
        kill = [v for v in bm.verts if v.co.z < cut_below - 1e-6]
        bmesh.ops.delete(bm, geom=kill, context='VERTS')
        # cap the hole
        edges = [e for e in bm.edges if e.is_boundary]
        if edges:
            bmesh.ops.holes_fill(bm, edges=edges, sides=0)
    for v in bm.verts:
        v.co.x *= radii[0]; v.co.y *= radii[1]; v.co.z *= radii[2]
    ob = _obj_from_bm(name, bm, material)
    ob.location = loc
    ob.rotation_euler = rot
    if not flat:
        for p in ob.data.polygons:
            p.use_smooth = True
    return ob


def cyl(name, r1, r2, depth, loc, material, verts=16, rot=(0, 0, 0), bevel=0.0, smooth=True, sx=1.0, sy=1.0):
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=verts, radius1=r1, radius2=r2, depth=depth)
    for v in bm.verts:
        v.co.x *= sx; v.co.y *= sy
    ob = _obj_from_bm(name, bm, material)
    ob.location = loc
    ob.rotation_euler = rot
    if smooth:
        for p in ob.data.polygons:
            p.use_smooth = True
        ob.data.set_sharp_from_angle(angle=math.radians(50))
    _bevel(ob, bevel, 1)
    return ob


def torus(name, R, r, loc, material, rot=(0, 0, 0), maj=24, mn=8):
    bpy.ops.mesh.primitive_torus_add(major_radius=R, minor_radius=r, major_segments=maj, minor_segments=mn, location=loc, rotation=rot)
    ob = bpy.context.active_object
    ob.name = name
    ob.data.materials.append(material)
    bpy.ops.object.shade_smooth()
    return ob


def hexprism(name, r, depth, loc, material, rot=(math.pi / 2, 0, 0)):
    return cyl(name, r, r, depth, loc, material, verts=6, rot=rot, smooth=False)


def mirror_x(objs):
    """Duplicate objects mirrored across X (for the right side). Names swap _L -> _R."""
    out = []
    for o in objs:
        c = o.copy()
        c.data = o.data.copy()
        bpy.context.collection.objects.link(c)
        c.name = o.name.replace('_L', '_R')
        c.location.x = -o.location.x
        c.rotation_euler = (o.rotation_euler.x, -o.rotation_euler.y, -o.rotation_euler.z)
        c.scale.x = -o.scale.x
        out.append(c)
    return out


def join(name, objs):
    """Apply modifiers + transforms and join into one object named `name`."""
    bpy.ops.object.select_all(action='DESELECT')
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    for o in objs:
        bpy.context.view_layer.objects.active = o
        for md in list(o.modifiers):
            bpy.ops.object.modifier_apply(modifier=md.name)
    bpy.context.view_layer.objects.active = objs[0]
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    if len(objs) > 1:
        bpy.ops.object.join()
    ob = bpy.context.active_object
    ob.name = name
    ob.data.name = name
    # fix normals after negative-scale mirrors
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.mesh.normals_make_consistent(inside=False)
    bpy.ops.object.mode_set(mode='OBJECT')
    return ob


def export_glb(path, objects=None):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    bpy.ops.object.select_all(action='DESELECT')
    if objects:
        for o in objects:
            o.select_set(True)
    bpy.ops.export_scene.gltf(
        filepath=path, export_format='GLB', use_selection=bool(objects),
        export_apply=True, export_yup=True, export_texcoords=False, export_normals=True,
        export_materials='EXPORT', export_animations=False, export_cameras=False, export_lights=False,
    )


def save_blend(path):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    bpy.ops.wm.save_as_mainfile(filepath=path)

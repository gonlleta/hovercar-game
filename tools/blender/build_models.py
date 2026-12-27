"""Genera los modelos .glb del juego (Blender 4.x, modo headless).

  blender -b --python tools/blender/build_models.py -- public/models [previews_dir]

Convenciones del juego (Three.js): unidades en metros, Y arriba, el FRENTE de los vehículos apunta a -Z.
En Blender (Z arriba) el frente va hacia +Y: el exportador glTF (+Y arriba) convierte +Y(Blender) -> -Z(glTF).
Origen en el centro de la base (z=0 = punto más bajo), escala 1, rotación 0.
"""
import bpy, bmesh, math, sys, os
from mathutils import Vector, Matrix

args = sys.argv[sys.argv.index('--') + 1:]
OUT = args[0]
PREV = args[1] if len(args) > 1 else None
os.makedirs(OUT, exist_ok=True)

def lin(c): return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4
def hexc(h): return tuple(lin(((h >> s) & 255) / 255) for s in (16, 8, 0))

class Model:
    def __init__(self, name):
        bpy.ops.wm.read_factory_settings(use_empty=True)
        self.name = name; self.bms = {}; self.spec = {}
    def mat(self, name, color, metal=0.0, rough=0.5, emit=None, strength=0.0, bevel=True):
        self.spec[name] = dict(color=color, metal=metal, rough=rough, emit=emit, strength=strength, bevel=bevel)
        self.bms[name] = bmesh.new()
    def bm(self, n): return self.bms[n]

def _xf(bm, verts, M): bmesh.ops.transform(bm, matrix=M, verts=verts)

def box(m, mat, c, s, rot=None):
    bm = m.bm(mat); v = bmesh.ops.create_cube(bm, size=1.0)['verts']
    M = Matrix.Translation(Vector(c)) @ (rot if rot else Matrix.Identity(4)) @ Matrix.Diagonal(Vector((s[0], s[1], s[2], 1)))
    _xf(bm, v, M)

def cyl(m, mat, c, r1, r2, h, axis='Z', seg=16):
    bm = m.bm(mat); v = bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=seg, radius1=r1, radius2=r2, depth=h)['verts']
    R = {'Z': Matrix.Identity(4), 'Y': Matrix.Rotation(-math.pi / 2, 4, 'X'), 'X': Matrix.Rotation(math.pi / 2, 4, 'Y')}[axis]
    _xf(bm, v, Matrix.Translation(Vector(c)) @ R)

def torus(m, mat, c, R_, r_, axis='Y', nu=28, nv=6):
    bm = m.bm(mat); vs = []
    for i in range(nu):
        a = 2 * math.pi * i / nu
        for j in range(nv):
            b = 2 * math.pi * j / nv
            vs.append(bm.verts.new(((R_ + r_ * math.cos(b)) * math.cos(a), (R_ + r_ * math.cos(b)) * math.sin(a), r_ * math.sin(b))))
    for i in range(nu):
        for j in range(nv):
            bm.faces.new((vs[i * nv + j], vs[((i + 1) % nu) * nv + j], vs[((i + 1) % nu) * nv + (j + 1) % nv], vs[i * nv + (j + 1) % nv]))
    R = {'Z': Matrix.Identity(4), 'Y': Matrix.Rotation(-math.pi / 2, 4, 'X'), 'X': Matrix.Rotation(math.pi / 2, 4, 'Y')}[axis]
    _xf(bm, vs, Matrix.Translation(Vector(c)) @ R)

def loft(m, mat, st, xoff=0.0):
    """st: [(y, half_w_bottom, half_w_top, z_bottom, z_top)] ordenado de atrás hacia adelante; sección trapezoidal."""
    bm = m.bm(mat); rings = []
    for (y, wb, wt, zb, zt) in st:
        rings.append([bm.verts.new((xoff - wb, y, zb)), bm.verts.new((xoff + wb, y, zb)), bm.verts.new((xoff + wt, y, zt)), bm.verts.new((xoff - wt, y, zt))])
    for a, b in zip(rings[:-1], rings[1:]):
        for k in range(4):
            bm.faces.new((a[k], a[(k + 1) % 4], b[(k + 1) % 4], b[k]))
    bm.faces.new(rings[0][::-1]); bm.faces.new(rings[-1])
    bmesh.ops.recalc_face_normals(bm, faces=list(bm.faces))

def interp(st, y, idx):
    for a, b in zip(st[:-1], st[1:]):
        if a[0] <= y <= b[0]:
            t = (y - a[0]) / (b[0] - a[0]); return a[idx] + (b[idx] - a[idx]) * t
    return st[-1][idx] if y > st[-1][0] else st[0][idx]

def surface_panel(m, mat, st, y0, y1, hw, xoff=0.0, lift=0.012):
    """Panel fino que sigue la pendiente de la cara superior del casco."""
    ys = [y0, (y0 + y1) / 2, y1]
    loft(m, mat, [(y, hw, hw * 0.95, interp(st, y, 4) - 0.02, interp(st, y, 4) + lift) for y in ys], xoff)

def spin_about_y(c, ang):
    return Matrix.Translation(Vector(c)) @ Matrix.Rotation(ang, 4, 'Y')

def finalize(m, preview_view=None, ground=True):
    objs = []
    for name, bm in m.bms.items():
        if not bm.faces: continue
        sp = m.spec[name]
        me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free()
        ob = bpy.data.objects.new(name, me); bpy.context.collection.objects.link(ob); objs.append(ob)
        mt = bpy.data.materials.new(name); mt.use_nodes = True; b = mt.node_tree.nodes['Principled BSDF']
        b.inputs['Base Color'].default_value = (*hexc(sp['color']), 1); b.inputs['Metallic'].default_value = sp['metal']; b.inputs['Roughness'].default_value = sp['rough']
        if sp['emit'] is not None:
            b.inputs['Emission Color'].default_value = (*hexc(sp['emit']), 1); b.inputs['Emission Strength'].default_value = sp['strength']
        me.materials.append(mt)
    # base en z=0
    minz = min(v.co.z for o in objs for v in o.data.vertices) if ground else 0.0
    for o in objs:
        for v in o.data.vertices: v.co.z -= minz
    tris = 0
    for o in objs:
        bpy.context.view_layer.objects.active = o; o.select_set(True)
        if m.spec[o.name]['bevel']:  # biseles marcados (limitados por ángulo)
            md = o.modifiers.new('Bevel', 'BEVEL'); md.width = 0.018; md.segments = 2; md.limit_method = 'ANGLE'; md.angle_limit = math.radians(30); md.harden_normals = False
            bpy.ops.object.modifier_apply(modifier=md.name)
        # smooth shading por ángulo: aristas > 35° quedan duras, el resto suave
        bm = bmesh.new(); bm.from_mesh(o.data); bm.edges.ensure_lookup_table()
        for f in bm.faces: f.smooth = True
        for e in bm.edges:
            e.smooth = not (len(e.link_faces) == 2 and e.calc_face_angle(0) > math.radians(35))
        bm.to_mesh(o.data); bm.free()
        if hasattr(o.data, 'use_auto_smooth'): o.data.use_auto_smooth = True; o.data.auto_smooth_angle = math.pi  # Blender 4.0
        o.data.update(); tris += sum(len(p.vertices) - 2 for p in o.data.polygons)
        bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    allv = [o.matrix_world @ v.co for o in objs for v in o.data.vertices]
    bb = [(min(c[i] for c in allv), max(c[i] for c in allv)) for i in range(3)]
    print(f'[{m.name}] tris={tris} bbox X={bb[0][0]:.2f}..{bb[0][1]:.2f} Y(frente +)={bb[1][0]:.2f}..{bb[1][1]:.2f} Z={bb[2][0]:.2f}..{bb[2][1]:.2f}')
    bpy.ops.object.select_all(action='SELECT')
    bpy.ops.export_scene.gltf(filepath=os.path.join(OUT, m.name + '.glb'), export_format='GLB', use_selection=True, export_apply=True, export_yup=True,
                              export_cameras=False, export_lights=False, export_materials='EXPORT')
    if PREV and preview_view: render_preview(m.name, *preview_view)

def render_preview(name, cam_loc, target, size=(900, 560)):
    sc = bpy.context.scene; sc.render.engine = 'CYCLES'; sc.cycles.samples = 24; sc.cycles.device = 'CPU'
    sc.render.resolution_x, sc.render.resolution_y = size
    w = bpy.data.worlds.new('w'); w.use_nodes = True; w.node_tree.nodes['Background'].inputs[0].default_value = (0.02, 0.04, 0.07, 1); sc.world = w
    cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam')); bpy.context.collection.objects.link(cam); sc.camera = cam
    cam.location = Vector(cam_loc); cam.rotation_euler = (Vector(target) - cam.location).to_track_quat('-Z', 'Y').to_euler(); cam.data.lens = 40
    for loc, e, col in [((-4, -5, 6), 400, (1, 0.9, 0.8)), ((5, 4, 3), 250, (0.4, 0.6, 1)), ((0, -6, 1.5), 120, (1, 0.5, 0.7))]:
        l = bpy.data.objects.new('l', bpy.data.lights.new('l', 'AREA')); l.data.energy = e; l.data.size = 3; l.data.color = col; l.location = loc
        l.rotation_euler = (Vector((0, 0, 0.8)) - l.location).to_track_quat('-Z', 'Y').to_euler(); bpy.context.collection.objects.link(l)
    sc.render.filepath = os.path.join(PREV, name + '.png'); bpy.ops.render.render(write_still=True)

PAINT = 0xc4121f; BLACK = 0x101114; GLASS = 0x05070d; DARK = 0x2a2d35

def hovercar():
    m = Model('hovercar')
    m.mat('paint_red', PAINT, 0.85, 0.28); m.mat('black_matte', BLACK, 0.3, 0.8); m.mat('glass', GLASS, 1.0, 0.06, bevel=False)
    m.mat('metal_dark', DARK, 0.9, 0.4); m.mat('emit_amber', 0xff8a1c, 0, 0.4, 0xff8a1c, 7, False); m.mat('emit_tail', 0xff1426, 0, 0.4, 0xff1426, 8, False)
    m.mat('emit_cyan', 0x30e6ff, 0, 0.4, 0x30e6ff, 6, False); m.mat('emit_white', 0xcfeaff, 0, 0.4, 0xcfeaff, 6, False)
    H = [(-2.1, .82, .64, .20, .66), (-1.4, .98, .82, .17, .70), (-0.3, .98, .86, .16, .66), (0.6, .95, .88, .16, .60), (1.5, .84, .76, .17, .48), (2.1, .55, .46, .22, .38)]
    loft(m, 'paint_red', H)
    # parabrisas oscuro inclinado + cabina
    loft(m, 'glass', [(-1.2, .70, .54, .68, .96), (-0.35, .66, .50, .66, 1.08), (0.15, .66, .50, .62, 1.08), (0.95, .74, .70, .56, .60)])
    box(m, 'black_matte', (0, -0.1, 1.092), (0.92, 0.5, 0.03))                      # techo mate
    for s in (-1, 1):
        surface_panel(m, 'black_matte', H, 0.85, 1.4, 0.17, 0.3 * s)               # tomas del capó
        box(m, 'black_matte', (s * 0.975, 0.5, 0.36), (0.05, 0.9, 0.10))           # toma lateral
        box(m, 'black_matte', (s * 1.03, 0, 0.215), (0.07, 3.2, 0.09))             # faldones
    box(m, 'black_matte', (0, 2.12, 0.195), (1.55, 0.5, 0.035))                     # splitter frontal
    box(m, 'black_matte', (0, 2.09, 0.30), (0.6, 0.03, 0.10))                       # toma frontal
    for s in (-1, 1): box(m, 'emit_white', (s * 0.5, 1.98, 0.325), (0.32, 0.14, 0.06), spin_about_y((0, 0, 0), 0).to_3x3().to_4x4())
    # difusor trasero + aletas
    box(m, 'black_matte', (0, -2.05, 0.12), (1.65, 0.75, 0.06))
    for i in range(-3, 4): box(m, 'black_matte', (i * 0.22, -2.05, 0.06), (0.03, 0.75, 0.12))
    # alerón: pala + endplates + soportes
    box(m, 'black_matte', (0, -1.82, 1.0), (1.95, 0.5, 0.045))
    for s in (-1, 1):
        box(m, 'black_matte', (s * 0.97, -1.82, 0.9), (0.035, 0.55, 0.38))
        box(m, 'black_matte', (s * 0.5, -1.85, 0.82), (0.07, 0.12, 0.3))
    # turbinas circulares traseras: carcasa, aro ámbar emisivo, núcleo y aspas
    for s in (-1, 1):
        cx = s * 0.55; cz = 0.34
        cyl(m, 'metal_dark', (cx, -2.18, cz), 0.25, 0.25, 0.46, 'Y')
        torus(m, 'emit_amber', (cx, -2.42, cz), 0.215, 0.032, 'Y')
        cyl(m, 'black_matte', (cx, -2.3, cz), 0.2, 0.2, 0.05, 'Y')
        cyl(m, 'metal_dark', (cx, -2.33, cz), 0.05, 0.05, 0.08, 'Y', 12)
        for k in range(8):
            box(m, 'metal_dark', (cx, -2.34, cz), (0.015, 0.03, 0.34), Matrix.Rotation(k * math.pi / 8, 4, 'Y'))
        for k in range(8):  # tornillos del aro
            a = k * math.pi / 4; cyl(m, 'metal_dark', (cx + 0.27 * math.cos(a), -2.4, cz + 0.27 * math.sin(a)), 0.02, 0.02, 0.05, 'Y', 6)
    box(m, 'emit_tail', (0, -2.13, 0.625), (1.56, 0.08, 0.05))                     # barra de freno horizontal
    # estabilizadores laterales + luces inferiores
    for s in (-1, 1):
        loft(m, 'paint_red', [(-1.2, .15, .13, .14, .30), (0, .17, .14, .13, .33), (1.1, .05, .04, .16, .24)], 1.33 * s)
        box(m, 'black_matte', (s * 1.1, -0.1, 0.25), (0.45, 0.35, 0.05))
        box(m, 'black_matte', (s * 1.33, -1.25, 0.46), (0.04, 0.5, 0.3))            # aleta
        box(m, 'emit_cyan', (s * 1.33, -0.05, 0.12), (0.14, 2.0, 0.025))            # luz inferior
        box(m, 'emit_cyan', (s * 1.485, -0.05, 0.25), (0.02, 1.8, 0.03))            # tira lateral
    finalize(m, ((-4.5, -6.5, 2.6), (0, 0, 0.55)))

def sedan():
    m = Model('traffic_sedan')
    m.mat('paint', 0xe6e8ee, 0.8, 0.3); m.mat('black_matte', BLACK, 0.3, 0.8); m.mat('glass', GLASS, 1.0, 0.06, bevel=False)
    m.mat('metal_dark', DARK, 0.9, 0.4); m.mat('emit_tail', 0xff1426, 0, 0.4, 0xff1426, 8, False)
    m.mat('emit_head', 0xcfeaff, 0, 0.4, 0xcfeaff, 6, False); m.mat('emit_under', 0xff30c0, 0, 0.4, 0xff30c0, 6, False)
    H = [(-2.2, .85, .70, .22, .78), (-1.2, .95, .85, .20, .85), (0.4, .95, .85, .20, .80), (1.5, .90, .80, .20, .60), (2.2, .60, .50, .24, .42)]
    loft(m, 'paint', H)
    loft(m, 'glass', [(-1.3, .70, .55, .80, 1.0), (-0.5, .68, .52, .80, 1.18), (0.3, .68, .52, .76, 1.16), (1.1, .76, .70, .60, .64)])
    box(m, 'black_matte', (0, -0.1, 1.19), (0.95, 0.7, 0.03))
    for s in (-1, 1):
        box(m, 'black_matte', (s * 0.99, 0, 0.26), (0.06, 3.6, 0.1))
        box(m, 'emit_under', (s * 0.97, 0, 0.17), (0.04, 3.0, 0.03))
        box(m, 'emit_head', (s * 0.62, 2.12, 0.34), (0.4, 0.12, 0.06))
        box(m, 'black_matte', (s * 0.97, -2.0, 0.72), (0.04, 0.5, 0.26))        # aletas traseras
    box(m, 'black_matte', (0, 2.2, 0.22), (1.5, 0.4, 0.035)); box(m, 'black_matte', (0, -2.15, 0.15), (1.5, 0.5, 0.06))
    box(m, 'black_matte', (0, -1.95, 0.93), (1.7, 0.4, 0.04))                  # alerón
    box(m, 'emit_tail', (0, -2.23, 0.7), (1.55, 0.06, 0.07))                   # luz trasera continua
    for s in (-1, 1): box(m, 'metal_dark', (s * 0.5, -2.28, 0.3), (0.36, 0.1, 0.14))
    finalize(m, ((-5, -7, 3), (0, 0, 0.7)))

def van():
    m = Model('traffic_van')
    m.mat('paint', 0xdfe3ea, 0.7, 0.35); m.mat('black_matte', BLACK, 0.3, 0.8); m.mat('glass', GLASS, 1.0, 0.06, bevel=False)
    m.mat('metal_dark', DARK, 0.9, 0.4); m.mat('emit_tail', 0xff1426, 0, 0.4, 0xff1426, 8, False)
    m.mat('emit_head', 0xcfeaff, 0, 0.4, 0xcfeaff, 6, False); m.mat('emit_under', 0x30e6ff, 0, 0.4, 0x30e6ff, 6, False)
    H = [(-2.5, .95, .88, .24, 1.75), (-1.2, 1.0, .95, .22, 1.85), (1.2, 1.0, .95, .22, 1.85), (2.0, .98, .90, .22, 1.45), (2.5, .75, .65, .28, .85)]
    loft(m, 'paint', H)
    loft(m, 'glass', [(1.25, .90, .88, 1.38, 1.76), (2.0, .88, .80, 1.12, 1.46)])
    box(m, 'black_matte', (0, -0.35, 1.93), (1.6, 2.4, 0.1))                    # pod de techo
    for k in range(3): box(m, 'black_matte', (0, -1.4 + k * 1.0, 1.99), (1.3, 0.06, 0.05))
    for s in (-1, 1):
        box(m, 'black_matte', (s * 1.01, 0, 0.3), (0.07, 4.6, 0.12))
        box(m, 'emit_under', (s * 0.98, 0, 0.2), (0.04, 4.0, 0.03))
        box(m, 'emit_tail', (s * 0.86, -2.52, 1.0), (0.12, 0.06, 0.9))            # barras verticales traseras
        box(m, 'emit_head', (s * 0.55, 2.47, 0.62), (0.34, 0.1, 0.08))
        box(m, 'metal_dark', (s * 0.4, -2.55, 0.4), (0.4, 0.14, 0.2))
        box(m, 'black_matte', (s * 1.0, 0.6, 0.95), (0.05, 0.05, 1.0))            # línea de puerta lateral
    box(m, 'black_matte', (0, -2.52, 1.0), (0.04, 0.05, 1.6)); box(m, 'black_matte', (0, -2.52, 1.35), (1.7, 0.05, 0.04))  # puertas traseras
    box(m, 'black_matte', (0, 2.5, 0.28), (1.4, 0.3, 0.04))
    finalize(m, ((-5.5, -8, 3.5), (0, 0, 0.9)))

def street_lamp():
    m = Model('street_lamp')
    m.mat('metal_dark', DARK, 0.9, 0.4); m.mat('black_matte', BLACK, 0.3, 0.8)
    m.mat('emit_cyan', 0x30e6ff, 0, 0.4, 0x30e6ff, 6, False); m.mat('emit_lamp', 0xffb878, 0, 0.4, 0xffb878, 9, False)
    box(m, 'metal_dark', (0, 0, 0.15), (0.55, 0.55, 0.3)); cyl(m, 'black_matte', (0, 0, 0.36), 0.22, 0.2, 0.12, 'Z', 12)
    cyl(m, 'metal_dark', (0, 0, 4.6), 0.15, 0.1, 8.6, 'Z', 12)
    for z in (1.2, 3.0, 5.0, 7.2): cyl(m, 'black_matte', (0, 0, z), 0.17, 0.17, 0.08, 'Z', 12)
    cyl(m, 'emit_cyan', (0, 0, 2.1), 0.15, 0.15, 0.05, 'Z', 12); cyl(m, 'emit_cyan', (0, 0, 6.2), 0.13, 0.13, 0.05, 'Z', 12)
    box(m, 'metal_dark', (0.9, 0, 8.85), (1.9, 0.14, 0.14))                                     # brazo
    box(m, 'metal_dark', (0.55, 0, 8.5), (1.0, 0.09, 0.09), Matrix.Rotation(-0.6, 4, 'Y'))       # refuerzo diagonal
    box(m, 'black_matte', (1.7, 0, 8.93), (1.0, 0.5, 0.14)); box(m, 'black_matte', (1.7, 0, 9.02), (0.8, 0.4, 0.05))
    box(m, 'emit_lamp', (1.7, 0, 8.855), (0.86, 0.4, 0.02))                                      # panel de luz hacia abajo
    box(m, 'metal_dark', (0, 0, 8.35), (0.9, 0.1, 0.08))                                         # travesaño de cables
    for s in (-1, 1): cyl(m, 'black_matte', (s * 0.35, 0, 8.45), 0.035, 0.035, 0.12, 'Z', 8)
    finalize(m, ((6, -6, 5), (0.5, 0, 4.2)))

def sign_bracket():
    m = Model('sign_bracket')
    m.mat('metal_dark', DARK, 0.9, 0.4); m.mat('black_matte', BLACK, 0.3, 0.8); m.mat('emit_amber', 0xff8a1c, 0, 0.4, 0xff8a1c, 6, False)
    # marco del cartel (plano del cartel 2.2 x 6.6 centrado en el origen, normal +Z)
    for y in (-3.33, 3.33): box(m, 'metal_dark', (0, y, -0.02), (2.4, 0.13, 0.16))
    for x in (-1.13, 1.13): box(m, 'metal_dark', (x, 0, -0.02), (0.13, 6.6, 0.16))
    for x in (-0.6, 0.6):
        for y in (-2.2, 2.2):
            cyl(m, 'metal_dark', (x, y, -0.45), 0.05, 0.05, 0.7, 'Z', 6)
            box(m, 'black_matte', (x, y, -0.82), (0.32, 0.32, 0.05))
    cyl(m, 'black_matte', (0.85, 0, -0.55), 0.035, 0.035, 6.0, 'Y', 6)                           # conducto
    for y in (-2.4, 0, 2.4): box(m, 'metal_dark', (0.85, y, -0.55), (0.1, 0.08, 0.1))
    box(m, 'black_matte', (0, 3.5, 0.12), (0.7, 0.14, 0.12)); box(m, 'emit_amber', (0, 3.45, 0.2), (0.5, 0.06, 0.03))
    finalize(m, ((4, 5, 2), (0, 0, 0)), ground=False)  # marco local del cartel: se rota +90° en X al instanciar

for f in (hovercar, sedan, van, street_lamp, sign_bracket): f()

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
    sc = bpy.context.scene; sc.render.engine = 'CYCLES'; sc.cycles.samples = 24; sc.cycles.device = 'CPU'; sc.cycles.use_denoising = False
    sc.render.resolution_x, sc.render.resolution_y = size
    w = bpy.data.worlds.new('w'); w.use_nodes = True; w.node_tree.nodes['Background'].inputs[0].default_value = (0.02, 0.04, 0.07, 1); sc.world = w
    cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam')); bpy.context.collection.objects.link(cam); sc.camera = cam
    cam.location = Vector(cam_loc); cam.rotation_euler = (Vector(target) - cam.location).to_track_quat('-Z', 'Y').to_euler(); cam.data.lens = 40
    for loc, e, col in [((-4, -5, 6), 400, (1, 0.9, 0.8)), ((5, 4, 3), 250, (0.4, 0.6, 1)), ((0, -6, 1.5), 120, (1, 0.5, 0.7))]:
        l = bpy.data.objects.new('l', bpy.data.lights.new('l', 'AREA')); l.data.energy = e; l.data.size = 3; l.data.color = col; l.location = loc
        l.rotation_euler = (Vector((0, 0, 0.8)) - l.location).to_track_quat('-Z', 'Y').to_euler(); bpy.context.collection.objects.link(l)
    sc.render.filepath = os.path.join(PREV, name + '.png'); bpy.ops.render.render(write_still=True)

# ---------------------------------------------------------------------------------------------------------------
# Casco suave por secciones (superelipse): permite carrocerías redondeadas, paneles con juntas y biseles.
# stations: [(y, half_width, z_low, z_high)] ordenadas por y (frente del vehículo = +Y)
# ---------------------------------------------------------------------------------------------------------------
def _hermite(st, y):
    ys = [s[0] for s in st]
    if y <= ys[0]: return st[0][1:]
    if y >= ys[-1]: return st[-1][1:]
    i = max(k for k in range(len(ys) - 1) if ys[k] <= y)
    def tan(k):
        a, b = max(k - 1, 0), min(k + 1, len(st) - 1)
        return [(st[b][j] - st[a][j]) / (ys[b] - ys[a]) for j in (1, 2, 3)]
    h = ys[i + 1] - ys[i]; t = (y - ys[i]) / h
    m0, m1 = tan(i), tan(i + 1)
    h00, h10, h01, h11 = 2*t**3 - 3*t**2 + 1, t**3 - 2*t**2 + t, -2*t**3 + 3*t**2, t**3 - t**2
    return tuple(h00 * st[i][j + 1] + h10 * h * m0[j] + h01 * st[i + 1][j + 1] + h11 * h * m1[j] for j in range(3))

def hull(m, mat, st, y0=None, y1=None, n=3.2, N=20, step=0.16, scale=(1, 1, 1), xoff=0.0, dz=0.0):
    y0 = st[0][0] if y0 is None else y0; y1 = st[-1][0] if y1 is None else y1
    bm = m.bm(mat); k = max(2, math.ceil((y1 - y0) / step)); rings = []
    for i in range(k + 1):
        y = y0 + (y1 - y0) * i / k; hw, zl, zh = _hermite(st, y)
        hw *= scale[0]; zc = (zl + zh) / 2 + dz; hh = (zh - zl) / 2 * scale[2]
        ring = []
        for j in range(N):
            t = 2 * math.pi * j / N; c, s_ = math.cos(t), math.sin(t)
            ring.append(bm.verts.new((xoff + hw * math.copysign(abs(c) ** (2 / n), c), y, zc + hh * math.copysign(abs(s_) ** (2 / n), s_))))
        rings.append(ring)
    for a, b in zip(rings[:-1], rings[1:]):
        for j in range(N): bm.faces.new((a[j], a[(j + 1) % N], b[(j + 1) % N], b[j]))
    bm.faces.new(rings[0][::-1]); bm.faces.new(rings[-1])
    bmesh.ops.recalc_face_normals(bm, faces=list(bm.faces))

def paneled(m, mat, seam_mat, st, cuts, gap=0.014, **kw):
    """Casco dividido en paneles con juntas (la junta se rellena con un casco negro más pequeño)."""
    edges = [st[0][0]] + [c for c in cuts] + [st[-1][0]]
    for a, b in zip(edges[:-1], edges[1:]):
        ya = a + (gap / 2 if a != edges[0] else 0); yb = b - (gap / 2 if b != edges[-1] else 0)
        hull(m, mat, st, ya, yb, **kw)
    for c in cuts: hull(m, seam_mat, st, c - gap, c + gap, scale=(0.985, 1, 0.985), **kw)

def dots(m, mat, p0, p1, n, size=0.03, axis_pad=0.0):
    for i in range(n):
        t = i / (n - 1); box(m, mat, tuple(p0[k] + (p1[k] - p0[k]) * t for k in range(3)), (size, size, size))

def mats_common(m):
    m.mat('black_matte', 0x0d0e10, 0.2, 0.55); m.mat('glass', 0x020306, 1.0, 0.05, bevel=False)
    m.mat('metal_dark', 0x30333b, 1.0, 0.32)

def intake(m, c, w, h, slats):
    box(m, 'black_matte', c, (0.04, w, h))
    for i in range(slats): box(m, 'metal_dark', (c[0] + math.copysign(0.012, c[0]), c[1], c[2] - h / 2 + h * (i + 0.5) / slats), (0.03, w * 0.92, 0.012))

def turbine(m, cx, cz, y_rear):
    cyl(m, 'metal_dark', (cx, y_rear + 0.2, cz), 0.26, 0.26, 0.42, 'Y', 24)             # carcasa metálica
    cyl(m, 'black_matte', (cx, y_rear + 0.12, cz), 0.235, 0.235, 0.05, 'Y', 24)           # fondo profundo
    for r_, d in ((0.19, 0.20), (0.12, 0.17)):                                           # anillos concéntricos hundidos
        torus(m, 'metal_dark', (cx, y_rear + d, cz), r_, 0.012, 'Y', 24, 5)
    cyl(m, 'metal_dark', (cx, y_rear + 0.14, cz), 0.04, 0.04, 0.1, 'Y', 12)
    for k in range(10): box(m, 'metal_dark', (cx, y_rear + 0.16, cz), (0.012, 0.012, 0.36), Matrix.Rotation(k * math.pi / 10, 4, 'Y'))
    torus(m, 'emit_amber', (cx, y_rear + 0.005, cz), 0.248, 0.011, 'Y', 32, 5)             # SÓLO un aro fino emisivo en el borde

def hovercar():
    m = Model('hovercar'); mats_common(m)
    m.mat('paint_red', 0x7a0c16, 0.9, 0.25)
    m.mat('emit_amber', 0xffa51f, 0, 0.4, 0xffa51f, 3.5, False); m.mat('emit_tail', 0xff1426, 0, 0.4, 0xff1426, 4, False)
    m.mat('emit_cyan', 0x30e6ff, 0, 0.4, 0x30e6ff, 3, False); m.mat('emit_white', 0xcfeaff, 0, 0.4, 0xcfeaff, 3.5, False)
    B = [(-2.05, .70, .20, .62), (-1.85, .88, .17, .70), (-1.2, .96, .15, .75), (-0.4, .95, .14, .68), (0.5, .92, .14, .58), (1.4, .84, .15, .46), (2.1, .55, .18, .34)]
    paneled(m, 'paint_red', 'black_matte', B, [-1.45, -0.1, 0.75])
    hull(m, 'black_matte', [(y, hw, zl, zl + 0.1) for (y, hw, zl, zh) in B], scale=(1.012, 1, 1))     # faldón / zócalo mate
    G = [(-1.15, .60, .66, .82), (-0.75, .66, .66, 1.02), (0.0, .64, .64, 1.10), (0.55, .66, .60, .98), (1.15, .74, .56, .64)]
    hull(m, 'glass', G, n=2.6, scale=(1.0, 1, 1))                                                  # cabina con vidrio polarizado
    hull(m, 'black_matte', [(-0.7, .46, 1.0, 1.04), (0.0, .5, 1.075, 1.115), (0.45, .46, 0.97, 1.01)], n=3.0)  # techo mate
    for s in (-1, 1):
        for y, l in ((-0.25, 0.9),): box(m, 'black_matte', (s * 0.63, y, 0.82), (0.02, 0.03, 0.3))   # pilares
        box(m, 'black_matte', (s * 1.0, 0.45, 0.62), (0.04, 0.1, 0.05))                                # espejos
        box(m, 'black_matte', (s * 0.3, 0.95, 0.52), (0.28, 0.6, 0.02))                                # tomas del capó
        for i in range(5): box(m, 'metal_dark', (s * 0.3, 0.7 + i * 0.12, 0.525), (0.26, 0.012, 0.01))
        intake(m, (s * 0.97, -1.0, 0.44), 0.62, 0.2, 5)                                                # tomas laterales con rejilla
        box(m, 'emit_white', (s * 0.58, 2.04, 0.34), (0.40, 0.03, 0.035))                              # faros LED finos
    box(m, 'black_matte', (0, 1.97, 0.19), (1.45, 0.3, 0.03)); box(m, 'black_matte', (0, 2.06, 0.28), (0.8, 0.05, 0.09))
    # difusor inferior mecánico + aletas
    box(m, 'black_matte', (0, -1.9, 0.12), (1.5, 0.6, 0.04), Matrix.Rotation(0.18, 4, 'X'))
    for i in range(-4, 5): box(m, 'black_matte', (i * 0.17, -1.9, 0.08), (0.022, 0.6, 0.1))
    # alerón de fibra
    box(m, 'black_matte', (0, -1.78, 0.98), (1.9, 0.42, 0.035)); box(m, 'black_matte', (0, -1.88, 0.93), (1.7, 0.18, 0.025))
    for s in (-1, 1):
        box(m, 'black_matte', (s * 0.95, -1.78, 0.88), (0.03, 0.46, 0.3)); box(m, 'metal_dark', (s * 0.4, -1.8, 0.82), (0.05, 0.1, 0.28))
    # turbinas traseras
    for s in (-1, 1): turbine(m, s * 0.52, 0.40, -2.2)
    box(m, 'black_matte', (0, -2.045, 0.40), (1.55, 0.03, 0.38))                                       # panel trasero oscuro entre turbinas
    box(m, 'emit_tail', (0, -2.075, 0.66), (1.18, 0.02, 0.022))                                          # barra de freno LED fina
    # estabilizadores laterales con hileras de LED ámbar y luz inferior
    for s in (-1, 1):
        hull(m, 'paint_red', [(-1.3, .13, .16, .30), (0, .16, .14, .33), (1.2, .05, .17, .25)], xoff=1.34 * s, n=2.6)
        box(m, 'black_matte', (s * 1.1, -0.1, 0.25), (0.45, 0.35, 0.03)); box(m, 'black_matte', (s * 1.34, -1.2, 0.44), (0.03, 0.5, 0.26))
        dots(m, 'emit_amber', (s * 1.5, -1.0, 0.26), (s * 1.5, 1.0, 0.26), 14, 0.028)
        dots(m, 'emit_amber', (s * 1.5, -0.95, 0.205), (s * 1.5, 0.95, 0.205), 13, 0.022)
        box(m, 'emit_cyan', (s * 1.34, -0.05, 0.115), (0.12, 2.0, 0.015))
    finalize(m, ((-5.5, -7, 3), (0, 0, 0.55)))

def vehicle(name, color, B, cuts, G, windows, roof, L, tail_w, head_w, tail_z, head_z, tail_y, head_y, extra=None):
    m = Model(name); mats_common(m)
    m.mat('paint', color, 0.85, 0.3)
    m.mat('emit_tail', 0xff1426, 0, 0.4, 0xff1426, 3.5, False); m.mat('emit_head', 0xcfeaff, 0, 0.4, 0xcfeaff, 3.0, False)
    m.mat('emit_amber', 0xffa51f, 0, 0.4, 0xffa51f, 3.0, False)
    paneled(m, 'paint', 'black_matte', B, cuts)
    hull(m, 'black_matte', [(y, hw, zl, zl + 0.12) for (y, hw, zl, zh) in B], scale=(1.012, 1, 1))   # paragolpes/zócalo
    hull(m, 'paint', G, n=2.6, scale=(0.995, 1, 1))
    for a, b in windows: hull(m, 'glass', G, a, b, n=2.6, scale=(1.012, 1, 1.0))                    # vidrios sobre-pilares: marco en relieve
    hull(m, 'black_matte', roof, n=3.0)
    zl, zh = tail_z, head_z
    box(m, 'emit_tail', (0, tail_y, zl), (tail_w, 0.03, 0.04)); box(m, 'emit_head', (0, head_y, zh), (head_w, 0.03, 0.04))
    for s in (-1, 1):
        box(m, 'emit_tail', (s * (tail_w / 2 - 0.1), tail_y + 0.005, zl), (0.2, 0.035, 0.09)); box(m, 'emit_head', (s * (head_w / 2 - 0.1), head_y - 0.005, zh), (0.24, 0.035, 0.07))
        box(m, 'metal_dark', (s * 0.5, tail_y - 0.04, 0.3), (0.34, 0.08, 0.1)); box(m, 'black_matte', (s * (B[2][1] + 0.0), 0, B[2][2] + 0.3), (0.03, L * 0.5, 0.03))
        dots(m, 'emit_amber', (s * (B[2][1] + 0.015), -L * 0.2, B[2][2] + 0.08), (s * (B[2][1] + 0.015), L * 0.2, B[2][2] + 0.08), 6, 0.022)
        box(m, 'black_matte', (s * 0.98, L * 0.12, B[2][2] + 0.5), (0.03, 0.04, 0.5))
    box(m, 'black_matte', (0, head_y + 0.02, B[-1][2] + 0.03), (1.4, 0.3, 0.03))                       # splitter
    if extra: extra(m)
    return m

def sedan():
    B = [(-2.4, .70, .28, .74), (-2.15, .88, .24, .82), (-1.2, .94, .22, .86), (0.6, .93, .22, .80), (1.7, .88, .23, .64), (2.4, .62, .28, .46)]
    G = [(-1.35, .64, .80, .92), (-0.8, .70, .78, 1.20), (0.2, .70, .76, 1.22), (0.95, .72, .70, .94), (1.5, .78, .64, .76)]
    roof = [(-0.75, .52, 1.17, 1.22), (0.2, .52, 1.19, 1.24), (0.55, .52, 1.1, 1.14)]
    m = vehicle('traffic_sedan', 0xe6e8ee, B, [-1.2, 0.55, 1.5], G, [(-1.1, -0.35), (-0.25, 0.4), (0.62, 1.2)], roof, 4.8, 1.15, 1.15, 0.73, 0.4, -2.43, 2.42)
    finalize(m, ((-5, -7, 3), (0, 0, 0.7)))

def van():
    B = [(-2.65, .80, .30, 1.30), (-2.4, .98, .26, 1.74), (-0.5, .98, .26, 1.78), (1.4, .96, .27, 1.70), (2.0, .92, .29, .98), (2.65, .62, .34, .62)]
    G = [(0.7, .97, 1.05, 1.74), (1.35, .96, 1.0, 1.76), (1.95, .90, .90, 1.20), (2.3, .84, .80, .98)]
    roof = [(0.0, .6, 1.76, 1.81), (0.9, .6, 1.76, 1.81)]
    m = vehicle('traffic_van', 0xdfe3ea, B, [-1.0, 0.6, 1.5], G, [(0.78, 1.3), (1.4, 2.25)], roof, 5.3, 1.25, 1.0, 1.1, 0.5, -2.68, 2.62)
    finalize(m, ((-5.5, -7.5, 3.4), (0, 0, 0.9)))

def street_lamp():
    m = Model('street_lamp'); mats_common(m)
    m.mat('emit_cyan', 0x30e6ff, 0, 0.4, 0x30e6ff, 3, False); m.mat('emit_lamp', 0xffb878, 0, 0.4, 0xffb878, 5, False)
    box(m, 'metal_dark', (0, 0, 0.15), (0.55, 0.55, 0.3)); cyl(m, 'black_matte', (0, 0, 0.36), 0.22, 0.2, 0.12, 'Z', 12)
    cyl(m, 'metal_dark', (0, 0, 4.6), 0.15, 0.1, 8.6, 'Z', 12)
    for z in (1.2, 3.0, 5.0, 7.2): cyl(m, 'black_matte', (0, 0, z), 0.17, 0.17, 0.08, 'Z', 12)
    cyl(m, 'emit_cyan', (0, 0, 2.1), 0.15, 0.15, 0.04, 'Z', 12); cyl(m, 'emit_cyan', (0, 0, 6.2), 0.13, 0.13, 0.04, 'Z', 12)
    box(m, 'metal_dark', (0.9, 0, 8.85), (1.9, 0.14, 0.14)); box(m, 'metal_dark', (0.55, 0, 8.5), (1.0, 0.09, 0.09), Matrix.Rotation(-0.6, 4, 'Y'))
    box(m, 'black_matte', (1.7, 0, 8.93), (1.0, 0.5, 0.14)); box(m, 'black_matte', (1.7, 0, 9.02), (0.8, 0.4, 0.05))
    box(m, 'emit_lamp', (1.7, 0, 8.855), (0.86, 0.4, 0.02))
    box(m, 'metal_dark', (0, 0, 8.35), (0.9, 0.1, 0.08))
    for s in (-1, 1): cyl(m, 'black_matte', (s * 0.35, 0, 8.45), 0.035, 0.035, 0.12, 'Z', 8)
    finalize(m, ((6, -6, 5), (0.5, 0, 4.2)))

def sign_bracket():
    m = Model('sign_bracket'); mats_common(m)
    m.mat('emit_amber', 0xff8a1c, 0, 0.4, 0xff8a1c, 3, False)
    for y in (-3.33, 3.33): box(m, 'metal_dark', (0, y, -0.02), (2.4, 0.13, 0.16))
    for x in (-1.13, 1.13): box(m, 'metal_dark', (x, 0, -0.02), (0.13, 6.6, 0.16))
    for x in (-0.6, 0.6):
        for y in (-2.2, 2.2):
            cyl(m, 'metal_dark', (x, y, -0.45), 0.05, 0.05, 0.7, 'Z', 6); box(m, 'black_matte', (x, y, -0.82), (0.32, 0.32, 0.05))
    cyl(m, 'black_matte', (0.85, 0, -0.55), 0.035, 0.035, 6.0, 'Y', 6)
    for y in (-2.4, 0, 2.4): box(m, 'metal_dark', (0.85, y, -0.55), (0.1, 0.08, 0.1))
    box(m, 'black_matte', (0, 3.5, 0.12), (0.7, 0.14, 0.12)); box(m, 'emit_amber', (0, 3.45, 0.2), (0.5, 0.06, 0.03))
    finalize(m, ((4, 5, 2), (0, 0, 0)), ground=False)

# ---- Módulos de fachada (se apilan en el juego): ancho 12.5 en X, fachada en y=0, relieve hacia -Y (= +Z en glTF, hacia la avenida) ----
def facade_mats(m):
    m.mat('concrete', 0x77797e, 0.0, 0.9, bevel=False); m.mat('trim', 0x4a4c52, 0.0, 0.85, bevel=False)
    m.mat('metal_rust', 0x3a2a22, 0.8, 0.6, bevel=False); m.mat('dark_glass', 0x07090d, 0.8, 0.12, bevel=False)
    m.mat('emit_amber', 0xffa51f, 0, 0.4, 0xffa51f, 3.0, False)

BAYS = 3; W = 12.5
def bay_x(i): return -W / 2 + W / BAYS * (i + 0.5)

def building_a():   # planta baja: zócalo, locales con vidriera hundida, puerta y marquesina
    m = Model('building_a'); facade_mats(m)
    box(m, 'concrete', (0, 0.05, 1.5), (W, 0.1, 3.0))                      # muro base (retranqueado)
    for i in range(BAYS):
        x = bay_x(i); bw = W / BAYS - 1.0
        box(m, 'dark_glass', (x, -0.03, 1.2), (bw, 0.04, 2.0))              # vidriera
        for dx in (-bw / 2, bw / 2): box(m, 'trim', (x + dx, -0.1, 1.25), (0.2, 0.2, 2.2))   # jambas con relieve
        box(m, 'trim', (x, -0.1, 2.28), (bw + 0.4, 0.22, 0.2)); box(m, 'trim', (x, -0.1, 0.12), (bw + 0.4, 0.22, 0.24))
        box(m, 'trim', (x, -0.08, 1.2), (0.06, 0.1, 2.0))                    # parante central
    box(m, 'concrete', (0, -0.9, 2.78), (W + 0.3, 1.9, 0.22))               # marquesina volada
    box(m, 'trim', (0, -1.85, 2.72), (W + 0.3, 0.1, 0.4))
    box(m, 'emit_amber', (0, -1.0, 2.655), (W - 0.6, 0.06, 0.02))           # tira LED bajo la marquesina
    for x in (-W / 2 + 0.3, W / 2 - 0.3): cyl(m, 'metal_rust', (x, -0.1, 1.5), 0.08, 0.08, 3.0, 'Z', 6)   # cañerías
    finalize(m, ((6, -14, 4), (0, 0, 1.5)), ground=False)

def building_b():   # piso tipo: ventanas con marco hundido, antepecho, balcón metálico, cañerías y aire acondicionado
    m = Model('building_b'); facade_mats(m)
    for i in range(BAYS):
        x = bay_x(i); ww = 1.9
        box(m, 'trim', (x, -0.1, 1.74), (ww + 0.5, 0.22, 0.18))            # dintel
        box(m, 'trim', (x, -0.16, -0.06), (ww + 0.6, 0.34, 0.12))          # alféizar
        for dx in (-ww / 2 - 0.1, ww / 2 + 0.1): box(m, 'trim', (x + dx, -0.09, 0.84), (0.2, 0.2, 1.8))  # jambas
    # balcón en la bahía central
    x = bay_x(1); box(m, 'metal_rust', (x, -0.5, -0.12), (2.6, 1.0, 0.08))
    for dx in (-1.25, -0.4, 0.4, 1.25): box(m, 'metal_rust', (x + dx, -0.97, 0.35), (0.03, 0.03, 0.9))
    box(m, 'metal_rust', (x, -0.97, 0.8), (2.6, 0.04, 0.04))
    for dx in (-1.25, 1.25): box(m, 'metal_rust', (x + dx, -0.5, 0.35), (0.03, 0.96, 0.03)); 
    # aire acondicionado bajo la ventana de la bahía 3
    x = bay_x(2); box(m, 'trim', (x, -0.35, -0.4), (0.95, 0.5, 0.55)); box(m, 'dark_glass', (x, -0.62, -0.4), (0.8, 0.04, 0.4))
    for k in range(5): box(m, 'metal_rust', (x, -0.62, -0.55 + k * 0.1), (0.78, 0.03, 0.025))
    for xx in (-W / 2 + 0.25, W / 2 - 0.25): cyl(m, 'metal_rust', (xx, -0.12, 1.7), 0.07, 0.07, 3.4, 'Z', 6)      # cañerías verticales
    finalize(m, ((6, -12, 3), (0, 0, 1.2)), ground=False)

def building_c():   # remate: cornisa, parapeto y detalles de azotea
    m = Model('building_c'); facade_mats(m)
    box(m, 'concrete', (0, -0.1, 0.35), (W + 0.4, 0.5, 0.7))
    box(m, 'trim', (0, -0.38, 0.78), (W + 0.7, 0.9, 0.16))
    box(m, 'trim', (0, -0.55, 0.05), (W + 0.5, 0.2, 0.16))
    for i in range(14): box(m, 'trim', (-W / 2 + 0.4 + i * (W - 0.8) / 13, -0.28, 0.4), (0.28, 0.32, 0.5))      # ménsulas
    box(m, 'concrete', (0, 0.05, 1.3), (W, 0.4, 0.55))                      # parapeto
    box(m, 'metal_rust', (3.2, 0.4, 2.0), (1.4, 1.2, 1.4)); cyl(m, 'metal_rust', (-3.5, 0.5, 2.6), 0.04, 0.04, 2.6, 'Z', 6)
    finalize(m, ((6, -12, 3), (0, 0, 0.8)), ground=False)

for f in (hovercar, sedan, van, street_lamp, sign_bracket, building_a, building_b, building_c): f()

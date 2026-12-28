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
        if name not in self.bms: self.bms[name] = bmesh.new()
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

def finalize(m, preview_view=None, ground=True, damage=None, post=None, draco=False, morph=False):
    objs = []; mcache = {}
    for key, bm in m.bms.items():
        if not bm.faces: continue
        sp = m.spec[key]; base = key.split('@')[0]
        me = bpy.data.meshes.new(key); bm.to_mesh(me); bm.free()
        ob = bpy.data.objects.new(key, me); bpy.context.collection.objects.link(ob); objs.append(ob)
        ob['mat'] = base; ob['key'] = key; ob['grp'] = key.split('@')[1] if '@' in key else ''
        if base not in mcache:
            mt = bpy.data.materials.new(base); mt.use_nodes = True; b = mt.node_tree.nodes['Principled BSDF']
            b.inputs['Base Color'].default_value = (*hexc(sp['color']), 1); b.inputs['Metallic'].default_value = sp['metal']; b.inputs['Roughness'].default_value = sp['rough']
            if sp['emit'] is not None:
                b.inputs['Emission Color'].default_value = (*hexc(sp['emit']), 1); b.inputs['Emission Strength'].default_value = sp['strength']
            mcache[base] = mt
        me.materials.append(mcache[base])
    # base en z=0 (el punto más bajo es el fondo de los neumáticos)
    minz = min(v.co.z for o in objs for v in o.data.vertices) if ground else 0.0
    for o in objs:
        for v in o.data.vertices: v.co.z -= minz
    # pasarruedas: boolean DIFFERENCE de un cilindro por rueda sobre las piezas de carrocería
    wheels = getattr(m, 'wheels', [])
    if wheels and getattr(m, 'cut_mats', None):
        cbm = bmesh.new()
        for (grp, cx, cy, R) in wheels:
            s = 1 if cx > 0 else -1; L = abs(cx) + 0.5 - 0.40
            v = bmesh.ops.create_cone(cbm, cap_ends=True, cap_tris=False, segments=40, radius1=R + 0.06, radius2=R + 0.06, depth=L)['verts']
            bmesh.ops.transform(cbm, matrix=Matrix.Translation(Vector((s * (0.40 + L / 2), cy, R - minz))) @ Matrix.Rotation(math.pi / 2, 4, 'Y'), verts=v)
        cme = bpy.data.meshes.new('cutter'); cbm.to_mesh(cme); cbm.free()
        cut = bpy.data.objects.new('cutter', cme); bpy.context.collection.objects.link(cut)
        for o in objs:
            if o['key'] in m.cut_mats:
                bpy.context.view_layer.objects.active = o
                md = o.modifiers.new('Arch', 'BOOLEAN'); md.operation = 'DIFFERENCE'; md.object = cut; md.solver = 'FAST'
                bpy.ops.object.modifier_apply(modifier=md.name)
        bpy.data.objects.remove(cut, do_unlink=True)
    tris = 0
    for o in objs:
        bpy.context.view_layer.objects.active = o; o.select_set(True)
        if o['mat'] in getattr(m, 'subsurf_mats', ()):   # Subdivision Surface (Catmull-Clark) en piezas orgánicas (carcasa de espejos)
            md = o.modifiers.new('Subsurf', 'SUBSURF'); md.levels = 2; md.render_levels = 2
            bpy.ops.object.modifier_apply(modifier=md.name)
        if m.spec[o['key']]['bevel']:  # biseles marcados (limitados por ángulo)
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
    # ruedas: un objeto por rueda con el pivote en el centro del eje
    wg = {}
    for o in objs:
        if o['grp']: wg.setdefault(o['grp'], []).append(o)
    objs = [o for o in objs if not o['grp']]; wobjs = []
    for g, lst in wg.items():
        bpy.ops.object.select_all(action='DESELECT')
        for o in lst: o.select_set(True)
        bpy.context.view_layer.objects.active = lst[0]
        if len(lst) > 1: bpy.ops.object.join()
        ob = bpy.context.view_layer.objects.active; ob.name = g; ob.data.name = g
        pts = [v.co.copy() for v in ob.data.vertices]
        c = Vector([(min(p[i] for p in pts) + max(p[i] for p in pts)) / 2 for i in range(3)])
        for v in ob.data.vertices: v.co -= c
        ob.location = c; wobjs.append(ob)
    if post: post(objs, wobjs)
    if damage: objs = damage_pipeline(m, objs, damage)
    objs = objs + wobjs
    bpy.context.view_layer.update()
    allv = [o.matrix_world @ v.co for o in objs for v in o.data.vertices]
    bb = [(min(c[i] for c in allv), max(c[i] for c in allv)) for i in range(3)]
    print(f'[{m.name}] tris={tris} bbox X={bb[0][0]:.2f}..{bb[0][1]:.2f} Y(frente +)={bb[1][0]:.2f}..{bb[1][1]:.2f} Z={bb[2][0]:.2f}..{bb[2][1]:.2f}')
    bpy.ops.object.select_all(action='SELECT')
    bpy.ops.export_scene.gltf(filepath=os.path.join(OUT, m.name + '.glb'), export_format='GLB', use_selection=True, export_apply=not (damage or morph), export_yup=True,
                              export_cameras=False, export_lights=False, export_materials='EXPORT',
                              **(dict(export_morph=True, export_morph_normal=True, export_morph_tangent=False) if (damage or morph) else {}),
                              **(dict(export_draco_mesh_compression_enable=True, export_draco_mesh_compression_level=6) if draco else {}))
    if PREV and preview_view: render_preview(m.name, *preview_view)


# ---------------------------------------------------------------------------------------------------------------
# SISTEMA DE DAÑO: separa el chasis en piezas nombradas, subdivide las zonas de impacto y crea Shape Keys reales
# (damage_front / damage_left / damage_right / damage_rear) + malla de parabrisas astillado (windshield_crack).
# ---------------------------------------------------------------------------------------------------------------
import random
PARTS = ['body_main', 'hood', 'bumper_front', 'bumper_rear', 'fender_left', 'fender_right', 'spoiler_rear',
         'mirror_left', 'mirror_right', 'windshield']
DMG_KEYS = ['damage_front', 'damage_left', 'damage_right', 'damage_rear']

def classify(cfg, mat, c, n):
    x, y, z = c
    if mat == 'glass':
        return 'windshield' if (y > 0.2 and n.y > 0.25 and n.z > 0.3 and abs(x) < 0.9 and z > 0.5) else 'body_main'
    if abs(x) > 0.93 and z > 0.75 and 0.15 < y < 1.0 and mat in ('black_matte', 'paint', 'paint_red', 'carbon', 'chrome'): return 'mirror_left' if x < 0 else 'mirror_right'
    if y < cfg['sp_y'] and z > cfg['sp_z']: return 'spoiler_rear'
    if y > cfg['yf'] - 0.55 and z < 0.7: return 'bumper_front'
    if y < cfg['yr'] + 0.45 and z < 0.8: return 'bumper_rear'
    if abs(x) > 0.55 and 0.4 < y <= cfg['yf'] - 0.55: return 'fender_left' if x < 0 else 'fender_right'
    if cfg['hood_y0'] < y <= cfg['yf'] - 0.5 and n.z > 0.2 and z < cfg['hood_z']: return 'hood'
    return 'body_main'

def lumps_for(cfg, key):
    yf, yr = cfg['yf'], cfg['yr']
    if key == 'damage_front':
        return [((0, yf, .35), (0, -1, -.12), .55, 1.25), ((0, yf - .95, .6), (0, -.3, -.6), .17, .95),
                ((-.65, yf - .25, .4), (.35, -1, 0), .3, .7), ((.55, yf - .5, .4), (-.25, -1, 0), .22, .6)]
    if key == 'damage_rear':
        return [((0, yr, .35), (0, 1, .1), .34, 1.35), ((.5, yr + .3, .5), (0, 1, -.2), .16, .6), ((-.45, yr + .2, .4), (0, 1, .2), .14, .55)]
    sg = -1 if key == 'damage_left' else 1
    return [((sg * 1.0, 0.0, .4), (-sg, 0, .05), .2, 1.3), ((sg * 1.0, yf * .45, .4), (-sg, .15, 0), .16, .8), ((sg * .95, yr * .5, .45), (-sg, -.1, 0), .13, .75)]

def dent(cfg, key, p):
    d = Vector((0, 0, 0)); x, y, z = p
    for (P, D, A, R) in lumps_for(cfg, key):
        dx, dy, dz = x - P[0], y - P[1], z - P[2]
        r = math.sqrt(dx * dx + dy * dy + dz * dz) / R
        if r >= 1: continue
        f = (1 - r * r) ** 2
        Dv = Vector(D).normalized()
        fold = 1 + 0.3 * math.sin(r * 11.0 + 0.7 * dz * 6) * (1 - r)                       # pliegues metálicos
        lip = 0.35 * A * math.sin(r * math.pi) ** 2 * (-1 if r < .55 else .5)              # labio levantado alrededor
        noise = 0.02 * math.sin(41 * x + 23 * y + 17 * z) * f
        d += Dv * (A * f * fold + noise) + Vector((0, 0, 1)) * (lip * f) * 0.4 + Vector((0, 0, 0.02 * math.sin(29 * x + 13 * y) * f))
    return d

def crack_mesh(cfg, wverts):
    """Grietas finas sobre el plano del parabrisas (se muestran en el juego con >40% de daño frontal)."""
    xs = [v.x for v in wverts]; ys = [v.y for v in wverts]; zs = [v.z for v in wverts]
    n = len(wverts); my = sum(ys) / n; mz = sum(zs) / n
    k = sum((y - my) * (z - mz) for y, z in zip(ys, zs)) / max(1e-6, sum((y - my) ** 2 for y in ys))   # z = mz + k (y - my)
    ex = max(abs(min(xs)), abs(max(xs))) * 0.9
    tdir = Vector((0, 1, k)).normalized(); nrm = Vector((1, 0, 0)).cross(tdir).normalized()
    if nrm.z < 0: nrm = -nrm
    def pt(x, y): return Vector((x, y, mz + k * (y - my))) + nrm * 0.012
    rnd = random.Random(7); cx, cy = 0.12, my - 0.02
    bm = bmesh.new()
    def seg(a, b, w):
        d = (b - a); side = d.cross(nrm).normalized() * w
        vs = [bm.verts.new(q) for q in (a - side, a + side, b + side * 0.6, b - side * 0.6)]
        bm.faces.new(vs)
    ymin, ymax = min(ys), max(ys); rad = min(ex, (ymax - ymin) * 0.9)
    for i in range(11):
        ang = i * math.tau / 11 + rnd.uniform(-.2, .2); L = rad * rnd.uniform(0.55, 1.0); cur = (cx, cy); steps = 6
        for s in range(steps):
            a = ang + rnd.uniform(-.25, .25); step = L / steps
            nx, ny = cur[0] + math.cos(a) * step, cur[1] + math.sin(a) * step * 0.75
            if abs(nx) > ex or ny < ymin + .02 or ny > ymax - .02: break
            seg(pt(*cur), pt(nx, ny), 0.0075 * (1 - s / steps * 0.6)); cur = (nx, ny)
            if s == 2 and rnd.random() < .7:   # ramal
                a2 = a + rnd.choice((-1, 1)) * 0.7; seg(pt(*cur), pt(cur[0] + math.cos(a2) * step * 1.4, cur[1] + math.sin(a2) * step * 1.1), 0.0045)
    for rr in (0.09, 0.2, 0.34):          # fisuras concéntricas incompletas
        a0 = rnd.uniform(0, 6); prev = None
        for j in range(15):
            a = a0 + j * 0.37; q = (cx + math.cos(a) * rr * 1.2, cy + math.sin(a) * rr * 0.8 + rnd.uniform(-.01, .01))
            if prev and abs(q[0]) < ex and ymin + .02 < q[1] < ymax - .02 and rnd.random() > .15: seg(pt(*prev), pt(*q), 0.004)
            prev = q
    for _ in range(26):                    # astillas
        px, py = cx + rnd.gauss(0, .12), cy + rnd.gauss(0, .1); sz = rnd.uniform(.012, .03); a = rnd.uniform(0, 3)
        seg(pt(px, py), pt(px + math.cos(a) * sz, py + math.sin(a) * sz), sz * .5)
    me = bpy.data.meshes.new('windshield_crack'); bm.to_mesh(me); bm.free()
    mt = bpy.data.materials.new('crack'); mt.use_nodes = True; b = mt.node_tree.nodes['Principled BSDF']
    b.inputs['Base Color'].default_value = (0.62, 0.66, 0.72, 1); b.inputs['Metallic'].default_value = 0.0; b.inputs['Roughness'].default_value = 0.3
    me.materials.append(mt)
    ob = bpy.data.objects.new('windshield_crack', me); bpy.context.collection.objects.link(ob)
    for p in me.polygons: p.use_smooth = False
    return ob

def damage_pipeline(m, objs, cfg):
    groups = {}
    for ob in objs:
        mat = ob['mat']
        pol = {}
        for p in ob.data.polygons: pol.setdefault(classify(cfg, mat, p.center, p.normal), []).append(p.index)
        for part, idxs in pol.items():
            keep = set(idxs)
            cp = ob.copy(); cp.data = ob.data.copy(); bpy.context.collection.objects.link(cp)
            bm = bmesh.new(); bm.from_mesh(cp.data); bm.faces.ensure_lookup_table()
            bmesh.ops.delete(bm, geom=[f for f in bm.faces if f.index not in keep], context='FACES')
            bm.to_mesh(cp.data); bm.free(); cp.name = part + '__' + mat
            groups.setdefault(part, []).append(cp)
    for ob in objs: bpy.data.objects.remove(ob, do_unlink=True)
    out = []; wverts = []
    for part in PARTS:
        lst = groups.get(part)
        if not lst: print('  [aviso] pieza vacía:', part); continue
        bpy.ops.object.select_all(action='DESELECT')
        for o in lst: o.select_set(True)
        bpy.context.view_layer.objects.active = lst[0]
        if len(lst) > 1: bpy.ops.object.join()
        ob = bpy.context.view_layer.objects.active; ob.name = part; ob.data.name = part
        # subdivisión de aristas largas -> abolladuras con pliegues creíbles
        bm = bmesh.new(); bm.from_mesh(ob.data)
        for _ in range(2):
            ed = [e for e in bm.edges if e.calc_length() > 0.26]
            if ed: bmesh.ops.subdivide_edges(bm, edges=ed, cuts=1, use_grid_fill=True)
        bm.to_mesh(ob.data); bm.free(); ob.data.update()
        if part == 'windshield': wverts = [v.co.copy() for v in ob.data.vertices]
        out.append(ob)
    if wverts: out.append(crack_mesh(cfg, wverts))
    tris = 0
    for ob in out:
        bpy.context.view_layer.objects.active = ob
        ob.shape_key_add(name='Basis', from_mix=False)
        for key in DMG_KEYS:
            sk = ob.shape_key_add(name=key, from_mix=False)
            for i, v in enumerate(ob.data.vertices): sk.data[i].co = v.co + dent(cfg, key, v.co)
        tris += sum(len(p.vertices) - 2 for p in ob.data.polygons)
    print(f'  [{m.name}] piezas={[o.name for o in out]} tris(daño)={tris}')
    if cfg.get('mask'): make_damage_mask(cfg['mask'])
    return out

def make_damage_mask(path, N=512):
    """Máscara tileable: R = rayones profundos (metal desnudo), G = hollín/suciedad, B = grunge de abolladuras."""
    import numpy as np
    rng = np.random.default_rng(3); R = np.zeros((N, N), np.float32)
    for _ in range(170):
        x, y = rng.uniform(0, N, 2); a = rng.uniform(0, math.pi); L = rng.uniform(25, 150); w = rng.uniform(0.7, 1.6)
        t = np.linspace(0, L, int(L * 2))
        xs = (x + np.cos(a) * t + np.sin(t * .15) * 2).astype(int) % N; ys = (y + np.sin(a) * t).astype(int) % N
        for dx in (0, 1):
            R[(ys + dx) % N, xs] = np.maximum(R[(ys + dx) % N, xs], rng.uniform(.6, 1))
    def noise(sc):
        g = rng.random((sc, sc)).astype(np.float32); big = np.kron(g, np.ones((N // sc, N // sc), np.float32))
        k = np.ones(9) / 9
        for _ in range(2):
            big = np.apply_along_axis(lambda r: np.convolve(np.r_[r[-4:], r, r[:4]], k, 'valid'), 1, big)
            big = np.apply_along_axis(lambda r: np.convolve(np.r_[r[-4:], r, r[:4]], k, 'valid'), 0, big)
        return big
    G = np.clip((noise(8) * .6 + noise(32) * .4 - .35) * 2.2, 0, 1); B = np.clip(noise(16) * 1.4 - .2, 0, 1)
    img = bpy.data.images.new('damage_mask', N, N, alpha=False)
    px = np.dstack([R, G, B, np.ones_like(R)]).astype(np.float32)
    img.pixels = px.ravel().tolist(); img.filepath_raw = path; img.file_format = 'PNG'; img.colorspace_settings.name = 'Non-Color'; img.save()
    bpy.data.images.remove(img)

def render_preview(name, cam_loc, target, size=(900, 560)):
    sc = bpy.context.scene; sc.render.engine = 'CYCLES'; sc.cycles.samples = 40; sc.cycles.device = 'CPU'; sc.cycles.use_denoising = False
    sc.render.resolution_x, sc.render.resolution_y = size
    w = bpy.data.worlds.new('w'); w.use_nodes = True; w.node_tree.nodes['Background'].inputs[0].default_value = (0.02, 0.04, 0.07, 1); sc.world = w
    cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam')); bpy.context.collection.objects.link(cam); sc.camera = cam; cam.data.lens = 40
    for loc, e, col in [((-4, -5, 6), 400, (1, 0.9, 0.8)), ((5, 4, 3), 250, (0.4, 0.6, 1)), ((0, -6, 1.5), 120, (1, 0.5, 0.7))]:
        l = bpy.data.objects.new('l', bpy.data.lights.new('l', 'AREA')); l.data.energy = e; l.data.size = 3; l.data.color = col; l.location = loc
        l.rotation_euler = (Vector((0, 0, 0.8)) - l.location).to_track_quat('-Z', 'Y').to_euler(); bpy.context.collection.objects.link(l)
    views = [('', Vector(cam_loc))]
    if os.environ.get('TWO'): views.append(('_f', Vector((-cam_loc[0], -cam_loc[1], cam_loc[2]))))
    for suf, loc in views:
        cam.location = loc; cam.rotation_euler = (Vector(target) - loc).to_track_quat('-Z', 'Y').to_euler()
        sc.render.filepath = os.path.join(PREV, name + suf + '.png'); bpy.ops.render.render(write_still=True)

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


def add_text(m, mat, txt, loc, size, rot=None, extrude=0.006):
    """Texto 3D como malla (fuente por defecto de Blender) añadido a la malla del material `mat`."""
    try:
        cu = bpy.data.curves.new('t', 'FONT'); cu.body = txt; cu.size = size; cu.extrude = extrude; cu.align_x = 'CENTER'; cu.align_y = 'CENTER'
        ob = bpy.data.objects.new('t', cu); bpy.context.collection.objects.link(ob)
        me = ob.evaluated_get(bpy.context.evaluated_depsgraph_get()).to_mesh()
        bm = m.bm(mat); n0 = len(bm.verts); bm.from_mesh(me)
        vs = list(bm.verts)[n0:]
        _xf(bm, vs, Matrix.Translation(Vector(loc)) @ (rot if rot else Matrix.Identity(4)))
        bpy.data.objects.remove(ob); bpy.data.curves.remove(cu)
    except Exception as e:
        print('[texto] no se pudo crear', txt, e)

RX90 = Matrix.Rotation(math.pi / 2, 4, 'X')                       # texto legible desde atrás (normal -Y)
RXF = Matrix.Rotation(math.pi, 4, 'Z') @ RX90                      # texto legible desde el frente (normal +Y)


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


def prism(m, mat, secs, cx=0.0, cy=0.0):
    """Sólido de sección cuadrada: secs = [(z, half_width)] ascendente; el último puede tener half_width ~0 (punta)."""
    bm = m.bm(mat); rings = []
    for z, w in secs: rings.append([bm.verts.new((cx + sx * w, cy + sy * w, z)) for sx, sy in ((-1, -1), (1, -1), (1, 1), (-1, 1))])
    for a, b in zip(rings[:-1], rings[1:]):
        for k in range(4): bm.faces.new((a[k], a[(k + 1) % 4], b[(k + 1) % 4], b[k]))
    bm.faces.new(rings[0][::-1]); bm.faces.new(rings[-1])
    bmesh.ops.recalc_face_normals(bm, faces=list(bm.faces))

def obelisco():
    """Obelisco de Buenos Aires: 67.5 m, base 6.8 m, fuste que se afina hasta 3.4 m y pirámide superior, plazoleta con escalones."""
    m = Model('obelisco'); m.mat('stone', 0xb9b5aa, 0.0, 0.85); m.mat('stone_dark', 0x6f6c66, 0.0, 0.9); m.mat('metal_dark', 0x30333b, 1.0, 0.35)
    m.mat('dark_glass', 0x07090d, 0.8, 0.12, bevel=False); m.mat('emit_window', 0xffc070, 0, 0.5, 0xffc070, 2.5, False); m.mat('emit_spot', 0xdff0ff, 0, 0.4, 0xdff0ff, 4.0, False)
    for i, (w, h) in enumerate(((7.4, 0.35), (6.4, 0.7), (5.4, 1.05))): box(m, 'stone_dark', (0, 0, h / 2), (w * 2, w * 2, h))   # escalones circulares simplificados
    prism(m, 'stone', [(1.0, 3.4), (4.0, 3.3), (62.0, 1.7)])                                           # fuste tronco-piramidal
    prism(m, 'stone', [(62.0, 1.7), (67.5, 0.05)])                                                      # pirámide superior
    prism(m, 'stone_dark', [(0.9, 3.7), (1.6, 3.7), (1.6, 3.55)])                                       # zócalo
    for s_, (nx, ny) in enumerate(((0, -1), (1, 0), (0, 1), (-1, 0))):
        rot = Matrix.Rotation(s_ * math.pi / 2, 4, 'Z')
        def put(mat, p, sz): box(m, mat, tuple((rot @ Vector(p))[:3]), sz, rot)
        put('dark_glass', (0, -3.3, 2.6), (1.4, 0.15, 2.4))                                             # puerta base / lápida
        put('stone_dark', (0, -3.28, 14.0), (1.2, 0.12, 6.0))                                           # panel inscripción
        for dx in (-0.35, 0.35): put('emit_window', (dx, -1.72, 58.3), (0.3, 0.08, 0.9)) if False else None
        put('dark_glass', (0, -1.78, 58.0), (0.7, 0.14, 1.2)); put('emit_window', (0, -1.80, 58.0), (0.4, 0.05, 0.9))   # ventanita superior
        c = rot @ Vector((3.9, -3.9, 0.6)); box(m, 'metal_dark', (c.x, c.y, 0.6), (0.7, 0.7, 0.5)); box(m, 'emit_spot', (c.x, c.y, 0.9), (0.5, 0.5, 0.06))   # reflector
    finalize(m, ((60, -90, 40), (0, 0, 30)), ground=True)

def facing(m, mat, txt, y, z, size, front=True):
    add_text(m, mat, txt, (0, y, z), size, RXF if front else RX90, 0.01)

def taxi_roof(m, roof_stations):
    m.mat('taxi_yellow', 0xf2b705, 0.4, 0.4); m.mat('taxi_sign', 0x101114, 0.2, 0.6); m.mat('emit_libre', 0x30ff7a, 0, 0.4, 0x30ff7a, 3.0, False)
    hull(m, 'taxi_yellow', roof_stations, n=3.0, scale=(1.08, 1, 1.0))
    top = max(z[3] for z in roof_stations)
    box(m, 'taxi_sign', (0, -0.2, top + 0.13), (0.62, 0.22, 0.2))
    add_text(m, 'emit_libre', 'LIBRE', (0, 0.0 - 0.2 + 0.111, top + 0.13), 0.1, RXF, 0.008)
    add_text(m, 'emit_libre', 'LIBRE', (0, -0.2 - 0.111, top + 0.13), 0.1, RX90, 0.008)


def boca_subte():
    m = Model('boca_subte'); mats_common(m)
    m.mat('metal_green', 0x1d5c46, 0.7, 0.45); m.mat('emit_sign', 0x34e8ff, 0, 0.4, 0x34e8ff, 3.0, False); m.mat('concrete', 0x77797e, 0.0, 0.9, bevel=False)
    box(m, 'concrete', (0, 0, 0.05), (3.0, 4.4, 0.1))
    for s in (-1, 1):
        box(m, 'metal_green', (s * 1.2, 0.0, 1.1), (0.14, 3.8, 2.2))                        # paredes laterales
        box(m, 'black_matte', (s * 1.2, 0.0, 0.25), (0.18, 3.9, 0.2))
        for k in range(8): box(m, 'metal_dark', (s * 1.0, -1.7 + k * 0.5, 0.9), (0.03, 0.03, 0.85))   # barandas
    box(m, 'metal_green', (0, 1.9, 1.2), (2.4, 0.14, 2.4))                                 # frente
    box(m, 'dark_glass' if False else 'glass', (0, 0.0, 2.35), (2.6, 4.0, 0.08))           # techo de vidrio
    box(m, 'black_matte', (0, 0.0, 2.45), (2.8, 4.2, 0.06))
    box(m, 'black_matte', (0, 1.8, 0.7), (1.8, 0.4, 1.4))                                  # hueco de escalera
    for k in range(5): box(m, 'metal_dark', (0, 1.5 - k * 0.3, 0.2 + k * 0.0), (1.7, 0.05, 0.04))
    box(m, 'black_matte', (0, 1.95, 2.85), (2.2, 0.18, 0.7)); add_text(m, 'emit_sign', 'SUBTE', (0, 2.05, 2.85), 0.4, RXF, 0.02)
    box(m, 'black_matte', (0, -1.95, 2.85), (2.2, 0.18, 0.7)); add_text(m, 'emit_sign', 'SUBTE', (0, -2.05, 2.85), 0.4, RX90, 0.02)
    box(m, 'metal_dark', (0, 1.95, 2.5), (0.12, 0.12, 0.4))
    finalize(m, ((6, -6, 4), (0, 0, 1.3)))

def parada_metrobus():
    m = Model('parada_metrobus'); mats_common(m)
    m.mat('emit_strip', 0x30e6ff, 0, 0.4, 0x30e6ff, 3.0, False); m.mat('emit_red', 0xff2a3a, 0, 0.4, 0xff2a3a, 3.0, False); m.mat('concrete', 0x77797e, 0.0, 0.9, bevel=False)
    box(m, 'concrete', (0, 0, 0.12), (2.6, 10.0, 0.24))                                    # andén
    box(m, 'black_matte', (0, 0, 2.85), (2.6, 9.6, 0.12))                                  # techo
    box(m, 'metal_dark', (0, 0, 2.93), (1.2, 9.0, 0.04))
    box(m, 'emit_strip', (0, 0, 2.77), (2.2, 9.0, 0.02))                                   # tira LED bajo techo
    for y in (-4.6, -1.5, 1.5, 4.6):
        for s in (-1, 1): box(m, 'metal_dark', (s * 1.2, y, 1.55), (0.1, 0.1, 2.6))
    for s in (-1, 1):
        for a, b in ((-4.5, -1.7), (1.7, 4.5)): box(m, 'glass', (s * 1.2, (a + b) / 2, 1.5), (0.04, b - a, 1.8))
    box(m, 'metal_dark', (0, 0, 0.55), (0.5, 6.5, 0.08)); box(m, 'black_matte', (0, 0, 0.35), (0.12, 6.0, 0.3))   # banco
    box(m, 'black_matte', (0, -4.95, 2.55), (1.8, 0.08, 0.5)); add_text(m, 'emit_red', 'METROBUS', (0, -5.0, 2.55), 0.22, RX90, 0.01)
    box(m, 'black_matte', (0, 4.95, 2.55), (1.8, 0.08, 0.5)); add_text(m, 'emit_red', 'METROBUS', (0, 5.0, 2.55), 0.22, RXF, 0.01)
    finalize(m, ((6, -8, 4), (0, 0, 1.3)))


def building_d():   # piso clásico (art déco porteño): pilastras, ventanas con dintel y frontón, balcones de hierro
    m = Model('building_d'); facade_mats(m)
    box(m, 'concrete', (0, 0.05, 1.7), (W, 0.1, 3.4))
    for x in (-W / 2 + 0.25, -W / 6, W / 6, W / 2 - 0.25):
        box(m, 'trim', (x, -0.22, 1.7), (0.42, 0.44, 3.4)); box(m, 'trim', (x, -0.28, 3.25), (0.6, 0.56, 0.2)); box(m, 'trim', (x, -0.28, 0.1), (0.6, 0.56, 0.2))
    for i in range(BAYS):
        x = bay_x(i); bw = 1.7
        box(m, 'dark_glass', (x, 0.0, 1.35), (bw, 0.04, 1.9))
        for dx in (-bw / 2, bw / 2): box(m, 'trim', (x + dx, -0.12, 1.35), (0.14, 0.2, 2.0))
        box(m, 'trim', (x, -0.14, 2.38), (bw + 0.5, 0.26, 0.2)); box(m, 'trim', (x, -0.2, 2.55), (bw + 0.1, 0.18, 0.14))
        box(m, 'trim', (x, -0.12, 0.28), (bw + 0.3, 0.3, 0.12)); box(m, 'trim', (x, -0.08, 1.35), (0.05, 0.08, 1.9))
        box(m, 'metal_rust', (x, -0.5, 0.42), (bw + 0.5, 0.7, 0.05))
        for k in range(7): box(m, 'metal_rust', (x - 0.8 + k * 0.27, -0.84, 0.82), (0.03, 0.03, 0.75))
        box(m, 'metal_rust', (x, -0.84, 1.2), (bw + 0.5, 0.04, 0.05)); box(m, 'metal_rust', (x - bw / 2 - 0.25, -0.5, 0.82), (0.04, 0.7, 0.75)); box(m, 'metal_rust', (x + bw / 2 + 0.25, -0.5, 0.82), (0.04, 0.7, 0.75))
    box(m, 'trim', (0, -0.3, 3.32), (W + 0.2, 0.62, 0.16))
    finalize(m, ((6, -14, 4), (0, 0, 1.7)), ground=False)

def tower_glass():  # piso de torre moderna: muro cortina con perfilería, antepecho y tira LED en el canto de losa
    m = Model('tower_glass'); facade_mats(m); mats_common(m); m.mat('emit_cyan', 0x30e6ff, 0, 0.4, 0x30e6ff, 2.4, False)
    box(m, 'dark_glass', (0, 0.05, 1.7), (W, 0.06, 3.4))
    for k in range(7): box(m, 'metal_dark', (-W / 2 + k * W / 6, -0.1, 1.7), (0.1, 0.22, 3.4))
    box(m, 'metal_dark', (0, -0.1, 2.85), (W, 0.2, 0.08)); box(m, 'trim', (0, -0.08, 3.1), (W, 0.18, 0.6))
    box(m, 'trim', (0, -0.12, 0.12), (W, 0.24, 0.24)); box(m, 'emit_cyan', (0, -0.2, 3.36), (W, 0.03, 0.04))
    for k in (-1, 1): box(m, 'metal_rust', (k * 4.5, -0.15, 0.3), (0.5, 0.2, 0.5))
    finalize(m, ((6, -14, 4), (0, 0, 1.7)), ground=False)

def tower_top():    # remate de torre: retiro escalonado, sala de máquinas y antena con baliza roja
    m = Model('tower_top'); facade_mats(m); mats_common(m); m.mat('emit_red', 0xff2a3a, 0, 0.4, 0xff2a3a, 4.0, False)
    box(m, 'trim', (0, -0.15, 0.2), (W + 0.4, 0.5, 0.4)); box(m, 'concrete', (0, 0.0, 0.55), (W, 0.1, 0.5))
    box(m, 'concrete', (0, 2.5, 1.4), (W * 0.62, 3.6, 2.2)); box(m, 'metal_dark', (0, 2.5, 2.6), (W * 0.55, 3.2, 0.2))
    for k in (-1, 1): box(m, 'metal_dark', (k * 3.2, 4.2, 2.3), (1.4, 1.0, 1.2))
    cyl(m, 'metal_dark', (2.0, 2.5, 8.0), 0.07, 0.05, 11.0, 'Z', 8); cyl(m, 'emit_red', (2.0, 2.5, 13.55), 0.16, 0.16, 0.2, 'Z', 8)
    for z in (4.0, 7.0, 10.0): box(m, 'metal_dark', (2.0, 2.5, z), (0.8, 0.05, 0.05)); box(m, 'metal_dark', (2.0, 2.5, z), (0.05, 0.8, 0.05))
    finalize(m, ((8, -14, 6), (0, 2, 4)), ground=False)

def tree():
    m = Model('tree'); mats_common(m)
    m.mat('bark', 0x2a2018, 0.0, 0.9); m.mat('leaf', 0x183a2c, 0.0, 0.8, bevel=False); m.mat('concrete', 0x77797e, 0.0, 0.9, bevel=False); m.mat('emit_fairy', 0xffd890, 0, 0.4, 0xffd890, 3.0, False)
    box(m, 'concrete', (0, 0, 0.05), (1.3, 1.3, 0.1)); cyl(m, 'bark', (0, 0, 1.4), 0.15, 0.1, 2.6, 'Z', 8)
    for z, r1, r2, h in ((3.0, 1.6, 0.9, 1.5), (3.9, 1.3, 0.6, 1.4), (4.7, 0.9, 0.2, 1.3)): cyl(m, 'leaf', (0, 0, z), r1, r2, h, 'Z', 9)
    for k in range(7): a = k * 0.9; box(m, 'emit_fairy', (math.cos(a) * 1.0, math.sin(a) * 1.0, 2.7 + (k % 3) * 0.7), (0.07, 0.07, 0.07))
    finalize(m, ((6, -6, 4), (0, 0, 2.5)))

def traffic_light():  # semáforo con pescante (brazo hacia +X) y cabezal peatonal
    m = Model('traffic_light'); mats_common(m)
    m.mat('emit_red', 0xff2a3a, 0, 0.4, 0xff2a3a, 4.0, False); m.mat('emit_amber', 0xffa51f, 0, 0.4, 0xffa51f, 1.2, False); m.mat('emit_green', 0x30ff7a, 0, 0.4, 0x30ff7a, 1.2, False)
    cyl(m, 'metal_dark', (0, 0, 2.8), 0.1, 0.08, 5.6, 'Z', 10); box(m, 'metal_dark', (0, 0, 0.1), (0.4, 0.4, 0.2))
    box(m, 'metal_dark', (2.6, 0, 5.5), (5.2, 0.1, 0.1)); box(m, 'metal_dark', (1.0, 0, 5.15), (2.0, 0.07, 0.07), Matrix.Rotation(-0.55, 4, 'Y'))
    for x in (4.2, 2.4):
        box(m, 'black_matte', (x, 0, 5.0), (0.36, 0.34, 1.0)); box(m, 'black_matte', (x, 0.0, 5.55), (0.5, 0.4, 0.05))
        for z, mt in ((5.3, 'emit_red'), (5.0, 'emit_amber'), (4.7, 'emit_green')): cyl(m, mt, (x, -0.19, z), 0.1, 0.1, 0.04, 'Y', 12)
    box(m, 'black_matte', (0.0, -0.14, 2.4), (0.3, 0.2, 0.5)); cyl(m, 'emit_red', (0, -0.25, 2.5), 0.07, 0.07, 0.03, 'Y', 10); cyl(m, 'emit_green', (0, -0.25, 2.3), 0.07, 0.07, 0.03, 'Y', 10)
    finalize(m, ((6, -6, 5), (2, 0, 3)))

def kiosco():
    m = Model('kiosco'); mats_common(m)
    m.mat('kiosk_body', 0x1f3350, 0.2, 0.5); m.mat('awning', 0x8a1224, 0.0, 0.7, bevel=False); m.mat('emit_sign', 0x7dff6a, 0, 0.4, 0x7dff6a, 3.0, False); m.mat('emit_warm', 0xffc880, 0, 0.4, 0xffc880, 2.5, False)
    box(m, 'kiosk_body', (0, 0, 1.0), (2.4, 1.8, 2.0)); box(m, 'black_matte', (0, 0, 2.05), (2.6, 2.0, 0.1))
    box(m, 'glass', (0, -0.91, 1.25), (1.8, 0.04, 0.9)); box(m, 'metal_dark', (0, -1.0, 0.85), (2.0, 0.35, 0.06)); box(m, 'emit_warm', (0, -0.9, 1.72), (1.8, 0.03, 0.04))
    for k in range(6): box(m, 'awning' if k % 2 == 0 else 'black_matte', (-1.0 + k * 0.4 + 0.2, -1.2, 1.88), (0.4, 0.8, 0.05), Matrix.Rotation(0.35, 4, 'X'))
    box(m, 'black_matte', (0, -0.98, 2.3), (2.2, 0.1, 0.5)); add_text(m, 'emit_sign', 'KIOSCO 24 HS', (0, -1.05, 2.3), 0.2, RX90, 0.012)
    for x in (-0.9, 0.9): box(m, 'metal_dark', (x, -1.0, 0.45), (0.1, 0.1, 0.9))
    finalize(m, ((4, -6, 3), (0, 0, 1.2)))

def banco():
    m = Model('banco'); mats_common(m); m.mat('wood', 0x4a3322, 0.0, 0.7)
    for k in range(4): box(m, 'wood', (0, -0.05 + k * 0.12 - 0.2, 0.45), (1.8, 0.1, 0.05))
    for k in range(3): box(m, 'wood', (0, 0.28 + k * 0.01, 0.62 + k * 0.14), (1.8, 0.05, 0.1), Matrix.Rotation(-0.15, 4, 'X'))
    for x in (-0.8, 0.8): box(m, 'metal_dark', (x, 0, 0.22), (0.08, 0.55, 0.44)); box(m, 'metal_dark', (x, 0.28, 0.65), (0.06, 0.06, 0.5))
    finalize(m, ((3, -3, 2), (0, 0, 0.4)))

def vereda_modulo():  # tramo de vereda 12.5 × 4 m: baldosas con juntas, cordón, rejilla de desagüe y guarda táctil
    m = Model('vereda_modulo'); m.mat('concrete', 0x6c6e73, 0.0, 0.92, bevel=False); m.mat('trim', 0x4a4c52, 0.0, 0.85, bevel=False)
    m.mat('metal_dark', 0x30333b, 1.0, 0.35, bevel=False); m.mat('paver_y', 0xb59a2a, 0.0, 0.8, bevel=False)
    box(m, 'concrete', (0, -2.0, 0.135), (W, 4.0, 0.07))
    for k in range(1, 5): box(m, 'trim', (-W / 2 + k * W / 5, -2.0, 0.172), (0.025, 4.0, 0.006))
    for y in (-1.0, -2.0, -3.0): box(m, 'trim', (0, y, 0.172), (W, 0.025, 0.006))
    box(m, 'trim', (0, -3.92, 0.14), (W, 0.16, 0.12)); box(m, 'paver_y', (0, -3.35, 0.176), (W, 0.45, 0.01))
    box(m, 'metal_dark', (3.6, -3.7, 0.175), (1.1, 0.3, 0.012))
    for k in range(5): box(m, 'trim', (3.2 + k * 0.2, -3.7, 0.18), (0.04, 0.26, 0.012))
    finalize(m, ((6, -10, 4), (0, -2, 0)), ground=False)


# ---------------------------------------------------------------------------------------------------------------
# AUTOS REALES: ruedas separadas (pivote en el eje), pasarruedas con boolean, neumáticos apoyados en z=0.
# ---------------------------------------------------------------------------------------------------------------
def wkey(m, base, grp):
    k = base + '@' + grp
    if k not in m.spec: m.spec[k] = dict(m.spec[base]); m.bms[k] = bmesh.new()
    return k

def revolve(m, key, c, prof, seg=32, closed=True):
    """Superficie de revolución alrededor del eje X. prof: [(x, r)] (r=0 -> punto sobre el eje)."""
    bm = m.bm(key); rings = []; faces = []
    for (x, r) in prof:
        if r < 1e-6: rings.append(bm.verts.new((c[0] + x, c[1], c[2])))
        else: rings.append([bm.verts.new((c[0] + x, c[1] + r * math.cos(2 * math.pi * j / seg), c[2] + r * math.sin(2 * math.pi * j / seg))) for j in range(seg)])
    n = len(prof)
    for i in range(n if closed else n - 1):
        a, b = rings[i], rings[(i + 1) % n]
        for j in range(seg):
            j2 = (j + 1) % seg
            q = [a[j] if isinstance(a, list) else a, a[j2] if isinstance(a, list) else a, b[j2] if isinstance(b, list) else b, b[j] if isinstance(b, list) else b]
            vs = []
            for v in q:
                if v not in vs: vs.append(v)
            if len(vs) >= 3: faces.append(bm.faces.new(vs))
    bmesh.ops.recalc_face_normals(bm, faces=faces)

def add_wheels(m, R, w, rim, track, yf, yr, spokes=10, cal=True):
    m.mat('tire', 0x0b0b0c, 0.0, 0.85, bevel=False); m.mat('rim', 0xb9bec6, 1.0, 0.22, bevel=False); m.mat('rim_dark', 0x15171b, 0.6, 0.4, bevel=False)
    m.mat('chrome', 0xdfe3ea, 1.0, 0.08, bevel=False); m.mat('brake_disc', 0x6b6e73, 1.0, 0.45, bevel=False)
    m.mat('caliper', 0xd01820, 0.3, 0.4); m.mat('liner', 0x050506, 0.0, 0.9, bevel=False)
    m.wheels = []; hw = w / 2; seg = 40
    for grp, sx, y in (('wheel_fl', -1, yf), ('wheel_fr', 1, yf), ('wheel_rl', -1, yr), ('wheel_rr', 1, yr)):
        cx = sx * track; c = (cx, y, R); u = sx; m.wheels.append((grp, cx, y, R))
        K = lambda b: wkey(m, b, grp)
        d = R - rim
        tire = [(-hw * .78, rim * .97), (-hw * .96, rim + d * .30), (-hw, rim + d * .62), (-hw * .86, R - .012), (-hw * .5, R - .002), (-hw * .2, R), (hw * .2, R),
                (hw * .5, R - .002), (hw * .86, R - .012), (hw, rim + d * .62), (hw * .96, rim + d * .30), (hw * .78, rim * .97)]
        revolve(m, K('tire'), c, tire, seg)
        revolve(m, K('rim'), c, [(-u * hw * .78, rim * .97), (u * hw * .88, rim), (u * hw * .88, rim * .88), (-u * hw * .78, rim * .86)], seg)
        revolve(m, K('rim_dark'), c, [(u * .30 * hw, 0), (u * .30 * hw, rim * .30), (u * .62 * hw, rim * .30), (u * .62 * hw, 0)], 20)
        revolve(m, K('chrome'), c, [(u * .62 * hw, 0), (u * .62 * hw, rim * .15), (u * .72 * hw, rim * .12), (u * .74 * hw, 0)], 20)
        revolve(m, K('brake_disc'), c, [(-u * .30 * hw, rim * .30), (-u * .30 * hw, rim * .80), (-u * .14 * hw, rim * .80), (-u * .14 * hw, rim * .30)], seg)
        for k in range(spokes):
            a = 2 * math.pi * k / spokes; rad = rim * .60
            for off in (-0.085, 0.085):   # llanta multirayo: rayos dobles ahusados
                a2 = a + off
                box(m, K('rim'), (cx + u * hw * .50, y - math.sin(a2) * rad, R + math.cos(a2) * rad), (hw * .26, rim * .045, rim * .62), Matrix.Rotation(a2, 4, 'X'))
            ang = a + math.pi / spokes
            if k < 5: cyl(m, K('chrome'), (cx + u * hw * .74, y - math.sin(2 * math.pi * k / 5) * rim * .17, R + math.cos(2 * math.pi * k / 5) * rim * .17), .016, .016, .02, 'X', 8)   # tuercas
        # discos y cálipers pintados visibles detrás de los rayos (cáliper estático: pertenece a la carrocería)
        if cal: box(m, 'caliper', (cx - u * hw * .22, y + rim * .52, R + rim * .38), (hw * .34, rim * .36, rim * .30), Matrix.Rotation(-.9, 4, 'X'))
        # fondo oscuro del pasarruedas (evita ver a través de la carrocería)
        xm = u * (0.45 + abs(cx)) / 2; cyl(m, 'liner', (xm, y, R), R + .055, R + .055, abs(cx) - 0.45, 'X', 40)

def plates(m, yf, zf, yr, zr, txt='AB 123 CD'):
    m.mat('plate_white', 0xe8e8e4, 0.0, 0.5, bevel=False); m.mat('plate_blue', 0x1b3f9e, 0.0, 0.5, bevel=False); m.mat('plate_text', 0x101214, 0.0, 0.6, bevel=False)
    for y, z, front in ((yr, zr, False), (yf, zf, True)):
        sg = 1 if front else -1; yy = y + sg * 0.014
        box(m, 'plate_white', (0, yy, z), (0.40, 0.012, 0.13)); box(m, 'plate_blue', (0, yy + sg * 0.0005, z + 0.051), (0.40, 0.0125, 0.028))
        add_text(m, 'plate_text', txt if not front else 'AB 123 CD', (0, yy + sg * 0.008, z - 0.018), 0.062, RXF if front else RX90, 0.003)

def car_body(m, S):
    """Carrocería genérica: casco paneleado + zócalo + habitáculo con vidrios y marcos + faros/ópticas + espejos + manijas."""
    P = S['paint']; B = S['B']; G = S['G']
    m.mat('chrome', 0xdfe3ea, 1.0, 0.08, bevel=False)
    paneled(m, P, 'black_matte', B, S['cuts'])
    hull(m, 'black_matte', [(y, hw, zl, zl + S.get('skirt', 0.14)) for (y, hw, zl, zh) in B], scale=(1.012, 1, 1))          # zócalo / faldones
    hull(m, S.get('gh_mat', P), G, n=2.6, scale=(0.995, 1, 1))
    for a, b in S['windows']: hull(m, 'glass', G, a, b, n=2.6, scale=(1.012, 1, 1.0))                                       # vidrios con marcos en relieve
    hull(m, S.get('roof_mat', P), S['roof'], n=3.0)
    for s in (-1, 1):
        for y in S['doors']:                                                                                            # juntas de puertas + manijas cromadas
            hw_, zl_, zh_ = _hermite(B, y); zc = (zl_ + zh_) / 2
            box(m, 'black_matte', (s * hw_ * 1.0, y, zc + 0.02), (0.016, 0.012, (zh_ - zl_) * 0.62))
        for y in S['handles']:
            hw_, zl_, zh_ = _hermite(B, y); box(m, 'chrome', (s * hw_ * 1.0, y, (zl_ + zh_) / 2 + 0.12), (0.03, 0.15, 0.025))
        # espejo retrovisor: carcasa de carbono con Subdivision Surface (forma orgánica), cara espejada cromada, pie de apoyo y repetidor LED
        mx, my, mz = S['mirror']
        m.mat('carbon', 0x0a0a0c, 0.35, 0.22, bevel=False)
        box(m, 'carbon', (s * (mx + 0.01), my, mz), (0.17, 0.12, 0.095), Matrix.Rotation(-s * 0.12, 4, 'Z'))
        box(m, 'chrome', (s * (mx + 0.005), my - 0.058, mz + 0.002), (0.125, 0.006, 0.07), Matrix.Rotation(-s * 0.12, 4, 'Z'))
        box(m, 'black_matte', (s * (mx - 0.12), my + 0.0, mz - 0.055), (0.12, 0.05, 0.03), Matrix.Rotation(s * 0.25, 4, 'Y'))

def lights(m, S):
    m.mat('emit_head', 0xcfeaff, 0, 0.4, 0xcfeaff, 3.0, False); m.mat('emit_tail', 0xff1426, 0, 0.4, 0xff1426, 2.6, False)
    m.mat('emit_brake', 0xff2a1a, 0, 0.4, 0xff2a1a, 1.2, False); m.mat('emit_amber', 0xffa51f, 0, 0.4, 0xffa51f, 2.5, False)
    yf, yr = S['yf'], S['yr']; hz, tz = S['head_z'], S['tail_z']; B = S['B']
    def corner(y):                      # posición y ángulo de una óptica en la esquina del casco
        hw0 = _hermite(B, y)[0]; hw1 = _hermite(B, y + 0.04)[0]
        return hw0 - 0.06, math.atan2(abs(hw1 - hw0), 0.04)
    for s in (-1, 1):
        yc = yf - 0.10; xc, ph = corner(yc)
        R_ = Matrix.Rotation(-s * ph, 4, 'Z')
        box(m, 'black_matte', (s * xc, yc, hz), (0.34, 0.09, 0.10), R_)                                                   # carcasa óptica
        # carcasa con cámara interior: reflector oscuro cromado, 2 proyectores (aro cromado + lente LED) y tira DRL
        def at(dx, dy, dz): return tuple(Vector((s * xc, yc, hz)) + R_ @ Vector((s * dx, dy, dz)))
        box(m, 'metal_dark', at(0, 0.034, 0), (0.30, 0.03, 0.075), R_)
        for dx in (-0.075, 0.075):
            cyl(m, 'chrome', at(dx, 0.046, -0.004), 0.040, 0.040, 0.014, 'Y', 20); cyl(m, 'emit_head', at(dx, 0.054, -0.004), 0.030, 0.030, 0.008, 'Y', 20)
        box(m, 'emit_head', at(0, 0.052, 0.040), (0.29, 0.012, 0.012), R_)                                              # DRL LED blanco
        box(m, 'emit_amber', (s * (xc - 0.0), yc + 0.02, hz - 0.07), (0.20, 0.05, 0.022), R_)
        yc = yr + 0.10; xc, ph = corner(yc)
        R_ = Matrix.Rotation(s * ph, 4, 'Z')
        box(m, 'black_matte', (s * xc, yc, tz), (0.36, 0.09, 0.10), R_)
        box(m, 'emit_tail', (s * xc, yc - 0.025, tz + 0.004), (0.30, 0.06, 0.06), R_)                                       # faros traseros LED rojos
    box(m, 'emit_brake', (0, yr - 0.004, tz + 0.01), (S.get('brake_w', 0.7), 0.05, 0.03))                                         # luz de freno (material propio)
    # parrilla con rejilla
    gz = S['grille_z']; box(m, 'black_matte', (0, yf + 0.0, gz), (S['grille_w'], 0.09, 0.13))
    for i in range(5): box(m, 'metal_dark', (0, yf + 0.045, gz - 0.05 + i * 0.025), (S['grille_w'] * 0.92, 0.012, 0.007))
    box(m, 'black_matte', (0, yf - 0.10, 0.27), (S['grille_w'] * 1.1, 0.12, 0.03))                                              # splitter

def exhaust(m, xs, y, z):
    for x in xs: cyl(m, 'chrome', (x, y, z), 0.048, 0.048, 0.2, 'Y', 20); cyl(m, 'black_matte', (x, y - 0.1, z), 0.036, 0.036, 0.02, 'Y', 16)

def sedan_like(name, S, damage=None, extra=None, view=((-3.6, -4.6, 2.0), (0, 0, .6))):
    m = Model(name); mats_common(m); m.subsurf_mats = {'carbon'}; m.cut_mats = set([S['paint'], 'black_matte', 'taxi_yellow'])
    m.mat(S['paint'], *S['paint_spec'])
    car_body(m, S); lights(m, S); plates(m, S['yf'] + S['plate_dy'], S['plate_zf'], S['yr'] - S['plate_dy'], S['plate_zr'])
    add_wheels(m, *S['wheels'])
    if extra: extra(m)
    finalize(m, view, damage=damage)
    return m

COUPE = dict(
    paint='paint_red', paint_spec=(0x8c0f1a, 0.7, 0.26), skirt=0.16,
    B=[(-2.2, .62, .30, .78), (-2.05, .80, .26, .92), (-1.6, .92, .22, .98), (-0.9, .93, .20, .90), (0, .90, .20, .84), (0.9, .92, .20, .86), (1.5, .90, .21, .80), (2.0, .80, .24, .64), (2.2, .60, .28, .52)],
    cuts=[-1.45, 0.25, 0.85],
    G=[(-1.35, .66, .80, .98), (-0.95, .70, .78, 1.14), (-0.2, .70, .76, 1.27), (0.45, .70, .76, 1.24), (0.95, .70, .78, 1.08), (1.35, .70, .80, .90)],
    windows=[(-1.3, -0.30), (-0.12, 0.38), (0.52, 1.3)],
    roof=[(-0.8, .55, 1.02, 1.20), (-0.2, .62, 1.12, 1.29), (0.45, .60, 1.10, 1.265), (0.8, .50, 1.03, 1.16)],
    doors=[-0.20, 0.82], handles=[0.1, 0.35], mirror=(0.98, 0.50, 0.90),
    yf=2.2, yr=-2.2, head_z=0.52, head_x=0.58, tail_z=0.66, tail_x=0.56, brake_w=0.7, grille_z=0.35, grille_w=0.5, plate_dy=0.0, plate_zf=0.36, plate_zr=0.42,
    wheels=(0.34, 0.265, 0.235, 0.80, 1.38, -1.32))

def player_car():
    S = COUPE
    def extra(m):
        for s in (-1, 1):
            for y in [0.5 + 0.17 * i for i in range(8)]:                                                               # nervaduras del capó
                hw_, zl_, zh_ = _hermite(S['B'], y); box(m, 'black_matte', (s * 0.22, y, zh_ - 0.004), (0.05, 0.19, 0.016))
            box(m, 'black_matte', (s * 0.50, 1.15, 0.86), (0.16, 0.36, 0.014), Matrix.Rotation(s * 0.1, 4, 'Z'))        # tomas de aire del capó
        # alerón deportivo sobre la tapa del baúl
        box(m, 'black_matte', (0, -1.98, 1.07), (1.55, 0.30, 0.032), Matrix.Rotation(0.05, 4, 'X'))
        for s in (-1, 1): box(m, 'black_matte', (s * 0.78, -1.98, 1.07), (0.03, 0.32, 0.10)); box(m, 'black_matte', (s * 0.5, -1.97, 0.93), (0.05, 0.08, 0.22))
        # difusor trasero con aletas y doble escape cromado
        box(m, 'black_matte', (0, -2.05, 0.22), (1.1, 0.34, 0.03), Matrix.Rotation(-0.2, 4, 'X'))
        for i in range(-3, 4): box(m, 'black_matte', (i * 0.16, -2.07, 0.25), (0.02, 0.32, 0.07))
        exhaust(m, (-0.34, 0.34), -2.24, 0.33)
    sedan_like('player_car', S, extra=extra, damage=dict(yf=2.2, yr=-2.2, sp_y=-1.75, sp_z=0.98, hood_y0=0.45, hood_z=0.9, mask=os.path.join(OUT, '..', 'textures', 'damage_mask.png')))

SEDAN = dict(
    paint='paint', paint_spec=(0xe6e8ee, 0.85, 0.3), skirt=0.14,
    B=[(-2.4, .70, .28, .74), (-2.15, .88, .24, .82), (-1.2, .94, .22, .86), (0.6, .93, .22, .80), (1.7, .88, .23, .64), (2.4, .62, .28, .46)],
    cuts=[-1.2, 0.55, 1.5],
    G=[(-1.35, .64, .80, .92), (-0.8, .70, .78, 1.20), (0.2, .70, .76, 1.22), (0.95, .72, .70, .94), (1.5, .78, .64, .76)],
    windows=[(-1.1, -0.35), (-0.25, 0.4), (0.62, 1.2)],
    roof=[(-0.8, .58, 1.04, 1.21), (0.2, .60, 1.06, 1.245), (0.7, .55, 1.00, 1.15)],
    doors=[-0.95, -0.30, 0.45, 1.05], handles=[-0.55, 0.2], mirror=(0.97, 0.78, 0.82),
    yf=2.4, yr=-2.4, head_z=0.58, head_x=0.62, tail_z=0.70, tail_x=0.65, brake_w=0.6, grille_z=0.38, grille_w=0.6, plate_dy=0.0, plate_zf=0.38, plate_zr=0.50,
    wheels=(0.33, 0.205, 0.21, 0.80, 1.5, -1.40))

def taxi_ba():
    S = dict(SEDAN); S['paint_spec'] = (0x0b0b0e, 0.85, 0.22)
    def extra(m):
        top = 1.27
        taxi_roof(m, [(-0.75, .52, 1.20, 1.25), (0.2, .52, 1.22, 1.27), (0.55, .52, 1.13, 1.17)])
        for sx, rot in ((1, Matrix.Rotation(math.pi / 2, 4, 'Z') @ RX90), (-1, Matrix.Rotation(-math.pi / 2, 4, 'Z') @ RXF)):
            add_text(m, 'emit_libre', 'TAXI', (sx * 0.316, -0.2, top + 0.13), 0.09, rot, 0.008)
        for s in (-1, 1): box(m, 'taxi_yellow', (s * 0.95, 0.2, 0.55), (0.02, 3.0, 0.035))                          # franja lateral amarilla
        exhaust(m, (0.55,), -2.4, 0.32)
    return sedan_like('taxi_ba', S, extra=extra, damage=dict(yf=2.4, yr=-2.4, sp_y=-9, sp_z=9, hood_y0=0.6, hood_z=0.9))

def traffic_sedan(): sedan_like('traffic_sedan', SEDAN, extra=lambda m: exhaust(m, (0.55,), -2.4, 0.32))

def traffic_suv():
    S = dict(SEDAN)
    S.update(paint_spec=(0xdfe3ea, 0.8, 0.32), skirt=0.18,
        B=[(-2.35, .80, .34, 1.25), (-2.2, .90, .30, 1.42), (-1.2, .93, .28, 1.50), (0.6, .93, .28, 1.42), (1.6, .90, .30, 1.08), (2.1, .86, .32, .92), (2.35, .70, .36, .70)],
        cuts=[-1.0, 0.6, 1.6], G=[(-2.25, .80, 1.05, 1.55), (-1.6, .84, 1.05, 1.66), (0.3, .84, 1.05, 1.66), (1.0, .84, 1.0, 1.58), (1.6, .84, .96, 1.14)],
        windows=[(-2.0, -1.2), (-1.1, -0.2), (-0.1, 0.8), (1.0, 1.55)], roof=[(-2.1, .72, 1.45, 1.66), (0.4, .76, 1.48, 1.70), (1.1, .72, 1.42, 1.62)],
        doors=[-1.15, -0.15, 0.85], handles=[-0.65, 0.35], mirror=(1.0, 1.15, 1.30), yf=2.35, yr=-2.35, head_z=0.88, head_x=0.62, tail_z=1.05, tail_x=0.70, brake_w=0.6, grille_z=0.70, grille_w=0.66,
        plate_zf=0.55, plate_zr=0.75, wheels=(0.38, 0.25, 0.25, 0.85, 1.45, -1.40))
    def extra(m):
        exhaust(m, (0.6,), -2.36, 0.40)
    sedan_like('traffic_suv', S, extra=extra, view=((-4.4, -5.6, 2.6), (0, 0, .85)))

def colectivo_ba():
    m = Model('colectivo_ba'); mats_common(m)
    m.mat('livery_blue', 0x1c4fb8, 0.5, 0.35); m.mat('livery_white', 0xe9ecf2, 0.4, 0.4); m.mat('livery_red', 0xd01f2c, 0.4, 0.4)
    m.mat('emit_tail', 0xff1426, 0, 0.4, 0xff1426, 2.6, False); m.mat('emit_head', 0xcfeaff, 0, 0.4, 0xcfeaff, 3.0, False); m.mat('emit_led', 0xffa51f, 0, 0.4, 0xffa51f, 3.0, False)
    m.mat('emit_brake', 0xff2a1a, 0, 0.4, 0xff2a1a, 1.2, False); m.mat('glass_lit', 0x070b10, 0.4, 0.08, 0xffb870, 0.1, False)
    m.cut_mats = set(['livery_blue', 'livery_red', 'livery_white', 'black_matte'])
    L = lambda a, b: [(-5.3, 1.05, a, b), (-5.0, 1.25, a, b), (5.0, 1.25, a, b), (5.3, 1.10, a, b)]
    hull(m, 'livery_blue', L(0.40, 1.30), n=4.5, step=0.7)
    hull(m, 'livery_red', L(1.28, 1.42), n=4.5, step=0.7, scale=(1.004, 1, 1))
    hull(m, 'livery_white', L(1.40, 3.15), n=4.5, step=0.7)
    for a, b in ((-4.6, -3.0), (-2.7, -1.1), (-0.8, 0.8), (1.1, 2.7), (3.0, 4.7)): hull(m, 'glass_lit', L(1.75, 2.85), a, b, n=4.5, step=0.6, scale=(1.006, 1, 1))
    hull(m, 'glass', [(5.0, 1.2, 1.5, 2.95), (5.3, 1.08, 1.5, 2.9)], n=4.5, step=0.3, scale=(0.97, 1.0, 1.0))               # parabrisas panorámico
    hull(m, 'glass', [(-5.3, 1.0, 1.9, 2.8), (-5.0, 1.18, 1.9, 2.85)], n=4.5, step=0.3, scale=(0.95, 1.0, 1.0))
    hull(m, 'black_matte', [(-5.3, 1.1, 0.30, 0.42), (5.3, 1.1, 0.30, 0.42)], n=4.0, step=2.0)
    for s in (-1, 1):
        box(m, 'emit_head', (s * 0.85, 5.33, 0.78), (0.4, 0.03, 0.12)); box(m, 'emit_tail', (s * 0.9, -5.33, 0.90), (0.3, 0.03, 0.30))
        box(m, 'black_matte', (s * 1.32, 4.9, 2.9), (0.10, 0.10, 0.28)); box(m, 'black_matte', (s * 1.36, 4.95, 2.35), (0.03, 0.04, 0.5))     # espejos
        dots(m, 'emit_led', (s * 1.26, -4.5, 0.62), (s * 1.26, 4.5, 0.62), 18, 0.03)
    box(m, 'emit_brake', (0, -5.33, 2.45), (1.7, 0.03, 0.05))
    box(m, 'black_matte', (0, 5.31, 3.0), (1.5, 0.06, 0.42)); add_text(m, 'emit_led', '60', (0, 5.345, 3.0), 0.34, RXF, 0.01)
    box(m, 'black_matte', (0, -5.31, 3.0), (1.0, 0.06, 0.32)); add_text(m, 'emit_led', '60', (0, -5.345, 3.0), 0.26, RX90, 0.01)
    box(m, 'black_matte', (1.265, 0.0, 1.9), (0.02, 0.9, 0.3)); add_text(m, 'emit_led', '60', (1.28, 0.0, 1.9), 0.2, Matrix.Rotation(math.pi / 2, 4, 'Z') @ RX90, 0.01)
    plates(m, 5.33, 0.5, -5.33, 0.55)
    add_wheels(m, 0.5, 0.30, 0.30, 1.10, 3.4, -3.0, spokes=8)
    finalize(m, ((-7.5, -10, 4), (0, 0, 1.4)))

def taller_ba():  # taller mecánico porteño: origen en el umbral del portón, interior hacia +Y (glTF -Z), ancho ±12, fondo 16, alto 7
    m = Model('taller_ba'); mats_common(m)
    m.mat('wall', 0x8b8579, 0.0, 0.9, bevel=False); m.mat('wall_in', 0x9a978f, 0.0, 0.85, bevel=False); m.mat('floor_in', 0x4b4c4f, 0.0, 0.55, bevel=False)
    m.mat('band', 0xb8902a, 0.0, 0.7, bevel=False); m.mat('shutter', 0x7d8187, 0.9, 0.4); m.mat('steel', 0x9aa0a8, 1.0, 0.3); m.mat('paint_y', 0xc9a227, 0.2, 0.5)
    m.mat('paint_r', 0x8e1b1b, 0.2, 0.5); m.mat('rubber', 0x0c0c0d, 0.0, 0.9); m.mat('wood', 0x5a4128, 0.0, 0.7); m.mat('barrel', 0x1f3d6b, 0.5, 0.5)
    m.mat('emit_led', 0xf4f8ff, 0, 0.3, 0xe8f0ff, 5.0, False); m.mat('emit_sign', 0xffb347, 0, 0.4, 0xffa530, 3.2, False)
    m.mat('emit_red', 0xff3b30, 0, 0.4, 0xff3b30, 2.5, False)
    W2, D, H, DW, DH = 12.0, 16.0, 7.0, 4.2, 4.4   # semiancho, fondo, alto, semiancho de portón, alto de portón
    # piso interior y vereda de acceso
    box(m, 'floor_in', (0, D / 2, 0.05), (2 * W2, D, 0.1)); box(m, 'floor_in', (0, -1.0, 0.04), (2 * DW + 1, 2.0, 0.08))
    # fosa (pit) con escalones y barandas
    box(m, 'black_matte', (-5.5, 8.0, 0.08), (1.2, 4.6, 0.04))
    for y in (5.6, 10.4): box(m, 'paint_y', (-5.5, y, 0.12), (1.5, 0.12, 0.03))
    for x in (-6.2, -4.8): box(m, 'paint_y', (x, 8.0, 0.12), (0.12, 4.9, 0.03))
    # fachada (planta con vano) + franja + cartel
    for sx in (-1, 1):
        w = W2 - DW; box(m, 'wall', (sx * (DW + w / 2), 0, H / 2), (w, 0.4, H))
    box(m, 'wall', (0, 0, DH + (H - DH) / 2), (2 * DW, 0.4, H - DH))
    box(m, 'band', (0, -0.22, 0.45), (2 * W2, 0.06, 0.9))
    for sx in (-1, 1): box(m, 'steel', (sx * (DW + 0.1), -0.05, DH / 2), (0.22, 0.5, DH)); 
    box(m, 'steel', (0, -0.05, DH + 0.1), (2 * DW + 0.4, 0.5, 0.22))
    # portón enrollable levantado: cajón + lamas visibles arriba
    box(m, 'shutter', (0, -0.35, DH + 0.55), (2 * DW, 0.5, 0.7))
    for k in range(7): box(m, 'steel', (0, -0.62, DH + 0.25 + k * 0.1), (2 * DW, 0.03, 0.03))
    for sx in (-1, 1): box(m, 'steel', (sx * (DW - 0.15), -0.12, DH / 2), (0.1, 0.12, DH))
    # cartel luminoso
    box(m, 'black_matte', (0, -0.45, 6.0), (11.0, 0.25, 1.5)); box(m, 'steel', (0, -0.55, 6.78), (11.2, 0.1, 0.06)); box(m, 'steel', (0, -0.55, 5.22), (11.2, 0.1, 0.06))
    add_text(m, 'emit_sign', 'TALLER MECÁNICO 24 HS', (0, -0.6, 5.72), 0.72, RX90, 0.05)
    box(m, 'emit_red', (-5.2, -0.6, 6.4), (0.5, 0.03, 0.12))
    # ventanas laterales de fachada con reja
    for sx in (-1, 1):
        box(m, 'glass', (sx * 8.9, -0.21, 3.0), (2.2, 0.04, 1.4)); box(m, 'steel', (sx * 8.9, -0.25, 3.0), (2.3, 0.04, 0.06))
        for k in range(5): box(m, 'steel', (sx * 8.9 - 1.0 + k * 0.5, -0.26, 3.0), (0.04, 0.04, 1.4))
    # muros laterales, fondo y techo
    for sx in (-1, 1): box(m, 'wall_in', (sx * (W2 - 0.1), D / 2, H / 2), (0.3, D, H))
    box(m, 'wall_in', (0, D, H / 2), (2 * W2, 0.3, H)); box(m, 'wall_in', (0, D / 2, H + 0.1), (2 * W2 + 0.4, D + 0.4, 0.3))
    box(m, 'band', (0, D - 0.17, 0.6), (2 * W2 - 0.4, 0.04, 1.2))
    # techo interior con cabriadas y tubos LED
    for y in (2.5, 6.5, 10.5, 14.0): box(m, 'metal_dark', (0, y, H - 0.35), (2 * W2 - 0.4, 0.25, 0.3))
    for y in (3.5, 7.5, 11.5):
        for x in (-6.0, 0.0, 6.0): box(m, 'steel', (x, y, H - 0.55), (3.2, 0.12, 0.05)); box(m, 'emit_led', (x, y, H - 0.6), (3.0, 0.08, 0.04))
    # elevador de 2 columnas
    for sx in (-1, 1):
        box(m, 'paint_y', (5.0 + sx * 1.9, 11.5, 2.0), (0.28, 0.4, 4.0)); box(m, 'metal_dark', (5.0 + sx * 1.9, 11.5, 0.15), (0.6, 1.2, 0.1))
        box(m, 'steel', (5.0 + sx * 1.9, 10.6, 1.1), (0.14, 1.9, 0.12)); box(m, 'steel', (5.0 + sx * 1.9, 12.4, 1.1), (0.14, 1.9, 0.12))
        for y in (9.8, 11.4): box(m, 'rubber', (5.0 + sx * 1.9, y, 1.2), (0.14, 0.2, 0.08))
    box(m, 'metal_dark', (5.0, 11.5, 3.95), (3.8, 0.35, 0.18))
    # estantería con herramientas (pared derecha)
    for i in range(3):
        box(m, 'steel', (W2 - 0.9, 5.0 + i * 3.0, 1.0), (0.04, 0.04, 2.0))
    for z in (0.5, 1.1, 1.7): box(m, 'steel', (W2 - 0.9, 6.5, z), (0.7, 6.0, 0.05))
    for k in range(9):
        z = 0.5 if k < 3 else (1.1 if k < 6 else 1.7); box(m, ('paint_r', 'paint_y', 'barrel')[k % 3], (W2 - 0.9, 4.2 + (k % 3) * 2.2 + 0.4 * (k // 3), z + 0.17), (0.45, 0.5, 0.28))
    box(m, 'wood', (W2 - 0.4, 12.0, 1.6), (0.05, 3.5, 1.2))   # tablero de herramientas
    for k in range(10): box(m, 'steel', (W2 - 0.45, 10.6 + k * 0.32, 1.7 + (k % 3) * 0.18), (0.04, 0.05, 0.4))
    # pilas de neumáticos (pared izquierda) y barriles
    for (y, n) in ((3.0, 5), (4.1, 4), (13.5, 6)):
        for k in range(n): torus(m, 'rubber', (-W2 + 1.2, y, 0.14 + k * 0.27), 0.27, 0.13, 'Z', 20, 8)
    for y in (13.0, 14.1): cyl(m, 'barrel', (-W2 + 1.1, y, 0.45), 0.3, 0.3, 0.9, 'Z', 14)
    # banco de trabajo con morsa y gabinete rodante
    box(m, 'wood', (6.5, 15.2, 0.95), (3.2, 0.8, 0.08)); box(m, 'steel', (6.5, 15.2, 0.45), (3.0, 0.7, 0.9)); box(m, 'metal_dark', (7.5, 15.0, 1.1), (0.2, 0.2, 0.2))
    box(m, 'paint_r', (3.0, 15.3, 0.7), (1.0, 0.7, 1.4)); box(m, 'steel', (3.0, 14.94, 1.0), (0.9, 0.02, 0.05))
    # luz exterior sobre el portón
    box(m, 'emit_led', (0, -0.8, 7.1), (1.5, 0.2, 0.08))
    finalize(m, ((-16, -20, 9), (0, 6, 2.5)), ground=False)

# ---------------------------------------------------------------------------------------------------------------
# COCKPIT: interior de primera persona (asiento izquierdo). Marco del auto: X derecha, Y frente (+Y -> -Z en glTF), Z arriba,
# origen al nivel del piso y centro del auto. Nodos con nombre que usa el juego: steering_wheel (eje en la columna),
# dash_screen, mirror_center / mirror_left / mirror_right (quads con UV 0..1), hood_view (shape key damage_front),
# glass_front (UV 0..1), glass_side, wiper_l / wiper_r.
# ---------------------------------------------------------------------------------------------------------------
def bar(m, mat, p0, p1, w, h, bevel_rot=0.0):
    a, b = Vector(p0), Vector(p1); d = b - a; L = d.length
    R = d.to_track_quat('Y', 'Z').to_matrix().to_4x4()
    box(m, mat, (a + b) / 2, (w, L, h), R)

def quad(m, key, p, uv=((0, 0), (1, 0), (1, 1), (0, 1))):
    """Quad con UV explícitos (p: bl, br, tr, tl; normal por regla de la mano derecha)."""
    bm = m.bm(key); uvl = bm.loops.layers.uv.get('UVMap') or bm.loops.layers.uv.new('UVMap')
    vs = [bm.verts.new(Vector(c)) for c in p]; f = bm.faces.new(vs)
    for l, t in zip(f.loops, uv): l[uvl].uv = t
    return f

def grid_quad(m, key, p, nu, nv):
    """Parche bilineal bl,br,tr,tl con UV 0..1 (para vidrios curvos o paneles)."""
    bm = m.bm(key); uvl = bm.loops.layers.uv.get('UVMap') or bm.loops.layers.uv.new('UVMap'); bl, br, tr, tl = [Vector(c) for c in p]
    P = lambda u, v: (bl * (1 - u) + br * u) * (1 - v) + (tl * (1 - u) + tr * u) * v
    vs = [[bm.verts.new(P(i / nu, j / nv)) for j in range(nv + 1)] for i in range(nu + 1)]
    for i in range(nu):
        for j in range(nv):
            f = bm.faces.new((vs[i][j], vs[i + 1][j], vs[i + 1][j + 1], vs[i][j + 1]))
            for l, (a, b) in zip(f.loops, ((i, j), (i + 1, j), (i + 1, j + 1), (i, j + 1))): l[uvl].uv = (a / nu, b / nv)

def mirror_quad(m, key, c, w, h, phi, pitch=0.0):
    """Cara de espejo centrada en c, normal local -Y girada phi (rad, eje Z) y pitch (eje X)."""
    R = Matrix.Rotation(phi, 3, 'Z') @ Matrix.Rotation(pitch, 3, 'X'); c = Vector(c)
    pts = [c + R @ Vector(q) for q in ((-w / 2, 0, -h / 2), (w / 2, 0, -h / 2), (w / 2, 0, h / 2), (-w / 2, 0, h / 2))]
    quad(m, key, pts, ((0, 1), (1, 1), (1, 0), (0, 0)))   # v invertida: glTF usa origen arriba-izquierda (si no, tablero y espejos salen al revés)

HOOD_NX, HOOD_NY = 28, 44
def hood_z(x, y): return 0.895 - 0.085 * ((y - 0.98) / 1.17) + 0.05 * (abs(x) / 0.8) ** 2 + 0.028 * math.exp(-(x / 0.16) ** 2)
def hood_hw(y): return 0.84 - 0.16 * ((y - 0.98) / 1.17) ** 2

def cockpit():
    m = Model('cockpit'); mats_common(m); W = lambda b, g: wkey(m, b, g)
    m.mat('leather', 0x17181c, 0.0, 0.55); m.mat('alcantara', 0x0d0e10, 0.0, 0.92); m.mat('carbon', 0x0b0b0d, 0.55, 0.32, bevel=False)
    m.mat('aluminum', 0xa4a8af, 1.0, 0.28); m.mat('plastic', 0x1c1d21, 0.0, 0.6); m.mat('stitch', 0x9a1e22, 0.0, 0.7, bevel=False)
    m.mat('paint_hood', 0x8e1b1b, 0.2, 0.35, bevel=False); m.mat('mirror_housing', 0x1d2026, 0.3, 0.45)
    m.mat('emit_btn', 0xff9a3c, 0, 0.5, 0xff8a2a, 0.9, False); m.mat('emit_btn_w', 0xcfe4ff, 0, 0.5, 0xbcd8ff, 0.7, False); m.mat('emit_red', 0xff3030, 0, 0.5, 0xff2020, 0.8, False)
    m.mat('glass_front', 0x0a1218, 0.0, 0.05, bevel=False); m.mat('glass_side', 0x0a1218, 0.0, 0.05, bevel=False)
    for k in ('dash_screen', 'mirror_center', 'mirror_left', 'mirror_right'): m.mat(k, 0x101418, 0.0, 0.2, bevel=False)
    # ---- tablero (cuero) con visera de instrumentos, boca de ventilación y costuras ----
    box(m, 'leather', (0, 0.68, 0.875), (1.9, 0.72, 0.09)); box(m, 'leather', (0, 0.99, 0.925), (1.9, 0.12, 0.07), Matrix.Rotation(0.35, 4, 'X'))
    box(m, 'leather', (-0.36, 0.58, 0.975), (0.66, 0.36, 0.13)); box(m, 'leather', (-0.36, 0.43, 1.12), (0.62, 0.12, 0.045), Matrix.Rotation(-0.35, 4, 'X'))
    box(m, 'alcantara', (0, 0.52, 0.66), (1.8, 0.5, 0.30)); box(m, 'alcantara', (-0.36, 0.31, 0.78), (0.8, 0.18, 0.18))
    box(m, 'stitch', (0, 0.325, 0.9), (1.86, 0.006, 0.006)); box(m, 'stitch', (0, 0.33, 0.84), (1.86, 0.006, 0.006)); box(m, 'stitch', (-0.36, 0.397, 1.1), (0.58, 0.006, 0.006))
    for x in (-0.82, 0.12, 0.62):
        box(m, 'black_matte', (x, 0.4, 0.89), (0.2, 0.05, 0.06)); box(m, 'aluminum', (x, 0.372, 0.89), (0.21, 0.006, 0.065))
        for k in range(5): box(m, 'aluminum', (x, 0.376, 0.865 + k * 0.012), (0.17, 0.004, 0.004))
    box(m, 'carbon', (0.36, 0.40, 0.99), (0.36, 0.03, 0.12)); add_text(m, 'emit_btn_w', 'SPORT', (0.36, 0.383, 0.99), 0.03, RX90, 0.002)
    box(m, 'carbon', (0.0, 0.40, 0.73), (0.34, 0.03, 0.18))
    for i in range(6): box(m, 'emit_btn' if i % 2 else 'emit_btn_w', (-0.12 + i * 0.048, 0.384, 0.76), (0.026, 0.006, 0.02))
    for i in range(4): box(m, 'aluminum', (-0.1 + i * 0.07, 0.384, 0.69), (0.045, 0.01, 0.045))
    # ---- cuadro: marco aluminio + pantalla viva ----
    sc = Vector((-0.36, 0.395, 0.995)); rot = Matrix.Rotation(-0.30, 3, 'X')
    box(m, 'aluminum', sc + Vector((0, 0.003, 0.105)), (0.60, 0.012, 0.012), Matrix.Rotation(-0.30, 4, 'X'))
    mirror_quad(m, 'dash_screen', sc, 0.56, 0.19, 0.0, -0.30)
    # ---- parabrisas: vidrio + marco + pilares A + techo ----
    BL, BR, TR, TL = (-0.86, 1.0, 0.93), (0.86, 1.0, 0.93), (0.68, 0.34, 1.42), (-0.68, 0.34, 1.42)
    grid_quad(m, 'glass_front', (BL, BR, TR, TL), 8, 6)
    bar(m, 'plastic', (-0.90, 1.02, 0.91), (-0.71, 0.33, 1.43), 0.07, 0.075); bar(m, 'plastic', (0.90, 1.02, 0.91), (0.71, 0.33, 1.43), 0.07, 0.075)
    bar(m, 'alcantara', (-0.89, 1.0, 0.95), (-0.70, 0.34, 1.41), 0.05, 0.08); bar(m, 'alcantara', (0.89, 1.0, 0.95), (0.70, 0.34, 1.41), 0.05, 0.08)
    bar(m, 'plastic', (-0.72, 0.31, 1.44), (0.72, 0.31, 1.44), 0.07, 0.06)    # larguero superior
    box(m, 'plastic', (0, 1.0, 0.925), (1.74, 0.05, 0.05))                      # moldura base del parabrisas
    box(m, 'alcantara', (0, -0.45, 1.445), (1.78, 1.5, 0.05))                   # techo interior
    box(m, 'alcantara', (0, 0.17, 1.43), (1.5, 0.28, 0.06), Matrix.Rotation(0.15, 4, 'X'))
    box(m, 'carbon', (0, 0.05, 1.415), (0.5, 0.2, 0.03))                        # consola de techo
    for sx in (-0.18, 0.18): box(m, 'emit_btn_w', (sx, 0.05, 1.398), (0.04, 0.05, 0.004))
    for sx in (-0.5, 0.5): box(m, 'alcantara', (sx, 0.22, 1.405), (0.36, 0.3, 0.02))    # viseras
    # ---- espejo interior ----
    box(m, 'black_matte', (-0.04, 0.66, 1.31), (0.30, 0.045, 0.095)); box(m, 'black_matte', (-0.04, 0.60, 1.31), (0.285, 0.015, 0.082))
    bar(m, 'black_matte', (-0.04, 0.64, 1.36), (-0.04, 0.47, 1.405), 0.022, 0.022)
    mirror_quad(m, 'mirror_center', (-0.04, 0.5915, 1.31), 0.268, 0.07, 0.12, 0.0)
    # ---- puertas: paneles, marcos de ventanilla, vidrios, manijas, comandos retroiluminados ----
    for s_, nm in ((-1, 'left'), (1, 'right')):
        x = s_ * 0.915
        box(m, 'leather', (x, 0.1, 0.62), (0.11, 1.65, 0.62)); box(m, 'alcantara', (x - s_ * 0.005, 0.1, 0.82), (0.112, 1.5, 0.12))
        box(m, 'leather', (x, 0.1, 0.945), (0.11, 1.7, 0.05)); box(m, 'stitch', (x - s_ * 0.058, 0.1, 0.915), (0.004, 1.6, 0.006))
        box(m, 'carbon', (x - s_ * 0.058, 0.05, 0.7), (0.012, 0.5, 0.06)); box(m, 'aluminum', (x - s_ * 0.063, 0.05, 0.7), (0.006, 0.34, 0.022))
        box(m, 'aluminum', (x - s_ * 0.06, 0.55, 0.78), (0.015, 0.13, 0.04)); box(m, 'black_matte', (x - s_ * 0.058, -0.15, 0.55), (0.012, 0.34, 0.26))
        for k in range(4): box(m, 'emit_btn', (x - s_ * 0.066, 0.3 + k * 0.034, 0.83), (0.004, 0.022, 0.016))
        # marco de ventanilla
        bar(m, 'plastic', (x, 0.92, 0.96), (x - s_ * 0.02, 0.34, 1.42), 0.075, 0.07)
        bar(m, 'plastic', (x - s_ * 0.02, 0.34, 1.425), (x - s_ * 0.045, -0.52, 1.43), 0.07, 0.065)
        bar(m, 'plastic', (x - s_ * 0.045, -0.52, 1.43), (x - s_ * 0.01, -0.52, 0.95), 0.08, 0.1)   # pilar B
        quad(m, 'glass_side', [(x, -0.5, 0.97), (x, 0.9, 0.97), (x, 0.36, 1.41), (x, -0.5, 1.41)] if s_ < 0 else [(x, 0.9, 0.97), (x, -0.5, 0.97), (x, -0.5, 1.41), (x, 0.36, 1.41)])
        # espejo exterior: carcasa, pie y cara espejada
        mx, my, mz = s_ * 1.075, (0.78 if s_ < 0 else 0.92), 1.02
        box(m, 'mirror_housing', (mx, my, mz), (0.10, 0.17, 0.115), Matrix.Rotation(-s_ * 0.2, 4, 'Z')); bar(m, 'black_matte', (s_ * 0.93, my + 0.07, 0.97), (mx - s_ * 0.03, my + 0.02, mz - 0.03), 0.03, 0.025)
        tgt = Vector((-0.36, 0.05, 1.15)) - Vector((mx, my, mz)); phi = math.atan2(tgt.x, -tgt.y) + (-s_) * 0.08
        mirror_quad(m, 'mirror_' + nm, (mx - s_ * 0.0 + math.sin(phi) * 0.052, my - math.cos(phi) * 0.052, mz), 0.15, 0.1, phi, 0.0)
    # ---- cuartos traseros, lunetas y cierre de cabina ----
    for s_ in (-1, 1):
        box(m, 'alcantara', (s_ * 0.905, -0.9, 0.95), (0.12, 0.8, 0.9)); box(m, 'plastic', (s_ * 0.88, -0.9, 1.43), (0.1, 0.8, 0.05))
    box(m, 'alcantara', (0, -1.2, 0.9), (1.9, 0.12, 1.1)); quad(m, 'glass_side', [(0.6, -1.13, 1.0), (-0.6, -1.13, 1.0), (-0.6, -1.13, 1.38), (0.6, -1.13, 1.38)])
    box(m, 'alcantara', (0, -0.3, 0.2), (1.8, 1.8, 0.04))
    # ---- asientos (bordes visibles al girar la cabeza) y consola central con palanca ----
    for sx in (-0.36, 0.36):
        box(m, 'leather', (sx, -0.42, 0.42), (0.56, 0.5, 0.18)); box(m, 'leather', (sx, -0.74, 0.88), (0.54, 0.15, 0.62), Matrix.Rotation(-0.12, 4, 'X'))
        box(m, 'leather', (sx, -0.80, 1.28), (0.34, 0.12, 0.2)); box(m, 'carbon', (sx, -0.745, 1.0), (0.3, 0.01, 0.34))
        for s_ in (-1, 1): box(m, 'leather', (sx + s_ * 0.3, -0.5, 0.58), (0.1, 0.42, 0.28), Matrix.Rotation(s_ * 0.2, 4, 'Y'))
    box(m, 'leather', (0, 0.02, 0.62), (0.2, 1.25, 0.3)); box(m, 'carbon', (0, 0.12, 0.78), (0.18, 0.5, 0.03))
    cyl(m, 'aluminum', (0, 0.25, 0.83), 0.012, 0.012, 0.13, 'Z', 12); cyl(m, 'leather', (0, 0.25, 0.915), 0.022, 0.02, 0.06, 'Z', 14)
    box(m, 'black_matte', (0, -0.25, 0.795), (0.15, 0.28, 0.03)); box(m, 'emit_red', (0, -0.1, 0.81), (0.02, 0.012, 0.004))
    box(m, 'aluminum', (0, 0.58, 0.7), (0.22, 0.01, 0.01))
    # ---- columna de dirección + carcasa ----
    C = Vector((-0.36, 0.25, 1.0)); axis = Vector((0, -math.cos(math.radians(25)), math.sin(math.radians(25))))
    bar(m, 'plastic', C - axis * 0.02, C + (-axis) * 0.18, 0.1, 0.1); box(m, 'black_matte', C + (-axis) * 0.14 + Vector((0, 0, -0.04)), (0.14, 0.16, 0.1))
    # ---- limpiaparabrisas ----
    for nm, bx in (('wiper_l', -0.62), ('wiper_r', 0.0)):
        L = 0.6 if nm == 'wiper_l' else 0.5
        nrm = Vector((0, 0.58, 0.81)); base = Vector((bx, 0.985, 0.935)) + nrm * 0.012
        box(m, W('black_matte', nm), base + Vector((L / 2, 0, 0)), (L, 0.014, 0.014)); box(m, W('black_matte', nm), base + Vector((L / 2 + 0.02, 0.01, 0.006)), (L - 0.04, 0.008, 0.02))
    # ---- capó visible (hood_view): grilla con UV-less + nervaduras ----
    bm = m.bm('paint_hood'); hv = []
    for j in range(HOOD_NY + 1):
        y = 0.98 + 1.17 * j / HOOD_NY; hw = hood_hw(y); row = []
        for i in range(HOOD_NX + 1):
            x = -hw + 2 * hw * i / HOOD_NX; row.append(bm.verts.new((x, y, hood_z(x, y))))
        hv.append(row)
    for j in range(HOOD_NY):
        for i in range(HOOD_NX): bm.faces.new((hv[j][i], hv[j][i + 1], hv[j + 1][i + 1], hv[j + 1][i]))
    for sx in (-0.13, 0.13):
        for j in range(8): y0 = 1.2 + j * 0.085; box(m, 'carbon', (sx, y0, hood_z(sx, y0) + 0.004), (0.07, 0.05, 0.008))
    # ---- volante (objeto separado: eje local Z = columna; pivote en el eje) ----
    R = 0.18
    torus(m, W('leather', 'steering_wheel'), (0, 0, 0), R, 0.018, 'Z', 40, 10); torus(m, W('stitch', 'steering_wheel'), (0, 0, 0.0), R + 0.0, 0.004, 'Z', 48, 4)
    box(m, W('carbon', 'steering_wheel'), (0, R - 0.002, 0), (0.05, 0.036, 0.04)); box(m, W('stitch', 'steering_wheel'), (0, R + 0.006, 0.0), (0.012, 0.012, 0.042))
    cyl(m, W('black_matte', 'steering_wheel'), (0, 0, 0.012), 0.06, 0.05, 0.05, 'Z', 24); cyl(m, W('aluminum', 'steering_wheel'), (0, 0, 0.04), 0.036, 0.036, 0.004, 'Z', 24)
    for ang in (0, 180, 270):
        a = math.radians(ang); d = Vector((math.cos(a), math.sin(a), 0))
        bar(m, W('carbon', 'steering_wheel'), d * 0.04 + Vector((0, 0, 0.004)), d * (R - 0.012) + Vector((0, 0, 0.004)), 0.032, 0.02)
        if ang in (0, 180):
            for k in range(2): box(m, W('emit_btn', 'steering_wheel'), d * (0.09 + k * 0.032) + Vector((0, 0.0, 0.019)), (0.018, 0.018, 0.005))
    box(m, W('aluminum', 'steering_wheel'), (-0.16, -0.02, -0.032), (0.012, 0.09, 0.012)); box(m, W('aluminum', 'steering_wheel'), (0.16, -0.02, -0.032), (0.012, 0.09, 0.012))
    box(m, W('emit_btn_w', 'steering_wheel'), (0, 0, 0.044), (0.03, 0.03, 0.003))

    # ---- manos del conductor agarrando el volante (9 y 3): giran con el volante; antebrazos con manga oscura ----
    m.mat('skin', 0xb48463, 0.0, 0.55, bevel=False); m.mat('sleeve', 0x14161a, 0.0, 0.85)
    for sx in (-1, 1):
        xr = sx * R
        box(m, W('skin', 'steering_wheel'), (xr + sx * 0.002, -0.004, 0.034), (0.058, 0.088, 0.03))              # palma sobre el aro
        for i in range(4):                                                                                         # dedos que rodean el aro
            yy = -0.036 + i * 0.024
            box(m, W('skin', 'steering_wheel'), (xr + sx * 0.03, yy, 0.012), (0.02, 0.02, 0.07))
            box(m, W('skin', 'steering_wheel'), (xr + sx * 0.012, yy, -0.026), (0.05, 0.02, 0.018))
        box(m, W('skin', 'steering_wheel'), (xr - sx * 0.026, 0.014, 0.036), (0.02, 0.075, 0.022), Matrix.Rotation(sx * 0.2, 4, 'Z'))   # pulgar
        bar(m, W('skin', 'steering_wheel'), Vector((xr + sx * 0.006, -0.05, 0.05)), Vector((xr + sx * 0.03, -0.1, 0.12)), 0.05, 0.05)   # muñeca
        bar(m, W('sleeve', 'steering_wheel'), Vector((xr + sx * 0.03, -0.1, 0.11)), Vector((xr + sx * 0.12, -0.3, 0.46)), 0.085, 0.085)   # antebrazo

    # ---- detalles lo-fi: colgante del retrovisor, mate con bombilla, estéreo con pantallita y luces ámbar tenues ----
    m.mat('pend_blue', 0x6fa3d6, 0.0, 0.55); m.mat('pend_white', 0xe9e6dc, 0.0, 0.6); m.mat('cord', 0x15161a, 0.0, 0.8, bevel=False)
    m.mat('mate_wood', 0x4b2f1b, 0.0, 0.6); m.mat('mate_rim', 0x9a9ea6, 1.0, 0.3); m.mat('yerba', 0x4f6b2a, 0.0, 0.95, bevel=False)
    m.mat('stereo_screen', 0x101418, 0.0, 0.2, bevel=False); m.mat('emit_amb', 0xff8a2a, 0, 0.5, 0xff7a1a, 0.55, False)
    PEND = Vector((-0.04, 0.50, 1.40))   # punto de sujeción en el pie del espejo interior (pivote del péndulo)
    cyl(m, W('cord', 'pendant'), PEND + Vector((0, 0, -0.07)), 0.0022, 0.0022, 0.14, 'Z', 6)
    cyl(m, W('pend_blue', 'pendant'), PEND + Vector((0, 0, -0.178)), 0.036, 0.036, 0.008, 'Y', 28)               # escarapela celeste y blanca
    cyl(m, W('pend_white', 'pendant'), PEND + Vector((0, -0.003, -0.178)), 0.019, 0.019, 0.01, 'Y', 24)
    cyl(m, W('cord', 'pendant'), PEND + Vector((0, 0, -0.232)), 0.004, 0.004, 0.05, 'Z', 6); cyl(m, W('pend_blue', 'pendant'), PEND + Vector((0, 0, -0.262)), 0.007, 0.007, 0.016, 'Z', 8)
    MT = Vector((0.0, -0.02, 0.795))   # posavasos central
    cyl(m, 'black_matte', MT, 0.056, 0.056, 0.02, 'Z', 24); cyl(m, 'mate_wood', MT + Vector((0, 0, 0.06)), 0.038, 0.047, 0.1, 'Z', 24)
    cyl(m, 'mate_rim', MT + Vector((0, 0, 0.113)), 0.049, 0.049, 0.006, 'Z', 24); cyl(m, 'yerba', MT + Vector((0, 0, 0.116)), 0.043, 0.043, 0.004, 'Z', 20)
    bar(m, 'mate_rim', MT + Vector((0.012, 0.0, 0.1)), MT + Vector((0.045, 0.035, 0.225)), 0.009, 0.009); box(m, 'mate_rim', MT + Vector((0.047, 0.037, 0.23)), (0.016, 0.016, 0.012))
    box(m, 'black_matte', (0, 0.381, 0.795), (0.27, 0.008, 0.08)); mirror_quad(m, 'stereo_screen', (0, 0.376, 0.795), 0.23, 0.055, 0.0, 0.0)
    for sx in (-0.125, 0.125): cyl(m, 'aluminum', (sx, 0.376, 0.795), 0.014, 0.014, 0.012, 'Y', 16)
    box(m, 'emit_amb', (0, 0.382, 0.655), (0.30, 0.006, 0.008)); box(m, 'emit_amb', (-0.36, 0.345, 0.605), (0.62, 0.006, 0.01))
    for s_ in (-1, 1): box(m, 'emit_amb', (s_ * 0.855, 0.1, 0.665), (0.006, 1.2, 0.008))

    def post(objs, wobjs):
        tilt = math.radians(65)
        for ob in wobjs:
            if ob.name == 'pendant':   # pivote en el punto de sujeción (el bbox lo había movido al centro)
                c = Vector(ob.location)
                for v in ob.data.vertices: v.co += c - PEND
                ob.location = PEND
            if ob.name == 'steering_wheel':
                c = Vector(ob.location)
                for v in ob.data.vertices: v.co += c   # devuelve el pivote al eje de la columna (las manos/antebrazos desplazaban el centro del bbox)
                ob.rotation_euler = (tilt, 0, 0); ob.location = C
        for ob in objs:   # hood_view: Shape Key damage_front (capó doblado, pliegues, hundimiento)
            if ob['key'] != 'paint_hood': continue
            ob.shape_key_add(name='Basis'); sk = ob.shape_key_add(name='damage_front'); sk.value = 0.0
            rnd = random.Random(7)
            ph = [rnd.uniform(0, 6.28) for _ in range(4)]
            for v, k in zip(ob.data.vertices, sk.data):
                x, y, z = v.co; d = max(0.0, min(1.0, (y - 1.05) / 1.0)); d = d * d * (3 - 2 * d)
                fold = math.sin(y * 21 + ph[0] + x * 4) * 0.045 + math.sin(y * 37 + ph[1]) * 0.012
                dent = math.exp(-((x - 0.1) ** 2 / 0.09 + (y - 1.85) ** 2 / 0.12))
                k.co = (x + 0.12 * d * math.sin(y * 9 + ph[2]) * x, y - 0.22 * d, z + d * (fold + 0.06 * math.sin(x * 13 + y * 5 + ph[3])) - 0.14 * dent * d - 0.05 * d * (1 - (abs(x) / 0.84) ** 2))
    finalize(m, ((-0.36, -1.2, 1.2), (-0.36, 1.5, 0.95)), ground=False, post=post, draco=True, morph=True)

ONLY = os.environ.get('ONLY')
for f in (player_car, taxi_ba, traffic_sedan, traffic_suv, colectivo_ba, street_lamp, sign_bracket, building_a, building_b, building_c, obelisco, boca_subte, parada_metrobus, building_d, tower_glass, tower_top, tree, traffic_light, kiosco, banco, vereda_modulo, taller_ba, cockpit):
    if not ONLY or f.__name__ in ONLY.split(','): f()

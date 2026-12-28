"""Interior del auto (cockpit.glb) v2 — se ejecuta dentro de build_models.py (exec) y reemplaza la versión de cajas.

Marco: X derecha, Y frente, Z arriba, origen en el piso al centro del auto. Asiento del conductor a la izquierda (x=-0.36).
Contrato con el juego (no cambiar): nodos steering_wheel (pivote en la columna, eje local Z), pendant (pivote en el colgante),
wiper_l / wiper_r, materiales glass_front / glass_side / dash_screen / stereo_screen / mirror_center|left|right,
capó 'paint_hood' con shape key damage_front, materiales emit_* (emisivos).
Mejora de realismo: barridos con filetes (tablero, puertas, techo, volante, dedos), texturas PBR procedurales con
mapa de normales (cuero granulado, alcántara, fibra de carbono, aluminio cepillado, perforado) y UV por proyección cúbica.
"""
import numpy as np

SGN = lambda v: (v > 0) - (v < 0)
def ss(a, b, x):
    t = min(1.0, max(0.0, (x - a) / (b - a))); return t * t * (3 - 2 * t)

# ------------------------------------------------------------------------------------------------ texturas (numpy)
IMG = {}
def _save(name, arr, srgb):
    h, w = arr.shape[:2]
    if arr.shape[2] == 3: arr = np.dstack([arr, np.ones((h, w), np.float32)])
    img = bpy.data.images.new(name, w, h, alpha=False)
    img.pixels = np.clip(arr, 0, 1).astype(np.float32).ravel().tolist()
    img.filepath_raw = f'/tmp/cp_{name}.png'; img.file_format = 'PNG'
    img.colorspace_settings.name = 'sRGB' if srgb else 'Non-Color'
    img.save(); img.pack(); IMG[name] = img

def _normal(h, s):
    gx = (np.roll(h, -1, 1) - np.roll(h, 1, 1)) * s; gy = (np.roll(h, -1, 0) - np.roll(h, 1, 0)) * s
    n = np.dstack([-gx, -gy, np.ones_like(h)]); n /= np.linalg.norm(n, axis=2, keepdims=True)
    return (n * 0.5 + 0.5).astype(np.float32)

def _voronoi(N, G, seed):
    rng = np.random.default_rng(seed); pts = rng.random((G, G, 2))
    ys, xs = np.mgrid[0:N, 0:N]; px = (xs + 0.5) / N * G; py = (ys + 0.5) / N * G
    cx = np.floor(px).astype(int); cy = np.floor(py).astype(int); d = []
    for oy in (-1, 0, 1):
        for ox in (-1, 0, 1):
            gx = cx + ox; gy = cy + oy
            d.append(np.hypot(px - (pts[gy % G, gx % G, 0] + gx), py - (pts[gy % G, gx % G, 1] + gy)))
    d = np.sort(np.stack(d), axis=0); return d[0], d[1]

def _blur(a, k=1):
    for _ in range(k): a = (a + np.roll(a, 1, 0) + np.roll(a, -1, 0) + np.roll(a, 1, 1) + np.roll(a, -1, 1)) / 5
    return a

def _lowfreq(N, G, seed):
    rng = np.random.default_rng(seed); g = rng.random((G, G)).astype(np.float32)
    up = np.kron(g, np.ones((N // G, N // G), np.float32)); return _blur(up, 6)

def make_textures():
    N = 256; rng = np.random.default_rng(5)
    f1, f2 = _voronoi(N, 26, 1)
    hl = np.clip((f2 - f1) * 2.8, 0, 1) ** 0.65 + 0.10 * _blur(rng.random((N, N)), 1)
    _save('leather_n', _normal(hl, 5.5), False)
    mott = _lowfreq(N, 8, 2)
    base = np.array([0.105, 0.108, 0.125]); crease = (1 - np.clip((f2 - f1) * 3.0, 0, 1))[..., None] * 0.35
    _save('leather_c', np.clip(base[None, None, :] * (0.88 + 0.28 * mott[..., None]) * (1 - crease), 0, 1), True)
    hn = _blur(rng.random((N, N)), 1); _save('alc_n', _normal(hn, 3.2), False)
    _save('alc_c', np.clip(np.array([0.060, 0.062, 0.070])[None, None, :] * (0.78 + 0.5 * hn[..., None]), 0, 1), True)
    _save('carpet_c', np.clip(np.array([0.050, 0.054, 0.060])[None, None, :] * (0.6 + 0.9 * rng.random((N, N, 1))), 0, 1), True)
    # perforado: agujeros en tresbolillo sobre cuero oscuro
    ys, xs = np.mgrid[0:N, 0:N]; c = 16; px = xs % c; py = ys % c; row = (ys // c) % 2
    dx = np.abs(((xs + row * c / 2) % c) - c / 2); dy = np.abs(py - c / 2)
    hole = np.clip(1 - np.hypot(dx, dy) / 3.3, 0, 1) ** 0.4
    _save('perf_c', np.clip(base[None, None, :] * 0.95 * (1 - 0.92 * hole[..., None]) * (0.9 + 0.2 * mott[..., None]), 0, 1), True)
    # fibra de carbono sarga 2x2
    c = 16; u = (xs // c); v = (ys // c); warp = ((u - v) % 4) < 2; fx = (xs % c) / c; fy = (ys % c) / c
    shade = np.where(warp, 0.55 + 0.45 * np.sin(np.pi * fx), 0.45 + 0.45 * np.sin(np.pi * fy))
    cb = 0.020 + 0.115 * shade * np.where(warp, 1.0, 0.82)
    _save('carbon_c', np.dstack([cb, cb, cb * 1.04]).astype(np.float32), True)
    # aluminio cepillado (vetas horizontales)
    streak = _blur(np.repeat(rng.random((N, 1)), N, 1) * 0.6 + rng.random((N, N)) * 0.4, 1)
    av = 0.60 + 0.20 * streak; _save('alu_c', np.dstack([av, av * 1.01, av * 1.04]).astype(np.float32), True)

TEXSPEC = {   # material -> (base, normal, fuerza normal, metros por tile, coat)
    'leather': ('leather_c', 'leather_n', 0.9, 0.16, 0.0), 'alcantara': ('alc_c', 'alc_n', 0.8, 0.12, 0.0),
    'leather_perf': ('perf_c', 'leather_n', 0.8, 0.10, 0.0), 'carbon_twill': ('carbon_c', None, 1.0, 0.05, 0.9),
    'aluminum': ('alu_c', None, 1.0, 0.25, 0.0), 'carpet': ('carpet_c', 'alc_n', 1.4, 0.18, 0.0),
}

def box_uv(me, scale):
    uv = me.uv_layers.new(name='UVMap'); me.update()
    for poly in me.polygons:
        n = poly.normal; ax = max(range(3), key=lambda i: abs(n[i]))
        for li in poly.loop_indices:
            p = me.vertices[me.loops[li].vertex_index].co
            u_, v_ = ((p.y, p.z), (p.x, p.z), (p.x, p.y))[ax]
            uv.data[li].uv = (u_ / scale, v_ / scale)

def apply_tex(mt, b, base, normal, nstr, coat):
    nt = mt.node_tree
    if base:
        t = nt.nodes.new('ShaderNodeTexImage'); t.image = IMG[base]; nt.links.new(t.outputs['Color'], b.inputs['Base Color'])
    if normal:
        t = nt.nodes.new('ShaderNodeTexImage'); t.image = IMG[normal]
        nm = nt.nodes.new('ShaderNodeNormalMap'); nm.inputs['Strength'].default_value = nstr
        nt.links.new(t.outputs['Color'], nm.inputs['Color']); nt.links.new(nm.outputs['Normal'], b.inputs['Normal'])
    if coat:
        for k, v in (('Coat Weight', coat), ('Coat Roughness', 0.06)):
            if k in b.inputs: b.inputs[k].default_value = v

# ------------------------------------------------------------------------------------------------ geometría
def sell(w, h, n=4.0, N=20):
    out = []
    for i in range(N):
        a = 2 * math.pi * i / N; c, s = math.cos(a), math.sin(a)
        out.append((w / 2 * SGN(c) * abs(c) ** (2 / n), h / 2 * SGN(s) * abs(s) ** (2 / n)))
    return out

def sweep(m, mat, rings, loop=False, cap=True):
    bm = m.bm(mat); vs = [[bm.verts.new(Vector(p)) for p in r] for r in rings]; n = len(vs[0]); faces = []
    pairs = list(zip(vs[:-1], vs[1:])) + ([(vs[-1], vs[0])] if loop else [])
    for a, b in pairs:
        for k in range(n):
            k2 = (k + 1) % n
            try: faces.append(bm.faces.new((a[k], a[k2], b[k2], b[k])))
            except ValueError: pass
    if cap and not loop:
        for r in (vs[0][::-1], vs[-1]):
            try: faces.append(bm.faces.new(r))
            except ValueError: pass
    bmesh.ops.recalc_face_normals(bm, faces=faces)

def fillet(poly, r, seg=4):
    n = len(poly); out = []
    for i in range(n):
        p0 = Vector(poly[i - 1]); p1 = Vector(poly[i]); p2 = Vector(poly[(i + 1) % n]); a = p0 - p1; b = p2 - p1
        rr = min(r, a.length * 0.45, b.length * 0.45); s = p1 + a.normalized() * rr; e = p1 + b.normalized() * rr
        for k in range(seg + 1):
            t = k / seg; out.append((1 - t) ** 2 * s + 2 * t * (1 - t) * p1 + t * t * e)
    return out

def beam(m, mat, p0, p1, w, h, n=4.5, N=16):
    a, b = Vector(p0), Vector(p1); d = (b - a).normalized(); up = Vector((0, 0, 1)) if abs(d.z) < 0.95 else Vector((0, 1, 0))
    u = d.cross(up).normalized(); v = u.cross(d).normalized(); sh = sell(w, h, n, N)
    sweep(m, mat, [[c + u * x + v * y for x, y in sh] for c in (a, b)])

def rbox(m, mat, c, s, r=0.01, rot=None, seg=2):
    bm = m.bm(mat); before = set(bm.verts); v = bmesh.ops.create_cube(bm, size=1.0)['verts']
    _xf(bm, v, Matrix.Diagonal(Vector((s[0], s[1], s[2], 1))))
    edges = list({e for vv in v for e in vv.link_edges}); r = min(r, min(s) * 0.45)
    bmesh.ops.bevel(bm, geom=edges, offset=r, segments=seg, affect='EDGES', clamp_overlap=True)
    new = [vv for vv in bm.verts if vv not in before]
    _xf(bm, new, Matrix.Translation(Vector(c)) @ (rot if rot else Matrix.Identity(4)))

def tube(m, mat, pts, radii, N=10, round_end=True):
    pts = [Vector(p) for p in pts]; radii = list(radii)
    if round_end:
        d = (pts[-1] - pts[-2]).normalized(); pts.append(pts[-1] + d * radii[-1] * 0.55); radii.append(radii[-1] * 0.35)
    n = len(pts); T = [(pts[min(i + 1, n - 1)] - pts[max(i - 1, 0)]).normalized() for i in range(n)]
    ref = Vector((0, 0, 1)) if abs(T[0].z) < 0.9 else Vector((1, 0, 0)); u = (ref - T[0] * ref.dot(T[0])).normalized(); rings = []
    for i in range(n):
        if i: u = (u - T[i] * u.dot(T[i])).normalized()
        v = T[i].cross(u)
        rings.append([pts[i] + (u * math.cos(2 * math.pi * k / N) + v * math.sin(2 * math.pi * k / N)) * radii[i] for k in range(N)])
    sweep(m, mat, rings)

def lathe(m, mat, c, prof, N=28):
    c = Vector(c); rings = [[c + Vector((max(r, 0.0006) * math.cos(2 * math.pi * k / N), max(r, 0.0006) * math.sin(2 * math.pi * k / N), z)) for k in range(N)] for r, z in prof]
    sweep(m, mat, rings)

def bez(p0, p1, p2, t):
    p0, p1, p2 = Vector(p0), Vector(p1), Vector(p2); return (1 - t) ** 2 * p0 + 2 * t * (1 - t) * p1 + t * t * p2

def interior_previews():
    sc = bpy.context.scene; sc.render.engine = 'CYCLES'; sc.cycles.samples = 48; sc.cycles.device = 'CPU'; sc.cycles.use_denoising = False
    sc.render.resolution_x, sc.render.resolution_y = 1280, 720
    w = bpy.data.worlds.new('w'); w.use_nodes = True; bg = w.node_tree.nodes['Background']; bg.inputs[0].default_value = (0.6, 0.62, 0.7, 1); bg.inputs[1].default_value = 1.4; sc.world = w
    for o in bpy.data.objects:
        if o.type == 'MESH' and any(s.material and s.material.name in ('glass_front', 'glass_side') for s in o.material_slots): o.hide_render = True
    L = bpy.data.objects.new('L', bpy.data.lights.new('L', 'POINT')); L.data.energy = 25; L.location = (0.0, 0.1, 1.3); bpy.context.collection.objects.link(L)
    L2 = bpy.data.objects.new('L2', bpy.data.lights.new('L2', 'POINT')); L2.data.energy = 12; L2.location = (-0.36, -0.1, 1.38); bpy.context.collection.objects.link(L2)
    cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam')); bpy.context.collection.objects.link(cam); sc.camera = cam
    for nm, loc, tgt, lens in (('eye', (-0.36, -0.2, 1.24), (-0.36, 2.0, 1.12), 22), ('rear', (0.15, -1.0, 1.2), (-0.1, 0.7, 0.95), 24),
                               ('door', (0.45, 0.0, 1.25), (-0.9, -0.1, 0.8), 26), ('pass', (-0.55, -0.3, 1.2), (0.7, 0.4, 0.8), 26), ('wheel', (-0.36, -0.30, 1.22), (-0.36, 0.25, 0.98), 32), ('dash', (0.2, -0.5, 1.2), (-0.4, 0.5, 0.85), 30)):
        if os.environ.get('VIEWS') and nm not in os.environ['VIEWS'].split(','): continue
        cam.data.lens = lens; cam.location = loc; cam.rotation_euler = (Vector(tgt) - Vector(loc)).to_track_quat('-Z', 'Y').to_euler()
        sc.render.filepath = os.path.join(PREV, f'cockpit_{nm}.png'); bpy.ops.render.render(write_still=True)

# ------------------------------------------------------------------------------------------------ cockpit
def cockpit():
    m = Model('cockpit'); make_textures(); mats_common(m); W = lambda b, g: wkey(m, b, g)
    nb = dict(bevel=False)
    m.mat('black_matte', 0x0d0e10, 0.1, 0.55, **nb)
    m.mat('leather', 0x17181c, 0.0, 0.5, **nb); m.mat('alcantara', 0x0d0e10, 0.0, 0.93, **nb); m.mat('leather_perf', 0x17181c, 0.0, 0.5, **nb)
    m.mat('carbon_twill', 0x0b0b0d, 0.5, 0.3, **nb); m.mat('aluminum', 0xa4a8af, 1.0, 0.3, **nb); m.mat('carpet', 0x0c0d0f, 0.0, 0.95, **nb)
    m.mat('plastic', 0x1c1d21, 0.0, 0.62, **nb); m.mat('stitch', 0x9a1e22, 0.0, 0.7, **nb)
    m.mat('paint_hood', 0x8e1b1b, 0.2, 0.35, **nb); m.mat('mirror_housing', 0x1d2026, 0.3, 0.4, **nb)
    m.mat('emit_btn', 0xff9a3c, 0, 0.5, 0xff8a2a, 0.8, False); m.mat('emit_btn_w', 0xcfe4ff, 0, 0.5, 0xbcd8ff, 0.6, False); m.mat('emit_red', 0xff3030, 0, 0.5, 0xff2020, 0.8, False)
    m.mat('glass_front', 0x0a1218, 0.0, 0.05, bevel=False); m.mat('glass_side', 0x0a1218, 0.0, 0.05, bevel=False)
    for k in ('dash_screen', 'mirror_center', 'mirror_left', 'mirror_right'): m.mat(k, 0x101418, 0.0, 0.2, bevel=False)
    m.mat('skin', 0xb48463, 0.0, 0.55, **nb); m.mat('sleeve', 0x14161a, 0.0, 0.88, **nb)
    m.mat('pend_blue', 0x6fa3d6, 0.0, 0.55, **nb); m.mat('pend_white', 0xe9e6dc, 0.0, 0.6, **nb); m.mat('cord', 0x15161a, 0.0, 0.8, **nb)
    m.mat('mate_wood', 0x4b2f1b, 0.0, 0.6, **nb); m.mat('mate_rim', 0x9a9ea6, 1.0, 0.3, **nb); m.mat('yerba', 0x4f6b2a, 0.0, 0.95, **nb)
    m.mat('stereo_screen', 0x101418, 0.0, 0.2, bevel=False); m.mat('emit_amb', 0xff8a2a, 0, 0.5, 0xff7a1a, 0.5, False)
    m.tex = {k: dict(base=v[0], normal=v[1], nstr=v[2], scale=v[3], coat=v[4]) for k, v in TEXSPEC.items()}
    m.texfn = (box_uv, apply_tex)

    # ===== tablero: barrido a lo ancho con filetes; "joroba" del cuadro sobre el conductor =====
    def dash_poly(x):
        hb = ss(-0.74, -0.66, x) * (1 - ss(-0.06, 0.02, x)); cam = 0.03 * (1 - (x / 0.95) ** 2)
        L = lambda a, b: (a[0] + (b[0] - a[0]) * hb, a[1] + (b[1] - a[1]) * hb)
        return [(0.99, 0.925 + cam * 0.3), L((0.62, 0.968 + cam), (0.72, 1.03)), L((0.42, 0.992 + cam), (0.405, 1.12)), L((0.345, 0.955 + cam * 0.5), (0.385, 1.09)),
                (0.335, 0.70), (0.45, 0.60), (0.99, 0.60)]
    xs = np.concatenate([np.linspace(-0.93, -0.80, 6), np.linspace(-0.78, 0.04, 44), np.linspace(0.08, 0.93, 28)])
    sweep(m, 'leather', [[(x, y, z) for (y, z) in fillet(dash_poly(x), 0.024, 4)] for x in xs])
    rbox(m, 'alcantara', (0, 0.331, 0.655), (1.74, 0.012, 0.15), 0.004)                                   # inserto bajo el tablero
    for z_ in (0.727, 0.583): rbox(m, 'stitch', (0, 0.3245, z_), (1.72, 0.004, 0.004), 0.0015, seg=1)
    rbox(m, 'emit_amb', (0, 0.3305, 0.74), (1.70, 0.004, 0.006), 0.0015, seg=1)                          # tira ámbar tenue
    # cuadro de instrumentos: pantalla viva + marco de aluminio
    sc = Vector((-0.36, 0.367, 0.995)); TILT = -0.12
    mirror_quad(m, 'dash_screen', sc, 0.56, 0.19, 0.0, TILT)
    Rm = Matrix.Rotation(TILT, 3, 'X')
    for dx, dz, w_, h_ in ((0, 0.0985, 0.58, 0.008), (0, -0.0985, 0.58, 0.008), (-0.289, 0, 0.008, 0.205), (0.289, 0, 0.008, 0.205)):
        rbox(m, 'aluminum', sc + Rm @ Vector((dx, 0.004, dz)), (w_, 0.007, h_), 0.002, Rm.to_4x4(), 1)
    # visera del cuadro
    rbox(m, 'leather', (-0.36, 0.43, 1.125), (0.66, 0.10, 0.03), 0.012, Matrix.Rotation(-0.30, 4, 'X'))
    # salidas de aire con persiana
    def vent(x, z, w=0.20, h=0.055):
        y0 = 0.336
        rbox(m, 'black_matte', (x, y0, z), (w + 0.02, 0.04, h + 0.02), 0.008)
        for dx, dz, ww, hh in ((0, h / 2 + 0.004, w + 0.016, 0.006), (0, -h / 2 - 0.004, w + 0.016, 0.006), (-w / 2 - 0.004, 0, 0.006, h + 0.014), (w / 2 + 0.004, 0, 0.006, h + 0.014)):
            rbox(m, 'aluminum', (x + dx, y0 - 0.020, z + dz), (ww, 0.004, hh), 0.0015, seg=1)
        for k in range(9): rbox(m, 'plastic', (x - w / 2 + (k + 0.5) * w / 9, y0 - 0.012, z), (0.004, 0.012, h - 0.004), 0.0012, Matrix.Rotation((k - 4) * 0.05, 4, 'Z'), 1)
        rbox(m, 'plastic', (x, y0 - 0.016, z), (w - 0.01, 0.004, 0.008), 0.002, seg=1)
    for vx in (-0.82, 0.12, 0.62): vent(vx, 0.885)
    # fascia central: panel de carbono, estéreo, comandos de clima
    rbox(m, 'carbon_twill', (0, 0.337, 0.765), (0.36, 0.020, 0.27), 0.010)
    rbox(m, 'black_matte', (0, 0.326, 0.835), (0.27, 0.008, 0.075), 0.004)
    mirror_quad(m, 'stereo_screen', (0, 0.3205, 0.835), 0.23, 0.055, 0.0, 0.0)
    for kx in (-0.10, 0.10):
        cyl(m, 'aluminum', (kx, 0.325, 0.755), 0.021, 0.019, 0.016, 'Y', 40); cyl(m, 'black_matte', (kx, 0.3168, 0.755), 0.015, 0.015, 0.003, 'Y', 32)
        rbox(m, 'emit_btn', (kx, 0.3155, 0.763), (0.003, 0.002, 0.010), 0.001, seg=1)
    for i in range(5): rbox(m, 'black_matte', (-0.08 + i * 0.04, 0.3265, 0.700), (0.03, 0.008, 0.02), 0.004); rbox(m, 'emit_btn_w' if i % 2 else 'emit_btn', (-0.08 + i * 0.04, 0.3215, 0.708), (0.014, 0.002, 0.003), 0.001, seg=1)
    rbox(m, 'emit_red', (0, 0.3255, 0.905), (0.034, 0.004, 0.026), 0.003, seg=1)
    add_text(m, 'emit_btn_w', 'SPORT', (0.36, 0.3225, 0.99), 0.03, RX90, 0.002)
    rbox(m, 'carbon_twill', (0.36, 0.337, 0.985), (0.38, 0.020, 0.12), 0.008)

    # ===== parabrisas: vidrio, goma, pilares A, techo =====
    BL, BR, TR, TL = (-0.86, 1.0, 0.93), (0.86, 1.0, 0.93), (0.68, 0.34, 1.42), (-0.68, 0.34, 1.42)
    grid_quad(m, 'glass_front', (BL, BR, TR, TL), 8, 6)
    for a, b in ((BL, BR), (BR, TR), (TR, TL), (TL, BL)): beam(m, 'black_matte', a, b, 0.016, 0.018, 3)
    for s_ in (-1, 1):
        beam(m, 'plastic', (s_ * 0.90, 1.02, 0.91), (s_ * 0.71, 0.33, 1.43), 0.075, 0.07, 3.5)
        beam(m, 'alcantara', (s_ * 0.885, 1.0, 0.95), (s_ * 0.695, 0.34, 1.41), 0.05, 0.085, 3.5)
    beam(m, 'plastic', (-0.72, 0.31, 1.44), (0.72, 0.31, 1.44), 0.07, 0.06, 3.5)
    beam(m, 'plastic', (-0.86, 1.0, 0.925), (0.86, 1.0, 0.925), 0.05, 0.04, 3)
    # techo: cielorraso abovedado de alcántara (barrido en Y con ojival suave)
    def roofring(y):
        xs_ = np.linspace(-0.90, 0.90, 17); lo = [(x, 1.40 + 0.05 * (1 - (x / 0.9) ** 2) + (0.02 * (y - 0.34) if y > 0.2 else 0)) for x in xs_]
        return [(x, y, z) for x, z in lo] + [(x, y, z + 0.04) for x, z in lo[::-1]]
    sweep(m, 'alcantara', [roofring(y) for y in np.linspace(-1.15, 0.30, 8)])
    rbox(m, 'carbon_twill', (0, 0.06, 1.425), (0.52, 0.20, 0.022), 0.008)
    for sx in (-0.17, 0.17): rbox(m, 'emit_btn_w', (sx, 0.06, 1.412), (0.045, 0.06, 0.004), 0.002, seg=1)
    for sx in (-0.45, 0.45): rbox(m, 'alcantara', (sx, 0.21, 1.398), (0.34, 0.21, 0.018), 0.008, Matrix.Rotation(sx * 0.0, 4, 'Y'))
    # ===== espejo interior =====
    rbox(m, 'black_matte', (-0.04, 0.66, 1.31), (0.30, 0.045, 0.095), 0.022, seg=3); rbox(m, 'black_matte', (-0.04, 0.60, 1.31), (0.285, 0.015, 0.082), 0.012)
    beam(m, 'black_matte', (-0.04, 0.64, 1.36), (-0.04, 0.47, 1.405), 0.022, 0.022, 2.5)
    mirror_quad(m, 'mirror_center', (-0.04, 0.5915, 1.31), 0.268, 0.07, 0.12, 0.0)

    # ===== puertas: barrido en Y con filete, apoyabrazos, inserto, parlante, comandos =====
    DP = [(0.0, 0.25), (0.08, 0.27), (0.085, 0.58), (0.085, 0.66), (0.085, 0.73), (0.07, 0.80), (0.05, 0.93), (0.035, 0.975), (0.0, 0.975)]
    for s_, nm in ((-1, 'left'), (1, 'right')):
        rings = []
        for y in np.linspace(-0.72, 0.95, 40):
            g = ss(-0.35, -0.10, y) * (1 - ss(0.55, 0.75, y)); poly = [(i_ + (0.075 * g if k in (3, 4) else 0), z_) for k, (i_, z_) in enumerate(DP)]
            poly[3] = (0.085 + 0.06 * g, 0.66); poly[4] = (0.085 + 0.075 * g, 0.735)
            rings.append([(s_ * (0.93 - i_), y, z_) for (i_, z_) in fillet(poly, 0.016, 3)])
        sweep(m, 'leather', rings)
        xf = s_ * 0.845
        rbox(m, 'alcantara', (xf - s_ * 0.001, 0.12, 0.45), (0.010, 1.1, 0.20), 0.004)
        for z_ in (0.552, 0.348): rbox(m, 'stitch', (xf - s_ * 0.004, 0.12, z_), (0.003, 1.1, 0.003), 0.001, seg=1)
        rbox(m, 'carbon_twill', (xf - s_ * 0.085, 0.42, 0.745), (0.085, 0.19, 0.010), 0.004)
        for k in range(4): rbox(m, 'emit_btn', (xf - s_ * 0.085, 0.36 + k * 0.034, 0.7525), (0.018, 0.020, 0.003), 0.001, seg=1)
        beam(m, 'aluminum', (xf - s_ * 0.045, 0.14, 0.835), (xf - s_ * 0.045, 0.45, 0.835), 0.016, 0.014, 3)
        cyl(m, 'black_matte', (xf - s_ * 0.003, 0.62, 0.40), 0.085, 0.085, 0.008, 'X', 36); torus(m, 'aluminum', (xf - s_ * 0.004, 0.62, 0.40), 0.088, 0.005, 'X', 36, 6)
        rbox(m, 'emit_amb', (xf - s_ * 0.001, 0.1, 0.665), (0.004, 1.2, 0.006), 0.0015, seg=1)
        # marco de ventanilla, pilar B, vidrio lateral
        x = s_ * 0.915
        beam(m, 'plastic', (x, 0.92, 0.97), (x - s_ * 0.02, 0.34, 1.42), 0.075, 0.07, 3.5)
        beam(m, 'plastic', (x - s_ * 0.02, 0.34, 1.425), (x - s_ * 0.045, -0.52, 1.43), 0.07, 0.065, 3.5)
        beam(m, 'plastic', (x - s_ * 0.045, -0.52, 1.43), (x - s_ * 0.01, -0.52, 0.97), 0.08, 0.1, 3.5)
        quad(m, 'glass_side', [(x, -0.5, 0.97), (x, 0.9, 0.97), (x, 0.36, 1.41), (x, -0.5, 1.41)] if s_ < 0 else [(x, 0.9, 0.97), (x, -0.5, 0.97), (x, -0.5, 1.41), (x, 0.36, 1.41)])
        # espejo exterior
        mx, my, mz = s_ * 1.075, (0.78 if s_ < 0 else 0.92), 1.02
        rbox(m, 'mirror_housing', (mx, my, mz), (0.10, 0.17, 0.115), 0.04, Matrix.Rotation(-s_ * 0.2, 4, 'Z'), 3); beam(m, 'black_matte', (s_ * 0.93, my + 0.07, 0.97), (mx - s_ * 0.03, my + 0.02, mz - 0.03), 0.03, 0.025, 2.5)
        tgt = Vector((-0.36, 0.05, 1.15)) - Vector((mx, my, mz)); phi = math.atan2(tgt.x, -tgt.y) + (-s_) * 0.08
        mirror_quad(m, 'mirror_' + nm, (mx + math.sin(phi) * 0.052, my - math.cos(phi) * 0.052, mz), 0.15, 0.1, phi, 0.0)
    # ===== cuartos traseros, luneta y cierre =====
    for s_ in (-1, 1):
        rbox(m, 'alcantara', (s_ * 0.905, -0.9, 0.95), (0.12, 0.8, 0.9), 0.03); rbox(m, 'plastic', (s_ * 0.88, -0.9, 1.43), (0.1, 0.8, 0.05), 0.015)
    rbox(m, 'alcantara', (0, -1.2, 0.9), (1.9, 0.12, 1.1), 0.03); quad(m, 'glass_side', [(0.6, -1.13, 1.0), (-0.6, -1.13, 1.0), (-0.6, -1.13, 1.38), (0.6, -1.13, 1.38)])
    rbox(m, 'carpet', (0, -0.3, 0.2), (1.8, 1.8, 0.04), 0.01)
    for sx in (-0.36, 0.36): rbox(m, 'carpet', (sx, 0.12, 0.226), (0.46, 0.5, 0.012), 0.004); rbox(m, 'stitch', (sx, 0.12, 0.2335), (0.44, 0.48, 0.001), 0.0005, seg=1)
    # ===== asientos deportivos: base, laterales, respaldo con insertos perforados y costuras =====
    for sx in (-0.36, 0.36):
        rbox(m, 'leather', (sx, -0.42, 0.42), (0.56, 0.52, 0.17), 0.06, seg=3); rbox(m, 'leather_perf', (sx, -0.40, 0.5055), (0.30, 0.38, 0.012), 0.005)
        for s_ in (-1, 1): rbox(m, 'leather', (sx + s_ * 0.29, -0.46, 0.50), (0.10, 0.50, 0.15), 0.045, Matrix.Rotation(s_ * 0.22, 4, 'Y'), 3)
        rbox(m, 'leather', (sx, -0.74, 0.88), (0.54, 0.16, 0.64), 0.07, Matrix.Rotation(-0.12, 4, 'X'), 3)
        for s_ in (-1, 1): rbox(m, 'leather', (sx + s_ * 0.255, -0.705, 0.88), (0.09, 0.19, 0.60), 0.04, Matrix.Rotation(-0.12, 4, 'X'), 3)
        rbox(m, 'leather_perf', (sx, -0.6595, 0.885), (0.31, 0.012, 0.50), 0.005, Matrix.Rotation(-0.12, 4, 'X'))
        for k in range(-3, 4): rbox(m, 'stitch', (sx, -0.659 - 0.0, 0.885 + k * 0.07), (0.31, 0.003, 0.003), 0.001, Matrix.Rotation(-0.12, 4, 'X'), 1)
        rbox(m, 'leather', (sx, -0.805, 1.285), (0.30, 0.12, 0.22), 0.06, Matrix.Rotation(-0.08, 4, 'X'), 3); rbox(m, 'leather_perf', (sx, -0.742, 1.285), (0.17, 0.012, 0.13), 0.005, Matrix.Rotation(-0.08, 4, 'X'))
        for s_ in (-0.07, 0.07): cyl(m, 'aluminum', (sx + s_, -0.79, 1.17), 0.007, 0.007, 0.08, 'Z', 12)
    # ===== consola central: túnel, palanca, portavasos, apoyabrazos =====
    for k in range(1):
        rings = []
        for y in np.linspace(-0.72, 0.36, 10):
            top = 0.775 + 0.03 * ss(-0.1, 0.3, y) - 0.04 * ss(-0.45, -0.72, -y) * 0 ; cz = (top + 0.30) / 2
            rings.append([(x_, y, z_ + cz) for x_, z_ in sell(0.25 - 0.03 * ss(0.2, 0.36, y), top - 0.30, 5.0, 24)])
        sweep(m, 'leather', rings)
    rbox(m, 'carbon_twill', (0, 0.12, 0.808), (0.20, 0.52, 0.012), 0.005)
    rbox(m, 'black_matte', (0, -0.18, 0.806), (0.17, 0.46, 0.010), 0.004)
    lathe(m, 'leather', (0, 0.26, 0.813), [(0.034, 0.0), (0.036, 0.008), (0.03, 0.02), (0.014, 0.03), (0.011, 0.06)], 24)
    cyl(m, 'aluminum', (0, 0.26, 0.835), 0.008, 0.008, 0.10, 'Z', 12); lathe(m, 'leather', (0, 0.26, 0.885), [(0.012, 0.0), (0.021, 0.02), (0.023, 0.045), (0.012, 0.07), (0.003, 0.078)], 24)
    for sx in (-0.07, 0.07): rbox(m, 'emit_btn_w' if sx < 0 else 'emit_btn', (sx, 0.40 - 0.07, 0.816), (0.02, 0.016, 0.003), 0.001, seg=1)
    # ===== columna de dirección, carcasa y palancas =====
    C = Vector((-0.36, 0.25, 1.0)); axis = Vector((0, -math.cos(math.radians(25)), math.sin(math.radians(25))))
    beam(m, 'black_matte', C - axis * 0.03, C - axis * 0.24, 0.115, 0.095, 3.2)
    for s_ in (-1, 1):
        beam(m, 'black_matte', C - axis * 0.075 + Vector((s_ * 0.05, 0, 0)), C - axis * 0.065 + Vector((s_ * 0.155, -0.02, 0.005)), 0.016, 0.014, 2.5)
        rbox(m, 'aluminum', C - axis * 0.065 + Vector((s_ * 0.158, -0.022, 0.005)), (0.012, 0.02, 0.016), 0.004, seg=1)
    # ===== limpiaparabrisas (geometría idéntica a la anterior: el juego fija el pivote por posición) =====
    for nm, bx in (('wiper_l', -0.62), ('wiper_r', 0.0)):
        L = 0.6 if nm == 'wiper_l' else 0.5
        nrm = Vector((0, 0.58, 0.81)); base = Vector((bx, 0.985, 0.935)) + nrm * 0.012
        box(m, W('black_matte', nm), base + Vector((L / 2, 0, 0)), (L, 0.014, 0.014)); box(m, W('black_matte', nm), base + Vector((L / 2 + 0.02, 0.01, 0.006)), (L - 0.04, 0.008, 0.02))
    # ===== capó visible (hood_view) =====
    bm = m.bm('paint_hood'); hv = []
    for j in range(HOOD_NY + 1):
        y = 0.98 + 1.17 * j / HOOD_NY; hw = hood_hw(y); row = []
        for i in range(HOOD_NX + 1):
            x = -hw + 2 * hw * i / HOOD_NX; row.append(bm.verts.new((x, y, hood_z(x, y))))
        hv.append(row)
    for j in range(HOOD_NY):
        for i in range(HOOD_NX): bm.faces.new((hv[j][i], hv[j][i + 1], hv[j + 1][i + 1], hv[j + 1][i]))
    for sx in (-0.13, 0.13):
        for j in range(8): y0 = 1.2 + j * 0.085; rbox(m, 'carbon_twill', (sx, y0, hood_z(sx, y0) + 0.004), (0.07, 0.05, 0.008), 0.003, seg=1)

    # ===== volante deportivo (grupo steering_wheel, coordenadas locales: Z = columna, +Z hacia el conductor) =====
    RC = 0.165
    def rim_pt(t): return Vector((RC * math.cos(t), max(RC * math.sin(t), -0.92 * RC), 0.0))
    def rim_ring(t, grow=0.0):
        e = 1e-3; tg = (rim_pt(t + e) - rim_pt(t - e)).normalized(); nr = Vector((tg.y, -tg.x, 0)); c = rim_pt(t)
        w_ = 0.027 + 0.008 * math.cos(t) ** 2 + grow; h_ = 0.026 + 0.005 * math.cos(t) ** 2 + grow
        return [c + nr * a + Vector((0, 0, b)) for a, b in sell(w_, h_, 2.8, 20)]
    sweep(m, W('leather', 'steering_wheel'), [rim_ring(2 * math.pi * i / 96) for i in range(96)], loop=True)
    for a0, a1 in ((math.radians(150), math.radians(210)), (math.radians(-30), math.radians(30))):    # agarres perforados 9 y 3
        sweep(m, W('leather_perf', 'steering_wheel'), [rim_ring(a0 + (a1 - a0) * i / 16, 0.0009) for i in range(17)])
    rbox(m, W('stitch', 'steering_wheel'), (0, RC, 0), (0.012, 0.040, 0.0345), 0.003, seg=1)          # marca roja de las 12
    cyl(m, W('leather', 'steering_wheel'), (0, 0, 0.0145), 0.064, 0.059, 0.046, 'Z', 40); torus(m, W('aluminum', 'steering_wheel'), (0, 0, 0.0375), 0.043, 0.0025, 'Z', 40, 6)
    cyl(m, W('aluminum', 'steering_wheel'), (0, 0, 0.0385), 0.027, 0.027, 0.003, 'Z', 32); cyl(m, W('black_matte', 'steering_wheel'), (0, 0, -0.016), 0.052, 0.05, 0.034, 'Z', 28)
    for ang, ln in ((0, RC - 0.012), (180, RC - 0.012), (270, 0.14)):
        a = math.radians(ang); d = Vector((math.cos(a), math.sin(a), 0))
        beam(m, W('carbon_twill', 'steering_wheel'), d * 0.05 + Vector((0, 0, 0.002)), d * ln + Vector((0, 0, 0.0)), 0.036, 0.015, 3.2)
        beam(m, W('aluminum', 'steering_wheel'), d * 0.058 + Vector((0, 0, 0.0105)), d * (ln - 0.01) + Vector((0, 0, 0.0085)), 0.007, 0.003, 2)
        if ang in (0, 180):
            for k in range(2): rbox(m, W('emit_btn', 'steering_wheel'), d * (0.09 + k * 0.032) + Vector((0, 0, 0.0105)), (0.016, 0.016, 0.003), 0.0015, seg=1)
    for sx_ in (-1, 1):   # levas del cambio detrás del aro
        rbox(m, W('aluminum', 'steering_wheel'), (sx_ * 0.135, -0.075, -0.052), (0.022, 0.095, 0.006), 0.003, Matrix.Rotation(sx_ * 0.28, 4, 'Z'), 2)

    # ===== manos y antebrazos: dedos como tubos que rodean el aro, pulgar, dorso, manga con puño =====
    for sx in (-1, 1):
        xr = sx * RC
        sweep(m, W('skin', 'steering_wheel'), [[(xr + sx * (0.006 - 0.004 * abs(f)) + a_, f * 0.047, 0.054 + b_ - 0.006 * f * f) for a_, b_ in sell(0.058 * (1 - 0.18 * f * f), 0.024 * (1 - 0.25 * f * f), 3.0, 16)] for f in np.linspace(-1, 1, 9)])   # dorso de la mano
        for i, (yy, rad, ext) in enumerate(((-0.034, 0.0092, -95), (-0.0125, 0.0101, -112), (0.0095, 0.0100, -110), (0.031, 0.0088, -100))):
            pts = [(xr + sx * 0.000, yy, 0.040)]
            for k in range(8):
                ang = math.radians(78 + (ext - 78) * k / 7); pts.append((xr + sx * 0.0315 * math.cos(ang), yy, 0.0315 * math.sin(ang)))
            tube(m, W('skin', 'steering_wheel'), pts, [rad * (1.0 - 0.10 * k / 8) for k in range(len(pts))], 10)
            lathe(m, W('skin', 'steering_wheel'), (xr + sx * 0.018, yy, 0.052), [(0.0, -0.0085), (0.0075, -0.006), (0.0088, 0.0), (0.0075, 0.006), (0.0, 0.0085)], 10)   # nudillo
        tube(m, W('skin', 'steering_wheel'), [(xr - sx * 0.030, -0.034, 0.056), (xr - sx * 0.024, -0.010, 0.040), (xr - sx * 0.017, 0.020, 0.030), (xr - sx * 0.012, 0.046, 0.028)], [0.0125, 0.0112, 0.0098, 0.0088], 10)
        P = lambda t: bez((xr + sx * 0.02, -0.07, 0.062), (xr + sx * 0.05, -0.17, 0.22), (xr + sx * 0.14, -0.34, 0.50), t)
        tube(m, W('skin', 'steering_wheel'), [P(t) for t in np.linspace(0, 0.34, 6)], [0.0255 + 0.004 * t for t in np.linspace(0, 1, 6)], 12, False)
        tube(m, W('sleeve', 'steering_wheel'), [P(t) for t in np.linspace(0.24, 1.0, 10)], [0.039 + 0.014 * t for t in np.linspace(0, 1, 10)], 16, False)
        tube(m, W('sleeve', 'steering_wheel'), [P(0.22), P(0.265)], [0.0405, 0.0405], 16, False)
        if sx < 0:   # reloj en la muñeca izquierda
            c0 = P(0.15); t0 = (P(0.16) - P(0.14)).normalized(); up = Vector((0, 0, 1)); u_ = t0.cross(up).normalized(); v_ = u_.cross(t0).normalized()
            ring = [c0 + (u_ * math.cos(a) + v_ * math.sin(a)) * 0.0295 for a in np.linspace(0, 2 * math.pi, 22)]
            tube(m, W('black_matte', 'steering_wheel'), ring, [0.0036] * len(ring), 6, False)
            rbox(m, W('black_matte', 'steering_wheel'), c0 + v_ * 0.031, (0.036, 0.036, 0.009), 0.006, Matrix(((u_.x, t0.x, v_.x), (u_.y, t0.y, v_.y), (u_.z, t0.z, v_.z))).to_4x4(), 2)
            rbox(m, W('emit_btn_w', 'steering_wheel'), c0 + v_ * 0.0365, (0.019, 0.019, 0.0016), 0.0008, Matrix(((u_.x, t0.x, v_.x), (u_.y, t0.y, v_.y), (u_.z, t0.z, v_.z))).to_4x4(), 1)

    # ===== detalles lo-fi: colgante, mate con bombilla, luces ámbar =====
    PEND = Vector((-0.04, 0.50, 1.40))
    cyl(m, W('cord', 'pendant'), PEND + Vector((0, 0, -0.07)), 0.0022, 0.0022, 0.14, 'Z', 6)
    cyl(m, W('pend_blue', 'pendant'), PEND + Vector((0, 0, -0.178)), 0.036, 0.036, 0.008, 'Y', 32)
    cyl(m, W('pend_white', 'pendant'), PEND + Vector((0, -0.003, -0.178)), 0.019, 0.019, 0.01, 'Y', 28)
    cyl(m, W('cord', 'pendant'), PEND + Vector((0, 0, -0.232)), 0.004, 0.004, 0.05, 'Z', 6); lathe(m, W('pend_blue', 'pendant'), PEND + Vector((0, 0, -0.27)), [(0.0, 0.0), (0.008, 0.004), (0.006, 0.014), (0.0, 0.018)], 10)
    MT = Vector((0.0, -0.02, 0.813))
    lathe(m, 'black_matte', MT, [(0.056, 0.0), (0.056, 0.016), (0.05, 0.016)], 28)
    lathe(m, 'mate_wood', MT, [(0.034, 0.012), (0.044, 0.045), (0.047, 0.085), (0.043, 0.108), (0.04, 0.108), (0.04, 0.02)], 28)
    torus(m, 'mate_rim', MT + Vector((0, 0, 0.11)), 0.0435, 0.0035, 'Z', 28, 6); cyl(m, 'yerba', MT + Vector((0, 0, 0.1075)), 0.040, 0.040, 0.003, 'Z', 24)
    beam(m, 'mate_rim', MT + Vector((0.012, 0.0, 0.1)), MT + Vector((0.045, 0.035, 0.225)), 0.009, 0.009, 2); rbox(m, 'mate_rim', MT + Vector((0.047, 0.037, 0.23)), (0.016, 0.016, 0.012), 0.005, seg=2)

    def post(objs, wobjs):
        tilt = math.radians(65)
        for ob in wobjs:
            if ob.name == 'pendant':
                c = Vector(ob.location)
                for v in ob.data.vertices: v.co += c - PEND
                ob.location = PEND
            if ob.name == 'steering_wheel':
                c = Vector(ob.location)
                for v in ob.data.vertices: v.co += c
                ob.rotation_euler = (tilt, 0, 0); ob.location = C
        for ob in objs:
            if ob['key'] != 'paint_hood': continue
            ob.shape_key_add(name='Basis'); sk = ob.shape_key_add(name='damage_front'); sk.value = 0.0
            rnd = random.Random(7); ph = [rnd.uniform(0, 6.28) for _ in range(4)]
            for v, k in zip(ob.data.vertices, sk.data):
                x, y, z = v.co; d = max(0.0, min(1.0, (y - 1.05) / 1.0)); d = d * d * (3 - 2 * d)
                fold = math.sin(y * 21 + ph[0] + x * 4) * 0.045 + math.sin(y * 37 + ph[1]) * 0.012
                dent = math.exp(-((x - 0.1) ** 2 / 0.09 + (y - 1.85) ** 2 / 0.12))
                k.co = (x + 0.12 * d * math.sin(y * 9 + ph[2]) * x, y - 0.22 * d, z + d * (fold + 0.06 * math.sin(x * 13 + y * 5 + ph[3])) - 0.14 * dent * d - 0.05 * d * (1 - (abs(x) / 0.84) ** 2))
    finalize(m, ((-0.36, -1.2, 1.2), (-0.36, 1.5, 0.95)), ground=False, post=post, draco=True, morph=True)

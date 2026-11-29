"""
Starfall: Dominion - shared Blender kit for procedural ship and station models.

Everything is authored in GAME coordinates (three.js, as src/render/hulls.ts):
    +X = port side, +Y = up, +Z = bow (forward). Exhaust points to -Z.
At finalize() the meshes are rotated into Blender space (x, -z, y) so that the
glTF exporter (+Y up) hands three.js exactly the game coordinates back.

Geometry is accumulated per output object ("hull", "engine", "light", ...)
with one material slot list each, so a GLB holds only a handful of nodes.

Run from the asset scripts (hulls.py, hostiles.py, station.py); never on GPU.
"""
import bpy
import bmesh
import math
import os
import sys
import time
import ctypes
import random
import numpy as np
from mathutils import Matrix, Vector, Euler, Quaternion

ROOT = r"C:\Users\micha\starfall-dominion"
MODELS_DIR = os.path.join(ROOT, "public", "models")
MASTERS_DIR = os.path.join(os.path.expanduser("~"), "starfall-art", "masters", "ships")
LOG_PATH = os.path.join(os.path.dirname(os.path.abspath(__file__)), "_resource_log.txt")

GAME_TO_BLENDER = Matrix(((1, 0, 0, 0), (0, 0, -1, 0), (0, 1, 0, 0), (0, 0, 0, 1)))

# Load rules for this shared PC: Cycles on the CPU with this many threads, and no export or render
# starts while less than MIN_FREE_GB of RAM is free (the guard waits up to 5 minutes, then aborts).
THREADS = 6
MIN_FREE_GB = 6.0


def g2b(v):
    """Game coords -> Blender coords."""
    return Vector((v[0], -v[2], v[1]))


# --------------------------------------------------------------- resources

class _MEMSTAT(ctypes.Structure):
    _fields_ = [("dwLength", ctypes.c_ulong), ("dwMemoryLoad", ctypes.c_ulong),
                ("ullTotalPhys", ctypes.c_ulonglong), ("ullAvailPhys", ctypes.c_ulonglong),
                ("ullTotalPageFile", ctypes.c_ulonglong), ("ullAvailPageFile", ctypes.c_ulonglong),
                ("ullTotalVirtual", ctypes.c_ulonglong), ("ullAvailVirtual", ctypes.c_ulonglong),
                ("ullAvailExtendedVirtual", ctypes.c_ulonglong)]


def free_ram_gb():
    st = _MEMSTAT()
    st.dwLength = ctypes.sizeof(_MEMSTAT)
    ctypes.windll.kernel32.GlobalMemoryStatusEx(ctypes.byref(st))
    return st.ullAvailPhys / 1024 ** 3


def cpu_load(sample=0.5):
    FT = ctypes.c_ulonglong

    def times():
        i, k, u = FT(), FT(), FT()
        ctypes.windll.kernel32.GetSystemTimes(ctypes.byref(i), ctypes.byref(k), ctypes.byref(u))
        return i.value, k.value, u.value
    i0, k0, u0 = times()
    time.sleep(sample)
    i1, k1, u1 = times()
    tot = (k1 - k0) + (u1 - u0)
    return 100.0 * (1 - (i1 - i0) / tot) if tot else 0.0


def log(msg):
    line = time.strftime("%H:%M:%S ") + msg
    print(line, flush=True)
    with open(LOG_PATH, "a", encoding="utf-8") as f:
        f.write(line + "\n")


def guard(step):
    """Before a heavy step: need >= MIN_FREE_GB free RAM; wait up to 5 minutes, else abort."""
    t0 = time.time()
    while True:
        ram = free_ram_gb()
        cpu = cpu_load()
        log(f"guard[{step}] free_ram={ram:.1f}GB cpu={cpu:.0f}%")
        if ram >= MIN_FREE_GB:
            return
        if time.time() - t0 > 300:
            log(f"ABORT: free RAM stayed below {MIN_FREE_GB:g} GB for 5 minutes before {step}")
            sys.exit(3)
        time.sleep(20)


def args():
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    out = {"only": None, "render": "none", "out": None, "noexport": False, "samples": None, "res": None}
    i = 0
    while i < len(argv):
        a = argv[i]
        if a == "--only":
            out["only"] = argv[i + 1].split(","); i += 1
        elif a == "--render":
            out["render"] = argv[i + 1]; i += 1
        elif a == "--out":
            out["out"] = argv[i + 1]; i += 1
        elif a == "--samples":
            out["samples"] = int(argv[i + 1]); i += 1
        elif a == "--res":
            out["res"] = int(argv[i + 1]); i += 1
        elif a == "--noexport":
            out["noexport"] = True
        i += 1
    return out


def reset_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    for blk in (bpy.data.meshes, bpy.data.materials, bpy.data.images, bpy.data.objects):
        for x in list(blk):
            blk.remove(x)


# ---------------------------------------------------------------- textures

def _vnoise(size, cx, cy, rng):
    """Tileable smooth value noise, cx x cy cells over a size x size tile."""
    g = rng.random((cy, cx)).astype(np.float32)
    xs = np.arange(size, dtype=np.float32) * cx / size
    ys = np.arange(size, dtype=np.float32) * cy / size
    x0 = np.floor(xs).astype(int); fx = xs - x0; x1 = (x0 + 1) % cx
    y0 = np.floor(ys).astype(int); fy = ys - y0; y1 = (y0 + 1) % cy
    fx = fx * fx * (3 - 2 * fx); fy = fy * fy * (3 - 2 * fy)
    a = g[y0][:, x0]; b = g[y0][:, x1]; c = g[y1][:, x0]; d = g[y1][:, x1]
    fx = fx[None, :]; fy = fy[:, None]
    return (a * (1 - fx) + b * fx) * (1 - fy) + (c * (1 - fx) + d * fx) * fy


def fbm(size, cells, octaves, rng, aniso=1):
    out = np.zeros((size, size), np.float32)
    amp, tot = 1.0, 0.0
    for o in range(octaves):
        c = cells * 2 ** o
        out += amp * _vnoise(size, max(1, c // aniso), c, rng) if aniso > 1 else amp * _vnoise(size, c, c, rng)
        tot += amp
        amp *= 0.5
    return out / tot


def _blur(a, n=1):
    for _ in range(n):
        a = (a + np.roll(a, 1, 0) + np.roll(a, -1, 0) + np.roll(a, 1, 1) + np.roll(a, -1, 1)) / 5.0
    return a


class PanelLayout:
    """A tileable plate layout shared by every plated material of one asset."""

    def __init__(self, size=1024, seed=1, cell=None):
        self.size = size
        cell = cell or max(8, size // 40)
        rng = np.random.default_rng(seed)
        prng = random.Random(seed)
        G = size // cell
        rects = []

        def split(x0, y0, x1, y1, depth):
            w, h = x1 - x0, y1 - y0
            small = w <= 14 and h <= 10
            if (w < 4 and h < 4) or (small and prng.random() < 0.45) or depth > 9:
                rects.append((x0, y0, x1, y1)); return
            horiz = (h > w * 1.3) or (w <= h * 1.3 and prng.random() < 0.5)
            if horiz and h >= 4:
                c = prng.randint(y0 + 2, y1 - 2); split(x0, y0, x1, c, depth + 1); split(x0, c, x1, y1, depth + 1)
            elif w >= 4:
                c = prng.randint(x0 + 2, x1 - 2); split(x0, y0, c, y1, depth + 1); split(c, y0, x1, y1, depth + 1)
            else:
                rects.append((x0, y0, x1, y1))
        split(0, 0, G, G, 0)
        self.rects = [(a * cell, b * cell, c * cell, d * cell) for a, b, c, d in rects]
        n = len(self.rects)
        self.pid = np.zeros((size, size), np.int32)
        h = np.ones((size, size), np.float32)
        seam = np.zeros((size, size), np.float32)
        lift = rng.normal(0, 1, n)
        for i, (x0, y0, x1, y1) in enumerate(self.rects):
            self.pid[y0:y1, x0:x1] = i
            if prng.random() < 0.22:
                h[y0:y1, x0:x1] += 0.35 * (1 if lift[i] > 0 else -1)
        for (x0, y0, x1, y1) in self.rects:
            seam[y0:y0 + 2, x0:x1] = 1; seam[y0:y1, x0:x0 + 2] = 1
            # rivet rows on some panels
            if prng.random() < 0.3 and (x1 - x0) > 48:
                for x in range(x0 + 6, x1 - 4, 10):
                    seam[y0 + 5:y0 + 7, x:x + 2] = 0.6
        self.n = n
        self.seam = seam
        hh = h * (1 - seam * 1.0)
        self.height = _blur(hh, 2)
        self.ao = np.clip(0.86 + 0.14 * _blur(1 - seam, 4) ** 3, 0, 1)
        self.rng = rng

    def normal_pixels(self, strength=3.0):
        h = self.height
        dx = (np.roll(h, -1, 1) - np.roll(h, 1, 1)) * 0.5 * strength
        dy = (np.roll(h, -1, 0) - np.roll(h, 1, 0)) * 0.5 * strength
        n = np.stack([-dx, -dy, np.ones_like(h)], -1)
        n /= np.linalg.norm(n, axis=-1, keepdims=True)
        return n * 0.5 + 0.5

    def albedo(self, base, seed, variance=0.05, grime=0.3, patches=0.0, patch_cols=(), chips=0.0,
               chip_col=(0.18, 0.19, 0.2), streaks=0.3, seam_dark=0.68):
        """base: sRGB triple 0..1. Returns HxWx3 sRGB array."""
        size = self.size
        rng = np.random.default_rng(seed)
        prng = random.Random(seed)
        tints = 1 + rng.normal(0, 1, self.n).astype(np.float32) * variance
        col = np.ones((size, size, 3), np.float32) * np.array(base, np.float32)
        col *= tints[self.pid][..., None]
        if patches > 0 and patch_cols:
            pc = np.array([list(patch_cols[prng.randrange(len(patch_cols))]) for _ in range(self.n)], np.float32)
            mask = (rng.random(self.n) < patches)[self.pid]
            col = np.where(mask[..., None], pc[self.pid] * tints[self.pid][..., None], col)
        # low-frequency dirt and directional streaks
        dirt = fbm(size, 4, 5, rng)
        streak = fbm(size, 8, 3, rng, aniso=8)
        g = 1 - grime * np.clip(dirt * 1.4 - 0.35, 0, 1) - streaks * grime * np.clip(streak - 0.45, 0, 1) * 1.6
        col *= np.clip(g, 0.3, 1.05)[..., None]
        # fine speckle
        col *= (1 + (fbm(size, 64, 2, rng) - 0.5) * 0.06 * (0.5 + grime))[..., None]
        # chipped paint near seams
        if chips > 0:
            near = _blur(self.seam, 3)
            cn = fbm(size, 48, 3, rng)
            m = (cn + near * 0.9 * chips) > (1.15 - chips * 0.35)
            col = np.where(m[..., None], np.array(chip_col, np.float32) * (0.8 + 0.4 * cn[..., None]), col)
        col *= (1 - self.seam * (1 - seam_dark))[..., None]
        col *= self.ao[..., None]
        return np.clip(col, 0, 1)


def make_image(name, rgb, colorspace="sRGB"):
    h, w = rgb.shape[:2]
    img = bpy.data.images.new(name, w, h, alpha=False)
    img.colorspace_settings.name = colorspace
    rgba = np.ones((h, w, 4), np.float32)
    rgba[..., :3] = rgb
    img.pixels.foreach_set(rgba.ravel())
    img.pack()
    img.file_format = "JPEG"
    return img


def hazard_pixels(size=256, a=(0.85, 0.62, 0.2), b=(0.06, 0.06, 0.07), seed=3):
    rng = np.random.default_rng(seed)
    y, x = np.mgrid[0:size, 0:size]
    s = ((x + y) // (size // 4)) % 2
    col = np.where(s[..., None] == 0, np.array(a, np.float32), np.array(b, np.float32))
    wear = fbm(size, 8, 4, rng)
    col = col * (0.75 + 0.35 * wear[..., None])
    chips = fbm(size, 32, 2, rng) > 0.72
    col = np.where(chips[..., None], np.array((0.25, 0.25, 0.26), np.float32), col)
    return np.clip(col, 0, 1)


def window_pixels(size=256, seed=5, lit=(1.0, 0.86, 0.62), dark=(0.04, 0.045, 0.05), frac=0.7):
    rng = np.random.default_rng(seed)
    col = np.ones((size, size, 3), np.float32) * np.array(dark, np.float32)
    cw = size // 8
    ch = size // 4
    for j in range(4):
        for i in range(8):
            if rng.random() < frac:
                k = 0.6 + 0.4 * rng.random()
                tint = np.array(lit, np.float32) * k
                if rng.random() < 0.12:
                    tint = np.array((0.55, 0.85, 0.95), np.float32) * k
                col[j * ch + ch // 4: j * ch + ch - ch // 4, i * cw + cw // 6: i * cw + cw - cw // 6] = tint
    return col


# --------------------------------------------------------------- materials

def srgb(hexstr):
    hexstr = hexstr.lstrip("#")
    return tuple(int(hexstr[i:i + 2], 16) / 255.0 for i in (0, 2, 4))


def lin(c):
    return tuple(((x / 12.92) if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4) for x in c)


def make_mat(name, color=(0.8, 0.8, 0.8), metal=0.0, rough=0.5, image=None, normal=None, nstrength=1.0,
             emit=None, estrength=0.0, emit_image=False, coat=0.0, alpha=1.0, uv_scale=1.0):
    """color is sRGB 0..1."""
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    p = nt.nodes.get("Principled BSDF")
    p.inputs["Base Color"].default_value = (*lin(color), 1)
    p.inputs["Metallic"].default_value = metal
    p.inputs["Roughness"].default_value = rough
    if coat:
        p.inputs["Coat Weight"].default_value = coat
        p.inputs["Coat Roughness"].default_value = 0.08
    if image is not None:
        t = nt.nodes.new("ShaderNodeTexImage"); t.image = image; t.location = (-500, 200)
        nt.links.new(t.outputs["Color"], p.inputs["Base Color"])
        if emit_image:
            nt.links.new(t.outputs["Color"], p.inputs["Emission Color"])
    if normal is not None:
        t = nt.nodes.new("ShaderNodeTexImage"); t.image = normal; t.location = (-700, -200)
        nm = nt.nodes.new("ShaderNodeNormalMap"); nm.inputs["Strength"].default_value = nstrength
        nm.location = (-300, -200)
        nt.links.new(t.outputs["Color"], nm.inputs["Color"])
        nt.links.new(nm.outputs["Normal"], p.inputs["Normal"])
    if emit is not None:
        if not emit_image:
            p.inputs["Emission Color"].default_value = (*lin(emit), 1)
        p.inputs["Emission Strength"].default_value = estrength
    m["uv_scale"] = uv_scale
    m.use_backface_culling = emit is None or estrength < 3 or emit_image
    m.diffuse_color = (*lin(color), 1)
    return m


# ------------------------------------------------------------------ finishes

FINISH = {
    # grime, variance, patches, chips, coat
    "common":    dict(grime=0.5, variance=0.035, patches=0.07, chips=0.5, coat=0.0, streaks=0.6),
    "uncommon":  dict(grime=0.32, variance=0.03, patches=0.04, chips=0.3, coat=0.0, streaks=0.4),
    "rare":      dict(grime=0.18, variance=0.025, patches=0.02, chips=0.15, coat=0.0, streaks=0.3),
    "epic":      dict(grime=0.1, variance=0.03, patches=0.0, chips=0.06, coat=0.15, streaks=0.2),
    "legendary": dict(grime=0.02, variance=0.025, patches=0.0, chips=0.0, coat=0.35, streaks=0.0),
    # ultra: the coat used to be 0.8, which turned the dark red lacquer grey under a strong key light.
    # A lighter coat over a brighter, more saturated red keeps the hue readable at any size.
    "ultra":     dict(grime=0.03, variance=0.03, patches=0.0, chips=0.0, coat=0.3, streaks=0.0),
}

MANUFACTURER = {
    # accent plate colour, engine glow, trim
    "Hallow Yards": dict(accent="#55707c", engine="#cfeaff"),
    "Orisel Fabrication": dict(accent="#9c8250", engine="#ffe2b8"),
    "Ketch Drive Works": dict(accent="#4a5058", engine="#d8ecff"),
    "Syndic": dict(accent="#6b3a26", engine="#ff8a5a"),
}


class Look:
    """All materials for one asset."""

    def __init__(self, rarity="common", manufacturer="Hallow Yards", seed=1, density=2.5, tex=1024,
                 paint="#ece4d2", accent=None, metal="#4a525b", trim=None, hostile=False, mirror=False,
                 patch_cols=None, engine=None, light_kind=None):
        f = FINISH[rarity]
        man = MANUFACTURER[manufacturer]
        accent = accent or man["accent"]
        self.layout = PanelLayout(tex, seed)
        L = self.layout
        patch_cols = [srgb(c) for c in patch_cols] if patch_cols else             [srgb("#ddd5c1"), srgb("#cfc8b6"), srgb("#c4b796"), srgb("#e8e2d4")]
        chip = srgb("#3a3d40")
        if rarity == "ultra":
            # oxide-red lacquer: bright enough that diffuse red beats the specular wash
            paint, accent, metal = "#8e151c", "#5a0e14", "#332426"
        pa = L.albedo(srgb(paint), seed + 1, f["variance"], f["grime"], f["patches"], patch_cols, f["chips"],
                      chip, f["streaks"])
        small = tex // 2
        L2 = PanelLayout(small, seed + 7)
        ac = L2.albedo(srgb(accent), seed + 2, f["variance"] * 1.2, f["grime"] * 1.1, 0, (), f["chips"] * 0.8,
                       chip, f["streaks"])
        mt = L2.albedo(srgb(metal), seed + 3, 0.08, f["grime"] * 0.6 + 0.1, 0.05 if rarity == "common" else 0,
                       [srgb("#3c4248"), srgb("#262a2e")], f["chips"] * 0.6, srgb("#6a6e72"), 0.2, 0.6)
        nrm = make_image(f"nrm_{seed}", L.normal_pixels(3.0), "Non-Color")
        nrm2 = make_image(f"nrm2_{seed}", L2.normal_pixels(2.5), "Non-Color")
        d = density
        rough_paint = {"common": 0.62, "uncommon": 0.55, "rare": 0.5, "epic": 0.45, "legendary": 0.38,
                       "ultra": 0.4}[rarity]
        self.paint = make_mat("paint", srgb(paint), 0.08, rough_paint, make_image(f"paint_{seed}", pa), nrm, 0.6,
                              coat=f["coat"], uv_scale=d)
        self.accent = make_mat("accent", srgb(accent), 0.25, rough_paint, make_image(f"accent_{seed}", ac), nrm2,
                               0.6, coat=f["coat"], uv_scale=d * 2.0)
        self.metal = make_mat("metal", srgb(metal), 0.5, 0.5, make_image(f"metal_{seed}", mt), nrm2, 0.5,
                              uv_scale=d * 2.0)
        self.dark = make_mat("dark", srgb("#222a32"), 0.5, 0.5, uv_scale=d)
        if trim is None:
            trim = {"common": ("#9a7f4c", 0.55), "uncommon": ("#b08f55", 0.45), "rare": ("#c9a35c", 0.38),
                    "epic": ("#c9a35c", 0.3), "legendary": ("#e6bb5e", 0.18), "ultra": ("#d8322a", 0.28)}[rarity]
        if rarity == "ultra":
            # red trim glows faintly so it stays red in direct key light and in the game's unlit shadows
            self.trim = make_mat("trim", srgb(trim[0]), 1.0, trim[1], coat=f["coat"] * 0.5, emit=srgb("#ff2d1c"),
                                 estrength=1.6)
        else:
            self.trim = make_mat("trim", srgb(trim[0]), 1.0, trim[1], coat=f["coat"] * 0.5)
        self.hazard = make_mat("hazard", (0.8, 0.6, 0.2), 0.1, 0.6, make_image(f"hazard_{seed}", hazard_pixels()),
                               uv_scale=d * 6)
        win = make_image(f"window_{seed}", window_pixels(seed=seed))
        self.window = make_mat("window", (1, 1, 1), 0.0, 0.3, win, emit=(1, 1, 1), estrength=3.0, emit_image=True,
                               uv_scale=d * 8)
        self.glass = make_mat("glass", srgb("#1c2a33"), 0.7, 0.12)
        self.chrome = make_mat("chrome", srgb("#e6eaee"), 1.0, 0.12)
        self.rock = make_mat("rock", srgb("#3b3530"), 0.0, 0.85)
        self.ore = make_mat("ore", srgb("#4a3424"), 0.2, 0.6, emit=srgb("#ff9a4a"), estrength=1.2)
        eng = engine or man["engine"]
        self.engine = make_mat("engine_glow", (1, 1, 1), 0.0, 0.5, emit=srgb(eng), estrength=10.0)
        self.light_work = make_mat("light_work", srgb("#ecca86"), 0.0, 0.4, emit=srgb("#f0c070"), estrength=7.0)
        self.light_nav = make_mat("light_nav", srgb("#6fd6e6"), 0.0, 0.4, emit=srgb("#4fd0ea"), estrength=7.0)
        self.light_red = make_mat("light_red", srgb("#e3714e"), 0.0, 0.4, emit=srgb("#ff3a1a"), estrength=7.0)
        self.light_white = make_mat("light_white", (1, 1, 1), 0.0, 0.4, emit=(1, 1, 1), estrength=10.0)
        self.light_gold = make_mat("light_gold", srgb("#ecca86"), 0.0, 0.4, emit=srgb("#ffd890"), estrength=6.0)
        self.light_cyan_soft = make_mat("light_cyan", srgb("#6fd6e6"), 0.0, 0.4, emit=srgb("#6fd6e6"), estrength=5.0)
        # dim red trim strips / glow rings (ultra lacquer, Syndic hulls); a glow line, not a beacon
        self.light_red_soft = make_mat("light_red_soft", srgb("#8a1c16"), 0.0, 0.4, emit=srgb("#ff3a1a"), estrength=2.0)


# ---------------------------------------------------------------- geometry

class Part:
    def __init__(self, name, parent=None):
        self.name = name
        self.parent = parent
        self.verts = []
        self.faces = []
        self.fmat = []
        self.mats = []

    def mat_index(self, m):
        if m not in self.mats:
            self.mats.append(m)
        return self.mats.index(m)

    def add_bm(self, bm, mat, mirror=False):
        if getattr(mat, "use_backface_culling", False):
            try:
                bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
            except Exception:
                pass
        bm.verts.index_update()
        mi = self.mat_index(mat)
        for mir in ([False, True] if mirror else [False]):
            base = len(self.verts)
            for v in bm.verts:
                c = v.co
                self.verts.append((-c.x, c.y, c.z) if mir else (c.x, c.y, c.z))
            for f in bm.faces:
                idx = [base + v.index for v in f.verts]
                if mir:
                    idx.reverse()
                self.faces.append(idx)
                self.fmat.append(mi)
        bm.free()


def _mtx(pos=(0, 0, 0), rot=(0, 0, 0), scale=None):
    m = Matrix.Translation(Vector(pos)) @ Euler(rot, "XYZ").to_matrix().to_4x4()
    if scale is not None:
        m = m @ Matrix.Diagonal((*scale, 1))
    return m


def _bevel_all(bm, off, segs=1):
    if off <= 0:
        return
    bmesh.ops.bevel(bm, geom=list(bm.edges) + list(bm.verts), offset=off, segments=segs, affect="EDGES",
                    profile=0.5, clamp_overlap=True)


def _align(p0, p1):
    """Matrix placing local +Z along p0->p1, origin at p0."""
    p0 = Vector(p0); p1 = Vector(p1)
    d = p1 - p0
    q = d.normalized().to_track_quat("Z", "Y" if abs(d.normalized().y) < 0.95 else "X")
    return Matrix.Translation(p0) @ q.to_matrix().to_4x4(), d.length


class Kit:
    def __init__(self, look):
        self.L = look
        self.parts = {}
        self.plumes = []      # (pos, radius)
        self.empties = []     # (name, pos, props)
        self.scale = 1.0      # applied at finalize (author at 1 unit, export in world units)

    def part(self, name, parent=None):
        if name not in self.parts:
            self.parts[name] = Part(name, parent)
        return self.parts[name]

    # --- primitives (all in game coords) -------------------------------
    def box(self, mat, size, pos=(0, 0, 0), rot=(0, 0, 0), bevel=0.0, mirror=False, part="hull", taper=None,
            matrix=None):
        bm = bmesh.new()
        bmesh.ops.create_cube(bm, size=1.0)
        for v in bm.verts:
            if taper is not None and v.co.y > 0:  # taper top face (tx, tz)
                v.co.x *= taper[0]; v.co.z *= taper[1]
            v.co = Vector((v.co.x * size[0], v.co.y * size[1], v.co.z * size[2]))
        _bevel_all(bm, min(bevel, min(size) * 0.45))
        bm.transform(matrix if matrix is not None else _mtx(pos, rot))
        self.part(part).add_bm(bm, mat, mirror)

    def cyl(self, mat, r1, r2, length, pos=(0, 0, 0), rot=(0, 0, 0), segs=12, bevel=0.0, mirror=False,
            part="hull", axis="z", caps=True, matrix=None):
        bm = bmesh.new()
        bmesh.ops.create_cone(bm, cap_ends=caps, cap_tris=False, segments=segs, radius1=r1, radius2=r2,
                              depth=length)
        # create_cone: radius1 at -Z, radius2 at +Z
        if bevel > 0:
            ring = [e for e in bm.edges if len(e.link_faces) == 2 and
                    abs(e.calc_face_angle(0)) > 0.9]
            bmesh.ops.bevel(bm, geom=ring + list({v for e in ring for v in e.verts}), offset=bevel, segments=1,
                            affect="EDGES", profile=0.5, clamp_overlap=True)
        pre = Matrix.Identity(4)
        if axis == "y":
            pre = Euler((-math.pi / 2, 0, 0)).to_matrix().to_4x4()
        elif axis == "x":
            pre = Euler((0, math.pi / 2, 0)).to_matrix().to_4x4()
        bm.transform((matrix if matrix is not None else _mtx(pos, rot)) @ pre)
        self.part(part).add_bm(bm, mat, mirror)

    def lathe(self, mat, profile, pos=(0, 0, 0), rot=(0, 0, 0), segs=16, mirror=False, part="hull",
              axis="z", matrix=None, arc=None):
        """profile: [(radius, t)] along local axis; radius 0 = pole. arc=(a0,a1) for partial."""
        bm = bmesh.new()
        rings = []
        full = arc is None
        a0, a1 = arc if arc else (0, 2 * math.pi)
        n = segs if full else segs + 1
        for r, t in profile:
            if r <= 1e-6:
                rings.append([bm.verts.new((0, 0, t))])
            else:
                ring = []
                for i in range(n):
                    a = a0 + (a1 - a0) * i / segs
                    ring.append(bm.verts.new((math.cos(a) * r, math.sin(a) * r, t)))
                rings.append(ring)
        for ra, rb in zip(rings, rings[1:]):
            if len(ra) == 1 and len(rb) == 1:
                continue
            if len(ra) == 1:
                for i in range(len(rb) - (0 if full else 1)):
                    j = (i + 1) % len(rb)
                    bm.faces.new((ra[0], rb[j], rb[i]))
            elif len(rb) == 1:
                for i in range(len(ra) - (0 if full else 1)):
                    j = (i + 1) % len(ra)
                    bm.faces.new((ra[i], ra[j], rb[0]))
            else:
                for i in range(len(ra) - (0 if full else 1)):
                    j = (i + 1) % len(ra)
                    bm.faces.new((ra[i], ra[j], rb[j], rb[i]))
        pre = Matrix.Identity(4)
        if axis == "y":
            pre = Euler((-math.pi / 2, 0, 0)).to_matrix().to_4x4()
        elif axis == "x":
            pre = Euler((0, math.pi / 2, 0)).to_matrix().to_4x4()
        bm.transform((matrix if matrix is not None else _mtx(pos, rot)) @ pre)
        bm.normal_update()
        self.part(part).add_bm(bm, mat, mirror)

    def torus(self, mat, R, r, pos=(0, 0, 0), rot=(0, 0, 0), seg=48, segr=8, mirror=False, part="hull",
              arc=None, scale_r=(1, 1)):
        """Ring around local Z axis (in local XY plane). scale_r squashes the tube (radial, axial)."""
        bm = bmesh.new()
        a0, a1 = arc if arc else (0, 2 * math.pi)
        full = arc is None
        n = seg if full else seg + 1
        rings = []
        for i in range(n):
            a = a0 + (a1 - a0) * i / seg
            ring = []
            for j in range(segr):
                b = 2 * math.pi * j / segr + math.pi / segr
                rr = R + math.cos(b) * r * scale_r[0]
                ring.append(bm.verts.new((math.cos(a) * rr, math.sin(a) * rr, math.sin(b) * r * scale_r[1])))
            rings.append(ring)
        for i in range(n - (0 if full else 1)):
            ra, rb = rings[i], rings[(i + 1) % n]
            for j in range(segr):
                k = (j + 1) % segr
                bm.faces.new((ra[j], rb[j], rb[k], ra[k]))
        if not full:
            bm.faces.new(list(reversed(rings[0])))
            bm.faces.new(rings[-1])
        bm.transform(_mtx(pos, rot))
        bm.normal_update()
        self.part(part).add_bm(bm, mat, mirror)

    def ico(self, mat, r, pos=(0, 0, 0), subdiv=1, part="light", mirror=False, scale=(1, 1, 1), rot=(0, 0, 0)):
        bm = bmesh.new()
        bmesh.ops.create_icosphere(bm, subdivisions=subdiv, radius=r)
        for v in bm.verts:
            v.co = Vector((v.co.x * scale[0], v.co.y * scale[1], v.co.z * scale[2]))
        bm.transform(_mtx(pos, rot))
        self.part(part).add_bm(bm, mat, mirror)

    def rock(self, mat, r, pos, seed, part="hull"):
        rng = random.Random(seed)
        bm = bmesh.new()
        bmesh.ops.create_icosphere(bm, subdivisions=1, radius=r)
        sx, sy, sz = (rng.uniform(0.7, 1.3) for _ in range(3))
        for v in bm.verts:
            k = rng.uniform(0.75, 1.15)
            v.co = Vector((v.co.x * sx * k, v.co.y * sy * k, v.co.z * sz * k))
        bm.transform(_mtx(pos, (rng.random() * 6, rng.random() * 6, rng.random() * 6)))
        self.part(part).add_bm(bm, mat)

    def loft(self, mat, sections, corner=1, mirror=False, part="hull", cap=True):
        """sections: [(z, hw, ytop, ybot, chamfer)] bow-to-stern or any order.
        Chamfered (corner=1) or rounded (corner>1) rectangle cross-sections."""
        bm = bmesh.new()
        rings = []
        for (z, hw, yt, yb, ch) in sections:
            c = max(1e-4, min(hw * 0.95, (yt - yb) * 0.48) * ch)
            pts = []
            corners = [((hw - c, yt - c), 0), ((hw - c, yb + c), -math.pi / 2),
                       ((-hw + c, yb + c), -math.pi), ((-hw + c, yt - c), math.pi / 2)]
            # go around: top-right corner arc from 90deg to 0deg etc. (clockwise from +y)
            arcs = [((hw - c, yt - c), math.pi / 2, 0), ((hw - c, yb + c), 0, -math.pi / 2),
                    ((-hw + c, yb + c), -math.pi / 2, -math.pi), ((-hw + c, yt - c), math.pi, math.pi / 2)]
            for (cx, cy), s, e in arcs:
                for k in range(corner + 1):
                    a = s + (e - s) * k / corner
                    pts.append((cx + math.cos(a) * c, cy + math.sin(a) * c))
            rings.append([bm.verts.new((x, y, z)) for x, y in pts])
        n = len(rings[0])
        for ra, rb in zip(rings, rings[1:]):
            for i in range(n):
                j = (i + 1) % n
                bm.faces.new((ra[i], ra[j], rb[j], rb[i]))
        if cap:
            bm.faces.new(list(reversed(rings[0])))
            bm.faces.new(rings[-1])
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-6)
        self.part(part).add_bm(bm, mat, mirror)

    def slab(self, mat, half_pts, thickness, y=0.0, bevel=0.006, mirror=False, part="hull", taper=1.0):
        """Plan outline [(x,z)] for starboard half (x>=0, bow first) mirrored to port, extruded in Y.
        taper scales the top face outline toward the centre line."""
        pts = list(half_pts)
        full = pts + [(-x, z) for x, z in reversed(pts) if x > 1e-6]
        bm = bmesh.new()
        bot = [bm.verts.new((x, y - thickness / 2, z)) for x, z in full]
        top = [bm.verts.new((x * taper, y + thickness / 2, z)) for x, z in full]
        n = len(full)
        bm.faces.new(bot)
        bm.faces.new(list(reversed(top)))
        for i in range(n):
            j = (i + 1) % n
            bm.faces.new((bot[i], bot[j], top[j], top[i]))
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        _bevel_all(bm, min(bevel, thickness * 0.3))
        self.part(part).add_bm(bm, mat, mirror)

    def beam(self, mat, p0, p1, w, h=None, part="hull", mirror=False, bevel=0.0, rot=0.0):
        m, L = _align(p0, p1)
        h = h or w
        bm = bmesh.new()
        bmesh.ops.create_cube(bm, size=1.0)
        for v in bm.verts:
            v.co = Vector((v.co.x * w, v.co.y * h, (v.co.z + 0.5) * L))
        _bevel_all(bm, min(bevel, min(w, h) * 0.4))
        bm.transform(m @ Euler((0, 0, rot)).to_matrix().to_4x4())
        self.part(part).add_bm(bm, mat, mirror)

    def rod(self, mat, p0, p1, r, segs=6, part="hull", mirror=False, r2=None):
        m, L = _align(p0, p1)
        bm = bmesh.new()
        bmesh.ops.create_cone(bm, cap_ends=True, segments=segs, radius1=r, radius2=r2 if r2 else r, depth=L)
        bm.transform(m @ Matrix.Translation((0, 0, L / 2)))
        self.part(part).add_bm(bm, mat, mirror)

    def truss(self, mat, p0, p1, w, bar=None, part="hull", mirror=False, bays=None, diag=True):
        m, L = _align(p0, p1)
        bar = bar or w * 0.12
        bays = bays or max(1, int(round(L / w)))
        bm = bmesh.new()

        def bx(a, b):
            mm, l = _align(a, b)
            t = bmesh.new()
            bmesh.ops.create_cube(t, size=1.0)
            for v in t.verts:
                v.co = Vector((v.co.x * bar, v.co.y * bar, (v.co.z + 0.5) * l))
            t.transform(m @ mm)
            self.part(part).add_bm(t, mat, mirror)
        h = w / 2
        cs = [(h, h), (-h, h), (-h, -h), (h, -h)]
        for (x, y) in cs:
            bx((x, y, 0), (x, y, L))
        for b in range(bays + 1):
            z = L * b / bays
            for i in range(4):
                (x0, y0), (x1, y1) = cs[i], cs[(i + 1) % 4]
                bx((x0, y0, z), (x1, y1, z))
            if diag and b < bays:
                z1 = L * (b + 1) / bays
                for i in range(4):
                    (x0, y0), (x1, y1) = cs[i], cs[(i + 1) % 4]
                    if (b + i) % 2:
                        bx((x0, y0, z), (x1, y1, z1))
                    else:
                        bx((x1, y1, z), (x0, y0, z1))
        bm.free()

    # --- composite details ----------------------------------------------
    def light(self, kind, pos, r=0.006, mirror=False, part="light", housing=True, hmat=None):
        mat = {"work": self.L.light_work, "nav": self.L.light_nav, "red": self.L.light_red,
               "white": self.L.light_white, "gold": self.L.light_gold}[kind]
        self.ico(mat, r, pos, 1, part, mirror)
        if housing:
            self.cyl(hmat or self.L.metal, r * 1.3, r * 0.9, r * 1.4, (pos[0], pos[1] - r * 0.9, pos[2]),
                     segs=6, axis="y", mirror=mirror, part="hull" if part == "light" else part + "_hull")

    def flood(self, pos, direction, r=0.01, mirror=False, part="light", kind="work"):
        """Floodlight: housing with emissive lens facing direction."""
        d = Vector(direction).normalized()
        p = Vector(pos)
        m, _ = _align(p, p + d)
        hm = "hull" if part == "light" else part + "_hull"
        self.cyl(self.L.metal, r * 1.25, r * 1.1, r * 1.4, matrix=m @ Matrix.Translation((0, 0, -r * 0.6)), segs=8,
                 part=hm, mirror=mirror)
        mat = self.L.light_work if kind == "work" else self.L.light_white
        self.cyl(mat, r, r, r * 0.15, matrix=m @ Matrix.Translation((0, 0, r * 0.1)), segs=8, part=part,
                 mirror=mirror)

    def windows(self, size, pos, rot=(0, 0, 0), mirror=False, part="hull"):
        self.box(self.L.window, size, pos, rot, mirror=mirror, part=part)

    def engine(self, r, pos, length=None, mirror=False, style="bell", collar_mat=None, part_suffix="", segs=20):
        """Engine bell exhausting toward -Z, throat at pos (z), exit at z - length. `segs` sets the bell
        resolution (20 for hulls; hostiles use fewer to stay inside their budget)."""
        L = self.L
        length = length or r * 1.5
        x, y, z = pos
        hp = "hull" + part_suffix
        ep = "engine" + part_suffix
        cm = collar_mat or L.trim
        s16 = max(8, segs * 4 // 5)
        # thrust mount / collar
        self.cyl(L.metal, r * 0.72, r * 0.9, r * 0.5, (x, y, z + r * 0.2), segs=s16, mirror=mirror, part=hp)
        self.cyl(cm, r * 0.92, r * 0.92, r * 0.12, (x, y, z - r * 0.02), segs=segs, mirror=mirror, part=hp)
        # bell shell (outer + inner wall)
        prof = [(r * 0.58, -0.05 * length), (r * 0.66, -0.3 * length), (r * 0.82, -0.62 * length),
                (r * 1.0, -length), (r * 0.94, -length), (r * 0.78, -0.64 * length), (r * 0.6, -0.33 * length),
                (r * 0.5, -0.08 * length)]
        self.lathe(L.dark if style == "bell" else L.metal, [(a, z + t) for a, t in prof], (x, 0, 0),
                   segs=segs, mirror=mirror, part=hp, matrix=Matrix.Translation((x, y, 0)))
        # reinforcing rings on the bell
        for t, rr in ((-0.45, 0.72), (-0.8, 0.9)):
            self.cyl(L.metal, r * rr + r * 0.03, r * rr + r * 0.03, r * 0.07, (x, y, z + t * length), segs=segs,
                     mirror=mirror, part=hp)
        # glowing throat + inner wall
        glow = [(0, -0.1 * length), (r * 0.48, -0.1 * length), (r * 0.57, -0.34 * length),
                (r * 0.74, -0.64 * length), (r * 0.88, -0.93 * length)]
        self.lathe(L.engine, [(a, z + t) for a, t in glow], segs=segs, mirror=mirror, part=ep,
                   matrix=Matrix.Translation((x, y, 0)))
        # gimbal actuators
        for a in (0.6, 2.2, 3.8, 5.3):
            ca, sa = math.cos(a), math.sin(a)
            self.rod(L.metal, (x + ca * r * 0.75, y + sa * r * 0.75, z + r * 0.15),
                     (x + ca * r * 0.8, y + sa * r * 0.8, z - length * 0.45), r * 0.05, 5, hp, mirror)
        self.plumes.append(((x, y, z - length), r * 0.9))
        if mirror:
            self.plumes.append(((-x, y, z - length), r * 0.9))

    def dish(self, mat, R, pos, aim=(0, 1, 0), depth=0.35, segs=24, rings=5, part="hull", mirror=False,
             feed=True, rim_mat=None):
        """Parabolic dish facing `aim`, vertex at pos."""
        prof = []
        for i in range(rings + 1):
            rr = R * i / rings
            prof.append((rr, depth * R * (rr / R) ** 2))
        back = [(R * 0.98, depth * R - R * 0.04)] + [(R * (rings - i) / rings * 0.96,
                                                     depth * R * ((rings - i) / rings) ** 2 - R * 0.05)
                                                    for i in range(1, rings + 1)]
        prof = prof + back
        m, _ = _align(pos, Vector(pos) + Vector(aim))
        self.lathe(mat, prof, matrix=m, segs=segs, part=part, mirror=mirror)
        self.lathe(rim_mat or self.L.metal, [(R * 1.0, depth * R + R * 0.015), (R * 1.04, depth * R),
                                             (R * 1.0, depth * R - R * 0.05)], matrix=m, segs=segs, part=part,
                   mirror=mirror)
        if feed:
            for a in (0, 2.094, 4.189):
                p0 = m @ Vector((math.cos(a) * R * 0.85, math.sin(a) * R * 0.85, depth * R * 0.72))
                p1 = m @ Vector((0, 0, R * 0.75))
                self.rod(self.L.metal, p0, p1, R * 0.012, 4, part, mirror)
            self.cyl(self.L.metal, R * 0.05, R * 0.08, R * 0.16, matrix=m @ Matrix.Translation((0, 0, R * 0.75)),
                     segs=8, part=part, mirror=mirror)
            self.cyl(self.L.dark, R * 0.14, R * 0.14, R * 0.12, matrix=m @ Matrix.Translation((0, 0, -R * 0.04)),
                     segs=10, part=part, mirror=mirror)

    def greebles(self, origin, u, v, n, eu, ev, count, hmax, seed, mats=None, part="hull", mirror=False,
                 minsize=0.15, maxsize=0.45):
        """Scatter kit details on a plane: origin, unit axes u, v, normal n, half extents eu, ev."""
        rng = random.Random(seed)
        mats = mats or [self.L.metal, self.L.metal, self.L.dark, self.L.accent, self.L.paint]
        o, u, v, n = Vector(origin), Vector(u).normalized(), Vector(v).normalized(), Vector(n).normalized()
        rotm = Matrix((u, n, v)).transposed().to_4x4()   # local x=u, y=n, z=v
        scale = min(eu, ev)
        for i in range(count):
            a = rng.uniform(-eu, eu); b = rng.uniform(-ev, ev)
            sx = rng.uniform(minsize, maxsize) * scale
            sz = rng.uniform(minsize, maxsize) * scale * rng.choice([0.5, 1, 1.6])
            sx = min(sx, eu - abs(a) + sx * 0.3); sz = min(sz, ev - abs(b) + sz * 0.3)
            if sx <= 0.002 or sz <= 0.002:
                continue
            h = rng.uniform(0.25, 1) * hmax
            p = o + u * a + v * b
            kind = rng.random()
            mat = rng.choice(mats)
            mm = Matrix.Translation(p) @ rotm
            if kind < 0.62:
                tp = (rng.uniform(0.6, 1), rng.uniform(0.6, 1)) if rng.random() < 0.5 else None
                self.box(mat, (sx, h, sz), matrix=mm @ Matrix.Translation((0, h / 2, 0)), bevel=h * 0.2,
                         part=part, mirror=mirror, taper=tp)
                if rng.random() < 0.3:
                    self.box(self.L.dark, (sx * 0.5, h * 0.6, sz * 0.5),
                             matrix=mm @ Matrix.Translation((0, h + h * 0.3, 0)), part=part, mirror=mirror)
            elif kind < 0.85:
                rr = min(sx, sz) * 0.5
                self.cyl(mat, rr, rr * 0.85, h, matrix=mm @ Matrix.Translation((0, h / 2, 0)), segs=8, axis="y",
                         part=part, mirror=mirror)
            else:
                # pipe run along v
                rr = h * 0.3
                self.cyl(self.L.metal, rr, rr, sz * 2, matrix=mm @ Matrix.Translation((0, rr, 0)), segs=6,
                         part=part, mirror=mirror)

    def ribs(self, mat, z0, z1, n, hw, yt, yb, t=0.01, out=0.006, part="hull"):
        """Hoop frames around a rectangular section between z0..z1."""
        for i in range(n):
            z = z0 + (z1 - z0) * i / max(1, n - 1)
            self.box(mat, (hw * 2 + out * 2, t, t * 1.2), (0, yt + out / 2, z), part=part)
            self.box(mat, (hw * 2 + out * 2, t, t * 1.2), (0, yb - out / 2, z), part=part)
            self.box(mat, (t, yt - yb + out * 2, t * 1.2), (hw + out / 2, (yt + yb) / 2, z), part=part,
                     mirror=True)

    def radiator(self, p, size, rot=(0, 0, 0), fins=8, mat=None, part="hull", mirror=False):
        """Flat radiator panel with fin ribs; size=(w, thickness, length) in local frame."""
        w, t, l = size
        mat = mat or self.L.metal
        self.box(self.L.dark, (w, t, l), p, rot, part=part, mirror=mirror)
        R = _mtx(p, rot)
        for i in range(fins):
            x = -w / 2 + w * (i + 0.5) / fins
            self.box(mat, (w / fins * 0.35, t * 2.2, l * 0.98), matrix=R @ Matrix.Translation((x, 0, 0)),
                     part=part, mirror=mirror)
        self.box(mat, (w * 1.02, t * 2.6, l * 0.03), matrix=R @ Matrix.Translation((0, 0, l / 2)), part=part,
                 mirror=mirror)
        self.box(mat, (w * 1.02, t * 2.6, l * 0.03), matrix=R @ Matrix.Translation((0, 0, -l / 2)), part=part,
                 mirror=mirror)

    def turret(self, r, pos, barrels=2, blen=None, mat=None, brl=None, part="hull", mirror=False, yaw=0.0,
               bmat=None, segs=None):
        """Turret on a ring base; `yaw` turns the whole mount (mantlet and barrels) about the pivot."""
        L = self.L
        mat = mat or L.accent
        blen = blen or r * 3.2
        M = _mtx(pos, (0, yaw, 0))
        bs = 16 if segs is None else segs
        self.cyl(L.metal, r * 1.15, r * 1.2, r * 0.25, matrix=M @ _mtx((0, r * 0.12, 0)), segs=bs, axis="y",
                 part=part, mirror=mirror)
        self.lathe(mat, [(r * 1.0, 0), (r * 0.98, r * 0.45), (r * 0.7, r * 0.75), (0, r * 0.78)],
                   matrix=M @ _mtx((0, r * 0.22, 0), (-math.pi / 2, 0, 0)), segs=max(8, bs * 3 // 4), part=part,
                   mirror=mirror)
        # mantlet
        self.box(mat, (r * 1.1, r * 0.55, r * 0.6), matrix=M @ _mtx((0, r * 0.6, r * 0.55)), bevel=r * 0.08,
                 part=part, mirror=mirror)
        sp = r * 0.32
        for i in range(barrels):
            bx = (i - (barrels - 1) / 2) * sp
            self.cyl(bmat or L.metal, r * 0.11, r * 0.11, blen, matrix=M @ _mtx((bx, r * 0.62, r * 0.6 + blen / 2)),
                     segs=8, part=part, mirror=mirror)
            self.cyl(L.dark, r * 0.15, r * 0.15, r * 0.35,
                     matrix=M @ _mtx((bx, r * 0.62, r * 0.6 + blen - r * 0.2)), segs=8, part=part, mirror=mirror)

    def hazard_strip(self, size, pos, rot=(0, 0, 0), mirror=False, part="hull"):
        self.box(self.L.hazard, size, pos, rot, mirror=mirror, part=part)


# ------------------------------------------------------------ finalize

def finalize(kit, sharp_deg=50.0, weighted=True):
    """Create Blender objects from the kit's parts. Returns list of objects (incl. empties).

    Edges sharper than `sharp_deg` are marked sharp; the rest (including the single-segment 45-degree
    chamfers of box/slab/loft) are shaded smooth. A Weighted Normal modifier (face-area weighted, keeps
    sharp edges) then lets the large flat plates keep their normal while the narrow chamfer faces take
    the gradient, so chamfers read as soft bevels instead of dark facets. The modifier is applied by
    the glTF exporter (export_apply) and by Cycles, so the exported normals already include it."""
    objs = {}
    out = []
    for name, part in kit.parts.items():
        if not part.faces:
            continue
        me = bpy.data.meshes.new(name)
        sc = kit.scale
        verts = part.verts if sc == 1.0 else [(a * sc, b * sc, c * sc) for a, b, c in part.verts]
        me.from_pydata(verts, [], part.faces)
        me.polygons.foreach_set("material_index", part.fmat)
        me.validate(clean_customdata=False)
        for m in part.mats:
            me.materials.append(m)
        bm = bmesh.new()
        bm.from_mesh(me)
        bm.normal_update()
        uv = bm.loops.layers.uv.new("UVMap")
        scales = [float(m.get("uv_scale", 1.0)) for m in part.mats]
        for f in bm.faces:
            s = scales[f.material_index] if f.material_index < len(scales) else 1.0
            nx, ny, nz = (abs(c) for c in f.normal)
            for lp in f.loops:
                c = lp.vert.co
                if nx >= ny and nx >= nz:
                    u, v = c.z, c.y
                elif ny >= nz:
                    u, v = c.x + 0.37, c.z + 0.11
                else:
                    u, v = c.x + 0.71, c.y + 0.53
                lp[uv].uv = (u * s, v * s)
        lim = math.radians(sharp_deg)
        for e in bm.edges:
            if len(e.link_faces) == 2:
                try:
                    e.smooth = e.calc_face_angle() < lim
                except ValueError:
                    e.smooth = False
            else:
                e.smooth = False
        for f in bm.faces:
            f.smooth = True
        bm.to_mesh(me)
        bm.free()
        me.transform(GAME_TO_BLENDER)
        ob = bpy.data.objects.new(name, me)
        bpy.context.scene.collection.objects.link(ob)
        if weighted:
            try:
                wn = ob.modifiers.new("weighted_normal", "WEIGHTED_NORMAL")
                wn.mode = "FACE_AREA"
                wn.weight = 80
                wn.keep_sharp = True
                wn.thresh = 0.01
            except Exception as ex:  # noqa
                print("weighted normal modifier unavailable:", ex)
        objs[name] = ob
        out.append(ob)
    for name, part in kit.parts.items():
        if part.parent and name in objs and part.parent in objs:
            objs[name].parent = objs[part.parent]
    if kit.scale != 1.0:
        kit.plumes = [((p[0] * kit.scale, p[1] * kit.scale, p[2] * kit.scale), r * kit.scale) for p, r in kit.plumes]
        kit.empties = [(n, tuple(c * kit.scale for c in p), pr) for n, p, pr in kit.empties]
        kit.scale = 1.0
    for i, (pos, r) in enumerate(kit.plumes):
        e = bpy.data.objects.new(f"plume_{i}", None)
        e.empty_display_size = r
        e.location = g2b(pos)
        e["radius"] = round(r, 5)
        bpy.context.scene.collection.objects.link(e)
        out.append(e)
    for name, pos, props in kit.empties:
        e = bpy.data.objects.new(name, None)
        e.location = g2b(pos)
        for k, v in props.items():
            e[k] = v
        bpy.context.scene.collection.objects.link(e)
        out.append(e)
    return out


def tri_count(objs):
    n = 0
    for o in objs:
        if o.type == "MESH":
            o.data.calc_loop_triangles()
            n += len(o.data.loop_triangles)
    return n


def export_glb(objs, name, quality=82):
    guard(f"export {name}")
    os.makedirs(MODELS_DIR, exist_ok=True)
    path = os.path.join(MODELS_DIR, name + ".glb")
    bpy.ops.object.select_all(action="DESELECT")
    for o in objs:
        o.select_set(True)
    bpy.ops.export_scene.gltf(filepath=path, export_format="GLB", use_selection=True, export_apply=True,
                              export_yup=True, export_image_format="JPEG", export_image_quality=quality,
                              export_jpeg_quality=quality, export_extras=True, export_lights=False,
                              export_cameras=False, export_draco_mesh_compression_enable=False,
                              export_materials="EXPORT", export_texcoords=True, export_normals=True,
                              export_animations=False)
    size = os.path.getsize(path)
    tris = tri_count(objs)
    log(f"exported {name}: {tris} tris, {size / 1024:.0f} KB")
    return path, tris, size


# --------------------------------------------------------------- rendering

def setup_cycles(res=(3840, 2160), samples=96):
    sc = bpy.context.scene
    sc.render.engine = "CYCLES"
    try:
        prefs = bpy.context.preferences.addons["cycles"].preferences
        prefs.compute_device_type = "NONE"
    except Exception as ex:  # noqa
        print("prefs", ex)
    sc.cycles.device = "CPU"
    sc.render.threads_mode = "FIXED"
    sc.render.threads = THREADS
    sc.cycles.samples = samples
    sc.cycles.use_adaptive_sampling = True
    sc.cycles.use_denoising = True
    try:
        sc.cycles.denoiser = "OPENIMAGEDENOISE"
        sc.cycles.denoising_use_gpu = False
    except Exception:
        pass
    sc.cycles.max_bounces = 6
    sc.cycles.transparent_max_bounces = 8
    sc.render.film_transparent = True
    sc.render.resolution_x, sc.render.resolution_y = res
    sc.render.resolution_percentage = 100
    sc.render.image_settings.file_format = "PNG"
    sc.render.image_settings.color_mode = "RGBA"
    sc.render.image_settings.color_depth = "8"
    try:
        sc.view_settings.view_transform = "AgX"
        sc.view_settings.look = "AgX - Medium High Contrast"
    except Exception:
        try:
            sc.view_settings.look = "None"
        except Exception:
            pass
    sc.view_settings.exposure = 0.0
    w = bpy.data.worlds.new("space")
    w.use_nodes = True
    nt = w.node_tree
    bg = nt.nodes.get("Background")
    # render-only environment: cool blue-grey sky above, warm Vantor tan below
    tc = nt.nodes.new("ShaderNodeTexCoord")
    sep = nt.nodes.new("ShaderNodeSeparateXYZ")
    ramp = nt.nodes.new("ShaderNodeValToRGB")
    ramp.color_ramp.elements[0].position = 0.35
    ramp.color_ramp.elements[0].color = (0.05, 0.042, 0.032, 1)
    ramp.color_ramp.elements[1].position = 0.75
    ramp.color_ramp.elements[1].color = (0.035, 0.045, 0.065, 1)
    mr = nt.nodes.new("ShaderNodeMapRange")
    mr.inputs["From Min"].default_value = -1.0
    mr.inputs["From Max"].default_value = 1.0
    nt.links.new(tc.outputs["Generated"], sep.inputs[0])
    nt.links.new(sep.outputs["Z"], mr.inputs["Value"])
    nt.links.new(mr.outputs["Result"], ramp.inputs["Fac"])
    nt.links.new(ramp.outputs["Color"], bg.inputs["Color"])
    bg.inputs["Strength"].default_value = 1.6
    sc.world = w


def _sun(name, direction_from, color, strength, angle=0.02):
    ld = bpy.data.lights.new(name, "SUN")
    ld.energy = strength
    ld.color = color
    ld.angle = angle
    ob = bpy.data.objects.new(name, ld)
    bpy.context.scene.collection.objects.link(ob)
    d = Vector(direction_from).normalized()
    ob.rotation_euler = (-d).to_track_quat("-Z", "Y").to_euler()
    return ob


def add_plumes(kit, strength=1.0, color=(0.75, 0.88, 1.0), length=7.0):
    """Render-only soft exhaust cones (not exported)."""
    objs = []
    mat = bpy.data.materials.new("plume_fx")
    mat.use_nodes = True
    nt = mat.node_tree
    for n in list(nt.nodes):
        nt.nodes.remove(n)
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    em = nt.nodes.new("ShaderNodeEmission")
    em.inputs["Color"].default_value = (*color, 1)
    tr = nt.nodes.new("ShaderNodeBsdfTransparent")
    add = nt.nodes.new("ShaderNodeAddShader")
    # fade with distance along the cone using generated texture coords (render only)
    tc = nt.nodes.new("ShaderNodeTexCoord")
    sep = nt.nodes.new("ShaderNodeSeparateXYZ")
    mr = nt.nodes.new("ShaderNodeMapRange")
    mr.inputs["From Min"].default_value = 0.0
    mr.inputs["From Max"].default_value = 1.0
    mr.inputs["To Min"].default_value = 0.0
    mr.inputs["To Max"].default_value = 2.5 * strength
    lw = nt.nodes.new("ShaderNodeLayerWeight")
    lw.inputs["Blend"].default_value = 0.5
    mul = nt.nodes.new("ShaderNodeMath"); mul.operation = "MULTIPLY"
    nt.links.new(tc.outputs["Generated"], sep.inputs[0])
    nt.links.new(sep.outputs["Z"], mr.inputs["Value"])
    nt.links.new(mr.outputs["Result"], mul.inputs[0])
    nt.links.new(lw.outputs["Facing"], mul.inputs[1])
    mix = nt.nodes.new("ShaderNodeMixShader")
    clamp = nt.nodes.new("ShaderNodeMath"); clamp.operation = "MULTIPLY"; clamp.use_clamp = True
    clamp.inputs[1].default_value = 0.16
    nt.links.new(mul.outputs[0], clamp.inputs[0])
    em.inputs["Strength"].default_value = 3.0
    nt.links.new(clamp.outputs[0], mix.inputs["Fac"])
    nt.links.new(tr.outputs[0], mix.inputs[1])
    nt.links.new(em.outputs[0], mix.inputs[2])
    nt.links.new(mix.outputs[0], out.inputs["Surface"])
    mat.blend_method = "BLEND" if hasattr(mat, "blend_method") else None
    for (pos, r) in kit.plumes:
        bm = bmesh.new()
        L = r * length
        bmesh.ops.create_cone(bm, cap_ends=False, segments=24, radius1=r * 0.3, radius2=r * 0.95, depth=L)
        bm.transform(Matrix.Translation((0, 0, -L / 2)))
        me = bpy.data.meshes.new("plume_fx")
        bm.to_mesh(me); bm.free()
        for p in me.polygons:
            p.use_smooth = True
        me.materials.append(mat)
        ob = bpy.data.objects.new("plume_fx", me)
        ob.location = g2b(pos)
        # local -Z (exhaust) must point to game -Z == blender +Y
        ob.rotation_euler = Euler((math.pi / 2, 0, 0))
        ob.visible_shadow = False
        bpy.context.scene.collection.objects.link(ob)
        objs.append(ob)
    return objs


def frame_and_render(objs, path, res=(3840, 2160), samples=96, view=(1.0, 0.42, 0.78), lens=70, fill=0.86,
                     key=4.5, rim=3.5, extra=None):
    """Three-quarter view. `view` is the direction from the model to the camera in GAME coords."""
    from bpy_extras.object_utils import world_to_camera_view
    setup_cycles(res, samples)
    sc = bpy.context.scene
    pts = []
    for o in objs:
        if o.type == "MESH" and not o.name.startswith("plume_fx"):
            mw = o.matrix_world
            pts += [mw @ Vector(c) for c in o.bound_box]
    lo = Vector((min(p.x for p in pts), min(p.y for p in pts), min(p.z for p in pts)))
    hi = Vector((max(p.x for p in pts), max(p.y for p in pts), max(p.z for p in pts)))
    centre = (lo + hi) / 2
    # use actual vertices for tighter framing
    verts = []
    for o in objs:
        if o.type == "MESH" and not o.name.startswith("plume_fx"):
            mw = o.matrix_world
            vs = o.data.vertices
            step = max(1, len(vs) // 4000)
            verts += [mw @ vs[i].co for i in range(0, len(vs), step)]
    cam_d = bpy.data.cameras.new("cam")
    cam_d.lens = lens
    cam_d.sensor_width = 36
    cam_d.clip_start = 0.001
    cam_d.clip_end = 10000
    cam = bpy.data.objects.new("cam", cam_d)
    sc.collection.objects.link(cam)
    sc.camera = cam
    d = g2b(view).normalized()
    radius = (hi - lo).length / 2

    def place(dist):
        cam.location = centre + d * dist
        cam.rotation_euler = (-d).to_track_quat("-Z", "Y").to_euler()
        bpy.context.view_layer.update()

    dist = radius * 4
    for _ in range(4):
        place(dist)
        cam_d.shift_x = cam_d.shift_y = 0
        bpy.context.view_layer.update()
        cs = [world_to_camera_view(sc, cam, v) for v in verts]
        xs = [c.x for c in cs]; ys = [c.y for c in cs]
        ext_x = max(xs) - min(xs); ext_y = (max(ys) - min(ys))
        aspect = res[0] / res[1]
        need = max(ext_x / fill, ext_y / (fill * 0.92))
        dist *= need
    place(dist)
    bpy.context.view_layer.update()
    cs = [world_to_camera_view(sc, cam, v) for v in verts]
    xs = [c.x for c in cs]; ys = [c.y for c in cs]
    cam_d.shift_x = ((max(xs) + min(xs)) / 2 - 0.5)
    cam_d.shift_y = ((max(ys) + min(ys)) / 2 - 0.5) * (res[1] / res[0])
    # lights relative to camera
    q = cam.rotation_euler.to_quaternion()
    right = q @ Vector((1, 0, 0)); up = q @ Vector((0, 1, 0)); toward = q @ Vector((0, 0, 1))
    _sun("key", right * 0.9 + up * 1.0 + toward * 0.55, (1.0, 0.93, 0.82), key, 0.03)
    _sun("rim", -right * 1.0 + up * 0.25 - toward * 0.9, (0.55, 0.72, 1.0), rim, 0.05)
    _sun("bounce", -up * 1.0 - right * 0.2 + toward * 0.2, (0.6, 0.66, 0.78), 0.35, 0.3)
    if extra:
        extra(cam)
    guard(f"render {os.path.basename(path)}")
    t0 = time.time()
    sc.render.filepath = path
    bpy.ops.render.render(write_still=True)
    log(f"rendered {path} in {time.time() - t0:.0f}s; free_ram={free_ram_gb():.1f}GB")

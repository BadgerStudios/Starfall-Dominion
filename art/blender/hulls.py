"""
Player hulls for Starfall: Dominion.

    blender -b -t 8 --python art/blender/hulls.py -- [--only HULL-TERN,HULL-DRAY] [--render none|preview|final]
            [--out <dir for previews>] [--samples N] [--noexport]

Each hull is built in GAME coordinates (bow +Z, up +Y, ~1 unit long, as
src/render/hulls.ts buildHull) and exported to public/models/<id>.glb.
"""
import os
import sys
import math
import random

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import importlib
import sfd_lib as S
importlib.reload(S)
from mathutils import Vector, Matrix, Euler

PI = math.pi

# id: (manufacturer, rarity, silhouette, hullScale)
HULLS = {
    "HULL-TERN": ("Hallow Yards", "common", "surveyor", 7.0),
    "HULL-MATTOCK": ("Orisel Fabrication", "common", "prospector", 8.5),
    "HULL-DRAY": ("Orisel Fabrication", "uncommon", "hauler", 12.5),
    "HULL-HALBERD": ("Ketch Drive Works", "uncommon", "corvette", 10.0),
    "HULL-CORVID": ("Hallow Yards", "rare", "tender", 11.0),
    "HULL-SABLE": ("Ketch Drive Works", "rare", "frigate", 15.0),
    "HULL-GLAIVE": ("Ketch Drive Works", "epic", "frigate", 15.0),
    "HULL-ASPHODEL": ("Hallow Yards", "legendary", "tender", 11.0),
    "HULL-EMBER": ("Ketch Drive Works", "ultra", "corvette", 10.0),
}


def deck_greebles(k, z0, z1, x, y, seed, count=10, h=0.008, mats=None, mirror=False, w=None):
    """Greebles on a horizontal deck strip centred at (x, y) between z0..z1."""
    w = w if w is not None else 0.02
    k.greebles((x, y, (z0 + z1) / 2), (1, 0, 0), (0, 0, 1), (0, 1, 0), w, abs(z1 - z0) / 2, count, h, seed,
               mats=mats, mirror=mirror)


def side_greebles(k, z0, z1, x, y, seed, count=8, h=0.006, ev=0.012, mats=None):
    """Greebles on the starboard (+X) side wall, mirrored to port."""
    k.greebles((x, y, (z0 + z1) / 2), (0, 0, 1), (0, 1, 0), (1, 0, 0), abs(z1 - z0) / 2, ev, count, h, seed,
               mats=mats, mirror=True)


def rcs(k, pos, s=0.008, mirror=True):
    """Reaction control block: rounded housing with three small bell nozzles."""
    L = k.L
    k.box(L.paint, (s * 0.7, s * 1.3, s * 1.6), pos, bevel=s * 0.25, mirror=mirror)
    for d in ((1, 0, 0), (0, 1, 0), (0, -1, 0)):
        p0 = Vector(pos) + Vector(d) * s * 0.3
        p1 = Vector(pos) + Vector(d) * s * (0.75 if d[0] else 0.95)
        k.rod(L.metal, p0, p1, s * 0.12, 6, mirror=mirror, r2=s * 0.22)


def antenna(k, base, top, r=0.0018, light=True, kind="red"):
    L = k.L
    k.rod(L.metal, base, top, r, 5)
    k.rod(L.metal, base, Vector(base) + (Vector(top) - Vector(base)) * 0.25, r * 2.2, 6)
    if light:
        k.ico(L.light_red if kind == "red" else L.light_white, r * 2.2, top, 1)


# ===================================================================== TERN

def build_tern(k):
    L = k.L
    secs = [(0.52, 0.006, 0.008, -0.006, 0.5), (0.47, 0.022, 0.022, -0.018, 0.6), (0.4, 0.038, 0.036, -0.028, 0.6),
            (0.28, 0.052, 0.045, -0.034, 0.55), (0.1, 0.06, 0.048, -0.036, 0.5), (-0.12, 0.064, 0.046, -0.038, 0.5),
            (-0.26, 0.06, 0.042, -0.036, 0.5), (-0.33, 0.052, 0.038, -0.034, 0.5)]
    k.loft(L.paint, secs)
    # accent belly band
    k.loft(L.accent, [(0.3, 0.054, -0.01, -0.037, 0.5), (0.1, 0.062, -0.01, -0.039, 0.5),
                      (-0.12, 0.066, -0.01, -0.041, 0.5), (-0.3, 0.058, -0.01, -0.038, 0.5)])
    # cockpit canopy and windows
    k.loft(L.glass, [(0.415, 0.01, 0.03, 0.02, 0.6), (0.38, 0.022, 0.043, 0.03, 0.6), (0.33, 0.027, 0.05, 0.035, 0.6),
                     (0.29, 0.026, 0.05, 0.035, 0.6)])
    k.loft(L.paint, [(0.3, 0.03, 0.054, 0.035, 0.6), (0.26, 0.034, 0.06, 0.035, 0.6), (0.2, 0.034, 0.062, 0.035, 0.6)])
    for z, y in ((0.395, 0.04), (0.36, 0.048), (0.325, 0.052)):
        k.box(L.metal, (0.06, 0.003, 0.004), (0, y, z), bevel=0.001)
    k.box(L.metal, (0.004, 0.004, 0.13), (0, 0.048, 0.35), (0.25, 0, 0))
    k.windows((0.003, 0.008, 0.12), (0.0605, 0.022, 0.12), mirror=True)
    # dorsal spine with greebles
    k.loft(L.metal, [(0.24, 0.022, 0.06, 0.03, 0.6), (0.18, 0.03, 0.068, 0.03, 0.6), (-0.22, 0.03, 0.066, 0.03, 0.6),
                     (-0.3, 0.02, 0.056, 0.03, 0.6)])
    deck_greebles(k, 0.16, -0.2, 0, 0.068, 11, 14, 0.007, w=0.026)
    side_greebles(k, -0.25, 0.05, 0.062, 0.0, 12, 10, 0.006, ev=0.02)
    # aft wing / radiator plane
    wing = [(0.0, 0.02), (0.3, -0.14), (0.33, -0.2), (0.3, -0.24), (0.05, -0.2), (0.0, -0.2)]
    k.slab(L.paint, wing, 0.012, y=-0.006, bevel=0.003)
    k.slab(L.accent, [(0.06, -0.03), (0.28, -0.15), (0.3, -0.19), (0.28, -0.215), (0.06, -0.19)], 0.004,
           y=0.002, bevel=0.001)
    # radiator fins on the wing
    for i in range(6):
        x = 0.1 + i * 0.03
        z0 = -0.05 - (x - 0.06) * 0.62
        k.box(L.metal, (0.004, 0.004, (-0.2 - z0) * 0.9), (x, 0.006, (z0 - 0.2) / 2), mirror=True)
    # wingtip sensor booms (long, forward reaching)
    for side in (1,):
        x = 0.315
        k.cyl(L.metal, 0.011, 0.011, 0.14, (x, 0.0, -0.18), segs=10, bevel=0.002, mirror=True)
        k.cyl(L.paint, 0.0045, 0.0045, 0.28, (x, 0.0, 0.03), segs=8, mirror=True)
        k.cyl(L.accent, 0.012, 0.007, 0.03, (x, 0.0, -0.095), segs=10, mirror=True)
        # sensor pod
        k.lathe(L.paint, [(0, 0.24), (0.006, 0.232), (0.011, 0.21), (0.012, 0.18), (0.009, 0.16), (0.005, 0.15)],
                (x, 0, 0), segs=10, mirror=True, matrix=Matrix.Translation((x, 0, 0)))
        k.cyl(L.trim, 0.0125, 0.0125, 0.004, (x, 0.0, 0.19), segs=10, mirror=True)
        k.rod(L.metal, (x, 0.0, 0.24), (x, 0.0, 0.3), 0.0012, 4, mirror=True)
        k.light("nav", (x, 0.0, 0.302), 0.0028, mirror=True, housing=False)
        k.box(L.dark, (0.014, 0.024, 0.06), (x, 0.0, -0.2), bevel=0.003, mirror=True)
        k.light("white", (x + 0.009, 0.0, -0.23), 0.0025, mirror=True, housing=False)
    # nose probe
    k.cyl(L.metal, 0.005, 0.0035, 0.3, (0, 0.0, 0.66), segs=8)
    for z in (0.56, 0.62, 0.7):
        k.cyl(L.trim, 0.0065, 0.0065, 0.006, (0, 0, z), segs=8)
    k.cyl(L.dark, 0.0016, 0.0016, 0.06, (0, 0, 0.84), segs=5)
    k.light("nav", (0, 0, 0.872), 0.0028, housing=False)
    # sensor mast (truss) and main dish
    k.box(L.metal, (0.04, 0.012, 0.05), (0, 0.072, -0.06), bevel=0.004)
    k.hazard_strip((0.042, 0.004, 0.006), (0, 0.075, -0.034))
    k.truss(L.metal, (0, 0.075, -0.06), (0, 0.175, -0.06), 0.016, 0.0022)
    k.cyl(L.accent, 0.012, 0.01, 0.014, (0, 0.18, -0.06), segs=10, axis="y")
    k.dish(L.paint, 0.078, (0, 0.188, -0.06), aim=(0, 0.55, 0.84), depth=0.32, segs=28, rings=6)
    # secondary dish and whip antennae
    k.dish(L.paint, 0.022, (0.035, -0.04, 0.05), aim=(0.4, -1, 0.5), depth=0.3, segs=14, rings=3, feed=False)
    antenna(k, (0.02, 0.05, -0.24), (0.025, 0.13, -0.27))
    antenna(k, (-0.02, 0.05, -0.24), (-0.03, 0.105, -0.26), light=False)
    k.rod(L.metal, (0.0, 0.06, 0.2), (0.0, 0.085, 0.14), 0.0012, 4)
    # belly tanks
    for x in (0.042,):
        k.cyl(L.metal, 0.016, 0.016, 0.2, (x, -0.038, -0.08), segs=12, mirror=True)
        k.lathe(L.metal, [(0.016, 0.02), (0.012, 0.03), (0, 0.034)], matrix=Matrix.Translation((x, -0.038, 0)),
                segs=12, mirror=True)
        for z in (-0.15, -0.08, -0.01):
            k.cyl(L.trim, 0.0168, 0.0168, 0.004, (x, -0.038, z), segs=12, mirror=True)
    rcs(k, (0.05, 0.03, 0.3), 0.009)
    rcs(k, (0.06, 0.025, -0.28), 0.009)
    # engine block
    k.loft(L.metal, [(-0.3, 0.058, 0.036, -0.036, 0.4), (-0.36, 0.064, 0.03, -0.04, 0.4),
                     (-0.385, 0.06, 0.026, -0.036, 0.4)])
    k.engine(0.04, (0, 0, -0.38), 0.06)
    k.engine(0.018, (0.047, -0.012, -0.375), 0.03, mirror=True)
    # lights
    k.flood((0.03, -0.035, 0.36), (0.2, -0.4, 1), 0.006, mirror=True)
    k.light("work", (0.0, 0.07, 0.15), 0.003)
    k.light("work", (0.0, 0.07, -0.24), 0.003)
    k.light("nav", (0.066, 0.0, 0.0), 0.0025, mirror=True, housing=False)


def container(k, mat, size, pos, seed=0, ribs=6):
    """Ribbed cargo container with corner castings and end-door bars."""
    L = k.L
    w, h, d = size
    x, y, z = pos
    k.box(mat, (w, h, d), pos, bevel=0.004)
    for i in range(ribs):
        zz = z - d / 2 + d * (i + 0.5) / ribs
        k.box(mat, (w + 0.004, h + 0.004, d / ribs * 0.12), (x, y, zz), bevel=0.001)
    for sx in (-1, 1):
        for sy in (-1, 1):
            for sz in (-1, 1):
                k.box(L.metal, (0.012, 0.012, 0.012), (x + sx * w / 2, y + sy * h / 2, z + sz * d / 2),
                      bevel=0.002)
    for sx in (-0.25, 0.25):
        k.box(L.metal, (0.004, h * 0.86, 0.004), (x + sx * w, y, z + d / 2 + 0.002))
        k.box(L.metal, (0.004, h * 0.86, 0.004), (x + sx * w, y, z - d / 2 - 0.002))


def piston(k, p0, p1, r):
    L = k.L
    p0 = Vector(p0); p1 = Vector(p1)
    mid = p0.lerp(p1, 0.55)
    k.rod(L.metal, p0, mid, r * 1.5, 8)
    k.rod(L.trim, mid - (mid - p0).normalized() * r, p1, r * 0.8, 8)


def claw(k, p, d, s):
    """Three-finger grapple at point p, pointing along d."""
    L = k.L
    p = Vector(p); d = Vector(d).normalized()
    k.rod(L.metal, p - d * s * 0.6, p, s * 0.35, 8)
    up = Vector((0, 1, 0)) if abs(d.y) < 0.9 else Vector((1, 0, 0))
    a = d.cross(up).normalized(); b = d.cross(a).normalized()
    for t in range(3):
        ang = t * 2.094
        o = a * math.cos(ang) + b * math.sin(ang)
        j = p + o * s * 0.5 + d * s * 0.5
        tip = p + o * s * 0.25 + d * s * 1.2
        k.rod(L.dark, p, j, s * 0.12, 5)
        k.rod(L.dark, j, tip, s * 0.1, 5, r2=s * 0.04)


# ================================================================== MATTOCK

def build_mattock(k):
    L = k.L
    # chunky body; hopper sits in the dorsal well
    k.loft(L.paint, [(0.31, 0.1, 0.05, -0.07, 0.4), (0.27, 0.14, 0.075, -0.092, 0.4), (0.14, 0.152, 0.085, -0.098, 0.35),
                     (-0.24, 0.152, 0.085, -0.098, 0.35), (-0.3, 0.14, 0.08, -0.092, 0.4),
                     (-0.345, 0.118, 0.065, -0.08, 0.4)])
    # belly accent armour (ochre)
    k.loft(L.accent, [(0.26, 0.146, -0.03, -0.098, 0.4), (0.14, 0.158, -0.03, -0.104, 0.35),
                      (-0.24, 0.158, -0.03, -0.104, 0.35), (-0.3, 0.146, -0.03, -0.098, 0.4)])
    for z in (0.15, 0.0, -0.15):
        k.box(L.metal, (0.22, 0.01, 0.1), (0, -0.107, z), bevel=0.003)
    # ore hopper: open-top bin with ribs
    hz0, hz1 = -0.2, 0.09
    hw = 0.128
    k.box(L.dark, (hw * 2, 0.01, hz1 - hz0), (0, 0.09, (hz0 + hz1) / 2))
    k.box(L.accent, (0.012, 0.075, hz1 - hz0 + 0.012), (hw, 0.125, (hz0 + hz1) / 2), bevel=0.003, mirror=True)
    k.box(L.accent, (hw * 2 + 0.012, 0.075, 0.012), (0, 0.125, hz1), bevel=0.003)
    k.box(L.accent, (hw * 2 + 0.012, 0.075, 0.012), (0, 0.125, hz0), bevel=0.003)
    k.hazard_strip((hw * 2 + 0.016, 0.008, 0.016), (0, 0.166, hz0))
    for i in range(5):
        z = hz0 + 0.01 + i * (hz1 - hz0 - 0.02) / 4
        k.box(L.metal, (hw * 2 + 0.02, 0.012, 0.012), (0, 0.168, z), bevel=0.002)
        k.box(L.metal, (0.012, 0.1, 0.012), (hw + 0.01, 0.12, z), bevel=0.002, mirror=True)
    rng = random.Random(4)
    for i in range(26):
        x = rng.uniform(-0.1, 0.1); z = rng.uniform(hz0 + 0.02, hz1 - 0.02)
        r = rng.uniform(0.014, 0.03)
        k.rock(L.rock if rng.random() < 0.75 else L.ore, r, (x, 0.12 + rng.uniform(0, 0.03), z), i + 10)
    # cab on the bow, ahead of the hopper
    k.loft(L.paint, [(0.29, 0.055, 0.11, 0.05, 0.5), (0.26, 0.07, 0.14, 0.05, 0.45), (0.13, 0.075, 0.15, 0.05, 0.45),
                     (0.1, 0.07, 0.14, 0.05, 0.45)])
    k.box(L.window, (0.1, 0.012, 0.004), (0, 0.118, 0.284), rot=(-0.5, 0, 0))
    k.box(L.metal, (0.112, 0.004, 0.006), (0, 0.128, 0.279), rot=(-0.5, 0, 0))
    k.windows((0.004, 0.012, 0.09), (0.077, 0.11, 0.19), mirror=True)
    k.box(L.metal, (0.12, 0.012, 0.11), (0, 0.155, 0.18), bevel=0.003)
    antenna(k, (0.04, 0.16, 0.16), (0.045, 0.24, 0.14))
    k.dish(L.paint, 0.022, (-0.03, 0.165, 0.18), aim=(-0.3, 1, 0.4), depth=0.3, segs=14, rings=3, feed=False)
    # cutting head on twin booms
    x = 0.095
    k.box(L.accent, (0.032, 0.034, 0.32), (x, -0.025, 0.43), bevel=0.004, mirror=True)
    for z in (0.33, 0.41, 0.49):
        k.hazard_strip((0.034, 0.036, 0.02), (x, -0.025, z), mirror=True)
    piston(k, (x, 0.03, 0.27), (x, -0.005, 0.5), 0.007)
    piston(k, (-x, 0.03, 0.27), (-x, -0.005, 0.5), 0.007)
    k.box(L.metal, (0.24, 0.045, 0.05), (0, -0.025, 0.58), bevel=0.006)
    k.cyl(L.metal, 0.05, 0.05, 0.05, (0, -0.025, 0.61), segs=16, bevel=0.004)
    k.lathe(L.dark, [(0.0, 0.63), (0.08, 0.63), (0.085, 0.65), (0.07, 0.69), (0.05, 0.72), (0.022, 0.75), (0.0, 0.755)],
            matrix=Matrix.Translation((0, -0.025, 0)), segs=20)
    for ring_z, rr, n in ((0.655, 0.083, 12), (0.69, 0.07, 10), (0.72, 0.05, 8)):
        for i in range(n):
            a = i * 2 * PI / n + ring_z * 10
            p0 = Vector((math.cos(a) * rr, -0.025 + math.sin(a) * rr, ring_z))
            p1 = p0 + Vector((math.cos(a) * 0.016, math.sin(a) * 0.016, 0.022))
            k.rod(L.trim, p0, p1, 0.0055, 4, r2=0.001)
    k.cyl(L.ore, 0.012, 0.012, 0.006, (0, -0.025, 0.757), segs=10)
    # ore conveyor chute from head to hopper
    k.beam(L.metal, (0, 0.0, 0.56), (0, 0.13, 0.33), 0.045, 0.016)
    for t in (0.2, 0.4, 0.6, 0.8):
        p = Vector((0, 0.0, 0.56)).lerp(Vector((0, 0.13, 0.33)), t)
        k.box(L.accent, (0.05, 0.022, 0.008), tuple(p), rot=(-1.05, 0, 0), bevel=0.002)
    # articulated mining arms
    sh = Vector((0.16, 0.01, 0.17)); el = Vector((0.24, -0.04, 0.33)); wr = Vector((0.2, -0.07, 0.5))
    k.cyl(L.metal, 0.026, 0.026, 0.03, tuple(sh), segs=12, axis="x", mirror=True)
    k.beam(L.accent, sh, el, 0.024, 0.024, mirror=True, bevel=0.004)
    k.cyl(L.metal, 0.018, 0.018, 0.034, tuple(el), segs=10, axis="x", mirror=True)
    k.beam(L.paint, el, wr, 0.018, 0.018, mirror=True, bevel=0.003)
    for sgn in (1, -1):
        m = Vector((sgn, 1, 1))
        piston(k, (sh + Vector((0, 0.025, 0.01))) * m, (el + Vector((0, 0.02, -0.03))) * m, 0.005)
        claw(k, wr * m, (-0.1 * sgn, -0.15, 1), 0.035)
    k.hazard_strip((0.026, 0.026, 0.014), tuple(sh.lerp(el, 0.5)), rot=(0.3, 0.45, 0), mirror=True)
    # side tanks
    for z in (-0.06, -0.16):
        k.cyl(L.metal, 0.028, 0.028, 0.085, (0.168, 0.03, z), segs=12, mirror=True)
        k.cyl(L.trim, 0.03, 0.03, 0.006, (0.168, 0.03, z), segs=12, mirror=True)
    side_greebles(k, -0.3, 0.1, 0.152, -0.05, 21, 10, 0.008, ev=0.03)
    deck_greebles(k, -0.33, -0.21, 0, 0.085, 22, 12, 0.012, w=0.12)
    k.radiator((0.0, 0.14, -0.29), (0.2, 0.006, 0.08), (0.0, 0, 0), fins=10)
    k.box(L.metal, (0.012, 0.05, 0.012), (0.09, 0.11, -0.29), mirror=True)
    rcs(k, (0.155, 0.07, 0.26), 0.012)
    rcs(k, (0.155, 0.07, -0.3), 0.012)
    k.box(L.metal, (0.24, 0.12, 0.05), (0, -0.01, -0.36), bevel=0.008)
    k.engine(0.05, (0.075, -0.01, -0.385), 0.065, mirror=True)
    k.flood((0.06, 0.13, 0.27), (0, -0.45, 1), 0.009, mirror=True)
    k.flood((0.14, -0.08, 0.27), (0.1, -0.1, 1), 0.008, mirror=True)
    k.light("work", (0.0, 0.17, -0.2), 0.004)
    k.light("nav", (0.16, 0.085, -0.33), 0.0035, mirror=True, housing=False)
    k.light("red", (0.0, 0.11, -0.35), 0.0035, housing=False)


# ===================================================================== DRAY

def build_dray(k):
    L = k.L
    k.truss(L.metal, (0, 0, -0.42), (0, 0, 0.4), 0.075, 0.007)
    for x, y in ((0.012, 0.012), (-0.012, 0.012), (0.012, -0.012), (-0.012, -0.012)):
        k.cyl(L.dark, 0.009, 0.009, 0.82, (x, y, -0.01), segs=8)
    k.loft(L.paint, [(0.61, 0.05, 0.06, -0.03, 0.5), (0.585, 0.085, 0.09, -0.05, 0.45), (0.52, 0.1, 0.1, -0.058, 0.4),
                     (0.4, 0.1, 0.1, -0.058, 0.4), (0.37, 0.085, 0.085, -0.05, 0.4)], corner=2)
    k.loft(L.accent, [(0.52, 0.104, 0.0, -0.062, 0.4), (0.4, 0.104, 0.0, -0.062, 0.4)])
    k.loft(L.glass, [(0.6, 0.06, 0.075, 0.045, 0.5), (0.585, 0.082, 0.085, 0.045, 0.45), (0.57, 0.088, 0.088, 0.045, 0.4)])
    k.windows((0.004, 0.012, 0.1), (0.102, 0.045, 0.46), mirror=True)
    k.box(L.metal, (0.1, 0.03, 0.1), (0, 0.115, 0.45), bevel=0.006)
    antenna(k, (0.04, 0.13, 0.46), (0.045, 0.24, 0.44))
    antenna(k, (-0.03, 0.13, 0.42), (-0.035, 0.19, 0.4), light=False)
    k.dish(L.paint, 0.028, (-0.02, 0.135, 0.48), aim=(0, 1, 0.6), depth=0.3, segs=16, rings=3, feed=False)
    rcs(k, (0.1, 0.06, 0.55), 0.012)
    cols = [L.paint, L.accent, L.metal, L.accent, L.paint, L.paint]
    i = 0
    for b in range(3):
        z = 0.24 - b * 0.26
        for side in (1, -1):
            container(k, cols[i], (0.17, 0.2, 0.22), (side * 0.128, 0, z), ribs=7)
            k.box(L.dark, (0.05, 0.03, 0.06), (side * 0.04, 0.0, z + 0.06), bevel=0.003)
            k.box(L.dark, (0.05, 0.03, 0.06), (side * 0.04, 0.0, z - 0.06), bevel=0.003)
            i += 1
        for zz in (z + 0.125, z - 0.125):
            k.box(L.dark, (0.48, 0.022, 0.022), (0, 0.112, zz), bevel=0.004)
            k.box(L.dark, (0.48, 0.022, 0.022), (0, -0.112, zz), bevel=0.004)
            k.box(L.dark, (0.022, 0.246, 0.022), (0.229, 0, zz), bevel=0.004, mirror=True)
            k.light("nav", (0.24, 0.12, zz), 0.004, mirror=True, housing=False)
        k.light("work", (0.0, 0.125, z + 0.125), 0.005)
        k.hazard_strip((0.024, 0.008, 0.024), (0.229, 0.1, z + 0.125), mirror=True)
    k.loft(L.paint, [(-0.39, 0.12, 0.08, -0.08, 0.4), (-0.43, 0.165, 0.1, -0.1, 0.4), (-0.52, 0.18, 0.105, -0.105, 0.4),
                     (-0.575, 0.12, 0.08, -0.08, 0.4)])
    k.loft(L.accent, [(-0.44, 0.172, 0.03, -0.103, 0.4), (-0.52, 0.184, 0.03, -0.108, 0.4)])
    side_greebles(k, -0.56, -0.44, 0.18, -0.05, 31, 7, 0.01, ev=0.04)
    deck_greebles(k, -0.56, -0.44, 0, 0.105, 32, 9, 0.012, w=0.12)
    for sgn in (1, -1):
        k.box(L.metal, (0.008, 0.2, 0.15), (0.0, sgn * 0.2, -0.49), bevel=0.002)
        for j in range(8):
            k.box(L.dark, (0.014, 0.18, 0.005), (0, sgn * 0.2, -0.555 + j * 0.0185))
        k.box(L.trim, (0.012, 0.006, 0.152), (0.0, sgn * 0.3, -0.49))
    k.engine(0.062, (0.085, 0.0, -0.585), 0.08, mirror=True)
    k.light("nav", (0.185, 0.0, -0.5), 0.004, mirror=True, housing=False)
    k.light("red", (0.0, 0.305, -0.49), 0.004, housing=False)
    k.flood((0.06, 0.1, 0.39), (0.3, 0.2, -1), 0.008, mirror=True)


# ================================================================== CORVETTE

def build_corvette(k, ember=False):
    L = k.L
    if not ember:
        k.loft(L.paint, [(0.55, 0.008, 0.01, -0.008, 0.5), (0.42, 0.04, 0.03, -0.022, 0.5), (0.12, 0.075, 0.05, -0.034, 0.5),
                         (-0.2, 0.09, 0.054, -0.04, 0.5), (-0.36, 0.085, 0.05, -0.04, 0.5)])
        wing = [(0.05, 0.2), (0.11, -0.02), (0.21, -0.3), (0.2, -0.38), (0.17, -0.41), (0.05, -0.38)]
    else:
        k.loft(L.paint, [(0.6, 0.006, 0.008, -0.006, 0.5), (0.46, 0.032, 0.026, -0.02, 0.5), (0.16, 0.062, 0.046, -0.03, 0.5),
                         (-0.2, 0.08, 0.05, -0.036, 0.5), (-0.38, 0.078, 0.046, -0.036, 0.5)])
        wing = [(0.05, 0.14), (0.12, -0.08), (0.25, -0.34), (0.26, -0.4), (0.2, -0.42), (0.05, -0.38)]
    k.slab(L.paint, wing, 0.026, y=-0.006, bevel=0.005, taper=0.95)
    k.slab(L.accent, [(x * 1.03, z) for x, z in wing], 0.008, y=-0.022, bevel=0.002)
    for (x0, z0), (x1, z1) in zip(wing[:3], wing[1:3]):
        k.beam(L.trim, (x0, 0.0, z0), (x1, 0.0, z1), 0.006, 0.01, mirror=True)
    k.slab(L.paint, [(0.07, 0.02), (0.13, -0.1), (0.17, -0.26), (0.07, -0.26)], 0.008, y=0.01, bevel=0.002)
    k.slab(L.accent, [(0.08, -0.27), (0.17, -0.27), (0.185, -0.34), (0.08, -0.34)], 0.008, y=0.01, bevel=0.002)
    k.loft(L.metal, [(0.3, 0.02, 0.04, 0.02, 0.5), (0.18, 0.042, 0.07, 0.02, 0.5), (-0.24, 0.05, 0.075, 0.02, 0.5),
                     (-0.32, 0.04, 0.065, 0.02, 0.5)])
    k.loft(L.paint, [(0.22, 0.03, 0.075, 0.05, 0.5), (0.17, 0.04, 0.09, 0.05, 0.5), (0.08, 0.04, 0.09, 0.05, 0.5),
                     (0.05, 0.035, 0.082, 0.05, 0.5)])
    k.box(L.window, (0.06, 0.006, 0.004), (0, 0.083, 0.19), rot=(-0.6, 0, 0))
    k.windows((0.003, 0.006, 0.08), (0.04, 0.07, 0.12), mirror=True)
    deck_greebles(k, -0.3, -0.12, 0, 0.075, 41, 10, 0.008, w=0.04)
    side_greebles(k, -0.3, 0.2, 0.085, 0.0, 42, 10, 0.006, ev=0.022)
    tipx = 0.205 if not ember else 0.235
    k.cyl(L.metal, 0.022, 0.026, 0.3, (tipx, 0.0, -0.18), segs=14, bevel=0.003, mirror=True)
    k.lathe(L.paint, [(0, -0.02), (0.012, -0.02), (0.022, -0.035), (0.026, -0.06)],
            matrix=Matrix.Translation((tipx, 0.0, 0.0)), segs=14, mirror=True)
    for z in (-0.28, -0.18, -0.08):
        k.cyl(L.trim, 0.0275, 0.0275, 0.006, (tipx, 0.0, z), segs=14, mirror=True)
    blen = 0.2 if not ember else 0.16
    k.cyl(L.dark, 0.008, 0.008, blen, (tipx, 0.0, -0.02 + blen / 2), segs=8, mirror=True)
    k.cyl(L.metal, 0.012, 0.012, 0.025, (tipx, 0.0, -0.02 + blen - 0.01), segs=8, mirror=True)
    k.box(L.accent, (0.008, 0.11, 0.14), (0.12, 0.07, -0.3), rot=(-0.3, 0, -0.35), bevel=0.003, mirror=True)
    k.box(L.trim, (0.01, 0.012, 0.12), (0.142, 0.125, -0.32), rot=(-0.3, 0, -0.35), mirror=True)
    k.light("nav" if not ember else "red", (0.145, 0.13, -0.38), 0.0035, mirror=True, housing=False)
    k.turret(0.034, (0, 0.075, -0.06), barrels=2, blen=0.13)
    rcs(k, (0.07, 0.03, 0.3), 0.009)
    r = 0.058 if not ember else 0.062
    k.loft(L.metal, [(-0.2, 0.05, 0.05, -0.05, 0.7), (-0.3, 0.07, 0.068, -0.068, 0.7),
                     (-0.385, 0.068, 0.066, -0.066, 0.7)], corner=2)
    k.engine(r, (0.08, 0.005, -0.39), 0.07, mirror=True)
    if ember:
        k.engine(0.035, (0.0, 0.035, -0.37), 0.05)
    k.light("nav" if not ember else "red", (tipx, 0.0, -0.335), 0.004, mirror=True, housing=False)
    k.light("white", (0.0, 0.1, -0.06), 0.003, housing=False)
    k.flood((0.04, -0.03, 0.38), (0.1, -0.2, 1), 0.006, mirror=True)


def build_halberd(k):
    build_corvette(k)


def build_ember(k):
    L = k.L
    build_corvette(k, ember=True)
    # the crown: forward lance prongs around a focusing emitter
    k.beam(L.metal, (0.05, 0.0, 0.25), (0.035, 0.0, 0.62), 0.018, 0.024, mirror=True, bevel=0.004)
    k.beam(L.trim, (0.059, 0.0, 0.3), (0.043, 0.0, 0.6), 0.004, 0.012, mirror=True)
    k.beam(L.metal, (0, 0.035, 0.25), (0, 0.018, 0.6), 0.014, 0.018, bevel=0.003)
    k.beam(L.metal, (0, -0.035, 0.25), (0, -0.018, 0.6), 0.014, 0.018, bevel=0.003)
    for z in (0.4, 0.5, 0.58):
        k.torus(L.trim, 0.04 - (z - 0.4) * 0.08, 0.004, (0, 0, z), seg=20, segr=6)
    k.cyl(L.light_red, 0.007, 0.003, 0.16, (0, 0, 0.56), segs=8, part="light")
    k.ico(L.light_red, 0.01, (0, 0, 0.64), 1)
    for i in range(5):
        a = -0.6 + i * 0.3
        p0 = Vector((math.sin(a) * 0.03, 0.08, 0.14))
        p1 = Vector((math.sin(a) * 0.05, 0.12 - abs(a) * 0.04, 0.2))
        k.rod(L.trim, p0, p1, 0.004, 5, r2=0.0008)


# =================================================================== TENDER

def build_tender(k, flagship=False):
    L = k.L
    k.loft(L.paint, [(0.42, 0.05, 0.04, -0.05, 0.6), (0.37, 0.095, 0.07, -0.075, 0.6), (0.2, 0.12, 0.08, -0.08, 0.55),
                     (-0.3, 0.12, 0.08, -0.08, 0.55), (-0.38, 0.09, 0.065, -0.07, 0.6), (-0.41, 0.075, 0.055, -0.06, 0.6)],
           corner=2)
    k.loft(L.accent, [(0.36, 0.1, -0.03, -0.08, 0.6), (0.2, 0.125, -0.03, -0.085, 0.55), (-0.3, 0.125, -0.03, -0.085, 0.55),
                      (-0.37, 0.095, -0.03, -0.075, 0.6)], corner=2)
    k.loft(L.metal, [(0.3, 0.05, 0.1, 0.06, 0.6), (0.26, 0.065, 0.11, 0.06, 0.6), (-0.2, 0.07, 0.11, 0.06, 0.6),
                     (-0.25, 0.05, 0.1, 0.06, 0.6)])
    k.loft(L.paint, [(0.36, 0.03, 0.09, 0.06, 0.5), (0.33, 0.055, 0.125, 0.06, 0.5), (0.24, 0.06, 0.13, 0.06, 0.5),
                     (0.2, 0.05, 0.12, 0.06, 0.5)])
    k.loft(L.glass, [(0.365, 0.03, 0.1, 0.085, 0.5), (0.338, 0.052, 0.12, 0.085, 0.5), (0.33, 0.054, 0.12, 0.085, 0.5)])
    k.windows((0.004, 0.024, 0.34), (0.1235, 0.02, 0.0), mirror=True)
    deck_greebles(k, 0.18, -0.22, 0, 0.11, 51, 16, 0.01, w=0.06)
    rz = 0.06
    R = 0.24 if not flagship else 0.255
    k.torus(L.metal, R, 0.022, (0, 0, rz), seg=48, segr=10, scale_r=(0.8, 1.2))
    k.torus(L.light_cyan_soft, R - 0.016, 0.005, (0, 0, rz + 0.022), seg=48, segr=6, part="light")
    for i in range(8):
        a = i * PI / 4 + PI / 8
        c, sn = math.cos(a), math.sin(a)
        k.box(L.paint, (0.06, 0.05, 0.065), (c * R, sn * R, rz), rot=(0, 0, a + PI / 2), bevel=0.006)
        k.box(L.trim, (0.062, 0.008, 0.067), (c * (R + 0.02), sn * (R + 0.02), rz), rot=(0, 0, a + PI / 2))
        k.light("work", (c * (R + 0.03), sn * (R + 0.03), rz + 0.03), 0.004, housing=False)
    for i in range(4):
        a = i * PI / 2 + PI / 4
        c, sn = math.cos(a), math.sin(a)
        k.truss(L.metal, (c * 0.1, sn * 0.07, rz), (c * (R - 0.02), sn * (R - 0.02), rz), 0.022, 0.003)
    if flagship:
        R2 = 0.2
        k.torus(L.metal, R2, 0.018, (0, 0, -0.17), seg=44, segr=8, scale_r=(0.8, 1.2))
        k.torus(L.trim, R2 + 0.014, 0.004, (0, 0, -0.17), seg=44, segr=6)
        k.torus(L.light_cyan_soft, R2 - 0.014, 0.004, (0, 0, -0.15), seg=44, segr=6, part="light")
        for i in range(6):
            a = i * PI / 3
            c, sn = math.cos(a), math.sin(a)
            k.truss(L.metal, (c * 0.11, sn * 0.075, -0.17), (c * (R2 - 0.015), sn * (R2 - 0.015), -0.17), 0.018, 0.0028)
            k.box(L.paint, (0.05, 0.04, 0.05), (c * R2, sn * R2, -0.17), rot=(0, 0, a + PI / 2), bevel=0.005)
    base = Vector((0.1, 0.1, 0.22)); el = Vector((0.11, 0.19, 0.36)); tip = Vector((0.09, 0.14, 0.52))
    k.cyl(L.metal, 0.022, 0.022, 0.03, tuple(base), segs=12, axis="x", mirror=True)
    k.beam(L.accent, base, el, 0.022, 0.022, mirror=True, bevel=0.004)
    k.cyl(L.metal, 0.016, 0.016, 0.03, tuple(el), segs=10, axis="x", mirror=True)
    k.beam(L.paint, el, tip, 0.016, 0.016, mirror=True, bevel=0.003)
    for sgn in (1, -1):
        m = Vector((sgn, 1, 1))
        piston(k, (base + Vector((0, 0.02, -0.02))) * m, (el + Vector((0, -0.01, -0.03))) * m, 0.005)
        claw(k, tip * m, (0.0, -0.4, 1), 0.03)
    k.hazard_strip((0.024, 0.024, 0.016), tuple(base.lerp(el, 0.35)), rot=(-0.57, 0, 0), mirror=True)
    k.flood((0.1, 0.19, 0.37), (-0.2, -0.5, 1), 0.008, mirror=True)
    k.box(L.metal, (0.14, 0.03, 0.18), (0, -0.09, 0.05), bevel=0.006)
    k.windows((0.11, 0.004, 0.012), (0, -0.106, 0.08))
    k.windows((0.11, 0.004, 0.012), (0, -0.106, 0.02))
    for z in (-0.1, -0.2):
        k.box(L.dark, (0.1, 0.006, 0.07), (0, -0.083, z), bevel=0.002)
        k.hazard_strip((0.1, 0.004, 0.008), (0, -0.087, z + 0.038))
    side_greebles(k, -0.3, 0.3, 0.12, -0.045, 52, 12, 0.008, ev=0.03)
    k.truss(L.metal, (0, 0.11, -0.2), (0, 0.19, -0.2), 0.016, 0.0024)
    if not flagship:
        k.dish(L.paint, 0.065, (0, 0.2, -0.2), aim=(0.3, 1, -0.5), depth=0.32, segs=24, rings=5)
    else:
        k.dish(L.paint, 0.085, (0, 0.2, -0.2), aim=(0.3, 1, -0.4), depth=0.32, segs=28, rings=6, rim_mat=L.trim)
        k.beam(L.metal, (0, 0.11, 0.2), (0, 0.11, -0.1), 0.03, 0.03, bevel=0.004)
        for i in range(6):
            z = 0.15 - i * 0.045
            k.box(L.paint, (0.004, 0.06 - i * 0.004, 0.03), (0, 0.15, z), bevel=0.001)
            k.box(L.trim, (0.006, 0.004, 0.03), (0, 0.18 - i * 0.002, z))
        k.dish(L.paint, 0.035, (0.13, 0.03, 0.3), aim=(1, 0.3, 0.6), depth=0.3, segs=16, rings=3, feed=False,
               rim_mat=L.trim, mirror=True)
        k.turret(0.028, (0.085, 0.085, -0.3), barrels=2, blen=0.08, mirror=True, mat=L.paint, bmat=L.trim)
        k.turret(0.026, (0.0, -0.08, 0.26), barrels=1, blen=0.08, mat=L.paint, bmat=L.trim)
        k.beam(L.trim, (0.123, 0.05, 0.3), (0.123, 0.05, -0.32), 0.004, 0.006, mirror=True)
        k.beam(L.trim, (0.126, -0.03, 0.3), (0.126, -0.03, -0.32), 0.003, 0.004, mirror=True)
        antenna(k, (0.03, 0.11, -0.3), (0.035, 0.25, -0.33), kind="white")
    rcs(k, (0.12, 0.05, 0.33), 0.012)
    rcs(k, (0.12, 0.05, -0.34), 0.012)
    k.box(L.metal, (0.2, 0.12, 0.04), (0, -0.01, -0.405), bevel=0.008)
    k.engine(0.06 if not flagship else 0.064, (0, 0.01, -0.42), 0.075)
    k.engine(0.03, (0.085, -0.03, -0.415), 0.045, mirror=True)
    if flagship:
        k.engine(0.03, (0.085, 0.05, -0.415), 0.045, mirror=True)
    k.light("nav", (0.125, 0.08, -0.32), 0.004, mirror=True, housing=False)
    k.light("work", (0.0, 0.135, 0.3), 0.004, housing=False)
    antenna(k, (-0.03, 0.11, 0.0), (-0.035, 0.2, -0.02))


def build_corvid(k):
    build_tender(k)


def build_asphodel(k):
    build_tender(k, flagship=True)


# ================================================================== FRIGATE

def build_frigate(k, siege=False):
    L = k.L
    g = 1.12 if siege else 1.0   # bulk factor
    k.loft(L.paint, [(0.63, 0.008, 0.012, -0.01, 0.5), (0.52, 0.04 * g, 0.04, -0.035, 0.5), (0.2, 0.085 * g, 0.06, -0.06, 0.45),
                     (-0.1, 0.11 * g, 0.065, -0.065, 0.45), (-0.3, 0.13 * g, 0.07, -0.07, 0.45),
                     (-0.5, 0.13 * g, 0.068, -0.068, 0.45), (-0.56, 0.1 * g, 0.06, -0.06, 0.45)])
    k.loft(L.accent, [(0.5, 0.044 * g, -0.012, -0.04, 0.5), (0.2, 0.09 * g, -0.012, -0.066, 0.45),
                      (-0.1, 0.115 * g, -0.012, -0.07, 0.45), (-0.5, 0.135 * g, -0.012, -0.074, 0.45)])
    k.slab(L.paint, [(0.08 * g, 0.05), (0.21 * g, -0.27), (0.215 * g, -0.47), (0.18 * g, -0.5), (0.1 * g, -0.5)],
           0.05, y=-0.01, bevel=0.006)
    k.slab(L.accent, [(0.09 * g, 0.0), (0.2 * g, -0.27), (0.205 * g, -0.46), (0.1 * g, -0.46)], 0.012, y=0.019,
           bevel=0.003)
    k.beam(L.trim, (0.082 * g, 0.016, 0.05), (0.212 * g, 0.016, -0.27), 0.006, 0.008, mirror=True)
    for i in range(6):
        z = 0.3 - i * 0.12
        hw = 0.06 + (0.3 - z) * 0.075
        k.box(L.paint if i % 2 else L.accent, (0.012, 0.06, 0.1), (min(hw, 0.13) * g + 0.006, 0.0, z),
              bevel=0.003, mirror=True)
    k.loft(L.metal, [(0.44, 0.03, 0.06, 0.04, 0.5), (0.3, 0.05, 0.095, 0.04, 0.5), (-0.1, 0.07, 0.11, 0.04, 0.5),
                     (-0.3, 0.13, 0.11, 0.04, 0.5), (-0.46, 0.13, 0.1, 0.04, 0.5), (-0.5, 0.1, 0.09, 0.04, 0.5)])
    k.loft(L.paint, [(-0.07, 0.04, 0.12, 0.1, 0.4), (-0.09, 0.05, 0.2, 0.1, 0.4), (-0.24, 0.05, 0.21, 0.1, 0.4),
                     (-0.26, 0.04, 0.19, 0.1, 0.4)])
    k.loft(L.paint, [(-0.1, 0.06, 0.21, 0.19, 0.4), (-0.115, 0.065, 0.235, 0.19, 0.4), (-0.2, 0.06, 0.235, 0.19, 0.4)])
    k.box(L.window, (0.11, 0.008, 0.004), (0, 0.213, -0.103), rot=(-0.3, 0, 0))
    k.windows((0.004, 0.008, 0.08), (0.0655, 0.215, -0.15), mirror=True)
    k.box(L.metal, (0.06, 0.03, 0.1), (0, 0.25, -0.17), bevel=0.006)
    k.windows((0.004, 0.012, 0.4), (0.088 * g, 0.03, 0.16), mirror=True)
    deck_greebles(k, -0.3, -0.48, 0.065, 0.11, 61, 12, 0.012, w=0.05, mirror=True)
    deck_greebles(k, 0.3, 0.05, 0, 0.1, 62, 10, 0.01, w=0.03)
    side_greebles(k, -0.5, -0.1, 0.13 * g, 0.03, 63, 10, 0.008, ev=0.025)
    k.truss(L.metal, (0.02, 0.265, -0.2), (0.02, 0.38, -0.2), 0.012, 0.0018)
    k.light("white", (0.02, 0.39, -0.2), 0.006, housing=False)
    antenna(k, (-0.03, 0.25, -0.2), (-0.035, 0.33, -0.22))
    k.dish(L.paint, 0.03, (-0.035, 0.24, -0.12), aim=(-0.3, 1, 0.8), depth=0.3, segs=14, rings=3, feed=False)
    sr = 0.03 if not siege else 0.04
    sz0, sz1 = (0.0, 0.74) if not siege else (-0.05, 0.82)
    y = -0.085 if not siege else -0.095
    k.cyl(L.dark, sr * 0.85, sr, sz1 - sz0, (0, y, (sz0 + sz1) / 2), segs=16)
    k.beam(L.metal, (0, y + sr * 0.6, sz0), (0, y + sr * 0.6, sz1 - 0.05), sr * 1.1, sr * 0.6, bevel=0.003)
    n = 5 if not siege else 8
    for i in range(n):
        z = sz0 + 0.08 + i * (sz1 - sz0 - 0.14) / (n - 1)
        k.cyl(L.trim if i % 2 == 0 else L.metal, sr * 1.3, sr * 1.3, 0.016, (0, y, z), segs=16, bevel=0.002)
    k.cyl(L.metal, sr * 1.25, sr * 1.15, 0.04, (0, y, sz1), segs=16, bevel=0.003)
    k.cyl(L.engine, sr * 0.6, sr * 0.6, 0.004, (0, y, sz1 + 0.02), segs=12, part="engine")
    if siege:
        for i in range(6):
            k.torus(L.metal, sr * 1.55, 0.008, (0, y, 0.1 + i * 0.1), seg=20, segr=6)
        k.box(L.metal, (0.05, 0.04, 0.3), (0.06, y + 0.01, 0.25), bevel=0.006, mirror=True)
        for i in range(5):
            k.cyl(L.trim, 0.008, 0.008, 0.03, (0.06, y - 0.012, 0.13 + i * 0.06), segs=8, axis="x", mirror=True)
    k.turret(0.042 * g, (0, 0.095, 0.24), barrels=2 if not siege else 3, blen=0.17)
    k.turret(0.034 * g, (0.1 * g, 0.105, -0.34), barrels=2, blen=0.12, mirror=True)
    if siege:
        k.turret(0.036, (0, 0.105, 0.08), barrels=2, blen=0.14)
        for i in range(4):
            for j in range(2):
                k.box(L.metal, (0.022, 0.006, 0.022), (0.04 + j * 0.026, 0.108, -0.36 - i * 0.026), bevel=0.002,
                      mirror=True)
        k.hazard_strip((0.06, 0.004, 0.006), (0.053, 0.111, -0.335), mirror=True)
        k.slab(L.metal, [(0.12, -0.12), (0.21 * g, -0.29), (0.21 * g, -0.42), (0.12, -0.42)], 0.012, y=0.03,
               bevel=0.003)
    k.box(L.accent, (0.01, 0.16, 0.16), (0.19 * g, 0.08, -0.42), rot=(-0.25, 0, -0.12), bevel=0.003, mirror=True)
    k.box(L.trim, (0.012, 0.014, 0.15), (0.2 * g, 0.16, -0.44), rot=(-0.25, 0, -0.12), mirror=True)
    k.box(L.metal, (0.05, 0.05, 0.22), (0.2 * g, -0.03, -0.2), bevel=0.006, mirror=True)
    rcs(k, (0.06, 0.04, 0.45), 0.01)
    rcs(k, (0.23 * g, 0.03, -0.47), 0.01)
    k.box(L.metal, (0.3 * g, 0.1, 0.05), (0, 0.0, -0.55), bevel=0.008)
    if not siege:
        k.engine(0.066, (0.115, 0.0, -0.57), 0.085, mirror=True)
        k.engine(0.05, (0.0, 0.05, -0.565), 0.065)
    else:
        k.engine(0.06, (0.075, 0.035, -0.57), 0.08, mirror=True)
        k.engine(0.06, (0.075, -0.045, -0.57), 0.08, mirror=True)
        k.engine(0.045, (0.2, 0.0, -0.56), 0.06, mirror=True)
    k.light("nav", (0.23 * g, 0.0, -0.4), 0.004, mirror=True, housing=False)
    k.light("work", (0.0, 0.13, -0.03), 0.004, housing=False)
    k.flood((0.05, -0.05, 0.5), (0.2, -0.3, 1), 0.007, mirror=True)


def build_sable(k):
    build_frigate(k)


def build_glaive(k):
    build_frigate(k, siege=True)


BUILDERS = {"HULL-TERN": build_tern, "HULL-MATTOCK": build_mattock, "HULL-DRAY": build_dray,
            "HULL-HALBERD": build_halberd, "HULL-CORVID": build_corvid, "HULL-SABLE": build_sable,
            "HULL-GLAIVE": build_glaive, "HULL-ASPHODEL": build_asphodel, "HULL-EMBER": build_ember}


def build(hid):
    man, rar, sil, scale = HULLS[hid]
    seed = abs(hash(hid)) % 1000 + 1
    seed = sum(ord(c) for c in hid)
    look = S.Look(rar, man, seed=seed, density=0.5 * scale)
    k = S.Kit(look)
    BUILDERS[hid](k)
    return k


def main():
    a = S.args()
    ids = a["only"] or list(BUILDERS)
    for hid in ids:
        if hid not in BUILDERS:
            continue
        S.reset_scene()
        k = build(hid)
        objs = S.finalize(k)
        tris = S.tri_count(objs)
        S.log(f"{hid}: {tris} tris")
        if not a["noexport"]:
            S.export_glb(objs, hid)
        if a["render"] != "none":
            fx = S.add_plumes(k, 1.0)
            if a["render"] == "final":
                os.makedirs(S.MASTERS_DIR, exist_ok=True)
                path = os.path.join(S.MASTERS_DIR, hid + ".png")
                S.frame_and_render(objs, path, (3840, 2160), a["samples"] or 96)
            else:
                out = a["out"] or os.path.join(os.path.dirname(__file__), "_preview")
                os.makedirs(out, exist_ok=True)
                res = a["res"] or 1280
                S.frame_and_render(objs, os.path.join(out, hid + ".png"), (res, res * 9 // 16), a["samples"] or 24)


main()

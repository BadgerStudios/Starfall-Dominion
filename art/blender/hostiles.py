"""
Hostile craft: hostile-raider, hostile-sentry, hostile-gunline, hostile-wreckers, hostile-minelayers.

    blender -b -t 6 --python art/blender/hostiles.py -- [--only hostile-raider] [--render none|preview]

Authored at ~1 unit and exported in WORLD units (kit.scale) so they drop in
1:1 for the picket craft in src/render/systemView.ts ensurePickets() (a 4.6
unit dart): raider 4.6 long, sentry 5, gunline 8, wreckers about 6.5, minelayers about 6.9. Bow +Z, up +Y.
The game loads `hostile-<doctrine id>` from public/models, so the ids here must match
DOCTRINES in src/content/world.ts.
"""
import os
import sys
import math
import random

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import importlib
import sfd_lib as S
importlib.reload(S)
from mathutils import Vector, Matrix

PI = math.pi
# kit.scale per craft; the wreckers' open claws and the minelayers' stern chutes overhang the unit hull, so
# their overall lengths come out at about 6.5 and 6.9 world units.
WORLD_LEN = {"hostile-raider": 4.6, "hostile-sentry": 5.0, "hostile-gunline": 8.0, "hostile-wreckers": 5.3,
             "hostile-minelayers": 6.5}


def red(k, pos, r, mirror=False):
    k.ico(k.L.light_red, r, pos, 1, "light", mirror)


# ================================================================== raider

def build_raider(k):
    """Drift Syndic torpedo boat: narrow, welded, oversized drive, underslung tubes."""
    L = k.L
    k.loft(L.paint, [(0.5, 0.01, 0.012, -0.012, 0.5), (0.38, 0.045, 0.035, -0.03, 0.5), (0.1, 0.075, 0.055, -0.045, 0.5),
                     (-0.25, 0.085, 0.06, -0.05, 0.5), (-0.36, 0.075, 0.055, -0.05, 0.5)])
    # mismatched patch plates welded on at odd angles
    rng = random.Random(7)
    for i in range(9):
        z = rng.uniform(-0.3, 0.3)
        side = rng.choice((1, -1))
        mat = rng.choice((L.accent, L.metal, L.paint))
        k.box(mat, (0.006, rng.uniform(0.03, 0.06), rng.uniform(0.06, 0.12)),
              (side * (0.062 + (0.3 - abs(z)) * 0.04), rng.uniform(-0.01, 0.02), z),
              rot=(rng.uniform(-0.1, 0.1), 0, side * rng.uniform(-0.15, 0.15)), bevel=0.0015)
    for i in range(5):
        z = rng.uniform(-0.25, 0.25)
        k.box(rng.choice((L.accent, L.metal)), (rng.uniform(0.04, 0.08), 0.006, rng.uniform(0.05, 0.1)),
              (rng.uniform(-0.02, 0.02), 0.06 - abs(z) * 0.03, z), rot=(0, rng.uniform(-0.3, 0.3), 0), bevel=0.0015)
    # cockpit slit
    k.loft(L.metal, [(0.3, 0.02, 0.045, 0.02, 0.5), (0.22, 0.035, 0.07, 0.02, 0.5), (0.05, 0.035, 0.07, 0.02, 0.5),
                     (0.0, 0.025, 0.06, 0.02, 0.5)])
    k.box(L.light_red, (0.05, 0.005, 0.004), (0, 0.06, 0.27), rot=(-0.55, 0, 0), part="light")
    # forward-swept stub wings
    k.slab(L.paint, [(0.07, 0.05), (0.32, 0.12), (0.36, 0.08), (0.3, -0.05), (0.07, -0.2)], 0.018, y=-0.01, bevel=0.003)
    k.slab(L.accent, [(0.15, 0.05), (0.3, 0.1), (0.33, 0.07), (0.27, -0.03), (0.15, -0.08)], 0.006, y=0.002,
           bevel=0.001)
    k.box(L.metal, (0.012, 0.03, 0.14), (0.34, -0.01, 0.03), rot=(0, 0.35, 0), bevel=0.003, mirror=True)
    red(k, (0.36, -0.01, 0.1), 0.007, mirror=True)
    # underslung torpedo tubes
    for x in (0.07,):
        k.cyl(L.metal, 0.03, 0.03, 0.5, (x, -0.06, 0.08), segs=10, bevel=0.003, mirror=True)
        for z in (-0.1, 0.05, 0.2):
            k.cyl(L.accent, 0.034, 0.034, 0.02, (x, -0.06, z), segs=10, mirror=True)
        k.lathe(L.accent, [(0.022, 0.33), (0.02, 0.36), (0.01, 0.38), (0, 0.385)],
                matrix=Matrix.Translation((x, -0.06, 0)), segs=10, mirror=True)
        k.ico(L.light_red, 0.006, (x, -0.06, 0.385), 1, "light", True)
    # oversized drive
    k.loft(L.metal, [(-0.2, 0.07, 0.06, -0.06, 0.6), (-0.34, 0.11, 0.09, -0.09, 0.6), (-0.42, 0.11, 0.09, -0.09, 0.6)],
           corner=2)
    for z in (-0.3, -0.37):
        k.cyl(L.accent, 0.115, 0.115, 0.012, (0, 0, z), segs=14)
    k.engine(0.085, (0, 0, -0.42), 0.1, collar_mat=L.accent)
    k.engine(0.028, (0.1, -0.05, -0.38), 0.04, mirror=True, collar_mat=L.accent)
    # fins and antennas
    k.box(L.accent, (0.008, 0.12, 0.12), (0, 0.13, -0.3), rot=(-0.4, 0, 0), bevel=0.003)
    red(k, (0, 0.19, -0.34), 0.006)
    k.rod(L.metal, (0.03, 0.06, 0.0), (0.04, 0.14, -0.05), 0.003, 4)
    red(k, (0.04, 0.142, -0.05), 0.005)
    red(k, (0.0, -0.055, 0.2), 0.005)


# ================================================================== sentry

def build_sentry(k):
    """Automated mirror-plated lance platform: faceted mirror core, swept vanes, long lance."""
    L = k.L
    k.ico(L.chrome, 0.2, (0, 0, -0.06), 0, "hull", scale=(1.0, 0.85, 1.35))
    k.ico(L.metal, 0.17, (0, 0, -0.06), 1, "hull", scale=(1.08, 0.95, 1.35))
    # equatorial collar with sensor ports
    k.torus(L.metal, 0.19, 0.018, (0, 0, -0.04), seg=24, segr=6)
    for i in range(8):
        a = i * PI / 4
        k.box(L.dark, (0.03, 0.02, 0.03), (math.cos(a) * 0.205, math.sin(a) * 0.205, -0.04), rot=(0, 0, a))
        if i % 2 == 0:
            red(k, (math.cos(a) * 0.222, math.sin(a) * 0.222, -0.04), 0.007)
    # four swept mirror vanes
    for i in range(4):
        a = i * PI / 2 + PI / 4
        m = Matrix.Rotation(a, 4, "Z")
        verts = [(0.12, -0.12), (0.42, -0.4), (0.46, -0.52), (0.3, -0.48), (0.1, -0.26)]
        for j, (r0, z0) in enumerate(verts[:-1]):
            pass
        k.parts.setdefault("hull", S.Part("hull"))
        import bmesh
        bm = bmesh.new()
        t = 0.008
        bot = [bm.verts.new(m @ Vector((r, -t, z))) for r, z in verts]
        top = [bm.verts.new(m @ Vector((r, t, z))) for r, z in verts]
        n = len(verts)
        bm.faces.new(bot); bm.faces.new(list(reversed(top)))
        for j in range(n):
            q = (j + 1) % n
            bm.faces.new((bot[j], bot[q], top[q], top[j]))
        k.part("hull").add_bm(bm, L.chrome)
        p0 = m @ Vector((0.12, 0, -0.16)); p1 = m @ Vector((0.4, 0, -0.44))
        k.beam(L.metal, p0, p1, 0.022, 0.022, bevel=0.003)
        red(k, tuple(m @ Vector((0.46, 0, -0.53))), 0.009)
    # lance: three chrome rails around a dark core with focusing rings
    k.cyl(L.metal, 0.034, 0.024, 0.6, (0, 0, 0.42), segs=8)
    for i in range(3):
        a = i * 2 * PI / 3 + PI / 2
        k.beam(L.chrome, (math.cos(a) * 0.06, math.sin(a) * 0.06, 0.14),
               (math.cos(a) * 0.028, math.sin(a) * 0.028, 0.76), 0.016, 0.008, rot=a)
    for i in range(4):
        z = 0.2 + i * 0.15
        k.torus(L.metal, 0.07 - i * 0.01, 0.012, (0, 0, z), seg=16, segr=6)
        k.torus(L.light_red, 0.07 - i * 0.01, 0.004, (0, 0, z + 0.012), seg=16, segr=4, part="light")
    k.cyl(L.light_red, 0.012, 0.004, 0.08, (0, 0, 0.78), segs=8, part="light")
    # sensor eye
    k.cyl(L.metal, 0.06, 0.06, 0.04, (0, 0.0, 0.16), segs=12)
    red(k, (0, 0.0, 0.185), 0.03)
    k.engine(0.05, (0, 0, -0.32), 0.06, collar_mat=L.chrome)


# ================================================================= gunline

HULL_SECS = [(0.6, 0.012, 0.02, -0.05), (0.5, 0.06, 0.05, -0.065), (0.3, 0.11, 0.075, -0.075),
             (0.1, 0.13, 0.08, -0.08), (-0.3, 0.14, 0.08, -0.08), (-0.42, 0.12, 0.07, -0.07)]


def hull_at(secs, z):
    """(half-width, top, bottom) of a loft at z by linear interpolation of its sections."""
    for (z0, w0, t0, b0), (z1, w1, t1, b1) in zip(secs, secs[1:]):
        if z1 <= z <= z0:
            f = (z0 - z) / (z0 - z1)
            return w0 + (w1 - w0) * f, t0 + (t1 - t0) * f, b0 + (b1 - b0) * f
    return secs[-1][1:] if z < secs[-1][0] else secs[0][1:]


def pd_mount(k, pos, yaw=0.0, mirror=False):
    """Point-defence gun: squat box housing on a ring, one short barrel. Cheap (~55 tris)."""
    L = k.L
    M = S._mtx(pos, (0, yaw, 0))
    k.cyl(L.dark, 0.014, 0.014, 0.005, matrix=M @ S._mtx((0, 0.0025, 0)), segs=6, axis="y", mirror=mirror)
    k.box(L.metal, (0.018, 0.014, 0.02), matrix=M @ S._mtx((0, 0.012, 0)), mirror=mirror)
    k.cyl(L.dark, 0.0025, 0.0025, 0.04, matrix=M @ S._mtx((0, 0.014, 0.028)), segs=6, mirror=mirror, caps=False)
    k.box(L.accent, (0.02, 0.004, 0.012), matrix=M @ S._mtx((0, 0.021, -0.002)), mirror=mirror)


def broadside_mount(k, pos, yaw, mirror=True):
    """Twin broadside mount: ring base, bevelled housing, two open-ended barrels (~110 tris)."""
    L = k.L
    M = S._mtx(pos, (0, yaw, 0))
    k.cyl(L.metal, 0.026, 0.027, 0.006, matrix=M @ S._mtx((0, 0.003, 0)), segs=8, axis="y", mirror=mirror)
    k.box(L.metal, (0.04, 0.022, 0.034), matrix=M @ S._mtx((0, 0.017, -0.002)), bevel=0.004, mirror=mirror)
    k.box(L.accent, (0.03, 0.012, 0.012), matrix=M @ S._mtx((0, 0.018, 0.02)), mirror=mirror)
    for bx in (-0.008, 0.008):
        k.cyl(L.dark, 0.003, 0.003, 0.08, matrix=M @ S._mtx((bx, 0.018, 0.06)), segs=6, mirror=mirror, caps=False)
        k.cyl(L.dark, 0.0045, 0.0045, 0.012, matrix=M @ S._mtx((bx, 0.018, 0.094)), segs=6, mirror=mirror)


def build_gunline(k):
    """Heavy Syndic line ship: layered slab armour, two superfiring triple turrets, a broadside sponson with
    four twin mounts a side, point-defence, a tiered bridge tower with sensor masts, broad drive block."""
    L = k.L

    def red(k_, pos, r, mirror=False):   # cheap 20-tri lights; this hull has many
        k_.ico(L.light_red, r, pos, 0, "light", mirror)
    secs = [(z, w, t, b, 0.35) for (z, w, t, b) in HULL_SECS]
    k.loft(L.metal, secs)
    # armoured ram prow and keel, with keel plates and a lower armour belt
    k.loft(L.accent, [(0.64, 0.006, -0.03, -0.07, 0.3), (0.5, 0.05, -0.02, -0.09, 0.3), (0.2, 0.08, -0.03, -0.1, 0.3),
                      (-0.38, 0.08, -0.03, -0.1, 0.3)])
    for z in (0.36, 0.2, 0.04, -0.12, -0.28):
        k.box(L.paint, (0.17, 0.012, 0.1), (0, -0.104, z))
        k.box(L.dark, (0.12, 0.006, 0.07), (0, -0.112, z))
    # broadside sponson: a flat belt through the hull that sticks out both flanks
    k.loft(L.metal, [(0.4, 0.1, 0.03, -0.012, 0.3), (0.3, 0.135, 0.032, -0.014, 0.3), (0.0, 0.165, 0.032, -0.014, 0.3),
                     (-0.3, 0.17, 0.03, -0.012, 0.3), (-0.38, 0.14, 0.026, -0.01, 0.3)])
    k.loft(L.accent, [(0.3, 0.138, -0.012, -0.03, 0.3), (0.0, 0.168, -0.012, -0.03, 0.3), (-0.3, 0.173, -0.012, -0.03, 0.3)])
    # layered flank armour above the sponson: outer plate, inset second plate, top lip
    for i in range(6):
        z = 0.3 - i * 0.12
        hw, yt, _ = hull_at(HULL_SECS, z)
        k.box(L.paint, (0.016, 0.044, 0.1), (hw + 0.008, 0.056, z), bevel=0.004, mirror=True)
        k.box(L.accent if i % 2 else L.paint, (0.01, 0.028, 0.07), (hw + 0.02, 0.05, z + 0.006), mirror=True)
        k.box(L.accent, (0.02, 0.006, 0.1), (hw + 0.01, 0.081, z), mirror=True)
        if i % 2 == 0:
            red(k, (hw + 0.026, 0.05, z - 0.045), 0.005, mirror=True)
    # broadside mounts: four twin mounts a side on the sponson, trained outboard, casemates between them
    SP = [(0.4, 0.1, 0, 0), (0.3, 0.135, 0, 0), (0.0, 0.165, 0, 0), (-0.3, 0.17, 0, 0)]
    for j, z in enumerate((0.26, 0.12, -0.02, -0.16)):
        hw = hull_at(SP, z)[0]
        broadside_mount(k, (hw - 0.03, 0.032, z), PI / 2)
        if j < 3:
            zc = z - 0.07
            hwc = hull_at(SP, zc)[0]
            k.box(L.dark, (0.03, 0.03, 0.04), (hwc - 0.022, 0.046, zc), mirror=True)
            k.cyl(L.dark, 0.004, 0.004, 0.05, (hwc - 0.01, 0.05, zc), segs=6, axis="x", mirror=True, caps=False)
    # upper deck plate and a raised centreline spine
    k.slab(L.paint, [(0.015, 0.56), (0.08, 0.42), (0.125, 0.05), (0.13, -0.35), (0.04, -0.38)], 0.02, y=0.085,
           bevel=0.006, taper=0.9)
    k.loft(L.metal, [(0.46, 0.02, 0.105, 0.09, 0.4), (0.38, 0.035, 0.11, 0.09, 0.4), (-0.05, 0.04, 0.11, 0.09, 0.4),
                     (-0.1, 0.03, 0.105, 0.09, 0.4)])
    for z in (0.42, 0.34, 0.24):
        k.box(L.accent, (0.09, 0.004, 0.012), (0, 0.096, z))
    # main battery: two superfiring triple turrets forward (the second on a barbette), a twin aft facing astern
    k.turret(0.05, (0, 0.095, 0.3), barrels=3, blen=0.2, mat=L.metal, segs=12)
    k.cyl(L.metal, 0.058, 0.06, 0.035, (0, 0.11, 0.12), segs=12, axis="y")
    k.turret(0.045, (0, 0.125, 0.12), barrels=3, blen=0.18, mat=L.metal, segs=12)
    k.turret(0.04, (0, 0.095, -0.36), barrels=2, blen=0.14, mat=L.metal, yaw=PI, segs=12)
    # point defence along the deck edges and on the sponson corners
    pd_mount(k, (0.1, 0.095, 0.0), yaw=0.6, mirror=True)
    pd_mount(k, (0.108, 0.095, -0.27), yaw=2.2, mirror=True)
    pd_mount(k, (0.06, 0.095, 0.46), yaw=0.3, mirror=True)
    pd_mount(k, (0.13, 0.032, 0.36), yaw=1.2, mirror=True)
    # bridge tower: three tiers, lookout wings, red viewing slit
    k.loft(L.metal, [(-0.04, 0.055, 0.1, 0.09, 0.4), (-0.07, 0.07, 0.165, 0.09, 0.4), (-0.26, 0.07, 0.165, 0.09, 0.4),
                     (-0.3, 0.055, 0.14, 0.09, 0.4)])
    k.loft(L.paint, [(-0.08, 0.05, 0.165, 0.15, 0.4), (-0.1, 0.056, 0.215, 0.15, 0.4), (-0.24, 0.056, 0.215, 0.15, 0.4),
                     (-0.26, 0.045, 0.2, 0.15, 0.4)])
    k.loft(L.metal, [(-0.1, 0.038, 0.215, 0.2, 0.4), (-0.115, 0.044, 0.25, 0.2, 0.4), (-0.2, 0.044, 0.25, 0.2, 0.4),
                     (-0.215, 0.036, 0.24, 0.2, 0.4)])
    k.box(L.light_red, (0.07, 0.006, 0.004), (0, 0.236, -0.114), part="light")
    k.box(L.light_red, (0.09, 0.005, 0.004), (0, 0.19, -0.098), part="light")
    k.box(L.light_red, (0.004, 0.005, 0.1), (0.0565, 0.19, -0.17), part="light", mirror=True)
    k.box(L.paint, (0.05, 0.012, 0.07), (0.085, 0.2, -0.18), bevel=0.003, mirror=True)
    k.box(L.metal, (0.008, 0.03, 0.05), (0.072, 0.18, -0.18), mirror=True)
    red(k, (0.108, 0.208, -0.15), 0.005, mirror=True)
    for i in range(6):
        k.box(L.dark, (0.1, 0.006, 0.006), (0, 0.11 + i * 0.012, -0.065 - i * 0.002))
    # sensor masts: lattice main mast, whip antennas, dish, and an aft pole
    k.truss(L.metal, (0, 0.25, -0.16), (0, 0.4, -0.16), 0.016, 0.0024, bays=2)
    k.box(L.dark, (0.04, 0.012, 0.03), (0, 0.405, -0.16), bevel=0.003)
    k.rod(L.metal, (0, 0.41, -0.16), (0, 0.48, -0.16), 0.0025, 5)
    red(k, (0, 0.485, -0.16), 0.008)
    k.box(L.metal, (0.07, 0.006, 0.01), (0, 0.38, -0.16))
    k.box(L.dark, (0.012, 0.03, 0.012), (0.035, 0.395, -0.16), mirror=True)
    red(k, (0.035, 0.415, -0.16), 0.004, mirror=True)
    k.rod(L.metal, (0.03, 0.25, -0.12), (0.045, 0.36, -0.1), 0.0022, 5)
    k.rod(L.metal, (-0.03, 0.25, -0.12), (-0.04, 0.33, -0.1), 0.0022, 5)
    red(k, (0.045, 0.362, -0.1), 0.0045)
    k.dish(L.metal, 0.035, (-0.02, 0.255, -0.23), aim=(-0.2, 1, -0.6), depth=0.3, segs=10, rings=2, feed=False)
    k.rod(L.metal, (0.02, 0.1, -0.4), (0.02, 0.2, -0.4), 0.0035, 5)
    red(k, (0.02, 0.205, -0.4), 0.007)
    k.box(L.metal, (0.03, 0.004, 0.004), (0.02, 0.17, -0.4))
    # radiators and vents on the aft deck
    k.radiator((0.07, 0.09, -0.25), (0.05, 0.004, 0.1), fins=4, mirror=True)
    k.greebles((0, 0.09, -0.3), (1, 0, 0), (0, 0, 1), (0, 1, 0), 0.03, 0.05, 4, 0.014, 9)
    # drive block: armoured box with plate layers, four engines, red stern lights
    k.box(L.metal, (0.3, 0.16, 0.08), (0, 0, -0.44), bevel=0.01)
    k.box(L.accent, (0.31, 0.02, 0.06), (0, 0.06, -0.44))
    k.box(L.paint, (0.26, 0.012, 0.07), (0, 0.082, -0.44), bevel=0.003)
    k.box(L.paint, (0.012, 0.11, 0.07), (0.153, 0.0, -0.44), bevel=0.003, mirror=True)
    for x, y in ((0.08, 0.035), (0.08, -0.04)):
        k.engine(0.05, (x, y, -0.48), 0.07, mirror=True, collar_mat=L.accent, segs=12)
    red(k, (0.16, 0.0, -0.42), 0.008, mirror=True)
    red(k, (0.0, 0.09, -0.47), 0.006)
    red(k, (0.15, 0.0, 0.2), 0.007, mirror=True)
    red(k, (0.0, -0.075, 0.62), 0.006)


# ================================================================= wreckers

def build_wreckers(k):
    """Breaking-yard tug (close-range kinetic brawler): a squat blunt hull welded up from cut-up sections of
    other ships, two hydraulic grapple arms with shear-blade claws open at the bow, a cutting head on a top
    boom, short heavy kinetic cannon under the bow, winch drum and salvage crane aft, oversized twin drive."""
    L = k.L
    rng = random.Random(11)

    def red(k_, pos, r, mirror=False):   # cheap 20-tri lights
        k_.ico(L.light_red, r, pos, 0, "light", mirror)
    # hull: broad blunt rust-brown box, stepped where two hull sections were joined
    k.loft(L.paint, [(0.3, 0.1, 0.07, -0.08, 0.4), (0.22, 0.14, 0.1, -0.1, 0.4), (-0.05, 0.15, 0.11, -0.11, 0.4),
                     (-0.1, 0.13, 0.09, -0.1, 0.4), (-0.3, 0.14, 0.1, -0.1, 0.4), (-0.38, 0.12, 0.08, -0.09, 0.4)])
    k.ribs(L.accent, -0.32, 0.18, 4, 0.15, 0.11, -0.11, t=0.014, out=0.006)
    # cut-up hull plates from other ships bolted on as armour, mismatched and at odd angles
    for i in range(10):
        z = rng.uniform(-0.3, 0.22)
        side = rng.choice((1, -1))
        k.box(rng.choice((L.accent, L.metal, L.paint)), (0.012, rng.uniform(0.04, 0.09), rng.uniform(0.07, 0.14)),
              (side * (0.15 - abs(z + 0.05) * 0.04), rng.uniform(-0.04, 0.05), z),
              rot=(rng.uniform(-0.12, 0.12), 0, side * rng.uniform(-0.1, 0.1)), bevel=0.002)
    for i in range(6):
        z = rng.uniform(-0.3, 0.12)
        k.box(rng.choice((L.metal, L.accent)), (rng.uniform(0.05, 0.1), 0.01, rng.uniform(0.06, 0.12)),
              (rng.uniform(-0.07, 0.07), 0.108, z), rot=(0, rng.uniform(-0.35, 0.35), 0), bevel=0.002)
    # armoured ram face with a red light strip, and red floodlights either side
    k.box(L.accent, (0.2, 0.15, 0.02), (0, -0.005, 0.305), bevel=0.004)
    k.box(L.light_red, (0.08, 0.006, 0.004), (0, 0.045, 0.317), part="light")
    k.light("red", (0.085, 0.085, 0.27), 0.009, mirror=True)
    # grapple arms: shoulder, upper arm, elbow, forearm, two shear-blade fingers each, hydraulic rams
    k.cyl(L.dark, 0.036, 0.036, 0.05, (0.12, -0.01, 0.26), segs=10, axis="x", mirror=True)
    k.beam(L.metal, (0.13, -0.01, 0.27), (0.2, -0.01, 0.45), 0.034, bevel=0.004, mirror=True)
    k.cyl(L.dark, 0.028, 0.028, 0.046, (0.2, -0.01, 0.45), segs=10, axis="x", mirror=True)
    k.beam(L.metal, (0.2, -0.01, 0.45), (0.15, -0.01, 0.6), 0.028, bevel=0.003, mirror=True)
    for y in (0.03, -0.05):
        k.beam(L.accent, (0.15, y, 0.6), (0.08, y, 0.665), 0.01, 0.026, bevel=0.002, mirror=True)
        k.beam(L.dark, (0.08, y, 0.665), (0.045, y, 0.63), 0.008, 0.02, mirror=True)
    k.rod(L.metal, (0.1, 0.04, 0.3), (0.19, 0.03, 0.43), 0.009, 6, mirror=True)
    k.rod(L.dark, (0.19, 0.03, 0.43), (0.17, 0.025, 0.52), 0.005, 6, mirror=True)
    red(k, (0.222, -0.01, 0.45), 0.006, mirror=True)
    # cutting head on a top boom: hub, toothed disc, guard
    k.beam(L.metal, (0, 0.1, 0.12), (0, 0.13, 0.42), 0.03, bevel=0.004)
    k.cyl(L.metal, 0.02, 0.02, 0.04, (0, 0.13, 0.44), segs=8)
    k.cyl(L.dark, 0.055, 0.055, 0.01, (0, 0.13, 0.465), segs=12)
    for i in range(8):
        a = i * PI / 4
        k.box(L.accent, (0.012, 0.014, 0.008), (math.sin(a) * 0.058, 0.13 + math.cos(a) * 0.058, 0.465),
              rot=(0, 0, -a), bevel=0.001)
    k.box(L.accent, (0.07, 0.012, 0.05), (0, 0.19, 0.44), bevel=0.003)
    # short heavy kinetic cannon under the bow
    k.box(L.metal, (0.05, 0.05, 0.1), (0.06, -0.07, 0.25), bevel=0.005, mirror=True)
    k.cyl(L.dark, 0.02, 0.018, 0.2, (0.06, -0.075, 0.37), segs=8, mirror=True, caps=False)
    k.cyl(L.accent, 0.027, 0.027, 0.03, (0.06, -0.075, 0.45), segs=8, mirror=True)
    # winch drum on an A-frame, cable forward to the boom, and a salvage crane with a hook
    k.cyl(L.metal, 0.045, 0.045, 0.18, (0, 0.145, -0.12), segs=10, axis="x")
    k.cyl(L.accent, 0.056, 0.056, 0.01, (0.09, 0.145, -0.12), segs=10, axis="x", mirror=True)
    k.box(L.metal, (0.015, 0.07, 0.03), (0.1, 0.12, -0.12), mirror=True)
    k.rod(L.dark, (0, 0.19, -0.12), (0, 0.15, 0.3), 0.004, 4)
    k.beam(L.metal, (-0.06, 0.1, -0.22), (-0.09, 0.3, -0.06), 0.024, bevel=0.003)
    k.rod(L.dark, (-0.09, 0.3, -0.06), (-0.09, 0.22, -0.03), 0.003, 4)
    k.box(L.accent, (0.012, 0.03, 0.02), (-0.09, 0.205, -0.03), rot=(0.4, 0, 0), bevel=0.002)
    red(k, (-0.09, 0.31, -0.06), 0.007)
    red(k, (0.1, 0.16, -0.12), 0.005, mirror=True)
    # antenna, vents
    k.rod(L.metal, (0.06, 0.1, -0.3), (0.07, 0.23, -0.3), 0.003, 4)
    red(k, (0.07, 0.235, -0.3), 0.005)
    k.greebles((0, 0.11, -0.22), (1, 0, 0), (0, 0, 1), (0, 1, 0), 0.04, 0.05, 4, 0.012, 13)
    # oversized twin drive on an armoured block, red stern lights
    k.box(L.metal, (0.26, 0.17, 0.1), (0, 0, -0.42), bevel=0.01)
    k.box(L.accent, (0.27, 0.02, 0.06), (0, 0.07, -0.42))
    for x in (0.075,):
        k.engine(0.065, (x, 0, -0.47), 0.09, mirror=True, collar_mat=L.accent, segs=12)
    k.engine(0.03, (0, -0.065, -0.47), 0.045, collar_mat=L.accent, segs=10)
    red(k, (0.14, 0.065, -0.44), 0.007, mirror=True)
    red(k, (0.155, -0.05, 0.0), 0.007, mirror=True)
    red(k, (0.0, -0.085, 0.2), 0.006)


# =============================================================== minelayers

def build_minelayers(k):
    """Slow mine-laying platform (long-range explosive): long low drab hull, two flank dispenser racks of
    mines on lattice frames, an open ordnance bay with twin drop chutes at the stern, a long-range spotter
    dish on a mast, radiators, slow twin drive."""
    L = k.L

    def red(k_, pos, r, mirror=False, mat=None):
        k_.ico(mat or L.light_red, r, pos, 0, "light", mirror)
    # hull: long, low, flat
    k.loft(L.paint, [(0.5, 0.02, 0.02, -0.02, 0.4), (0.42, 0.07, 0.045, -0.045, 0.4), (0.2, 0.09, 0.055, -0.055, 0.4),
                     (-0.25, 0.09, 0.055, -0.055, 0.4), (-0.4, 0.08, 0.05, -0.05, 0.4),
                     (-0.46, 0.07, 0.045, -0.045, 0.4)])
    k.box(L.accent, (0.12, 0.01, 0.6), (0, 0.058, -0.02), bevel=0.003)
    k.box(L.accent, (0.1, 0.01, 0.5), (0, -0.058, -0.05), bevel=0.003)
    k.ribs(L.accent, -0.35, 0.3, 5, 0.09, 0.055, -0.055, t=0.012, out=0.005)
    for z, w in ((0.1, 0.07), (-0.12, 0.05), (-0.3, 0.06)):
        k.box(L.metal, (w, 0.008, 0.06), (0.03 if z > -0.2 else -0.03, 0.065, z), bevel=0.002)
    # flank dispenser racks: lattice frames standing off the hull on struts, thin guard rails
    k.truss(L.metal, (0.15, 0.0, 0.32), (0.15, 0.0, -0.3), 0.05, 0.005, mirror=True, bays=6)
    for z in (0.3, 0.02, -0.28):
        k.box(L.metal, (0.045, 0.012, 0.02), (0.112, 0.0, z), mirror=True)
    for y in (0.045, -0.045):
        k.box(L.accent, (0.006, 0.006, 0.64), (0.2, y, 0.01), mirror=True)
    # mines racked outboard in two rows: dark spheres, each with one dim red beacon
    for i in range(8):
        z = 0.27 - i * 0.078
        for y in (0.03, -0.03):
            k.ico(L.dark, 0.017, (0.185, y, z), 0, "hull", True)
            red(k, (0.201, y + 0.004, z), 0.0045, True, L.light_red_soft)
    red(k, (0.15, 0.0, 0.335), 0.006, mirror=True)
    red(k, (0.15, 0.0, -0.315), 0.006, mirror=True)
    # forward bridge block with a red viewing slit, spotter dish on a mast
    k.box(L.paint, (0.1, 0.04, 0.1), (0, 0.075, 0.28), bevel=0.004)
    k.box(L.metal, (0.07, 0.03, 0.07), (0, 0.11, 0.26), bevel=0.003)
    k.box(L.light_red, (0.05, 0.005, 0.004), (0, 0.112, 0.296), part="light")
    k.rod(L.metal, (0, 0.125, 0.18), (0, 0.2, 0.18), 0.004, 5)
    k.dish(L.metal, 0.05, (0, 0.2, 0.18), aim=(0, 0.6, 0.8), depth=0.3, segs=12, rings=2, feed=False)
    red(k, (0, 0.21, 0.15), 0.005)
    k.rod(L.metal, (0, 0.058, -0.32), (0, 0.17, -0.32), 0.003, 4)
    red(k, (0, 0.175, -0.32), 0.006)
    k.radiator((0.05, 0.065, -0.17), (0.04, 0.004, 0.12), fins=4, mirror=True)
    # stern: drive block above, open ordnance bay below with two drop chutes and a mine at each mouth
    k.box(L.metal, (0.16, 0.05, 0.08), (0, 0.04, -0.44), bevel=0.005)
    k.box(L.accent, (0.14, 0.006, 0.09), (0, -0.002, -0.44))
    k.box(L.dark, (0.12, 0.045, 0.08), (0, -0.027, -0.445))
    k.box(L.metal, (0.008, 0.05, 0.08), (0.064, -0.027, -0.445), mirror=True)
    k.cyl(L.metal, 0.024, 0.024, 0.1, (0.038, -0.027, -0.5), segs=10, mirror=True, caps=False)
    k.ico(L.dark, 0.017, (0.038, -0.027, -0.54), 0, "hull", True)
    red(k, (0.038, -0.027, -0.558), 0.0045, True, L.light_red_soft)
    for x in (0.045,):
        k.engine(0.04, (x, 0.04, -0.48), 0.06, mirror=True, collar_mat=L.accent, segs=12)
    red(k, (0.085, 0.05, -0.46), 0.006, mirror=True)
    red(k, (0.0, 0.025, 0.5), 0.005)
    red(k, (0.0, -0.06, 0.35), 0.005)


BUILDERS = {"hostile-raider": build_raider, "hostile-sentry": build_sentry, "hostile-gunline": build_gunline,
            "hostile-wreckers": build_wreckers, "hostile-minelayers": build_minelayers}


def look(hid):
    if hid == "hostile-wreckers":
        return S.Look("common", "Syndic", seed=304, density=0.5 * 6.0, tex=512, paint="#6a4a38", accent="#3d4146",
                      metal="#2f3337", patch_cols=["#7a5a44", "#4a4c50", "#5c3a2a", "#8a6a4a"], trim=("#8a4a30", 0.5))
    if hid == "hostile-minelayers":
        return S.Look("uncommon", "Syndic", seed=305, density=0.5 * 7.0, tex=512, paint="#5c6049", accent="#3f4538",
                      metal="#2f3331", patch_cols=["#656a53", "#4e5345", "#6a6650"], trim=("#7a5a3a", 0.5))
    if hid == "hostile-sentry":
        return S.Look("rare", "Ketch Drive Works", seed=301, density=0.5 * 5.0, tex=512, paint="#c9cdd2",
                      accent="#3a3f45", metal="#2c3036", engine="#ff8a5a")
    if hid == "hostile-raider":
        return S.Look("common", "Syndic", seed=302, density=0.5 * 4.6, tex=512, paint="#6e4a36", accent="#3d4146",
                      metal="#2f3337", patch_cols=["#7a5a44", "#4a4c50", "#5c3a2a", "#8a6a4a"], trim=("#8a4a30", 0.5))
    return S.Look("uncommon", "Syndic", seed=303, density=0.5 * 8.0, tex=512, paint="#4e4f52", accent="#7a3e26",
                  metal="#2c2f33", patch_cols=["#5a5c60", "#6e4a36"], trim=("#8a4a30", 0.45))


def main():
    a = S.args()
    ids = a["only"] or list(BUILDERS)
    for hid in ids:
        S.reset_scene()
        k = S.Kit(look(hid))
        BUILDERS[hid](k)
        k.scale = WORLD_LEN[hid]
        objs = S.finalize(k)
        S.log(f"{hid}: {S.tri_count(objs)} tris")
        if not a["noexport"]:
            S.export_glb(objs, hid)
        if a["render"] != "none":
            S.add_plumes(k, 1.0, color=(1.0, 0.55, 0.35))
            out = a["out"] or os.path.join(os.path.dirname(__file__), "_preview")
            os.makedirs(out, exist_ok=True)
            res = a["res"] or 1280
            S.frame_and_render(objs, os.path.join(out, hid + ".png"), (res, res * 9 // 16), a["samples"] or 24)


main()

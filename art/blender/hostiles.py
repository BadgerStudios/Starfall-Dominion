"""
Hostile craft: hostile-raider, hostile-sentry, hostile-gunline.

    blender -b -t 8 --python art/blender/hostiles.py -- [--only hostile-raider] [--render none|preview]

Authored at ~1 unit and exported in WORLD units (kit.scale) so they drop in
1:1 for the picket craft in src/render/systemView.ts ensurePickets() (a 4.6
unit dart): raider 4.6 long, sentry 5, gunline 8. Bow +Z, up +Y.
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
WORLD_LEN = {"hostile-raider": 4.6, "hostile-sentry": 5.0, "hostile-gunline": 8.0}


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

def build_gunline(k):
    """Heavy armoured line ship: slab armour, three turrets, broad drive block."""
    L = k.L
    k.loft(L.metal, [(0.6, 0.012, 0.02, -0.05, 0.4), (0.5, 0.06, 0.05, -0.065, 0.4), (0.3, 0.11, 0.075, -0.075, 0.35),
                     (0.1, 0.13, 0.08, -0.08, 0.35), (-0.3, 0.14, 0.08, -0.08, 0.35), (-0.42, 0.12, 0.07, -0.07, 0.4)])
    # armoured ram prow and keel
    k.loft(L.accent, [(0.64, 0.006, -0.03, -0.07, 0.3), (0.5, 0.05, -0.02, -0.09, 0.3), (0.2, 0.08, -0.03, -0.1, 0.3),
                      (-0.38, 0.08, -0.03, -0.1, 0.3)])
    for z in (0.36, 0.2, 0.04, -0.12, -0.28):
        k.box(L.paint, (0.17, 0.012, 0.1), (0, -0.104, z), bevel=0.003)
    # armour slabs stepped along the flanks
    for i in range(5):
        z = 0.32 - i * 0.16
        hw = min(0.14, 0.06 + (0.5 - z) * 0.12)
        k.box(L.paint, (0.022, 0.12, 0.15), (hw + 0.008, 0.0, z), rot=(0, 0, 0.12), bevel=0.006, mirror=True)
        k.box(L.accent, (0.024, 0.012, 0.15), (hw + 0.012, 0.06, z), rot=(0, 0, 0.12), mirror=True)
    k.slab(L.paint, [(0.015, 0.56), (0.08, 0.42), (0.125, 0.05), (0.13, -0.35), (0.04, -0.38)], 0.02, y=0.085,
           bevel=0.006, taper=0.9)
    # superstructure
    k.loft(L.metal, [(-0.05, 0.05, 0.1, 0.09, 0.4), (-0.08, 0.06, 0.19, 0.09, 0.4), (-0.24, 0.06, 0.19, 0.09, 0.4),
                     (-0.26, 0.05, 0.16, 0.09, 0.4)])
    k.box(L.light_red, (0.09, 0.008, 0.004), (0, 0.17, -0.073), part="light")
    k.box(L.paint, (0.14, 0.02, 0.12), (0, 0.2, -0.17), bevel=0.006)
    k.rod(L.metal, (0.02, 0.2, -0.2), (0.02, 0.32, -0.2), 0.004, 4)
    red(k, (0.02, 0.325, -0.2), 0.008)
    # turrets
    for z, r in ((0.3, 0.05), (0.14, 0.045)):
        k.turret(r, (0, 0.095, z), barrels=3, blen=0.2, mat=L.metal)
    k.turret(0.04, (0, 0.095, -0.34), barrels=2, blen=0.14, mat=L.metal, yaw=PI)
    # side batteries
    for z in (0.15, 0.0, -0.15):
        k.cyl(L.dark, 0.008, 0.008, 0.06, (0.17, -0.03, z + 0.03), segs=6, mirror=True)
    # drive block
    k.box(L.metal, (0.3, 0.16, 0.08), (0, 0, -0.44), bevel=0.01)
    k.box(L.accent, (0.31, 0.02, 0.06), (0, 0.06, -0.44))
    for x, y in ((0.08, 0.035), (0.08, -0.04)):
        k.engine(0.05, (x, y, -0.48), 0.07, mirror=True, collar_mat=L.accent)
    red(k, (0.16, 0.0, -0.42), 0.008, mirror=True)
    red(k, (0.15, 0.0, 0.2), 0.007, mirror=True)
    k.greebles((0, 0.095, -0.3), (1, 0, 0), (0, 0, 1), (0, 1, 0), 0.1, 0.04, 6, 0.015, 9)


BUILDERS = {"hostile-raider": build_raider, "hostile-sentry": build_sentry, "hostile-gunline": build_gunline}


def look(hid):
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

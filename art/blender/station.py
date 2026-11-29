"""
Tallow Station, as separate pieces the game shows by module level.

    blender -b -t 8 --python art/blender/station.py -- [--only core,reactor] [--render none|preview|final]

World units, Y up, same frame as src/render/scenery.ts buildStation(): hub on
the Y axis at the origin (radius 1.7, 7.5 tall = command level 1), habitat
ring radius 7 at y = -0.4. Every piece is positioned in that shared frame, so
the game adds each GLB at the station origin without offsets.

  station-core        hub, docking arms, beacon, and the node "spin" (habitat
                      ring + spokes + bearing collar) that the game rotates
                      about +Y. Lights riding the ring are "light_spin", a
                      child of "spin".
  station-<module>    one piece per STATION_MODULES key in src/content/world.ts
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
HUB_R = 1.7
HUB_H = 7.5
RING_R = 7.0
RING_Y = -0.4


def polar(r, ang, y):
    return (r * math.cos(ang), y, r * math.sin(ang))


def tangent_matrix(r, ang, y):
    """Local Z along the ring tangent, local Y up, at polar position."""
    p = Vector(polar(r, ang, y))
    t = Vector((-math.sin(ang), 0, math.cos(ang)))
    q = t.to_track_quat("Z", "Y")
    return Matrix.Translation(p) @ q.to_matrix().to_4x4()


def hub_truss(k, ang, y_hub, end, w=0.45, bar=0.05):
    start = Vector(polar(HUB_R - 0.05, ang, y_hub))
    k.truss(k.L.metal, start, end, w, bar)


# ===================================================================== core

def build_core(k):
    L = k.L
    h = HUB_H / 2
    prof = [(0, -h - 0.85), (1.05, -h - 0.85), (1.75, -h - 0.15), (1.75, -h + 0.15), (1.62, -h + 0.25),
            (1.62, h - 0.25), (1.75, h - 0.15), (1.75, h + 0.15), (1.05, h + 0.85), (0, h + 0.85)]
    k.lathe(L.paint, prof, axis="y", segs=32)
    # stacked rib bands and window bands
    for y in (-2.6, -1.4, 0.8, 2.0, 3.0):
        k.cyl(L.metal, 1.68, 1.68, 0.14, (0, y, 0), segs=32, axis="y")
    for y in (-2.0, 1.4, 2.5):
        k.cyl(L.window, 1.64, 1.64, 0.22, (0, y, 0), segs=32, axis="y")
    for i in range(8):
        a = i * PI / 4 + 0.2
        k.box(L.accent, (0.5, 1.0, 0.08), polar(1.64, a, -3.0), rot=(0, -a + PI / 2, 0), bevel=0.02)
    # hub caps detail and beacon mast
    k.cyl(L.metal, 0.6, 0.75, 0.35, (0, h + 1.0, 0), segs=20, axis="y", bevel=0.04)
    k.cyl(L.metal, 0.5, 0.65, 0.35, (0, -h - 1.0, 0), segs=20, axis="y", bevel=0.04)
    k.rod(L.metal, (0.4, h + 1.1, 0.2), (0.45, h + 2.6, 0.25), 0.04, 5)
    k.ico(L.light_white, 0.16, (0.45, h + 2.65, 0.25), 1, "light")
    k.rod(L.metal, (-0.35, h + 1.1, -0.3), (-0.4, h + 2.0, -0.35), 0.03, 5)
    k.ico(L.light_red, 0.1, (-0.4, h + 2.02, -0.35), 1, "light")
    # docking arms (static), above the spinning ring
    for ang in (math.radians(35), math.radians(145), math.radians(255)):
        y = 2.6
        tip = Vector(polar(10.6, ang, y))
        hub_truss(k, ang, y, tip, 0.5, 0.055)
        k.box(L.paint, (0.9, 0.9, 1.0), matrix=tangent_matrix(HUB_R + 0.3, ang, y) @ Matrix.Rotation(PI / 2, 4, "Y"),
              bevel=0.06)
        # docking collar facing outward
        m = Matrix.Translation(tip) @ Vector((math.cos(ang), 0, math.sin(ang))).to_track_quat("Z", "Y").to_matrix().to_4x4()
        k.cyl(L.paint, 0.55, 0.55, 0.6, matrix=m, segs=20, bevel=0.04)
        k.cyl(L.metal, 0.66, 0.66, 0.14, matrix=m @ Matrix.Translation((0, 0, 0.3)), segs=20)
        k.cyl(L.dark, 0.4, 0.4, 0.1, matrix=m @ Matrix.Translation((0, 0, 0.36)), segs=16)
        k.hazard_strip((1.2, 0.06, 0.12), tuple(m @ Vector((0, 0.62, 0.3))), rot=(0, -ang + PI / 2, 0))
        for side in (-1, 1):
            k.flood(tuple(m @ Vector((side * 0.7, 0.3, 0.1))), (math.cos(ang), 0.15, math.sin(ang)), 0.12)
        k.ico(L.light_nav, 0.09, tuple(m @ Vector((0, 0.75, 0.25))), 1, "light")
        for t in (0.35, 0.6, 0.85):
            p = Vector(polar(HUB_R, ang, y)).lerp(tip, t) + Vector((0, 0.32, 0))
            k.ico(L.light_work, 0.07, tuple(p), 1, "light")
        # berthing clamp cradle under the arm end
        for side in (-1, 1):
            off = Vector((-math.sin(ang), 0, math.cos(ang))) * side * 0.6
            k.beam(L.metal, tip - Vector((math.cos(ang), 0, math.sin(ang))) * 1.6 + off,
                   tip - Vector((math.cos(ang), 0, math.sin(ang))) * 0.6 + off + Vector((0, -0.7, 0)), 0.12, 0.12)
    # spinning part: bearing collar, spokes and the habitat ring
    sp = "spin"
    k.torus(L.metal, 1.95, 0.32, (0, RING_Y, 0), (PI / 2, 0, 0), seg=32, segr=8, part=sp)
    k.torus(L.accent, 1.98, 0.12, (0, RING_Y + 0.33, 0), (PI / 2, 0, 0), seg=32, segr=6, part=sp)
    k.torus(L.paint, RING_R, 0.7, (0, RING_Y, 0), (PI / 2, 0, 0), seg=72, segr=12, part=sp, scale_r=(1.0, 0.85))
    for i in range(24):
        ang = i * 2 * PI / 24
        m = tangent_matrix(RING_R, ang, RING_Y)
        k.cyl(L.metal, 0.75, 0.75, 0.16, matrix=m, segs=12, part=sp)
        k.box(L.window, (0.03, 0.16, 0.9), matrix=m @ Matrix.Translation((0.715, 0.05, 0.4)), part=sp)
        k.box(L.window, (0.03, 0.12, 0.6), matrix=m @ Matrix.Translation((-0.70, 0.0, 0.45)), part=sp)
        if i % 3 == 0:
            k.box(L.accent, (0.9, 0.12, 0.9), matrix=m @ Matrix.Translation((0, 0.62, 0.45)), part=sp, bevel=0.03)
        if i % 2 == 0:
            k.ico(L.light_work, 0.06, tuple(m @ Vector((0, 0.64, 0.0))), 1, "light_spin")
        if i % 6 == 0:
            k.ico(L.light_nav, 0.07, tuple(m @ Vector((0.8, 0.0, 0.0))), 1, "light_spin")
    k.part("light_spin", parent=sp)
    for i in range(4):
        ang = i * PI / 2 + PI / 4
        k.truss(L.metal, polar(2.2, ang, RING_Y), polar(RING_R - 0.6, ang, RING_Y), 0.4, 0.045, part=sp)
        ang2 = ang + PI / 4
        k.rod(L.paint, polar(2.2, ang2, RING_Y), polar(RING_R - 0.6, ang2, RING_Y), 0.16, 8, part=sp)
        k.cyl(L.metal, 0.3, 0.3, 0.6, matrix=Matrix.Translation(polar(4.5, ang2, RING_Y)) @
              Vector((math.cos(ang2), 0, math.sin(ang2))).to_track_quat("Z", "Y").to_matrix().to_4x4(), segs=10,
              part=sp)
    k.greebles((0, -HUB_H / 2 - 0.86, 0), (1, 0, 0), (0, 0, 1), (0, -1, 0), 0.7, 0.7, 8, 0.12, 71)


# ================================================================== modules

def build_command(k):
    """Command deck: a windowed collar on the hub crown with traffic-control masts."""
    L = k.L
    y = HUB_H / 2 + 0.7
    k.lathe(L.paint, [(0, y - 0.2), (2.6, y - 0.2), (3.3, y + 0.3), (3.3, y + 0.6), (2.7, y + 1.0), (0, y + 1.0)],
            axis="y", segs=36)
    k.cyl(L.window, 3.31, 3.31, 0.2, (0, y + 0.45, 0), segs=36, axis="y")
    k.cyl(L.metal, 3.36, 3.36, 0.06, (0, y + 0.3, 0), segs=36, axis="y")
    k.cyl(L.accent, 2.0, 2.4, 0.4, (0, y + 1.15, 0), segs=28, axis="y", bevel=0.04)
    for i in range(6):
        a = i * PI / 3
        k.box(L.metal, (0.5, 0.5, 0.6), polar(3.0, a, y - 0.35), rot=(0, -a, 0), bevel=0.05)
        k.ico(L.light_work, 0.07, polar(3.36, a + 0.2, y + 0.6), 1, "light")
    for a, hgt in ((0.6, 3.0), (2.5, 2.2), (4.4, 2.6)):
        base = Vector(polar(2.2, a, y + 1.0))
        k.truss(L.metal, base, base + Vector((0, hgt, 0)), 0.22, 0.03)
        k.ico(L.light_red, 0.09, tuple(base + Vector((0, hgt + 0.1, 0))), 1, "light")
        k.box(L.paint, (0.5, 0.35, 0.08), tuple(base + Vector((0, hgt * 0.7, 0.15))), bevel=0.02)


def build_reactor(k):
    """Fusion plant hanging below the hub: core column, four coils, radiator wings."""
    L = k.L
    top = -HUB_H / 2 - 1.1
    bot = top - 6.2
    k.cyl(L.metal, 0.7, 0.7, top - bot, (0, (top + bot) / 2, 0), segs=20, axis="y")
    for i in range(4):
        y = top - 1.0 - i * 1.4
        k.torus(L.dark, 1.25, 0.34, (0, y, 0), (PI / 2, 0, 0), seg=32, segr=10)
        if i != 2:  # one coil is a cold replacement off a derelict
            k.torus(L.light_cyan_soft, 1.25, 0.34, (0, y, 0), (PI / 2, 0, 0), seg=32, segr=8, part="light",
                    scale_r=(1.12, 0.28))
        for j in range(8):
            a = j * PI / 4 + i * 0.2
            k.box(L.accent if i == 2 else L.paint, (0.3, 0.75, 0.3), polar(1.25, a, y), rot=(0, -a, 0), bevel=0.04)
    # bracing cage
    for j in range(4):
        a = j * PI / 2 + PI / 4
        k.beam(L.metal, polar(1.75, a, top + 0.3), polar(1.75, a, bot + 0.3), 0.12, 0.12)
        k.beam(L.metal, polar(0.6, a, top + 0.3), polar(1.75, a, top + 0.3), 0.12, 0.12)
    # radiator wings
    for j in range(4):
        a = j * PI / 2
        c, s = math.cos(a), math.sin(a)
        mid = Vector(polar(4.2, a, (top + bot) / 2 - 0.4))
        k.truss(L.metal, polar(0.7, a, (top + bot) / 2 - 0.4), polar(2.4, a, (top + bot) / 2 - 0.4), 0.3, 0.035)
        m = Matrix.Translation(mid) @ Matrix.Rotation(-a, 4, "Y")
        k.box(L.dark, (3.6, 4.4, 0.05), matrix=m)
        for f in range(9):
            k.box(L.metal, (0.08, 4.4, 0.12), matrix=m @ Matrix.Translation((-1.7 + f * 0.425, 0, 0)))
        k.box(L.trim, (3.7, 0.1, 0.14), matrix=m @ Matrix.Translation((0, 2.2, 0)))
        k.box(L.trim, (3.7, 0.1, 0.14), matrix=m @ Matrix.Translation((0, -2.2, 0)))
    k.cyl(L.paint, 0.9, 0.5, 0.8, (0, bot - 0.3, 0), segs=20, axis="y", bevel=0.05)
    k.ico(L.light_red, 0.12, (0, bot - 0.8, 0), 1, "light")


def build_shipyard(k):
    """One covered slip and an open frame with a hull skeleton on the ways."""
    L = k.L
    cx, cy, cz = -15.0, -2.2, 3.0
    hub_truss(k, PI - 0.2, -2.6, Vector((cx + 1.2, cy - 0.4, cz - 0.6)), 0.5, 0.05)
    k.box(L.metal, (0.6, 0.6, 14.0), (cx, cy, cz), bevel=0.05)
    k.box(L.light_work, (0.16, 0.08, 12.0), (cx, cy + 0.34, cz), part="light")
    # covered slip (half shell) on the bow end
    for side in (1, -1):
        k.box(L.paint, (0.12, 3.0, 5.0), (cx + side * 2.0, cy + 1.6, cz + 4.2), bevel=0.03)
    k.box(L.paint, (4.2, 0.12, 5.0), (cx, cy + 3.1, cz + 4.2), bevel=0.03)
    for i in range(6):
        k.box(L.metal, (4.4, 0.2, 0.18), (cx, cy + 3.2, cz + 2.0 + i * 0.88), bevel=0.02)
    k.box(L.window, (0.03, 0.3, 4.0), (cx + 2.07, cy + 2.6, cz + 4.2))
    # open frame: square gantries
    for f in range(4):
        z = cz - 5.6 + f * 2.2
        for side in (1, -1):
            k.box(L.dark, (0.18, 3.6, 0.18), (cx + side * 2.0, cy + 1.5, z), bevel=0.02)
        k.box(L.dark, (4.2, 0.18, 0.18), (cx, cy + 3.3, z), bevel=0.02)
        k.hazard_strip((0.2, 0.5, 0.2), (cx + 2.0, cy + 0.2, z))
        k.flood((cx + 1.8, cy + 3.2, z), (-0.5, -1, 0.2), 0.14)
        k.flood((cx - 1.8, cy + 3.2, z), (0.5, -1, -0.2), 0.14)
    # hull skeleton on the ways (keel + ribs)
    k.box(L.metal, (0.25, 0.25, 7.0), (cx, cy + 1.3, cz - 2.0), bevel=0.03)
    for i in range(8):
        z = cz - 5.2 + i * 0.85
        r = 0.9 + 0.25 * math.sin(i / 7 * PI)
        k.torus(L.metal, r, 0.05, (cx, cy + 1.4, z), seg=16, segr=4, arc=(-0.3, PI + 0.3))
    k.box(L.paint, (1.6, 0.06, 2.2), (cx, cy + 2.35, cz + 0.2), rot=(0, 0, 0.1), bevel=0.02)
    # crane trolley on the top rail
    k.box(L.accent, (1.0, 0.5, 0.8), (cx, cy + 3.6, cz - 1.0), bevel=0.04)
    k.rod(L.metal, (cx, cy + 3.4, cz - 1.0), (cx, cy + 2.4, cz - 1.0), 0.03, 4)
    k.ico(L.light_nav, 0.09, (cx, cy - 0.35, cz + 7.0), 1, "light")
    k.ico(L.light_nav, 0.09, (cx, cy - 0.35, cz - 7.0), 1, "light")


def build_warehouse(k):
    """Four bays racked with containers on a frame off the hub."""
    L = k.L
    cx, cy, cz = 14.8, 4.4, -3.0
    hub_truss(k, -0.2, 3.3, Vector((cx - 2.0, cy - 0.6, cz + 0.4)), 0.5, 0.05)
    # rack frame
    for x in (-1.5, 1.5):
        for y in (-1.6, 1.6):
            k.beam(L.dark, (cx + x, cy + y, cz - 2.4), (cx + x, cy + y, cz + 2.4), 0.16, 0.16)
    for z in (-2.3, 0.0, 2.3):
        for y in (-1.6, 1.6):
            k.box(L.dark, (3.2, 0.16, 0.16), (cx, cy + y, z + cz))
        for x in (-1.5, 1.5):
            k.box(L.dark, (0.16, 3.4, 0.16), (cx + x, cy, z + cz))
    rng = random.Random(9)
    mats = [L.paint, L.accent, L.metal, L.paint, L.accent]
    for ix in (-0.7, 0.7):
        for iy in (-0.75, 0.75):
            for iz in (-1.15, 1.15):
                if rng.random() < 0.15:
                    continue
                m = rng.choice(mats)
                p = (cx + ix, cy + iy, cz + iz)
                k.box(m, (1.25, 1.35, 2.1), p, bevel=0.04)
                for r in range(5):
                    k.box(m, (1.29, 1.39, 0.05), (p[0], p[1], p[2] - 0.8 + r * 0.4))
    k.box(L.paint, (3.4, 0.25, 5.0), (cx, cy + 1.85, cz), bevel=0.04)
    k.hazard_strip((3.42, 0.08, 0.2), (cx, cy + 1.95, cz + 2.4))
    for x in (-1.5, 1.5):
        k.flood((cx + x, cy + 1.75, cz + 2.4), (0, -0.3, 1), 0.13)
    k.ico(L.light_nav, 0.09, (cx + 1.6, cy + 1.7, cz - 2.5), 1, "light")


def build_refinery(k):
    """Separator stacks, a crucible and a tailings line that empties downwell."""
    L = k.L
    cx, cy, cz = 5.0, 6.0, 11.0
    hub_truss(k, 1.15, 3.2, Vector((cx - 0.6, cy - 2.6, cz - 1.2)), 0.5, 0.05)
    k.box(L.metal, (6.0, 0.5, 2.6), (cx, cy - 2.6, cz), bevel=0.05)
    for i, x in enumerate((-2.0, 0.0, 2.0)):
        p = Vector((cx + x, cy, cz))
        k.lathe(L.metal if i != 1 else L.accent, [(0.85, -2.4), (0.85, -1.6), (0.6, -1.2), (0.6, 1.6), (0.45, 2.5),
                                                  (0.45, 2.6), (0.38, 2.6), (0.38, 2.0)],
                matrix=Matrix.Translation(p), axis="y", segs=16)
        for y in (-0.6, 0.4, 1.4):
            k.cyl(L.trim, 0.66, 0.66, 0.1, tuple(p + Vector((0, y, 0))), segs=16, axis="y")
        k.cyl(L.ore, 0.37, 0.37, 0.06, tuple(p + Vector((0, 2.3, 0))), segs=14, axis="y")
        k.ico(L.light_work, 0.07, tuple(p + Vector((0.62, 0.9, 0))), 1, "light")
    # crucible
    k.ico(L.paint, 1.0, (cx, cy - 1.2, cz + 2.2), 2, "hull")
    k.cyl(L.metal, 1.05, 1.05, 0.2, (cx, cy - 1.2, cz + 2.2), segs=24, axis="y")
    k.cyl(L.ore, 0.4, 0.4, 0.05, (cx, cy - 0.22, cz + 2.2), segs=14, axis="y")
    # pipes between stacks and crucible, tailings line heading downwell
    for x in (-2.0, 0.0, 2.0):
        k.rod(L.metal, (cx + x, cy - 1.4, cz + 0.5), (cx, cy - 1.0, cz + 1.6), 0.1, 6)
    k.rod(L.accent, (cx + 2.6, cy - 2.8, cz), (cx + 3.8, cy - 8.0, cz + 1.4), 0.16, 8)
    k.cyl(L.metal, 0.3, 0.2, 0.5, (cx + 3.85, cy - 8.2, cz + 1.45), segs=10, axis="y")
    k.ico(L.light_red, 0.08, (cx + 3.85, cy - 8.5, cz + 1.45), 1, "light")
    k.flood((cx - 3.0, cy - 2.3, cz + 1.2), (0.6, 0.6, 0.3), 0.14)


def build_fabricator(k):
    """Press hall with three presses, a welding gantry and a lit control room."""
    L = k.L
    cx, cy, cz = 4.0, -3.4, -12.5
    hub_truss(k, -1.25, -2.8, Vector((cx - 0.4, cy + 0.6, cz + 2.2)), 0.5, 0.05)
    k.box(L.paint, (5.0, 2.2, 4.0), (cx, cy, cz), bevel=0.08)
    k.box(L.accent, (5.1, 0.4, 4.1), (cx, cy - 0.9, cz), bevel=0.04)
    k.box(L.window, (4.0, 0.3, 0.03), (cx, cy + 0.6, cz + 2.01))
    for i in range(3):
        x = cx - 1.6 + i * 1.6
        k.box(L.metal, (1.1, 1.4, 1.1), (x, cy + 1.8, cz - 0.6), bevel=0.06)
        k.box(L.dark, (0.6, 0.8, 0.6), (x, cy + 2.8, cz - 0.6), bevel=0.04)
        k.cyl(L.trim, 0.12, 0.12, 0.8, (x, cy + 3.5, cz - 0.6), segs=8, axis="y")
    # welding gantry over the open end
    for side in (-1, 1):
        k.beam(L.dark, (cx + side * 2.4, cy + 1.1, cz + 1.2), (cx + side * 2.4, cy + 4.2, cz + 1.2), 0.18, 0.18)
    k.box(L.dark, (5.0, 0.2, 0.2), (cx, cy + 4.2, cz + 1.2))
    k.box(L.accent, (0.6, 0.4, 0.5), (cx + 0.6, cy + 3.95, cz + 1.2), bevel=0.03)
    k.rod(L.metal, (cx + 0.6, cy + 3.8, cz + 1.2), (cx + 0.6, cy + 2.6, cz + 1.4), 0.05, 5)
    k.ico(L.light_white, 0.08, (cx + 0.6, cy + 2.55, cz + 1.42), 1, "light")
    k.hazard_strip((5.0, 0.08, 0.22), (cx, cy + 4.32, cz + 1.2))
    k.greebles((cx, cy - 1.1, cz), (1, 0, 0), (0, 0, 1), (0, -1, 0), 2.3, 1.8, 10, 0.3, 81)
    k.flood((cx - 2.4, cy + 4.0, cz + 1.2), (0.5, -1, 0.1), 0.14)
    k.ico(L.light_nav, 0.09, (cx + 2.55, cy + 1.1, cz - 2.0), 1, "light")


def build_surveylab(k):
    """Clean-room drum on a stalk above the command deck, crowned by the big dish."""
    L = k.L
    y0 = HUB_H / 2 + 1.9
    k.cyl(L.metal, 0.16, 0.16, 4.2, (0, y0 + 2.1, 0), segs=10, axis="y")
    k.truss(L.metal, (0, y0, 0), (0, y0 + 3.6, 0), 0.6, 0.05)
    k.cyl(L.paint, 1.1, 1.1, 1.0, (0, y0 + 1.2, 0), segs=24, axis="y", bevel=0.06)
    k.cyl(L.window, 1.11, 1.11, 0.18, (0, y0 + 1.3, 0), segs=24, axis="y")
    k.cyl(L.accent, 1.15, 1.15, 0.12, (0, y0 + 0.75, 0), segs=24, axis="y")
    k.dish(L.paint, 3.0, (0, y0 + 4.3, 0), aim=(0.35, 1, 0.2), depth=0.28, segs=40, rings=7, rim_mat=L.trim)
    k.ico(L.light_nav, 0.1, (0, y0 + 4.3 + 2.4, 0), 1, "light")
    k.ico(L.light_work, 0.08, (1.12, y0 + 1.7, 0), 1, "light")


def build_repairdock(k):
    """A cradle, two cranes and floodlights."""
    L = k.L
    cx, cy, cz = -4.5, -3.2, 12.5
    hub_truss(k, 1.85, -2.8, Vector((cx + 0.3, cy + 0.2, cz - 2.6)), 0.5, 0.05)
    k.box(L.metal, (1.2, 0.6, 7.0), (cx, cy - 0.4, cz), bevel=0.05)
    for i in range(4):
        z = cz - 2.6 + i * 1.75
        k.torus(L.dark, 1.5, 0.1, (cx, cy + 1.0, z), seg=16, segr=6, arc=(PI + 0.4, 2 * PI - 0.4))
        k.box(L.accent, (0.3, 0.3, 0.3), (cx + 1.25, cy + 0.2, z), bevel=0.03)
        k.box(L.accent, (0.3, 0.3, 0.3), (cx - 1.25, cy + 0.2, z), bevel=0.03)
    for side in (-1, 1):
        base = Vector((cx + side * 1.6, cy - 0.3, cz + side * 2.5))
        el = base + Vector((side * 0.3, 3.2, 0))
        tip = el + Vector((-side * 1.8, 0.6, -side * 0.6))
        k.cyl(L.metal, 0.3, 0.35, 0.4, tuple(base), segs=12, axis="y")
        k.beam(L.paint, base, el, 0.28, 0.28, bevel=0.03)
        k.beam(L.accent, el, tip, 0.2, 0.2, bevel=0.02)
        k.hazard_strip((0.3, 0.6, 0.3), tuple(base.lerp(el, 0.5)))
        k.rod(L.metal, tip, tip - Vector((0, 1.4, 0)), 0.03, 4)
        k.box(L.metal, (0.3, 0.2, 0.3), tuple(tip - Vector((0, 1.5, 0))))
        k.flood(tuple(el + Vector((0, 0.2, 0))), (-side * 0.6, -0.6, 0), 0.14)
    k.ico(L.light_nav, 0.09, (cx, cy - 0.75, cz + 3.5), 1, "light")
    k.ico(L.light_nav, 0.09, (cx, cy - 0.75, cz - 3.5), 1, "light")


def build_dronebay(k):
    """Hangar with racks of shuttle-sized gatherer drones."""
    L = k.L
    cx, cy, cz = -10.0, 2.6, -8.5
    hub_truss(k, -2.45, 2.6, Vector((cx + 1.6, cy, cz + 1.4)), 0.5, 0.05)
    m = Matrix.Translation((cx, cy, cz)) @ Matrix.Rotation(0.7, 4, "Y")
    k.box(L.paint, (3.2, 1.8, 2.6), matrix=m, bevel=0.06)
    k.box(L.dark, (2.6, 1.3, 0.05), matrix=m @ Matrix.Translation((0, 0, 1.31)))
    k.hazard_strip((2.8, 0.12, 0.08), tuple(m @ Vector((0, 0.75, 1.33))))
    k.box(L.accent, (3.3, 0.3, 2.7), matrix=m @ Matrix.Translation((0, -0.9, 0)), bevel=0.03)
    # drone racks either side, drones docked
    for side in (-1, 1):
        rm = m @ Matrix.Translation((side * 2.4, 0, 0))
        k.box(L.dark, (1.5, 0.1, 3.2), matrix=rm @ Matrix.Translation((0, 0.9, 0)))
        k.box(L.dark, (1.5, 0.1, 3.2), matrix=rm @ Matrix.Translation((0, -0.9, 0)))
        k.box(L.dark, (0.1, 1.9, 3.2), matrix=rm @ Matrix.Translation((side * 0.75, 0, 0)))
        for j in range(3):
            for iy in (-0.42, 0.42):
                dm = rm @ Matrix.Translation((0, iy, -1.05 + j * 1.05))
                k.box(L.paint if (j + (iy > 0)) % 2 else L.metal, (0.9, 0.45, 0.8), matrix=dm, bevel=0.06)
                k.box(L.window, (0.3, 0.1, 0.02), matrix=dm @ Matrix.Translation((0, 0.08, 0.41)))
                k.ico(L.light_nav, 0.04, tuple(dm @ Vector((0.47, 0.0, 0.3))), 1, "light")
        k.flood(tuple(rm @ Vector((0, 1.0, 1.5))), tuple(m.to_3x3() @ Vector((0, -0.6, 1))), 0.12)
    # one drone outbound
    dm = m @ Matrix.Translation((0, 0.2, 4.2))
    k.box(L.paint, (0.9, 0.45, 0.8), matrix=dm, bevel=0.06)
    k.ico(L.light_nav, 0.05, tuple(dm @ Vector((0.0, 0.3, 0.0))), 1, "light")
    k.cyl(L.engine, 0.12, 0.12, 0.05, matrix=dm @ Matrix.Translation((0, 0, -0.43)), segs=8, part="engine")


PIECES = {"core": build_core, "command": build_command, "reactor": build_reactor, "shipyard": build_shipyard,
          "refinery": build_refinery, "fabricator": build_fabricator, "warehouse": build_warehouse,
          "surveylab": build_surveylab, "repairdock": build_repairdock, "dronebay": build_dronebay}


def main():
    a = S.args()
    ids = a["only"] or list(PIECES)
    S.reset_scene()
    look = S.Look("uncommon", "Hallow Yards", seed=500, density=0.45, tex=1024, accent="#8a7c62")
    all_objs = []
    for pid in ids:
        k = S.Kit(look)
        PIECES[pid](k)
        objs = S.finalize(k)
        name = "station-" + pid
        S.log(f"{name}: {S.tri_count(objs)} tris")
        if not a["noexport"]:
            S.export_glb(objs, name)
        for o in objs:
            o.name = f"{pid}__{o.name}"
        all_objs += objs
    if a["render"] != "none":
        view = (1.0, 0.62, 0.85)
        if a["render"] == "final":
            os.makedirs(S.MASTERS_DIR, exist_ok=True)
            S.frame_and_render(all_objs, os.path.join(S.MASTERS_DIR, "station-tallow.png"), (3840, 2160),
                               a["samples"] or 96, view=view, lens=50, fill=0.9)
        else:
            out = a["out"] or os.path.join(os.path.dirname(__file__), "_preview")
            os.makedirs(out, exist_ok=True)
            res = a["res"] or 1280
            S.frame_and_render(all_objs, os.path.join(out, "station.png"), (res, res * 9 // 16), a["samples"] or 24,
                               view=view, lens=50, fill=0.9)


main()

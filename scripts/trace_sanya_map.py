#!/usr/bin/env python3
"""Trace the official 三亚站 seat-map bitmap into per-block tap hotspots.

The picture is the official map (三亚旅文 / 三亚市旅游发展局, 2026-12-10, 1080×771).
Hotspots are contours of the printed price colours, not analytic ovals. Same rules as
scripts/trace_damai_ganzhou_kunming.py: a block printed in two or three prices becomes
one hotspot per price band; grey obstructed areas and the legend never become hotspots.

Section ids are the printed labels, assigned by order around each ring (the 1080-wide
bitmap's glyphs are too small for a reliable OCR pass; the order was read off the
bitmap and checked against the connected-component count). Tesseract hits that did
land (129, 130, 217, 202, 203, 206, 207, 108) agree with that order.

    python scripts/trace_sanya_map.py <src.jpg> <out_dir> [overlay.png]
"""
from __future__ import annotations
import json, math, sys
from pathlib import Path
import cv2
import numpy as np
from PIL import Image, ImageDraw, ImageFont

# Legend order on the bitmap, left → right. 1117 (violet) is this stop's extra tier.
PRICES = [1717, 1517, 1317, 1117, 917, 717, 517, 317]
TONES = ["red", "peach", "yellow", "violet", "lavender", "green", "blue", "rose"]
LEGEND = np.array(
    [[242, 63, 69], [246, 164, 134], [220, 213, 63], [140, 138, 239],
     [172, 154, 196], [164, 203, 133], [102, 175, 216], [225, 118, 145]],
    np.float32,
)

# Printed order, read off the official bitmap. Angles increase from the +x axis
# (right of the image) through the bottom. Top inner, left → right, is decreasing
# |angle| from the upper-left, i.e. increasing angle.
TOP_INNER = ["126", "125", "124", "123", "122", "121", "120", "119", "118", "117"]
BOT_INNER = ["108", "107", "106", "105", "贵宾席", "104", "103", "102", "101"]  # increasing angle: right → left
TOP_OUTER = ["226", "225", "224", "223", "222", "221", "220", "219", "218", "217"]
BOT_OUTER = ["210", "209", "208", "207", "206", "205", "204", "203", "202", "201"]
# Four lit side wedges each (the corner blocks are grey / not on sale and drop out).
LEFT_SIDE = ["129", "130", "131", "132"]   # top → bottom
RIGHT_SIDE = ["114", "113", "112", "111"]  # top → bottom


def to_lab(rgb):
    return cv2.cvtColor(np.clip(rgb, 0, 255).astype(np.uint8).reshape(-1, 1, 3), cv2.COLOR_RGB2LAB).reshape(-1, 3).astype(np.float32)


def classify(img):
    H, W = img.shape[:2]
    sm = cv2.bilateralFilter(cv2.medianBlur(img, 5), 7, 18, 5)
    lab = cv2.cvtColor(sm, cv2.COLOR_RGB2LAB).astype(np.float32)
    hsv = cv2.cvtColor(sm, cv2.COLOR_RGB2HSV)
    roi = np.zeros((H, W), bool)
    roi[100:690, 30:1050] = True
    legend_lab = to_lab(LEGEND)
    dab = np.stack([np.linalg.norm(lab[:, :, 1:] - c[1:], axis=2) for c in legend_lab])
    nearest, dmin = dab.argmin(0), dab.min(0)
    centres = []
    for t, c in enumerate(legend_lab):
        sel = roi & (nearest == t) & (dmin < 22) & (lab[:, :, 0] > c[0] - 16) & (hsv[:, :, 2] > 80)
        centres.append(np.median(lab[sel], axis=0) if sel.sum() > 400 else c)
    centres = np.array(centres, np.float32)
    dist = np.stack([np.linalg.norm(lab - c, axis=2) for c in centres])
    cls = dist.argmin(0).astype(np.int16)
    cls[(dist.min(0) > 15) | (hsv[:, :, 2] < 85)] = -1
    cls[~roi] = -1
    return cls, centres


def components(cls):
    """One connected lit cell per price colour. Dark borders stay unclassified, so a
    printed outline splits neighbouring blocks."""
    out = []
    for t in range(8):
        m = (cls == t).astype(np.uint8)
        m = cv2.morphologyEx(m, cv2.MORPH_OPEN, np.ones((2, 2), np.uint8))
        n, lab, st, _ = cv2.connectedComponentsWithStats(m, connectivity=4)
        for i in range(1, n):
            if st[i, 4] < 80:
                continue
            x, y, w, h, area = [int(v) for v in st[i]]
            sub = (lab[y:y + h, x:x + w] == i).astype(np.uint8)
            yy, xx = np.where(sub)
            out.append(dict(
                t=t, area=area, x=x, y=y, w=w, h=h, sub=sub,
                gx=float(x + xx.mean()), gy=float(y + yy.mean()),
            ))
    return out


def ellipse_of(comps):
    """Map ellipse from the lit stand pixels (not the floor). Eccentric angle 0 is
    image-right, +π/2 is image-down, matching venues.js (x = a cos θ, z = b sin θ)."""
    cx = float(np.mean([c["gx"] for c in comps]))
    cy = float(np.mean([c["gy"] for c in comps]))
    # a few iterations so the centre sits on the bowl, not the floor blocks
    stands = [c for c in comps if c["t"] >= 4]
    for _ in range(4):
        dx = np.array([c["gx"] - cx for c in stands])
        dy = np.array([c["gy"] - cy for c in stands])
        A = float(np.percentile(np.abs(dx), 99))
        B = float(np.percentile(np.abs(dy), 99))
        ang = np.arctan2(dy / B, dx / A)
        # recentre on the angular mean of the outer ring so a missing side doesn't pull it
        cx = float(np.mean([c["gx"] for c in stands]))
        cy = float(np.mean([c["gy"] for c in stands]))
    return cx, cy, A, B


def polar(c, E):
    cx, cy, A, B = E
    dx, dy = (c["gx"] - cx) / A, (c["gy"] - cy) / B
    return math.hypot(dx, dy), math.atan2(dy, dx)


def cluster(items, gap_deg):
    if not items:
        return []
    items = sorted(items, key=lambda c: c["ang"])
    gap = math.radians(gap_deg)
    groups = [[items[0]]]
    for c in items[1:]:
        if c["ang"] - groups[-1][-1]["ang"] < gap:
            groups[-1].append(c)
        else:
            groups.append([c])
    if len(groups) > 1:
        wrap = (groups[0][0]["ang"] + 2 * math.pi) - groups[-1][-1]["ang"]
        if wrap < gap:
            groups[0] = groups[-1] + groups[0]
            groups.pop()
    return groups


def ang_of(group):
    return float(np.mean([c["ang"] for c in group]))


def deg(a):
    return math.degrees(a)


def assign(groups, names, what):
    if len(groups) != len(names):
        print(f"FAIL {what}: {len(groups)} groups, expected {len(names)}")
        for g in groups:
            print(f"    {deg(ang_of(g)):7.1f}° area {sum(c['area'] for c in g):5} "
                  f"{','.join(TONES[c['t']] for c in g)}")
        raise SystemExit(1)
    owned = {}
    for g, name in zip(groups, names):
        for c in g:
            c["id"] = name
            owned[id(c)] = name
    return owned


def main():
    src, out_dir = sys.argv[1], Path(sys.argv[2])
    overlay = Path(sys.argv[3]) if len(sys.argv) > 3 else None
    img = np.array(Image.open(src).convert("RGB"))
    cls, centres = classify(img)
    comps = components(cls)
    E = ellipse_of(comps)
    cx, cy, A, B = E
    print(f"ellipse cx {cx:.1f} cy {cy:.1f} A {A:.1f} B {B:.1f}  cells {len(comps)}")
    for c in comps:
        rho, ang = polar(c, E)
        c["rho"], c["ang"] = rho, ang
        # rho extent of the cell, eccentric
        ys, xs = np.where(c["sub"])
        step = max(1, len(xs) // 40)
        rhos, angs = [], []
        for k in range(0, len(xs), step):
            r, a = polar(dict(gx=c["x"] + xs[k], gy=c["y"] + ys[k]), E)
            rhos.append(r)
            angs.append(ang + (a - ang + math.pi) % (2 * math.pi) - math.pi)
        c["r0"], c["r1"] = min(rhos), max(rhos)
        c["a0"], c["a1"] = min(angs), max(angs)

    # Floor: the eight price colours inside the bowl. Red/peach/yellow anywhere in the
    # infield, plus the violet side blocks (rho < 0.72). Lavender inside that rho is
    # the inner stand, not the floor.
    floor, inner, outer = [], [], []
    for c in comps:
        if c["t"] in (0, 1, 2) or (c["t"] == 3 and c["rho"] < 0.72):
            floor.append(c)
        elif c["t"] == 4 and c["rho"] < 0.96:
            inner.append(c)
        else:
            outer.append(c)

    # Drop lit crumbs (a corner of a grey block, or a glyph-sized fleck) unless they
    # sit on a real section: area under 350 joins the nearest cell of another price
    # within 8°, otherwise it is not a section.
    def absorb(cells, gap=8.0):
        # Corner flecks of a grey (not on sale) block are a few hundred pixels.
        # A real stand cell on this bitmap is > 600 px.
        big = [c for c in cells if c["area"] >= 500]
        small = [c for c in cells if c["area"] < 500]
        kept = list(big)
        for s in small:
            # A fleck under ~250 px is the lit corner of a grey block, not a price band.
            if s["area"] < 250:
                print(f"  drop fleck {TONES[s['t']]} area {s['area']} @ {deg(s['ang']):.1f}°")
                continue
            near = [b for b in big if abs((s["ang"] - b["ang"] + math.pi) % (2 * math.pi) - math.pi) < math.radians(gap)]
            if not near:
                print(f"  drop crumb {TONES[s['t']]} area {s['area']} @ {deg(s['ang']):.1f}°")
                continue
            host = min(near, key=lambda b: abs((s["ang"] - b["ang"] + math.pi) % (2 * math.pi) - math.pi))
            # keep it as its own band only when the host is a different price; a same-price
            # crumb is a torn corner and is not a second hotspot
            if host["t"] == s["t"]:
                print(f"  drop same-tone crumb {TONES[s['t']]} area {s['area']} @ {deg(s['ang']):.1f}°")
                continue
            kept.append(s)
        return kept

    inner, outer = absorb(inner), absorb(outer)

    # Inner ring: lavender, split across the top and the bottom (the sides are the outer wedges).
    inn_g = cluster(inner, 7.5)
    top_i = [g for g in inn_g if ang_of(g) < 0]
    bot_i = [g for g in inn_g if ang_of(g) >= 0]
    top_i.sort(key=ang_of)             # left (−150°) → right (−40°)
    bot_i.sort(key=ang_of)             # right (+40°) → left (+150°)
    assign(top_i, TOP_INNER, "top inner")
    assign(bot_i, BOT_INNER, "bottom inner")

    out_g = cluster(outer, 5.2)
    def band(lo, hi):
        return sorted([g for g in out_g if lo <= deg(ang_of(g)) < hi], key=ang_of)
    # Left side straddles ±180°.
    left = [g for g in out_g if deg(ang_of(g)) <= -160 or deg(ang_of(g)) >= 160]
    left.sort(key=lambda g: np.mean([c["gy"] for c in g]))  # top → bottom
    assign(band(-160, -25), TOP_OUTER, "top outer")
    assign(band(-25, 25), RIGHT_SIDE, "right side")
    assign(band(25, 160), BOT_OUTER, "bottom outer")
    assign(left, LEFT_SIDE, "left side")

    # Floor ids by where the block sits around the stage.
    reds = [c for c in floor if c["t"] == 0]
    above = sorted([c for c in reds if c["gy"] < cy], key=lambda c: c["gx"])
    below = sorted([c for c in reds if c["gy"] >= cy], key=lambda c: c["gx"])
    assert len(above) == 4 and len(below) == 4, (len(above), len(below))
    for c, name in zip(above, ["C4", "C3", "C2", "C1"]):
        c["id"] = name
    for c, name in zip(below, ["A1", "A2", "A3", "A4"]):
        c["id"] = name
    # peach strips belong to the red block they sit against (the far edge of A / C)
    for c in floor:
        if c["t"] != 1:
            continue
        host = min(reds, key=lambda r: (c["gx"] - r["gx"]) ** 2 + (c["gy"] - r["gy"]) ** 2)
        c["id"] = host["id"]
    # yellow = closer side block, violet = farther side block. Upper (smaller y) then lower.
    def side_ids(cells, close_names, far_names):
        yellow = sorted([c for c in cells if c["t"] == 2], key=lambda c: c["gy"])
        violet = sorted([c for c in cells if c["t"] == 3], key=lambda c: c["gy"])
        assert len(yellow) == 2 and len(violet) == 2, (len(yellow), len(violet))
        for c, name in zip(yellow, close_names):
            c["id"] = name
        for c, name in zip(violet, far_names):
            c["id"] = name
    side_ids([c for c in floor if c["gx"] < cx and c["t"] in (2, 3)], ["D1", "D2"], ["D3", "D4"])
    side_ids([c for c in floor if c["gx"] > cx and c["t"] in (2, 3)], ["B2", "B1"], ["B4", "B3"])

    labelled = [c for c in comps if "id" in c]
    missed = [c for c in comps if "id" not in c]
    print(f"labelled {len(labelled)}  unlabelled {len(missed)}")
    for c in missed:
        print(f"  unlabelled {TONES[c['t']]} area {c['area']} rho {c['rho']:.2f} @ {deg(c['ang']):.1f}°")

    # ---- contours, one hotspot per (section, price). Primary band keeps the bare id.
    by_id = {}
    for c in labelled:
        by_id.setdefault(c["id"], {}).setdefault(c["t"], []).append(c)

    def mask_of(cells):
        x0 = min(c["x"] for c in cells); y0 = min(c["y"] for c in cells)
        x1 = max(c["x"] + c["w"] for c in cells); y1 = max(c["y"] + c["h"] for c in cells)
        pad = 6
        X0, Y0 = max(0, x0 - pad), max(0, y0 - pad)
        m = np.zeros((y1 - Y0 + pad, x1 - X0 + pad), np.uint8)
        for c in cells:
            m[c["y"] - Y0:c["y"] - Y0 + c["h"], c["x"] - X0:c["x"] - X0 + c["w"]] |= c["sub"]
        m = cv2.erode(m, cv2.getStructuringElement(cv2.MORPH_CROSS, (3, 3)))
        cs, _ = cv2.findContours(m, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_NONE)
        filled = np.zeros_like(m)
        cv2.drawContours(filled, cs, -1, 1, -1)
        return X0, Y0, filled

    # Two decks, read off the bitmap (and the cited 低层 / 高层 stands).
    # Lower: inner lavender ring (101–108, 117–126, 贵宾席) and the inner green of the
    # side wedges. Upper: the 200s (green + blue) and the outer blue/rose of the sides.
    # Rho windows are the eccentric radii of those bands on this bitmap, used only to
    # place a band's depth inside its deck.
    TIERS = {"lower": (0.68, 0.89), "upper": (0.89, 1.12)}
    INNER_IDS = set(TOP_INNER + BOT_INNER)
    SIDE_IDS = set(LEFT_SIDE + RIGHT_SIDE)
    hotspots, meta, labels = {}, {}, {}
    for sid, bands in by_id.items():
        prim = min(bands)  # lower tone index = the dearer colour, same as Ganzhou
        for t, cells in bands.items():
            X0, Y0, um = mask_of(cells)
            if um.sum() < 40:
                continue
            cs, _ = cv2.findContours(um, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_NONE)
            cs = [c for c in cs if cv2.contourArea(c) >= 40]
            if not cs:
                continue
            eps = 1.1  # px on the displayed bitmap
            parts, pts = [], []
            for cnt in cs:
                ap = cv2.approxPolyDP(cnt, eps, True)
                p = [(float(p[0][0]) + X0, float(p[0][1]) + Y0) for p in ap]
                pts += p
                parts.append("M" + "L".join(f"{x:.2f},{y:.2f}" for x, y in p) + "Z")
            key = sid if t == prim else f"{sid}-{PRICES[t]}"
            hotspots[key] = "".join(parts)
            Mo = cv2.moments(um, binaryImage=True)
            gx = X0 + Mo["m10"] / Mo["m00"]
            gy = Y0 + Mo["m01"] / Mo["m00"]
            labels[key] = [round(gx, 1), round(gy, 1)]
            rho, ang = polar(dict(gx=gx, gy=gy), E)
            rhos, angs = [], []
            for px, py in pts:
                r, a = polar(dict(gx=px, gy=py), E)
                rhos.append(r)
                angs.append(ang + (a - ang + math.pi) % (2 * math.pi) - math.pi)
            floorish = bool(sid[:1] in "ABCD" and sid[1:].isdigit())
            name = sid if sid == "贵宾席" else f"{sid}区"
            if key != sid:
                name = f"{name}·¥{PRICES[t]}"
            med = np.median(img[Y0:Y0 + um.shape[0], X0:X0 + um.shape[1]][um > 0], axis=0)
            dE = float(np.linalg.norm(centres[t] - to_lab(med.reshape(1, 3))[0]))
            m = dict(tone=TONES[t], kind="floor" if floorish else "bowl", name=name,
                     price=PRICES[t], sampled=[int(v) for v in med], dE=round(dE, 1),
                     ang=round(ang, 4), rho=round(rho, 4),
                     t0=round(min(rhos), 4), t1=round(max(rhos), 4),
                     a0=round(min(angs), 4), a1=round(max(angs), 4))
            if key != sid:
                m["base"] = sid
            if floorish:
                m["area"] = int(um.sum())
            else:
                if sid in INNER_IDS:
                    tier = "lower"
                elif sid in SIDE_IDS and TONES[t] == "green":
                    tier = "lower"  # inner band of a side wedge, same depth as the 100s
                else:
                    tier = "upper"
                lo, hi = TIERS[tier]
                m["tier"] = tier
                m["d0"] = round(min(max((m["t0"] - lo) / (hi - lo), 0.0), 0.95), 3)
                m["d1"] = round(max(min((m["t1"] - lo) / (hi - lo), 1.0), m["d0"] + 0.05), 3)
            meta[key] = m

    for sid, m in meta.items():
        if m["kind"] == "floor" and "base" in m:
            b = meta[m["base"]]
            m["frac"] = round(m["area"] / (m["area"] + b["area"]), 3)

    H, W = img.shape[:2]
    payload = dict(
        source="Official 三亚站 seat map published 2026-12-10 by 三亚旅文 / 三亚市旅游发展局 (1080×771). Same tour template as the Damai Ganzhou/Kunming maps. Traced from the bitmap by scripts/trace_sanya_map.py. No sharper same-map alicdn original was available from this environment (Damai item 1102089042512 is captcha-blocked).",
        viewBox=[0, 0, W, H],
        ellipse=dict(cx=round(cx, 2), cy=round(cy, 2), A=round(A, 2), B=round(B, 2)),
        tiers=TIERS,
        legend={str(p): [int(v) for v in c] for p, c in zip(PRICES, LEGEND)},
        mapShadeLab={str(p): [round(float(v), 1) for v in c] for p, c in zip(PRICES, centres)},
        hotspots=dict(sorted(hotspots.items(), key=lambda kv: kv[0])),
        labels=labels,
        meta=meta,
    )
    out_dir.mkdir(parents=True, exist_ok=True)
    dest = out_dir / "sanyaDamaiHotspots.json"
    json.dump(payload, open(dest, "w"), ensure_ascii=False, indent=0)
    bowls = [m for m in meta.values() if m["kind"] == "bowl"]
    floors = [m for m in meta.values() if m["kind"] == "floor"]
    print(f"hotspots {len(hotspots)}  bowl {len(bowls)}  floor {len(floors)}")
    print("  lower", sum(m.get("tier") == "lower" for m in bowls), " upper", sum(m.get("tier") == "upper" for m in bowls))
    print("wrote", dest)

    if overlay:
        ov = img.copy()
        rng = np.random.default_rng(1)
        for key, d in hotspots.items():
            col = tuple(int(v) for v in rng.integers(40, 255, 3))
            for part in d.split("Z"):
                if not part.strip():
                    continue
                pts = np.array([[float(x) for x in xy.split(",")] for xy in part.strip("M").split("L")], np.int32)
                cv2.polylines(ov, [pts], True, col, 1)
            x, y = labels[key]
            cv2.putText(ov, key, (int(x) - 14, int(y)), cv2.FONT_HERSHEY_SIMPLEX, 0.32, (255, 255, 255), 1, cv2.LINE_AA)
        overlay.parent.mkdir(parents=True, exist_ok=True)
        Image.fromarray(ov).save(overlay)
        print("overlay", overlay)


if __name__ == "__main__":
    main()

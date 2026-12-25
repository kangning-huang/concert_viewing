#!/usr/bin/env python3
"""Pack an Apple SHARP (ml-sharp) .ply into the compact .splat files the site loads.

SHARP predicts 768 x 768 x 2 = 1,179,648 Gaussians per photo. That is too many to
ship, and ranking them by size or opacity destroys the picture: the small splats
are the hair, the rim LEDs and the lettering, and the big ones are the far stands.
So nothing is dropped for its size. Instead, runs of neighbours on SHARP's own
grid that share a colour and a depth are merged into one Gaussian with the same
mean and covariance; detail and edges fail that test and stay as predicted.

  sharp predict -i refs/ -o out/                     # apple/ml-sharp
  python scripts/pack_sharp_splats.py out/nest_226_0001.ply \
      public/stage/3dgs/stage_226_live
  python scripts/pack_sharp_splats.py out/nest_526_0004.ply \
      public/stage/3dgs/stage_526_arch --near 12.5       # a railing in front of the lens

Output stays in SHARP's OpenCV camera space (+X right, +Y down, +Z forward) with
the photographer at the origin; src/splatScans.ts places it in the stadium.
"""
import argparse

import numpy as np

GRID = 768
LAYERS = 2
SH_C0 = 0.28209479177387814
RECORD = np.dtype([("xyz", "<f4", 3), ("scale", "<f4", 3), ("rgba", "u1", 4), ("quat", "u1", 4)])


def load_ply(path):
    """Read SHARP's binary .ply without pulling in torch."""
    with open(path, "rb") as fh:
        names, count, in_vertex = [], 0, False
        while True:
            line = fh.readline().decode("ascii").strip()
            if line.startswith("element"):
                in_vertex = line.split()[1] == "vertex"
                if in_vertex:
                    count = int(line.split()[2])
            elif line.startswith("property") and in_vertex:
                assert line.split()[1] == "float", line
                names.append(line.split()[2])
            elif line == "end_header":
                break
        table = np.frombuffer(fh.read(count * 4 * len(names)), "<f4").reshape(count, len(names)).astype(np.float64)
        # SHARP appends its 4x4 extrinsic, 3x3 intrinsic and image size.
        fh.read(16 * 4)
        focal = np.frombuffer(fh.read(9 * 4), "<f4")[0]
        width, height = np.frombuffer(fh.read(2 * 4), "<u4")
    col = {name: table[:, i] for i, name in enumerate(names)}
    stack = lambda *keys: np.stack([col[k] for k in keys], 1)
    quat = stack("rot_0", "rot_1", "rot_2", "rot_3")
    print(f"{path}: {width}x{height}, focal {focal:.1f} px")
    return {
        "photo": (width / 2 / focal, height / 2 / focal),
        "xyz": stack("x", "y", "z"),
        "rgb": np.clip(stack("f_dc_0", "f_dc_1", "f_dc_2") * SH_C0 + 0.5, 0, 1),
        "alpha": 1 / (1 + np.exp(-col["opacity"])),
        "cov": covariance(quat / np.linalg.norm(quat, axis=1, keepdims=True), np.exp(stack("scale_0", "scale_1", "scale_2"))),
    }


def covariance(q, s):
    w, x, y, z = q.T
    r = np.stack([
        1 - 2 * (y * y + z * z), 2 * (x * y - w * z), 2 * (x * z + w * y),
        2 * (x * y + w * z), 1 - 2 * (x * x + z * z), 2 * (y * z - w * x),
        2 * (x * z - w * y), 2 * (y * z + w * x), 1 - 2 * (x * x + y * y),
    ], 1).reshape(-1, 3, 3)
    rs = r * s[:, None, :]
    return rs @ rs.transpose(0, 2, 1)


def frame_radius(xyz, photo):
    """0 at the middle of the photo, 1 on its border."""
    return np.maximum(np.abs(xyz[..., 0] / xyz[..., 2]) / photo[0], np.abs(xyz[..., 1] / xyz[..., 2]) / photo[1])


def trim(g, photo, near):
    """SHARP smears a ragged fringe past the photo's border; fade it out so the scan has no edge.

    `near` cuts whatever stood right in front of the lens, which would swing across the stage.
    """
    t = np.clip((frame_radius(g["xyz"], photo) - 0.98) / 0.24, 0, 1)
    g["alpha"] = g["alpha"] * (1 - t * t * (3 - 2 * t))
    keep = (g["alpha"] > 0.012) & (g["xyz"][:, 2] > near)
    return {k: v[keep] for k, v in g.items()}


def write_surround(rgb, path):
    """The photo reduced to a blur, for the backdrop beyond its border."""
    from PIL import Image, ImageFilter

    front = Image.fromarray(np.round(rgb.reshape(LAYERS, GRID, GRID, 3)[0] * 255).astype(np.uint8))
    pad = GRID // 4
    wide = Image.fromarray(np.pad(np.asarray(front), ((pad, pad), (pad, pad), (0, 0)), mode="edge"))
    wide = wide.filter(ImageFilter.GaussianBlur(GRID * 0.06)).crop((pad, pad, pad + GRID, pad + GRID))
    wide.resize((64, 64), Image.LANCZOS).save(path)


def tile_area(cov):
    """Footprint of a flat-ish Gaussian: product of its two largest axes."""
    val = np.clip(np.linalg.eigvalsh(cov), 1e-16, None)
    return np.sqrt(val[..., 1] * val[..., 2])


def dilate(a, op):
    """3x3 running max or min over the grid axes (1, 2)."""
    for axis in (1, 2):
        pad = [(0, 0)] * a.ndim
        pad[axis] = (1, 1)
        q = np.pad(a, pad, mode="edge")
        cut = lambda lo, hi: q[tuple(slice(lo, hi or None) if i == axis else slice(None) for i in range(a.ndim))]
        a = op(op(cut(0, -2), cut(1, -1)), cut(2, 0))
    return a


def calm(rgb, reach=12, floor=0.12):
    """High on smooth surfaces, low in busy texture, where the eye forgives the same error."""
    from scipy.ndimage import uniform_filter

    busy = (dilate(rgb, np.maximum) - dilate(rgb, np.minimum)).max(-1)
    return floor / (floor + uniform_filter(busy, size=(1, 2 * reach + 1, 2 * reach + 1), mode="nearest"))


class Pyramid:
    """2x2 merges of SHARP's grid, precomputed per level so tolerances are cheap to try."""

    def __init__(self, g, photo, levels):
        shape = (LAYERS, GRID, GRID)
        level = {k: v.reshape(*shape, *v.shape[1:]) for k, v in g.items()}
        area = tile_area(level["cov"])
        # Past the photo's frame there is only blur, so errors there are cheap. Both
        # layers count in full: the back one shows through the front one everywhere.
        outside = frame_radius(level["xyz"], photo) > 1
        care = np.where(outside, 1 / 3, 1.0) * calm(level["rgb"])
        hi, lo = level["rgb"], level["rgb"]
        self.levels, self.cost = [level], []
        n = GRID
        for _ in range(levels):
            block = lambda a: a.reshape(LAYERS, n // 2, 2, n // 2, 2, *a.shape[3:]).swapaxes(2, 3).reshape(LAYERS, n // 2, n // 2, 4, *a.shape[3:])
            kids = {k: block(v) for k, v in level.items()}
            depth = kids["xyz"][..., 2]
            # Colour range over the block and its rim: a merged splat overlaps its neighbours.
            colour = (block(dilate(hi, np.maximum)).max(3) - block(dilate(lo, np.minimum)).min(3)).max(-1)
            hi, lo = block(hi).max(3), block(lo).min(3)
            care = block(care).max(3)
            relief = np.ptp(depth, axis=3) / depth.mean(3)
            solid = np.ptp(kids["alpha"], axis=3)
            # One scale for all three errors, so a single tolerance trades them off.
            self.cost.append(np.maximum(np.maximum(colour, 2.5 * relief), 0.35 * solid) * care)

            w = kids["alpha"] * block(area)
            w = w / w.sum(3, keepdims=True)
            mean = (w[..., None] * kids["xyz"]).sum(3)
            off = kids["xyz"] - mean[..., None, :]
            cov = (w[..., None, None] * (kids["cov"] + off[..., :, None] * off[..., None, :])).sum(3)
            # Same mean and shape, but keep the overlap SHARP gave its tiles or seams open up.
            wanted = block(area).sum(3)
            cov = cov * np.maximum(wanted / tile_area(cov), 1)[..., None, None]
            area = tile_area(cov)
            level = {"xyz": mean, "rgb": (w[..., None] * kids["rgb"]).sum(3), "alpha": (w * kids["alpha"]).sum(3), "cov": cov}
            self.levels.append(level)
            n //= 2

    def masks(self, tol):
        whole = np.ones((LAYERS, GRID, GRID), bool)
        keep = []
        for cost in self.cost:
            n = whole.shape[1]
            ready = whole.reshape(LAYERS, n // 2, 2, n // 2, 2).all((2, 4))
            merge = ready & (cost < tol)
            keep.append(whole & ~np.repeat(np.repeat(merge, 2, 1), 2, 2))
            whole = merge
        return keep + [whole]

    def fit(self, budget):
        """Smallest colour tolerance that meets the budget."""
        lo, hi = 0.0, 1.5
        for _ in range(16):
            mid = (lo + hi) / 2
            if sum(int(m.sum()) for m in self.masks(mid)) <= budget:
                hi = mid
            else:
                lo = mid
        keep = self.masks(hi)
        return {k: np.concatenate([lvl[k][m] for lvl, m in zip(self.levels, keep)]) for k in self.levels[0]}, hi


def write_splat(g, path):
    val, vec = np.linalg.eigh(g["cov"])
    vec[np.linalg.det(vec) < 0, :, 0] *= -1
    m = vec
    # Rotation matrix -> quaternion (w, x, y, z), branch-free form.
    q = 0.5 * np.sqrt(np.clip(np.stack([
        1 + m[:, 0, 0] + m[:, 1, 1] + m[:, 2, 2], 1 + m[:, 0, 0] - m[:, 1, 1] - m[:, 2, 2],
        1 - m[:, 0, 0] + m[:, 1, 1] - m[:, 2, 2], 1 - m[:, 0, 0] - m[:, 1, 1] + m[:, 2, 2]], 1), 0, None))
    big = q.argmax(1)
    pick = [
        lambda r: (r[:, 2, 1] - r[:, 1, 2], r[:, 0, 2] - r[:, 2, 0], r[:, 1, 0] - r[:, 0, 1]),
        lambda r: (r[:, 2, 1] - r[:, 1, 2], r[:, 1, 0] + r[:, 0, 1], r[:, 0, 2] + r[:, 2, 0]),
        lambda r: (r[:, 0, 2] - r[:, 2, 0], r[:, 1, 0] + r[:, 0, 1], r[:, 2, 1] + r[:, 1, 2]),
        lambda r: (r[:, 1, 0] - r[:, 0, 1], r[:, 0, 2] + r[:, 2, 0], r[:, 2, 1] + r[:, 1, 2]),
    ]
    others = [(1, 2, 3), (0, 2, 3), (0, 1, 3), (0, 1, 2)]
    quat = np.zeros_like(q)
    for i in range(4):
        rows = big == i
        lead = q[rows, i]
        quat[rows, i] = lead
        for slot, value in zip(others[i], pick[i](m[rows])):
            quat[rows, slot] = value / (4 * lead)
    out = np.empty(len(q), RECORD)
    out["xyz"] = g["xyz"]
    out["scale"] = np.sqrt(np.clip(val, 1e-12, None))
    out["rgba"][:, :3] = np.round(g["rgb"] * 255)
    out["rgba"][:, 3] = np.round(np.clip(g["alpha"], 0, 1) * 255)
    out["quat"] = np.clip(np.round(quat * 128 + 128), 0, 255)
    # Near splats first, so a partially streamed file already shows the stage.
    out[np.argsort(g["xyz"][:, 2], kind="stable")].tofile(path)


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("ply")
    ap.add_argument("out", help="output prefix; writes <out>_high.splat, <out>_mobile.splat and <out>_surround.png")
    ap.add_argument("--high", type=int, default=600_000)
    ap.add_argument("--mobile", type=int, default=300_000)
    ap.add_argument("--near", type=float, default=0, help="drop splats closer to the lens than this")
    args = ap.parse_args()
    g = load_ply(args.ply)
    assert len(g["alpha"]) == LAYERS * GRID * GRID, "expected SHARP's 2-layer 768 grid"
    photo = g.pop("photo")
    write_surround(g["rgb"], f"{args.out}_surround.png")
    tree = Pyramid(g, photo, levels=4)
    for name, budget in (("high", args.high), ("mobile", args.mobile)):
        packed, tol = tree.fit(budget)
        packed = trim(packed, photo, args.near)
        path = f"{args.out}_{name}.splat"
        write_splat(packed, path)
        print(f"{path}: {len(packed['alpha']):,} splats, {len(packed['alpha']) * RECORD.itemsize / 1e6:.1f} MB, colour tolerance {tol:.3f}")


if __name__ == "__main__":
    main()

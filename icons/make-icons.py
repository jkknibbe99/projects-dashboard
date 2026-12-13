"""Build the Projects Dashboard icon set with the Python standard library only.

    python icons/make-icons.py              # writes the icon files next to this script
    python icons/make-icons.py --preview D  # writes design previews into folder D

Each design is a list of simple shapes in a 100x100 box. The same list is drawn
as SVG (icon.svg) and rasterised to PNG with signed-distance antialiasing, so
the SVG and the PNGs always match. favicon.ico embeds 16/32/48 PNGs.
"""
import math, os, struct, sys, zlib

BG0, BG1 = (0x1a, 0x1a, 0x1a), (0x0b, 0x3b, 0x31)   # site gradient
AC = (0x17, 0x96, 0x7a)                                # --ac
MUTE = (0xa9, 0xbd, 0xb7)                              # --mute
WHITE = (0xf2, 0xf5, 0xf4)


# ---------- shapes: ("kind", params..., colour, alpha) ----------
def rrect(x, y, w, h, r, col, a=1.0): return ("rrect", (x, y, w, h, r), col, a)
def rstroke(x, y, w, h, r, sw, col, a=1.0): return ("rstroke", (x, y, w, h, r, sw), col, a)
def line(pts, w, col, a=1.0): return ("line", (tuple(pts), w), col, a)
def arc(cx, cy, r, a0, a1, w, col, a=1.0): return ("arc", (cx, cy, r, a0, a1, w), col, a)


def checklist():
    """Refined version of the old desktop icon: two ticked rows, one open row."""
    s = []
    for i, done in enumerate((True, True, False)):
        y = 22 + i * 21
        if done:
            s.append(rrect(18, y, 16, 16, 4, AC))
            s.append(line([(21.8, y + 8.3), (24.9, y + 11.4), (30.4, y + 4.9)], 2.9, WHITE))
            s.append(rrect(41, y + 4.5, 41, 7, 3.5, MUTE, .55))
        else:
            s.append(rstroke(19.4, y + 1.4, 13.2, 13.2, 3, 2.8, AC))
            s.append(rrect(41, y + 4.5, 41, 7, 3.5, WHITE))
    return s


def tiles():
    """Dashboard grid: four cards, one highlighted, with a progress bar."""
    return [
        rrect(17, 17, 30, 30, 6, AC),
        rrect(53, 17, 30, 30, 6, AC, .35),
        rrect(17, 53, 30, 30, 6, AC, .35),
        rrect(53, 53, 30, 30, 6, AC, .35),
        line([(24.5, 32.5), (30, 38), (40, 26)], 4.5, WHITE),
        line([(59, 65), (77, 65)], 4, WHITE, .8),
        line([(59, 72), (70, 72)], 4, WHITE, .5),
    ]


def ring():
    """Progress ring (like the card progress bars) with a tick in the middle."""
    return [
        arc(50, 50, 28, 0, 360, 8, AC, .25),
        arc(50, 50, 28, -90, 180, 8, AC),
        line([(38, 51), (46, 59), (62, 41)], 7, WHITE),
    ]


DESIGNS = {"A-checklist": checklist, "B-tiles": tiles, "C-ring": ring}
CHOSEN = "A-checklist"


# ---------- signed distances (in box units) ----------
def d_rrect(px, py, x, y, w, h, r):
    qx = abs(px - (x + w / 2)) - (w / 2 - r)
    qy = abs(py - (y + h / 2)) - (h / 2 - r)
    return math.hypot(max(qx, 0), max(qy, 0)) + min(max(qx, qy), 0) - r


def d_seg(px, py, ax, ay, bx, by):
    dx, dy = bx - ax, by - ay
    t = max(0, min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy)))
    return math.hypot(px - ax - t * dx, py - ay - t * dy)


def dist(shape, px, py):
    k, p = shape[0], shape[1]
    if k == "rrect":
        return d_rrect(px, py, *p)
    if k == "rstroke":
        x, y, w, h, r, sw = p
        return abs(d_rrect(px, py, x, y, w, h, r)) - sw / 2
    if k == "line":
        pts, w = p
        return min(d_seg(px, py, *pts[i], *pts[i + 1]) for i in range(len(pts) - 1)) - w / 2
    if k == "arc":
        cx, cy, r, a0, a1, w = p
        if a1 - a0 >= 360:
            return abs(math.hypot(px - cx, py - cy) - r) - w / 2
        ang = (math.degrees(math.atan2(py - cy, px - cx)) - a0) % 360
        if ang <= a1 - a0:
            return abs(math.hypot(px - cx, py - cy) - r) - w / 2
        e = [(cx + r * math.cos(math.radians(a)), cy + r * math.sin(math.radians(a))) for a in (a0, a1)]
        return min(math.hypot(px - ex, py - ey) for ex, ey in e) - w / 2


def bbox(shape):
    k, p = shape[0], shape[1]
    if k in ("rrect", "rstroke"):
        x, y, w, h = p[:4]; m = p[5] / 2 if k == "rstroke" else 0
        return x - m, y - m, x + w + m, y + h + m
    if k == "line":
        pts, w = p; xs = [q[0] for q in pts]; ys = [q[1] for q in pts]
        return min(xs) - w, min(ys) - w, max(xs) + w, max(ys) + w
    cx, cy, r, _, _, w = p
    return cx - r - w, cy - r - w, cx + r + w, cy + r + w


# ---------- raster ----------
def render(size, glyph, scale=1.0, rounded=True):
    """RGBA rows. rounded=True: rounded-square tile with transparent corners;
    False: full-bleed square (apple-touch / maskable). scale shrinks the glyph."""
    px = size / 100
    img = [[(0, 0, 0, 0)] * size for _ in range(size)]
    for j in range(size):
        for i in range(size):
            u, v = (i + .5) / px, (j + .5) / px
            t = max(0, min(1, (u + v) / 200 * 1.15 - .1))
            c = tuple(BG0[n] + (BG1[n] - BG0[n]) * t for n in range(3))
            a = max(0, min(1, .5 - d_rrect(u, v, 4, 4, 92, 92, 20) * px)) if rounded else 1
            img[j][i] = (*c, a)
    for s in glyph:
        x0, y0, x1, y1 = [50 + (q - 50) * scale for q in bbox(s)]
        for j in range(max(0, int(y0 * px) - 1), min(size, int(y1 * px) + 2)):
            for i in range(max(0, int(x0 * px) - 1), min(size, int(x1 * px) + 2)):
                u = 50 + ((i + .5) / px - 50) / scale
                v = 50 + ((j + .5) / px - 50) / scale
                cov = max(0, min(1, .5 - dist(s, u, v) * px * scale)) * s[3]
                if cov <= 0:
                    continue
                r, g, b, a = img[j][i]
                na = cov + a * (1 - cov)
                mix = [(s[2][n] * cov + (r, g, b)[n] * a * (1 - cov)) / na for n in range(3)]
                img[j][i] = (*mix, na)
    return img


def png(img):
    h, w = len(img), len(img[0])
    raw = b"".join(b"\0" + bytes(min(255, round(v if n < 3 else v * 255))
                                 for p in row for n, v in enumerate(p)) for row in img)
    def chunk(t, d): return struct.pack(">I", len(d)) + t + d + struct.pack(">I", zlib.crc32(t + d))
    return (b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", w, h, 8, 6, 0, 0, 0))
            + chunk(b"IDAT", zlib.compress(raw, 9)) + chunk(b"IEND", b""))


def opaque(img):
    return [[(*p[:3], 1) for p in row] for row in img]


def ico(pngs):
    head = struct.pack("<HHH", 0, 1, len(pngs)); body = b""; off = 6 + 16 * len(pngs)
    for size, data in pngs:
        head += struct.pack("<BBBBHHII", size % 256, size % 256, 0, 0, 1, 32, len(data), off + len(body))
        body += data
    return head + body


# ---------- SVG ----------
def hexc(c): return "#%02x%02x%02x" % c


def svg(glyph):
    out = ['<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">',
           '<defs><linearGradient id="g" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="100" y2="100">'
           f'<stop offset=".09" stop-color="{hexc(BG0)}"/><stop offset=".96" stop-color="{hexc(BG1)}"/>'
           '</linearGradient></defs>',
           '<rect x="4" y="4" width="92" height="92" rx="20" fill="url(#g)"/>']
    for k, p, col, a in glyph:
        op = "" if a == 1 else f' opacity="{a:g}"'
        if k == "rrect":
            x, y, w, h, r = p
            out.append(f'<rect x="{x:g}" y="{y:g}" width="{w:g}" height="{h:g}" rx="{r:g}" fill="{hexc(col)}"{op}/>')
        elif k == "rstroke":
            x, y, w, h, r, sw = p
            out.append(f'<rect x="{x:g}" y="{y:g}" width="{w:g}" height="{h:g}" rx="{r:g}" fill="none" '
                       f'stroke="{hexc(col)}" stroke-width="{sw:g}"{op}/>')
        elif k == "line":
            pts, w = p
            out.append(f'<polyline points="{" ".join(f"{x:g},{y:g}" for x, y in pts)}" fill="none" '
                       f'stroke="{hexc(col)}" stroke-width="{w:g}" stroke-linecap="round" stroke-linejoin="round"{op}/>')
        elif k == "arc":
            cx, cy, r, a0, a1, w = p
            st = f'fill="none" stroke="{hexc(col)}" stroke-width="{w:g}" stroke-linecap="round"{op}'
            if a1 - a0 >= 360:
                out.append(f'<circle cx="{cx:g}" cy="{cy:g}" r="{r:g}" {st}/>')
            else:
                x0, y0, x1, y1 = (cx + r * math.cos(math.radians(a0)), cy + r * math.sin(math.radians(a0)),
                                  cx + r * math.cos(math.radians(a1)), cy + r * math.sin(math.radians(a1)))
                big = 1 if a1 - a0 > 180 else 0
                out.append(f'<path d="M{x0:.2f} {y0:.2f}A{r:g} {r:g} 0 {big} 1 {x1:.2f} {y1:.2f}" {st}/>')
    return "\n".join(out + ["</svg>", ""])


def write(path, data):
    with open(path, "wb") as f:
        f.write(data.encode() if isinstance(data, str) else data)
    print("wrote", path)


def preview(folder):
    """One sheet per design: 256 tile, a fake browser tab at 16/32 px, and a phone tile."""
    os.makedirs(folder, exist_ok=True)
    for name, fn in DESIGNS.items():
        g = fn()
        W, H = 520, 280
        sheet = [[(0xee, 0xee, 0xee, 1)] * W for _ in range(H)]
        for x, y, im in ((12, 12, render(256, g)), (290, 12, render(32, g)), (340, 20, render(16, g)),
                         (290, 70, opaque(render(180, g, .86, rounded=False)))):
            for j, row in enumerate(im):
                for i, p in enumerate(row):
                    b = sheet[y + j][x + i]; a = p[3]
                    sheet[y + j][x + i] = (*[p[n] * a + b[n] * (1 - a) for n in range(3)], 1)
        write(os.path.join(folder, f"{name}.png"), png(sheet))


def build(folder):
    g = DESIGNS[CHOSEN]()
    write(os.path.join(folder, "icon.svg"), svg(g))
    write(os.path.join(folder, "favicon.ico"), ico([(s, png(render(s, g))) for s in (16, 32, 48)]))
    write(os.path.join(folder, "apple-touch-icon.png"), png(opaque(render(180, g, .86, rounded=False))))
    write(os.path.join(folder, "icon-192.png"), png(render(192, g)))
    write(os.path.join(folder, "icon-512.png"), png(render(512, g)))
    # maskable: full bleed, glyph inside the 80% safe circle
    write(os.path.join(folder, "icon-maskable-512.png"), png(opaque(render(512, g, .8, rounded=False))))


if __name__ == "__main__":
    if len(sys.argv) > 2 and sys.argv[1] == "--preview":
        preview(sys.argv[2])
    else:
        build(os.path.dirname(os.path.abspath(__file__)))

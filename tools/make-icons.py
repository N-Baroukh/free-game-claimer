"""Génère extension/icons/{16,32,48,128}.png : carré arrondi bleu, flèche blanche vers un plateau.

Bibliothèque standard uniquement (zlib + struct). Usage : python tools/make-icons.py
"""
import os
import struct
import zlib

SIZES = (16, 32, 48, 128)
SUPERSAMPLE = 4
BG = (37, 99, 235)  # #2563eb
FG = (255, 255, 255)
RADIUS = 0.22


def in_rounded_square(x, y):
    # Distance au coin le plus proche si on est dans la zone d'un coin arrondi.
    cx = min(max(x, RADIUS), 1 - RADIUS)
    cy = min(max(y, RADIUS), 1 - RADIUS)
    return (x - cx) ** 2 + (y - cy) ** 2 <= RADIUS ** 2


def in_triangle(px, py, a, b, c):
    def sign(p1, p2, p3):
        return (p1[0] - p3[0]) * (p2[1] - p3[1]) - (p2[0] - p3[0]) * (p1[1] - p3[1])

    p = (px, py)
    d1, d2, d3 = sign(p, a, b), sign(p, b, c), sign(p, c, a)
    has_neg = d1 < 0 or d2 < 0 or d3 < 0
    has_pos = d1 > 0 or d2 > 0 or d3 > 0
    return not (has_neg and has_pos)


def in_symbol(x, y):
    shaft = 0.43 <= x <= 0.57 and 0.20 <= y <= 0.50
    head = in_triangle(x, y, (0.28, 0.46), (0.72, 0.46), (0.50, 0.68))
    tray = 0.25 <= x <= 0.75 and 0.76 <= y <= 0.84
    return shaft or head or tray


def pixel(size, px, py):
    """RGBA moyenné sur SUPERSAMPLE² sous-échantillons."""
    r = g = b = a = 0
    for sy in range(SUPERSAMPLE):
        for sx in range(SUPERSAMPLE):
            x = (px + (sx + 0.5) / SUPERSAMPLE) / size
            y = (py + (sy + 0.5) / SUPERSAMPLE) / size
            if not in_rounded_square(x, y):
                continue
            color = FG if in_symbol(x, y) else BG
            r += color[0]
            g += color[1]
            b += color[2]
            a += 255
    n = SUPERSAMPLE * SUPERSAMPLE
    if a == 0:
        return (0, 0, 0, 0)
    covered = a // 255  # sous-échantillons couverts
    return (r // covered, g // covered, b // covered, a // n)


def png_bytes(size):
    rows = bytearray()
    for py in range(size):
        rows.append(0)  # filtre « aucun »
        for px in range(size):
            rows.extend(pixel(size, px, py))

    def chunk(tag, data):
        body = tag + data
        return struct.pack(">I", len(data)) + body + struct.pack(">I", zlib.crc32(body) & 0xFFFFFFFF)

    header = struct.pack(">IIBBBBB", size, size, 8, 6, 0, 0, 0)  # RGBA 8 bits
    return b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", header) + chunk(b"IDAT", zlib.compress(bytes(rows), 9)) + chunk(b"IEND", b"")


def main():
    out = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "extension", "icons")
    os.makedirs(out, exist_ok=True)
    for size in SIZES:
        path = os.path.join(out, f"{size}.png")
        with open(path, "wb") as f:
            f.write(png_bytes(size))
        print("wrote", f"icons/{size}.png")


if __name__ == "__main__":
    main()

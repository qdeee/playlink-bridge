"""A small PNG reader and writer (stdlib only) for cutting sprites out of atlases.

Reads 8-bit greyscale, RGB and RGBA files without interlacing, which is what
AssetRipper writes; everything comes back as RGBA rows. Rows filtered with
"none" or "up" (again what AssetRipper writes) are decoded a whole row at a
time; the other filters work but are slow.
"""
from __future__ import annotations

import struct
import zlib
from pathlib import Path

SIGNATURE = b"\x89PNG\r\n\x1a\n"
CHANNELS = {0: 1, 2: 3, 4: 2, 6: 4}


class PngError(Exception):
    pass


class Image:
    """RGBA pixels: `rows` is a list of `height` byte strings, each width * 4 long."""

    def __init__(self, width: int, height: int, rows: list[bytes]):
        self.width = width
        self.height = height
        self.rows = rows

    @classmethod
    def blank(cls, width: int, height: int) -> "Image":
        return cls(width, height, [bytes(width * 4)] * height)

    def crop(self, x: int, y: int, w: int, h: int) -> "Image":
        """The part w x h whose top-left corner is (x, y), clipped to the image."""
        x0, y0 = max(0, x), max(0, y)
        x1, y1 = min(self.width, x + w), min(self.height, y + h)
        if x1 <= x0 or y1 <= y0:
            raise PngError("crop outside the image")
        return Image(x1 - x0, y1 - y0, [r[x0 * 4:x1 * 4] for r in self.rows[y0:y1]])

    def paste(self, other: "Image", x: int, y: int) -> "Image":
        """A copy with `other` put at (x, y), replacing what was there; parts outside are dropped."""
        rows = list(self.rows)
        sx = max(0, -x)
        w = min(other.width - sx, self.width - max(0, x))
        if w <= 0:
            return Image(self.width, self.height, rows)
        dx = max(0, x)
        for i, src in enumerate(other.rows):
            ty = y + i
            if 0 <= ty < self.height:
                row = rows[ty]
                rows[ty] = row[:dx * 4] + src[sx * 4:(sx + w) * 4] + row[(dx + w) * 4:]
        return Image(self.width, self.height, rows)

    def over(self, top: "Image", x: int, y: int) -> "Image":
        """A copy with `top` drawn over it at (x, y), blended by its alpha (for small pictures)."""
        rows = [bytearray(r) for r in self.rows]
        for j, src in enumerate(top.rows):
            ty = y + j
            if not 0 <= ty < self.height:
                continue
            dst = rows[ty]
            for i in range(top.width):
                tx = x + i
                a = src[i * 4 + 3]
                if a == 0 or not 0 <= tx < self.width:
                    continue
                o = tx * 4
                b = dst[o + 3] * (255 - a) // 255
                out = a + b
                for c in range(3):
                    dst[o + c] = (src[i * 4 + c] * a + dst[o + c] * b) // out
                dst[o + 3] = out
        return Image(self.width, self.height, [bytes(r) for r in rows])


def _add_rows(a: bytes, b: bytes) -> bytes:
    """Byte-wise (a + b) mod 256, done on the two rows as whole numbers."""
    n = len(a)
    lo = int.from_bytes(b"\x7f" * n, "big")
    hi = int.from_bytes(b"\x80" * n, "big")
    x = int.from_bytes(a, "big")
    y = int.from_bytes(b, "big")
    return (((x & lo) + (y & lo)) ^ ((x ^ y) & hi)).to_bytes(n, "big")


def _unfilter(kind: int, cur: bytes, prev: bytes, bpp: int) -> bytes:
    if kind == 0:
        return cur
    if kind == 2:
        return _add_rows(cur, prev)
    out = bytearray(cur)
    for i in range(len(out)):
        left = out[i - bpp] if i >= bpp else 0
        up = prev[i]
        if kind == 1:
            pred = left
        elif kind == 3:
            pred = (left + up) >> 1
        elif kind == 4:
            corner = prev[i - bpp] if i >= bpp else 0
            p = left + up - corner
            pa, pb, pc = abs(p - left), abs(p - up), abs(p - corner)
            pred = left if pa <= pb and pa <= pc else up if pb <= pc else corner
        else:
            raise PngError(f"unknown row filter {kind}")
        out[i] = (out[i] + pred) & 0xFF
    return bytes(out)


def _to_rgba(row: bytes, channels: int) -> bytes:
    if channels == 4:
        return row
    n = len(row) // channels
    out = bytearray(b"\xff" * (n * 4))
    if channels == 3:
        out[0::4], out[1::4], out[2::4] = row[0::3], row[1::3], row[2::3]
    elif channels == 1:
        out[0::4] = out[1::4] = out[2::4] = row
    else:  # grey + alpha
        out[0::4] = out[1::4] = out[2::4] = row[0::2]
        out[3::4] = row[1::2]
    return bytes(out)


def read(path: Path) -> Image:
    data = Path(path).read_bytes()
    if data[:8] != SIGNATURE:
        raise PngError(f"not a PNG file: {path}")
    pos = 8
    header = None
    packed = []
    while pos + 8 <= len(data):
        size, kind = struct.unpack(">I4s", data[pos:pos + 8])
        body = data[pos + 8:pos + 8 + size]
        pos += 12 + size
        if kind == b"IHDR":
            header = struct.unpack(">IIBBBBB", body)
        elif kind == b"IDAT":
            packed.append(body)
        elif kind == b"IEND":
            break
    if header is None:
        raise PngError(f"no header: {path}")
    width, height, depth, colour, _compression, _filter, interlace = header
    if depth != 8 or colour not in CHANNELS or interlace:
        raise PngError(f"unsupported PNG kind (depth {depth}, colour {colour}, interlace {interlace}): {path}")
    channels = CHANNELS[colour]
    stride = width * channels
    raw = zlib.decompress(b"".join(packed))
    if len(raw) < (stride + 1) * height:
        raise PngError(f"truncated image data: {path}")
    rows = []
    prev = bytes(stride)
    for y in range(height):
        start = y * (stride + 1)
        prev = _unfilter(raw[start], raw[start + 1:start + 1 + stride], prev, channels)
        rows.append(_to_rgba(prev, channels))
    return Image(width, height, rows)


def _chunk(kind: bytes, body: bytes) -> bytes:
    return struct.pack(">I", len(body)) + kind + body + struct.pack(">I", zlib.crc32(kind + body))


def write(path: Path, image: Image) -> None:
    raw = b"".join(b"\x00" + r for r in image.rows)
    data = (SIGNATURE + _chunk(b"IHDR", struct.pack(">IIBBBBB", image.width, image.height, 8, 6, 0, 0, 0))
            + _chunk(b"IDAT", zlib.compress(raw, 9)) + _chunk(b"IEND", b""))
    Path(path).parent.mkdir(parents=True, exist_ok=True)
    Path(path).write_bytes(data)

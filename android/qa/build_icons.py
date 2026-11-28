"""Derive the Android adaptive icon and the web icons from the iOS app icon.

The iOS asset is the approved Ellie master: Ellie on a flat navy panel inside a
gold frame on an amber field. Android masks adaptive icons, so the framed square
is the foreground scaled to 86% of the canvas: the mask clips its corners, which
buys a larger Ellie, and the amber field stays the background colour layer for
the corner wedges. The monochrome layer is Ellie keyed off the flat navy panel.

Run: python3 android/qa/build_icons.py [--preview DIR]
"""

import struct
import sys
import zlib
from collections import deque
from pathlib import Path

ANDROID = Path(__file__).resolve().parents[1]
REPO = ANDROID.parent
MASTER = REPO / "ios/DiplomaQuest/Resources/Assets.xcassets/AppIcon.appiconset/AppIcon.png"
RES = ANDROID / "app/src/main/res"
WEB = REPO / "server/public"

AMBER = (255, 194, 89)
PANEL = (8, 10, 26)
PANEL_BOX = (84, 84, 940, 940)
FRAME_BOX = (56, 56, 968, 968)
CANVAS = 432
SAFE_FRACTION = 0.66
FRAME_FRACTION = 0.86
FAVICON_HEAD_FRACTION = 0.52
KEY_TOLERANCE = 12
SIGNATURE = b"\x89PNG\r\n\x1a\n"

Box = tuple[int, int, int, int]
Rows = list[bytearray]


def decode_png(path: Path) -> tuple[int, int, int, Rows]:
    data = path.read_bytes()
    if data[:8] != SIGNATURE:
        raise SystemExit(str(path) + ": not a PNG")
    pos: int = 8
    idat = b""
    header: tuple[int, int, int] | None = None
    while pos < len(data):
        length = struct.unpack(">I", data[pos:pos + 4])[0]
        kind = data[pos + 4:pos + 8]
        body = data[pos + 8:pos + 8 + length]
        if kind == b"IHDR":
            width, height, depth, color, _, _, interlace = struct.unpack(">IIBBBBB", body)
            if depth != 8 or color not in (2, 6) or interlace:
                raise SystemExit(str(path) + ": expected 8-bit non-interlaced RGB/RGBA")
            header = (width, height, 3 if color == 2 else 4)
        elif kind == b"IDAT":
            idat += body
        pos += 12 + length
    if header is None:
        raise SystemExit(str(path) + ": no IHDR chunk")
    width, height, channels = header
    raw = zlib.decompress(idat)
    stride = width * channels
    rows: Rows = []
    previous = bytearray(stride)
    index = 0
    for _ in range(height):
        filter_type = raw[index]
        index += 1
        line = bytearray(raw[index:index + stride])
        index += stride
        if filter_type == 1:
            for x in range(channels, stride):
                line[x] = (line[x] + line[x - channels]) & 255
        elif filter_type == 2:
            for x in range(stride):
                line[x] = (line[x] + previous[x]) & 255
        elif filter_type == 3:
            for x in range(stride):
                left = line[x - channels] if x >= channels else 0
                line[x] = (line[x] + ((left + previous[x]) >> 1)) & 255
        elif filter_type == 4:
            for x in range(stride):
                left = line[x - channels] if x >= channels else 0
                up = previous[x]
                upleft = previous[x - channels] if x >= channels else 0
                estimate = left + up - upleft
                a, b, c = abs(estimate - left), abs(estimate - up), abs(estimate - upleft)
                predictor = left if (a <= b and a <= c) else (up if b <= c else upleft)
                line[x] = (line[x] + predictor) & 255
        rows.append(line)
        previous = line
    return width, height, channels, rows


def encode_png(path: Path, width: int, height: int, pixels: bytearray) -> None:
    raw = b"".join(b"\x00" + bytes(pixels[y * width * 4:(y + 1) * width * 4]) for y in range(height))

    def chunk(kind: bytes, body: bytes) -> bytes:
        return struct.pack(">I", len(body)) + kind + body + struct.pack(">I", zlib.crc32(kind + body) & 0xFFFFFFFF)

    path.parent.mkdir(parents=True, exist_ok=True)
    _ = path.write_bytes(SIGNATURE + chunk(b"IHDR", struct.pack(">IIBBBBB", width, height, 8, 6, 0, 0, 0))
                         + chunk(b"IDAT", zlib.compress(raw, 9)) + chunk(b"IEND", b""))


def key_out_panel(rows: Rows, box: Box) -> tuple[int, int, bytearray]:
    x0, y0, x1, y1 = box
    width, height = x1 - x0, y1 - y0
    rgba = bytearray(width * height * 4)
    for y in range(height):
        source = rows[y0 + y]
        for x in range(width):
            base = (x0 + x) * 3
            target = (y * width + x) * 4
            rgba[target:target + 3] = source[base:base + 3]
            rgba[target + 3] = 255
    queue: deque[tuple[int, int]] = deque()
    for x in range(width):
        queue.append((x, 0))
        queue.append((x, height - 1))
    for y in range(height):
        queue.append((0, y))
        queue.append((width - 1, y))
    while queue:
        x, y = queue.popleft()
        offset = (y * width + x) * 4
        if rgba[offset + 3] == 0:
            continue
        if any(abs(rgba[offset + i] - PANEL[i]) > KEY_TOLERANCE for i in range(3)):
            continue
        rgba[offset + 3] = 0
        if x > 0:
            queue.append((x - 1, y))
        if x + 1 < width:
            queue.append((x + 1, y))
        if y > 0:
            queue.append((x, y - 1))
        if y + 1 < height:
            queue.append((x, y + 1))
    return width, height, rgba


def bounds(width: int, height: int, rgba: bytearray) -> Box:
    xs: list[int] = []
    ys: list[int] = []
    for y in range(height):
        for x in range(width):
            if rgba[(y * width + x) * 4 + 3]:
                xs.append(x)
                ys.append(y)
    if not xs:
        raise SystemExit("keying removed the whole panel")
    return min(xs), min(ys), max(xs) + 1, max(ys) + 1


def resample(width: int, height: int, rgba: bytearray, target_width: int, target_height: int) -> bytearray:
    out = bytearray(target_width * target_height * 4)
    for ty in range(target_height):
        y0 = ty * height // target_height
        y1 = max(y0 + 1, (ty + 1) * height // target_height)
        for tx in range(target_width):
            x0 = tx * width // target_width
            x1 = max(x0 + 1, (tx + 1) * width // target_width)
            red = green = blue = alpha = count = 0
            for y in range(y0, y1):
                row = y * width
                for x in range(x0, x1):
                    offset = (row + x) * 4
                    a = rgba[offset + 3]
                    red += rgba[offset] * a
                    green += rgba[offset + 1] * a
                    blue += rgba[offset + 2] * a
                    alpha += a
                    count += 1
            target = (ty * target_width + tx) * 4
            if alpha:
                out[target] = red // alpha
                out[target + 1] = green // alpha
                out[target + 2] = blue // alpha
                out[target + 3] = alpha // count
    return out


def place(
    source_width: int, source_height: int, source: bytearray, canvas: int, offset_x: int, offset_y: int
) -> bytearray:
    out = bytearray(canvas * canvas * 4)
    for y in range(source_height):
        target_y = offset_y + y
        if not 0 <= target_y < canvas:
            continue
        for x in range(source_width):
            target_x = offset_x + x
            if not 0 <= target_x < canvas:
                continue
            source_offset = (y * source_width + x) * 4
            target_offset = (target_y * canvas + target_x) * 4
            alpha = source[source_offset + 3]
            if alpha == 255:
                out[target_offset:target_offset + 4] = source[source_offset:source_offset + 4]
            elif alpha:
                out[target_offset:target_offset + 4] = source[source_offset:source_offset + 3] + bytes([alpha])
    return out


def ellie_foreground() -> tuple[bytearray, Box]:
    _, _, channels, rows = decode_png(MASTER)
    if channels != 3:
        raise SystemExit("master must be opaque RGB")
    panel_width, panel_height, panel = key_out_panel(rows, PANEL_BOX)
    left, top, right, bottom = bounds(panel_width, panel_height, panel)
    art = bytearray()
    for y in range(top, bottom):
        start = (y * panel_width + left) * 4
        art += panel[start:start + (right - left) * 4]
    art_width, art_height = right - left, bottom - top
    scale = CANVAS * SAFE_FRACTION / max(art_width, art_height)
    target_width = max(1, round(art_width * scale))
    target_height = max(1, round(art_height * scale))
    scaled = resample(art_width, art_height, art, target_width, target_height)
    left = (CANVAS - target_width) // 2
    top = (CANVAS - target_height) // 2
    return place(target_width, target_height, scaled, CANVAS, left, top), (left, top, target_width, target_height)


def framed_foreground() -> bytearray:
    _, _, _, rows = decode_png(MASTER)
    left, top, right, bottom = FRAME_BOX
    frame_width, frame_height = right - left, bottom - top
    frame = bytearray(frame_width * frame_height * 4)
    for y in range(frame_height):
        for x in range(frame_width):
            target = (y * frame_width + x) * 4
            frame[target:target + 3] = rows[top + y][(left + x) * 3:(left + x) * 3 + 3]
            frame[target + 3] = 255
    target_size = max(1, round(CANVAS * FRAME_FRACTION))
    scaled = resample(frame_width, frame_height, frame, target_size, target_size)
    return place(target_size, target_size, scaled, CANVAS,
                 (CANVAS - target_size) // 2, (CANVAS - target_size) // 2)


def framed_monochrome() -> bytearray:
    _, _, _, rows = decode_png(MASTER)
    panel_width, panel_height, panel = key_out_panel(rows, PANEL_BOX)
    left, top, right, bottom = bounds(panel_width, panel_height, panel)
    art_width, art_height = right - left, bottom - top
    art = bytearray()
    for y in range(top, bottom):
        start = (y * panel_width + left) * 4
        art += panel[start:start + (right - left) * 4]
    frame_width = FRAME_BOX[2] - FRAME_BOX[0]
    target_size = CANVAS * FRAME_FRACTION
    scale = target_size / frame_width
    scaled_width = max(1, round(art_width * scale))
    scaled_height = max(1, round(art_height * scale))
    scaled = resample(art_width, art_height, art, scaled_width, scaled_height)
    origin = (CANVAS - round(target_size)) // 2
    offset_x = origin + round(((PANEL_BOX[0] - FRAME_BOX[0]) + left) * scale)
    offset_y = origin + round(((PANEL_BOX[1] - FRAME_BOX[1]) + top) * scale)
    return monochrome(place(scaled_width, scaled_height, scaled, CANVAS, offset_x, offset_y))


def monochrome(foreground: bytearray) -> bytearray:
    out = bytearray(len(foreground))
    for index in range(0, len(out), 4):
        alpha = foreground[index + 3]
        out[index:index + 4] = bytes((255, 255, 255, alpha))
    return out


def masked_preview(foreground: bytearray, shape: str) -> bytearray:
    out = bytearray(CANVAS * CANVAS * 4)
    for y in range(CANVAS):
        for x in range(CANVAS):
            inside = (x - CANVAS / 2) ** 2 + (y - CANVAS / 2) ** 2 <= (CANVAS / 2) ** 2 if shape == "circle" else (
                abs(x - CANVAS / 2) <= CANVAS / 2 and abs(y - CANVAS / 2) <= CANVAS / 2)
            offset = (y * CANVAS + x) * 4
            out[offset:offset + 4] = (AMBER + (255,)) if inside else (0, 0, 0, 0)
    for index in range(0, len(out), 4):
        alpha = foreground[index + 3]
        if not alpha or not out[index + 3]:
            continue
        for channel in range(3):
            out[index + channel] = (foreground[index + channel] * alpha + out[index + channel] * (255 - alpha)) // 255
    return out


def on_dark(layer: bytearray) -> bytearray:
    out = bytearray(bytes((27, 27, 34, 255)) * (CANVAS * CANVAS))
    for index in range(0, len(out), 4):
        alpha = layer[index + 3]
        for channel in range(3):
            out[index + channel] = (layer[index + channel] * alpha + out[index + channel] * (255 - alpha)) // 255
    return out


def write_adaptive_icon() -> None:
    (RES / "values").mkdir(parents=True, exist_ok=True)
    _ = (RES / "values/ic_launcher_background.xml").write_text(
        '<?xml version="1.0" encoding="utf-8"?>\n<resources>\n'
        + '    <color name="ic_launcher_background">#FFC259</color>\n</resources>\n')
    adaptive = ('<?xml version="1.0" encoding="utf-8"?>\n'
                + '<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">\n'
                + '    <background android:drawable="@color/ic_launcher_background"/>\n'
                + '    <foreground android:drawable="@drawable/ic_launcher_foreground"/>\n'
                + '    <monochrome android:drawable="@drawable/ic_launcher_monochrome"/>\n'
                + '</adaptive-icon>\n')
    for name in ("ic_launcher", "ic_launcher_round"):
        path = RES / "mipmap-anydpi-v26" / (name + ".xml")
        path.parent.mkdir(parents=True, exist_ok=True)
        _ = path.write_text(adaptive)


def head_mark(foreground: bytearray, box: Box) -> tuple[int, bytearray]:
    left, top, width, height = box
    crop_height = int(height * FAVICON_HEAD_FRACTION)
    side = max(width, crop_height)
    out = bytearray(bytes(AMBER + (255,)) * (side * side))
    offset_x = (side - width) // 2
    offset_y = (side - crop_height) // 2
    for y in range(crop_height):
        for x in range(width):
            source = ((top + y) * CANVAS + left + x) * 4
            target = ((offset_y + y) * side + offset_x + x) * 4
            alpha = foreground[source + 3]
            if not alpha:
                continue
            for channel in range(3):
                out[target + channel] = (foreground[source + channel] * alpha + out[target + channel] * (255 - alpha)) // 255
    return side, out


def write_web_icons(foreground: bytearray, box: Box) -> None:
    side, mark = head_mark(foreground, box)
    encode_png(WEB / "favicon.png", 32, 32, resample(side, side, mark, 32, 32))
    width, height, _, rows = decode_png(MASTER)
    master = bytearray(width * height * 4)
    for y in range(height):
        for x in range(width):
            offset = x * 3
            master[(y * width + x) * 4:(y * width + x) * 4 + 3] = rows[y][offset:offset + 3]
            master[(y * width + x) * 4 + 3] = 255
    encode_png(WEB / "apple-touch-icon.png", 180, 180, resample(width, height, master, 180, 180))
    encode_png(WEB / "icon-192.png", 192, 192, resample(width, height, master, 192, 192))
    encode_png(WEB / "icon-512.png", 512, 512, resample(width, height, master, 512, 512))


def main() -> None:
    foreground, box = ellie_foreground()
    framed = framed_foreground()
    encode_png(RES / "drawable-nodpi/ic_launcher_foreground.png", CANVAS, CANVAS, framed)
    encode_png(RES / "drawable-nodpi/ic_launcher_monochrome.png", CANVAS, CANVAS, framed_monochrome())
    write_adaptive_icon()
    write_web_icons(foreground, box)
    if "--preview" in sys.argv:
        target = Path(sys.argv[sys.argv.index("--preview") + 1])
        target.mkdir(parents=True, exist_ok=True)
        encode_png(target / "adaptive-circle.png", CANVAS, CANVAS, masked_preview(framed, "circle"))
        encode_png(target / "adaptive-square.png", CANVAS, CANVAS, masked_preview(framed, "square"))
        encode_png(target / "adaptive-plain.png", CANVAS, CANVAS, masked_preview(framed, "square"))
        encode_png(target / "monochrome.png", CANVAS, CANVAS, framed_monochrome())
        encode_png(target / "monochrome-dark.png", CANVAS, CANVAS, on_dark(framed_monochrome()))
    print("wrote adaptive icon layers, web icons, and previews")


if __name__ == "__main__":
    main()

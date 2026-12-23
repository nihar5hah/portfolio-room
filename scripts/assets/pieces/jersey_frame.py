"""A shadow box for a shirt. Its back is on the wall (y = 0) and its board
12 mm in front; the shirt hangs at 19 mm and the glass goes in at 36."""

from pieces.window import ring


def build(kit):
    a = kit.Asset("Jersey frame")
    w, h, wide, deep = 0.85, 1.14, 0.022, 0.048
    ring(a, w, h, 0, [(0, 0.001), (0, deep - 0.003), (0.003, deep), (wide - 0.005, deep), (wide, deep - 0.005), (wide, deep - 0.011), (wide - 0.008, deep - 0.011), (wide - 0.008, 0.001)], "black_wood")
    a.box((w - 0.03, 0.01, h - 0.03), (0, -0.007, 0), "mount_linen", 0)
    # A fillet of the same linen keeps the glass off the shirt.
    ring(a, w - 0.028, h - 0.028, 0, [(0, 0.012), (0, 0.035), (0.005, 0.035), (0.005, 0.012)], "mount_linen")
    a.box((0.295, 0.004, 0.042), (0, -0.0138, -0.454), "brass", 0.001, 1)
    return a.finish()

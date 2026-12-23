"""Wall-mounted ledges."""


def build(kit):
    bed = kit.Asset("Bed ledge")
    # Split the front edge around a recessed LED extrusion.
    bed.box((1.8, 0.2, 0.019), (0, -0.1, -0.0095), "walnut", 0.002, 3, edge=0.005)
    for depth, y in ((0.15, -0.075), (0.0255, -0.18195)):
        bed.box((1.8, depth, 0.0115), (0, y, -0.02425), "walnut", 0.001, edge=0.003)
    bed.box((1.776, 0.0195, 0.004), (0, -0.1595, -0.0205), "black_metal", 0.0008)
    bed.box((1.764, 0.012, 0.0024), (0, -0.1595, -0.0236), "bulb", 0.0007)
    # The groove stops short of the ends.
    for x in (-1, 1):
        bed.box((0.0125, 0.0195, 0.0115), (x * 0.89375, -0.1595, -0.02425), "walnut", 0)
    # A brass rail on two pins keeps the books from walking off.
    bed.cylinder(0.003, 1.74, (0, -0.186, 0.018), "brass", 0.001, "x", 12)
    for x in (-0.84, -0.28, 0.28, 0.84):
        bed.cylinder(0.0022, 0.019, (x, -0.186, 0.0085), "brass", 0.0004, steps=10)
    for part in bed.parts:
        part["whole"] = True  # The seams along the front are open to the eye.

    record = kit.Asset("Record ledge")
    record.box((1.41, 0.1, 0.022), (0, -0.05, -0.011), "walnut_oiled", 0.002, 3, edge=0.005)
    record.box((1.406, 0.01, 0.0145), (0, -0.0885, 0.00675), "walnut_oiled", 0.0015, edge=0.003)
    # A line of light set into its underside, for the slats below.
    record.box((1.3, 0.012, 0.0024), (0, -0.03, -0.0225), "bulb", 0.0007)
    return [bed.finish(), record.finish()]

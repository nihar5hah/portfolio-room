"""Wall-mounted ledges and rolled-edge acoustic felt."""


def build(kit):
    bed = kit.Asset("Bed ledge")
    # Split the front edge around a recessed LED extrusion.
    bed.box((1.8,.2,.019),(0,-.1,-.0095),"walnut",.002)
    for depth,y in ((.15,-.075),(.031,-.1845)):
        bed.box((1.8,depth,.011),(0,y,-.0245),"walnut",.001)
    bed.box((1.794,.019,.004),(0,-.1595,-.021),"black_metal",.0008)
    bed.box((1.77,.012,.002),(0,-.1595,-.024),"bulb",.0007)
    bed.box((1.79,.005,.012),(0,-.195,.006),"brass",.0015)

    record = kit.Asset("Record ledge")
    record.box((1.41,.1,.02),(0,-.05,-.01),"walnut_oiled",.002)
    record.box((1.41,.009,.012),(0,-.0955,.006),"walnut",.0016)

    panel = kit.Asset("Felt panel")
    panel.box((.72,.018,1.35),(0,.0035,0),"felt_slate",.008,5,grain="z")
    for i in range(12):
        panel.box((.059,.012,1.344),((i-5.5)*.06,-.0065,0),
                  "felt_slate",.005,4,grain="z")
    return [bed.finish(), record.finish(), panel.finish()]

# -*- coding: utf-8 -*-
from pyrevit import forms, script

from handover import pack as packs

path = forms.pick_file(file_ext="json", title="Choose the Revit handover file")
if path:
    out = script.get_output()
    try:
        pack = packs.load(path)
        out.print_md("# %s" % pack["project"])
        out.print_md("Approved by **%s** on %s. Nothing is changed by this preview." % (pack["approved"]["by"], pack["approved"]["at"][:10]))
        out.print_table(packs.rows(pack), columns=["Revit file", "Task", "What", "Items"])
        out.print_md("**Fixed shapes:** %d elements have no native Revit form and arrive as shapes that cannot be edited like walls or families." % packs.fixed_shapes(pack))
        out.print_md("**Left out:** %d" % len(pack["left_out"]))
        for x in pack["left_out"][:100]:
            out.print_md("- %s: %s" % (x["id"], x["why"]))
    except packs.HandoverError as e:
        forms.alert("%s" % e)

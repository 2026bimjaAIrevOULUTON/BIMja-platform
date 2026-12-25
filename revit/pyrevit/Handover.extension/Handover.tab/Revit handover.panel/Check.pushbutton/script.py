# -*- coding: utf-8 -*-
import os

from pyrevit import forms, revit, script

from handover import pack as packs
from handover import run


def main():
    path = forms.pick_file(file_ext="json", title="Choose the Revit handover file")
    if not path:
        return
    pack, here = packs.load(path), os.path.basename(revit.doc.PathName or "")
    file = next((f for f in pack["files"] if f["filename"].lower() == here.lower()), None)
    if file is None:
        name = forms.SelectFromList.show([f["filename"] for f in pack["files"]], title="Which file of the handover is open?", button_name="Check")
        file = next((f for f in pack["files"] if f["filename"] == name), None)
    if file is None:
        return
    r, out = run.verify(revit.doc, file), script.get_output()
    out.print_md("# %s" % (here or file["filename"]))
    out.print_table([[r["coordinates"], r["expected"], r["missing"], r["moved"], r["not_in_model"]]], columns=["Shared coordinates", "Expected", "Missing", "Moved", "Not in the handover file"])
    for p in r["problems"][:300]:
        out.print_md("- %s" % p)


try:
    main()
except packs.HandoverError as error:
    forms.alert("%s" % error)

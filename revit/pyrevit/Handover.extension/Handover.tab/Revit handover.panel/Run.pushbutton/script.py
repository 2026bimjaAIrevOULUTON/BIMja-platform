# -*- coding: utf-8 -*-
import os

from pyrevit import HOST_APP, forms, script

from handover import pack as packs
from handover import run


class Task(forms.TemplateListItem):
    @property
    def name(self):
        f, t = self.item
        return "%s  |  %s  |  %s (%d)" % (f["filename"], t["id"], t["title"], packs.size(t))


def main():
    path = forms.pick_file(file_ext="json", title="Choose the Revit handover file")
    if not path:
        return
    pack = packs.load(path)
    chosen = forms.SelectFromList.show([Task((f, t), checked=True) for f in pack["files"] for t in f["tasks"]], title="Tasks to run in Revit", multiselect=True, button_name="Continue", width=800)
    if not chosen:
        return
    chosen = set(t["id"] for f, t in chosen)
    folder = forms.pick_folder(title="Folder for the Revit files")
    if not folder:
        return
    files = [f for f in pack["files"] if any(t["id"] in chosen for t in f["tasks"])]
    old = [f["filename"] for f in files if os.path.exists(os.path.join(folder, f["filename"]))]
    app, template = HOST_APP.app, None
    if len(old) < len(files):
        default = app.DefaultProjectTemplate
        if default and os.path.exists(default) and forms.alert("Use Revit's default project template?\n\n%s\n\nNo lets you choose another one." % default, yes=True, no=True):
            template = default
        else:
            template = forms.pick_file(file_ext="rte", title="Choose the Revit project template")
        if not template:
            return
    text = "%d new Revit files in\n%s" % (len(files) - len(old), folder)
    if old:
        text += "\n\nThese files are there already and will be updated and saved:\n" + "\n".join(old)
    if not forms.alert(text + "\n\nStart?", yes=True, no=True):
        return
    out = script.get_output()
    receipt, where = run.run(app, pack, folder, template, chosen, lambda s: out.print_md(s))
    for f in receipt["files"]:
        out.print_md("## %s: %s" % (f["filename"], "saved" if f["saved"] else "NOT SAVED. " + (f["error"] or "")))
        out.print_md("Shared coordinates: **%s**" % (f["coordinates"] or "not checked"))
        if f["tasks"]:
            out.print_table([[t["id"], t["title"], t["made"], t["updated"], t["unchanged"], t["failed"]] for t in f["tasks"]], columns=["Task", "What", "Made", "Updated", "Unchanged", "Failed"])
        for t in f["tasks"]:
            for p in t["problems"]:
                out.print_md("- %s: %s" % (t["id"], p))
        for p in (f.get("check") or {}).get("problems", [])[:100]:
            out.print_md("- Check: %s" % p)
    out.print_md("Receipt: %s" % where)


try:
    main()
except packs.HandoverError as error:
    forms.alert("%s" % error)

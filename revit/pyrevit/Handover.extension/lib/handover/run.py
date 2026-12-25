# -*- coding: utf-8 -*-
"""Runs a handover file: one Revit file after the other, one Revit transaction per task, a check, then the save."""
import os

from Autodesk.Revit import DB

from handover import build, pack as packs
from handover.pack import HandoverError, Record


class Quiet(DB.IFailuresPreprocessor):
    """Keeps Revit's warnings for the receipt instead of stopping on a window for each; an error undoes the transaction."""

    def __init__(self):
        self.notes = []

    def PreprocessFailures(self, accessor):
        bad = False
        for m in accessor.GetFailureMessages():
            self.notes.append(m.GetDescriptionText())
            if m.GetSeverity() == DB.FailureSeverity.Warning:
                accessor.DeleteWarning(m)
            else:
                bad = True
        return DB.FailureProcessingResult.ProceedWithRollBack if bad else DB.FailureProcessingResult.Continue


def text_of(error):
    return (u"%s" % error).strip().split("\n")[0][:300] or type(error).__name__


def step(doc, ids, name, items, act, rec, label=lambda x: ""):
    """Runs act on every item in one transaction. An item that fails is undone alone. When Revit refuses the whole
    transaction, the items are tried again one by one, so that one bad item does not cost the others."""
    if not items:
        return
    known = dict(ids.map)
    before = (rec.made, rec.updated, rec.unchanged, rec.failed)
    t = DB.Transaction(doc, name)
    t.Start()
    quiet = Quiet()
    options = t.GetFailureHandlingOptions()
    options.SetFailuresPreprocessor(quiet)
    options.SetClearAfterRollback(True)
    t.SetFailureHandlingOptions(options)
    for item in items:
        kept = dict(ids.map)
        sub = DB.SubTransaction(doc)
        sub.Start()
        try:
            done = act(item)
            sub.Commit()
            if done:
                setattr(rec, done, getattr(rec, done) + 1)
        except Exception as e:
            sub.RollBack()
            ids.map = kept  # the element is undone, so its id goes too
            rec.failed += 1
            rec.note(((label(item) + ": ") if label(item) else "") + text_of(e))
    if t.Commit() == DB.TransactionStatus.Committed:
        for n in quiet.notes:
            rec.note(n)
        return
    ids.map = known
    rec.made, rec.updated, rec.unchanged, rec.failed = before
    if len(items) > 1:
        for item in items:
            step(doc, ids, name, [item], act, rec, label)
    else:
        rec.failed += 1
        for n in quiet.notes or ["Revit refused this item"]:
            rec.note(((label(items[0]) + ": ") if label(items[0]) else "") + n)


def run_task(doc, task, pack, folder, is_new):
    rec, kind = Record(task), task["kind"]
    ids = build.Ids(doc)
    name = lambda op: op.get("name") or op.get("number") or ""
    if kind == "coordinates":
        step(doc, ids, task["title"], [task["coordinates"]], lambda c: build.coordinates(doc, c, is_new), rec)
        if task["coordinates"].get("note"):
            rec.note(task["coordinates"]["note"])
    elif kind in ("levels", "grids", "elements"):
        step(doc, ids, task["title"], task["ops"], lambda op: build.element(doc, ids, op, rec), rec, name)
    elif kind in ("views", "schedules"):
        step(doc, ids, task["title"], task["ops"], lambda op: build.view(doc, ids, op, rec), rec, name)
    elif kind == "sheets":
        step(doc, ids, task["title"], task["ops"], lambda op: build.sheet(doc, ids, op, rec, pack["paper_mm"]), rec, lambda op: op["number"])
    elif kind == "annotate":
        step(doc, ids, task["title"], task["plans"], lambda p: build.tags(doc, ids, p, rec), rec, lambda p: p.split(":", 1)[-1])
    elif kind == "project_info":
        step(doc, ids, task["title"], sorted(task["params"].items()), lambda kv: build.project_info(doc, kv[0], kv[1]), rec)
    elif kind == "links":
        files = dict((f["code"], f["filename"]) for f in pack["files"])

        def one(code):
            path = os.path.join(folder, files[code])
            if not os.path.exists(path):
                raise HandoverError("%s is not in the folder" % files[code])
            return build.link(doc, path, files[code])
        step(doc, ids, task["title"], task["links"], one, rec)
    return rec


def verify(doc, file):
    """Reads the Revit file back and compares it with the handover file. Changes nothing."""
    ids, out = build.Ids(doc), {"coordinates": "not set", "expected": 0, "missing": 0, "moved": 0, "not_in_model": 0, "problems": []}
    wanted = set()
    for task in file["tasks"]:
        if task["kind"] == "coordinates":
            d = build.deviation(doc, task["coordinates"])
            out["coordinates"] = "PASS" if d <= task["coordinates"]["tolerance_mm"] else "FAIL"
            out["problems"].append("Shared coordinates: %s, largest difference %.2f mm at %d control points" % (out["coordinates"], d, len(task["coordinates"]["check"])))
        for op in task.get("ops", []):
            wanted.add(op["bimja_id"])
            out["expected"] += 1
            el = ids.find(op["bimja_id"])
            label = op.get("name") or op.get("number")
            if el is None:
                out["missing"] += 1
                out["problems"].append("%s: %s is missing" % (task["title"], label))
                continue
            off = 0.0
            if op.get("placement") == "level":
                off = abs(el.Elevation - build.ft(op["elevation"])) * 304.8
            elif op.get("placement") == "grid":
                c = el.Curve
                a, d = c.GetEndPoint(0), (c.GetEndPoint(1) - c.GetEndPoint(0)).Normalize()
                for p in (build.xyz(op["start"]), build.xyz(op["end"])):
                    off = max(off, abs((p.X - a.X) * d.Y - (p.Y - a.Y) * d.X) * 304.8)
            elif op.get("placement") == "system_wall":
                c = el.Location.Curve
                a, d = c.GetEndPoint(0), (c.GetEndPoint(1) - c.GetEndPoint(0)).Normalize()
                for p in (build.xyz(op["start"]), build.xyz(op["end"])):
                    off = max(off, abs((p.X - a.X) * d.Y - (p.Y - a.Y) * d.X) * 304.8)
            if off > 1.0:
                out["moved"] += 1
                out["problems"].append("%s: %s is %.0f mm away from the approved position" % (task["title"], label, off))
    for key in ids.map:
        if key not in wanted and ids.find(key) is not None:
            out["not_in_model"] += 1
    if out["not_in_model"]:
        out["problems"].append("%d elements in the file are not in this handover file; they were left as they are" % out["not_in_model"])
    return out


def run_file(app, pack, file, folder, template, chosen, say):
    result = {"code": file["code"], "filename": file["filename"], "saved": False, "coordinates": None, "error": None, "tasks": []}
    path = os.path.join(folder, file["filename"])
    doc = None
    try:
        for d in app.Documents:
            if d.PathName and os.path.normcase(d.PathName) == os.path.normcase(path):
                raise HandoverError("%s is open in Revit; close it and run again" % file["filename"])
        is_new = not os.path.exists(path)
        doc = app.NewProjectDocument(template) if is_new else app.OpenDocumentFile(path)
        for task in file["tasks"]:
            if task["id"] not in chosen:
                continue
            say("%s: %s" % (file["filename"], task["title"]))
            rec = run_task(doc, task, pack, folder, is_new)
            result["tasks"].append(rec.data())
            if task["kind"] == "coordinates" and rec.failed:
                raise HandoverError("not saved: " + "; ".join(rec.problems))
        check = verify(doc, file)
        result["coordinates"] = check["coordinates"]
        result["check"] = check
        if check["coordinates"] == "FAIL":
            raise HandoverError("not saved: the shared coordinates do not match the approved ones")
        if is_new:
            doc.SaveAs(path, DB.SaveAsOptions())  # refuses to write over a file
        else:
            doc.Save()
        result["saved"] = True
    except Exception as e:
        result["error"] = text_of(e)
    finally:
        if doc is not None:
            doc.Close(False)
    return result


def run(app, pack, folder, template, chosen, say=lambda s: None):
    """chosen: the ids of the tasks to run. Returns the receipt, which is also written to the folder after every file."""
    if int(app.VersionNumber) < 2022:
        raise HandoverError("Revit 2022 or newer is needed.")
    receipt = packs.new_receipt(pack, "Revit %s" % app.VersionNumber)
    path = os.path.join(folder, "%s-receipt.json" % pack["id"])
    for file in pack["files"]:
        if any(t["id"] in chosen for t in file["tasks"]):
            receipt["files"].append(run_file(app, pack, file, folder, template, chosen, say))
            packs.write_receipt(receipt, path)
    return receipt, path

# -*- coding: utf-8 -*-
"""Runs the pyRevit extension on a handover file against the simulated Revit.
python run_tests.py <api.json> <handover.json> <changed handover.json> <empty folder>; prints the folder's receipt path."""
from __future__ import print_function
import copy
import io
import json
import os
import sys
import traceback

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path[:0] = [HERE, os.path.join(HERE, "..", "..", "revit", "pyrevit", "Handover.extension", "lib")]
import fake_revit as fake  # noqa: E402

if sys.platform == "cli" and os.name == "posix":
    # IronPython 2.7 on Linux answers False for every file that exists; Revit's IronPython runs on Windows, where it does not
    import System
    os.path.exists = os.path.isfile = lambda p: System.IO.File.Exists(p) or System.IO.Directory.Exists(p)
    os.path.isdir = lambda p: System.IO.Directory.Exists(p)

fake.install(sys.argv[1])
from handover import pack as packs, run  # noqa: E402

if os.environ.get("HANDOVER_TRACE"):  # where a problem came from, while working on the extension
    plain = run.text_of
    run.text_of = lambda e: (traceback.print_exc(), plain(e))[1]

pack, changed, folder = packs.load(sys.argv[2]), packs.load(sys.argv[3]), sys.argv[4]
everything = set(t["id"] for f in pack["files"] for t in f["tasks"])


def go(app, what, name, chosen=everything):
    where = os.path.join(folder, name)
    if not os.path.isdir(where):
        os.mkdir(where)
    return run.run(app, what, where, "template.rte", chosen)


def tasks(receipt, code="A"):
    return dict((t["title"], t) for f in receipt["files"] if f["code"] == code for t in f["tasks"])


def total(receipt, key):
    return sum(t[key] for f in receipt["files"] for t in f["tasks"])


def docs(app, code="A"):
    name = [f["filename"] for f in pack["files"] if f["code"] == code][0]
    return [d for p, d in app.saved.items() if os.path.basename(p) == name][0]


def count(doc, typ):
    return len([e for e in doc.p["els"].values() if e.typ == typ])


# 1. a first run makes every file, with the right things in it
app = fake.App()
first, path = go(app, pack, "first")
for f in first["files"]:
    assert f["saved"] and f["coordinates"] == "PASS" and f["check"]["missing"] == 0 and f["check"]["moved"] == 0, f
    assert all(t["failed"] == 0 for t in f["tasks"]), f
doc = docs(app)
planned = dict((t["title"], t) for t in pack["files"][0]["tasks"])
sheets = [op for t in pack["files"][0]["tasks"] if t["kind"] == "sheets" for op in t["ops"]]
assert count(doc, "ViewSheet") == len(sheets), count(doc, "ViewSheet")
for title, typ in (("Walls", "Wall"), ("Grids", "Grid"), ("Rooms", "Architecture.Room")):
    assert count(doc, typ) == len(planned[title]["ops"]), (title, count(doc, typ))
views = [v for s in sheets for v in s["views"]]
assert views and count(doc, "Viewport") == len(views), "every planned view is on its sheet"
assert count(doc, "Architecture.RoomTag") == len(planned["Rooms"]["ops"]), "rooms are tagged once"
assert any("window tag" in p for p in tasks(first)["Tag rooms, doors and windows in the plans"]["problems"]), "a missing tag family is reported"
assert any("Width" in p for p in tasks(first)["Schedules"]["problems"]), "a missing schedule field is reported"
walls = dict((op["name"], op) for op in planned["Walls"]["ops"])
thick = [e for e in doc.p["els"].values() if e.typ == "WallType" and e.p["Name"] == list(walls.values())[0]["type"]][0]
assert abs(sum(thick.p["layers"]) * 304.8 - list(walls.values())[0]["type_def"]["thickness"]) < 1e-6, "the wall type has the approved thickness"
link = docs(app, "LINK")
assert count(link, "RevitLinkInstance") == len(pack["files"]) - 1
with io.open(path, "rb") as f:
    raw = f.read()
raw.decode("ascii")  # names in any script never break the receipt
assert json.loads(raw.decode("ascii"))["project"] == pack["project"]

# 2. a second run of the same file changes nothing
sizes = dict((p, len(d.p["els"])) for p, d in app.saved.items())
again, _ = go(app, pack, "first")
assert total(again, "made") == total(again, "updated") == total(again, "failed") == 0, [t for f in again["files"] for t in f["tasks"] if t["made"] or t["updated"] or t["failed"]]
assert sizes == dict((p, len(d.p["els"])) for p, d in app.saved.items())

# 3. a changed model updates what changed: the wall in place, its door kept, the moved grid reported and not touched
wall = [w for w in planned["Walls"]["ops"] if w not in [t for t in changed["files"][0]["tasks"] if t["title"] == "Walls"][0]["ops"]]
doors = count(doc, "FamilyInstance")
third, _ = go(app, changed, "first")
t = tasks(third)
assert (t["Walls"]["updated"], t["Walls"]["made"]) == (len(wall), 0) and wall, t["Walls"]
assert t["Grids"]["failed"] == 1 and "move it in Revit" in t["Grids"]["problems"][0], t["Grids"]
assert third["files"][0]["check"]["moved"] == 1 and count(doc, "FamilyInstance") == doors
assert t["Sheets"]["unchanged"] == len(planned["Sheets"]["ops"])

# 4. coordinates: the control points find the direction of true north, and a file they do not match is never saved
fake.SIM["north"] = -1
other, _ = go(fake.App(), pack, "north")
assert all(f["saved"] and f["coordinates"] == "PASS" for f in other["files"])
fake.SIM.update(north=1, shift=0.01)
off, _ = go(fake.App(), pack, "shift")
assert not any(f["saved"] for f in off["files"]) and "not saved" in off["files"][0]["error"], off["files"][0]
assert os.listdir(os.path.join(folder, "shift")) == [pack["id"] + "-receipt.json"]
fake.SIM["shift"] = 0.0

# 5. Revit refusing one element costs that element only
room = planned["Rooms"]["ops"][0]["name"]
fake.SIM["refuse"] = room
one, _ = go(fake.App(), pack, "refuse")
t = tasks(one)["Rooms"]
assert t["failed"] == 1 and t["made"] == len(planned["Rooms"]["ops"]) - 1 and one["files"][0]["saved"] and one["files"][0]["check"]["missing"] == 1, t
fake.SIM["refuse"] = None

# 6. a template without door families: said in plain words, the rest is made
bare, _ = go(fake.App(without=("OST_Doors", "OST_TitleBlocks")), pack, "bare")
t = tasks(bare)
assert t["Doors and windows"]["failed"] and any("no door family" in p for p in t["Doors and windows"]["problems"]) and t["Walls"]["failed"] == 0
assert any("no title block" in p for p in t["Sheets"]["problems"]) and t["Sheets"]["failed"] == 0

# 7. the check sees a hand edit and a deleted element; a file open in Revit is not touched
hand = [e for e in doc.p["els"].values() if e.typ == "Wall"][0]
hand.p["Location"].p["Curve"] = fake.bound(fake.V(100, 100), fake.V(130, 145))
room = [e for e in doc.p["els"].values() if e.typ == "Architecture.Room"][0]
del doc.p["els"][room.p["Id"].p["n"]]
seen = run.verify(doc, changed["files"][0])
assert seen["missing"] == 1 and seen["moved"] == 2, seen
app.Documents = [doc]
busy, _ = go(app, pack, "first")
assert "is open in Revit" in busy["files"][0]["error"] and not busy["files"][0]["saved"]

# 8. files that are not an approved handover are refused
for key, value in (("approved", {}), ("format", "x"), ("version", 9)):
    bad = copy.deepcopy(pack)
    bad[key] = value
    p = os.path.join(folder, "bad.json")
    packs.write_receipt(bad, p)
    try:
        packs.load(p)
        raise AssertionError(key + " was accepted")
    except packs.HandoverError:
        pass
bad = copy.deepcopy(pack)
bad["files"][0]["filename"] = "..\\outside.rvt"
packs.write_receipt(bad, p)
try:
    packs.load(p)
    raise AssertionError("a path was accepted as a file name")
except packs.HandoverError:
    pass
print(path)

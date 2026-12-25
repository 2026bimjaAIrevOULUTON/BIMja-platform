# -*- coding: utf-8 -*-
"""Makes the operations of a handover file with the Revit API. Lengths arrive in mm; Revit works in feet.

Every element made here carries the id it has in the approved model and a fingerprint of the operation it was made
from, so a second run changes only what changed and never makes a duplicate.
"""
import math

import System
from Autodesk.Revit import DB
from Autodesk.Revit.DB import ExtensibleStorage as ES
from Autodesk.Revit.DB import Structure
from System.Collections.Generic import List

from handover.pack import HandoverError, fingerprint

SCHEMA = System.Guid("5d0f3f0e-7c53-4b7e-9b51-2f0c8a4e6d17")
CREATED, UPDATED, SAME = "made", "updated", "unchanged"


def ft(mm):
    return mm / 304.8


def xyz(p, z=0.0):
    return DB.XYZ(ft(p[0]), ft(p[1]), ft((p[2] if len(p) > 2 else 0.0) + z))


def every(doc, cls):
    return list(DB.FilteredElementCollector(doc).OfClass(cls))


def category(name):
    bic = getattr(DB.BuiltInCategory, name, None)
    if bic is None:
        raise HandoverError("%s is not a category in this Revit version" % name)
    return bic


def rename(el, name):
    """Gives the name, or the name with a number when the file already uses it."""
    for i in range(1, 50):
        try:
            el.Name = name if i == 1 else "%s (%d)" % (name, i)
            return
        except Exception:
            pass
    raise HandoverError("the name %s could not be given" % name)


# ---------- ids ----------
def schema():
    s = ES.Schema.Lookup(SCHEMA)
    if s is None:
        b = ES.SchemaBuilder(SCHEMA)
        b.SetSchemaName("HandoverElement")
        b.SetReadAccessLevel(ES.AccessLevel.Public)
        b.SetWriteAccessLevel(ES.AccessLevel.Public)
        b.AddSimpleField("SourceId", System.String)
        b.AddSimpleField("Fingerprint", System.String)
        s = b.Finish()
    return s


class Ids(object):
    def __init__(self, doc):
        self.doc, self.schema, self.map = doc, schema(), {}
        for el in DB.FilteredElementCollector(doc).WherePasses(ES.ExtensibleStorageFilter(SCHEMA)):
            e = el.GetEntity(self.schema)
            if e.IsValid():
                self.map[e.Get[System.String]("SourceId")] = (el.Id, e.Get[System.String]("Fingerprint"))

    def find(self, key):
        hit = self.map.get(key)
        return self.doc.GetElement(hit[0]) if hit else None

    def same(self, key, op):
        return self.find(key) is not None and self.map[key][1] == fingerprint(op)

    def put(self, el, key, op):
        e = ES.Entity(self.schema)
        e.Set[System.String]("SourceId", key)
        e.Set[System.String]("Fingerprint", fingerprint(op))
        el.SetEntity(e)
        self.map[key] = (el.Id, fingerprint(op))


# ---------- types ----------
def set_thickness(typ, mm):
    cs = typ.GetCompoundStructure()
    if cs is None or not mm:
        return
    widths = [layer.Width for layer in cs.GetLayers()]
    if not widths:
        return
    core = [i for i in range(len(widths)) if cs.GetFirstCoreLayerIndex() <= i <= cs.GetLastCoreLayerIndex()] or list(range(len(widths)))
    main = max(core, key=lambda i: widths[i])
    rest = sum(widths) - widths[main]
    if ft(mm) > rest:
        cs.SetLayerWidth(main, ft(mm) - rest)
    else:  # thinner than the finishes of the type it was copied from
        for i in range(len(widths)):
            cs.SetLayerWidth(i, ft(mm) if i == main else 0.0)
    typ.SetCompoundStructure(cs)


def type_name(t):
    return DB.Element.Name.__get__(t)  # IronPython hides Name on some element types


def layered_type(doc, cls, name, definition):
    types = [t for t in every(doc, cls) if (cls is not DB.WallType or t.Kind == DB.WallKind.Basic) and (cls is not DB.FloorType or not t.IsFoundationSlab)]
    if not types:
        raise HandoverError("the Revit template has no %s to start from" % cls.__name__)
    for t in types:
        if type_name(t) == name:
            return t
    made = types[0].Duplicate(name)
    set_thickness(made, (definition or {}).get("thickness"))
    return made


def symbols(doc, bic=None):
    c = DB.FilteredElementCollector(doc).OfClass(DB.FamilySymbol)
    return list(c.OfCategory(bic) if bic is not None else c)


def active(doc, sym):
    if not sym.IsActive:
        sym.Activate()
        doc.Regenerate()
    return sym


def opening_symbol(doc, op, rec):
    """A door or window type of the wanted size, copied from the first family of that category in the file."""
    found = symbols(doc, category(op["category"]))
    if not found:
        raise HandoverError("the Revit template has no %s family; load one and run again" % ("door" if op["category"] == "OST_Doors" else "window"))
    for s in found:
        if type_name(s) == op["type"]:
            return active(doc, s)
    s = found[0].Duplicate(op["type"])
    door = op["category"] == "OST_Doors"
    for key, bips in (("width", (DB.BuiltInParameter.DOOR_WIDTH if door else DB.BuiltInParameter.WINDOW_WIDTH, DB.BuiltInParameter.FAMILY_WIDTH_PARAM)),
                      ("height", (DB.BuiltInParameter.DOOR_HEIGHT if door else DB.BuiltInParameter.WINDOW_HEIGHT, DB.BuiltInParameter.FAMILY_HEIGHT_PARAM))):
        for bip in bips:
            p = s.get_Parameter(bip)
            if p is not None and not p.IsReadOnly:
                p.Set(ft(op["type_def"][key]))
                break
        else:
            rec.note("%s: the family %s has no editable %s, so it keeps its own" % (op["type"], s.FamilyName, key))
    rec.note("%s was copied from the family %s; swap the family in Revit if another is wanted" % (op["type"], s.FamilyName))
    return active(doc, s)


# ---------- elements ----------
def level_of(ids, op):
    lv = ids.find(op.get("level"))
    if lv is None:
        raise HandoverError("the level %s is not in the file; run its levels task first" % op.get("level_name"))
    return lv


def outline(points, z):
    """A closed loop, without repeated points or points in the middle of a straight side."""
    pts = []
    for p in points:
        q = DB.XYZ(ft(p[0]), ft(p[1]), z)
        if not pts or pts[-1].DistanceTo(q) > 0.003:
            pts.append(q)
    if len(pts) > 2 and pts[0].DistanceTo(pts[-1]) < 0.003:
        pts.pop()
    n = len(pts)
    pts = [p for i, p in enumerate(pts) if (p - pts[i - 1]).Normalize().CrossProduct((pts[(i + 1) % n] - p).Normalize()).GetLength() > 1e-6]
    if len(pts) < 3:
        raise HandoverError("the outline has fewer than 3 corners")
    return [DB.Line.CreateBound(p, pts[(i + 1) % len(pts)]) for i, p in enumerate(pts)]


def loop_of(lines):
    loop = DB.CurveLoop()
    for line in lines:
        loop.Append(line)
    return loop


def make_level(doc, ids, op, rec, old):
    z, levels = ft(op["elevation"]), every(doc, DB.Level)
    lv = old or next((x for x in levels if x.Name == op["name"]), None) or next((x for x in levels if abs(x.Elevation - z) < 1e-4), None)
    if lv is None:
        lv = DB.Level.Create(doc, z)
    elif abs(lv.Elevation - z) > 1e-6:
        lv.Elevation = z
    if lv.Name != op["name"]:
        rename(lv, op["name"])
    return lv


def make_grid(doc, ids, op, rec, old):
    if old is not None:  # deleting a grid would take its dimensions with it
        raise HandoverError("grid %s changed in the approved model; move it in Revit (Check file says by how much)" % op["name"])
    g = DB.Grid.Create(doc, DB.Line.CreateBound(xyz(op["start"]), xyz(op["end"])))
    rename(g, op["name"])
    return g


def make_wall(doc, ids, op, rec, old):
    lv = level_of(ids, op)
    a, b = xyz(op["start"]), xyz(op["end"])
    line = DB.Line.CreateBound(DB.XYZ(a.X, a.Y, lv.Elevation), DB.XYZ(b.X, b.Y, lv.Elevation))
    typ = layered_type(doc, DB.WallType, op["type"], op["type_def"])
    if old is None:
        return DB.Wall.Create(doc, line, typ.Id, lv.Id, ft(op["height"]), 0.0, False, bool(op["type_def"].get("structural")))
    old.Location.Curve = line  # changed in place: its doors and windows stay
    if old.WallType.Id != typ.Id:
        old.ChangeTypeId(typ.Id)
    old.get_Parameter(DB.BuiltInParameter.WALL_BASE_CONSTRAINT).Set(lv.Id)
    old.get_Parameter(DB.BuiltInParameter.WALL_HEIGHT_TYPE).Set(DB.ElementId.InvalidElementId)
    old.get_Parameter(DB.BuiltInParameter.WALL_USER_HEIGHT_PARAM).Set(ft(op["height"]))
    return old


def make_floor(doc, ids, op, rec, old):
    lv = level_of(ids, op)
    loops = List[DB.CurveLoop]()
    loops.Add(loop_of(outline(op["boundary"], lv.Elevation)))
    el = DB.Floor.Create(doc, loops, layered_type(doc, DB.FloorType, op["type"], op["type_def"]).Id, lv.Id)
    if op.get("offset"):
        el.get_Parameter(DB.BuiltInParameter.FLOOR_HEIGHTABOVELEVEL_PARAM).Set(ft(op["offset"]))
    return el


def make_roof(doc, ids, op, rec, old):
    lv = level_of(ids, op)
    lines = outline(op["boundary"], lv.Elevation)
    if op.get("overhang"):
        loop = loop_of(lines)
        try:
            tries = [DB.CurveLoop.CreateViaOffset(loop, s * ft(op["overhang"]), DB.XYZ.BasisZ) for s in (1, -1)]
            lines = list(max(tries, key=lambda x: x.GetExactLength()))
        except Exception:
            rec.note("%s: the overhang could not be made; the roof follows its outline" % op["name"])
    arr = DB.CurveArray()
    for line in lines:
        arr.Append(line)
    made = doc.Create.NewFootPrintRoof(arr, lv, layered_type(doc, DB.RoofType, op["type"], op["type_def"]))
    return made[0] if isinstance(made, tuple) else made  # IronPython returns the out argument beside the roof


def make_room(doc, ids, op, rec, old):
    p = xyz(op["at"])
    room = doc.Create.NewRoom(level_of(ids, op), DB.UV(p.X, p.Y))
    room.Name = op["name"]
    if op.get("number"):
        room.Number = "%s" % op["number"]
    return room


def make_hosted(doc, ids, op, rec, old):
    host = ids.find(op["host"])
    if host is None:
        raise HandoverError("its wall is not in the file")
    lv, at = level_of(ids, op), xyz(op["at"])
    p = DB.XYZ(at.X, at.Y, lv.Elevation + ft(op.get("sill") or 0))
    el = doc.Create.NewFamilyInstance(p, opening_symbol(doc, op, rec), host, lv, Structure.StructuralType.NonStructural)
    if op.get("sill") is not None:
        sill = el.get_Parameter(DB.BuiltInParameter.INSTANCE_SILL_HEIGHT_PARAM)
        if sill is not None and not sill.IsReadOnly:
            sill.Set(ft(op["sill"]))
    return el


def make_shape(doc, ids, op, rec, old):
    z = level_of(ids, op).Elevation
    verts = [DB.XYZ(ft(v[0]), ft(v[1]), ft(v[2]) + z) for v in op["mesh"]["verts"]]
    b = DB.TessellatedShapeBuilder()
    b.Target = DB.TessellatedShapeBuilderTarget.AnyGeometry
    b.Fallback = DB.TessellatedShapeBuilderFallback.Mesh
    b.OpenConnectedFaceSet(False)
    for face in op["mesh"]["faces"]:
        for k in range(1, len(face) - 1):  # triangles, so every face is flat
            tri = [verts[face[0]], verts[face[k]], verts[face[k + 1]]]
            if (tri[1] - tri[0]).CrossProduct(tri[2] - tri[0]).GetLength() < 1e-9:
                continue
            corners = List[DB.XYZ]()
            for v in tri:
                corners.Add(v)
            b.AddFace(DB.TessellatedFace(corners, DB.ElementId.InvalidElementId))
    b.CloseConnectedFaceSet()
    b.Build()
    cat = DB.ElementId(category(op["category"]))
    if not DB.DirectShape.IsValidCategoryId(cat, doc):
        cat = DB.ElementId(DB.BuiltInCategory.OST_GenericModel)
    ds = DB.DirectShape.CreateElement(doc, cat)
    ds.SetShape(b.GetBuildResult().GetGeometricalObjects())
    ds.Name = op["name"]
    return ds


def make_instance(doc, ids, op, rec, old):
    sym = next((s for s in symbols(doc) if s.FamilyName == op["family"]), None)
    if sym is None:
        rec.note("the family %s is not loaded, so it is a fixed shape; load the family and run again on a new file for real instances" % op["family"])
        return make_shape(doc, ids, op, rec, old)
    lv, p = level_of(ids, op), xyz(op["at"])
    at = DB.XYZ(p.X, p.Y, lv.Elevation + p.Z)
    el = doc.Create.NewFamilyInstance(at, active(doc, sym), lv, Structure.StructuralType.NonStructural)
    if op.get("rotation_deg"):
        DB.ElementTransformUtils.RotateElement(doc, el.Id, DB.Line.CreateBound(at, at + DB.XYZ.BasisZ), math.radians(op["rotation_deg"]))
    return el


MAKERS = {"level": make_level, "grid": make_grid, "system_wall": make_wall, "system_floor": make_floor, "footprint_roof": make_roof,
          "room": make_room, "wall_hosted": make_hosted, "direct_shape": make_shape, "point": make_instance}


def element(doc, ids, op, rec):
    key = op["bimja_id"]
    if ids.same(key, op):
        return SAME
    old = ids.find(key)
    if old is not None and op["placement"] not in ("level", "grid", "system_wall"):
        doc.Delete(old.Id)
        old = None
        done = UPDATED
    else:
        done = UPDATED if old is not None else CREATED
    make = MAKERS.get(op["placement"])
    if make is None:
        raise HandoverError("%s cannot be made by these buttons" % op["placement"])
    el = make(doc, ids, op, rec, old)
    if op.get("mark"):
        el.get_Parameter(DB.BuiltInParameter.ALL_MODEL_MARK).Set(op["mark"])
    for name, value in (op.get("params") or {}).items():
        if name == "Mark":
            continue  # set above
        p = el.get_Parameter(DB.BuiltInParameter.IFC_EXPORT_ELEMENT_AS) if name == "IfcExportAs" else el.LookupParameter(name)
        if p is None or p.IsReadOnly or p.StorageType != DB.StorageType.String:
            rec.note("the parameter %s is not in this file, so its values were left out" % name)
        else:
            p.Set("%s" % value)
    ids.put(el, key, op)
    return done


# ---------- views, schedules, sheets, tags ----------
def corners(box):
    a, b = xyz(box["min"]), xyz(box["max"])
    return [DB.XYZ(x, y, z) for x in (a.X, b.X) for y in (a.Y, b.Y) for z in (a.Z, b.Z)]


def crop(doc, view, box):
    doc.Regenerate()
    old = view.CropBox
    pts = [old.Transform.Inverse.OfPoint(p) for p in corners(box)]
    new = DB.BoundingBoxXYZ()
    new.Transform = old.Transform
    new.Min = DB.XYZ(min(p.X for p in pts), min(p.Y for p in pts), old.Min.Z)
    new.Max = DB.XYZ(max(p.X for p in pts), max(p.Y for p in pts), old.Max.Z)
    view.CropBox = new
    view.CropBoxActive = True
    view.CropBoxVisible = False
    return pts


def family_type(doc, *families):
    types = every(doc, DB.ViewFamilyType)
    for f in families:
        for t in types:
            if t.ViewFamily == f:
                return t.Id
    raise HandoverError("the Revit template has no %s view type" % families[0])


def elevation_view(doc, op):
    look = xyz(op["direction"]).Normalize()
    plan = next((v for v in every(doc, DB.ViewPlan) if not v.IsTemplate and v.ViewType in (DB.ViewType.FloorPlan, DB.ViewType.EngineeringPlan)), None)
    if plan is None:
        raise HandoverError("an elevation needs a floor plan in the file")
    marker = DB.ElevationMarker.CreateElevationMarker(doc, family_type(doc, DB.ViewFamily.Elevation), xyz(op["at"]), int(op.get("scale") or 100))
    for i in range(marker.MaximumViewCount):  # which arrow looks which way depends on the marker: try them
        v = marker.CreateElevation(doc, plan.Id, i)
        doc.Regenerate()
        if v.ViewDirection.DotProduct(look) < -0.99:  # ViewDirection points from the building to the viewer
            return v
        doc.Delete(v.Id)
    raise HandoverError("no arrow of the elevation marker looks in the direction of %s" % op["name"])


def section_view(doc, op, rec):
    a, b = xyz(op["box"]["min"]), xyz(op["box"]["max"])
    look, up = xyz(op["direction"]).Normalize(), DB.XYZ.BasisZ
    right = up.CrossProduct(look)
    t = DB.Transform.Identity
    t.Origin = (a + b) / 2.0
    t.BasisX, t.BasisY, t.BasisZ = right, up, look
    half = (b - a) / 2.0
    w = abs(half.X * right.X) + abs(half.Y * right.Y)
    d = abs(half.X * look.X) + abs(half.Y * look.Y)
    box = DB.BoundingBoxXYZ()
    box.Transform = t
    box.Min, box.Max = DB.XYZ(-w, -abs(half.Z), -d), DB.XYZ(w, abs(half.Z), d)
    v = DB.ViewSection.CreateSection(doc, family_type(doc, DB.ViewFamily.Section), box)
    doc.Regenerate()
    if v.ViewDirection.DotProduct(look) > -0.99:
        rec.note("%s looks the other way from the plan; flip it in Revit" % op["name"])
    return v


def schedule_view(doc, spec, rec):
    v = DB.ViewSchedule.CreateSchedule(doc, DB.ElementId(category(spec["category"])))
    d, added = v.Definition, {}
    offered = dict((f.GetName(doc), f) for f in d.GetSchedulableFields())
    for name in spec["fields"]:
        if name in offered:
            added[name] = d.AddField(offered[name])
        else:
            rec.note("the schedule field %s is not available in this file (field names follow Revit's language)" % name)
    for name in spec.get("sort") or []:
        if name in added:
            d.AddSortGroupField(DB.ScheduleSortGroupField(added[name].FieldId))
    flt = spec.get("filter")
    if flt and flt["field"] in added:
        d.AddFilter(DB.ScheduleFilter(added[flt["field"]].FieldId, DB.ScheduleFilterType.Equal, "%s" % flt.get("equals", "")))
    return v


def view(doc, ids, op, rec):
    if ids.find(op["bimja_id"]) is not None:
        return SAME  # a view may hold notes and dimensions by now: it is never made again
    kind = op["kind"]
    plans = {"floor_plan": (DB.ViewFamily.FloorPlan,), "ceiling_plan": (DB.ViewFamily.CeilingPlan,), "structural_plan": (DB.ViewFamily.StructuralPlan, DB.ViewFamily.FloorPlan)}
    if kind in plans:
        v = DB.ViewPlan.Create(doc, family_type(doc, *plans[kind]), level_of(ids, op).Id)
    elif kind == "elevation":
        v = elevation_view(doc, op)
    elif kind == "section":
        v = section_view(doc, op, rec)
    elif kind == "3d":
        v = DB.View3D.CreateIsometric(doc, family_type(doc, DB.ViewFamily.ThreeDimensional))
        if op.get("box"):
            box = DB.BoundingBoxXYZ()
            box.Min, box.Max = xyz(op["box"]["min"]), xyz(op["box"]["max"])
            v.SetSectionBox(box)
    elif kind == "drafting":
        v = DB.ViewDrafting.Create(doc, family_type(doc, DB.ViewFamily.Drafting))
    elif kind == "schedule":
        v = schedule_view(doc, op["schedule"], rec)
    else:
        raise HandoverError("a %s cannot be made by these buttons" % kind.replace("_", " "))
    rename(v, op["name"])
    if kind != "schedule" and op.get("scale"):
        v.Scale = int(op["scale"])
    if op.get("box") and (kind in plans or kind == "elevation"):
        pts = crop(doc, v, op["box"])
        far = v.get_Parameter(DB.BuiltInParameter.VIEWER_BOUND_OFFSET_FAR) if kind == "elevation" else None
        if far is not None and not far.IsReadOnly:
            far.Set(max(abs(p.Z) for p in pts))
    if op.get("detail_level"):
        v.DetailLevel = {"coarse": DB.ViewDetailLevel.Coarse, "medium": DB.ViewDetailLevel.Medium, "fine": DB.ViewDetailLevel.Fine}[op["detail_level"]]
    if op.get("template"):
        t = next((x for x in every(doc, DB.View) if x.IsTemplate and x.Name == op["template"]), None)
        if t is None:
            rec.note("there is no view template named %s in this file" % op["template"])
        else:
            v.ViewTemplateId = t.Id
    for name in op.get("hide_categories") or []:
        cat = DB.ElementId(category(name))
        if v.CanCategoryBeHidden(cat):
            v.SetCategoryHidden(cat, True)
    if op.get("filters"):
        rec.note("%s: its view filters were left out; set them in a view template" % op["name"])
    ids.put(v, op["bimja_id"], op)
    return CREATED


def sheet(doc, ids, op, rec, paper):
    s = ids.find(op["bimja_id"])
    done = SAME if ids.same(op["bimja_id"], op) else UPDATED
    if s is None:
        done = CREATED
        if any(x.SheetNumber == op["number"] for x in every(doc, DB.ViewSheet)):
            raise HandoverError("the sheet number %s is already used in this file" % op["number"])
        blocks, want = symbols(doc, DB.BuiltInCategory.OST_TitleBlocks), op.get("titleblock")
        tb = next((t for t in blocks if want in (type_name(t), t.FamilyName)), None) if want else None
        if want and tb is None:
            rec.note("there is no title block named %s in this file" % want)
        if tb is None and blocks:
            tb = blocks[0]
        if tb is None:
            rec.note("the Revit template has no title block; the sheets are empty frames")
        s = DB.ViewSheet.Create(doc, active(doc, tb).Id if tb is not None else DB.ElementId.InvalidElementId)
        s.SheetNumber = op["number"]
    if done != SAME:
        s.Name = op["name"]
    doc.Regenerate()
    # the plan lays views out on its paper size; the title block in the file may be another size or start elsewhere
    lo, hi = s.Outline.Min, s.Outline.Max
    w, h = hi.U - lo.U, hi.V - lo.V
    if w < 0.1 or h < 0.1:
        lo, w, h = DB.UV(0.0, 0.0), ft(paper[0]), ft(paper[1])
    elif abs(w - ft(paper[0])) > ft(15) or abs(h - ft(paper[1])) > ft(15):
        rec.note("the title block is %d x %d mm and the plan was made for %d x %d mm: check the scales on the sheets" % (round(w * 304.8), round(h * 304.8), paper[0], paper[1]))

    def place(at):
        return DB.XYZ(lo.U + w * at[0] / paper[0], lo.V + h * at[1] / paper[1], 0.0)
    for item in op["views"]:
        v = ids.find(item["view"])
        if v is None:
            rec.note("sheet %s: %s is not in the file" % (op["number"], item["view"].split(":", 1)[-1]))
        elif DB.Viewport.CanAddViewToSheet(doc, s.Id, v.Id):
            DB.Viewport.Create(doc, s.Id, v.Id, place(item["at"]))
    here = [x.ScheduleId for x in every(doc, DB.ScheduleSheetInstance) if x.OwnerViewId == s.Id]
    for item in op["schedules"]:
        v = ids.find(item["view"])
        if v is None:
            rec.note("sheet %s: %s is not in the file" % (op["number"], item["view"].split(":", 1)[-1]))
        elif v.Id not in here:
            DB.ScheduleSheetInstance.Create(doc, s.Id, v.Id, place(item["at"]))
    if done != SAME:
        for name, value in (op.get("params") or {}).items():
            p = s.LookupParameter(name)
            if p is None or p.IsReadOnly or p.StorageType != DB.StorageType.String:
                rec.note("the sheet parameter %s is not in this file" % name)
            else:
                p.Set("%s" % value)
        if op.get("revision"):
            r = DB.Revision.Create(doc)
            r.Description, r.RevisionDate = op["revision"]["description"], op["revision"]["date"]
            all_ids = s.GetAdditionalRevisionIds()
            all_ids.Add(r.Id)
            s.SetAdditionalRevisionIds(all_ids)
        ids.put(s, op["bimja_id"], op)
    return done


def tags(doc, ids, plan_id, rec):
    """Tags rooms, doors and windows in one plan; a plan that already has tags of a kind keeps them as they are."""
    v = ids.find(plan_id)
    if v is None:
        raise HandoverError("%s is not in the file" % plan_id.split(":", 1)[-1])
    doc.Regenerate()
    count = 0

    def seen(cat):
        return list(DB.FilteredElementCollector(doc, v.Id).OfCategory(cat).WhereElementIsNotElementType())
    for what, tag, label in ((DB.BuiltInCategory.OST_Rooms, DB.BuiltInCategory.OST_RoomTags, "room"), (DB.BuiltInCategory.OST_Doors, DB.BuiltInCategory.OST_DoorTags, "door"),
                             (DB.BuiltInCategory.OST_Windows, DB.BuiltInCategory.OST_WindowTags, "window")):
        items = [e for e in seen(what) if e.Location is not None]
        if not items or seen(tag):
            continue
        if not symbols(doc, tag):
            rec.note("there is no %s tag family in this file, so nothing was tagged with it" % label)
            continue
        for e in items:
            p = e.Location.Point
            if label == "room":
                doc.Create.NewRoomTag(DB.LinkElementId(e.Id), DB.UV(p.X, p.Y), v.Id)
            else:
                DB.IndependentTag.Create(doc, v.Id, DB.Reference(e), False, DB.TagMode.TM_ADDBY_CATEGORY, DB.TagOrientation.Horizontal, p)
            count += 1
    rec.made += count
    return None


# ---------- coordinates ----------
def deviation(doc, spec):
    """The largest distance, in mm, between where the control points should be in shared coordinates and where they are."""
    loc, worst = doc.ActiveProjectLocation, 0.0
    for c in spec["check"]:
        p = loc.GetProjectPosition(xyz(c["model_mm"]))
        got = (p.EastWest * 304.8, p.NorthSouth * 304.8, p.Elevation * 304.8)
        worst = max(worst, math.sqrt(sum((g - e * 1000.0) ** 2 for g, e in zip(got, c["shared_m"]))))
    return worst


def coordinates(doc, spec, is_new):
    if deviation(doc, spec) <= spec["tolerance_mm"]:
        return SAME
    if not is_new:
        raise HandoverError("the shared coordinates of this file are %.0f mm away from the approved ones; they were not changed" % deviation(doc, spec))
    angle = math.radians(spec["rotation_deg"])
    for sign in (1, -1):  # the control points decide which way Revit counts the angle
        at = DB.ProjectPosition(ft(spec["easting"] * 1000), ft(spec["northing"] * 1000), ft(spec["elevation"] * 1000), sign * angle)
        doc.ActiveProjectLocation.SetProjectPosition(DB.XYZ.Zero, at)
        doc.Regenerate()
        if deviation(doc, spec) <= spec["tolerance_mm"]:
            return CREATED
    raise HandoverError("the control points are %.1f mm away from the approved coordinates" % deviation(doc, spec))


def link(doc, path, name):
    if any(type_name(t) == name for t in every(doc, DB.RevitLinkType)):
        return SAME
    made = DB.RevitLinkType.Create(doc, DB.ModelPathUtils.ConvertUserVisiblePathToModelPath(path), DB.RevitLinkOptions(False))
    DB.RevitLinkInstance.Create(doc, made.ElementId, DB.ImportPlacement.Origin)
    return CREATED


def project_info(doc, name, value):
    p = doc.ProjectInformation.LookupParameter(name)
    if p is None or p.IsReadOnly or p.StorageType != DB.StorageType.String:
        raise HandoverError("the project information has no text parameter %s" % name)
    if p.AsString() == "%s" % value:
        return SAME
    p.Set("%s" % value)
    return UPDATED

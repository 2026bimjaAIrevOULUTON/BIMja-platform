using System;
using System.Collections.Generic;
using System.Linq;
using System.Text.Json.Nodes;
using Autodesk.Revit.DB;
using Autodesk.Revit.DB.Architecture;
using Autodesk.Revit.DB.Electrical;
using Autodesk.Revit.DB.Mechanical;
using Autodesk.Revit.DB.Plumbing;
using Autodesk.Revit.DB.Structure;

namespace BIMja.Bridge
{
    /// <summary>Create-or-update ("upsert") of every placement type, and modify operations on existing elements.</summary>
    internal static class Elements
    {
        public static Element Upsert(Document doc, JsonObject op, List<string> w)
        {
            var id = J.Str(op, "bimja_id") ?? throw new BridgeException("bimja_id is required");
            var existing = Ids.Find(doc, id);
            var placement = J.Str(op, "placement");
            Element el = placement switch
            {
                "level" => Level(doc, op, existing),
                "grid" => Grid(doc, op, existing),
                "system_wall" => WallOf(doc, op, existing),
                "system_floor" => Recreate(doc, existing, () => FloorOf(doc, op)),
                "system_ceiling" => Recreate(doc, existing, () => CeilingOf(doc, op)),
                "footprint_roof" => Recreate(doc, existing, () => RoofOf(doc, op, w)),
                "room" => Recreate(doc, existing, () => RoomOf(doc, op)),
                "space" => Recreate(doc, existing, () => SpaceOf(doc, op)),
                "wall_hosted" => Hosted(doc, op, existing, w),
                "point" or "structural_column" or "line" or "face_hosted" or "view_specific" => Instance(doc, op, existing, placement, w),
                "mep_curve" => Recreate(doc, existing, () => Mep.Segment(doc, J.Str(op, "category"), op, J.P(op, "start"), J.P(op, "end"), w)),
                "direct_shape" => Shape(doc, op, existing),
                "annotation" => Recreate(doc, existing, () => Tag(doc, op)),
                _ => throw new BridgeException($"placement {placement} is not supported by this version of the bridge"),
            };
            if (el == null) throw new BridgeException("Revit did not create the element");
            Ids.Set(el, id);
            var name = J.Str(op, "name");
            if (name != null && (el is DirectShape)) el.Name = name;
            var mark = J.Str(op, "mark");
            if (mark != null) el.get_Parameter(BuiltInParameter.ALL_MODEL_MARK)?.Set(mark);
            if (J.Obj(op, "params") is JsonObject ps) Params.SetMany(el, ps, w);
            return el;
        }

        static Element Recreate(Document doc, Element existing, Func<Element> make)
        {
            // sketch-based and room-like elements are replaced as a whole when they change
            if (existing != null) { Ids.Forget(doc, existing.Id); doc.Delete(existing.Id); }
            return make();
        }

        // ---------- levels and grids ----------
        public static Level LevelFor(Document doc, JsonObject op)
        {
            var key = J.Str(op, "level"); if (key == null) return null;
            if (Ids.Find(doc, key) is Level byId) return byId;
            var name = J.Str(op, "level_name");
            var levels = new FilteredElementCollector(doc).OfClass(typeof(Level)).Cast<Level>().ToList();
            var byName = levels.FirstOrDefault(l => l.Name == name);
            if (byName != null) { Ids.Set(byName, key); return byName; }
            var elev = J.Num(op, "level_elevation");
            if (elev != null)
            {
                var near = levels.FirstOrDefault(l => Math.Abs(l.Elevation - J.Ft(elev.Value)) < 1e-4);
                if (near != null) { Ids.Set(near, key); return near; }
                var made = Autodesk.Revit.DB.Level.Create(doc, J.Ft(elev.Value));
                if (name != null) TryName(made, name);
                Ids.Set(made, key); return made;
            }
            throw new BridgeException($"level {key} is not in Revit yet; send the levels first (revit_sync)");
        }
        static Level NeedLevel(Document doc, JsonObject op) => LevelFor(doc, op) ?? throw new BridgeException("level is required");

        static Element Level(Document doc, JsonObject op, Element existing)
        {
            var elev = J.Ft(J.Num(op, "elevation") ?? throw new BridgeException("elevation is required"));
            var name = J.Str(op, "name");
            var lv = existing as Level ?? new FilteredElementCollector(doc).OfClass(typeof(Level)).Cast<Level>().FirstOrDefault(l => l.Name == name || Math.Abs(l.Elevation - elev) < 1e-4);
            if (lv == null) lv = Autodesk.Revit.DB.Level.Create(doc, elev);
            else if (Math.Abs(lv.Elevation - elev) > 1e-6) lv.Elevation = elev;
            if (name != null && lv.Name != name) TryName(lv, name);
            return lv;
        }

        static Element Grid(Document doc, JsonObject op, Element existing)
        {
            var line = Line.CreateBound(J.P(op, "start"), J.P(op, "end"));
            if (existing != null) { Ids.Forget(doc, existing.Id); doc.Delete(existing.Id); }
            var g = Autodesk.Revit.DB.Grid.Create(doc, line);
            var name = J.Str(op, "name"); if (name != null) TryName(g, name);
            return g;
        }

        static void TryName(Element e, string name)
        {
            try { e.Name = name; }
            catch { for (int i = 2; i < 50; i++) { try { e.Name = $"{name} ({i})"; return; } catch { } } }
        }

        // ---------- walls ----------
        static Element WallOf(Document doc, JsonObject op, Element existing)
        {
            var level = NeedLevel(doc, op);
            var z = level.Elevation;
            var a = J.P(op, "start"); var b = J.P(op, "end");
            var line = Line.CreateBound(new XYZ(a.X, a.Y, z), new XYZ(b.X, b.Y, z));
            var type = Types.Wall(doc, J.Str(op, "type"), J.Obj(op, "type_def"));
            var height = J.Ft(J.Num(op, "height") ?? 3000);
            var structural = J.Bool(J.Obj(op, "type_def"), "structural");
            if (existing is Wall wall)
            {
                if (wall.Location is LocationCurve lc) lc.Curve = line;
                if (wall.WallType.Id != type.Id) wall.ChangeTypeId(type.Id);
                wall.get_Parameter(BuiltInParameter.WALL_BASE_CONSTRAINT)?.Set(level.Id);
                wall.get_Parameter(BuiltInParameter.WALL_HEIGHT_TYPE)?.Set(ElementId.InvalidElementId);
                wall.get_Parameter(BuiltInParameter.WALL_USER_HEIGHT_PARAM)?.Set(height);
                return wall;
            }
            return Wall.Create(doc, line, type.Id, level.Id, height, 0, false, structural);
        }

        // ---------- floors, ceilings, roofs ----------
        public static CurveLoop Loop(JsonObject op, string key, double zFt)
        {
            var pts = J.Points(op, key).Select(p => new XYZ(p.X, p.Y, zFt)).ToList();
            var clean = new List<XYZ>();
            foreach (var p in pts) if (clean.Count == 0 || clean[clean.Count - 1].DistanceTo(p) > 0.003) clean.Add(p);
            if (clean.Count > 2 && clean[0].DistanceTo(clean[clean.Count - 1]) < 0.003) clean.RemoveAt(clean.Count - 1);
            // drop points that sit on a straight line between their neighbours (Revit sketches dislike them)
            var simple = new List<XYZ>();
            for (int i = 0; i < clean.Count; i++)
            {
                var prev = clean[(i - 1 + clean.Count) % clean.Count]; var next = clean[(i + 1) % clean.Count]; var p = clean[i];
                var d1 = (p - prev).Normalize(); var d2 = (next - p).Normalize();
                if (d1.CrossProduct(d2).GetLength() > 1e-6) simple.Add(p);
            }
            if (simple.Count < 3) throw new BridgeException($"{key} needs at least 3 corners");
            var loop = new CurveLoop();
            for (int i = 0; i < simple.Count; i++) loop.Append(Line.CreateBound(simple[i], simple[(i + 1) % simple.Count]));
            return loop;
        }

        static Element FloorOf(Document doc, JsonObject op)
        {
            var level = NeedLevel(doc, op);
            var type = Types.Floor(doc, J.Str(op, "type"), J.Obj(op, "type_def"));
            var f = Floor.Create(doc, new List<CurveLoop> { Loop(op, "boundary", level.Elevation) }, type.Id, level.Id);
            var off = J.Num(op, "offset"); if (off != null && off.Value != 0) f.get_Parameter(BuiltInParameter.FLOOR_HEIGHTABOVELEVEL_PARAM)?.Set(J.Ft(off.Value));
            return f;
        }

        static Element CeilingOf(Document doc, JsonObject op)
        {
            var level = NeedLevel(doc, op);
            var typeId = doc.GetDefaultElementTypeId(ElementTypeGroup.CeilingType);
            var named = J.Str(op, "type"); if (named != null) { var t = new FilteredElementCollector(doc).OfClass(typeof(CeilingType)).FirstOrDefault(x => x.Name == named); if (t != null) typeId = t.Id; }
            var c = Ceiling.Create(doc, new List<CurveLoop> { Loop(op, "boundary", level.Elevation) }, typeId, level.Id);
            var off = J.Num(op, "offset"); if (off != null) c.get_Parameter(BuiltInParameter.CEILING_HEIGHTABOVELEVEL_PARAM)?.Set(J.Ft(off.Value));
            return c;
        }

        static Element RoofOf(Document doc, JsonObject op, List<string> w)
        {
            var level = NeedLevel(doc, op);
            var type = Types.Roof(doc, J.Str(op, "type"), J.Obj(op, "type_def"));
            var loop = Loop(op, "boundary", level.Elevation);
            var over = J.Num(op, "overhang") ?? 0;
            if (over > 0)
            {
                try { var o = CurveLoop.CreateViaOffset(loop, J.Ft(over), XYZ.BasisZ); if (o.GetExactLength() < loop.GetExactLength()) o = CurveLoop.CreateViaOffset(loop, -J.Ft(over), XYZ.BasisZ); loop = o; }
                catch { w.Add("roof overhang could not be offset; the roof follows the outline"); }
            }
            var arr = new CurveArray(); foreach (var c in loop) arr.Append(c);
            var roof = doc.Create.NewFootPrintRoof(arr, level, type, out ModelCurveArray _);
            return roof;
        }

        static Element RoomOf(Document doc, JsonObject op)
        {
            var level = NeedLevel(doc, op); var at = J.P(op, "at");
            var room = doc.Create.NewRoom(level, new UV(at.X, at.Y));
            var name = J.Str(op, "name"); if (name != null) room.Name = name;
            var num = J.Str(op, "number"); if (num != null) room.Number = num;
            return room;
        }
        static Element SpaceOf(Document doc, JsonObject op)
        {
            var level = NeedLevel(doc, op); var at = J.P(op, "at");
            var sp = doc.Create.NewSpace(level, new UV(at.X, at.Y));
            var name = J.Str(op, "name"); if (name != null) sp.Name = name;
            var num = J.Str(op, "number"); if (num != null) sp.Number = num;
            return sp;
        }

        // ---------- doors, windows and other wall-hosted families ----------
        static Element Hosted(Document doc, JsonObject op, Element existing, List<string> w)
        {
            var host = Ids.Find(doc, J.Str(op, "host")) ?? throw new BridgeException($"host {J.Str(op, "host")} is not in Revit yet; send the wall first");
            var level = LevelFor(doc, op) ?? doc.GetElement(host.LevelId) as Level;
            var bic = Types.Bic(J.Str(op, "category"));
            var symbol = Types.Symbol(doc, bic, J.Str(op, "family"), J.Str(op, "type"), J.Obj(op, "type_def"), w);
            var at = J.P(op, "at");
            var sill = J.Num(op, "sill");
            var pt = new XYZ(at.X, at.Y, level.Elevation + J.Ft(sill ?? 0));
            if (host is Wall wall && wall.Location is LocationCurve lc) pt = lc.Curve.Project(pt)?.XYZPoint is XYZ p ? new XYZ(p.X, p.Y, pt.Z) : pt;
            if (existing is FamilyInstance fi && fi.Host?.Id == host.Id)
            {
                if (fi.Symbol.Id != symbol.Id) fi.ChangeTypeId(symbol.Id);
                if (fi.Location is LocationPoint lp) lp.Point = pt;
                if (sill != null) fi.get_Parameter(BuiltInParameter.INSTANCE_SILL_HEIGHT_PARAM)?.Set(J.Ft(sill.Value));
                return fi;
            }
            if (existing != null) { Ids.Forget(doc, existing.Id); doc.Delete(existing.Id); }
            var inst = doc.Create.NewFamilyInstance(pt, symbol, host, level, StructuralType.NonStructural);
            if (sill != null) inst.get_Parameter(BuiltInParameter.INSTANCE_SILL_HEIGHT_PARAM)?.Set(J.Ft(sill.Value));
            return inst;
        }

        // ---------- loadable family instances ----------
        static Element Instance(Document doc, JsonObject op, Element existing, string placement, List<string> w)
        {
            var bic = Types.Bic(J.Str(op, "category") ?? "OST_GenericModel");
            var symbol = Types.Symbol(doc, bic, J.Str(op, "family"), J.Str(op, "type"), null, w);
            var level = LevelFor(doc, op);
            var rot = (J.Num(op, "rotation_deg") ?? 0) * Math.PI / 180;
            FamilyInstance inst;
            if (placement == "line")
            {
                var a = J.P(op, "start"); var b = J.P(op, "end");
                if (existing is FamilyInstance fl && fl.Location is LocationCurve lc) { lc.Curve = Line.CreateBound(a, b); if (fl.Symbol.Id != symbol.Id) fl.ChangeTypeId(symbol.Id); return fl; }
                if (existing != null) { Ids.Forget(doc, existing.Id); doc.Delete(existing.Id); }
                return doc.Create.NewFamilyInstance(Line.CreateBound(a, b), symbol, level ?? throw new BridgeException("level is required"), StructuralType.Beam);
            }
            var at = J.P(op, "at", 0);
            var pt = level != null ? new XYZ(at.X, at.Y, level.Elevation + at.Z) : at; // BIMja heights are above the level
            if (existing is FamilyInstance fe && fe.Location is LocationPoint lp && placement != "face_hosted")
            {
                if (fe.Symbol.Id != symbol.Id) fe.ChangeTypeId(symbol.Id);
                lp.Point = pt;
                var dr = rot - lp.Rotation; if (Math.Abs(dr) > 1e-9) lp.Rotate(Line.CreateUnbound(lp.Point, XYZ.BasisZ), dr);
                return fe;
            }
            if (existing != null) { Ids.Forget(doc, existing.Id); doc.Delete(existing.Id); }
            switch (placement)
            {
                case "structural_column": inst = doc.Create.NewFamilyInstance(pt, symbol, level ?? throw new BridgeException("level is required"), StructuralType.Column); break;
                case "face_hosted":
                    {
                        var host = Ids.Find(doc, J.Str(op, "host")) ?? throw new BridgeException("host is not in Revit yet");
                        var face = Geometry.NearestFace(host, pt) ?? throw new BridgeException("no planar face found on the host near that point");
                        inst = doc.Create.NewFamilyInstance(face.Reference, face.Project(pt)?.XYZPoint ?? pt, face.XVector, symbol);
                        break;
                    }
                case "view_specific":
                    {
                        var view = Ids.Find(doc, J.Str(op, "view")) as View ?? throw new BridgeException("view is not in Revit yet");
                        inst = doc.Create.NewFamilyInstance(pt, symbol, view);
                        break;
                    }
                default:
                    inst = level != null
                        ? doc.Create.NewFamilyInstance(pt, symbol, level, StructuralType.NonStructural)
                        : doc.Create.NewFamilyInstance(pt, symbol, StructuralType.NonStructural);
                    break;
            }
            if (Math.Abs(rot) > 1e-9 && inst.Location is LocationPoint ip) ip.Rotate(Line.CreateUnbound(ip.Point, XYZ.BasisZ), rot);
            return inst;
        }

        // ---------- freeform solids as DirectShape ----------
        static Element Shape(Document doc, JsonObject op, Element existing)
        {
            var bic = Types.Bic(J.Str(op, "category") ?? "OST_GenericModel");
            var catId = new ElementId(bic);
            if (!DirectShape.IsValidCategoryId(catId, doc)) catId = new ElementId(BuiltInCategory.OST_GenericModel);
            var level = LevelFor(doc, op);
            var geo = Geometry.FromMesh(J.Obj(op, "mesh") ?? throw new BridgeException("mesh is required"), level?.Elevation ?? 0, solid: false);
            var ds = existing as DirectShape;
            if (ds == null || ds.Category?.Id != catId) { if (existing != null) { Ids.Forget(doc, existing.Id); doc.Delete(existing.Id); } ds = DirectShape.CreateElement(doc, catId); ds.ApplicationId = "BIMja"; ds.ApplicationDataId = J.Str(op, "bimja_id"); }
            ds.SetShape(geo);
            return ds;
        }

        static Element Tag(Document doc, JsonObject op)
        {
            var host = Ids.Find(doc, J.Str(op, "host")) ?? throw new BridgeException("host is not in Revit yet");
            var view = Ids.Find(doc, J.Str(op, "view")) as View ?? doc.ActiveView;
            var at = J.P(op, "at") ?? (host.Location is LocationPoint lp ? lp.Point : (host.Location as LocationCurve)?.Curve.Evaluate(0.5, true)) ?? XYZ.Zero;
            return IndependentTag.Create(doc, view.Id, new Reference(host), false, TagMode.TM_ADDBY_CATEGORY, TagOrientation.Horizontal, at);
        }

        // ---------- modify ----------
        public static Element Modify(Document doc, JsonObject op, List<string> w)
        {
            var ids = (J.Arr(op, "targets") ?? new JsonArray()).Select(t => t.GetValue<string>()).Select(t => Ids.Find(doc, t) ?? throw new BridgeException($"{t} is not in Revit")).ToList();
            var elIds = ids.Select(e => e.Id).ToList();
            var operation = J.Str(op, "operation");
            switch (operation)
            {
                case "delete": foreach (var e in ids) Ids.Forget(doc, e.Id); doc.Delete(elIds); return null;
                case "move": ElementTransformUtils.MoveElements(doc, elIds, J.P(op, "by")); return ids[0];
                case "copy": { var made = ElementTransformUtils.CopyElements(doc, elIds, J.P(op, "by")); return doc.GetElement(made.First()); }
                case "rotate":
                    {
                        var at = J.P(op, "axis_at") ?? Center(ids[0]);
                        ElementTransformUtils.RotateElements(doc, elIds, Line.CreateBound(at, at + XYZ.BasisZ), (J.Num(op, "angle_deg") ?? 0) * Math.PI / 180);
                        return ids[0];
                    }
                case "mirror":
                    {
                        var pl = J.Obj(op, "plane");
                        ElementTransformUtils.MirrorElements(doc, elIds, Plane.CreateByNormalAndOrigin(J.P(pl, "normal").Normalize(), J.P(pl, "origin")), true);
                        return ids[0];
                    }
                case "array":
                    {
                        var view = doc.ActiveView; int n = (int)(J.Num(op, "count") ?? 2);
                        LinearArray.Create(doc, view, elIds, n, J.P(op, "by"), ArrayAnchorMember.Second);
                        return ids[0];
                    }
                case "join":
                    {
                        var other = Ids.Find(doc, J.Str(op, "with")) ?? throw new BridgeException("with is not in Revit");
                        foreach (var e in ids) if (!JoinGeometryUtils.AreElementsJoined(doc, e, other)) JoinGeometryUtils.JoinGeometry(doc, e, other);
                        return ids[0];
                    }
                case "cut":
                    {
                        var cutter = Ids.Find(doc, J.Str(op, "with")) ?? throw new BridgeException("with is not in Revit");
                        foreach (var e in ids)
                        {
                            if (InstanceVoidCutUtils.CanBeCutWithVoid(e) && InstanceVoidCutUtils.IsVoidInstanceCuttingElement(cutter)) InstanceVoidCutUtils.AddInstanceVoidCut(doc, e, cutter);
                            else if (SolidSolidCutUtils.CanElementCutElement(cutter, e, out _)) SolidSolidCutUtils.AddCutBetweenSolids(doc, e, cutter);
                            else throw new BridgeException($"{J.Str(op, "with")} cannot cut {Ids.Get(e) ?? e.Id.ToString()}");
                        }
                        return ids[0];
                    }
                case "host": throw new BridgeException("re-hosting is done by sending the element again with a new host (revit_create with the same bimja_id)");
                case "modify":
                    foreach (var e in ids)
                    {
                        var type = J.Str(op, "type");
                        if (type != null)
                        {
                            var t = new FilteredElementCollector(doc).WhereElementIsElementType().Where(x => x.Name == type && x.Category?.Id == e.Category?.Id).FirstOrDefault()
                                ?? throw new BridgeException($"no {e.Category?.Name} type named {type}");
                            e.ChangeTypeId(t.Id);
                        }
                        if (J.Str(op, "level") != null)
                        {
                            var lv = LevelFor(doc, op);
                            var p = e.get_Parameter(BuiltInParameter.WALL_BASE_CONSTRAINT) ?? e.get_Parameter(BuiltInParameter.FAMILY_LEVEL_PARAM) ?? e.get_Parameter(BuiltInParameter.LEVEL_PARAM) ?? e.get_Parameter(BuiltInParameter.SCHEDULE_LEVEL_PARAM);
                            if (p == null || p.IsReadOnly) w.Add($"{Ids.Get(e)}: its level cannot be changed this way"); else p.Set(lv.Id);
                        }
                        if (J.P(op, "start") is XYZ a && J.P(op, "end") is XYZ b && e.Location is LocationCurve lc) { var z = lc.Curve.GetEndPoint(0).Z; lc.Curve = Line.CreateBound(new XYZ(a.X, a.Y, op["start"].AsArray().Count > 2 ? a.Z : z), new XYZ(b.X, b.Y, op["end"].AsArray().Count > 2 ? b.Z : z)); }
                        if (J.P(op, "at") is XYZ at && e.Location is LocationPoint lp) lp.Point = op["at"].AsArray().Count > 2 ? at : new XYZ(at.X, at.Y, lp.Point.Z);
                    }
                    return ids[0];
                default: throw new BridgeException($"unknown operation {operation}");
            }
        }

        static XYZ Center(Element e)
        {
            if (e.Location is LocationPoint lp) return lp.Point;
            if (e.Location is LocationCurve lc) return lc.Curve.Evaluate(0.5, true);
            var bb = e.get_BoundingBox(null); return bb == null ? XYZ.Zero : (bb.Min + bb.Max) / 2;
        }
    }
}

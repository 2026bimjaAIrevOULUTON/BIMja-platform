using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text.Json.Nodes;
using Autodesk.Revit.ApplicationServices;
using Autodesk.Revit.DB;
using Autodesk.Revit.DB.Electrical;
using Autodesk.Revit.DB.Mechanical;
using Autodesk.Revit.DB.Plumbing;

namespace BIMja.Bridge
{
    /// <summary>
    /// revit_family_build: a native, parametric Revit family from a BIMja family plan, built with the Family API in a new
    /// family document from the right template, saved as .rfa and loaded into the project. Also load / duplicate / set /
    /// place for existing families (revit_family).
    /// </summary>
    internal static class Families
    {
        public static Element Build(Application app, Document doc, JsonObject op, List<string> w)
        {
            var plan = J.Obj(op, "plan") ?? throw new BridgeException("plan is required");
            var name = Safe(J.Str(plan, "name") ?? throw new BridgeException("plan.name is required"));
            var template = FindTemplate(app, J.Str(plan, "template"), w);
            var famDoc = app.NewFamilyDocument(template) ?? throw new BridgeException($"Revit could not open the template {template}");
            string path;
            try
            {
                using (var t = new Transaction(famDoc, "BIMja family"))
                {
                    t.Start();
                    SetCategory(famDoc, J.Str(plan, "category"), w);
                    var fm = famDoc.FamilyManager;
                    if (fm.CurrentType == null) fm.NewType(J.Str(J.Arr(plan, "types")?.FirstOrDefault(), "name") ?? name);
                    var ps = AddParameters(fm, J.Arr(plan, "parameters"), w);
                    var forms = new List<GenericForm>(); var voids = new List<GenericForm>();
                    foreach (var f in (J.Arr(plan, "forms") ?? new JsonArray()).OfType<JsonObject>())
                    {
                        try { var g = Form(app, famDoc, f, w); if (g == null) continue; (J.Bool(f, "void") ? voids : forms).Add(g); }
                        catch (Exception e) { w.Add($"{J.Str(f, "kind")} form: {e.Message}"); }
                    }
                    famDoc.Regenerate();
                    foreach (var v in voids) foreach (var s in forms)
                        try { if (SolidSolidCutUtils.CanElementCutElement(v, s, out _)) SolidSolidCutUtils.AddCutBetweenSolids(famDoc, s, v); } catch (Exception e) { w.Add($"void cut: {e.Message}"); }
                    if (J.Obj(plan, "flex") is JsonObject flex && forms.FirstOrDefault() is Extrusion box)
                        try { Flex(famDoc, fm, box, flex); } catch (Exception e) { w.Add($"built at a fixed size; the flex constraints failed: {e.Message}"); }
                    foreach (var k in (J.Arr(plan, "connectors") ?? new JsonArray()).OfType<JsonObject>())
                        try { Connector(famDoc, forms, k); } catch (Exception e) { w.Add($"{J.Str(k, "domain")} connector: {e.Message}"); }
                    Types(fm, J.Arr(plan, "types"), ps, w);
                    t.Commit();
                }
                var dir = Path.Combine(Path.GetTempPath(), "BIMja", "families"); Directory.CreateDirectory(dir);
                path = Path.Combine(dir, name + ".rfa");
                famDoc.SaveAs(path, new SaveAsOptions { OverwriteExistingFile = true });
            }
            finally { famDoc.Close(false); }

            using var tl = new Transaction(doc, $"BIMja: load family {name}");
            tl.Start();
            doc.LoadFamily(path, new Overwrite(), out Family fam);
            fam ??= new FilteredElementCollector(doc).OfClass(typeof(Family)).Cast<Family>().FirstOrDefault(f => f.Name == name)
                ?? throw new BridgeException($"Revit did not load {path}");
            foreach (var sid in fam.GetFamilySymbolIds()) { var s = (FamilySymbol)doc.GetElement(sid); if (!s.IsActive) s.Activate(); }
            Ids.Set(fam, J.Str(op, "bimja_id"));
            tl.Commit();
            w.Add($"saved {path}");
            return fam;
        }

        static string Safe(string n) { foreach (var c in Path.GetInvalidFileNameChars().Concat(new[] { '{', '}', '[', ']', ';', ':' })) n = n.Replace(c, '-'); return n.Trim(); }

        static string FindTemplate(Application app, string file, List<string> w)
        {
            var root = app.FamilyTemplatePath;
            var candidates = new List<string>();
            if (!string.IsNullOrEmpty(root) && Directory.Exists(root)) candidates = Directory.EnumerateFiles(root, "*.rft", SearchOption.AllDirectories).ToList();
            string Pick(string f) => candidates.FirstOrDefault(c => string.Equals(Path.GetFileName(c), f, StringComparison.OrdinalIgnoreCase));
            var hit = file != null ? (Pick(file) ?? Pick(file.Replace("Metric ", ""))) : null;
            if (hit != null) return hit;
            var generic = Pick("Metric Generic Model.rft") ?? Pick("Generic Model.rft");
            if (generic == null) throw new BridgeException($"no family templates found in {root}; install the Revit family templates or set Options → File Locations → Family Template Files");
            w.Add($"template {file} not found; built from {Path.GetFileName(generic)}");
            return generic;
        }

        static void SetCategory(Document famDoc, string bic, List<string> w)
        {
            if (bic == null) return;
            try
            {
                var cat = Category.GetCategory(famDoc, Bridge_Bic(bic));
                if (cat != null && famDoc.OwnerFamily.FamilyCategory?.Id != cat.Id) famDoc.OwnerFamily.FamilyCategory = cat;
            }
            catch (Exception e) { w.Add($"the family stays in {famDoc.OwnerFamily.FamilyCategory?.Name}: {e.Message}"); }
        }
        static BuiltInCategory Bridge_Bic(string s) => global::BIMja.Bridge.Types.Bic(s);

        static Dictionary<string, FamilyParameter> AddParameters(FamilyManager fm, JsonArray list, List<string> w)
        {
            var map = new Dictionary<string, FamilyParameter>();
            foreach (var p in (list ?? new JsonArray()).OfType<JsonObject>())
            {
                var n = J.Str(p, "name"); var spec = J.Str(p, "spec") ?? "text";
                try
                {
                    var fp = fm.get_Parameter(n);
                    if (fp == null)
                    {
                        var group = J.Str(p, "group") == "geometry" ? GroupTypeId.Geometry : J.Str(p, "group") == "ifc" ? GroupTypeId.Ifc : GroupTypeId.Data;
                        fp = fm.AddParameter(n, group, Params.Spec(spec), J.Bool(p, "instance"));
                    }
                    map[n] = fp;
                    var v = p["value"]; if (v != null) SetValue(fm, fp, v);
                    var f = J.Str(p, "formula"); if (f != null) fm.SetFormula(fp, f);
                }
                catch (Exception e) { w.Add($"parameter {n}: {e.Message}"); }
            }
            return map;
        }

        static void SetValue(FamilyManager fm, FamilyParameter fp, JsonNode v)
        {
            switch (fp.StorageType)
            {
                case StorageType.Double: { var d = v.GetValue<double>(); fm.Set(fp, fp.Definition.GetDataType() == SpecTypeId.Length ? J.Ft(d) : fp.Definition.GetDataType() == SpecTypeId.Angle ? d * Math.PI / 180 : d); break; }
                case StorageType.Integer: fm.Set(fp, v is JsonValue bv && bv.TryGetValue(out bool b) ? (b ? 1 : 0) : (int)v.GetValue<double>()); break;
                case StorageType.String: fm.Set(fp, v is JsonValue sv && sv.TryGetValue(out string s) ? s : v.ToJsonString().Trim('"')); break;
            }
        }

        static void Types(FamilyManager fm, JsonArray types, Dictionary<string, FamilyParameter> ps, List<string> w)
        {
            bool first = true;
            foreach (var t in (types ?? new JsonArray()).OfType<JsonObject>())
            {
                var n = J.Str(t, "name");
                try
                {
                    if (first && fm.CurrentType != null) { if (fm.CurrentType.Name != n) fm.RenameCurrentType(n); }
                    else { var existing = fm.Types.Cast<FamilyType>().FirstOrDefault(x => x.Name == n); fm.CurrentType = existing ?? fm.NewType(n); }
                    first = false;
                    foreach (var kv in J.Obj(t, "values") ?? new JsonObject())
                        if (ps.TryGetValue(kv.Key, out var fp)) SetValue(fm, fp, kv.Value); else w.Add($"type {n}: no parameter {kv.Key}");
                }
                catch (Exception e) { w.Add($"type {n}: {e.Message}"); }
            }
        }

        // ---------- forms ----------
        static GenericForm Form(Application app, Document fd, JsonObject f, List<string> w)
        {
            bool solid = !J.Bool(f, "void");
            var kind = J.Str(f, "kind");
            try
            {
                switch (kind)
                {
                    case "extrusion":
                        {
                            var pl = J.Obj(f, "plane"); var o = J.P(pl, "origin"); var x = Unit(pl, "x"); var y = Unit(pl, "y");
                            var sp = SketchPlane.Create(fd, Plane.CreateByOriginAndBasis(o, x, y));
                            var arr = new CurveArrArray(); arr.Append(Geometry.Profile(UV(J.Arr(f, "profile")), o, x, y));
                            var start = J.Ft(J.Num(f, "start") ?? 0); var end = J.Ft(J.Num(f, "end") ?? 1000);
                            var e = fd.FamilyCreate.NewExtrusion(solid, arr, sp, end);
                            e.StartOffset = start; e.EndOffset = end;
                            return e;
                        }
                    case "blend":
                        {
                            var b = J.Ft(J.Num(f, "base") ?? 0); var h = J.Ft(J.Num(f, "height") ?? 1000);
                            var o = new XYZ(0, 0, b);
                            var sp = SketchPlane.Create(fd, Plane.CreateByOriginAndBasis(o, XYZ.BasisX, XYZ.BasisY));
                            var bottom = Geometry.Profile(UV(J.Arr(f, "bottom")), o, XYZ.BasisX, XYZ.BasisY);
                            var top = Geometry.Profile(UV(J.Arr(f, "top")), new XYZ(0, 0, b + h), XYZ.BasisX, XYZ.BasisY);
                            return fd.FamilyCreate.NewBlend(solid, top, bottom, sp);
                        }
                    case "revolution":
                        {
                            var ax = J.Obj(f, "axis"); var o = J.P(ax, "origin");
                            var prof = UV(J.Arr(f, "profile")); var zmax = prof.Max(q => q[1]); var zmin = prof.Min(q => q[1]);
                            var sp = SketchPlane.Create(fd, Plane.CreateByOriginAndBasis(o, XYZ.BasisX, XYZ.BasisZ));
                            var arr = new CurveArrArray(); arr.Append(Geometry.Profile(prof, o, XYZ.BasisX, XYZ.BasisZ));
                            var axis = Line.CreateBound(o + XYZ.BasisZ * J.Ft(zmin), o + XYZ.BasisZ * J.Ft(Math.Max(zmax, zmin + 1)));
                            return fd.FamilyCreate.NewRevolution(solid, arr, sp, axis, (J.Num(f, "start_deg") ?? 0) * Math.PI / 180, (J.Num(f, "end_deg") ?? 360) * Math.PI / 180);
                        }
                    case "sweep":
                        {
                            var pts = J.Points(f, "path");
                            if (J.Bool(f, "closed")) pts.Add(pts[0]);
                            var path = new CurveArray(); for (int i = 0; i < pts.Count - 1; i++) path.Append(Line.CreateBound(pts[i], pts[i + 1]));
                            var t0 = (pts[1] - pts[0]).Normalize();
                            var flat = pts.All(p => Math.Abs(p.Z - pts[0].Z) < 1e-6);
                            var planeNormal = flat ? XYZ.BasisZ : t0.CrossProduct(Math.Abs(t0.Z) > 0.95 ? XYZ.BasisX : XYZ.BasisZ).Normalize();
                            var pathPlane = SketchPlane.Create(fd, Plane.CreateByNormalAndOrigin(planeNormal, pts[0]));
                            var side = t0.CrossProduct(XYZ.BasisZ); if (side.IsZeroLength()) side = XYZ.BasisX; side = side.Normalize();
                            var up = side.CrossProduct(t0).Normalize();
                            var arr = new CurveArrArray(); arr.Append(Geometry.Profile(UV(J.Arr(f, "profile")), pts[0], side, up));
                            var profile = app.Create.NewCurveLoopsProfile(arr);
                            return fd.FamilyCreate.NewSweep(solid, path, pathPlane, profile, 0, ProfilePlaneLocation.Start);
                        }
                    case "freeform":
                        {
                            if (!solid) { w.Add("freeform voids are not supported by the Revit API; the cut was skipped"); return null; }
                            return FreeFormElement.Create(fd, Geometry.SolidFromMesh(J.Obj(f, "mesh")));
                        }
                    default: throw new BridgeException($"unknown form {kind}");
                }
            }
            catch (Exception e) when (kind != "freeform" && J.Obj(f, "fallback") is JsonObject mesh && solid)
            {
                w.Add($"{kind} could not be built natively ({e.Message}); used a freeform solid");
                return FreeFormElement.Create(fd, Geometry.SolidFromMesh(mesh));
            }
        }

        static XYZ Unit(JsonObject pl, string key) { var a = J.Nums(pl[key]); return new XYZ(a[0], a[1], a.Length > 2 ? a[2] : 0).Normalize(); }
        static List<double[]> UV(JsonArray a) => (a ?? throw new BridgeException("profile is required")).Select(J.Nums).ToList();

        // ---------- flex: reference planes, labelled dimensions, locked alignments ----------
        static void Flex(Document fd, FamilyManager fm, Extrusion box, JsonObject flex)
        {
            fd.Regenerate();
            var plan = new FilteredElementCollector(fd).OfClass(typeof(ViewPlan)).Cast<ViewPlan>().FirstOrDefault(v => !v.IsTemplate) ?? throw new BridgeException("the template has no plan view");
            var elev = new FilteredElementCollector(fd).OfClass(typeof(View)).Cast<View>().FirstOrDefault(v => !v.IsTemplate && v.ViewType == ViewType.Elevation && v.Name.Contains("Front"))
                    ?? new FilteredElementCollector(fd).OfClass(typeof(View)).Cast<View>().FirstOrDefault(v => !v.IsTemplate && v.ViewType == ViewType.Elevation) ?? throw new BridgeException("the template has no elevation view");
            var bb = box.get_BoundingBox(null); var min = bb.Min; var max = bb.Max; double L = 10;
            ReferencePlane RP(XYZ a, XYZ b, XYZ cut, View v, string n) { var r = fd.FamilyCreate.NewReferencePlane(a, b, cut, v); r.Name = n; return r; }
            var left = RP(new XYZ(min.X, -L, 0), new XYZ(min.X, L, 0), XYZ.BasisZ, plan, "BIMja Left");
            var right = RP(new XYZ(max.X, -L, 0), new XYZ(max.X, L, 0), XYZ.BasisZ, plan, "BIMja Right");
            var front = RP(new XYZ(-L, min.Y, 0), new XYZ(L, min.Y, 0), XYZ.BasisZ, plan, "BIMja Front");
            var back = RP(new XYZ(-L, max.Y, 0), new XYZ(L, max.Y, 0), XYZ.BasisZ, plan, "BIMja Back");
            var bottom = RP(new XYZ(-L, 0, min.Z), new XYZ(L, 0, min.Z), XYZ.BasisY, elev, "BIMja Bottom");
            var top = RP(new XYZ(-L, 0, max.Z), new XYZ(L, 0, max.Z), XYZ.BasisY, elev, "BIMja Top");
            fd.Regenerate();

            // lock each face of the box to its plane
            var faces = Geometry.Faces(box.get_Geometry(new Options { ComputeReferences = true, IncludeNonVisibleObjects = true })).OfType<PlanarFace>().ToList();
            void Lock(View v, ReferencePlane rp, XYZ normal)
            {
                var f = faces.FirstOrDefault(x => x.FaceNormal.IsAlmostEqualTo(normal)) ?? throw new BridgeException("box face not found");
                var a = fd.FamilyCreate.NewAlignment(v, rp.GetReference(), f.Reference); a.IsLocked = true;
            }
            Lock(plan, left, -XYZ.BasisX); Lock(plan, right, XYZ.BasisX); Lock(plan, front, -XYZ.BasisY); Lock(plan, back, XYZ.BasisY);
            Lock(elev, bottom, -XYZ.BasisZ); Lock(elev, top, XYZ.BasisZ);

            Dimension Dim(View v, ReferencePlane a, ReferencePlane b, Line line, string param)
            {
                var ra = new ReferenceArray(); ra.Append(a.GetReference()); ra.Append(b.GetReference());
                var d = fd.FamilyCreate.NewLinearDimension(v, line, ra);
                var p = fm.get_Parameter(param); if (p != null) d.FamilyLabel = p;
                return d;
            }
            var ps = J.Obj(flex, "params");
            Dim(plan, left, right, Line.CreateBound(new XYZ(min.X, max.Y + 1, 0), new XYZ(max.X, max.Y + 1, 0)), J.Str(ps, "width") ?? "Width");
            Dim(plan, front, back, Line.CreateBound(new XYZ(max.X + 1, min.Y, 0), new XYZ(max.X + 1, max.Y, 0)), J.Str(ps, "depth") ?? "Depth");
            Dim(elev, bottom, top, Line.CreateBound(new XYZ(max.X + 1, 0, min.Z), new XYZ(max.X + 1, 0, max.Z)), J.Str(ps, "height") ?? "Height");
            fd.Regenerate();
        }

        // ---------- MEP connectors on the nearest face ----------
        static void Connector(Document fd, List<GenericForm> forms, JsonObject k)
        {
            var at = J.P(k, "at"); var dirA = J.Nums(k["dir"]) ?? new double[] { 0, 0, 1 }; var dir = new XYZ(dirA[0], dirA[1], dirA[2]).Normalize();
            PlanarFace best = null; double bd = double.MaxValue;
            foreach (var g in forms)
                foreach (var f in Geometry.Faces(g.get_Geometry(new Options { ComputeReferences = true })).OfType<PlanarFace>())
                {
                    if (f.FaceNormal.DotProduct(dir) < 0.9) continue;
                    var r = f.Project(at); var d = r?.Distance ?? f.Origin.DistanceTo(at);
                    if (d < bd) { bd = d; best = f; }
                }
            if (best == null) throw new BridgeException("no face points that way to carry the connector");
            var size = J.Obj(k, "size");
            switch (J.Str(k, "domain"))
            {
                case "duct":
                    {
                        var c = ConnectorElement.CreateDuctConnector(fd, DuctSystemType.SupplyAir, J.Num(size, "diameter") != null ? ConnectorProfileType.Round : ConnectorProfileType.Rectangular, best.Reference);
                        if (J.Num(size, "diameter") is double dd) c.get_Parameter(BuiltInParameter.CONNECTOR_DIAMETER)?.Set(J.Ft(dd));
                        else { if (J.Num(size, "width") is double ww) c.get_Parameter(BuiltInParameter.CONNECTOR_WIDTH)?.Set(J.Ft(ww)); if (J.Num(size, "height") is double hh) c.get_Parameter(BuiltInParameter.CONNECTOR_HEIGHT)?.Set(J.Ft(hh)); }
                        break;
                    }
                case "pipe":
                    {
                        var c = ConnectorElement.CreatePipeConnector(fd, PipeSystemType.SupplyHydronic, best.Reference);
                        if (J.Num(size, "diameter") is double dd) c.get_Parameter(BuiltInParameter.CONNECTOR_DIAMETER)?.Set(J.Ft(dd));
                        break;
                    }
                case "electrical": ConnectorElement.CreateElectricalConnector(fd, ElectricalSystemType.PowerCircuit, best.Reference); break;
                case "cable_tray": ConnectorElement.CreateCableTrayConnector(fd, best.Reference); break;
                case "conduit": ConnectorElement.CreateConduitConnector(fd, best.Reference); break;
                default: throw new BridgeException("unknown connector domain");
            }
        }

        sealed class Overwrite : IFamilyLoadOptions
        {
            public bool OnFamilyFound(bool familyInUse, out bool overwriteParameterValues) { overwriteParameterValues = true; return true; }
            public bool OnSharedFamilyFound(Family sharedFamily, bool familyInUse, out FamilySource source, out bool overwriteParameterValues) { source = FamilySource.Family; overwriteParameterValues = true; return true; }
        }

        // ---------- revit_family: load, duplicate_type, set_type, place ----------
        public static Element Action(Document doc, JsonObject op, List<string> w)
        {
            var action = J.Str(op, "action"); var family = J.Str(op, "family");
            switch (action)
            {
                case "load":
                    {
                        var path = J.Str(op, "path");
                        if (!File.Exists(path)) throw new BridgeException($"{path} does not exist on this PC");
                        doc.LoadFamily(path, new Overwrite(), out Family fam);
                        return fam ?? new FilteredElementCollector(doc).OfClass(typeof(Family)).Cast<Family>().FirstOrDefault(f => f.Name == Path.GetFileNameWithoutExtension(path));
                    }
                case "duplicate_type": case "set_type":
                    {
                        var sym = new FilteredElementCollector(doc).OfClass(typeof(FamilySymbol)).Cast<FamilySymbol>().FirstOrDefault(s => s.FamilyName == family && s.Name == J.Str(op, "type"))
                            ?? throw new BridgeException($"no type {J.Str(op, "type")} in family {family}");
                        var target = action == "duplicate_type"
                            ? (FamilySymbol)(new FilteredElementCollector(doc).OfClass(typeof(FamilySymbol)).Cast<FamilySymbol>().FirstOrDefault(s => s.FamilyName == family && s.Name == J.Str(op, "new_type")) ?? sym.Duplicate(J.Str(op, "new_type")))
                            : sym;
                        foreach (var kv in J.Obj(op, "values") ?? new JsonObject())
                        {
                            var p = target.LookupParameter(kv.Key);
                            if (p == null) { w.Add($"{target.Name}: no type parameter {kv.Key}"); continue; }
                            Params.Set(p, kv.Value);
                        }
                        return target;
                    }
                case "place": return Elements.Upsert(doc, op, w);
                default: throw new BridgeException($"unknown family action {action}");
            }
        }
    }
}

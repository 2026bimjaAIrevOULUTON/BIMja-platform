using System;
using System.Collections;
using System.Collections.Generic;
using System.Linq;
using System.Reflection;
using System.Text.Json.Nodes;
using Autodesk.Revit.ApplicationServices;
using Autodesk.Revit.DB;

namespace BIMja.Bridge
{
    /// <summary>
    /// revit_api: run any Revit API operation that changes the model, as a chain of steps in one transaction.
    /// Each step is a static call ("Wall.Create"), an instance call on the document, its creation factories or an element,
    /// a constructor, or a property get/set. Arguments are typed JSON ({mm}, {xyz}, {loop}, {id}, {type}, {enum}…), so
    /// BIMja ids, levels and types turn into Revit objects. Files, the UI, transactions, events and other programs are
    /// out of reach: see Blocked.
    /// </summary>
    internal static class Api
    {
        static readonly Assembly RevitApi = typeof(Element).Assembly;

        // Members and types that act outside the model (files, UI, processes) or would break the bridge's own control.
        static readonly HashSet<string> BlockedMembers = new(StringComparer.Ordinal) {
            "Close", "Dispose", "Save", "SaveAs", "SaveAsCloud", "SaveToProjectAsImage", "Export", "ExportImage", "Print", "SubmitPrint",
            "OpenDocumentFile", "OpenAndActivateDocument", "OpenBuildingComponentDocument", "PostCommand", "Unload", "UnloadLocally",
            "Reload", "ReloadFrom", "LoadFrom", "Import", "Link", "SynchronizeWithCentral", "ReloadLatest", "RelinquishOwnership",
            "EditFamily", "LoadFamily", "LoadFamilySymbol", "SetEntity", "DeleteEntity", "Lookup", "EraseSchemaAndAllEntities",
            "RegisterUpdater", "UnregisterUpdater", "AddTrigger", "RemoveAllTriggers", "PurgeReleasedFamilies", "NewFamilyDocument",
            "NewProjectDocument", "NewProjectTemplateDocument", "CopyModel", "SetDefaultTemplate", "WriteJournalComment",
        };
        static readonly string[] BlockedTypePrefixes = {
            "Autodesk.Revit.DB.ExtensibleStorage", "Autodesk.Revit.DB.Events", "Autodesk.Revit.DB.ExternalService", "Autodesk.Revit.DB.Macros",
            "Autodesk.Revit.DB.DirectContext3D", "Autodesk.Revit.ApplicationServices", "Autodesk.Revit.UI",
            "Autodesk.Revit.DB.Transaction", "Autodesk.Revit.DB.SubTransaction", "Autodesk.Revit.DB.TransactionGroup", "Autodesk.Revit.DB.UpdaterRegistry",
            "Autodesk.Revit.DB.ModelPathUtils", "Autodesk.Revit.DB.WorksharingUtils", "Autodesk.Revit.DB.BasicFileInfo", "Autodesk.Revit.DB.TransmissionData",
        };

        sealed class Ctx { public Document Doc; public Dictionary<string, object> Refs = new(); public List<string> W; }

        public static Element Run(Application app, Document doc, JsonObject op, List<string> w, JsonObject result)
        {
            var ctx = new Ctx { Doc = doc, W = w };
            var steps = J.Arr(op, "steps") ?? throw new BridgeException("steps is required");
            object last = null; var outputs = new JsonArray();
            int i = 0;
            foreach (var s in steps.OfType<JsonObject>())
            {
                try { last = Step(ctx, s); }
                catch (TargetInvocationException e) { throw new BridgeException($"step {i + 1}: {e.InnerException?.Message ?? e.Message}"); }
                catch (BridgeException e) { throw new BridgeException($"step {i + 1}: {e.Message}"); }
                var name = J.Str(s, "as"); if (name != null) ctx.Refs[name] = last;
                var tag = J.Str(s, "tag"); if (tag != null && AsElement(doc, last) is Element te) Ids.Set(te, tag);
                outputs.Add(Out(doc, last));
                i++;
            }
            result["value"] = outputs;
            return AsElement(doc, last);
        }

        /// <summary>Stairs can only be built inside a StairsEditScope: start it between two levels, run the steps in a
        /// transaction ($stairs is the new stairs id), then commit the scope.</summary>
        public static Element RunStairs(Application app, Document doc, JsonObject op, JsonObject st, List<string> w, JsonObject result)
        {
            Level L(string key) => (Ids.Find(doc, key) ?? Ids.Find(doc, "level:" + key)) as Level ?? new FilteredElementCollector(doc).OfClass(typeof(Level)).Cast<Level>().FirstOrDefault(l => l.Name == key) ?? throw new BridgeException($"no level {key}");
            var b = L(J.Str(st, "base") ?? throw new BridgeException("scope.stairs.base is required")); var top = L(J.Str(st, "top") ?? throw new BridgeException("scope.stairs.top is required"));
            using var scope = new StairsEditScope(doc, "BIMja stairs");
            var stairsId = scope.Start(b.Id, top.Id);
            Element made;
            using (var t = new Transaction(doc, "BIMja: stairs"))
            {
                var o = t.GetFailureHandlingOptions(); o.SetFailuresPreprocessor(new Failures(w)); t.SetFailureHandlingOptions(o);
                t.Start();
                op["steps"].AsArray().Insert(0, new JsonObject { ["get"] = "Id", ["on"] = stairsId.Value.ToString(), ["as"] = "stairs" });
                made = Run(app, doc, op, w, result);
                t.Commit();
            }
            scope.Commit(new Failures(w));
            var stairs = doc.GetElement(stairsId);
            var tag = J.Str(op, "bimja_id"); if (tag != null && stairs != null) using (var t2 = new Transaction(doc, "BIMja: tag stairs")) { t2.Start(); Ids.Set(stairs, tag); t2.Commit(); }
            return stairs ?? made;
        }

        static object Step(Ctx c, JsonObject s)
        {
            var args = J.Arr(s, "args") ?? new JsonArray();
            if (J.Str(s, "new") is string ctorType)
            {
                var t = TypeOf(ctorType);
                return Invoke(c, t.GetConstructors().Cast<MethodBase>(), null, args, $"new {ctorType}");
            }
            var call = J.Str(s, "call"); var get = J.Str(s, "get"); var set = J.Str(s, "set");
            if (s["on"] == null)
            {
                // static: Type.Member
                var path = call ?? get ?? set ?? throw new BridgeException("a step needs call, get, set or new");
                var dot = path.LastIndexOf('.'); if (dot <= 0) throw new BridgeException($"{path}: static calls are Type.Member, e.g. Wall.Create");
                var t = TypeOf(path.Substring(0, dot)); var member = path.Substring(dot + 1);
                Check(t, member);
                if (call != null) return Invoke(c, t.GetMethods(BindingFlags.Public | BindingFlags.Static).Where(m => m.Name == member), null, args, path);
                var p = t.GetProperty(member, BindingFlags.Public | BindingFlags.Static) ?? throw new BridgeException($"{path} is not a static property");
                if (get != null) return p.GetValue(null);
                p.SetValue(null, Convert(c, s["value"], p.PropertyType, out var ok)); if (!ok) throw new BridgeException($"value does not fit {p.PropertyType.Name}");
                return null;
            }
            var target = Target(c, s["on"]);
            var tt = target.GetType();
            var name = call ?? get ?? set ?? throw new BridgeException("a step needs call, get or set");
            Check(tt, name);
            if (call != null) return Invoke(c, tt.GetMethods(BindingFlags.Public | BindingFlags.Instance).Where(m => m.Name == name), target, args, $"{tt.Name}.{name}");
            var prop = tt.GetProperty(name, BindingFlags.Public | BindingFlags.Instance) ?? throw new BridgeException($"{tt.Name} has no property {name}");
            if (get != null) return prop.GetValue(target);
            if (!prop.CanWrite) throw new BridgeException($"{tt.Name}.{name} is read-only");
            var v = Convert(c, s["value"], prop.PropertyType, out var ok2); if (!ok2) throw new BridgeException($"value does not fit {prop.PropertyType.Name}");
            prop.SetValue(target, v);
            return target;
        }

        static object Target(Ctx c, JsonNode on)
        {
            if (on is JsonValue v && v.TryGetValue(out string s))
                return s switch
                {
                    "doc" => c.Doc,
                    "doc.Create" => c.Doc.Create,
                    "doc.FamilyCreate" => c.Doc.IsFamilyDocument ? c.Doc.FamilyCreate : throw new BridgeException("doc.FamilyCreate needs a family document"),
                    "doc.FamilyManager" => c.Doc.IsFamilyDocument ? c.Doc.FamilyManager : throw new BridgeException("doc.FamilyManager needs a family document"),
                    "doc.Settings" => c.Doc.Settings,
                    "doc.ProjectInformation" => c.Doc.ProjectInformation,
                    "doc.ActiveView" => c.Doc.ActiveView,
                    _ => Ids.Find(c.Doc, s) ?? (long.TryParse(s, out var n) ? c.Doc.GetElement(new ElementId(n)) : null) ?? throw new BridgeException($"{s} is not in Revit"),
                };
            var o = on as JsonObject ?? throw new BridgeException("on must be doc, doc.Create, an id, {id}, {ref} or {type}");
            var x = Convert(c, o, typeof(object), out var ok);
            if (!ok || x == null) throw new BridgeException("on could not be resolved");
            return x;
        }

        static void Check(Type t, string member)
        {
            var full = t.FullName ?? "";
            if (!(full.StartsWith("Autodesk.Revit.DB") || full.StartsWith("Autodesk.Revit.Creation"))) throw new BridgeException($"{t.Name} is outside the Revit model API");
            if (BlockedTypePrefixes.Any(p => full == p || full.StartsWith(p + ".") || full.StartsWith(p + "+")))
                throw new BridgeException($"{t.Name} is not available to BIMja (it acts outside the model or would bypass the bridge)");
            if (BlockedMembers.Contains(member)) throw new BridgeException($"{member} is not available to BIMja (files, UI and documents are handled by revit_call and revit_family)");
        }

        public static Type TypeOf(string shortName)
        {
            var n = shortName.Trim();
            string[] tries = n.StartsWith("Creation.") ? new[] { "Autodesk.Revit." + n } : new[] { "Autodesk.Revit.DB." + n, "Autodesk.Revit." + n, n };
            foreach (var t in tries)
            {
                var hit = RevitApi.GetType(t, false) ?? RevitApi.GetType(t.Replace('.', '+'), false);
                if (hit != null) return hit;
            }
            // a short class name without its sub-namespace (Railing → Architecture.Railing), when unique
            var all = RevitApi.GetExportedTypes().Where(t => t.Name == n).ToList();
            if (all.Count == 1) return all[0];
            throw new BridgeException(all.Count > 1 ? $"{n} is ambiguous: {string.Join(", ", all.Select(t => t.FullName))}" : $"{n} is not a Revit API type");
        }

        // ---------- overloads ----------
        static object Invoke(Ctx c, IEnumerable<MethodBase> candidates, object target, JsonArray args, string label)
        {
            var list = candidates.ToList(); if (list.Count == 0) throw new BridgeException($"{label} does not exist in this Revit version");
            var errors = new List<string>();
            foreach (var m in list.OrderBy(m => m.GetParameters().Length))
            {
                var ps = m.GetParameters(); var inputs = ps.Where(p => !p.IsOut).ToList();
                if (inputs.Count != args.Count) continue;
                var values = new object[ps.Length]; bool ok = true; int ai = 0;
                for (int k = 0; k < ps.Length; k++)
                {
                    if (ps[k].IsOut) { values[k] = null; continue; }
                    var pt = ps[k].ParameterType.IsByRef ? ps[k].ParameterType.GetElementType() : ps[k].ParameterType;
                    try { values[k] = Convert(c, args[ai], pt, out var fit); if (!fit) { ok = false; errors.Add($"{ps[k].Name}: not a {pt.Name}"); break; } }
                    catch (BridgeException e) { ok = false; errors.Add($"{ps[k].Name}: {e.Message}"); break; }
                    ai++;
                }
                if (!ok) continue;
                if (m.IsSpecialName && m.Name.StartsWith("set_")) throw new BridgeException("use set for properties");
                var r = m is ConstructorInfo ci ? ci.Invoke(values) : m.Invoke(target, values);
                for (int k = 0; k < ps.Length; k++) if (ps[k].IsOut) c.Refs[$"out:{ps[k].Name}"] = values[k];
                return r;
            }
            var counts = string.Join(" or ", list.Select(m => m.GetParameters().Count(p => !p.IsOut)).Distinct().OrderBy(x => x));
            throw new BridgeException(errors.Count > 0 ? $"{label}: no overload fits ({string.Join("; ", errors.Distinct().Take(4))})" : $"{label} takes {counts} arguments, got {args.Count}");
        }

        // ---------- typed arguments ----------
        static object Convert(Ctx c, JsonNode a, Type t, out bool ok)
        {
            ok = true;
            if (a == null) { ok = !t.IsValueType || Nullable.GetUnderlyingType(t) != null; return null; }
            var under = Nullable.GetUnderlyingType(t); if (under != null) t = under;
            if (a is JsonValue v)
            {
                if (v.TryGetValue(out bool b)) { if (t == typeof(bool) || t == typeof(object)) return b; ok = false; return null; }
                if (v.TryGetValue(out double d))
                {
                    if (t == typeof(double) || t == typeof(object)) return d; if (t == typeof(int)) return (int)d; if (t == typeof(long)) return (long)d; if (t == typeof(float)) return (float)d;
                    if (t == typeof(ElementId)) return new ElementId((long)d);
                    ok = false; return null;
                }
                if (v.TryGetValue(out string s))
                {
                    if (s == "$doc" && t.IsAssignableFrom(typeof(Document))) return c.Doc;
                    if (s.StartsWith("$") && c.Refs.TryGetValue(s.Substring(1), out var rv)) return Fit(c, rv, t, out ok);
                    if (t == typeof(string)) return s;
                    if (t.IsEnum) { if (Enum.TryParse(t, s, out var e)) return e; ok = false; return null; }
                    if (t == typeof(ForgeTypeId)) return Forge(s);
                    if (typeof(Element).IsAssignableFrom(t) || t == typeof(ElementId))
                    {
                        var el = Ids.Find(c.Doc, s) ?? ByName(c.Doc, s, t == typeof(ElementId) ? typeof(Element) : t);
                        if (el == null) throw new BridgeException($"{s} is not in Revit");
                        return Fit(c, el, t, out ok);
                    }
                    if (t == typeof(object)) return s;
                    ok = false; return null;
                }
                ok = false; return null;
            }
            if (a is JsonArray arr)
            {
                // a plain [x,y,z] list where an XYZ is expected is read as millimetres
                if (t == typeof(XYZ)) return J.P(arr);
                if (t == typeof(UV)) return new UV(J.Ft(arr[0].GetValue<double>()), J.Ft(arr[1].GetValue<double>()));
                return List(c, arr.ToList(), t, out ok);
            }
            var o = (JsonObject)a;
            object Is(object x) { var r = Fit(c, x, t, out var fit); if (!fit) throw new BridgeException($"not a {t.Name}"); return r; }
            if (o["mm"] != null) return Is(J.Ft(o["mm"].GetValue<double>()));
            if (o["m"] != null) return Is(o["m"].GetValue<double>() * 1000 / J.MM);
            if (o["ft"] != null) return Is(o["ft"].GetValue<double>());
            if (o["deg"] != null) return Is(o["deg"].GetValue<double>() * Math.PI / 180);
            if (o["int"] != null) return Is((int)o["int"].GetValue<double>());
            if (o["str"] != null) return Is(o["str"].GetValue<string>());
            if (o["xyz"] != null) return Is(J.P(o["xyz"]));
            if (o["vec"] != null) { var n = J.Nums(o["vec"]); return Is(new XYZ(n[0], n[1], n.Length > 2 ? n[2] : 0)); }
            if (o["uv"] != null) { var n = J.Nums(o["uv"]); return Is(new UV(J.Ft(n[0]), J.Ft(n[1]))); }
            if (o["points"] != null) return Is(o["points"].AsArray().Select(p => J.P(p)).ToList());
            if (o["line"] != null) { var p = o["line"].AsArray(); return Is(Line.CreateBound(J.P(p[0]), J.P(p[1]))); }
            if (o["arc"] != null) { var p = o["arc"].AsArray(); return Is(Arc.Create(J.P(p[0]), J.P(p[1]), J.P(p[2]))); }
            if (o["circle"] != null) { var cc = (JsonObject)o["circle"]; return Is(Arc.Create(J.P(cc["center"]), J.Ft(cc["radius"].GetValue<double>()), 0, 2 * Math.PI, XYZ.BasisX, XYZ.BasisY)); }
            if (o["loop"] != null) return Is(LoopOf(o["loop"].AsArray()));
            if (o["loops"] != null) return Is(o["loops"].AsArray().Select(l => LoopOf(l.AsArray())).ToList());
            if (o["plane"] != null) { var pl = (JsonObject)o["plane"]; return Is(Plane.CreateByNormalAndOrigin(VecOf(pl["normal"]), J.P(pl["origin"]))); }
            if (o["color"] != null) { var s = o["color"].GetValue<string>().TrimStart('#'); return Is(new Color(System.Convert.ToByte(s.Substring(0, 2), 16), System.Convert.ToByte(s.Substring(2, 2), 16), System.Convert.ToByte(s.Substring(4, 2), 16))); }
            if (o["enum"] != null) { var s = o["enum"].GetValue<string>(); if (t.IsEnum && Enum.TryParse(t, s.Split('.').Last(), out var e)) return e; var dot = s.LastIndexOf('.'); if (dot > 0) { var et = TypeOf(s.Substring(0, dot)); return Is(Enum.Parse(et, s.Substring(dot + 1))); } ok = false; return null; }
            if (o["category"] != null) { var bic = Types.Bic(o["category"].GetValue<string>()); if (t == typeof(BuiltInCategory)) return bic; if (t == typeof(Category)) return Category.GetCategory(c.Doc, bic); return Is(new ElementId(bic)); }
            if (o["param"] != null) { var bip = Enum.Parse<BuiltInParameter>(o["param"].GetValue<string>()); if (t == typeof(BuiltInParameter)) return bip; return Is(new ElementId(bip)); }
            if (o["forge"] != null) return Is(Forge(o["forge"].GetValue<string>()));
            if (o["id"] != null) { var s = o["id"].GetValue<string>(); var el = Ids.Find(c.Doc, s) ?? throw new BridgeException($"{s} is not in Revit"); return Is(el); }
            if (o["ids"] != null) return List(c, o["ids"].AsArray().Select(x => (JsonNode)new JsonObject { ["id"] = x.GetValue<string>() }).ToList(), t, out ok);
            if (o["level"] != null)
            {
                var s = o["level"].GetValue<string>();
                var lv = Ids.Find(c.Doc, s.StartsWith("level:") ? s : "level:" + s) as Level ?? new FilteredElementCollector(c.Doc).OfClass(typeof(Level)).Cast<Level>().FirstOrDefault(l => l.Name == s) ?? throw new BridgeException($"no level {s}");
                return Is(lv);
            }
            if (o["type"] != null)
            {
                string cls = null, name;
                if (o["type"] is JsonObject to) { cls = J.Str(to, "class"); name = J.Str(to, "name"); } else name = o["type"].GetValue<string>();
                var want = cls != null ? TypeOf(cls) : typeof(ElementType);
                var el = new FilteredElementCollector(c.Doc).WhereElementIsElementType().FirstOrDefault(x => want.IsInstanceOfType(x) && x.Name == name)
                      ?? throw new BridgeException($"no {want.Name} named {name}");
                return Is(el);
            }
            if (o["view"] != null) { var s = o["view"].GetValue<string>(); var vw = s == "active" ? c.Doc.ActiveView : Ids.Find(c.Doc, s) as View ?? new FilteredElementCollector(c.Doc).OfClass(typeof(View)).Cast<View>().FirstOrDefault(x => x.Name == s) ?? throw new BridgeException($"no view {s}"); return Is(vw); }
            if (o["reference"] != null) { var el = Ids.Find(c.Doc, o["reference"].GetValue<string>()) ?? throw new BridgeException("reference: element not in Revit"); return Is(new Reference(el)); }
            if (o["ref"] != null) { var s = o["ref"].GetValue<string>(); if (!c.Refs.TryGetValue(s, out var rv)) throw new BridgeException($"no earlier step named {s}"); return Is(rv); }
            if (o["new"] != null) return Is(Step(c, o));
            if (o["list"] != null) return List(c, o["list"].AsArray().ToList(), t, out ok);
            if (o["call"] != null || o["get"] != null) return Is(Step(c, o));
            throw new BridgeException("unknown argument form; use mm, m, ft, deg, xyz, vec, uv, points, line, arc, circle, loop, loops, plane, color, enum, category, param, forge, id, ids, level, type, view, reference, ref, new, list");
        }

        /// <summary>Adapt a resolved value to the parameter type (Element ↔ ElementId, single ↔ list).</summary>
        static object Fit(Ctx c, object x, Type t, out bool ok)
        {
            ok = true;
            if (x == null) { ok = !t.IsValueType; return null; }
            if (t.IsInstanceOfType(x)) return x;
            if (t == typeof(ElementId) && x is Element el) return el.Id;
            if (typeof(Element).IsAssignableFrom(t) && x is ElementId id) { var e = c.Doc.GetElement(id); if (t.IsInstanceOfType(e)) return e; }
            if (t == typeof(double) && x is IConvertible) return System.Convert.ToDouble(x);
            if (t == typeof(int) && x is IConvertible) return System.Convert.ToInt32(x);
            if (t == typeof(Curve) && x is Curve) return x;
            if (t == typeof(CurveArray) && x is CurveLoop cl) { var ca = new CurveArray(); foreach (var cv in cl) ca.Append(cv); return ca; }
            if (t == typeof(CurveArrArray) && x is IEnumerable<CurveLoop> cls) { var aa = new CurveArrArray(); foreach (var l in cls) { var ca = new CurveArray(); foreach (var cv in l) ca.Append(cv); aa.Append(ca); } return aa; }
            if (t == typeof(CurveArrArray) && x is CurveLoop one) { var aa = new CurveArrArray(); var ca = new CurveArray(); foreach (var cv in one) ca.Append(cv); aa.Append(ca); return aa; }
            if (Elem(t) is Type et && x is not string && x is IEnumerable en) return Collection(c, en.Cast<object>().ToList(), t, et, out ok);
            if (Elem(t) is Type et1 && x is CurveLoop loop1 && et1 == typeof(Curve)) return Collection(c, loop1.Cast<object>().ToList(), t, et1, out ok);
            if (Elem(t) is Type et2 && et2.IsInstanceOfType(x)) return Collection(c, new List<object> { x }, t, et2, out ok);
            ok = false; return null;
        }

        static Type Elem(Type t)
        {
            if (t.IsArray) return t.GetElementType();
            if (t.IsGenericType && t.GetGenericArguments().Length == 1 && typeof(IEnumerable).IsAssignableFrom(t)) return t.GetGenericArguments()[0];
            return null;
        }

        static object List(Ctx c, List<JsonNode> items, Type t, out bool ok)
        {
            ok = true;
            if (t == typeof(CurveLoop)) return LoopOf(new JsonArray(items.Select(i => i?.DeepClone()).ToArray()));
            var et = Elem(t);
            if (et == null) { ok = false; return null; }
            var vals = new List<object>();
            foreach (var i in items) { var v = Convert(c, i, et, out var fit); if (!fit) { ok = false; return null; } vals.Add(v); }
            return Collection(c, vals, t, et, out ok);
        }

        static object Collection(Ctx c, List<object> vals, Type t, Type et, out bool ok)
        {
            ok = true;
            var conv = new List<object>();
            foreach (var v in vals) { var f = Fit(c, v, et, out var fit); if (!fit) { ok = false; return null; } conv.Add(f); }
            if (t.IsArray) { var arr = Array.CreateInstance(et, conv.Count); for (int i = 0; i < conv.Count; i++) arr.SetValue(conv[i], i); return arr; }
            var concrete = t.IsInterface ? (t.GetGenericTypeDefinition() == typeof(ISet<>) ? typeof(HashSet<>) : typeof(List<>)).MakeGenericType(et) : t;
            var col = Activator.CreateInstance(concrete);
            var add = concrete.GetMethod("Add", new[] { et });
            foreach (var v in conv) add.Invoke(col, new[] { v });
            return col;
        }

        static CurveLoop LoopOf(JsonArray pts)
        {
            var p = pts.Select(x => J.P(x)).ToList();
            if (p.Count > 2 && p[0].IsAlmostEqualTo(p[^1])) p.RemoveAt(p.Count - 1);
            var loop = new CurveLoop();
            for (int i = 0; i < p.Count; i++) loop.Append(Line.CreateBound(p[i], p[(i + 1) % p.Count]));
            return loop;
        }
        static XYZ VecOf(JsonNode n) { var a = J.Nums(n); return new XYZ(a[0], a[1], a.Length > 2 ? a[2] : 0).Normalize(); }

        static Element ByName(Document doc, string name, Type t) =>
            new FilteredElementCollector(doc).WhereElementIsNotElementType().FirstOrDefault(e => t.IsInstanceOfType(e) && e.Name == name)
            ?? new FilteredElementCollector(doc).WhereElementIsElementType().FirstOrDefault(e => t.IsInstanceOfType(e) && e.Name == name);

        /// <summary>"SpecTypeId.Length", "SpecTypeId.String.Text", "GroupTypeId.Geometry", "UnitTypeId.Millimeters".</summary>
        static ForgeTypeId Forge(string path)
        {
            var parts = path.Split('.'); Type t = TypeOf(parts[0]); int i = 1;
            for (; i < parts.Length - 1; i++) t = t.GetNestedType(parts[i]) ?? throw new BridgeException($"{path} is not a ForgeTypeId");
            var p = t.GetProperty(parts[^1], BindingFlags.Public | BindingFlags.Static) ?? throw new BridgeException($"{path} is not a ForgeTypeId");
            return (ForgeTypeId)p.GetValue(null);
        }

        static Element AsElement(Document doc, object x) => x switch { Element e => e, ElementId id when id != ElementId.InvalidElementId => doc.GetElement(id), _ => null };

        /// <summary>A step's result as JSON for BIMja: elements by UniqueId, points in mm, collections as lists.</summary>
        static JsonNode Out(Document doc, object x, int depth = 0)
        {
            switch (x)
            {
                case null: return null;
                case bool b: return b;
                case int i: return i;
                case long l: return l;
                case double d: return d;
                case string s: return s;
                case Enum e: return e.ToString();
                case XYZ p: return new JsonArray(J.Mm(p.X), J.Mm(p.Y), J.Mm(p.Z));
                case Element el: return new JsonObject { ["unique_id"] = el.UniqueId, ["element_id"] = el.Id.Value, ["class"] = el.GetType().Name, ["name"] = SafeName(el), ["bimja_id"] = Ids.Get(el) };
                case ElementId id: { var e = doc.GetElement(id); return e != null ? Out(doc, e, depth) : id.Value; }
                case IEnumerable en when depth == 0: return new JsonArray(en.Cast<object>().Take(2000).Select(v => Out(doc, v, 1)).ToArray());
                default: return x.ToString();
            }
        }
        static string SafeName(Element e) { try { return e.Name; } catch { return null; } }
    }
}

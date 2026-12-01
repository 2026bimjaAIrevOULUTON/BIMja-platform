using System;
using System.Collections.Generic;
using System.Linq;
using System.Text.Json.Nodes;
using Autodesk.Revit.DB;
using Autodesk.Revit.DB.Electrical;
using Autodesk.Revit.DB.Mechanical;
using Autodesk.Revit.DB.Plumbing;

namespace BIMja.Bridge
{
    /// <summary>Ducts, pipes, cable trays and conduits: single segments, routed runs with elbows, and connections to equipment.</summary>
    internal static class Mep
    {
        public static Element Segment(Document doc, string category, JsonObject op, XYZ a, XYZ b, List<string> w)
        {
            var level = Elements.LevelFor(doc, op) ?? throw new BridgeException("level is required");
            MEPCurve c;
            switch (category)
            {
                case "OST_DuctCurves":
                    c = Duct.Create(doc, SystemType<MechanicalSystemType>(doc, J.Str(op, "system_type")), TypeOf<DuctType>(doc, J.Str(op, "type")), level.Id, a, b); break;
                case "OST_PipeCurves":
                    c = Pipe.Create(doc, SystemType<PipingSystemType>(doc, J.Str(op, "system_type")), TypeOf<PipeType>(doc, J.Str(op, "type")), level.Id, a, b); break;
                case "OST_CableTray":
                    c = CableTray.Create(doc, TypeOf<CableTrayType>(doc, J.Str(op, "type")), a, b, level.Id); break;
                case "OST_Conduit":
                    c = Conduit.Create(doc, TypeOf<ConduitType>(doc, J.Str(op, "type")), a, b, level.Id); break;
                default: throw new BridgeException($"{category} is not a duct, pipe, cable tray or conduit");
            }
            Size(c, J.Obj(op, "size"), w);
            return c;
        }

        static ElementId SystemType<T>(Document doc, string name) where T : ElementType
        {
            var all = new FilteredElementCollector(doc).OfClass(typeof(T)).Cast<T>().ToList();
            var t = all.FirstOrDefault(x => x.Name == name) ?? (name == null ? all.FirstOrDefault() : null);
            if (t == null) throw new BridgeException(name == null ? $"the project has no {typeof(T).Name}" : $"no system type named {name}. Available: {string.Join(", ", all.Select(x => x.Name))}");
            return t.Id;
        }
        static ElementId TypeOf<T>(Document doc, string name) where T : ElementType
        {
            var all = new FilteredElementCollector(doc).OfClass(typeof(T)).Cast<T>().ToList();
            var t = all.FirstOrDefault(x => x.Name == name) ?? all.FirstOrDefault() ?? throw new BridgeException($"the project has no {typeof(T).Name}; load the MEP template content");
            return t.Id;
        }

        static void Size(MEPCurve c, JsonObject size, List<string> w)
        {
            if (size == null) return;
            void Set(BuiltInParameter bip, double? mm) { if (mm == null) return; var p = c.get_Parameter(bip); if (p != null && !p.IsReadOnly) p.Set(J.Ft(mm.Value)); else w.Add($"{bip} could not be set"); }
            var d = J.Num(size, "diameter");
            if (c is Duct) { if (d != null) Set(BuiltInParameter.RBS_CURVE_DIAMETER_PARAM, d); else { Set(BuiltInParameter.RBS_CURVE_WIDTH_PARAM, J.Num(size, "width")); Set(BuiltInParameter.RBS_CURVE_HEIGHT_PARAM, J.Num(size, "height")); } }
            else if (c is Pipe) Set(BuiltInParameter.RBS_PIPE_DIAMETER_PARAM, d ?? J.Num(size, "width"));
            else if (c is CableTray) { Set(BuiltInParameter.RBS_CABLETRAY_WIDTH_PARAM, J.Num(size, "width")); Set(BuiltInParameter.RBS_CABLETRAY_HEIGHT_PARAM, J.Num(size, "height")); }
            else if (c is Conduit) Set(BuiltInParameter.RBS_CONDUIT_DIAMETER_PARAM, d ?? J.Num(size, "width"));
        }

        /// <summary>A routed run (segments + elbows), or a logical link between two BIMja elements.</summary>
        public static Element System(Document doc, JsonObject op, List<string> w)
        {
            if (J.Str(op, "kind") == "logical")
            {
                var from = Ids.Find(doc, J.Str(op, "from")); var to = Ids.Find(doc, J.Str(op, "to"));
                if (from == null || to == null) { w.Add($"{J.Str(op, "medium")} link {J.Str(op, "from")} → {J.Str(op, "to")}: one end is not in Revit (only families with connectors can join a Revit system)"); return null; }
                var cf = FreeConnector(from, to); var ct = FreeConnector(to, from);
                if (cf == null || ct == null) { w.Add($"{J.Str(op, "medium")} link {J.Str(op, "from")} → {J.Str(op, "to")} recorded; the families have no free connectors to join"); return from; }
                if (cf.Domain == Domain.DomainElectrical && J.Str(op, "medium") == "power")
                {
                    var circuit = ElectricalSystem.Create(cf, ElectricalSystemType.PowerCircuit);
                    if (to is FamilyInstance panel) try { circuit.SelectPanel(panel); } catch (Exception e) { w.Add($"circuit made but panel not selected: {e.Message}"); }
                    return circuit;
                }
                w.Add("pipe and duct links between equipment are routed with revit_system (kind duct or pipe, from, to)");
                return from;
            }
            var category = J.Str(op, "category"); var pts = J.Points(op, "points");
            var segs = new List<MEPCurve>();
            for (int i = 0; i < pts.Count - 1; i++) segs.Add((MEPCurve)Segment(doc, category, op, pts[i], pts[i + 1], w));
            if (J.Bool(op, "fittings", true))
                for (int i = 0; i < segs.Count - 1; i++)
                {
                    var c1 = End(segs[i], pts[i + 1]); var c2 = End(segs[i + 1], pts[i + 1]);
                    if (c1 == null || c2 == null) continue;
                    try { doc.Create.NewElbowFitting(c1, c2); } catch (Exception e) { w.Add($"no elbow at point {i + 1}: {e.Message} (check the routing preferences)"); }
                }
            Connect(doc, J.Str(op, "from"), segs.First(), pts.First(), w);
            Connect(doc, J.Str(op, "to"), segs.Last(), pts.Last(), w);
            // the run is tagged on its first segment; the rest carry the same id with a suffix
            Ids.Set(segs[0], J.Str(op, "bimja_id"));
            for (int i = 1; i < segs.Count; i++) Ids.Set(segs[i], $"{J.Str(op, "bimja_id")}#{i}");
            return segs.First();
        }

        static Connector End(MEPCurve c, XYZ p) => c.ConnectorManager.Connectors.Cast<Connector>().OrderBy(k => k.Origin.DistanceTo(p)).FirstOrDefault();

        static void Connect(Document doc, string target, MEPCurve seg, XYZ p, List<string> w)
        {
            if (target == null) return;
            var eq = Ids.Find(doc, target); if (eq == null) { w.Add($"{target} is not in Revit; the run end is left open"); return; }
            var mine = End(seg, p);
            var theirs = (eq as FamilyInstance)?.MEPModel?.ConnectorManager?.Connectors.Cast<Connector>().Where(k => !k.IsConnected && k.Domain == mine.Domain).OrderBy(k => k.Origin.DistanceTo(p)).FirstOrDefault();
            if (theirs == null) { w.Add($"{target} has no free {mine.Domain} connector"); return; }
            try { mine.ConnectTo(theirs); } catch (Exception e) { w.Add($"could not connect to {target}: {e.Message}"); }
        }

        static Connector FreeConnector(Element e, Element toward)
        {
            var cm = (e as FamilyInstance)?.MEPModel?.ConnectorManager; if (cm == null) return null;
            var p = (toward.Location as LocationPoint)?.Point ?? XYZ.Zero;
            return cm.Connectors.Cast<Connector>().Where(k => !k.IsConnected).OrderBy(k => k.Origin.DistanceTo(p)).FirstOrDefault();
        }
    }
}

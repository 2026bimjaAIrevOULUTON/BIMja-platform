using System;
using System.Linq;
using System.Text.Json.Nodes;
using Autodesk.Revit.DB;

namespace BIMja.Bridge
{
    /// <summary>What BIMja sees of the Revit model (revit_query): elements with category, name, type, level and location.
    /// After each batch only BIMja's elements are reported; a full report lists every model element (up to 50 000).</summary>
    internal static class Mirror
    {
        public static JsonObject Build(Document doc, bool full)
        {
            var list = new JsonArray(); int total = 0;
            var els = full
                ? new FilteredElementCollector(doc).WhereElementIsNotElementType().Where(e => e.Category != null && (e.Category.CategoryType == CategoryType.Model || e is Level || e is Grid || Ids.Get(e) != null) && e is not View)
                : Ids.All(doc).Select(kv => doc.GetElement(kv.Value)).Where(e => e != null);
            foreach (var e in els)
            {
                total++; if (list.Count >= 50000) continue;
                var o = new JsonObject { ["unique_id"] = e.UniqueId, ["element_id"] = e.Id.Value, ["category"] = Bic(e), ["name"] = e.Name };
                var b = Ids.Get(e); if (b != null) o["bimja_id"] = b;
                var t = doc.GetElement(e.GetTypeId()); if (t != null) o["type"] = t.Name;
                if (doc.GetElement(e.LevelId) is Level lv) { o["level"] = lv.Name; o["level_name"] = lv.Name; }
                if (e.Location is LocationPoint lp) o["at"] = P(lp.Point);
                else if (e.Location is LocationCurve lc && lc.Curve.IsBound) { o["start"] = P(lc.Curve.GetEndPoint(0)); o["end"] = P(lc.Curve.GetEndPoint(1)); }
                var mark = e.get_Parameter(BuiltInParameter.ALL_MODEL_MARK)?.AsString(); if (!string.IsNullOrEmpty(mark)) o["params"] = new JsonObject { ["Mark"] = mark };
                list.Add(o);
            }
            return new JsonObject { ["type"] = "mirror", ["document"] = doc.Title, ["full"] = full, ["total"] = total, ["elements"] = list };
        }

        public static string Bic(Element e) { var v = e.Category?.Id.Value ?? 0; return Enum.IsDefined(typeof(BuiltInCategory), (int)v) ? ((BuiltInCategory)(int)v).ToString() : e.Category?.Name; }
        static JsonArray P(XYZ p) => new JsonArray(J.Mm(p.X), J.Mm(p.Y), J.Mm(p.Z));
    }
}

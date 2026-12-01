using System;
using System.Collections.Generic;
using System.Linq;
using System.Text.Json;
using System.Text.Json.Nodes;
using Autodesk.Revit.DB;

namespace BIMja.Bridge
{
    /// <summary>Reading BIMja operations (JSON, millimetres) and converting to Revit internal units (feet).</summary>
    internal static class J
    {
        public const double MM = 304.8;
        public static double Ft(double mm) => mm / MM;
        public static double Mm(double ft) => Math.Round(ft * MM, 3);

        public static string Str(JsonNode n, string key, string fallback = null)
        {
            var v = n?[key];
            if (v == null) return fallback;
            if (v is JsonValue jv && jv.TryGetValue(out string s)) return s;
            return v.ToJsonString().Trim('"');
        }
        public static double? Num(JsonNode n, string key)
        {
            var v = n?[key];
            if (v is JsonValue jv)
            {
                if (jv.TryGetValue(out double d)) return d;
                if (jv.TryGetValue(out string s) && double.TryParse(s, System.Globalization.NumberStyles.Float, System.Globalization.CultureInfo.InvariantCulture, out d)) return d;
            }
            return null;
        }
        public static bool Bool(JsonNode n, string key, bool fallback = false)
        {
            var v = n?[key];
            if (v is JsonValue jv && jv.TryGetValue(out bool b)) return b;
            return fallback;
        }
        public static JsonArray Arr(JsonNode n, string key) => n?[key] as JsonArray;
        public static JsonObject Obj(JsonNode n, string key) => n?[key] as JsonObject;

        /// <summary>[x, y, z?] in mm → XYZ in feet. zDefault in mm.</summary>
        public static XYZ P(JsonNode a, double zDefault = 0)
        {
            if (a is not JsonArray arr || arr.Count < 2) throw new BridgeException("expected a point [x, y, z] in mm");
            double x = arr[0].GetValue<double>(), y = arr[1].GetValue<double>();
            double z = arr.Count > 2 && arr[2] != null ? arr[2].GetValue<double>() : zDefault;
            return new XYZ(Ft(x), Ft(y), Ft(z));
        }
        public static XYZ P(JsonNode n, string key, double zDefault = 0) => n?[key] == null ? null : P(n[key], zDefault);
        public static List<XYZ> Points(JsonNode n, string key, double zMm = 0)
        {
            var a = Arr(n, key) ?? throw new BridgeException($"{key} is required");
            return a.Select(p => P(p, zMm)).ToList();
        }
        public static double[] Nums(JsonNode a) => (a as JsonArray)?.Select(x => x.GetValue<double>()).ToArray();

        public static JsonObject Result(long seq, bool ok, string bimjaId = null, Element el = null, string error = null, IList<string> warnings = null)
        {
            var o = new JsonObject { ["seq"] = seq, ["ok"] = ok };
            if (bimjaId != null) o["bimja_id"] = bimjaId;
            if (el != null) { o["unique_id"] = el.UniqueId; o["element_id"] = el.Id.Value; }
            if (error != null) o["error"] = error;
            if (warnings != null && warnings.Count > 0) o["warnings"] = new JsonArray(warnings.Take(10).Select(w => (JsonNode)JsonValue.Create(w)).ToArray());
            return o;
        }
        public static string Dump(JsonNode n) => n.ToJsonString(new JsonSerializerOptions { WriteIndented = false });
    }

    /// <summary>An operation that cannot be carried out; its message goes back to BIMja.</summary>
    public class BridgeException : Exception { public BridgeException(string m) : base(m) { } }
}

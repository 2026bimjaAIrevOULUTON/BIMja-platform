using System;
using System.Collections.Generic;
using System.Linq;
using System.Text.Json.Nodes;
using Autodesk.Revit.DB;

namespace BIMja.Bridge
{
    /// <summary>Finding or making the Revit types BIMja asks for: wall, floor and roof types by name and thickness,
    /// family types by family and type name (duplicated and sized when missing).</summary>
    internal static class Types
    {
        public static BuiltInCategory Bic(string name)
        {
            if (string.IsNullOrEmpty(name)) throw new BridgeException("category is required");
            if (Enum.TryParse(name, out BuiltInCategory b)) return b;
            throw new BridgeException($"{name} is not a Revit category in this version");
        }

        public static WallType Wall(Document doc, string name, JsonObject def)
        {
            var all = new FilteredElementCollector(doc).OfClass(typeof(WallType)).Cast<WallType>().Where(t => t.Kind == WallKind.Basic).ToList();
            var found = all.FirstOrDefault(t => t.Name == name);
            if (found != null) return found;
            var basis = all.FirstOrDefault() ?? throw new BridgeException("the project has no basic wall types to start from");
            if (name == null) return basis;
            var made = (WallType)basis.Duplicate(name);
            var thick = J.Num(def, "thickness");
            if (thick != null) SetThickness(made.GetCompoundStructure(), J.Ft(thick.Value), cs => made.SetCompoundStructure(cs));
            var fn = J.Str(def, "function");
            made.get_Parameter(BuiltInParameter.FUNCTION_PARAM)?.Set(fn == "exterior" ? 1 : 0);
            return made;
        }

        public static FloorType Floor(Document doc, string name, JsonObject def)
        {
            var all = new FilteredElementCollector(doc).OfClass(typeof(FloorType)).Cast<FloorType>().Where(t => !t.IsFoundationSlab).ToList();
            var found = all.FirstOrDefault(t => t.Name == name);
            if (found != null) return found;
            var basis = doc.GetElement(doc.GetDefaultElementTypeId(ElementTypeGroup.FloorType)) as FloorType ?? all.FirstOrDefault() ?? throw new BridgeException("the project has no floor types");
            if (name == null) return basis;
            var made = (FloorType)basis.Duplicate(name);
            var thick = J.Num(def, "thickness");
            if (thick != null) SetThickness(made.GetCompoundStructure(), J.Ft(thick.Value), cs => made.SetCompoundStructure(cs));
            return made;
        }

        public static RoofType Roof(Document doc, string name, JsonObject def)
        {
            var all = new FilteredElementCollector(doc).OfClass(typeof(RoofType)).Cast<RoofType>().ToList();
            var found = all.FirstOrDefault(t => t.Name == name);
            if (found != null) return found;
            var basis = doc.GetElement(doc.GetDefaultElementTypeId(ElementTypeGroup.RoofType)) as RoofType ?? all.FirstOrDefault() ?? throw new BridgeException("the project has no roof types");
            if (name == null) return basis;
            var made = (RoofType)basis.Duplicate(name);
            var thick = J.Num(def, "thickness");
            if (thick != null) SetThickness(made.GetCompoundStructure(), J.Ft(thick.Value), cs => made.SetCompoundStructure(cs));
            return made;
        }

        /// <summary>Make the compound structure the given total thickness by resizing its thickest core layer.</summary>
        static void SetThickness(CompoundStructure cs, double total, Action<CompoundStructure> apply)
        {
            if (cs == null) return;
            var layers = cs.GetLayers(); if (layers.Count == 0) return;
            double other = 0; int idx = 0; double max = -1;
            for (int i = 0; i < layers.Count; i++)
            {
                bool core = i >= cs.GetFirstCoreLayerIndex() && i <= cs.GetLastCoreLayerIndex();
                if (core && layers[i].Width > max) { max = layers[i].Width; idx = i; }
            }
            for (int i = 0; i < layers.Count; i++) if (i != idx) other += layers[i].Width;
            var w = total - other;
            if (w <= 0) { for (int i = 0; i < layers.Count; i++) cs.SetLayerWidth(i, i == idx ? total : 0); }
            else cs.SetLayerWidth(idx, w);
            apply(cs);
        }

        /// <summary>A family type: family + type name; when the type is missing, duplicate a type of the family (or of
        /// any family in the category) and size it from type_def (width, height).</summary>
        public static FamilySymbol Symbol(Document doc, BuiltInCategory bic, string family, string type, JsonObject def, List<string> w)
        {
            var symbols = new FilteredElementCollector(doc).OfClass(typeof(FamilySymbol)).OfCategory(bic).Cast<FamilySymbol>().ToList();
            if (family != null && symbols.All(s => s.FamilyName != family))
            {
                // a BIMja-built family may sit in another category (a family template can't always take the category)
                var any = new FilteredElementCollector(doc).OfClass(typeof(FamilySymbol)).Cast<FamilySymbol>().Where(s => s.FamilyName == family).ToList();
                if (any.Count > 0) symbols = any;
            }
            var s0 = symbols.FirstOrDefault(s => (family == null || s.FamilyName == family) && (type == null || s.Name == type))
                  ?? (family != null && type == null ? symbols.FirstOrDefault(s => s.FamilyName == family) : null);
            if (s0 == null)
            {
                var basis = symbols.FirstOrDefault(s => family == null || s.FamilyName == family) ?? symbols.FirstOrDefault();
                if (basis == null) throw new BridgeException(family != null
                    ? $"family {family} is not loaded in Revit; build it (revit_family_build) or load it (revit_family action: load)"
                    : $"no {LabelUtils.GetLabelFor(bic)} family is loaded in Revit; load one first (revit_family action: load)");
                if (family != null && basis.FamilyName != family) w.Add($"family {family} is not loaded; used {basis.FamilyName}");
                s0 = (FamilySymbol)basis.Duplicate(UniqueTypeName(symbols, type ?? basis.Name));
                SetSize(s0, def, w);
            }
            if (!s0.IsActive) { s0.Activate(); doc.Regenerate(); }
            return s0;
        }

        static string UniqueTypeName(List<FamilySymbol> existing, string name)
        {
            var n = name; int i = 2; while (existing.Any(s => s.Name == n)) n = $"{name} ({i++})"; return n;
        }

        static void SetSize(FamilySymbol s, JsonObject def, List<string> w)
        {
            if (def == null) return;
            void Set(string key, params BuiltInParameter[] bips)
            {
                var v = J.Num(def, key); if (v == null) return;
                foreach (var b in bips) { var p = s.get_Parameter(b); if (p != null && !p.IsReadOnly) { p.Set(J.Ft(v.Value)); return; } }
                var named = s.LookupParameter(char.ToUpper(key[0]) + key.Substring(1));
                if (named != null && !named.IsReadOnly && named.StorageType == StorageType.Double) { named.Set(J.Ft(v.Value)); return; }
                w.Add($"type {s.Name}: no editable {key} parameter, kept the family's size");
            }
            Set("width", BuiltInParameter.DOOR_WIDTH, BuiltInParameter.WINDOW_WIDTH, BuiltInParameter.FAMILY_WIDTH_PARAM, BuiltInParameter.GENERIC_WIDTH);
            Set("height", BuiltInParameter.DOOR_HEIGHT, BuiltInParameter.WINDOW_HEIGHT, BuiltInParameter.FAMILY_HEIGHT_PARAM, BuiltInParameter.GENERIC_HEIGHT);
            var fire = J.Str(def, "fire_rating"); if (fire != null) s.get_Parameter(BuiltInParameter.FIRE_RATING)?.Set(fire);
        }
    }
}

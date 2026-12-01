using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text.Json.Nodes;
using Autodesk.Revit.ApplicationServices;
using Autodesk.Revit.DB;

namespace BIMja.Bridge
{
    /// <summary>Parameters in every scope: instance, type, builtin, global, shared and project.</summary>
    internal static class Params
    {
        public static Element Apply(Application app, Document doc, JsonObject op, List<string> w)
        {
            var scope = J.Str(op, "scope"); var name = J.Str(op, "name"); var value = op["value"];
            switch (scope)
            {
                case "instance": case "type": case "builtin":
                    {
                        Element last = null;
                        foreach (var t in (J.Arr(op, "targets") ?? new JsonArray()).Select(x => x.GetValue<string>()))
                        {
                            var el = Ids.Find(doc, t) ?? throw new BridgeException($"{t} is not in Revit");
                            var owner = scope == "type" ? doc.GetElement(el.GetTypeId()) ?? throw new BridgeException($"{t} has no type") : el;
                            Parameter p = scope == "builtin"
                                ? (Enum.TryParse(name, out BuiltInParameter bip) ? owner.get_Parameter(bip) : throw new BridgeException($"{name} is not a BuiltInParameter"))
                                : owner.LookupParameter(name);
                            if (p == null) throw new BridgeException($"{t} has no {scope} parameter {name}");
                            Set(p, value);
                            last = el;
                        }
                        return last;
                    }
                case "global":
                    {
                        if (!GlobalParametersManager.AreGlobalParametersAllowed(doc)) throw new BridgeException("this document does not allow global parameters");
                        var id = GlobalParametersManager.FindByName(doc, name);
                        var gp = id != ElementId.InvalidElementId ? (GlobalParameter)doc.GetElement(id) : GlobalParameter.Create(doc, name, Spec(J.Str(op, "spec") ?? "text"));
                        var formula = J.Str(op, "formula");
                        if (formula != null) gp.SetFormula(formula);
                        else if (value != null) gp.SetValue(GlobalValue(gp, value));
                        return gp;
                    }
                case "shared": case "project":
                    {
                        var def = SharedDefinition(app, name, J.Str(op, "spec") ?? "text", J.Str(op, "guid"));
                        var cats = new CategorySet();
                        foreach (var c in (J.Arr(op, "categories") ?? new JsonArray()).Select(x => x.GetValue<string>()))
                        {
                            var cat = Category.GetCategory(doc, Types.Bic(c));
                            if (cat == null || !cat.AllowsBoundParameters) { w.Add($"{c} cannot carry bound parameters"); continue; }
                            cats.Insert(cat);
                        }
                        if (cats.IsEmpty) throw new BridgeException("none of the categories can carry bound parameters");
                        Binding binding = J.Str(op, "binding") == "type" ? new TypeBinding(cats) : new InstanceBinding(cats);
                        var group = J.Str(op, "group") == "IFC" ? GroupTypeId.Ifc : J.Str(op, "group") == "Identity Data" ? GroupTypeId.IdentityData : GroupTypeId.Data;
                        if (!doc.ParameterBindings.Insert(def, binding, group)) doc.ParameterBindings.ReInsert(def, binding, group);
                        if (scope == "project") w.Add("the Revit API makes project parameters through a shared parameter definition; it is stored in the BIMja shared parameter file");
                        return SharedParameterElement.Lookup(doc, def.GUID);
                    }
                default: throw new BridgeException($"unknown scope {scope}");
            }
        }

        public static void SetMany(Element el, JsonObject ps, List<string> w)
        {
            foreach (var kv in ps)
            {
                var p = kv.Key == "Mark" ? el.get_Parameter(BuiltInParameter.ALL_MODEL_MARK) : el.LookupParameter(kv.Key);
                if (p == null) { var t = el.Document.GetElement(el.GetTypeId()); p = t?.LookupParameter(kv.Key); }
                if (p == null) { w.Add($"{Ids.Get(el)}: no parameter {kv.Key} (bind it with revit_param scope shared)"); continue; }
                if (p.IsReadOnly) { w.Add($"{Ids.Get(el)}: {kv.Key} is read-only"); continue; }
                try { Set(p, kv.Value); } catch (Exception e) { w.Add($"{Ids.Get(el)}: {kv.Key}: {e.Message}"); }
            }
        }

        /// <summary>Set a parameter from a JSON value; lengths arrive in mm.</summary>
        public static void Set(Parameter p, JsonNode v)
        {
            if (p.IsReadOnly) throw new BridgeException($"{p.Definition.Name} is read-only");
            switch (p.StorageType)
            {
                case StorageType.String: p.Set(v == null ? "" : (v is JsonValue sv && sv.TryGetValue(out string s) ? s : v.ToJsonString().Trim('"'))); break;
                case StorageType.Integer:
                    if (v is JsonValue bv && bv.TryGetValue(out bool b)) p.Set(b ? 1 : 0); else p.Set((int)Math.Round(v.GetValue<double>()));
                    break;
                case StorageType.Double:
                    {
                        var d = v.GetValue<double>();
                        var spec = p.Definition.GetDataType();
                        p.Set(spec == SpecTypeId.Length ? J.Ft(d) : UnitUtils.IsMeasurableSpec(spec) ? UnitUtils.ConvertToInternalUnits(d, p.GetUnitTypeId()) : d); // lengths in mm, other measures in the display unit
                        break;
                    }
                case StorageType.ElementId: throw new BridgeException($"{p.Definition.Name} refers to another element; set it with revit_modify");
                default: throw new BridgeException($"{p.Definition.Name} cannot be set");
            }
        }

        static ParameterValue GlobalValue(GlobalParameter gp, JsonNode v)
        {
            var spec = gp.GetDefinition().GetDataType();
            if (spec == SpecTypeId.String.Text) return new StringParameterValue(v.ToJsonString().Trim('"'));
            if (spec == SpecTypeId.Boolean.YesNo || spec == SpecTypeId.Int.Integer) return new IntegerParameterValue(v is JsonValue bv && bv.TryGetValue(out bool b) ? (b ? 1 : 0) : (int)v.GetValue<double>());
            var d = v.GetValue<double>();
            return new DoubleParameterValue(spec == SpecTypeId.Length ? J.Ft(d) : spec == SpecTypeId.Angle ? d * Math.PI / 180 : d);
        }

        public static ForgeTypeId Spec(string s) => s switch
        {
            "length" => SpecTypeId.Length,
            "number" => SpecTypeId.Number,
            "integer" => SpecTypeId.Int.Integer,
            "yesno" => SpecTypeId.Boolean.YesNo,
            "area" => SpecTypeId.Area,
            "volume" => SpecTypeId.Volume,
            "angle" => SpecTypeId.Angle,
            "material" => SpecTypeId.Reference.Material,
            "url" => SpecTypeId.String.Url,
            _ => SpecTypeId.String.Text,
        };

        /// <summary>The definition in the BIMja shared parameter file (made next to the user's settings when Revit has none).</summary>
        static ExternalDefinition SharedDefinition(Application app, string name, string spec, string guid)
        {
            var file = app.SharedParametersFilename;
            if (string.IsNullOrEmpty(file) || !File.Exists(file))
            {
                var dir = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData), "BIMja");
                Directory.CreateDirectory(dir);
                file = Path.Combine(dir, "BIMja-shared-parameters.txt");
                if (!File.Exists(file)) File.WriteAllText(file, "");
                app.SharedParametersFilename = file;
            }
            var sp = app.OpenSharedParameterFile() ?? throw new BridgeException($"Revit could not open the shared parameter file {file}");
            var group = sp.Groups.get_Item("BIMja") ?? sp.Groups.Create("BIMja");
            if (group.Definitions.get_Item(name) is ExternalDefinition found) return found;
            var opt = new ExternalDefinitionCreationOptions(name, Spec(spec)) { Visible = true, Description = "Created by BIMja" };
            if (guid != null) opt.GUID = new Guid(guid);
            return (ExternalDefinition)group.Definitions.Create(opt);
        }
    }
}

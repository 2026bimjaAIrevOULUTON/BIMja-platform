using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text.Json.Nodes;
using Autodesk.Revit.ApplicationServices;
using Autodesk.Revit.DB;

namespace BIMja.Bridge
{
    /// <summary>revit_call: a closed list of named Revit operations. Anything not listed is refused.</summary>
    internal static class Calls
    {
        public static readonly Dictionary<string, string> Routes = new()
        {
            ["regenerate"] = "doc.Regenerate()",
            ["purge_unused"] = "doc.GetUnusedElements → doc.Delete",
            ["set_phase"] = "PHASE_CREATED",
            ["set_workset"] = "ELEM_PARTITION_PARAM",
            ["create_workset"] = "Workset.Create",
            ["set_project_info"] = "doc.ProjectInformation",
            ["set_survey_point"] = "BasePoint.GetSurveyPoint",
            ["link_model"] = "RevitLinkType.Create + RevitLinkInstance.Create",
            ["load_shared_parameters"] = "app.SharedParametersFilename",
            ["export_ifc"] = "doc.Export(IFCExportOptions)",
            ["save"] = "doc.Save / doc.SaveAs",
        };

        public static Element Run(Application app, Document doc, JsonObject op, List<string> w)
        {
            var name = J.Str(op, "name"); var a = J.Obj(op, "args") ?? new JsonObject();
            switch (name)
            {
                case "regenerate": doc.Regenerate(); return null;
                case "purge_unused":
                    {
                        var ids = doc.GetUnusedElements(new HashSet<ElementId>());
                        var n = 0; foreach (var id in ids) { try { doc.Delete(id); n++; } catch { } }
                        w.Add($"purged {n} unused elements"); return null;
                    }
                case "set_phase":
                    {
                        var el = Target(doc, a); var phase = new FilteredElementCollector(doc).OfClass(typeof(Phase)).FirstOrDefault(p => p.Name == J.Str(a, "phase")) ?? throw new BridgeException($"no phase {J.Str(a, "phase")}");
                        el.get_Parameter(BuiltInParameter.PHASE_CREATED)?.Set(phase.Id); return el;
                    }
                case "set_workset":
                    {
                        if (!doc.IsWorkshared) throw new BridgeException("the model is not workshared");
                        var el = Target(doc, a); var ws = new FilteredWorksetCollector(doc).OfKind(WorksetKind.UserWorkset).FirstOrDefault(x => x.Name == J.Str(a, "workset")) ?? throw new BridgeException($"no workset {J.Str(a, "workset")}");
                        el.get_Parameter(BuiltInParameter.ELEM_PARTITION_PARAM)?.Set(ws.Id.IntegerValue); return el;
                    }
                case "create_workset":
                    {
                        if (!doc.IsWorkshared) throw new BridgeException("the model is not workshared");
                        var n = J.Str(a, "name"); if (WorksetTable.IsWorksetNameUnique(doc, n)) Workset.Create(doc, n); else w.Add($"workset {n} already exists");
                        return null;
                    }
                case "set_project_info":
                    {
                        var p = doc.ProjectInformation.LookupParameter(J.Str(a, "name")) ?? throw new BridgeException($"Project Information has no parameter {J.Str(a, "name")}");
                        Params.Set(p, a["value"]); return doc.ProjectInformation;
                    }
                case "set_survey_point":
                    {
                        var sp = BasePoint.GetSurveyPoint(doc);
                        double m(string k) => (J.Num(a, k) ?? 0) * 1000;
                        sp.get_Parameter(BuiltInParameter.BASEPOINT_EASTWEST_PARAM)?.Set(J.Ft(m("easting")));
                        sp.get_Parameter(BuiltInParameter.BASEPOINT_NORTHSOUTH_PARAM)?.Set(J.Ft(m("northing")));
                        sp.get_Parameter(BuiltInParameter.BASEPOINT_ELEVATION_PARAM)?.Set(J.Ft(m("elevation")));
                        if (J.Num(a, "angle_deg") is double deg) w.Add($"true north angle {deg}°: set it in Manage → Location → Rotate True North (the API sets it through ProjectLocation)");
                        return sp;
                    }
                case "link_model":
                    {
                        var path = J.Str(a, "path"); if (!File.Exists(path)) throw new BridgeException($"{path} does not exist on this PC");
                        var r = RevitLinkType.Create(doc, ModelPathUtils.ConvertUserVisiblePathToModelPath(path), new RevitLinkOptions(false));
                        return RevitLinkInstance.Create(doc, r.ElementId);
                    }
                case "load_shared_parameters":
                    {
                        var path = J.Str(a, "path"); if (!File.Exists(path)) throw new BridgeException($"{path} does not exist on this PC");
                        app.SharedParametersFilename = path; return null;
                    }
                case "export_ifc":
                    {
                        var folder = J.Str(a, "folder"); Directory.CreateDirectory(folder);
                        doc.Export(folder, J.Str(a, "name") ?? doc.Title, new IFCExportOptions());
                        w.Add($"exported {Path.Combine(folder, (J.Str(a, "name") ?? doc.Title) + ".ifc")}"); return null;
                    }
                default: throw new BridgeException($"{name} is not an allowed Revit operation");
            }
        }

        public static void Save(Document doc, JsonObject op)
        {
            var path = J.Str(J.Obj(op, "args"), "path");
            if (path != null) doc.SaveAs(path, new SaveAsOptions { OverwriteExistingFile = true });
            else if (string.IsNullOrEmpty(doc.PathName)) throw new BridgeException("the model has never been saved; give a path");
            else doc.Save();
        }

        static Element Target(Document doc, JsonObject a) => Ids.Find(doc, J.Str(a, "target")) ?? throw new BridgeException($"{J.Str(a, "target")} is not in Revit");
    }
}

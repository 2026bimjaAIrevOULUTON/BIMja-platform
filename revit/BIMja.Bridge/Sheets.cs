using System;
using System.Collections.Generic;
using System.Linq;
using System.Text.Json.Nodes;
using Autodesk.Revit.DB;

namespace BIMja.Bridge
{
    /// <summary>
    /// Sheet-to-model transforms for Revit sheets, so BIMja can overlay them on the model and pin issues on them.
    /// For each viewport: View.GetModelToProjectionTransforms (model to the view's projection, one per crop region)
    /// composed with Viewport.GetProjectionToSheetTransform (projection to sheet), then inverted. Values go back in
    /// millimetres: sheet_to_model is a 4x4 column-major matrix mapping paper [x, y, 0, 1] (mm) to model [x, y, z, 1]
    /// (mm, Revit internal coordinates). Plans also report the cut plane from their view range.
    /// </summary>
    internal static class Sheets
    {
        const double MM = 304.8;
        static readonly HashSet<ViewType> Anchorable = new HashSet<ViewType> { ViewType.FloorPlan, ViewType.CeilingPlan, ViewType.EngineeringPlan, ViewType.AreaPlan, ViewType.Section, ViewType.Elevation, ViewType.Detail };

        public static Element Export(Document doc, JsonObject op, List<string> w, JsonObject extra)
        {
            var only = J.Arr(op, "sheets")?.Select(x => x?.ToString()).Where(x => !string.IsNullOrEmpty(x)).ToHashSet();
            var sheets = new FilteredElementCollector(doc).OfClass(typeof(ViewSheet)).Cast<ViewSheet>()
                .Where(s => !s.IsPlaceholder && (only == null || only.Contains(s.SheetNumber))).OrderBy(s => s.SheetNumber).ToList();
            if (sheets.Count == 0) throw new BridgeException(only == null ? "this model has no sheets" : "none of those sheet numbers exist in this model");
            var outSheets = new JsonArray();
            foreach (var sh in sheets)
            {
                var vps = new JsonArray();
                foreach (var vid in sh.GetAllViewports())
                {
                    if (!(doc.GetElement(vid) is Viewport vp) || !(doc.GetElement(vp.ViewId) is View v)) continue;
                    var rec = new JsonObject { ["view_id"] = v.UniqueId, ["view"] = v.Name, ["view_type"] = v.ViewType.ToString(), ["scale"] = v.Scale };
                    var box = vp.GetBoxOutline(); rec["box_mm"] = new JsonArray(R(box.MinimumPoint.X * MM), R(box.MinimumPoint.Y * MM), R(box.MaximumPoint.X * MM), R(box.MaximumPoint.Y * MM));
                    if (!Anchorable.Contains(v.ViewType) || v.IsTemplate) { rec["anchored"] = false; rec["reason"] = $"{v.ViewType} views are not anchored to the model"; vps.Add(rec); continue; }
                    try
                    {
                        var toSheet = vp.GetProjectionToSheetTransform();
                        var regions = new JsonArray();
                        foreach (var twb in v.GetModelToProjectionTransforms())
                        {
                            var sheetToModel = toSheet.Multiply(twb.GetModelToProjectionTransform()).Inverse;
                            regions.Add(new JsonObject { ["sheet_to_model"] = Matrix(sheetToModel) });
                        }
                        rec["anchored"] = regions.Count > 0; rec["regions"] = regions;
                        rec["view_direction"] = new JsonArray(R(v.ViewDirection.X, 6), R(v.ViewDirection.Y, 6), R(v.ViewDirection.Z, 6));
                        if (v is ViewPlan vpn && vpn.GetViewRange() is PlanViewRange rg)
                        {
                            var cutLevel = doc.GetElement(rg.GetLevelId(PlanViewPlane.CutPlane)) as Level;
                            var botLevel = doc.GetElement(rg.GetLevelId(PlanViewPlane.ViewDepthPlane)) as Level;
                            if (cutLevel != null) rec["cut_plane_mm"] = R((cutLevel.Elevation + rg.GetOffset(PlanViewPlane.CutPlane)) * MM);
                            if (botLevel != null) rec["depth_bottom_mm"] = R((botLevel.Elevation + rg.GetOffset(PlanViewPlane.ViewDepthPlane)) * MM);
                            if (vpn.GenLevel != null) rec["level"] = vpn.GenLevel.Name;
                        }
                        if (regions.Count > 1) w.Add($"{sh.SheetNumber} / {v.Name}: split crop region, {regions.Count} transforms");
                    }
                    catch (Exception e) { rec["anchored"] = false; rec["reason"] = e.Message; }
                    vps.Add(rec);
                }
                var tb = new FilteredElementCollector(doc, sh.Id).OfCategory(BuiltInCategory.OST_TitleBlocks).FirstElement();
                var bb = tb?.get_BoundingBox(sh);
                outSheets.Add(new JsonObject
                {
                    ["number"] = sh.SheetNumber, ["name"] = sh.Name, ["unique_id"] = sh.UniqueId,
                    ["revision"] = sh.get_Parameter(BuiltInParameter.SHEET_CURRENT_REVISION)?.AsString() ?? "",
                    ["size_mm"] = bb == null ? null : new JsonArray(R((bb.Max.X - bb.Min.X) * MM), R((bb.Max.Y - bb.Min.Y) * MM)),
                    ["origin_mm"] = bb == null ? null : new JsonArray(R(bb.Min.X * MM), R(bb.Min.Y * MM)),
                    ["viewports"] = vps,
                });
            }
            extra["value"] = new JsonObject { ["kind"] = "sheets", ["model"] = doc.Title, ["sheets"] = outSheets };
            return null;
        }

        // paper mm -> model mm: the linear part is unchanged (both sides scale by 304.8), the translation goes to mm
        static JsonArray Matrix(Transform t) => new JsonArray(
            R(t.BasisX.X, 9), R(t.BasisX.Y, 9), R(t.BasisX.Z, 9), 0,
            R(t.BasisY.X, 9), R(t.BasisY.Y, 9), R(t.BasisY.Z, 9), 0,
            R(t.BasisZ.X, 9), R(t.BasisZ.Y, 9), R(t.BasisZ.Z, 9), 0,
            R(t.Origin.X * MM, 3), R(t.Origin.Y * MM, 3), R(t.Origin.Z * MM, 3), 1);
        static JsonNode R(double v, int d = 2) => JsonValue.Create(Math.Round(v, d));
    }
}

using System;
using System.Collections.Generic;
using System.Linq;
using System.Text.Json.Nodes;
using Autodesk.Revit.DB;

namespace BIMja.Bridge
{
    /// <summary>Views (plans, sections, elevations, 3D, drafting, legends, schedules) and sheets.</summary>
    internal static class Views
    {
        static ViewFamilyType Vft(Document doc, ViewFamily f) =>
            new FilteredElementCollector(doc).OfClass(typeof(ViewFamilyType)).Cast<ViewFamilyType>().FirstOrDefault(v => v.ViewFamily == f)
            ?? throw new BridgeException($"the project has no {f} view type");

        public static Element Create(Document doc, JsonObject op, List<string> w)
        {
            var kind = J.Str(op, "kind"); var name = J.Str(op, "name");
            var existing = Ids.Find(doc, J.Str(op, "bimja_id"));
            if (existing is View old)
            {
                // views are replaced when sent again (sheets keep their place through the viewport, which is re-placed)
                Ids.Forget(doc, old.Id); doc.Delete(old.Id);
            }
            View v;
            switch (kind)
            {
                case "floor_plan": v = ViewPlan.Create(doc, Vft(doc, ViewFamily.FloorPlan).Id, Elements.LevelFor(doc, op).Id); break;
                case "ceiling_plan": v = ViewPlan.Create(doc, Vft(doc, ViewFamily.CeilingPlan).Id, Elements.LevelFor(doc, op).Id); break;
                case "structural_plan": v = ViewPlan.Create(doc, Vft(doc, ViewFamily.StructuralPlan).Id, Elements.LevelFor(doc, op).Id); break;
                case "area_plan":
                    {
                        var scheme = new FilteredElementCollector(doc).OfClass(typeof(AreaScheme)).FirstElementId();
                        if (scheme == null || scheme == ElementId.InvalidElementId) throw new BridgeException("the project has no area scheme");
                        v = ViewPlan.CreateAreaPlan(doc, scheme, Elements.LevelFor(doc, op).Id); break;
                    }
                case "section":
                    {
                        var box = J.Obj(op, "box"); var min = J.P(box, "min"); var max = J.P(box, "max");
                        var dir = J.P(op, "direction").Normalize();
                        var up = XYZ.BasisZ; var right = up.CrossProduct(dir).Normalize(); if (right.IsZeroLength()) right = XYZ.BasisX;
                        var mid = (min + max) / 2; var half = (max - min) / 2;
                        var t = Transform.Identity; t.Origin = mid; t.BasisX = right; t.BasisY = up; t.BasisZ = dir;
                        double hw = Math.Abs(half.X * right.X) + Math.Abs(half.Y * right.Y), hh = Math.Abs(half.Z), hd = Math.Abs(half.X * dir.X) + Math.Abs(half.Y * dir.Y);
                        var bb = new BoundingBoxXYZ { Transform = t, Min = new XYZ(-hw, -hh, -Math.Max(hd, 0.5)), Max = new XYZ(hw, hh, Math.Max(hd, 0.5)) };
                        v = ViewSection.CreateSection(doc, Vft(doc, ViewFamily.Section).Id, bb); break;
                    }
                case "elevation":
                    {
                        var plan = new FilteredElementCollector(doc).OfClass(typeof(ViewPlan)).Cast<ViewPlan>().FirstOrDefault(p => !p.IsTemplate && p.ViewType == ViewType.FloorPlan) ?? throw new BridgeException("an elevation needs a floor plan to sit in; make one first");
                        var marker = ElevationMarker.CreateElevationMarker(doc, Vft(doc, ViewFamily.Elevation).Id, J.P(op, "at"), (int)(J.Num(op, "scale") ?? 100));
                        var dir = J.P(op, "direction"); var ang = Math.Atan2(dir.Y, dir.X);
                        int idx = (int)Math.Round(((ang + Math.PI * 2.5) % (Math.PI * 2)) / (Math.PI / 2)) % 4; // which of the four marker arrows faces that way
                        v = marker.CreateElevation(doc, plan.Id, idx); break;
                    }
                case "3d":
                    {
                        var v3 = View3D.CreateIsometric(doc, Vft(doc, ViewFamily.ThreeDimensional).Id);
                        var box = J.Obj(op, "box"); if (box != null) { v3.IsSectionBoxActive = true; v3.SetSectionBox(new BoundingBoxXYZ { Min = J.P(box, "min"), Max = J.P(box, "max") }); }
                        v = v3; break;
                    }
                case "drafting": v = ViewDrafting.Create(doc, Vft(doc, ViewFamily.Drafting).Id); break;
                case "legend":
                    {
                        var legend = new FilteredElementCollector(doc).OfClass(typeof(View)).Cast<View>().FirstOrDefault(x => x.ViewType == ViewType.Legend && !x.IsTemplate)
                            ?? throw new BridgeException("Revit can only make a legend by copying one: add one legend to the project (View → Legends) once");
                        v = (View)doc.GetElement(legend.Duplicate(ViewDuplicateOption.Duplicate)); break;
                    }
                case "schedule": v = Schedule(doc, J.Obj(op, "schedule"), w); break;
                default: throw new BridgeException($"unknown view kind {kind}");
            }
            if (name != null) { try { v.Name = name; } catch { v.Name = $"{name} ({DateTime.Now:HHmmss})"; w.Add($"a view named {name} already exists"); } }
            var scale = J.Num(op, "scale"); if (scale != null && kind != "schedule" && kind != "legend") try { v.Scale = (int)scale.Value; } catch { w.Add("this view's scale cannot be set"); }
            var dl = J.Str(op, "detail_level"); if (dl != null) try { v.DetailLevel = dl == "coarse" ? ViewDetailLevel.Coarse : dl == "fine" ? ViewDetailLevel.Fine : ViewDetailLevel.Medium; } catch { }
            var tpl = J.Str(op, "template");
            if (tpl != null)
            {
                var t = new FilteredElementCollector(doc).OfClass(typeof(View)).Cast<View>().FirstOrDefault(x => x.IsTemplate && x.Name == tpl);
                if (t != null) v.ViewTemplateId = t.Id; else w.Add($"no view template named {tpl}");
            }
            foreach (var c in J.Arr(op, "hide_categories") ?? new JsonArray())
            {
                var id = new ElementId(Types.Bic(c.GetValue<string>()));
                if (v.CanCategoryBeHidden(id)) v.SetCategoryHidden(id, true);
            }
            foreach (var f in (J.Arr(op, "filters") ?? new JsonArray()).OfType<JsonObject>()) Filter(doc, v, f, w);
            Ids.Set(v, J.Str(op, "bimja_id")); // so sheets can place it and a resend replaces it
            return v;
        }

        static ViewSchedule Schedule(Document doc, JsonObject s, List<string> w)
        {
            var vs = ViewSchedule.CreateSchedule(doc, new ElementId(Types.Bic(J.Str(s, "category"))));
            var def = vs.Definition; var fields = def.GetSchedulableFields();
            var added = new Dictionary<string, ScheduleField>();
            foreach (var f in (J.Arr(s, "fields") ?? new JsonArray()).Select(x => x.GetValue<string>()))
            {
                var sf = fields.FirstOrDefault(x => x.GetName(doc) == f);
                if (sf == null) { w.Add($"schedule field {f} is not available for this category"); continue; }
                added[f] = def.AddField(sf);
            }
            foreach (var f in (J.Arr(s, "sort") ?? new JsonArray()).Select(x => x.GetValue<string>()))
                if (added.TryGetValue(f, out var fld)) def.AddSortGroupField(new ScheduleSortGroupField(fld.FieldId));
            var flt = J.Obj(s, "filter");
            if (flt != null && added.TryGetValue(J.Str(flt, "field") ?? "", out var ff)) def.AddFilter(new ScheduleFilter(ff.FieldId, ScheduleFilterType.Equal, J.Str(flt, "equals") ?? ""));
            return vs;
        }

        static void Filter(Document doc, View v, JsonObject f, List<string> w)
        {
            var cats = (J.Arr(f, "categories") ?? new JsonArray()).Select(c => new ElementId(Types.Bic(c.GetValue<string>()))).ToList();
            if (cats.Count == 0) { w.Add($"filter {J.Str(f, "name")} needs categories"); return; }
            var pname = J.Str(f, "parameter");
            var pid = ParameterFilterUtilities.GetFilterableParametersInCommon(doc, cats).FirstOrDefault(id => ParamName(doc, id) == pname);
            if (pid == null || pid == ElementId.InvalidElementId) { w.Add($"filter {J.Str(f, "name")}: {pname} cannot be filtered on for those categories"); return; }
            var rule = ParameterFilterRuleFactory.CreateEqualsRule(pid, J.Str(f, "equals") ?? "");
            var name = J.Str(f, "name");
            var pfe = new FilteredElementCollector(doc).OfClass(typeof(ParameterFilterElement)).Cast<ParameterFilterElement>().FirstOrDefault(x => x.Name == name)
                ?? ParameterFilterElement.Create(doc, name, cats, new ElementParameterFilter(rule));
            if (!v.GetFilters().Contains(pfe.Id)) v.AddFilter(pfe.Id);
            if (J.Bool(f, "hide")) v.SetFilterVisibility(pfe.Id, false);
            var col = J.Str(f, "color");
            if (col != null && col.Length == 7 && col[0] == '#')
            {
                var c = new Color(Convert.ToByte(col.Substring(1, 2), 16), Convert.ToByte(col.Substring(3, 2), 16), Convert.ToByte(col.Substring(5, 2), 16));
                var ogs = new OverrideGraphicSettings().SetProjectionLineColor(c).SetCutLineColor(c);
                v.SetFilterOverrides(pfe.Id, ogs);
            }
        }

        static string ParamName(Document doc, ElementId id) => id.Value < 0 ? LabelUtils.GetLabelFor((BuiltInParameter)id.Value) : doc.GetElement(id)?.Name;

        public static Element Sheet(Document doc, JsonObject op, List<string> w)
        {
            var number = J.Str(op, "number"); var name = J.Str(op, "name");
            var sheet = Ids.Find(doc, J.Str(op, "bimja_id")) as ViewSheet
                ?? new FilteredElementCollector(doc).OfClass(typeof(ViewSheet)).Cast<ViewSheet>().FirstOrDefault(s => s.SheetNumber == number);
            if (sheet == null)
            {
                var tbName = J.Str(op, "titleblock");
                var tbs = new FilteredElementCollector(doc).OfClass(typeof(FamilySymbol)).OfCategory(BuiltInCategory.OST_TitleBlocks).Cast<FamilySymbol>().ToList();
                var tb = tbs.FirstOrDefault(t => t.Name == tbName || t.FamilyName == tbName) ?? tbs.FirstOrDefault();
                if (tbName != null && (tb == null || (tb.Name != tbName && tb.FamilyName != tbName))) w.Add($"no titleblock named {tbName}; used {tb?.Name ?? "none"}");
                sheet = ViewSheet.Create(doc, tb?.Id ?? ElementId.InvalidElementId);
            }
            sheet.SheetNumber = number; sheet.Name = name;
            foreach (var v in (J.Arr(op, "views") ?? new JsonArray()).OfType<JsonObject>())
            {
                var view = Ids.Find(doc, J.Str(v, "view")) as View; var at = J.P(v, "at");
                if (view == null) { w.Add($"view {J.Str(v, "view")} is not in Revit"); continue; }
                if (!Viewport.CanAddViewToSheet(doc, sheet.Id, view.Id)) { w.Add($"view {view.Name} is already on a sheet"); continue; }
                Viewport.Create(doc, sheet.Id, view.Id, at);
            }
            foreach (var v in (J.Arr(op, "schedules") ?? new JsonArray()).OfType<JsonObject>())
            {
                var view = Ids.Find(doc, J.Str(v, "view")) as ViewSchedule;
                if (view == null) { w.Add($"schedule {J.Str(v, "view")} is not in Revit"); continue; }
                ScheduleSheetInstance.Create(doc, sheet.Id, view.Id, J.P(v, "at"));
            }
            var rev = J.Obj(op, "revision");
            if (rev != null)
            {
                var r = Revision.Create(doc); r.Description = J.Str(rev, "description") ?? ""; r.RevisionDate = J.Str(rev, "date") ?? "";
                var ids = sheet.GetAdditionalRevisionIds(); ids.Add(r.Id); sheet.SetAdditionalRevisionIds(ids);
            }
            if (J.Obj(op, "params") is JsonObject ps) Params.SetMany(sheet, ps, w);
            Ids.Set(sheet, J.Str(op, "bimja_id"));
            return sheet;
        }
    }
}

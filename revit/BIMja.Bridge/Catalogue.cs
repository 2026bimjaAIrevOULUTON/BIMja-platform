using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Reflection;
using System.Text.Json.Nodes;
using Autodesk.Revit.ApplicationServices;
using Autodesk.Revit.DB;

namespace BIMja.Bridge
{
    /// <summary>
    /// Scans this Revit install so BIMja validates against what it can really do: every BuiltInCategory present in the
    /// project, whether it can be a DirectShape, whether a family template exists for it, and how many API classes have
    /// static Create methods. Sent to BIMja in the hello message; BIMja merges it over its seed catalogue.
    /// </summary>
    internal static class Catalogue
    {
        public static JsonObject Build(Application app, Document doc)
        {
            var templates = new List<string>();
            try { if (Directory.Exists(app.FamilyTemplatePath)) templates = Directory.EnumerateFiles(app.FamilyTemplatePath, "*.rft", SearchOption.AllDirectories).Select(Path.GetFileNameWithoutExtension).ToList(); } catch { }
            string TemplateFor(string label)
            {
                var hit = templates.FirstOrDefault(t => string.Equals(t, "Metric " + label, StringComparison.OrdinalIgnoreCase) || string.Equals(t, label, StringComparison.OrdinalIgnoreCase))
                       ?? templates.FirstOrDefault(t => string.Equals(t, "Metric " + label.TrimEnd('s'), StringComparison.OrdinalIgnoreCase) || string.Equals(t, label.TrimEnd('s'), StringComparison.OrdinalIgnoreCase));
                return hit == null ? null : hit.StartsWith("Metric ", StringComparison.OrdinalIgnoreCase) ? hit.Substring(7) : hit;
            }

            var cats = new JsonObject();
            foreach (BuiltInCategory bic in Enum.GetValues(typeof(BuiltInCategory)))
            {
                Category c;
                try { c = Category.GetCategory(doc, bic); } catch { continue; }
                if (c == null || c.CategoryType != CategoryType.Model || c.Parent != null) continue;
                var placements = new JsonArray();
                bool ds = false; try { ds = DirectShape.IsValidCategoryId(c.Id, doc); } catch { }
                if (ds) placements.Add("direct_shape");
                var tpl = TemplateFor(c.Name);
                if (tpl != null) placements.Add("point");
                if (placements.Count == 0) continue;
                var o = new JsonObject { ["label"] = c.Name, ["placements"] = placements, ["loadable"] = tpl != null, ["direct_shape"] = ds };
                if (tpl != null) o["template"] = tpl;
                cats[bic.ToString()] = o;
            }

            var calls = new JsonObject();
            foreach (var kv in Calls.Routes) calls[kv.Key] = new JsonObject { ["route"] = kv.Value };

            int creators = 0;
            try { creators = typeof(Wall).Assembly.GetTypes().Count(t => t.IsPublic && t.GetMethods(BindingFlags.Public | BindingFlags.Static).Any(m => m.Name == "Create")); } catch { }

            return new JsonObject
            {
                ["revit"] = $"Revit {app.VersionNumber}",
                ["build"] = app.VersionBuild,
                ["categories"] = cats,
                ["calls"] = calls,
                ["api_classes_with_create"] = creators,
                ["templates"] = templates.Count,
            };
        }
    }
}

using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text.Json.Nodes;
using Autodesk.Revit.ApplicationServices;
using Autodesk.Revit.DB;
using Autodesk.Revit.DB.PointClouds;

namespace BIMja.Bridge
{
    /// <summary>
    /// Point clouds through Revit's own engines: link an Autodesk ReCap .rcp/.rcs (formats only Autodesk software reads),
    /// and sample its points back to BIMja for scan-to-BIM. Points go back in the ack as base64 float32 x,y,z in mm,
    /// in Revit model coordinates (the instance transform applied unless apply_transform is false).
    /// </summary>
    internal static class PointClouds
    {
        public static Element Run(Application app, Document doc, JsonObject op, List<string> w, JsonObject extra)
        {
            switch (J.Str(op, "action"))
            {
                case "link": return Link(doc, op, w);
                case "sample": Sample(doc, op, w, extra); return null;
                default: throw new BridgeException("pointcloud action must be link or sample");
            }
        }

        static Element Link(Document doc, JsonObject op, List<string> w)
        {
            var path = J.Str(op, "path") ?? throw new BridgeException("path is required");
            if (!File.Exists(path)) throw new BridgeException($"{path} does not exist on this PC");
            var ext = Path.GetExtension(path).TrimStart('.').ToLowerInvariant();
            if (ext != "rcp" && ext != "rcs" && ext != "pcg") w.Add($".{ext}: Revit reads .rcp, .rcs (and .pcg) natively; other formats need a third-party engine registered in Revit");
            PointCloudType type;
            try { type = PointCloudType.Create(doc, ext, path); }
            catch (Exception e) { throw new BridgeException($"Revit could not open {Path.GetFileName(path)}: {e.Message}"); }
            var inst = PointCloudInstance.Create(doc, type.Id, Transform.Identity);
            var id = J.Str(op, "bimja_id"); if (!string.IsNullOrEmpty(id)) Ids.Set(inst, id);
            return inst;
        }

        static PointCloudInstance Find(Document doc, JsonObject op)
        {
            var id = J.Str(op, "target");
            if (!string.IsNullOrEmpty(id) && Ids.Find(doc, id) is PointCloudInstance byId) return byId;
            var all = new FilteredElementCollector(doc).OfClass(typeof(PointCloudInstance)).Cast<PointCloudInstance>().ToList();
            if (!string.IsNullOrEmpty(id)) { var byName = all.FirstOrDefault(p => p.Name == id || p.UniqueId == id); if (byName != null) return byName; }
            return all.FirstOrDefault() ?? throw new BridgeException("no point cloud in this Revit model: link one first (action link)");
        }

        static void Sample(Document doc, JsonObject op, List<string> w, JsonObject extra)
        {
            var pc = Find(doc, op);
            int max = (int)Math.Clamp(J.Num(op, "max_points") ?? 300000, 1000, 2000000);
            double spacingFt = J.Ft(Math.Max(1, J.Num(op, "spacing") ?? 20));
            // filter in model coordinates: the instance's bounding box, or a box given in mm
            XYZ min, max3;
            if (J.Obj(op, "box") is JsonObject box && J.P(box, "min") is XYZ bmin && J.P(box, "max") is XYZ bmax) { min = bmin; max3 = bmax; }
            else { var bb = pc.get_BoundingBox(null) ?? throw new BridgeException("the point cloud has no extent"); min = bb.Min; max3 = bb.Max; }
            var planes = new List<Plane>
            {
                Plane.CreateByNormalAndOrigin(XYZ.BasisX, min), Plane.CreateByNormalAndOrigin(-XYZ.BasisX, max3),
                Plane.CreateByNormalAndOrigin(XYZ.BasisY, min), Plane.CreateByNormalAndOrigin(-XYZ.BasisY, max3),
                Plane.CreateByNormalAndOrigin(XYZ.BasisZ, min), Plane.CreateByNormalAndOrigin(-XYZ.BasisZ, max3),
            };
            var filter = PointCloudFilterFactory.CreateMultiPlaneFilter(planes);
            var pts = pc.GetPoints(filter, spacingFt, max);
            var tf = J.Bool(op, "apply_transform", true) ? pc.GetTransform() : Transform.Identity;
            var xyz = new float[pts.Count * 3]; var rgb = new byte[pts.Count * 3]; int n = 0;
            foreach (CloudPoint p in pts)
            {
                var q = tf.OfPoint(new XYZ(p.X, p.Y, p.Z));
                xyz[n * 3] = (float)(q.X * J.MM); xyz[n * 3 + 1] = (float)(q.Y * J.MM); xyz[n * 3 + 2] = (float)(q.Z * J.MM);
                int c = p.Color; rgb[n * 3] = (byte)(c & 0xFF); rgb[n * 3 + 1] = (byte)((c >> 8) & 0xFF); rgb[n * 3 + 2] = (byte)((c >> 16) & 0xFF);
                n++;
            }
            var bytes = new byte[n * 12]; Buffer.BlockCopy(xyz, 0, bytes, 0, n * 12);
            extra["value"] = new JsonObject
            {
                ["kind"] = "points", ["count"] = n, ["name"] = pc.Name, ["units"] = "mm",
                ["points"] = Convert.ToBase64String(bytes), ["colors"] = Convert.ToBase64String(rgb, 0, n * 3),
            };
            if (n >= max) w.Add($"sampled the maximum of {max} points; raise max_points or spacing, or sample a smaller box");
        }
    }
}

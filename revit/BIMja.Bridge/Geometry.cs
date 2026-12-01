using System;
using System.Collections.Generic;
using System.Linq;
using System.Text.Json.Nodes;
using Autodesk.Revit.DB;

namespace BIMja.Bridge
{
    internal static class Geometry
    {
        /// <summary>BIMja mesh {verts: [[x,y,z] mm], faces: [[i,j,k,...]]} → Revit geometry. solid: true builds a closed
        /// solid (for family FreeFormElements) and fails if it can't; false falls back to a mesh (fine for DirectShape).</summary>
        public static IList<GeometryObject> FromMesh(JsonObject mesh, double zOffsetFt, bool solid)
        {
            var verts = (J.Arr(mesh, "verts") ?? throw new BridgeException("mesh.verts is required")).Select(v => { var a = J.Nums(v); return new XYZ(J.Ft(a[0]), J.Ft(a[1]), J.Ft(a.Length > 2 ? a[2] : 0) + zOffsetFt); }).ToList();
            var b = new TessellatedShapeBuilder { Target = solid ? TessellatedShapeBuilderTarget.Solid : TessellatedShapeBuilderTarget.AnyGeometry, Fallback = solid ? TessellatedShapeBuilderFallback.Abort : TessellatedShapeBuilderFallback.Mesh, GraphicsStyleId = ElementId.InvalidElementId };
            b.OpenConnectedFaceSet(solid);
            foreach (var f in J.Arr(mesh, "faces") ?? new JsonArray())
            {
                var idx = (f as JsonArray).Select(i => i.GetValue<int>()).ToList();
                if (idx.Count < 3) continue;
                // split polygons into a triangle fan so every face is planar
                for (int k = 1; k < idx.Count - 1; k++)
                {
                    var tri = new List<XYZ> { verts[idx[0]], verts[idx[k]], verts[idx[k + 1]] };
                    if ((tri[1] - tri[0]).CrossProduct(tri[2] - tri[0]).GetLength() < 1e-9) continue;
                    b.AddFace(new TessellatedFace(tri, ElementId.InvalidElementId));
                }
            }
            b.CloseConnectedFaceSet();
            b.Build();
            var r = b.GetBuildResult();
            if (solid && r.Outcome != TessellatedShapeBuilderOutcome.Solid) throw new BridgeException("the shape is not a closed solid");
            return r.GetGeometricalObjects();
        }

        public static Solid SolidFromMesh(JsonObject mesh)
            => FromMesh(mesh, 0, solid: true).OfType<Solid>().FirstOrDefault() ?? throw new BridgeException("the shape did not make a solid");

        /// <summary>The planar face of an element closest to a point, with a reference usable for hosting.</summary>
        public static PlanarFace NearestFace(Element e, XYZ p)
        {
            var opt = new Options { ComputeReferences = true, DetailLevel = ViewDetailLevel.Fine };
            PlanarFace best = null; double bestD = double.MaxValue;
            foreach (var f in Faces(e.get_Geometry(opt)))
            {
                if (f is not PlanarFace pf || pf.Reference == null) continue;
                var r = pf.Project(p); if (r == null) continue;
                if (r.Distance < bestD) { bestD = r.Distance; best = pf; }
            }
            return best;
        }

        public static IEnumerable<Face> Faces(GeometryElement ge)
        {
            if (ge == null) yield break;
            foreach (var o in ge)
            {
                if (o is Solid s) foreach (Face f in s.Faces) yield return f;
                else if (o is GeometryInstance gi) foreach (var f in Faces(gi.GetInstanceGeometry())) yield return f;
            }
        }

        /// <summary>A closed loop of lines through [[u, v], ...] on a plane (origin, x and y in feet / unit vectors).</summary>
        public static CurveArray Profile(IList<double[]> uv, XYZ origin, XYZ x, XYZ y)
        {
            var pts = uv.Select(q => origin + x * J.Ft(q[0]) + y * J.Ft(q[1])).ToList();
            var clean = new List<XYZ>();
            foreach (var p in pts) if (clean.Count == 0 || clean[^1].DistanceTo(p) > 0.002) clean.Add(p);
            if (clean.Count > 2 && clean[0].DistanceTo(clean[^1]) < 0.002) clean.RemoveAt(clean.Count - 1);
            if (clean.Count < 3) throw new BridgeException("a profile needs at least 3 distinct points");
            var arr = new CurveArray();
            for (int i = 0; i < clean.Count; i++) arr.Append(Line.CreateBound(clean[i], clean[(i + 1) % clean.Count]));
            return arr;
        }
    }
}

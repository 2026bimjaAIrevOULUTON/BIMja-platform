using System;
using System.Collections.Generic;
using System.Linq;
using Autodesk.Revit.DB;
using Autodesk.Revit.DB.ExtensibleStorage;

namespace BIMja.Bridge
{
    /// <summary>
    /// Every Revit element BIMja makes carries its BIMja id in extensible storage, so the next sync updates the same
    /// element instead of making a duplicate, and edits made in Revit can be traced back to BIMja.
    /// </summary>
    internal static class Ids
    {
        static readonly Guid SchemaGuid = new Guid("b1a7e2d4-3c9f-4e8a-9d21-6f0c5a7e3b19");
        const string Field = "BimjaId";
        static Schema _schema;
        // per document: bimja id → element id, and the reverse (needed once an element is deleted)
        static readonly Dictionary<string, Dictionary<string, ElementId>> ByDoc = new();
        static readonly Dictionary<string, Dictionary<ElementId, string>> Reverse = new();

        public static Schema Schema
        {
            get
            {
                if (_schema != null) return _schema;
                _schema = Schema.Lookup(SchemaGuid);
                if (_schema == null)
                {
                    var b = new SchemaBuilder(SchemaGuid);
                    b.SetSchemaName("BIMjaElement");
                    b.SetDocumentation("BIMja id of an element created by the BIMja Bridge");
                    b.SetVendorId("BIMJA");
                    b.SetReadAccessLevel(AccessLevel.Public);
                    b.SetWriteAccessLevel(AccessLevel.Vendor);
                    b.AddSimpleField(Field, typeof(string));
                    _schema = b.Finish();
                }
                return _schema;
            }
        }
        public static Guid Guid => SchemaGuid;

        static string Key(Document doc) => doc.PathName + "|" + doc.Title;

        public static void Set(Element el, string bimjaId)
        {
            if (el == null || string.IsNullOrEmpty(bimjaId)) return;
            var e = new Entity(Schema);
            e.Set(Field, bimjaId);
            el.SetEntity(e);
            Map(el.Document)[bimjaId] = el.Id;
            Rev(el.Document)[el.Id] = bimjaId;
        }

        public static string Get(Element el)
        {
            if (el == null) return null;
            var e = el.GetEntity(Schema);
            return e.IsValid() ? e.Get<string>(Field) : null;
        }

        public static string Deleted(Document doc, ElementId id) => Rev(doc).TryGetValue(id, out var b) ? b : null;

        public static Element Find(Document doc, string bimjaId)
        {
            if (string.IsNullOrEmpty(bimjaId)) return null;
            if (Map(doc).TryGetValue(bimjaId, out var id))
            {
                var el = doc.GetElement(id);
                if (el != null && el.IsValidObject && Get(el) == bimjaId) return el;
                Map(doc).Remove(bimjaId);
            }
            // a Revit UniqueId works too
            var byUnique = doc.GetElement(bimjaId);
            if (byUnique != null) return byUnique;
            return null;
        }

        /// <summary>Rebuild the maps from the model (on connect and when a document becomes active).</summary>
        public static int Scan(Document doc)
        {
            var map = Map(doc); var rev = Rev(doc); map.Clear(); rev.Clear();
            var filter = new ExtensibleStorageFilter(SchemaGuid);
            foreach (var el in new FilteredElementCollector(doc).WherePasses(filter))
            {
                var b = Get(el); if (b == null) continue;
                map[b] = el.Id; rev[el.Id] = b;
            }
            foreach (var el in new FilteredElementCollector(doc).WhereElementIsElementType().WherePasses(filter))
            {
                var b = Get(el); if (b == null) continue;
                map[b] = el.Id; rev[el.Id] = b;
            }
            return map.Count;
        }

        public static IEnumerable<KeyValuePair<string, ElementId>> All(Document doc) => Map(doc).ToList();
        public static void Forget(Document doc, ElementId id) { if (Rev(doc).TryGetValue(id, out var b)) { Rev(doc).Remove(id); Map(doc).Remove(b); } }

        static Dictionary<string, ElementId> Map(Document doc) { var k = Key(doc); if (!ByDoc.TryGetValue(k, out var m)) ByDoc[k] = m = new(); return m; }
        static Dictionary<ElementId, string> Rev(Document doc) { var k = Key(doc); if (!Reverse.TryGetValue(k, out var m)) Reverse[k] = m = new(); return m; }
    }
}

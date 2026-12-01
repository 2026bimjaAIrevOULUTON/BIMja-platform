using System;
using System.Linq;
using System.Text.Json.Nodes;
using Autodesk.Revit.DB;
using Autodesk.Revit.DB.Architecture;
using Autodesk.Revit.DB.ExtensibleStorage;

namespace BIMja.Bridge
{
    /// <summary>
    /// Watches elements BIMja made. When someone edits or deletes one by hand in Revit, the change goes back to BIMja,
    /// where it arrives as a proposal (BIMja stays the source of truth: a person decides). BIMja's own transactions are
    /// ignored so nothing echoes.
    /// </summary>
    internal sealed class ChangeUpdater : IUpdater
    {
        readonly UpdaterId _id;
        public ChangeUpdater(AddInId addin) { _id = new UpdaterId(addin, new Guid("4e2b9c71-8a3d-4f6e-b015-7d9a2c3e5f80")); }

        public void Execute(UpdaterData data)
        {
            var bridge = Bridge.Instance; if (bridge == null || bridge.Applying || !bridge.Connected) return;
            var doc = data.GetDocument(); var changes = new JsonArray(); var now = DateTime.UtcNow.ToString("o");
            foreach (var id in data.GetModifiedElementIds())
            {
                var e = doc.GetElement(id); var b = Ids.Get(e); if (b == null) continue;
                var c = new JsonObject { ["bimja_id"] = b, ["kind"] = "modified", ["unique_id"] = e.UniqueId, ["at"] = now, ["category"] = Mirror.Bic(e) };
                if (e.Location is LocationCurve lc && lc.Curve.IsBound) { c["start"] = P(lc.Curve.GetEndPoint(0)); c["end"] = P(lc.Curve.GetEndPoint(1)); }
                else if (e.Location is LocationPoint lp) c["at_point"] = P(lp.Point);
                if (e is Room r) c["name"] = r.Name;
                var mark = e.get_Parameter(BuiltInParameter.ALL_MODEL_MARK)?.AsString(); if (!string.IsNullOrEmpty(mark)) c["mark"] = mark;
                changes.Add(c);
            }
            foreach (var id in data.GetDeletedElementIds())
            {
                var b = Ids.Deleted(doc, id); if (b == null) continue;
                changes.Add(new JsonObject { ["bimja_id"] = b, ["kind"] = "deleted", ["at"] = now });
                Ids.Forget(doc, id);
            }
            if (changes.Count > 0) bridge.Send(new JsonObject { ["type"] = "change", ["changes"] = changes });
        }

        // point locations go to BIMja as "at" in mm, measured from the level (BIMja's convention)
        static JsonArray P(XYZ p) => new JsonArray(J.Mm(p.X), J.Mm(p.Y), J.Mm(p.Z));

        public UpdaterId GetUpdaterId() => _id;
        public ChangePriority GetChangePriority() => ChangePriority.Annotations;
        public string GetUpdaterName() => "BIMja change tracker";
        public string GetAdditionalInformation() => "Sends hand edits of BIMja elements back to BIMja as proposals";

        public void Register()
        {
            if (UpdaterRegistry.IsUpdaterRegistered(_id)) return;
            UpdaterRegistry.RegisterUpdater(this, true);
            UpdaterRegistry.AddTrigger(_id, new ExtensibleStorageFilter(Ids.Guid), Element.GetChangeTypeAny());
            UpdaterRegistry.AddTrigger(_id, new ElementIsElementTypeFilter(true), Element.GetChangeTypeElementDeletion());
        }
        public void Unregister() { if (UpdaterRegistry.IsUpdaterRegistered(_id)) UpdaterRegistry.UnregisterUpdater(_id); }
    }
}

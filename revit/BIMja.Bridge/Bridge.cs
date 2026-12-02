using System;
using System.Collections.Concurrent;
using System.Collections.Generic;
using System.Linq;
using System.Text.Json.Nodes;
using Autodesk.Revit.DB;
using Autodesk.Revit.UI;

namespace BIMja.Bridge
{
    /// <summary>
    /// The bridge: receives BIMja operations over the local WebSocket, queues them, and applies them on Revit's main
    /// thread through an ExternalEvent (the only safe moment to edit a model), one Transaction per operation so one Revit
    /// undo equals one BIMja change. Results go back to BIMja as acks.
    /// </summary>
    internal sealed class Bridge : IExternalEventHandler
    {
        public const int Protocol = 1;
        public static Bridge Instance { get; private set; }

        public static readonly string[] DefaultOrigins = {
            "https://2026bimjaairevouluton.github.io", "http://localhost:5173", "http://127.0.0.1:5173", "http://localhost:4173", "http://localhost:8099",
        };

        readonly ConcurrentQueue<JsonObject> _inbox = new();
        readonly ExternalEvent _event;
        WsServer _server;
        public volatile bool Paused;
        public volatile bool Applying;   // true while BIMja's own transactions run (the updater ignores those changes)
        public string RevitVersion = "Revit";
        public string DocumentTitle = "";
        public JsonObject Catalogue;
        public int Applied, Failed;
        public string LastError;
        public UIApplication UiApp;

        public static void Init(UIControlledApplication app)
        {
            Instance = new Bridge();
            Instance.RevitVersion = $"Revit {app.ControlledApplication.VersionNumber}";
        }
        Bridge() { _event = ExternalEvent.Create(this); }

        public WsServer Server => _server;
        public bool Listening => _server != null;
        public bool Connected => _server?.Connected == true;

        public string Start()
        {
            if (_server != null) return _server.Address;
            var extra = (Environment.GetEnvironmentVariable("BIMJA_ORIGINS") ?? "").Split(new[] { ',', ';', ' ' }, StringSplitOptions.RemoveEmptyEntries);
            int.TryParse(Environment.GetEnvironmentVariable("BIMJA_BRIDGE_PORT"), out var port);
            _server = new WsServer(port, DefaultOrigins.Concat(extra));
            _server.Message += OnMessage;
            _server.ConnectionChanged += on => { if (on) SendHello(); };
            return _server.Address;
        }
        public void Stop() { _server?.Dispose(); _server = null; }

        void SendHello()
        {
            var hello = new JsonObject { ["type"] = "hello", ["protocol"] = Protocol, ["revit"] = RevitVersion, ["document"] = DocumentTitle };
            if (Catalogue != null) hello["catalogue"] = Catalogue.DeepClone();
            Send(hello);
        }
        public void Send(JsonObject m) => _server?.Send(J.Dump(m));

        // Socket thread: parse and queue; Revit work happens in Execute.
        void OnMessage(string text)
        {
            JsonObject m;
            try { m = JsonNode.Parse(text) as JsonObject; } catch { return; }
            if (m == null) return;
            var type = J.Str(m, "type");
            switch (type)
            {
                case "hello": Paused = J.Bool(m, "paused"); SendStatus(); break;
                case "pause": Paused = J.Bool(m, "paused"); SendStatus(); if (!Paused) _event.Raise(); break;
                case "ops": case "mirror": _inbox.Enqueue(m); _event.Raise(); break;
            }
        }
        public void SendStatus() => Send(new JsonObject { ["type"] = "status", ["paused"] = Paused, ["queue"] = _inbox.Count, ["busy"] = Applying });

        public string GetName() => "BIMja Bridge";

        // Revit main thread
        public void Execute(UIApplication app)
        {
            UiApp = app;
            var doc = app.ActiveUIDocument?.Document;
            if (doc == null) { while (_inbox.TryDequeue(out var m0)) if (J.Str(m0, "type") == "ops") Ack(m0, null, "no Revit project is open"); return; }
            DocumentTitle = doc.Title;
            while (!Paused && _inbox.TryDequeue(out var m))
            {
                if (J.Str(m, "type") == "mirror") { Send(Mirror.Build(doc, full: true)); continue; }
                if (doc.IsFamilyDocument) { Ack(m, null, "the active document is a family; open a project to receive BIMja changes"); continue; }
                var results = new JsonArray();
                foreach (var node in J.Arr(m, "ops") ?? new JsonArray())
                {
                    if (node is not JsonObject op) continue;
                    if (Paused) { results.Add(J.Result((long)(J.Num(op, "seq") ?? 0), false, J.Str(op, "bimja_id"), error: "paused in BIMja; send again after resuming")); continue; }
                    results.Add(ApplyOne(app, doc, op));
                }
                Send(new JsonObject { ["type"] = "ack", ["batch"] = J.Str(m, "batch"), ["results"] = results });
                Send(Mirror.Build(doc, full: false));
            }
            SendStatus();
        }

        void Ack(JsonObject m, JsonArray results, string error)
        {
            results ??= new JsonArray(((J.Arr(m, "ops")) ?? new JsonArray()).OfType<JsonObject>().Select(o => (JsonNode)J.Result((long)(J.Num(o, "seq") ?? 0), false, J.Str(o, "bimja_id"), error: error)).ToArray());
            Send(new JsonObject { ["type"] = "ack", ["batch"] = J.Str(m, "batch"), ["results"] = results });
        }

        JsonObject ApplyOne(UIApplication app, Document doc, JsonObject op)
        {
            long seq = (long)(J.Num(op, "seq") ?? 0); var kind = J.Str(op, "op"); var bimjaId = J.Str(op, "bimja_id");
            var warnings = new List<string>();
            Applying = true;
            try
            {
                // operations that manage their own documents or must run outside a transaction
                if (kind == "build_family") { var fam = Families.Build(app.Application, doc, op, warnings); Applied++; return J.Result(seq, true, bimjaId, fam, warnings: warnings); }
                if (kind == "call" && J.Str(op, "name") == "save") { Calls.Save(doc, op); Applied++; return J.Result(seq, true); }
                if (kind == "api" && J.Obj(J.Obj(op, "scope"), "stairs") is JsonObject st)
                {
                    var extraS = new JsonObject(); var made = Api.RunStairs(app.Application, doc, op, st, warnings, extraS); Applied++;
                    var rs = J.Result(seq, true, bimjaId, made, warnings: warnings); if (extraS["value"] != null) rs["value"] = extraS["value"].DeepClone(); return rs;
                }

                using var t = new Transaction(doc, $"BIMja: {Describe(op)}");
                var opts = t.GetFailureHandlingOptions();
                opts.SetFailuresPreprocessor(new Failures(warnings));
                opts.SetClearAfterRollback(true);
                t.SetFailureHandlingOptions(opts);
                t.Start();
                Element el; var extra = new JsonObject();
                try { el = kind == "api" ? Api.Run(app.Application, doc, op, warnings, extra) : kind == "pointcloud" ? PointClouds.Run(app.Application, doc, op, warnings, extra) : kind == "sheets" ? Sheets.Export(doc, op, warnings, extra) : Dispatch(app, doc, op, warnings); }
                catch { t.RollBack(); throw; }
                var status = t.Commit();
                if (status != TransactionStatus.Committed) throw new BridgeException("Revit rolled the change back: " + (warnings.LastOrDefault() ?? status.ToString()));
                Applied++;
                var res = J.Result(seq, true, bimjaId, el != null && el.IsValidObject ? el : null, warnings: warnings);
                if (extra["value"] != null) res["value"] = extra["value"].DeepClone();
                return res;
            }
            catch (Exception e)
            {
                Failed++; LastError = e.Message;
                return J.Result(seq, false, bimjaId, error: e is BridgeException ? e.Message : $"{e.GetType().Name}: {e.Message}", warnings: warnings);
            }
            finally { Applying = false; }
        }

        static Element Dispatch(UIApplication app, Document doc, JsonObject op, List<string> warnings)
        {
            switch (J.Str(op, "op"))
            {
                case "upsert": return Elements.Upsert(doc, op, warnings);
                case "modify": return Elements.Modify(doc, op, warnings);
                case "param": return Params.Apply(app.Application, doc, op, warnings);
                case "family": return Families.Action(doc, op, warnings);
                case "view": return Views.Create(doc, op, warnings);
                case "sheet": return Views.Sheet(doc, op, warnings);
                case "system": return Mep.System(doc, op, warnings);
                case "call": return Calls.Run(app.Application, doc, op, warnings);
                default: throw new BridgeException($"unknown operation {J.Str(op, "op")}");
            }
        }

        static string Describe(JsonObject op)
        {
            var k = J.Str(op, "op"); var id = J.Str(op, "bimja_id"); var name = J.Str(op, "name");
            return (k == "upsert" ? "" : k + " ") + (name ?? id ?? J.Str(op, "operation") ?? "");
        }
    }

    /// <summary>Collects Revit warnings for the ack and lets warnings pass; errors roll the transaction back.</summary>
    internal sealed class Failures : IFailuresPreprocessor
    {
        readonly List<string> _out;
        public Failures(List<string> output) { _out = output; }
        public FailureProcessingResult PreprocessFailures(FailuresAccessor a)
        {
            bool error = false;
            foreach (var f in a.GetFailureMessages())
            {
                _out.Add(f.GetDescriptionText());
                if (f.GetSeverity() == FailureSeverity.Warning) a.DeleteWarning(f);
                else error = true;
            }
            return error ? FailureProcessingResult.ProceedWithRollBack : FailureProcessingResult.Continue;
        }
    }
}

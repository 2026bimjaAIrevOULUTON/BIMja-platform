using System;
using System.Linq;
using System.Text.Json.Nodes;
using System.Threading;
using BIMja.Bridge;

// Prints the pairing address, then behaves like the add-in: hello on connect, an ack (ok, with a fake UniqueId) for
// every operation, a mirror after each batch, and one hand edit from "Revit" (a change message) after the first batch.
var server = new WsServer(0, new[] { "http://localhost:5173" });
int unique = 1000; bool changed = false;
void Send(JsonObject o) => server.Send(o.ToJsonString());
server.ConnectionChanged += on => { if (on) Send(new JsonObject { ["type"] = "hello", ["protocol"] = 1, ["revit"] = "Revit 2025 (harness)", ["document"] = "Harness.rvt",
    ["catalogue"] = new JsonObject { ["categories"] = new JsonObject { ["OST_Furniture"] = new JsonObject { ["label"] = "Furniture", ["placements"] = new JsonArray("point", "direct_shape"), ["loadable"] = true } }, ["calls"] = new JsonObject { ["harness_call"] = new JsonObject { ["route"] = "harness" } } } }); };
server.Message += text =>
{
    var m = JsonNode.Parse(text) as JsonObject; var type = (string)m["type"];
    Console.Error.WriteLine($"<- {type}");
    if (type == "ops")
    {
        var results = new JsonArray(); var mirror = new JsonArray(); string wall = null;
        foreach (var op in m["ops"].AsArray().OfType<JsonObject>())
        {
            var id = (string)op["bimja_id"]; var bad = (string)op["category"] == "OST_Roofs";
            var r = new JsonObject { ["seq"] = (long)op["seq"], ["ok"] = !bad, ["bimja_id"] = id };
            if (bad) r["error"] = "harness: roofs fail on purpose"; else r["unique_id"] = $"u-{unique++}";
            if (!bad && (string)op["op"] == "api") r["value"] = new JsonArray(op["steps"].AsArray().Select(x => (JsonNode)JsonValue.Create((string)x["call"] ?? (string)x["get"] ?? (string)x["new"])).ToArray());
            results.Add(r);
            if (id != null && !bad) mirror.Add(new JsonObject { ["unique_id"] = r["unique_id"]?.ToString(), ["bimja_id"] = id, ["category"] = (string)op["category"] ?? (string)op["op"], ["name"] = (string)op["name"] ?? id });
            if ((string)op["category"] == "OST_Walls" && wall == null) wall = id;
        }
        Send(new JsonObject { ["type"] = "ack", ["batch"] = (string)m["batch"], ["results"] = results });
        Send(new JsonObject { ["type"] = "mirror", ["document"] = "Harness.rvt", ["elements"] = mirror });
        if (!changed && wall != null) { changed = true; Send(new JsonObject { ["type"] = "change", ["changes"] = new JsonArray(new JsonObject { ["bimja_id"] = wall, ["kind"] = "modified", ["start"] = new JsonArray(0, 0, 0), ["end"] = new JsonArray(7777, 0, 0), ["at"] = DateTime.UtcNow.ToString("o") }) }); }
    }
    if (type == "mirror") Send(new JsonObject { ["type"] = "mirror", ["document"] = "Harness.rvt", ["elements"] = new JsonArray() });
};
Console.WriteLine(server.Address);
Console.Out.Flush();
Thread.Sleep(Timeout.Infinite);

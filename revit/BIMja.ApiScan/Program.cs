using System.Reflection;
using System.Text.Json;
using System.Text.Json.Nodes;

// Scan every public type in Autodesk.Revit.DB* of each Revit version's reference assembly: static and instance methods,
// constructors and properties (get/set), with parameter names and types. Members are merged across versions with the
// list of versions that have them.
var output = args.Length > 0 ? args[0] : "api-catalogue.json";
var nuget = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.UserProfile), ".nuget", "packages", "nice3point.revit.api.revitapi");
var dotnetRoot = Path.GetDirectoryName(Path.GetDirectoryName(typeof(object).Assembly.Location)); // .../shared/Microsoft.NETCore.App
var types = new SortedDictionary<string, JsonObject>(StringComparer.Ordinal);
var versionsSeen = new List<int>();

foreach (var dir in Directory.GetDirectories(nuget).OrderBy(d => d))
{
    var dll = Directory.GetFiles(dir, "RevitAPI.dll", SearchOption.AllDirectories).FirstOrDefault(); if (dll == null) continue;
    int ver = int.Parse(Path.GetFileName(dir).Split('.')[0]); versionsSeen.Add(ver);
    var tfm = Path.GetFileName(Path.GetDirectoryName(dll)); // net8.0-windows7.0 / net10.0-windows7.0
    var major = tfm.StartsWith("net10") ? "10." : "8.";
    var fw = Directory.GetDirectories(dotnetRoot).Where(d => Path.GetFileName(d).StartsWith(major)).OrderBy(d => d).LastOrDefault()
             ?? Path.GetDirectoryName(typeof(object).Assembly.Location);
    var paths = Directory.GetFiles(fw, "*.dll").Append(dll).ToList();
    using var mlc = new MetadataLoadContext(new PathAssemblyResolver(paths));
    var asm = mlc.LoadFromAssemblyPath(dll);
    Type[] all; try { all = asm.GetTypes(); } catch (ReflectionTypeLoadException e) { all = e.Types.Where(t => t != null).ToArray(); }
    int n = 0;
    foreach (var t in all)
    {
        if (!t.IsPublic && !t.IsNestedPublic) continue;
        if (t.Namespace == null || !t.Namespace.StartsWith("Autodesk.Revit.DB") && !t.Namespace.StartsWith("Autodesk.Revit.Creation")) continue;
        var key = Short(t);
        if (!types.TryGetValue(key, out var to))
        {
            to = new JsonObject { ["ns"] = t.Namespace.Replace("Autodesk.Revit.", ""), ["kind"] = t.IsEnum ? "enum" : t.IsInterface ? "interface" : t.IsValueType ? "struct" : "class", ["members"] = new JsonObject() };
            try { if (t.BaseType != null && t.BaseType.Namespace?.StartsWith("Autodesk") == true) to["base"] = Short(t.BaseType); } catch { }
            types[key] = to;
        }
        var members = (JsonObject)to["members"];
        void Add(string sig, Func<JsonObject> make)
        {
            if (members[sig] is JsonObject m) { ((JsonArray)m["v"]).Add(ver); return; }
            var o = make(); o["v"] = new JsonArray(ver); members[sig] = o; n++;
        }
        if (t.IsEnum)
        {
            foreach (var f in t.GetFields(BindingFlags.Public | BindingFlags.Static)) Add(f.Name, () => new JsonObject { ["k"] = "value" });
            continue;
        }
        const BindingFlags F = BindingFlags.Public | BindingFlags.Static | BindingFlags.Instance | BindingFlags.DeclaredOnly;
        foreach (var c in Safe(() => t.GetConstructors(BindingFlags.Public | BindingFlags.Instance)))
        {
            var ps = Params(() => c.GetParameters()); if (ps == null) continue;
            Add($"ctor({string.Join(",", ps.Select(p => p[1]))})", () => new JsonObject { ["k"] = "ctor", ["p"] = Json(ps) });
        }
        foreach (var m in Safe(() => t.GetMethods(F)))
        {
            if (m.IsSpecialName || m.IsGenericMethodDefinition) continue;
            if (IsObsolete(m)) continue;
            var ps = Params(() => m.GetParameters()); if (ps == null) continue;
            string ret; try { ret = Name(m.ReturnType); } catch { ret = "?"; }
            Add($"{m.Name}({string.Join(",", ps.Select(p => p[1]))})", () => new JsonObject { ["k"] = m.IsStatic ? "static" : "method", ["m"] = m.Name, ["p"] = Json(ps), ["r"] = ret });
        }
        foreach (var p in Safe(() => t.GetProperties(F)))
        {
            try { if (p.GetIndexParameters().Length > 0 || IsObsolete(p)) continue; } catch { continue; }
            string pt; try { pt = Name(p.PropertyType); } catch { pt = "?"; }
            var get = p.GetMethod?.IsPublic == true; var set = p.SetMethod?.IsPublic == true;
            bool st; try { st = (p.GetMethod ?? p.SetMethod).IsStatic; } catch { continue; }
            Add(p.Name, () => new JsonObject { ["k"] = "prop", ["m"] = p.Name, ["r"] = pt, ["get"] = get, ["set"] = set, ["static"] = st });
        }
    }
    Console.Error.WriteLine($"Revit {ver}: {all.Length} types, {n} new members");
}

// collapse "all versions" to nothing to keep the file small
foreach (var to in types.Values) foreach (var kv in (JsonObject)to["members"]) { var v = (JsonArray)kv.Value["v"]; if (v.Count == versionsSeen.Count) ((JsonObject)kv.Value).Remove("v"); }
var root = new JsonObject { ["versions"] = new JsonArray(versionsSeen.Select(v => (JsonNode)v).ToArray()), ["generated_by"] = "revit/BIMja.ApiScan from RevitAPI.dll reference assemblies", ["types"] = new JsonObject() };
foreach (var kv in types) if (((JsonObject)kv.Value["members"]).Count > 0) ((JsonObject)root["types"])[kv.Key] = kv.Value;
var json = root.ToJsonString();
// a .js output is an ES module so browsers (lazy chunk) and Node load it the same way
File.WriteAllText(output, output.EndsWith(".js") ? "// Generated by revit/BIMja.ApiScan from Revit's API reference assemblies. Do not edit.\nexport default " + json + ";\n" : json);
var count = ((JsonObject)root["types"]).Sum(kv => ((JsonObject)kv.Value["members"]).Count);
Console.Error.WriteLine($"wrote {output}: {((JsonObject)root["types"]).Count} types, {count} members, {new FileInfo(output).Length / 1024} KB");

static string Short(Type t) { var ns = t.Namespace ?? ""; var pre = ns == "Autodesk.Revit.DB" ? "" : ns.Replace("Autodesk.Revit.DB.", "").Replace("Autodesk.Revit.", "") + "."; return pre + (t.IsNested ? Short(t.DeclaringType).Split('.').Last() + "+" : "") + t.Name; }
static string Name(Type t)
{
    if (t.IsByRef) return Name(t.GetElementType()) + "&";
    if (t.IsArray) return Name(t.GetElementType()) + "[]";
    if (t.IsGenericType) return t.Name.Split('`')[0] + "<" + string.Join(",", t.GetGenericArguments().Select(Name)) + ">";
    if (t.Namespace != null && t.Namespace.StartsWith("Autodesk.Revit")) return Short(t);
    return t.Name switch { "Double" => "double", "Int32" => "int", "Int64" => "long", "Boolean" => "bool", "String" => "string", "Void" => "void", _ => t.Name };
}
static List<string[]> Params(Func<ParameterInfo[]> get) { try { return get().Select(p => new[] { p.Name, Name(p.ParameterType) + (p.IsOut ? "!out" : "") }).ToList(); } catch { return null; } }
static JsonArray Json(List<string[]> ps) => new JsonArray(ps.Select(p => (JsonNode)new JsonArray(p[0], p[1])).ToArray());
static bool IsObsolete(MemberInfo m) { try { return m.GetCustomAttributesData().Any(a => a.AttributeType.Name == "ObsoleteAttribute"); } catch { return false; } }
static T[] Safe<T>(Func<T[]> f) { try { return f(); } catch { return Array.Empty<T>(); } }

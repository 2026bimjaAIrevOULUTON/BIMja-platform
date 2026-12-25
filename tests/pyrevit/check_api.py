# -*- coding: utf-8 -*-
"""Every Revit API name the pyRevit extension uses must exist in Revit 2025, 2026 and 2027.
Reads the scanned API list (JSON on stdin) and the extension's source; needs no Revit. Python 3."""
import ast
import json
import pathlib
import sys

api = json.load(sys.stdin)["types"]
lib = pathlib.Path(__file__).resolve().parents[2] / "revit/pyrevit/Handover.extension/lib/handover"
ROOT = {"DB": "", "Structure": "Structure.", "ES": "ExtensibleStorage."}
# members of .NET and Python objects, of the extension's own objects and of Application (which the scan does not cover)
OTHER = set("""Add IsValid GetEntity append pop map find same put note made updated unchanged failed problems id title data doc schema notes get items split strip
 replace lower join path sum Guid String add basename exists normcase radians sqrt __name__ __get__ Rollback run_task verify element view sheet tags coordinates link project_info
 deviation xyz ft Ids Documents VersionNumber NewProjectDocument OpenDocumentFile new_receipt write_receipt Record""".split())


names = {k: {} for k in api}  # type -> member -> the versions each of its overloads exists in
for k, t in api.items():
    for key, m in t["members"].items():
        names[k].setdefault(key.split("(")[0].split("<")[0], []).append(m.get("v") or [2025, 2026, 2027])


def member(name, m):
    while name in api:
        if m in names[name]:
            return names[name][m]
        name = api[name].get("base")
    return None


everything = {m for t in names.values() for m in t} | {"get_Parameter"}  # Element.Parameter[...], as pyRevit calls it
bad, used = [], set()
for f in sorted(lib.glob("*.py")):
    if f.name == "pack.py":
        continue
    tree = ast.parse(f.read_text(encoding="utf-8"))
    for n in ast.walk(tree):
        if not isinstance(n, ast.Attribute):
            continue
        chain, x = [n.attr], n.value
        while isinstance(x, ast.Attribute):
            chain.insert(0, x.attr)
            x = x.value
        where = "%s:%d" % (f.name, n.lineno)
        if isinstance(x, ast.Name) and x.id in ROOT:
            typ = ROOT[x.id] + chain[0]
            used.add(typ)
            if typ not in api:
                bad.append("%s %s is not a Revit type" % (where, typ))
            elif len(chain) > 1 and chain[1] not in ("__get__",) and not member(typ, chain[1]):
                bad.append("%s %s.%s does not exist" % (where, typ, chain[1]))
            elif len(chain) > 1:
                used.add(typ + "." + chain[1])
        elif n.attr not in everything and n.attr not in OTHER:
            bad.append("%s .%s is not a member of any Revit type" % (where, n.attr))
for name in sorted(used):  # and in every version, not only one of them
    typ, _, m = name.rpartition(".")
    versions = api[name].get("v") or [2025, 2026, 2027] if name in api else sorted({v for o in member(typ, m) for v in o})
    if versions != [2025, 2026, 2027]:
        bad.append("%s exists only in Revit %s" % (name, versions))
if bad:
    sys.exit("\n".join(bad))
print("%d Revit API names, all in Revit 2025, 2026 and 2027" % len(used))

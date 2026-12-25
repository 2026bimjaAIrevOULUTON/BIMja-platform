# -*- coding: utf-8 -*-
"""A small stand-in for Revit, for testing the pyRevit extension without Revit.

Every type, member and overload comes from the scanned Revit API (src/revit/api-catalogue.js): a call with a wrong
name, a wrong number of arguments or a wrong argument type fails here as it would in Revit, and so does a change
outside a transaction. What the calls do is only simulated as far as the extension needs it. It is not Revit.
Runs in Python 3 and in IronPython 2.7.
"""
import json
import math
import sys
import types

API, INDEX = {}, {}  # INDEX: type -> member -> its overloads
try:
    text = (str, unicode)
except NameError:
    text = (str,)
BEHAVIOUR, DEFAULT = {}, {}
SIM = {"north": 1, "shift": 0.0, "refuse": None}  # how the simulated Revit behaves


def does(*names):
    def keep(fn):
        for n in names:
            BEHAVIOUR[n] = fn
        return fn
    return keep


class Enum(object):
    def __init__(self, typ, name):
        self.typ, self.name = typ, name

    def __repr__(self):
        return self.typ + "." + self.name


def chain(name):
    while name in API:
        yield name
        name = API[name].get("base")


def overloads(typ, name):
    for t in chain(typ):
        found = INDEX[t].get(name)
        if found:
            return found
    return []


def fits(value, want):
    if want in ("double", "float"):
        return isinstance(value, (int, float)) and not isinstance(value, bool)
    if want in ("int", "long"):
        return isinstance(value, int) and not isinstance(value, bool)
    if want == "bool":
        return isinstance(value, bool)
    if want == "string":
        return isinstance(value, text)
    if want in ("T", "Guid", "Type"):
        return True
    if "<" in want:
        inner = want[want.index("<") + 1:-1]
        return hasattr(value, "Count") and all(fits(v, inner) for v in value)
    if isinstance(value, Enum):
        return value.typ == want
    return value is None or isinstance(value, Obj) and want in chain(value.typ) or want.startswith("I") and isinstance(value, getattr(DB, want))


class Call(object):
    def __init__(self, typ, name, target):
        self.typ, self.name, self.target = typ, name, target

    def __getitem__(self, generic):
        return self

    def __call__(self, *args):
        options = [[p for p in m.get("p", []) if not p[1].endswith("&!out")] for m in overloads(self.typ, self.name)]
        if not any(len(o) == len(args) and all(fits(a, p[1]) for a, p in zip(args, o)) for o in options):
            raise TypeError("%s.%s does not take (%s); it takes %s" % (self.typ, self.name, ", ".join(getattr(a, "typ", type(a).__name__) for a in args), [[p[1] for p in o] for o in options]))
        for t in chain(self.typ):
            fn = BEHAVIOUR.get(t + "." + self.name)
            if fn:
                return fn(*(((self.target,) if self.target is not None else ()) + args))
        raise NotImplementedError("%s.%s is not simulated" % (self.typ, self.name))


class Meta(type):
    def __getattr__(cls, name):
        if name.startswith("__"):
            raise AttributeError(name)
        found = overloads(cls.typ, name)
        if not found:
            raise AttributeError("%s has no %s" % (cls.typ, name))
        if found[0]["k"] in ("value", "enum") or API[cls.typ]["kind"] == "enum":
            return ENUMS.setdefault((cls.typ, name), Enum(cls.typ, name))
        if found[0]["k"] == "prop":
            return BEHAVIOUR[cls.typ + "." + name]()
        if found[0]["k"] != "static":
            raise AttributeError("%s.%s needs an object" % (cls.typ, name))
        return Call(cls.typ, name, None)


ENUMS, CLASSES = {}, {}


class NameOf(object):
    """Element.Name.__get__(el), the way IronPython scripts read a type's name."""
    def __get__(self, el, owner=None):
        return self if el is None else el.p["Name"]


class Base(object):
    typ = None

    def __init__(self, *args):
        self.__dict__["p"] = {}
        if API[self.typ]["kind"] != "interface":
            Call(self.typ, "ctor", self)(*args) if (self.typ + ".ctor") in BEHAVIOUR else None

    def __getattr__(self, name):
        if name.startswith("__"):
            raise AttributeError(name)
        if name == "get_Parameter":
            return lambda bip: parameter(self, bip.name)
        found = overloads(self.typ, name)
        if not found:
            raise AttributeError("%s has no %s" % (self.typ, name))
        if found[0]["k"] != "prop":
            return Call(self.typ, name, self)
        for t in chain(self.typ):
            fn = BEHAVIOUR.get(t + "." + name)
            if fn:
                return fn(self)
        if name in self.p:
            return self.p[name]
        raise NotImplementedError("%s.%s is not simulated" % (self.typ, name))

    def __setattr__(self, name, value):
        found = overloads(self.typ, name)
        if API[self.typ]["kind"] == "interface":
            self.__dict__[name] = value
            return
        if not found or not found[0].get("set"):
            raise AttributeError("%s.%s cannot be set" % (self.typ, name))
        if not fits(value, found[0]["r"]):
            raise TypeError("%s.%s is a %s, not %r" % (self.typ, name, found[0]["r"], value))
        for t in chain(self.typ):
            fn = BEHAVIOUR.get(t + "." + name + "=")
            if fn:
                fn(self, value)
        self.p[name] = value


Obj = Meta("Obj", (Base,), {})


class Namespace(types.ModuleType):
    def __getattr__(self, name):
        full = self.__dict__["prefix"] + name
        if name.startswith("__") or full not in API:
            raise AttributeError(full + " is not a Revit type")
        if full not in CLASSES:
            d = {"typ": full}
            if full == "Element":
                d["Name"] = NameOf()
            CLASSES[full] = Meta(str(name), (Obj,), d)
        return CLASSES[full]


def space(name, prefix):
    m = Namespace(name)
    m.__dict__["prefix"] = prefix
    m.__dict__["__path__"] = []
    sys.modules[name] = m
    return m


DB = None


def install(api_path):
    global DB
    with open(api_path) as f:
        API.update(json.load(f)["types"])
    for t, base in (("ElementQuickFilter", "ElementFilter"), ("ElementSlowFilter", "ElementFilter"), ("CeilingAndFloor", "HostObject"), ("InsertableObject", "ElementType")):
        API.setdefault(t, {"kind": "class", "members": {}, "base": base})  # abstract classes the scan leaves out
    for t, body in API.items():
        names = INDEX.setdefault(t, {})
        if t == "ExtensibleStorage.Entity":  # generic methods, which the scan leaves out (the C# add-in uses the same two)
            names.update(Set=[{"k": "method", "p": [["name", "string"], ["value", "T"]]}], Get=[{"k": "method", "p": [["name", "string"]]}])
        for key, m in body["members"].items():
            names.setdefault(key.split("(")[0].split("<")[0], []).append(m)
    root, revit = types.ModuleType("Autodesk"), types.ModuleType("Autodesk.Revit")
    root.__path__, revit.__path__ = [], []
    sys.modules["Autodesk"], sys.modules["Autodesk.Revit"], root.Revit = root, revit, revit
    DB = revit.DB = space("Autodesk.Revit.DB", "")
    for n in ("ExtensibleStorage", "Structure"):
        DB.__dict__[n] = space("Autodesk.Revit.DB." + n, n + ".")
    if sys.platform != "cli":  # outside IronPython: the few .NET names the extension uses
        system, col, gen = types.ModuleType("System"), types.ModuleType("System.Collections"), types.ModuleType("System.Collections.Generic")
        system.__path__, col.__path__ = [], []
        system.Guid, system.String = str, str

        class Lists(object):
            def __getitem__(self, kind):
                class Typed(list):
                    Count = property(len)

                    def Add(self, x):
                        assert isinstance(x, kind), "wrong item in List"
                        self.append(x)
                return Typed
        gen.List = Lists()
        system.Collections, col.Generic = col, gen
        sys.modules["System"], sys.modules["System.Collections"], sys.modules["System.Collections.Generic"] = system, col, gen


def new(name, **p):
    typ, ns = name.rpartition(".")[2], name.rpartition(".")[0]
    cls = getattr(DB.__dict__[ns] if ns in ("ExtensibleStorage", "Structure") else DB, name if ns not in ("ExtensibleStorage", "Structure") else typ, None) if "." not in name or ns in ("ExtensibleStorage", "Structure") else other(name)
    o = cls.__new__(cls)
    o.__dict__["p"] = p
    return o


def other(name):
    if name not in CLASSES:
        CLASSES[name] = Meta(str(name.split(".")[-1]), (Obj,), {"typ": name})
    return CLASSES[name]


# ---------- geometry ----------
def V(x, y, z=0.0):
    return new("XYZ", X=float(x), Y=float(y), Z=float(z))


def c(v):
    return (v.p["X"], v.p["Y"], v.p["Z"])


does("XYZ.ctor")(lambda s, *a: s.p.update(X=float(a[0]), Y=float(a[1]), Z=float(a[2])))
does("UV.ctor")(lambda s, *a: s.p.update(U=float(a[0]), V=float(a[1])))
Base.__add__ = lambda a, b: V(*[i + j for i, j in zip(c(a), c(b))])
Base.__sub__ = lambda a, b: V(*[i - j for i, j in zip(c(a), c(b))])
Base.__truediv__ = Base.__div__ = lambda a, k: V(*[i / k for i in c(a)])
dot = lambda a, b: sum(i * j for i, j in zip(c(a), c(b)))
length = lambda a: math.sqrt(dot(a, a))
does("XYZ.BasisZ")(lambda: V(0, 0, 1))
does("XYZ.Zero")(lambda: V(0, 0, 0))
does("XYZ.GetLength")(length)
does("XYZ.DistanceTo")(lambda a, b: length(a - b))
does("XYZ.DotProduct")(dot)
does("XYZ.Normalize")(lambda a: a / length(a) if length(a) else a)
does("XYZ.CrossProduct")(lambda a, b: V(c(a)[1] * c(b)[2] - c(a)[2] * c(b)[1], c(a)[2] * c(b)[0] - c(a)[0] * c(b)[2], c(a)[0] * c(b)[1] - c(a)[1] * c(b)[0]))


@does("Line.CreateBound")
def bound(a, b):
    if length(a - b) < 0.0026:
        raise ValueError("Curve length is too small for Revit's tolerance")
    return new("Line", a=a, b=b)


does("Curve.GetEndPoint")(lambda s, i: s.p["b" if i else "a"])
does("CurveLoop.ctor")(lambda s, *a: s.p.update(lines=[]))
does("CurveArray.ctor")(lambda s, *a: s.p.update(lines=[]))
does("CurveLoop.Append", "CurveArray.Append")(lambda s, x: s.p["lines"].append(x))
does("CurveLoop.GetExactLength")(lambda s: sum(length(x.p["a"] - x.p["b"]) for x in s.p["lines"]))
Base.__iter__ = lambda s: iter(s.p["lines"] if "lines" in s.p else collect(s))


@does("CurveLoop.CreateViaOffset")
def offset(loop, d, normal):
    pts = [x.p["a"] for x in loop.p["lines"]]
    m = V(sum(c(p)[0] for p in pts) / len(pts), sum(c(p)[1] for p in pts) / len(pts), c(pts[0])[2])
    out = [V(*(list(c(p))[:0] + [c(p)[0] + (d if c(p)[0] > c(m)[0] else -d), c(p)[1] + (d if c(p)[1] > c(m)[1] else -d), c(p)[2]])) for p in pts]
    return new("CurveLoop", lines=[bound(p, out[(i + 1) % len(out)]) for i, p in enumerate(out)])


def frame(o, x, y, z):
    return new("Transform", Origin=o, BasisX=x, BasisY=y, BasisZ=z)


does("Transform.Identity")(lambda: frame(V(0, 0), V(1, 0), V(0, 1), V(0, 0, 1)))
does("Transform.Inverse")(lambda s: new("Transform", inverse=s))
does("Transform.OfPoint")(lambda s, p: V(*[dot(p - s.p["inverse"].Origin, s.p["inverse"].p[k]) for k in ("BasisX", "BasisY", "BasisZ")]))
does("BoundingBoxXYZ.ctor")(lambda s, *a: s.p.update(Transform=DB.Transform.Identity))


# ---------- the document ----------
def add(doc, el, name=None, category=None):
    if not doc.p["open"]:
        raise RuntimeError("Attempt to modify the model outside of transaction.")
    doc.p["next"] += 1
    el.p.update(Id=new("ElementId", n=doc.p["next"]), doc=doc, cat=category, params=el.p.get("params", {}))
    el.p.setdefault("Name", name or "")
    doc.p["els"][doc.p["next"]] = el
    return el


Base.__eq__ = lambda a, b: isinstance(b, Base) and a.typ == b.typ and (a.p.get("n") == b.p.get("n") if a.typ == "ElementId" else a is b)
Base.__ne__ = lambda a, b: not a == b
Base.__hash__ = lambda a: hash(a.p.get("n")) if a.typ == "ElementId" else id(a)
does("ElementId.InvalidElementId")(lambda: new("ElementId", n=-1))
does("ElementId.ctor")(lambda s, x: s.p.update(n=repr(x)))
does("Document.GetElement")(lambda d, i: d.p["els"].get(i.p["n"]))
does("Document.Regenerate")(lambda d: None)


@does("Document.Delete")
def delete(doc, i):
    if not doc.p["open"]:
        raise RuntimeError("Attempt to modify the model outside of transaction.")
    gone = doc.p["els"].pop(i.p["n"])
    for k, e in list(doc.p["els"].items()):
        if e.p.get("host") is gone:
            del doc.p["els"][k]


def state(doc):
    return dict((k, (e, dict(e.p), dict(e.p["params"]))) for k, e in doc.p["els"].items())


def restore(doc, was):
    doc.p["els"] = {}
    for k, (e, p, ps) in was.items():
        e.__dict__["p"] = p
        p["params"] = ps
        doc.p["els"][k] = e


does("Transaction.ctor", "SubTransaction.ctor")(lambda s, doc, *n: s.p.update(doc=doc))


@does("Transaction.Start", "SubTransaction.Start")
def begin(s):
    if s.typ == "SubTransaction" and not s.p["doc"].p["open"]:
        raise RuntimeError("a SubTransaction needs an open transaction")
    s.p["was"] = state(s.p["doc"])
    s.p["doc"].p["open"] += 1


@does("Transaction.Commit", "SubTransaction.Commit")
def commit(s):
    doc = s.p["doc"]
    doc.p["open"] -= 1
    if s.typ == "Transaction":
        pre, bad = s.p["options"].p["pre"], [e for k, e in doc.p["els"].items() if k not in s.p["was"] and SIM["refuse"] and e.p["Name"] == SIM["refuse"]]
        messages = [new("FailureMessageAccessor", text="Can't make %s." % e.p["Name"], sev="Error") for e in bad]
        answer = pre.PreprocessFailures(new("FailuresAccessor", messages=messages))
        if answer is DB.FailureProcessingResult.ProceedWithRollBack:
            restore(doc, s.p["was"])
            return DB.TransactionStatus.RolledBack
    return DB.TransactionStatus.Committed


@does("SubTransaction.RollBack")
def rollback(s):
    s.p["doc"].p["open"] -= 1
    restore(s.p["doc"], s.p["was"])


does("Transaction.GetFailureHandlingOptions")(lambda s: new("FailureHandlingOptions"))
does("Transaction.SetFailureHandlingOptions")(lambda s, o: s.p.update(options=o))
does("FailureHandlingOptions.SetFailuresPreprocessor")(lambda s, x: s.p.update(pre=x))
does("FailureHandlingOptions.SetClearAfterRollback")(lambda s, x: None)
does("FailuresAccessor.GetFailureMessages")(lambda s: s.p["messages"])
does("FailureMessageAccessor.GetDescriptionText")(lambda s: s.p["text"])
does("FailureMessageAccessor.GetSeverity")(lambda s: getattr(DB.FailureSeverity, s.p["sev"]))


# ---------- collectors, parameters, stored ids ----------
does("FilteredElementCollector.ctor")(lambda s, doc, *v: s.p.update(doc=doc, tests=[], view=v[0] if v else None))


def narrow(test):
    def run(s, *a):
        s.p["tests"].append(lambda e: test(e, *a))
        return s
    return run


is_type = lambda e: "ElementType" in chain(e.typ)
does("FilteredElementCollector.OfClass")(lambda s, cls: narrow(lambda e: cls.typ in chain(e.typ))(s))
does("FilteredElementCollector.OfCategory")(narrow(lambda e, k: e.p["cat"] == k.name))
does("FilteredElementCollector.WhereElementIsNotElementType")(narrow(lambda e: not is_type(e)))
does("FilteredElementCollector.WherePasses")(narrow(lambda e, f: "entity" in e.p))
does("ExtensibleStorage.ExtensibleStorageFilter.ctor")(lambda s, g: None)


def collect(s):
    if not s.p["tests"]:
        raise RuntimeError("The collector does not have a filter applied.")
    els = [e for e in s.p["doc"].p["els"].values() if all(t(e) for t in s.p["tests"])]
    if s.p["view"] is not None:  # what a plan shows: its own tags and the things on its level
        v = s.p["doc"].GetElement(s.p["view"])
        els = [e for e in els if e.p.get("owner") == v.p["Id"] or e.p.get("level") is not None and e.p.get("level") == v.p.get("level")]
    return els


def parameter(el, name):
    if name in el.p.get("no", ()):
        return None
    return new("Parameter", el=el, key=name, IsReadOnly=False, StorageType=DB.StorageType.String)


does("Element.LookupParameter")(lambda e, n: parameter(e, n) if n in e.p.get("texts", ()) else None)
does("Parameter.Set")(lambda s, v: s.p["el"].p["params"].__setitem__(s.p["key"], v))
does("Parameter.AsString")(lambda s: s.p["el"].p["params"].get(s.p["key"]))
SCHEMAS = {}
does("ExtensibleStorage.Schema.Lookup")(lambda g: SCHEMAS.get(str(g)))
does("ExtensibleStorage.SchemaBuilder.ctor")(lambda s, g: s.p.update(g=str(g), fields=[]))
does("ExtensibleStorage.SchemaBuilder.SetSchemaName", "ExtensibleStorage.SchemaBuilder.SetReadAccessLevel", "ExtensibleStorage.SchemaBuilder.SetWriteAccessLevel")(lambda s, x: s)
does("ExtensibleStorage.SchemaBuilder.AddSimpleField")(lambda s, n, t: s.p["fields"].append(n))
does("ExtensibleStorage.SchemaBuilder.Finish")(lambda s: SCHEMAS.setdefault(s.p["g"], new("ExtensibleStorage.Schema", fields=s.p["fields"])))
does("ExtensibleStorage.Entity.ctor")(lambda s, schema: s.p.update(schema=schema, v={}))
does("ExtensibleStorage.Entity.Set")(lambda s, k, v: s.p["v"].__setitem__(s.p["schema"].p["fields"][s.p["schema"].p["fields"].index(k)], v))
does("ExtensibleStorage.Entity.Get")(lambda s, k: s.p["v"][k])
does("ExtensibleStorage.Entity.IsValid")(lambda s: True)
does("Element.SetEntity")(lambda e, x: e.p.update(entity=x))
does("Element.GetEntity")(lambda e, s: e.p["entity"])


@does("Element.Name=")
def unique(el, name):
    if el.typ in ("DirectShape", "Architecture.Room", "ViewSheet"):
        return
    if any(e is not el and e.p["Name"] == name and (e.typ == el.typ or "View" in chain(e.typ) and "View" in chain(el.typ) and e.typ != "ViewSheet") for e in el.p["doc"].p["els"].values()):
        raise ValueError("Name must be unique.")


# ---------- elements ----------
does("Level.Create")(lambda doc, z: add(doc, new("Level", Elevation=z), "Level at %r" % z))
does("Grid.Create")(lambda doc, line: add(doc, new("Grid", Curve=line), "G%d" % doc.p["next"]))
does("Wall.Create")(lambda doc, line, typ, lv, h, off, flip, st: add(doc, new("Wall", Location=new("LocationCurve", Curve=line), level=lv, WallType=doc.GetElement(typ)), "", "OST_Walls"))
does("Element.ChangeTypeId")(lambda s, t: s.p.update(WallType=s.p["doc"].GetElement(t)))
does("Floor.Create")(lambda doc, loops, typ, lv: add(doc, new("Floor", level=lv), "", "OST_Floors"))
does("Creation.Document.NewFootPrintRoof")(lambda s, arr, lv, typ: (add(s.p["doc"], new("FootPrintRoof", level=lv.Id), "", "OST_Roofs"), None))
does("Creation.Document.NewRoom")(lambda s, lv, uv: add(s.p["doc"], new("Architecture.Room", level=lv.Id, Location=new("LocationPoint", Point=V(uv.U, uv.V, 0)), Number=""), "", "OST_Rooms"))
does("Creation.Document.NewRoomTag")(lambda s, r, uv, v: add(s.p["doc"], new("Architecture.RoomTag", owner=v), "", "OST_RoomTags"))
does("LinkElementId.ctor")(lambda s, i: None)
does("Reference.ctor")(lambda s, e: s.p.update(e=e))
does("IndependentTag.Create")(lambda doc, v, r, *a: add(doc, new("IndependentTag", owner=v), "", {"OST_Doors": "OST_DoorTags", "OST_Windows": "OST_WindowTags"}[r.p["e"].p["cat"]]))


@does("Creation.Document.NewFamilyInstance")
def instance(s, at, sym, *a):
    if not sym.IsActive:
        raise RuntimeError("The symbol is not active.")
    host, lv = (a[0], a[1]) if len(a) == 3 else (None, a[0])
    return add(s.p["doc"], new("FamilyInstance", level=lv.Id, host=host, sym=sym, Location=new("LocationPoint", Point=at)), sym.p["Name"], sym.p["cat"])


does("ElementTransformUtils.RotateElement")(lambda doc, i, line, a: None)
does("FamilySymbol.Activate")(lambda s: s.p.update(IsActive=True))
does("DirectShape.IsValidCategoryId")(lambda i, doc: True)
does("DirectShape.CreateElement")(lambda doc, cat: add(doc, new("DirectShape"), "", cat.p["n"].split(".")[-1]))
does("DirectShape.SetShape")(lambda s, g: s.p.update(shape=g))
does("TessellatedShapeBuilder.ctor")(lambda s: s.p.update(n=0))
does("TessellatedShapeBuilder.OpenConnectedFaceSet")(lambda s, b: None)
does("TessellatedShapeBuilder.CloseConnectedFaceSet", "TessellatedShapeBuilder.Build")(lambda s: None)
does("TessellatedShapeBuilder.AddFace")(lambda s, f: s.p.update(n=s.p["n"] + 1))
does("TessellatedShapeBuilder.GetBuildResult")(lambda s: new("TessellatedShapeBuilderResult", n=s.p["n"]))
does("TessellatedFace.ctor")(lambda s, pts, m: None)


class Shapes(list):
    Count = property(len)


does("TessellatedShapeBuilderResult.GetGeometricalObjects")(lambda s: Shapes())


@does("ElementType.Duplicate")
def duplicate(s, name):
    p = dict(s.p)
    p.pop("entity", None)
    p.update(Name=name, layers=list(s.p.get("layers", [])), params={})
    return add(s.p["doc"], new(s.typ, **p), name, s.p["cat"])


does("HostObjAttributes.GetCompoundStructure", "WallType.GetCompoundStructure")(lambda s: new("CompoundStructure", layers=list(s.p["layers"])))
does("HostObjAttributes.SetCompoundStructure", "WallType.SetCompoundStructure")(lambda s, x: s.p.update(layers=x.p["layers"]))
does("CompoundStructure.GetLayers")(lambda s: [new("CompoundStructureLayer", Width=w) for w in s.p["layers"]])
does("CompoundStructure.GetFirstCoreLayerIndex")(lambda s: 1)
does("CompoundStructure.GetLastCoreLayerIndex")(lambda s: 1)
does("CompoundStructure.SetLayerWidth")(lambda s, i, w: s.p["layers"].__setitem__(i, w))


# ---------- views and sheets ----------
def make_view(doc, typ, t, **p):
    return add(doc, new(typ, IsTemplate=False, CropBox=new("BoundingBoxXYZ", Transform=t, Min=V(-10, -10, -10), Max=V(10, 10, 10)), ViewDirection=t.p["BasisZ"], **p), "%s %d" % (typ, doc.p["next"]))


flat = lambda: DB.Transform.Identity
does("ViewPlan.Create")(lambda doc, t, lv: make_view(doc, "ViewPlan", flat(), level=lv, ViewType=DB.ViewType.EngineeringPlan if doc.GetElement(t).p["ViewFamily"].name == "StructuralPlan" else DB.ViewType.FloorPlan))
does("View3D.CreateIsometric")(lambda doc, t: make_view(doc, "View3D", flat()))
does("View3D.SetSectionBox")(lambda s, b: None)
does("ElevationMarker.CreateElevationMarker")(lambda doc, t, p, scale: add(doc, new("ElevationMarker", at=p, MaximumViewCount=4)))


@does("ElevationMarker.CreateElevation")
def elevation(s, doc, plan, i):
    d = [V(-1, 0), V(0, 1), V(1, 0), V(0, -1)][i]
    return make_view(doc, "ViewSection", frame(s.p["at"], V(0, 0, 1).CrossProduct(d), V(0, 0, 1), d))


@does("ViewSection.CreateSection")
def section(doc, t, box):  # Revit looks along BasisZ of the box, so the view direction (towards the viewer) is its opposite
    b = box.Transform
    if length(b.BasisX.CrossProduct(b.BasisY) - b.BasisZ) > 1e-9:
        raise ValueError("The transform of the section box is not right handed.")
    if not all(i < j for i, j in zip(c(box.Min), c(box.Max))):
        raise ValueError("The section box is empty.")
    return make_view(doc, "ViewSection", frame(b.Origin, b.BasisX, b.BasisY, V(0, 0) - b.BasisZ))


does("ViewSchedule.CreateSchedule")(lambda doc, cat: add(doc, new("ViewSchedule", IsTemplate=False, Definition=new("ScheduleDefinition", fields=[]))))
does("ScheduleDefinition.GetSchedulableFields")(lambda s: [new("SchedulableField", label=n) for n in ("Mark", "Family and Type", "Level", "Number", "Name", "Area")])
does("SchedulableField.GetName")(lambda s, doc: s.p["label"])
does("ScheduleDefinition.AddField")(lambda s, f: s.p["fields"].append(f.p["label"]) or new("ScheduleField", FieldId=new("ScheduleFieldId")))
does("ScheduleDefinition.AddSortGroupField")(lambda s, f: None)
does("ScheduleSortGroupField.ctor")(lambda s, f: None)


@does("ViewSheet.Create")
def new_sheet(doc, tb):
    t = doc.GetElement(tb)
    w, h = t.p["size"] if t else (0, 0)
    return add(doc, new("ViewSheet", IsTemplate=False, SheetNumber="A%d" % doc.p["next"], Outline=new("BoundingBoxUV", Min=new("UV", U=0.0, V=0.0), Max=new("UV", U=w / 304.8, V=h / 304.8))))


placed = lambda doc, v: any(e.typ == "Viewport" and e.p["view"] == v for e in doc.p["els"].values())
does("Viewport.CanAddViewToSheet")(lambda doc, s, v: not placed(doc, v))


@does("Viewport.Create")
def viewport(doc, s, v, at):
    if placed(doc, v):
        raise ValueError("The view is already on a sheet.")
    return add(doc, new("Viewport", sheet=s, view=v, at=at))


does("ScheduleSheetInstance.Create")(lambda doc, s, v, at: add(doc, new("ScheduleSheetInstance", OwnerViewId=s, ScheduleId=v, at=at)))


# ---------- coordinates, links, application ----------
does("ProjectPosition.ctor")(lambda s, e, n, z, a: s.p.update(EastWest=e, NorthSouth=n, Elevation=z, Angle=a))


@does("ProjectLocation.GetProjectPosition")
def position(s, p):
    o, (x, y, z) = s.p["at"], c(p)
    a = SIM["north"] * o.Angle
    return DB.ProjectPosition(o.EastWest + x * math.cos(a) - y * math.sin(a) + SIM["shift"], o.NorthSouth + x * math.sin(a) + y * math.cos(a), o.Elevation + z, o.Angle)


@does("ProjectLocation.SetProjectPosition")
def set_position(s, p, at):
    if not s.p["doc"].p["open"]:
        raise RuntimeError("Attempt to modify the model outside of transaction.")
    s.p["at"] = at


does("ModelPathUtils.ConvertUserVisiblePathToModelPath")(lambda p: new("ModelPath", path=p))
does("RevitLinkOptions.ctor")(lambda s, r: None)
does("RevitLinkType.Create")(lambda doc, p, o: new("LinkLoadResult", ElementId=add(doc, new("RevitLinkType"), p.p["path"].replace("\\", "/").split("/")[-1]).Id))
does("RevitLinkInstance.Create")(lambda doc, t, how: add(doc, new("RevitLinkInstance", t=t)))


class App(object):
    """The parts of Revit's Application the extension uses. Saved documents are kept in memory, with an empty file on disk."""
    VersionNumber = "2026"

    def __init__(self, without=()):
        self.saved, self.Documents, self.without = {}, [], without

    def NewProjectDocument(self, template):
        doc = new("Document", els={}, next=100, open=1, PathName="")
        doc.p["ActiveProjectLocation"] = add(doc, new("ProjectLocation", at=DB.ProjectPosition(0.0, 0.0, 0.0, 0.0)))
        doc.p["Create"] = new("Creation.Document", doc=doc)
        doc.p["ProjectInformation"] = add(doc, new("ProjectInfo", texts=("Project Number",)))
        for n, z in (("Level 1", 0.0), ("Level 2", 4000 / 304.8)):
            add(doc, new("Level", Elevation=z), n)
        layers = [12.5 / 304.8, 100 / 304.8, 12.5 / 304.8]
        add(doc, new("WallType", Kind=DB.WallKind.Curtain, layers=layers), "Curtain")
        add(doc, new("WallType", Kind=DB.WallKind.Basic, layers=layers), "Basic")
        add(doc, new("FloorType", IsFoundationSlab=False, layers=layers), "Floor")
        add(doc, new("RoofType", layers=layers), "Roof")
        for cat, fam in (("OST_Doors", "Single door"), ("OST_Windows", "Fixed window"), ("OST_TitleBlocks", "A1 metric"), ("OST_RoomTags", "Room tag"), ("OST_DoorTags", "Door tag")):
            if cat not in self.without:
                add(doc, new("FamilySymbol", FamilyName=fam, IsActive=False, size=(841, 594), no=("WINDOW_WIDTH", "FAMILY_WIDTH_PARAM")), fam + " type", cat)
        for f in ("FloorPlan", "StructuralPlan", "Elevation", "Section", "ThreeDimensional"):
            add(doc, new("ViewFamilyType", ViewFamily=getattr(DB.ViewFamily, f)), f)
        doc.p["open"] = 0
        doc.p["app"] = self
        return doc

    def OpenDocumentFile(self, path):
        return self.saved[path]


@does("Document.SaveAs")
def save_as(doc, path, options):
    import os
    if os.path.exists(path):
        raise IOError("The file exists.")
    open(path, "w").close()
    doc.p["PathName"] = path
    doc.p["app"].saved[path] = doc


does("Document.Save")(lambda doc: None)
does("Document.Close")(lambda doc, save: True)

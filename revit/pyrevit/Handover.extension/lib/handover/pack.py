# -*- coding: utf-8 -*-
"""The handover file and its receipt. No Revit here. Runs in IronPython 2.7 (pyRevit's default) and in Python 3."""
import datetime
import hashlib
import io
import json
import os
import re

FORMAT = "bimja-revit-handover"
RECEIPT = "bimja-revit-receipt"
KINDS = ("coordinates", "levels", "grids", "elements", "views", "schedules", "annotate", "sheets", "links", "project_info")


class HandoverError(Exception):
    """A problem the person can act on; its text is shown as it is."""


def load(path):
    try:
        with io.open(path, encoding="utf-8") as f:
            pack = json.loads(f.read())
    except ValueError:
        raise HandoverError("This file is not readable as a handover file.")
    if not isinstance(pack, dict) or pack.get("format") != FORMAT:
        raise HandoverError("This is not a Revit handover file.")
    if pack.get("version") != 1:
        raise HandoverError("This handover file has version %s; these buttons read version 1." % pack.get("version"))
    if not (pack.get("approved") or {}).get("by"):
        raise HandoverError("The model in this handover file was not approved.")
    for f in pack["files"]:
        name = f["filename"]
        if name != os.path.basename(name) or "\\" in name or ":" in name or not name.lower().endswith(".rvt"):
            raise HandoverError("The file name %s is not allowed." % name)
        for t in f["tasks"]:
            if t["kind"] not in KINDS:
                raise HandoverError("Task %s (%s) is not known to these buttons; update them." % (t["id"], t["kind"]))
    return pack


def _escape(match):
    n = ord(match.group())
    if n > 0xFFFF:
        n -= 0x10000
        return "\\u%04x\\u%04x" % (0xD800 + (n >> 10), 0xDC00 + (n & 0x3FF))
    return "\\u%04x" % n


def ascii_json(data, indent=None):
    """JSON as plain ASCII bytes. IronPython's own json.dumps fails on accented and other non-English letters
    ('ascii' codec can't encode character), so those letters are escaped here."""
    return re.sub(u"[^\x00-\x7f]", _escape, json.dumps(data, indent=indent, sort_keys=True, ensure_ascii=False)).encode("ascii")


def fingerprint(op):
    """Tells whether an operation is the one an element was made from."""
    return hashlib.md5(ascii_json(op)).hexdigest()


def size(task):
    for key in ("ops", "links", "plans", "params"):
        if key in task:
            return len(task[key])
    return 1


def rows(pack, folder=None):
    """One row per task for the preview: file, task, what, how many."""
    out = []
    for f in pack["files"]:
        there = folder and os.path.exists(os.path.join(folder, f["filename"]))
        for t in f["tasks"]:
            out.append([f["filename"] + (" (update)" if there else ""), t["id"], t["title"], size(t)])
    return out


def fixed_shapes(pack):
    return sum(1 for f in pack["files"] for t in f["tasks"] for o in t.get("ops", []) if o.get("placement") == "direct_shape")


def new_receipt(pack, revit):
    return {"format": RECEIPT, "version": 1, "id": pack["id"], "project": pack["project"], "revit": revit,
            "at": datetime.datetime.utcnow().strftime("%Y-%m-%dT%H:%M:%SZ"), "files": []}


def write_receipt(receipt, path):
    with io.open(path, "wb") as f:
        f.write(ascii_json(receipt, 1))


class Record(object):
    """What one task did."""

    def __init__(self, task):
        self.id, self.title = task["id"], task["title"]
        self.made = self.updated = self.unchanged = self.failed = 0
        self.problems = []

    def note(self, text):
        text = u"%s" % text
        if text not in self.problems:
            self.problems.append(text)

    def data(self):
        return {"id": self.id, "title": self.title, "made": self.made, "updated": self.updated,
                "unchanged": self.unchanged, "failed": self.failed, "problems": self.problems[:50]}

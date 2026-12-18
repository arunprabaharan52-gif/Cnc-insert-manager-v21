"""Fail closed unless two Firebase Hosting releases differ only as intended."""
import json
import re
import sys
from pathlib import Path

def check(state, base, candidate, allowed, added):
    def read(v,kind):
        return json.loads((state / (v + "." + kind + ".json")).read_text())
    base_config, new_config = (read(v,"config").get("config") for v in (base,candidate))
    if not isinstance(base_config,dict) or base_config != new_config:
        raise ValueError("Hosting serving configuration differs")
    def listing(v):
        data=read(v,"files")
        if data.get("nextPageToken") or not data.get("files"):
            raise ValueError("Incomplete version file list")
        rows=data["files"]
        out={r["path"].lstrip("/"):r["hash"] for r in rows}
        if len(out)!=len(rows):
            raise ValueError("Duplicate Hosting path")
        return out
    one,two=listing(base),listing(candidate)
    if set(two)-set(one)!=added or set(one)-set(two):
        raise ValueError("Hosting file list differs")
    if {k for k in one if one[k]!=two[k]} != allowed:
        raise ValueError("Files outside the approved Production Follow-up patch differ")

if __name__=="__main__":
    try:
        state,base,candidate,branch=sys.argv[1:]
        assert branch in ('before','after')
        assert all(re.fullmatch("[a-f0-9]{12,32}",v) for v in (base,candidate))
        allowed=set(Path(__file__).with_name("apply-"+branch+".txt").read_text().splitlines())
        added=set(Path(__file__).with_name("add-"+branch+".txt").read_text().splitlines())
        check(Path(state),base,candidate,allowed,added)
    except (AssertionError, OSError, KeyError, TypeError, ValueError) as e:
        sys.exit("STOP: "+str(e)+"; Live was not changed.")

#!/usr/bin/env python3
"""Clean a demo log for video rendering: drop the giant decision JSON blob,
truncate very long lines, keep the meaningful lines."""
import sys, re
src, dst = sys.argv[1], sys.argv[2]
out = []
with open(src) as f:
    for ln in f:
        ln = ln.rstrip("\n")
        if ln.strip().startswith("decision: {"):
            out.append('    decision: { ...consensus reached, tx accepted... }')
            continue
        if len(ln) > 110:
            ln = ln[:107] + "..."
        out.append(ln)
with open(dst, "w") as f:
    f.write("\n".join(out) + "\n")
print("cleaned", src, "->", dst, len(out), "lines")

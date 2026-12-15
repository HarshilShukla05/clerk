#!/usr/bin/env python3
"""Compose an Open Peeps bust from the separate atoms.

Usage:
  python3 -I tools/peep.py out.svg --body Device --head "Short 2" --face "Smile Big" \
      [--hair None] [--acc Glasses] [--ink "#111"] [--fill "#fff"] [--crop]

Atoms live in "Flat Assets/Separate Atoms". All heads share one 473x567
artboard and all bodies one 818x733 artboard, so a bust is just five layers
at fixed offsets (taken from "a person/bust.svg").

Open Peeps by Pablo Stanley, CC0: https://www.openpeeps.com
"""
import argparse
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent / "Flat Assets" / "Separate Atoms"

# layer order matters: body, head, face, facial hair, accessories
OFFSETS = {
    "body": (147, 639),
    "head": (372, 180),
    "face": (531, 366),
    "facial-hair": (495, 518),
    "accessories": (419, 421),
}
CANVAS = (1136, 1533)


def atom(kind: str, name: str) -> str:
    if not name or name.lower() == "none":
        return ""
    p = ROOT / kind / f"{name}.svg"
    if not p.exists():
        opts = sorted(x.stem for x in (ROOT / kind).glob("*.svg"))
        raise SystemExit(f"no {kind} '{name}'. options: {', '.join(opts)}")
    s = p.read_text()
    s = re.sub(r"<\?xml[^>]*>", "", s)
    s = re.sub(r"<!--.*?-->", "", s, flags=re.S)
    s = re.sub(r"<(title|desc)>.*?</\1>", "", s, flags=re.S)
    # atoms reuse ids like "path-1" for masks: give each atom its own prefix
    pre = re.sub(r"\W", "", f"{kind}{name}")[:16] + "-"
    s = re.sub(r'id="([^"]+)"', lambda m: f'id="{pre}{m.group(1)}"', s)
    s = re.sub(r"url\(#([^)]+)\)", lambda m: f"url(#{pre}{m.group(1)})", s)
    s = re.sub(r'href="#([^"]+)"', lambda m: f'href="#{pre}{m.group(1)}"', s)
    x, y = OFFSETS[kind]
    # nest the atom's own <svg> at its offset
    return re.sub(r"<svg ", f'<svg x="{x}" y="{y}" overflow="visible" ', s, count=1).strip()


def compose(body, head, face, hair, acc, ink, fill, crop):
    layers = "\n".join(
        a
        for a in (
            atom("body", body),
            atom("head", head),
            atom("face", face),
            atom("facial-hair", hair),
            atom("accessories", acc),
        )
        if a
    )
    layers = layers.replace('fill="#000000"', f'fill="{ink}"').replace(
        'fill="#FFFFFF"', f'fill="{fill}"'
    )
    # crop: drop the empty band above the hair
    vb = "30 40 1110 1493" if crop else f"0 0 {CANVAS[0]} {CANVAS[1]}"
    return (
        f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="{vb}">\n'
        f"<!-- Open Peeps by Pablo Stanley, CC0 -->\n{layers}\n</svg>\n"
    )


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("out")
    ap.add_argument("--body", default="Tee 1")
    ap.add_argument("--head", default="Short 1")
    ap.add_argument("--face", default="Smile")
    ap.add_argument("--hair", default="None")
    ap.add_argument("--acc", default="None")
    ap.add_argument("--ink", default="#000000")
    ap.add_argument("--fill", default="#FFFFFF")
    ap.add_argument("--crop", action="store_true")
    a = ap.parse_args()
    Path(a.out).write_text(
        compose(a.body, a.head, a.face, a.hair, a.acc, a.ink, a.fill, a.crop)
    )
    print(a.out)

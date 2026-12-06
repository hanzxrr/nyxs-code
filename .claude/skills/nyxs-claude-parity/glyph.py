#!/usr/bin/env python3
"""Print one Anthropicons glyph as a standalone inline SVG, exactly as Claude draws it.

Usage:
    python .claude/skills/nyxs-claude-parity/glyph.py CaretDown [--size 20] [--stroke regular]
    python .claude/skills/nyxs-claude-parity/glyph.py --list

The name -> codepoint map is anthropicons.json, next to this file. The font is read from the
local Claude Desktop extraction (claude-desktop/), or from src/assets if it was copied there.
Requires fontTools (pip install fonttools brotli).
"""

import argparse
import difflib
import glob
import json
import logging
import os
import sys

from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen
from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont

# Claude Desktop's woff2 carries placeholder timestamps; fontTools warns about them on every read.
logging.getLogger("fontTools").setLevel(logging.ERROR)

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.abspath(os.path.join(HERE, "..", "..", ".."))
with open(os.path.join(HERE, "anthropicons.json"), encoding="utf-8") as handle:
    MAP = json.load(handle)

# Claude's Icon sizes (px) and the stroke each preset asks for. A custom size uses the nearest
# preset's stroke, as the component does (`gt(size)`).
PRESETS = {
    "xs": (12, {"regular": 0.8}),
    "sm": (16, {"regular": 1.0, "strong": 1.25}),
    "md": (20, {"regular": 1.2, "strong": 1.5}),
    "lg": (24, {"regular": 1.4}),
    "xl": (28, {"regular": 1.6}),
    "xxl": (32, {"regular": 1.8}),
}
# Weight axis mapping for the two masters: 16px icons map 400..700 over .8..1.25 stroke,
# 20px icons over 1.125..1.8.
MASTER = {16: (0.8, 1.25), 20: (1.125, 1.8)}


def nearest_preset(size):
    return min(PRESETS, key=lambda key: abs(PRESETS[key][0] - size))


def weight_for(size, stroke):
    master = 16 if size <= 18 else 20
    ratio = size * stroke / master
    lo, hi = MASTER[master]
    t = (ratio - lo) / (hi - lo)
    return round(max(400.0, min(700.0, 400.0 + 300.0 * t)) * 10) / 10


def find_font(explicit):
    if explicit:
        if not os.path.isfile(explicit):
            sys.exit(f"No such font: {explicit}")
        return explicit
    for root in (os.path.join(REPO, "claude-desktop"), os.path.join(REPO, "src")):
        found = sorted(glob.glob(os.path.join(root, "**", "anthropicons*.woff2"), recursive=True))
        if found:
            return found[0]
    sys.exit(
        "Anthropicons font not found. Keep the Claude Desktop extraction at "
        "claude-desktop/ (the woff2 lives under split/visual/.../assets/) or pass --font."
    )


def resolve(name):
    """Return the icon's real name (after aliases) and its primary codepoint."""
    name = MAP["aliases"].get(name, name)
    codepoint = MAP["icons"].get(name) or MAP["secondary"].get(name)
    if codepoint is not None:
        return name, codepoint
    close = difflib.get_close_matches(name, list(MAP["icons"]), n=5, cutoff=0.4)
    hint = f" Did you mean: {', '.join(close)}?" if close else ""
    sys.exit(f"Unknown icon: {name}.{hint}")


def draw(ttfont, codepoint, upm):
    glyph_set = ttfont.getGlyphSet()
    name = ttfont.getBestCmap()[codepoint]
    pen = SVGPathPen(glyph_set)
    glyph_set[name].draw(TransformPen(pen, (1, 0, 0, -1, 0, upm)))
    return pen.getCommands()


def main():
    parser = argparse.ArgumentParser(description="Print an Anthropicons glyph as inline SVG.")
    parser.add_argument("name", nargs="?", help="icon name, e.g. CaretDown")
    parser.add_argument("--size", type=float, default=20, help="rendered size in px (default 20)")
    parser.add_argument("--stroke", choices=("regular", "strong"), default="regular")
    parser.add_argument("--font", help="path to anthropicons*.woff2")
    parser.add_argument("--list", action="store_true", help="list every icon name and codepoint")
    args = parser.parse_args()

    if args.list:
        for name, codepoint in sorted(MAP["icons"].items(), key=lambda item: item[0].lower()):
            extra = f" + secondary {MAP['secondary'][name]}" if name in MAP["secondary"] else ""
            print(f"{name:24} {codepoint}{extra}")
        return
    if not args.name:
        parser.error("give an icon name, or --list")

    name, codepoint = resolve(args.name)
    preset = nearest_preset(args.size)
    stroke = PRESETS[preset][1].get(args.stroke, PRESETS[preset][1]["regular"])
    opsz = max(12.0, min(32.0, args.size))
    weight = weight_for(args.size, stroke)

    font = TTFont(find_font(args.font))
    try:
        font = instantiateVariableFont(font, {"wght": weight, "opsz": opsz}, inplace=False)
    except Exception:
        pass  # a static build has no axes; the default instance is the closest it has
    upm = font["head"].unitsPerEm  # type: ignore[attr-defined]

    paths = []
    secondary = MAP["secondary"].get(name)
    if secondary is not None:
        paths.append(f'<path opacity=".4" d="{draw(font, secondary, upm)}"/>')
    paths.append(f'<path d="{draw(font, codepoint, upm)}"/>')

    size = f"{args.size:g}"
    print(
        f'<svg xmlns="http://www.w3.org/2000/svg" width="{size}" height="{size}" '
        f'viewBox="0 0 {upm} {upm}" fill="currentColor" aria-hidden="true">'
        + "".join(paths)
        + "</svg>"
    )


if __name__ == "__main__":
    main()

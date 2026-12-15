"""Writes src/components/artifacts/design/claudeIcons.tsx: Claude's own Anthropicons glyphs
(16 px instance, Claude's weight for that size) under the lucide names the Design editor uses.

Run from the repo root: python scripts/gen-claude-icons.py
Needs the local Claude Desktop extraction (claude-desktop/, not in git) and skill
nyxs-claude-parity's anthropicons.json and glyph.py (fontTools, brotli)."""

import glob
import importlib.util
import json
import logging
import os
import re

from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont

logging.getLogger("fontTools").setLevel(logging.ERROR)
REPO = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))
SKILL = f"{REPO}/.claude/skills/nyxs-claude-parity"
spec = importlib.util.spec_from_file_location("glyph", f"{SKILL}/glyph.py")
glyph = importlib.util.module_from_spec(spec)
spec.loader.exec_module(glyph)
MAP = json.load(open(f"{SKILL}/anthropicons.json", encoding="utf-8"))

# lucide name used in the editor -> (Claude icon, rotation in degrees, Claude's filled variant)
ICONS = {
    "AlignCenter": ("TextAlignCenter", 0, None),
    "AlignLeft": ("TextAlignLeft", 0, None),
    "AlignRight": ("TextAlignRight", 0, None),
    "AlignJustify": ("TextAlignJustify", 0, None),
    "AlignStartHorizontal": ("AlignStart", 0, None),
    "AlignVerticalJustifyCenter": ("AlignCenter", 0, None),
    "AlignEndHorizontal": ("AlignEnd", 0, None),
    "AlignStartVertical": ("JustifyStart", 0, None),
    "AlignHorizontalJustifyCenter": ("JustifyCenter", 0, None),
    "AlignEndVertical": ("JustifyEnd", 0, None),
    "AlignHorizontalSpaceBetween": ("JustifySpaceBetween", 0, None),
    "ArrowDown": ("ArrowDown", 0, None),
    "ArrowLeft": ("ArrowLeft", 0, None),
    "ArrowRight": ("ArrowRight", 0, None),
    "ArrowUp": ("ArrowUp", 0, None),
    "ArrowUpRight": ("ArrowUpRight", 0, None),
    "AtSign": ("Mention", 0, None),
    "Ban": ("Prohibit", 0, None),
    "Bold": ("TextBold", 0, None),
    "Box": ("Box", 0, None),
    "CaseSensitive": ("TextAa", 0, None),
    "Chat": ("Chat", 0, None),
    "Check": ("Check", 0, None),
    "ChevronDown": ("CaretDown", 0, None),
    "ChevronLeft": ("CaretLeft", 0, None),
    "ChevronRight": ("CaretRight", 0, None),
    "ChevronUp": ("CaretUp", 0, None),
    "Mic": ("Microphone", 0, None),
    "Move": ("ArrowsOut", 0, None),
    "Circle": ("Circle", 0, None),
    "Columns2": ("Pause", 0, None),
    "Pause": ("Pause", 0, None),
    "PlayFilled": ("PlayFilled", 0, None),
    "StopFilled": ("StopFilled", 0, None),
    "Copy": ("Copy", 0, None),
    "CornerDownLeft": ("ArrowReturn", 0, None),
    "Crop": ("Crop", 0, None),
    "Download": ("Download", 0, None),
    "Ellipsis": ("DotsHorizontal", 0, None),
    "Eye": ("Eye", 0, None),
    "EyeDropper": ("EyeDropper", 0, None),
    "EyeOff": ("EyeSlash", 0, None),
    "FilterLines": ("Menu", 0, None),
    "Grid2x2": ("Grid", 0, None),
    "Hand": ("Hand", 0, None),
    "Hash": ("FrameHash", 0, None),
    "Image": ("Image", 0, None),
    "Search": ("Search", 0, None),
    "AudioLines": ("Voice", 0, None),
    "ImageUp": ("Upload", 0, None),
    "Italic": ("TextItalics", 0, None),
    "LayoutGrid": ("Grid", 0, None),
    "Link": ("Link", 0, None),
    "List": ("ListBullet", 0, None),
    "ListFilter": ("Filter", 0, None),
    "ListOrdered": ("ListNumbered", 0, None),
    "Lock": ("Lock", 0, None),
    "LetterSpacing": ("LetterSpacing", 0, None),
    "LineHeight": ("LineHeight", 0, None),
    "Maximize": ("Expand", 0, None),
    "Maximize2": ("Expand", 0, None),
    "MessageCircle": ("Comment", 0, "CommentFilled"),
    "Minus": ("Minus", 0, None),
    "MousePointer2": ("Cursor", 0, "CursorFilled"),
    "MousePointerClick": ("Press", 0, None),
    "PanelRight": ("SidebarRight", 0, None),
    "PenLine": ("Edit", 0, None),
    "Pencil": ("Edit", 0, None),
    "Play": ("Play", 0, None),
    "Plus": ("Add", 0, None),
    "RotateCcw": ("ArrowCounterClockwise", 0, None),
    "Rows2": ("Pause", 90, None),
    "Scan": ("Frame", 0, None),
    "Send": ("PaperPlane", 0, None),
    "Slash": ("LineSegment", 0, None),
    "SlidersHorizontal": ("Filter", 0, None),
    "SmilePlus": ("SmileyAdd", 0, None),
    "Square": ("Stop", 0, None),
    "SquareRoundCorner": ("CornerTopLeft", 0, None),
    "StickyNote": ("Note", 0, None),
    "Table": ("Table", 0, None),
    "Trash2": ("Trash", 0, None),
    "TriangleAlert": ("Warning", 0, None),
    "Type": ("TextT", 0, None),
    "Underline": ("TextUnderline", 0, None),
    "Strikethrough": ("Strikethrough", 0, None),
    "SideTop": ("SideTop", 0, None),
    "SideRight": ("SideRight", 0, None),
    "SideBottom": ("SideBottom", 0, None),
    "SideLeft": ("SideLeft", 0, None),
    "CornerTopLeft": ("CornerTopLeft", 0, None),
    "CornerTopRight": ("CornerTopRight", 0, None),
    "CornerBottomRight": ("CornerBottomRight", 0, None),
    "CornerBottomLeft": ("CornerBottomLeft", 0, None),
    "Undo2": ("ArrowBendUpLeft", 0, None),
    "Video": ("Recording", 0, None),
    "WrapText": ("ArrowReturn", 0, None),
    "X": ("X", 0, None),
}

woff = sorted(glob.glob(f"{REPO}/claude-desktop/**/anthropicons*.woff2", recursive=True))[0]
size = 16
weight = glyph.weight_for(size, glyph.PRESETS["sm"][1]["regular"])
font = instantiateVariableFont(TTFont(woff), {"wght": weight, "opsz": size}, inplace=False)
upm = font["head"].unitsPerEm
# The design editor's own copy of the font (its frame shell) is newer: glyphs the app's copy
# lacks (Strikethrough) come from it, drawn at the same size and weight.
newer = sorted(glob.glob(os.path.expanduser("~/AppData/Local/Temp/claude-desktop-src/app/resources/frame/shell/fonts/anthropicons-variable.woff2")))
font2 = instantiateVariableFont(TTFont(newer[0]), {"wght": weight, "opsz": size}, inplace=False) if newer else None


# Glyphs Claude has since redrawn: taken from the newer copy, which matches claude.ai today
# (Filter is three shortening lines there, sliders in the older copy).
PREFER_NEWER = {"Filter"}


def draw(cp, newer=False):
    f = font2 if font2 is not None and (newer or cp not in font.getBestCmap()) else font
    return glyph.draw(f, cp, f["head"].unitsPerEm)


def layers(name):
    out = []
    newer = name in PREFER_NEWER
    sec = MAP["secondary"].get(name)
    if sec is not None:
        out.append((0.4, draw(sec, newer)))
    out.append((1, draw(MAP["icons"][name], newer)))
    return out


def compact(d):
    # Round to whole font units: the em is large enough that it changes nothing visible.
    return re.sub(r"-?\d+\.\d+", lambda m: str(round(float(m.group()))), d)


glyphs = {}
for lucide, (claude, rot, filled) in ICONS.items():
    for n in [claude] + ([filled] if filled else []):
        glyphs.setdefault(n, [(o, compact(d)) for o, d in layers(n)])

# The icons the app's start draws (the composer's menus, SettingSelect, the browser's annotation
# bar). They go in their own file, which those modules import, so the start doesn't carry the
# Design editor's icons: a bundle never splits a module. A module loaded at start that needs
# another one adds it here, and every module imports it from claudeIconsBasic.
BASIC = {"Check", "ChevronDown", "ChevronRight"}

HEADER = [
    "// Interface icons from the Anthropicons font (its 16 px instance),",
    "// under the lucide names the Design editor uses, so a file only changes where it imports them.",
    "// Generated by scripts/gen-claude-icons.py (skill nyxs-claude-parity's map): don't edit the paths.",
]


def glyph_lines(names):
    out = []
    for n in sorted(names):
        inner = ", ".join(f'[{o}, "{d}"]' for o, d in glyphs[n])
        out.append(f"const g{n}: Glyph = [{inner}];")
    return out


def export_lines(icons):
    out = []
    for lucide, (claude, rot, filled) in sorted(icons.items()):
        args = f'"{claude}", g{claude}' + (f", {rot}" if rot or filled else "") + (f", g{filled}" if filled else "")
        out.append(f"export const {lucide} = /* @__PURE__ */ icon({args});")
    return out


def uses(icons):
    return {n for claude, _, filled in icons.values() for n in [claude] + ([filled] if filled else [])}


basic_icons = {k: v for k, v in ICONS.items() if k in BASIC}
rest_icons = {k: v for k, v in ICONS.items() if k not in BASIC}
# Each glyph is drawn in one file only, so a glyph shared by both would need importing.
assert not uses(basic_icons) & uses(rest_icons), "a glyph is used in both files"

basic = HEADER + [
    "// The ones the app's start draws, apart from the rest (claudeIcons.tsx), which only the Design",
    "// editor and other views loaded later use. These are only exported here, so import them from",
    "// here everywhere (re-exporting them there trips the fast-refresh lint rule).",
    "",
    'import type { CSSProperties } from "react";',
    "",
    f"const UPM = {upm};",
    "",
    "/** An icon's layers: [opacity, path]; a second layer under the main one is drawn at 40 %. */",
    "export type Glyph = [number, string][];",
    "",
] + glyph_lines(uses(basic_icons)) + [
    "",
    "export interface ClaudeIconProps {",
    "  className?: string;",
    "  style?: CSSProperties;",
    "  /** Ignored: the glyph's weight is the font's own (lucide's prop, kept so callers compile). */",
    "  strokeWidth?: number;",
    '  /** `"currentColor"` draws the glyph\'s filled variant when it has one (an active tool). */',
    "  fill?: string;",
    '  "aria-label"?: string;',
    "}",
    "",
    "export function icon(name: string, glyph: Glyph, rotate = 0, filled?: Glyph) {",
    "  function ClaudeIcon({ className, style, fill, \"aria-label\": label }: ClaudeIconProps) {",
    '    const use = fill === "currentColor" && filled ? filled : glyph;',
    "    const paths = use.map(([opacity, d], i) => <path key={i} d={d} opacity={opacity < 1 ? opacity : undefined} />);",
    "    return (",
    "      <svg",
    "        viewBox={`0 0 ${UPM} ${UPM}`}",
    '        fill="currentColor"',
    "        className={className}",
    "        style={style}",
    "        role={label ? \"img\" : undefined}",
    "        aria-label={label}",
    "        aria-hidden={label ? undefined : true}",
    "      >",
    "        {rotate ? <g transform={`rotate(${rotate} ${UPM / 2} ${UPM / 2})`}>{paths}</g> : paths}",
    "      </svg>",
    "    );",
    "  }",
    "  ClaudeIcon.displayName = name;",
    "  return ClaudeIcon;",
    "}",
    "",
] + export_lines(basic_icons)

rest = HEADER + [
    "",
    'import { icon, type Glyph } from "./claudeIconsBasic";',
    "",
] + glyph_lines(uses(rest_icons)) + [""] + export_lines(rest_icons)

DIR = f"{REPO}/src/components/artifacts/design"
for name, body in (("claudeIconsBasic.tsx", basic), ("claudeIcons.tsx", rest)):
    open(f"{DIR}/{name}", "w", encoding="utf-8", newline="\n").write("\n".join(body) + "\n")
print(len(glyphs), "glyphs, weight", weight, "upm", upm)

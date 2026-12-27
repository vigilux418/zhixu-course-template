"""Subset the pinned source fonts and write WOFF files to template/fonts/.

Usage: python engine/fonts/subset.py <source-font-directory>
Keep the standard Han inventory, legacy glyphs and per-family symbol sets.
Verify source hashes before changing any distributed font.
"""
import hashlib
import io
import sys
from pathlib import Path

from fontTools import subset
from fontTools.ttLib import TTFont
from fontTools.varLib import instancer

HERE = Path(__file__).parent
OUT = HERE.parent.parent / "template" / "fonts"

SOURCES = {
    "serif": ("NotoSerifSC-wght.ttf", "050080d9255a86808f2945bffac582b31ef32bc36411ce29563b4961670c66f9"),
    "wenkai": ("LXGWWenKaiScreen.ttf", "abd13364163e3cd84372b333f2fdcee9efb848634668f1c0ce5788dcd059ee61"),
    "jbm": ("JetBrainsMono-wght.ttf", "3cfafa86e28b87184d592fef82846e8c10cb48653c62efcda34f082da225ec34"),
}
KEPT_FEATURES = {"jbm": ["ccmp", "locl"]}
FLAVOR = "woff"
GREEK = range(0x0370, 0x0400)
BLOCK_ELEMENTS = range(0x2580, 0x25A0)


def read(name):
    return (HERE / name).read_text(encoding="utf-8")


def from_ranges(text):
    """'20-22,30' -> {0x20, 0x21, 0x22, 0x30}"""
    found = set()
    for part in text.strip().split(","):
        first, _, last = part.partition("-")
        found.update(range(int(first, 16), int(last or first, 16) + 1))
    return found


def to_ranges(codepoints):
    """{0x20, 0x21, 0x22, 0x30} -> '20-22,30'"""
    runs = []
    for cp in sorted(codepoints):
        if runs and cp == runs[-1][1] + 1:
            runs[-1][1] = cp
        else:
            runs.append([cp, cp])
    return ",".join("%X" % a if a == b else "%X-%X" % (a, b) for a, b in runs)


def hanzi():
    return {ord(char) for char in read("hanzi-8105.txt") + read("hanzi-kept.txt") if not char.isspace()}


WANTED = {
    "serif": lambda: hanzi() | from_ranges(read("symbols-serif.txt")),
    "wenkai": lambda: hanzi() | from_ranges(read("symbols-wenkai.txt")),
    "jbm": lambda: from_ranges(read("symbols-jbm.txt")) | set(GREEK) | set(BLOCK_ELEMENTS),
}


def load(source_dir, name):
    file, expected = SOURCES[name]
    path = source_dir / file
    actual = hashlib.sha256(path.read_bytes()).hexdigest()
    if actual != expected:
        sys.exit("Checksum mismatch for %s. Use the version in README.md." % file)
    font = TTFont(str(path), recalcTimestamp=False)
    if name == "serif":
        instancer.instantiateVariableFont(font, {"wght": (400, 700)}, inplace=True)
        buffer = io.BytesIO()
        font.save(buffer)
        buffer.seek(0)
        font = TTFont(buffer, recalcTimestamp=False)
    return font


def make(source_dir, name):
    font = load(source_dir, name)
    covered = set(font.getBestCmap())
    wanted = WANTED[name]() & covered
    options = subset.Options()
    options.flavor = FLAVOR
    options.hinting = False
    options.desubroutinize = True
    options.notdef_outline = True
    options.name_IDs = ["*"]
    options.drop_tables += ["DSIG"]
    if name in KEPT_FEATURES:
        options.layout_features = KEPT_FEATURES[name]
    subsetter = subset.Subsetter(options)
    subsetter.populate(unicodes=wanted)
    subsetter.subset(font)
    target = OUT / (name + "." + FLAVOR)
    font.flavor = FLAVOR
    font.save(str(target))
    final = set(TTFont(str(target)).getBestCmap())
    print("%-7s %5d characters  %.2f MB" % (name, len(final), target.stat().st_size / 1048576))
    return final


def main():
    source_dir = Path(sys.argv[1])
    covered = {name: make(source_dir, name) for name in SOURCES}
    missing = hanzi() - covered["serif"]
    if missing:
        sys.exit("Body font missing glyphs: " + "".join(chr(cp) for cp in sorted(missing)))
    (OUT / "serif.ranges.txt").write_text(to_ranges(covered["serif"]) + "\n", encoding="utf-8", newline="\n")


if __name__ == "__main__":
    main()

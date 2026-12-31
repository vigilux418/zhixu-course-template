"""Rebuild offline interface fonts from pinned inputs. See README.md."""

import hashlib
import sys
from io import BytesIO
from pathlib import Path

from fontTools import subset
from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont

HERE = Path(__file__).resolve().parent
OUT = HERE.parent.parent / "template" / "fonts"
INPUTS = {
    "inter.ttf": "29160a80ff49ddcab2c97711247e08b1fab27a484a329ce8b813d820dc559031",
    "notosanssc.ttf": "a3041811a78c361b1de50f953c805e0244951c21c5bd412f7232ef0d899af0da",
    "inter-OFL.txt": "5b9321a4298cfeb6b34354164a1c3afc3db114569984c502b9b35d988fd58c57",
    "notosanssc-OFL.txt": "1c05c68c34f9708415aada51f17e1b0092d2cea709bf4a94cd38114f9e73d7d9",
}


def controls():
    """Keep interface Han characters independent of the course being packed."""
    points = set()
    for path in (HERE.parent / "src").rglob("*"):
        if path.suffix in {".css", ".js"}:
            points.update(ord(c) for c in path.read_text(encoding="utf8") if "\u3400" <= c <= "\u9fff")
    return points


def build(data, family, points):
    font = TTFont(BytesIO(data), recalcTimestamp=False)
    options = subset.Options()
    options.hinting = False
    options.name_IDs = ["*"]
    options.layout_features += ["tnum", "lnum"]
    subsetter = subset.Subsetter(options)
    subsetter.populate(unicodes=points)
    subsetter.subset(font)
    axes = {"wght": (400, 400, 700)}
    if any(axis.axisTag == "opsz" for axis in font["fvar"].axes):
        axes["opsz"] = 14
    instantiateVariableFont(font, axes, inplace=True)

    # Assign distinct subset names while retaining original copyright and license entries.
    ps = family.replace(" ", "")
    names = {1: family, 2: "Regular", 3: ps + "-Regular", 4: family + " Regular",
             6: ps + "-Regular", 16: family, 17: "Regular", 25: ps}
    for row in font["name"].names:
        if row.nameID in names:
            row.string = names[row.nameID].encode(row.getEncoding())
    result = BytesIO()
    font.flavor = "woff2"
    font.save(result)
    check = TTFont(BytesIO(result.getvalue()))
    if check["name"].getDebugName(1) != family or not check["name"].getDebugName(13):
        sys.exit("Invalid name or license metadata in " + family)
    return result.getvalue(), set(check.getBestCmap())


def main(source):
    files = {}
    for name, digest in INPUTS.items():
        data = (source / name).read_bytes()
        if hashlib.sha256(data).hexdigest() != digest:
            sys.exit("Checksum mismatch for " + name)
        files[name] = data

    latin = set(range(32, 0x180)) | set(range(0x2000, 0x2070)) | {0x2192, 0x2318, 0x2713}
    han = controls()
    cjk = han | set(range(0x3000, 0x3040)) | set(range(0xFF01, 0xFF66))
    ui, ui_map = build(files["inter.ttf"], "Zhixu UI", latin)
    sc, sc_map = build(files["notosanssc.ttf"], "Zhixu UI SC", cjk)
    if han - sc_map or set(range(32, 127)) - ui_map:
        sys.exit("Missing required interface glyphs")
    for name, data in [
        ("ui.woff2", ui), ("ui-sc.woff2", sc),
        ("OFL-Inter.txt", files["inter-OFL.txt"]), ("OFL-NotoSansSC.txt", files["notosanssc-OFL.txt"]),
    ]:
        (OUT / name).write_bytes(data)
        print(name, len(data), hashlib.sha256(data).hexdigest())
    print("Interface Han coverage:", len(han))


if __name__ == "__main__":
    main(Path(sys.argv[1]))

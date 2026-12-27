# Offline fonts

| Family | Version | Output |
| --- | --- | --- |
| Noto Serif SC | 2.003-H1 | `serif.woff` |
| LXGW WenKai Screen | 1.530 | `wenkai.woff` |
| JetBrains Mono | 2.305 | `jbm.woff` |

These fonts are distributed under SIL OFL 1.1. See the [license files](../../template/fonts/), including the separate KaTeX font notice.

## Rebuild

Install Python 3 and fontTools. Place these exact source files in one directory. The script checks their SHA-256 digests before subsetting. If a moving upstream URL produces a different version, locate the pinned file in its history.

| Input | Source | SHA-256 |
| --- | --- | --- |
| `NotoSerifSC-wght.ttf` | <https://github.com/google/fonts/raw/main/ofl/notoserifsc/NotoSerifSC%5Bwght%5D.ttf> | `050080d9255a86808f2945bffac582b31ef32bc36411ce29563b4961670c66f9` |
| `LXGWWenKaiScreen.ttf` | <https://github.com/lxgw/LxgwWenKai-Screen/releases/download/v1.530/LXGWWenKaiScreen.ttf> | `abd13364163e3cd84372b333f2fdcee9efb848634668f1c0ce5788dcd059ee61` |
| `JetBrainsMono-wght.ttf` | <https://github.com/JetBrains/JetBrainsMono/raw/02bb50b082dad9ef8a0f33ac393839202b760223/fonts/variable/JetBrainsMono%5Bwght%5D.ttf> | `3cfafa86e28b87184d592fef82846e8c10cb48653c62efcda34f082da225ec34` |

Run `python engine/fonts/subset.py <source-directory>` from the repository root. The script updates the WOFF files and `serif.ranges.txt`. Run the font checks and `zx look` after a rebuild.

The two Chinese text fonts include 8,105 standard characters and 125 supplemental characters. See the [source inventory](https://github.com/jaywcjlove/table-of-general-standard-chinese-characters/blob/main/data/characters.txt) and [license](LICENSE-hanzi-8105.txt). The body font retains weights 400–700. Symbol ranges live in `symbols-*.txt`. The monospace subset includes Greek and block elements and disables programming ligatures so code characters remain distinguishable.

The reader uses WOFF for the three larger fonts to reduce local decoding time. KaTeX keeps its original WOFF2 files.

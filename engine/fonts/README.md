# Offline fonts

| Family | Version | Output |
| --- | --- | --- |
| Noto Serif SC | 2.003-H1 | `serif.woff` |
| LXGW WenKai Screen | 1.530 | `wenkai.woff` |
| JetBrains Mono | 2.305 | `jbm.woff` |
| Inter | 4.001 | `ui.woff2` |
| Noto Sans SC | 2.004-H2 | `ui-sc.woff2` |

These fonts are distributed under SIL OFL 1.1. See the [license files](../../template/fonts/), including the separate KaTeX font notice.

## Rebuild interface fonts

Use Python 3, fontTools 4.68.0 and Brotli 1.2.1 to reproduce the WOFF2 subsets. Save these four upstream files under the local names below. Run `python -B engine/fonts/ui.py <source-directory>` when changing interface copy. The script checks all four source digests before writing. It assigns the subsets distinct names, preserves copyright and license metadata and copies both OFL notices into the template. Course authors can use the shipped fonts without installing Python.

| Local input | Google Fonts source |
| --- | --- |
| `inter.ttf` | [Inter variable](https://github.com/google/fonts/raw/main/ofl/inter/Inter%5Bopsz,wght%5D.ttf) |
| `inter-OFL.txt` | [Inter license](https://raw.githubusercontent.com/google/fonts/main/ofl/inter/OFL.txt) |
| `notosanssc.ttf` | [Noto Sans SC variable](https://github.com/google/fonts/raw/main/ofl/notosanssc/NotoSansSC%5Bwght%5D.ttf) |
| `notosanssc-OFL.txt` | [Noto Sans SC license](https://raw.githubusercontent.com/google/fonts/main/ofl/notosanssc/OFL.txt) |

Both interface faces retain weights 400–700. Inter uses the 14 pt optical design and keeps tabular numerals. The Chinese subset covers Han characters in reader JS and CSS, along with CJK punctuation. Course-specific names and text can use the next face in the font stack. The subset is independent of private courses.

## Rebuild reading fonts

Install Python 3 and fontTools. Place these exact source files in one directory. The script checks their SHA-256 digests before subsetting. If a moving upstream URL produces a different version, locate the pinned file in its history.

| Input | Source | SHA-256 |
| --- | --- | --- |
| `NotoSerifSC-wght.ttf` | <https://github.com/google/fonts/raw/main/ofl/notoserifsc/NotoSerifSC%5Bwght%5D.ttf> | `050080d9255a86808f2945bffac582b31ef32bc36411ce29563b4961670c66f9` |
| `LXGWWenKaiScreen.ttf` | <https://github.com/lxgw/LxgwWenKai-Screen/releases/download/v1.530/LXGWWenKaiScreen.ttf> | `abd13364163e3cd84372b333f2fdcee9efb848634668f1c0ce5788dcd059ee61` |
| `JetBrainsMono-wght.ttf` | <https://github.com/JetBrains/JetBrainsMono/raw/02bb50b082dad9ef8a0f33ac393839202b760223/fonts/variable/JetBrainsMono%5Bwght%5D.ttf> | `3cfafa86e28b87184d592fef82846e8c10cb48653c62efcda34f082da225ec34` |

Run `python engine/fonts/subset.py <source-directory>` from the repository root. The script updates the WOFF files and `serif.ranges.txt`. Run the font checks and `zx look` after a rebuild.

The two Chinese text fonts include 8,105 standard characters and 125 supplemental characters. See the [source inventory](https://github.com/jaywcjlove/table-of-general-standard-chinese-characters/blob/main/data/characters.txt) and [license](LICENSE-hanzi-8105.txt). The body font retains weights 400–700. Symbol ranges live in `symbols-*.txt`. The monospace subset includes Greek and block elements and disables programming ligatures so code characters remain distinguishable.

The reader uses WOFF for the three larger fonts to reduce local decoding time. KaTeX keeps its original WOFF2 files.

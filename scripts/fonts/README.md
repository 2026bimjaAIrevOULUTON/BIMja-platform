Source: https://github.com/googlefonts/roboto
38062f4b4a0be4346d07a928408da21602545e9e

Run `python3 scripts/fonts/subset.py /path/to/pinned/roboto` with fonttools 4.61.1. Subsets retain WinAnsi glyphs and omit hinting. Font licence is Apache-2.0. PDFs now embed the fonts and ToUnicode maps; the existing WinAnsi text repertoire is unchanged. Non-Latin drawing text still needs a Unicode layout/font pipeline.

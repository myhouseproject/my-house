# Drawing fonts

`DejaVuSansCondensed-subset.ttf` and `DejaVuSansCondensed-Bold-subset.ttf` are subsets of DejaVu Sans Condensed
(licence: `LICENSE-DejaVu.txt` – Bitstream Vera licence, DejaVu changes public domain). They cover Basic Latin,
Latin-1, Latin Extended-A (all Polish diacritics ąćęłńóśźż ĄĆĘŁŃÓŚŹŻ), dashes, quotes („ ”), ×, ±, °, ², ³, arrows and a
few drawing symbols. They are embedded in every vector PDF (sdk/drawing/pdf.ts) and drive text layout.

`font-regular.ts`, `font-bold.ts` (base64 of the TTFs) and `metrics-data.ts` (code point → glyph id + advance) are
generated – do not edit by hand. Regenerate (fontTools):

```bash
pyftsubset DejaVuSansCondensed.ttf --unicodes="U+0020-007E,U+00A0-017F,U+2013-2014,U+2018-201E,U+2022,U+2026,U+2030,U+2032-2033,U+2190-2193,U+2205,U+2212,U+2264-2265,U+2300,U+2713,U+2717,U+25B2,U+25BC,U+25CF,U+25CB,U+25A0,U+25A1" \
  --no-hinting --desubroutinize --drop-tables+=FFTM,GPOS,GSUB,GDEF,kern --name-IDs='*' --output-file=DejaVuSansCondensed-subset.ttf
# same for -Bold; then base64 -w0 into font-*.ts and dump cmap/hmtx into metrics-data.ts
```

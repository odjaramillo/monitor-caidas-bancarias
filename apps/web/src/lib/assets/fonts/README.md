# Fonts

The app serves one font file, from its own origin: no CDN and no remote font.

| File                 | Family                    | Licence                 |
| -------------------- | ------------------------- | ----------------------- |
| `ubuntu-latin.woff2` | Ubuntu derivative Monitor | Ubuntu Font Licence 1.0 |

The licence text is in `UFL-Ubuntu.txt`, next to the file. The copyright notice and the licence
name are also in the `name` table of the font.

## What the file is

`ubuntu-latin.woff2` is a Modified Version of Ubuntu (`Ubuntu[wdth,wght].ttf`, version 0.869, by
Canonical and Dalton Maag). The licence asks a Modified Version that looks like the original to
keep the original name and add "derivative X", so the family is **Ubuntu derivative Monitor**. The
CSS uses the same name. This is what changed:

- **Characters.** Only the Latin subset that Spanish needs: Basic Latin, Latin-1, the punctuation
  of U+2013 to U+2026, the euro sign, the trade mark sign, the minus sign and two arrows.
- **Axes.** The width axis is fixed at its default (100). The weight axis keeps 400 to 800, so one
  file serves every weight of the design.
- **Layout.** Only the `kern` feature stays, so the pairs of letters keep their kerning.
- **Names.** The family, full name, PostScript name and unique ID carry the new name.
- **Format.** WOFF2, with Brotli. The `glyf` and `loca` tables use the null transform.

The arrow `→` of the pair names is not in Ubuntu. The browser takes it from the system font.

## How to build it again

The subset used HarfBuzz 12 (`libharfbuzz-subset`) with these calls: `hb_subset_input_unicode_set`
for the characters, `hb_subset_input_set` with the layout feature set `kern`,
`hb_subset_input_pin_axis_to_default` for `wdth` and `hb_subset_input_set_axis_range` for `wght`
(400 to 800). A short script then renamed the family and wrote the WOFF2 container. The source font
is the Ubuntu package of the operating system (`fonts-ubuntu`).

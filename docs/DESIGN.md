# Vesper design spec ("in-world android terminal")

The desktop should feel like the real software an android unit uses inside a sci-fi world: calm, precise, dark glass,
thin silver lines, violet light. ORIGINAL — never copy any game's UI, logo or names.

## Palette
| token | hex | use |
|---|---|---|
| void | #0d0c12 | deepest background |
| graphite | #16141d | window/panel base |
| panel | #1d1a26 | raised surfaces |
| line | #3a3550 | 1px borders, separators |
| muted | #8a8698 | secondary text |
| silver | #c8c5d3 | primary text |
| white | #efedf5 | highlights, headings |
| lavender | #a99bff | accent text, icons |
| violet | #7c5cff | primary accent, selection |
| deep | #4b3a9a | accent fills |
| ok | #7fe0c0 | success |
| warn | #ffc46b | warning |
| alert | #ff5c7a | error |

## Type
- Headings / labels: **Rajdhani SemiBold**, UPPERCASE, letter-spacing ~0.2em
- UI text: **Inter** 10.5–11 pt
- Data / terminal: **JetBrains Mono Nerd Font** (terminal), **Share Tech Mono** (HUD numbers)

## Motifs
- 1px lines in `line` color, corner brackets ⌜ ⌟ on focused panels, small index numbers `01 02 03`
- the four-point star ✦ as the system emblem
- dark translucent glass (blur) instead of flat colors; radius small (6–10px), never bubbly
- uppercase micro-labels: `SYSTEM // CORE`, `UNIT-01`, `STATUS: NOMINAL`
- motion: short, precise fades/slides (150–250 ms); a faint scanline/glitch only on boot and on errors

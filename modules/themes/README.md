# Vesper themes

One theme file (`themes.js`) drives the game library page **and** the desktop.

    vesper-theme --list          # vesper ivory lunar neon deep
    vesper-theme neon            # switch everything (≈20 s the first time a wallpaper still is rendered)

Also in the ✦ menu → THEMES tab.

What a switch changes: shell stylesheet (top bar, menus, quick settings, ✦ menu, HUD widgets, rail colours),
GTK3/4 app colours + Yaru accent + title font, the live wallpaper shader (+ a still for Remote Desktop / lock screen),
the window open/close glitch colour/strength (Burn My Windows), kitty colours, and the game library's default theme.

Files: `templates/` (tokenised shell.css, gtk.css, wall.glsl — edit these, not the generated files),
`extras/` (window-effect profiles and the kitty config),
`render-still.py` (WebGL still renderer, venv ~/.local/share/vesper/venv).
Comfort rules baked into the templates: no solid white blocks (selected rows/tabs/buttons are tinted), soft "white"
text (#e4e1ec-ish, never #fff), brighter grey labels for daylight, glows at about half strength, dimmer wallpaper light.

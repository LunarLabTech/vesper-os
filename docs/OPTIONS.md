# Every install option, explained

> Generated from `options.yaml` by `tools/gen_docs.py`. Unsure about one? Copy its section into an AI assistant and ask
> *"What does this do on my computer, and should I turn it on?"*

## Presets

| Preset | What you get | Turned off |
|---|---|---|
| **Full** (`--preset full`) | Everything on. Best on a recent PC with a decent GPU. | — |
| **Light (old laptop)** (`--preset light`) | The look and the menus, but no animated wallpaper, no AI, fewer effects. Made for old laptops (tested in a VM set up like a 2011 laptop: 2 slow cores, 4 GB RAM, no graphics card; not yet on a real one). | `look.wallpaper-live`, `look.blur`, `look.window-effects`, `look.wallpaper-stills`, `ai.local-llm`, `ai.game-text`, `study.hermes`, `gaming.art-hd`, `shell.startup-sound` |
| **No AI** (`--preset no-ai`) | Everything except the parts that use AI models. Good for PCs without a strong GPU. | `ai.local-llm`, `ai.game-text`, `study.hermes`, `study.tutors`, `study.menu`, `ai.menu` |
| **Minimal** (`--preset minimal`) | Just the colours, fonts and the Home menu. Nothing runs in the background. | `look.wallpaper-live`, `look.wallpaper-stills`, `look.blur`, `look.window-effects`, `look.icons-cursor`, `look.terminal`, `shell.side-rail`, `shell.widgets`, `shell.sounds`, `shell.startup-sound`, `shell.gamepad`, `gaming.library`, `gaming.helper`, `gaming.art-hd`, `gaming.gamemode`, `gaming.menu`, `apps.orrery`, `apps.coldwave`, `study.notebook`, `study.orrery`, `study.tutors`, `study.hermes`, `study.faith-islam`, `study.menu`, `ai.local-llm`, `ai.game-text`, `ai.menu` |

## Look & feel

### Fonts (Rajdhani, Inter, JetBrains Mono, Share Tech Mono…)
`look.fonts` · default **on**

- **What it does:** Installs the open-licence fonts the design uses for headings, interface text, numbers and the terminal.
- **What it changes:** Copies the bundled .ttf files into ~/.local/share/fonts/vesper, installs the fonts-jetbrains-mono package for code, and refreshes the font cache. Existing fonts are not touched.
- **What it needs:** Nothing.
- **How heavy:** About 5 MB of disk. No runtime cost.
- **How to undo:** Deletes ~/.local/share/fonts/vesper (the JetBrains Mono package stays; remove it with apt if you like).
- **APT packages:** `fonts-jetbrains-mono`

### App colours (GTK 3/4 + libadwaita)
`look.gtk-colours` · default **on**

- **What it does:** Recolours normal apps (Files, Settings, Text Editor…) to match the active theme: dark glass, soft text, accent colour.
- **What it changes:** Writes ~/.config/gtk-3.0/gtk.css and ~/.config/gtk-4.0/gtk.css (your old files are backed up to ~/.local/share/vesper/backup) and sets the dark colour scheme + accent with gsettings.
- **What it needs:** GNOME 45 or newer.
- **How heavy:** None.
- **How to undo:** Restores your backed-up gtk.css files and the previous gsettings values.
- **Also turns on:** `look.fonts`

### Theme switcher (5 themes: Vesper, Ivory Edge, Lunar Lab, Neon Grid, Deep Space)
`look.themes` · default **on**

- **What it does:** One command or menu click restyles the whole desktop in place (no flicker, open apps keep running): shell, apps, wallpaper, terminal colours, window effects and the game library. Theme Studio mixes them: give the side bar one theme and the rest another, or pick your own colours for everything or for one part.
- **What it changes:** Installs ~/.local/bin/vesper-theme, ~/.local/bin/theme-studio (plus its menu entry) and the templates in ~/.local/share/vesper/themes. Writes ~/.config/vesper/theme.json when you switch and ~/.config/vesper/mix.json when you mix.
- **What it needs:** python3 and nodejs (nodejs reads the shared theme file); Theme Studio also needs GTK 4 and libadwaita for Python.
- **How heavy:** Only while switching (a second or two).
- **How to undo:** Removes the command and ~/.local/share/vesper/themes; the default theme stays applied until you also untick App colours.
- **Also turns on:** `look.fonts`
- **APT packages:** `nodejs` `python3-gi` `gir1.2-adw-1`

### Live shader wallpaper (animated)
`look.wallpaper-live` · default **on**

- **What it does:** A slow, animated GPU wallpaper behind your windows. It pauses itself in fullscreen games, under heavy GPU load, on battery and in Remote Desktop.
- **What it changes:** Part of the shell extension; turns the extension's 'wallpaper' setting on.
- **What it needs:** Any GPU with working OpenGL (Intel HD 3000 or newer is enough at a low frame rate).
- **How heavy:** Small but constant GPU use while visible (default 30 fps, adjustable). Turn off on old laptops or to save battery.
- **How to undo:** Untick: the setting is switched off; a still image is used instead.
- **Also turns on:** `shell.extension`

### Pre-rendered wallpaper stills (for Remote Desktop and the lock screen)
`look.wallpaper-stills` · default **on**

- **What it does:** Renders each shader once to a PNG, used for Remote Desktop sessions, the lock screen and when the live wallpaper is off.
- **What it changes:** Creates a small Python venv in ~/.local/share/vesper/venv with Playwright + headless Chromium to render the stills.
- **What it needs:** About 400 MB of disk for the headless browser.
- **How heavy:** A few seconds once per theme. Nothing afterwards.
- **How to undo:** Deletes the venv; the bundled stills keep working.
- **APT packages:** `python3-venv`

### Glass blur (Blur my Shell extension)
`look.blur` · default **on**

- **What it does:** Frosted-glass blur behind the panel, overview and menus.
- **What it changes:** Installs and enables the 'Blur my Shell' extension from extensions.gnome.org.
- **What it needs:** Internet during install.
- **How heavy:** Some GPU use whenever blurred surfaces are visible. Skip on weak GPUs.
- **How to undo:** Disables and removes the extension.

### Glitch window open/close effect (Burn My Windows)
`look.window-effects` · default **on**

- **What it does:** A short sci-fi glitch when windows open and close, coloured by the theme.
- **What it changes:** Installs and enables 'Burn My Windows' with a Vesper profile in ~/.config/burn-my-windows/profiles.
- **What it needs:** Internet during install.
- **How heavy:** A tiny GPU burst per window open/close.
- **How to undo:** Disables and removes the extension and the profile.

### Icons and cursor (Papirus-Dark, Bibata)
`look.icons-cursor` · default **on**

- **What it does:** Clean dark icon theme and a modern cursor.
- **What it changes:** Installs the papirus-icon-theme and bibata-cursor-theme packages, then selects them (your previous choice is remembered).
- **What it needs:** sudo for the icon package.
- **How heavy:** About 60 MB of disk.
- **How to undo:** Switches back to your previous icon and cursor themes (packages stay; remove with apt if you like).
- **APT packages:** `papirus-icon-theme` `bibata-cursor-theme`

### kitty terminal with theme colours (Super+Return)
`look.terminal` · default **on**

- **What it does:** Installs the kitty terminal, themed to match, and binds Super+Return to it.
- **What it changes:** Installs kitty, writes ~/.config/kitty/kitty.conf (backup kept) and adds one custom keyboard shortcut.
- **What it needs:** sudo.
- **How heavy:** None until you open it.
- **How to undo:** Restores your kitty.conf and removes the shortcut.
- **APT packages:** `kitty`


## Desktop shell

### Vesper Shell extension (required for everything in this group)
`shell.extension` · default **on**

- **What it does:** The GNOME Shell extension that adds the parts below. On its own it only loads the theme colours.
- **What it changes:** Copies vesper@vesper-os to ~/.local/share/gnome-shell/extensions and enables it. Takes effect after you log out and in.
- **What it needs:** GNOME Shell 50 (Ubuntu 26.04). Other versions: see docs/PORTING.md.
- **How heavy:** A few MB of RAM inside gnome-shell.
- **How to undo:** Disables and deletes the extension.

### Home menu (Super+G or a gamepad's Guide button)
`shell.home-menu` · default **on**

- **What it does:** A full-screen console-style menu with tabs (Games, Learn, Projects, AI, Media, Themes, System). Fully editable in ~/.config/vesper/menu.json.
- **What it changes:** Extension setting; writes your menu to ~/.config/vesper/menu.json (only items whose options you installed).
- **What it needs:** Nothing.
- **How heavy:** Only while open.
- **How to undo:** Untick to hide the menu; delete menu.json to go back to the default.
- **Also turns on:** `shell.extension`

### Game-style side rail (replaces the dock and the top bar)
`shell.side-rail` · default **on**

- **What it does:** A slim 'blade' on the left with your apps, hover reactions, a launch animation, and the clock, tray and status icons at the top.
- **What it changes:** Extension setting; hides Ubuntu's dock and top bar while active (they come back if you untick it).
- **What it needs:** Nothing.
- **How heavy:** Tiny.
- **How to undo:** Untick: the normal dock and top bar return.
- **Also turns on:** `shell.extension`

### Desktop HUD widgets (vitals, processes, companion lines)
`shell.widgets` · default **on**

- **What it does:** CPU, GPU, memory, temperature, disk and network gauges on the desktop, a list of background services you choose, and short in-world lines from your 'unit'.
- **What it changes:** Extension setting. Services to watch go in ~/.config/vesper/shell.json → "watch".
- **What it needs:** Temperature needs lm-sensors-compatible hardware (k10temp / coretemp).
- **How heavy:** Reads /proc and /sys once a second while the desktop is visible.
- **How to undo:** Untick to hide them.
- **Also turns on:** `shell.extension`

### UI sounds
`shell.sounds` · default **on**

- **What it does:** Soft clicks and chimes in the menu and for notifications.
- **What it changes:** Extension setting.
- **What it needs:** Nothing.
- **How heavy:** None.
- **How to undo:** Untick.
- **Also turns on:** `shell.extension`

### Startup fanfare at login
`shell.startup-sound` · default **on**

- **What it does:** A short sound once per login.
- **What it changes:** Extension setting.
- **What it needs:** Nothing.
- **How heavy:** None.
- **How to undo:** Untick.
- **Also turns on:** `shell.sounds`

### Gamepad navigation in the Home menu
`shell.gamepad` · default **on**

- **What it does:** Move through the Home menu with a controller (D-pad/stick, A to open, B to go back, Guide to toggle).
- **What it changes:** Extension reads /dev/input/js*. Your user must be in the 'input' group (the installer asks before adding you).
- **What it needs:** A controller that Linux sees as a joystick.
- **How heavy:** None when no controller is connected.
- **How to undo:** Untick; optionally remove yourself from the input group.
- **Also turns on:** `shell.home-menu`


## Gaming

### Game library (Steam games with art, themes, achievements, Play/Stop)
`gaming.library` · default **on**

- **What it does:** A full-screen library of your Steam games in several art styles, with exact names, accent colours from the cover, achievements and a big PLAY / STOP button that works like Steam's.
- **What it changes:** Installs the page in ~/.local/share/vesper/library, the art builder (gamethemer) and a desktop entry. Game data goes to ~/.local/share/vesper/games.
- **What it needs:** Steam. Optional: a free Steam Web API key (for the exact owned list, family games and rarity).
- **How heavy:** Downloads cover art once per game (a few MB each). The page is static HTML.
- **How to undo:** Deletes the page, the data folder and the desktop entry.
- **APT packages:** `python3-pil` `python3-requests`

### Library helper service (Play/Stop, achievements, owned-games sync)
`gaming.helper` · default **on**

- **What it does:** A tiny local service on 127.0.0.1:47631 that starts and stops games, reads achievements from Steam's local files and syncs your owned list every 3 hours.
- **What it changes:** Installs vesper-gamed.py and a systemd user service (vesper-gamed). Your API key, if you give one, is stored only in ~/.config/vesper/steam.json (readable by you only).
- **What it needs:** Steam.
- **How heavy:** About 20 MB of RAM, idle almost all the time. Only reachable from this computer.
- **How to undo:** Stops and removes the service and its cache.
- **Also turns on:** `gaming.library`

### HD covers, blurred backdrops, player counts and review scores
`gaming.art-hd` · default **on**

- **What it does:** Extra polish for the library: high-resolution covers, background blurs, current player counts and Steam review scores.
- **What it changes:** Runs once after install and daily via a systemd user timer; stores images in ~/.local/share/vesper/games.
- **What it needs:** Internet.
- **How heavy:** More disk (roughly 5–10 MB per game) and a short daily network job.
- **How to undo:** Removes the timer and the extra images.
- **Also turns on:** `gaming.library`

### Game Mode (pause background jobs, open the library full-screen)
`gaming.gamemode` · default **on**

- **What it does:** One click or Super+Shift+G: runs your pause hooks (e.g. stop AI jobs, unload models), pauses the live wallpaper and opens the library in kiosk mode. Closing it resumes everything.
- **What it changes:** Installs ~/.local/bin/vesper-gamemode and one keyboard shortcut. Hooks are your own commands in ~/.config/vesper/shell.json.
- **What it needs:** Firefox (snap or deb).
- **How heavy:** None until used.
- **How to undo:** Removes the command and the shortcut.
- **Also turns on:** `gaming.library`

### Games tab in the Home menu
`gaming.menu` · default **on**

- **What it does:** Shows the Games tab (Game Mode, library, Steam, downloads).
- **What it changes:** Adds the tab to ~/.config/vesper/menu.json.
- **What it needs:** Nothing.
- **How heavy:** None.
- **How to undo:** Untick to drop the tab.
- **Also turns on:** `shell.home-menu`


## Apps

### Orrery (browse folders as a living solar system)
`apps.orrery` · default **on**

- **What it does:** Your folders become a galaxy: top folders are star systems, subfolders planets and moons, files features. Click to fly in; open anything from the side panel.
- **What it changes:** Installs the app in ~/.local/share/vesper/orrery and a desktop entry. Which folders appear is set in ~/.config/vesper/orrery.json.
- **What it needs:** python3-gi, GTK 4, pycairo (all standard on Ubuntu).
- **How heavy:** Light: draws at about 10 ms per frame; idle when the window is hidden.
- **How to undo:** Removes the app and the desktop entry.
- **APT packages:** `python3-gi` `python3-gi-cairo` `gir1.2-gtk-4.0`

### Coldwave (music deck on the rail + Tidehouse scene)
`apps.coldwave` · default **off**

- **What it does:** A music player that lives on the rail: a cassette at the bottom shows what plays (click = deck, middle click = play/pause, scroll = next/previous, right click = menu). The deck has animated stages (pixel, 3D, ink) that follow your theme, a Visuals panel, a Cover Studio that takes the thumbnail out of YouTube MP4s or lets you design one, an Unfinished list for songs you want to trim, and Tidehouse: a full-screen night harbour that plays along with the music, made for a second monitor. It comes with 13 free classical recordings (public domain / CC0, listed in CREDITS.md) so you can see it working; add your own music by dropping files onto the deck.
- **What it changes:** Installs into ~/.local/share/vesper/coldwave (the app, Electron 45 and the demo songs), a 'coldwave' command in ~/.local/bin, a menu entry, a user service that keeps it running in the background, and the shortcuts Super+Shift+M (deck) and Super+Shift+O (Tidehouse). Songs you add (and their covers, videos and Coldwave's lists) are kept in your Music folder under Music/Coldwave; Coldwave's settings are in ~/.config/Coldwave.
- **What it needs:** About 330 MB of disk and an internet connection during install (Electron from GitHub, songs from Wikimedia Commons; every download is checksum-checked). The cassette lives on the side rail, so the rail is turned on too.
- **How heavy:** Light while hidden (about 30 MB RAM for the player). Tidehouse uses the GPU while it is on screen, runs at 15 frames per second when paused and stops completely when hidden.
- **How to undo:** Removes the app, Electron, the demo songs, the service, the menu entry and both shortcuts. Music/Coldwave (the songs you added) and ~/.config/Coldwave (settings, playlists) are kept, so a reinstall finds everything again; delete them yourself if you want them gone.
- **Also turns on:** `shell.side-rail`


## Study system

### Study notebook (~/Studio/Team: plan, schedule, progress, journal)
`study.notebook` · default **on**

- **What it does:** A plain-text folder where you (and optional AI tutors) keep your plan, schedule, progress and daily journal. Works with no AI at all.
- **What it changes:** Creates ~/Studio/Team with starter files. Never overwrites existing notes.
- **What it needs:** Nothing.
- **How heavy:** None.
- **How to undo:** Left in place (it's your notes). Delete the folder yourself if you want.

### Learning galaxy (subjects as planets with progress rings)
`study.orrery` · default **on**

- **What it does:** Adds a LEARN system to the Orrery: one planet per subject, a progress ring from your progress notes, and the tutor's portrait if you set one.
- **What it changes:** Creates ~/Studio/Learn/<NN Subject>/.planet.json and adds it to the Orrery config.
- **What it needs:** Nothing extra.
- **How heavy:** None.
- **How to undo:** Removes the LEARN entry from the Orrery config (folders stay).
- **Also turns on:** `apps.orrery`, `study.notebook`

### AI tutor prompts (one tutor per subject, editable in tutors.yaml)
`study.tutors` · default **on**

- **What it does:** Writes a ready system prompt for each tutor (lead coach, Python, maths, AI, robotics, path, languages, faith, health) that you can paste into ANY chat app or local model. Pick which tutors you want.
- **What it changes:** Writes ~/Studio/Team/prompts/<id>.md from modules/study/tutors.yaml and your details in ~/.config/vesper/study.json.
- **What it needs:** Any AI chat (cloud or local). No GPU needed for the prompts themselves.
- **How heavy:** None.
- **How to undo:** Deletes the prompts folder.
- **Also turns on:** `study.notebook`

### Run the tutors as Hermes Agent profiles (chat on Discord/Telegram/CLI)
`study.hermes` · default **off**

- **What it does:** If you use Hermes Agent, creates one profile per tutor so each tutor lives in its own chat channel with memory and file access to ~/Studio.
- **What it changes:** Runs `hermes profile create` per tutor and writes each SOUL.md. Does not install Hermes itself.
- **What it needs:** Hermes Agent already installed, plus a model to run it (local GPU or a cloud API key).
- **How heavy:** Whatever your model costs: local models need a strong GPU; cloud models cost money per message.
- **How to undo:** Deletes the created profiles.
- **Also turns on:** `study.tutors`

### Quran lookup tool for the faith tutor (exact text, never from memory)
`study.faith-islam` · default **off**

- **What it does:** Downloads the verified Tanzil Quran text and an English translation, plus ayah.py so the tutor quotes exact ayat (e.g. `ayah.py 112:1-4 --audio`) and a hifz (memorisation) tracker.
- **What it changes:** Downloads two text files from tanzil.net into ~/Studio/Team/quran.
- **What it needs:** Internet during install.
- **How heavy:** About 2 MB.
- **How to undo:** Deletes ~/Studio/Team/quran.
- **Also turns on:** `study.tutors`

### Learn tab in the Home menu
`study.menu` · default **on**

- **What it does:** Shows the Learn tab (learning galaxy, study hall link, notebook).
- **What it changes:** Adds the tab to ~/.config/vesper/menu.json.
- **What it needs:** Nothing.
- **How heavy:** None.
- **How to undo:** Untick to drop the tab.
- **Also turns on:** `shell.home-menu`, `study.notebook`


## AI (all optional)

### Connect a local LLM server (LM Studio, llama.cpp, Ollama…)
`ai.local-llm` · default **off**

- **What it does:** Tells Vesper where your OpenAI-compatible model server is, so the parts below can use it. Vesper does not install a model or a server.
- **What it changes:** Writes ~/.config/vesper/ai.json ({enabled, url, model}).
- **What it needs:** A model server you run yourself. Small models run on CPU; good ones want a GPU with 8 GB+ or lots of unified memory.
- **How heavy:** Nothing by itself; the model costs RAM/VRAM while loaded.
- **How to undo:** Deletes ai.json; everything falls back to non-AI behaviour.

### AI-written in-world text for each game in the library
`ai.game-text` · default **off**

- **What it does:** The library's flavour text (radio callsigns, terminal boot lines, versus stats, mood lines) is written by your local model instead of templates.
- **What it changes:** gamethemer uses the server in ai.json when it themes new games.
- **What it needs:** ai.local-llm.
- **How heavy:** A few seconds of model time per new game.
- **How to undo:** Untick: templates are used again.
- **Also turns on:** `ai.local-llm`, `gaming.library`

### AI Studio tab in the Home menu
`ai.menu` · default **off**

- **What it does:** Shows the AI tab with shortcuts to LM Studio and ComfyUI if you have them.
- **What it changes:** Adds the tab to ~/.config/vesper/menu.json.
- **What it needs:** Nothing.
- **How heavy:** None.
- **How to undo:** Untick to drop the tab.
- **Also turns on:** `shell.home-menu`


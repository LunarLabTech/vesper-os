# ✦ Vesper-OS

**Vesper-OS restyles the GNOME desktop on Ubuntu into a calm, game-console-style desktop.** You get a glass side
rail, a full-screen Home menu, a live animated wallpaper, a Steam game library, a folder browser drawn as a solar
system, and an optional study notebook with AI tutor prompts. Every part is a checkbox: take only what you like.
It is not a separate operating system; it is a set of add-ons for your existing Ubuntu desktop, and `./uninstall.sh` removes them.

![The Vesper desktop with the Full preset](screenshots/desktop-full.png)

More screenshots in [`screenshots/`](screenshots/): each preset (`desktop-full.png`, `desktop-light.png`,
`desktop-no-ai.png`, `desktop-minimal.png`) and the stock Ubuntu desktop after `./uninstall.sh` (`after-uninstall.png`).

Words used below:
**GNOME** is the desktop Ubuntu uses; **GNOME Shell** is its top bar, dock and overview.
A **shell extension** is an add-on that changes GNOME Shell. A **preset** is a ready-made set of ticked options.
**apt** is Ubuntu's package installer. A **shader** is a small program the graphics chip draws (here: the animated wallpaper).
**Game Mode** (optional) pauses Vesper's background jobs and opens the game library full-screen.
A **headless browser** is a web browser that runs without a window; the installer uses one to turn the animated wallpapers into still pictures.

---

## What's inside

| Part | What you get | Needs |
|---|---|---|
| **Look & feel** | 5 complete themes (Vesper, Ivory Edge, Lunar Lab, Neon Grid, Deep Space) that restyle the shell, apps, terminal, wallpaper and window effects with one click | nothing special |
| **Desktop shell** | Side "blade" rail with the clock and tray inside, Super+G Home menu (gamepad works), desktop HUD widgets, UI sounds | GNOME Shell 50 |
| **Gaming** | Steam library in several art styles, exact game names, cover colours, achievements with rarity, PLAY/STOP like Steam, Game Mode | Steam |
| **Orrery** | Browse any folder as a living galaxy: systems, planets, moons | GTK 4 (standard) |
| **Study system** | A plain-text study notebook, a "learning galaxy" with progress rings, and ready-made AI tutor prompts for any chat app | nothing; AI optional |
| **Coldwave (optional, off by default)** | A music deck on the rail: cassette, animated stages, a Cover Studio that takes the thumbnail out of YouTube MP4s, an Unfinished list, and Tidehouse, a night-harbour scene for a second monitor. Comes with 13 free classical recordings, no one else's music | ~330 MB, internet while installing |
| **AI (optional)** | Hook up your own local model to write the in-world flavour text of the game library (the tutors are ready-made prompts you paste into any chat app) | your own model server |

No part needs AI or a GPU unless its description says so.

## Will it work on my machine?

| | |
|---|---|
| **Check your version** | Run `gnome-shell --version`. It must print `GNOME Shell 50` or `50.x`. "GNOME 50" in this README means the same thing. |
| **Tested** | Ubuntu 26.04 desktop (GNOME Shell 50), fresh install in a virtual machine, 2026-12-27: all four presets install, work after logging out and in, and uninstall back to the stock Ubuntu desktop. Coldwave (optional) was tested the same way on 2026-12-29: install, reinstall and uninstall, with the cassette, deck and Tidehouse working; the uninstall kept the user's `Music/Coldwave`. |
| **Partly works** | Fedora 44 Workstation (GNOME 50), tested in a virtual machine: options that need apt packages are skipped and named; the rest installs and uninstalls. |
| **Refused on purpose** | Any GNOME older than 50, for example Debian 13 (GNOME 48), tested in a virtual machine: the installer stops and changes nothing. |
| **Not tested** | Other Ubuntu versions, other distributions, real hardware other than the author's PC, ARM computers (everything was tested on ordinary 64-bit Intel/AMD PCs; Vesper has no compiled code, but ARM was never tried), KDE or other desktops (it will not work there: it needs GNOME Shell). |
| **CPU / GPU / RAM** | No graphics card is required: the test VM had none (software drawing) and 12 GB of RAM, and Full still ran. The *Light* preset is meant for old laptops. It was tested in a VM set up like a 2011 laptop (2 cores capped to about 70 % of one modern core, 4 GB RAM, no graphics card, 1280×800): install took 101 s, the desktop sat at 85 % idle CPU, and 1.5 GB RAM stayed free in a live session. Not yet tried on a real old laptop. Ubuntu 26.04 itself needs a 64-bit CPU and at least 4 GB RAM; an SSD helps most. On short screens the side rail shows as many whole app drawers as fit and scrolls the rest (mouse wheel or touchpad). |
| **Disk space** | *Minimal*: about 270 MB (including its apt packages). *Full*: about 1.8 GB in total; 720 MB of that is a headless browser used once to draw wallpaper pictures (untick "Pre-rendered wallpaper stills" in the *Look & feel* group to skip it). The installer downloads it itself: `pip` puts Playwright into `~/.local/share/vesper/venv` and Playwright fetches its Chromium into `~/.cache/ms-playwright`; you install nothing for it by hand. |
| **Internet** | Needed while installing (apt packages, two extensions from extensions.gnome.org, the headless browser, optional Quran text). After that only the game library uses it (Steam artwork). Coldwave needs it once while installing (Electron from GitHub, about 110 MB, and the demo songs from Wikimedia Commons, about 60 MB); after that it plays offline. |

## What you need first

On Ubuntu 26.04 you only need `git` (to download Vesper) and your password (the installer uses `sudo apt` for the packages of the options you pick):

```bash
sudo apt install -y git
```

The installer then installs what it needs itself: `python3-yaml` and `whiptail` for its menus, plus the packages each ticked
option lists (for example `kitty`, `papirus-icon-theme`, `bibata-cursor-theme`, `fonts-jetbrains-mono`, `python3-venv`).
`./install.sh --explain <option>` shows the packages of one option. On Fedora 44 first run `sudo dnf install -y git python3-pyyaml newt`.

Optional: Steam (for the game library), a Steam Web API key (to list exactly the games you own), and a local AI model
server such as LM Studio, llama.cpp or Ollama (only for the AI options). You do not set these up in Vesper beforehand:
- **Steam Web API key:** if you tick the game helper, the installer asks for it. Get one at
  https://steamcommunity.com/dev/apikey (log in to Steam, any domain name works), paste it, or leave it empty.
  To add or change it later, run these three lines, with your key in place of `YOUR_KEY`:
  ```bash
  mkdir -p ~/.config/vesper
  printf '{"api_key": "%s"}\n' 'YOUR_KEY' > ~/.config/vesper/steam.json && chmod 600 ~/.config/vesper/steam.json
  systemctl --user restart vesper-gamed
  ```
- **AI model server:** if you tick the local-LLM option, the installer asks for the server's address (default
  `http://localhost:1234/v1`, which is LM Studio's; llama.cpp's `llama-server` uses `http://localhost:8080/v1`,
  Ollama `http://localhost:11434/v1`) and the model name as your server lists it. Both go into `~/.config/vesper/ai.json`;
  edit that file to change them later. If the server is off or the address is wrong, the game library uses its built-in texts instead (and notes "LLM failed, using template" in its log).

## Install

From a fresh Ubuntu 26.04 desktop, open a terminal (Ctrl+Alt+T) and run:

```bash
git clone https://github.com/LunarLabTech/vesper-os.git
cd vesper-os
./install.sh
```

On Fedora 44 run `sudo dnf install -y git python3-pyyaml newt` before these three lines.

1. Pick a **preset**: *Full*, *Light (old laptop)*, *No AI* or *Minimal*.
2. Go through the groups and **tick or untick anything**. Every option has an **Explain** page: what it does, exactly what it
   changes on your PC, what it needs, how heavy it is, and how to undo it.
3. Wait for `✦ Done. Log out and back in once to load the new shell.` (Minimal took 13 seconds in the test, Full about 70 seconds.)
4. Log out and back in once.

Without menus: `./install.sh --preset light --yes` · See what it would do, changing nothing: `./install.sh --dry-run --preset full --yes`
· List options: `./install.sh --list` · One option in detail: `./install.sh --explain look.wallpaper-live`

Running `./install.sh` again later is safe: it keeps your settings and records of what to undo.

## How to use it

> **📖 The illustrated manual** shows every part with pictures. After installing it is at
> `~/.local/share/vesper/manual/index.html`: open it from the Home menu (**System → Vesper manual**) or run `vesper-manual`.
> You can also read it here: [`modules/manual/index.html`](modules/manual/index.html).

1. **Open the Home menu:** press **Super+G** (Super is the Windows key), or click the ✦ at the bottom of the side rail.
   A full-screen menu opens with the tabs Games, Learn, Projects, AI Studio, Media, Themes and System. Arrow keys or a gamepad move between tabs; Esc closes it.
2. **Change the theme:** open *Theme Studio* from the app grid, or in a terminal:
   ```bash
   vesper-theme --list      # vesper, ivory, lunar, neon, deep
   vesper-theme neon
   ```
   It prints `theme: NEON GRID (neon night-city street tech)` and the desktop recolours in place, without logging out.
3. **Open your game library:** *Game library* in the app grid (with Game Mode: **Super+Shift+G**). It fills in with your
   Steam games and artwork over the first few minutes, by itself (no need to refresh). You should see a shelf of game
   covers (it starts on EVERYTHING). Q / E change the genre; Z / X step through the groups EVERYTHING, INSTALLED,
   NOT INSTALLED, SOLO and more; typing searches; Enter plays or installs the selected game. On the INSTALLED group with
   no installed game it shows `NOTHING INSTALLED YET`.

## What it changes on your computer

Everything is recorded in `~/.config/vesper/installed.json`, which `./uninstall.sh` reads to undo it.

- **Files:** `~/.local/share/vesper/` (Vesper's own files), `~/.local/share/gnome-shell/extensions/` (the Vesper extension
  and, if ticked, Blur my Shell and Burn My Windows), `~/.local/share/fonts/vesper/`, a few commands in `~/.local/bin/`
  (`vesper-theme`, `theme-studio`, `vesper-sound`, `vesper-gamemode`, `vesper-manual`, and `coldwave` if ticked), app-grid entries in `~/.local/share/applications/`,
  `~/.config/gtk-3.0/gtk.css`, `~/.config/gtk-4.0/gtk.css`, `~/.config/kitty/` and `~/.config/burn-my-windows/profiles/`
  (your existing files are backed up first), your choices in `~/.config/vesper/`, and the study notebook in `~/Studio/`.
- **Settings:** GNOME theme, accent colour, fonts, icons, cursor and wallpaper; the list of enabled extensions (the Ubuntu
  dock is switched off while the Vesper side rail runs). The old values are saved first.
- **Keyboard shortcuts:** Super+G (Home menu), Super+Return (kitty terminal, if ticked), Super+Shift+G (Game Mode, if ticked),
  Super+Shift+M and Super+Shift+O (Coldwave deck and Tidehouse, if ticked).
- **Background services** (only with the options that need them): with Coldwave, `coldwave.service` (the player waits in the background); with gaming, `vesper-gamed.service` (Play/Stop and achievements) and a daily
  `vesper-library-refresh.timer`, all for your user only. Nothing runs as root, nothing starts at boot before you log in.
- **Packages:** the apt packages of the options you ticked.

## Remove it

```bash
cd vesper-os
./uninstall.sh
```

Answer `y`, then log out and back in once. It restores your previous settings (theme, fonts, wallpaper, dock, shortcuts)
and files from the backups it made, and deletes what Vesper added. It keeps your notes in `~/Studio`, your choices in
`~/.config/vesper` (so a reinstall remembers them) and the apt packages (remove those with `sudo apt remove` if you want).
Your Steam games are never touched. In the test, the desktop afterwards matched the stock Ubuntu desktop setting for setting.

**If the installer stops with an error:** what it did so far is already recorded. Fix the problem it names and run
`./install.sh` again, or run `./uninstall.sh` to undo it all.

## Troubleshooting

| What you see | What it means / what to do |
|---|---|
| No internet, or a wrong password at the `sudo` prompt, while installing | The steps that needed it fail and are listed under "Installed, but these parts reported a problem". Connect (or type the password again) and run `./install.sh` again. (Expected from the code; a fully offline install was not tested.) |
| Nothing changed after installing | Log out and back in once: GNOME only loads the new shell at login. |
| "Installed, but these parts reported a problem" | One step failed (its message is printed above). Everything else is installed and recorded. Fix the named problem and run `./install.sh` again, or `./uninstall.sh` to undo it all. |
| Ubuntu pops up "Some required themes are missing. Would you like to install them now?" | Snap apps (Firefox, App Center) ask for a matching theme package after the colours change. Click it to install the theme for snap apps too, or ignore it; nothing breaks either way. |
| The Ubuntu dock shows on top of the Vesper side rail | Log out and back in once more. (Fixed in this version: the rail now waits until GNOME has finished starting before it hides the dock.) |
| After uninstalling, the desktop still looks like Vesper | Log out and back in once; the old shell is still in memory until then. |
| The system log (`journalctl`) shows a few JS errors from Burn My Windows, Ubuntu Dock or AppIndicators right after `./uninstall.sh` | Harmless: GNOME restarts other extensions for a moment while Vesper's are switched off, and some of them complain once. Nothing is left behind. |
| "Vesper needs GNOME 50 or newer; this PC has GNOME 48 … Nothing was changed." | Your desktop is too old (for example Debian 13). Nothing was installed. Use Ubuntu 26.04 or another system with GNOME 50. |
| "This PC has no apt (it is not Ubuntu/Debian). Install them yourself, then run ./install.sh again" | You are on Fedora or similar. Run the `dnf` command it prints, then run `./install.sh` again. Options that need apt packages are then skipped and listed by name. |
| Installing from a CD/DVD or a write-protected USB stick | Works: copy the `vesper-os` folder to your home folder first, for example `cp -r /media/$USER/<disc name>/vesper-os ~/` (the disc name is the folder you see under `/media/$USER/`), then `cd ~/vesper-os` and run `./install.sh` there. |

## Known limits

- Needs GNOME Shell 50 exactly as Ubuntu 26.04 ships it; a newer GNOME may break the shell extension until it is updated (see [`docs/PORTING.md`](docs/PORTING.md)).
- Only Ubuntu was tested in full. On Fedora the look-and-feel options are skipped; other distributions are untested.
- `./uninstall.sh` does not remove apt packages, your `~/Studio` notes or `~/.config/vesper`.
- The game library shows Steam games only, and needs Steam installed; without a Steam Web API key it lists only what Steam has on this PC.
- The AI options do not include a model: you bring your own model server.
- It is a theme and add-ons, not an operating system: drivers, updates and apps stay Ubuntu's.

## 🤖 Not sure about an option? Ask an AI

All options and their full explanations are in **[`options.yaml`](options.yaml)** (readable version: [`docs/OPTIONS.md`](docs/OPTIONS.md)).
Paste an option, or the whole file, into ChatGPT, Claude, Gemini or a local model and ask:

> *"I have a [your laptop / PC, GPU, RAM]. Explain what this option does and whether I should turn it on."*

## 🛠️ Change it with an AI's help

This repo is written so an AI assistant can modify it safely. Give the assistant the repo (or point it at
**[`AI_GUIDE.md`](AI_GUIDE.md)**) and ask for what you want, for example:

- "Add a sixth theme in forest green and copper."
- "Put my Blender and Krita in the Home menu's Projects tab."
- "Make Game Mode also stop my Docker containers."
- "Add a Chemistry tutor to the study team."
- "Translate all desktop text into Spanish."

`AI_GUIDE.md` tells the assistant where every piece lives, the rules (optional, reversible, light, never touch user data),
and how to add a new option so the installer, docs and uninstaller stay in sync.

## Privacy

Nothing leaves your computer except normal downloads (Steam artwork, extensions from extensions.gnome.org, optional
Steam Web API calls with **your** key, which stays in `~/.config/vesper/steam.json`; with Coldwave, Electron from GitHub and the
demo songs from Wikimedia Commons, and song names to Deezer / Apple Music only if you click *Check online*). No telemetry, no accounts.

## Licences

- **Vesper-OS code:** MIT (see [`LICENSE`](LICENSE)).
- **Menu tile art, wallpaper stills, sounds and wallpaper shaders** (bundled): made for this project (the tile art with the open
  Z-Image-Turbo image model (Apache-2.0) on the author's PC by `tools/make_menu_icons.py`, the theme pictures drawn by Vesper's own shaders, the sounds synthesised from scratch by the `tools/make_*_sounds.py` and `tools/make_*_sound.py` scripts); released under the same MIT licence as the code.
- **Fonts** (bundled): SIL Open Font License (Rajdhani, Inter, Chakra Petch, Exo 2, Orbitron, Michroma, Marcellus, Cormorant Garamond, Share Tech Mono).
- **Downloaded when you tick the option** (not part of this repo, each under its own licence):
  - Blur my Shell and Burn My Windows from extensions.gnome.org: GPL-3.0.
  - Playwright with its headless Chromium (draws the wallpaper stills once): Apache-2.0 (Playwright), BSD-style (Chromium).
  - apt packages such as kitty, Papirus icons and Bibata cursors: their Ubuntu package licences.
  - Quran text (optional faith module) from the [Tanzil Project](https://tanzil.net), used unchanged under Tanzil's terms (credit the source, do not alter the text).
  - Game artwork from Steam for your own library: © its owners; none is included in this repo.

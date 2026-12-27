#!/usr/bin/env python3
"""Rebuild docs/OPTIONS.md from options.yaml (run after editing options.yaml)."""
from pathlib import Path
import yaml
R = Path(__file__).resolve().parent.parent; S = yaml.safe_load(open(R / 'options.yaml'))
o = ['# Every install option, explained', '',
     '> Generated from `options.yaml` by `tools/gen_docs.py`. Unsure about one? Copy its section into an AI assistant and ask',
     '> *"What does this do on my computer, and should I turn it on?"*', '', '## Presets', '', '| Preset | What you get | Turned off |', '|---|---|---|']
ids = [x['id'] for g in S['groups'] for x in g['options']]
for k, p in S['presets'].items():
    off = ', '.join(f'`{i}`' for i in (p.get('disable') or [i for i in ids if i not in p.get('only', ids)]))
    o.append(f"| **{p['title']}** (`--preset {k}`) | {p['what']} | {off or '—'} |")
for g in S['groups']:
    o += ['', f"## {g['title']}", '']
    for x in g['options']:
        o += [f"### {x['title']}", f"`{x['id']}` · default **{'on' if x.get('default') else 'off'}**", '',
              f"- **What it does:** {x['what']}", f"- **What it changes:** {x['changes']}", f"- **What it needs:** {x['needs']}",
              f"- **How heavy:** {x['cost']}", f"- **How to undo:** {x['undo']}"]
        if x.get('requires'): o.append('- **Also turns on:** ' + ', '.join(f'`{r}`' for r in x['requires']))
        if x.get('packages'): o.append('- **APT packages:** ' + ' '.join(f'`{p}`' for p in x['packages']))
        o.append('')
(R / 'docs').mkdir(exist_ok=True); (R / 'docs/OPTIONS.md').write_text('\n'.join(o) + '\n'); print('docs/OPTIONS.md:', len(ids), 'options')

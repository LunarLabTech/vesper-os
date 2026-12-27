#!/usr/bin/env python3
"""Build the study team from tutors.yaml.

  make_tutors.py                 write a system prompt per tutor to ~/Studio/Team/prompts/<id>.md (works with any chat app / LLM)
  make_tutors.py --hermes        also create a Hermes Agent profile per tutor (needs `hermes` on PATH)
  make_tutors.py --only lead,python   build just these tutors

Your details (student context, life rules, language) come from ~/.config/vesper/study.json; edit that file, then rerun.
Also creates the shared notebook ~/Studio/Team (student.md, schedule.md, progress.md, roadmap.md, handoffs.md, journal/)
and the Orrery planets ~/Studio/Learn/<NN Subject>/.planet.json. Existing notes are never overwritten.
"""
import argparse, json, os, shutil, subprocess, sys
from pathlib import Path
try:
    import yaml
except ImportError:
    sys.exit('needs python3-yaml (sudo apt install python3-yaml)')

HERE = Path(__file__).resolve().parent
HOME = Path.home()
STUDIO = Path(os.environ.get('VESPER_STUDIO', HOME / 'Studio')); TEAM = STUDIO / 'Team'; LEARN = STUDIO / 'Learn'
CFG = HOME / '.config/vesper/study.json'


def main():
    ap = argparse.ArgumentParser(); ap.add_argument('--hermes', action='store_true'); ap.add_argument('--only'); a = ap.parse_args()
    spec = yaml.safe_load(open(HERE / 'tutors.yaml'))
    user = {**spec['student_defaults'], **(json.load(open(CFG)) if CFG.exists() else {})}
    tutors = [t for t in spec['tutors'] if not a.only or t['id'] in a.only.split(',')]
    team = ', '.join(f"{t['name']} ({t['subject']})" for t in spec['tutors'] if t['id'] in user.get('enabled', [x['id'] for x in spec['tutors']]))
    shared = (HERE / 'templates/shared_rules.md').read_text()
    fill = {'student_context': user['student_context'], 'life_rules': user['life_rules'], 'language': user['language'],
            'team_dir': str(TEAM).replace(str(HOME), '~'), 'studio_dir': str(STUDIO).replace(str(HOME), '~'), 'teammates': team}
    for k, v in fill.items(): shared = shared.replace('{{%s}}' % k, v)

    # shared notebook (never overwrite the student's notes)
    (TEAM / 'journal').mkdir(parents=True, exist_ok=True); (TEAM / 'prompts').mkdir(exist_ok=True)
    seed = {'student.md': '# About me\n\n(Write a few lines: what you study, your goals, your free time.)\n',
            'schedule.md': '# Schedule\n\n(The lead tutor keeps this.)\n', 'roadmap.md': '# Roadmap\n\nStep ids look like `py-1`, `math-1` …\n',
            'handoffs.md': '# Handoffs between tutors\n', 'progress.md': '# Progress\n\n' + ''.join(f"## {t['name']} — {t['subject']}\nDone:\n\n" for t in spec['tutors'])}
    for f, txt in seed.items():
        if not (TEAM / f).exists(): (TEAM / f).write_text(txt)

    for i, t in enumerate(tutors):
        soul = f"# {t['name']} — {t['subject']}\n\nYou are **{t['name']}**, the student's {t['subject'].lower()} tutor. {t['persona']}\n\n" \
               + "What you teach\n" + ''.join(f'- {s}\n' for s in t['scope']) + '\n' + shared
        (TEAM / 'prompts' / f"{t['id']}.md").write_text(soul)
        planet = LEARN / f"{spec['tutors'].index(t):02d} {t['subject'].split(':')[0].split('(')[0].strip()}"
        planet.mkdir(parents=True, exist_ok=True)
        meta = planet / '.planet.json'
        if not meta.exists():
            json.dump({'title': t['subject'].split('(')[0].strip(), 'tutor': t['name'], 'profile': t['id'], 'desc': t['persona'],
                       'channel': user.get('channels', {}).get(t['id'], ''), 'portrait': user.get('portraits', {}).get(t['id'], ''),
                       'roadmap': []}, open(meta, 'w'), indent=1)
        if a.hermes:
            if not shutil.which('hermes'): sys.exit('hermes not found on PATH (install Hermes Agent or drop --hermes)')
            subprocess.run(['hermes', 'profile', 'create', t['id'], '--no-alias', '--description', f"{t['name']} · {t['subject']}"], check=False)
            prof = Path(os.environ.get('HERMES_HOME', HOME / '.hermes')) / 'profiles' / t['id']
            if prof.exists(): (prof / 'SOUL.md').write_text(soul)
        print('built', t['id'], '→', TEAM / 'prompts' / f"{t['id']}.md")
    if not (LEARN / '.planet.json').exists(): json.dump({'title': 'LEARN', 'tutor': tutors[0]['name'] if tutors else ''}, open(LEARN / '.planet.json', 'w'))


if __name__ == '__main__':
    main()

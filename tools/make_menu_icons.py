#!/usr/bin/env python3
"""make_menu_icons.py: draw the Home-menu tiles (art/*.png, 540x450) and folder icons (art/folders/*.png, 256x256)
with Z-Image-Turbo (Apache-2.0) in a local ComfyUI (http://127.0.0.1:8188, models: z_image_turbo_bf16.safetensors,
qwen_3_4b.safetensors, ae.safetensors). Usage: python3 tools/make_menu_icons.py [OUT_DIR] [SEEDS_PER_ICON]"""
import json, sys, time, urllib.request, io, os
from PIL import Image, ImageDraw
URL = 'http://127.0.0.1:8188'
STYLE = ('a single glossy 3D app icon, cute soft clay and plastic render, centered object, soft studio light, gentle shadow, '
         'smooth {bg} gradient background filling the whole picture, no text, no letters, no logo, no border, clean and simple')
ICONS = {
    'ai':       ('a glowing translucent cyan and blue brain with tiny yellow stars and sparkles', 'mint green'),
    'games':    ('a white game controller with colourful round buttons and a d-pad', 'orange to coral red'),
    'media':    ('black and orange over-ear headphones with a small film clapperboard and a music note speech bubble', 'pink to magenta'),
    'projects': ('a yellow pencil and a paintbrush standing on a small isometric wooden workbench with tiny colourful blocks', 'lavender to periwinkle blue'),
    'survive':  ('an olive green hiking backpack with a compass, a water bottle and a red first aid cross patch', 'lime to yellow'),
    'system':   ('a periwinkle blue cog wheel with a glowing yellow power button in the middle and a small wrench', 'indigo to violet'),
}
def wf(prompt, seed, w=1088, h=896):
    return {
        '1': {'class_type': 'UNETLoader', 'inputs': {'unet_name': 'z_image_turbo_bf16.safetensors', 'weight_dtype': 'default'}},
        '2': {'class_type': 'CLIPLoader', 'inputs': {'clip_name': 'qwen_3_4b.safetensors', 'type': 'lumina2', 'device': 'default'}},
        '3': {'class_type': 'VAELoader', 'inputs': {'vae_name': 'ae.safetensors'}},
        '4': {'class_type': 'ModelSamplingAuraFlow', 'inputs': {'model': ['1', 0], 'shift': 3}},
        '5': {'class_type': 'CLIPTextEncode', 'inputs': {'clip': ['2', 0], 'text': prompt}},
        '6': {'class_type': 'ConditioningZeroOut', 'inputs': {'conditioning': ['5', 0]}},
        '7': {'class_type': 'EmptySD3LatentImage', 'inputs': {'width': w, 'height': h, 'batch_size': 1}},
        '8': {'class_type': 'KSampler', 'inputs': {'model': ['4', 0], 'positive': ['5', 0], 'negative': ['6', 0], 'latent_image': ['7', 0],
              'seed': seed, 'steps': 9, 'cfg': 1, 'sampler_name': 'res_multistep', 'scheduler': 'simple', 'denoise': 1}},
        '9': {'class_type': 'VAEDecode', 'inputs': {'samples': ['8', 0], 'vae': ['3', 0]}},
        '10': {'class_type': 'SaveImage', 'inputs': {'images': ['9', 0], 'filename_prefix': 'vesper_icon'}},
    }
def run(prompt, seed):
    r = json.load(urllib.request.urlopen(urllib.request.Request(URL + '/prompt', json.dumps({'prompt': wf(prompt, seed)}).encode(), {'Content-Type': 'application/json'})))
    pid = r['prompt_id']
    while True:
        h = json.load(urllib.request.urlopen(f'{URL}/history/{pid}'))
        if pid in h and h[pid].get('outputs'):
            im = h[pid]['outputs']['10']['images'][0]
            return Image.open(io.BytesIO(urllib.request.urlopen(f"{URL}/view?filename={im['filename']}&type=output&subfolder={im['subfolder']}").read())).convert('RGB')
        if pid in h and h[pid].get('status', {}).get('status_str') == 'error': raise SystemExit(json.dumps(h[pid]['status'])[:800])
        time.sleep(1)
def rounded(im, r):
    m = Image.new('L', (im.width * 4, im.height * 4), 0)
    ImageDraw.Draw(m).rounded_rectangle([0, 0, m.width - 1, m.height - 1], r * 4, fill=255)
    im = im.convert('RGBA'); im.putalpha(m.resize(im.size, Image.LANCZOS)); return im
out = sys.argv[1] if len(sys.argv) > 1 else 'icons_out'; n = int(sys.argv[2]) if len(sys.argv) > 2 else 3
os.makedirs(out, exist_ok=True)
for name, (obj, bg) in ICONS.items():
    for k in range(n):
        im = run(obj + ', ' + STYLE.format(bg=bg), 1000 + k)
        rounded(im.resize((540, 450), Image.LANCZOS), 48).save(f'{out}/{name}_{k}.png')
        side = min(im.size); sq = im.crop(((im.width - side) // 2, (im.height - side) // 2, (im.width + side) // 2, (im.height + side) // 2))
        rounded(sq.resize((256, 256), Image.LANCZOS), 40).save(f'{out}/{name}_{k}_folder.png')
        print(name, k, 'ok', flush=True)

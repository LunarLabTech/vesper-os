"""Original digital-glitch sound effects for Vesper (in the spirit of clean sci-fi hologram UI: data stutter, bit-crush,
granular repeats, a crisp lock-in tone). Synthesised from scratch with numpy; 48 kHz stereo WAV.
  glitch_open_{0,1,2}   window appears   (rising stutter, ~0.3 s)
  glitch_close_{0,1,2}  window closes    (falling stutter / tape-stop, ~0.3 s)
  glitch_theme          theme change     (bigger data burst + shimmer, ~0.8 s)
  glitch_game           game mode on     (power-down of the background + lock-in, ~1.0 s)
  glitch_minimize_{0,1} / glitch_restore_{0,1}     window breaks into falling data / reassembles rising
  glitch_maximize_{0,1} / glitch_unmaximize_{0,1}  rising sweep opening wide in stereo / falling and narrowing"""
import numpy as np, wave, sys
SR = 48000; R = np.random.default_rng
def save(name, L, Rr, peak):
    y = np.stack([L, Rr])
    lead = np.argmax(np.abs(y).max(0) > np.abs(y).max() * .02); y = y[:, max(0, lead - int(SR * .002)):]   # no silent start
    y = y / max(1e-9, np.abs(y).max()) * peak
    fade = int(SR * .004); y[:, :fade] *= np.linspace(0, 1, fade); y[:, -fade:] *= np.linspace(1, 0, fade)
    with wave.open(name, 'wb') as w:
        w.setnchannels(2); w.setsampwidth(2); w.setframerate(SR); w.writeframes((y.T * 32767).astype('<i2').tobytes())
def crush(x, bits, hold):                      # bit depth + sample-and-hold (sample-rate reduction)
    q = 2 ** (bits - 1); x = np.round(x * q) / q
    idx = (np.arange(len(x)) // hold) * hold; return x[np.minimum(idx, len(x) - 1)]
def blip(f0, f1, dur, rng, fm=0.0):
    n = int(SR * dur); t = np.arange(n) / SR; f = np.geomspace(f0, f1, n)
    ph = 2 * np.pi * np.cumsum(f) / SR
    s = np.sin(ph + fm * np.sin(ph * 2.01)) * np.exp(-t / (dur * .45))
    return s
def lowpass(x, fc):                             # gentle FFT low-pass: keeps the crunch, loses the hiss
    X = np.fft.rfft(x); f = np.fft.rfftfreq(len(x), 1 / SR); X *= 1 / (1 + (f / fc) ** 4); return np.fft.irfft(X, len(x))
def hp_noise(n, rng, a=.97):
    x = rng.standard_normal(n); y = np.empty(n); p = 0; q = 0
    for i in range(n): y[i] = a * (q + x[i] - p); p = x[i]; q = y[i]
    return y
def stutter(src, starts, slice_ms, rng, gains):
    out = np.zeros(int(SR * (starts[-1] + .12)) + len(src)); s = int(SR * slice_ms / 1000)
    for k, (st, g) in enumerate(zip(starts, gains)):
        a = int(SR * st); piece = src[:s] * np.hanning(s); out[a:a + s] += piece * g
    return out
def window_fx(kind, seed):
    rng = R(seed); up = kind == 'open'
    base = blip(900 if up else 1900, 1900 if up else 650, .05, rng, fm=1.2 + .6 * rng.random())
    n_rep = 7 + seed % 3
    gaps = np.geomspace(.042, .019, n_rep) if up else np.geomspace(.019, .045, n_rep)
    starts = np.concatenate([[0], np.cumsum(gaps)[:-1]])
    gains = np.linspace(.5, 1, n_rep) if up else np.linspace(1, .35, n_rep)
    st = stutter(base, starts, 13, rng, gains)
    st = lowpass(crush(st, 8 + seed % 2, 2), 6500)
    n = len(st); t = np.arange(n) / SR
    ticks = hp_noise(n, rng) * (rng.random(n) < .002) * 3          # sparse digital crackle
    tail_f = 2349 if up else 587
    tail = np.zeros(n); m = int(SR * .09); a = int(SR * starts[-1])
    if a + m <= n: tail[a:a + m] = np.sin(2 * np.pi * tail_f * np.arange(m) / SR) * np.exp(-np.arange(m) / SR / .025) * .5
    x = st + lowpass(ticks, 5000) * .06 + tail
    pan = .25 + .5 * (np.sin(2 * np.pi * (9 + seed) * t) > 0)       # hard ping-pong per slice
    return x * (1 - pan) * 1.4, x * pan * 1.4
def theme_fx():
    rng = R(42); n = int(SR * .85); t = np.arange(n) / SR
    noise = hp_noise(n, rng, .9)
    gate = np.zeros(n); i = 0
    while i < n:                                                     # random 6–40 ms data packets
        L = int(SR * rng.uniform(.006, .04)); on = rng.random() < .62 * (1 - i / n * .7)
        gate[i:i + L] = on * rng.uniform(.4, 1); i += L + int(SR * rng.uniform(.002, .02))
    sh = lowpass(crush(noise * gate, 7, 3), 5000)
    buzz = np.sign(np.sin(2 * np.pi * 110 * t)) * gate * .25          # digital square buzz under the packets
    sweep = blip(300, 4200, .5, rng, fm=3) ; sw = np.zeros(n); sw[int(SR * .05):int(SR * .05) + len(sweep)] = sweep
    chord = sum(np.sin(2 * np.pi * f * t) for f in (880, 1318.5, 1760)) * np.exp(-np.maximum(0, t - .55) / .12) * (t > .55) * .35
    x = sh * .45 + lowpass(buzz, 3000) + lowpass(crush(sw, 8, 2), 7000) * .6 + chord
    pan = np.clip(.5 + .45 * np.sin(2 * np.pi * 5.3 * t + rng.random() * 6), 0, 1)
    return x * (1 - pan) * 1.6, x * pan * 1.6
def game_fx():
    rng = R(7); n = int(SR * 1.05); t = np.arange(n) / SR
    thump = np.sin(2 * np.pi * 52 * t * (1 - t * .3)) * np.exp(-t / .12)
    down = blip(1800, 120, .35, rng, fm=2); dn = np.zeros(n); dn[:len(down)] = down                       # background powers down
    rise = stutter(blip(700, 1500, .05, rng, fm=1), np.concatenate([[0], np.cumsum(np.geomspace(.05, .02, 10))[:-1]]) + .38, 14, rng, np.linspace(.4, 1, 10))
    ri = np.zeros(n); ri[:min(n, len(rise))] = rise[:n]
    lock_t = np.maximum(0, t - .78)
    lock = (np.sin(2 * np.pi * 1046.5 * t) + .6 * np.sin(2 * np.pi * 1568 * t)) * np.exp(-lock_t / .16) * (t > .78)
    x = thump * .9 + lowpass(crush(dn, 8, 3), 6000) * .6 + lowpass(crush(ri, 8, 2), 7000) * .7 + lock * .55
    pan = .5 + .35 * np.sign(np.sin(2 * np.pi * 7 * t)) * (t < .78)
    return x * (1 - pan) * 1.6, x * pan * 1.6

def minimize_fx(seed, restore=False):
    """window breaks into data and falls away (restore = the same, reversed and re-pitched upward)"""
    rng = R(seed); n_rep = 9
    gaps = np.geomspace(.016, .034, n_rep)                                      # slows down as it falls
    starts = np.concatenate([[0], np.cumsum(gaps)[:-1]])
    out = np.zeros(int(SR * (starts[-1] + .1)))
    for k, st in enumerate(starts):                                             # each hit lower and more crushed
        f = 1500 * (0.80 ** k) * (1 + .03 * rng.standard_normal())
        b = blip(f, f * .85, .02, rng, fm=.8) * (1 - k / n_rep * .6)
        b = crush(b, max(4, 9 - k // 2), 1 + k // 3)
        a = int(SR * st); out[a:a + len(b)] += b * np.hanning(len(b))
    out = lowpass(out, 6000)
    if restore: out = out[::-1].copy()
    n = len(out); t = np.arange(n) / SR
    pan = .5 + (.3 if seed % 2 else -.3) * (t / t[-1] - .5)                    # drifts a little to one side
    return out * (1 - pan) * 1.5, out * pan * 1.5

def maximize_fx(seed, shrink=False):
    """window expands: rising two-tone sweep whose stereo opens wide (shrink = falls and narrows to centre)"""
    rng = R(seed); n = int(SR * .42); t = np.arange(n) / SR
    f0, f1 = (420, 1250) if not shrink else (1250, 420)
    sw = blip(f0, f1, .42, rng, fm=.9) + .55 * blip(f0 * 1.5, f1 * 1.5, .42, rng, fm=.4)
    packets = np.zeros(n); i = int(SR * .02)
    while i < n - 600:                                                          # fine data grain riding the sweep
        L = int(SR * rng.uniform(.004, .012)); packets[i:i + L] = rng.uniform(.3, 1); i += L + int(SR * rng.uniform(.006, .018))
    grain = lowpass(crush(hp_noise(n, rng, .9) * packets, 8, 2), 5500) * .22
    x = lowpass(crush(sw, 9, 2), 7000) + grain
    end = np.exp(-np.maximum(0, t - .3) / .05) if not shrink else 1.0
    x = x * end
    width = (t / t[-1]) if not shrink else (1 - t / t[-1])                       # 0 = centre, 1 = wide
    Lc = x * (1 + .9 * width * np.sin(2 * np.pi * 3 * t)); Rc = x * (1 - .9 * width * np.sin(2 * np.pi * 3 * t))
    return Lc * 1.3, Rc * 1.3

def game_off_fx():
    """leaving game mode: the desktop powers back up (rising stutter into a soft settle)"""
    rng = R(8); n = int(SR * .9); t = np.arange(n) / SR
    up = blip(140, 1600, .4, rng, fm=2); u = np.zeros(n); u[:len(up)] = up
    st = stutter(blip(1500, 900, .05, rng, fm=1), np.concatenate([[0], np.cumsum(np.geomspace(.018, .05, 8))[:-1]]) + .36, 14, rng, np.linspace(1, .35, 8))
    s2 = np.zeros(n); s2[:min(n, len(st))] = st[:n]
    settle = (np.sin(2 * np.pi * 784 * t) + .5 * np.sin(2 * np.pi * 1175 * t)) * np.exp(-np.maximum(0, t - .72) / .12) * (t > .72)
    x = lowpass(crush(u, 8, 3), 6000) * .6 + lowpass(crush(s2, 8, 2), 7000) * .65 + settle * .45
    pan = .5 + .3 * np.sign(np.sin(2 * np.pi * 6 * t)) * (t < .72)
    return x * (1 - pan) * 1.6, x * pan * 1.6

def tick_fx(k):
    """one key of the desktop's typing text: tiny digital click with a pitched body"""
    rng = R(60 + k); n = int(SR * .028); t = np.arange(n) / SR
    click = rng.standard_normal(n) * np.exp(-t / .0015)
    body = np.sin(2 * np.pi * (2200 + 260 * k) * t) * np.exp(-t / .006)
    x = lowpass(crush(click * .5 + body, 9, 2), 8000)
    return x, x

out = sys.argv[1] if len(sys.argv) > 1 else '.'
for k in range(3):
    save(f'{out}/glitch_open_{k}.wav', *window_fx('open', k), .30)
    save(f'{out}/glitch_close_{k}.wav', *window_fx('close', k + 10), .28)
for k in range(2):
    save(f'{out}/glitch_minimize_{k}.wav', *minimize_fx(20 + k), .17)
    save(f'{out}/glitch_restore_{k}.wav', *minimize_fx(30 + k, restore=True), .17)
    save(f'{out}/glitch_maximize_{k}.wav', *maximize_fx(40 + k), .15)
    save(f'{out}/glitch_unmaximize_{k}.wav', *maximize_fx(50 + k, shrink=True), .16)
save(f'{out}/glitch_theme.wav', *theme_fx(), .45)
save(f'{out}/glitch_game.wav', *game_fx(), .5)
save(f'{out}/glitch_game_off.wav', *game_off_fx(), .28)
for k in range(4): save(f'{out}/type_tick_{k}.wav', *tick_fx(k), .12)
print('ok')

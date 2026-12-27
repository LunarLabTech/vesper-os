"""Modern startup sounds (2026-12-25): soft swell + glassy chord + reverb tail. Stereo 48 kHz."""
import numpy as np, wave, sys
SR = 48000
rng = np.random.default_rng(7)
def t(sec): return np.arange(int(sec * SR)) / SR
def env(n, a, d, sus=0.0, rel=None):
    x = np.arange(n) / SR
    e = np.minimum(1, x / max(a, 1e-4)) ** 2
    return e * np.exp(-np.maximum(0, x - a) / d) * (1 - sus) + e * sus
def hz(m): return 440 * 2 ** ((m - 69) / 12)
def tone(f, sec, a, d, det=0.0, harm=(1, .25, .06), phase_mod=0.0):
    x = t(sec); s = np.zeros_like(x)
    for k, amp in enumerate(harm, 1):
        for dd in (-det, det) if det else (0,):
            s += amp * np.sin(2 * np.pi * f * k * (1 + dd) * x + phase_mod * np.sin(2 * np.pi * 0.3 * x))
    return s * env(len(x), a, d)
def bell(f, sec, d=1.2):
    x = t(sec); s = 0
    for r, amp, dk in ((1, 1, 1), (2.76, .35, .6), (5.4, .12, .35), (8.93, .05, .25)):
        s = s + amp * np.sin(2 * np.pi * f * r * x) * np.exp(-x / (d * dk))
    return s * np.minimum(1, x / 0.004)
def lowpass(x, fc):
    X = np.fft.rfft(x); f = np.fft.rfftfreq(len(x), 1 / SR); return np.fft.irfft(X / (1 + (f / fc) ** 4), len(x))
def riser(sec, f0, f1):
    n = int(sec * SR); w = rng.standard_normal(n); out = np.zeros(n); blk = 2048
    for i in range(0, n, blk):
        fc = f0 * (f1 / f0) ** (i / n); out[i:i + blk] = lowpass(w[max(0, i - blk):i + blk], fc)[-len(w[i:i + blk]):]
    return out * np.linspace(0, 1, n) ** 2.5
def reverb(x, sec=3.2, wet=0.35):
    n = int(sec * SR); _c = rng.standard_normal(n); ir = 0.7 * _c + 0.55 * rng.standard_normal((2, n)) * np.exp(-np.arange(n) / SR / (sec / 6.9) * 1.0)
    ir = np.stack([lowpass(ir[0], 6000), lowpass(ir[1], 5600)]); ir /= np.sqrt((ir ** 2).sum(1, keepdims=True))
    L = x.shape[1] + n; out = np.stack([np.fft.irfft(np.fft.rfft(x[c], L) * np.fft.rfft(ir[c], L), L) for c in (0, 1)])
    dry = np.zeros((2, L)); dry[:, :x.shape[1]] = x
    return dry * (1 - wet) + out * wet * 1.3
def place(buf, sig, at, pan=0.0):
    i = int(at * SR); j = min(len(buf[0]), i + len(sig)); g = np.array([np.cos((pan + 1) * np.pi / 4), np.sin((pan + 1) * np.pi / 4)])
    buf[:, i:j] += g[:, None] * sig[:j - i]
def finish(buf, name, total):
    y = reverb(buf, wet=0.42)[:, :int(total * SR)]
    fade = int(0.6 * SR); y[:, -fade:] *= np.linspace(1, 0, fade) ** 2
    y = np.tanh(y / np.abs(y).max() * 1.2); y = y / np.abs(y).max() * 0.7
    with wave.open(name, 'wb') as w:
        w.setnchannels(2); w.setsampwidth(2); w.setframerate(SR); w.writeframes((y.T * 32767).astype('<i2').tobytes())
    print(name, f'{y.shape[1] / SR:.1f}s')

# A · "Aurora": airy rise, then a warm major-9 glass chord blooming, one soft high bell
b = np.zeros((2, int(5 * SR)))
place(b, 0.5 * riser(1.0, 300, 7000), 0.0)
for m, pan, dl in ((50, -.3, 0), (57, .3, .03), (64, -.15, .06), (69, .2, .09), (73, .35, .12), (76, -.35, .15)):
    place(b, 0.22 * tone(hz(m), 4.0, 0.35, 1.6, det=0.0015, harm=(1, .18, .04)), 0.85 + dl, pan)
place(b, 0.18 * bell(hz(88), 2.5, 1.4), 1.0, 0.25)
place(b, 0.3 * tone(hz(38), 3.0, 0.4, 1.2, harm=(1,)), 0.85)
finish(b, 'startup_aurora.wav', 4.2)

# B · "Pulse": deep soft sub swell + filtered pad, minimal and calm (closest to a modern console)
b = np.zeros((2, int(5 * SR)))
place(b, 0.35 * riser(1.3, 120, 2500), 0.0)
place(b, 0.5 * tone(hz(33), 3.5, 0.9, 1.5, harm=(1, .3)), 0.2)
for m, pan in ((57, -.4), (62, .4), (66, -.1), (71, .2)):
    place(b, 0.2 * lowpass(tone(hz(m), 4.0, 1.0, 1.4, det=0.002, harm=(1, .5, .25, .12)), 1800), 0.35, pan)
place(b, 0.12 * bell(hz(83), 2.0, 1.0), 1.35, -0.2)
finish(b, 'startup_pulse.wav', 4.3)

# C · "Bloom": quick rising four-note glass arpeggio into a shimmering chord
b = np.zeros((2, int(5 * SR)))
for k, (m, pan) in enumerate(((64, -.4), (69, -.1), (73, .2), (76, .45))):
    place(b, 0.2 * bell(hz(m + 12), 2.2, 0.9), 0.08 * k, pan)
for m, pan in ((45, 0), (57, -.3), (64, .3), (68, -.2), (71, .2)):
    place(b, 0.2 * tone(hz(m), 3.6, 0.25, 1.4, det=0.0018, harm=(1, .15)), 0.34, pan)
place(b, 0.25 * riser(0.4, 2000, 12000)[::-1] * 0.5, 0.34)
finish(b, 'startup_bloom.wav', 4.0)

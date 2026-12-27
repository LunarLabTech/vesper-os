#!/usr/bin/env python3
"""
Console UI SFX pack synthesizer.

Bright, cheerful, modern game-console menu sounds:
sine/triangle tones, smooth ADSR envelopes, gentle pitch glides,
light detuned layering, short subtle echo, -3 dBFS normalized 16-bit
mono 48 kHz WAV output.

Usage:  python3 tools/make_ui_sounds.py <output_directory>
Requires: standard library + numpy only.
"""

import os
import sys
import wave

import numpy as np

SR = 48000
PEAK_DB = -3.0
PEAK = 10.0 ** (PEAK_DB / 20.0)


# --------------------------------------------------------------------------
# Basic DSP helpers
# --------------------------------------------------------------------------

def smoothstep(x):
    """Smooth 0..1 curve (used for soft attacks / releases)."""
    x = np.clip(x, 0.0, 1.0)
    return x * x * (3.0 - 2.0 * x)


def adsr(n, a, d, s_lvl, r):
    return _Env(_adsr(n, a, d, s_lvl, r))


class _Env(np.ndarray):
    # length-tolerant envelope: trims/pads itself to whatever it is multiplied with
    def __new__(cls, a): return np.asarray(a).view(cls)
    def __rmul__(self, other):
        o = np.asarray(other); e = np.asarray(self)
        if o.shape != e.shape and o.ndim == 1:
            e = np.pad(e, (0, max(0, len(o) - len(e))))[:len(o)]
        return o * e
    __mul__ = __rmul__


def _adsr(n, a, d, s_lvl, r):
    """
    Smooth ADSR envelope of length n samples.
    a, d, r in seconds; s_lvl in 0..1 (sustain level after the decay).
    """
    e = np.zeros(n)
    ai = int(min(int(a * SR), n))
    di = int(min(int(d * SR), n - ai))
    ri = int(min(int(r * SR), n - ai - di))

    i = 0
    if ai > 0:
        e[:ai] = smoothstep(np.linspace(0.0, 1.0, ai)) ** 0.9
        i = ai
    if di > 0:
        prog = np.linspace(0.0, 1.0, di)
        e[i:i + di] = s_lvl + (1.0 - s_lvl) * 0.5 * (1.0 + np.cos(np.pi * prog))
        i += di
    hold_end = n - ri
    if hold_end > i:
        e[i:hold_end] = s_lvl
    if ri > 0:
        prog = np.linspace(0.0, 1.0, ri)
        e[n - ri:] = s_lvl * 0.5 * (1.0 + np.cos(np.pi * prog))
    return e


def osc(freq, dur, kind='sine', detune_cents=8.0, layers=3,
        glide=None, amp=1.0):
    """
    Detuned layer oscillator.

    freq        : start frequency (Hz)
    dur         : duration (s)
    kind        : 'sine' or 'tri'
    detune_cents: spread between layers (cents)
    layers      : number of detuned voices
    glide       : optional end frequency for a smooth pitch glide
    """
    n = int(round(dur * SR))
    if n <= 0:
        return np.zeros(0)

    if glide is not None:
        f = np.geomspace(freq, glide, n)
    else:
        f = np.full(n, float(freq))

    out = np.zeros(n)
    layers = max(1, layers)
    for k in range(layers):
        cents = (k - (layers - 1) / 2.0) * detune_cents
        fk = f * (2.0 ** (cents / 1200.0))
        ph = np.cumsum(fk) / SR + (0.137 * k)
        p = ph % 1.0
        if kind == 'tri':
            out += (2.0 / np.pi) * np.arcsin(np.sin(2.0 * np.pi * p))
        else:
            out += np.sin(2.0 * np.pi * p)
    return out / layers * amp


def bell(freq, dur, amp=1.0, decay=0.45, bright=1.0):
    """Soft inharmonic-ish bell / chime with smooth attack and taper."""
    n = int(round(dur * SR))
    t = np.arange(n) / SR
    e = np.exp(-t / max(1e-4, dur * decay))
    out = np.zeros(n)
    for ratio, a in ((1.0, 1.00), (2.00, 0.42 * bright),
                     (3.01, 0.18 * bright), (4.21, 0.07 * bright)):
        out += a * np.sin(2.0 * np.pi * freq * ratio * t + 0.31 * ratio)
    out *= e
    ai = int(min(int(0.004 * SR), n))
    if ai > 0:
        out[:ai] *= smoothstep(np.linspace(0.0, 1.0, ai))
    ri = int(min(int(0.02 * SR), n))
    if ri > 0:
        out[n - ri:] *= smoothstep(np.linspace(1.0, 0.0, ri))
    m = np.max(np.abs(out))
    if m > 0:
        out /= m
    return out * amp


def noise_sweep(dur, f_start, f_end, amp=1.0, seed=0, swell=0.35):
    """
    Band-limited noise through a one-pole lowpass with a sweeping cutoff,
    shaped by a swell envelope (soft rise then fall). Used for whooshes.
    """
    n = int(round(dur * SR))
    rng = np.random.default_rng(seed)
    nz = rng.standard_normal(n)
    cuts = np.geomspace(max(40.0, f_start), max(60.0, f_end), n)

    y = np.zeros(n)
    acc = 0.0
    for i in range(n):
        rc = 1.0 / (2.0 * np.pi * cuts[i])
        alpha = rc / (rc + 1.0 / SR)
        acc += alpha * (nz[i] - acc)
        y[i] = acc

    # swell envelope: smooth rise over `swell` fraction, then cosine fall
    rise = int(max(2, n * swell))
    env = np.ones(n)
    env[:rise] = smoothstep(np.linspace(0.0, 1.0, rise))
    tail = n - rise
    if tail > 0:
        env[rise:] *= 0.5 * (1.0 + np.cos(np.pi * np.linspace(0.0, 1.0, tail)))
    y *= env

    m = np.max(np.abs(y))
    if m > 0:
        y /= m
    return y * amp


def lowpass(x, cutoff):
    """Simple one-pole lowpass (scalar cutoff)."""
    n = len(x)
    rc = 1.0 / (2.0 * np.pi * max(20.0, cutoff))
    alpha = rc / (rc + 1.0 / SR)
    y = np.zeros(n)
    acc = 0.0
    for i in range(n):
        acc += alpha * (x[i] - acc)
        y[i] = acc
    return y


def echo(sig, delay_s=0.085, gains=(0.26, 0.11)):
    """Short subtle multi-tap echo (no feedback runaway)."""
    out = sig.copy()
    d = int(delay_s * SR)
    if d <= 0 or d >= len(sig):
        return out
    for g in gains:
        shifted = np.zeros_like(sig)
        shifted[d:] = sig[:-d] * g
        out += shifted
    return out


def place(buf, sig, t0):
    """Add sig into buf starting at t0 seconds."""
    i0 = int(round(t0 * SR))
    if i0 >= len(buf):
        return buf
    i1 = min(len(buf), i0 + len(sig))
    buf[i0:i1] += sig[:i1 - i0]
    return buf


def normalize(sig, peak=PEAK):
    m = np.max(np.abs(sig))
    if m <= 0:
        return sig
    return sig * (peak / m)


def polish(sig, drive=1.12):
    """Very gentle tanh softening so stacked layers stay smooth, never harsh."""
    return np.tanh(sig * drive) / np.tanh(drive)


def write_wav(path, sig):
    sig = polish(sig)
    sig = normalize(sig)
    pcm = np.clip(np.round(sig * 32767.0), -32768, 32767).astype('<i2')
    with wave.open(path, 'wb') as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(SR)
        w.writeframes(pcm.tobytes())
    return len(sig) / SR


# --------------------------------------------------------------------------
# Note table (equal temperament, A4 = 440)
# --------------------------------------------------------------------------

def nt(midi):
    return 440.0 * (2.0 ** ((midi - 69) / 12.0))


C4, D4, E4, F4, G4, A4, B4 = (nt(m) for m in (60, 62, 64, 65, 67, 69, 71))
C5, D5, E5, F5, G5, A5, B5 = (nt(m) for m in (72, 74, 76, 77, 79, 81, 83))
C6, D6, E6, F6, G6, A6, C7 = (nt(m) for m in (84, 86, 88, 89, 91, 93, 96))
FS5 = nt(78)


# --------------------------------------------------------------------------
# Sound designs
# --------------------------------------------------------------------------

def s_move():
    """~60 ms soft tick: short triangle blip with a touch of high sine."""
    dur = 0.060
    n = int(dur * SR)
    body = osc(1080.0, dur, 'tri', detune_cents=7.0, layers=2, glide=1520.0)
    body *= adsr(n, 0.002, 0.018, 0.45, 0.034)
    spark = osc(2260.0, dur, 'sine', detune_cents=5.0, layers=2)
    spark *= adsr(n, 0.001, 0.010, 0.25, 0.030) * 0.35
    sig = body + spark
    return echo(sig, 0.045, (0.18,))


def s_select():
    """~180 ms rising two-note chime (C6 -> G6)."""
    buf = np.zeros(int(0.20 * SR))
    place(buf, bell(C6, 0.10, amp=0.85, decay=0.55, bright=0.9), 0.0)
    place(buf, bell(G6, 0.14, amp=1.00, decay=0.50, bright=1.0), 0.072)
    # soft sub-layer for warmth
    place(buf, osc(C6, 0.09, 'sine', detune_cents=6, layers=2, amp=0.25)
          * adsr(int(0.09 * SR), 0.003, 0.03, 0.4, 0.05), 0.0)
    place(buf, osc(G6, 0.13, 'sine', detune_cents=6, layers=2, amp=0.25)
          * adsr(int(0.13 * SR), 0.003, 0.04, 0.4, 0.07), 0.072)
    return echo(buf, 0.075, (0.22, 0.09))


def s_back():
    """~150 ms falling two-note cancel (G6 -> C6), a little softer."""
    buf = np.zeros(int(0.17 * SR))
    place(buf, bell(G6, 0.09, amp=0.85, decay=0.55, bright=0.8), 0.0)
    place(buf, bell(C6, 0.13, amp=0.95, decay=0.50, bright=0.8), 0.062)
    place(buf, osc(G6, 0.09, 'sine', detune_cents=6, layers=2, amp=0.22)
          * adsr(int(0.09 * SR), 0.003, 0.03, 0.4, 0.05), 0.0)
    place(buf, osc(C6, 0.13, 'sine', detune_cents=6, layers=2, amp=0.22)
          * adsr(int(0.13 * SR), 0.003, 0.04, 0.4, 0.07), 0.062)
    return echo(buf, 0.07, (0.20, 0.08))


def s_open_menu():
    """~450 ms sparkly rising arpeggio + airy whoosh."""
    dur = 0.46
    buf = np.zeros(int(dur * SR))
    notes = [C5, E5, G5, C6, E6, G6]
    step = 0.052
    for i, f in enumerate(notes):
        d = 0.16 + 0.02 * i
        amp = 0.55 + 0.09 * i
        place(buf, bell(f, d, amp=amp, decay=0.5, bright=1.0 + 0.08 * i),
              i * step)
        place(buf, osc(f, d * 0.7, 'tri', detune_cents=9.0, layers=3, amp=0.18)
              * adsr(int(d * 0.7 * SR), 0.004, 0.05, 0.35, 0.08), i * step)
    # airy rising whoosh underneath
    whoosh = noise_sweep(0.34, 320.0, 7200.0, amp=0.30, seed=1, swell=0.55)
    place(buf, whoosh, 0.02)
    # gentle low swell for body
    place(buf, osc(C4, 0.30, 'sine', detune_cents=5, layers=2, glide=C5,
                   amp=0.22) * adsr(int(0.30 * SR), 0.06, 0.10, 0.6, 0.12), 0.0)
    return echo(buf, 0.095, (0.24, 0.10))


def s_close_menu():
    """~300 ms descending soft sweep with a soft noise fall."""
    dur = 0.31
    n = int(dur * SR)
    buf = np.zeros(int(dur * SR))
    body = osc(1450.0, dur, 'tri', detune_cents=10.0, layers=3, glide=380.0)
    body *= adsr(n, 0.008, 0.09, 0.5, 0.16)
    buf += body * 0.85
    sub = osc(C6, dur, 'sine', detune_cents=6.0, layers=2, glide=C4)
    sub *= adsr(n, 0.010, 0.10, 0.5, 0.16)
    buf += sub * 0.45
    fall = noise_sweep(0.26, 6200.0, 300.0, amp=0.24, seed=2, swell=0.22)
    place(buf, fall, 0.015)
    return echo(buf, 0.085, (0.20, 0.08))


def s_notify():
    """~400 ms friendly three-note bell (D5 - F#5 - A5, D major)."""
    dur = 0.42
    buf = np.zeros(int(dur * SR))
    notes = [D5, FS5, A5]
    for i, f in enumerate(notes):
        t0 = i * 0.088
        place(buf, bell(f, 0.30, amp=0.85 + 0.08 * i, decay=0.55, bright=0.95),
              t0)
        place(buf, osc(f, 0.22, 'sine', detune_cents=7.0, layers=2, amp=0.22)
              * adsr(int(0.22 * SR), 0.004, 0.07, 0.4, 0.12), t0)
    # warm root pad for friendliness
    place(buf, osc(D4, 0.34, 'sine', detune_cents=6.0, layers=3, amp=0.20)
          * adsr(int(0.34 * SR), 0.03, 0.10, 0.6, 0.18), 0.0)
    return echo(buf, 0.10, (0.24, 0.10))


def s_error():
    """~250 ms soft low double buzz (two gentle filtered pulses)."""
    dur = 0.26
    buf = np.zeros(int(dur * SR))
    for t0, amp in ((0.0, 0.85), (0.115, 0.95)):
        d = 0.095
        n = int(d * SR)
        buzz = osc(196.0, d, 'tri', detune_cents=14.0, layers=3)
        buzz += osc(98.0, d, 'sine', detune_cents=6.0, layers=2) * 0.5
        buzz = lowpass(buzz, 780.0)
        buzz *= adsr(n, 0.006, 0.030, 0.55, 0.045)
        place(buf, buzz * amp, t0)
    return echo(buf, 0.09, (0.16, 0.06))


def s_startup():
    """~2.2 s login fanfare: major arpeggio + shimmer pad + gentle fade."""
    dur = 2.20
    buf = np.zeros(int(dur * SR))

    # rising C-major arpeggio
    notes = [C4, E4, G4, C5, E5, G5, C6]
    step = 0.105
    for i, f in enumerate(notes):
        d = 0.55 + 0.05 * i
        amp = 0.55 + 0.07 * i
        place(buf, bell(f, d, amp=amp, decay=0.55, bright=1.0), i * step)
        place(buf, osc(f, d * 0.6, 'tri', detune_cents=8.0, layers=3, amp=0.16)
              * adsr(int(d * 0.6 * SR), 0.006, 0.09, 0.4, 0.18), i * step)

    # final chord hit
    t_chord = len(notes) * step
    for f, a in ((C5, 0.55), (E5, 0.45), (G5, 0.42), (C6, 0.38)):
        place(buf, bell(f, 0.85, amp=a, decay=0.6, bright=0.9), t_chord)

    # shimmer pad (detuned sines, slow swell, long fade)
    pd = 1.85
    n = int(pd * SR)
    pad = np.zeros(n)
    for f in (C4, E4, G4, C5):
        pad += osc(f, pd, 'sine', detune_cents=11.0, layers=3, amp=0.30)
    pad *= adsr(n, 0.45, 0.5, 0.7, 0.75)
    place(buf, pad * 0.34, 0.10)

    # high shimmer with slow tremolo
    sh_d = 1.55
    n2 = int(sh_d * SR)
    t = np.arange(n2) / SR
    shim = osc(G6, sh_d, 'sine', detune_cents=9.0, layers=2)
    shim *= (0.65 + 0.35 * np.sin(2.0 * np.pi * 5.5 * t))
    shim *= adsr(n2, 0.55, 0.4, 0.6, 0.6)
    place(buf, shim * 0.10, 0.35)

    # gentle overall fade-in / fade-out
    total = len(buf)
    fi = int(0.02 * SR)
    fo = int(0.45 * SR)
    buf[:fi] *= smoothstep(np.linspace(0.0, 1.0, fi))
    buf[-fo:] *= smoothstep(np.linspace(1.0, 0.0, fo))
    return echo(buf, 0.14, (0.18, 0.07))


def s_levelup():
    """~1.2 s triumphant rising arpeggio + sparkle tail."""
    dur = 1.22
    buf = np.zeros(int(dur * SR))

    notes = [C5, E5, G5, C6, E6]
    step = 0.085
    for i, f in enumerate(notes):
        t0 = i * step
        d = 0.45 + 0.05 * i
        place(buf, bell(f, d, amp=0.75 + 0.07 * i, decay=0.5, bright=1.05), t0)
        place(buf, osc(f, d * 0.55, 'tri', detune_cents=9.0, layers=3, amp=0.16)
              * adsr(int(d * 0.55 * SR), 0.005, 0.07, 0.4, 0.16), t0)

    # final chord
    t_chord = len(notes) * step
    for f, a in ((C5, 0.5), (G5, 0.42), (C6, 0.45), (E6, 0.34)):
        place(buf, bell(f, 0.62, amp=a, decay=0.55, bright=0.95), t_chord)

    # sparkle: quick high pings + tiny upward gliss
    spark_notes = [C7, G6, E6, C7]
    for i, f in enumerate(spark_notes):
        t0 = 0.52 + i * 0.055
        place(buf, bell(f, 0.22, amp=0.24, decay=0.4, bright=1.2), t0)
    gl = osc(1600.0, 0.20, 'sine', detune_cents=6.0, layers=2, glide=4200.0,
             amp=0.10)
    gl *= adsr(int(0.20 * SR), 0.02, 0.06, 0.5, 0.10)
    place(buf, gl, 0.60)

    # warm root support
    place(buf, osc(C4, 0.75, 'sine', detune_cents=7.0, layers=3, amp=0.22)
          * adsr(int(0.75 * SR), 0.05, 0.15, 0.6, 0.35), 0.0)

    total = len(buf)
    fo = int(0.25 * SR)
    buf[-fo:] *= smoothstep(np.linspace(1.0, 0.0, fo))
    return echo(buf, 0.11, (0.22, 0.09))


def s_volume():
    """~70 ms light blip."""
    dur = 0.070
    n = int(dur * SR)
    body = osc(880.0, dur, 'tri', detune_cents=8.0, layers=2, glide=1320.0)
    body *= adsr(n, 0.002, 0.016, 0.45, 0.040)
    top = osc(1760.0, dur, 'sine', detune_cents=5.0, layers=2, amp=0.30)
    top *= adsr(n, 0.001, 0.010, 0.25, 0.035)
    return echo(body + top, 0.040, (0.16,))


# --------------------------------------------------------------------------
# Main
# --------------------------------------------------------------------------

def main():
    if len(sys.argv) < 2:
        outdir = "ui_sfx"
    else:
        outdir = sys.argv[1]
    os.makedirs(outdir, exist_ok=True)

    pack = [
        ("move.wav", s_move),
        ("select.wav", s_select),
        ("back.wav", s_back),
        ("open_menu.wav", s_open_menu),
        ("close_menu.wav", s_close_menu),
        ("notify.wav", s_notify),
        ("error.wav", s_error),
        ("startup.wav", s_startup),
        ("levelup.wav", s_levelup),
        ("volume.wav", s_volume),
    ]

    for name, fn in pack:
        sig = np.asarray(fn(), dtype=np.float64)
        secs = write_wav(os.path.join(outdir, name), sig)
        print("%-15s %6.3f s  ->  %s" % (name, secs, outdir))


if __name__ == "__main__":
    main()

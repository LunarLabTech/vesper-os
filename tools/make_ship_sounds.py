"""Engine sounds for the Unit-status ship: a seamless 4 s cruise hum loop and a short boost whoosh.
Modern and soft (no 8-bit): detuned low drone + turbine whine + filtered fan air. Output 48 kHz stereo WAV."""
import numpy as np, wave
SR = 48000
def save(name, y):
    y = y / max(1e-9, np.max(np.abs(y))) * 0.6
    with wave.open(name, 'wb') as w:
        w.setnchannels(2); w.setsampwidth(2); w.setframerate(SR); w.writeframes((y.T * 32767).astype('<i2').tobytes())
def bandnoise(n, lo, hi, seed):
    x = np.random.default_rng(seed).standard_normal(n); X = np.fft.rfft(x); f = np.fft.rfftfreq(n, 1 / SR)
    X *= ((f > lo) & (f < hi)) * np.exp(-((f - (lo + hi) / 2) / (hi - lo)) ** 2 * 2); return np.fft.irfft(X, n)
# --- cruise loop: every partial completes a whole number of cycles in 4 s, so the loop is seamless
D = 4.0; n = int(SR * D); t = np.arange(n) / SR
def tone(f, ph=0): f = round(f * D) / D; return np.sin(2 * np.pi * f * t + ph)
drone = sum(tone(f) / (k + 1) for k, f in enumerate([55, 110.5, 165, 220.25, 330]))
drone += 0.6 * sum(tone(f * 1.003, 1.0) / (k + 1) for k, f in enumerate([55, 110.5, 165]))
whine = 0.18 * tone(740) * (1 + 0.15 * tone(0.5)) + 0.08 * tone(1480.5)
air = bandnoise(n, 300, 2400, 1)                       # FFT noise is periodic over n: seamless too
air = air / np.max(np.abs(air)) * 0.35 * (1 + 0.2 * tone(1.25))
L = 0.55 * drone / np.max(np.abs(drone)) + whine + air
R = 0.55 * drone / np.max(np.abs(drone)) + whine * 0.9 + np.roll(air, 2400)
save('ship_cruise.wav', np.stack([L, R]))
# --- boost whoosh: a rising filtered-noise sweep with a soft thump, 1.4 s
n = int(SR * 1.4); t = np.arange(n) / SR
env = np.minimum(1, t / 0.08) * np.exp(-np.maximum(0, t - 0.35) * 3.2)
sweep = np.zeros(n); rng = np.random.default_rng(7); x = rng.standard_normal(n)
X = np.fft.rfft(x); f = np.fft.rfftfreq(n, 1 / SR)
for k, c in enumerate(np.linspace(400, 3500, 8)):        # crude time-varying band: 8 overlapping slices
    part = np.fft.irfft(X * np.exp(-((f - c) / 500) ** 2), n)
    w = np.exp(-((t - k * 0.12) / 0.12) ** 2); sweep += part * w
thump = np.sin(2 * np.pi * 70 * t * (1 - t * 0.4)) * np.exp(-t * 9)
y = sweep / np.max(np.abs(sweep)) * env + 0.5 * thump
save('ship_boost.wav', np.stack([y, np.roll(y, 300)]))
print('ok')

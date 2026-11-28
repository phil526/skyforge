# Builds the game's recorded sound effects from Pixabay downloads (assets/audio/pix).
# One-shots: trimmed, normalised. Loops: crossfaded into a seamless loop, then padded
# circularly by PAD seconds each side so any window of the loop length inside is seamless
# (that hides mp3 encoder delay). Runtime uses loopStart=PAD/2, loopEnd=PAD/2+L.
import numpy as np, subprocess, json, sys, os
SR = 44100; PAD = 0.3
src = 'pix'; out = 'enc/sfx'
def load(name, ss=0, t=None, rate=1.0):
    cmd = ['ffmpeg', '-v', 'error', '-ss', str(ss)] + (['-t', str(t / 1)] if t else []) + ['-i', f'{src}/{name}.mp3', '-ac', '1', '-ar', str(SR)]
    if rate != 1.0: cmd += ['-af', f'asetrate={int(SR*rate)},aresample={SR}']
    cmd += ['-f', 'f32le', '-']
    return np.frombuffer(subprocess.check_output(cmd), np.float32).copy()
def save(name, x, kbps=56):
    p = subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 'f32le', '-ar', str(SR), '-ac', '1', '-i', '-', '-b:a', f'{kbps}k', f'{out}/{name}.mp3'], input=x.astype(np.float32).tobytes())
    assert p.returncode == 0
def norm(x, peak=0.89, rms=None):
    if rms: x = x * (rms / (np.sqrt(np.mean(x ** 2)) + 1e-9))
    m = np.max(np.abs(x)) + 1e-9
    return x * min(1.0, peak / m) if rms else x * (peak / m)
def trim(x, th=0.01):
    idx = np.where(np.abs(x) > th * np.max(np.abs(x)))[0]
    if len(idx) == 0: return x
    a = max(0, idx[0] - int(0.005 * SR)); b = min(len(x), idx[-1] + int(0.05 * SR))
    y = x[a:b].copy(); f = int(0.02 * SR); y[-f:] *= np.linspace(1, 0, f); return y
def loop(x, xf=1.0):
    n = int(xf * SR); body = x[:-n].copy(); tail = x[-n:]
    w = np.linspace(0, 1, n); body[:n] = body[:n] * np.sqrt(w) + tail * np.sqrt(1 - w)
    L = len(body); p = int(PAD * SR)
    return np.concatenate([body[-p:], body, body[:p]]), L / SR
meta = {}
def one(key, name, ss=0, t=None, rms=None, rate=1.0, kbps=56):
    save(key, norm(trim(load(name, ss, t, rate)), rms=rms) if not rms else norm(trim(load(name, ss, t, rate)), rms=rms), kbps)
    meta[key] = {}
def lp(key, name, ss, t, xf=1.0, rate=1.0, kbps=64, rms=0.18):
    y, L = loop(load(name, ss, t + xf, rate), xf)
    save(key, norm(y, rms=rms), kbps); meta[key] = {'loop': L, 'pad': PAD}
# loops
lp('eng_jet', 'engine--thruster-loop-562715', 0.3, 6.5, 0.8)
lp('eng_rocket', 'engine--rocketthrustmaxx-100019', 0.5, 6.0, 0.8)
lp('eng_turbine', 'engine--airplane-turbine-engine-loop-326808', 0.1, 2.2, 0.5)
lp('wind', 'wind--smooth-cold-wind-looped-135538', 20, 14, 1.5)
lp('waves', 'waves--ocean-waves-112906', 2, 16, 2.0)
lp('traffic', 'traffic--traffic-in-city-309236', 2, 12, 1.5)
lp('rain', 'rain--calming-rain-loop-398653', 10, 12, 1.5)
lp('hum', 'hum--futuristic-factory-noise-004-311135', 3, 14, 1.5)
# one-shots
one('gull1', 'gull--seagull-2-89447')
one('gull2', 'gull--seagull-sound-effect-272695', 0, 4)
one('horn', 'horn--ship-horn-distant-38390')
one('thunder1', 'thunder--thunder-clap-521194')
one('thunder2', 'thunder--loud-thunder-192165')
one('cheer1', 'cheer--short-crowd-cheer-236776')
one('cheer2', 'cheer--crowd-cheer-406646')
one('pop1', 'pop--balloon-pop-48030')
one('pop2', 'pop--balloon-burst-383750')
one('clank1', 'clank--high-clank-86142')
one('clank2', 'clank--metal-clang-sound-81634')
one('boom1', 'boom--cartoon-explosion-567193')
one('boom2', 'boom--explosion-408449')
one('whoosh1', 'whoosh--simple-whoosh-382724')
one('whoosh2', 'whoosh--whoosh-cinematic-376875')
one('sonic', 'sonic--cinematic-sonic-boom-192120')
one('clamp', 'servo--mechanicalclamp-6217')
one('hiss', 'hiss--compressed-air-gun-burst-504173', 0, 1.4)
one('door', 'hiss--sci-fi-heavy-hydraulic-door-metallic-slide-and-pneumatic-seal-504954')
one('splash', 'splash--water-splash-199583')
one('fanfare', 'fanfare--success-fanfare-trumpets-6185')
one('tada', 'fanfare--tada-fanfare-a-6313')
json.dump(meta, open(f'{out}/meta.json', 'w'), indent=0)

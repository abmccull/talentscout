"""Render the watch's original mono impact sounds without recordings or external assets."""
import math
import random
import struct
import wave
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2] / "public/audio/contacts"
RATE = 44100
# duration, low resonant modes (Hz, amplitude, decay seconds), noise decay, noise level, noise smoothing
IMPACTS = {
    "boot": (.13, [(116,.65,.038),(242,.18,.015)], .012,.47,.60),
    "glove": (.14, [(84,.42,.027),(167,.12,.018)], .027,.65,.30),
    "header": (.10, [(96,.42,.031),(193,.15,.010)], .009,.23,.25),
    "grass": (.12, [(69,.35,.024),(126,.12,.021)], .022,.37,.16),
    "floor": (.23, [(128,.55,.058),(273,.26,.052),(501,.12,.029)], .009,.23,.63),
    "hardcourt": (.15, [(164,.52,.040),(337,.20,.027)], .013,.35,.78),
    "board": (.24, [(132,.46,.066),(292,.27,.047),(621,.17,.031)], .015,.47,.65),
    "frame": (.33, [(480,.37,.079),(891,.23,.063),(1327,.21,.055)], .012,.35,.85),
    "wall": (.17, [(93,.56,.040),(211,.28,.031)], .015,.43,.46),
    "net": (.17, [(461,.035,.026)], .043,.53,.56),
}

def write_impact(name, profile):
    seconds, modes, noise_decay, noise_gain, smoothing = profile
    rng = random.Random("talentscout-touchline/" + name)
    filtered = 0
    samples = bytearray()
    for index in range(round(seconds * RATE)):
        t = index / RATE
        filtered += smoothing * (rng.uniform(-1, 1) - filtered)
        body = sum(amplitude * math.sin(2*math.pi*hz*t) * math.exp(-t/decay)
                   for hz, amplitude, decay in modes)
        noise = filtered * noise_gain * math.exp(-t/noise_decay)
        # Small attack and fade remove hard edges without perceptibly delaying impact.
        envelope = min(1, t/.0015, max(0, (seconds-t)/.012))
        samples.extend(struct.pack("<h", round(25500*math.tanh(body+noise)*envelope)))
    with wave.open(str(ROOT/(name+".wav")), "wb") as output:
        output.setparams((1, 2, RATE, 0, "NONE", "not compressed"))
        output.writeframes(samples)

if __name__ == "__main__":
    ROOT.mkdir(parents=True, exist_ok=True)
    for name, profile in IMPACTS.items():
        write_impact(name, profile)

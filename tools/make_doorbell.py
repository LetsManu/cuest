"""Generate the doorbell chime (soft two-tone ding-dong, stdlib only).

Made for this project; no third-party audio. Deterministic: the same bytes every run.

Usage: python tools/make_doorbell.py [output.wav]
"""

from __future__ import annotations

import math
import struct
import sys
import wave
from pathlib import Path

RATE = 22050
AMPLITUDE = 9000
DEFAULT_OUT = (
    Path(__file__).resolve().parent.parent
    / "custom_components"
    / "cuest"
    / "frontend"
    / "doorbell.wav"
)

# (frequency in Hz, start in s): E5 "ding", then C5 "dong".
NOTES = [(659.25, 0.0), (523.25, 0.5)]
NOTE_SECONDS = 1.0
TOTAL_SECONDS = 1.5
DECAY = 4.5  # exponential decay rate, per second


def render() -> bytes:
    total = int(RATE * TOTAL_SECONDS)
    mix = [0.0] * total
    attack = int(RATE * 0.005)
    n = int(RATE * NOTE_SECONDS)
    for freq, start in NOTES:
        offset = int(RATE * start)
        for i in range(n):
            if offset + i >= total:
                break
            envelope = min(1.0, i / attack) * math.exp(-DECAY * i / RATE)
            mix[offset + i] += envelope * math.sin(2 * math.pi * freq * i / RATE)
    peak = max(abs(s) for s in mix) or 1.0
    samples = [int(AMPLITUDE * s / peak) for s in mix]
    return struct.pack(f"<{len(samples)}h", *samples)


def main(argv: list[str]) -> None:
    out = Path(argv[1]) if len(argv) > 1 else DEFAULT_OUT
    out.parent.mkdir(parents=True, exist_ok=True)
    with wave.open(str(out), "wb") as wav:
        wav.setnchannels(1)
        wav.setsampwidth(2)
        wav.setframerate(RATE)
        wav.writeframes(render())


if __name__ == "__main__":
    main(sys.argv)

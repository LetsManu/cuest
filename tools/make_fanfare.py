"""Generate the quest-done fanfare (square-wave synthesis, stdlib only).

Made for this project; no third-party audio. Deterministic: the same bytes every run.

Usage: python tools/make_fanfare.py [output.wav]
"""

from __future__ import annotations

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
    / "fanfare.wav"
)

# (frequency in Hz, duration in s): a rising C major arpeggio, then a held high C.
NOTES = [
    (523.25, 0.18),
    (659.25, 0.18),
    (783.99, 0.18),
    (1046.50, 0.18),
    (783.99, 0.14),
    (1046.50, 1.20),
]


def _note(freq: float, seconds: float) -> list[int]:
    n = int(RATE * seconds)
    period = RATE / freq
    attack = int(RATE * 0.005)
    out = []
    for i in range(n):
        square = 1 if (i % period) < period / 2 else -1
        envelope = min(1.0, i / attack) * (1 - i / n) ** 1.5
        out.append(int(AMPLITUDE * envelope * square))
    return out


def render() -> bytes:
    samples: list[int] = []
    for freq, seconds in NOTES:
        samples.extend(_note(freq, seconds))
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

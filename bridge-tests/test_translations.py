"""German translations must mirror English exactly (keys, placeholders)."""
import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent / "custom_components" / "cuest"
PLACEHOLDER = re.compile(r"\{(\w+)\}")


def _load(rel):
    return json.loads((ROOT / rel).read_text(encoding="utf-8"))


def _leaves(node, path=()):
    if isinstance(node, dict):
        for k, v in node.items():
            yield from _leaves(v, path + (k,))
    else:
        yield path, node


def test_de_matches_en():
    strings = _load("strings.json")
    en = _load("translations/en.json")
    de = _load("translations/de.json")
    s_leaves = dict(_leaves(strings))
    en_leaves = dict(_leaves(en))
    de_leaves = dict(_leaves(de))
    assert set(s_leaves) == set(en_leaves) == set(de_leaves)
    for path, text in de_leaves.items():
        assert isinstance(text, str) and text.strip(), path
        assert set(PLACEHOLDER.findall(text)) == set(
            PLACEHOLDER.findall(en_leaves[path])
        ), path
    # selector option keys (if any) are identical
    for path in en_leaves:
        if "selector" in path and "options" in path:
            assert path in de_leaves

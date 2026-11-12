"""Check the declared native text palette, not full screen-reader/visual conformance."""
import json
from pathlib import Path
import re

root = Path(__file__).resolve().parents[1]
source = (root / "diploma-quest-android/app/src/main/java/com/diplomaquest/nativeapp/MainActivity.kt").read_text()
colors = dict(re.findall(r"private val (\w+) = Color\(0xFF([0-9A-Fa-f]{6})\)", source))
theme = re.search(r"darkColorScheme\(([^)]*)\)", source)
if not theme or not all(re.search(rf"\b{role}\s*=\s*bg\b", theme.group(1)) for role in ("onPrimary", "onSecondary")):
    raise SystemExit("Expected explicit dark text on native primary/secondary buttons")

def luminance(color: str) -> float:
    channels = [int(color[i:i+2], 16) / 255 for i in (0, 2, 4)]
    linear = [v / 12.92 if v <= 0.04045 else ((v + 0.055) / 1.055) ** 2.4 for v in channels]
    return sum(v * weight for v, weight in zip(linear, (0.2126, 0.7152, 0.0722)))

def contrast(foreground: str, background: str) -> float:
    low, high = sorted((luminance(foreground), luminance(background)))
    return (high + 0.05) / (low + 0.05)

pairs = {
    "primary_text_on_cards": ("bright", "panel"),
    "body_text_on_cards": ("muted", "panel"),
    "gold_text_on_cards": ("gold", "panel"),
    "primary_button_label": ("bg", "bright"),
    "secondary_button_label": ("bg", "gold"),
}
ratios = {name: contrast(colors[fg], colors[bg]) for name, (fg, bg) in pairs.items()}
failed = [name for name, ratio in ratios.items() if ratio < 4.5]
print(json.dumps({"scope": "declared native text palette", "minimum": 4.5, "ratios": ratios}, indent=2))
if failed:
    raise SystemExit("Insufficient text contrast: " + ", ".join(failed))

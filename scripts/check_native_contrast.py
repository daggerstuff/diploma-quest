"""Check the declared native text palette, not full screen-reader/visual conformance."""
import json
import re
from pathlib import Path

root = Path(__file__).resolve().parents[1]
source = (root / "diploma-quest-android/app/src/main/java/com/diplomaquest/nativeapp/ui/theme/Theme.kt").read_text()
colors = dict(re.findall(r"\bval (\w+) = Color\(0xFF([0-9A-Fa-f]{6})\)", source))
theme = re.search(r"darkColorScheme\(([^)]*)\)", source)
if not theme:
    raise SystemExit("Native theme declaration was not found")
roles = dict(re.findall(r"\b(primary|onPrimary|secondary|onSecondary)\s*=\s*QuestColors\.(\w+)\b", theme.group(1)))
if not all(role in roles and roles[role] in colors for role in ("primary", "onPrimary", "secondary", "onSecondary")):
    raise SystemExit("Use explicit named palette colors for native primary/secondary fills and labels")


def luminance(color: str) -> float:
    channels = [int(color[i:i+2], 16) / 255 for i in (0, 2, 4)]
    linear = [v / 12.92 if v <= 0.04045 else ((v + 0.055) / 1.055) ** 2.4 for v in channels]
    return sum(v * weight for v, weight in zip(linear, (0.2126, 0.7152, 0.0722)))


def contrast(foreground: str, background: str) -> float:
    low, high = sorted((luminance(foreground), luminance(background)))
    return (high + 0.05) / (low + 0.05)


pairs = {
    "primary_text_on_cards": (roles["primary"], "Panel"),
    "body_text_on_cards": ("Muted", "Panel"),
    "gold_text_on_cards": ("Gold", "Panel"),
    "primary_button_label": (roles["onPrimary"], roles["primary"]),
    "secondary_button_label": (roles["onSecondary"], roles["secondary"]),
    "arcade_body_text": ("Muted", "ArcadeInk"),
    "arcade_gold_text": ("Gold", "ArcadeInk"),
    "arcade_button_label": ("ArcadeInk", "Gold"),
    "arcade_warning_text": ("ArcadeWarning", "Panel"),
}
ratios = {name: contrast(colors[fg], colors[bg]) for name, (fg, bg) in pairs.items()}
failed = [name for name, ratio in ratios.items() if ratio < 4.5]
print(json.dumps({"scope": "declared native text palette", "minimum": 4.5, "ratios": ratios}, indent=2))
if failed:
    raise SystemExit("Insufficient text contrast: " + ", ".join(failed))

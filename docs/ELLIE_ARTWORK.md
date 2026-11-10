# Ellie artwork

The approved original master was recovered from `ellie_approved_art_payload.txt`. The previous 7,500-byte production WebP declared a larger RIFF container and failed both Pillow and Android decoding. The restored master is 11,574 bytes and decodes correctly.

Five standalone whole-body poses were generated with the built-in image generator using the approved master as the identity reference. No expression was pasted onto the original body. Images retain real alpha and were losslessly encoded as WebP without cropping, resizing or recoloring. Web and Android package identical bytes.

| State | Web path | Android resource | Pose prompt |
| --- | --- | --- | --- |
| Welcome | `public/art/ellie-welcome.webp` | `ellie_welcome` | Friendly welcoming stance, both eyes open, warm smile, one free hand gently waving while the purple spellbook rests at her side. |
| Guide | `public/art/ellie-guide.webp` | `ellie_guide` | Attentive teaching stance, an open purple spellbook in one hand and the star wand pointing gently outward to the right. |
| Thinking | `public/art/ellie-thinking.webp` | `ellie_thinking` | Thoughtful curious stance, head tilted, gaze upward, free hand resting under her chin, purple spellbook held at waist level. |
| Celebrate | `public/art/ellie-celebrate.webp` | `ellie_celebrate` | Joyful celebratory pose with both arms raised, gold star wand lifted high, happy open eyes and a delighted smile, a few tiny gold sparkles. |
| Encourage | `public/art/ellie-encourage.webp` | `ellie_encourage` | Reassuring supportive stance, kind gentle smile, one hand held near her heart, purple spellbook tucked safely against her body, star wand lowered. |

Shared prompt: Preserve the approved small grey elephant with oversized pink inner ears, right-curving trunk, dark purple eyes and eyelashes, gold bow, teal cape with gold trim and star clasp, cream and gold dress, brown belt and pouch, purple star spellbook and gold wand with teal star gem. Preserve body proportions, costume and pixel-art shading. Produce a coherent new full-body illustration on genuine transparency, centered with feet and wand visible. No background, floor, captions, letters, UI or watermark.

The web state contract remains `data-ellie-state`. Android maps the same names in `EllieMascot`. Login, avatar icons, walkthrough, scenes, tips, rewards and birthday use the same character family. Old character SVG definitions were removed from `icons.js`. Reduced-motion behavior remains in place.

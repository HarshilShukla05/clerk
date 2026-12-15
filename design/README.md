# Clerk design system and launch page

`landing/index.html` is the approved public launch page for clerk.discomp.cloud. It is one static file with no build step. It uses the characters in `landing/peeps/`. `landing/shots/` has reference screenshots for desktop.

Preview it locally:

```bash
python3 -m http.server 4321 --directory design/landing
```

## Direction

A hand-drawn comic. Black ink on cream paper, one loud orange, a yellow highlighter, and illustrated people on every section. No purple gradients, glassy cards or rows of icons. The page tells a story with one main character, **Mo**, and five other people for the use cases.

## Tokens

| Token | Value | Use |
|---|---|---|
| `--paper` | `#F3EEE4` | Page background |
| `--paper2` | `#EAE3D5` | Pricing band, chips, user chat bubble |
| `--ink` | `#141414` | Text, borders, dark sections |
| `--mute` | `#5c5850` | Secondary text |
| `--white` | `#fffdf8` | Cards |
| `--hot` | `#FF4A1C` | The one accent: blob, underline, button shadow |
| `--mark` | `#FFE14A` | Highlighter, stickers, "your machine" plan |
| `--sky` `--lilac` `--mint` `--pink` | `#9CC9FF` `#C9B8FF` `#9BE3B5` `#FFB3C7` | Panel and person backgrounds only |

- **Borders:** `2.5px solid ink`. **Hard shadow:** `5px 5px 0 ink`, never a blur.
- **Buttons:** ink fill with a `3px 3px 0 --hot` shadow. They lift on hover and press flat on click.
- **Paper grain:** a fixed SVG noise layer over the page (`body::before`).

## Type (Google Fonts)

| Role | Font |
|---|---|
| Display: H1 (no underline or decoration), H2, prices | Bricolage Grotesque 800, tracking -0.035 to -0.05em |
| Body | Geist 400/500/600 |
| Code, URLs, labels | Geist Mono |
| Hand notes, comic captions, name tags | Caveat 700 |

## Characters

All characters come from **Open Peeps** by Pablo Stanley (CC0: free for commercial use, no credit needed; the footer credits it anyway). Each one is a bust made from parts with `tools/peep.py`, in ink `#141414` and cropped.

| File | Parts (head / face / body / extras) |
|---|---|
| `mo-hero` | Pomp / Cheeky / Device / Glasses 2 |
| `mo-scroll`, `mo-paste`, `mo-wait`, `mo-win` | Same Mo with Awe, Driven, Suspicious, Smile Big. Keep the Device body so he wears one outfit in every panel. |
| `cook` (Priya) | Bun / Eating Happy / Paper |
| `dev` (Sara) | Hijab / Driven / Macbook |
| `student` (Dami) | Afro / Calm / Striped Pocket Tee / Glasses |
| `creator` (Lena) | Medium Bangs 3 / Cheeky / Explaining |
| `gym` (Rex) | Shaved 2 / Serious / Gym Shirt / Goatee 1 |
| `host` | Twists 2 / Smile / Macbook |

`tools/peep.py` needs the Open Peeps parts folder (`Flat Assets/Separate Atoms`), which is not in this repo. It lives in the owner's local design folder.

## Page sections

1. **Hero:** "Saw it in a reel? Get every word." Copy box with the MCP URL. Mo with a reel card, a dashed arrow, a transcript card that types itself, and a spinning "~10s" sticker.
2. **Marquee:** the supported platforms.
3. **"A 10-second story, starring Mo":** four comic panels that appear as you scroll.
4. **"What will you paste?":** five people as tabs. A Claude chat mock plays each case and cycles on its own until someone clicks.
5. **Setup:** 3 steps plus the Claude Code command.
6. **Pricing, "Free. Or freer.":** Free (25 a month, up to 10 min) · Pro (coming soon) · Your machine (via discomp, early access).
7. **FAQ**, then the closing line "Stop rewatching. Start pasting." with the whole cast and a big outline wordmark.

Motion respects `prefers-reduced-motion`. Layout breakpoints are 980px and 560px. Tested at 1440px and 375px.

## Notes for putting it live

- The page reads `/status` for the "nodes online" badge only when it is served from `clerk.discomp.cloud`.
- The footer links go to `/privacy`, `/terms` and `/status` on the live site.
- **Check these before launch:**
  - The "Connect via discomp" button goes to `https://discomp.cloud`. That address is a guess.
  - The "Your machine" plan is labelled early access, because discomp cannot run the Clerk node on users' machines yet.
  - Pro has no price.
  - The FAQ says "around ten seconds", but `/status` showed about 16 s on average.
  - The demo chats and reel titles are made-up examples.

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
| Display: H1, H2, prices, poster titles | Bricolage Grotesque 800, tracking -0.035 to -0.05em. The second line of the H1 and of each poster title is white with an ink outline and a hard ink shadow. Never underline the H1. |
| Body | Geist 400/500/600 |
| Code, URLs, labels | Geist Mono |
| Hand notes, comic captions, name tags | Caveat 700 |

## Characters

All characters come from **Open Peeps** by Pablo Stanley (CC0: free for commercial use, no credit needed; the footer credits it anyway). Each one is a bust made from parts with `tools/peep.py`, in ink `#141414` and cropped.

| File | Parts (head / face / body / extras) |
|---|---|
| `mo-hero` | Pomp / Cheeky / Device / Glasses 2 |
| `mo-stuck` | Same Mo with the Concerned face: the "Before" frame in the hero |
| `mo-scroll`, `mo-paste`, `mo-wait`, `mo-win` | Same Mo with Awe, Driven, Suspicious, Smile Big. Keep the Device body so he wears one outfit in every panel. |
| `cook` (Priya) | Bun / Eating Happy / Paper |
| `dev` (Sara) | Hijab / Driven / Macbook |
| `student` (Dami) | Afro / Calm / Striped Pocket Tee / Glasses |
| `creator` (Lena) | Medium Bangs 3 / Cheeky / Explaining |
| `gym` (Rex) | Shaved 2 / Serious / Gym Shirt / Goatee 1 |
| `host` | Twists 2 / Smile / Macbook |

`tools/peep.py` needs the Open Peeps parts folder (`Flat Assets/Separate Atoms`), which is not in this repo. It lives in the owner's local design folder.

## Page sections

1. **Hero** uses “Transcripts for Reels” and the two original Mo frames. Choosing Shorts, Podcasts or X videos changes the example in the comic. Any supported link works in the form. It posts to `/app/share` on the Worker.
2. **Marquee** lists supported platforms.
3. **From a Reel to your clipboard** uses four comic panels with links to Android and iPhone setup.
4. **A transcript in Claude** shows five people as tabs. Each person gets a **poster** (4:5): a two-line title ("Saw it. Cooked it.", "Saw it. Shipped it.", "Heard it. Aced it.", "Saw it. Posted it.", "Saw it. Lifted it."), the person, and props drawn as inline SVG in the same ink style: garlic, lemon and a steaming pot · a Short phone, a code diff and a PR badge · flashcards, an A+ stamp and a pencil · a ring light, a candle and a 3M likes bubble · a dumbbell, a 3-day plan and sweat drops. The props live in the `art` object in the page script on a 400×500 grid. A Claude chat mock plays each case and cycles on its own until someone clicks.
5. **Add Clerk to Claude** has the connector URL and links to the developer guides and the share app.
6. **Pricing** shows Free (25 a month, up to 10 minutes), Pro and Your machine.
7. **FAQ** leads to “Take your transcript anywhere.” The whole cast appears above the outline wordmark.

Motion respects `prefers-reduced-motion`.

**Responsive rules.** Sizes come from the container, not fixed pixels:
- The hero text column, each comic panel, each poster and the hero frames are CSS containers (`container-type:inline-size`). Their type and spacing use `cqw` with `clamp()`. The homepage H1 is `clamp(30px,13.6cqw,100px)` of its own column, so it never gets wider than the column.
- Grids use `minmax(0,1fr)`, so long content like the MCP URL can't push a card off screen.
- The closing character row is a flex row that shrinks to fit.
- `.wrap` grows to 1400px on big screens.
- Layout breakpoints: 980px (one column) and 560px (phone).

Checked with an overflow and overlap audit at 320, 375, 768, 844×390 (landscape), 1024, 1440 and 1920px: no sideways scroll, no clipped headings.

## Notes for putting it live

- The page reads `/status` for the footer status only when it is served from `clerk.discomp.cloud`.
- The footer links go to `/privacy`, `/terms` and `/status` on the live site.
- **Check these before launch:**
  - Verify the "See discomp" link to `https://discomp.cloud/join/`.
  - Confirm availability before removing the “coming soon” label from Your machine.
  - Pro has no price.
  - Check the 10–20 second estimate against recent timings.
  - The demo chats and reel titles are made-up examples.

## Public guides and legal pages

The Worker reads four marked sections in `landing/index.html` to render public pages.
Keep the font links and styles in `theme`, the header links in `nav`, the illustrated
frames in `comic` and the footer in `footer`. Keep the home page scripts outside
these sections. The guides use the static example when no script runs.

Use `cloud/src/public-design.ts` for the public page layout. Use the two parts of
each guide heading for the ink line and the outlined line. Keep the URL field and
submit button above the illustration on phones. In `cloud`, run `npm test` to check
the shared markup and `npm run test:share` with the local test Worker and fake Google
service to check the rendered branding, keyboard controls and transcript flow.

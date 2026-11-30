# sencheq: brand asset prompts

Briefs for generating new brand art (illustrations, social images, icons) that match the current design system in [DESIGN.md](DESIGN.md). Use them with an image model (Recraft, Ideogram, Midjourney) or hand them to a designer. For anything that must scale, ask for SVG.

What already exists, so check here before making something new:

| Asset | Where |
|---|---|
| Wordmark (light and dark), symbol, app icon, favicon | `frontend/public/brand/` (keep these, do not redraw) |
| Illustrations: features and states (empty, error, success, lock, 404, maintenance, verify email) | `frontend/public/brand/illustrations/` |
| Shapes: swooshes, bursts, confetti, blobs, stickers, patterns | `frontend/public/brand/shapes/` |
| Wave dividers, hero background | `frontend/public/brand/web/` |
| Email images (PNG) | `frontend/public/brand/email/` |
| Link preview | `frontend/public/brand/og.jpg` (1200×630) |

## 0. Brand facts (paste into every prompt)

- **Name:** sencheq, always lowercase.
- **Product:** cross-border digital cheques. Write a cheque, send the link in any chat, and the person holding it claims the money to their wallet. Unclaimed cheques come back.
- **Tagline:** If you can send a message, you can send money.
- **Mood:** bold, blunt, human money. A confident challenger, a streetwise friend who is good with money, not a bank. Not crypto-flashy, not corporate.
- **Palette (use only these):**
  - Forest green `#122315`: main dark background
  - Raised green `#1F3A24`: cards on dark
  - Lime `#4ED44A`: the one action colour, key numbers
  - Soft lime `#9FE870`: tags and accents
  - Cream `#F3EDE4`: main light surface and text on dark
  - Pink `#E85DC8`: a single highlight per image, never more
  - Gold `#FFC83D`: coins only
- **Type:** ultra-heavy condensed uppercase for headlines (Anton). Clean geometric sans for everything else (DM Sans).
- **Shapes:** flat colour blocks, organic swooshes and ribbons, thick dark outlines (about 4px) on illustrated objects. No gradients, no 3D, no glossy highlights. A soft lime or pink glow is allowed only behind a hero phone or cheque.
- **Signature move:** one word of a headline on a tilted pink marker block.

## 1. Logo (keep, do not regenerate)

The sencheq wordmark and symbol in `frontend/public/brand/` are final. Use the cream version on dark and the dark version on light. Do not recolour, stretch, outline or put it on busy images without a solid block behind it. Minimum size: 96px wide on screen.

## 2. Illustrations

Shared style for every illustration:

> Flat vector illustration, 400×300, on a cream `#F3EDE4` rounded card (28px radius). Objects drawn with thick forest green `#122315` outlines and flat fills in lime `#4ED44A`, cream and forest green. One or two small accent dots in pink `#E85DC8` or soft lime. No gradients, no shadows, no faces, no text. Simple, chunky, friendly. SVG.

Ideas that fit the product:
- **Cheque in a chat:** a speech bubble holding a small cheque with a lime amount box.
- **Wallet receiving:** a lime wallet with a cheque sliding in and a small tick.
- **Comes back:** a cheque on a curved arrow returning to a hand.
- **Expiry:** a cheque with a small clock badge.
- **Local payout (coming soon):** a phone with a banknote, drawn slightly faded.

**Negative:** no coins with real brand logos, no USDC, Stellar, Base or Solana official marks, no flags, no realistic people.

## 3. Social images

### Link preview (1200×630)
> Forest green `#122315` background. Huge Anton uppercase headline in cream on three lines: "IF YOU CAN SEND / A MESSAGE, / YOU CAN SEND MONEY." with "MONEY." on a pink `#E85DC8` marker block. The cream sencheq wordmark top left. A lime pill bottom left: "Send money across borders by link". Two thick swooshes, lime and pink, bottom right. Flat, no gradients.

The current `og.jpg` was built this way from the real fonts and wordmark.

### Square post (1080×1080)
> Forest green background, cream Anton headline of four to six words with one pink marker word, a lime pill with the call to action ("Write a cheque"), the cream wordmark small at the bottom. One swoosh or burst shape in a corner, away from the text.

### Story (1080×1920)
> Same as the square post, stacked vertically, with a large tilted cream cheque in the middle showing a lime amount box and a green PAID stamp.

### Banner (1500×500)
> Forest green background, cream wordmark left, the tagline right in Anton uppercase with "money." on the pink marker, a lime swoosh running under both.

## 4. Icons

The app uses `lucide-react`. Only draw custom icons if lucide has nothing suitable, in this style:

> Line icon, 24×24 grid, 2px stroke, rounded caps and joins, `currentColor`, no fill except when selected, no text, transparent background. SVG.

Network marks (Stellar, Base, Solana) are drawn in code (`NetworkIcon` in `ui.tsx`) as a dark disc with a lime mark. Do not use the official logos.

## 5. Export checklist

- SVG master, plus PNG at 1× and 2× where needed (emails need PNG).
- Check the art on cream and on forest green.
- No colour outside the palette in section 0, and at most one pink element.
- File names: `brand-[asset]-[variant]-[size].ext`, kebab-case.
- Put finished files in the matching folder under `frontend/public/brand/`.

## 6. Before you publish

- Check that nothing resembles another brand's logo, mascot or illustration.
- Any copy on an image follows the voice in [DESIGN.md](DESIGN.md): plain words, real numbers, no promises of returns, and do not call sencheq a bank.
- Remember link previews are cached by WhatsApp and others. After replacing `og.jpg`, test with a fresh link.

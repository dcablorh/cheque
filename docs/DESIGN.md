# sencheq design system

> Editorial money. Warm paper canvas, near-black forest ink, hairline borders, one electric lime for actions, tight oversized headlines and a single hot-pink marker word. A streetwise friend who is good with money, not a bank.

This is the system the web app is built with today. When you build or change a screen, match this file. When this file and the code disagree, fix whichever is wrong in the same change.

| What | Where in code |
|---|---|
| Colours, fonts, radii, shadows, animations | `frontend/tailwind.config.ts` |
| Global styles, buttons, fields, loading and motion classes | `frontend/src/app/globals.css` |
| Shared components | `frontend/src/components/ui.tsx` |
| Interactive pieces (code boxes, count-up, scroll bar, expiry demo) | `frontend/src/components/Extras.tsx` |
| Wallet and account menus | `WalletButton.tsx`, `AccountMenu.tsx` |
| Phone call-to-action dock | `MobileDock.tsx` |
| Marketing site styles (announcement bar, floating nav, hero, tabs, sections) | `frontend/src/app/landing.css` |
| Marketing site pieces (nav, platform tabs, GSAP motion layer) | `frontend/src/components/landing/` |
| Brand art (illustrations, shapes, dividers, matte 3D renders) | `frontend/public/brand/` (landing renders in `brand/redesign/`) |

The palette, shapes and illustrations come from our brand kit (Bold Green Fintech). The sencheq wordmark and mark are our own and are kept as they are.

## 1. Principles

1. **The cheque is the hero.** It is always drawn as a long landscape cheque, at every screen width. On the claim success screen it is the biggest thing on the page.
2. **One action colour.** Lime means "do this". Nothing else is lime-filled except success.
3. **Type is the loudest thing.** Headlines are huge, tightly tracked (weight 600, tracking -.04em) and sentence case. Body text stays calm at 16–18px.
4. **Paper, not glass.** The canvas is warm cream, cards are white or linen with 1px hairlines. Elevation is never done with drop shadows — only the cheque, toasts and floating menus carry one. One dark green band per page breaks the rhythm.
5. **Show, don't explain the plumbing.** People see a cheque, a link and a wallet. Words like escrow, Soroban, bridging and chain IDs stay out of the interface.
6. **Plain money words.** "Write a cheque", "Send the link", "Claim", "It is yours".

## 2. Colour

Use the Tailwind token, never a raw hex, except inside SVG art and emails.

| Role | Token | Hex |
|---|---|---|
| Primary dark background | `green-900` (also `night`) | `#122315` |
| Raised surface on dark | `green-700` | `#1F3A24` |
| Border or hover on dark | `green-600` | `#2B4A31` |
| Action, key numbers, success | `lime-500` (also `brand-500`) | `#4ED44A` |
| Hover on action | `lime-400` | `#6FE06B` |
| Soft accent, tags | `lime-300` | `#9FE870` |
| Success tint | `lime-100` | `#E3F7D3` |
| Light surface | `cream-100` (also `paper`) | `#F3EDE4` |
| Inset surface, skeletons | `cream-200` | `#E9E1D3` |
| Highlight, used sparingly | `pink-500` | `#E85DC8` |
| Error fill on dark | `danger` | `#FF5A4E` |
| Error text on light | `cedi` | `#C2281C` |
| Warning | `warning` / `warning-100` | `#FFC83D` / `#FFF3CC` |
| Muted text on light | `ink-mute` | `#4A5A4D` |
| Page canvas | `canvas` (also `cream-100`) | `#F3EDE4` |
| Linen surface (art frames, inset panels) | `linen` (also `cream-200`) | `#EAE3D8` |
| Elevated card surface | `white` / `paper` | `#FFFFFF` |
| Hairline border | `--hairline` / `border-hair` | `#122315` at 10% |

Rules:
- **Lime is the only action colour.** Primary buttons are lime with dark green text.
- **Pink is a highlight, once per view.** One marker word in a headline, a burst shape or a badge. Never a button, never an error. Marker text is ink on pink (`.hl`), which passes 4.5:1; cream on pink does not.
- **Never put lime text on cream or white.** It fails contrast. Use `brand-700` (`#1F7A1B`) for green text on light surfaces.
- **Errors are red, never pink**, and always come with an icon and words.
- **At most three colours in view**: the base, lime, and either cream or pink.

## 3. Typography

| Role | Font | Notes |
|---|---|---|
| Display | **Public Sans** (variable, 100–900) | Headlines and big numbers at weight 600, tracking -.04em, line-height 1.02, sentence case. Use the `.display` class. |
| Body and UI | **Public Sans** | 400 body, 500 secondary, 600 labels and buttons. Sentence case. |
| Cheque numbers | system mono (`--font-mono`) | The cheque number, MICR line and addresses. |

- One family for everything (like the reference site), so the page reads as one voice.
- All numbers use tabular figures.
- Headline scale: hero `clamp(46px, 8.8vw, 104px)`, section `clamp(32px, 4.6vw, 62px)`, card `24 to 34px`.
- **The marker word:** wrap one word of a headline in `<Marker>`. It renders a pink block with ink text (`.hl`).
- Uppercase is for eyebrows and small labels only. UI text is sentence case.

## 4. Layout and shape

- 1240px container (`.page-x` / `max-w-page`), 20px side gutter on phones.
- Radius: 8px small, 12px fields, buttons and tabs (`rounded-md`), 16px cards (`rounded-lg`), 24px hero cards and art frames (`rounded-xl`), full pill for tags and badges.
- Elevation is flat: cards are white or linen with 1px `--hairline` borders. Shadows are only used for the cheque itself, toasts and floating menus.
- Sections sit on the cream canvas with generous vertical rhythm (`clamp(64px, 8.5vw, 120px)`); one full-bleed dark green band per page and one soft lime wash panel (final CTA, announcement bar).
- Decorative shapes (`<Shape>`: swooshes, bursts, confetti) sit behind or beside content, never over text. On phones they are usually hidden.

### Phones

- Rows of cards become swipeable carousels with a peek of the next card (`.snap-row`), with a "Swipe" hint above.
- The landing page shows a floating lime "Write a cheque" dock once the hero scrolls away. It hides near the final call to action and the footer.
- Primary actions stick to the bottom of the screen on long forms (new cheque, claim).
- The header always fits on one line at 375px: logo plus two 44px pills.
- No sideways scroll at any width.

## 5. Components

### Buttons
| Class | Use |
|---|---|
| `btn-primary` | The main action. Lime pill, 56px high, bold. |
| `btn-dark` | Main action on a lime section. |
| `btn-ghost` / `btn-ghost-light` | Secondary, outlined on light or dark. |
| `btn-danger` | Cancel and refund. |
| `btn-sm` / `btn-lg` | 40px and 64px sizes. |

A trailing arrow icon nudges right on hover.

### Fields
`.field` is 56px high with a 16px radius, a 1.5px border and a lime focus ring. Labels sit above in bold sentence case (`.label`). Errors set `aria-invalid` and point to a help line with `aria-describedby`.

### Code entry (`OtpInput`)
Six boxes, one real input underneath, so paste and phone autofill work. Pasting any text pulls out the digits ("Your code is 482 913" fills all six). Shown with `SentNotice`, which says where the code went: the full email for sign-in, and a masked one for claims (`dcab••••@gmail.com`).

### Notes and feedback
- `ErrorNote`, `FailureNote`: red tint, icon, what happened and what to do.
- `SuccessNote`: lime tint with a tick.
- `Toast`: dark pill, bottom centre, lime tick ("Link copied").
- `StatusPill`: small pill per cheque state (Ready to claim, Paid, Cancelled...).
- `EmptyState`: illustration, one line, one action.

### Loading and progress
- `Skeleton`: shimmering placeholder blocks shaped like the content.
- `PageLoader`: pulsing lime disc for full-page waits.
- `DotsLoader`: lime, pink and cream dots for short waits.
- `ProgressBar`: set or indeterminate.
- `ProcessingRail`: steps for a payout in flight, always "Cheque opened, On its way, Delivered".
- `SendingAnim`: small cheques glide into a lime wallet. One simple hop, so it never looks like bridging.

### Celebration
- `SuccessCheck`: the lime disc pops, then the tick draws in.
- `Burst`: a one-time rain of green banknotes and gold coins over the cheque. Hidden for reduced motion.

### Networks
`NetworkIcon` and `NetworkBadge` draw Stellar, Base and Solana in the brand palette (dark disc, lime mark). The payout address field shows all three with their format hints, lights up the one an address belongs to, and puts its mark inside the field.

### Wallet and account
- `WalletButton`: "Connect wallet", or once connected a chip with the network mark, a green dot and the short address. It opens a menu with the full address, Copy address (with a fallback when the clipboard is blocked) and Disconnect.
- `AccountMenu`: initial and name; opens a menu with the email and Sign out.
- Both pills are 44px high with the same border, so the header lines up.

### Logo
The sencheq wordmark artwork in `public/brand/`. Light version on dark, dark version on light. Do not recolour, stretch or redraw it.

## 6. The cheque (`ChequePaper`)

Drawn at a fixed 720px design width and scaled to fit its container (`ScaleToFit`), so it is always landscape.

- Security-tinted paper with a fine guilloche pattern and an inner border, 24px corners.
- Top: logo, "Cross-border cheque", cheque number, date.
- Middle: "Pay to the order of" with the payee in display type, and the amount in a bordered box with the currency code.
- The amount in words, the memo, and the signature (drawn by the sender, or their name in script).
- MICR line along the bottom.
- Stamps: **PAID** (green) and **VOID** (cancelled) land with a short stamp animation.

## 7. Screens

### Landing (`/`)
Editorial — one centred column of type on the cream canvas, with a floating white nav pill and a soft lime announcement strip. In order:
1. Announcement bar (dismissible, remembered for the session) and the floating nav pill (links fold into a sheet on phones).
2. Hero: pill, tight two-line headline with the pink marker word, subtitle, two buttons, a three-item trust line, and a framed matte 3D cheque render with two floating status chips.
3. Statement band ("Send to settled") — one large sentence and a short paragraph.
4. Platform overview: five vertical tabs (Payroll, Cheques, Treasury, Agents, Audit) that swap a panel with copy, a "Find out more" link and a product mock card.
5. How it works: three numbered steps beside the interactive pay-run preview (`.pay-preview`).
6. Why sencheq: three numbered feature cards.
7. The claim: the wallet render with a floating chip and three steps (open the link, confirm by email, paste a wallet).
8. Everywhere: a country marquee (flags + currency) and three corridor cards — write today, anywhere with a wallet, local cash-out coming soon.
9. Safe by design: the one dark green band — Reliable, Trusted, Secure.
10. FAQ accordion (first item open), the soft lime final call to action, and the dark green footer with a giant wordmark.

There is no pricing section. The fee is shown before the sender confirms, inside the app.

### Sender app (`/app`)
- **Sign in:** email, then the six-box code with a "Code sent to …" notice.
- **Dashboard:** greeting, three stat tiles (Waiting, Paid, All cheques) and cheque rows with a coloured initial per state.
- **New cheque:** live cheque preview, form, signature pad, and a sticky action bar on phones.
- **Cheque detail:** share panel with a success tick ("Cheque issued"). Delivered cheques get the cash celebration. Cancelled, expired and refunded cheques each get their own explanation.

### Claim (`/c/[token]`)
1. "Ama sent you ₵500.00" with the amount on the marker, and the cheque.
2. Claim: email code if the sender added an email, then the payout address step with network detection. Local payout methods show as "Coming soon".
3. Sending: the sending animation and the three steps.
4. Success: the cheque large with the PAID stamp and the cash rain, and one slim strip with the amount, network, receipt link and "Send a cheque of your own".

The connected wallet is never filled in automatically. "Use my connected wallet" fills it only when tapped.

## 8. Motion

- 150 to 250ms, `cubic-bezier(.2,.8,.2,1)` (`ease-brand`) inside the app.
- The landing page has one GSAP layer (`LandingMotion.tsx`): the hero plays a short intro (pill, masked headline lines, subtitle, buttons, art, chips), `[data-reveal]` blocks rise in once on scroll, `[data-reveal-group]` staggers its items, the hero art drifts on a scrub, and the floating chips idle. Everything is opt-in through data attributes, so server HTML stays visible with JS off.
- In-app content rises in on scroll (`<Reveal>`), and success screens reveal in stages (`.rise-1` to `.rise-4`).
- Numbers count up once when they scroll into view.
- Everything respects `prefers-reduced-motion` via `gsap.matchMedia`: loops stop, the cash rain is hidden, and content shows immediately.

## 9. Voice

Confident, plain, a little cheeky, always clear about money.

- Benefit first, then proof. Short sentences.
- Numbers beat adjectives, and say real timings.
- Honest about fees and limits. The fee is shown before you confirm.
- Errors say what happened and what to do, with no exclamation marks.
- Sentence case in the UI. Avoid emoji in product UI.
- Keep the plumbing out of view: say "wallet", "claim" and "comes back to you", not escrow, Soroban or bridging.

## 10. Accessibility

- Contrast meets AA. The focus ring is always visible: 2px lime with a dark gap.
- Touch targets are at least 44px.
- Colour is never the only signal: status comes with an icon or words.
- Decorative art uses `alt=""`. Informative images have alt text.
- Forms put labels above fields and link errors with `aria-describedby`.

## 11. Link previews and email

- **Open Graph:** `public/brand/og.jpg` (1200×630). The site URL comes from `NEXT_PUBLIC_APP_URL`, falling back to Vercel's production domain. Claim links get their own preview: "You have a cheque waiting".
- **Email** (`packages/notify/src/templates.ts`): 600px tables with inline styles. A dark header with the logo and a pink marker on the last word of the heading, a swoosh band, an illustration, a white body and a lime pill button. Images load from `NEXT_PUBLIC_APP_URL/brand/email/`, so the API needs that set. Without it, emails fall back to a text wordmark.

## 12. Adding something new

1. Reuse a component from `ui.tsx` or `Extras.tsx` before writing a new one.
2. Use the tokens above, not raw hex.
3. Check it at 375px and on desktop, and with reduced motion on.
4. Add it to this file if other screens should reuse it.

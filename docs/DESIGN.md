# sencheq design system

> Bold, blunt, human money. Dark forest green and cream, one electric lime for actions, huge condensed headlines, and a single hot-pink highlight. A streetwise friend who is good with money, not a bank.

This is the system the web app is built with today. When you build or change a screen, match this file. When this file and the code disagree, fix whichever is wrong in the same change.

| What | Where in code |
|---|---|
| Colours, fonts, radii, shadows, animations | `frontend/tailwind.config.ts` |
| Global styles, buttons, fields, loading and motion classes | `frontend/src/app/globals.css` |
| Shared components | `frontend/src/components/ui.tsx` |
| Interactive pieces (code boxes, count-up, scroll bar, expiry demo) | `frontend/src/components/Extras.tsx` |
| Wallet and account menus | `WalletButton.tsx`, `AccountMenu.tsx` |
| Phone call-to-action dock | `MobileDock.tsx` |
| Brand art (illustrations, shapes, dividers, email images) | `frontend/public/brand/` |

The palette, shapes and illustrations come from our brand kit (Bold Green Fintech). The sencheq wordmark and mark are our own and are kept as they are.

## 1. Principles

1. **The cheque is the hero.** It is always drawn as a long landscape cheque, at every screen width. On the claim success screen it is the biggest thing on the page.
2. **One action colour.** Lime means "do this". Nothing else is lime-filled except success.
3. **Type is the loudest thing.** Headlines are huge, condensed and uppercase. Body text stays calm.
4. **Flat colour blocks.** Sections alternate dark green, cream and lime, joined by wave dividers. No gradients, no glass, no heavy shadows.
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

Rules:
- **Lime is the only action colour.** Primary buttons are lime with dark green text.
- **Pink is a highlight, once per view.** One marker word in a headline, a burst shape or a badge. Never a button, never an error.
- **Never put lime text on cream or white.** It fails contrast. Use `brand-700` (`#1F7A1B`) for green text on light surfaces.
- **Errors are red, never pink**, and always come with an icon and words.
- **At most three colours in view**: the base, lime, and either cream or pink.

## 3. Typography

| Role | Font | Notes |
|---|---|---|
| Display | **Anton** | Headlines and big numbers, uppercase. Use the `.display` class. It is a single weight, so never add `font-bold`. |
| Wide display | **Archivo Black** | Short marketing sub-heads (`.wide`). Use rarely. |
| Body and UI | **DM Sans** | 400, 500 and 700. Labels and buttons are bold, sentence case. |
| Cheque numbers | **DM Mono** | The cheque number and the MICR line on the cheque. |

- All numbers use tabular figures.
- Headline scale: hero `clamp(44px, 11.5vw, 150px)`, section `clamp(38px, 7vw, 84px)`, card `28 to 44px`.
- **The marker word:** wrap one word of a headline in `<Marker>`. It renders a pink block with cream text, tilted -1.2°.
- Uppercase is for display headlines and eyebrows only. UI text is sentence case.

## 4. Layout and shape

- 1200px container, 20px side gutter on phones.
- Radius: 10px small, 16px fields and notes (`rounded-md`), 24px cards (`rounded-lg`), 32px hero cards (`rounded-xl`), full pill for buttons, chips and badges.
- Elevation is flat. Shadows are only used for the cheque itself, toasts and floating menus.
- Sections alternate dark, cream and lime, joined with `<Divider>` waves from `public/brand/web`.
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
A dark hero with the headline and its pink "money" marker, then the cheque with a chat bubble showing the link being shared. Then, in order:
1. The chat apps it works with.
2. How it works: four cards, each with a small product mock.
3. Anywhere: a ticker of countries ("and everywhere else"), a lime card for USDC wallet payouts that work in every country, and a card for local cash-out marked "Coming soon".
4. Why cheques: mixed-size tiles.
5. Safe by design: a cheque lifecycle card.
6. Your cheque, your rules: an interactive expiry picker.
7. FAQ.
8. The lime call to action.
9. The footer: slogan ticker, links, a cheque tear-off line and the giant wordmark.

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

- 150 to 250ms, `cubic-bezier(.2,.8,.2,1)` (`ease-brand`).
- Content rises in on scroll (`<Reveal>`), and success screens reveal in stages (`.rise-1` to `.rise-4`).
- Numbers count up once when they scroll into view.
- Everything respects `prefers-reduced-motion`: loops stop, the cash rain is hidden, and content shows immediately.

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

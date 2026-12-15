---
trigger: model_decision
description: JamClan UI guidelines covering the neumorphic depth system, zero-overflow mobile/desktop containment rules, and frontend verification steps. Apply whenever adding, editing, or reviewing frontend UI, CSS, or React components in web/src/.
---

# JamClan Agent Guidelines — UI Depth, Buttons & Containment

Every frontend change in `web/src/` MUST follow these UI rules. Design tokens live in `web/src/styles/tokens.css` and component styles live in `web/src/styles/components.css`.

## 1. Neumorphic Depth System ("Sculpted Surfaces vs. Carved Wells")

Use this decision tree whenever adding or editing any UI element:

### RAISED (Sticking Out — `--neu-shadow` / `--neu-shadow-sm`)
- **Top-level cards on the page canvas (`.neu-card`)**: primary content panels, header cards, feature cards, award/dynamics stat cards, standings tables, voting/results track cards, forms, and empty/loading cards. Static at rest (no hover lift).
- **Clickable navigation cards (`.neu-card.neu-card-interactive`)**: `<Link>` cards that navigate on click. Must show `cursor: pointer`, lift on hover (`--neu-shadow-hover`), and include a visible CTA/arrow affordance.
- **Every clickable control**: buttons (`.btn-*`), icon buttons (`.icon-btn`), stepper buttons (`.stepper-btn`), tabs (`.neu-tab`), option cards (`.mode-option`), nav links (`.nav-link-pill`), clickable toggle rows (`.toggle-row`), and clickable track search rows (`.track-row`).
- **Selected / `.active` buttons MUST stay raised**: highlight active selection with `--neu-selected-bg`, `--neu-selected-border`, and `--neu-selected-ring` over an outward shadow — **never** flip persistent `.active` buttons to `--neu-inset`. (Momentary `:active` pointer press may briefly depress with `--neu-inset-sm`.)

### INSET (Carved / Recessed — `--neu-inset` / `--neu-inset-sm`)
- **Embedded / nested info inside a card**: `.neu-inset` callouts (round preview boxes, liner notes, progress summaries, queued rounds, selected track previews) and nested cards inside another card (`.neu-card .neu-card`). **Never stack a raised card inside a raised card.**
- **Compact status chips, badges, readouts & tracks**: `.phase-pill`, `.tie-pill`, `.rank-badge` (including `.rank-1`/`.rank-2`/`.rank-3` medals), `.progress-well`, `.stepper-value`, decorative non-clickable icons (`.step-icon-badge`), `.info-banner`, and `.error-banner`.
- **Form entry wells**: `.neu-input`, `.neu-textarea`, `.neu-select`.

### FRAMELESS (No Background, No Border, No Shadow)
- **Never group clickable buttons inside a neumorphic raised or inset container bubble.**
- Put buttons directly on their own inside transparent flex/grid wrappers (`.neu-tabs`, `.stepper-shell`, `.google-signin-slot`, `.nav-links`, `.mode-selector-grid`, `.row-gap`, `.row-between`).
- For steppers (`-` / value / `+`), keep `-` and `+` as standalone raised buttons flanking an inset `.stepper-value` readout.

### LIQUID GLASS (Translucent Floating Chrome)
- Reserved for sticky/floating overlays layered above the canvas: `.glass-nav`, `.hero-stage`, `.glass-panel` (sticky voting bar, host controls toolbar, floating search list), and `.glass-panel-strong` (modals, toasts).

### Button Semantic Consistency (Same Function = Same Style)
Buttons performing the same user action MUST share the same `.btn-*` variant and icon conventions across every page and modal:
- **`.btn.btn-primary` (solid black button)**:
  - All League/Clan creation triggers (`New League`, `Create a League`, `New Clan`, `Create Clan`, `Start New League with Clan`, `Start First Clan League`, `Save as Clan`), paired with `<Plus />` (`size={15}` for `btn-sm`, `size={16}` for empty-state `btn`, `size={17}` for hero `btn`).
  - All Sign In / Auth triggers (`Sign In`, `Sign In or Create Account`).
  - All primary round workflow CTAs (`Open Round N`, `Open for Submissions`, `Open Submissions`, `Close Submissions & Start Voting`, `Reveal Results`, `Cast Ballot` / `Update Ballot`).
  - All primary form submit buttons inside modals and forms.
- **`.btn.btn-purple` / `.btn.btn-inactive`**:
  - `Submit Pick` / `Update Pick` in `TrackPicker`: uses `.btn.btn-purple` (`--accent-purple`, `#7c58e6`) once a song is selected, and `.btn.btn-inactive` (gray, inactive) before a song is selected.
- **`.btn.btn-neu` (raised porcelain button)**:
  - All Join / Invite Code triggers (`Join with Invite Code`, `Join Code`, `Join with Code`, `Join Clan`, `Join Invite Code`), paired with `<Ticket />`.
  - All secondary navigation & back links (`All Leagues`, `All Clans`, `Back to JamClan`, `Back to League`, `View All Clans`, `Clan: ...`, `Stats`, `Full Standings`, `View`).
  - All Copy Invite/Clan Code utility buttons, paired with `<Copy size={14} />`.
  - All inline media/utility/form-row helpers (`Listen Inline`, `Preview`, `Play`, `Load Link`, `Edit Deadlines`, `Add Round`).
- **`.btn.btn-spotify` (Spotify green button)**: Spotify-branded actions (`Connect Spotify`, `Publish/Regenerate Spotify Playlist`, `Open in Spotify` / `Open Playlist`).
- **`.btn.btn-danger-ghost` (crimson button)**: destructive or session-ending actions (`Log out`, `Withdraw Pick`).
- **`.icon-btn`**: circular icon-only controls (modal close, toast dismiss, header profile trigger, track open-in-Spotify, track preview toggle in results panels; toggle `.active` + `aria-pressed` when active).

## 2. Zero Overflow / Containment Rules (Mobile 320px–390px & Desktop)

- **All cards, panels, modals, and inset boxes** must keep `min-width: 0; max-width: 100%;` (and `overflow-wrap: break-word;` on text containers; `overflow-x: hidden;` on `.modal-card`).
- **Never put unguarded `white-space: nowrap`** on `.btn`, `.neu-tab`, `.phase-pill`, or `.tie-pill`. Allow safe wrapping (`max-width: 100%; white-space: normal;`) and set `flex-shrink: 0;` on inner icons (`svg`) and dots.
- **Flex header/footer/nav rows** (`.glass-nav`, `.league-card-top`, `.league-card-footer`) must use `flex-wrap: wrap;`.
- **Avoid fixed pixel `min-width` values** that can exceed narrow screens — use `min(Npx, 100%)` (e.g., `min(220px, 100%)`, `minmax(min(320px, 100%), 1fr)`).
- **Third-party widgets & iframes** (Google Sign-In, Spotify embeds):
  - Never wrap third-party buttons in a decorative bubble container, and never apply `filter: drop-shadow(...)` to an `<iframe>` wrapper (breaks pill corners on iOS Safari).
  - Always give the mount node `width: 100%; max-width: 100%`, measure actual rendered width via `getBoundingClientRect().width`, clamp strictly to available width, and re-measure on `ResizeObserver` (with cleanup on unmount).

## 3. Verification Before Finishing Any UI Change

1. Run `npm --prefix web run build` (must exit `0`).
2. Verify in a browser at `360x800`, `390x844`, and `1280x800` that `document.documentElement.scrollWidth <= window.innerWidth` and no button, pill, or iframe extends past its parent card/modal bounds.

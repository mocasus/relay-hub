# DESIGN.md — RelayHub True-Black Minimal

## 1. Aesthetic Point of View
- **Reference World**: Vercel / Linear dark developer console — pure neutral obsidian, razor-thin hairlines, zero nested card clutter
- **Surface Polarity**: True-Black Minimal Dark
- **Density**: Sleek Operational (open-canvas metrics & flat hairline rows, slide-over drawers for creation & inspection)

## 2. Color Tokens (95% Monochrome Zinc / <= 5% Emerald Signal — WCAG 2.2 AAA Verified)
- `--bg-canvas`: `#09090B` — True obsidian canvas (seamless rail + main workspace)
- `--bg-surface`: `#0F0F12` — Subtle single-layer containers, drawers, modals
- `--bg-elevated`: `#18181B` — Active navigation states, segmented thumbs, inputs
- `--fg-primary`: `#FAFAFA` — Primary ink (19.06:1 on canvas)
- `--fg-secondary`: `#A1A1AA` — Supporting copy & metadata (7.47:1 on surface)
- `--border-hairline`: `rgba(255, 255, 255, 0.08)` — 1px structural boundaries
- `--border-strong`: `rgba(255, 255, 255, 0.16)` — Interactive control borders
- `--accent`: `#FAFAFA` — High-contrast monochrome white primary CTA
- `--accent-fg`: `#09090B` — Ink on primary CTA (19.06:1)
- `--signal-live`: `#34D399` — Strictly for live connected / delivered status (10.35:1)
- `--signal-err`: `#F87171` — Strictly for error / failed states (7.19:1)

## 3. Typography & Optical Rules
- **Sans / Headings**: `"Geist", system-ui, -apple-system, sans-serif` (weights 400–600, tight `-0.025em` heading tracking, sentence case)
- **Monospace**: `"Geist Mono", ui-monospace, SFMono-Regular, monospace` (`tabular-nums lining-nums` for metrics, JIDs, timestamps, cookies)

## 4. Spatial Grid & Geometry
- **Shell**: Featherweight `224px` left rail seamless with `#09090B` canvas (`1px` right divider), paired with a `56px` sticky workspace header hosting live connection pills (zero duplicated connection cards)
- **Primary Focal Motif**: Open-canvas 4-metric strip + unified single-layer 3-column Pipeline Bar (`Sources -> Routes -> Destinations`) + borderless live activity feed
- **Corner Radius Scale**: `6px` controls & badges, `8px` panels & segmented tracks

## 5. Motion & Affordances
- **Curve & Timing**: `cubic-bezier(0.22, 1, 0.36, 1)` — `130ms` opacity/color/border, `100ms` active compression
- **Interactive States**: Crisp white CTA hover/press (`translateY(1px)`), subtle translucent zinc hover on rows, `2px solid #FAFAFA` `:focus-visible` ring, `prefers-reduced-motion` guarded

## 6. Anti-Patterns Specific to This Brand
- Zero nested boxes inside boxes inside boxes
- Zero duplicated WhatsApp or X status cards across sidebar and main workspace
- Zero amber/yellow buttons, navy-blue backgrounds, or decorative gradients

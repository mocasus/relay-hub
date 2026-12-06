# DESIGN.md — RelayHub Broadcast Switchboard

## 1. Aesthetic Point of View
- **Reference World**: Studio broadcast signal router & matte carbon hardware deck
- **Surface Polarity**: Architectural Dark
- **Density**: Balanced Operational (data-first patchbay, slide-over drawers for creation & inspection)

## 2. Color Tokens (90% Neutral / 10% Accent — WCAG 2.2 AAA Verified)
- `--bg-canvas`: `#0E1116` — Deep obsidian canvas
- `--bg-rail`: `#12161D` — Anchored left navigation rail
- `--bg-surface`: `#161B23` — Primary operational panels & rows
- `--bg-elevated`: `#1D232E` — Active tabs, inputs, elevated controls
- `--fg-primary`: `#F1F3F5` — Primary ink (17.0:1 on canvas)
- `--fg-secondary`: `#9EA6B5` — Supporting copy & metadata (7.06:1 on surface)
- `--border-hairline`: `rgba(241, 243, 245, 0.09)` — 1px structural boundaries
- `--border-strong`: `rgba(241, 243, 245, 0.18)` — Interactive hover boundaries
- `--accent`: `#E5A93C` — Machined brass primary action accent
- `--accent-fg`: `#0E1116` — Ink on brass primary controls (9.07:1)
- `--signal-live`: `#34D399` — Connected / delivered telemetry only (8.99:1 on surface)
- `--signal-err`: `#F98383` — Failed / error alerts only (7.08:1 on surface)

## 3. Typography & Optical Rules
- **Display / Headings**: `"Space Grotesk", system-ui, sans-serif` (weights 600–700, tracking `-0.025em`, `text-wrap: balance`, sentence case)
- **Body / UI Controls**: `"Plus Jakarta Sans", system-ui, sans-serif` (weights 400–600, max-width `64ch`, line-height `1.6`)
- **Monospace**: `"JetBrains Mono", ui-monospace, monospace` (`tabular-nums lining-nums` for JIDs, timestamps, metrics, cookie tokens)

## 4. Spatial Grid & Geometry
- **Shell**: `248px` fixed left console rail on desktop + sticky compact mobile bar (`< 1024px`)
- **Primary Focal Motif**: Asymmetric `7fr / 5fr` Live Signal Patchbay (`Sources -> Routes -> Destinations` flow paired with dual WhatsApp + X transport controls) over a 1px shared-hairline telemetry bar
- **Corner Radius Scale**: `8px` buttons & inputs, `10px` panels, `6px` inner chips & segmented thumbs

## 5. Motion & Affordances
- **Curve & Timing**: `cubic-bezier(0.22, 1, 0.36, 1)` — `140ms` surface/border transitions, `110ms` press
- **Interactive States**: Machined brass specular highlight on primary CTA, tactile `translateY(1px)` active compression, `2px solid #E5A93C` `:focus-visible` ring, `prefers-reduced-motion` guarded

## 6. Anti-Patterns Specific to This Brand
- No ALL-CAPS eyebrow labels stacked above every heading
- No neon purple/indigo gradients, blur orbs, or decorative icon squares
- No card-prison padding around sparse 2-word labels; group related metrics into hairline-divided strips

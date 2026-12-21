# TravelPal · Grand Tour

Travel photography and the numbered route tell the story. Keep controls quiet,
predictable and usable while editing a long trip. The reference implementation
is `src/index.css`: Tailwind v4 `@theme` primitives → semantic `--c-*` roles →
utility classes. Change the role, not every consumer.

## Color

| Role | Day | Night |
| --- | --- | --- |
| Canvas / surface / raised | `#F7F5EF` / `#FFFEFA` / `#EFEEE7` | `#101B1A` / `#182725` / `#223532` |
| Ink / muted / subtle | `#172D2A` / `#485D59` / `#536461` | `#F4F1E9` / `#BDCCC6` / `#A9BFB7` |
| Line / strong line | `#DFE4DC` / `#BCCBC4` | `#304541` / `#4B645E` |
| Accent / on accent | `#164945` / `#FFFFFF` | `#AEE2D1` / `#102B25` |
| Accent soft / ink | `#DEEEE6` / `#123C38` | `#24453C` / `#DEEEE6` |
| Brass (decoration only) | `#AE8953` | `#D8B780` |

The budget chart uses blue for lodging, teal for transport, ochre for attractions,
plum for reservations and muted ink for general expenses. Pair color with icons,
labels and amounts. Never encode a category or selected state by hue alone.
Use `photo-panel` and `photo-caption` together: keep the dark scrim behind
light captions even in light mode. Cards prefer a user cover, then Pexels,
then route art. The bundled Venice image is [Pexels 208701](https://www.pexels.com/photo/208701/).
The planner panorama is [Pexels 2662116](https://www.pexels.com/photo/2662116/).
Keep its prompt inline above the gallery and mirror only the contrast overlay
in Hebrew. Pip, the aviator bird, identifies both AI entry points. Keep the
in-trip assistant non-modal: a draggable panel over the desktop editor, with
space reserved above the phone dock so the itinerary remains interactive.

## Type and rhythm

Self-hosted fonts via Fontsource. `font-display` = Fraunces / IBM Plex Sans Hebrew
for journey names, cities and major headings. `font-sans` = DM Sans / Heebo
for controls and paragraphs. Normal 400, medium 500, emphasis 600. Use tabular
numbers for prices, dates and steppers. `text-display` scales 37.6–64px;
city 21.6–26px; section 20–24px; body 14–16px; metadata 12–14px.
Keep the 11px exception for tightly bounded counters. Avoid tracking Hebrew.

- 4px unit. Use 8–12px inside rows, 16–24px inside cards, 32–64px between
  sections. `px-gutter` scales 16–48px. Leave 44×44px for phone actions.
- Corners: 8–12px controls, 18px cards, 24px images/sheets, 32px large panels.
  Reserve pills for key actions, filters, stepper groups and the active tab.
- `shadow-xs` contact, `sm` resting cards, `md` floating controls, `lg` dialogs.
  Night mode separates surfaces with tonal steps and hairlines.

## Patterns

Use `.field`, `.btn-primary`, `.btn-soft`, `.btn-ghost`, `.icon-btn` and `.card`.
`Sheet` uses the native modal stack, focus restoration and Escape; render its
close callback on a labeled button. `Reveal` handles inline expansion, `Skeleton`
indicates loading. Keep native drag handlers on the plain outer row, with Motion
on its child. Animate transforms and opacity; use the shared ease-out and
150/220/280/320ms feedback/view/expansion/image timing roles. Respect reduced
motion in both `MotionConfig` and imperative animations.

Use `useI18n()` and `src/lib/i18n.js` for both languages. Use logical edges,
isolate mixed-direction names and mirror navigation, never geography. Keep the
mobile dock in flow and allow the desktop split to shrink independently of the
viewport. Test English and Hebrew, day and night, 375/768/1440px and a narrow
resized plan pane. Check keyboard reachability, visible focus and contrast on
the actual backgrounds. Avoid raw color values and parallel `dark:` styling.

## Trip PDF

Use the light print roles in `src/lib/pdfTheme.js` for both app themes. The A4
export uses 36pt gutters, a cropped cover, the Minimal map, budget categories
and numbered rows. Keep text selectable, repeat table headers after page breaks
and mirror column order, never map geography. The cover falls back to contours.
jsPDF needs static TrueType: `src/assets/fonts` includes FontTools conversions
of the Fontsource Fraunces Latin (500) and IBM Plex Sans Hebrew (500) subsets,
plus the bundled Noto Sans Hebrew instantiated at weight 450 for bilingual body
text. Keep their OFL licenses with the files.

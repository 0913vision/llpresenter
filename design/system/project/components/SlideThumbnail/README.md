# SlideThumbnail

A thumbnail that shows one 슬라이드 (slide) as a 16:9 output canvas with a 24px 이름표 (label) band. Use it in the 슬라이드 grid of the 진행 (Show) workspace and in the 슬라이드 list of the 준비 (Prep) workspace.

## Where to use

- The large slide editor for a service item or library song uses the grid's
  picture and band in a single column. Frame the current slide and scroll it
  into view. A click opens the slide and returns focus to the editor.

- The 슬라이드 panel in the 진행 workspace (ShowH, Compact, Problems). A click outputs that 슬라이드.
- A 예배 순서 (service order) item in the 준비 workspace (PrepService). Lay out the 슬라이드 in 구성 (arrangement) order.
- The 슬라이드 panel of a library song in the 준비 workspace (Reflow), imported song editing (ImportEdit), and Bible verses (Bible).

## Where not to use

- Media tiles: use MediaTile (the name sits separately under the image, and a duration chip is attached).
- Screens in the preview panel: use PreviewFrame (it shows a scaled-down copy of the real output that the 테마 draws).
- Notice and prop tiles in the 진행 도구 (show tools): use the component of that tab.

## Anatomy

### Selection plate

Song and slides item editors and the 진행 slide grid use `selectionStyle="plate"` in the shared grid.
Editor list rows use `EditorSlidePlate` and `EditorSlideNumber`. Other callers
retain the default ring style.

- The plate wraps the picture and number band with 6px (`space-6`) on every side.
  The picture radius is 3px (`radius-sm`); the plate radius is their sum, 9px.
- Selected: `selection` plate. Hover: `bg-raised`
  plate. Selection wins over hover and does not dim when focus leaves the list.
  The attached caption strip keeps `label-fill` and `label-ink`. Preparation grid plates have a `ring-selected` outline.
- Live in Show: `ring-thumb-live` around the picture and its attached number and label band. Preparation does not display a live slide ring. Keyboard focus draws a 2px `accent`
  outline 2px outside the plate, so neither the plate nor the live ring covers it.
- Grid: number and label in a 24px color-filled strip attached to the picture;
  24px grid gaps leave room for the plates. No checkbox, including hover/focus.
- List: the unchanged app Checkbox precedes the number on the plate. It appears
  on selected rows, hover, and keyboard focus, without shifting the number.
  Clicking it or pressing Space on a focused slide toggles that slide. Plain
  slide click selects only it; Shift and Ctrl retain range and toggle behavior.

### Default thumbnail

- A slide with its own transition other than `none` shows a filled five-point star at the right end of the band in Show and Prep. In list rows it sits beside the number. Its tooltip and accessible name are `?? ?? ??`. The star and hot key share a 22px badge with a `radius-sm` corner and `scrim-strong` fill. The hot key stays at the top right of the picture.
- The band keeps the label beside the number and the star at the right end. The label truncates before the star. Live uses a 4px outer shadow and a solid red band with white text for both the number and label. The live state takes effect in one frame without changing the tile size or caption positions.
- Outer element: `button`. Its corner radius `radius-md` (4px) clips the canvas and the band together (`overflow: hidden`). Rings are outer shadows, so they aren't clipped.
- Canvas: 16:9, background `output-black`. Don't draw the song's default background (background media such as 따뜻한 빛). Fill only an image or video placed in the 슬라이드 itself, with `object-fit: cover` (a Sunday announcement 슬라이드).
- Lyrics: text `text-on-fill`, weight 700, line height 1.45, centered, horizontal padding 10%. Keep the line breaks as written in the 슬라이드 (`white-space: pre-line`, `word-break: keep-all`).
- Lyric font size = canvas width × 0.044. In CSS, set `container-type: inline-size` on the canvas and `font-size: 4.4cqw` on the text. Don't set a minimum, because the thumbnail must break lines in the same places as the output.
  - The draft ShowH formula `thumbFont = 48 / column count` (px) fits only a center column of 1144 (1116 inside the body). As width ratios, 2 columns 552px→24px (0.0435), 4 columns 270px→12px (0.0444), and 6 columns 176px→8px (0.0455), so a single 0.044 is used.
- Measured Bible parts use their output lines and resolved theme text box instead of the generic lyric font and inset. Scale the theme's reference-pixel frame and font to the canvas; keep each measured line on one row with no wrapping or refitting. Keep the smaller continuation marker. The same lines, box and size apply in 진행, 준비 and verse editor thumbnails at every thumbnail percentage; song tiles retain the lyric style above.
- 이름표 band: height `size-thumb-band` (24px), text `band` (16/22/600), left padding `space-8`, gap between number and name `space-8`, number in `tabular-nums`. For a labeled slide, fill the band with its color and choose dark or white text by contrast. An unlabeled slide uses `label-none` and `label-gray`, with only its number. Truncate a long name with an ellipsis.
- Grid (`ll-thumb-grid`): `ThumbnailSizeControl` in the panel's bottom row sets a continuous percentage from 50% to 200%, default 100%, with a synchronized % field. Gap `space-16` vertical, `space-12` horizontal. The outer margin is the panel body's `panel-inset`.
  - `thumbnailWidth` scales the 240 CSS px baseline tile width by the percentage. Moving the control right makes thumbnails larger. The number of columns follows the available width.
  - Compatibility behavior: callers without a valid positive `tileWidth` can still set integer `columns`. This layout fills equal column tracks; it is not the percentage control.

## Sizes and variants

| Name | Height | Text | Where to use |
|---|---|---|---|
| Lyrics 슬라이드 | width × 9/16 + 24 | lyrics width × 0.044 / band `band` | 슬라이드 panel in 진행, 예배 순서 items, library song 슬라이드 panel |
| Measured Bible part | width × 9/16 + 24 | theme size and text box scaled from 1920 × 1080, fixed measured rows | 진행 Bible tiles, 준비 Bible items, verse thumbnails |
| Media 슬라이드 | width × 9/16 + 24 | band `band` | A 슬라이드 with an image or video (Sunday announcement) |

These heights describe the default ring style. Plate grids, including 진행,
use width × 9/16 + 24px.
The thumbnail itself has no size variants. Its fixed tile width sets its size; integer column tracks remain available for compatibility callers.

## States

| State | Background | Text and icon | Other |
|---|---|---|---|
| Default | `output-black`, band `label-*` or `label-none` | `text-on-fill`, band `text-on-label` or `label-gray` | |
| Hover | Same | Same | Outer 1px `line-control` |
| Selected in 준비 | Same | Same | `ring-selected` (2px `accent`) |
| Live | Band `live` | `text-on-fill` for the number and label | `ring-thumb-live` (4px `live`). Takes priority over selected |
| Focus in 준비 | Same | Same | `outline: 2px solid accent`, `outline-offset: 5px` (outside the live ring) |
| Focus in 진행 | Same | Same | Plate style: 2px `accent` outline, 2px outside the plate; live picture ring remains |
| 슬라이드 media file missing, drawn | The 슬라이드 as it goes out: its theme's background               | Its texts; `filex` 16px `warning` on `scrim-strong` at the top left | `ring-warning` (2px `warning`); if live, `ring-thumb-live` instead. The path is in the title tooltip |
| Media file missing, no picture | Hatching (`bg-inset`/`bg-well`, 135°, 6px) | `filex` 24px `warning` in the center | If live, also `ring-thumb-live`. The path is in the title tooltip |

Hover uses the same 1px `line-control` as the hover of the small previews (ShowH `.pv:hover`, 1px #6e6e6e). Because it is a gray 1px line, it doesn't get confused with the blue 2px (selected) or the red 4px (live), and it only shows where you can click. On a selected or live thumbnail, hover keeps that ring as it is.

## Behavior

- `ThumbnailGrid.tileWidth` optionally sets a fixed tile width in CSS pixels, normally computed by `thumbnailWidth` from spec-13's percentage. Tiles keep that width across wrapping rather than filling integer column tracks. Row navigation reads the actual layout. Without a valid positive width, the existing `columns` layout remains available for callers that have not adopted the percentage control.
- Both workspaces draw `:focus-visible` on keyboard entry and navigation. Only 준비 grids draw a selection ring; 진행 shows the live picture ring without a selection plate. Pointer focus alone has no keyboard outline. `ThumbnailGrid` passes its `workspace` through to the grid; other tile lists default to 준비.
- In the 진행 workspace, a click outputs that 슬라이드. In the 준비 workspace, a click only selects it.
- The grid is `role="listbox"`, and each thumbnail is `role="option"` + `aria-selected`. Tab enters the grid only once (roving tabindex), on the selected thumbnail.
- A windowed host can pass `positionOffset` (zero-based), `setSize`, and `orientation` through `ThumbnailGrid` to `TileList`. The list owns the mounted options' full-list ARIA positions. Omitted position props leave ordinary grids unchanged; the host keeps logical navigation and windowing.
- In the 준비 workspace, the arrow keys move between thumbnails, and Enter and Space act as a click.
- In the 진행 workspace, the grid keeps only ↑ and ↓ (one row) and Enter (a click). ←, →, Space, Page Up, and Page Down go to 다음 슬라이드 and 이전 슬라이드 even while the grid has focus, as in ProPresenter (focus precedence, rule 5, in `docs/spec/10-shortcuts-and-settings.md`). Space never presses the focused thumbnail there.
- The grid takes keyboard focus on a mouse click, also in 진행, where a click on other buttons and tiles leaves focus where it was. While focus is in the grid, it follows the selection, also when 다음 슬라이드 moves it.
- A live Show 슬라이드 has `data-state="live"`, a 슬라이드 whose media file is missing has `data-state="warning"`, and one with both has `data-state="live warning"`.
- Write the `aria-label` in this order: number, 이름표, first line. "2 프리코러스, 저 천사여 찬송하세".
- Moving the size slider continuously changes the tile width, and the lyric text follows that width. The row wraps when fewer tiles fit.

## Writing

- Write the number and the 이름표 name in the band. Don't add text such as "출력 중" (live) or "선택됨" (selected). The rings show state.
- 이름표 names are short nouns: "1절", "프리코러스", "후렴", "브리지".
- Missing file tooltip: "파일을 찾을 수 없습니다: D:\예배 미디어\광고\11월 1일 광고.png"

## Implementation notes

- `<SlideThumbnail number={2} label="프리코러스" labelColor="green" text={'저 천사여 찬송하세\n찬송 성부 성자 성령'} media={src} missingFile={path} live selected />`
- `<ThumbnailGrid label="슬라이드" columns={4} tileWidth={thumbnailWidth(scalePercent)} workspace="show" selected={index} onSelect={…} onOutput={…}>…</ThumbnailGrid>`. With `workspace="prep"`, a click selects, and there is no `onOutput`.
- Compatibility callers can omit `tileWidth` and keep `<ThumbnailGrid columns={4}>`, which fills four equal tracks. Do not map percentage values to an integer column setting.
- Classes: `ll-thumb`, `ll-thumb__canvas`, `ll-thumb__text`, `ll-thumb__media`, `ll-thumb__missing`, `ll-thumb__band`, `ll-thumb__num`, `ll-thumb__label`, `ll-thumb-grid`.
- Attributes: `data-color="teal|green|yellow|orange|rose|violet|slate|gray"` (none means no 이름표. `42-labelchip.css` maps the colors), `aria-selected`, `data-state`.
- `.is-hover` and `.is-focus` fix a state in the preview.

## Changes from the drafts

- ShowH, PrepService, Problems: discrete size slider → continuous 50%–200% sizing and % field, default 100%. Integer column layout remains for compatibility. Lyrics `48 / column count`px → canvas width × 0.044. No thumbnail hover → 1px `line-control`.
- Compact: band 22px, 11px → 24px, 12px (`band`), grid gap 12/10 → 16/12, panel padding 12 → 14, lyrics fixed 11px → width × 0.044.
- Reflow 슬라이드 panel: grid gap 14/12 → 16/12, lyrics fixed 11px → width × 0.044.

# Select

A dropdown button that shows the current value and, when clicked, opens a menu of choices. Use it to pick one of a fixed set, such as the default background, 구성 (arrangement), language, device, or date and time.

## Where to use

- The default background (따뜻한 빛) in the header of the 진행 (Show) workspace and of imported song editing, the 구성 (주일용) in the 준비 (Prep) workspace
- Background in item settings
- Device, resolution, and 연결이 끊기면 (when disconnected) in 화면 설정 (Screen settings) / font in the 테마 editor
- Every choice row in Preferences (language, 시작할 때, autosave, 슬라이드 (slide) splitting, source position)
- The date (11월 1일 일요일) and time (오전 11:00) of a new service
- The Bible version (개역한글) and reference (슬라이드마다) for Bible verses

## Where not to use

- When there are 2 to 4 choices and all have short names: use `SegmentedControl` (회중/무대, 반복/정지).
- A menu button that runs commands (더 보기, 매크로 추가): give `IconButton` or `Button` `aria-haspopup="menu"`.
- A switch button with a transparent background and only an arrow, like the service name in a panel header: that is `ll-panel__switch` of `Panel`.
- The 테마 picker on the toolbar (찬양): that is `ToolbarButton`.
- The list uses the shared menu navigation and the joined Select surface.

## Anatomy

- Background `bg-control`, radius `radius-md`, text `text`. Don't use #262626 (`bg-raised`) dropdowns.
- md: height `size-control-md` (30), text `body` (16/22), left padding `space-10`, right padding `space-8`. The left padding is narrower than on a button so that the text starts where it does in a text field (TextField).
- sm: height `size-control-sm` (26), text `label` (14/20), left padding `space-8`, right padding `space-6`.
- Value `ll-select__value`: takes the remaining width and truncates with an ellipsis when it overflows.
- Extra info `ll-select__meta`: 8px after the value, md `label` (14/20) / sm `caption` (14/20), color `text-2`. It sits on `bg-control`, so don't use `text-3`. Examples: 곡 기본값, 매크로, EPSON 프로젝터.
- Arrow `ll-select__chevron`: `down` 12px (`size-icon-12`), `text-3`, 8px from the element before it. It is a mark, not text, so it passes 3:1 even on `bg-control` (4.3:1, and 3.8:1 on the hover background).
- Leading icon `ll-select__icon`: md 16px, 8px from the text, left padding `space-10` / sm 14px, 6px from the text, left padding `space-8`. Color `text-2`. Date `cal`, time `clock`, Bible version `translate`.
- Leading media `ll-select__media`: 36×20, `radius-xs`, `object-fit: cover`, 8px from the text. Left padding equals the top and bottom padding: md 5px / sm 3px.
- Leading macro color tile `ll-select__tile`: 20×20, `radius-md`, background in the 이름표 (label) color of that macro, inner icon 14px `text-on-label`. Padding is the same as for media.
- Width: fits the content inside headers, and fills the control cell in property fields and Preferences (`ll-select--block`).

## Sizes and variants

| Name | Height | Text | Where to use |
| --- | --- | --- | --- |
| sm | 26 | `label` 14/20 | Panel headers (default background, 구성), Bible verse settings row (Bible version, reference) |
| md | 30 | `body` 16/22 | Property fields, Preferences, dialogs (new service date and time) |
| Leading media | sm, md | Same | Where you pick a background |
| Leading color tile | md | Same | Where you pick a macro |
| Leading icon | sm, md | Same | Date, time, Bible version |
| Extra info | sm, md | One step smaller than the value | Source of the value or device name |

## States

| State | Background | Text and icon | Other |
| --- | --- | --- | --- |
| Default | `bg-control` | Value `text`, extra info and leading icon `text-2`, arrow `text-3` | |
| Hover | `bg-control-hover` | Same | 100ms ease-out |
| Pressed | `bg-control-hover` | Same | |
| Open | `bg-control-hover` | Same | `aria-expanded="true"`. The chevron points up and the field focus ring stays visible |
| Focus | `bg-control` | Same | outline 2px `accent`, offset 1px (keyboard only) |
| Disabled | `bg-control` | All `text-off` | No hover, the media image stays as is. Reason in a tooltip |
| Missing saved reference with a usable fallback | Same as default | Show the effective fallback value; adjacent 14px `warning` icon in `warning` | Use `space-10` before the mark. Tooltip names the missing reference and fallback; the select's accessible description states the same reason |

## Behavior

- Modified Space and Enter pass to their owner without opening the dropdown; unmodified activation keeps its normal behavior.
- A media lead can show an image or a muted video's first frame. React callers use `lead: {kind: 'media', src, mediaType: 'video'}` for a video. It loads metadata without autoplay and releases the source on change or unmount; the 36x20 frame is unchanged.
- A missing named song arrangement displays `기본`, with the adjacent warning identifying the unavailable name and the basic arrangement fallback. Opening/cancelling the menu never repairs stored data. An explicit valid choice changes only the selected service item and clears the warning. A valid empty named arrangement is not a missing reference.
- Click, Enter, Space, Up or Down opens the list. The joined corners are square. Use a 1px `line-control` edge, `bg-raised` and `shadow-menu`. Align the left edges. A SelectMenu can grow to the right for long labels. Font, media and macro collection lists match the field width.
- Keyboard opening points to the current choice. With no choice, start at the first row or the last for Up. A click leaves every row unpointed until the pointer moves or a navigation key is pressed. The first arrow moves from the current choice, or to the first or last row when there is none.
- The font search stays focused in the first row. It takes one of the ten rows and has no separate frame. Typing points to the first match. Use the current row fill without a check column.
- Open below when five rows fit with 8px to spare. Otherwise open above, using the roomier side if neither fits five. Rows match the button height and text inset. Show up to ten rows, scroll inside the list and bring the current choice into view on opening.
- Use `selection` for the current row and `bg-control-hover` for the pointed row. When both apply, keep the selection fill and add a `line-control` inset edge. Keep metadata muted and right-aligned. Choosing a value closes the menu and returns focus to the button. Esc closes it without choosing.
- A command that makes a new value, such as 새 구성 in a 예배 순서 item's 구성 select, goes below the values after a separator, with its icon and no check mark (`actions` in `SelectMenu`). Running it closes the menu without choosing a value.
- The date button opens a calendar popover (`aria-haspopup="dialog"`). All others use `aria-haspopup="listbox"`.
- aria: `aria-expanded`. If the only visible name is the value, also write what is being chosen in `aria-label` (for example, "기본 배경 따뜻한 빛").

## Writing

- Write only the current value on the button. Don't write words such as "선택하세요" (Please select) or "고르기" (Choose). With no value, write "없음" (None).
- Write extra info as a short noun that says where the value came from: "곡 기본값", "매크로". Don't write a sentence.
- Write dates like "11월 1일 일요일" and times like "오전 11:00", in the same format as the rest of the app.

## Implementation notes

- `<Select size="sm" value="따뜻한 빛" media={thumbUrl} options={backgrounds} />`
- `<Select size="md" block value="찬양" tile={{ color: 'teal', icon: 'song' }} meta="매크로" />`
- `<Select size="md" icon="cal" value="11월 1일 일요일" popup="dialog" />`
- Markup: `button.ll-select[.ll-select--sm][.ll-select--block] > [img.ll-select__media | span.ll-select__tile | span.ll-i.ll-select__icon] + span.ll-select__value + [span.ll-select__meta] + span.ll-i.ll-i-down.ll-select__chevron`. The CSS sets the left padding for each leading element with `:has()`.
- Classes: `ll-select`, `ll-select--sm`, `ll-select--block`, `ll-select__value`, `ll-select__meta`, `ll-select__chevron`, `ll-select__icon`, `ll-select__media`, `ll-select__tile`, `ll-select__tile--<color>`.
- Use the `Menu` component for the menu.

## Changes from the drafts

- Dropdowns in Prefs, Screens, ScreensNDI, StageEditor, PrepService: background #262626 → `bg-control`, height 28 → 30 (PrepService was already 30), left 10 unchanged, arrow 14 → 12.
- PrepService background: media 40×24 → 36×20, left 3 → 5. Extra info in both rows #8c8c8c → `text-2`.
- Extra info for the Screens device (EPSON 프로젝터) #8c8c8c → `text-2`.
- NewService date and time: background #262626 → `bg-control`, a 12px arrow added where there was none, icon 14 #8c8c8c → 16 `text-2`, left/right 8/10 → 12/8.
- ShowH, Reflow, ImportEdit default background (sm): arrow 14 → 12. Compact default background: height 24 → 26, media 32×18 → 36×20, gap 6 → 8.
- Bible version: icon #8c8c8c → `text-2`, arrow 14 → 12, right 8 → 6. Reference (슬라이드마다): height 24 → 26, background #262626 → `bg-control`, left/right 8/6 → 10/6.

## Service item background scope

The slide-header background choice edits the service item's override, while `곡 기본값` identifies inherited song data. Its enabled tooltip states the local scope and live impact: `이 항목에만 적용합니다. 출력 중인 항목이면 배경이 바로 바뀝니다`. Use the existing Tooltip typography and wrapping, without adding a badge or a visible instruction paragraph. Read-only and busy reasons take precedence over this normal hint. Opening, hovering and cancelling the picker do not change content or output.

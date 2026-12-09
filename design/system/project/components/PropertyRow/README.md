# PropertyRow

A property field or settings screen uses aligned name and control columns. An on/off property puts its checkbox and name together in the control column. Use it for item settings, 화면 설정 (Screen settings), the 테마 editor, media properties, and Preferences.

## Where to use

- Property panels in the right column (480, 360 in a narrow window, 320 in 준비): item settings (PrepService), properties in 화면 설정 (Screens, ScreensNDI), stage layout elements (StageEditor), media properties (Media)
- Property grids on the center editing surface: element properties in the 테마 editor (two columns)
- Every settings row in the Preferences window

## Where not to use

- Lists (예배 순서 (service order), library, shortcut table): use list rows.
- Horizontal input rows at the bottom of a dialog (name, date, and time in a new service, the settings row in text import): lay each value control beside its name with `space-10` between them. Show an on/off property as a checkbox followed by its name. These inline fields have no fixed name column.
- A list where each row is a checkbox choice (output state recovery): that is the row with a value in `Checkbox`.

## Anatomy

- Group `ll-prop-group`: `space-16` above and below (`space-12` in a window), a 1px `line` below. The last group has no line.
- Group name `ll-prop-group__title`: `caption-strong` (16/22/600), `text`, bottom `space-6`. Every group of a panel has a name, and its rows start at the same line. A group with one control that the name already says (테마, 배경) has no name cell: in code `PropertyControl`. Every group head and message head of a panel reads the same, so none looks dimmer than the next. If it needs a leading icon, use 12px, 6px from the name.
- Row `ll-prop`: name cell + control cell, vertically centered.
- Value control name `ll-prop__label`: `label` (14/20), `text-2`. Write it as `label for` so that it connects to the control.
- Control cell `ll-prop__control`: the remaining width. In a panel every control, a number field too, reaches the right edge of the cell, and every field has one fill, `bg-control`. Gap between the items inside it `space-8`. Place md controls (`size-control-md` 30) in it: `TextField`, `Select` (`--block`), `SegmentedControl` (`--fill`), `Slider` (`--block`), number field + unit.
- On/off row `PropertyCheckRow`: leave the name cell empty so the checkbox starts at the same x-position as the value controls. Its clickable name follows at `space-10` and wraps inside the control cell. The box aligns to the first line and a disabled name uses `text-off`.

- Value `ll-prop__value`: a read-only value. `body` (16/22), `text-2`, tabular numbers, truncated with an ellipsis when it overflows (주사율 60Hz, 현재 버전 1.0.0, 마지막 백업 오늘 07:58). For a value that reads like a name (the source song name), use `ll-prop__value--primary` for `text`. An icon in front of a value is 14px `text-3` (`link` for the source song).
- Extra information after the value `ll-prop__meta`: `label` (14/20) `text-3` (such as 60Hz after a resolution). Do not repeat the source location after a song name; the source group and link icon already identify it.
- An action after a value, such as 라이브러리 곡 열기 (`IconButton` sm, `open` icon), sits at the right end of the control cell (`margin-left: auto`). In code: `PropertyValue` `action`.
- A value plus a button in a 환경설정 row (마지막 백업 and 지금 백업, a folder path and 바꾸기…) keeps the value first and the md `Button` after it.
- An action-only row (기록 폴더, 진단 정보, 모니터) has no value: its md `Button` starts the control cell, like any other control, and a result such as 복사했습니다 follows it in `label` `text-2`. It is not pushed to the right end.
- A dependent value sits on its parent's row: the seconds field of a transition follows the segmented control on the same row, and only while the choice needs it.
- A group of lead rows that need no name (일반, 출력) uses `PropertyGroup` without a title, only in a window.
- Put a multi-line control under the group name at the full cell width, without a name cell. If a multi-line control really needs a name cell, use `ll-prop--top` to align the name with the first line.

### Name cell width rules

Placement sets the name width for value controls. An on/off row reserves the same width plus the gap before the checkbox.

| Placement | Name cell | Gap between name and control | Row height | Control cell |
| --- | --- | --- | --- | --- |
| Panel (right column 480, 360, 320 in 준비, 테마 editor grid) | 84px | `space-12` | 36px or more | Remaining width |
| Window (Preferences) | 168px | `space-16` | 38px or more | Up to 340px |

- A panel's 84px value name cell fits names up to "위치 미세 조정" and "연결이 끊기면" on one line in 14px text. Don't wrap a name that overflows onto two lines. Shorten the value control name. Keep the full wording of a checkbox name and let it wrap.
- When you place two columns on a wide surface, as in the 테마 editor, use `ll-prop-cols` with `space-24` between the columns. Rows inside a column follow the panel rule (84px).
- Geometry rows use `PropertyColumns responsive`: each column reserves the label, gap and a `size-field-number` (96px) control. If two columns cannot fit, stack them in X, Y, W, H order. Label widths and control sizes stay unchanged, so four-digit dimensions remain readable in a narrow sidebar.

## Sizes and variants

| Name | Height | Text | Where to use |
| --- | --- | --- | --- |
| Panel row | 36 | Name `label` 14/20 `text-2` | Property panels, 테마 grid |
| Window row `ll-props--window` | 38 | Same | Preferences |
| Group name | 26 | `caption-strong` 16/22/600 `text` | All groups |
| Value | 22 | `body` 16/22 `text-2` | Read-only values |

## States

| State | Background | Text and icon | Other |
| --- | --- | --- | --- |
| Default | Transparent (panel background) | Name `text-2`, value `text-2` | The row itself has no hover |
| Control disabled | Transparent | Name `text-off`, the control follows its own rules | If the control cell contains `disabled`, the CSS changes the name to match. Reason in the control's tooltip |

## Behavior

- A click on a value control name moves focus to its control. A click on the checkbox name or Space on the focused box toggles it.
- The tab order runs top to bottom, and left to right within a row. Tab doesn't stop on name or value text.
- Group names don't collapse or expand. When many groups make the content long, only the panel body scrolls.

## Writing

- Write names as short nouns: "배경", "예식문 버전", "연결이 끊기면", "가장자리 여백". Don't add a question mark or "설정".
- Write group names in one or two words: "원본", "이번 예배", "출력", "안정성", "보정", "백업".
- Don't add a description to value text. Add only the unit (60Hz, 4.3MB).

## Implementation notes

- `<PropertyGroup title="이번 예배"><PropertyRow label="배경"><Select block … /></PropertyRow></PropertyGroup>`
- `<PropertyCheckRow label="항상 위" checked={onTop} onChange={setOnTop} />` places a checkbox and its label in `ll-prop__control--check`.
- `<Properties placement="panel | window">` sets the name cell width and the row height. Don't pass a width from the screen side.
- A row with only a value, such as `<PropertyRow label="주사율" value="60Hz" />`, draws `ll-prop__value`.
- Markup: `div.ll-props[.ll-props--window] > div.ll-prop-group > p.ll-prop-group__title + div.ll-prop > label.ll-prop__label + span.ll-prop__control`
- Classes: `ll-props`, `ll-props--window`, `ll-prop-cols`, `ll-prop-group`, `ll-prop-group__title`, `ll-prop`, `ll-prop--top`, `ll-prop__label`, `ll-prop__control`, `ll-prop__value`, `ll-prop__value--primary`, `ll-prop__meta`.

## Changes from the drafts

- Screens, ScreensNDI properties: name cell 112 → 84.
- Media properties: name cell 96 → 84.
- PrepService 이번 예배 row height 40 → 36.
- Group dividers (PrepService, Screens, ScreensNDI, StageEditor, Media, Prefs): #262626 → `line`.
- Group padding: Screens, ScreensNDI, StageEditor, Media 12/6 → 12/8, Prefs 14/8 → 12/8.
- Control height in every property field 28 → 30 (the `TextField` and `Select` documents say the same).

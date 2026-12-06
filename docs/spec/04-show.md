# 04. The 진행 workspace

진행 (Show) is the workspace for the live service. The operator outputs by
clicking 슬라이드 (see 03). This document defines what each 진행 panel shows and
does. Layout and sizes follow the design system and the `ShowH` and `Compact`
boards.

Terms: 슬라이드 (slide), 예배 순서 (service order), 이름표 (label), 청중 화면
(main screen), 무대 화면 (stage screen), 방송 화면 (broadcast captions), 진행
도구 (show tools), 빠른 실행 (quick launch), 그래픽 (prop), 메시지 (message),
타이머 (timer), 매크로 (macro), 라이브러리 (library), 준비 (Prep workspace).
See 01.

## Layout

| Column | Panels, top to bottom                                              | Source                   |
| ------ | ------------------------------------------------------------------ | ------------------------ |
| Left   | 예배 순서 (takes the remaining height), 빠른 실행 (content height) | `ShowH`, `Layout` README |
| Center | 슬라이드 panel (remaining height)                                  | `ShowH`, `Layout` README |
| Right  | Preview, clear row, 진행 도구 (remaining height, at least 240)     | `ShowH`, `Layout` README |

- The shared bottom 미디어 bin sits below the workspace columns when open; its
  own playlists, content and properties are described below.
- 진행 has no 라이브러리. Its left column holds the 예배 순서 and 빠른 실행.
- Dragging column widths, remembering them per size class, and shrinking the
  preview when the window is too short follow the design system `Layout`
  document.
- Every movable panel border has the same 8px pointer target: `row-resize` for
  stacked panels and `col-resize` for side panels, including the media bin's
  columns. Save heights and widths per size class when dragging ends. Keep
  existing panel minimums and fixed clear-control heights. Borders with no
  available movement show the normal cursor; the collapsed bin does not expose a
  height handle. Window resizing fits saved heights without replacing the
  operator's preference.
- When the order viewport resizes while a row owns focus, scroll just enough to
  keep that row visible. Do not change focus, selection or output, or scroll the
  list when focus is elsewhere.

Source: `Main` decisions "진행 화면은 절충안" and "작업 공간 세 개", product log
(진행 screen direction).

## 예배 순서 panel

Each item row starts with its number in the order, as in 준비. 진행 and 준비
remember their selections separately; selecting or editing an item in either
workspace does not change the other's selection. On entering 진행, the order
list follows the live item, or 진행's last selected item when none is live. It
keeps an item already in the middle band in place; otherwise it sets the
position before the first paint at 40% of the viewport height, without visible
scrolling. While 진행 is open, only a change of live item can move the list; if
the new live row is outside the viewport, it is brought just into view
immediately. Manual scrolling, selection changes, and service refreshes do not
cause the list to return to the live row. Following never changes selection,
focus, or output.

### Header

- The open service's name replaces the generic visible label, followed by a down
  arrow (M2 check 1, chosen alternative A). Keep the 34px header and the
  component's 16/22 semibold name, even when the general heading style changes
  to 18/24. The menu bar keeps the service name too.
- The panel's accessible name stays "예배 순서". A long service name ends in an
  ellipsis and shows in full on hover. With no service open, the header shows
  "예배 순서" without a down arrow.
- Clicking the name opens the service picker described under "Service list".
- 항목 추가 (add item, plus icon) at the right opens the quick add popover. It
  works as in 준비 (see 05).

### List

| Row            | Shows                                                                                            | Clicking it                                                                               |
| -------------- | ------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------- |
| Section (구역) | Group name, for example 예배 전 (before service), 찬양 (praise), 말씀 (sermon), 마무리 (closing) | Nothing: a plain label with no hover or selection.                                        |
| Song           | Song icon, song title                                                                            | Selects the row and opens the song's 슬라이드 in the 슬라이드 panel, in item slide order. |
| Bible passage  | Book icon, passage name, for example 요한복음 3장 16절                                           | Selects the row and opens the passage's 슬라이드 in the 슬라이드 panel.                   |
| Media          | Video icon, media name, for example 예배 전 카운트다운                                           | Selects the row and opens one media tile in the 슬라이드 panel.                           |

An item with one or more slides, all pictures, uses the image icon in the order
list and item picker. Empty, text, and mixed decks keep the slides icon.

- Clicking a row only selects it. The operator outputs by clicking a 슬라이드 in
  the 슬라이드 panel.
- A 구역 can be empty and remains visible. In 진행 it is only a label: click and
  double click do nothing, and the arrow keys skip it. In 준비 it is a
  selectable row that the operator can add with 구역 추가 (new row 새 구역),
  rename, or remove. Adding an item inserts it immediately after the selected
  row, or at the end when none is selected. A successful insertion selects and
  reveals the new row without changing output. See 05.
- In the list, the up and down arrow keys move between item rows. Home and End
  go to the first and last row. ← → Space Page Up Page Down still output the
  next and previous 슬라이드 while the list has focus (10, focus precedence).
- Ctrl ↓ and Ctrl ↑ select the next and previous item that can output and open
  it in the 슬라이드 panel, without outputting (다음 항목, 이전 항목; decided,
  10). They count from the live item, and pressed again while the item they
  reached is still pending, from that item: two presses step two items and the
  other key undoes a press. With nothing of the service live, they count from
  the selected item.
- 진행 rows don't show details such as the 슬라이드 count (`ShowH`). 준비 rows
  do (see 05).

### Row states

Past rows stay normal by default. 환경설정 > 예배 순서 > 지난 순서 흐리게
enables the Done appearance. The current item is the source of the live slide,
or the live media item when there is no slide. Every row above it, including
sections and items never started, dims by position alone. Lyrics without a
background, media, background-only items and other kinds follow the same rule. A
background still used by a later song dims with the earlier rows. Moving back
restores the rows below the new current item. With no current item in this
order, no row dims.

| State     | When                                                                                  | Appearance                                             |
| --------- | ------------------------------------------------------------------------------------- | ------------------------------------------------------ |
| Selected  | The item open in the 슬라이드 panel                                                   | Selected row background                                |
| On output | The live 슬라이드 came from this item                                                 | LIVE badge at the right                                |
| Done      | Above the current output item, with 지난 순서 흐리게 on                               | Dim text and icon; section headings also dim           |
| Problem   | Something is wrong, for example the song is missing or the background file is missing | Amber warning icon after the name, reason in a tooltip |

### Starting an item

- An item starts at the moment the item that the live 슬라이드 comes from
  changes. Moving between 슬라이드 of the same item doesn't start it. Neither
  does clicking a 슬라이드 of the same item again after a lyrics clear
  (proposal).

### Editing the 예배 순서 in 진행

- 진행 doesn't change the 예배 순서: it has no 항목 추가 button, no row menu, no
  dragging, and no keys that delete, paste, duplicate or move rows (Ctrl C still
  copies). The 예배 순서 changes in 준비 (05).
- 편집 > 실행 취소 and 다시 실행 replay deletions of 미디어, 재생목록, 메시지
  templates, 타이머, 그래픽 and 매크로 made in 진행, and 재생목록 renames.
  Deleting a 타이머 stops its run and clears its 무대 choice. Deleting a shown
  그래픽 takes it off output. A sent 메시지 follows its display duration and
  clear controls, and 미디어 already on output stays there (08). Undo restores
  the list entry. To show a restored item, choose it again. Redo applies the
  deletion again.
- A timer token in content already on output resolves again when its 타이머
  returns to the list.
- What 진행 adds is quick: a song chosen in the toolbar search opens as the 진행
  source and doesn't go into the 예배 순서 (no Ctrl Enter there); 빠른 실행
  takes songs and media; the 미디어 panel imports and shows media and makes
  playlists, and its menu has no 예배 순서에 추가; 메시지, 타이머, 그래픽 and
  매크로 are made from the 진행 도구 tabs.

The rest of this section is how 준비 edits the 예배 순서.

- The item that is on the screens can't be deleted (삭제 is off with "화면에
  나가는 중입니다."); moving it doesn't change the output.
- Ctrl C and 복사 copy the selected 예배 순서 rows. Shift selects a range (also
  with the up/down arrows, Home and End), Ctrl toggles individual rows, and an
  unmodified click or arrow returns to one selected row. 구역 labels remain
  passive in 진행; in 준비 they can join the selection.
- Right-click on a selected row preserves the set; on another row it selects
  only that row without output. The menu offers commands applicable to the whole
  selection and counts copy, duplicate and delete labels. Ctrl D and menu
  duplicate copy the set in document order after its last row. Dragging any
  selected row moves the whole ordered set with a count badge. Each deletion,
  duplication or move is one undo step. Delete from key or menu is immediate for
  any selection, without a confirmation or notice. Context menus follow 11.
- Ctrl V and 붙여넣기 insert the copied rows after the selected cursor row, or
  at the end with no selection. The row menu pastes after its clicked row;
  copying from a selected row copies the whole selection, otherwise just that
  clicked row. Rows keep their service order and all item fields, including
  nested slides and settings; each pasted item gets a new id and independent
  data. The source service and output stay unchanged.
- The in-app item clipboard survives workspace and service switches, so items
  can be pasted into another 예배 순서. It holds one snapshot, at most 1,000
  items and 16 MiB of serialized UTF-8 data. A refused copy keeps its previous
  contents. A paste exceeding the destination item limit is refused whole.
  Read-only services allow copying but not pasting. The entire paste is one
  undo/redo step. These commands also work through 편집; text fields retain
  their native clipboard behavior.

Source: `ShowH`, `Compact`, `Problems` (warning icon), `ListRow` README, `Panel`
README, `Main` decision "구성대로 진행".

## Service list

- 파일 > 예배 열기… (Ctrl O) opens the same picker from any control workspace.
- Clicking the current service name in the 예배 순서 header opens the list right
  below it.
- A search field ("검색", search) sits at the top. Each keystroke filters the
  list by name.
- The service list is sorted by name. The current service has a check mark.
  템플릿 (templates) aren't in this list.
- Remaining work (prep, M3-P4): below the list, add 새 예배 (new service), 다른
  예배에서 가져오기 (import from another service), and 지금 예배를 템플릿으로
  저장 (save the current service as a 템플릿). These three actions are not
  implemented yet. See 05.
- Choosing or creating a service while a screen shows live content opens a
  confirmation. Opening asks "‘<service name>’을/를 여시겠습니까?" with 열기;
  creation asks "새 예배를 만드시겠습니까?" with 만들기. Both say "모든 화면이
  대기 화면으로 바뀝니다". 취소 is focused and is the default and Escape action.
  With no live content on an enabled output, switch without a dialog.
  - The open item and selected slide are cleared in both 준비 and 진행, even for
    a library song or Bible passage. Refreshing the same service preserves its
    selection.
  - The active output item stops and the outputs return to the standby screen.
    Opening the already-current service or a failed switch leaves output alone.
  - The app remembers the last opened service and opens it on the next launch
    (환경설정 option "시작할 때: 마지막 예배 열기").

Source: `ServiceSwitch`, `Main` decision "예배 순서 바꾸기", `Panel` README
(service switcher), `Menu` README, and the service-change guard decision.

## 슬라이드 panel

### Header

- The header shows the open item name and, when live, the current position /
  total. This applies to every item kind. Do not prepend the generic panel name
  `슬라이드`. If no item is open, leave the header empty.

- The header has no background select: 진행 only outputs, and a song item's
  background is changed in 준비.
- Only an actual missing background reference produces the amber warning. No
  background and available bundled pictures produce no warning. The tooltip
  names the missing media and asks the operator to choose another background.
  The order row's 배경 바꾸기 opens its item in 준비; the standalone
  library-song header opens its song editor. Neither action outputs a slide. If
  an old reference has no catalog entry, the app says 이름을 알 수 없는 배경
  rather than inventing a filename.

### 슬라이드 grid

- The grid shows the 슬라이드 of the item in their order. Every kind of item
  uses the same clicks and slide navigation commands.
- A tile is a 16:9 picture with an 이름표 band below it. The picture is the
  whole 슬라이드 as 청중 shows it. The band shows the position across the whole
  service (from 1) and the 이름표 name on a strip filled with the 이름표 color.
  Without a label, a verse shows its short reference and any other 슬라이드 but
  one of a song shows the first line of its text.
- Clicking a tile outputs that 슬라이드 at once (see 03). The live tile has a
  red ring around its picture: only that tile, not other tiles of the same
  슬라이드. There is no separate tile selection. Keyboard focus draws an accent
  outline around the grid only after Tab entry, independently of live output. A
  pointer press clears it; later arrow keys do not restore it. The internal
  `selectedTile` tracks the live index after output so Bible position and
  projection navigation retain the live verse.
- When the live tile changes, smoothly follow it to 40% of the panel height if
  its center is outside the 30%–55% middle band. Wheel or scrollbar dragging
  pauses following until 1.5 seconds after the last manual interaction, then
  follows the latest live tile. This also applies in single-column layouts.
- The grid footer places its continuous size slider and synchronized % field at
  the right edge, including for quick Bible passages, and does not show a slide
  count (M2 check 1 row 9; U-60). The proposed range is 50% to 200%, step 1
  percentage point for typing and keyboard adjustment, default 100%. Pointer
  dragging changes the size smoothly without snapping to a column count. At
  100%, a tile is 240 CSS px wide. Resizing the sidebar or window changes how
  many tiles fit per row. Save one percentage across window sizes. 10 defines
  the mapping and storage.

Slide thumbnails draw the audience composition at a reduced scale, using the
same theme, layout, wrapping, and content as live output. The grid virtualizes
unseen tiles and reuses unchanged compositions and text-fit measurements.

### Panel keyboard order

After the toolbar (workspace tabs, 검색, 테마, 청중, 무대, 방송), Tab visits: 1
예배 순서, 2 슬라이드, 3 빠른 실행, 4 미리보기, 5 지우기, 6 진행 도구, 7 미디어.
Shift Tab reverses the same sequence. Narrow layouts skip only controls that are
absent or hidden; collapsed panels retain their expand button. Each list or grid
is one Tab stop.

The 예배 순서 header controls precede its selected row. Tab from that row enters
the grid itself. Its arrows continue from the live slide when the open item is
live. Shift Tab from the grid returns to the same order row. The grid's size
slider and percentage follow immediately, then its other controls (including
Bible display controls), before 빠른 실행. These moves only change focus, never
output. The order row also draws its usual inset accent focus outline.

The seven panel destinations are separately assignable in 환경설정 > 단축키,
with no default keys (10). They enter the current row of the order, slide grid,
quick list, or media grid, and otherwise the first available control. Menus,
dialogs, IME, and field validation keep their own keyboard behavior.

- Other item kinds:
  - Bible passage: the Bible 슬라이드 (see "Bible passages").
  - Media: one media tile. Clicking it outputs that media to the media layer.
    Audio and a missing file have no tile; a missing file shows the row's
    warning "미디어 파일을 찾을 수 없습니다."
  - Section (구역): no tiles.

### Keyboard

The shortcut part of 10 is decided (2026-10-25): shortcuts follow ProPresenter
where it has a key or a behavior, and 10's choice applies where no ProPresenter
source was found.

| Key                    | Action                             | Basis                                                                                         |
| ---------------------- | ---------------------------------- | --------------------------------------------------------------------------------------------- |
| →, ↓, Space, Page Down | Output the next 슬라이드           | Follows ProPresenter for → (S1) and Space (S4 p. 70); Page Down for presentation remotes (10) |
| Enter, keypad Enter    | Output the next 슬라이드           | Follows a PowerPoint show; fixed, not a bindable shortcut (10)                                |
| ←, ↑, Page Up          | Output the previous 슬라이드       | Follows ProPresenter for ← (S1); Page Up for presentation remotes (10)                        |
| Slide hot key          | Output its particular source slide | Follows ProPresenter's individual slide hot keys (S4 p. 58; October 27 S26 decision; 10)      |

- In the slide grid, →, ↓, Space and Page Down output the next slide; ←, ↑ and
  Page Up output the previous slide. The service order list keeps ↑ and ↓ for
  selection; Enter or keypad Enter without a pending number outputs the next
  slide while the slide grid or nothing has focus (10).
- Outside text fields, digits show a pending service-wide slide number above the
  grid. Enter outputs that numbered slide and focuses the slide grid, or clears
  an invalid number without output. Delete or Escape clears the number;
  Backspace removes its last digit. Other shortcuts clear it and keep their
  usual action. Digits take precedence over digit-assigned slide hot keys in
  진행.
- A mouse click in 진행 moves keyboard focus only to a text field, the 슬라이드
  grid, or the 예배 순서 list. A click on any other button or tile, such as a
  매크로 or a 그래픽, leaves keyboard focus where it was (10). So after a click
  on a 슬라이드, focus is on the 슬라이드 grid and Space outputs the next
  슬라이드, and after a click on a 매크로, Space still outputs the next 슬라이드
  instead of running the 매크로 again.
- Next and previous are the tiles after and before the live 슬라이드 in the
  current item's sequence, and stay in the live item (an item opened to look
  ahead never takes over). If there is no live 슬라이드, next outputs the first
  tile of the item in the 슬라이드 panel. An item reached with 다음 항목 or 이전
  항목 is started by next at its first tile while the same slide is still live
  and, with the continuous grid, while the blue row still marks it, so the blue
  row and next always name the same item; any other slide going out, a tile
  click in the live song too, forgets it for good (a slide sung twice counts as
  two slides).
- On the last tile, next does nothing with 마지막 슬라이드에서: 멈춤, the
  default (no ProPresenter source found; 10). To move on, the operator picks the
  next item (다음 항목, Ctrl ↓) and presses →. With 다음 항목 (환경설정, or the
  check row 진행 > 마지막 슬라이드에서 다음 항목으로; `show.atLastSlide`,
  applied at once), next on the last tile starts the next item that can output
  on its first tile, with that item's 테마, and opens it in the 슬라이드 panel,
  as 다음 항목 and then → do. 구역 rows and items without a 슬라이드 are
  skipped, and on the last item next does nothing. At the end of a Bible item
  that is also the last service item, the stage next text stays empty. Every
  command that means next 슬라이드 follows this (the → key, Space, Page Down).
  On the first tile, previous does nothing (proposal). A live quick Bible
  passage follows the adjacent-verse rules under "Bible passages".
- A slide hot key outputs its identified `{songId, slideId}` in the open item
  deck, independently of label names. Further presses target that same slide.
  Direct library playback uses the library deck.
- Live commands run once per key press and ignore key repeat (10).
- These keys don't work while a text field has focus (10, focus precedence).

### Continuous slide grid

The independent `show.continuousGrid` preference is off by default. When on, the
show grid displays the service in order in one windowed grid. Each item starts
on a new row with a band naming it, without a slide count. Service section
headers use the order list's heading style. The panel header shows the live
item's name and its position within that item; when no slide is live it shows
the item at the top of the view. Slide numbers remain service-wide. Selecting an
order item smoothly scrolls to its band, or lands there at once when the band is
more than one and a half view heights away. The blue row of the order list leans
to LIVE (decision November 28): it marks the live item while the live slide is
in sight of the grid or the grid itself is bringing it into sight (as long as 현
위치로 is off), and the item at the top once the operator scrolls the live slide
out of sight; a row picked by a click or by 다음 항목 and 이전 항목 keeps it,
through the whole smooth scroll to it, until the operator scrolls again or
another slide goes out. 다음 항목 and 이전 항목 (Ctrl ↓, Ctrl ↑) go from the
live item, so the next item is always the one after what goes out (decision
November 28, after the Saturday rehearsal put an earlier item live from a
selection left behind by the scroll), or, pressed again, from the item they
reached while it is still pending; with nothing of the service live they go from
the item at the top, or the one being scrolled to. They scroll to the next or
previous item the same way. The keyboard stays in the grid: when the band that
holds the focus scrolls out of the drawn part, the focus moves to a band still
drawn, never onto the page; a click or Tab elsewhere lets the grid go. Clicking
a tile outputs it. When off, the grid shows only the open item. The grid stays
where the operator scrolled; it moves only when the live tile leaves the view,
or when a key moves the live tile down past the lower part of the view,
including across items; a scroll of the operator after that key press wins, and
the grid stays where it was scrolled. A click on a tile never moves it. While
the continuous grid shows, the footer has 현 위치로, which smoothly brings the
live tile back to the reading line; it is off while the live tile is in view.
This choice does not change the last-slide action.

### Editing a song that is on output

곡 편집 on a service item or slide switches to 준비 and opens that item's inline
editor at the clicked slide. A library source opens its library song. An unsaved
draft asks before switching; cancel keeps it. No song editing window opens, and
entering the editor never outputs a slide.

If the operator edits the live 슬라이드 in 준비 (its text, its 이름표, or its
background), every screen shows the change at once, as a PowerPoint slide show
follows an edit of the slide it shows. An edit of the 슬라이드 after it changes
the 무대 next text at once; 청중 and 방송 show it when it goes out. The tiles in
the 슬라이드 panel change at once.

The LIVE outline follows the same source slide through text edits and
insertions. The live slide and its service item can't be deleted or cut: 삭제
and 잘라내기 are off with "화면에 나가는 중입니다." until another slide goes out
or the screen is cleared. This applies to song, Bible, sermon, and liturgy
decks, including edits made in preparation.

Source: `ShowH` (슬라이드 grid, 9 tiles in item slide order, background select),
`Problems` (missing background file and 다시 연결), `SlideThumbnail` README,
`Slider` README, `Main` decision "구성대로 진행".

During an audience slide transition, the audience preview caption reads 전환 중
and a thin accent progress bar fills beneath it; the live slide thumbnail has
the same bar. Both clear at the end, restart for a new slide, and stay hidden
for cuts. Wipes use their actual 0.83-times playback duration.

## Preview panel

진행 and 준비 use one preview panel: a plain 미리보기 title, the same screen
picker, picture box, caption height and insets. The default workspace allocation
is the same at each window size, including the room reserved below it, so
switching workspaces does not move its edges. User-resized panel rows still use
their saved height. Screen choices everywhere, including the toolbar and 화면
설정, are ordered 청중 화면, 무대 화면, 방송 화면; saved order within each kind
is retained. Caption content can differ between live monitoring and local item
previews, but never adds a row or changes the picture geometry.

The background video progress line is drawn over the bottom edge of the live
picture. It has no separate row below the picture; showing or hiding it changes
no panel dimensions. There is no decorative light bar between picture and
caption.

ProPresenter's main window has one Preview window at the top right. It shows the
output of one screen, chosen with the arrow below it (Audience or Stage), and
the clear buttons sit next to it (ProPresenter 7.5 user guide, pp. 24 to 25).
This app shows the three screens at once, one large and two small (`ShowH`), and
each preview follows ProPresenter's rule: it shows what goes out.

### What a preview shows

- Each preview shows what that screen's output window draws now: every layer,
  drawn by the same rendering code with the live 테마 and the transitions (03,
  12). ProPresenter's Preview window likewise shows the output (guide p. 24).
- While a screen's output window restarts after a crash, or is held at the
  restart limit, the window draws the screen's empty picture, and so does its
  preview (08). The preview draws the live content again when the window draws
  it again.
- The one exception is an output that the operator turned off: its preview keeps
  the picture (see "Layout and states").
- A preview follows the live output, never the selection. A click on a 슬라이드
  outputs it (03), so the previews change at the same moment as the outputs.
  Opening another 예배 순서 item in the 슬라이드 panel, or opening the Bible
  panel changes no preview until something goes out. ProPresenter has no step
  between choosing a slide and showing it: a click shows the slide, and the
  active slide is outlined in the grid (guide pp. 12, 70).
- No preview shows the next 슬라이드 as a separate picture. The next 슬라이드
  appears only where the 테마 has a 다음 슬라이드 글 element on that screen,
  such as the 무대 화면 and its preview (12). ProPresenter does the same: Next
  Slide is a stage layout object (guide p. 41), and its main window has no next
  slide preview (guide pp. 24 to 26).
- A screen in 비움, or one whose 테마 has no element for some content, shows
  nothing of that content in its preview (12). A 그래픽 or 메시지 shows only on
  the screens it was sent to, in the output and in the preview alike.
- A live background video whose file is missing shows a pause mark on every
  preview frame whose 테마 shows that media, with the tooltip "배경 영상 파일을
  찾을 수 없어 정지 화면으로 표시 중" (08). A frame that has no 배경 or 미디어
  element, or that replaces it with a solid background, does not show the mark.
  This includes 무대 and 방송 화면 when their 테마 show it.
- Previews draw at the 미리보기 rate, 30 fps by default (03). A dissolve can
  look less smooth than on the output; the content is the same.

- While a background video is live, one thin progress line over the preview
  shows its position ("0:12") and remaining source time ("-0:42") in the caption
  style. A loop wraps within its duration; a nonlooping video holds at the end.
  Images and a cleared background show no line. Until duration metadata arrives,
  show the position with an indeterminate line and omit remaining time. Main
  samples its existing background timeline at most once a second, including
  rapid media changes; the renderer updates only when a displayed second
  changes. It displays those samples without another clock, releases its
  subscription on unmount, and offers no transport buttons or scrubbing (October
  31 N2).

### Clears in the previews

- The first button in the clear row is 대기 화면, with the tooltip 대기
  화면으로. It removes the live item's slide, background, and overlays from
  every screen together. Graphics, messages, and audio keep running. Each screen
  shows its standby theme behind those independent layers (12). Clear undo
  restores the item. After stopping, the button stays bright and pressed with
  the tooltip 항목 되돌리기. Pressing it again restores only that item's
  content; independent layers keep their current state and playback. Each press
  turns it the other way from where main has it, so two quick presses stop the
  item and bring it back even before the window hears the first one. Like the
  other clear keys, new output content invalidates the capture. The menu and
  shortcut list show 대기 화면, and F1 runs the same toggle. Separate 대기 화면
  from the six clears with a `space-12` group gap (`space-4` row gap plus
  `space-8` after the button), including in the narrow icon-only row.

- A clear removes its layer from the previews at the same moment as from the
  outputs, at once (03). The other layers stay. For example, after 가사 (F3) the
  청중 화면 preview shows the background without the lyrics.
- After any clear (가사, 모두, or 검은 화면), and after a picture or video from
  the 미디어 panel takes the slide's place, → and ← go on from the slide that
  was on output before: → shows the slide after it, not the item's first slide.
  Opening another item first makes → start that item. Once 대기 화면 takes the
  live item off, → starts the open item over.
- When every layer of a screen is clear, its preview shows the empty picture:
  black (`output-black`) for the 청중 화면 and the 무대 화면, and green for the
  방송 화면. The 무대 화면 keeps the elements that no clear touches: the clock,
  the 타이머, and the stage message (03, "Clear buttons and shortcuts").
- The optional 되돌리기 button brings the cleared layers back in the previews
  and the outputs together (03). Ctrl Z never brings cleared layers back.
- The clear buttons show which layers have something to clear (`ClearButton`
  README). ProPresenter turns a clear button red when its layer has content
  (guide p. 25); this app shows it with brightness, because red is only for 출력
  (design system README).

### Layout and states

- One choice sits at the right end of the preview header: 청중, 무대, 방송, and
  전체. A screen shows that screen alone, and 전체 shows one large picture with
  the other two small under it. Choosing never sends an output command.
- The panel shows one of the three screens large and the other two small. The
  small ones are always in the order 청중 화면, 무대 화면, 방송 화면, without
  the large one. ProPresenter shows one screen at a time; the small previews are
  this app's addition for several screens (product log, 2026-10-24).
- Clicking a small preview makes it large and moves the large one to the small
  row, with no transition. The large preview isn't clickable. The app remembers
  which screen was large.
- The large preview is as wide as the panel, 16:9. When the column is too short
  for the small row as well, the small row goes first and the panel header gets
  a screen picker (the three names) instead. Only after that does the large
  preview shrink, so the 진행 도구 panel keeps its 240 px and nothing scrolls at
  1920 x 1080 or 1280 x 720. 준비's 미리보기 follows the same rule.
- The caption under the large preview shows the screen name, the target (모니터
  2, 캡처용 창). It shows no style or layout name, because the 테마 name shows
  on the toolbar button (11).
- A screen whose output is off keeps its picture and keeps following the live
  state, so the operator sees what goes out when the output turns on again (03,
  `PreviewFrame` README). Its name is dim.
- A screen with a lost monitor, or an output window held at the restart limit,
  has an amber outline (08). Tooltips give the reasons.
- A background that froze because its file is missing shows the same still frame
  as the output, with the marks in 08.
- The 방송 화면 frame has a green background.

Source: `ShowH`, `PreviewFrame` README, `Problems`, ProPresenter 7.5 user guide
(S4 in 10: Preview window pp. 24 to 26, Grid View p. 12, triggering slides p.
70, stage layout objects p. 41).

## Clear row

The row holds 모두 (all), 가사 (lyrics), 미디어 (media), 그래픽, 오디오 (audio),
메시지, in that order. While a clear can be brought back, append a separator and
되돌리기 (undo); it hides when there is nothing to bring back. 03 defines the
behavior. Ctrl Z never undoes a clear.

## 진행 도구

The tabs are 메시지, 타이머, 오디오 (Audio), 그래픽, and 매크로, in that order.
There is no 무대 tab: its 타이머 row heads the 타이머 tab and its stage message
heads the 메시지 tab. A remembered tab the app no longer has opens 메시지. Fit
complete tab labels to the actual panel width; keep the selected tab visible and
put the remaining tabs in 더 보기 (B21). Per-screen output state belongs in the
previews, whole-layer take-down in the 지우기 row, and per-item controls in the
owning tool tab (October 31 B16).

A button that turns something on and off (재생 or 일시 정지, a 타이머's 시작 or
일시 정지, a 그래픽 tile, and the 그래픽 and 타이머 items of 빠른 실행) asks
main to turn it the other way from where main has it, not from what the button
showed, so quick presses each count: a double click on a 그래픽 puts it on and
takes it off again.

At the panel's 240px minimum, every tool tab fits its allocated body or scrolls
inside it. Headers stay visible, and all fields and actions, including 메시지's
표시 시간 and 보내기, remain fully reachable. Tab content never enlarges its
panel past the resizable border or disappears below that border.

### 오디오 (Audio)

- Top: the audio playlist select (for example 예배 전 음악, pre-service music),
  the track count ("5곡", 5 tracks), and 반복 (repeat, a toggle that loops the
  playlist).
- Middle: the track list (number, title, duration). The playing track shows a
  sound wave icon instead of its number. Clicking a row plays that track at once
  (proposal).
- Bottom: the playing track name and position ("1:24 / 3:42"), a playback bar
  (view only), 이전 (previous), 재생 (play) or 일시 정지 (pause), 다음 (next),
  페이드 아웃 (fade out), and a volume slider.
- When a track ends, the next one plays. When the last track ends, the list
  starts over if 반복 is on, and stops otherwise (proposal).
- A track whose file is missing (08) can't be clicked, and it is skipped: when
  the track before it ends, on 다음 and 이전, and when the list starts from its
  first track. The list stops when no track can play. No notification card
  opens.
- A track is identified by its audio playlist and its position in that playlist,
  so the same file can appear twice in one playlist (proposal).
- A 매크로's 오디오 action plays one media ID on its own, outside any playlist
  (07). That track is identified by its media ID alone. It plays once and stops
  at its end; 반복 doesn't apply. 이전 starts it again from the beginning, 다음
  stops it, and 일시 정지 and 재생 work as for a playlist track. The bottom of
  the tab shows its name and position, and no row of the track list is marked
  (proposal). A 매크로's 오디오 재생목록 action plays that playlist from its
  first track, as a playlist track.
- 이전 (previous) plays the track before the current one; on the first track it
  starts that track again. 다음 (next) plays the next track; on the last track
  it starts the first track if 반복 is on, and stops otherwise (proposal).
- 일시 정지 (pause) keeps the position, and 재생 (play) resumes from it. 재생
  with nothing paused plays the first track of the selected playlist (proposal).
- 반복 is saved with the playlist (`audioPlaylists[].loop`, 02).
- 페이드 아웃 lowers the sound over 3 seconds and then stops (proposal).
- Volume changes live while the operator drags. It applies only to the audio
  layer. Background videos are always muted. The range is 0 to 100, it starts at
  100 at launch, and it isn't saved: it's part of the output state (proposal).
- Sound plays on the Windows default output device (proposal).
- The audio clear (F6) stops playback (see 03).

### 무대 화면 controls (in 타이머 and 메시지)

- 타이머 row, at the top of the 타이머 tab under 무대 화면: the 타이머 to show
  in the 타이머 element of the 무대 화면's 테마 (the board shows "시계 11:24")
  (proposal). The choice belongs to the current output: a 테마 change keeps it,
  it isn't saved, and deleting that 타이머 clears it.
- Stage message, at the top of the 메시지 tab under 무대 메시지: a text field, a
  LIVE badge while the message is on, 지우기 (take down), and 보내기 (send).
  보내기 or Enter sends the text to the 무대 화면 (Enter is a proposal). A new
  message replaces the previous one.

### 타이머

- Each timer has its own ID, configuration and running state. Starting, stopping
  or resetting one timer never changes another. 빠른 실행, the timer tab, 그래픽
  tokens and the stage timer picker refer to that same timer by ID; the operator
  sees its name.
- One row per 타이머: an icon, the name and kind ("10:30까지" until 10:30,
  "35분" 35 minutes, "경과" elapsed, "시계" clock), a large value, 시작 (start)
  or 일시 정지 (pause), and 처음으로 (reset). The clock has no buttons.
- Behavior by kind:
  - Every kind but the clock starts with 시작 and pauses with 일시 정지; the
    button switches between the two (follows ProPresenter 7, whose Start button
    toggles between Start and Stop: Renewed Vision support article 360050782494
    on ProPresenter 7 timers).
  - 처음으로 stops the 타이머 and returns it to its settings (follows
    ProPresenter 7, where Reset returns the timer to its settings: same
    article).
  - Fixed duration (`countdown`): counts down from the duration while it runs.
  - Until a date and time (`countdownTo`): the operator chooses a calendar date
    and a local 24-hour time. While running, it counts toward that fixed target,
    including tomorrow or a later date. Starting it does not replace the target
    date with the start date.
  - Both countdown kinds have 0 지나면: 계속 or 정지. 계속 counts below zero
    with a leading "-". 정지 stops at zero, holds zero and clears the running
    state. Starting a finished fixed-duration countdown starts again from its
    full duration; 처음으로 restores its configured value without starting.
    Existing records without the option keep 계속, the current default (10).
    This replaces the earlier always-overrun rule (following ProPresenter's
    Overrun option).
  - Elapsed (`elapsed`): counts up from a nonnegative start value, like a
    stopwatch. The operator enters the start value as a duration. A stopped
    timer starts at that value; pausing holds it and resuming continues from the
    held value. 처음으로 returns to the configured start value. Changing the
    wall clock does not change the counted duration (following ProPresenter's
    Elapsed Time).
  - Before it starts, `countdownTo` shows its value as of the moment it is
    drawn, without counting, so a row is never blank; a paused one keeps the
    value it had when it paused (the article doesn't say what these timers show
    before they start).
  - Clock (`clock`): the current time as 24-hour "HH:mm:ss". It has no buttons
    (a format choice is later work).
- Fixed-duration countdown and elapsed duration count on main's monotonic clock:
  the time it has counted never goes down, even when the computer's clock is
  corrected.
- `countdownTo` shows the time to the set time by the wall clock, including
  after a correction of the computer's clock, so a "10:30까지" countdown reaches
  0 when the clock in the room reads 10:30.
- Dated `countdownTo` timers retain their configured date across midnight. A
  `countdownTo` record with no date retains the start-day anchor, including
  while paused. The editor adds an explicit date when the operator edits an
  undated countdown-to. Pausing holds the shown value; resuming a date/time
  target reads the current wall clock against that target.
- Values under an hour show as "minutes:seconds", and longer values as
  "hours:minutes:seconds" (proposal).
- 타이머 keep running regardless of clears. They show in 그래픽 text and in the
  타이머 element of a 테마.
- Adding a timer from 빠른 실행 creates a new fixed-duration countdown after
  asking for minutes and seconds. Its initial name is 타이머 1, 타이머 2, and so
  on, using an unused number. The row's 이름 바꾸기 changes that timer's name
  too, so the 무대 tab shows the renamed timer. That picker continues selecting
  the existing timer; it does not create one.
- The quick row is a start/reset control for its timer's kind. A stopped
  duration countdown starts at its duration; a date/time countdown starts toward
  its target; an elapsed timer starts at its start value. A paused timer
  resumes. Clicking a running timer resets it to its configured stopped value.
  The quick row does not pause. The separate timer-tab pause and 처음으로
  controls above remain available.
- No board shows where to add or edit a 타이머. The app has a plus button at the
  right end of the tab row and a right-click menu on each row (수정…, 복제, 이름
  바꾸기, 삭제). 수정… opens 타이머 수정 with the saved kind and values; 저장
  keeps the timer's id and name, so every use (빠른 실행, 매크로, 무대 화면,
  테마 elements) stays linked, and a kind change is allowed. A 빠른 실행 row of
  a 타이머 has the same 수정… for the timer it refers to (decided November 3). A
  new timer opens at 5분 (our own default; ProPresenter's timer article names
  none) and a new 경과 timer at 0.
- Editing a 타이머 (duration, target time or date, start value, 0 지나면, kind)
  while it runs or is paused never moves that count: the run keeps the
  definition it started with. The edit applies after 처음으로, and when a
  finished 정지 countdown starts again.
- Removing a timer definition releases its running or paused state immediately
  and frees its live-timer slot. The stage picker clears a removed selection;
  other timer runs remain unchanged.
- Deleting a definition also removes known quick timer rows linked to that ID in
  the same edit. Unrelated rows, unknown fields and prop text are preserved.
  Prop tokens for a missing timer render empty, as before. The edit requires
  writable timer settings and, when linked rows must change, writable quick
  settings. A refused edit removes nothing.
- Renaming in the timer tab updates that timer and the names of its linked quick
  rows together. It preserves the ID, configuration, current run and stage/prop
  references. A standalone timer can be renamed without a quick row.
- The timer editor offers countdown duration, countdown date/time, elapsed start
  duration and clock. Countdown editors include 0 지나면. Invalid dates, times
  or durations use an error ring and tooltip and block saving.

Source for Overrun and elapsed start-value behavior:
[Setting up Timers in ProPresenter 7](https://support.renewedvision.com/hc/en-us/articles/360050782494-Setting-up-Timers-in-ProPresenter-7).
Explicit calendar-date selection is decided. See qa-12 rows T03, T07 and T09.

### 메시지

- The template list: icon, name, and the sentence with its blanks shown as
  chips. Choosing a template shows one field per blank below it (the board shows
  "차량 번호" with "12가 3456").
- 보낼 화면 (send to): chips for 모든 화면 (all screens), 청중 화면, 무대, and
  방송 화면, each a toggle. Turning on 모든 화면 turns the others off, and
  turning on any other turns 모든 화면 off (proposal).
- 표시 시간 (display time): 계속 (until cleared), 30초, 1분, 2분.
- Choosing a template sets the chips and the display time from the template's
  defaults (`targets`, `duration`, 02). Changes in the tab apply to that send
  only and don't change the template (proposal).
- Both defaults are optional in the file. A template without `targets` starts
  with 모든 화면 on, and one without `duration` starts with 계속, the same as
  `null` (proposal). A 메시지 sent from such a template uses those values, so a
  valid template always gives the same controls and the same send command.
- 모든 화면 sends to every screen at the moment of sending (proposal).
- Below, a preview of the finished sentence and 보내기 (send). If a blank is
  empty or no screen is chosen, 보내기 is unavailable, with the reason in a
  tooltip (proposal).
- Sending puts the 메시지 on the 메시지 layer of the target screens and replaces
  the previous 메시지 on those screens (see 03). When the display time ends, it
  comes down by itself.
- The 메시지 tab lists each active sent message independently of the selected
  template, with its text, time left (for example "0:42") when timed, and its
  own 지우기. Expired messages leave the list. 지우기 takes only that message
  down from every target screen through `overlay.clear` with `message` and
  `messageId`, preserving the existing last-clear undo. Legacy single-item
  layers with older IDs use the existing whole-message clear; invalid IDs in a
  multi-item layer do nothing. Missing targets preserve the previous undo. Only
  the removed message's remaining lifetime pauses until undo; other messages
  retain their deadlines. Batched clears share one undo entry, and a following
  whole-message clear pauses every restored message's lifetime.
- No board shows where to add or edit templates (open question). Version 1 uses
  a plus button at the right end of the tab row and a right-click menu (edit,
  delete) to set the name and sentence (proposal).

### 그래픽

- A grid of 그래픽 tiles: the 그래픽's picture, name, and target screen name. A
  그래픽 that is on has a red ring.
- Clicking a tile turns it on. Clicking again turns it off (proposal). Several
  그래픽 can be on at the same time.
- The 그래픽 clear (F5) turns every 그래픽 off.
- No board shows where to create or edit a 그래픽 (open question). Version 1 has
  a plus button at the right end of the tab row and a right-click menu to set
  the name, content (image or text), and target screens (proposal).

### 매크로

The tab shows the collection select (for example 주일 예배) with the count
("8개"), the grid and list views, the 매크로 tiles, and a 새 매크로 (new 매크로)
tile at the end. See 07.

Source: `Overlays` (tool controls), `Problems` (still background), `Macros`,
`ClearButton` README, `MacroTile` README, `StatusMarks` README (count badge).

## 빠른 실행

### Panel

- Header: "빠른 실행" and 빠른 실행 추가 (add, plus icon).
- Tool row: the four Bible reference fields 책, 장, 시작절, 끝절, with a book
  icon on 책. See "Bible passages".
- Recent passages and their Alt+1 through Alt+0 shortcuts are available in the
  Ctrl+B passage dialog, not in the quick panel.

- List: one row per item, with a kind icon and a name. Rows show no shortcuts.
- While a quick Bible passage is live, its reference appears above the saved
  quick items. Preview alone does not show it; the black screen remains its own
  action.
- A timer row shows its current value in place, using the same formatter and
  kind rules as the timer tab. A running non-clock row keeps the red bar. A
  finished 정지 countdown holds zero with the bar off until started or reset.
- Older quick rows keep their timer kind. They are not converted to
  fixed-duration countdowns:
  - `countdownTo` shows time to its configured target. A legacy undated target
    uses the run's start day, or today before starting. A stopped row draws its
    value once; clicking starts it and clicking while running resets it. Reset
    keeps an explicit date and returns an undated target to today's reference.
    Its 0 지나면 choice applies while running.
  - `elapsed` shows its configured start value while stopped, counts up when
    started and returns to that value on another click while running.
  - `clock` always shows the current `HH:mm:ss`. Clicking has no effect and
    never shows a running bar. It retains its ID and stage/prop references.
- For each non-clock kind, clicking a paused quick row resumes it without
  changing its held duration or target anchor. The timer tab's 처음으로 control
  remains available to reset a paused or finished timer.

### Clicking an item

Clicking a row runs it at once. A toggle item keeps a red bar at the left of its
row while it's on. Clicking it again turns it off.

| Kind          | Example in the board       | Clicking it                                                                                                                                                                 | Toggle                                |
| ------------- | -------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------- |
| Bible passage | 요한복음 3장 16절          | Opens the passage in the Bible panel and outputs its first 슬라이드 (proposal).                                                                                             | No                                    |
| Song          | 주 하나님 지으신 모든 세계 | Opens the song in the 슬라이드 panel in its own slide order and outputs its first 슬라이드 (proposal). Doesn't add it to the 예배 순서 or change the background (proposal). | No                                    |
| 그래픽        | 로고 화면 (logo screen)    | Turns that 그래픽 on or off.                                                                                                                                                | Yes                                   |
| 타이머        | 타이머 1                   | Starts or resumes its own timer according to its kind. Clicking a running timer resets it; a clock click has no effect (see the kind rules above).                          | Yes, while running; never for a clock |
| 매크로        |                            | Runs that 매크로 (proposal).                                                                                                                                                | No                                    |

- The board's 축도 (benediction, 슬라이드 icon) is read as a short song made in
  the 라이브러리 (proposal, open question).
- Period in progress invokes the same all-clear toggle as the clear row.

### Adding and editing (proposal)

No board shows how to add a 빠른 실행 item (open question). Version 1 works like
this:

- 빠른 실행 추가 opens a menu: add the item in the 슬라이드 panel (a song or
  Bible passage), graphics (submenu), timer, or macro (submenu).
- 타이머 opens a duration dialog with minutes and seconds. Both are whole
  numbers, minutes are nonnegative, seconds run from 0 to 59, and the total must
  be positive. An invalid value has the design system error ring and a reason in
  its tooltip; it blocks adding. Cancel creates nothing.
- Confirming creates a new `countdown` timer and its quick row together; it
  never adds a second control for an existing timer. Another addition always
  creates another timer, even if its duration matches. It uses the name 타이머
  1, 타이머 2, and so on; 이름 바꾸기 renames the timer and its row together.
  These replace the earlier existing-timer submenu and pause toggle.
- Dragging rows reorders them. The right-click menu has rename and delete.
- A row takes a shortcut, `quick.<item ID>`, with no default key; the operator
  sets it in 환경설정 > 단축키 (10).

Source: `ShowH`, `Compact`, `Problems`, `Bible` (빠른 실행 list), `ListRow`
README (빠른 실행 on state), `Main` decisions "빠른 실행은 목록" and "단축키",
product log (빠른 실행 shortcuts: no default keys).

## Shared bottom 미디어 bin

- The same bottom 미디어 bin opens and closes from its own controls in 진행 and
  준비. There is no 미디어 button beside the toolbar's workspace tabs. It does
  not switch workspaces or replace the song/item editor. The workspace columns
  remain above it. The bin has its own left playlist column, center media
  content, and right preview/properties area (05).
- Use the authoritative
  [Layout height allocation](../../design/system/project/components/Layout/README.md#shared-media-bin-height):
  reserve 440 CSS px for the upper workspace and one `panel-gap` between rows.
  For work-area height `H >= 612px` (with the current 4px gap), the bin gets
  `min(300px, 40% of H, H - 444px)`, with a 168px minimum. The 300px cap is
  twice `size-media-strip-tile`. Below that threshold, keep 440px above and
  168px below and scroll the work area vertically, with the bars outside it. The
  editor, preview and 진행 도구 remain reachable. At the minimum 1280x720 window
  with 100% app UI zoom, a saved-open bin gets 178px and the upper workspace
  440px; do not restore it closed or shrink panels below their minimums. Long
  bin content scrolls inside panel bodies, with fixed headers and footers, and
  never increases the bin height.
- When open, its center header places 새로 고침 and 접기 beside 가져오기, in the
  same button style. 새로 고침 reads the media folder again at once, as
  Explorer's 새로 고침 does (the list also follows the folder by itself, 02); it
  is unavailable while it runs, and a folder that can't be read shows a 미디어
  새로 고침 실패 card. 접기 has a down chevron and the 미디어 접기 tooltip. When
  closed, a thin bar remains at the bottom of the workspace, showing an up
  chevron, 미디어, the chosen list's name and its media count. Clicking the bar
  or pressing Enter on it opens the bin. Its position stays anchored at the
  bottom. 보기 > 미디어 (Ctrl Shift V) toggles this same state. These controls
  follow the October 31 B19 placement decision and use design-system tokens.
- A saved open or closed `mediaStrip` choice applies in both workspaces and wins
  over size defaults, including a saved open choice in a narrow window. With no
  saved choice, the bin starts open in regular and wide windows at least 900 DIP
  high, and closed otherwise.
  - Measure height in DIP by multiplying the CSS viewport height by the current
    UI zoom factor: 750 CSS px at 120% zoom is 900 DIP. Toggling saves the
    choice; resizing or changing UI zoom does not overwrite it.
- Switching between 진행 and 준비 keeps the bin's visibility, chosen playlist
  and selected media. Hiding and reopening it in the same window retains the
  chosen playlist and selection. Its player pauses and releases media while
  hidden; the collapsed bar continues to follow list metadata. None of these
  navigation actions changes live output.
- Playlists, importing, file drops, preview, selected-item properties and file
  information live inside the bin in both workspaces. The full structure and
  copy/relink rules are in 05, "Shared bottom 미디어 bin". There is one 가져오기
  action; it opens immediately in the last import folder (02). The properties
  panel and its properties tab are titled 미디어 속성.
- In 진행, clicking a playable tile clears slide text and shows that media alone
  (03) without changing the bin's selection or properties. Enter on a focused
  tile does the same. LIVE marks the media on output. In both workspaces, the
  tile's right-click 속성 selects it and shows its properties without output. In
  준비, one click selects and shows properties; double-clicking outputs (05). A
  copying tile cannot output; a missing tile offers 다시 연결 (08). This follows
  ProPresenter's click-to-fire and right-click Inspector actions (S4 in 10, pp.
  21 and 104).

Source: media lives in one bottom 미디어 bin. Renewed Vision's
[interface documentation](https://support.renewedvision.com/hc/en-us/articles/360041345954-Understanding-The-ProPresenter-User-Interface)
(S21 in 10, checked October 26) documents the toolbar Media toggle, bottom Media
Bin and its left playlist column. Sharing that bin with 준비 and keeping
properties inside it are this app's own choice; the source does not establish
that ProPresenter's Edit mode has the same behavior.

## Bible passages

Book suggestions use the full canonical metadata even when the selected file is
missing or partial. When the live translation answers, the Bible input shows its
name. Chapter and verse bounds always use the built-in GAE number table.

### Finding a passage

- The 빠른 실행 Bible input has four fields, 책, 장, 시작절, and optional 끝절.
  The three number fields center their contents and placeholders. 책 occupies
  the first row; the three number fields share the next row so they also fit the
  narrow workspace. Once book and chapter are known, the end field placeholder
  is the last verse number. Ctrl B opens the compact reference modal. The same
  component is used in 준비 항목 추가 성경 구절.
- 책 lists matching Korean names, standard abbreviations, 초성, English names
  and codes, and IME-off QWERTY input in relevance order (02). Current codes
  include `ezk`, `jol`, `jnh`, `nam`, `mrk`, `jhn`, and `php`; the previous
  `eze`, `joe`, `jon`, `nah`, `mar`, `joh`, and `phi` still work. An exact code
  wins over an incidental IME-off containment match: `mrk` completes to
  마가복음. Nothing is highlighted initially. With 책 empty and no suggestion
  pointed, forward Tab moves on like in any field, because there is nothing to
  complete. With text in 책, forward Tab completes an exact match or a sole
  candidate to the full name and moves to 장. Tab pressed while Korean input is
  still composing (합) does the same once the IME commits the syllable, so 합
  then Tab gives 하박국 and moves to 장. With several candidates and no exact
  match, completion stays until an arrow-key selection is made. As in copible,
  Tab gives the exact name priority over a highlighted partial match; a click
  selects a highlighted suggestion. Matching partial names are not errors. Only
  an unmatched name has a red ring with a plain Korean tooltip reason. `ckd` and
  `ckdtprl` complete to 창세기; `chd` means 총 and has no match, as in copible.
  A valid full name in an installed translation is never marked red.
- Up from no highlight leaves it unselected; Up from the first row clears the
  highlight. Down from no highlight selects the first row. An ambiguous book
  still blocks Tab after Up clears its selection.
- 장 is enabled only for a resolved book; 시작절 requires a valid 장 and loaded
  verse bounds; 끝절 requires a valid 시작절. An invalid book clears 장, 시작절,
  and 끝절; an invalid 장 clears 시작절 and 끝절; an invalid 시작절 clears 끝절.
  These bounds are available without waiting for a translation file or lookup.
  All three number fields accept only ASCII digits or empty input, including
  pasted values. Navigation, editing shortcuts, and IME control keys keep their
  normal behavior.
- With all four reference fields empty, Tab leaves 책 and skips the disabled
  numeric fields, so the rest of 진행 stays reachable without entering a
  passage; Shift Tab returns to 책. Once input begins, forward Tab moves through
  valid 장, 시작절, and 끝절. 장 ranges from 1 to the book's chapter count,
  시작절 from 1 to the chapter's last verse, and 끝절 from 시작절 to the last
  verse. An empty 끝절 means one verse. Changing 시작절 clears 끝절. Invalid
  values block Tab and Enter and mark the field with the error ring, which stays
  while the field has focus. A 장 or 절 out of its range shows, at once and for
  as long as the field has focus, a red bubble under the field with the range to
  type: "1~50 중에서 입력하십시오." for 창세기's 장, "1~36 중에서 입력하십시오."
  for a 시작절, "16~36 중에서 입력하십시오." for a 끝절 after 16. The verse
  fields keep their names (시작절, 끝절), not 불러오는 중, after a 장 the book
  has not. Lookup clamps an oversized 끝절 to the chapter's last verse; Enter
  also normalizes the displayed end. A reversed end blocks lookup. Shift Tab
  keeps backward navigation and IME composition keeps its keys.
- Suggestions open below 책 and list matching books without the former
  eight-book cap. Recent passages appear in the passage dialog. Selecting one
  outputs its original stored range, including whole chapters and cross-chapter
  ranges.
- As soon as the fields form a valid reference, the Bible panel opens in place
  of the 슬라이드 panel in the center column.
- In quick run, Enter in 책, 장, 시작절 or 끝절 outputs a valid passage and
  focuses the slide grid; Tab advances fields. An empty 끝절 selects the single
  starting verse, and a chapter with no verse selects the whole chapter. Invalid
  input stays in the field. A complete reference in 책 also submits after
  lookup. IME composition Enter cannot output. Stored references and recent
  passages retain the full grammar in 02. When book suggestions are open, arrows
  move the highlight, Enter or Tab accepts the highlighted book and focuses
  chapter; with nothing highlighted and 장 empty, Enter completes the typed book
  as Tab does and focuses 장. In the Ctrl+B dialog Escape clears the fields, and
  a second Escape closes the empty dialog; preparation Escape closes the dialog
  immediately. Ctrl B pressed again while the dialog is open never closes it: it
  puts the focus back in 책 with its text selected, so typing can't fall through
  to the 진행 keys. An unmatched book shows the error ring in the dialog too.
- Once a quick passage is resolved, it goes live while the slide grid prepares
  its pictures independently.
- While a quick Bible passage is live, Escape outside text fields and open menus
  or dialogs returns to the slide that was live before it, if that item and
  slide still exist. The grid follows the restored slide.
- Ctrl+B and preparation's passage add open the same 640 px passage dialog. The
  book field is followed by chapter, start, and end argument pills, with the
  available ranges shown as placeholders. The header identifies the effective
  translation. Recent passages appear below with translation labels when
  different from the current translation. With book suggestions closed, arrow
  keys highlight a recent while focus remains in the book field; typing clears
  the highlight. Enter chooses the highlighted recent, otherwise submits the
  typed reference. Alt+1 through Alt+0 choose the corresponding recent
  immediately while the 성경 구절 찾기 dialog is open. Ctrl+B Escape clears the
  fields, then closes the empty dialog. In preparation, Escape closes the dialog
  and the footer provides cancel and validated add or change buttons. Backspace
  in an empty argument returns to the preceding field. Quick selection outputs
  immediately; preparation continues to the passage-add flow.

### 절 나누기

In 준비, Delete and the slide context menu remove the selected Bible or sermon
slides, including a multi-selection, in one undoable edit. Reopening the item
keeps the removed slides out of the editor and outputs. The item keeps its
passage reference. The app preserves the boundaries of verses with deleted parts
so splits made in other verses do not bring them back.

A new passage is cut for the 본문 box of the 말씀 본문 테마, and the cuts are
saved as 슬라이드 with their own texts (02, "Passages"). A passage in a 빈
슬라이드 item keeps its address on every 슬라이드. Non-last parts of a verse end
with the smaller ` (계속)` marker. A later change of the 테마 cuts nothing
again. In 슬라이드 속성, the 텍스트 group of a Bible slide has the checkbox 끝에
(계속) 붙이기, which shows and changes the marker of the selected slides (mixed
when they differ). Turning it off hides the marker on that slide only: the verse
stays cut, since a cut verse is known by several slides holding the same verse,
not by its marker. Changing the 본문 text keeps the marker as it is. Cutting the
verse again (절 나누기 확정, 새 번역) sets it on every part but the last.

Cuts after words of two or more Sino-Korean numeral syllables cost 35 more.

Rules split all verses first. Valid confirmed cuts skip both AI and review. If
the local AI is ready when a lookup starts, unconfirmed multi-part verses are
refined in queue order, one at a time. A fitting candidate is forced when it is
the only one; otherwise the chooser's clamped index selects it. A failed
comparison falls back to the rule choice for that boundary and continues.
Refined cuts remain in a bounded memory cache by normalized text, prefix and
text layout, and later cuts reuse them; only confirmation writes them to
`bibleCuts.json`. New lookups, theme changes and closing review cancel remaining
work and discard late results. A server becoming ready later does not restart an
existing lookup.

With 환경설정 > 성경 > 나눌 자리 확인 on, adding a passage in 준비 first opens
the review of its verses that need several 슬라이드; nothing is added when it is
left. Otherwise the measured cuts are taken as they are, without replacing a
confirmed cut. The operator opens 절 나누기 from the tools of the item in 준비,
or with Ctrl T on a verse in 진행 and 준비. It never opens by itself in 진행,
and quick output does not wait for it. Its subtitle shows the verse reference.

The text has labels between words, in Copible's order
`asdfghjkl qwertyuiop zxcvbnm 1234567890`. Above 36 gaps, all labels have two
letters. Physical key codes work with either keyboard language and Caps Lock;
Shift does not change the selected label. Each label cuts after its preceding
word and wraps with that word, so a line never starts with a key. Clicking a
word cuts after it. While typing a two-letter label, nonmatching keys fade and
the typed prefix uses the accent color. Pressing the same gap removes it. An
automatic gap is dismissed only when that gap itself is removed; removing an
alternative user cut returns to the automatic cuts unless they were dismissed.
Every available word gap can be cut; editing is not stopped by a history count.
Undo retains the most recent 2,048 edits; older undo steps are discarded while
the current cuts remain editable.

Ctrl Z or Backspace undoes, Ctrl Y or Ctrl Shift Z redoes. Enter or Space
confirms only when every part fits; holding either key confirms once. Esc
cancels, first clearing a partial two-letter label. Cancelling an automatic
panel review clears that lookup's preview and returns to 끝절; cancelling a Ctrl
E reopening leaves its previous cuts unchanged. The output clear keys remain
available while the dialog owns the editing keys.

The dialog is 1080 wide and 640 high, capped at the window height minus 64. Its
height stays fixed across cuts and verses, and the focused surface has no focus
ring. With AI, it opens as soon as the first review verse is ready; without AI
it opens immediately. Later pages use the current refined results while the
visible verse retains its edits. A waiting page contains only a centered
spinner, with 확정 disabled and Esc available. When that page becomes ready, all
confirm actions ignore the first 400 ms. Pages ready before they appear have no
delay. Ready plans are measured ahead of navigation. Ctrl T uses the current
cuts and starts no AI work.

The 22px text with 46px line height scrolls inside the remaining space above a
fixed 250px results area. Results have one consistent width, three per row; one
or two are centered. From four parts, results scroll inside their area and snap
by row. A cut, undo, or redo scrolls to the row containing the changed gap with
enough clearance to hide the preceding row, including its overflow ring; other
updates preserve the scroll position. Removing all cuts shows one centered
overflowing result. A fitting single slide skips review.

Thumbnails are the 슬라이드 as 청중 shows them, with the background, text box,
font, reference, measured lines and smaller continuation marker. Part numbers
appear above them, without line counts. A dashed white 20% guide shows the
theme's maximum-line area. An overflowing part has a 2px live ring, a solid live
guide and light live overflow text over live hatching, at the configured font
size. 확정 stays disabled and Enter or Space shakes the overflowing results. The
footer's left side shows only a save failure. Confirming saves only the verse
hash, word indices and time through the settings store. A failed save keeps the
dialog open and reports the failure. There is no editable verse text.

### Local AI boundary chooser

The optional local chooser follows Copible 1.6's Korean prompt, completion
settings, probabilities, and two-way comparison against the rule winner. Its
states are `missing`, `starting`, `ready`, `failed`, and `stopped`; `available`
is true only for `ready`. A query exposes `{status, available, reason}`, and a
lookup reads it when it starts. Startup continues while the model loads.

An existing healthy server at `http://127.0.0.1:8080` is reused. Otherwise, main
looks for `llama/llama-server.exe` and
`models/Qwen3-4B-Instruct-2507-Q4_K_M.gguf` under
`%LOCALAPPDATA%/LoveLight/llm`, then `%LOCALAPPDATA%/copible/llm`.
`LLP_LLM_HOME` overrides both paths. Missing files produce `missing`. Main
launches the engine without a window, polls health every 500 ms for up to 180 s,
and stops only its own child when the app quits.

The chooser accepts a lookup ID, full normalized verse text, remaining text, and
up to three candidate texts in rule order, and returns a zero-based index. Texts
have the Bible verse text cap. Comparisons run in FIFO order, with up to eight
waiting requests and a 30 s timeout per HTTP request. Cancellation drops a
window's active and waiting requests for its lookup ID; closing the window
cancels its work. Missing, unready, failed, timed-out, or cancelled AI work
rejects so the caller can use rules for that verse. Split-flow and UI
integration use this contract, with a distinct cancellable ID per lookup.

### Bible panel

- Header: the passage reference, without a generic panel name or slide count.

- Settings row: the installed translation select (개역한글), 절 번호 (verse
  numbers) and 역본 이름 (translation name).
  - These change this passage only; they do not change the defaults or saved
    items. The translation select, 절 번호 and 역본 이름 keep the passage the
    same item and each verse part the same slide, so a verse on output changes
    at once, without a transition, like an edited lyric. A new translation also
    takes the 역본 이름 rule of a new passage. A change of one retains the range
    and the selected verse when available. If the selected verse is omitted,
    choose the next available verse, or the last one when no later verse
    remains. A failed or superseded lookup keeps the old preview. A translation
    that can't be read, such as one whose file is missing, keeps the passage as
    it is and shows the warning 역본 불러오기 실패 with the translation's name.
  - Each verse starts a new slide. A long verse splits by Copible 1.6's boundary
    scores and global minimum-slide DP, using the font, size, width and height
    of the theme's 본문 box and its `maxLines`. The font is measured at its
    configured size rather than shrunk to avoid splitting. This applies to saved
    성경 구절 and 설교 items and the 진행 Bible panel alike. A verse that can't
    be measured stays whole.
  - Every non-last part ends with ` (계속)`, two steps smaller on the PowerPoint
    size list. Numbering, when enabled for a multi-verse passage, appears only
    on the first part of each verse and is included in measurement. A single
    standalone verse has no number prefix, as in Copible. A joined block uses
    its range as one label, such as `4-5`, and 절 나누기 treats its text as one
    verse. The source text stays exact. Width measurement includes the body
    tracking interval before the marker's leading space, the space at marker
    size, and marker tracking. This also applies to negative and short-text
    tracking; a marker on its own line has no preceding gap or body tracking.
  - Confirmed word cuts in `bibleCuts.json` are reused only when the text hash
    matches and the current theme still fits. An overflowing saved entry stays
    in the file while automatic splitting is used.
  - The 주소 box shows the address of the whole passage with the full book name:
    `요한복음 3:16`, `요한복음 3:16~18`, or `요한복음 3:34~4:2`. Ranges use `~`
    without spaces, following copible, including book names such as 요한일서.
    Book names follow the translation's language (02), including `John` and
    `1 John` for KJV. An address typed on a 슬라이드 replaces it there.
  - A new passage, in 진행 or 준비, starts with 역본 이름 on unless its
    translation is the 기본 역본 of 환경설정 > 성경; the 기본 역본 starts with
    it off. The checkbox still changes one passage.
  - Turning on 역본 이름 appends the translation's `shortName` in parentheses:
    `요한복음 3:16~18 (개역한글)`.
- Bible 슬라이드 grid: each 슬라이드 shows its verse numbers and text, and the
  band shows the Korean short book name and reference (`합3:17`, `합3:17-18`). A
  verse split across slides adds its part number (`합3:17 (1)`, `합3:17 (2)`) in
  진행 and 준비. Clicking a tile outputs that 슬라이드 at once. The next and
  previous keys work within the passage.
- Buttons: 앞 절 추가 (add the previous verse) and 뒤 절 추가 (add the next
  verse). 진행 never changes the 예배 순서, so the panel has no 예배 순서에
  넣기; a passage goes into the 예배 순서 in 준비.
- Bible passages opened or shown from 빠른 실행 use a 0.7-second wipe to the
  left on every part, including the first slide and split verses. Inserting the
  passage into the service retains that default; existing service items are not
  changed. Per-slide transition edits still take precedence. Audience uses the
  wipe; stage and broadcast cut immediately.
- 앞 절 추가 and 뒤 절 추가 extend the preview's range by one verse, using its
  translation's chapter counts. They can cross chapters within the book,
  following
  [ProPresenter's adjacent-verse controls](https://support.renewedvision.com/hc/en-us/articles/360041347594-Using-Bibles-in-ProPresenter).
  The selected verse, live text, and verse-number option stay; when the live
  verse is in the quick passage, the item-wide reference on output changes to
  the expanded range along with the preview. Extension does not edit the 예배
  순서 or add recent history. When the live verse is in the extended preview,
  its tile keeps the live ring and the next and previous keys go on from it. A
  book boundary stops the extension. A failed or superseded lookup leaves the
  preview unchanged. Enter from the unchanged 끝절 field outputs the expanded
  preview; editing a field starts a new lookup from those fields.
- Shift+→ outputs the verse after the live one in the open passage; on the
  passage's last verse it first adds the next verse to the passage. Shift+← does
  the same toward the first verse. In the middle of a passage the keys move like
  → and ←, so no verse is skipped. The open passage must contain the live verse.
  These keys keep the translation and verse-number option, cross chapters within
  the book, and leave a saved 예배 순서 passage unchanged. Text fields and
  dialogs keep their keys, and holding a key adds only one verse. A failed or
  superseded lookup keeps the last good output.
- While a quick Bible passage is open and live, the next or previous slide key
  at the corresponding edge adds one verse in the same chapter and outputs it.
  At the chapter boundary the key stops. Outside a text field, `[` (앞 절
  붙이기) and `]` (다음 절 붙이기) add a verse to the corresponding end without
  moving the live verse or the selection. The 빠른 실행 fields show the extended
  range.
- Enter on an entered passage outputs its first verse, also when the same
  passage is live and another verse of it is on the screens.
- Enter in any reference field outputs the selected passage. Tab moves between
  fields; selecting a recent passage preserves its stored reference.
- If the reference isn't valid, the field shows an error ring with the reason in
  a tooltip, for example "구절을 찾을 수 없습니다." (passage not recognized)
  (proposal).
- Bible 슬라이드 go to the lyrics layer. Output from the Bible panel counts as a
  new item and uses the 테마 for 말씀 본문 (12).
- A passage that the operator outputs or adds to the 예배 순서 goes to the front
  of the recent list (up to 10, proposal). A passage that is already in the list
  (same reference and translation) moves to the front instead of appearing
  twice, and the oldest one drops off past 10 (proposal).
- The 책 suggestions use the same relevance order in each Bible entry point,
  bounded by the 66 books.
- Choosing a row in the 예배 순서 closes the Bible panel and returns to the
  슬라이드 panel (proposal).

Source: `Bible`, `TextField` README (빠른 실행 field), `Prefs` 성경 (Bible),
`Main` board guide (성경 구절 띄우기), product log (copible, offline).

## Toolbar search (proposal)

No board shows where search results appear (open question). Version 1 works like
this:

- In 진행, typing in the toolbar search field opens a list of 라이브러리 songs
  below the field, matched by title, lyrics, or initial consonants with the
  rules of 05 "Search". The list shows at most 20 songs in alphabetical title
  order, including lyric matches (P03). A lyrics match shows its first matching
  line under the title (proposal).
- Choosing a song opens it in the 슬라이드 panel in its own slide order. It
  isn't added to the 예배 순서. Clicking its 슬라이드 outputs them.
- In 준비, choosing a result selects the song in the 라이브러리 and opens the
  song editor (see 05).
- Keys in the field: the arrows choose a result in the list and Enter opens it;
  Enter with no result chosen shows all results (up to 200) in the 검색 결과
  panel, which takes the center column of the tab until closed, as the 성경
  panel does in 진행; Alt Enter opens the first result at once; Ctrl Enter adds
  the chosen result to the 예배 순서 in 준비. The list's footer says "Enter 검색
  결과" and "Alt Enter 첫 곡 열기".
- The 검색 결과 panel lists each song with the lyric line it was found by
  ("제목" for a title match) and its slide count. The arrows choose, Enter or a
  click opens the song as the field would, Ctrl Enter adds it to the 예배 순서
  where the field does, and Escape or × closes the panel.

## Narrow windows (width 1280 to 1599)

The features are the same. Only the layout differs.

| Element               | Narrow window                                                                                                                                                                                                            | Source                           |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------- |
| Toolbar               | Height 40, names to the right of icons, 미디어 as an icon only, search field 280                                                                                                                                         | `Compact`, `Toolbar` README      |
| Columns               | Left 220, right 360                                                                                                                                                                                                      | `Layout` README                  |
| Media strip           | Starts closed with no saved choice; a saved open choice wins                                                                                                                                                             | `Compact`                        |
| 슬라이드 grid         | 3 columns by default                                                                                                                                                                                                     | `Compact`                        |
| Clear row             | Icons only (names in tooltips), 모두 is 1.4 times as wide                                                                                                                                                                | `Compact`, `ClearButton` README  |
| 진행 도구 tabs        | Fit complete labels from 오디오, 무대, 타이머, 메시지, 그래픽 and 매크로 to the actual panel width. Keep the selected tab visible; 더 보기 holds the others (B21).                                                       | `Compact`, `Layout` README       |
| Small previews        | A row with 64 px pictures, name and target on two lines                                                                                                                                                                  | `Compact`, `PreviewFrame` README |
| 빠른 실행 Bible field | Small fields, placeholders 책, 장, 시작절, 끝절                                                                                                                                                                          | `Compact`                        |
| 예배 순서 header      | Adds 사이드바 접기 (collapse sidebar). Clicking it collapses the left column. A button at the edge of the collapsed column expands it again (proposal). The app remembers the collapsed state per size class (proposal). | `Compact`                        |

Source: `Compact`, `Main` board guide (진행 화면 1366×768), design system README
(window sizes and layout), `Layout` README.

## Keyboard summary for 진행

Decided on 2026-10-25. The full command list, where each command works, and how
keys are changed are in 10, "Shortcut system".

| Key                                              | Action                                                                          | Basis                                                                                                     |
| ------------------------------------------------ | ------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| →, ↓, Space, Page Down                           | Next 슬라이드                                                                   | Follows ProPresenter (S1; S4 p. 70); Page Down for presentation remotes                                   |
| ←, ↑, Page Up                                    | Previous 슬라이드                                                               | Follows ProPresenter (S1); Page Up for presentation remotes                                               |
| Ctrl ↓, Ctrl ↑                                   | Select the next or previous item (다음 항목, 이전 항목)                         | No ProPresenter source found                                                                              |
| Ctrl E                                           | Open the item of the live 슬라이드 (출력 중인 항목 열기)                        | Show Triggered Presentation (S1), with a different key                                                    |
| Ctrl L                                           | Open the selected item’s song in 라이브러리 (라이브러리에서 열기)               | Uses the item shown in the 슬라이드 panel when browsing it. If there is no library song, nothing happens. |
| Ctrl T                                           | Reopen the selected Bible verse’s current cuts (절 나누기)                      | Also in 준비                                                                                              |
| Alt →, Alt ←                                     | Next or previous background in the shared media bin's playlist                  | Follows ProPresenter (Next and Previous Background, S1)                                                   |
| F1 to F7                                         | Standby, then clear all, lyrics, media, 그래픽, audio, and 메시지               | Matches the 지우기 row                                                                                    |
| Ctrl Z, Ctrl Y                                   | 실행 취소 and 다시 실행 for 진행 list edits; text fields keep their own history | Decided; never restores cleared output (03, 10)                                                           |
| Ctrl 1, Ctrl 2, Ctrl 3, Ctrl 4                   | 진행, 준비, 라이브러리, 테마                                                    | Switches workspaces in toolbar order (10).                                                                |
| None                                             | 청중 화면 and 무대 화면 output toggles                                          | Assignable in 환경설정 > 단축키 (10).                                                                     |
| Alt S, Ctrl M, Ctrl Shift C, Ctrl Shift P, Alt C | The 무대, 메시지, 타이머, and 그래픽 tabs, and the action palette               | Follows ProPresenter (S1)                                                                                 |
| Ctrl B                                           | The Bible field in 빠른 실행                                                    | Ctrl B; ProPresenter uses Ctrl Alt B (Open Bibles Mode)                                                   |
| Slide hot key (a bare letter or digit)           | Its particular source slide in the open song, first projected occurrence        | Follows ProPresenter per-slide assignment (S4 p. 58); decided; no default keys                            |
| A key set for a 테마, 그래픽, 매크로, or 타이머  | That object's command                                                           | No default keys; follows ProPresenter's Key Mappings for 그래픽 and 매크로 (S2, S3)                       |

In 준비, Ctrl Z from the 곡 tab, like everywhere, runs back the latest step of
the window. Renaming a 예배, a 템플릿 or a playlist is a step too: Ctrl Z gives
the name before, Ctrl Shift Z or Ctrl Y the new one again.

Stage and broadcast next-slide elements follow the live slide and its item, not
the item or slide being browsed in Show or Prep. Continuous navigation may
preview the first slide of the next service item when the live item ends.

On the last slide of a Bible item, the stage next-slide preview is empty even
when next-item navigation is enabled.

When a slide comes live, it uses its own transition; an absent transition cuts.

Slide transitions apply only to audience screens. Stage and broadcast slide
changes cut immediately.

On stage, an empty current or next slide without a label shows (없음); a labeled
empty slide shows its label.

With continuous item navigation enabled, previous on the first slide goes live
on the previous outputtable item's last slide, skipping section rows and empty
items. Otherwise previous stops at the first slide. A next title slide on stage
omits its English subtitle.

Previous uses the live slide position in service order even when the operator
opened another item or used a quick-run song.

On stage, the labels 전주, 간주 and 후주 follow the text in parentheses; other
labels precede it. When a prelude, interlude or outro cue is appended to song
text, it is not repeated in the top label. Empty slides show only the label.
Bible verse labels are omitted.

### Sermon

A sermon adds its title and main passage in one dialog. The title is the
dialog's first row, built like the book row under it: the same inset, a 설교
icon, the placeholder "설교 제목", large text and no box. It is one line; Enter
moves on to the book. Line breaks go in later in 준비, where the 제목 of a 설교
제목 슬라이드 takes them (its box has 여러 줄). It is one item: a 설교 제목
슬라이드, the 슬라이드 of the passage, and the same title again; editing the
title of one of them changes the other with it. The closing title and the last
슬라이드 of the passage are made with 다음 슬라이드 내용 숨기기 on (12). A title
in brackets inside a phrase, such as 다음 순서: 설교 (제목) on 무대, is on one
row: its line breaks are spaces there.

# 08. Problems and recovery

This document defines how the app shows and handles problems: a lost monitor, a
missing media file, a crashed output window, and a crash with the 출력 상태 복구
(output state recovery) dialog. It also defines notification behavior and what
must never happen during a service.

Terms: 출력 (output), 지우기 (clear), 슬라이드 (slide), 예배 순서 (service
order), 청중 화면 (main screen), 무대 화면 (stage screen), 방송 화면 (broadcast
captions), 그래픽 (prop), 메시지 (message), 매크로 (macro), 진행 도구 (show
tools). See 01.

## Problem states

A failure card that has a reason from main says it under its title, in the same
standard words for the same reason wherever it comes from:
`변경 내용을 파일에 저장할 수 없습니다.` with
`디스크 공간과 폴더 권한을 확인하십시오.` for an unwritten file;
`다른 곳에서 먼저 변경되었습니다.` with `다시 시도하십시오.` for a change made
elsewhere first; `대상을 찾을 수 없습니다.`;
`새 버전의 파일이라 바꿀 수 없습니다.`; `같은 이름이 이미 있습니다.`;
`올바르지 않은 값입니다.`; `저장을 기다리는 변경이 너무 많습니다.` and
`이전 작업이 진행 중입니다.`, each with `잠시 후 다시 시도하십시오.`. A card
whose request itself failed keeps its title alone; the cause is in the log.
Every message of the app is in 합니다체: a statement ends in `~니다`, a request
in `~하십시오` (`다시 시도하십시오.`, `16:9로 바꾸십시오.`), and a question in
`~하시겠습니까?`; never `~요`.

Live media playback failures, audio playback failures, and audio output device
failures appear in the control window's existing warning cards and the 출력
menu. They never add text to an output. A missing selected audio device shows
`오디오 출력 장치 연결 끊김` with `Windows 기본 장치로 재생 중`. A refused
device change shows `오디오 출력 장치를 변경하지 못했습니다.`.

Playback cards name the affected screen
(`청중 화면에서 미디어를 재생하지 못했습니다.`) or audio
(`오디오를 재생하지 못했습니다.`). `다시 시도` reloads only that output's
renderer, which reads the current state and playback position from main.
Problems remain available after the control window reloads; a recovered or
removed player clears its problem. One recovered player does not clear another
player's failure. Turning a screen off hides its playback warnings until it is
on again. The dedicated audio window reports `오디오 다시 시작 중` and, at the
restart limit, `오디오 다시 시작 중단` with `다시 시도`; the card clears when it
recovers.

An active theme with unavailable resources uses the same control warning cards
and output menu: `<screen> 테마 없음`, `<screen> 글꼴 없음`, or
`<screen>의 테마 미디어를 찾지 못했습니다.`. Font fallback keeps the text
readable. Recovered resources and removed elements clear their warnings; output
windows never display these labels.

Failed writes of the live recovery record show
`진행 복구 기록을 저장하지 못했습니다.`. Failed previous-version copies show
`이전 판을 저장하지 못했습니다.`, independently of whether the current edit was
saved. Each warning survives a control reload and clears after its affected
writes succeed. Copy diagnostics retain at most 100 distinct file paths. If more
files fail before recovery, the paths are discarded and one warning stays for
the rest of the app session: later successes cannot prove that every untracked
copy recovered. This does not block current edits. A successful backup clears
the launch backup warning and the manual backup warning. A Bible file that
failed to load is checked again on the next lookup, so restoring the file does
not require an app restart.

The launch window names the task that runs and, for files, settings, pictures
and screens, how many of them are done: 곡과 예배 파일 읽는 중, 설정 파일 읽는
중, 프로그램 창 만드는 중, 미디어 목록 읽는 중, 지난 예배 여는 중, 프로그램 화면
불러오는 중, 예배 순서, 설정, 미디어 목록 받는 중, 슬라이드 배경 그림 불러오는
중, 글꼴 불러오는 중, 출력 화면 그리는 중, 프로그램 첫 화면 그리는 중. Its bar
gives each task the part of the bar up to when the launches before ended it
(`launchTimes` in `app.json`), moves on through that part as time passes and
parts are done, and never passes a task that runs. The control window shows as
soon as everything is prepared; a task that takes over 15 seconds is failed and
not waited for. The log has when each task began and ended.

Unavailable monitor identity shows only `모니터 정보를 확인하지 못했습니다.` in
the status bar after the query finishes. It adds no warning card; safe output
placement continues, and a successful query clears the line.

| Problem                    | Where it shows                                                                                                                                                                                 | What keeps working                                                                                                     | How the operator fixes it                                                                 | Source                                      |
| -------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- | ------------------------------------------- |
| Output monitor lost        | Toolbar button (amber dot and icon), status bar ("무대 화면 창으로 표시 중"), amber outline on the preview frame, warning notification                                                         | The output continues in a window on the control monitor                                                                | 모니터 다시 찾기 (find monitor again), 창 보기 (show window), or reconnecting the monitor | `Problems`                                  |
| Media file missing         | Media tile, background select in the 슬라이드 panel header, 예배 순서 row, 표시 중 row                                                                                                         | The output holds a still frame                                                                                         | Clicking the tile, or 다시 연결                                                           | `Problems`, `MediaTile` README              |
| Output window crashed      | Log file. After 3 crashes in 60 seconds, a warning notification and an amber outline on the preview frame                                                                                      | The main process loads the window again; at the limit, the window shows an empty picture and retries after a cool-down | Automatic, or 다시 시도 (try again)                                                       | `docs/TECH.md` process structure, lead rule |
| Launch not complete        | Warning notification "프로그램 시작 준비를 마치지 못했습니다." with what failed and 로그 폴더 열기; the launch window names it in yellow; the log and 진단 정보 list every task with its times | The app opens without what failed                                                                                      | Open the log folder                                                                       | None                                        |
| Control window crashed     | Nothing on the outputs. After it loads again, an information card                                                                                                                              | The outputs keep their picture                                                                                         | The main process reloads the control window                                               | `docs/TECH.md`                              |
| A panel fails to draw      | That panel shows "<panel> 패널을 표시하지 못했습니다." with 다시 시도; the log has the error with its stack. Uncaught errors of the control and settings windows go to the log too             | The other panels and the outputs keep working                                                                          | 다시 시도 draws the panel again                                                           | `docs/TECH.md`                              |
| App crashed                | 출력 상태 복구 dialog at the next launch                                                                                                                                                       | Songs, services, and settings are already saved                                                                        | 복구 (restore) or 새로 시작 (start fresh)                                                 | `Recovery`                                  |
| Frame rate dropped         | Status bar text ("방송 화면 프레임 속도가 낮습니다 (41fps).")                                                                                                                                  | Output continues                                                                                                       | None in the UI. The cause needs a fix in the app.                                         | `StatusBar` README                          |
| Save failed                | Warning notification "변경 내용을 저장하지 못했습니다." (save failed) (proposal)                                                                                                               | The content stays in memory                                                                                            | 다시 시도 (try again)                                                                     | 02                                          |
| File can't be read         | Warning notification, and a log entry                                                                                                                                                          | The app skips that file and keeps running                                                                              | Fix or remove the file                                                                    | `docs/TECH.md` storage                      |
| Song of an item is missing | Warning icon on the 예배 순서 row, tooltip "곡을 찾을 수 없습니다." (song not found). The item has no 슬라이드 (proposal).                                                                     | Other items                                                                                                            | Fill the item again or delete it                                                          | Proposal                                    |

## Lost monitor

03 defines the behavior. In short:

1. The output moves into a window on the control monitor, if the screen's 연결이
   끊기면 (when disconnected) setting is 창으로 바꾸기 (switch to a window).
2. The toolbar, the status bar, and the preview frame show the problem.
3. A warning notification appears:

| Part    | Content                                                            |
| ------- | ------------------------------------------------------------------ |
| Icon    | Plug icon, amber                                                   |
| Title   | "무대 화면 모니터 연결이 끊겼습니다." (stage monitor disconnected) |
| Time    | "11:24"                                                            |
| Detail  | "모니터 3 → 창으로 표시 중" (monitor 3, showing in a window)       |
| Actions | 모니터 다시 찾기 (find monitor again), 창 보기 (show window)       |

4. When the monitor comes back, the output returns to full screen on it, and the
   card turns into the information notification "무대 화면 모니터가 다시
   연결되었습니다." (stage monitor reconnected), which closes after 6 seconds.

Source: `Problems`, `Notification` README, `ToolbarButton` README.

## Missing media file

### Detecting it

- Check that the file exists when the app loads the media list, and again when a
  file fails to play (proposal for the launch check).
- An item whose file left the media folder leaves the 미디어 list and comes back
  when the file does (02). The places that use it show the marks below; a media
  tile shows them only for an item whose file is outside the media folder.

### Showing it

| Place                                              | Appearance                                                                                                    | Tooltip                                                                                                         |
| -------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| Media tile (media strip, media view)               | Hatched frame with an amber file icon. The picture and duration are hidden.                                   | "파일을 찾을 수 없습니다: D:\예배 미디어\배경\따뜻한 빛.mp4" (file not found, with the path)                    |
| Background select in the 슬라이드 panel header     | No picture, and a 14px amber warning icon beside the select (`Select` README, missing saved reference)        | "배경 파일을 찾을 수 없습니다: 따뜻한 빛. 다른 배경을 선택하십시오." (background file not found, with its name) |
| 예배 순서 row                                      | Amber warning icon after the name                                                                             | "미디어 파일을 찾을 수 없습니다." (media file not found)                                                        |
| 슬라이드 thumbnail with an image                   | Drawn as it goes out, on its theme's background, with a 2px amber ring and an amber file icon at the top left | The path, as above                                                                                              |
| 표시 중 row and preview of a background that froze | Pause icon                                                                                                    | "배경 영상 파일을 찾을 수 없어 정지 화면으로 표시 중" (background video file not found, showing a still)        |

- A missing media file doesn't open a notification card. It shows in place
  (`Notification` README).
- Don't add text such as "파일 없음" (file missing) under a tile.

### Output

- If the file disappears while it plays, keep the last frame on the screens as a
  still. The output never turns black because of a missing background.
- If the file of a slide's own background is missing when the operator outputs
  it, the slide goes out on its theme's background, and the problem marks show.
  The screens never try a file that is missing.

### Relinking

- Clicking a missing tile, or choosing 다시 연결 in its right-click menu, opens
  a file dialog.
- The chosen file replaces the path of that media ID. Every song and item that
  uses the media ID works again.
- If that media is the current background, playback starts again from the
  beginning (proposal).

Source: `Problems`, `MediaTile` README, `SlideThumbnail` README, `ListRow`
README, `Notification` README.

## Deleting a media item that is in use

Deleting a media item removes it from the media list and from every playlist.
Its copy in the media folder (02) stays where it is, as a screen may still play
it, and goes to the Windows 휴지통 when the app closes, unless 되돌리기 brought
the item back first, as deleted songs, 예배 and 템플릿 do (05). The file it was
copied from is never touched. Other places keep the media ID, so they must say
that the media is gone and must not draw it again (decided with lint-325, from
rehearsal 4 B1).

### Deleting it

- 삭제 acts at once without a question, as every 삭제 does (11), and 실행 취소
  brings the item back with its playlist places. The places that use it keep the
  media ID and show it as gone (below).

### A use whose media is gone

- It is marked as missing media, the same way everywhere: a 그래픽 tile of a
  deleted image shows the hatched frame with the amber file icon, and its
  tooltip reads `미디어 파일을 찾을 수 없습니다.` (there is no path to name). A
  예배 순서 row and a background already do this (the table above).
- A 그래픽 whose image is gone can't be shown, and its tile says why. One that
  is already on screen can still be taken down.

### What is on output

An edit reaches the output at the next natural step; nothing on screen is
interrupted (decision of 2026-11-03). So deleting a media item changes nothing
on the screens at that moment:

- The picture on screen stays until its next step: a 그래픽 until it is taken
  down, a background until the next 슬라이드.
- At that next step it is no longer drawn. The next 슬라이드 clears a background
  that is no longer in the media list.

## Output window crash

### Restarting

- When an output window's renderer process dies (`render-process-gone`), the
  main process loads the page again in the same window, on the same target, and
  sends it the current output state. A background plays again from its current
  position (proposal).
- The target for the picture to come back is 1 second (proposal). Observation:
  qa measured about 1.2 seconds in the built app while testing output-1
  (reported to the lead, October 25, 2026).
- While the window restarts, it shows the screen's empty picture, and its
  preview shows the same picture (04). Both draw the live content again when the
  page has loaded the output state.
- Write a log entry for every crash, with the reason and the exit code that
  `render-process-gone` gives. Don't show a notification while restarts work
  (proposal).
- Output windows never show error UI of their own. On a drawing error, they keep
  the last good picture.

### A hung output window (lead rule)

- An output that is on and has drawn sends a frame rate report every second.
  After 5 seconds without one (`FRAME_SILENCE_MS`), the main process pings the
  page's main thread.
- Only a page that doesn't answer within 10 seconds (`ANSWER_LIMIT_MS`) counts
  as hung. The main process crashes its renderer on purpose, so the restart
  above reloads it and counts it toward the restart limit.
- A page that answers but draws nothing is logged and never restarted, because a
  wrong restart blanks a live output during a service.

### The restart limit (lead rule)

If the same output window dies 3 times within 60 seconds, the main process stops
the quick restarts:

1. The window stays shown, at its place and size, and shows the screen's empty
   picture: black (`output-black`) for a screen on a monitor or in a window, and
   the chroma color for the 방송 화면 capture window, which OBS keys out. The
   audience never sees the desktop, another window, or a white page. Every
   output window gets this color as its native background when it's created, so
   the window paints it even while no page is loaded.
2. The main process logs the limit at error level.
3. After a cool-down, the main process tries again: it loads the page and sends
   the current output state. The cool-down is 10 seconds before the first
   attempt and doubles after each attempt that dies again within 60 seconds, up
   to 60 seconds (10, 20, 40, 60, 60, and so on) (proposal). A short first wait
   recovers quickly from a brief cause, such as a graphics driver reset; the
   longer waits keep a crash that repeats from loading the computer or
   flickering the screen, and the attempts never stop during a service.
4. A window that runs 60 seconds without dying ends the limit: the count of
   crashes and the cool-down start over (proposal).

While the limit holds:

- The warning notification "청중 화면 출력 창을 다시 열지 못했습니다." (can't
  reopen the main screen output window) shows, with the detail "빈 화면으로 표시
  중" (showing an empty screen) and the action 다시 시도 (try again). 다시 시도
  starts an attempt at once; if it dies, the next cool-down follows (proposal).
- The screen's preview shows the same empty picture as the window (04), and its
  frame gets the amber outline, with the tooltip "출력 창을 다시 열 수 없어 빈
  화면으로 표시 중" (output window can't be reopened, showing an empty screen)
  (proposal).
- Each screen has at most one pending attempt and one attempt in progress. 다시
  시도, or turning the output on, cancels the pending cool-down and starts an
  attempt at once; while an attempt is in progress, it does nothing more.
- Turning the output off hides the window and stops the attempts. Turning it on
  again starts an attempt at once.
- When an attempt works, the warning card turns into the information card "본
  화면 출력 창이 다시 열렸습니다." (main screen output window reopened), which
  closes after 6 seconds, the amber outline goes away, and the preview draws the
  live content again (proposal).
- Each attempt, its result, and the end of the limit are logged.

Source: `docs/TECH.md` process structure, the lead's rule in
`docs/reviews/output-1.md` (round 3), `PreviewFrame` README (warning state),
`Notification` README.

## Control window crash

- If the control window's renderer process dies, the main process loads the page
  again, and the page reads its state the normal way (services, live state,
  settings). The output windows aren't affected, because the main process owns
  the output state. A clean exit isn't reloaded.
- Every window that holds a page (control, 환경설정, 곡 편집, 순서 편집, 화면
  설정) reloads the same way. A window that dies 3 times within 60 seconds is
  not loaded again, so a crash loop can't spin; the log says so.
- When the control window has loaded again, an information card "제어 창 다시
  불러옴" with the detail "출력은 그대로" shows and closes after 6 seconds.
- Changes that had already reached the main process are saved. An imported song
  that wasn't saved yet is lost.

Source: `docs/TECH.md` process structure and quality rules.

## Closing while edits are being saved

The song editor keeps up to one second of typing in the control window (05).
When the window closes or the app quits (Ctrl Q, Alt F4, or the close button),
the main process first asks the control window to save it, and nothing in the
editor can change meanwhile.

- When saving takes longer than 300 ms, a dialog shows over the main window
  (`AlertDialog`, saved icon): title "저장 중", buttons 강제로 닫기 and 다시
  시도 (primary, unavailable while saving). A normal close never shows it.
- When saving succeeds, the app closes by itself.
- When saving fails, the title becomes "변경 내용을 저장하지 못했습니다.", as
  for other save failures (02), and the app stays open. 다시 시도 saves again
  and closes when that succeeds; 강제로 닫기 closes without the unsaved edits,
  and its tooltip says so: "저장하지 못한 편집은 사라집니다.". Edits are never
  dropped unless the operator picks 강제로 닫기.
- When the control window doesn't answer within 5 seconds, the app closes
  without the dialog, because a frozen window can't draw it and must never keep
  the app from closing.
- Enter presses 다시 시도 when it is available. Esc does nothing, and the dialog
  has no close button.

Source: the app holds its window while it saves, as VS Code does; `AlertDialog`
README.

The status bar keeps its height and stays empty in normal operation. It shows
readable text only for a problem or standby.

## Crash and restart: 출력 상태 복구

### Detecting a crash

At launch, if `recovery\session.lock` still exists, the last exit was a crash
(see 02).

Output on/off changes are written to the recovery record before the switch is
published to output windows or the controls. If that write fails, the output
keeps its previous state. Commands arriving during the write keep their order;
at most 32 wait, and further commands are refused and logged. When the last
durable state has every output off, launch normally without a recovery dialog,
even if a slide or overlay was still selected.

Restoring waits for those writes before reporting success. If a restore write
fails, keep the recovery offer for retry and do not start recording the empty
session over it. A second answer is refused while a restore is in progress.

### What the app does

1. Open the last service as it was. Songs, services, and settings were saved on
   every change, so there is nothing else to recover.
2. Keep every screen output off (standby). The status bar shows "대기"
   (standby), and the toolbar output buttons show the off state. Ignore the 켤
   때 화면 출력 (output on launch) option until the operator answers.
3. Open the 출력 상태 복구 dialog at once.

### The dialog

| Part    | Content                                                                                                            |
| ------- | ------------------------------------------------------------------------------------------------------------------ |
| Icon    | History icon                                                                                                       |
| Title   | "끊긴 곳부터 이어서 하시겠습니까?" (go on from where it stopped?)                                                  |
| Detail  | "앱이 갑자기 꺼졌습니다 10월 25일 오전 11:26" (the app closed suddenly, with the time of the last recovery record) |
| Group   | "이어서 할 항목" (items to go on with), with three check rows, all checked by default                              |
| Buttons | 새로 시작 (start fresh) and 이어서 하기 (go on, primary). There is no cancel button.                               |

| Row                                        | Value example                       | Restores                                                                                     |
| ------------------------------------------ | ----------------------------------- | -------------------------------------------------------------------------------------------- |
| 화면 출력 (screen output)                  | "청중 화면, 무대 화면, 방송 화면"   | Turns on the outputs that were on.                                                           |
| 마지막 슬라이드 (last 슬라이드)            | "<song title> 2 / 9"                | The live 슬라이드 (same item and position) and its background (proposal for the background). |
| 표시 중이던 항목 (items that were showing) | "메시지 1, 그래픽 1, 무대 메시지 1" | 그래픽, 메시지 (with the display time they had left, proposal), and the stage message.       |

- Hide a row that has nothing to restore (proposal). If the record has nothing
  at all to restore, don't show the dialog, and launch normally (proposal).
- With every row unchecked, 이어서 하기 is unavailable.
- Enter is 이어서 하기. Esc is 새로 시작. The dialog has no close button, and
  clicking outside it doesn't close it.
- F1 to F6 still work while the dialog is open.
- Timers and audio aren't restored (proposal; see 02).

### After the answer

- 이어서 하기: apply the checked rows in this order: outputs on, the live
  슬라이드 and its background, then the items that were showing. Don't run
  startup 매크로 (proposal).
- 새로 시작: start with an empty output state. Apply 켤 때 화면 출력 as on a
  normal launch, and run startup 매크로 (proposal).
- Then delete the old recovery record and create a new `session.lock`.
- If the item of the last 슬라이드 no longer exists, hide the 마지막 슬라이드
  row (proposal).

Wording: decided; the earlier title 출력 내용을 복구할까요? was unclear.

Source: `Recovery`, `AlertDialog` README, `Checkbox` README, `Main` decision
"복구는 출력 상태만", product log versions 61 and 62.

## Notifications

### Where and how they show

- Cards appear at the top right, below the toolbar, as wide as the right column.
  The newest card is on top. At most three cards show. When a fourth comes, the
  oldest information card closes first.
- A new card about the same cause (the same screen or monitor) replaces the old
  card instead of stacking. For example, "disconnected" turns into
  "reconnected".
- A warning card has an amber icon and an amber bar at its left edge. A warning
  about a lasting problem (a monitor, saves that wait, a backup) stays until the
  problem is fixed or the operator closes it. A warning about one action that
  failed, such as "곡을 열지 못했습니다.", closes after 12 seconds like an
  information card, so it never keeps covering a control such as the song
  editor's 저장; the 알림 기록 keeps it (November 25 church check).
- An information card closes after 6 seconds. The timer pauses while the pointer
  or focus is on the card, and starts over when they leave.
- While a warning card shows, the right column moves down by the card height, so
  the preview stays visible. Information cards float without moving the column.
- Closing a warning card leaves the problem marks on the toolbar and status bar.
  While a screen's warning holds, the menu bar's 출력 menu lists an item for
  that screen, such as "무대 화면 문제 보기", which reopens its card; with no
  unresolved warning there is no such item. The status bar stays plain text, and
  the toolbar output button keeps its toggle and its tooltip (the StatusBar
  README allows nothing clickable).
- Cards never take focus, never make a sound, and don't close with Esc. They
  show above dialogs, and their buttons work while a dialog is open.

### 알림 기록

- A bell at the right end of the status bar opens the 알림 기록 above it at the
  right edge, like the notification center of VS Code: every notice of the
  control window since it opened, newest first, each as one row with its icon,
  title, detail line and time, divided by thin lines, with no cards. A warning
  has only its icon in amber. The list keeps the newest 100 and empties when the
  app quits.
- A notice that updates a card still open with the same cause and kind, such as
  a progress count, rewrites that card's row; any other notice, such as a lost
  monitor found again, adds a row.
- The bell shows a dot, and its name is "새 알림", while a notice came that the
  list has not shown yet. "모두 지우기" empties the list. Esc, a click outside
  it, or the bell closes it.

### Writing

- A failure title says what did not happen in one short sentence, for example
  "곡을 열지 못했습니다." Information notices also use sentences, for example
  "제어 창을 다시 불러왔습니다."
- The time is 24-hour without seconds, for example "11:24".
- On the next line, give the confirmed reason and one concrete action when
  available. Use an existing action button when it offers that action. If only
  the failed operation is known, the title can stand alone.
- Use existing app labels and 합니다체. End requests with ~하십시오. Keep
  filenames and fallback states in their existing metadata.
- Show the confirmed cause of a skipped file, waiting save, or launch backup
  failure when available. When the card names one file and counts the rest, the
  reason applies to the named file. The save card keeps its retry button and
  gives a step to free space when the disk is full. Raw paths and error text
  stay in the local log.
- Up to two action buttons, named with verbs, for example "모니터 다시 찾기" and
  "창 보기".
- Use plain language without apologies or exclamations.

### What uses notifications in version 1

| Event                                                | Kind        |
| ---------------------------------------------------- | ----------- |
| Output monitor disconnected                          | Warning     |
| Output monitor reconnected                           | Information |
| Save failed (proposal)                               | Warning     |
| A file can't be read and was skipped                 | Warning     |
| Backup location unavailable (proposal)               | Warning     |
| An output window can't be reopened (proposal)        | Warning     |
| An output window reopened after the limit (proposal) | Information |
| A dispatch that ran a 매크로 was dropped whole (01)  | Warning     |

Don't use notifications for problems of one item (they show in place) or for the
results of the operator's own actions.

When the main process drops a whole dispatch because its result would break the
live state limits (01), and that dispatch ran a 매크로 (`macro.run`), a warning
card titled "매크로를 적용하지 못했습니다." shows, with that 매크로's name as
its detail line. A dropped dispatch with no 매크로 is only logged. Nothing
changes on output: the screens keep the state from before the dispatch.

Source: `Notification` README, `Problems`, `StatusBar` README, design system
writing rules.

## What must never happen during a service

- Never show a dialog, notification, tooltip, or menu on an output window. The
  mouse pointer stays visible over outputs, and 항상 위 is a screen option that
  is off by default (03, "Rules for output windows").
- Never ask for confirmation before an action that affects the output. Never
  block F1 to F6: they work with a dialog open and with a text field focused.
- Keep fonts, icons, and media local. The temporary built-in GAE translation
  fetches requested chapters from the Korean Bible Society on an operator lookup
  or in the background when opening a service whose saved chapters are missing.
  Output uses cached chapters; successful chapters persist on disk. An
  unavailable chapter shows a passage problem with retry. Installed Bible files
  remain usable offline. The optional local AI chooser may contact only the IPv4
  loopback HTTP server and never follow a redirect. Missing or failed AI uses
  rules for that verse (04, "Local AI boundary chooser"). The remote control
  interface listens only on the IPv4 loopback address, and only while its option
  is on (13). YouTube live (14) is the only feature that uses the internet, and
  nothing else waits on it.
- Never install an update, restart the app on its own, or show an update prompt
  while any output is on. The updater defers its questions until every output is
  off, and installs only after an explicit click and clean shutdown (01, "App
  updates"). Manual live checks use nonmodal notices. Do not install on the day
  of a service or the day before.
- Never let saving, backups, imports, media analysis, or search indexing stall
  the output. Do them asynchronously or in a helper process. Don't run automatic
  backups during a service.
- Never change the output because of a workspace switch or the settings window.
  Opening a different service stops the live item and returns outputs to
  standby. In screen settings, only the test pattern, which the operator turns
  on, changes an output.
- Never let the display sleep or a screen saver start while an output is on
  (fixed; no setting, 10).
- Never lose an output because a monitor disconnects. Fall back to a window.
- Never turn an output black because a background file is missing. Hold the last
  frame.
- Never change the output without an action by the operator, except for actions
  the operator set up in advance: startup 매크로, 메시지 display times rotation,
  and media that ends.
- Never show Windows toast notifications from the app (proposal).

Source: design system principle 6, `Dialog` and `ClearButton` READMEs (F1 to F6
always work), `Screens` (항상 위), `docs/TECH.md` principles and operating
rules, product log (stability first, offline).

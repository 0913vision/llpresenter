# Plugins

A plugin is a small program the operator adds to the app, as with OBS plugins,
to reach another program (the first one: a church media server). In this version
a plugin has one thing: its own window of controls, which the operator opens
from the 도구 menu. A plugin draws nothing on the screens and runs nothing by
itself; the app works the same without any plugin.

## References

- OBS Studio: a plugin is a module in the plugins folder, installed by copying
  it there. Plugins add rows to the Tools (도구) menu that open their own
  dialogs. OBS 32 adds a Plugin Manager under Tools that lists the plugins and
  turns each one on or off. Plugin settings are described as properties (text,
  number, check box, list, button) and OBS draws them with its own controls.
- Bitfocus Companion: every connection runs in its own process; its settings
  form is drawn from the fields the module declares.
- VS Code: extensions run in a separate extension host process, so a failing
  extension does not take the editor down.

## Rules

- **Installing.** A plugin is a folder inside `plugins` in the app data folder
  (02). Copying a folder there installs it, deleting it removes it. The app
  never downloads plugins and has no store.
- **Off until turned on.** A plugin found for the first time is off. The
  operator turns it on or off in 환경설정 > 플러그인; the choice is kept by the
  plugin's id.
- **Runs apart.** Every plugin that is on runs in its own process (an Electron
  utility process) and reaches the app only through the plugin API below.
  Plugins start after launch has ended, so they never delay the outputs. The
  process is not a sandbox: like an OBS plugin, a plugin is a program the
  operator chose to trust.
- **Fails alone.** A plugin that fails to load, throws while starting, does not
  finish `activate` within 10 seconds, or exits, is stopped. Its row in 환경설정
  shows 문제 with the reason, its 도구 row is disabled with the same reason, and
  the log has one WARN line. The app does not restart it by itself; 다시 시작 on
  its row does. Outputs, 진행 and the service never wait for a plugin.
- **Checked messages.** Every message from a plugin is checked against the API
  version 1 shapes and limits. A message that fails is dropped with one WARN
  line naming the plugin and the reason.
- **Quit.** At quit every plugin gets `deactivate` and 2 seconds, then its
  process is ended.
- **Not in this version.** Plugin values on the screens, plugin actions in
  매크로, 예배 순서 rows or the remote control interface (13).

## The manifest

Each plugin folder holds `manifest.json`:

| Field         | Rule                                                                       |
| ------------- | -------------------------------------------------------------------------- |
| `id`          | Lowercase ASCII letters, digits and hyphens, 1 to 40, unique among plugins |
| `name`        | The name the app shows, 1 to 40 characters                                 |
| `version`     | 1 to 20 characters, shown as written                                       |
| `api`         | The plugin API version the plugin was written for; this version offers `1` |
| `main`        | The plugin's JavaScript file, a relative path that stays inside the folder |
| `description` | Optional, up to 200 characters, shown under the name in 환경설정           |

A folder without a readable manifest, with a field that breaks a rule, or asking
for an API version the app doesn't offer, shows as 문제 with the reason and
can't be turned on. When two folders have one id, the first by folder name is
used and the second shows "같은 ID의 플러그인이 이미 있습니다.".

## 도구 menu

A menu bar menu between 출력 and 창.

| Group | Row                                                      | Does                                                                                                            |
| ----- | -------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| 1     | `<plugin name>…`, one row per plugin that is on, by name | Opens that plugin's 조작 창. Disabled with "플러그인을 시작하는 중입니다." while it starts, or with its problem |
| 2     | 플러그인 관리…                                           | Opens 환경설정 at the 플러그인 page                                                                             |

With no plugin on, the menu has only 플러그인 관리….

## The 조작 창

- A dialog in the control window, titled with the plugin's name, with one 닫기
  button. Esc closes it. Only one 조작 창 is open at a time.
- The plugin describes the rows; the app draws them with its own controls, so
  every plugin looks like the rest of the app.

| Kind      | Shows                                       | The operator                                                |
| --------- | ------------------------------------------- | ----------------------------------------------------------- |
| `heading` | A group name                                |                                                             |
| `value`   | A label and a text the plugin keeps current | reads it                                                    |
| `text`    | A label and a text field                    | edits it; sent on Enter or on leaving the field             |
| `secret`  | A label and a password field                | types a new value; the stored value is never shown          |
| `number`  | A label and a number field (min, max, step) | edits it; sent like `text`                                  |
| `toggle`  | A label and a switch                        | switches it; sent at once                                   |
| `choice`  | A label and a select with its options       | picks one; sent at once                                     |
| `button`  | A button with its label                     | presses it; with `confirm`, the app asks 확인 or 취소 first |

- Every row has an `id` (ASCII, 1 to 40, unique in the window) and a `label` (up
  to 40 characters). Any row may carry `disabled` (a reason, shown when the
  pointer rests on it) and `note` (a short line under it, up to 200 characters).
  A window has at most 100 rows; a text is at most 500 characters.
- A pressed button stays busy until the plugin answers, at most 30 seconds, then
  shows "플러그인이 응답하지 않습니다.". An answer that is an error shows its
  message under the row.
- While the plugin starts or has a problem, the window shows that line instead
  of the rows.
- **Kept values.** `text`, `number`, `toggle`, `choice` and `secret` rows with
  `keep` are kept by the app for that plugin and handed back at the next start.
  `secret` values are encrypted with Windows' protection for this user
  (safeStorage), the same way as the YouTube sign-in (14). The app never copies
  a secret field into a plain file, its own log lines, or the panel state. The
  plugin is responsible for the text it sends to the panel or log.

## 환경설정 > 플러그인

- One row per plugin folder: the name, the version and the description, the
  state (켜짐, 꺼짐, 시작 중, or 문제 with the reason), a switch that turns it
  on or off at once, and 다시 시작 while it has a problem.
- Below the list: 플러그인 폴더 열기 (opens `plugins` in the file manager) and
  새로 고침 (reads the folder again; new plugins appear off, removed ones are
  stopped).

## Plugin API, version 1

The `main` file is a CommonJS or ES module that exports `activate(host)` (it may
return a promise) and may export `deactivate()`. `host` has:

| Member                                | Does                                                                                                    |
| ------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| `host.api`, `host.appVersion`         | `1` and the app's version                                                                               |
| `host.kept`                           | The kept values by row id, as the last run left them                                                    |
| `host.dataFolder`                     | `plugin-data/<id>` in the app data folder, made for the plugin's own files                              |
| `host.panel.set(rows)`                | Replaces the rows of the 조작 창                                                                        |
| `host.panel.update(id, patch)`        | Changes one row (`label`, `text`, `value`, `options`, `disabled`, `note`)                               |
| `host.on('action', handler)`          | A button press `{id}` or a sent value `{id, value}`; the handler's result or thrown error is the answer |
| `host.on('open' \| 'close', handler)` | The 조작 창 opened or closed                                                                            |
| `host.log.info/warn/error(text)`      | One line in the app's log, marked with the plugin's id, up to 500 characters                            |

The app's log writes INFO when a plugin starts and stops, with its id and
version, and WARN for every failure above.

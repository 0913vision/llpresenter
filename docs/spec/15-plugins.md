# Plugins

[플러그인 개발 가이드](../plugins/README.md)

A plugin is a small program the operator adds to the app, as with OBS plugins,
to reach another program (the first one: a church media server). The operator
opens its 조작 창 from the 플러그인 menu. A plugin can also run without a
window. Plugins do not draw on the screens. The app works the same without any
plugin.

## References

- OBS Studio: a plugin is a module in the plugins folder, installed by copying
  it there. Plugins add rows to the 플러그인 (Plugins) menu that open their own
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
  shows 문제 with the reason, its 플러그인 row is disabled with the same reason,
  and the log has one WARN line. The app does not restart it by itself; 다시
  시작 on its row does. Outputs, 진행 and the service never wait for a plugin.
- **Checked messages.** Every message from a plugin is checked against the API
  version 2 shapes and limits. A message that fails is dropped with one WARN
  line naming the plugin and the reason.
- **Quit.** At quit every plugin gets `deactivate` and 2 seconds, then its
  process is ended.
- **Not in this version.** Plugin values on the screens, plugin actions in
  매크로, 예배 순서 rows or the remote control interface (13).

## The manifest

Each plugin folder holds `manifest.json`:

| Field         | Rule                                                                                                                             |
| ------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| `id`          | Lowercase ASCII letters, digits and hyphens, 1 to 40, unique among plugins. The app reserves `host`.                             |
| `name`        | The name the app shows, 1 to 40 characters                                                                                       |
| `version`     | 1 to 20 characters, shown as written                                                                                             |
| `api`         | `2`                                                                                                                              |
| `ui`          | Optional. `page` is an HTML path inside the folder. `width` is 320 to 1200 and `height` is 200 to 900, both in whole CSS pixels. |
| `main`        | The plugin's JavaScript file, a relative path that stays inside the folder                                                       |
| `description` | Optional, up to 200 characters, shown under the name in 환경설정                                                                 |

A folder without a readable manifest, with a field that breaks a rule, or asking
for an API version the app doesn't offer, shows as 문제 with the reason and
can't be turned on. When two folders have one id, the first by folder name is
used and the second shows "같은 ID의 플러그인이 이미 있습니다.".

## 플러그인 menu

A menu bar menu between 출력 and 창.

| Group | Row                                                      | Does                                                                                        |
| ----- | -------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| 1     | `<plugin name>…`, one row per plugin that is on, by name | Opens that plugin's 조작 창. Disabled while it starts, has a problem, or provides no window |
| 2     | 플러그인 관리…                                           | Opens 환경설정 at the 플러그인 page                                                         |

With no plugin on, the menu has only 플러그인 관리….

## The 조작 창

- The control window opens one dialog at a time. Its title is the plugin's name.
  닫기 and Esc close it. An enabled plugin without `ui` has a disabled menu row
  with the reason "조작 창이 없는 플러그인입니다.".
- The plugin draws the contents with the HTML, CSS, and JavaScript in its own
  folder. The dialog uses the declared page size. Its body scrolls when the
  dialog would exceed the control window.
- The app serves the files at `llp-plugin://<plugin id>/<path>`. Each path must
  stay in the plugin's folder after resolving links. A content security policy
  limits the page to its own scripts, styles, images, and fonts, data images,
  and the two host files below. The page runs in a sandboxed frame without app
  access. It exchanges data with its plugin process, which handles any network
  requests.
- To use the app's colors, fonts, and spacing, load
  `llp-plugin://host/theme.css`. It provides the current app design tokens as
  CSS variables.
- While the plugin starts or has a problem, the dialog shows its state and
  reason. When the process restarts successfully, the page loads again.

## 환경설정 > 플러그인

- One row per plugin folder: the name, the version and the description, the
  state (켜짐, 꺼짐, 시작 중, or 문제 with the reason), a switch that turns it
  on or off at once, and 다시 시작 while it has a problem.
- Below the list: 플러그인 폴더 열기 (opens `plugins` in the file manager) and
  새로 고침 (reads the folder again; new plugins appear off, removed ones are
  stopped).

## Plugin API, version 2

The `main` file is a CommonJS or ES module that exports `activate(host)`. It may
export `deactivate()`. Both may return promises.

| Member                                                       | Does                                                                                     |
| ------------------------------------------------------------ | ---------------------------------------------------------------------------------------- |
| `host.api`, `host.appVersion`                                | `2` and the app's version                                                                |
| `host.dataFolder`                                            | `plugin-data/<id>` in the app data folder. The plugin may store its plain settings here. |
| `host.ui.post(data)`                                         | Sends data to the open page. If no page is open, the message is dropped.                 |
| `host.on('ui', handler)`                                     | Calls the handler with data sent by the page.                                            |
| `host.on('open', handler)`, `host.on('close', handler)`      | Calls the handler when the page is ready or the dialog closes.                           |
| `host.secrets.get(name)`                                     | Resolves to the secret string or `undefined` if absent.                                  |
| `host.secrets.set(name, value)`, `host.secrets.delete(name)` | Resolves when the encrypted store has saved the change.                                  |
| `host.log.info/warn/error(text)`                             | Writes a line marked with the plugin's id, up to 500 characters.                         |

A secret name is 1 to 40 visible ASCII characters. A secret value is a string up
to 4 KiB in UTF-8. The app stores up to 100 secrets per plugin, encrypted with
safeStorage in `plugin-data/<id>/secrets.dat`. Secret operations reject on
failure. The app never shows or logs secret storage data. The plugin chooses
what it sends to its own page and log.

A page can load `llp-plugin://host/plugin-ui.js` as a script. The script
provides `LoveLightPlugin.send(data)` and `LoveLightPlugin.onMessage(handler)`.
The latter returns a function that unsubscribes the handler. The page and the
app exchange `postMessage` envelopes `{llp: 2, data}`, with JSON data nested at
most 64 levels. The app checks the source window and drops malformed or excess
messages. Each direction allows 50 messages per second, up to 64 KiB per
envelope as UTF-8 JSON.

The app's log writes INFO when a plugin starts and stops, with its id and
version, and WARN for the failures and dropped messages above.

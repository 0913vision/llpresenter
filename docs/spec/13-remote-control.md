# Remote control

A Stream Deck plugin, and later the app's plugins, run the app through a local
HTTP interface. It offers what the keys offer, lists what a button can pick, and
streams the state a button shows. It changes nothing on disk.

## References

- ProPresenter 7.9 and later: an HTTP API on one network port (OpenAPI,
  `/v1/...`), mostly `GET` triggers, and `POST /v1/status/updates`, one chunked
  stream of every endpoint a client subscribes to. Its own Stream Deck plugin
  offers next and previous slide, clears, macros, props, looks, messages, audio,
  stage layouts, and recording and streaming.
- Bitfocus Companion modules: actions, feedbacks (a button's look follows the
  device's state), variables (text on buttons), and presets.
- Elgato Stream Deck SDK: a plugin draws each key at run time (`setImage`, 144 ×
  144 px, SVG preferred) and should update a key when its state changes.

## Rules

- **Off until turned on.** The interface runs only while its 환경설정 option is
  on; the option is off in a new install. Turning it off closes the port and
  every open stream at once.
- **This computer only.** The server listens on the IPv4 loopback address
  (`127.0.0.1`) and nowhere else. The port is a 환경설정 value, 52301 by
  default, from 1024 to 65535. A port that is taken shows a problem in the
  notification area and leaves the interface off; the app keeps running.
- **Browser isolation.** The `Host` header must be `127.0.0.1:<port>` or
  `localhost:<port>`, and any `Origin` header is refused. Requests that fail
  either rule receive 403 `forbidden`.
- **What a key can do, nothing more.** A request runs the same command a key or
  menu row runs, through the same path, with the same reasons for refusing. The
  interface never edits, deletes, imports, or saves anything, and never opens a
  window or a dialog.
- **Who asked.** Every request names its client in the `X-LLP-Client` header
  (for example `streamdeck`). The log writes one INFO line per request that
  changes something, with the client, the route, and the outcome; a refusal is
  INFO too, a malformed request WARN.
- **Answers.** Every answer is JSON: `{"ok": true, ...}` or
  `{"ok": false, "error": {"code": ..., "message": ...}}` with the HTTP status
  below. Messages are Korean sentences in 합니다체, the same reasons the app
  shows.

| Status | Code          | When                                                            |
| ------ | ------------- | --------------------------------------------------------------- |
| 200    | none          | Done, or the list or state asked for                            |
| 400    | `bad-request` | A malformed path, body, or value                                |
| 403    | `forbidden`   | The Host or Origin header is not allowed                        |
| 404    | `unknown`     | No such command, item, macro, 그래픽, timer, message, or screen |
| 409    | `unavailable` | The command can't run now; the message says why                 |
| 503    | `not-ready`   | The control window isn't ready yet (launch, reload)             |

## Routes

All routes start with `/v1`.

| Route                                                                             | Does                                                                                  |
| --------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| `GET /v1/version`                                                                 | App name and version, and the interface version (1)                                   |
| `GET /v1/commands`                                                                | The commands a button can run: id, Korean name, group                                 |
| `POST /v1/commands/{id}`                                                          | Runs the command as its key would in 진행                                             |
| `GET /v1/service`                                                                 | The open 예배's items: id, title, kind, and which one is live                         |
| `POST /v1/service/items/{id}/show`                                                | Shows the item's first 슬라이드, or slide `n` with `{"slide": n}` (from 1)            |
| `GET /v1/macros`, `POST /v1/macros/{id}/run`                                      | 매크로 with name and color; runs one                                                  |
| `GET /v1/props`, `POST /v1/props/{id}/toggle`                                     | 그래픽; turns one on or off                                                           |
| `GET /v1/timers`, `POST /v1/timers/{id}/{op}`                                     | Timers; `op` is `start`, `pause`, or `reset` (시작, 일시 정지, 처음으로)              |
| `GET /v1/messages`, `POST /v1/messages/{id}/show`, `POST /v1/messages/{id}/clear` | 메시지                                                                                |
| `PUT /v1/stage/message`, `DELETE /v1/stage/message`                               | Sends `{"text": ...}` to 무대, or takes it off                                        |
| `POST /v1/audio/{op}`                                                             | `op` is `toggle`, `next`, or `previous`                                               |
| `POST /v1/clear/{layer}`                                                          | `layer` is `all`, `slide`, `media`, `prop`, `audio`, or `message`, as the 지우기 keys |
| `GET /v1/screens`, `PUT /v1/screens/{id}`                                         | 청중, 무대, 방송 with their on state; `{"on": true}` turns one on                     |
| `GET /v1/status`                                                                  | The state below                                                                       |
| `GET /v1/status/updates`                                                          | The state as a stream (below)                                                         |

`GET /v1/commands` lists the commands of the shortcut table whose place is the
whole window or 진행, without the window and app commands (종료, 최소화,
환경설정, 업데이트 확인, and the like).

## State

`GET /v1/status` answers the state a button shows:

- the live item (id, title) and 슬라이드 (number, count), and the next
  슬라이드's first line;
- each screen (id, name, on);
- each layer that a 지우기 clears, and whether something shows on it;
- each running or paused timer (id, name, the time it shows);
- the 그래픽 that show, the 메시지 that show, and the 무대 message;
- audio: playing or not, and the title.

`GET /v1/status/updates` keeps the connection open as `text/event-stream`. It
sends the whole state at once, then again after each change, at most ten times a
second, and a comment line every 15 seconds while nothing changes. A client that
falls behind gets the newest state, never a queue of old ones.

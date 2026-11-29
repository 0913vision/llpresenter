# YouTube live

The app creates the YouTube live broadcast of a 예배, fills its title and
description from the 예배, sets who can see it, starts and ends it, and shows
its state. OBS still sends the picture and sound, started and stopped by hand as
before; the app never starts or stops OBS.

## References

- OBS Studio 27.1 and later, "YouTube 방송 설정" (Manage Broadcast): 새 방송
  생성 or 기존 방송 선택; 제목, 설명, 공개 범위 (공개, 일부 공개, 비공개),
  카테고리, 미리보기 (thumbnail), 아동용 영상인가요?; 추가 설정: 지연 시간
  (기본, 짧음, 매우 짧음), 자동 시작 사용, 자동 중단 사용, DVR 사용; 나중을 위해
  예약하기; 방송 생성, 방송 생성 후 생방송 시작하기. The app uses these Korean
  names.
- The church's broadcast tool builds the title as
  `[LIVE] 설교 제목 | 본문 | 설교자 | 2026.11.29 | 사랑의빛교회 주일예배` and
  the description from the songs, the sermon, and the closing song; on Friday
  the description says the video turns 일부 공개 after the first prayer of 통성
  기도.
- YouTube Live Streaming API v3: `liveBroadcasts` (insert, update, bind,
  transition to `testing`, `live`, `complete`), `liveStreams` (the stream a key
  feeds and its health), `thumbnails.set`. OAuth 2.0 for installed apps with a
  loopback redirect.

## Account

- **Sign-in.** 환경설정 holds the Google OAuth client of the church's own Google
  Cloud project (client ID and secret, typed in once) and a 로그인 button.
  Signing in opens the system browser at Google's page; the app listens on a
  loopback port for the answer and keeps the refresh token. The secret and the
  token are stored encrypted by Windows for the signed-in Windows user, never in
  a settings file, a log, or a message. 로그아웃 forgets both.
- **The stream.** After sign-in the app lists the channel's streams (the stream
  keys) by name and the operator picks the one OBS sends to. A new broadcast is
  bound to it, so OBS keeps its key.
- **Internet.** This is the app's only feature that uses the internet. It never
  blocks anything else: without a connection the YouTube rows show the problem
  and the rest of the app runs as before.

## Templates

- Each 템플릿 has a 방송 제목 and a 방송 설명 with variables in braces, and a
  공개 범위 and the other OBS fields as its defaults. The title and description
  start empty, and the operator writes their own wording. The app offers the
  variables for insertion and never selects text based on a 예배 name. Any
  Friday notice or closing section is text written in that template.
- `{날짜}` is today's local date when the template is filled, formatted as
  `2026.11.29`. It is not a field of the 예배: one 예배 file can be reused each
  week. The filling snapshot carries the current date supplied at fill time.
- The remaining variables come from the open 예배: `{예배}` (the 예배 name),
  `{설교 제목}`, `{본문}` (as the broadcast tool writes passages: the book once
  per book, the chapter once per chapter, joined with commas), `{설교자}`,
  `{찬양 목록}` (numbered, hymns as `제목 (새찬송가 N장)`), `{마지막 찬양}`. A
  variable with nothing to fill stays visible as the variable, so a missing
  value is seen before the broadcast is made.

## Use

- **Before the service.** In the 예배's 유튜브 방송 rows the operator sees the
  filled title and description, can edit them for this 예배, and presses 방송
  생성. The app creates the broadcast with the 템플릿's settings, binds it to
  the picked stream, and shows its link.
- **During the service.** The rows show the broadcast's state (준비, 테스트,
  라이브, 종료) and the stream's health (좋음, 보통, 나쁨, 신호 없음). 방송 시작
  takes the broadcast live when OBS is sending; with 자동 시작 사용 it goes live
  by itself when OBS starts. 방송 중단 ends it after a question, as OBS asks,
  because an ended broadcast can't continue; a Stream Deck button needs a second
  press within 3 seconds instead. The 공개 범위 and the title can be changed
  while it is live.
- **Buttons.** The remote control interface (13) offers 방송 생성, 방송 시작,
  방송 중단, and 공개 범위 for the Stream Deck.
- Every call to YouTube writes one INFO line (what, the broadcast id, the
  outcome) and a refusal shows YouTube's reason in Korean where the app knows
  it.

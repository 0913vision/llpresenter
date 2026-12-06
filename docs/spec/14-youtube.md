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
- **The stream.** After sign-in the app shows the channel's streams (the stream
  keys) by name as soon as their list arrives. It then scans up to 10 pages of
  50 broadcasts and appends at most 10 distinct additional streams, newest
  broadcast first. Each appears as `자동 생성된 키 (M월 D일 방송)` using the
  latest broadcast date in Korea time, or `자동 생성된 키` if no date is
  available. The app reuses the recent lookup for 10 minutes, repeats it on 새로
  고침, and clears it on 로그아웃. The channel's regular streams stay available
  if the additional lookup fails. The app requests stream metadata and saves the
  selected stream ID with its display name. The operator picks the stream OBS
  sends to. The app asks YouTube to bind a new broadcast to that stream and
  reports a refusal in Korean. YouTube limits a non-reusable stream to one
  broadcast.
- **Internet.** This is the app's only feature that uses the internet. It never
  blocks anything else: without a connection the YouTube rows show the problem
  and the rest of the app runs as before.

## Templates

- Each 예배 can store its own 방송 제목, 방송 설명, and 카톡 문구 with variables
  in braces, and a 공개 범위 default. A reused 예배 keeps the same template text
  between broadcasts. Saving the 예배 as a 템플릿 copies those settings, and
  creating a 예배 from a 템플릿 copies them into the new file. All three text
  fields start empty, and the operator writes their own wording, including any
  speaker name or notice. The app offers variables for insertion.
- `{날짜}` is today's local date when the template is filled, formatted as
  `2026.11.29`. `{월 일}` formats the same date as `11월 29일`, with no zero
  padding. The date is not a field of the 예배: one 예배 file can be reused each
  week. The filling snapshot carries the current date supplied at fill time.
- `{방송 링크}` gives the YouTube link shown in 방송 링크. It fills with an
  empty value before the broadcast is created.
- The remaining variables come from the open 예배: `{예배}` (the 예배 name),
  `{설교 제목}`, `{본문}` (as the broadcast tool writes passages: the book once
  per book, the chapter once per chapter, joined with commas), `{찬양 목록}`,
  and `{마지막 찬양}`. A variable with nothing to fill stays visible as the
  variable, so a missing value is seen before the broadcast is made.
- `{설교 제목}` uses the first available sermon title as it appears in the 예배
  순서. The text from the 제목 box takes precedence over the saved item name,
  and line breaks become spaces.
- `{찬양 목록}` numbers the songs before the first sermon or Bible passage in
  the 예배 순서. If the title repeats, the list keeps its first occurrence. An
  order with neither kind of item uses all its songs. Hymns are shown as
  `제목 (새찬송가 N장)`.
- `{마지막 찬양}` uses the last song after the first sermon or Bible passage.
  The variable stays visible if the order has neither kind of item or no song
  follows it. Both song variables use item position regardless of section name.
- `{<section>.*}` lists the distinct song titles in a named 구역, in order and
  in the same format as `{찬양 목록}`. `{<section>.<n>}` gives the song at
  zero-based position `n`, in the same format as `{마지막 찬양}`. Each song item
  counts for the index, including repeats. The 구역 ends at the next header. The
  name matches exactly after trimming surrounding whitespace. If several headers
  match, the first one is used. A missing section, empty list, or out-of-range
  index leaves the variable visible in the preview.

## Use

- **Before the service.** The 유튜브 tab follows 매크로 in 진행 도구. The
  operator edits the open 예배's title, description, and KakaoTalk templates and
  visibility default. A variable picker inserts into each field. A read-only
  preview under the field shows the filled text. 템플릿 저장 saves the edits to
  the 예배. 방송 생성 also saves edits before sending the filled text. The app
  uses the broadcast defaults in 환경설정, binds the broadcast to the picked
  stream, and shows its short link (`https://youtu.be/<id>`, the form YouTube
  Studio shares) with 링크 복사. The category and the thumbnail are set after
  the broadcast is bound; when YouTube refuses either, the broadcast stays and
  the tab says which of them did not reach YouTube. When an account or stream is
  missing, the tab shows its status and 자세히 보기.
- **During the service.** The tab shows the broadcast's state (준비, 테스트,
  라이브, 종료) and the stream's health (좋음, 보통, 나쁨, 신호 없음). 방송 시작
  takes the broadcast live when OBS is sending, through 테스트 first when the
  broadcast keeps a preview (YouTube's default and its rule); with 자동 시작
  사용 it goes live by itself when OBS starts. 방송 중단 ends it after a
  question, as OBS asks, because an ended broadcast can't continue; a Stream
  Deck button needs a second press within 3 seconds instead. The 공개 범위 and
  the title can be changed while it is live. 카톡 공지 복사 is enabled when the
  broadcast link is available. It copies the filled 카톡 문구, or just the link
  if the template is empty.
- **Action feedback.** Broadcast action buttons show a pressed state, then a
  disabled progress indicator during the request. The 상태 row follows the
  broadcast lifecycle, and a status line confirms success or shows the reason
  for failure. The two copy buttons keep their width and show 복사했습니다 for
  1.5 seconds on success.
- **Settings.** 자세히 보기 opens the 유튜브 page in 환경설정. Before presenting
  the page, the app reads the account, broadcast defaults, and available stream
  and category lists. It shows the Google OAuth client ID and masked secret
  entry while signed out. After sign-in it shows the channel and stream selector
  and loads the stream list. The page offers 키 복사 and 서버 주소 복사 after
  새로 고침 for the selected stream, including automatically generated streams.
  Each button fetches its value on demand and copies it to the system clipboard
  for pasting into OBS. The app never displays, stores, or logs the key, and the
  key and address never cross IPC. The page also holds the broadcast defaults
  (category, made for kids, latency, auto-start, auto-stop, DVR, and thumbnail).
  Changes take effect as they are made. YouTube supplies the category names in
  Korean, from the list YouTube Studio offers (YouTube's US list; the Korean
  list leaves out 비영리/사회운동). The category selector is disabled when
  signed out or offline. Both selectors show their saved names while the lists
  are unavailable, or an empty value when no name is saved.
- **Service templates in settings.** The 유튜브 page also edits the open 예배's
  broadcast templates and shows their previews. The variable pickers offer both
  forms for 구역 with at least one song, in service order.
- **Buttons.** The remote control interface (13) offers 방송 생성, 방송 시작,
  방송 중단, and 공개 범위 for the Stream Deck.
- Every call to YouTube writes one INFO line (what, the broadcast id, the
  outcome) and a refusal shows YouTube's reason in Korean where the app knows
  it.

# LoveLight Presenter

LoveLight Presenter는 예배 중에 가사, 성경 구절, 광고를 여러 화면에 띄우는
Windows용 프로그램입니다. Electron으로 만들고 있으며 `main` 브랜치에서 처음부터
다시 만들고 있습니다. 2024년 코드는 `legacy-2024` 태그로 남겨 두었고
참고용으로만 봅니다. 기능을 늘리는 것보다 예배 중에 멈추지 않는 것을 먼저
챙깁니다.

- 기능 명세: [`docs/spec/`](docs/spec/)
- [플러그인 개발 가이드](docs/plugins/README.md)
- 디자인 시스템: [`design/`](design/)
- 기술 구성과 품질 기준: [`docs/TECH.md`](docs/TECH.md)
- 기여 방법: [`CONTRIBUTING.md`](CONTRIBUTING.md)

## Windows 설치

이 저장소의
[배포 페이지](https://github.com/0913vision/llpresenter/releases)에서
`LoveLightPresenter-Setup-<버전>.exe`를 다운로드해 실행하고 설치 폴더를
선택합니다. 바탕 화면과 시작 메뉴에 LoveLight Presenter 바로 가기가 생깁니다.
프로그램을 제거해도 앱 데이터, 라이브러리, 백업은 그대로 남습니다. 설치 파일에는
따로 준비하는 성경 본문과 선택 사항인 AI 모델이 들어 있지 않습니다. 앱 아이콘은
`build/`에 있는 교회 로고로 만들었습니다.

처음 실행하기 전에
[KoPub 공식 페이지](https://www.kopus.org/biz-electronic-font2/)에서 주일 테마
글꼴(KoPub)을 설치합니다.

## 업데이트

설치한 프로그램은 시작한 뒤에 새 버전이 있는지 확인합니다. 직접 확인하려면
[도움말] > [업데이트 확인]을 선택합니다. [설치]를 클릭해야 설치가 시작되고, 모든
출력이 꺼질 때까지 기다린 뒤에 진행됩니다. [나중에]를 선택하면 프로그램을 끌
때에도 설치하지 않습니다. 업데이트는 예배와 예배 사이에 설치하고, 새 버전으로
리허설을 한 뒤에 사용합니다.

## 개발

```bash
npm ci
npm run dev
```

개발 서버 포트와 앱 데이터 폴더를 바꾸려면 `LLP_DEV_PORT`와 `LLP_USER_DATA`를
설정합니다.

`npm ci`는 `postinstall`에서 Electron의 `install-electron`을 실행합니다.
Electron 44부터는 설치할 때 실행 파일을 받지 않는데, electron-vite에는 그 파일이
필요하기 때문입니다. 파일이 이미 있으면 다운로드를 건너뜁니다.

# Wave Vector Hybrid Synth

브라우저에서 연주할 수 있는 신디사이저입니다. 웨이브·벡터 시퀀스, 샘플 레이어, 드럼 패드, MIDI 건반 연결을 제공합니다.

[GitHub Pages에서 열기](https://kimyounggaur.github.io/synthesizer-soundfont-/)

## 로컬 개발

Node.js 22.12 이상 LTS 버전에서 실행합니다.

```sh
npm ci
npm run dev
```

개발 서버 주소는 `http://localhost:5173/synthesizer-soundfont-/`입니다. 첫 건반 입력 또는 Test Tone 버튼을 누르면 브라우저가 오디오를 활성화합니다.

```sh
npm run typecheck
npx playwright install chromium
npm test
npm run build
```

`main`에 반영된 코드는 GitHub Actions에서 테스트하고 `dist/`를 GitHub Pages에 올립니다. 브랜치 루트에서 직접 서비스하는 경우에는 `npm run build:pages-fallback`으로 루트 정적 파일을 갱신합니다. Vercel에서는 사이트 루트에 맞춰 빌드합니다.

배포된 앱을 연결 상태에서 한 번 열면 브라우저가 화면과 기본 사운드뱅크를 저장합니다. 지원되는 브라우저에서는 홈 화면이나 데스크톱에 설치할 수 있습니다.

Inter와 JetBrains Mono 글꼴의 SIL Open Font License 고지는 빌드의 `assets/font-licenses/`에 포함됩니다.

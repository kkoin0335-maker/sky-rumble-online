# Sky Rumble 온라인

링크만 있으면 누구나 들어와서 같이 할 수 있는 Sky Rumble입니다.
서버(server.js)가 게임 페이지를 보여 주고, 플레이어끼리 움직임을 전달해 줍니다.

## 파일

| 파일 | 하는 일 |
|---|---|
| `server.js` | 게임 페이지를 보여 주고, 플레이어 사이 메시지를 전달하는 서버 |
| `public/index.html` | 실제로 접속하면 보이는 게임 (아래 두 파일을 합친 것) |
| `src/game.html` | 게임 본체 (Claude 아티팩트 버전과 같음) |
| `src/net.js` | 게임이 이 서버로 접속하게 해 주는 연결 코드 |
| `build.js` | `src/` 두 파일을 합쳐 `public/index.html`을 만듦 |
| `render.yaml` | Render에 올릴 때 쓰는 설정 |

## 인터넷에 올리기 (무료, Render 기준)

### 1. GitHub에 파일 올리기
1. https://github.com 에 가입하고 로그인합니다.
2. 오른쪽 위 **+** → **New repository** → 이름(예: `sky-rumble`) 입력 → **Create repository**.
3. 만들어진 페이지에서 **uploading an existing file** 을 누릅니다.
4. 압축을 푼 폴더 **안의 파일과 폴더를 전부** 끌어다 놓습니다. (`public`, `src` 폴더 포함)
5. 아래 **Commit changes** 를 누릅니다.

### 2. Render에서 서버 켜기
1. https://render.com 에 GitHub 계정으로 가입합니다.
2. **New +** → **Web Service** → 방금 만든 저장소를 고릅니다.
3. 설정을 이렇게 맞춥니다.
   - Runtime(Language): **Node**
   - Build Command: `npm install`
   - Start Command: `node server.js`
   - Instance Type: **Free**
4. **Create Web Service** 를 누르고 몇 분 기다리면 `https://sky-rumble-xxxx.onrender.com` 같은 주소가 생깁니다.
5. 이 주소를 친구에게 보내면 끝입니다.

(대신 **New +** → **Blueprint** 를 고르면 `render.yaml` 설정이 자동으로 들어갑니다.)

### 무료 요금제에서 알아 둘 것
- 15분 동안 아무도 접속하지 않으면 서버가 잠듭니다. 다음에 처음 들어오는 사람은 **1분쯤** 기다려야 해요.
- 누군가 게임을 켜 두고 있으면 잠들지 않습니다.
- 서버가 잠들거나 다시 시작되면 서버 순위 기록은 사라집니다.

## 게임을 고쳤을 때
- 가장 쉬운 방법: 새 `public/index.html` 을 GitHub 저장소에 다시 올리면(같은 이름으로 덮어쓰기) Render가 알아서 다시 배포합니다.
- 아티팩트 버전 게임 파일로 바꾸려면: `src/game.html` 을 바꾸고 `node build.js` 를 실행한 뒤 `public/index.html` 을 올립니다.

## 내 컴퓨터에서 먼저 해 보기
1. https://nodejs.org 에서 Node.js(LTS)를 설치합니다.
2. 이 폴더에서 터미널을 열고:
   ```
   npm install
   npm start
   ```
3. 브라우저에서 http://localhost:3000 을 엽니다. 창을 두 개 열면 혼자서도 멀티플레이를 시험할 수 있어요.

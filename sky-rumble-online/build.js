// 게임 파일(src/game.html)에 온라인 연결 코드(src/net.js)를 넣어 public/index.html을 만듭니다.
// 게임을 고쳤으면: src/game.html 을 바꾸고 `node build.js` 를 실행하세요.
const fs = require('fs');
const path = require('path');
const game = fs.readFileSync(path.join(__dirname, 'src', 'game.html'), 'utf8');
const net = fs.readFileSync(path.join(__dirname, 'src', 'net.js'), 'utf8');
const mark = '<script src="https://cdnjs.cloudflare.com/ajax/libs/three.js/r128/three.min.js"></script>';
if (!game.includes(mark)) throw new Error('three.js 스크립트 줄을 찾지 못했어요');
const out = game.replace(mark, mark + '\n<script>\n' + net + '\n</script>');
fs.mkdirSync(path.join(__dirname, 'public'), { recursive: true });
fs.writeFileSync(path.join(__dirname, 'public', 'index.html'), out);
console.log('public/index.html 만들었어요 (' + out.length + '자)');

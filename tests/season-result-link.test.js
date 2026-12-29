// ログイン画面から2026年の結果ページへ行けることのテスト (node --test tests/season-result-link.test.js)
//
// 年度の既定値は、翌年のデータができると翌年に変わる。確定した結果が見えなくならないよう、
// 年度の選択に関係なく常に出る静的なリンクにしてある。
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');

const read = (...parts) => fs.readFileSync(path.join(__dirname, '..', ...parts), 'utf8');
const app = read('index.html');
const loginScreen = app.slice(app.indexOf('id="login-screen"'), app.indexOf('id="main-screen"'));
const page = read('docs', 'season_2026', 'index.html');

test('ログイン画面に、2026年の結果ページへのリンクが1つある', () => {
    const links = loginScreen.match(/<a [^>]*href="results\/2026\/"[^>]*>[^<]*<\/a>/g) || [];
    assert.equal(links.length, 1);
    assert.match(links[0], /2026年の結果/);
});

test('リンクの見た目がスタイルにあり、古いスタイルが使われないよう版の番号が変わっている', () => {
    assert.match(read('styles.css'), /\.season-result-link\s*\{/);
    assert.doesNotMatch(app, /styles\.css\?v=20260306/);
});

test('結果ページに、アプリの数字が違って見える理由と、同じになる条件が書いてある', () => {
    assert.match(page, /7月からの値をアプリで固定するまで[^<]*1月のハンディキャップ[^<]*このページと同じ数字になります/);
});

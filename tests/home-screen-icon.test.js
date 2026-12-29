// スマホのホーム画面に置いたときのアイコンと、戻るリンクのテスト (node --test tests/home-screen-icon.test.js)
//
// iPhone で「ウェブアプリとして開く」にするとアドレスバーも戻るボタンも出ない。
// 結果ページから戻れなくなるため、ページの中に戻るリンクが要る。
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');

const ROOT = path.join(__dirname, '..');
const read = (...parts) => fs.readFileSync(path.join(ROOT, ...parts), 'utf8');
const app = read('index.html');
const resultPage = read('docs', 'season_2026', 'index.html');
const APP_URL = 'http://score-manage-micros.s3-website-ap-northeast-1.amazonaws.com/';

// PNG の先頭にある大きさと色の種類 (2 = 透明なし) を読む
const readPngHeader = (file) => {
    const png = fs.readFileSync(path.join(ROOT, file));
    assert.equal(png.toString('latin1', 1, 4), 'PNG', `${file} は PNG`);
    return { width: png.readUInt32BE(16), height: png.readUInt32BE(20), colorType: png[25] };
};
const findLinkHref = (rel) => app.match(new RegExp(`<link rel="${rel}"[^>]*href="([^"?]+)`))?.[1];

test('iPhone 用のアイコンが 180px の正方形で、透明な部分が無い', () => {
    const href = findLinkHref('apple-touch-icon');
    assert.equal(href, 'apple-touch-icon.png');
    assert.deepEqual(readPngHeader(href), { width: 180, height: 180, colorType: 2 });
});

test('ブラウザのタブと Android 用のアイコンが 192px の正方形', () => {
    const { width, height } = readPngHeader(findLinkHref('icon'));
    assert.deepEqual([width, height], [192, 192]);
});

test('マニフェストのアイコンは実物の大きさと同じで、Android で全面に出る指定がある', () => {
    const manifest = JSON.parse(read(findLinkHref('manifest')));
    manifest.icons.forEach(({ src, sizes }) => {
        const { width, height } = readPngHeader(src);
        assert.equal(`${width}x${height}`, sizes);
    });
    assert.ok(manifest.icons.some(({ purpose }) => /maskable/.test(purpose)));
    assert.equal(manifest.start_url, './');
    assert.equal(manifest.short_name, '渡邉杯');
});

// Android では6文字だと切れる (「正本杯スコア」は「正本杯スコ…」になった)
test('ホーム画面に出る名前が、iPhone と Android で同じ', () => {
    ['apple-mobile-web-app-title', 'application-name'].forEach((name) => {
        assert.ok(app.includes(`<meta name="${name}" content="渡邉杯">`), name);
    });
});

test('結果ページの上と下に、アプリへ戻るリンクがある', () => {
    const links = resultPage.match(/<a class="back" href="[^"]*">[^<]*<\/a>/g) || [];
    assert.equal(links.length, 2);
    links.forEach((link) => {
        assert.ok(link.includes(`href="${APP_URL}"`));
        assert.match(link, /スコアアプリへ戻る/);
    });
    assert.ok(resultPage.indexOf(links[0]) < resultPage.indexOf('<h1>'));
});

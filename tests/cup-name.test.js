// 年度ごとのカップ名のテスト (node --test tests/cup-name.test.js)
//
// 正本杯は2026年まで、2027年は渡邉杯 (2026年の結果、カップ名の権利は渡邉さん)。
// データがまだ無い年度には、サーバーが「正本杯」を入れて返すため、アプリ側で読み替える。
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const read = (file) => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');

// stored: 保存されている年度のデータ。無い年度は、サーバーと同じく「正本杯」の空データを返す
function loadApp(stored = {}) {
    const elements = {};
    const pick = (key) => (elements[key] = elements[key] || { textContent: '' });
    const context = {
        console: { log() {}, warn() {}, error() {} },
        localStorage: { getItem: () => null, setItem() {} },
        fetch: async (url) => {
            const year = Number(new URL(url).searchParams.get('year'));
            return { ok: true, json: async () => stored[year] || { year, rounds: [], cupName: '正本杯' } };
        },
        document: { title: '', addEventListener() {}, getElementById: pick, querySelector: pick },
        window: {},
    };
    vm.createContext(context);
    vm.runInContext(`${read('app.js')}
        globalThis.__app = {
            fetchYearData, getEmptyYearData, updateCupName,
            show: (year, data) => { appState.currentYear = year; appState.yearData = data ? { [year]: data } : {}; updateCupName(); },
        };`, context);
    return { app: context.__app, elements, document: context.document };
}

test('2027年のデータがまだ無いとき、カップ名は渡邉杯になる', async () => {
    const { app } = loadApp();
    assert.equal((await app.fetchYearData(2027)).cupName, '渡邉杯');
    assert.equal(app.getEmptyYearData(2027).cupName, '渡邉杯');
});

test('スコアだけ先に保存されて「正本杯」が入った2027年のデータも、渡邉杯になる', async () => {
    const rounds = [{ date: '2027-01-10', course: 'サカワ', scores: {} }];
    const { app } = loadApp({ 2027: { year: 2027, rounds, cupName: '正本杯' } });
    const data = await app.fetchYearData(2027);
    assert.equal(data.cupName, '渡邉杯');
    assert.equal(data.rounds.length, 1);
});

test('2026年までのカップ名と、画面で決めたカップ名は変わらない', async () => {
    const { app } = loadApp({
        2025: { year: 2025, rounds: [], cupName: '松本杯' },
        2026: { year: 2026, rounds: [], cupName: '正本杯' },
        2027: { year: 2027, rounds: [], cupName: '渡邉カップ' },
    });
    assert.equal((await app.fetchYearData(2025)).cupName, '松本杯');
    assert.equal((await app.fetchYearData(2026)).cupName, '正本杯');
    assert.equal((await app.fetchYearData(2027)).cupName, '渡邉カップ');
    assert.equal(app.getEmptyYearData(2026).cupName, '正本杯');
});

test('見出しとタブの名前は、選んだ年度のカップ名になる', () => {
    const { app, elements, document } = loadApp();
    app.show(2027);
    assert.equal(elements['.login-container h1'].textContent, '渡邉杯');
    assert.equal(elements['cup-title'].textContent, '2027渡邉杯');
    assert.equal(document.title, '渡邉杯 ゴルフスコア管理');
    // 2026年は「正本 杯」と空白入りで登録されている
    app.show(2026, { cupName: '正本 杯' });
    assert.equal(elements['.login-container h1'].textContent, '正本杯');
});

test('読み込みが終わる前に、違う年度のカップ名が出ない', () => {
    assert.match(read('index.html'), /<h1>&nbsp;<\/h1>\s*<h2>ゴルフスコア管理<\/h2>/);
});

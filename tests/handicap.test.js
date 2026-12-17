// ハンディキャップの適用ルールのテスト (node --test tests/handicap.test.js)
//
// 2026-10-15 に、1月に「ハンディキャップを更新」で固定した値が順位に使われず、
// 毎回計算し直した値が使われていた不具合が見つかった。その再発を防ぐためのテスト。
// app.js はブラウザ用のスクリプトなので、DOM を最小限に差し替えて vm で読み込む。
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

// 2026-10-15 時点の本番データの写し。期待値 (16.8 / 14.9 など) はこのデータでの値
const SNAP = path.join(__dirname, 'fixtures');

function loadApp(file) {
    const tbodies = {};
    const context = {
        console: { log() {}, warn() {}, error() {} },
        localStorage: { getItem: () => null, setItem() {} },
        fetch: async () => { throw new Error('no network in test'); },
        document: {
            addEventListener() {},
            getElementById: () => null,
            querySelector: (sel) => (tbodies[sel] = tbodies[sel] || { innerHTML: '' }),
            querySelectorAll: () => [],
        },
        window: {},
    };
    vm.createContext(context);
    const code = fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
    vm.runInContext(`${code}
        globalThis.__app = {
            setState: (s) => { appState = Object.assign(appState, s); },
            getAppliedHandicap: typeof getAppliedHandicap === 'function' ? getAppliedHandicap : undefined,
            calculateHandicapIndex,
            updateOverallRanking,
            updateDashboardRanking,
        };`, context);
    return { app: context.__app, tbodies };
}

function snapshotState() {
    const read = (f) => JSON.parse(fs.readFileSync(path.join(SNAP, f), 'utf8'));
    return {
        config: read('config.json'),
        yearData: { 2025: read('data-2025.json'), 2026: read('data-2026.json') },
        currentYear: 2026,
    };
}

function rankingNames(html) {
    return [...html.matchAll(/<td>\d+<\/td>\s*<td>([^<]+)<\/td>/g)].map((m) => m[1]);
}

for (const file of ['app.js', 'kondo/app.js']) {
    test(`${file}: 固定日があれば、固定したハンディキャップを使う`, () => {
        const { app } = loadApp(file);
        assert.equal(typeof app.getAppliedHandicap, 'function', 'getAppliedHandicap が無い');
        const state = snapshotState();
        app.setState(state);
        // 渡邉さん: 1月の固定値 16.8、今日まで計算すると 14.9
        assert.equal(app.calculateHandicapIndex('渡邉').index, 14.9);
        assert.equal(app.getAppliedHandicap('渡邉'), 16.8);
    });

    test(`${file}: 一度も固定していなければ、計算した値を使う`, () => {
        const { app } = loadApp(file);
        const state = snapshotState();
        delete state.config.handicapUpdatedAt;
        app.setState(state);
        assert.equal(app.getAppliedHandicap('渡邉'), 14.9);
    });

    test(`${file}: 固定値の無いメンバーは、計算した値を使う`, () => {
        const { app } = loadApp(file);
        const state = snapshotState();
        delete state.config.handicaps['比企'];
        app.setState(state);
        assert.equal(app.getAppliedHandicap('比企'), 35.0);
    });
}

test('app.js: ネット順位は固定したハンディキャップで並ぶ (ルールどおり 4位 内藤・5位 渡邉・6位 正本)', () => {
    const { app, tbodies } = loadApp('app.js');
    const state = snapshotState();
    app.setState(state);
    app.updateOverallRanking(state.yearData[2026].rounds, true, 'overall-ranking-net');
    const names = rankingNames(tbodies['#overall-ranking-net tbody'].innerHTML);
    assert.deepEqual(names, ['比企', '近藤', '松本', '内藤', '渡邉', '正本']);
});

for (const file of ['app.js', 'kondo/app.js']) {
    test(`${file}: 固定値が 0 でも固定値として使う (0 は上級者の正しい値になりうるため)`, () => {
        const { app } = loadApp(file);
        const state = snapshotState();
        state.config.handicaps['渡邉'] = 0;
        app.setState(state);
        assert.equal(app.getAppliedHandicap('渡邉'), 0);
    });

    test(`${file}: ダッシュボードの順位も固定値で計算する (近藤さん: 91.3 - 固定 19.0 = 72.3)`, () => {
        const { app, tbodies } = loadApp(file);
        const state = snapshotState();
        app.setState(state);
        app.updateDashboardRanking(state.yearData[2026].rounds);
        const html = tbodies['#dashboard-overall-ranking tbody'].innerHTML;
        assert.match(html, /近藤[\s\S]*?72\.3/);
        assert.doesNotMatch(html, /74\.4/);
    });
}

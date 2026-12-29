// ハンディキャップを年度ごとに分けて持つことのテスト (node --test tests/handicap-by-year.test.js)
//
// 以前は固定値が全年度で1組だけだったため、翌年の1月に更新すると、
// 確定した前の年の順位まで変わる作りだった (2026-12-29 に分けると決定)。
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const FIXTURES = path.join(__dirname, 'fixtures');
const FILES = ['app.js', 'kondo/app.js'];
const JANUARY_2026 = { 松本: 17, 正本: 21.2, 渡邉: 16.8, 近藤: 19, 比企: 40.6, 内藤: 25 };

// now: アプリから見た現在の日時。answer: 確認の画面での答え
// saved: 保存先にある設定 (ほかの人が先に保存した状態を作る)。省くと手元と同じ。null なら読み込みに失敗する
// savedYears: 保存先にある年度のデータ。省いた年度は手元と同じ。null の年度は読み込みに失敗する。canSave: 保存が通るか
function loadApp(file, { now = '2027-01-05T03:00:00Z', answer = true, saved, savedYears = {}, canSave = true } = {}) {
    const elements = {};
    const element = () => ({ innerHTML: '', textContent: '', disabled: false });
    const seen = { posts: [], alerts: [], confirms: [] };
    const context = {
        NOW: now,
        console: { log() {}, warn() {}, error() {} },
        localStorage: { getItem: () => null, setItem() {} },
        confirm: (message) => { seen.confirms.push(message); return answer; },
        alert: (message) => { seen.alerts.push(message); },
        fetch: async (url, options = {}) => {
            if (options.method === 'POST') seen.posts.push({ url, body: JSON.parse(options.body) });
            if (options.method === 'POST') return { ok: canSave, text: async () => '' };
            const year = new URL(url).searchParams.get('year');
            const mine = context.__app.getState();
            const inYear = year in savedYears ? savedYears[year] : mine.yearData[year];
            const inConfig = saved === undefined ? mine.config : saved;
            const body = year ? inYear : inConfig;
            return { ok: Boolean(body), json: async () => JSON.parse(JSON.stringify(body)), text: async () => '' };
        },
        FileReader: class {
            readAsText(text) { seen.imported = this.onload({ target: { result: text } }); }
        },
        document: {
            addEventListener() {},
            getElementById: (id) => (elements[id] = elements[id] || element()),
            querySelector: (selector) => (elements[selector] = elements[selector] || element()),
            querySelectorAll: () => [],
        },
        window: {},
    };
    vm.createContext(context);
    vm.runInContext(`{
        const RealDate = Date;
        Date = class extends RealDate {
            constructor(...args) { if (args.length) { super(...args); } else { super(NOW); } }
            static now() { return new RealDate(NOW).getTime(); }
        };
    }`, context);
    vm.runInContext(`${fs.readFileSync(path.join(__dirname, '..', file), 'utf8')}
        globalThis.__app = {
            setState: (s) => { appState = Object.assign(appState, s); },
            getConfig: () => appState.config,
            getState: () => appState,
            getAppliedHandicap, calculateHandicapIndex, updateAndSaveHandicaps,
            updateHandicapView, showHandicapDetail, saveConfig, importData, USERS,
            getNetScores: typeof getNetScores === 'function' ? getNetScores : undefined,
            updateOverallRanking, updateDashboardRanking, updateLoginStats,
        };`, context);
    return { app: context.__app, elements, seen };
}

// 本番の写し (固定値は全年度で1組、2026-01-09 に固定) に、2027年度のラウンドを足した状態
function stateIn2027(currentYear = 2027) {
    const read = (name) => JSON.parse(fs.readFileSync(path.join(FIXTURES, name), 'utf8'));
    const score = (value) => ({ score: value, putt: 36, parOn: 20 });
    const rounds = ['2027-01-10', '2027-01-17', '2027-01-24'].map((date) => ({
        date, course: 'サカワ', scores: { 渡邉: score(75), 近藤: score(76), 松本: score(77) },
    }));
    return {
        config: read('config.json'),
        yearData: { 2025: read('data-2025.json'), 2026: read('data-2026.json'), 2027: { year: 2027, rounds } },
        currentYear,
    };
}

const plain = (value) => JSON.parse(JSON.stringify(value));

for (const file of FILES) {
    test(`${file}: 2026年に固定した値は、2026年の順位だけに使う`, () => {
        const { app } = loadApp(file);
        const state = stateIn2027();
        state.config.handicaps['近藤'] = 5; // 計算値 (2025年度までで 19.0) と区別できる値にする
        app.setState(state);
        assert.equal(app.getAppliedHandicap('近藤', 2026), 5);
        assert.equal(app.getAppliedHandicap('近藤', 2025), 19);
        assert.equal(app.getAppliedHandicap('近藤', 2027), app.calculateHandicapIndex('近藤', 2027).index);
    });

    test(`${file}: 年度を指定しなければ、表示中の年度の値を使う`, () => {
        const { app } = loadApp(file);
        app.setState(stateIn2027(2026));
        assert.equal(app.getAppliedHandicap('近藤'), 19);
        app.setState({ currentYear: 2027 });
        assert.equal(app.getAppliedHandicap('近藤'), app.calculateHandicapIndex('近藤', 2027).index);
    });

    test(`${file}: 前の年度の計算値に、後の年度のスコアを混ぜない`, () => {
        const { app } = loadApp(file);
        const { 2027: added, ...until2026 } = stateIn2027().yearData;
        app.setState({ ...stateIn2027(), yearData: until2026 });
        const before = app.calculateHandicapIndex('近藤', 2026).index;
        app.setState({ yearData: { ...until2026, 2027: added } });
        assert.equal(app.calculateHandicapIndex('近藤', 2026).index, before);
        assert.notEqual(app.calculateHandicapIndex('近藤', 2027).index, before);
    });

    test(`${file}: 更新ボタンは表示中の年度の値だけを保存し、前の年度の値と設定を残す`, async () => {
        const { app, seen } = loadApp(file);
        const state = stateIn2027();
        const original = plain(state.config);
        app.setState(state);
        const expected = Object.fromEntries([...app.USERS].map((u) => [u, app.calculateHandicapIndex(u, 2027).index]));
        await app.updateAndSaveHandicaps();

        assert.equal(seen.posts.length, 1);
        assert.match(seen.posts[0].url, /action=config/);
        const { handicapsByYear, ...rest } = seen.posts[0].body;
        assert.deepEqual(rest, original);
        assert.deepEqual(handicapsByYear, { 2027: { values: expected, fixedAt: '2027-01-05T03:00:00.000Z' } });
        assert.match(seen.confirms[0], /2027年/);
        assert.equal(app.getAppliedHandicap('近藤', 2026), 19);
        assert.equal(app.getAppliedHandicap('近藤', 2027), expected['近藤']);
    });

    test(`${file}: 翌年に更新しても、それまでの年度の固定値が残る`, async () => {
        const { app } = loadApp(file, { now: '2028-01-05T03:00:00Z' });
        const state = stateIn2027(2028);
        state.config.handicapsByYear = { 2027: { values: { 近藤: 12.3 }, fixedAt: '2027-01-05T03:00:00.000Z' } };
        state.yearData[2028] = { year: 2028, rounds: [] };
        app.setState(state);
        await app.updateAndSaveHandicaps();
        assert.deepEqual(Object.keys(app.getConfig().handicapsByYear), ['2027', '2028']);
        assert.equal(app.getAppliedHandicap('近藤', 2027), 12.3);
        assert.equal(app.getAppliedHandicap('近藤', 2026), 19);
    });

    test(`${file}: 6月に更新すると、7月からの回に使う値だけが決まり、6月までの回は1月の値のまま`, async () => {
        const { app, seen } = loadApp(file, { now: '2026-06-30T03:00:00Z' });
        app.setState(stateIn2027(2026));
        const expected = app.calculateHandicapIndex('近藤', 2026, '2026-07-01').index;
        await app.updateAndSaveHandicaps();
        assert.equal(app.getAppliedHandicap('近藤', 2026), 19);
        assert.equal(app.getAppliedHandicap('近藤', 2026, true), expected);
        assert.notEqual(expected, 19);
        assert.equal(app.getAppliedHandicap('近藤', 2025, true), 19);
        assert.deepEqual(Object.keys(seen.posts[0].body.handicapsByYear[2026]), ['fromJuly']);
    });

    test(`${file}: 6月の更新を忘れて年末に押しても、6月に押したときと同じ値になる`, async () => {
        const valuesAt = async (now) => {
            const { app, seen } = loadApp(file, { now });
            app.setState(stateIn2027(2026));
            await app.updateAndSaveHandicaps();
            return seen.posts[0].body.handicapsByYear[2026].fromJuly.values;
        };
        assert.deepEqual(await valuesAt('2026-12-31T03:00:00Z'), await valuesAt('2026-06-30T03:00:00Z'));
    });

    test(`${file}: 7月1日からの回に新しい値を使い、6月30日までの回には1月の値を使う`, () => {
        const { app } = loadApp(file);
        const state = stateIn2027();
        state.config.handicapsByYear = {
            2027: { values: { 近藤: 10 }, fixedAt: '2027-01-05T00:00:00.000Z', fromJuly: { values: { 近藤: 7 }, fixedAt: '2027-06-28T00:00:00.000Z' } },
        };
        app.setState(state);
        const on = (date) => ({ date, scores: { 近藤: { score: 90 } } });
        const net = app.getNetScores('近藤', [on('2027-01-10'), on('2027-06-30'), on('2027-07-01'), on('2028-01-01')]);
        assert.deepEqual(plain(net), [80, 80, 83, 83]);
    });

    test(`${file}: 片方しか固定していなければ、その値を1年を通して使う`, () => {
        const { app } = loadApp(file);
        const state = stateIn2027();
        state.config.handicapsByYear = { 2027: { fromJuly: { values: { 近藤: 7 }, fixedAt: '2027-06-28T00:00:00.000Z' } } };
        app.setState(state);
        assert.deepEqual([app.getAppliedHandicap('近藤', 2027), app.getAppliedHandicap('近藤', 2027, true)], [7, 7]);
        assert.deepEqual([app.getAppliedHandicap('近藤', 2026), app.getAppliedHandicap('近藤', 2026, true)], [19, 19]);
    });

    test(`${file}: 1月の値と7月からの値を、別々の画面から固定しても両方残る`, async () => {
        const first = { values: { 近藤: 10 }, fixedAt: '2027-01-05T00:00:00.000Z' };
        const fromJuly = { values: { 近藤: 7 }, fixedAt: '2027-06-28T00:00:00.000Z' };
        const { app, seen } = loadApp(file, { saved: { handicapsByYear: { 2027: first } } });
        const state = stateIn2027();
        state.config.handicapsByYear = { 2027: { fromJuly } };
        app.setState(state);
        await app.saveConfig();
        assert.deepEqual(seen.posts[0].body.handicapsByYear, { 2027: { ...first, fromJuly } });

        const reverse = loadApp(file, { saved: { handicapsByYear: { 2027: { fromJuly } } } });
        reverse.app.setState({ ...stateIn2027(), config: { ...state.config, handicapsByYear: { 2027: first } } });
        await reverse.app.saveConfig();
        assert.deepEqual(reverse.seen.posts[0].body.handicapsByYear, { 2027: { ...first, fromJuly } });
    });

    test(`${file}: 終わった年度は更新できない`, async () => {
        const { app, elements, seen } = loadApp(file);
        app.setState(stateIn2027(2026));
        app.updateHandicapView();
        assert.equal(elements['update-handicap-btn'].disabled, true);
        await app.updateAndSaveHandicaps();
        assert.equal(seen.posts.length, 0);
        assert.equal(app.getAppliedHandicap('近藤', 2026), 19);
    });

    test(`${file}: 確認で「いいえ」なら何も変えない`, async () => {
        const { app, seen } = loadApp(file, { answer: false });
        app.setState(stateIn2027());
        await app.updateAndSaveHandicaps();
        assert.equal(seen.posts.length, 0);
        assert.equal(app.getConfig().handicapsByYear, undefined);
    });

    test(`${file}: 開いたままの古い画面から設定を保存しても、ほかの人が固定した年度の値が消えない`, async () => {
        const saved = { handicapsByYear: { 2027: { values: { 近藤: 12.3 }, fixedAt: '2027-01-05T00:00:00.000Z' } } };
        const { app, seen } = loadApp(file, { saved });
        const state = stateIn2027();
        state.config.courseNames = ['追加したコース'];
        app.setState(state);
        assert.equal(await app.saveConfig(), true);
        assert.deepEqual(seen.posts[0].body.handicapsByYear, saved.handicapsByYear);
        assert.deepEqual(seen.posts[0].body.courseNames, ['追加したコース']);
        assert.equal(app.getAppliedHandicap('近藤', 2027), 12.3);
    });

    test(`${file}: 同じ年度の値が両方にあれば、後から固定した方を残す`, async () => {
        const at = (value, fixedAt) => ({ values: { 近藤: value }, fixedAt });
        const saved = { handicapsByYear: { 2027: at(1, '2027-06-30T00:00:00.000Z'), 2028: at(2, '2028-01-05T00:00:00.000Z') } };
        const { app, seen } = loadApp(file, { saved });
        const state = stateIn2027();
        state.config.handicapsByYear = { 2027: at(3, '2027-01-05T00:00:00.000Z'), 2028: at(4, '2028-06-30T00:00:00.000Z') };
        app.setState(state);
        await app.saveConfig();
        const kept = seen.posts[0].body.handicapsByYear;
        assert.deepEqual([kept[2027].values['近藤'], kept[2028].values['近藤']], [1, 4]);
    });

    for (const [when, options] of [['保存', { canSave: false }], ['保存の前の読み直し', { saved: null }]]) {
        test(`${file}: ${when}に失敗したら、更新したと言わず、元の値に戻す`, async () => {
            const { app, seen } = loadApp(file, options);
            const state = stateIn2027();
            app.setState(state);
            await app.updateAndSaveHandicaps();
            assert.equal(seen.alerts.length, 1);
            assert.match(seen.alerts[0], /失敗/);
            assert.equal(app.getConfig().handicapsByYear, undefined);
        });
    }

    test(`${file}: 確認で、どの回に使う値かと、固定済みの値を置き換えることを伝える`, async () => {
        const ask = async (now, handicapsByYear) => {
            const { app, seen } = loadApp(file, { now, answer: false });
            const state = stateIn2027();
            state.config.handicapsByYear = handicapsByYear;
            app.setState(state);
            await app.updateAndSaveHandicaps();
            return seen.confirms[0];
        };
        const fixed = { values: { 近藤: 10 }, fixedAt: '2027-01-05T00:00:00.000Z' };
        const both = { ...fixed, fromJuly: { values: { 近藤: 7 }, fixedAt: '2027-06-28T00:00:00.000Z' } };
        assert.doesNotMatch(await ask('2027-01-05T03:00:00Z', {}), /注意|7月からの回に使うハンディキャップを/);
        assert.match(await ask('2027-01-20T03:00:00Z', { 2027: fixed }), /注意】今は 2027\/1\/5 に固定した値/);
        const june = await ask('2027-06-28T03:00:00Z', { 2027: fixed });
        assert.match(june, /7月からの回に使うハンディキャップを更新/);
        assert.match(june, /6月までの回に使う値と、ほかの年度の順位は変わりません/);
        assert.doesNotMatch(june, /注意/);
        assert.match(await ask('2027-07-02T03:00:00Z', { 2027: both }), /注意】今は 2027\/6\/28 に固定した値/);
    });

    test(`${file}: 開いたままの画面から更新しても、ほかの人が後から入れたスコアと固定値を使う`, async () => {
        const state = stateIn2027();
        const score = { score: 72, putt: 30, parOn: 50 };
        const added = [...state.yearData[2027].rounds, { date: '2027-06-20', course: 'サカワ', scores: { 近藤: score, 渡邉: score, 松本: score } }];
        const others = { ...state.config, handicapsByYear: { 2027: { fromJuly: { values: { 近藤: 1 }, fixedAt: '2027-06-27T00:00:00.000Z' } } } };
        const options = { now: '2027-06-28T03:00:00Z', saved: others, savedYears: { 2027: { year: 2027, rounds: added } } };
        const { app, seen } = loadApp(file, options);
        app.setState(state);
        const stale = app.calculateHandicapIndex('近藤', 2027, '2027-07-01').index;
        await app.updateAndSaveHandicaps();
        assert.match(seen.confirms[0], /注意】今は 2027\/6\/27 に固定した値/);
        const fresh = app.calculateHandicapIndex('近藤', 2027, '2027-07-01').index;
        assert.notEqual(fresh, stale);
        assert.equal(seen.posts[0].body.handicapsByYear[2027].fromJuly.values['近藤'], fresh);
    });

    test(`${file}: どれかの年度のスコアを読み直せなければ、更新を中止する`, async () => {
        const { app, seen } = loadApp(file, { savedYears: { 2026: null } });
        app.setState(stateIn2027());
        await app.updateAndSaveHandicaps();
        assert.equal(seen.posts.length + seen.confirms.length, 0);
        assert.match(seen.alerts[0], /失敗/);
    });

    test(`${file}: 5月31日までは1月の値、6月1日からは7月からの値を固定する`, async () => {
        const keysAt = async (now) => {
            const { app, seen } = loadApp(file, { now });
            app.setState(stateIn2027());
            await app.updateAndSaveHandicaps();
            return Object.keys(seen.posts[0].body.handicapsByYear[2027]);
        };
        assert.deepEqual(await keysAt(new Date(2027, 4, 31, 23, 59).toISOString()), ['values', 'fixedAt']);
        assert.deepEqual(await keysAt(new Date(2027, 5, 1, 0, 0).toISOString()), ['fromJuly']);
    });

    test(`${file}: 7月からの値の計算に、6月30日の回は入れ、7月1日の回は入れない`, async () => {
        const { app, seen } = loadApp(file, { now: '2027-12-01T03:00:00Z' });
        // 82 は 72 を10打超えているので 10 × 0.96 = 9.6。6/30 が抜けると3回に届かず 0、7/1 の 72 が混ざると 7.2 になる
        const rounds = [['2027-02-01', 82], ['2027-04-01', 82], ['2027-06-30', 82], ['2027-07-01', 72]]
            .map(([date, value]) => ({ date, course: 'サカワ', scores: { 近藤: { score: value } } }));
        app.setState({ ...stateIn2027(), yearData: { 2027: { year: 2027, rounds } } });
        await app.updateAndSaveHandicaps();
        assert.equal(seen.posts[0].body.handicapsByYear[2027].fromJuly.values['近藤'], 9.6);
    });

    test(`${file}: どちらも固定していない年度を6月以降に更新すると、1年を通して使うと伝える`, () => {
        const { app, elements } = loadApp(file, { now: '2027-06-10T03:00:00Z' });
        app.setState(stateIn2027());
        app.updateHandicapView();
        assert.match(elements['handicap-list'].innerHTML, /1年を通して使う値として固定されます/);
    });

    test(`${file}: 旧形式のファイルを取り込んでも、固定したハンディキャップは変わらない`, async () => {
        const { app, seen } = loadApp(file);
        const state = stateIn2027();
        app.setState(state);
        const old = { years: { 2024: { rounds: [] } }, handicaps: { 近藤: 0 } };
        app.importData({ target: { files: [JSON.stringify(old)] } });
        await seen.imported;
        assert.ok(seen.posts.length > 0, '年度のデータは保存される');
        assert.equal(seen.posts.some((p) => /action=config/.test(p.url)), false);
        assert.equal(app.getAppliedHandicap('近藤', 2026), 19);
    });

    test(`${file}: 画面に、どの年度のどんな値かを出す`, () => {
        const { app, elements } = loadApp(file);
        app.setState(stateIn2027(2027));
        app.updateHandicapView();
        assert.match(elements['handicap-list'].innerHTML, /2027年のハンディキャップは、まだ固定していません/);
        assert.equal(elements['update-handicap-btn'].disabled, false);
        assert.match(elements['update-handicap-btn'].textContent, /2027年/);
        app.showHandicapDetail('近藤');
        assert.match(elements['handicap-detail'].innerHTML, /6月までの回に使う値（計算値）/);

        app.setState({ currentYear: 2026 });
        app.updateHandicapView();
        assert.match(elements['handicap-list'].innerHTML, /2026年の順位には、2026\/1\/9 に固定した値/);
        app.showHandicapDetail('近藤');
        assert.match(elements['handicap-detail'].innerHTML, /6月までの回に使う値（固定値）/);
    });

    test(`${file}: 7月からの値を固定する前と後で、画面の説明が変わる`, async () => {
        const { app, elements } = loadApp(file, { now: '2027-07-02T03:00:00Z' });
        const state = stateIn2027();
        state.config.handicapsByYear = { 2027: { values: { 近藤: 10 }, fixedAt: '2027-01-05T00:00:00.000Z' } };
        app.setState(state);
        app.updateHandicapView();
        assert.match(elements['handicap-list'].innerHTML, /7月からの回に使う値は、まだ固定していません/);
        assert.match(elements['update-handicap-btn'].textContent, /2027年7月から/);
        await app.updateAndSaveHandicaps();
        assert.match(elements['handicap-list'].innerHTML, /6月までの回は 2027\/1\/5 に固定した値、7月からの回は 2027\/7\/2 に固定した値/);
    });
}

test('app.js: 2025年の順位に使う値は、分ける前 (全年度に1月の固定値を当てていた) と6人とも同じ', () => {
    const { app } = loadApp('app.js');
    app.setState(stateIn2027());
    const values = Object.fromEntries([...app.USERS].map((u) => [u, app.getAppliedHandicap(u, 2025)]));
    assert.deepEqual(values, JANUARY_2026);
});

test('app.js: 2026年を年末に更新すると、3つの順位とも結果ページの正式な平均と同じになる', async () => {
    const { app, elements } = loadApp('app.js', { now: '2026-12-29T03:00:00Z' });
    const dir = path.join(__dirname, '..', 'docs', 'season_2026');
    const read = (name) => JSON.parse(fs.readFileSync(path.join(dir, name), 'utf8'));
    const official = read('stats_2026.json').official.map((r) => [r.user, r.text]);
    const yearData = { 2025: read('snapshot/data-2025.json'), 2026: read('snapshot/data-2026.json') };
    app.setState({ config: read('snapshot/config.json'), yearData, currentYear: 2026 });
    const rows = (html) => [...html.matchAll(/<td>\d+<\/td>\s*<td>([^<]+)<\/td>\s*<td>([\d.]+)<\/td>/g)].map((m) => [m[1], m[2]]);

    app.updateOverallRanking(yearData[2026].rounds, true, 'overall-ranking-net');
    assert.deepEqual(rows(elements['#overall-ranking-net tbody'].innerHTML)[0], ['比企', '66.4']);

    await app.updateAndSaveHandicaps();
    app.updateOverallRanking(yearData[2026].rounds, true, 'overall-ranking-net');
    app.updateDashboardRanking(yearData[2026].rounds);
    app.updateLoginStats();
    assert.deepEqual(rows(elements['#overall-ranking-net tbody'].innerHTML), official);
    assert.deepEqual(rows(elements['#dashboard-overall-ranking tbody'].innerHTML), official);
    const login = [...elements['login-ranking-list'].innerHTML.matchAll(/rank-name">([^<]+)さん<\/span><span class="login-rank-avg">([\d.]+)/g)];
    assert.deepEqual(login.map((m) => [m[1], m[2]]), official);
});

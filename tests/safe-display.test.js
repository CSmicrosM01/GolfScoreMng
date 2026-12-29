// 保存先から届いた文字を、ただの文字として表示することと、
// 保存を断られたときの動きのテスト (node --test tests/safe-display.test.js)
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.join(__dirname, '..');
const FILES = ['app.js', 'kondo/app.js'];
const MARK = `"'><img src=x onerror=alert(1)>&`;
const SAFE = '&quot;&#39;&gt;&lt;img src=x onerror=alert(1)&gt;&amp;';
const plain = (value) => JSON.parse(JSON.stringify(value));

// save: 保存への返事 { status, error }。server: 保存先にある年度データと設定
function loadApp(file, { save = { status: 200 }, server = {} } = {}) {
    const elements = {};
    const seen = { posts: [], alerts: [] };
    const element = () => ({
        innerHTML: '', textContent: '', value: '', dataset: {},
        classList: { add() {}, remove() {}, toggle() {} },
        hasAttribute: () => false, setAttribute() {}, addEventListener() {}, querySelectorAll: () => [],
    });
    const find = (key) => (elements[key] = elements[key] || element());
    // 絞り込みの初期値は、実際の画面と同じ「すべて」にする
    ['filter-user', 'filter-course'].forEach((id) => { find(id).value = 'all'; });
    const context = {
        URL, console: { log() {}, warn() {}, error() {} },
        localStorage: { getItem: () => null, setItem() {} },
        confirm: () => true,
        alert: (message) => { seen.alerts.push(message); },
        fetch: async (url, options = {}) => {
            if (options.method === 'POST') {
                seen.posts.push(JSON.parse(options.body));
                if (save.status === 0) throw new Error('つながらない');
                return { ok: save.status === 200, status: save.status, json: async () => ({ error: save.error }), text: async () => '' };
            }
            const { searchParams } = new URL(url);
            const body = searchParams.get('action') === 'years' ? { years: server.years } : server[searchParams.get('year') || 'config'];
            return { ok: Boolean(body), status: body ? 200 : 500, json: async () => plain(body), text: async () => '' };
        },
        document: {
            addEventListener() {}, title: '',
            getElementById: find, querySelector: find, querySelectorAll: () => [],
        },
        window: {},
        FileReader: class {
            readAsText(data) { seen.imported = this.onload({ target: { result: JSON.stringify(data) } }); }
        },
    };
    vm.createContext(context);
    vm.runInContext(`${fs.readFileSync(path.join(ROOT, file), 'utf8')}
        globalThis.__app = {
            setState: (s) => { appState = Object.assign(appState, s); }, getState: () => appState,
            USERS, updateAllViews, showHandicapDetail, updateLoginStats, updateMyRecentScores, fetchAvailableYears,
            saveMyScore, saveScore, saveCupName, addCourseName, deleteCourseName, deleteRound, editRound, setupInputForm, importData,
        };`, context);
    return { app: context.__app, elements, seen, find };
}

function stateWith(users, { text = 'サカワ', number = 90, date = '2026-12-29' } = {}) {
    const scores = Object.fromEntries(users.map((user) => [user, { score: number, putt: number, parOn: number }]));
    const record = { user: text, date: text, course: text, hole: text };
    const good = Object.fromEntries(users.map((user) => [user, { score: 90, putt: 36, parOn: 20 }]));
    return {
        currentUser: users[0], currentYear: 2026, availableYears: [2026],
        config: {
            availableYears: [2026], handicaps: Object.fromEntries(users.map((user) => [user, 10])),
            courses: { default: { rating: 72, slope: 113, par: 72 } }, courseNames: [text],
        },
        yearData: {
            2026: {
                year: 2026, cupName: text,
                rounds: [
                    { roundNumber: text === 'サカワ' ? 1 : text, date, course: text, scores },
                    ...['2026-03-01', '2026-04-01', '2026-05-01'].map((day, i) => ({ roundNumber: i + 2, date: day, course: text, scores: good })),
                ],
                holeInOnes: [record], eagles: [record], albatrosses: [record],
            },
        },
    };
}

const allHtml = (elements) => Object.entries(elements).filter(([, node]) => node.innerHTML);

for (const file of FILES) {
    test(`${file}: コース名・日付・名前などに入った記号は、どの画面でもただの文字になる`, () => {
        const { app, elements } = loadApp(file);
        app.setState(stateWith(app.USERS, { text: MARK }));
        app.updateAllViews();
        app.updateLoginStats();
        app.showHandicapDetail(app.USERS[0]);
        for (const [name, node] of allHtml(elements)) {
            assert.ok(!node.innerHTML.includes('<img'), name);
            assert.ok(!node.innerHTML.includes(`"'>`), name);
        }
        for (const name of ['hole-in-one-list', 'eagle-list', 'albatross-list', '#best-score-ranking tbody', '#scores-table tbody',
            'filter-course', 'my-recent-scores', 'course-list', 'input-course-select', 'my-input-course-select', 'handicap-detail', 'course-name-list']) {
            assert.ok(elements[name].innerHTML.includes(SAFE), `${name} に文字として出る`);
        }
        assert.ok(elements['course-name-list'].innerHTML.includes(`data-course="${SAFE}"`));
    });

    test(`${file}: スコアやパットが数でなくても、ただの文字になる`, () => {
        // 計算の画面は数でないと止まるため、値をそのまま出す画面だけを1つずつ確かめる
        const { app, elements } = loadApp(file);
        app.setState(stateWith(app.USERS, { number: MARK, date: MARK }));
        for (const show of [app.updateMyRecentScores, () => app.showHandicapDetail(app.USERS[0]), () => { app.editRound(0, 2026); app.setupInputForm(); }, app.updateAllViews]) {
            try { show(); } catch { /* 途中で止まっても、それまでに出た分を確かめる */ }
        }
        assert.ok(elements['my-recent-scores'].innerHTML.includes(SAFE));
        assert.ok(elements['score-inputs'].innerHTML.includes(`value="${SAFE}"`));
        for (const [name, node] of allHtml(elements)) assert.ok(!node.innerHTML.includes('<img'), name);
    });

    test(`${file}: ふつうのコース名の表示は変わらない`, () => {
        const { app, elements } = loadApp(file);
        app.setState(stateWith(app.USERS));
        app.updateAllViews();
        assert.match(elements['#scores-table tbody'].innerHTML, /<td>第1回<\/td>\s*<td>12\/29<\/td>\s*<td>サカワ<\/td>/);
        assert.match(elements['filter-course'].innerHTML, /<option value="サカワ">サカワ<\/option>/);
    });

    test(`${file}: 年度の一覧は数だけを使う`, async () => {
        const { app } = loadApp(file, { server: { years: [2025, '2026', MARK, null, 2026] } });
        assert.deepEqual(plain(await app.fetchAvailableYears()), [2025, 2026]);
    });

    // ===== 保存を断られたとき =====
    const refused = { status: 400, error: 'スコアは50から200までの整数で入れてください' };
    const type = (find, values) => Object.entries(values).forEach(([id, value]) => { find(id).value = value; });

    test(`${file}: スコアを断られたら理由を出し、入力を残し、次の保存に混ざらない`, async () => {
        const base = stateWith(['近藤']);
        // 前に通信の失敗で保存できず、手元にだけ残っている回。断られたときに一緒に消さない
        const pending = { roundNumber: 5, date: '2026-12-20', course: '手元だけのコース', scores: { 近藤: { score: 88 } } };
        const mine = { ...base.yearData[2026], rounds: [...base.yearData[2026].rounds, pending] };
        const { app, elements, seen, find } = loadApp(file, { save: { ...refused }, server: { 2026: base.yearData[2026] } });
        app.setState(plain({ ...base, currentUser: '近藤', yearData: { 2026: mine } }));
        app.updateAllViews();
        type(find, { 'my-input-date': '2026-12-30', 'my-input-course': 'サカワ', 'my-input-score': '300', 'my-input-year': '2026' });
        await app.saveMyScore();
        assert.equal(seen.alerts.length, 1);
        assert.match(seen.alerts[0], /保存できませんでした[\s\S]*50から200/);
        assert.doesNotMatch(seen.alerts[0], /ネットワーク/);
        assert.equal(elements['my-input-score'].value, '300');
        assert.deepEqual(plain(app.getState().yearData[2026]), plain(mine));
    });

    test(`${file}: 一括入力の編集を断られたら、同じ回の編集を続けられる`, async () => {
        const base = stateWith(['近藤']);
        const { app, elements, seen, find } = loadApp(file, { save: { ...refused }, server: { 2026: base.yearData[2026] } });
        app.setState(plain(base));
        app.editRound(1, 2026);
        app.setupInputForm();
        type(find, { 'input-date': '2026-03-02', 'input-course': '直したコース', 'input-year': '2026', 'score-近藤': '300', 'eagle-input': '近藤', 'eagle-hole': '3' });
        for (let i = 0; i < 2; i += 1) {
            await app.saveScore();
            assert.equal(seen.alerts.length, i + 1);
            assert.match(seen.alerts.at(-1), /50から200/);
            assert.equal(elements['score-近藤'].value, '300');
            assert.equal(app.getState().editing.round.date, '2026-03-01');
            assert.deepEqual(plain(app.getState().yearData[2026]), plain(base.yearData[2026]));
        }
        assert.deepEqual(seen.posts[1].deleteRound, { date: '2026-03-01', course: 'サカワ' }, '元の回を消す指定も残る');
    });

    test(`${file}: 削除や取り込みを断られたら、手元のデータは変わらない`, async () => {
        const base = stateWith(['近藤']);
        const { app, seen } = loadApp(file, { save: { ...refused } });
        app.setState(plain(base));
        app.editRound(1, 2026);
        await app.deleteRound();
        assert.deepEqual(plain(app.getState().yearData[2026]), plain(base.yearData[2026]));

        const load = (data) => { seen.imported = null; app.importData({ target: { files: [data] } }); return seen.imported; };
        await load({ ...base.yearData[2026], rounds: [] });
        await load({ year: 2020, rounds: [] });
        await load({ years: { 2019: { rounds: [] }, 2026: { rounds: [] } }, handicaps: {} });
        assert.deepEqual(plain(app.getState().yearData[2026]), plain(base.yearData[2026]));
        assert.deepEqual(plain(app.getState().availableYears), [2026], '断られた年度は選べるようにしない');
        assert.ok(!seen.alerts.includes('データをインポートしました'));
    });

    test(`${file}: コース名が JavaScript の決まった言葉と同じでも、ハンディキャップを計算できる`, () => {
        const { app, elements } = loadApp(file);
        for (const text of ['constructor', '__proto__', 'toString']) {
            app.setState(stateWith(app.USERS, { text }));
            app.updateAllViews();
            assert.doesNotMatch(elements['handicap-list'].innerHTML, /NaN/, text);
        }
    });

    test(`${file}: 通信に失敗したときは、今までどおりネットワークの確認を頼む`, async () => {
        for (const status of [0, 500]) {
            const base = stateWith(['近藤']);
            const { app, elements, seen, find } = loadApp(file, { save: { status, error: '中の失敗' }, server: { 2026: base.yearData[2026] } });
            app.setState(plain({ ...base, currentUser: '近藤' }));
            app.updateAllViews();
            type(find, { 'my-input-date': '2026-12-30', 'my-input-course': 'サカワ', 'my-input-score': '99', 'my-input-year': '2026' });
            await app.saveMyScore();
            assert.match(seen.alerts[0], /ネットワーク/);
            assert.equal(elements['my-input-score'].value, '99', '入力を残す');
            assert.deepEqual(plain(app.getState().yearData[2026]), plain(base.yearData[2026]));
        }
    });

    test(`${file}: カップ名とコース名は、保存できたときだけ保存したと出す`, async () => {
        for (const save of [{ status: 200 }, { ...refused }]) {
            const ok = save.status === 200;
            const base = stateWith(['近藤']);
            const { app, elements, seen, find } = loadApp(file, { save, server: { config: base.config } });
            app.setState(plain(base));
            app.updateAllViews();

            find('cup-name-input').value = '新しい杯';
            await app.saveCupName();
            assert.equal(seen.alerts.includes('カップ名を保存しました'), ok);
            assert.equal(app.getState().yearData[2026].cupName, ok ? '新しい杯' : 'サカワ');

            find('course-name-input').value = '新しいコース';
            await app.addCourseName();
            assert.equal(seen.alerts.includes('コース名を追加しました'), ok);
            assert.equal(app.getState().config.courseNames.includes('新しいコース'), ok);
            assert.equal(elements['course-name-input'].value, ok ? '' : '新しいコース');

            await app.deleteCourseName('サカワ');
            assert.equal(app.getState().config.courseNames.includes('サカワ'), !ok);
            assert.equal(seen.posts.length, 3);
        }
    });
}

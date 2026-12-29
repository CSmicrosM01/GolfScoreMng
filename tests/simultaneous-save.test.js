// 何人かがほぼ同時に保存したときのテスト (node --test tests/simultaneous-save.test.js)
//
// ラウンドの後に、全員が自分のスコアを一斉に入れることがある。
// 「保存しました」と出たのに、ほかの人の保存で消えてしまうことが無いことを確かめる。
const test = require('node:test');
const assert = require('node:assert/strict');
const { APPS, plain, s, quiet, openStorage, openDevice } = require('./fixtures/devices.js');

const ACTIONS = { year: {}, config: { action: 'config' } };

// やり直すまでの待ち時間をなくす。回数を使い切る場面のテストが長くならないようにするため
const skipWaits = (t) => t.mock.method(globalThis, 'setTimeout', (action) => setImmediate(action));

// 画面を通さずに、保存の入り口へ直接送る
function openEntrance(app, storage) {
    const group = app.prefix ? { group: 'kondo' } : {};
    const call = async (method, query, body) => {
        const response = await storage.handler({
            requestContext: { http: { method } }, queryStringParameters: { ...group, ...query }, body: JSON.stringify(body),
        });
        return { status: response.statusCode, body: JSON.parse(response.body) };
    };
    return {
        post: (kind, body) => call('POST', ACTIONS[kind], body),
        get: async (query) => (await call('GET', query)).body,
    };
}

for (const app of APPS) {
    const [a, b] = app.users;
    const opened = async (t) => {
        quiet(t);
        const storage = await openStorage(app);
        t.after(() => { storage.hooks.beforePut = null; });
        return { storage, entrance: openEntrance(app, storage) };
    };
    const openPair = async (t) => {
        const { storage } = await opened(t);
        const mine = await openDevice(app, storage, { user: a }).open();
        const other = await openDevice(app, storage, { user: b }).open();
        return { storage, mine, other };
    };
    const yearFile = `${app.prefix}data-2026.json`;
    const configFile = `${app.prefix}config.json`;

    // ===== 保存の入り口 =====
    test(`${app.file}: 全員が同じ回のスコアを同時に保存しても、全員の分が残る`, async (t) => {
        const { storage, entrance } = await opened(t);
        const results = await Promise.all(app.users.map((user, i) => entrance.post('year', {
            year: 2026, rounds: [{ date: '2026-12-29', course: 'サカワ', scores: { [user]: s(80 + i) } }],
        })));
        assert.deepEqual(results.map(({ status }) => status), app.users.map(() => 200));
        const { scores } = storage.rounds().at(-1);
        assert.deepEqual(app.users.map((user) => scores[user]?.score), app.users.map((_, i) => 80 + i));
        assert.equal(storage.rounds().length, 6);
    });

    test(`${app.file}: 別々の回の保存・削除・カップ名・達成記録が重なっても、どれも消えない`, async (t) => {
        const { storage, entrance } = await opened(t);
        const day = (date) => ({ date, course: 'サカワ', scores: { [a]: s(88) } });
        const eagle = { user: b, date: '2026-01-10', course: 'サカワ', hole: 3 };
        const results = await Promise.all([
            { rounds: [day('2026-06-01')] }, { rounds: [day('2026-06-02')] },
            { rounds: [], deleteRound: { date: '2026-02-10', course: 'サカワ' } },
            { rounds: [], cupName: '新しい杯' }, { rounds: [], eagles: [eagle] },
        ].map((change) => entrance.post('year', { year: 2026, ...change })));
        assert.deepEqual(results.map(({ status }) => status), [200, 200, 200, 200, 200]);
        const saved = storage.read('data-2026.json');
        assert.deepEqual(saved.rounds.map((r) => r.date), ['2026-01-10', '2026-03-10', '2026-04-10', '2026-05-10', '2026-06-01', '2026-06-02']);
        assert.deepEqual(saved.rounds.map((r) => r.roundNumber), [1, 2, 3, 4, 5, 6]);
        assert.deepEqual([saved.cupName, saved.eagles], ['新しい杯', [eagle]]);
    });

    test(`${app.file}: 新しい年度の最初の保存と、設定の保存が重なっても、どれも消えない`, async (t) => {
        const { storage, entrance } = await opened(t);
        const config = storage.read('config.json');
        const results = await Promise.all([
            ...[a, b].map((user) => entrance.post('year', { year: 2027, rounds: [{ date: '2027-01-10', course: 'サカワ', scores: { [user]: s(90) } }] })),
            entrance.post('config', { ...config, courseNames: ['サカワ', '足したコース'] }),
        ]);
        assert.deepEqual(results.map(({ status }) => status), [200, 200, 200]);
        assert.deepEqual(Object.keys(storage.read('data-2027.json').rounds[0].scores).sort(), [a, b].sort());
        assert.deepEqual(storage.read('config.json').courseNames, ['サカワ', '足したコース']);
    });

    test(`${app.file}: 設定の保存と、年度の一覧への追加が重なっても、どちらも残る`, async (t) => {
        const { storage, entrance } = await opened(t);
        // 年度の一覧に足す書き込みの直前に、ほかの人がコース名を足す
        storage.hooks.beforePut = ({ Key, Body }) => {
            if (Key !== configFile || !JSON.parse(Body).availableYears.includes(2027)) return;
            storage.hooks.beforePut = null;
            storage.store.set(configFile, JSON.stringify({ ...storage.read('config.json'), courseNames: ['ほかの人のコース'] }));
        };
        assert.equal((await entrance.post('year', { year: 2027, rounds: [] })).status, 200);
        const { availableYears, courseNames } = storage.read('config.json');
        assert.deepEqual([availableYears, courseNames], [[2026, 2027], ['ほかの人のコース']]);
    });

    test(`${app.file}: 重なり続けて書けないときは、ほかの人の分を消さずに、保存できなかったと返す`, async (t) => {
        skipWaits(t);
        const { storage, entrance } = await opened(t);
        let puts = 0;
        storage.hooks.beforePut = () => {
            puts += 1;
            storage.store.set(yearFile, JSON.stringify({ ...storage.read('data-2026.json'), cupName: `ほかの人の保存${puts}` }));
        };
        const { status, body } = await entrance.post('year', { year: 2026, rounds: [], cupName: '自分の杯' });
        assert.equal(status, 409);
        assert.match(body.error, /ほかの人の保存と重なり/);
        assert.equal(storage.read('data-2026.json').cupName, `ほかの人の保存${puts}`);
        assert.ok(puts >= app.users.length && puts <= 20, `試すのは決まった回数だけ (${puts}回)`);
    });

    test(`${app.file}: 書いている間にファイルが消えても、失敗の種類が違っても、正しく扱う`, async (t) => {
        const { storage, entrance } = await opened(t);
        const once = (action) => { storage.hooks.beforePut = () => { storage.hooks.beforePut = null; action(); }; };
        const failWith = (name, status) => () => { throw Object.assign(new Error(name), { name, $metadata: { httpStatusCode: status } }); };
        const cup = (cupName) => entrance.post('year', { year: 2026, rounds: [], cupName });

        once(failWith('ConditionalRequestConflict', 409));
        assert.equal((await cup('一')).status, 200, '同時の書き込みで断られたら、やり直す');
        once(() => storage.store.delete(yearFile));
        assert.equal((await cup('二')).status, 200);
        assert.equal(storage.read('data-2026.json').cupName, '二');

        let puts = 0;
        storage.hooks.beforePut = () => { puts += 1; failWith('AccessDenied', 403)(); };
        assert.equal((await cup('三')).status, 500);
        assert.equal(puts, 1, '重なり以外の失敗は、くり返さない');
        assert.equal(storage.read('data-2026.json').cupName, '二');
    });

    test(`${app.file}: 見ていた内容が変わっていたら、それを元にした保存は断る。印は保存先に残さない`, async (t) => {
        const { storage, entrance } = await opened(t);
        const seen = await entrance.get({ year: '2026' });
        const edit = (baseVersion, score) => entrance.post('year', {
            year: 2026, baseVersion, deleteRound: { date: '2026-02-10', course: 'サカワ' },
            rounds: [{ date: '2026-02-10', course: 'サカワ', scores: { [a]: s(score), [b]: s(91) } }],
        });
        assert.equal((await edit(seen.version, 70)).status, 200);
        const before = new Map(storage.store);
        assert.equal((await edit(seen.version, 71)).status, 409);
        assert.deepEqual(new Map(storage.store), before);

        const { version: baseVersion, ...config } = await entrance.get({ action: 'config' });
        assert.equal((await entrance.post('config', { ...config, baseVersion, courseNames: ['一'] })).status, 200);
        assert.equal((await entrance.post('config', { ...config, baseVersion, courseNames: ['二'] })).status, 409);
        assert.deepEqual(storage.read('config.json').courseNames, ['一']);

        const fresh = await entrance.get({ year: '2027' });
        assert.equal((await entrance.post('year', { year: 2027, baseVersion: fresh.version, rounds: [] })).status, 200, 'まだ無い年度も、無いことを確かめて保存する');
        assert.equal((await entrance.post('year', { year: 2027, baseVersion: fresh.version, rounds: [] })).status, 409);

        for (const bad of [1, null, {}, 'x'.repeat(101)]) {
            assert.equal((await entrance.post('year', { year: 2026, baseVersion: bad, rounds: [] })).status, 400);
            assert.equal((await entrance.post('config', { ...config, baseVersion: bad })).status, 400);
        }
        for (const [key, text] of storage.store) assert.ok(!/ersion/.test(text), key);
    });

    test(`${app.file}: 前の版の画面が、読んだときの印を古いまま送り返しても、保存できる`, async (t) => {
        // 前の版の画面は、読んだ内容に手元の変更を足して、丸ごと送る。保存した後の読み直しもしない
        const { storage, entrance } = await opened(t);
        const year = await entrance.get({ year: '2026' });
        const config = await entrance.get({ action: 'config' });
        for (const i of [1, 2]) {
            const rounds = [...year.rounds, { date: `2026-12-0${i}`, course: 'サカワ', scores: { [a]: s(90) } }];
            assert.equal((await entrance.post('year', { ...year, rounds })).status, 200);
            assert.equal((await entrance.post('config', { ...config, courseNames: [`コース${i}`] })).status, 200);
        }
        assert.equal(storage.rounds().length, 7);
        assert.deepEqual(storage.read('config.json').courseNames, ['コース2']);
        for (const [key, text] of storage.store) assert.ok(!/ersion/.test(text), key);
    });

    test(`${app.file}: スコアを保存しても、年度が増えなければ、設定は書き換えない`, async (t) => {
        const { storage, entrance } = await opened(t);
        const written = [];
        storage.hooks.beforePut = ({ Key }) => { written.push(Key); };
        await entrance.post('year', { year: 2026, rounds: [] });
        assert.deepEqual(written, [yearFile]);
    });

    // ===== 画面から =====
    test(`${app.file}: 2人が同時に「保存」を押すと、両方の分が残る`, async (t) => {
        const { storage, mine, other } = await openPair(t);
        await Promise.all([mine.saveMine('2026-12-29', 81), other.saveMine('2026-12-29', 82)]);
        const { scores } = storage.rounds().at(-1);
        assert.deepEqual([scores[a]?.score, scores[b]?.score], [81, 82]);
        for (const device of [mine, other]) assert.match(device.seen.alerts.at(-1), /保存しました/);
    });

    test(`${app.file}: 同じ回の編集が重なっても、それぞれが変えた人の分が残る`, async (t) => {
        const { storage, mine, other } = await openPair(t);
        mine.edit(1).type({ 'input-course': '直したコース', [`score-${a}`]: 71, 'eagle-input': a, 'eagle-hole': 3 });
        other.edit(1).type({ [`score-${b}`]: 72 });
        // 自分の画面が最新の内容を読んでから、送ったものが届くまでの間に、ほかの人の編集が入る
        mine.line.beforePost = () => other.app.saveScore();
        await mine.app.saveScore();
        const { rounds, eagles } = storage.read('data-2026.json');
        assert.equal(rounds.length, 5);
        assert.deepEqual([rounds[1].course, rounds[1].scores[a].score, rounds[1].scores[b].score], ['直したコース', 71, 72]);
        assert.deepEqual(eagles, [{ user: a, date: '2026-02-10', course: '直したコース', hole: 3 }]);
        assert.equal(mine.seen.alerts.length, 1, '知らせは、くり返さない');
        assert.ok(mine.seen.confirms.length <= 1, '人数の確認も、くり返さない');
        assert.match(mine.seen.alerts[0], /保存しました/);
        assert.deepEqual(plain(mine.app.getState().yearData[2026]), storage.read('data-2026.json'));
    });

    test(`${app.file}: 人を消して押し直す一括入力と、ほかの人の保存が重なっても、ほかの人の分は残る`, async (t) => {
        const { storage, mine, other } = await openPair(t);
        mine.app.setupInputForm();
        mine.type({ 'input-date': '2026-12-29', 'input-course': '新しいコース', 'input-year': 2026, [`score-${a}`]: 81, [`score-${b}`]: 99 });
        await mine.whileCut(() => mine.app.saveScore());
        mine.type({ [`score-${b}`]: '' });
        mine.line.beforePost = () => other.saveMine('2026-12-29', 82, { course: '新しいコース' });
        await mine.app.saveScore();
        const { scores } = storage.rounds().at(-1);
        assert.deepEqual([scores[a]?.score, scores[b]?.score], [81, 82]);
        assert.equal(storage.rounds().length, 6);
    });

    test(`${app.file}: 削除と、同じ回の訂正が重なったら、知らせて、消さない`, async (t) => {
        const { storage, mine, other } = await openPair(t);
        mine.edit(1).line.beforePost = () => other.saveMine('2026-02-10', 72);
        await mine.app.deleteRound();
        assert.match(mine.seen.alerts.at(-1), /ほかの人が先に変えています/);
        assert.equal(storage.rounds().length, 5);
        assert.equal(storage.rounds()[1].scores[b].score, 72);
        await mine.app.deleteRound();
        assert.equal(storage.rounds().length, 4, '確かめた後は、もう一度押せば消せる');
    });

    test(`${app.file}: 削除と、別の回の保存が重なっても、どちらもできて、確認は1回だけ`, async (t) => {
        const { storage, mine, other } = await openPair(t);
        mine.edit(1).line.beforePost = () => other.saveMine('2026-12-29', 82);
        await mine.app.deleteRound();
        assert.deepEqual(storage.rounds().map((r) => r.date), ['2026-01-10', '2026-03-10', '2026-04-10', '2026-05-10', '2026-12-29']);
        assert.equal(mine.seen.confirms.length, 1);
        assert.match(mine.seen.alerts.at(-1), /保存しました/);
    });

    test(`${app.file}: 2人が同じ回を同時に削除しても、消えるのは1回分で、後の人には、もう消えていると伝える`, async (t) => {
        const { storage, mine, other } = await openPair(t);
        other.edit(1);
        mine.edit(1).line.beforePost = () => other.app.deleteRound();
        await mine.app.deleteRound();
        assert.deepEqual(storage.rounds().map((r) => r.date), ['2026-01-10', '2026-03-10', '2026-04-10', '2026-05-10']);
        assert.match(other.seen.alerts.at(-1), /保存しました/);
        assert.deepEqual(mine.seen.alerts.map((message) => /もう削除されているか/.test(message)), [true]);
        assert.equal(mine.app.getState().editing, null);
    });

    test(`${app.file}: 削除と、同じ回のコース名の変更が重なったら、残っているのに削除できたとは言わない`, async (t) => {
        const { storage, mine, other } = await openPair(t);
        other.edit(1).type({ 'input-course': '直したコース' });
        mine.edit(1).line.beforePost = () => other.app.saveScore();
        await mine.app.deleteRound();
        assert.equal(storage.rounds()[1].course, '直したコース');
        assert.deepEqual(mine.seen.alerts.map((message) => /ほかの人が先に日付かコース名を変えています/.test(message)), [true]);
        assert.deepEqual(plain(mine.app.getState().yearData[2026].rounds), storage.rounds(), '今の内容を出す');
    });

    test(`${app.file}: コース名の追加・削除と、ハンディキャップの更新が重なっても、どれも残る`, async (t) => {
        const { storage, mine, other } = await openPair(t);
        const add = (device, name) => { device.type({ 'course-name-input': name }); return device.app.addCourseName(); };
        mine.line.beforePost = () => add(other, 'ほかの人のコース');
        await add(mine, '自分のコース');
        assert.deepEqual(storage.read('config.json').courseNames, ['サカワ', 'ほかの人のコース', '自分のコース'].sort());

        mine.line.beforePost = () => other.app.updateAndSaveHandicaps();
        await mine.app.deleteCourseName('サカワ');
        other.line.beforePost = () => add(mine, '後から足したコース');
        await other.app.updateAndSaveHandicaps();
        const { courseNames, handicapsByYear } = storage.read('config.json');
        assert.deepEqual(courseNames, ['ほかの人のコース', '自分のコース', '後から足したコース'].sort());
        assert.deepEqual(Object.keys(handicapsByYear), ['2026']);
        for (const device of [mine, other]) assert.ok(device.seen.alerts.every((message) => !/失敗|できませんでした/.test(message)));
    });

    test(`${app.file}: 重なり続けて保存できなければ、そう知らせて、入力を残す`, async (t) => {
        skipWaits(t);
        const { storage, mine } = await openPair(t);
        let count = 0;
        storage.hooks.beforePut = ({ Key }) => {
            count += 1;
            const file = Key.slice(app.prefix.length);
            const extra = file === 'config.json' ? { courseNames: [`ほかの人${count}`] } : { cupName: `ほかの人${count}` };
            storage.store.set(Key, JSON.stringify({ ...storage.read(file), ...extra }));
        };
        await mine.saveMine('2026-12-29', 81);
        assert.match(mine.seen.alerts.at(-1), /ほかの人の保存と重なり[\s\S]*もう一度/);
        assert.equal(mine.elements['my-input-score'].value, '81');

        mine.type({ 'course-name-input': '自分のコース' });
        await mine.app.addCourseName();
        assert.match(mine.seen.alerts.at(-1), /ほかの人の保存と重なり[\s\S]*もう一度/);
        assert.deepEqual(storage.read('config.json').courseNames, [`ほかの人${count}`]);
        assert.ok(count < 60, `くり返す回数に限りがある (${count}回)`);

        storage.hooks.beforePut = null;
        await mine.app.saveMyScore();
        assert.equal(storage.rounds().at(-1).scores[a].score, 81, '後でもう一度押せば保存できる');
    });
}

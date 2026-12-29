// 何人もが別々の端末で使うときの、保存と読み込みのテスト (node --test tests/shared-save.test.js)
//
// 開いたままの古い画面・電波が悪いとき・年をまたいだときを再現する。
// ほぼ同時に保存したときのテストは simultaneous-save.test.js にある。
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { ROOT, APPS, plain, s, quiet, openStorage, openDevice } = require('./fixtures/devices.js');

for (const app of APPS) {
    const [a, b] = app.users;
    const opened = async (t, options) => {
        quiet(t);
        const storage = await openStorage(app);
        return { storage, device: await openDevice(app, storage, options).open() };
    };

    // ===== 開いたままの古い画面 =====
    test(`${app.file}: 古い画面からスコアを保存しても、ほかの人の訂正・削除・カップ名は元に戻らない`, async (t) => {
        const { storage, device: old } = await opened(t, { user: b });
        const other = await openDevice(app, storage, { user: a }).open();
        other.edit(1).type({ [`score-${a}`]: 96 });
        await other.app.saveScore();
        await other.edit(4).app.deleteRound();
        other.type({ 'cup-name-input': '新しい杯' });
        await other.app.saveCupName();

        await old.saveMine('2026-06-10', 88);
        const rounds = storage.rounds();
        assert.deepEqual(rounds.map((r) => r.date), ['2026-01-10', '2026-02-10', '2026-03-10', '2026-04-10', '2026-06-10']);
        assert.equal(rounds[1].scores[a].score, 96);
        assert.equal(storage.read('data-2026.json').cupName, '新しい杯');
        assert.deepEqual(plain(old.app.getState().yearData[2026]), storage.read('data-2026.json'), '保存した後は、手元も最新になる');
        assert.equal(old.elements['my-input-score'].value, '');
    });

    test(`${app.file}: 古い画面から1回を削除しても、ほかの人が後から入れた回は消えない`, async (t) => {
        const { storage, device: old } = await opened(t);
        const other = await openDevice(app, storage, { user: b }).open();
        await other.saveMine('2026-01-05', 89);
        await old.edit(2).app.deleteRound();
        assert.deepEqual(storage.rounds().map((r) => r.date), ['2026-01-05', '2026-01-10', '2026-02-10', '2026-04-10', '2026-05-10']);
        assert.deepEqual(storage.rounds().map((r) => r.roundNumber), [1, 2, 3, 4, 5]);
    });

    test(`${app.file}: 編集では、変えた人の分だけが変わり、消した人の分は消える`, async (t) => {
        const { storage, device: old } = await opened(t);
        const other = await openDevice(app, storage, { user: b }).open();
        await other.saveMine('2026-02-10', 80);

        old.edit(1).type({ 'input-course': '直したコース', [`score-${a}`]: 95 });
        await old.app.saveScore();
        assert.equal(storage.rounds().length, 5);
        const edited = storage.rounds()[1];
        assert.deepEqual([edited.course, edited.scores[a].score, edited.scores[b].score], ['直したコース', 95, 80]);

        old.edit(1).type({ [`score-${a}`]: '', [`putt-${a}`]: '', [`paron-${a}`]: '' });
        await old.app.saveScore();
        assert.deepEqual(Object.keys(storage.rounds()[1].scores), [b]);
    });

    test(`${app.file}: 編集している間にその回が消えていたら、知らせて、復活させない`, async (t) => {
        const { storage, device: old } = await opened(t);
        const other = await openDevice(app, storage, { user: b }).open();
        old.edit(1).type({ [`score-${a}`]: 95 });
        await other.edit(1).app.deleteRound();
        await old.app.saveScore();
        assert.match(old.seen.alerts.at(-1), /ほかの人が先に/);
        assert.equal(old.seen.posts.length, 0);
        assert.equal(storage.rounds().length, 4);
        assert.deepEqual(plain(old.app.getState().yearData[2026].rounds), storage.rounds());
        assert.equal(old.app.getState().editing, null);
    });

    test(`${app.file}: 編集中に最新のデータを取り直して並びが変わっても、同じ回を編集し続ける`, async (t) => {
        const { storage, device } = await opened(t);
        const other = await openDevice(app, storage, { user: b }).open();
        device.edit(1);
        await other.saveMine('2026-01-05', 89);
        await device.app.refreshData();
        assert.match(device.elements['bulk-input-title'].textContent, /第2回/);
        device.type({ 'input-date': '2026-02-10', 'input-course': 'サカワ', 'input-year': 2026, [`score-${a}`]: 95, [`putt-${a}`]: 36, [`paron-${a}`]: 20, [`score-${b}`]: 91, [`putt-${b}`]: 36, [`paron-${b}`]: 20 });
        await device.app.saveScore();
        assert.equal(storage.rounds().length, 6);
        assert.equal(storage.rounds().find((r) => r.date === '2026-02-10').scores[a].score, 95);
    });

    test(`${app.file}: 古い画面からコース名を足したり消したりしても、ほかの人が足した名前は消えない`, async (t) => {
        const { storage, device: old } = await opened(t);
        const other = await openDevice(app, storage, { user: b }).open();
        other.type({ 'course-name-input': 'ほかの人のコース' });
        await other.app.addCourseName();
        old.type({ 'course-name-input': '自分のコース' });
        await old.app.addCourseName();
        assert.deepEqual(storage.read('config.json').courseNames, ['ほかの人のコース', 'サカワ', '自分のコース'].sort());
        await other.app.deleteCourseName('サカワ');
        assert.deepEqual(storage.read('config.json').courseNames, ['ほかの人のコース', '自分のコース'].sort());
        old.type({ 'course-name-input': 'ほかの人のコース' });
        await old.app.addCourseName();
        assert.equal(storage.read('config.json').courseNames.length, 2, '同じ名前を2つにしない');
    });

    // ===== 削除 =====
    test(`${app.file}: 削除ボタンで消えるのは1回だけ`, async (t) => {
        const { storage, device } = await opened(t);
        const html = fs.readFileSync(path.join(ROOT, app.html), 'utf8');
        assert.doesNotMatch(html, /onclick="deleteRound/, '押したときの動きを HTML と app.js の両方に付けない');
        device.edit(1);
        await Promise.all([device.app.deleteRound(), device.app.deleteRound()]);
        assert.deepEqual(storage.rounds().map((r) => r.date), ['2026-01-10', '2026-03-10', '2026-04-10', '2026-05-10']);
        assert.match(device.seen.confirms[0], /2026-02-10 サカワ/);
        await device.app.deleteRound();
        assert.equal(storage.rounds().length, 4, '編集していないときは何もしない');

        device.app.logout();
        await device.app.login(a);
        await device.app.refreshData();
        for (const id of ['delete-score-btn', 'save-score-btn', 'save-my-score-btn', 'save-cup-name-btn', 'add-course-name-btn', 'update-handicap-btn']) {
            assert.equal(device.elements[id].onClick.length, 1, `${id} を押したときの動きは1つだけ`);
        }
    });

    test(`${app.file}: ほかの人が先に変えた回は、知らせて、そのままは削除しない`, async (t) => {
        const { storage, device } = await opened(t);
        const other = await openDevice(app, storage, { user: b }).open();
        device.edit(1);
        await other.saveMine('2026-02-10', 80);
        await device.app.deleteRound();
        assert.match(device.seen.alerts.at(-1), /ほかの人が先に変えています/);
        assert.equal(storage.rounds().length, 5);
        assert.match(device.elements['score-inputs'].innerHTML, /value="80"/, '今の内容を出し直す');
        await device.app.deleteRound();
        assert.equal(storage.rounds().length, 4, '確かめた後は、もう一度押せば消せる');

        device.edit(1);
        await other.app.refreshData();
        other.edit(1).type({ 'input-course': '直したコース' });
        await other.app.saveScore();
        await device.app.deleteRound();
        assert.match(device.seen.alerts.at(-1), /ほかの人が先に/);
        assert.equal(storage.rounds().length, 4);
        assert.equal(device.app.getState().editing, null);
        assert.deepEqual(plain(device.app.getState().yearData[2026].rounds), storage.rounds());
    });

    // ===== 電波が悪いとき =====
    for (const [kind, name, message] of [['down', '届かない', /今回は送っていません/], ['cut', '返事が戻らず、確かめることもできない', /確かめられませんでした/]]) {
        test(`${app.file}: 通信に失敗しても入力が残り、もう一度押せば1回分だけ保存される (${name})`, async (t) => {
            const { storage, device } = await opened(t);
            const before = plain(device.app.getState().yearData[2026]);
            device.edit(1).type({ 'input-date': '2026-02-11', 'input-course': '直したコース', [`score-${a}`]: 95, 'eagle-input': a, 'eagle-hole': 3 });
            device.line[kind] = true;
            await device.app.saveScore();
            assert.match(device.seen.alerts.at(-1), message);
            assert.equal(device.elements[`score-${a}`].value, '95');
            assert.deepEqual(plain(device.app.getState().yearData[2026]), before, '保存できるまで、手元のデータは変えない');

            Object.assign(device.line, { down: false, cut: false });
            await device.app.saveScore();
            assert.match(device.seen.alerts.at(-1), /保存しました/);
            const { rounds, eagles } = storage.read('data-2026.json');
            assert.deepEqual(rounds.map((r) => r.date), ['2026-01-10', '2026-02-11', '2026-03-10', '2026-04-10', '2026-05-10']);
            assert.equal(rounds[1].scores[a].score, 95);
            assert.equal(eagles.length, 1);
        });
    }

    test(`${app.file}: 返事だけが戻らなかったときは、保存先を見て、保存できていたと知らせる`, async (t) => {
        const { storage, device } = await opened(t);
        device.line.lost = true;
        await device.saveMine('2026-06-10', 88);
        device.edit(1).type({ 'input-course': '直したコース', [`score-${b}`]: '', [`putt-${b}`]: '', [`paron-${b}`]: '', 'eagle-input': a, 'eagle-hole': 3 });
        await device.app.saveScore();
        await device.edit(0).app.deleteRound();
        device.type({ 'cup-name-input': '新しい杯' });
        await device.app.saveCupName();
        assert.ok(device.seen.alerts.every((message) => /保存しました/.test(message)), device.seen.alerts.join());
        assert.deepEqual(storage.rounds().map((r) => [r.date, r.course]), [['2026-02-10', '直したコース'], ['2026-03-10', 'サカワ'], ['2026-04-10', 'サカワ'], ['2026-05-10', 'サカワ'], ['2026-06-10', 'サカワ']]);
        assert.deepEqual(Object.keys(storage.rounds()[0].scores), [a]);
        assert.deepEqual(plain(device.app.getState().yearData[2026]), storage.read('data-2026.json'));
    });

    test(`${app.file}: 届かなかったものを、保存できていたと言わない`, async (t) => {
        const { storage, device } = await opened(t);
        const before = storage.read('data-2026.json');
        // 送る分だけが届かず、読み込みはできる
        const { handler } = storage;
        storage.handler = async (event) => {
            if (event.requestContext.http.method === 'POST') throw new Error('届かない');
            return handler(event);
        };
        await device.saveMine('2026-05-10', 88);
        await device.edit(1).app.deleteRound();
        device.edit(1).type({ [`score-${b}`]: '', [`putt-${b}`]: '', [`paron-${b}`]: '' });
        await device.app.saveScore();
        device.edit(1).type({ 'eagle-input': a, 'eagle-hole': 3 });
        await device.app.saveScore();
        device.type({ 'cup-name-input': '新しい杯' });
        await device.app.saveCupName();
        assert.equal(device.seen.alerts.length, 5);
        assert.ok(device.seen.alerts.every((message) => /まだ保存されていません/.test(message)), device.seen.alerts.join());
        assert.deepEqual(storage.read('data-2026.json'), before);
    });

    for (const [kind, course, year] of [['コース名', 'サカワ', 2026], ['年度', 'サガワ', 2027]]) {
        test(`${app.file}: 保存できていた自分のスコアの${kind}を直して押し直しても、だまって2つにしない`, async (t) => {
            const { storage, device } = await opened(t, { now: '2027-01-10T12:00:00' });
            await device.whileCut(() => device.saveMine('2027-01-10', 88, { course: 'サガワ' }));
            assert.match(device.seen.alerts.at(-1), /確かめられませんでした/);
            assert.equal(storage.rounds().length, 6);

            device.answers.confirm = false;
            if (year === 2026) device.answers.confirm = (message) => /日付は/.test(message);
            await device.saveMine('2027-01-10', 88, { course, year });
            assert.match(device.seen.confirms.at(-1), /2027-01-10 サガワ.*保存できていました/);
            assert.equal(storage.rounds().length, 6);
            assert.ok(!storage.store.has(`${app.prefix}data-2027.json`));
            assert.equal(device.elements['my-input-score'].value, '', '直すのは編集からなので、入力は残さない');
            assert.equal(device.app.getState().yearData[2026].rounds.length, 6);

            // 本当に別の回なら、そのまま保存できる
            device.answers.confirm = true;
            await device.whileCut(() => device.saveMine('2027-01-11', 90));
            await device.saveMine('2027-01-12', 91);
            assert.deepEqual(storage.rounds().slice(-3).map((r) => r.date), ['2027-01-10', '2027-01-11', '2027-01-12']);
        });
    }

    test(`${app.file}: 保存できていた一括入力も、日付を直して押し直したときに、だまって2つにしない`, async (t) => {
        const { storage, device } = await opened(t);
        device.app.setupInputForm();
        const type = (date, score) => device.type({ 'input-date': date, 'input-course': 'サカワ', 'input-year': 2026, ...Object.fromEntries(app.users.map((u) => [`score-${u}`, score])) });
        type('2026-06-10', 90);
        await device.whileCut(() => device.app.saveScore());
        device.line.down = true;
        type('2026-06-11', 90);
        await device.app.saveScore();
        assert.match(device.seen.alerts.at(-1), /今回は送っていません/, '前の分を確かめられないうちは、送らない');
        assert.equal(device.seen.posts.length, 1);

        device.line.down = false;
        device.answers.confirm = false;
        await device.app.saveScore();
        assert.match(device.seen.confirms.at(-1), /2026-06-10 サカワ.*保存できていました/);
        assert.equal(storage.rounds().length, 6);

        // 同じ回のスコアを直して押し直すのは、聞かずに直す
        const asked = device.seen.confirms.length;
        type('2026-06-12', 90);
        await device.whileCut(() => device.app.saveScore());
        type('2026-06-12', 91);
        await device.app.saveScore();
        assert.equal(device.seen.confirms.length, asked);
        assert.equal(storage.rounds().length, 7);
        assert.equal(storage.rounds()[6].scores[a].score, 91);
    });

    test(`${app.file}: 保存できていた編集を、もう一度直して押しても、最後に入れた内容になる`, async (t) => {
        const { storage, device } = await opened(t);
        const other = await openDevice(app, storage, { user: b }).open();
        device.edit(1).type({ [`score-${a}`]: 79 });
        await device.whileCut(() => device.app.saveScore());
        assert.equal(storage.rounds()[1].scores[a].score, 79);
        await other.saveMine('2026-02-10', 85);
        device.type({ [`score-${a}`]: 97 });
        await device.app.saveScore();
        assert.deepEqual([a, b].map((u) => storage.rounds()[1].scores[u].score), [97, 85], '元の値に戻したことも、直したこととして扱う');

        device.edit(1).type({ 'input-course': '直したコース' });
        await device.whileCut(() => device.app.saveScore());
        device.type({ [`score-${b}`]: '', [`putt-${b}`]: '', [`paron-${b}`]: '' });
        await device.app.saveScore();
        assert.deepEqual(Object.keys(storage.rounds()[1].scores), [a], '消した人の分は残らない');

        device.edit(1).type({ 'input-course': '1回目' });
        await device.whileCut(() => device.app.saveScore());
        device.type({ 'input-course': '2回目' });
        await device.app.saveScore();
        assert.match(device.seen.alerts.at(-1), /保存しました/);
        assert.deepEqual(storage.rounds().map((r) => r.course), ['サカワ', '2回目', 'サカワ', 'サカワ', 'サカワ']);
    });

    test(`${app.file}: 保存できていた一括入力から人を消して押し直すと、その人の分は残らず、ほかの人の分は残る`, async (t) => {
        const { storage, device } = await opened(t);
        const other = await openDevice(app, storage, { user: b }).open();
        const type = (scores) => device.type({ 'input-date': '2026-06-10', 'input-course': 'サカワ', 'input-year': 2026, ...Object.fromEntries(app.users.map((u) => [`score-${u}`, scores[u] || ''])) });
        const saved = () => Object.fromEntries(Object.entries(storage.rounds()[5].scores).map(([u, data]) => [u, data.score]));
        device.app.setupInputForm();
        type({ [a]: 90, [b]: 95 });
        await device.whileCut(() => device.app.saveScore());
        assert.deepEqual(saved(), { [a]: 90, [b]: 95 });

        type({ [a]: 91 });
        device.line.down = true;
        await device.app.saveScore();
        assert.match(device.seen.alerts.at(-1), /今回は送っていません/);
        device.line.down = false;
        await device.app.saveScore();
        assert.match(device.seen.alerts.at(-1), /保存しました/);
        assert.deepEqual(saved(), { [a]: 91 });

        // 消した人が、その間に自分で入れ直していたら、その点は残す
        await device.edit(5).app.deleteRound();
        device.app.setupInputForm();
        type({ [a]: 90, [b]: 95 });
        await device.whileCut(() => device.app.saveScore());
        await other.saveMine('2026-06-10', 80);
        type({ [a]: 91 });
        await device.app.saveScore();
        assert.deepEqual(saved(), { [a]: 91, [b]: 80 });
    });

    test(`${app.file}: 届かなかった入力の間違いを直して押し直しても、その間にほかの人が入れた点は消えない`, async (t) => {
        const { storage, device } = await opened(t);
        const other = await openDevice(app, storage, { user: b }).open();
        const { handler } = storage;
        device.edit(1).type({ [`score-${a}`]: 96, [`score-${b}`]: 99 });
        storage.handler = async (event) => {
            if (event.requestContext.http.method === 'POST') throw new Error('届かない');
            return handler(event);
        };
        await device.app.saveScore();
        assert.match(device.seen.alerts.at(-1), /まだ保存されていません/);
        storage.handler = handler;
        await other.saveMine('2026-02-10', 80);
        device.type({ [`score-${b}`]: 91 });
        await device.app.saveScore();
        assert.deepEqual([a, b].map((u) => storage.rounds()[1].scores[u].score), [96, 80]);
    });

    test(`${app.file}: 保存できていた後に、つながらないまま押し直しても、まだ保存されていないとは言わない`, async (t) => {
        const { storage, device } = await opened(t);
        const pressTwice = async (action) => {
            device.line.cut = true;
            await action();
            await action();
            assert.match(device.seen.alerts.at(-1), /今回は送っていません|確かめられませんでした/);
            Object.assign(device.line, { cut: false, down: false });
        };
        device.edit(1).type({ [`score-${a}`]: 79 });
        await pressTwice(() => device.app.saveScore());
        await device.app.saveScore();
        assert.equal(storage.rounds()[1].scores[a].score, 79);
        device.edit(1);
        await pressTwice(() => device.app.deleteRound());
        device.type({ 'course-name-input': '新しいコース' });
        await pressTwice(() => device.app.addCourseName());
        assert.ok(!device.seen.alerts.some((message) => /まだ保存されていません/.test(message)), device.seen.alerts.join());
        assert.equal(storage.rounds().length, 4);
    });

    test(`${app.file}: 編集の保存を待つ間に別の回を開いても、達成記録が別の回に混ざらない`, async (t) => {
        const { storage, device } = await opened(t);
        device.edit(1).type({ [`score-${a}`]: 95, 'eagle-input': a, 'eagle-hole': 3 });
        device.line.during = () => {
            device.edit(3);
            device.type({ 'albatross-input': b, 'albatross-hole': 5 });
        };
        await device.app.saveScore();
        const saved = storage.read('data-2026.json');
        assert.deepEqual(saved.eagles, [{ user: a, date: '2026-02-10', course: 'サカワ', hole: 3 }]);
        assert.deepEqual(saved.albatrosses, []);
        assert.equal(saved.rounds[1].scores[a].score, 95);
        assert.equal(device.app.getState().editing.round.date, '2026-04-10', '後から開いた編集は続けられる');
        assert.equal(device.elements['albatross-hole'].value, '5');
    });

    test(`${app.file}: 通信に失敗した自分のスコアと削除も、もう一度押せば保存される`, async (t) => {
        const { storage, device } = await opened(t);
        device.line.down = true;
        await device.saveMine('2026-06-10', 88);
        assert.equal(device.elements['my-input-score'].value, '88');
        await device.edit(1).app.deleteRound();
        assert.equal(device.app.getState().yearData[2026].rounds.length, 5);
        assert.ok(device.app.getState().editing);
        device.line.down = false;
        await device.app.deleteRound();
        await device.app.saveMyScore();
        assert.deepEqual(storage.rounds().map((r) => r.date), ['2026-01-10', '2026-03-10', '2026-04-10', '2026-05-10', '2026-06-10']);
    });

    test(`${app.file}: 保存できなかった入力は、ほかのタブを見て戻っても、日付も含めて残る`, async (t) => {
        const { storage, device } = await opened(t);
        const { app: screen, elements } = device;
        const type = () => device.type({ 'input-date': '2026-06-11', 'input-course': '一括', 'input-year': 2026, [`score-${a}`]: 91, [`score-${b}`]: 92, 'eagle-input': b, 'eagle-hole': 4 });
        screen.setupInputForm();
        type();
        elements['score-inputs'].innerHTML = '入力した欄';
        device.line.down = true;
        await device.saveMine('2026-06-10', 88);
        await screen.saveScore();
        device.line.down = false;
        ['scores', 'my-input', 'bulk-input'].forEach((id) => screen.switchTab(id));
        await screen.refreshData();
        assert.equal(elements['eagle-input'].value, b, '達成した人の選択も残る');
        assert.equal(elements['score-inputs'].innerHTML, '入力した欄', '一括入力の欄を作り直さない');
        await screen.saveMyScore();
        await screen.saveScore();
        assert.deepEqual(storage.rounds().slice(-2).map((r) => [r.date, Object.keys(r.scores).length]), [['2026-06-10', 1], ['2026-06-11', 2]]);
        assert.deepEqual(storage.read('data-2026.json').eagles, [{ user: b, date: '2026-06-11', course: '一括', hole: 4 }]);
        assert.notEqual(elements['score-inputs'].innerHTML, '入力した欄', '保存できたら空に戻す');
        assert.equal(elements['my-input-date'].value, '2026-12-29');

        // 自分で新しく始めたとき・編集を始めたとき・人が替わったときは、前の入力を残さない
        for (const restart of [() => screen.resetInputForm(), () => screen.editRound(0, '2026'), async () => { screen.logout(); await screen.login(b); }]) {
            screen.resetInputForm();
            type();
            device.line.down = true;
            await device.saveMine('2026-06-10', 88);
            await screen.saveScore();
            device.line.down = false;
            elements['score-inputs'].innerHTML = '入力した欄';
            await restart();
            assert.notEqual(elements['score-inputs'].innerHTML, '入力した欄');
            assert.equal(elements['eagle-hole'].value, '', '前の回の達成記録を、別の回に付けない');
        }
        assert.equal(elements['my-input-score'].value, '');
        assert.equal(elements['my-input-date'].value, '2026-12-29');
    });

    test(`${app.file}: 保存の直後に読み直せなくても、手元には保存先と同じ内容が入る`, async (t) => {
        const { storage, device } = await opened(t);
        device.edit(1).type({ 'input-date': '2026-06-01', [`score-${a}`]: 95, 'hole-in-one-input': b, 'hole-in-one-hole': 7 });
        // 編集の前の読み直しは通し、保存した後の読み直しだけを失敗させる
        device.line.failGet = (query) => query.year && device.seen.posts.length > 0;
        await device.app.saveScore();
        assert.match(device.seen.alerts.at(-1), /保存しました/);
        assert.deepEqual(plain(device.app.getState().yearData[2026]), storage.read('data-2026.json'));
    });

    // ===== 年をまたいだとき =====
    test(`${app.file}: 12月に開いたままの画面でも、1月には新しい年度を選べて、前の年度に入れる前に確かめる`, async (t) => {
        const { storage, device } = await opened(t, { now: '2026-12-30T12:00:00' });
        assert.doesNotMatch(device.elements['my-input-year'].innerHTML, /2027/);
        device.clock.now = '2027-01-10T12:00:00';

        device.answers.confirm = false;
        await device.saveMine('2027-01-10', 88, { year: 2026 });
        assert.match(device.seen.confirms.at(-1), /日付は2027年ですが、2026年度/);
        assert.equal(device.seen.posts.length, 0);
        assert.match(device.elements['my-input-year'].innerHTML, /value="2027"/, '選び直せるように、新しい年度を足す');

        await device.saveMine('2027-01-10', 88, { year: 2027 });
        assert.equal(storage.rounds().length, 5);
        assert.equal(storage.read('data-2027.json').rounds.length, 1);
        assert.equal(storage.read('data-2027.json').cupName, app.prefix ? '近藤杯' : '渡邉杯', '名前を決める前の年度にも、正しい名前が入る');

        // 前の年度の最後の回を1月に行ったときは、確かめたうえで入れられる
        device.answers.confirm = true;
        await device.saveMine('2027-01-10', 88, { year: 2026 });
        assert.equal(storage.rounds().length, 6);
        const asked = device.seen.confirms.length;
        device.edit(5).type({ [`score-${a}`]: 87 });
        device.type({ 'input-date': '2027-01-10' });
        await device.app.saveScore();
        assert.equal(storage.rounds()[5].scores[a].score, 87);
        assert.ok(!device.seen.confirms.slice(asked).some((message) => /日付は/.test(message)), '日付を変えない編集では聞かない');
    });

    test(`${app.file}: 一括入力でも、日付と年度が違えば確かめる`, async (t) => {
        const { device } = await opened(t);
        device.answers.confirm = false;
        device.app.setupInputForm();
        device.type({ 'input-date': '2027-01-10', 'input-course': 'サカワ', 'input-year': 2026 });
        app.users.forEach((u) => device.type({ [`score-${u}`]: 90, [`putt-${u}`]: 36, [`paron-${u}`]: 20 }));
        await device.app.saveScore();
        assert.match(device.seen.confirms.at(-1), /日付は2027年ですが、2026年度/);
        assert.equal(device.seen.posts.length, 0);
    });

    test(`${app.file}: 開いたまま日が変わり、日付がそのままなら確かめる`, async (t) => {
        const { storage, device } = await opened(t, { now: '2026-12-29T12:00:00' });
        device.app.setupInputForm();
        device.clock.now = '2027-01-10T12:00:00';
        const bulk = Object.fromEntries(app.users.map((u) => [`score-${u}`, 90]));
        device.answers.confirm = false;
        await device.saveMine('2026-12-29', 88);
        assert.match(device.seen.confirms.at(-1), /日付が 2026-12-29 のまま/);
        device.type({ 'input-date': '2026-12-29', 'input-course': 'サカワ', 'input-year': 2026, ...bulk });
        await device.app.saveScore();
        assert.match(device.seen.confirms.at(-1), /日付が 2026-12-29 のまま/);
        assert.equal(device.seen.posts.length, 0);

        device.answers.confirm = true;
        const asked = device.seen.confirms.length;
        await device.saveMine('2026-12-28', 88);
        assert.equal(device.seen.confirms.length, asked, '自分で選んだ日付なら聞かない');
        assert.equal(storage.rounds().length, 6);
        const editor = await openDevice(app, storage, { now: '2026-12-29T12:00:00' }).open();
        editor.clock.now = '2027-01-10T12:00:00';
        editor.edit(5).type({ 'input-date': '2026-12-29' });
        await editor.app.saveScore();
        assert.ok(!editor.seen.confirms.some((message) => /のままです/.test(message)), '編集で入れた日付なら聞かない');
        assert.equal(storage.rounds()[5].date, '2026-12-29');
    });

    test(`${app.file}: 朝早くに開いても、日付の初期値はその日になる`, async (t) => {
        const { device } = await opened(t, { now: '2027-01-01T07:30:00' });
        device.app.setupInputForm();
        assert.equal(device.elements['my-input-date'].value, '2027-01-01');
        assert.equal(device.elements['input-date'].value, '2027-01-01');
        assert.equal(device.elements['my-input-year'].value, '2027');
    });

    // ===== 読み込みに失敗したとき =====
    test(`${app.file}: 開いたときに一部でも読み込めなければ、知らせて、もう一度読み込んでもらう`, async (t) => {
        quiet(t);
        const storage = await openStorage(app);
        for (const failGet of [() => true, (q) => q.action === 'config', (q) => q.action === 'years', (q) => q.year === '2026']) {
            const device = openDevice(app, storage);
            device.line.failGet = failGet;
            await device.app.initApp();
            const box = device.elements['user-buttons'];
            assert.match(box.innerHTML, /読み込めませんでした[\s\S]*location\.reload/);
            assert.equal(box.children.length, 0, '名前のボタンを出さない');
        }
        const device = await openDevice(app, storage).open();
        assert.equal(device.elements['user-buttons'].children.length, app.users.length);
    });

    test(`${app.file}: 最新データの取得に失敗したら、取得したと言わず、今の表示を残す`, async (t) => {
        const { device } = await opened(t);
        const before = plain(device.app.getState().yearData);
        for (const failGet of [() => true, (q) => q.action === 'config', (q) => q.action === 'years', (q) => q.year === '2026']) {
            device.line.failGet = failGet;
            await device.app.refreshData();
            assert.match(device.seen.alerts.at(-1), /取得できませんでした/);
        }
        assert.deepEqual(plain(device.app.getState().yearData), before);
        assert.equal(device.seen.alerts.length, 4);
        device.line.failGet = null;
        await device.app.refreshData();
        assert.equal(device.seen.alerts.at(-1), '最新データを取得しました');
    });

    // ===== 取り込み =====
    test(`${app.file}: 取り込みは、ファイルにある年度だけを保存する`, async (t) => {
        const { storage, device } = await opened(t);
        const round = { date: '2025-05-01', course: 'サカワ', scores: { [a]: s(99) } };
        device.app.importData({ target: { files: [{ years: { 2025: { rounds: [round] } }, handicaps: {}, cupNames: { 2025: '前の杯' } }] } });
        await device.seen.imported;
        assert.deepEqual(device.seen.posts.map((p) => p.year), [2025]);
        assert.equal(storage.read('data-2025.json').cupName, '前の杯');
        device.app.importData({ target: { files: [{ ...storage.read('data-2025.json'), rounds: [{ ...round, date: '2025-06-01' }] }] } });
        await device.seen.imported;
        assert.equal(storage.read('data-2025.json').rounds.length, 2);
        assert.deepEqual(plain(device.app.getState().availableYears), [2025, 2026]);
        assert.equal(device.seen.alerts.filter((m) => m === 'データをインポートしました').length, 2);
    });
}

test('年度の全部を置き換える古い画面の削除は、断って、開き直してもらう', async (t) => {
    quiet(t);
    for (const app of APPS) {
        const storage = await openStorage(app);
        const before = new Map(storage.store);
        const old = storage.read('data-2026.json');
        const response = await storage.handler({
            requestContext: { http: { method: 'POST' } }, queryStringParameters: app.prefix ? { group: 'kondo' } : {},
            body: JSON.stringify({ ...old, rounds: old.rounds.slice(1), replaceMode: true }),
        });
        assert.equal(response.statusCode, 400);
        assert.match(JSON.parse(response.body).error, /画面が古い[\s\S]*開き直して/);
        assert.deepEqual(new Map(storage.store), before);
    }
});

test('年度ごとのハンディキャップを知らない古い画面が設定を保存しても、固定した値は消えない', async (t) => {
    quiet(t);
    for (const app of APPS) {
        const storage = await openStorage(app);
        const values = Object.fromEntries(app.users.map((u) => [u, 12.3]));
        const at = (month) => ({ values, fixedAt: `2026-${month}-05T00:00:00.000Z` });
        const query = { action: 'config', ...(app.prefix ? { group: 'kondo' } : {}) };
        const save = async (config) => {
            const response = await storage.handler({ requestContext: { http: { method: 'POST' } }, queryStringParameters: query, body: JSON.stringify(config) });
            assert.equal(response.statusCode, 200);
        };
        const { handicapsByYear: none, ...oldConfig } = storage.read('config.json');
        assert.equal(none, undefined);
        await save(oldConfig);
        assert.ok(!('handicapsByYear' in storage.read('config.json')), '固定していなければ、項目を増やさない');

        const fixed = { 2026: { ...at('01'), fromJuly: at('07') } };
        await save({ ...oldConfig, handicapsByYear: fixed });
        await save({ ...oldConfig, courseNames: ['古い画面から足したコース'] });
        assert.deepEqual(storage.read('config.json').handicapsByYear, fixed);
        assert.deepEqual(storage.read('config.json').courseNames, ['古い画面から足したコース']);

        await save({ ...oldConfig, handicapsByYear: { 2026: { ...at('03') }, 2027: at('12') } });
        assert.deepEqual(storage.read('config.json').handicapsByYear, { 2026: { ...at('03'), fromJuly: at('07') }, 2027: at('12') });
    }
});

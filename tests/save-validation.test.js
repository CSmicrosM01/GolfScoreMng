// 保存の前に、データの形と範囲を確かめることのテスト (node --test tests/save-validation.test.js)
//
// 保存の入り口にはログインが無いため、画面を通さずに送られたデータもここで断る。
// 正しい保存まで断ると、メンバーがスコアを入れられなくなる。通る方も実データで確かめる。
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { registerHooks } = require('node:module');
const { pathToFileURL } = require('node:url');
const { SURVEY_SECTIONS } = require('../survey/questions.js');
const { MEMBERS, allQuestions, toPayload } = require('../survey/logic.js');

const FIXTURES = path.join(__dirname, 'fixtures');
const readFixture = (name) => JSON.parse(fs.readFileSync(path.join(FIXTURES, name), 'utf8'));
const NOW = new Date('2026-12-29T03:00:00Z');

// AWS の部品は手元に入れていないため、メモリ上の保存先に差し替える
const fakeS3 = pathToFileURL(path.join(FIXTURES, 'fake-s3.mjs')).href;
registerHooks({
    resolve: (specifier, context, next) => (specifier === '@aws-sdk/client-s3'
        ? { url: fakeS3, shortCircuit: true }
        : next(specifier, context)),
});
process.env.BUCKET_NAME = 'fake';

const loadRules = () => import('../lambda/validate.mjs');
const score = (extra = {}) => ({ score: 90, putt: 36, parOn: 22.2, ...extra });
const round = (extra = {}) => ({ roundNumber: 1, date: '2026-12-29', course: 'サカワ', scores: { 松本: score() }, ...extra });
const yearData = (extra = {}) => ({ year: 2026, rounds: [round()], holeInOnes: [], eagles: [], albatrosses: [], cupName: '正本 杯', ...extra });
const config = (extra = {}) => ({ ...readFixture('config.json'), ...extra });
const badText = ['<b>太字</b>', '向きを変える\u202e記号', '見えない\u2028改行', 'x" onfocus="y', '改行\n入り', '', ' ', 'あ'.repeat(51), 12, null];

test('実データの写しは、すべて保存できる', async () => {
    const { validateYearData, validateConfig } = await loadRules();
    for (const name of ['data-2025.json', 'data-2026.json']) {
        assert.doesNotThrow(() => validateYearData(readFixture(name), '', NOW), name);
    }
    assert.doesNotThrow(() => validateConfig(config(), '', NOW));
});

test('年度ごとのハンディキャップと、追加したコース名の入った設定も保存できる', async () => {
    const { validateConfig } = await loadRules();
    const { handicaps } = config();
    const fixed = { values: handicaps, fixedAt: '2026-12-29T02:46:06.161Z' };
    assert.doesNotThrow(() => validateConfig(config({ courseNames: ["St. Andrew's & Co", 'サカワ'], handicapsByYear: { 2026: { fromJuly: fixed }, 2027: { ...fixed, fromJuly: fixed } } }), '', NOW));
    assert.doesNotThrow(() => validateConfig({ availableYears: [2026], handicaps: { 近藤: 0, 鹿中: 12.3 }, courseNames: [] }, 'kondo', NOW));
});

test('新しい年度・翌年1月のラウンド・達成記録・コース名の変更も保存できる', async () => {
    const { validateYearData } = await loadRules();
    const hole = { user: '内藤', date: '2026-12-29', course: 'サカワ', hole: 18 };
    for (const data of [
        yearData({ year: 2027, rounds: [round({ date: '2027-01-10' })], cupName: '渡邉杯' }),
        yearData({ rounds: [round({ date: '2027-01-31' })] }),
        yearData({ rounds: [round({ scores: { 松本: { score: 50 }, 内藤: { score: 200, putt: 80, parOn: 100 } } })] }),
        yearData({ holeInOnes: [hole], eagles: [hole], albatrosses: [hole] }),
        yearData({ deleteRound: { date: '2026-12-29', course: '<b>前に入っていた変な名前</b>' } }),
        yearData({ rounds: [] }),
    ]) assert.doesNotThrow(() => validateYearData(data, '', NOW), JSON.stringify(data));
    assert.doesNotThrow(() => validateYearData(yearData({ rounds: [round({ scores: { 鹿中: score() } })], cupName: '北見カップ' }), 'kondo', NOW));
});

test('年度データの年度・日付・コース名・名前・スコアがおかしければ断る', async () => {
    const { validateYearData } = await loadRules();
    const hole = { user: '内藤', date: '2026-12-29', course: 'サカワ', hole: 1 };
    const withRound = (extra) => yearData({ rounds: [round(extra)] });
    const withScore = (extra) => withRound({ scores: { 松本: score(extra) } });
    const cases = [
        null, [], 'text', {},
        ...['2026', 'なんでも/test', '../config', 2024, 2028, 2026.5, null, undefined].map((year) => yearData({ year })),
        ...['2026-02-30', '2026-13-01', '2025-12-31', '2027-02-01', '2026/12/29', '', 20261229, null].map((date) => withRound({ date })),
        ...badText.map((course) => withRound({ course })),
        ...badText.map((cupName) => yearData({ cupName })), yearData({ cupName: 'あ'.repeat(21) }),
        withRound({ scores: { 知らない人: score() } }), withRound({ scores: { constructor: score() } }), withRound({ scores: {} }), withRound({ scores: [] }), withRound({ scores: null }),
        ...[49, 201, 90.5, '90', null, undefined].map((value) => withScore({ score: value })),
        ...[9, 81, 30.5, '30', null].map((putt) => withScore({ putt })),
        ...[-1, 101, '20', null, { par3: 1 }].map((parOn) => withScore({ parOn })),
        withRound({ scores: { 松本: null } }), withScore({ memo: 'x' }),
        withRound({ roundNumber: '1' }), withRound({ roundNumber: 0 }), withRound({ memo: 'x' }),
        yearData({ rounds: undefined }), yearData({ rounds: {} }), yearData({ rounds: Array(101).fill(round()) }),
        yearData({ memo: 'x' }), yearData({ replaceMode: 'yes' }), yearData({ replaceMode: true }), yearData({ deleteRound: 'x' }), yearData({ deleteRound: { date: '2026-12-29', course: 'サカワ', memo: 'x' } }),
        ...['holeInOnes', 'eagles', 'albatrosses'].flatMap((key) => [
            'x', [null], [{ ...hole, user: '知らない人' }], [{ ...hole, hole: 0 }], [{ ...hole, hole: 19 }], [{ ...hole, hole: '1' }],
            [{ ...hole, course: '<b>' }], [{ ...hole, date: 'x' }], [{ ...hole, memo: 'x' }],
        ].map((value) => yearData({ [key]: value }))),
        JSON.parse('{"year":2026,"rounds":[],"__proto__":{"x":1}}'),
    ];
    for (const data of cases) {
        assert.throws(() => validateYearData(data, '', NOW), { statusCode: 400 }, JSON.stringify(data)?.slice(0, 200));
    }
    assert.throws(() => validateYearData(yearData(), 'kondo', NOW), { statusCode: 400 }, 'ほかのグループの人の名前');
});

test('設定の年度・ハンディキャップ・コースがおかしければ断る', async () => {
    const { validateConfig } = await loadRules();
    const { handicaps } = config();
    const fixed = { values: handicaps, fixedAt: '2026-12-29T02:46:06.161Z' };
    const cases = [
        null, [], {},
        ...[undefined, 'x', ['2026'], [2024], [2028]].map((availableYears) => config({ availableYears })),
        ...[undefined, {}, { ...handicaps, 知らない人: 1 }, { ...handicaps, 松本: '17' }, { ...handicaps, 松本: -1 }, { ...handicaps, 松本: 200 }].map((value) => config({ handicaps: value })),
        ...['x', ['<b>'], [''], [1], Array(301).fill('サカワ')].map((courseNames) => config({ courseNames })),
        ...['x', { '<b>': { rating: 72, slope: 113, par: 72 } }, { サカワ: { rating: 72, slope: 0 } }, { サカワ: { rating: '72', slope: 113 } }, { サカワ: { rating: 72, slope: 113, memo: 'x' } }].map((courses) => config({ courses })),
        ...['x', 1, '2026-12-29', '<b>'].map((handicapUpdatedAt) => config({ handicapUpdatedAt })),
        ...['x', { 2024: fixed }, { abcd: fixed }, { 2026: 'x' }, { 2026: { values: handicaps } }, { 2026: { fixedAt: fixed.fixedAt } }, { 2026: { fromJuly: { values: {}, fixedAt: fixed.fixedAt } } }, { 2026: { fromJuly: { ...fixed, fromJuly: fixed } } }, { 2026: { ...fixed, memo: 'x' } }].map((handicapsByYear) => config({ handicapsByYear })),
        config({ memo: 'x' }),
    ];
    for (const data of cases) {
        assert.throws(() => validateConfig(data, '', NOW), { statusCode: 400 }, JSON.stringify(data)?.slice(0, 200));
    }
});

// どの質問にも一番長い答えを入れた回答
function longestAnswers() {
    return Object.fromEntries(allQuestions(SURVEY_SECTIONS).map((q) => {
        const text = '<あ>\n'.repeat(250);
        if (q.freeText) return [q.id, { text }];
        if (q.multiple) return [q.id, { values: q.options.map((o) => o.value) }];
        return [q.id, { value: (q.options.find((o) => o.textLabel) || q.options[0]).value, text }];
    }));
}

test('アンケートの回答は、本人の保存先にだけ、画面が送る形で保存できる', async () => {
    const { validateSurvey } = await loadRules();
    const answers = longestAnswers();
    MEMBERS.forEach((user, i) => {
        const payload = toPayload(allQuestions(SURVEY_SECTIONS), user, answers, NOW);
        assert.doesNotThrow(() => validateSurvey(payload, `survey2027-${i + 1}`), user);
        assert.throws(() => validateSurvey(payload, `survey2027-${(i + 1) % 6 + 1}`), { statusCode: 400 }, `${user}の回答を別の人の保存先へ`);
    });

    const payload = toPayload(allQuestions(SURVEY_SECTIONS), '松本', {}, NOW);
    for (const data of [
        null, {}, { ...payload, survey: 'x' }, { ...payload, answeredAt: 'x' }, { ...payload, answers: [] }, { ...payload, memo: 'x' },
        ...['x', { value: 1 }, { value: 'あ'.repeat(61) }, { values: 'x' }, { values: [1] }, { values: Array(51).fill('x') }, { text: 1 }, { text: 'あ'.repeat(1001) }, { text: 'a', memo: 'x' }].map((method) => ({ ...payload, answers: { method } })),
        { ...payload, answers: { '<b>': { value: 'x' } } },
        { ...payload, answers: Object.fromEntries(Array.from({ length: 101 }, (_, i) => [`q${i}`, { value: 'x' }])) },
    ]) assert.throws(() => validateSurvey(data, 'survey2027-1'), { statusCode: 400 }, JSON.stringify(data)?.slice(0, 200));
});

test('断る理由は、画面にそのまま出せる日本語で、送られてきた文字を含めない', async () => {
    const { validateYearData } = await loadRules();
    const message = (data) => { try { validateYearData(data, '', NOW); return ''; } catch (error) { return error.message; } };
    assert.match(message(yearData({ rounds: [round({ scores: { 松本: score({ score: 300 }) } })] })), /2026-12-29.*松本さんのスコア.*50.*200/);
    assert.match(message(yearData({ rounds: [round({ course: '<b>' })] })), /コース名/);
    assert.doesNotMatch(message(yearData({ rounds: [round({ course: '<b>', date: '<i>' })] })), /[<>]/);
    assert.doesNotMatch(message(yearData({ '<b>': 1 })), /[<>]/);
});

// ===== 保存の入り口を通した確認 =====
async function openEntrance() {
    const { store } = await import(fakeS3);
    const { handler } = await import('../lambda/index.mjs');
    store.clear();
    store.set('config.json', JSON.stringify(readFixture('config.json')));
    store.set('data-2026.json', JSON.stringify(readFixture('data-2026.json')));
    const call = async (method, query, body, extra = {}) => {
        const response = await handler({
            requestContext: { http: { method } },
            queryStringParameters: query,
            body: typeof body === 'string' ? body : JSON.stringify(body),
            ...extra,
        });
        return { status: response.statusCode, body: JSON.parse(response.body) };
    };
    return { store, call };
}

function quiet(t) {
    for (const name of ['log', 'warn', 'error']) t.mock.method(console, name, () => {});
}

test('おかしいデータは、保存先に何も書かずに断り、理由を返す', async (t) => {
    quiet(t);
    const { store, call } = await openEntrance();
    const before = new Map(store);
    const responses = [
        await call('POST', {}, yearData({ year: 'なんでも/test' })),
        await call('POST', {}, yearData({ rounds: [round({ course: '<img src=x>' })] })),
        await call('POST', {}, yearData({ rounds: [round({ scores: { 松本: { score: '<b>' } } })] })),
        await call('POST', {}, yearData({ replaceMode: true })),
        await call('POST', { action: 'config' }, config({ courseNames: ['<img src=x>'] })),
        await call('POST', { group: 'other' }, yearData()),
        await call('POST', { group: 'constructor' }, yearData()),
        await call('POST', { group: 'other', action: 'config' }, config()),
        await call('POST', { group: 'survey2027-7', action: 'config' }, config()),
        await call('POST', { group: 'survey2027-1', action: 'config' }, config()),
        await call('POST', { group: 'survey2027-1' }, yearData()),
        await call('POST', { group: 'kondo' }, yearData()),
        await call('POST', {}, 'null'),
        await call('POST', {}, '{'),
        await call('POST', {}, undefined),
        await call('POST', {}, `{"year":2026,"rounds":[]${' '.repeat(200000)}}`),
        await call('GET', { year: '../config' }),
        await call('GET', { group: 'other', action: 'config' }),
    ];
    for (const [i, { status, body }] of responses.entries()) {
        assert.equal(status, 400, `${i}番目`);
        assert.ok(body.error, `${i}番目`);
    }
    assert.deepEqual(new Map(store), before);
});

test('正しいデータは今までどおり、ほかの人のスコアと合わせて保存する', async (t) => {
    quiet(t);
    const { store, call } = await openEntrance();
    const count = readFixture('data-2026.json').rounds.length;

    assert.equal((await call('POST', {}, yearData({ rounds: [round({ date: '2026-12-30' })] }))).status, 200);
    const encoded = Buffer.from(JSON.stringify(yearData({ rounds: [round({ date: '2026-12-30', scores: { 内藤: score() } })] }))).toString('base64');
    assert.equal((await call('POST', {}, encoded, { isBase64Encoded: true })).status, 200);
    const saved = (await call('GET', { year: '2026' })).body;
    assert.equal(saved.rounds.length, count + 1);
    assert.deepEqual(Object.keys(saved.rounds.at(-1).scores), ['松本', '内藤']);

    assert.equal((await call('POST', {}, yearData({ deleteRound: { date: 'x', course: 'x' } }))).status, 200);
    assert.deepEqual(Object.keys(JSON.parse(store.get('data-2026.json'))), ['year', 'rounds', 'holeInOnes', 'eagles', 'albatrosses', 'cupName']);

    assert.equal((await call('POST', { group: 'kondo' }, yearData({ rounds: [round({ scores: { 近藤: score(), 鹿中: score() } })] }))).status, 200);
    assert.equal((await call('POST', { action: 'config' }, config({ courseNames: ['サカワ'] }))).status, 200);
    const survey = toPayload(allQuestions(SURVEY_SECTIONS), '松本', longestAnswers(), NOW);
    assert.equal((await call('POST', { group: 'survey2027-1', action: 'config' }, survey)).status, 200);
    assert.deepEqual((await call('GET', { group: 'survey2027-1', action: 'config' })).body, survey);
    assert.deepEqual((await call('GET', { action: 'years' })).body, { years: [2026] });
});

test('今までの分と合わせて上限を超える保存は断り、その後もふつうに保存と削除ができる', async (t) => {
    quiet(t);
    const { store, call } = await openEntrance();
    const before = new Map(store);
    const days = Array.from({ length: 100 }, (_, i) => round({ course: `コース${i}` }));
    assert.equal((await call('POST', {}, yearData({ rounds: days }))).status, 400);
    const holes = Array.from({ length: 101 }, (_, i) => ({ user: '内藤', date: '2026-12-29', course: `コース${i}`, hole: 1 }));
    assert.equal((await call('POST', {}, yearData({ eagles: holes.slice(0, 60) }))).status, 200);
    assert.equal((await call('POST', {}, yearData({ eagles: holes.slice(60) }))).status, 400);

    store.set('data-2026.json', before.get('data-2026.json'));
    const mine = readFixture('data-2026.json');
    assert.equal((await call('POST', {}, { ...mine, rounds: [...mine.rounds, round({ date: '2026-12-30' })] })).status, 200);
    assert.equal((await call('POST', {}, yearData({ rounds: [], deleteRound: { date: mine.rounds[0].date, course: mine.rounds[0].course } }))).status, 200);
});

test('中で起きた失敗の詳しい内容は、外に返さない', async (t) => {
    quiet(t);
    const { store, call } = await openEntrance();
    store.set('data-2026.json', '{ こわれたデータ');
    const { status, body } = await call('GET', { year: '2026' });
    assert.equal(status, 500);
    assert.deepEqual(Object.keys(body), ['error']);
    assert.doesNotMatch(body.error, /JSON|at |mjs/);
});

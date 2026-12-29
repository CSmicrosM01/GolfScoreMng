// 2027年ルール案アンケートの、回答の検証と集計のテスト (node --test tests/survey.test.js)
const test = require('node:test');
const assert = require('node:assert/strict');

const { SURVEY_SECTIONS } = require('../survey/questions.js');
const {
    MEMBERS, groupFor, allQuestions, isVisible, findMissing, cleanAnswers, toPayload, parseResponse, startingAnswers, tally,
} = require('../survey/logic.js');

const QUESTIONS = allQuestions(SURVEY_SECTIONS);
const byId = (id) => QUESTIONS.find((q) => q.id === id);
const pick = (value, text) => (text === undefined ? { value } : { value, text });

const COMPLETE = {
    method: pick('gross'), count: pick('best8'), minimum: pick('three'), shortfall: pick('all'),
    lunch: pick('keep'), cupName: pick('keep'), awardCount: pick('2'), parOnAward: pick('keep'),
    improvementAward: pick('replace'), candidates: { values: ['par3', 'par5'] }, extraInput: pick('yes'), prize: pick('keep'),
};

test('回答の保存先は1人1つで、保存APIのグループ名の決まり (英小文字・数字・ハイフン20字まで) に合う', () => {
    const groups = MEMBERS.map(groupFor);
    assert.equal(new Set(groups).size, 6);
    groups.forEach((g) => assert.match(g, /^[a-z0-9-]{1,20}$/));
    assert.throws(() => groupFor('知らない人'));
});

test('除外と決まったニアピン・ドラコンが、候補に入っていない', () => {
    const text = JSON.stringify(SURVEY_SECTIONS);
    assert.doesNotMatch(text, /ドラコン|ニアピン/);
});

test('特別賞の候補が、まとめ資料の候補とそろっている', () => {
    assert.deepEqual(byId('candidates').options.map((o) => o.value), [
        'personalBest', 'fewestPutts', 'birdies', 'bestWorst', 'attendance', 'fewestOb', 'backNine', 'upsets', 'par3', 'par5', 'par4',
    ]);
});

test('質問と選択肢の id は重ならない', () => {
    assert.equal(new Set(QUESTIONS.map((q) => q.id)).size, QUESTIONS.length);
    QUESTIONS.filter((q) => q.options).forEach((q) => {
        assert.equal(new Set(q.options.map((o) => o.value)).size, q.options.length, q.id);
    });
});

test('最低参加回数を「対象回数以上」にした人には、足りない人の扱いを聞かない', () => {
    assert.equal(isVisible(byId('shortfall'), { minimum: pick('target') }), false);
    assert.equal(isVisible(byId('shortfall'), { minimum: pick('three') }), true);
    assert.equal(isVisible(byId('shortfall'), {}), true);
    // 「出た回数の半分」なら、足りない人は出ない
    assert.equal(isVisible(byId('shortfall'), { minimum: pick('three'), count: pick('half') }), false);
});

test('答えていない質問だけが、未回答として返る', () => {
    assert.deepEqual(findMissing(QUESTIONS, COMPLETE), []);
    const { prize, ...withoutPrize } = COMPLETE;
    assert.deepEqual(findMissing(QUESTIONS, withoutPrize), ['prize']);
    const { shortfall, ...noShortfall } = COMPLETE;
    assert.deepEqual(findMissing(QUESTIONS, { ...noShortfall, minimum: pick('target') }), []);
});

test('候補の複数選択と自由記入は、空でも送れる', () => {
    const { candidates, ...rest } = COMPLETE;
    assert.deepEqual(findMissing(QUESTIONS, rest), []);
});

test('アプリの改善の質問は、答えなくても送れる (質問を足す前に送った回答も、そのまま使える)', () => {
    assert.deepEqual(QUESTIONS.slice(-3).map((q) => q.id), ['appTrouble', 'appRequest', 'comment']);
    assert.deepEqual(findMissing(QUESTIONS, COMPLETE), []);
    const before = toPayload(QUESTIONS, '内藤', COMPLETE, new Date('2026-12-29T01:17:51Z'));
    assert.deepEqual(parseResponse(QUESTIONS, '内藤', before).answers, COMPLETE);
});

test('アプリの改善の回答が、保存と集計に入る', () => {
    const answers = { ...COMPLETE, appTrouble: { values: ['input', 'phone'] }, appRequest: { text: ' 文字を大きく ' } };
    const saved = parseResponse(QUESTIONS, '内藤', toPayload(QUESTIONS, '内藤', answers, new Date()));
    const of = (id) => tally(QUESTIONS, [saved]).find((r) => r.id === id);
    assert.deepEqual(of('appTrouble').options.filter((o) => o.voters.length).map((o) => o.value), ['input', 'phone']);
    assert.deepEqual(of('appRequest').notes, [{ user: '内藤', text: '文字を大きく' }]);
});

test('「その他」は、中身が空白だけなら未回答として扱う', () => {
    assert.deepEqual(findMissing(QUESTIONS, { ...COMPLETE, count: pick('other', '  ') }), ['count']);
    assert.deepEqual(findMissing(QUESTIONS, { ...COMPLETE, count: pick('other', '6回') }), []);
});

test('送る前に、見えていない質問・知らない選択肢・余分な記入を落とす', () => {
    const cleaned = cleanAnswers(QUESTIONS, {
        ...COMPLETE,
        minimum: pick('target'),
        lunch: pick('keep', '前に書いた文'),
        prize: pick('hack'),
        candidates: { values: ['par3', 'unknown', 'par3'] },
        comment: { text: `  ${'あ'.repeat(1200)}  ` },
        extra: pick('x'),
    });
    assert.equal(cleaned.shortfall, undefined);
    assert.deepEqual(cleaned.lunch, { value: 'keep' });
    assert.equal(cleaned.prize, undefined);
    assert.deepEqual(cleaned.candidates, { values: ['par3'] });
    assert.equal(cleaned.comment.text.length, 1000);
    assert.equal(cleaned.extra, undefined);
});

test('元の回答を書き換えない', () => {
    const before = JSON.stringify(COMPLETE);
    cleanAnswers(QUESTIONS, COMPLETE);
    assert.equal(JSON.stringify(COMPLETE), before);
});

test('保存した回答を読み戻せる', () => {
    const payload = toPayload(QUESTIONS, '内藤', COMPLETE, new Date('2026-12-30T01:00:00Z'));
    const parsed = parseResponse(QUESTIONS, '内藤', JSON.parse(JSON.stringify(payload)));
    assert.equal(parsed.user, '内藤');
    assert.equal(parsed.answeredAt, '2026-12-30T01:00:00.000Z');
    assert.deepEqual(parsed.answers.count, { value: 'best8' });
});

test('まだ保存が無いときに保存APIが返す初期値は、未回答として扱う', () => {
    const initial = { availableYears: [], handicaps: { 松本: 0 } };
    assert.equal(parseResponse(QUESTIONS, '松本', initial), null);
    assert.equal(parseResponse(QUESTIONS, '松本', null), null);
});

test('別の人の回答が入っていたら使わない', () => {
    const payload = toPayload(QUESTIONS, '内藤', COMPLETE, new Date());
    assert.equal(parseResponse(QUESTIONS, '松本', payload), null);
});

test('文字でないものが保存されていても、読み込みが止まらない (保存APIはだれでも書けるため)', () => {
    const payload = toPayload(QUESTIONS, '内藤', COMPLETE, new Date());
    const broken = { ...payload, answeredAt: { toString: 1 }, answers: { ...payload.answers, comment: { text: { toString: 1 } } } };
    const parsed = parseResponse(QUESTIONS, '内藤', broken);
    assert.equal(parsed.answers.comment, undefined);
    assert.equal(parsed.answeredAt, '');
});

test('書きかけは、その後に別の端末から送った回答があれば使わない', () => {
    const saved = { user: '内藤', answeredAt: '2026-12-30T02:00:00.000Z', answers: { lunch: pick('stop') } };
    const old = { base: '2026-12-30T01:00:00.000Z', answers: { lunch: pick('keep') } };
    const current = { base: saved.answeredAt, answers: { lunch: pick('change') } };
    assert.deepEqual(startingAnswers(old, saved), { source: 'saved', answers: saved.answers });
    assert.deepEqual(startingAnswers(current, saved), { source: 'draft', answers: current.answers });
    assert.deepEqual(startingAnswers({ base: '', answers: old.answers }, undefined), { source: 'draft', answers: old.answers });
    assert.deepEqual(startingAnswers(null, saved), { source: 'saved', answers: saved.answers });
    assert.deepEqual(startingAnswers(null, undefined), { source: 'none', answers: {} });
    assert.deepEqual(startingAnswers({ base: '' }, undefined), { source: 'none', answers: {} });
});

test('集計は、選択肢ごとの名前と自由記入を返す', () => {
    const responses = [
        { user: '内藤', answers: { count: pick('best5'), candidates: { values: ['par3', 'par5'] }, comment: { text: 'よろしく' } } },
        { user: '松本', answers: { count: pick('other', '6回'), candidates: { values: ['par3'] } } },
    ];
    const result = tally(QUESTIONS, responses);
    const of = (id) => result.find((r) => r.id === id);
    assert.deepEqual(of('count').options.find((o) => o.value === 'best5').voters, ['内藤']);
    assert.deepEqual(of('count').notes, [{ user: '松本', text: '6回' }]);
    assert.deepEqual(of('candidates').options.find((o) => o.value === 'par3').voters, ['内藤', '松本']);
    assert.deepEqual(of('comment').notes, [{ user: '内藤', text: 'よろしく' }]);
});

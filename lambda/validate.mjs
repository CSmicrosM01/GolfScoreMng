// 保存の前に、送られてきたデータの形と範囲を確かめる。
//
// 保存の入り口にはログインが無く、アプリの画面を通さずに送ることもできるため、画面側の確認だけに頼らない。
// 断る理由はアプリの画面にそのまま出る。メンバーが直せる文にし、送られてきた文字は含めない。
// データの項目を増やすときは、ここにも足す（足さないと保存を断る）。

const MAIN_MEMBERS = ['松本', '正本', '渡邉', '近藤', '比企', '内藤'];
// アンケートの保存先の番号は、この並びの順（survey/logic.js の MEMBERS と同じ並びにする）
const SURVEY_ID = '2027-rules';
const SURVEY_USERS = Object.fromEntries(MAIN_MEMBERS.map((user, i) => [`survey2027-${i + 1}`, user]));
const GROUP_MEMBERS = { '': MAIN_MEMBERS, kondo: ['近藤', '鹿中'] };

const FIRST_YEAR = 2025;
const LIMITS = {
    bodyLength: 200000, rounds: 100, achievements: 100, courses: 300, answers: 100, choices: 50,
    courseName: 50, cupName: 20, answerId: 40, answerValue: 60, answerText: 1000, version: 100,
};
// replaceMode は、年度の全部を置き換える古い画面の印。断る理由を伝えるために残してある。
// baseVersion は、送る内容の元にしたデータの印。version は、前の版の画面が、読んだときの印をそのまま送り返してくるもので、使わない
const YEAR_KEYS = ['year', 'rounds', 'holeInOnes', 'eagles', 'albatrosses', 'cupName', 'replaceMode', 'deleteRound', 'baseVersion', 'version'];
const CONFIG_KEYS = ['availableYears', 'handicaps', 'courses', 'handicapUpdatedAt', 'courseNames', 'handicapsByYear', 'baseVersion', 'version'];

export function invalid(message) {
    return Object.assign(new Error(message), { statusCode: 400 });
}

function ensure(condition, message) {
    if (!condition) throw invalid(message);
}

// ===== 部品 =====
const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const isWithin = (value, min, max) => Number.isFinite(value) && value >= min && value <= max;
const isIntegerWithin = (value, min, max) => Number.isInteger(value) && isWithin(value, min, max);
// 値が無い項目は確かめない（省いてよい項目用）
const isOptional = (value, check) => value === undefined || check(value);

// 名前として使う文字。画面の組み立てに使う記号と、改行や文字の向きを変える見えない文字は受け付けない
const isName = (value, maxLength) => typeof value === 'string' && value.trim() !== ''
    && value.length <= maxLength && !/[<>"\u0000-\u001f\u007f\u2028-\u202e\u2066-\u2069]/.test(value);
const isCourseName = (value) => isName(value, LIMITS.courseName);

function isDate(value) {
    if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
    const date = new Date(`${value}T00:00:00Z`);
    return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(value);
}

const isTimestamp = (value) => typeof value === 'string'
    && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?Z$/.test(value) && !Number.isNaN(Date.parse(value));

// 日本時間の来年まで。年末に翌年の準備ができるようにする
const lastYear = (now) => new Date(now.getTime() + 9 * 60 * 60 * 1000).getUTCFullYear() + 1;
const isYear = (value, now) => isIntegerWithin(value, FIRST_YEAR, lastYear(now));

// 今の印と比べるだけで、保存はしない
function ensureBaseVersion(version) {
    ensure(isOptional(version, (v) => typeof v === 'string' && v.length <= LIMITS.version), '見ていた内容の印が正しくありません');
}

function ensureKeys(value, allowed, label) {
    ensure(isObject(value), `${label}の形が正しくありません`);
    ensure(Object.keys(value).every((key) => allowed.includes(key)), `${label}に、使っていない項目が入っています`);
}

function ensureList(value, maxLength, label) {
    ensure(Array.isArray(value) && value.length <= maxLength, `${label}の形が正しくないか、多すぎます（${maxLength}件まで）`);
}

const COURSE_RULE = `コース名は${LIMITS.courseName}文字までで、< > " と改行は使えません`;

// ===== 入り口 =====
export function isKnownGroup(group) {
    return Object.hasOwn(GROUP_MEMBERS, group) || isSurveyGroup(group);
}

export function isSurveyGroup(group) {
    return Object.hasOwn(SURVEY_USERS, group);
}

export function parseBody(event) {
    const { body } = event;
    ensure(typeof body === 'string', 'データがありません');
    // 中身を開く前に大きさで断る。Base64 は元の 4/3 倍の長さになる
    ensure(body.length <= LIMITS.bodyLength * (event.isBase64Encoded ? 4 / 3 : 1), 'データが大きすぎます');
    const text = event.isBase64Encoded ? Buffer.from(body, 'base64').toString('utf-8') : body;
    try {
        return JSON.parse(text);
    } catch {
        throw invalid('データを読み取れませんでした');
    }
}

// ===== 年度データ =====
function validateScore(data, label) {
    ensureKeys(data, ['score', 'putt', 'parOn'], label);
    ensure(isIntegerWithin(data.score, 50, 200), `${label}は、50から200までの整数で入れてください`);
    ensure(isOptional(data.putt, (v) => isIntegerWithin(v, 10, 80)), `${label}のパットは、10から80までの整数で入れてください`);
    ensure(isOptional(data.parOn, (v) => isWithin(v, 0, 100)), `${label}のパーオン率は、0から100までの数で入れてください`);
}

function ensurePlayDate(date, year, label) {
    ensure(isDate(date), `${label}の日付が正しくありません`);
    // 年度の最後の回が翌年の1月になることがある（2025年度は 2026-01-01 にプレーオフをした）
    ensure(date >= `${year}-01-01` && date <= `${year + 1}-01-31`,
        `${date} は${year}年度の日付ではありません。年度と日付を確かめてください`);
}

function validateRound(round, index, year, members) {
    ensureKeys(round, ['roundNumber', 'date', 'course', 'scores'], `${index + 1}件目のラウンド`);
    ensurePlayDate(round.date, year, `${index + 1}件目のラウンド`);
    ensure(isCourseName(round.course), `${round.date} のコース名を確かめてください。${COURSE_RULE}`);
    ensure(isOptional(round.roundNumber, (v) => isIntegerWithin(v, 1, LIMITS.rounds)), `${round.date} の回の番号が正しくありません`);
    ensureKeys(round.scores, members, `${round.date} のスコアの名前`);
    const scores = Object.entries(round.scores);
    ensure(scores.length > 0, `${round.date} のスコアがありません`);
    scores.forEach(([user, data]) => validateScore(data, `${round.date} の${user}さんのスコア`));
}

function validateAchievement(item, label, year, members) {
    ensureKeys(item, ['user', 'date', 'course', 'hole'], label);
    ensure(members.includes(item.user), `${label}の名前が、メンバーにありません`);
    ensurePlayDate(item.date, year, label);
    ensure(isCourseName(item.course), `${label}のコース名を確かめてください。${COURSE_RULE}`);
    ensure(isIntegerWithin(item.hole, 1, 18), `${label}のホールは、1から18までの整数で入れてください`);
}

// 消す回の日付とコース名は、比べるだけで保存しない。前に入ったおかしな名前の回も消せるように、中身は問わない
function validateDeleteRound(target) {
    ensureKeys(target, ['date', 'course'], '消す回');
    ensure(typeof target.date === 'string' && typeof target.course === 'string', '消す回の形が正しくありません');
}

const ACHIEVEMENTS = [['holeInOnes', 'ホールインワン'], ['eagles', 'イーグル'], ['albatrosses', 'アルバトロス']];

// 件数の上限。今までの分と合わせた後にも確かめる。合計が上限を超えて保存されると、
// 開いたままの古い画面は年度の全部を送るため、その後の保存が、すべて断られてしまう
export function ensureYearLimits(data) {
    ensureList(data.rounds, LIMITS.rounds, 'ラウンド');
    ACHIEVEMENTS.filter(([key]) => data[key] !== undefined)
        .forEach(([key, label]) => ensureList(data[key], LIMITS.achievements, label));
}

export function validateYearData(data, group, now = new Date()) {
    const members = GROUP_MEMBERS[group];
    ensureKeys(data, YEAR_KEYS, '年度のデータ');
    ensure(isYear(data.year, now), `年度は、${FIRST_YEAR}から${lastYear(now)}までで指定してください`);
    ensure(isOptional(data.cupName, (v) => isName(v, LIMITS.cupName)), `カップ名は${LIMITS.cupName}文字までで、< > " と改行は使えません`);
    // 古い画面が持っている内容で全部を置き換えると、その後にほかの人が入れたスコアや訂正が消える
    ensure(!data.replaceMode, '画面が古いため、保存しませんでした。アプリを一度閉じて、開き直してください');
    if (data.deleteRound !== undefined) validateDeleteRound(data.deleteRound);
    ensureBaseVersion(data.baseVersion);

    ensureYearLimits(data);
    data.rounds.forEach((round, i) => validateRound(round, i, data.year, members));
    ACHIEVEMENTS.forEach(([key, label]) =>
        (data[key] || []).forEach((item) => validateAchievement(item, label, data.year, members)));
}

// ===== 設定 =====
// 1人分でも抜けると、その人だけ別の計算で順位が出るため、全員分がそろっていることも確かめる
function validateHandicaps(values, members, label) {
    ensureKeys(values, members, label);
    ensure(members.every((user) => isWithin(values[user], 0, 150)), `${label}は、全員分を0から150までの数で入れてください`);
}

function validateFixed(fixed, members, label) {
    validateHandicaps(fixed.values, members, label);
    ensure(isTimestamp(fixed.fixedAt), `${label}の更新日時が正しくありません`);
}

function validateHandicapsByYear(byYear, members, now) {
    ensure(isObject(byYear), '年度ごとのハンディキャップの形が正しくありません');
    Object.entries(byYear).forEach(([year, entry]) => {
        ensure(/^\d{4}$/.test(year) && isYear(Number(year), now), '年度ごとのハンディキャップの年度が正しくありません');
        const label = `${year}年のハンディキャップ`;
        ensureKeys(entry, ['values', 'fixedAt', 'fromJuly'], label);
        // 7月からの値だけを固定した年度もある（2026年）
        if (entry.values !== undefined || entry.fixedAt !== undefined) validateFixed(entry, members, label);
        if (entry.fromJuly !== undefined) {
            ensureKeys(entry.fromJuly, ['values', 'fixedAt'], `${year}年7月からのハンディキャップ`);
            validateFixed(entry.fromJuly, members, `${year}年7月からのハンディキャップ`);
        }
    });
}

function validateCourses(courses) {
    ensure(isObject(courses) && Object.keys(courses).length <= LIMITS.courses, 'コースの設定の形が正しくありません');
    Object.entries(courses).forEach(([name, course]) => {
        ensure(isCourseName(name), COURSE_RULE);
        ensureKeys(course, ['rating', 'slope', 'par'], 'コースの設定');
        ensure(isWithin(course.rating, 40, 100) && isWithin(course.slope, 55, 155)
            && isOptional(course.par, (v) => isWithin(v, 27, 80)), 'コースの設定の数が正しくありません');
    });
}

export function validateConfig(config, group, now = new Date()) {
    const members = GROUP_MEMBERS[group];
    ensureKeys(config, CONFIG_KEYS, '設定');
    ensureBaseVersion(config.baseVersion);
    ensureList(config.availableYears, LIMITS.rounds, '年度の一覧');
    ensure(config.availableYears.every((year) => isYear(year, now)), '年度の一覧が正しくありません');
    validateHandicaps(config.handicaps, members, 'ハンディキャップ');
    ensure(isOptional(config.handicapUpdatedAt, isTimestamp), 'ハンディキャップの更新日時が正しくありません');
    if (config.handicapsByYear !== undefined) validateHandicapsByYear(config.handicapsByYear, members, now);
    if (config.courses !== undefined) validateCourses(config.courses);
    if (config.courseNames !== undefined) {
        ensureList(config.courseNames, LIMITS.courses, 'コース名');
        ensure(config.courseNames.every(isCourseName), COURSE_RULE);
    }
}

// ===== アンケート =====
const isAnswerValue = (value) => isName(value, LIMITS.answerValue);

function validateAnswer([id, answer]) {
    ensure(/^[A-Za-z0-9_-]+$/.test(id) && id.length <= LIMITS.answerId, '質問の指定が正しくありません');
    ensureKeys(answer, ['value', 'values', 'text'], '回答');
    ensure(isOptional(answer.value, isAnswerValue), '回答の形が正しくありません');
    ensure(isOptional(answer.values, (v) => Array.isArray(v) && v.length <= LIMITS.choices && v.every(isAnswerValue)), '回答の形が正しくありません');
    // 自由に書く欄は記号も改行も受け付ける（アンケートの画面は、届いた文字をそのまま文字として出す作り）
    ensure(isOptional(answer.text, (v) => typeof v === 'string' && v.length <= LIMITS.answerText), `自由に書く欄は、${LIMITS.answerText}文字までです`);
}

export function validateSurvey(data, group) {
    ensureKeys(data, ['survey', 'user', 'answeredAt', 'answers'], 'アンケートの回答');
    ensure(data.survey === SURVEY_ID, 'アンケートの種類が正しくありません');
    ensure(data.user === SURVEY_USERS[group], '回答した人と保存先が合っていません');
    ensure(isTimestamp(data.answeredAt), '回答の日時が正しくありません');
    ensure(isObject(data.answers) && Object.keys(data.answers).length <= LIMITS.answers, '回答の形が正しくありません');
    Object.entries(data.answers).forEach(validateAnswer);
}

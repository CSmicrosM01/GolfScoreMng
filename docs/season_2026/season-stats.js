// 2026年の結果サマリと、2027年アンケートの試算を作る集計。
//
// アプリの画面と数字が食い違わないように、ハンディキャップや賞の計算は app.js の関数をそのまま使う。
// app.js はブラウザ用のスクリプトなので、テスト (tests/handicap.test.js) と同じく vm で読み込む。
//
// 使い方: node docs/season_2026/season-stats.js
//   → stats_2026.json と survey/trial-data.js を書き出し、index.html (結果サマリ) の中の数字を入れ替える
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const REPO = path.join(__dirname, '..', '..');
const YEAR = 2026;
// 6月の更新を忘れていたため、年末に「6月までは1月の値、7月からは6月までのスコアで出した値」で計算すると決めた (2026-12-29)。
// アプリの画面は、7月からの値をアプリで固定するまで1年間1月の値で出るため、平均の数字が違う。
// 2026年のうちにアプリの更新ボタンを押すと、同じ計算になって一致する (tests/handicap-by-year.test.js)。
const NEW_HANDICAP_FROM = '2026-07-01';
const MIN_PARTICIPANTS = 3;
const MIN_ROUNDS = 3; // ランキングの対象になる参加回数

const mean = (list) => list.reduce((sum, v) => sum + v, 0) / list.length;

function loadApp() {
    const context = {
        console: { log() {}, warn() {}, error() {} },
        localStorage: { getItem: () => null, setItem() {} },
        fetch: async () => { throw new Error('集計では通信しない'); },
        document: {
            addEventListener() {},
            getElementById: () => null,
            querySelector: () => null,
            querySelectorAll: () => [],
        },
        window: {},
    };
    vm.createContext(context);
    const code = fs.readFileSync(path.join(REPO, 'app.js'), 'utf8');
    vm.runInContext(`${code}
        globalThis.__app = {
            setState: (s) => { appState = Object.assign(appState, s); },
            calculateHandicapIndex,
            USERS,
        };`, context);
    return context.__app;
}

function loadSeason(snapshotDir) {
    const read = (file) => JSON.parse(fs.readFileSync(path.join(snapshotDir, file), 'utf8'));
    const config = read('config.json');
    const lastYear = read('data-2025.json');
    const thisYear = read('data-2026.json');
    const app = loadApp();
    const users = [...app.USERS];

    // date より前のラウンドだけで計算したハンディキャップ (その日の朝に更新ボタンを押した場合の値)
    const handicapsAsOf = (date) => {
        const until = (y) => ({ ...y, rounds: y.rounds.filter((r) => r.date < date) });
        app.setState({ config, yearData: { 2025: until(lastYear), 2026: until(thisYear) }, currentYear: YEAR });
        return Object.fromEntries(users.map((u) => [u, app.calculateHandicapIndex(u).index]));
    };

    return { config, lastYear, thisYear, users, handicapsAsOf };
}

const isValid = (round) => Object.values(round.scores).filter((s) => s && s.score).length >= MIN_PARTICIPANTS;
const roundsOf = (rounds, user) => rounds.filter((r) => r.scores[user] && r.scores[user].score);
const scoresOf = (rounds, user) => roundsOf(rounds, user).map((r) => r.scores[user].score);

// 小さい順 (order = 1) または大きい順 (order = -1) に並べ、表示の桁で同じなら同じ順位にする
function rank(rows, { digits = 1, order = 1 } = {}) {
    const sorted = [...rows].sort((a, b) => (a.value - b.value) * order);
    const withText = sorted.map((r) => ({ ...r, text: r.value.toFixed(digits) }));
    return withText.map((r) => ({ rank: withText.findIndex((x) => x.text === r.text) + 1, ...r }));
}

const ranked = (users, rounds) => users.filter((user) => roundsOf(rounds, user).length >= MIN_ROUNDS);

function netRanking(users, rounds, handicapOf) {
    return rank(ranked(users, rounds).map((user) => {
        const list = roundsOf(rounds, user);
        return { user, count: list.length, value: mean(list.map((r) => r.scores[user].score - handicapOf(user, r))) };
    }));
}

function bestRanking(users, rounds, countOf) {
    return rank(ranked(users, rounds).map((user) => {
        const sorted = scoresOf(rounds, user).sort((a, b) => a - b);
        const used = sorted.slice(0, countOf(sorted.length));
        return { user, count: used.length, value: mean(used) };
    }));
}

// 特別賞の候補のうち、今の入力項目 (スコア・パット数・パーオン率) だけで出せるもの
function candidateAwards(users, rounds, lastRounds, gross) {
    const personalBest = users
        .map((user) => ({ user, before: Math.min(...scoresOf(lastRounds, user)), after: Math.min(...scoresOf(rounds, user)) }))
        .filter((r) => r.after < r.before)
        .map((r) => ({ ...r, value: r.before - r.after }));

    // 年間のグロス順位が下の人が、同じ日に上の人より良いスコアを出した回数
    const grossRank = Object.fromEntries(gross.map((r) => [r.user, r.rank]));
    const upsets = users.map((user) => ({
        user,
        value: rounds.reduce((sum, r) => {
            const mine = r.scores[user] && r.scores[user].score;
            if (!mine) return sum;
            return sum + users.filter((u) => r.scores[u] && r.scores[u].score
                && grossRank[u] < grossRank[user] && mine < r.scores[u].score).length;
        }, 0),
    }));

    return {
        personalBest: rank(personalBest, { digits: 0, order: -1 }),
        fewestPutts: rank(users.map((user) => ({
            user, value: mean(roundsOf(rounds, user).filter((r) => r.scores[user].putt).map((r) => r.scores[user].putt)),
        })), { digits: 2 }),
        bestWorst: rank(users.map((user) => ({ user, value: Math.max(...scoresOf(rounds, user)) })), { digits: 0 }),
        attendance: rank(users.map((user) => ({ user, value: roundsOf(rounds, user).length })), { digits: 0, order: -1 }),
        upsets: rank(upsets, { digits: 0, order: -1 }),
    };
}

function buildStats(season, { before = '9999-12-31' } = {}) {
    const { users, config, thisYear, lastYear } = season;
    const rounds = thisYear.rounds.filter((r) => isValid(r) && r.date < before);
    const lastRounds = lastYear.rounds.filter(isValid);
    const january = config.handicaps;
    const june = season.handicapsAsOf(NEW_HANDICAP_FROM);
    const gross = netRanking(users, rounds, () => 0);
    const scored = rounds.flatMap((r) => users.filter((u) => r.scores[u] && r.scores[u].score)
        .map((user) => ({ user, score: r.scores[user].score, date: r.date, course: r.course })));

    return {
        rounds: rounds.length,
        finalRound: rounds[rounds.length - 1],
        januaryHandicaps: january,
        juneHandicaps: june,
        unchanged: netRanking(users, rounds, (u) => january[u]),
        official: netRanking(users, rounds, (u, r) => (r.date >= NEW_HANDICAP_FROM ? june[u] : january[u])),
        changedAllYear: netRanking(users, rounds, (u) => june[u]),
        gross,
        parOn: rank(users.map((user) => ({
            user, value: mean(roundsOf(rounds, user).filter((r) => r.scores[user].parOn !== undefined).map((r) => r.scores[user].parOn)),
        })), { order: -1 }),
        improvement: rank(users.map((user) => {
            const last = mean(scoresOf(lastRounds, user));
            const now = mean(scoresOf(rounds, user));
            return { user, last, now, value: now - last };
        })),
        bestScore: scored.reduce((best, s) => (s.score < best.score ? s : best)),
        eagles: thisYear.eagles,
        holeInOnes: thisYear.holeInOnes,
        albatrosses: thisYear.albatrosses,
        trials: {
            best5: bestRanking(users, rounds, () => 5),
            best8: bestRanking(users, rounds, () => 8),
            half: bestRanking(users, rounds, (n) => Math.ceil(n / 2)),
        },
        candidates: candidateAwards(users, rounds, lastRounds, gross),
    };
}

// アンケートのページに渡すのは、画面に出す値だけ
function toTrialData(stats) {
    const brief = (list) => list.map(({ rank: r, user, text, count }) => ({ rank: r, user, text, count }));
    const top = (list) => list.filter((r) => r.rank === 1).map(({ user, text }) => ({ user, text }));
    return {
        rounds: stats.rounds,
        until: stats.finalRound.date,
        current: brief(stats.official),
        best5: brief(stats.trials.best5),
        best8: brief(stats.trials.best8),
        half: brief(stats.trials.half),
        winners: {
            parOn: top(stats.parOn),
            improvement: top(stats.improvement),
            personalBest: stats.candidates.personalBest.filter((r) => r.rank === 1).map(({ user, before, after }) => ({ user, before, after })),
            fewestPutts: top(stats.candidates.fewestPutts),
            bestWorst: top(stats.candidates.bestWorst),
            attendance: top(stats.candidates.attendance),
            upsets: top(stats.candidates.upsets),
        },
    };
}

// 結果サマリのページ (index.html) に埋め込む値
function toPageData(season, stats) {
    const last = stats.finalRound;
    const before = buildStats(season, { before: last.date });
    const pick = (list, user) => list.find((r) => r.user === user);
    const moves = stats.official
        .map((after) => ({ user: after.user, before: pick(before.official, after.user), after }))
        .filter((m) => m.before.rank !== m.after.rank);

    // ハンディキャップを切り替えた日の前と後。どの回にどちらの値を使ったかを、ページで確かめられるようにする
    const valid = season.thisYear.rounds.filter(isValid);
    const parts = {
        before: valid.filter((r) => r.date < NEW_HANDICAP_FROM),
        after: valid.filter((r) => r.date >= NEW_HANDICAP_FROM),
    };
    const period = (rounds) => ({ rounds: rounds.length, from: rounds[0].date, to: rounds[rounds.length - 1].date });
    const handicaps = stats.official.map(({ user }) => ({
        user,
        before: { value: stats.januaryHandicaps[user], count: roundsOf(parts.before, user).length },
        after: { value: stats.juneHandicaps[user], count: roundsOf(parts.after, user).length },
    }));
    return {
        ranking: stats.official,
        gross: stats.gross,
        periods: { before: period(parts.before), after: period(parts.after) },
        handicaps,
        bestScore: stats.bestScore,
        parOn: stats.parOn,
        improvement: stats.improvement,
        finalScores: season.users.filter((user) => last.scores[user]?.score)
            .map((user) => ({ user, score: last.scores[user].score })).sort((a, b) => a.score - b.score),
        moves,
    };
}

const PAGE_DATA = /(\/\* DATA:START[^\n]*\n)[\s\S]*?(\/\* DATA:END \*\/)/;

function main() {
    const season = loadSeason(path.join(__dirname, 'snapshot'));
    const stats = buildStats(season);
    const page = path.join(__dirname, 'index.html');
    const html = fs.readFileSync(page, 'utf8');
    const data = JSON.stringify(toPageData(season, stats)).replaceAll('<', '\\u003c');
    fs.writeFileSync(page, html.replace(PAGE_DATA, (_, start, end) => `${start}const D = ${data};\n${end}`));
    fs.writeFileSync(path.join(__dirname, 'stats_2026.json'), `${JSON.stringify(stats, null, 2)}\n`);
    const header = '// docs/season_2026/season-stats.js が書き出すファイル。手で直さない\n';
    fs.writeFileSync(path.join(REPO, 'survey', 'trial-data.js'),
        `${header}const TRIAL_DATA = ${JSON.stringify(toTrialData(stats), null, 2)};\n`);
}

if (require.main === module) main();

module.exports = { loadSeason, buildStats, toTrialData, toPageData };

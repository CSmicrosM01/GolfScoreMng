// 2026年の結果サマリと、2027年アンケートに載せる試算のテスト (node --test tests/season-stats.test.js)
//
// サマリの数字はメンバーの昼食代の受け渡しに関わるため、手で書き写さず集計スクリプトから出す。
// 期待値は 2026-12-29 に取得した本番データ (docs/season_2026/snapshot) での値。
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');

const { loadSeason, buildStats } = require('../docs/season_2026/season-stats.js');

const season = loadSeason(path.join(__dirname, '..', 'docs', 'season_2026', 'snapshot'));
const stats = buildStats(season);
const names = (list) => list.map((r) => r.user);
const values = (list) => list.map((r) => r.text);

test('1月に固定した値を、アプリの計算式で再現できる (集計がアプリと同じ計算であることの確認)', () => {
    assert.deepEqual(season.handicapsAsOf('2026-01-09'), season.config.handicaps);
});

test('有効なラウンドは最終戦を含めて20回', () => {
    assert.equal(stats.rounds, 20);
    assert.equal(stats.finalRound.date, '2026-12-28');
});

test('ハンディキャップを変更しない場合の順位', () => {
    assert.deepEqual(names(stats.unchanged), ['比企', '近藤', '松本', '渡邉', '内藤', '正本']);
    assert.deepEqual(values(stats.unchanged), ['66.4', '72.6', '77.4', '79.3', '80.2', '82.4']);
});

test('正式な順位 (6月までは1月の値、7月からは6月までのスコアで出した値。2026-12-29 決定)', () => {
    assert.deepEqual(stats.juneHandicaps, { 松本: 16.6, 正本: 22.4, 渡邉: 14.6, 近藤: 17.6, 比企: 37.3, 内藤: 23 });
    assert.deepEqual(names(stats.official), ['比企', '近藤', '松本', '渡邉', '内藤', '正本']);
    assert.deepEqual(values(stats.official), ['68.4', '73.3', '77.6', '80.2', '81.3', '81.7']);
});

test('6月の値を1年分すべてに当てると、4〜6位が入れ替わる', () => {
    assert.deepEqual(names(stats.changedAllYear), ['比企', '近藤', '松本', '正本', '渡邉', '内藤']);
});

test('特別賞とグロス順位', () => {
    assert.deepEqual([stats.parOn[0].user, stats.parOn[0].text], ['近藤', '27.8']);
    assert.deepEqual([stats.improvement[0].user, stats.improvement[0].text], ['比企', '-7.3']);
    assert.deepEqual([stats.gross[0].user, stats.gross[0].text], ['近藤', '91.6']);
    assert.deepEqual([stats.bestScore.user, stats.bestScore.score, stats.bestScore.date], ['渡邉', 78, '2026-05-09']);
});

test('アンケートの試算は、最終戦前の19回ならまとめ資料の数字と一致する', () => {
    const before = buildStats(season, { before: '2026-12-28' });
    assert.deepEqual(values(before.trials.best5), ['88.2', '88.6', '90.2', '98.6', '99.2', '107.0']);
    assert.deepEqual(names(before.trials.best8), ['松本', '渡邉', '近藤', '正本', '内藤', '比企']);
    assert.deepEqual(names(before.trials.half), ['近藤', '渡邉', '松本', '内藤', '正本', '比企']);
});

test('最終戦を含めた試算 (アンケートに載せる値)', () => {
    assert.deepEqual(values(stats.trials.best5), ['88.2', '88.6', '90.0', '98.6', '99.2', '107.0']);
    assert.deepEqual(stats.trials.half.map((r) => r.count), [5, 8, 9, 6, 8, 3]);
});

test('特別賞の候補のうち、今の入力項目で集計できるものの2026年の該当者', () => {
    assert.deepEqual(names(stats.candidates.personalBest), ['渡邉']);
    assert.equal(stats.candidates.fewestPutts[0].user, '松本');
    assert.deepEqual([stats.candidates.bestWorst[0].user, stats.candidates.bestWorst[0].value], ['近藤', 94]);
    assert.deepEqual([stats.candidates.attendance[0].user, stats.candidates.attendance[0].value], ['松本', 18]);
});

test('アンケートのページが読む試算ファイルは、集計結果と同じ', () => {
    const { toTrialData } = require('../docs/season_2026/season-stats.js');
    const file = fs.readFileSync(path.join(__dirname, '..', 'survey', 'trial-data.js'), 'utf8');
    const body = JSON.parse(file.slice(file.indexOf('{'), file.lastIndexOf('}') + 1));
    assert.deepEqual(body, JSON.parse(JSON.stringify(toTrialData(stats))));
});

test('参加が3回に届かない人は、年間の順位に入れない', () => {
    const early = buildStats(season, { before: '2026-03-28' });
    assert.ok(!names(early.unchanged).includes('比企'));
    assert.ok(!names(early.trials.best5).includes('比企'));
});

test('アンケートの「今の方式」の順位は、正式な順位と同じ', () => {
    const { toTrialData } = require('../docs/season_2026/season-stats.js');
    assert.deepEqual(values(toTrialData(stats).current), values(stats.official));
});

test('結果サマリのページに埋め込んだ数字は、集計結果と同じ', () => {
    const { toPageData } = require('../docs/season_2026/season-stats.js');
    const html = fs.readFileSync(path.join(__dirname, '..', 'docs', 'season_2026', 'index.html'), 'utf8');
    const embedded = JSON.parse(html.match(/^const D = (.*);$/m)[1]);
    assert.deepEqual(embedded, JSON.parse(JSON.stringify(toPageData(season, stats))));
    assert.deepEqual(values(embedded.ranking), values(stats.official));
    assert.deepEqual(embedded.moves.map((m) => [m.user, m.before.rank, m.after.rank]), [['渡邉', 5, 4], ['内藤', 4, 5]]);
});

test('結果サマリに、1〜6月と7月以降のハンディキャップと、それぞれを使った回数を出す', () => {
    const { toPageData } = require('../docs/season_2026/season-stats.js');
    const data = toPageData(season, stats);
    assert.deepEqual(data.periods, {
        before: { rounds: 10, from: '2026-01-10', to: '2026-06-13' },
        after: { rounds: 10, from: '2026-07-11', to: '2026-12-28' },
    });
    const brief = data.handicaps.map((h) => [h.user, h.before.value, h.before.count, h.after.value, h.after.count]);
    assert.deepEqual(brief, [
        ['比企', 40.6, 2, 37.3, 3], ['近藤', 19, 4, 17.6, 5], ['松本', 17, 9, 16.6, 9],
        ['渡邉', 16.8, 9, 14.6, 6], ['内藤', 25, 5, 23, 7], ['正本', 21.2, 6, 22.4, 9],
    ]);
});

test('ページに出すハンディキャップと回数から、正式な平均を計算し直せる', () => {
    const { toPageData } = require('../docs/season_2026/season-stats.js');
    const data = toPageData(season, stats);
    data.handicaps.forEach(({ user, before, after }) => {
        const gross = data.gross.find((r) => r.user === user).value;
        const used = (before.value * before.count + after.value * after.count) / (before.count + after.count);
        assert.equal((gross - used).toFixed(1), data.ranking.find((r) => r.user === user).text);
    });
});

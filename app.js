// ゴルフスコア管理アプリ（年度別ファイル対応版）

// ===== 定数 =====
const USERS = ['松本', '正本', '渡邉', '近藤', '比企', '内藤'];
const STORAGE_KEY = 'golfScoreApp';
const CONFIG_STORAGE_KEY = 'golfScoreAppConfig';
const MIN_PARTICIPANTS = 3; // 有効ラウンドの最小参加人数
const MIN_ROUNDS = 3; // ランキング対象の最小参加回数
// カップ名をまだ決めていない年度に出す名前（2026年の結果、2027年のカップ名の権利は渡邉さん）。
// サーバー (lambda/index.mjs) の cupNames と同じにする。サーバーの古い版が2027年度にも「正本杯」を入れるため、
// 受け取った側でも読み替える
const SERVER_DEFAULT_CUP_NAME = '正本杯';
const DEFAULT_CUP_NAMES = { 2027: '渡邉杯' };

// ===== データ同期設定 =====
// Lambda関数URLを設定してUSE_LAMBDA_SYNCをtrueにすると自動同期が有効になります
const LAMBDA_FUNCTION_URL = 'https://mefcgox3zuhgvvixc4rebnr2xa0tmzbm.lambda-url.ap-northeast-1.on.aws/';
const USE_LAMBDA_SYNC = true; // Lambda関数URL経由で自動保存
const USE_S3_SYNC = false; // S3同期を有効にするかどうか（手動アップロード方式）

// ===== 状態管理 =====
let appState = {
    currentUser: null,
    currentYear: new Date().getFullYear(),
    availableYears: [],     // 利用可能な年度リスト
    config: null,           // 共通設定（ハンディキャップなど）
    yearData: {},           // 年度別データのキャッシュ { 2025: {...}, 2026: {...} }
    editing: null,          // 編集中のラウンド { year: 年度, round: 編集を始めたときの内容 }
    keepBulkInput: false,   // 一括入力に、まだ保存できていない入力が残っている
    // 今の入力で、保存のボタンを押したときの内容 [{ year, round }]。返事が戻らず保存できたか分からないまま、
    // 入力を直してもう一度押されることがあるため、保存できるまで覚えておく
    bulkAttempts: [],
    myAttempts: [],
    lastSyncTime: null,     // 最終同期時刻
    showNetScore: true      // true: ネット（HC適用）, false: グロス
};

// ===== ユーティリティ関数 =====
// 名前に「さん」を付ける（ログインボタン以外で使用）
function withSan(name) {
    return name + 'さん';
}

// 画面の部品に差し込む文字を、記号も含めてただの文字として表示させる。
// 保存の入り口にはログインが無く、コース名などに何が入って届くか分からない。
// 保存先から届いた値を innerHTML に入れるときは、数のはずの項目も必ずこれを通す
const HTML_ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

function escapeHtml(value) {
    return String(value ?? '').replace(/[&<>"']/g, char => HTML_ESCAPES[char]);
}

// ===== 初期化 =====
document.addEventListener('DOMContentLoaded', () => {
    initApp();
});

async function initApp() {
    // データ読み込み（非同期）
    if (!await loadData()) {
        showLoadError();
        return;
    }

    // 年度セレクタを動的に生成
    updateYearSelectors();

    // 現在の年度を設定
    const currentYear = new Date().getFullYear();
    if (appState.availableYears.includes(currentYear)) {
        appState.currentYear = currentYear;
    } else if (appState.availableYears.length > 0) {
        appState.currentYear = appState.availableYears[appState.availableYears.length - 1];
    }

    // ログイン画面の年度選択を現在年度に設定
    const yearSelect = document.getElementById('year-select');
    if (yearSelect) {
        yearSelect.value = appState.currentYear.toString();
    }

    // ユーザーボタン生成
    generateUserButtons();

    // ログイン画面の統計表示
    updateLoginStats();
    updateCupName();

    // イベントリスナー設定
    setupEventListeners();
}

// ===== データ読み込み =====
// 新しい年度のデータがまだ無くても選べるようにする。年をまたいで開いたままの画面でも使う
function ensureCurrentYear() {
    const currentYear = new Date().getFullYear();
    if (appState.availableYears.includes(currentYear)) return;
    appState.availableYears = [...appState.availableYears, currentYear].sort((a, b) => a - b);
}

// 保存先から読み込み、すべて読めたかを返す。
// 一部だけ読めた状態で始めると、順位が違う値で出たり、保存を押しても何も起きなかったりするため、1つでも欠けたら始めない
async function loadFromLambda() {
    const config = await fetchConfig();
    const years = await fetchAvailableYears();
    if (!config || !years) return false;

    appState.config = config;
    localStorage.setItem(CONFIG_STORAGE_KEY, JSON.stringify(config));
    appState.availableYears = years;
    ensureCurrentYear();

    for (const year of appState.availableYears) {
        const yearData = await fetchYearData(year);
        if (!yearData) return false;
        appState.yearData[year] = yearData;
    }
    appState.lastSyncTime = new Date();
    return true;
}

function showLoadError() {
    document.getElementById('user-buttons').innerHTML = `
        <p class="load-error">データを読み込めませんでした。電波の状態を確かめて、もう一度読み込んでください。</p>
        <button class="user-btn" onclick="location.reload()">もう一度読み込む</button>
    `;
}

async function loadData() {
    // Lambda関数URL同期が有効な場合
    if (USE_LAMBDA_SYNC && LAMBDA_FUNCTION_URL) return loadFromLambda();

    // ローカルストレージからデータを読み込み
    const savedConfig = localStorage.getItem(CONFIG_STORAGE_KEY);
    if (savedConfig) {
        appState.config = JSON.parse(savedConfig);
    } else {
        appState.config = getDefaultConfig();
    }

    // ローカルストレージから年度データを読み込み
    const savedData = localStorage.getItem(STORAGE_KEY);
    if (savedData) {
        const data = JSON.parse(savedData);
        // 旧形式のデータを新形式に変換
        if (data.years) {
            Object.keys(data.years).forEach(year => {
                appState.yearData[year] = {
                    year: parseInt(year),
                    rounds: data.years[year].rounds || [],
                    holeInOnes: data.years[year].holeInOnes || [],
                    eagles: data.years[year].eagles || [],
                    albatrosses: data.years[year].albatrosses || [],
                    cupName: data.cupNames?.[year] || getDefaultCupName(year)
                };
                if (!appState.availableYears.includes(parseInt(year))) {
                    appState.availableYears.push(parseInt(year));
                }
            });
            appState.availableYears.sort((a, b) => a - b);
            // ハンディキャップを設定に移行
            if (data.handicaps) {
                appState.config.handicaps = data.handicaps;
            }
        }
    } else if (typeof initialData !== 'undefined') {
        // 初期データを使用（旧形式からの変換）
        Object.keys(initialData.years).forEach(year => {
            appState.yearData[year] = {
                year: parseInt(year),
                rounds: initialData.years[year].rounds || [],
                holeInOnes: initialData.years[year].holeInOnes || [],
                eagles: initialData.years[year].eagles || [],
                albatrosses: initialData.years[year].albatrosses || [],
                cupName: initialData.cupNames?.[year] || getDefaultCupName(year)
            };
            if (!appState.availableYears.includes(parseInt(year))) {
                appState.availableYears.push(parseInt(year));
            }
        });
        appState.availableYears.sort((a, b) => a - b);
        if (initialData.handicaps) {
            appState.config.handicaps = initialData.handicaps;
        }
    }

    // 現在の年度を追加
    ensureCurrentYear();
    return true;
}

// デフォルト設定を取得
function getDefaultConfig() {
    return {
        availableYears: [],
        handicaps: {
            "松本": 0,
            "正本": 0,
            "渡邉": 0,
            "近藤": 0,
            "比企": 0,
            "内藤": 0
        },
        courses: {
            "default": { "rating": 72.0, "slope": 113, "par": 72 }
        },
        courseNames: []
    };
}

// 空の年度データを取得
function getEmptyYearData(year) {
    return {
        year: parseInt(year),
        rounds: [],
        holeInOnes: [],
        eagles: [],
        albatrosses: [],
        cupName: getDefaultCupName(year)
    };
}

// ===== WHS ハンディキャップ計算 =====
// 差分スコアを計算
function calculateDifferential(score, courseName) {
    // コース名が constructor のような決まった言葉でも、設定に無い値を拾わないように、設定にある名前かを確かめる
    const courses = appState.config.courses || {};
    const isRegistered = Object.prototype.hasOwnProperty.call(courses, courseName);
    const courseData = (isRegistered && courses[courseName]) || courses["default"] || { rating: 72.0, slope: 113 };
    const differential = (score - courseData.rating) * (113 / courseData.slope);
    return differential;
}

// ユーザーのハンディキャップインデックスを計算
// before を渡すと、その日より前のラウンドだけで計算する
function calculateHandicapIndex(user, year = appState.currentYear, before = '9999-12-31') {
    // その年度までの全ラウンドを取得
    // 後の年度のスコアを混ぜると、終わった年度の順位が後から動いてしまう
    const allRounds = [];
    Object.entries(appState.yearData).forEach(([dataYear, yearData]) => {
        if (Number(dataYear) <= Number(year) && yearData.rounds) {
            yearData.rounds.forEach(round => {
                if (round.date < before && round.scores[user] && round.scores[user].score) {
                    allRounds.push({
                        date: round.date,
                        course: round.course,
                        score: round.scores[user].score,
                        differential: calculateDifferential(round.scores[user].score, round.course)
                    });
                }
            });
        }
    });

    // 日付順にソート（新しい順）
    allRounds.sort((a, b) => new Date(b.date) - new Date(a.date));

    // 20回未満の場合は全ラウンド、20回以上の場合は直近20ラウンド
    const targetRounds = allRounds.length < 20 ? allRounds : allRounds.slice(0, 20);

    if (targetRounds.length < 3) {
        return { index: 0, best8: [], totalRounds: targetRounds.length };
    }

    // ベスト採用数を決定
    // 20回未満: 全ラウンドからベスト8（ただし全ラウンド数が8未満の場合は全て）
    // 20回以上: 直近20からベスト8
    const numBest = Math.min(8, targetRounds.length);

    // 差分スコアでソート
    const sortedByDifferential = [...targetRounds].sort((a, b) => a.differential - b.differential);
    const best = sortedByDifferential.slice(0, numBest);

    // ベスト平均を計算
    const avgDifferential = best.reduce((sum, r) => sum + r.differential, 0) / best.length;

    // ハンディキャップインデックス = 平均差分 × 0.96
    const handicapIndex = Math.round(avgDifferential * 0.96 * 10) / 10;

    return {
        index: Math.max(0, handicapIndex), // 負の値を防ぐ
        best8: best,
        totalRounds: targetRounds.length
    };
}

// ハンディキャップを切り替える日。6月までの回には1月に固定した値、この日からの回には6月までのスコアで固定した値を使う
function getHandicapSwitchDate(year) {
    return `${year}-07-01`;
}

// その年度に固定したハンディキャップ。untilJune は6月までの回、fromJuly は7月からの回に使う値で、
// どちらも { values: { 名前: 値 }, fixedAt: 固定した日時 }。固定していなければ null
//
// 設定ファイルでは handicapsByYear に年度ごとに { values, fixedAt, fromJuly: { values, fixedAt } } の形で持つ。
// 以前は全年度で1組だけ (handicaps と handicapUpdatedAt) だったため、翌年に更新すると
// 前の年の確定した順位まで変わる作りだった (2026-12-29 に分けた)。
// 古い1組の値は書き換えずに残し、固定した日の年度の、1月の値として読む。
function getFixedHandicaps(year) {
    const config = appState.config;
    const yearly = config?.handicapsByYear?.[year];
    const isLegacyYear = config?.handicapUpdatedAt && new Date(config.handicapUpdatedAt).getFullYear() === Number(year);
    const legacy = isLegacyYear ? { values: config.handicaps || {}, fixedAt: config.handicapUpdatedAt } : null;
    return {
        untilJune: yearly?.values ? yearly : legacy,
        fromJuly: yearly?.fromJuly || null
    };
}

// その人の固定値。片方しか固定していなければ、その値を1年を通して使う。どちらも無ければ undefined
function getFixedHandicapOf(user, year, isFromJuly) {
    const { untilJune, fromJuly } = getFixedHandicaps(year);
    const order = isFromJuly ? [fromJuly, untilJune] : [untilJune, fromJuly];
    return order.map(fixed => fixed?.values?.[user]).find(value => typeof value === 'number');
}

// 順位に使うハンディキャップ
// 2026年度ルールでは「ハンディキャップを更新」ボタンで固定した値で順位を出す。
// 以前は固定値を保存するだけで順位には使っておらず、毎回計算し直した値で順位が出ていた (2026-10-15 判明)。
// その年度に固定していない場合と、固定値の無いメンバーは、その年度までのスコアで計算した値を使う。
function getAppliedHandicap(user, year = appState.currentYear, isFromJuly = false) {
    return getFixedHandicapOf(user, year, isFromJuly) ?? calculateHandicapIndex(user, year).index;
}

// 表示中の年度のラウンドについて、その時期のハンディキャップを引いたスコアを返す
function getNetScores(user, rounds) {
    const year = appState.currentYear;
    const switchDate = getHandicapSwitchDate(year);
    const untilJune = getAppliedHandicap(user, year, false);
    const fromJuly = getAppliedHandicap(user, year, true);
    return rounds.map(r => r.scores[user].score - (r.date >= switchDate ? fromJuly : untilJune));
}

// 終わった年度の順位は確定しているため、ハンディキャップの更新を受け付けない
function isPastYear(year) {
    return Number(year) < new Date().getFullYear();
}

// 更新ボタンが今、7月からの回に使う値を固定するものか。6月からそうなる
function isJulyUpdate(year) {
    return !isPastYear(year) && new Date() >= new Date(Number(year), 5, 1);
}

// 更新ボタンで固定する値の計算。7月からの値は、いつ押しても6月までのスコアだけで計算する
// （2026年は6月の更新を忘れ、年末に6月までのスコアで計算し直した。押すのが遅れても同じ値になるようにする）
function calculateNextHandicap(user, year) {
    return isJulyUpdate(year)
        ? calculateHandicapIndex(user, year, getHandicapSwitchDate(year))
        : calculateHandicapIndex(user, year);
}

// ===== Lambda API関数 =====
// 設定ファイルを読む。version は、読んだ後にほかの人が変えていないかを、保存先で確かめるための印
async function loadConfig() {
    try {
        const response = await fetch(`${LAMBDA_FUNCTION_URL}?action=config&t=${Date.now()}`);
        if (!response.ok) throw new Error('設定取得エラー');
        const { version, ...data } = await response.json();
        return { data, version };
    } catch (error) {
        console.warn('設定取得エラー:', error);
        return null;
    }
}

async function fetchConfig() {
    return (await loadConfig())?.data || null;
}

// 利用可能な年度一覧を取得。読めなければ null（まだ1つも年度が無いときの [] と区別する）
async function fetchAvailableYears() {
    try {
        const response = await fetch(`${LAMBDA_FUNCTION_URL}?action=years&t=${Date.now()}`);
        if (!response.ok) throw new Error('年度一覧取得エラー');
        const data = await response.json();
        // 年度は画面の部品や保存先の名前に使うため、数だけを受け取る
        return (data.years || []).filter(Number.isInteger);
    } catch (error) {
        console.warn('年度一覧取得エラー:', error);
        return null;
    }
}

// 特定年度のデータを読む。version は loadConfig と同じ
async function loadYearData(year) {
    try {
        const response = await fetch(`${LAMBDA_FUNCTION_URL}?year=${year}&t=${Date.now()}`);
        if (!response.ok) throw new Error('年度データ取得エラー');
        const { version, ...data } = await response.json();
        return { data: data.cupName === SERVER_DEFAULT_CUP_NAME ? { ...data, cupName: getDefaultCupName(year) } : data, version };
    } catch (error) {
        console.warn(`${year}年データ取得エラー:`, error);
        return null;
    }
}

async function fetchYearData(year) {
    return (await loadYearData(year))?.data || null;
}

// 保存を断られた理由（データがおかしいとき）を返す。通信やサーバーの失敗のときは空
async function readRefusal(response) {
    if (response.status !== 400) return '';
    const body = await response.json().catch(() => null);
    return body?.error || '入力した内容を確かめてください';
}

// 年度データを保存し、{ saved: 保存できたか, refusal: 断られた理由, isOverlapped: ほかの人の保存と重なったか } を返す
async function saveYearDataToLambda(year, data) {
    try {
        console.log('Lambda送信データ:', data); // デバッグ用
        const response = await fetch(LAMBDA_FUNCTION_URL, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(data)
        });
        if (!response.ok) {
            const refusal = await readRefusal(response);
            console.error('年度データ保存エラー:', response.status, refusal);
            return { saved: false, refusal, isOverlapped: response.status === 409 };
        }
        console.log(`${year}年データを保存しました`);
        return { saved: true, refusal: '' };
    } catch (error) {
        console.error('年度データ保存エラー:', error);
        return { saved: false, refusal: '' };
    }
}

// 設定を保存し、saveYearDataToLambda と同じ形で結果を返す
async function saveConfigToLambda(config) {
    try {
        const response = await fetch(`${LAMBDA_FUNCTION_URL}?action=config`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(config)
        });
        if (!response.ok) {
            const refusal = await readRefusal(response);
            console.error('設定保存エラー:', response.status, refusal);
            return { saved: false, refusal, isOverlapped: response.status === 409 };
        }
        console.log('設定を保存しました');
        return { saved: true, refusal: '' };
    } catch (error) {
        console.error('設定保存エラー:', error);
        return { saved: false, refusal: '' };
    }
}

// ===== データ保存 =====
const isSameRound = (a, b) => a.date === b.date && a.course === b.course;
const achievementKey = (item) => `${item.user}_${item.date}_${item.course}_${item.hole}`;

// 変更を年度データに重ねる。決まりは保存先 (lambda/index.mjs の applyYearChange) と同じにする
function applyYearChange(yearData, change) {
    const kept = (yearData.rounds || []).filter(round => !change.deleteRound || !isSameRound(round, change.deleteRound));
    const changed = change.rounds || [];
    const rounds = [
        ...kept.map(round => {
            const update = changed.find(item => isSameRound(item, round));
            return update ? { ...round, scores: { ...round.scores, ...update.scores } } : round;
        }),
        ...changed.filter(item => !kept.some(round => isSameRound(round, item)))
    ].sort((a, b) => a.date.localeCompare(b.date)).map((round, i) => ({ ...round, roundNumber: i + 1 }));

    const achievements = Object.fromEntries(['holeInOnes', 'eagles', 'albatrosses'].map(key => {
        const items = [...(yearData[key] || []), ...(change[key] || [])];
        return [key, [...new Map(items.map(item => [achievementKey(item), item])).values()]];
    }));
    return { ...yearData, ...achievements, rounds, cupName: change.cupName || yearData.cupName };
}

// 送った変更が、もう保存先に入っているか
function isChangeSaved(yearData, change) {
    const { deleteRound, rounds = [], cupName } = change;
    const find = (target) => yearData.rounds.find(round => isSameRound(round, target));
    const isDeleted = !deleteRound || !find(deleteRound) || rounds.some(round => isSameRound(round, deleteRound));
    // 消してから入れ直す変更（編集）では、スコアを消した人の分が残っていないことも確かめる
    const hasScores = rounds.every(round => USERS.every(user =>
        (!deleteRound && !round.scores[user]) || isSameScore(find(round)?.scores[user], round.scores[user])));
    const hasAchievements = Object.keys(ACHIEVEMENT_INPUTS).every(key => (change[key] || []).every(item =>
        (yearData[key] || []).some(saved => achievementKey(saved) === achievementKey(item))));
    return isDeleted && hasScores && hasAchievements && (!cupName || yearData.cupName === cupName);
}

// ほかの人の保存と重なったときに、最新の内容から作り直して送る回数
const MAX_SAVE_TRIES = 5;

// 年度データの変更を1回送り、{ saved: 保存できたか, latest: 保存した後の内容, isOverlapped: 重なったか } を返す。
// 重なったとき以外の失敗は、ここで知らせる
async function sendYearChange(year, change) {
    const { saved, refusal, isOverlapped } = await saveYearDataToLambda(year, { year, rounds: [], ...change });
    if (refusal) {
        showSaveRefusal(refusal);
        return { saved: false };
    }
    // 中身を比べて決めない。削除する回の名前をほかの人が変えたときに、削除できたように見えてしまう
    if (isOverlapped) return { saved: false, isOverlapped };

    const latest = await fetchYearData(year);
    // 電波が悪いと、保存はできたのに返事だけが戻らないことがある
    if (saved || (latest && isChangeSaved(latest, change))) return { saved: true, latest };
    showSaveFailure(latest ? 'notSaved' : 'unknown');
    return { saved: false };
}

// 年度データの変更を保存し、保存できたかを返す。
// 送るのは変えた分だけ。年度の全部を送ると、開いたままの古い画面から保存したときに、ほかの人の訂正や削除が元に戻る。
// 手元のデータは、保存できてから変える。保存できなければ何も変わらないので、直すか、もう一度押せば送り直せる。
// buildChange は送る内容を返す（やめるときは null）。ほかの人の保存と重なったら、もう一度呼んで作り直す
async function saveYearChange(year, buildChange) {
    const useLambda = USE_LAMBDA_SYNC && LAMBDA_FUNCTION_URL;
    let change = null;
    let result = { isOverlapped: true };
    for (let count = 1; count <= MAX_SAVE_TRIES && result.isOverlapped; count++) {
        change = await buildChange();
        if (!change) return false;
        result = useLambda ? await sendYearChange(year, change) : { saved: true };
    }
    if (!result.saved) {
        if (result.isOverlapped) showSaveFailure('overlapped');
        return false;
    }

    // 保存した後の読み直しに失敗しても、保存した内容は手元に出す
    const yearData = result.latest || applyYearChange(appState.yearData[year] || getEmptyYearData(year), change);
    appState.yearData = { ...appState.yearData, [year]: yearData };
    if (!appState.availableYears.includes(year)) {
        appState.availableYears = [...appState.availableYears, year].sort((a, b) => a - b);
    }
    // ローカルストレージに保存（互換性のため旧形式で）
    saveToLocalStorage();

    if (useLambda) {
        showSaveSuccessNotification();
    } else if (USE_S3_SYNC) {
        showSyncNotification();
    }
    return true;
}

// 年度ごとの固定値を合わせる。1月の値と7月からの値のそれぞれで、後から固定した方を残す
function mergeFixedHandicaps(saved = {}, mine = {}) {
    const later = (a, b) => (!a?.fixedAt || b?.fixedAt >= a.fixedAt ? b : a);
    const years = [...new Set([...Object.keys(saved), ...Object.keys(mine)])];
    return Object.fromEntries(years.map(year => {
        const fromJuly = later(saved[year]?.fromJuly, mine[year]?.fromJuly);
        return [year, { ...later(saved[year], mine[year]), ...(fromJuly ? { fromJuly } : {}) }];
    }));
}

// 保存の元にする設定を読む。読めなければ null
// 保存は設定全体の上書きになる。開いたままの古い画面から保存しても、ほかの人が固定した年度の値や
// 足したコース名を消さないように、直前に読み直した設定に、変える分だけを重ねる
async function loadConfigToSave() {
    const latest = await loadConfig();
    if (!latest) return null;
    const { data, version } = latest;
    const mine = appState.config;
    const handicapsByYear = data.handicapsByYear
        ? { handicapsByYear: mergeFixedHandicaps(data.handicapsByYear, mine.handicapsByYear) }
        : {};
    return { config: { ...mine, ...data, ...handicapsByYear }, version };
}

// 設定を保存し、保存できたかを返す。change は、今の設定を受け取って、変えた後の設定を返す。
// ほかの人の保存と重なったら、最新の設定を読み直して、もう一度 change を重ねる
async function saveConfig(change = (config) => config) {
    const useLambda = USE_LAMBDA_SYNC && LAMBDA_FUNCTION_URL;
    let config = null;
    let result = { isOverlapped: true };
    for (let count = 1; count <= MAX_SAVE_TRIES && result.isOverlapped; count++) {
        const base = useLambda ? await loadConfigToSave() : { config: appState.config };
        if (!base) {
            showSaveFailure('notSent');
            return false;
        }
        config = change(base.config);
        result = useLambda ? await saveConfigToLambda({ ...config, baseVersion: base.version }) : { saved: true };
    }
    if (!result.saved) {
        if (result.refusal) showSaveRefusal(result.refusal);
        else showSaveFailure(result.isOverlapped ? 'overlapped' : 'unknown');
        return false;
    }
    appState.config = config;
    localStorage.setItem(CONFIG_STORAGE_KEY, JSON.stringify(config));
    if (useLambda) showSaveSuccessNotification();
    return true;
}

// ローカルストレージに保存（旧形式互換）
function saveToLocalStorage() {
    const data = {
        years: {},
        handicaps: appState.config.handicaps,
        cupNames: {}
    };

    Object.entries(appState.yearData).forEach(([year, yearData]) => {
        data.years[year] = {
            rounds: yearData.rounds,
            holeInOnes: yearData.holeInOnes,
            eagles: yearData.eagles,
            albatrosses: yearData.albatrosses || []
        };
        data.cupNames[year] = yearData.cupName;
    });

    localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
}

// 保存成功通知
function showSaveSuccessNotification() {
    alert('データをS3に保存しました。全ユーザーが確認できます。');
}

// データがおかしくて断られたときの知らせ
function showSaveRefusal(refusal) {
    alert(`保存できませんでした。\n\n${refusal}`);
}

// 保存できなかったときの知らせ。前に押した分が保存できていることもあるため、確かめたことだけを伝える
const CHECK_NETWORK = 'ネットワーク接続を確認し、つながってから、もう一度同じボタンを押してください。';
const SAVE_FAILURES = {
    notSaved: `S3への保存に失敗しました。まだ保存されていません。\n\n${CHECK_NETWORK}`,
    unknown: `通信に失敗し、保存できたかどうかを確かめられませんでした。\n\n${CHECK_NETWORK}`,
    notSent: `通信に失敗し、保存先の最新の内容を読み込めなかったため、今回は送っていません。\n\n${CHECK_NETWORK}`,
    overlapped: 'ほかの人の保存と重なり、保存できませんでした。\n\n少し待ってから、もう一度同じボタンを押してください。'
};

function showSaveFailure(kind) {
    alert(SAVE_FAILURES[kind]);
}

// S3へのアップロード通知
function showSyncNotification() {
    const existingNotification = document.getElementById('sync-notification');
    if (existingNotification) {
        existingNotification.remove();
    }

    const notification = document.createElement('div');
    notification.id = 'sync-notification';
    notification.className = 'sync-notification';
    notification.innerHTML = `
        <p>データが更新されました</p>
        <button onclick="downloadDataForS3()" class="btn-primary">S3用データをダウンロード</button>
        <button onclick="closeSyncNotification()" class="btn-secondary">閉じる</button>
    `;
    document.body.appendChild(notification);
}

function closeSyncNotification() {
    const notification = document.getElementById('sync-notification');
    if (notification) {
        notification.remove();
    }
}

// S3アップロード用のデータダウンロード（年度別）
function downloadDataForS3() {
    const year = appState.currentYear;
    const yearData = appState.yearData[year];
    if (!yearData) return;

    const dataStr = JSON.stringify(yearData, null, 2);
    const blob = new Blob([dataStr], { type: 'application/json' });
    const url = URL.createObjectURL(blob);

    const a = document.createElement('a');
    a.href = url;
    a.download = `data-${year}.json`;
    a.click();

    URL.revokeObjectURL(url);
    closeSyncNotification();
    alert(`data-${year}.jsonをダウンロードしました。\nS3バケットにアップロードしてデータを共有してください。`);
}

// データを最新に更新（Lambdaから再取得）
async function refreshData() {
    if (!USE_LAMBDA_SYNC || !LAMBDA_FUNCTION_URL) {
        alert('同期が無効です');
        return;
    }
    const year = appState.currentYear;
    const [config, years, yearData] = await Promise.all([fetchConfig(), fetchAvailableYears(), fetchYearData(year)]);
    if (!config || !years || !yearData) {
        alert('最新データを取得できませんでした。ネットワーク接続を確認してください。今の画面は、前に読み込んだ内容のままです。');
        return;
    }
    appState.config = config;
    localStorage.setItem(CONFIG_STORAGE_KEY, JSON.stringify(config));
    appState.availableYears = years;
    ensureCurrentYear();
    appState.yearData = { ...appState.yearData, [year]: yearData };
    appState.lastSyncTime = new Date();
    updateAllViews();
    alert('最新データを取得しました');
}

// ===== 年度リスト生成 =====
function getAvailableYears() {
    return appState.availableYears.map(y => y.toString());
}

function updateYearSelectors() {
    ensureCurrentYear();
    const years = getAvailableYears();
    const currentYear = new Date().getFullYear().toString();

    const selectors = ['year-select', 'my-input-year', 'input-year'];

    selectors.forEach(id => {
        const select = document.getElementById(id);
        if (!select) return;

        const currentValue = select.value;

        select.innerHTML = years.map(year =>
            `<option value="${escapeHtml(year)}">${escapeHtml(year)}年</option>`
        ).join('');

        if (currentValue && years.includes(currentValue)) {
            select.value = currentValue;
        } else if (years.includes(currentYear)) {
            select.value = currentYear;
        }
    });

    // ログイン画面の年度選択の変更イベント
    const yearSelect = document.getElementById('year-select');
    if (yearSelect && !yearSelect.hasAttribute('data-listener-added')) {
        yearSelect.addEventListener('change', async (e) => {
            appState.currentYear = parseInt(e.target.value);
            // その年度のデータがなければ取得
            if (!appState.yearData[appState.currentYear]) {
                if (USE_LAMBDA_SYNC && LAMBDA_FUNCTION_URL) {
                    const yearData = await fetchYearData(appState.currentYear);
                    if (yearData) {
                        appState.yearData[appState.currentYear] = yearData;
                    } else {
                        appState.yearData[appState.currentYear] = getEmptyYearData(appState.currentYear);
                    }
                } else {
                    appState.yearData[appState.currentYear] = getEmptyYearData(appState.currentYear);
                }
            }
            updateLoginStats();
            updateCupName();
        });
        yearSelect.setAttribute('data-listener-added', 'true');
    }
}

// ===== ユーザーボタン生成 =====
function generateUserButtons() {
    const container = document.getElementById('user-buttons');
    container.innerHTML = '';

    USERS.forEach(user => {
        const btn = document.createElement('button');
        btn.className = 'user-btn';
        btn.textContent = user;
        btn.addEventListener('click', () => login(user));
        container.appendChild(btn);
    });
}

// ===== 現在の年度データを取得するヘルパー =====
function getCurrentYearData() {
    const year = appState.currentYear;
    if (!appState.yearData[year]) {
        appState.yearData[year] = getEmptyYearData(year);
    }
    return appState.yearData[year];
}

// ===== ログイン画面の統計表示 =====
function updateLoginStats() {
    const yearData = getCurrentYearData();
    if (!yearData || !yearData.rounds) return;

    const rounds = yearData.rounds;
    const validRounds = rounds.filter(r => countParticipants(r) >= MIN_PARTICIPANTS);

    // 総合ランキング（ハンディ適用）
    const rankings = USERS.map(user => {
        const userRounds = validRounds.filter(r => r.scores[user] && r.scores[user].score);
        const scores = getNetScores(user, userRounds);

        return {
            user,
            rounds: userRounds.length,
            average: scores.length >= 1 ? scores.reduce((a, b) => a + b, 0) / scores.length : null,
            isValid: scores.length >= 1
        };
    }).filter(r => r.isValid)
      .sort((a, b) => a.average - b.average);

    // 同率順位を計算
    let currentRank = 1;
    let prevAverage = null;
    rankings.forEach((r, i) => {
        if (prevAverage !== null && r.average.toFixed(1) !== prevAverage.toFixed(1)) {
            currentRank = i + 1;
        }
        r.rank = currentRank;
        prevAverage = r.average;
    });

    // ランキング表示
    const rankingList = document.getElementById('login-ranking-list');
    if (rankingList) {
        if (rankings.length > 0) {
            const top6 = rankings.slice(0, 6);
            rankingList.innerHTML = top6.map(r => {
                const badge = r.rank <= 3 ? `<span class="login-rank-badge rank-${r.rank}">${r.rank}</span>` : `<span class="login-rank-num">${r.rank}</span>`;
                return `<div class="login-rank-item">${badge}<span class="login-rank-name">${withSan(r.user)}</span><span class="login-rank-avg">${r.average.toFixed(1)}</span></div>`;
            }).join('');
        } else {
            rankingList.innerHTML = '<div class="no-data">データなし</div>';
        }
    }

    // ベストスコア（同率一位の場合は全員表示）
    const bestScore = getBestScore(rounds);
    document.getElementById('login-best-score').textContent = bestScore.score || '-';
    document.getElementById('login-best-score-holder').textContent = bestScore.users.length > 0 ? bestScore.users.map(u => withSan(u)).join(', ') : '-';

    // ベストパット平均（同率一位の場合は全員表示）
    const bestPutt = getBestPuttAverage(rounds);
    document.getElementById('login-best-putt').textContent = bestPutt.average ? bestPutt.average.toFixed(2) : '-';
    document.getElementById('login-best-putt-holder').textContent = bestPutt.users.length > 0 ? bestPutt.users.map(u => withSan(u)).join(', ') : '-';

    // パーオン率ベスト（同率一位の場合は全員表示）
    const bestParOn = getBestParOnRate(rounds);
    document.getElementById('login-best-paron').textContent = bestParOn.rate ? bestParOn.rate.toFixed(1) + '%' : '-';
    document.getElementById('login-best-paron-holder').textContent = bestParOn.users.length > 0 ? bestParOn.users.map(u => withSan(u)).join(', ') : '-';

    // 誤差ベスト（平均スコア変化）
    const bestImprovement = getBestScoreChange();
    if (bestImprovement.change !== null) {
        const sign = bestImprovement.change > 0 ? '+' : '';
        document.getElementById('login-best-improvement').textContent = sign + bestImprovement.change.toFixed(1);
    } else {
        document.getElementById('login-best-improvement').textContent = '-';
    }
    document.getElementById('login-best-improvement-holder').textContent = bestImprovement.user ? withSan(bestImprovement.user) : '-';
}

// ===== ログイン/ログアウト =====
async function login(user) {
    appState.currentUser = user;

    // 選択された年度のデータがなければ取得
    if (!appState.yearData[appState.currentYear]) {
        if (USE_LAMBDA_SYNC && LAMBDA_FUNCTION_URL) {
            const yearData = await fetchYearData(appState.currentYear);
            if (yearData) {
                appState.yearData[appState.currentYear] = yearData;
            } else {
                appState.yearData[appState.currentYear] = getEmptyYearData(appState.currentYear);
            }
        } else {
            appState.yearData[appState.currentYear] = getEmptyYearData(appState.currentYear);
        }
    }

    document.getElementById('login-screen').classList.add('hidden');
    document.getElementById('main-screen').classList.remove('hidden');
    document.getElementById('current-user').textContent = withSan(user);

    updateAllViews();
}

function logout() {
    appState.currentUser = null;
    startBulkInput();
    clearMyInputs();
    document.getElementById('main-screen').classList.add('hidden');
    document.getElementById('login-screen').classList.remove('hidden');
}

// ===== イベントリスナー =====
function setupEventListeners() {
    // 重複登録を防ぐためのチェック
    if (document.getElementById('logout-btn').hasAttribute('data-listener-added')) {
        return;
    }
    document.getElementById('logout-btn').setAttribute('data-listener-added', 'true');

    document.getElementById('logout-btn').addEventListener('click', logout);

    document.querySelectorAll('.tab-btn').forEach(btn => {
        btn.addEventListener('click', (e) => {
            switchTab(e.target.dataset.tab);
        });
    });

    document.getElementById('filter-user').addEventListener('change', updateScoresTable);
    document.getElementById('filter-course').addEventListener('change', updateScoresTable);

    document.getElementById('save-score-btn').addEventListener('click', saveScore);
    document.getElementById('new-score-btn').addEventListener('click', resetInputForm);
    document.getElementById('delete-score-btn').addEventListener('click', deleteRound);
    document.getElementById('save-my-score-btn').addEventListener('click', saveMyScore);
    document.getElementById('save-cup-name-btn').addEventListener('click', saveCupName);
    document.getElementById('add-course-name-btn').addEventListener('click', addCourseName);
    document.getElementById('update-handicap-btn').addEventListener('click', updateAndSaveHandicaps);

    document.getElementById('export-btn').addEventListener('click', exportData);
    document.getElementById('import-btn').addEventListener('click', () => {
        document.getElementById('import-file').click();
    });
    document.getElementById('import-file').addEventListener('change', importData);
}

function switchTab(tabId) {
    document.querySelectorAll('.tab-btn').forEach(btn => {
        btn.classList.toggle('active', btn.dataset.tab === tabId);
    });

    document.querySelectorAll('.tab-content').forEach(content => {
        content.classList.toggle('active', content.id === tabId);
    });

    if (tabId === 'ranking') {
        updateRankings();
    } else if (tabId === 'scores') {
        updateScoresTable();
    } else if (tabId === 'bulk-input') {
        setupInputForm();
    } else if (tabId === 'my-input') {
        setupMyInputForm();
    } else if (tabId === 'handicap') {
        updateHandicapView();
    }
}

// ===== 全画面更新 =====
function updateAllViews() {
    updateYearSelectors();
    updateCupName();
    updateDashboard();
    updateRankings();
    updateScoresTable();
    setupInputForm();
    setupMyInputForm();
    setupCupNameSettings();
    renderCourseNameList();
    updateFilters();
    updateCourseDatalist();
    // ハンディキャップの画面を開いたまま年度を選び直しても、前の年度の値が残らないようにする
    updateHandicapView();
    resetHandicapDetail();
}

// ===== ダッシュボード =====
function updateDashboard() {
    const yearData = getCurrentYearData();
    if (!yearData || !yearData.rounds) return;

    const validRounds = yearData.rounds.filter(r => countParticipants(r) >= MIN_PARTICIPANTS);
    document.getElementById('total-rounds').textContent = validRounds.length;

    const participationCounts = getParticipationCounts(yearData.rounds);
    const validParticipants = Object.values(participationCounts).filter(c => c >= MIN_ROUNDS).length;
    document.getElementById('valid-participants').textContent = validParticipants;

    const bestScore = getBestScore(yearData.rounds);
    document.getElementById('best-score-value').textContent = bestScore.score || '-';
    document.getElementById('best-score-holder').textContent = bestScore.users.length > 0 ? bestScore.users.map(u => withSan(u)).join(', ') : '-';

    const bestPutt = getBestPuttAverage(yearData.rounds);
    document.getElementById('best-putt-value').textContent = bestPutt.average ? bestPutt.average.toFixed(2) : '-';
    document.getElementById('best-putt-holder').textContent = bestPutt.users.length > 0 ? bestPutt.users.map(u => withSan(u)).join(', ') : '-';

    const bestParOn = getBestParOnRate(yearData.rounds);
    document.getElementById('best-paron-value').textContent = bestParOn.rate ? bestParOn.rate.toFixed(1) + '%' : '-';
    document.getElementById('best-paron-holder').textContent = bestParOn.users.length > 0 ? bestParOn.users.map(u => withSan(u)).join(', ') : '-';

    updateMyStats(yearData.rounds);
    updateSpecialAchievements(yearData);
    updateDashboardRanking(yearData.rounds);
}

function updateMyStats(rounds) {
    const user = appState.currentUser;
    const validRounds = rounds.filter(r => {
        const score = r.scores[user];
        return score && score.score && countParticipants(r) >= MIN_PARTICIPANTS;
    });

    document.getElementById('my-rounds').textContent = validRounds.length;

    if (validRounds.length > 0) {
        const scores = validRounds.map(r => r.scores[user].score);
        const avgScore = scores.reduce((a, b) => a + b, 0) / scores.length;
        const bestScore = Math.min(...scores);

        document.getElementById('my-avg-score').textContent = avgScore.toFixed(1);
        document.getElementById('my-best-score').textContent = bestScore;

        const putts = validRounds.filter(r => r.scores[user].putt).map(r => r.scores[user].putt);
        if (putts.length > 0) {
            const avgPutt = putts.reduce((a, b) => a + b, 0) / putts.length;
            document.getElementById('my-avg-putt').textContent = avgPutt.toFixed(2);
        } else {
            document.getElementById('my-avg-putt').textContent = '-';
        }
    } else {
        document.getElementById('my-avg-score').textContent = '-';
        document.getElementById('my-best-score').textContent = '-';
        document.getElementById('my-avg-putt').textContent = '-';
    }
}

function updateSpecialAchievements(yearData) {
    const hioList = document.getElementById('hole-in-one-list');
    if (yearData.holeInOnes && yearData.holeInOnes.length > 0) {
        hioList.innerHTML = yearData.holeInOnes.map(h =>
            `<li>${escapeHtml(withSan(h.user))} - ${escapeHtml(h.date)} (${escapeHtml(h.course)} ${escapeHtml(h.hole)}番ホール)</li>`
        ).join('');
    } else {
        hioList.innerHTML = '<li class="no-data">達成者なし</li>';
    }

    const eagleList = document.getElementById('eagle-list');
    if (yearData.eagles && yearData.eagles.length > 0) {
        eagleList.innerHTML = yearData.eagles.map(e =>
            `<li>${escapeHtml(withSan(e.user))} - ${escapeHtml(e.date)} (${escapeHtml(e.course)} ${escapeHtml(e.hole)}番ホール)</li>`
        ).join('');
    } else {
        eagleList.innerHTML = '<li class="no-data">達成者なし</li>';
    }

    const albatrossList = document.getElementById('albatross-list');
    if (albatrossList) {
        if (yearData.albatrosses && yearData.albatrosses.length > 0) {
            albatrossList.innerHTML = yearData.albatrosses.map(a =>
                `<li>${escapeHtml(withSan(a.user))} - ${escapeHtml(a.date)} (${escapeHtml(a.course)} ${escapeHtml(a.hole)}番ホール)</li>`
            ).join('');
        } else {
            albatrossList.innerHTML = '<li class="no-data">達成者なし</li>';
        }
    }
}

function updateDashboardRanking(rounds) {
    const tbody = document.querySelector('#dashboard-overall-ranking tbody');
    if (!tbody) return;

    const validRounds = rounds.filter(r => countParticipants(r) >= MIN_PARTICIPANTS);

    const rankings = USERS.map(user => {
        const userRounds = validRounds.filter(r => r.scores[user] && r.scores[user].score);
        const scores = getNetScores(user, userRounds);

        return {
            user,
            rounds: userRounds.length,
            average: scores.length >= 1 ? scores.reduce((a, b) => a + b, 0) / scores.length : null,
            isValid: scores.length >= 1
        };
    }).filter(r => r.isValid)
      .sort((a, b) => a.average - b.average);

    let currentRank = 1;
    let prevAverage = null;
    rankings.forEach((r, i) => {
        if (prevAverage !== null && r.average.toFixed(1) !== prevAverage.toFixed(1)) {
            currentRank = i + 1;
        }
        r.rank = currentRank;
        prevAverage = r.average;
    });

    if (rankings.length === 0) {
        tbody.innerHTML = '<tr><td colspan="5" class="no-data">ランキング対象者なし</td></tr>';
        return;
    }

    tbody.innerHTML = rankings.map((r) => {
        const award = getAwardBadge(r.rank);
        return `
            <tr class="rank-${r.rank}">
                <td>${r.rank}</td>
                <td>${r.user}</td>
                <td>${r.average.toFixed(1)}</td>
                <td>${r.rounds}回</td>
                <td>${award}</td>
            </tr>
        `;
    }).join('');
}

// ===== ランキング =====
function updateRankings() {
    const yearData = getCurrentYearData();
    if (!yearData || !yearData.rounds) return;

    // ネット（HC適用）とグロス（HCなし）の両方を表示
    updateOverallRanking(yearData.rounds, true, 'overall-ranking-net');  // ネット
    updateOverallRanking(yearData.rounds, false, 'overall-ranking-gross'); // グロス
    updateBestScoreRanking(yearData.rounds, false);  // ベストスコアはグロスで表示
    updatePuttRanking(yearData.rounds);
    updateParOnRanking(yearData.rounds);
    updateScoreChangeRanking();
}

function updateOverallRanking(rounds, applyHandicap, tableId) {
    const tbody = document.querySelector(`#${tableId} tbody`);
    if (!tbody) return;

    const validRounds = rounds.filter(r => countParticipants(r) >= MIN_PARTICIPANTS);

    const rankings = USERS.map(user => {
        const userRounds = validRounds.filter(r => r.scores[user] && r.scores[user].score);
        const scores = applyHandicap
            ? getNetScores(user, userRounds)
            : userRounds.map(r => r.scores[user].score);

        return {
            user,
            rounds: userRounds.length,
            average: scores.length >= 1 ? scores.reduce((a, b) => a + b, 0) / scores.length : null,
            isValid: scores.length >= 1
        };
    }).filter(r => r.isValid)
      .sort((a, b) => a.average - b.average);

    let currentRank = 1;
    let prevAverage = null;
    rankings.forEach((r, i) => {
        if (prevAverage !== null && r.average.toFixed(1) !== prevAverage.toFixed(1)) {
            currentRank = i + 1;
        }
        r.rank = currentRank;
        prevAverage = r.average;
    });

    // ネット（HC適用）の場合のみ賞を表示
    if (applyHandicap) {
        tbody.innerHTML = rankings.map((r) => {
            const award = getAwardBadge(r.rank);
            return `
                <tr class="rank-${r.rank}">
                    <td>${r.rank}</td>
                    <td>${r.user}</td>
                    <td>${r.average.toFixed(1)}</td>
                    <td>${r.rounds}回</td>
                    <td>${award}</td>
                </tr>
            `;
        }).join('');
    } else {
        // グロス（HCなし）の場合は賞列なし
        tbody.innerHTML = rankings.map((r) => {
            return `
                <tr class="rank-${r.rank}">
                    <td>${r.rank}</td>
                    <td>${r.user}</td>
                    <td>${r.average.toFixed(1)}</td>
                    <td>${r.rounds}回</td>
                </tr>
            `;
        }).join('');
    }
}

function updateBestScoreRanking(rounds, applyHandicap) {
    const tbody = document.querySelector('#best-score-ranking tbody');
    const validRounds = rounds.filter(r => countParticipants(r) >= MIN_PARTICIPANTS);

    const allScores = [];
    validRounds.forEach(round => {
        USERS.forEach(user => {
            if (round.scores[user] && round.scores[user].score) {
                const score = applyHandicap ? getNetScores(user, [round])[0] : round.scores[user].score;
                allScores.push({
                    user,
                    score,
                    originalScore: round.scores[user].score,
                    date: round.date,
                    course: round.course
                });
            }
        });
    });

    allScores.sort((a, b) => a.score - b.score);

    let currentRank = 1;
    let prevScore = null;
    allScores.forEach((s, i) => {
        if (prevScore !== null && s.score !== prevScore) {
            currentRank = i + 1;
        }
        s.rank = currentRank;
        prevScore = s.score;
    });

    const top10 = allScores.slice(0, 10);
    tbody.innerHTML = top10.map((s) => `
        <tr class="${s.rank === 1 ? 'rank-1' : ''}">
            <td>${s.rank}</td>
            <td>${s.user}</td>
            <td>${escapeHtml(s.score)}${applyHandicap && s.originalScore !== s.score ? ` (${escapeHtml(s.originalScore)})` : ''}</td>
            <td>${formatDate(s.date)}</td>
            <td>${escapeHtml(s.course)}</td>
        </tr>
    `).join('');
}

function updatePuttRanking(rounds) {
    const tbody = document.querySelector('#putt-ranking tbody');
    const validRounds = rounds.filter(r => countParticipants(r) >= MIN_PARTICIPANTS);

    const rankings = USERS.map(user => {
        const userRounds = validRounds.filter(r => r.scores[user] && r.scores[user].putt);
        const putts = userRounds.map(r => r.scores[user].putt);

        return {
            user,
            rounds: userRounds.length,
            average: putts.length >= 1 ? putts.reduce((a, b) => a + b, 0) / putts.length : null,
            isValid: putts.length >= 1
        };
    }).filter(r => r.isValid)
      .sort((a, b) => a.average - b.average);

    let currentRank = 1;
    let prevAverage = null;
    rankings.forEach((r, i) => {
        if (prevAverage !== null && r.average.toFixed(2) !== prevAverage.toFixed(2)) {
            currentRank = i + 1;
        }
        r.rank = currentRank;
        prevAverage = r.average;
    });

    tbody.innerHTML = rankings.map((r) => `
        <tr class="${r.rank === 1 ? 'rank-1' : ''}">
            <td>${r.rank}</td>
            <td>${r.user}</td>
            <td>${r.average.toFixed(2)}</td>
            <td>${r.rounds}回</td>
        </tr>
    `).join('');
}

function updateParOnRanking(rounds) {
    const tbody = document.querySelector('#paron-ranking tbody');
    if (!tbody) return;

    const validRounds = rounds.filter(r => countParticipants(r) >= MIN_PARTICIPANTS);

    const rankings = USERS.map(user => {
        const userRounds = validRounds.filter(r => r.scores[user] && r.scores[user].parOn !== undefined);

        if (userRounds.length < 1) {
            return { user, isValid: false };
        }

        // パーオン率の平均を計算（統合率のみ）
        const parOnRates = userRounds.map(r => r.scores[user].parOn).filter(v => v !== undefined && !isNaN(v));
        const avgRate = parOnRates.length > 0 ? parOnRates.reduce((a, b) => a + b, 0) / parOnRates.length : null;

        return {
            user,
            rounds: userRounds.length,
            rate: avgRate,
            isValid: avgRate !== null
        };
    }).filter(r => r.isValid)
      .sort((a, b) => b.rate - a.rate); // 降順

    let currentRank = 1;
    let prevRate = null;
    rankings.forEach((r, i) => {
        if (prevRate !== null && r.rate.toFixed(1) !== prevRate.toFixed(1)) {
            currentRank = i + 1;
        }
        r.rank = currentRank;
        prevRate = r.rate;
    });

    if (rankings.length === 0) {
        tbody.innerHTML = '<tr><td colspan="4" class="no-data">データが不足しています</td></tr>';
        return;
    }

    tbody.innerHTML = rankings.map((r) => `
        <tr class="${r.rank === 1 ? 'rank-1' : ''}">
            <td>${r.rank}</td>
            <td>${r.user}</td>
            <td><strong>${r.rate.toFixed(1)}%</strong></td>
            <td>${r.rounds}回</td>
        </tr>
    `).join('');
}

function updateScoreChangeRanking() {
    const tbody = document.querySelector('#score-change-ranking tbody');
    if (!tbody) return;

    const currentYear = appState.currentYear;
    const lastYear = currentYear - 1;

    const currentYearData = appState.yearData[currentYear];
    const lastYearData = appState.yearData[lastYear];

    if (!currentYearData || !lastYearData) {
        tbody.innerHTML = '<tr><td colspan="5" class="no-data">昨年度のデータがありません</td></tr>';
        return;
    }

    const currentValidRounds = currentYearData.rounds.filter(r => countParticipants(r) >= MIN_PARTICIPANTS);
    const lastValidRounds = lastYearData.rounds.filter(r => countParticipants(r) >= MIN_PARTICIPANTS);

    const rankings = USERS.map(user => {
        const currentUserRounds = currentValidRounds.filter(r => r.scores[user] && r.scores[user].score);
        const lastUserRounds = lastValidRounds.filter(r => r.scores[user] && r.scores[user].score);

        const currentScores = currentUserRounds.map(r => r.scores[user].score);
        const lastScores = lastUserRounds.map(r => r.scores[user].score);

        const currentAvg = currentScores.length >= 1 ? currentScores.reduce((a, b) => a + b, 0) / currentScores.length : null;
        const lastAvg = lastScores.length >= 1 ? lastScores.reduce((a, b) => a + b, 0) / lastScores.length : null;

        const change = (currentAvg !== null && lastAvg !== null) ? currentAvg - lastAvg : null;

        return {
            user,
            lastAvg,
            currentAvg,
            change,
            isValid: change !== null
        };
    }).filter(r => r.isValid)
      .sort((a, b) => a.change - b.change); // 昇順（マイナスが大きい方が上達）

    let currentRank = 1;
    let prevChange = null;
    rankings.forEach((r, i) => {
        if (prevChange !== null && r.change.toFixed(1) !== prevChange.toFixed(1)) {
            currentRank = i + 1;
        }
        r.rank = currentRank;
        prevChange = r.change;
    });

    if (rankings.length === 0) {
        tbody.innerHTML = '<tr><td colspan="5" class="no-data">データが不足しています</td></tr>';
        return;
    }

    tbody.innerHTML = rankings.map((r) => {
        const changeClass = r.change < 0 ? 'score-improved' : r.change > 0 ? 'score-worse' : '';
        const changeSign = r.change > 0 ? '+' : '';
        return `
            <tr class="${r.rank === 1 ? 'rank-1' : ''}">
                <td>${r.rank}</td>
                <td>${r.user}</td>
                <td>${r.lastAvg.toFixed(1)}</td>
                <td>${r.currentAvg.toFixed(1)}</td>
                <td class="${changeClass}">${changeSign}${r.change.toFixed(1)}</td>
            </tr>
        `;
    }).join('');
}

function getAwardBadge(rank) {
    switch (rank) {
        case 1: return '<span class="award-badge award-gold">優勝</span>';
        case 2: return '<span class="award-badge award-silver">準優勝</span>';
        case 3: return '<span class="award-badge award-bronze">3位</span>';
        case 4: return '';
        case 5: return '<span class="award-badge award-penalty">5位</span>';
        case 6: return '<span class="award-badge award-penalty">6位</span>';
        default: return '';
    }
}

// ===== スコア一覧 =====
function updateFilters() {
    const yearData = getCurrentYearData();
    if (!yearData || !yearData.rounds) return;

    const userSelect = document.getElementById('filter-user');
    userSelect.innerHTML = '<option value="all">全員</option>' +
        USERS.map(u => `<option value="${u}">${u}</option>`).join('');

    const courses = [...new Set(yearData.rounds.map(r => r.course))];
    const courseSelect = document.getElementById('filter-course');
    courseSelect.innerHTML = '<option value="all">すべて</option>' +
        courses.map(c => `<option value="${escapeHtml(c)}">${escapeHtml(c)}</option>`).join('');

    // 保存できなかった入力が残っている間は、選んだ名前を消さない
    if (appState.keepBulkInput) return;
    const hioSelect = document.getElementById('hole-in-one-input');
    const eagleSelect = document.getElementById('eagle-input');
    const albatrossSelect = document.getElementById('albatross-input');
    const userOptions = '<option value="">なし</option>' +
        USERS.map(u => `<option value="${u}">${u}</option>`).join('');
    hioSelect.innerHTML = userOptions;
    eagleSelect.innerHTML = userOptions;
    if (albatrossSelect) {
        albatrossSelect.innerHTML = userOptions;
    }
}

function updateScoresTable() {
    const yearData = getCurrentYearData();
    const year = appState.currentYear;
    if (!yearData || !yearData.rounds) return;

    const filterUser = document.getElementById('filter-user').value;
    const filterCourse = document.getElementById('filter-course').value;

    let rounds = [...yearData.rounds];

    if (filterCourse !== 'all') {
        rounds = rounds.filter(r => r.course === filterCourse);
    }

    const tbody = document.querySelector('#scores-table tbody');
    tbody.innerHTML = rounds.map((round, i) => {
        const participants = countParticipants(round);
        const isValid = participants >= MIN_PARTICIPANTS;
        const roundIndex = yearData.rounds.indexOf(round);

        return `
            <tr style="${!isValid ? 'opacity: 0.5;' : ''}" data-round-index="${roundIndex}">
                <td>第${escapeHtml(round.roundNumber || i + 1)}回</td>
                <td>${formatDate(round.date)}</td>
                <td>${escapeHtml(round.course)}</td>
                <td>${participants}名${!isValid ? ' (無効)' : ''}</td>
                ${USERS.map(user => {
                    const scoreData = round.scores[user];
                    if (scoreData && scoreData.score) {
                        const showUser = filterUser === 'all' || filterUser === user;
                        if (!showUser) return '<td class="not-participated">-</td>';
                        return `
                            <td class="score-cell">
                                <div class="score-value">${escapeHtml(scoreData.score)}</div>
                                ${scoreData.putt ? `<div class="putt-value">(${escapeHtml(scoreData.putt)})</div>` : ''}
                            </td>
                        `;
                    }
                    return '<td class="not-participated">-</td>';
                }).join('')}
                <td>
                    <button class="btn-edit" onclick="editRound(${roundIndex}, '${year}')">編集</button>
                </td>
            </tr>
        `;
    }).join('');
}

// ===== スコア入力 =====
// 今日の日付。toISOString は世界標準時のため、日本の朝9時より前は前の日になってしまう
function getToday() {
    const now = new Date();
    const pad = (value) => String(value).padStart(2, '0');
    return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

function setDateToToday(id) {
    const input = document.getElementById(id);
    input.value = getToday();
    input.dataset.initial = input.value;
}

// 日付の入れ忘れと、日付と年度の違いを確かめる。year には、保存先の年度を渡す
function confirmPlayDate(dateId, year) {
    const { value: date, dataset } = document.getElementById(dateId);
    // 開いたまま日が変わっても、日付の欄は開いた日のまま残る。年をまたぐと、前の年度に入ってしまう
    if (date === dataset.initial && date !== getToday()
        && !confirm(`日付が ${date} のままです。この日の回として保存しますか？\n\n違うときは「キャンセル」を押して、日付を直してください。`)) return false;

    // 年度の最後の回を翌年の1月に行うこともあるため、止めずに聞く
    const playYear = Number(date.slice(0, 4));
    if (playYear === year) return true;
    // 年をまたいで開いたままの画面には、新しい年度がまだ並んでいない。選び直せるように足しておく
    updateYearSelectors();
    return confirm(`日付は${playYear}年ですが、${year}年度の回として保存しますか？\n\n前の年度の最後の回を1月に行ったときなどは「OK」を、そうでなければ「キャンセル」を押して、年度か日付を直してください。`);
}

// スコア・パット・パーオン率の入力欄を読む。スコアが無ければ null
function readScoreInputs(scoreId, puttId, parOnId) {
    const read = (id) => document.getElementById(id)?.value || '';
    const score = parseInt(read(scoreId));
    if (!score) return null;
    const putt = parseInt(read(puttId));
    const parOn = parseFloat(read(parOnId) || '0');
    return { score, ...(putt ? { putt } : {}), ...(isNaN(parOn) ? {} : { parOn }) };
}

function setupInputForm() {
    updateYearSelectors();
    // 保存できなかった入力は、ほかのタブを見て戻っても消さない
    if (appState.keepBulkInput) return;
    const container = document.getElementById('score-inputs');
    const yearSelect = document.getElementById('input-year');

    if (appState.editing) {
        const { year: editYear, round } = appState.editing;
        document.getElementById('bulk-input-title').textContent = `${editYear}年 第${round.roundNumber}回 スコア編集`;
        yearSelect.value = editYear;
        yearSelect.disabled = true;
        document.getElementById('input-date').value = round.date;
        delete document.getElementById('input-date').dataset.initial;
        document.getElementById('input-course').value = round.course;

        container.innerHTML = USERS.map(user => {
            const scoreData = round.scores[user] || {};
            const parOnRate = scoreData.parOn || '';
            return `
                <div class="score-input-item">
                    <label>${user}</label>
                    <input type="number" id="score-${user}" placeholder="スコア" min="50" max="200" inputmode="numeric" value="${escapeHtml(scoreData.score || '')}">
                    <input type="number" id="putt-${user}" placeholder="パット" min="10" max="80" inputmode="numeric" value="${escapeHtml(scoreData.putt || '')}">
                    <input type="number" id="paron-${user}" placeholder="パーオン率(%)" min="0" max="100" step="0.1" inputmode="decimal" value="${escapeHtml(parOnRate)}">
                </div>
            `;
        }).join('');

        document.getElementById('save-score-btn').textContent = '更新';
        document.getElementById('delete-score-btn').classList.remove('hidden');
    } else {
        document.getElementById('bulk-input-title').textContent = '全員のスコアを一括入力';
        yearSelect.disabled = false;
        setDateToToday('input-date');
        yearSelect.value = getToday().slice(0, 4);
        document.getElementById('input-course').value = '';

        container.innerHTML = USERS.map(user => `
            <div class="score-input-item">
                <label>${user}</label>
                <input type="number" id="score-${user}" placeholder="スコア" min="50" max="200" inputmode="numeric">
                <input type="number" id="putt-${user}" placeholder="パット" min="10" max="80" inputmode="numeric">
                <input type="number" id="paron-${user}" placeholder="パーオン率(%)" min="0" max="100" step="0.1" inputmode="decimal">
            </div>
        `).join('');

        document.getElementById('save-score-btn').textContent = '保存';
        document.getElementById('delete-score-btn').classList.add('hidden');
    }
}

// ===== 個人スコア入力 =====
const MY_INPUTS = ['my-input-course', 'my-input-score', 'my-input-putt', 'my-input-paron'];

function clearMyInputs() {
    appState.myAttempts = [];
    MY_INPUTS.forEach(id => { document.getElementById(id).value = ''; });
}

function setupMyInputForm() {
    const user = appState.currentUser;
    if (!user) return;

    document.getElementById('my-input-user').textContent = user;

    updateYearSelectors();
    // 書きかけが残っているときに日付だけを今日に戻すと、違う日のスコアとして保存されてしまう
    const hasDraft = MY_INPUTS.some(id => document.getElementById(id).value);
    if (!hasDraft) {
        setDateToToday('my-input-date');
        document.getElementById('my-input-year').value = getToday().slice(0, 4);
    }

    updateMyRecentScores();
}

function updateMyRecentScores() {
    const user = appState.currentUser;
    const container = document.getElementById('my-recent-scores');

    const myScores = [];
    Object.entries(appState.yearData).forEach(([year, yearData]) => {
        if (yearData.rounds) {
            yearData.rounds.forEach(round => {
                if (round.scores[user] && round.scores[user].score) {
                    myScores.push({
                        year,
                        date: round.date,
                        course: round.course,
                        score: round.scores[user].score,
                        putt: round.scores[user].putt
                    });
                }
            });
        }
    });

    myScores.sort((a, b) => new Date(b.date) - new Date(a.date));

    const recent = myScores.slice(0, 5);

    if (recent.length > 0) {
        container.innerHTML = `
            <ul class="recent-scores-list">
                ${recent.map(s => `
                    <li>
                        <span class="recent-score-date">${formatDate(s.date)}</span>
                        <span class="recent-score-value">${escapeHtml(s.score)}${s.putt ? ` (${escapeHtml(s.putt)})` : ''}</span>
                        <span class="recent-score-course">${escapeHtml(s.course)}</span>
                    </li>
                `).join('')}
            </ul>
        `;
    } else {
        container.innerHTML = '<p class="no-data">まだスコアがありません</p>';
    }
}

// 前に押したときの内容が保存できていたのに、日付・コース名・年度を直してもう一度押すと、同じ回が2つになる。
// 保存先を見て、保存できていたら、別の回として保存してよいかを聞く。返すのは、このまま保存を続けてよいか
async function confirmAnotherRound(attempts, year, round, clearInputs) {
    const moved = attempts.filter(attempt => attempt.year !== year || !isSameRound(attempt.round, round));
    if (moved.length === 0) return true;

    const years = [...new Set(moved.map(attempt => attempt.year))];
    const loaded = await Promise.all(years.map(fetchYearData));
    if (loaded.some(data => !data)) {
        showSaveFailure('notSent');
        return false;
    }
    const saved = moved.find(attempt => isChangeSaved(loaded[years.indexOf(attempt.year)], { rounds: [attempt.round] }));
    if (!saved || confirm(`前に押したときの内容（${saved.round.date} ${saved.round.course}）は、保存できていました。\n\n今の内容を、もう1つ別の回として保存しますか？\n\n日付やコース名を直したいだけのときは「キャンセル」を押し、スコア一覧の「編集」から直してください。`)) return true;

    appState.yearData = { ...appState.yearData, ...Object.fromEntries(years.map((y, i) => [y, loaded[i]])) };
    clearInputs();
    updateAllViews();
    switchTab('scores');
    return false;
}

async function saveMyScore() {
    const user = appState.currentUser;
    const date = document.getElementById('my-input-date').value;
    const course = document.getElementById('my-input-course').value;
    const selectedYear = parseInt(document.getElementById('my-input-year').value);
    const score = readScoreInputs('my-input-score', 'my-input-putt', 'my-input-paron');

    if (!date || !course) {
        alert('日付とコースを入力してください');
        return;
    }
    if (!score) {
        alert('スコアを入力してください');
        return;
    }
    if (!confirmPlayDate('my-input-date', selectedYear)) return;

    const round = { date, course, scores: { [user]: score } };
    const attempts = appState.myAttempts;
    appState.myAttempts = [...attempts, { year: selectedYear, round }];
    if (!await confirmAnotherRound(attempts, selectedYear, round, clearMyInputs)) return;

    // 保存できなかったときは、直して送り直せるように入力を残す
    if (!await saveYearChange(selectedYear, () => ({ rounds: [round] }))) return;

    clearMyInputs();
    updateAllViews();
}

// ===== コースリスト更新 =====
function updateCourseDatalist() {
    const courses = new Set();
    Object.values(appState.yearData).forEach(yearData => {
        if (yearData.rounds) {
            yearData.rounds.forEach(round => {
                if (round.course) courses.add(round.course);
            });
        }
    });

    // 手動追加されたコース名をマージ
    if (appState.config && appState.config.courseNames) {
        appState.config.courseNames.forEach(name => courses.add(name));
    }

    const sortedCourses = [...courses].sort();

    // datalist更新（後方互換）
    const datalist = document.getElementById('course-list');
    if (datalist) {
        datalist.innerHTML = sortedCourses.map(c => `<option value="${escapeHtml(c)}">`).join('');
    }

    // コース選択ドロップダウンを更新
    const courseOptions = '<option value=""></option>' +
        sortedCourses.map(c => `<option value="${escapeHtml(c)}">${escapeHtml(c)}</option>`).join('');

    const bulkSelect = document.getElementById('input-course-select');
    if (bulkSelect) {
        bulkSelect.innerHTML = courseOptions;
    }

    const mySelect = document.getElementById('my-input-course-select');
    if (mySelect) {
        mySelect.innerHTML = courseOptions;
    }

    // コース選択ドロップダウンのイベントリスナーを設定
    setupCourseSelectListener('input-course-select', 'input-course');
    setupCourseSelectListener('my-input-course-select', 'my-input-course');
}

// コース選択ドロップダウンから選択時にテキスト入力にセットする
function setupCourseSelectListener(selectId, inputId) {
    const select = document.getElementById(selectId);
    const input = document.getElementById(inputId);
    if (!select || !input) return;

    // 重複登録防止
    if (select.hasAttribute('data-listener-added')) return;
    select.setAttribute('data-listener-added', 'true');

    select.addEventListener('change', () => {
        if (select.value) {
            input.value = select.value;
        }
        // 選択後にselectをリセット（次回も選択可能にする）
        select.value = '';
    });
}

// 一括入力を始める・終える。editing を渡すと、その回の編集になる
function startBulkInput(editing = null) {
    appState.editing = editing;
    appState.keepBulkInput = false;
    appState.bulkAttempts = [];
    clearAchievementInputs();
}

function resetInputForm() {
    startBulkInput();
    setupInputForm();
}

function editRound(index, year) {
    const editYear = parseInt(year) || appState.currentYear;
    const round = appState.yearData[editYear]?.rounds[index];
    if (!round) return;
    // 回は番号でなく内容で覚える。編集中に最新のデータを取り直すと、並びがずれることがあるため
    startBulkInput({ year: editYear, round });
    switchTab('bulk-input');
}

// 編集している回の、保存先の最新の内容を探す。candidates は、あり得る日付とコース名を、確かな順に並べたもの。
// 無ければ、知らせて編集を終える。version は、この内容を元に作った変更を送るときに、baseVersion として付ける
async function findLatestRound(year, candidates) {
    const loaded = USE_LAMBDA_SYNC && LAMBDA_FUNCTION_URL ? await loadYearData(year) : { data: appState.yearData[year] };
    if (!loaded?.data) {
        showSaveFailure('notSent');
        return null;
    }
    const { data: latest, version } = loaded;
    const current = candidates.map(target => latest.rounds.find(round => isSameRound(round, target))).find(Boolean);
    if (!current) {
        alert('この回は、もう削除されているか、ほかの人が先に日付かコース名を変えています。スコア一覧で今の内容を確かめてください。');
        appState.yearData = { ...appState.yearData, [year]: latest };
        startBulkInput();
        updateAllViews();
        return null;
    }
    return { latest, current, version };
}

// 回を削除する内容を作る。known は、この画面で見た内容。
// 見ていない内容まで消さないように、ほかの人が変えていたら、今の内容を出し直して null を返す
async function buildDeleteChange(year, known) {
    const found = await findLatestRound(year, known);
    if (!found) return null;
    const { latest, current, version } = found;
    if (!known.some(item => USERS.every(user => isSameScore(item.scores[user], current.scores[user])))) {
        alert('この回のスコアは、ほかの人が先に変えています。今の内容を出し直すので、確かめてから、もう一度「削除」を押してください。');
        appState.yearData = { ...appState.yearData, [year]: latest };
        startBulkInput({ year, round: current });
        updateAllViews();
        return null;
    }
    return { baseVersion: version, deleteRound: { date: current.date, course: current.course } };
}

async function deleteRound() {
    const { editing, bulkAttempts } = appState;
    if (!editing) return;
    const { year, round } = editing;

    if (!confirm(`このラウンドを削除しますか？\n\n${round.date} ${round.course}`)) return;

    const known = [round, ...bulkAttempts.map(attempt => attempt.round)];
    if (!await saveYearChange(year, () => buildDeleteChange(year, known))) return;

    startBulkInput();
    updateAllViews();
    switchTab('scores');
}

// 特別達成の入力欄（一括入力の画面）。達成記録の種類ごとの、入力欄の名前
const ACHIEVEMENT_INPUTS = { holeInOnes: 'hole-in-one', eagles: 'eagle', albatrosses: 'albatross' };

function readAchievementInputs(date, course) {
    return Object.fromEntries(Object.entries(ACHIEVEMENT_INPUTS).map(([key, name]) => {
        const user = document.getElementById(`${name}-input`)?.value;
        const hole = document.getElementById(`${name}-hole`)?.value;
        return [key, user && hole ? [{ user, date, course, hole: parseInt(hole) }] : []];
    }));
}

function clearAchievementInputs() {
    Object.values(ACHIEVEMENT_INPUTS).flatMap(name => [`${name}-input`, `${name}-hole`]).forEach(id => {
        const input = document.getElementById(id);
        if (input) input.value = '';
    });
}

const isSameScore = (a, b) => ['score', 'putt', 'parOn'].every(key => (a?.[key] || 0) === (b?.[key] || 0));

// 編集した回を保存する内容を作る。作れなければ、理由を知らせて null を返す。
// 編集している間にほかの人が入れたスコアを消さないように、保存先の最新の回に、この画面で変えた人の分だけを重ねる
async function buildEditChange({ year, round: original }, attempts, edited) {
    const sentRounds = attempts.map(attempt => attempt.round);
    const found = await findLatestRound(year, [original, ...sentRounds, edited]);
    if (!found) return null;
    const { current, version } = found;
    // 前に押したときの値が、返事が戻らなかっただけで保存できていたら、元の値に戻すことも変更になる。
    // 届いていなければ変更に数えない。数えると、その間にほかの人が入れた点を消してしまう
    const isTouched = (user) => !isSameScore(original.scores[user], edited.scores[user])
        || sentRounds.some(sent => !isSameScore(sent.scores[user], original.scores[user]) && isSameScore(sent.scores[user], current.scores[user]));
    const scores = USERS
        .map(user => [user, isTouched(user) ? edited.scores[user] : current.scores[user]])
        .filter(([, score]) => score);
    return {
        baseVersion: version,
        deleteRound: { date: current.date, course: current.course },
        rounds: [{ ...edited, scores: Object.fromEntries(scores) }]
    };
}

// 新しい回を保存する内容を作る。作れなければ、理由を知らせて null を返す。
// 前に押したときの内容が保存できていて、その後で入力から消した人がいれば、その人の分を保存先からも消す
async function buildNewChange(attempts, year, round) {
    const withdrawn = attempts
        .filter(attempt => attempt.year === year && isSameRound(attempt.round, round))
        .flatMap(attempt => Object.entries(attempt.round.scores))
        .filter(([user]) => !round.scores[user]);
    if (withdrawn.length === 0) return { rounds: [round] };

    const latest = await loadYearData(year);
    if (!latest) {
        showSaveFailure('notSent');
        return null;
    }
    // 送ったときと違う点は、ほかの人が入れ直したものなので残す
    const current = latest.data.rounds.find(item => isSameRound(item, round))?.scores || {};
    const isWithdrawn = (user) => withdrawn.some(([name, score]) => name === user && isSameScore(score, current[user]));
    if (!Object.keys(current).some(isWithdrawn)) return { rounds: [round] };
    const kept = Object.entries(current).filter(([user]) => !isWithdrawn(user));
    return {
        baseVersion: latest.version,
        deleteRound: { date: round.date, course: round.course },
        rounds: [{ ...round, scores: { ...Object.fromEntries(kept), ...round.scores } }]
    };
}

async function saveScore() {
    const date = document.getElementById('input-date').value;
    const course = document.getElementById('input-course').value;
    const { editing, bulkAttempts: attempts } = appState;
    const year = editing ? editing.year : parseInt(document.getElementById('input-year').value);

    if (!date || !course) {
        alert('日付とコースを入力してください');
        return;
    }

    const scores = Object.fromEntries(USERS
        .map(user => [user, readScoreInputs(`score-${user}`, `putt-${user}`, `paron-${user}`)])
        .filter(([, score]) => score));
    const participants = Object.keys(scores).length;

    if (participants === 0) {
        alert('少なくとも1名のスコアを入力してください');
        return;
    }
    if (participants < MIN_PARTICIPANTS) {
        const proceed = confirm(`参加者が${participants}名です。有効なラウンドは${MIN_PARTICIPANTS}名以上必要です。それでも保存しますか？`);
        if (!proceed) return;
    }
    if (editing?.round.date !== date && !confirmPlayDate('input-date', year)) return;

    // 保存できるまでは、直して送り直せるように入力を残す
    appState.keepBulkInput = true;
    const round = { date, course, scores };
    appState.bulkAttempts = [...attempts, { year, round }];
    // 特別達成は新規・編集どちらでも追加可能。待つ間に別の回を開かれても混ざらないように、先に読んでおく
    const achievements = readAchievementInputs(date, course);
    if (!editing && !await confirmAnotherRound(attempts, year, round, startBulkInput)) return;
    const buildChange = async () => {
        const change = editing ? await buildEditChange(editing, attempts, round) : await buildNewChange(attempts, year, round);
        return change && { ...change, ...achievements };
    };
    if (!await saveYearChange(year, buildChange)) return;

    // 待つ間に別の回の編集を始めていたら、そちらはそのまま続けてもらう
    if (appState.editing !== editing) return;
    startBulkInput();
    updateAllViews();
}

// ===== ハンディキャップ確認画面 =====
function updateHandicapView() {
    const container = document.getElementById('handicap-list');
    const year = appState.currentYear;
    const isPast = isPastYear(year);

    const updateButton = document.getElementById('update-handicap-btn');
    updateButton.disabled = isPast;
    if (isPast) {
        updateButton.textContent = `${year}年は終わったため更新できません`;
    } else {
        updateButton.textContent = isJulyUpdate(year)
            ? `${year}年7月からのハンディキャップを更新`
            : `${year}年のハンディキャップを更新`;
    }

    // 大きく出すのは順位に使う値 (固定値)。計算値は、次の見直しの目安として小さく並べる
    const handicaps = USERS.map(user => {
        const hcData = calculateNextHandicap(user, year);
        return {
            user,
            untilJune: getAppliedHandicap(user, year, false),
            fromJuly: getAppliedHandicap(user, year, true),
            index: hcData.index,
            rounds: hcData.totalRounds
        };
    }).sort((a, b) => a.fromJuly - b.fromJuly);

    container.innerHTML = `<p class="help-text">${describeFixedHandicaps(year)}</p>` + handicaps.map(hc => `
        <div class="handicap-item" onclick="showHandicapDetail('${hc.user}')">
            <div class="handicap-user">${hc.user}</div>
            <div class="handicap-index"><small>6月まで</small>${hc.untilJune.toFixed(1)}</div>
            <div class="handicap-index"><small>7月から</small>${hc.fromJuly.toFixed(1)}</div>
            <div class="handicap-rounds">計算値 ${hc.index.toFixed(1)} / ${hc.rounds}ラウンド</div>
        </div>
    `).join('');
}

function formatFixedDate(fixed) {
    return new Date(fixed.fixedAt).toLocaleDateString('ja-JP');
}

// どの値を順位に使っているかと、更新ボタンを押すとどうなるかの説明
function describeFixedHandicaps(year) {
    const { untilJune, fromJuly } = getFixedHandicaps(year);
    const only = untilJune || fromJuly;

    let applied = `${year}年のハンディキャップは、まだ固定していません。固定するまでは、${isPastYear(year) ? `${year}年の最後` : '今日'}までのスコアで計算した値を順位に使います。`;
    if (untilJune && fromJuly) {
        applied = `${year}年の順位には、6月までの回は ${formatFixedDate(untilJune)} に固定した値、7月からの回は ${formatFixedDate(fromJuly)} に固定した値を使っています。`;
    } else if (only) {
        applied = `${year}年の順位には、${formatFixedDate(only)} に固定した値を使っています。`;
    }

    if (isPastYear(year)) {
        return `${applied}「計算値」は${year}年の最後までのスコアで計算した値です。`;
    }
    if (!isJulyUpdate(year)) {
        return `${applied}「計算値」は今日までのスコアで計算した値です。更新ボタンを押すと、この値で固定されます。`;
    }
    const waiting = untilJune && !fromJuly ? '7月からの回に使う値は、まだ固定していません。' : '';
    const use = untilJune ? '7月からの回に使う値' : '1年を通して使う値';
    return `${applied}${waiting}「計算値」は6月までのスコアで計算した値です。更新ボタンを押すと、${use}として固定されます。`;
}

// 年度やスコアが変わると、開いたままの詳細は古い値になるため、選び直してもらう
function resetHandicapDetail() {
    document.getElementById('handicap-detail-title').textContent = 'ハンディキャップ詳細';
    document.getElementById('handicap-detail').innerHTML = '<p class="no-data">ユーザーを選択してください</p>';
}

function showHandicapDetail(user) {
    const year = appState.currentYear;
    const kind = getFixedHandicapOf(user, year, false) === undefined ? '計算値' : '固定値';
    const hcData = calculateNextHandicap(user, year);
    let calculatedUntil = '今日まで';
    if (isPastYear(year)) {
        calculatedUntil = `${year}年の最後まで`;
    } else if (isJulyUpdate(year)) {
        calculatedUntil = '6月まで';
    }
    const detailTitle = document.getElementById('handicap-detail-title');
    const detailContainer = document.getElementById('handicap-detail');

    detailTitle.textContent = `${user}さんのハンディキャップ詳細（${year}年）`;

    // デバッグ用ログ
    console.log(`${user}のハンディキャップデータ:`, {
        totalRounds: hcData.totalRounds,
        best8Length: hcData.best8.length,
        best8: hcData.best8
    });

    if (hcData.best8.length === 0) {
        detailContainer.innerHTML = '<p class="no-data">データが不足しています（3ラウンド以上必要）</p>';
        return;
    }

    const avgDiff = hcData.best8.reduce((sum, r) => sum + r.differential, 0) / hcData.best8.length;

    detailContainer.innerHTML = `
        <div class="handicap-summary">
            <div class="summary-item">
                <span class="summary-label">6月までの回に使う値（${kind}）</span>
                <span class="summary-value">${getAppliedHandicap(user, year, false).toFixed(1)}</span>
            </div>
            <div class="summary-item">
                <span class="summary-label">7月からの回に使う値（${kind}）</span>
                <span class="summary-value">${getAppliedHandicap(user, year, true).toFixed(1)}</span>
            </div>
            <div class="summary-item">
                <span class="summary-label">${calculatedUntil}の計算値</span>
                <span class="summary-value">${hcData.index.toFixed(1)}</span>
            </div>
            <div class="summary-item">
                <span class="summary-label">対象ラウンド数</span>
                <span class="summary-value">${hcData.totalRounds}ラウンド</span>
            </div>
            <div class="summary-item">
                <span class="summary-label">ベスト採用数</span>
                <span class="summary-value">${hcData.best8.length}ラウンド</span>
            </div>
            <div class="summary-item">
                <span class="summary-label">平均差分スコア</span>
                <span class="summary-value">${avgDiff.toFixed(1)}</span>
            </div>
        </div>

        <h4>ベストスコア一覧</h4>
        <table class="best-scores-table">
            <thead>
                <tr>
                    <th>日付</th>
                    <th>コース</th>
                    <th>スコア</th>
                    <th>差分</th>
                </tr>
            </thead>
            <tbody>
                ${hcData.best8.map(round => `
                    <tr>
                        <td>${formatDate(round.date)}</td>
                        <td>${escapeHtml(round.course)}</td>
                        <td>${escapeHtml(round.score)}</td>
                        <td>${round.differential.toFixed(1)}</td>
                    </tr>
                `).join('')}
            </tbody>
        </table>
    `;
}

// ===== カップ名設定 =====
function getDefaultCupName(year) {
    return DEFAULT_CUP_NAMES[year] || SERVER_DEFAULT_CUP_NAME;
}

function getCupName() {
    const year = appState.currentYear;
    const yearData = appState.yearData[year];
    if (yearData && yearData.cupName) {
        // 2026年は「正本 杯」と空白入りで登録されている
        return yearData.cupName.replace(/\s+杯$/, '杯');
    }
    return getDefaultCupName(year);
}

function updateCupName() {
    const year = appState.currentYear;
    const cupName = getCupName();

    document.getElementById('cup-title').textContent = `${year}${cupName}`;

    const loginTitle = document.querySelector('.login-container h1');
    if (loginTitle) {
        loginTitle.textContent = cupName;
    }

    document.title = `${cupName} ゴルフスコア管理`;
}

function setupCupNameSettings() {
    const cupName = getCupName();
    const input = document.getElementById('cup-name-input');
    if (input) {
        input.value = cupName;
    }
}

async function saveCupName() {
    const input = document.getElementById('cup-name-input');
    const cupName = input.value.trim();

    if (!cupName) {
        alert('カップ名を入力してください');
        return;
    }
    if (!await saveYearChange(appState.currentYear, () => ({ cupName }))) return;

    updateAllViews();
    alert('カップ名を保存しました');
}

// ===== コース名管理 =====
async function addCourseName() {
    const input = document.getElementById('course-name-input');
    const courseName = input.value.trim();

    if (!courseName) {
        alert('コース名を入力してください');
        return;
    }

    if ((appState.config.courseNames || []).includes(courseName)) {
        alert('このコース名は既に登録されています');
        return;
    }

    // 失敗の通知は saveConfig が出す
    const saved = await saveConfig(config => ({
        ...config,
        courseNames: [...new Set([...(config.courseNames || []), courseName])].sort()
    }));
    if (!saved) return;

    input.value = '';
    renderCourseNameList();
    updateCourseDatalist();
    alert('コース名を追加しました');
}

async function deleteCourseName(courseName) {
    if (!confirm(`コース「${courseName}」を削除しますか？\n\n※スコアデータに存在するコースはドロップダウンに引き続き表示されます。`)) {
        return;
    }

    const saved = await saveConfig(config => ({
        ...config,
        courseNames: (config.courseNames || []).filter(name => name !== courseName)
    }));
    if (!saved) return;

    renderCourseNameList();
    updateCourseDatalist();
}

function renderCourseNameList() {
    const container = document.getElementById('course-name-list');
    if (!container) return;

    const courseNames = appState.config.courseNames || [];

    if (courseNames.length === 0) {
        container.innerHTML = '<p class="no-data">手動追加されたコースはありません</p>';
        return;
    }

    container.innerHTML = courseNames.map(name =>
        `<div class="course-name-item">
            <span class="course-name-text">${escapeHtml(name)}</span>
            <button class="btn-delete-course" data-course="${escapeHtml(name)}">削除</button>
        </div>`
    ).join('');

    container.querySelectorAll('.btn-delete-course').forEach(btn => {
        btn.addEventListener('click', () => {
            deleteCourseName(btn.dataset.course);
        });
    });
}

// ===== ハンディキャップ更新 =====
// 設定と、計算に使う年度のスコアを読み直す。1つでも読めなければ、何も変えずに false を返す
// 開いたままの画面では、ほかの人が後から入れたスコアが計算から抜け、固定済みの値にも気づけないため
async function reloadForHandicapUpdate(year) {
    if (!USE_LAMBDA_SYNC || !LAMBDA_FUNCTION_URL) return true;

    const known = [...appState.availableYears, ...Object.keys(appState.yearData)].map(Number);
    const years = [...new Set(known)].filter(y => y <= Number(year));
    const [config, ...loaded] = await Promise.all([fetchConfig(), ...years.map(fetchYearData)]);
    if (!config || loaded.some(data => !data)) return false;

    appState.config = config;
    appState.yearData = { ...appState.yearData, ...Object.fromEntries(years.map((y, i) => [y, loaded[i]])) };
    return true;
}

async function updateAndSaveHandicaps() {
    const year = appState.currentYear;
    if (isPastYear(year)) {
        alert(`${year}年は終わった年度のため、ハンディキャップを更新できません。`);
        return;
    }
    if (!await reloadForHandicapUpdate(year)) {
        alert('最新のデータの読み込みに失敗したため、更新を中止しました。ネットワーク接続を確認してください。');
        return;
    }
    updateHandicapView();
    resetHandicapDetail();
    updateDashboard();

    // 1月の更新は年度の値を、6月からの更新は7月からの回に使う値を固定する
    const isFromJuly = isJulyUpdate(year);
    const { untilJune, fromJuly } = getFixedHandicaps(year);
    const replaced = isFromJuly ? fromJuly : untilJune;
    const warning = replaced
        ? `\n\n【注意】今は ${formatFixedDate(replaced)} に固定した値です。置き換えると、これまでの回の順位も変わります。`
        : '';
    const confirmMsg = isFromJuly
        ? `${year}年7月からの回に使うハンディキャップを更新しますか？\n\n6月までのスコアで計算した値で固定します。${untilJune ? '6月までの回に使う値と、ほかの年度の順位は変わりません。' : '1月の値が無いため、6月までの回にもこの値を使います。ほかの年度の順位は変わりません。'}${warning}\n\n※6月までの回のスコアを、すべて入れてから更新してください。`
        : `${year}年のハンディキャップを更新しますか？\n\n今日までのスコアで計算した値で固定します。ほかの年度の順位は変わりません。${warning}\n\n※7月からの回に使う値は、6月の更新で固定します。`;

    if (!confirm(confirmMsg)) {
        return;
    }

    // 表示中の年度の値だけを差し替え、ほかの年度の値はそのまま残す
    const now = new Date();
    const values = Object.fromEntries(USERS.map(user => [user, calculateNextHandicap(user, year).index]));
    const entry = { values, fixedAt: now.toISOString() };
    const previous = appState.config;
    appState.config = {
        ...previous,
        handicapsByYear: {
            ...previous.handicapsByYear,
            [year]: { ...previous.handicapsByYear?.[year], ...(isFromJuly ? { fromJuly: entry } : entry) }
        }
    };

    try {
        // 保存できていない値で順位を出すと、ほかの人の画面と食い違うため元に戻す（失敗の通知は saveConfig が出す）
        if (!await saveConfig()) {
            appState.config = previous;
            return;
        }
        updateHandicapView();
        resetHandicapDetail();
        updateDashboard();
        alert(`${year}年のハンディキャップを更新しました\n更新日時: ${now.toLocaleString('ja-JP')}`);
    } catch (error) {
        console.error('ハンディキャップ保存エラー:', error);
        alert('ハンディキャップの保存に失敗しました');
    }
}

// ===== データエクスポート/インポート =====
function exportData() {
    const year = appState.currentYear;
    const yearData = appState.yearData[year];
    if (!yearData) return;

    const dataStr = JSON.stringify(yearData, null, 2);
    const blob = new Blob([dataStr], { type: 'application/json' });
    const url = URL.createObjectURL(blob);

    const a = document.createElement('a');
    a.href = url;
    a.download = `data-${year}.json`;
    a.click();

    URL.revokeObjectURL(url);
}

function importData(e) {
    const file = e.target.files[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = async (event) => {
        try {
            const importedData = JSON.parse(event.target.result);

            // 新形式（年度別）のチェック
            if (importedData.year && importedData.rounds) {
                const proceed = confirm(`${importedData.year}年のデータをインポートしますか？`);
                if (proceed) {
                    const saved = await saveYearChange(importedData.year, () => importedData);
                    updateAllViews();
                    if (saved) alert('データをインポートしました');
                }
            }
            // 旧形式のチェック
            else if (importedData.years && importedData.handicaps) {
                const proceed = confirm('旧形式のデータを検出しました。インポートしますか？');
                if (proceed) {
                    // 旧形式のハンディキャップはどの年度の値か分からないため、取り込まない
                    // （取り込むと、2026年に固定した値が置き換わり、確定した順位が変わる）
                    const results = [];
                    for (const year of Object.keys(importedData.years)) {
                        results.push(await saveYearChange(parseInt(year), () => ({
                            rounds: importedData.years[year].rounds || [],
                            holeInOnes: importedData.years[year].holeInOnes || [],
                            eagles: importedData.years[year].eagles || [],
                            cupName: importedData.cupNames?.[year] || getDefaultCupName(year)
                        })));
                    }

                    updateAllViews();
                    if (results.every(Boolean)) alert('データをインポートしました');
                }
            } else {
                throw new Error('無効なデータ形式です');
            }
        } catch (error) {
            alert('データのインポートに失敗しました: ' + error.message);
        }
    };
    reader.readAsText(file);

    e.target.value = '';
}

// ===== ユーティリティ関数 =====
function countParticipants(round) {
    return Object.values(round.scores).filter(s => s && s.score).length;
}

function getParticipationCounts(rounds) {
    const counts = {};
    USERS.forEach(user => counts[user] = 0);

    const validRounds = rounds.filter(r => countParticipants(r) >= MIN_PARTICIPANTS);
    validRounds.forEach(round => {
        USERS.forEach(user => {
            if (round.scores[user] && round.scores[user].score) {
                counts[user]++;
            }
        });
    });

    return counts;
}

function getBestScore(rounds) {
    const validRounds = rounds.filter(r => countParticipants(r) >= MIN_PARTICIPANTS);
    let bestScore = null;
    let bestUsers = [];

    const participationCounts = getParticipationCounts(rounds);
    const validUsers = USERS.filter(u => participationCounts[u] >= 1);

    validRounds.forEach(round => {
        validUsers.forEach(user => {
            if (round.scores[user] && round.scores[user].score) {
                const score = round.scores[user].score;
                if (bestScore === null || score < bestScore) {
                    bestScore = score;
                    bestUsers = [user];
                } else if (score === bestScore && !bestUsers.includes(user)) {
                    bestUsers.push(user);
                }
            }
        });
    });

    return { score: bestScore, user: bestUsers[0] || null, users: bestUsers };
}

function getBestPuttAverage(rounds) {
    const validRounds = rounds.filter(r => countParticipants(r) >= MIN_PARTICIPANTS);

    const participationCounts = getParticipationCounts(rounds);
    const validUsers = USERS.filter(u => participationCounts[u] >= 1);

    let bestAvg = null;
    let bestUsers = [];

    validUsers.forEach(user => {
        const userRounds = validRounds.filter(r => r.scores[user] && r.scores[user].putt);
        if (userRounds.length >= 1) {
            const putts = userRounds.map(r => r.scores[user].putt);
            const avg = putts.reduce((a, b) => a + b, 0) / putts.length;

            if (bestAvg === null || avg < bestAvg) {
                // 表示精度(小数点2桁)で比較して更新
                bestAvg = avg;
                bestUsers = [user];
            } else if (bestAvg !== null && avg.toFixed(2) === bestAvg.toFixed(2)) {
                bestUsers.push(user);
            }
        }
    });

    return { average: bestAvg, user: bestUsers[0] || null, users: bestUsers };
}

// 総合パーオン率を計算（Par3:4H, Par4:10H, Par5:4Hの重み付け平均）
function calculateTotalParOnRate(parOn) {
    if (!parOn || typeof parOn !== 'object') return null;

    const par3 = parOn.par3;
    const par4 = parOn.par4;
    const par5 = parOn.par5;

    // 少なくとも1つは値が必要
    if (par3 === undefined && par4 === undefined && par5 === undefined) return null;

    // 標準的なコース構成: Par3=4H, Par4=10H, Par5=4H (合計18H)
    const par3Holes = 4;
    const par4Holes = 10;
    const par5Holes = 4;

    let totalWeightedRate = 0;
    let totalHoles = 0;

    if (par3 !== undefined && !isNaN(par3)) {
        totalWeightedRate += par3 * par3Holes;
        totalHoles += par3Holes;
    }
    if (par4 !== undefined && !isNaN(par4)) {
        totalWeightedRate += par4 * par4Holes;
        totalHoles += par4Holes;
    }
    if (par5 !== undefined && !isNaN(par5)) {
        totalWeightedRate += par5 * par5Holes;
        totalHoles += par5Holes;
    }

    if (totalHoles === 0) return null;
    return totalWeightedRate / totalHoles;
}

function getBestParOnRate(rounds) {
    const validRounds = rounds.filter(r => countParticipants(r) >= MIN_PARTICIPANTS);

    const participationCounts = getParticipationCounts(rounds);
    const validUsers = USERS.filter(u => participationCounts[u] >= 1);

    let bestRate = null;
    let bestUsers = [];

    validUsers.forEach(user => {
        const userRounds = validRounds.filter(r => r.scores[user] && r.scores[user].parOn !== undefined);
        if (userRounds.length >= 1) {
            // パーオン率の平均を計算（統合率のみ）
            const parOnRates = userRounds.map(r => r.scores[user].parOn).filter(r => r !== undefined && !isNaN(r));
            if (parOnRates.length >= 1) {
                const avgRate = parOnRates.reduce((a, b) => a + b, 0) / parOnRates.length;

                if (bestRate === null || avgRate > bestRate) {
                    // 表示精度(小数点1桁)で比較して更新
                    bestRate = avgRate;
                    bestUsers = [user];
                } else if (bestRate !== null && avgRate.toFixed(1) === bestRate.toFixed(1)) {
                    bestUsers.push(user);
                }
            }
        }
    });

    return { rate: bestRate, user: bestUsers[0] || null, users: bestUsers };
}

function getBestScoreChange() {
    const currentYear = appState.currentYear;
    const lastYear = currentYear - 1;

    const currentYearData = appState.yearData[currentYear];
    const lastYearData = appState.yearData[lastYear];

    if (!currentYearData || !lastYearData) {
        return { change: null, user: null };
    }

    const currentValidRounds = currentYearData.rounds.filter(r => countParticipants(r) >= MIN_PARTICIPANTS);
    const lastValidRounds = lastYearData.rounds.filter(r => countParticipants(r) >= MIN_PARTICIPANTS);

    let best = { change: null, user: null };

    USERS.forEach(user => {
        const currentUserRounds = currentValidRounds.filter(r => r.scores[user] && r.scores[user].score);
        const lastUserRounds = lastValidRounds.filter(r => r.scores[user] && r.scores[user].score);

        const currentScores = currentUserRounds.map(r => r.scores[user].score);
        const lastScores = lastUserRounds.map(r => r.scores[user].score);

        if (currentScores.length >= 1 && lastScores.length >= 1) {
            const currentAvg = currentScores.reduce((a, b) => a + b, 0) / currentScores.length;
            const lastAvg = lastScores.reduce((a, b) => a + b, 0) / lastScores.length;
            const change = currentAvg - lastAvg;

            // 最も上達した人（changeが小さい＝マイナスが大きい）
            if (best.change === null || change < best.change) {
                best.change = change;
                best.user = user;
            }
        }
    });

    return best;
}

function formatDate(dateStr) {
    if (!dateStr) return '-';
    const date = new Date(dateStr);
    return `${date.getMonth() + 1}/${date.getDate()}`;
}

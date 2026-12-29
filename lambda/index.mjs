// Lambda関数: ゴルフスコアデータをS3に保存（年度別ファイル対応版）
// 注意: CORSは関数URLの設定で行うため、コード内ではCORSヘッダーを設定しない
import { S3Client, PutObjectCommand, GetObjectCommand, ListObjectsV2Command } from '@aws-sdk/client-s3';
import { ensureYearLimits, invalid, isKnownGroup, isSurveyGroup, parseBody, validateConfig, validateSurvey, validateYearData } from './validate.mjs';

const s3Client = new S3Client({ region: process.env.AWS_REGION });
const BUCKET_NAME = process.env.BUCKET_NAME;
const CONFIG_FILE_KEY = 'config.json';

// ほかの人の保存と重なったときに、読み直してやり直す回数と、その間に待つ長さ。
// 1回の重なりで必ず誰か1人は書けるため、6人が一斉に保存しても足りる
const MAX_WRITES = 10;
const RETRY_WAIT_MS = 30;
// 重なったときに S3 が返す失敗。404 は、読んだ後でファイルが消されたとき
const OVERLAP_STATUSES = [404, 409, 412];
// まだファイルが無いことを表す印
const NO_FILE = '';

// グループ別データ分離: group パラメータ指定時は S3 キーに「{group}/」プレフィックスを付け、
// 既存データ(バケット直下)と競合しない別ファイルを読み書きする。
// 例: group=kondo → kondo/config.json, kondo/data-2026.json
// group 未指定時は従来どおり(後方互換)。
// 使えるグループは validate.mjs に並べる。並べていない名前では、保存も読み込みもできない。

// グループ別のデフォルト設定(データファイル未作成時の初期値)
const GROUP_DEFAULTS = {
    '': {
        cupName: '正本杯',
        // カップ名をまだ決めていない年度の名前（2026年の結果、2027年の名前の権利は渡邉さん）。app.js の DEFAULT_CUP_NAMES と同じにする
        cupNames: { 2027: '渡邉杯' },
        handicaps: { "松本": 0, "正本": 0, "渡邉": 0, "近藤": 0, "比企": 0, "内藤": 0 }
    },
    'kondo': {
        cupName: '近藤杯',
        handicaps: { "近藤": 0, "鹿中": 0 }
    }
};

function resolveGroup(queryParams) {
    const group = queryParams.group || '';
    if (!isKnownGroup(group)) {
        throw invalid('不正なグループ名です');
    }
    return group;
}

// 送られてきたデータが、その保存先に入れてよいものかを確かめる。よくなければ理由を付けて止める
function validateForSave(data, action, group) {
    if (action === 'config') {
        return isSurveyGroup(group) ? validateSurvey(data, group) : validateConfig(data, group);
    }
    if (isSurveyGroup(group)) {
        throw invalid('アンケートの保存先に、スコアは保存できません');
    }
    return validateYearData(data, group);
}

// 固定したハンディキャップは、送られてきた設定に無くても残す。
// 年度ごとに分ける前の画面を開いたままの人が設定を保存すると、固定した値が丸ごと消え、確定した順位が変わるため
function keepFixedHandicaps(current, incoming) {
    const kept = current.handicapsByYear;
    if (!kept) return incoming;
    const sent = incoming.handicapsByYear || {};
    const years = [...new Set([...Object.keys(kept), ...Object.keys(sent)])];
    return { ...incoming, handicapsByYear: Object.fromEntries(years.map(year => [year, { ...kept[year], ...sent[year] }])) };
}

function keyPrefix(group) {
    return group ? `${group}/` : '';
}

function groupDefaults(group) {
    return GROUP_DEFAULTS[group] || GROUP_DEFAULTS[''];
}

function defaultCupName(group, year) {
    const { cupName, cupNames } = groupDefaults(group);
    return cupNames?.[year] || cupName;
}

export const handler = async (event) => {
    // レスポンスヘッダー（CORSは関数URL設定で管理）
    const headers = {
        'Content-Type': 'application/json'
    };

    // 関数URLの場合はrequestContext.http.methodを使用
    const method = event.requestContext?.http?.method || event.httpMethod;

    // クエリパラメータを取得
    const queryParams = event.queryStringParameters || {};
    const year = queryParams.year;
    const action = queryParams.action; // 'config', 'years', 'data'

    try {
        // グループ(データ分離用プレフィックス)。未指定なら従来動作
        const group = resolveGroup(queryParams);

        if (method === 'GET') {
            // アクション別の処理
            if (action === 'config') {
                // 設定ファイルを取得
                const { data, version } = await getConfig(group);
                return {
                    statusCode: 200,
                    headers,
                    body: JSON.stringify(isSurveyGroup(group) ? data : { ...data, version })
                };
            } else if (action === 'years') {
                // 利用可能な年度一覧を取得
                const years = await getAvailableYears(group);
                return {
                    statusCode: 200,
                    headers,
                    body: JSON.stringify({ years })
                };
            } else if (year) {
                // 年度はファイル名に使うため、4桁の数字だけを受け付ける
                if (!/^\d{4}$/.test(year)) {
                    throw invalid('年度は4桁の数字で指定してください');
                }
                // 特定年度のデータを取得
                const { data, version } = await getYearData(year, group);
                return {
                    statusCode: 200,
                    headers,
                    body: JSON.stringify({ ...data, version })
                };
            } else {
                // 年度指定なしの場合はエラー
                return {
                    statusCode: 400,
                    headers,
                    body: JSON.stringify({ error: '年度を指定してください（?year=2025）' })
                };
            }
        } else if (method === 'POST') {
            // データ保存。確かめ終わるまで、保存先には何も書かない
            const bodyData = parseBody(event);
            validateForSave(bodyData, action, group);

            if (action === 'config') {
                // 設定ファイルを保存
                if (isSurveyGroup(group)) {
                    // 1人に1つのファイルで、いつも本人の最後の回答に置き換える
                    await writeJson(configKey(group), bodyData);
                } else {
                    await saveConfig(bodyData, group);
                }
                return {
                    statusCode: 200,
                    headers,
                    body: JSON.stringify({ message: '設定を保存しました' })
                };
            } else {
                // 年度別データを保存
                const yearToSave = bodyData.year;
                console.log(`年度データ保存開始: ${yearToSave}`, JSON.stringify(bodyData).substring(0, 200));

                await saveYearData(yearToSave, bodyData, group);

                // config.jsonのavailableYearsを更新
                await updateAvailableYears(yearToSave, group);

                return {
                    statusCode: 200,
                    headers,
                    body: JSON.stringify({ message: `${yearToSave}年のデータを保存しました` })
                };
            }
        }

        return {
            statusCode: 400,
            headers,
            body: JSON.stringify({ error: '不正なリクエストです' })
        };
    } catch (error) {
        if ([400, 409].includes(error.statusCode)) {
            console.warn('受け付けなかった要求:', error.message);
            return {
                statusCode: error.statusCode,
                headers,
                body: JSON.stringify({ error: error.message })
            };
        }
        // 中のファイル名や仕組みが分かる内容は、記録にだけ残し、外には返さない
        console.error('Lambda実行エラー:', error);
        return {
            statusCode: 500,
            headers,
            body: JSON.stringify({ error: 'サーバーで失敗しました。時間をおいて、もう一度試してください' })
        };
    }
};

// ===== ファイルの読み書き =====
const configKey = (group) => `${keyPrefix(group)}${CONFIG_FILE_KEY}`;
const yearKey = (year, group) => `${keyPrefix(group)}data-${year}.json`;

// ファイルを読む。version は、その後にほかの人が変えていないかを確かめるための印
async function readJson(key, empty) {
    try {
        const response = await s3Client.send(new GetObjectCommand({ Bucket: BUCKET_NAME, Key: key }));
        return { data: JSON.parse(await response.Body.transformToString()), version: response.ETag };
    } catch (error) {
        if (error.name === 'NoSuchKey') return { data: empty, version: NO_FILE };
        throw error;
    }
}

async function writeJson(key, data, condition = {}) {
    await s3Client.send(new PutObjectCommand({
        Bucket: BUCKET_NAME,
        Key: key,
        Body: JSON.stringify(data, null, 2),
        ContentType: 'application/json',
        ...condition
    }));
}

// 読んだときのままなら書き、書けたかを返す
async function writeIfUnchanged(key, data, version) {
    try {
        await writeJson(key, data, version === NO_FILE ? { IfNoneMatch: '*' } : { IfMatch: version });
        return true;
    } catch (error) {
        if (OVERLAP_STATUSES.includes(error.$metadata?.httpStatusCode)) return false;
        throw error;
    }
}

// 読んで、変えて、書く。読んでから書くまでの間にほかの人が保存していたら、その内容を読み直してからやり直す。
// 確かめずに書くと、ほぼ同時に保存した人の片方の分が、「保存しました」と出たのに消えてしまう。
// baseVersion は、画面が送る内容の元にしたデータの印。変わっていたら、画面で作り直してもらう
async function updateJson({ key, read, change, baseVersion }) {
    for (let count = 1; count <= MAX_WRITES; count++) {
        const { data, version } = await read();
        if (baseVersion !== undefined && baseVersion !== version) break;
        const changed = change(data);
        if (changed === data || await writeIfUnchanged(key, changed, version)) return;
        await new Promise(resolve => setTimeout(resolve, Math.random() * RETRY_WAIT_MS * count));
    }
    throw Object.assign(new Error('ほかの人の保存と重なり、保存できませんでした。もう一度保存してください'), { statusCode: 409 });
}

// 設定ファイルを取得。まだ無ければ初期値
function getConfig(group = '') {
    return readJson(configKey(group), { availableYears: [], handicaps: { ...groupDefaults(group).handicaps } });
}

// 設定ファイルを保存。version は、前の版の画面が送り返してくる古い印なので捨てる（比べると、2回目から保存できなくなる）
function saveConfig({ baseVersion, version, ...config }, group = '') {
    return updateJson({
        key: configKey(group),
        read: () => getConfig(group),
        change: (current) => keepFixedHandicaps(current, config),
        baseVersion
    });
}

// 利用可能な年度一覧を取得
async function getAvailableYears(group = '') {
    try {
        const prefix = keyPrefix(group);
        const command = new ListObjectsV2Command({
            Bucket: BUCKET_NAME,
            Prefix: `${prefix}data-`
        });
        const response = await s3Client.send(command);

        const years = [];
        const pattern = new RegExp(`^${prefix}data-(\\d{4})\\.json$`);
        if (response.Contents) {
            response.Contents.forEach(obj => {
                const match = obj.Key.match(pattern);
                if (match) {
                    years.push(parseInt(match[1]));
                }
            });
        }

        return years.sort((a, b) => a - b);
    } catch (error) {
        console.error('Error listing years:', error);
        return [];
    }
}

// 特定年度のデータを取得。まだ無ければ空のデータ
function getYearData(year, group = '') {
    return readJson(yearKey(year, group), {
        year: parseInt(year),
        rounds: [],
        holeInOnes: [],
        eagles: [],
        albatrosses: [],
        cupName: defaultCupName(group, year)
    });
}

// 年度別データを保存（既存データとマージ）
function saveYearData(year, { baseVersion, ...change }, group = '') {
    return updateJson({
        key: yearKey(year, group),
        read: () => getYearData(year, group),
        change: (current) => {
            const merged = applyYearChange(current, change, group);
            ensureYearLimits(merged);
            return merged;
        },
        baseVersion
    });
}

// 送られてきた変更を、今のデータに重ねる
function applyYearChange(existingData, { deleteRound, ...newData }, group) {
    if (!deleteRound) return mergeYearData(existingData, newData, group);

    // 先に消してから重ねる（コース名を変えたときに、古いラウンドが残らないようにする）
    const { date, course } = deleteRound;
    console.log(`削除対象ラウンド: ${date}_${course}`);
    const rounds = (existingData.rounds || []).filter(r => !(r.date === date && r.course === course));
    return mergeYearData({ ...existingData, rounds }, newData, group);
}

// 年度データをマージ（既存データを保持しつつ新データを追加・更新）
function mergeYearData(existingData, newData, group = '') {
    const merged = {
        year: newData.year || existingData.year,
        rounds: [],
        holeInOnes: existingData.holeInOnes || [],
        eagles: existingData.eagles || [],
        albatrosses: existingData.albatrosses || [],
        cupName: newData.cupName || existingData.cupName || defaultCupName(group, newData.year)
    };

    // ラウンドデータをマージ
    // 既存のラウンドをマップに格納（日付+コースをキーとする）
    const roundMap = new Map();

    // 既存データを先に追加
    if (existingData.rounds) {
        existingData.rounds.forEach(round => {
            const key = `${round.date}_${round.course}`;
            roundMap.set(key, { ...round });
        });
    }

    // 新データをマージ（同じ日付+コースなら各ユーザーのスコアをマージ）
    if (newData.rounds) {
        newData.rounds.forEach(newRound => {
            const key = `${newRound.date}_${newRound.course}`;

            if (roundMap.has(key)) {
                // 既存ラウンドがある場合、スコアをマージ
                const existingRound = roundMap.get(key);
                existingRound.scores = {
                    ...existingRound.scores,
                    ...newRound.scores
                };
                roundMap.set(key, existingRound);
            } else {
                // 新規ラウンド
                roundMap.set(key, { ...newRound });
            }
        });
    }

    // マップから配列に変換し、日付でソート
    merged.rounds = Array.from(roundMap.values())
        .sort((a, b) => a.date.localeCompare(b.date));

    // ラウンド番号を振り直す
    merged.rounds.forEach((round, index) => {
        round.roundNumber = index + 1;
    });

    // ホールインワン、イーグル、アルバトロスをマージ（重複除去）
    if (newData.holeInOnes) {
        merged.holeInOnes = mergeAchievements(existingData.holeInOnes || [], newData.holeInOnes);
    }
    if (newData.eagles) {
        merged.eagles = mergeAchievements(existingData.eagles || [], newData.eagles);
    }
    if (newData.albatrosses) {
        merged.albatrosses = mergeAchievements(existingData.albatrosses || [], newData.albatrosses);
    }

    return merged;
}

// 達成記録をマージ（重複除去）
function mergeAchievements(existing, newItems) {
    const achievementMap = new Map();

    // キーを生成する関数
    const getKey = (item) => `${item.user}_${item.date}_${item.course}_${item.hole}`;

    // 既存データを追加
    existing.forEach(item => {
        achievementMap.set(getKey(item), item);
    });

    // 新データを追加（重複は上書き）
    newItems.forEach(item => {
        achievementMap.set(getKey(item), item);
    });

    return Array.from(achievementMap.values());
}

// config.jsonのavailableYearsを更新
function updateAvailableYears(year, group = '') {
    return updateJson({
        key: configKey(group),
        read: () => getConfig(group),
        change: (config) => (config.availableYears.includes(year)
            ? config
            : { ...config, availableYears: [...config.availableYears, year].sort((a, b) => a - b) })
    });
}

// アンケートの画面 (名前を選ぶ → 答える → みんなの回答を見る)
// 文字は必ず textContent で入れる。自由記入は、ほかの人の画面にも出るため。

// スコア管理アプリ (../app.js) と同じ保存API。グループ名を分けるので、スコアのデータには触れない
const API_URL = 'https://mefcgox3zuhgvvixc4rebnr2xa0tmzbm.lambda-url.ap-northeast-1.on.aws/';
const QUESTIONS = allQuestions(SURVEY_SECTIONS);
const $ = (id) => document.getElementById(id);

let state = { user: null, answers: {}, responses: [] };
const setState = (patch) => { state = { ...state, ...patch }; };

function el(tag, props = {}, ...children) {
    const node = Object.assign(document.createElement(tag), props);
    node.append(...children.filter((c) => c !== null && c !== undefined));
    return node;
}

const san = (user) => `${user}さん`;
const savedResponse = (user) => state.responses.find((r) => r.user === user);

// ===== 保存と読み込み =====
const apiUrl = (user) => `${API_URL}?action=config&group=${groupFor(user)}`;

async function fetchResponse(user) {
    const res = await fetch(`${apiUrl(user)}&t=${Date.now()}`);
    if (!res.ok) throw new Error(`読み込みに失敗しました (${res.status})`);
    return parseResponse(QUESTIONS, user, await res.json());
}

async function fetchResponses() {
    return (await Promise.all(MEMBERS.map(fetchResponse))).filter(Boolean);
}

async function saveResponse(payload) {
    const res = await fetch(apiUrl(payload.user), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
    });
    if (!res.ok) throw new Error(`保存に失敗しました (${res.status})`);
}

// 送る前に画面を閉じても、続きから答えられるように、書きかけをこの端末にだけ残す
const draftKey = (user) => `golfSurvey2027Draft:${user}`;

function loadDraft(user) {
    try {
        return JSON.parse(localStorage.getItem(draftKey(user)));
    } catch {
        return null;
    }
}

function saveDraft(user, answers) {
    const base = savedResponse(user)?.answeredAt ?? '';
    try {
        localStorage.setItem(draftKey(user), JSON.stringify({ base, answers }));
    } catch {
        // 端末に残せない設定でも、回答と送信はできる
    }
}

function clearDraft(user) {
    try {
        localStorage.removeItem(draftKey(user));
    } catch {
        // 残せない設定なら、消すものも無い
    }
}

// ===== 画面の切り替え =====
function show(id) {
    ['who', 'form', 'results'].forEach((name) => { $(name).hidden = name !== id; });
    window.scrollTo(0, 0);
}

function setStatus(node, text, isError = false) {
    node.textContent = text;
    node.classList.toggle('error', isError);
}

// ===== 名前を選ぶ =====
function renderNames() {
    const answered = new Set(state.responses.map((r) => r.user));
    $('names').replaceChildren(...MEMBERS.map((user) => {
        const button = el('button', { type: 'button' }, san(user), el('small', { textContent: answered.has(user) ? '回答済み' : 'まだ' }));
        button.addEventListener('click', () => openForm(user));
        return button;
    }));
    setStatus($('who-status'), `${MEMBERS.length}人のうち${answered.size}人が回答済みです。`);
    $('see-results').hidden = answered.size === 0;
}

async function openStart() {
    show('who');
    $('retry').hidden = true;
    $('see-results').hidden = true;
    $('names').replaceChildren();
    setStatus($('who-status'), '回答の状況を読み込んでいます');
    try {
        setState({ responses: await fetchResponses() });
        renderNames();
    } catch (error) {
        console.error(error);
        setStatus($('who-status'), '回答の状況を読み込めませんでした。電波の良い所で、もう一度読み込んでください。', true);
        $('retry').hidden = false;
    }
}

// ===== 答える =====
const joinNames = (list) => list.map((r) => san(r.user)).join('・');

const WINNER_TEXT = {
    parOn: (w) => `${joinNames(w)}（${w[0].text}%）`,
    improvement: (w) => `${joinNames(w)}（平均が${w[0].text.replace('-', '')}打良くなった）`,
    personalBest: (w) => `${joinNames(w)}（${w[0].before} → ${w[0].after}。2025年からの記録で比べた場合）`,
    fewestPutts: (w) => `${joinNames(w)}（平均${w[0].text}）`,
    bestWorst: (w) => `${joinNames(w)}（最も悪かった日で${w[0].text}）`,
    attendance: (w) => `${joinNames(w)}（${TRIAL_DATA.rounds}回のうち${w[0].text}回）`,
    upsets: (w) => `${joinNames(w)}（${w[0].text}回）`,
};

function winnerLine(key) {
    const winners = key && TRIAL_DATA.winners[key];
    return winners?.length ? el('span', { className: 'winner', textContent: `2026年なら ${WINNER_TEXT[key](winners)}` }) : null;
}

// 試算の順位。棒は「1位との差」が見えるように、最も良い人を短く、最も悪い人を長くする
function trialList(key) {
    if (!key) return null;
    const rows = TRIAL_DATA[key];
    const values = rows.map((r) => Number(r.text));
    const [low, high] = [Math.min(...values), Math.max(...values)];
    const varies = new Set(rows.map((r) => r.count)).size > 1 && key !== 'current';
    const list = el('ol', { className: varies ? 'trial varies' : 'trial' });
    list.append(...rows.map((r) => {
        const bar = el('span', { className: 'bar' });
        bar.style.width = `${12 + (88 * (Number(r.text) - low)) / (high - low)}%`;
        // 対象の回数が人によって違うときは、何回分の平均かを名前の横に出す
        const count = varies ? `${r.count}回` : '';
        const row = el('li', { className: r.user === state.user ? 'me' : '' },
            el('span', { textContent: `${r.rank}位` }),
            el('span', {}, r.user, el('small', { textContent: count })), bar,
            el('span', { className: 'value', textContent: r.text }));
        return row;
    }));
    return list;
}

function optionNode(question, option) {
    const id = `${question.id}-${option.value}`;
    const input = el('input', { type: question.multiple ? 'checkbox' : 'radio', name: question.id, value: option.value, id });
    const answer = state.answers[question.id];
    // カードには試算の表も入るので、読み上げる名前は選択肢の文だけにする
    input.setAttribute('aria-labelledby', `${id}-name`);
    input.checked = question.multiple ? Boolean(answer?.values?.includes(option.value)) : answer?.value === option.value;
    return el('label', { className: 'option', htmlFor: id },
        input,
        el('span', { className: 'name', id: `${id}-name`, textContent: option.label }),
        option.note ? el('span', { className: 'note', textContent: option.note }) : null,
        option.input ? el('span', { className: 'needs', textContent: `入力が増える：${option.input}` }) : null,
        winnerLine(option.winner),
        trialList(option.trial));
}

function extraField(question, option) {
    const input = el('input', { type: 'text', id: `${question.id}-${option.value}-text`, maxLength: 200 });
    input.value = state.answers[question.id]?.value === option.value ? state.answers[question.id].text ?? '' : '';
    input.dataset.option = option.value;
    return el('label', { className: 'extra', htmlFor: input.id }, option.textLabel, input);
}

function questionNode(question) {
    const box = el('fieldset', { id: `q-${question.id}` },
        el('legend', {}, el('span', { textContent: question.title })),
        question.note ? el('p', { className: 'about', textContent: question.note }) : null,
        question.winner ? el('p', { className: 'winner' }, winnerLine(question.winner)) : null,
        el('p', { className: 'missing-note', textContent: 'まだ答えていません', hidden: true }));
    if (question.freeText) {
        const area = el('textarea', { id: `${question.id}-text`, maxLength: 1000 });
        area.setAttribute('aria-label', question.title);
        area.value = state.answers[question.id]?.text ?? '';
        box.append(area);
    } else {
        box.append(el('div', { className: 'options' }, ...question.options.map((o) => optionNode(question, o))));
        box.append(...question.options.filter((o) => o.textLabel).map((o) => extraField(question, o)));
    }
    box.addEventListener('input', () => onInput(question, box));
    return box;
}

function readAnswer(question, box) {
    if (question.freeText) return { text: box.querySelector('textarea').value };
    const checked = [...box.querySelectorAll('.options input:checked')].map((i) => i.value);
    if (question.multiple) return { values: checked };
    if (!checked.length) return undefined;
    const field = box.querySelector(`[data-option="${checked[0]}"]`);
    return field ? { value: checked[0], text: field.value } : { value: checked[0] };
}

function onInput(question, box) {
    setState({ answers: { ...state.answers, [question.id]: readAnswer(question, box) } });
    saveDraft(state.user, state.answers);
    refreshForm();
}

// 選んだ内容に合わせて、質問の出し入れ・記入欄・残りの数だけを直す (作り直すと入力中の文字が消えるため)
function refreshForm() {
    const missing = findMissing(QUESTIONS, state.answers);
    QUESTIONS.forEach((q) => {
        const box = $(`q-${q.id}`);
        box.hidden = !isVisible(q, state.answers);
        box.querySelectorAll('.extra').forEach((label) => {
            label.hidden = label.querySelector('input').dataset.option !== state.answers[q.id]?.value;
        });
        if (!missing.includes(q.id)) markMissing(box, false);
    });
    setStatus($('progress'), missing.length ? `あと${missing.length}問` : 'すべて答えました。送信してください。');
}

function markMissing(box, on) {
    box.classList.toggle('missing', on);
    box.querySelector('.missing-note').hidden = !on;
}

function openForm(user) {
    const saved = savedResponse(user);
    const { source, answers } = startingAnswers(loadDraft(user), saved);
    setState({ user, answers });

    $('answering-name').textContent = san(user);
    const until = new Date(`${TRIAL_DATA.until}T00:00:00`);
    $('trial-note').textContent = `順位の試算と「2026年なら」は、${until.getMonth() + 1}月${until.getDate()}日の最終戦までの${TRIAL_DATA.rounds}回のスコアから計算しています。「今の方式」の順位は、6月までは1月のハンディキャップ、7月からは6月に計算し直したハンディキャップを使っています。`;
    $('restored').hidden = source === 'none';
    $('restored').textContent = source === 'draft' ? '前回の書きかけを表示しています（まだ送っていません）。' : '前に送った回答を表示しています。直して送り直せます。';
    $('use-saved').hidden = !(source === 'draft' && saved);
    $('sections').replaceChildren(...SURVEY_SECTIONS.map((s) => el('section', { className: 'group' },
        el('h2', { textContent: s.title }),
        s.lead ? el('p', { textContent: s.lead }) : null,
        ...s.questions.map(questionNode))));
    refreshForm();
    show('form');
}

// 送信中に名前や答えを変えられると、送った内容と画面が食い違うため、終わるまで操作を止める
function lockForm(locked) {
    [$('submit'), $('change-name'), $('use-saved'), ...document.querySelectorAll('#sections fieldset')]
        .forEach((node) => { node.disabled = locked; });
}

async function onSubmit(event) {
    event.preventDefault();
    const missing = findMissing(QUESTIONS, state.answers);
    if (missing.length) {
        missing.forEach((id) => markMissing($(`q-${id}`), true));
        const first = $(`q-${missing[0]}`);
        first.scrollIntoView({ block: 'center' });
        first.querySelector('input')?.focus({ preventScroll: true });
        return;
    }
    lockForm(true);
    setStatus($('progress'), '送信しています');
    const payload = toPayload(QUESTIONS, state.user, state.answers, new Date());
    try {
        await saveResponse(payload);
        // 保存できたことを、本人の分を読み直して確かめてから「送信しました」と出す
        const own = await fetchResponse(payload.user);
        if (own?.answeredAt !== payload.answeredAt) throw new Error('保存を確認できませんでした');
        setState({ responses: [...state.responses.filter((r) => r.user !== own.user), own] });
        clearDraft(own.user);
    } catch (error) {
        console.error(error);
        setStatus($('progress'), '送信を確認できませんでした。書いた内容はこの端末に残っています。もう一度送信してください。', true);
        return;
    } finally {
        lockForm(false);
    }
    await showLatestResults(`${san(payload.user)}の回答を送信しました。ありがとうございました。`);
}

// ほかの人の分が読めなくても、自分の送信は済んでいるので失敗とは言わない
async function showLatestResults(message) {
    try {
        setState({ responses: await fetchResponses() });
        openResults(message);
    } catch (error) {
        console.error(error);
        openResults(`${message}（ほかの人の新しい回答は読み込めませんでした。）`);
    }
}

// ===== みんなの回答 =====
function resultRow(option) {
    return el('div', { className: 'row' },
        el('div', { className: 'head' },
            el('span', { textContent: option.label, className: option.voters.length ? '' : 'none' }),
            el('span', { className: option.voters.length ? 'count' : 'count none', textContent: `${option.voters.length}人` })),
        el('div', { className: 'seats' }, ...MEMBERS.map((_, i) => {
            const voter = option.voters[i];
            return el('span', { className: voter ? 'on' : '', textContent: voter ?? '' });
        })));
}

function resultCard(result) {
    const notes = result.notes.map((n) => el('li', { textContent: `${san(n.user)}：${n.text}` }));
    const empty = !result.options.length && !notes.length;
    // 選択肢の多い質問は横いっぱいに広げ、中を何列かに分ける
    return el('article', { className: result.options.length > 6 ? 'result wide' : 'result' },
        el('h3', { textContent: result.title }),
        el('div', { className: 'rows' }, ...result.options.map(resultRow)),
        notes.length ? el('ul', { className: 'notes' }, ...notes) : null,
        empty ? el('p', { className: 'none', textContent: 'まだありません' }) : null);
}

function openResults(message = '') {
    const waiting = MEMBERS.filter((user) => !state.responses.some((r) => r.user === user));
    const rest = waiting.length ? `まだの人：${waiting.map(san).join('、')}` : '全員が回答しました。';
    setStatus($('results-status'), [message, rest].filter(Boolean).join(' '));
    $('tally').replaceChildren(...tally(QUESTIONS, state.responses).map(resultCard));
    show('results');
    $('results-title').focus({ preventScroll: true });
}

// ===== 起動 =====
async function start() {
    $('retry').addEventListener('click', openStart);
    $('change-name').addEventListener('click', openStart);
    $('edit').addEventListener('click', openStart);
    $('see-results').addEventListener('click', () => openResults());
    $('use-saved').addEventListener('click', () => {
        clearDraft(state.user);
        openForm(state.user);
    });
    $('form').addEventListener('submit', onSubmit);
    await openStart();
    // 末尾に #results を付けて開くと、回答せずに集計だけを見られる
    if (location.hash === '#results' && $('retry').hidden) openResults();
}

start();

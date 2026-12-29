// アンケートの回答の検証・保存形式・集計 (画面に触らない部分)
//
// 回答は、スコア管理アプリの保存API (Lambda) のグループ分けを使い、1人1ファイルで保存する。
// 1つのファイルにまとめると、同時に送ったときに片方の回答が消えるため。
const SURVEY_ID = '2027-rules';
const MEMBERS = ['松本', '正本', '渡邉', '近藤', '比企', '内藤'];
const TEXT_LIMIT = 1000;

function groupFor(user) {
    const index = MEMBERS.indexOf(user);
    if (index < 0) throw new Error('メンバーに無い名前です');
    return `survey2027-${index + 1}`;
}

function allQuestions(sections) {
    return sections.flatMap((s) => s.questions);
}

function isVisible(question, answers) {
    return !(question.hiddenWhen || []).some((rule) => answers[rule.id]?.value === rule.value);
}

function isAnswered(question, answers) {
    const answer = answers[question.id];
    const option = question.options?.find((o) => o.value === answer?.value);
    if (!option) return false;
    return !option.textRequired || Boolean(trimText(answer.text));
}

function findMissing(questions, answers) {
    return questions
        .filter((q) => !q.optional && isVisible(q, answers) && !isAnswered(q, answers))
        .map((q) => q.id);
}

// 保存APIは認証が無く、文字以外が入っていることもありうる。その場合は空として扱う
const trimText = (text) => (typeof text === 'string' ? text.trim().slice(0, TEXT_LIMIT) : '');

function cleanAnswer(question, answer) {
    if (!answer || typeof answer !== 'object') return undefined;
    if (question.freeText) {
        const text = trimText(answer.text);
        return text ? { text } : undefined;
    }
    if (question.multiple) {
        const chosen = Array.isArray(answer.values) ? answer.values : [];
        const values = question.options.map((o) => o.value).filter((v) => chosen.includes(v));
        return values.length ? { values } : undefined;
    }
    const option = question.options.find((o) => o.value === answer.value);
    if (!option) return undefined;
    const text = option.textLabel ? trimText(answer.text) : '';
    return text ? { value: option.value, text } : { value: option.value };
}

function cleanAnswers(questions, answers) {
    return Object.fromEntries(questions
        .filter((q) => isVisible(q, answers))
        .map((q) => [q.id, cleanAnswer(q, answers[q.id])])
        .filter(([, answer]) => answer !== undefined));
}

function toPayload(questions, user, answers, now) {
    return { survey: SURVEY_ID, user, answeredAt: now.toISOString(), answers: cleanAnswers(questions, answers) };
}

// 保存APIは、まだ保存が無い人には設定の初期値を返す。その場合と、別の人の回答の場合は null
function parseResponse(questions, user, raw) {
    if (!raw || raw.survey !== SURVEY_ID || raw.user !== user || typeof raw.answers !== 'object' || !raw.answers) return null;
    return { user, answeredAt: trimText(raw.answeredAt), answers: cleanAnswers(questions, raw.answers) };
}

// 画面を開いたときに出す回答を選ぶ。
// 書きかけは、書き始めた時点の送信済み回答 (base) が今と同じときだけ使う。
// 別の端末から送り直した後に、古い書きかけで上書きしないため。
function startingAnswers(draft, saved) {
    const usable = draft && draft.answers && typeof draft.answers === 'object' && draft.base === (saved?.answeredAt ?? '');
    if (usable) return { source: 'draft', answers: draft.answers };
    if (saved) return { source: 'saved', answers: saved.answers };
    return { source: 'none', answers: {} };
}

function tally(questions, responses) {
    return questions.map((q) => ({
        id: q.id,
        title: q.title,
        options: (q.options || []).map((o) => ({
            value: o.value,
            label: o.label,
            voters: responses
                .filter(({ answers }) => (q.multiple ? answers[q.id]?.values?.includes(o.value) : answers[q.id]?.value === o.value))
                .map((r) => r.user),
        })),
        notes: responses
            .filter(({ answers }) => answers[q.id]?.text)
            .map(({ user, answers }) => ({ user, text: answers[q.id].text })),
    }));
}

if (typeof module !== 'undefined') {
    module.exports = {
        SURVEY_ID, MEMBERS, groupFor, allQuestions, isVisible, findMissing, cleanAnswers, toPayload, parseResponse, startingAnswers, tally,
    };
}

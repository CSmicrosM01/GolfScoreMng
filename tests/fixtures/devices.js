// 何人もが別々の端末で使う場面を作る、テスト用の部品
//
// 画面 (app.js) を、本物の保存側 (lambda/index.mjs) とメモリ上の保存先につなぐ。
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { registerHooks } = require('node:module');
const { pathToFileURL } = require('node:url');

const ROOT = path.join(__dirname, '..', '..');
const fakeS3 = pathToFileURL(path.join(__dirname, 'fake-s3.mjs')).href;
registerHooks({
    resolve: (specifier, context, next) => (specifier === '@aws-sdk/client-s3'
        ? { url: fakeS3, shortCircuit: true }
        : next(specifier, context)),
});
process.env.BUCKET_NAME = 'fake';

const APPS = [
    { file: 'app.js', html: 'index.html', prefix: '', users: ['松本', '正本', '渡邉', '近藤', '比企', '内藤'] },
    { file: 'kondo/app.js', html: 'kondo/index.html', prefix: 'kondo/', users: ['近藤', '鹿中'] },
];
const plain = (value) => JSON.parse(JSON.stringify(value));
const s = (score, extra = {}) => ({ score, putt: 36, parOn: 20, ...extra });

function quiet(t) {
    for (const name of ['log', 'warn', 'error']) t.mock.method(console, name, () => {});
}

// 保存先に、2人分のスコアが入った5回分を用意する
async function openStorage({ prefix, users }) {
    const { store, hooks } = await import(fakeS3);
    const { handler } = await import('../../lambda/index.mjs');
    store.clear();
    const [a, b] = users;
    const rounds = ['2026-01-10', '2026-02-10', '2026-03-10', '2026-04-10', '2026-05-10']
        .map((date, i) => ({ roundNumber: i + 1, date, course: 'サカワ', scores: { [a]: s(97), [b]: s(90 + i) } }));
    store.set(`${prefix}data-2026.json`, JSON.stringify({ year: 2026, rounds, holeInOnes: [], eagles: [], albatrosses: [], cupName: '北見カップ' }));
    store.set(`${prefix}config.json`, JSON.stringify({ availableYears: [2026], handicaps: Object.fromEntries(users.map((u) => [u, 10])), courseNames: ['サカワ'] }));
    const read = (name) => JSON.parse(store.get(prefix + name));
    return { store, hooks, handler, read, rounds: () => read('data-2026.json').rounds };
}

// 1人分の端末。line.down を真にすると電波が切れる。line.lost は「届いたが返事が戻らない」、
// line.cut は「届いたが返事が戻らず、その後の読み込みもできない」。line.during は、読み込みを待つ間に1度だけ行う操作、
// line.beforePost は、送ったものが届く直前に1度だけ行う操作（ほかの人の保存が重なる場面を作る）
function openDevice(app, storage, { now = '2026-12-29T12:00:00', user = app.users[0] } = {}) {
    const elements = {};
    const seen = { alerts: [], confirms: [], posts: [], reloads: 0 };
    const line = { down: false, lost: false, cut: false, failGet: null, during: null, beforePost: null };
    const clock = { now };
    const answers = { confirm: true };
    // 選択欄は、中身を入れ直すと先頭の選択肢に戻る（実際のブラウザと同じ）
    const element = () => ({
        html: '', textContent: '', value: '', dataset: {}, children: [], attributes: new Set(), onClick: [],
        get innerHTML() { return this.html; },
        set innerHTML(html) { this.html = html; this.value = html.match(/<option value="([^"]*)"/)?.[1] ?? this.value; },
        classList: { add() {}, remove() {}, toggle() {} },
        hasAttribute(name) { return this.attributes.has(name); }, setAttribute(name) { this.attributes.add(name); },
        addEventListener(type, action) { if (type === 'click') this.onClick = [...this.onClick, action]; },
        querySelectorAll: () => [],
        appendChild(child) { this.children = [...this.children, child]; },
    });
    const find = (key) => (elements[key] = elements[key] || element());
    ['filter-user', 'filter-course'].forEach((id) => { find(id).value = 'all'; });
    const context = {
        URL, clock, console: { log() {}, warn() {}, error() {} },
        localStorage: { getItem: () => null, setItem() {} },
        location: { reload: () => { seen.reloads += 1; } },
        alert: (message) => { seen.alerts.push(message); },
        confirm: (message) => {
            seen.confirms.push(message);
            return typeof answers.confirm === 'function' ? answers.confirm(message) : answers.confirm;
        },
        fetch: async (url, options = {}) => {
            const method = options.method || 'GET';
            const query = Object.fromEntries(new URL(url).searchParams);
            if (method === 'POST') seen.posts.push(JSON.parse(options.body));
            if (line.down || (method === 'GET' && line.failGet?.(query))) throw new Error('つながらない');
            const { during, beforePost } = line;
            if (method === 'POST' && beforePost) {
                line.beforePost = null;
                await beforePost();
            }
            if (method === 'GET' && during) {
                line.during = null;
                during();
            }
            const response = await storage.handler({ requestContext: { http: { method } }, queryStringParameters: query, body: options.body });
            if (method === 'POST' && line.cut) line.down = true;
            if (method === 'POST' && (line.lost || line.cut)) throw new Error('返事が戻らない');
            return {
                ok: response.statusCode === 200, status: response.statusCode,
                json: async () => JSON.parse(response.body), text: async () => response.body,
            };
        },
        FileReader: class {
            readAsText(data) { seen.imported = this.onload({ target: { result: JSON.stringify(data) } }); }
        },
        document: {
            addEventListener() {}, title: '', createElement: element,
            getElementById: find, querySelector: find, querySelectorAll: () => [],
        },
        window: {},
    };
    vm.createContext(context);
    vm.runInContext(`{
        const RealDate = Date;
        Date = class extends RealDate {
            constructor(...args) { if (args.length) { super(...args); } else { super(clock.now); } }
            static now() { return new RealDate(clock.now).getTime(); }
        };
    }`, context);
    vm.runInContext(`${fs.readFileSync(path.join(ROOT, app.file), 'utf8')}
        globalThis.__app = {
            getState: () => appState, setUser: (u) => { appState.currentUser = u; }, USERS,
            initApp, refreshData, updateAllViews, setupMyInputForm, setupInputForm,
            saveMyScore, saveScore, saveCupName, switchTab, resetInputForm, logout, login, addCourseName, deleteCourseName, deleteRound, editRound, importData, updateAndSaveHandicaps,
        };`, context);
    const device = { app: context.__app, elements, seen, line, clock, answers, find };
    device.type = (values) => Object.entries(values).forEach(([id, value]) => { find(id).value = String(value); });
    // 届いたのに返事が戻らず、確かめることもできない間に action を行い、その後で電波が戻る
    device.whileCut = async (action) => {
        line.cut = true;
        await action();
        Object.assign(line, { cut: false, down: false });
    };
    device.open = async () => { await device.app.initApp(); device.app.setUser(user); device.app.updateAllViews(); return device; };
    device.saveMine = async (date, score, { course = 'サカワ', year = 2026 } = {}) => {
        device.type({ 'my-input-date': date, 'my-input-course': course, 'my-input-score': score, 'my-input-putt': 35, 'my-input-paron': '', 'my-input-year': year });
        await device.app.saveMyScore();
    };
    // 編集の画面を開くと、入力欄には今の値が入る（模擬の画面では自動で入らないため、同じ値を入れる）
    device.edit = (index) => {
        const round = plain(device.app.getState().yearData[2026].rounds[index]);
        device.app.editRound(index, '2026');
        device.app.setupInputForm();
        device.type({ 'input-date': round.date, 'input-course': round.course, 'input-year': 2026 });
        for (const u of app.users) {
            const data = round.scores[u] || {};
            device.type({ [`score-${u}`]: data.score || '', [`putt-${u}`]: data.putt || '', [`paron-${u}`]: data.parOn || '' });
        }
        return device;
    };
    return device;
}

module.exports = { ROOT, APPS, plain, s, quiet, openStorage, openDevice };

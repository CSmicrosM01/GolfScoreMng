// 2027年ルール案アンケートの質問
//
// 元の資料: 「2027年ルール案アンケート作成用まとめ」(2026-12-28)。
// どの案も未決定なので、決まったように読める書き方や、特定の案を勧める書き方をしない。
// 年間ランキングの新しい方式は、グロス (ハンディなし) が前提。
//
// 質問の id と選択肢の value は、保存済みの回答と結び付いている。配り始めた後は変えない。
const ANY = { value: 'any', label: 'どちらでもよい' };

const SURVEY_SECTIONS = [
    {
        title: '年間ランキング',
        lead: '新しい案は、ハンディキャップを引かない実際のスコア（グロス）で、良かった回だけを平均して競う方式です。',
        questions: [
            {
                id: 'method',
                title: '年間ランキングの決め方は、どちらがよいですか',
                options: [
                    { value: 'net', label: '今の方式を続ける', note: 'ハンディキャップを引いたスコアを、出た回すべてで平均', trial: 'current' },
                    { value: 'gross', label: 'グロスのベスト回数方式に変える', note: 'ハンディキャップなしのスコアで、良かった回だけを平均。何回分にするかは次の質問で' },
                    ANY,
                ],
            },
            {
                id: 'count',
                title: 'ベスト回数方式に変えるとしたら、何回分がよいですか',
                note: '「今の方式を続ける」を選んだ人も、変わった場合の希望として答えてください。順位は、2026年のグロスのスコアに当てはめた試算です。対象の回数に届かない人は、仮に出た回すべてを平均しています。',
                options: [
                    { value: 'best5', label: '全員ベスト5回', note: '特に良かった日が効く', trial: 'best5' },
                    { value: 'best8', label: '全員ベスト8回', note: '安定して良い人が有利。8回に届かない人の扱いは、後の質問で聞きます', trial: 'best8' },
                    { value: 'half', label: '出た回数の半分（切り上げ）', note: '出た回数で対象の数が変わる。少ない人ほど、悪い日を外しやすい面がある', trial: 'half' },
                    { value: 'other', label: 'ほかの回数', textLabel: '何回がよいか', textRequired: true },
                    { value: 'any', label: 'どれでもよい' },
                ],
            },
            {
                id: 'minimum',
                title: 'ランキングに入るために必要な参加回数は',
                note: 'ベスト回数方式に変えるとしたら、の質問です。',
                options: [
                    { value: 'three', label: '今と同じ、3回以上' },
                    { value: 'target', label: '対象の回数以上', note: 'ベスト5回なら5回以上。届かない人はランキングに入らない' },
                    { value: 'other', label: 'ほかの回数', textLabel: '何回以上がよいか', textRequired: true },
                    { value: 'any', label: 'どれでもよい' },
                ],
            },
            {
                id: 'shortfall',
                title: '参加が対象の回数に届かない人は、どうしますか',
                note: '例：ベスト8回に決まり、参加が5回だった人。',
                // どちらも、足りない人の扱いを聞く必要が無くなる答え
                hiddenWhen: [{ id: 'minimum', value: 'target' }, { id: 'count', value: 'half' }],
                options: [
                    { value: 'all', label: '出た回すべての平均で、ランキングに入れる' },
                    { value: 'out', label: 'ランキングに入れない' },
                    ANY,
                ],
            },
        ],
    },
    {
        title: '昼食代とカップ名',
        lead: 'ランキングの方式を変えた場合に、今の決まりをそのまま続けるかを聞きます。',
        questions: [
            {
                id: 'lunch',
                title: '昼食代のプレゼントは続けますか',
                note: '今の決まり：6位が1位に、5位が2位に、ラウンドの昼食代をプレゼント。食事が付かないプランなら全額。',
                options: [
                    { value: 'keep', label: '続ける' },
                    { value: 'stop', label: 'やめる' },
                    { value: 'change', label: '形を変えて続ける', textLabel: 'どう変えるか（書かなくても可）' },
                    ANY,
                ],
            },
            {
                id: 'cupName',
                title: 'カップ名を決める順番は、今のままでよいですか',
                note: '今の決まり：ベストスコア更新（80未満）→ アルバトロス → ホールインワン → イーグル → グロス1位の順。カップの帯に名前を書くのはグロス1位。',
                options: [
                    { value: 'keep', label: '今のままでよい' },
                    { value: 'change', label: '変えたい', textLabel: 'どう変えるか（書かなくても可）' },
                    ANY,
                ],
            },
        ],
    },
    {
        title: '特別賞',
        lead: '今の特別賞は、パーオン率1位と平均誤差賞（前の年より平均スコアが最も良くなった人）の2つです。',
        questions: [
            {
                id: 'awardCount',
                title: '特別賞は、いくつがよいですか',
                options: [
                    { value: '2', label: '今と同じ2つ' },
                    { value: '3', label: '3つに増やす' },
                    { value: '4', label: '4つ以上に増やす' },
                    { value: 'any', label: 'いくつでもよい' },
                ],
            },
            {
                id: 'parOnAward',
                title: 'パーオン率1位の賞は続けますか',
                winner: 'parOn',
                options: [
                    { value: 'keep', label: '続ける' },
                    { value: 'replace', label: 'ほかの賞と入れ替える' },
                    ANY,
                ],
            },
            {
                id: 'improvementAward',
                title: '平均誤差賞は続けますか',
                winner: 'improvement',
                options: [
                    { value: 'keep', label: '続ける' },
                    { value: 'replace', label: 'ほかの賞と入れ替える' },
                    ANY,
                ],
            },
            {
                id: 'candidates',
                title: '取り入れたい賞を選んでください（いくつでも）',
                note: '取り入れたいものが無ければ、選ばずに進んでください。',
                multiple: true,
                optional: true,
                options: [
                    { value: 'personalBest', label: 'ベストスコア更新賞', note: '自己ベストを更新した人。複数いたら、更新の幅が大きい人', winner: 'personalBest' },
                    { value: 'fewestPutts', label: 'パット数最少賞', note: '年間の平均パットが最も少ない人。2025年まであった賞の復活', winner: 'fewestPutts' },
                    { value: 'birdies', label: 'バーディ数賞', note: 'バーディが最も多い人（年間の合計か、1ラウンドあたりかは未定）。グロス上位の人が有利', input: 'バーディ数' },
                    { value: 'bestWorst', label: '大叩き回避賞', note: '年間で最も悪かったスコアが、最も良い人。出た回数が多いほど不利', winner: 'bestWorst' },
                    { value: 'attendance', label: '参加賞・皆勤賞', note: '最も多く参加した人、または8割以上参加した人', winner: 'attendance' },
                    { value: 'fewestOb', label: 'OB最少賞', note: '1ラウンド平均のOBが最も少ない人', input: 'OB数' },
                    { value: 'backNine', label: '後半巻き返し賞', note: '前半より後半のスコアが最も良くなった人', input: '前半と後半のスコア' },
                    { value: 'upsets', label: '順位変動賞', note: 'グロスの順位が下の人が、上の人に勝った回数が最も多い人', winner: 'upsets' },
                    { value: 'par3', label: 'パー3平均スコア賞', note: 'ショートホールの平均スコアが最も良い人', input: 'パー3の平均' },
                    { value: 'par5', label: 'パー5平均スコア賞', note: 'ロングホールの平均スコアが最も良い人', input: 'パー5の平均' },
                    { value: 'par4', label: 'パー4平均スコア賞', note: 'パー3・パー5とそろえて「パー別三冠」にする案', input: 'パー4の平均' },
                ],
            },
            {
                id: 'extraInput',
                title: 'パー3・パー5の賞を作る場合、毎回2項目の入力が増えてもよいですか',
                note: 'ラウンドごとに「パー3の平均」「パー5の平均」を入力します。スコアアプリにパー別の平均が出る場合は、写すだけです。パー4の賞も作る場合は3項目になります。',
                options: [
                    { value: 'yes', label: '増えてもよい' },
                    { value: 'no', label: '増やしたくない' },
                    ANY,
                ],
            },
            {
                id: 'prize',
                title: '特別賞の賞品は、今のままでよいですか',
                note: '今の賞品：希望のゴルフボール（5,000〜6,000円相当）。',
                options: [
                    { value: 'keep', label: '今のままでよい' },
                    { value: 'change', label: '変えたい', textLabel: '何がよいか（書かなくても可）' },
                    ANY,
                ],
            },
        ],
    },
    {
        title: 'スコアアプリ',
        lead: '今使っているスコアアプリを、もっと使いやすくするための質問です。',
        questions: [
            {
                id: 'appTrouble',
                title: 'スコアアプリで、使いにくいところを選んでください（いくつでも）',
                note: '使いにくいところが無ければ、選ばずに進んでください。',
                multiple: true,
                optional: true,
                options: [
                    { value: 'input', label: 'スコアの入力・修正' },
                    { value: 'view', label: '順位や成績の見方', note: 'ダッシュボード、ランキング、スコア一覧' },
                    { value: 'handicap', label: 'ハンディキャップの画面' },
                    { value: 'phone', label: 'スマホでの見やすさ', note: '文字の大きさ、ボタンの押しやすさなど' },
                    { value: 'speed', label: '開くまでの速さ' },
                    { value: 'guide', label: '使い方の分かりやすさ' },
                ],
            },
            {
                id: 'appRequest',
                title: 'スコアアプリの直してほしいところや、あったらよい機能を書いてください',
                note: '無ければ、書かずに進んでください。',
                optional: true,
                freeText: true,
            },
        ],
    },
    {
        title: 'ひとこと',
        lead: '',
        questions: [
            { id: 'comment', title: 'ほかに案や意見があれば書いてください', optional: true, freeText: true },
        ],
    },
];

if (typeof module !== 'undefined') module.exports = { SURVEY_SECTIONS };

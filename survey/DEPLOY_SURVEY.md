# 2027年ルール案アンケートの置き方

## 仕組み

| 項目 | 内容 |
|---|---|
| 画面 | S3 の `survey/` 配下に置く。スコア管理アプリのファイルは変更しない |
| 回答の保存先 | `survey2027-1/config.json` 〜 `survey2027-6/config.json`（1人1ファイル。番号は `logic.js` の `MEMBERS` の順） |
| 保存の方法 | 既存の Lambda の `group` パラメータを使う。Lambda の変更は不要 |
| スコアのデータ | `config.json` と `data-YYYY.json` には触れない |
| 公開の範囲 | スコアと同じく、URL を知っていれば回答も見られる（認証なし） |

## 置く手順

2026-12-29 に公開済み。AWS CLI のプロファイルは `migration-source`（既定のプロファイルでは入れない）。

```bash
export AWS_PROFILE=migration-source
export BUCKET_NAME=score-manage-micros

aws s3 cp survey/index.html s3://${BUCKET_NAME}/survey/index.html --content-type "text/html; charset=utf-8"
aws s3 cp survey/survey.css s3://${BUCKET_NAME}/survey/survey.css --content-type "text/css; charset=utf-8"
for f in trial-data questions logic survey; do
  aws s3 cp survey/$f.js s3://${BUCKET_NAME}/survey/$f.js --content-type "application/javascript; charset=utf-8"
done
```

JS・CSS を直して置き直すときは、`index.html` の `?v=` の日付も変える（古いファイルが端末に残るため）。

## URL

| 用途 | URL |
|---|---|
| 回答する | http://score-manage-micros.s3-website-ap-northeast-1.amazonaws.com/survey/ |
| 集計だけ見る | http://score-manage-micros.s3-website-ap-northeast-1.amazonaws.com/survey/#results |

## 質問や試算を直すとき

- 質問は `questions.js`。配り始めた後は、質問の `id` と選択肢の `value` を変えない（保存済みの回答と結び付いているため）
- 順位の試算は `trial-data.js`。手で直さず、`node docs/season_2026/season-stats.js` で作り直す
- 直した後は `node --test tests/*.test.js` を流す

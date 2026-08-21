# 南青山 周辺イベントカレンダー

売上予測とは完全に別の、イベント専用サイトです。

## できること
- 月表示カレンダー
- 「最新情報に更新」で、その月の公開イベントをWeb検索
- 南青山5丁目周辺・おおむね半径1km
- ふーみん / でんぱち / ぼこい / やんも / 青乃 の公開休業情報も掲載
- 店休は「店休」表示
- 情報元URLを表示
- 月ごとの検索結果をブラウザに保存

## 最初の起動
1. ZIPを展開
2. VS Codeでフォルダを開く
3. ターミナルで `npm install`
4. ローカル画面だけ見るなら `npm run dev`
5. GitHubに新しいリポジトリとしてアップロード
6. Vercelで新しいProjectとしてImport
7. Vercel > Settings > Environment Variables に
   - Name: `OPENAI_API_KEY`
   - Value: OpenAI APIキー
   を登録
8. Redeploy

注意: ローカルの `npm run dev` ではVercel Functionsの `/api/events` は動きません。
実際の「最新情報に更新」はVercelへデプロイしたサイトで試してください。

## 保存について
現版は検索済みカレンダー情報をlocalStorageに保存します。
CSVや売上予測アプリとは一切接続していません。

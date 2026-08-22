import OpenAI from "openai";

const client = new OpenAI({
  apiKey: process.env.OPENAI_API_KEY,
});

const CENTER_ADDRESS = "東京都港区南青山5-4-41";
const MAX_DISTANCE_METERS = 1000;

/*
  1km圏内で毎月必ず確認する場所
*/
const PRIORITY_VENUES = [
  "根津美術館",
  "スパイラル 青山",
  "小原流会館",
  "ブルーノート東京",
  "岡本太郎記念館",
  "紅ミュージアム",
  "Gallery 5610",
  "港区立青南小学校",
  "ギャルリーためなが",
  "GARDE Gallery",
  "ギャラリー表参道",
  "POT GALLERY",
  "Otherwise Gallery",
  "live space ZIMAGINE",
];

/*
  営業状況を確認する周辺飲食店
*/
const RESTAURANTS = [
  "ふーみん",
  "でんぱち",
  "ぼこい",
  "やんも 南青山店",
  "青乃",
];

function validDate(date, year, month) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date || "")) {
    return false;
  }

  return date.startsWith(
    `${year}-${String(month).padStart(2, "0")}-`
  );
}

function normalizeText(...values) {
  return values
    .filter(Boolean)
    .join(" ")
    .toLowerCase();
}

function isWrongBranch(event) {
  const text = normalizeText(
    event.title,
    event.venue,
    event.address,
    event.description
  );

  if (
    text.includes("やんも") &&
    (
      text.includes("丸の内") ||
      text.includes("丸ビル") ||
      text.includes("東京駅")
    )
  ) {
    return true;
  }

  /*
    スパイラルも青山以外の拠点を除外
  */
  if (
    text.includes("spiral") ||
    text.includes("スパイラル")
  ) {
    const banned = [
      "新丸",
      "丸の内",
      "福岡",
      "大阪",
    ];

    if (
      banned.some((word) =>
        text.includes(word.toLowerCase())
      )
    ) {
      return true;
    }
  }

  return false;
}

function dedupe(items) {
  const map = new Map();

  for (const item of items) {
    const key = [
      item.date,
      item.type,
      item.title,
      item.venue,
    ]
      .join("|")
      .toLowerCase();

    if (!map.has(key)) {
      map.set(key, item);
    }
  }

  return [...map.values()];
}

const schema = {
  type: "object",

  properties: {
    events: {
      type: "array",

      items: {
        type: "object",

        properties: {
          date: {
            type: "string",
          },

          title: {
            type: "string",
          },

          type: {
            type: "string",

            enum: [
              "event",
              "closed",
              "restaurant_status",
              "major_event",
              "election",
            ],
          },

          time: {
            type: "string",
          },

          venue: {
            type: "string",
          },

          address: {
            type: "string",
          },

          distanceMeters: {
            type: "number",
          },

          description: {
            type: "string",
          },

          source: {
            type: "string",
          },
        },

        required: [
          "date",
          "title",
          "type",
          "time",
          "venue",
          "address",
          "distanceMeters",
          "description",
          "source",
        ],

        additionalProperties: false,
      },
    },
  },

  required: ["events"],

  additionalProperties: false,
};

export default async function handler(req, res) {
  if (req.method !== "POST") {
    return res.status(405).json({
      error: "POST only",
    });
  }

  if (!process.env.OPENAI_API_KEY) {
    return res.status(500).json({
      error:
        "VercelのEnvironment VariablesにOPENAI_API_KEYを設定してください。",
    });
  }

  try {
    const year = Number(req.body?.year);
    const month = Number(req.body?.month);

    if (
      !year ||
      month < 1 ||
      month > 12
    ) {
      return res.status(400).json({
        error: "year / month が不正です。",
      });
    }

    const prompt = `
あなたは東京・南青山の地域情報を収集する
イベントカレンダー調査担当です。

対象月：

${year}年${month}月


中心地点：

${CENTER_ADDRESS}


以下の5段階で必ずWeb検索してください。


==================================
STEP 1
1km以内の主要施設を個別調査
==================================

以下の施設を
必ず1施設ずつ個別に検索してください。

${PRIORITY_VENUES.map(
  (x) => `・${x}`
).join("\n")}


検索するもの：

・展覧会
・展示
・ライブ
・コンサート
・公演
・ポップアップ
・期間限定ショップ
・トークイベント
・ワークショップ
・マルシェ
・文化イベント
・地域イベント
・一般参加可能な催事


規模は問いません。

小さいイベントでも
公開情報で日付を確認できれば掲載してください。


特に

・根津美術館
・スパイラル青山
・小原流会館
・ブルーノート東京
・港区立青南小学校

は必ず検索してください。


ブルーノート東京については

・出演者
・公演日
・ライブ
・特別公演

を確認してください。


==================================
青南小学校
==================================

港区立青南小学校については、

・学校公式サイト
・港区公式サイト

を検索してください。


公開されている場合は

・運動会
・学校公開
・保護者会
・授業参観
・説明会
・PTA関連行事
・その他学校行事

を掲載してください。


非公開情報は使用禁止です。


==================================
STEP 2
1km以内の新しい施設を探索
==================================

固定リストだけで終わらないでください。


${CENTER_ADDRESS}

から直線距離1000m以内にある

・美術館
・ギャラリー
・ライブハウス
・イベントスペース
・文化施設
・商業施設
・ブランドショップ
・学校

を追加でWeb検索してください。


新しい施設を発見した場合、

その施設の

${year}年${month}月

のイベントをさらに検索してください。


以下の検索も行ってください。

・南青山 イベント
・南青山 展覧会
・南青山 展示
・南青山 ギャラリー
・南青山 ポップアップ
・表参道 ポップアップ
・表参道 展示
・青山 ライブ
・南青山 ワークショップ
・南青山 マルシェ


以下の情報源も参考にしてください。

・Tokyo Art Beat
・Peatix
・LivePocket
・Time Out Tokyo
・e+
・チケットぴあ
・ローチケ
・各施設公式サイト
・各施設公式SNS


イベントサイトで発見した場合も、
可能な限り主催者または会場の
公式情報を追加確認してください。


通常イベントについては

${CENTER_ADDRESS}

から1000m以内のものだけ採用してください。


==================================
STEP 3
周辺飲食店
==================================

以下の店舗を
1店舗ずつ検索してください。

${RESTAURANTS.map(
  (x) => `・${x}`
).join("\n")}


情報源として特に

・食べログ
・店舗公式サイト
・公式Instagram
・公式Facebook
・公式予約ページ

を確認してください。


食べログでは

・住所
・定休日
・営業時間

を確認してください。


公式SNS・公式サイトでは

・臨時休業
・夏季休業
・貸切休業
・営業時間変更
・臨時営業

を確認してください。


食べログと公式情報が
食い違う場合は、

店舗公式の最新情報を優先してください。


カレンダーには

・定休日
・臨時休業
・夏季休業
・貸切休業
・年末年始休業
・大幅な営業時間変更
・臨時営業

のみ掲載してください。


普通に営業する日は
掲載不要です。


休業：

type = "closed"


営業時間変更・臨時営業：

type = "restaurant_status"


重要：

対象店舗は必ず

${CENTER_ADDRESS}

から1000m以内。


同じ名前の別支店は禁止。


特に

「やんも」は
「やんも 南青山店」のみ。


「やんも 丸の内店」は
絶対に掲載しないでください。


==================================
STEP 4
1km外の大型イベント
==================================

ここだけは
1000m制限を解除します。


港区および
南青山から比較的近い東京都心部について、

人流・交通に影響し得る
大型イベントを検索してください。


対象例：

・大規模な祭り
・花火大会
・大規模パレード
・大規模地域行事
・非常に大きなスポーツイベント
・大規模な公共イベント


特に

・港区
・渋谷区

を重点的に確認してください。


例：

麻布十番納涼まつりのような
地域を代表する大規模イベント。


ただし、

1km外の

・小規模展示
・小規模ライブ
・小規模ポップアップ
・小規模店舗イベント

は掲載しないでください。


1km外で採用したものは

type = "major_event"


にしてください。


==================================
STEP 5
選挙
==================================

これは必須です。


毎月必ず、

対象月に投票日がある選挙を
独立してWeb検索してください。


確認対象：

・衆議院議員総選挙
・参議院議員通常選挙
・東京都知事選挙
・東京都議会議員選挙
・港区長選挙
・港区議会議員選挙
・その他、南青山の住民が
  投票対象となる公職選挙


投票日が対象月にある場合、

必ずカレンダーへ追加してください。


type = "election"


選挙については
1000m制限を適用しません。


原則として

「投票日」

をカレンダーに登録してください。


選挙管理委員会、
東京都、
港区、
総務省などの
公的情報を優先してください。


==================================
距離判定
==================================

通常イベント・飲食店は

${CENTER_ADDRESS}

から会場までの
おおよその直線距離を確認してください。


1000mを超える場合は
通常イベントとして掲載禁止。


major_event と election のみ
1000m超を許可します。


distanceMeters には
おおよその距離を数字で入れてください。


==================================
情報の品質
==================================

推測は禁止です。


次の情報は掲載しないでください。

・日付を確認できない
・開催場所を確認できない
・情報元URLがない
・過去の古い情報しかない
・別支店
・開催の裏付けがない


同じイベントは
重複登録しないでください。


期間イベントについて：

複数日にわたって開催され、
各開催日が対象月に含まれる場合は、
カレンダーで確認できるよう
開催日ごとに登録してください。


==================================
出力
==================================

指定されたJSON形式だけを返してください。
`;

    const response =
      await client.responses.create({
        model: "gpt-5.4-mini",

        tools: [
          {
            type: "web_search",
          },
        ],

        input: prompt,

        text: {
          format: {
            type: "json_schema",
            name: "aoyama_calendar",
            strict: true,
            schema,
          },
        },
      });

    const parsed =
      JSON.parse(response.output_text);

    const raw =
      Array.isArray(parsed.events)
        ? parsed.events
        : [];

    const events = dedupe(
      raw
        .filter((e) =>
          validDate(
            e.date,
            year,
            month
          )
        )

        .filter(
          (e) =>
            e.title &&
            e.source &&
            /^https?:\/\//i.test(
              e.source
            )
        )

        .filter(
          (e) =>
            !isWrongBranch(e)
        )

        /*
          通常情報は1km以内。

          major_event / electionだけ
          1km超を許可。
        */
        .filter((e) => {
          if (
            e.type === "major_event" ||
            e.type === "election"
          ) {
            return true;
          }

          const distance =
            Number(e.distanceMeters);

          return (
            Number.isFinite(distance) &&
            distance >= 0 &&
            distance <=
              MAX_DISTANCE_METERS
          );
        })

        .map((e) => ({
          date:
            String(e.date),

          title:
            String(e.title).trim(),

          type:
            [
              "event",
              "closed",
              "restaurant_status",
              "major_event",
              "election",
            ].includes(e.type)
              ? e.type
              : "event",

          time:
            String(
              e.time || ""
            ).trim(),

          venue:
            String(
              e.venue || ""
            ).trim(),

          address:
            String(
              e.address || ""
            ).trim(),

          distanceMeters:
            Number(
              e.distanceMeters || 0
            ),

          description:
            String(
              e.description || ""
            ).trim(),

          source:
            String(
              e.source
            ).trim(),
        }))
    );

    return res.status(200).json({
      events,
    });

  } catch (error) {
    console.error(
      "EVENT SEARCH ERROR",
      error
    );

    return res.status(500).json({
      error:
        "イベント情報の取得に失敗しました。少し時間を置いて、もう一度「最新情報に更新」を押してください。",
    });
  }
}
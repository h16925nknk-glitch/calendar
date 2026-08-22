import OpenAI from 'openai';

const client = new OpenAI({
  apiKey: process.env.OPENAI_API_KEY,
});

const CENTER_ADDRESS = '東京都港区南青山5-4-41';
const MAX_DISTANCE_METERS = 1000;

/*
  毎回必ず確認する施設。
  ここに書いた施設だけを検索するわけではなく、
  このほかの1km圏内施設もAIに新規探索させる。
*/
const PRIORITY_VENUES = [
  '根津美術館',
  'スパイラル',
  '小原流会館',
  'ブルーノート東京',
  '岡本太郎記念館',
  '紅ミュージアム',
  'Gallery 5610',
  '港区立青南小学校'
];

/*
  周辺飲食店。
  同ブランド別支店を拾わないように明示する。
*/
const RESTAURANTS = [
  'ふーみん',
  'でんぱち',
  'ぼこい',
  'やんも 南青山店',
  '青乃',
];

function validDate(date, year, month) {
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(
      date || ''
    )
  ) {
    return false;
  }

  return date.startsWith(
    `${year}-${String(month).padStart(2, '0')}-`
  );
}

function normalizeText(...values) {
  return values
    .filter(Boolean)
    .join(' ')
    .toLowerCase();
}

/*
  明らかに1km圏外の場所を
  AIが誤って返した場合の最終安全装置。
*/
function isObviouslyOutsideArea(event) {
  const text = normalizeText(
    event.title,
    event.venue,
    event.address,
    event.description
  );

  const bannedWords = [
    '新丸ビル',
    '新丸の内ビル',
    '丸ビル',
    '丸の内',
    '東京駅',
    '大手町',
    '有楽町',
    '銀座',
    '六本木ヒルズ',
    '東京ミッドタウン',
    '渋谷駅',
    '渋谷スクランブル',
    '新宿',
    '池袋',
  ];

  return bannedWords.some((word) =>
    text.includes(word.toLowerCase())
  );
}

/*
  やんもは南青山店だけ。
*/
function isWrongRestaurantBranch(event) {
  const text = normalizeText(
    event.title,
    event.venue,
    event.address,
    event.description
  );

  if (text.includes('やんも')) {
    if (
      text.includes('丸の内') ||
      text.includes('丸ビル') ||
      text.includes('東京駅')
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
      .join('|')
      .toLowerCase();

    if (!map.has(key)) {
      map.set(key, item);
    }
  }

  return [...map.values()];
}

export default async function handler(
  req,
  res
) {
  if (req.method !== 'POST') {
    return res
      .status(405)
      .json({
        error: 'POST only',
      });
  }

  if (!process.env.OPENAI_API_KEY) {
    return res
      .status(500)
      .json({
        error:
          'VercelのEnvironment VariablesにOPENAI_API_KEYを設定してください。',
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
      return res
        .status(400)
        .json({
          error:
            'year / month が不正です。',
        });
    }

    const month2 =
      String(month).padStart(
        2,
        '0'
      );

    const prompt = `
あなたは東京都港区南青山の
地域イベント情報を調査する担当者です。

Web検索を使い、
${year}年${month}月の情報を調査してください。


━━━━━━━━━━━━━━━━━━
最重要：検索範囲
━━━━━━━━━━━━━━━━━━

中心地点：

${CENTER_ADDRESS}

中心地点から
「直線距離1000メートル以内」
に実際に存在する

・イベント会場
・文化施設
・美術館
・ギャラリー
・ライブ会場
・学校
・商業施設
・飲食店

だけを対象にしてください。

1000mを超えるものは掲載禁止です。


判断ルール：

・イベント名ではなく開催会場の所在地で判断
・必ず会場住所を確認する
・住所が分からない場合は掲載しない
・距離を確認できない場合も掲載しない
・「青山」「表参道」という言葉だけで範囲内と判断しない
・推測しない


以下は対象外です：

・丸の内
・新丸ビル
・丸ビル
・東京駅
・大手町
・銀座
・六本木
・渋谷駅周辺
・新宿


━━━━━━━━━━━━━━━━━━
検索方法
━━━━━━━━━━━━━━━━━━

単に

「南青山 イベント」

と検索して終わらせないでください。


次の順番で調査してください。


【STEP 1】

まず以下の施設を
一軒ずつ個別に検索してください。

${PRIORITY_VENUES.map(
  (name) => `・${name}`
).join('\n')}


特に

・根津美術館
・スパイラル
・小原流会館
・ブルーノート東京
・港区立青南小学校

は必ず個別に確認してください。

青南小学校については、
学校公式サイト・港区公式情報を優先して確認し、

・運動会
・学校公開
・保護者会
・授業参観
・説明会
・PTA関連行事
・その他、日程が一般公開されている学校行事

を検索してください。

ただし、一般公開されていない情報や、
ログイン・パスワード等が必要な情報は使用せず、
公開Web上で日程を確認できるものだけ掲載してください。


ブルーノート東京については、

・ライブ
・公演
・出演者
・イベント

を確認してください。

開催日ごとにカレンダーへ登録してください。


【STEP 2】

上記以外にも、

${CENTER_ADDRESS}

から1km以内に存在する

・ギャラリー
・美術館
・ライブ会場
・イベントスペース
・文化施設
・学校
・商業施設

をWeb検索で新しく探してください。


施設を見つけたら、
その施設の${year}年${month}月の
イベント情報をさらに検索してください。


【STEP 3：イベント情報サイト横断検索】

以下の情報源も個別に検索してください。

・Tokyo Art Beat
・Peatix
・LivePocket
・Time Out Tokyo
・e+
・チケットぴあ
・ローチケ
・各施設公式Instagram
・各施設公式サイト

検索語の例：

・南青山 ${year}年${month}月 イベント
・表参道 ${year}年${month}月 イベント
・南青山 展覧会
・南青山 ギャラリー
・表参道 ポップアップ
・南青山 popup
・青山 ライブ
・南青山 ワークショップ
・表参道 トークイベント
・南青山 マルシェ

検索サイトでイベントを発見した場合は、
さらに開催施設または主催者の公式情報を確認してください。

開催場所が東京都港区南青山5-4-41から
1000m以内と確認できたものだけ採用してください。
━━━━━━━━━━━━━━━━━━
周辺飲食店の営業情報
━━━━━━━━━━━━━━━━━━

以下の店舗について、
${year}年${month}月の営業状況を
一軒ずつ調査してください。

${RESTAURANTS.map(
  (name) => `・${name}`
).join('\n')}


【検索方法】

各店舗について、必ず複数の情報源を確認してください。

優先して確認する情報源：

1. 食べログ
2. 店舗公式Instagram
3. 店舗公式サイト
4. 店舗公式Facebook
5. 公式予約ページ
6. その他の信頼できる公開情報


特に食べログでは、

・定休日
・営業時間
・臨時休業の記載
・店舗所在地
・対象店舗が正しい支店か

を確認してください。


ただし、
食べログと店舗公式情報が食い違う場合は
店舗公式情報を優先してください。


【カレンダーに掲載するもの】

・定休日
・臨時休業
・夏季休業
・年末年始休業
・貸切休業
・営業時間の大幅な変更
・臨時営業
・通常定休日なのに営業する日
・その他、通常と異なる営業状況


通常通り営業する日は
カレンダーに登録しないでください。


休業の場合：

"type": "closed"


臨時営業・営業時間変更などの場合：

"type": "restaurant_status"


【支店確認】

店舗名だけで判断してはいけません。

必ず店舗住所を確認し、

東京都港区南青山5-4-41

から1000m以内にある
対象店舗だけを採用してください。


特に「やんも」は

「やんも 南青山店」

だけを対象にしてください。


「やんも 丸の内店」は
絶対に掲載しないでください。
━━━━━━━━━━━━━━━━━━
支店の取り違え禁止
━━━━━━━━━━━━━━━━━━

同じブランドに複数店舗がある場合、
${CENTER_ADDRESS}から1km以内の店舗だけが対象です。


特に

「やんも」

については

「やんも 南青山店」

だけが対象です。


以下は絶対に含めないでください。

・やんも 丸の内店
・丸の内にあるやんも
・同ブランドの別支店


━━━━━━━━━━━━━━━━━━
距離
━━━━━━━━━━━━━━━━━━

各項目について、

${CENTER_ADDRESS}

から会場または店舗までの
おおよその直線距離を
メートル単位で確認してください。


distanceMeters に
数字だけを入れてください。


1000を超える場合は
返答から除外してください。


━━━━━━━━━━━━━━━━━━
情報の信頼性
━━━━━━━━━━━━━━━━━━

必ず公開Web情報を確認してください。


次のものは掲載しないでください。

・日付不明
・場所不明
・住所不明
・情報元URLなし
・開催が確認できない
・古い情報しかない
・推測による情報


━━━━━━━━━━━━━━━━━━
出力
━━━━━━━━━━━━━━━━━━

返答は指定されたJSONだけにしてください。
`;

    const response =
      await client.responses.create({
        model: 'gpt-5.4-mini',

        tools: [
          {
            type:
              'web_search_preview',
          },
        ],

        input: prompt,

        text: {
          format: {
            type: 'json_schema',
            name: 'aoyama_calendar',
            strict: true,

            schema: {
              type: 'object',

              properties: {
                events: {
                  type: 'array',

                  items: {
                    type: 'object',

                    properties: {
                      date: {
                        type: 'string',
                      },

                      title: {
                        type: 'string',
                      },

                      type: {
                        type: 'string',

                        enum: [
                          'event',
                          'closed',
                          'restaurant_status',
                        ],
                      },

                      time: {
                        type: 'string',
                      },

                      venue: {
                        type: 'string',
                      },

                      address: {
                        type: 'string',
                      },

                      distanceMeters: {
                        type: 'number',
                      },

                      description: {
                        type: 'string',
                      },

                      source: {
                        type: 'string',
                      },
                    },

                    required: [
                      'date',
                      'title',
                      'type',
                      'time',
                      'venue',
                      'address',
                      'distanceMeters',
                      'description',
                      'source',
                    ],

                    additionalProperties:
                      false,
                  },
                },
              },

              required: [
                'events',
              ],

              additionalProperties:
                false,
            },
          },
        },
      });

    const parsed =
      JSON.parse(
        response.output_text
      );

    const raw =
      Array.isArray(
        parsed.events
      )
        ? parsed.events
        : [];

    const events =
      dedupe(
        raw

          // 対象月のみ
          .filter((e) =>
            validDate(
              e.date,
              year,
              month
            )
          )

          // 必須項目
          .filter(
            (e) =>
              e.title &&
              e.address &&
              e.source
          )

          // 情報元URL
          .filter((e) =>
            /^https?:\/\//i.test(
              e.source
            )
          )

          // 1000m以内
          .filter((e) => {
            const distance =
              Number(
                e.distanceMeters
              );

            return (
              Number.isFinite(
                distance
              ) &&
              distance >= 0 &&
              distance <=
                MAX_DISTANCE_METERS
            );
          })

          // 明確なエリア外
          .filter(
            (e) =>
              !isObviouslyOutsideArea(
                e
              )
          )

          // 別支店排除
          .filter(
            (e) =>
              !isWrongRestaurantBranch(
                e
              )
          )

          .map((e) => ({
            date:
              String(e.date),

            title:
              String(
                e.title
              ).trim(),

            type:
              [
                'event',
                'closed',
                'restaurant_status',
              ].includes(e.type)
                ? e.type
                : 'event',

            time:
              String(
                e.time || ''
              ).trim(),

            venue:
              String(
                e.venue || ''
              ).trim(),

            address:
              String(
                e.address || ''
              ).trim(),

            distanceMeters:
              Number(
                e.distanceMeters
              ),

            description:
              String(
                e.description ||
                  ''
              ).trim(),

            source:
              String(
                e.source
              ).trim(),
          }))
      );

    return res
      .status(200)
      .json({
        events,
      });
  } catch (error) {
    console.error(
      'EVENT SEARCH ERROR',
      error
    );

    return res
      .status(500)
      .json({
        error:
          'イベント情報の取得に失敗しました。少し時間を置いて、もう一度「最新情報に更新」を押してください。',
      });
  }
}
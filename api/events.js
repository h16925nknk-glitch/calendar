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

は必ず確認してください。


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


【STEP 3】

最後に、

・南青山 イベント
・表参道 イベント
・南青山 展示
・表参道 展示
・南青山 ギャラリー
・青山 ライブ
・南青山 催事
・南青山 マルシェ

などの横断検索も行い、
漏れているイベントを補完してください。


━━━━━━━━━━━━━━━━━━
掲載対象
━━━━━━━━━━━━━━━━━━

以下の公開情報を掲載してください。

・展示
・展覧会
・美術館イベント
・ギャラリー展示
・ライブ
・コンサート
・公演
・トークイベント
・文化イベント
・地域行事
・祭り
・マルシェ
・商業施設のイベント
・一般参加可能な学校行事
・期間限定イベント
・その他公開イベント


規模や集客への影響は判断しません。

小規模でも、
公開情報で確認できれば掲載してください。


━━━━━━━━━━━━━━━━━━
周辺飲食店
━━━━━━━━━━━━━━━━━━

以下の店舗について、
${year}年${month}月の営業状況も
一軒ずつ調査してください。

${RESTAURANTS.map(
  (name) => `・${name}`
).join('\n')}


ただし、
毎日の通常営業をカレンダーに登録する必要はありません。


掲載するのは、

・定休日
・臨時休業
・夏季休業
・年末年始休業
・貸切休業
・営業時間の大幅な変更
・通常定休日なのに臨時営業する日
・その他、通常とは違う営業状況

だけです。


店休日の場合：

"type": "closed"


臨時営業や営業時間変更の場合：

"type": "restaurant_status"


重要：

・公式サイト
・公式Instagram
・公式Facebook
・公式予約ページ
・店舗が直接発信している情報

を優先してください。


通常の定休日についても、
公式情報で確認できる場合のみ掲載してください。


推測は禁止です。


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
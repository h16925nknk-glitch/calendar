import OpenAI from 'openai';

const client = new OpenAI({
  apiKey: process.env.OPENAI_API_KEY,
});

const CENTER_ADDRESS = '東京都港区南青山5-4-41';
const MAX_DISTANCE_METERS = 1000;

function extractJson(text) {
  const cleaned = String(text || '')
    .replace(/^```json\s*/i, '')
    .replace(/^```\s*/i, '')
    .replace(/```\s*$/i, '')
    .trim();

  const first = cleaned.indexOf('{');
  const last = cleaned.lastIndexOf('}');

  if (first === -1 || last === -1) {
    throw new Error('JSON response not found');
  }

  return JSON.parse(
    cleaned.slice(first, last + 1)
  );
}

function validDate(date, year, month) {
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(
      date || ''
    )
  ) {
    return false;
  }

  return date.startsWith(
    `${year}-${String(month).padStart(
      2,
      '0'
    )}-`
  );
}

function isObviouslyOutsideArea(event) {
  const text = [
    event.title,
    event.venue,
    event.address,
    event.description,
  ]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();

  const bannedWords = [
    '新丸ビル',
    '丸の内',
    '丸ビル',
    '新丸の内',
    '東京駅',
    '大手町',
    '有楽町',
    '銀座',
    '六本木',
    '渋谷駅',
    '新宿',
    '池袋',
  ];

  if (
    bannedWords.some((word) =>
      text.includes(word.toLowerCase())
    )
  ) {
    return true;
  }

  // やんもは南青山店だけ
  if (
    text.includes('やんも') &&
    (
      text.includes('丸の内') ||
      text.includes('丸ビル') ||
      text.includes('東京駅')
    )
  ) {
    return true;
  }

  return false;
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
    const year = Number(
      req.body?.year
    );

    const month = Number(
      req.body?.month
    );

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
あなたは東京都港区南青山の地域情報を調査する担当者です。

Web検索を使って、
${year}年${month}月の情報を調査してください。


========================
検索範囲
========================

中心地点：
${CENTER_ADDRESS}

対象は、この中心地点から
「直線距離で1000メートル以内」
にある会場・施設・店舗だけです。

非常に重要です。

・1000mを1mでも超える場合は掲載しない
・イベント名ではなく「開催会場の所在地」で判定する
・必ず会場住所を確認する
・会場住所が確認できないイベントは掲載しない
・距離を確認できない場合は掲載しない
・「青山」「表参道」という名前だけで範囲内と判断しない
・推測しない


明確に対象外の例：

・新丸ビル
・丸の内
・東京駅
・大手町
・銀座
・六本木
・渋谷駅周辺
・新宿

これらは絶対に掲載しないでください。


========================
掲載するイベント
========================

・展示
・展覧会
・ギャラリーイベント
・美術館イベント
・文化施設の催事
・地域行事
・祭り
・マルシェ
・一般公開イベント
・コンサート
・トークイベント
・期間限定イベント
・学校が公式に公開している一般参加可能な行事
・その他、開催日が公開情報で確認できるもの


特に以下は確認してください。

・根津美術館
・スパイラル
・小原流会館

ただし、開催場所が中心地点から
1000m以内の場合だけ掲載してください。


========================
飲食店の休業
========================

以下の店について、
${year}年${month}月の休業情報も検索してください。

・ふーみん
・でんぱち
・ぼこい
・やんも
・青乃

対象：

・定休日
・臨時休業
・夏季休業
・年末年始休業
・その他公式に確認できる休業

公式サイト・公式SNS・公式予約ページなど、
公開情報で確認できた場合だけ掲載してください。

推測は禁止です。

店休日の場合は

"type": "closed"

にしてください。


========================
距離
========================

各項目について、

${CENTER_ADDRESS}

から開催会場または店舗までの
おおよその直線距離をメートル単位で確認してください。

distanceMeters に数字だけを入れてください。

1000mを超える情報は
最初から返さないでください。


========================
出力形式
========================

説明文やMarkdownは不要です。

必ず次のJSON形式だけを返してください。

{
  "events": [
    {
      "date": "${year}-${month2}-01",
      "title": "イベント名または店舗名",
      "type": "event",
      "time": "",
      "venue": "会場名",
      "address": "東京都港区...",
      "distanceMeters": 350,
      "description": "短い説明",
      "source": "https://..."
    }
  ]
}

ルール：

・date は YYYY-MM-DD
・type は "event" または "closed"
・店休なら title は店舗名
・address は必須
・distanceMeters は必須
・source は必須
・情報元URLが確認できないものは掲載しない
・同一イベントを重複させない
・複数日開催の場合は開催日ごとに1件
・休館日はイベント開催日に含めない
`;

    const response =
      await client.responses.create({
        model: 'gpt-5.4-mini',

        tools: [
          {
            type: 'web_search',

            search_context_size:
              'medium',

            user_location: {
              type: 'approximate',
              country: 'JP',
              region: 'Tokyo',
              city: 'Minato',
              timezone:
                'Asia/Tokyo',
            },
          },
        ],

        input: prompt,
      });

    const parsed =
      extractJson(
        response.output_text
      );

    const raw =
      Array.isArray(
        parsed.events
      )
        ? parsed.events
        : [];

    const events = raw

      // 日付確認
      .filter((e) =>
        validDate(
          e.date,
          year,
          month
        )
      )

      // 必須情報
      .filter(
        (e) =>
          e.title &&
          e.address &&
          e.source
      )

      // URL確認
      .filter((e) =>
        /^https?:\/\//i.test(
          e.source
        )
      )

      // 距離確認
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

      // 明らかな範囲外を
      // 念のためコード側でも除外
      .filter(
        (e) =>
          !isObviouslyOutsideArea(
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
          e.type === 'closed'
            ? 'closed'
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
            e.description || ''
          ).trim(),

        source:
          String(
            e.source
          ).trim(),
      }));

    return res
      .status(200)
      .json({
        events,
      });
  } catch (error) {
    console.error(error);

    return res
      .status(500)
      .json({
        error:
          'イベント情報の取得に失敗しました。少し時間を置いてもう一度更新してください。',
      });
  }
}
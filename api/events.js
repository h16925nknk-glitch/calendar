import OpenAI from 'openai';

const client = new OpenAI({
  apiKey: process.env.OPENAI_API_KEY,
});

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
  return JSON.parse(cleaned.slice(first, last + 1));
}

function validDate(date, year, month) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date || '')) return false;
  return date.startsWith(`${year}-${String(month).padStart(2, '0')}-`);
}

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'POST only' });
  }

  if (!process.env.OPENAI_API_KEY) {
    return res.status(500).json({
      error: 'VercelのEnvironment VariablesにOPENAI_API_KEYを設定してください。',
    });
  }

  try {
    const year = Number(req.body?.year);
    const month = Number(req.body?.month);

    if (!year || month < 1 || month > 12) {
      return res.status(400).json({ error: 'year / month が不正です。' });
    }

    const month2 = String(month).padStart(2, '0');

    const prompt = `
あなたは東京都港区南青山の地域情報を整理する調査担当です。
Web検索を使い、${year}年${month}月の公開情報を調べてください。

基準地点:
東京都港区南青山5丁目周辺。おおむね半径1km以内。
表参道、南青山、北青山の近接エリアを含めてよいです。

カレンダーに掲載するもの:
- 一般公開されているイベント、催事、展示、展覧会
- 美術館・ギャラリー・文化施設の催事
- 地域行事、祭り、マルシェ
- 学校が公式に公開している一般参加可能な行事
- 商業施設の公開イベント
- コンサート、トーク、期間限定催事
- その他、日付が公式または信頼できる公開情報で確認できる周辺イベント

さらに以下の近隣飲食店について、その月の店休日、臨時休業、夏季・年末年始等の休業を、
公式サイト、公式SNS、公式予約ページなど信頼できる公開情報で確認してください:
ふーみん
でんぱち
ぼこい
やんも
青乃

重要:
- 集客への影響度は一切判定しない。
- 情報が確認できないものは推測しない。
- 定休日についても、曜日だけを推測して埋めない。公開情報でその日が休業と確認できる場合のみ掲載。
- 各項目には必ず情報元URLを入れる。
- URLが確認できない項目は出力しない。
- 日付が確認できない項目は出力しない。
- 期間イベントは開始日だけでなく、開催日ごとに1件ずつ作る。ただし公式情報上の休館日は除外する。
- 飲食店の休業は title を「店名」にして type を "closed" にする。
- それ以外は type を "event" にする。
- 同じものを重複させない。
- date は必ず YYYY-MM-DD。
- time が不明なら空文字。
- venue が不明なら空文字。
- description は短く事実だけを書く。

返答は説明文を付けず、次のJSON形式だけにしてください:
{
  "events": [
    {
      "date": "${year}-${month2}-01",
      "title": "名称",
      "type": "event",
      "time": "",
      "venue": "",
      "description": "",
      "source": "https://..."
    }
  ]
}
`;

    const response = await client.responses.create({
      model: 'gpt-5.4-mini',
      tools: [
        {
          type: 'web_search',
          search_context_size: 'medium',
          user_location: {
            type: 'approximate',
            country: 'JP',
            region: 'Tokyo',
            city: 'Minato',
            timezone: 'Asia/Tokyo',
          },
        },
      ],
      input: prompt,
    });

    const parsed = extractJson(response.output_text);
    const raw = Array.isArray(parsed.events) ? parsed.events : [];

    const events = raw
      .filter((e) => validDate(e.date, year, month))
      .filter((e) => e.title && e.source && /^https?:\/\//i.test(e.source))
      .map((e) => ({
        date: e.date,
        title: String(e.title).trim(),
        type: e.type === 'closed' ? 'closed' : 'event',
        time: String(e.time || '').trim(),
        venue: String(e.venue || '').trim(),
        description: String(e.description || '').trim(),
        source: String(e.source).trim(),
      }));

    return res.status(200).json({ events });
  } catch (error) {
    console.error(error);
    return res.status(500).json({
      error: 'イベント情報の取得に失敗しました。少し時間を置いてもう一度更新してください。',
    });
  }
}

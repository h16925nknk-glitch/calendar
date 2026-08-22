import React, { useEffect, useMemo, useState } from 'react';
import { createRoot } from 'react-dom/client';
import './styles.css';

const STORAGE_KEY = 'aoyama-area-events-v1';
const WEEKDAYS = ['日', '月', '火', '水', '木', '金', '土'];

const pad = (n) => String(n).padStart(2, '0');
const monthKey = (year, monthIndex) => `${year}-${pad(monthIndex + 1)}`;
const dateKey = (year, monthIndex, day) =>
  `${year}-${pad(monthIndex + 1)}-${pad(day)}`;

function safeLoad() {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEY) || '{"events":[],"updatedAt":""}');
  } catch {
    return { events: [], updatedAt: '' };
  }
}

function dedupeEvents(items) {
  const map = new Map();
  for (const item of items) {
    if (!item?.date || !item?.title) continue;
    const key = `${item.date}|${item.type || 'event'}|${item.title}`.toLowerCase();
    map.set(key, item);
  }
  return [...map.values()].sort((a, b) =>
    `${a.date}|${a.title}`.localeCompare(`${b.date}|${b.title}`, 'ja')
  );
}

function App() {
  const today = new Date();
  const saved = safeLoad();

  const [year, setYear] = useState(today.getFullYear());
  const [month, setMonth] = useState(today.getMonth());
  const [events, setEvents] = useState(saved.events || []);
  const [updatedAt, setUpdatedAt] = useState(saved.updatedAt || '');
  const [loading, setLoading] = useState(false);
  const [selectedEvent, setSelectedEvent] = useState(null);
  const [selectedDayEvents, setSelectedDayEvents] = useState(null);
  const [status, setStatus] = useState('');

  useEffect(() => {
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({ events, updatedAt })
    );
  }, [events, updatedAt]);

  const days = useMemo(() => {
    const first = new Date(year, month, 1);
    const last = new Date(year, month + 1, 0);
    const cells = Array(first.getDay()).fill(null);
    for (let d = 1; d <= last.getDate(); d++) cells.push(d);
    while (cells.length % 7 !== 0) cells.push(null);
    return cells;
  }, [year, month]);

  const currentPrefix = monthKey(year, month);
  const monthEvents = useMemo(
    () => events.filter((e) => e.date?.startsWith(currentPrefix)),
    [events, currentPrefix]
  );

  const eventsByDate = useMemo(() => {
    const map = new Map();
    for (const e of monthEvents) {
      const list = map.get(e.date) || [];
      list.push(e);
      map.set(e.date, list);
    }
    return map;
  }, [monthEvents]);

  const moveMonth = (delta) => {
    const d = new Date(year, month + delta, 1);
    setYear(d.getFullYear());
    setMonth(d.getMonth());
    setStatus('');
  };

  const goToday = () => {
    const d = new Date();
    setYear(d.getFullYear());
    setMonth(d.getMonth());
    setStatus('');
  };

  const updateEvents = async () => {
    setLoading(true);
    setStatus(`${year}年${month + 1}月の公開情報を検索しています…`);

    try {
      const res = await fetch('/api/events', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ year, month: month + 1 }),
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.error || '情報を取得できませんでした。');

      const incoming = Array.isArray(data.events) ? data.events : [];

      // この月だけ検索結果で更新。ほかの月の保存内容は残す。
      const otherMonths = events.filter(
        (e) => !e.date?.startsWith(currentPrefix)
      );
      const next = dedupeEvents([...otherMonths, ...incoming]);

      setEvents(next);
      const now = new Date().toISOString();
      setUpdatedAt(now);
      setStatus(
        incoming.length
          ? `${year}年${month + 1}月を更新しました（${incoming.length}件）。`
          : `${year}年${month + 1}月は確認できる情報が見つかりませんでした。`
      );
    } catch (err) {
      console.error(err);
      setStatus(err.message || '更新に失敗しました。');
    } finally {
      setLoading(false);
    }
  };

  return (
    <main className="app">
      <header className="top">
        <div>
          <p className="eyebrow">MINAMI AOYAMA / OMOTESANDO</p>
          <h1>周辺イベントカレンダー</h1>
          <p className="subtitle">
            南青山周辺のイベント・行事・近隣飲食店の休業情報
          </p>
        </div>

        <button
          className="refresh"
          type="button"
          onClick={updateEvents}
          disabled={loading}
        >
          {loading ? '検索中…' : '最新情報に更新'}
        </button>
      </header>

      <section className="calendarCard">
        <div className="monthBar">
          <div className="monthNav">
            <button type="button" onClick={() => moveMonth(-1)} aria-label="前月">
              ‹
            </button>
            <div>
              <strong>{year}年 {month + 1}月</strong>
              <button type="button" className="today" onClick={goToday}>
                今月
              </button>
            </div>
            <button type="button" onClick={() => moveMonth(1)} aria-label="翌月">
              ›
            </button>
          </div>
        </div>

        <div className="weekdayRow">
          {WEEKDAYS.map((w, i) => (
            <div key={w} className={i === 0 ? 'sun' : i === 6 ? 'sat' : ''}>
              {w}
            </div>
          ))}
        </div>

        <div className="grid">
          {days.map((day, i) => {
            if (!day) return <div className="cell emptyCell" key={`empty-${i}`} />;

            const key = dateKey(year, month, day);
            const dayEvents = eventsByDate.get(key) || [];
            const isToday = key === dateKey(today.getFullYear(), today.getMonth(), today.getDate());

            return (
              <div className="cell" key={key}>
                <div className={`dayNumber ${isToday ? 'isToday' : ''}`}>{day}</div>
                <div className="items">
{dayEvents.slice(0, 4).map((e, idx) => (
  <button
    type="button"
    key={`${e.title}-${idx}`}
    className={`event ${
  e.type === "closed"
    ? "closed"
    : e.type === "restaurant_status"
      ? "restaurantStatus"
      : e.type === "major_event"
        ? "majorEvent"
        : e.type === "election"
          ? "election"
          : ""
}`}
    onClick={() => setSelectedEvent(e)}
    title={e.title}
  >
    {e.type === 'closed' && (
      <span className="tag">店休</span>
    )}

    {e.title}
  </button>
))}

{dayEvents.length > 4 && (
  <button
    type="button"
    className="moreEvents"
    onClick={() =>
      setSelectedDayEvents({
        date: day.date,
        events: dayEvents,
      })
    }
  >
    ＋{dayEvents.length - 4}件
  </button>
)}
                </div>
              </div>
            );
          })}
        </div>
      </section>

     

      {(status || updatedAt) && (
        <footer>
          {status && <span>{status}</span>}
          {updatedAt && (
            <small>
              最終更新：{new Date(updatedAt).toLocaleString('ja-JP')}
            </small>
          )}
        </footer>
      )}
      {selectedEvent && (
  <div
    className="eventModalBackdrop"
    onClick={() => setSelectedEvent(null)}
  >
    <div
      className="eventModal"
      onClick={(e) => e.stopPropagation()}
    >
      <h3>
        {selectedEvent.type === 'closed'
          ? `店休：${selectedEvent.title}`
          : selectedEvent.title}
      </h3>

      <p>
        <b>日付：</b>
        {selectedEvent.date}
      </p>

      {selectedEvent.time && (
        <p>
          <b>時間：</b>
          {selectedEvent.time}
        </p>
      )}

      {selectedEvent.venue && (
        <p>
          <b>場所：</b>
          {selectedEvent.venue}
        </p>
      )}

      {selectedEvent.description && (
        <p>{selectedEvent.description}</p>
      )}

      {selectedEvent.source && (
        <p>
          <a
            href={selectedEvent.source}
            target="_blank"
            rel="noreferrer"
          >
            情報元を見る
          </a>
        </p>
      )}

      <button
        type="button"
        className="eventModalClose"
        onClick={() => setSelectedEvent(null)}
      >
        閉じる
      </button>
    </div>
  </div>
)}
{selectedDayEvents && (
  <div
    className="eventModalBackdrop"
    onClick={() => setSelectedDayEvents(null)}
  >
    <div
      className="eventModal"
      onClick={(e) => e.stopPropagation()}
    >
      <h3>
        {selectedDayEvents.date} の予定
      </h3>

      <div className="dayEventList">
        {selectedDayEvents.events.map((event, index) => (
          <button
            type="button"
            className="dayEventItem"
            key={`${event.title}-${index}`}
            onClick={() => {
              setSelectedDayEvents(null);
              setSelectedEvent(event);
            }}
          >
            <b>
              {event.type === 'closed' && '店休：'}
              {event.title}
            </b>

            {(event.time || event.venue) && (
              <small>
                {[event.time, event.venue]
                  .filter(Boolean)
                  .join(' ・ ')}
              </small>
            )}
          </button>
        ))}
      </div>

      <button
        type="button"
        className="eventModalClose"
        onClick={() => setSelectedDayEvents(null)}
      >
        閉じる
      </button>
    </div>
  </div>
)}
    </main>
  );
}

createRoot(document.getElementById('root')).render(<App />);

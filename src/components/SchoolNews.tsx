import { useEffect, useState } from 'react';
import { ChevronRight, Newspaper } from 'lucide-react';

type NewsItem = {
  title: string;
  url: string;
  image: string;
  summary: string;
  date: string;
};

const schoolWebsite = 'https://thcsxadung.db.edu.vn/';
const dateFormat = new Intl.DateTimeFormat('vi-VN', {
  dateStyle: 'short',
  timeZone: 'Asia/Ho_Chi_Minh',
});

function NewsDate({ date }: { date: string }) {
  return date ? <time dateTime={date}>{dateFormat.format(new Date(date))}</time> : null;
}

export function SchoolNews() {
  const [items, setItems] = useState<NewsItem[] | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    fetch('/api/school-news', { signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) throw new Error('School news unavailable');
        const data = await response.json();
        setItems(data.items);
      })
      .catch(() => {
        if (!controller.signal.aborted) setItems([]);
      });

    return () => controller.abort();
  }, []);

  const [featured, ...related] = items ?? [];
  return (
    <section className="login-news" aria-labelledby="login-news-title">
      <div className="login-news-heading">
        <h2 id="login-news-title"><Newspaper size={18} aria-hidden="true" /> Tin tức &amp; sự kiện</h2>
        <a href={schoolWebsite} target="_blank" rel="noopener noreferrer">
          Xem tất cả <ChevronRight size={14} aria-hidden="true" />
        </a>
      </div>
      {featured ? (
        <div className="login-news-grid">
          <article className="login-news-feature">
            <a href={featured.url} target="_blank" rel="noopener noreferrer">
              {featured.image && <img src={featured.image} alt="" width="480" height="300" />}
              <h3>{featured.title}</h3>
            </a>
            <NewsDate date={featured.date} />
            {featured.summary && <p>{featured.summary}</p>}
          </article>
          {related.length > 0 && (
            <ul className="login-news-related">
              {related.map((item) => (
                <li key={item.url}>
                  <a href={item.url} target="_blank" rel="noopener noreferrer">
                    {item.image && <img src={item.image} alt="" width="72" height="56" loading="lazy" />}
                    <div><h3>{item.title}</h3><NewsDate date={item.date} /></div>
                  </a>
                </li>
              ))}
            </ul>
          )}
        </div>
      ) : (
        <p className="login-news-status" role="status">
          {items ? 'Chưa tải được bản tin. Bạn có thể mở trang thông tin nhà trường để xem tin mới.' : 'Đang tải tin nhà trường…'}
        </p>
      )}
    </section>
  );
}

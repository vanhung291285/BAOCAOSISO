const school = 'https://thcsxadung.db.edu.vn';

const entities: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };

function decode(value: string) {
  return value.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (match, entity: string) => {
    if (!entity.startsWith('#')) return entities[entity] ?? match;
    const code = entity[1].toLowerCase() === 'x'
      ? Number.parseInt(entity.slice(2), 16)
      : Number(entity.slice(1));
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : match;
  });
}

function schoolUrl(value: string) {
  if (!value) return '';
  try {
    const url = new URL(decode(value), school);
    return url.origin === school ? url.href : '';
  } catch {
    return '';
  }
}

function readField(item: string, name: string) {
  const raw = item.match(new RegExp(`<${name}>([\\s\\S]*?)</${name}>`, 'i'))?.[1].trim() ?? '';
  return raw.replace(/^<!\[CDATA\[([\s\S]*?)\]\]>$/, '$1');
}

export default async function handler(req: any, res: any) {
  if (req.method !== 'GET') return res.status(405).json({ error: 'Method not allowed' });

  try {
    const response = await fetch(`${school}/rss/`, {
      redirect: 'error',
      signal: AbortSignal.timeout(5000),
    });
    if (!response.ok) throw new Error('School RSS unavailable');

    const items = Array.from((await response.text()).matchAll(/<item>([\s\S]*?)<\/item>/gi), ([, item]) => {
      const description = readField(item, 'description');
      const image = description.match(/<img\b[^>]*\bsrc\s*=\s*["']([^"']+)["']/i)?.[1] ?? '';
      const time = Date.parse(readField(item, 'pubDate'));
      return {
        title: decode(readField(item, 'title')),
        url: schoolUrl(readField(item, 'link')),
        image: schoolUrl(image),
        summary: decode(description.replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim(),
        date: Number.isFinite(time) ? new Date(time).toISOString() : '',
      };
    }).filter(({ url, title }) => url && title).slice(0, 7);

    if (!items.length) throw new Error('No school news items');
    res.setHeader('Cache-Control', 'public, s-maxage=900, stale-while-revalidate=3600');
    return res.status(200).json({ items });
  } catch {
    return res.status(502).json({ error: 'Chưa tải được tin nhà trường.' });
  }
}

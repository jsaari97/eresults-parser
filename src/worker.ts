import { parseIntervals, parseResults } from './scrape';
import { convertToUtf, decideDocType, detectEncoding, fetchFile, scrape } from './utils';

declare global {
  interface CacheStorage {
    default: {
      put(request: Request | string, response: Response): Promise<undefined>;
      match(request: Request | string): Promise<Response | undefined>;
    };
  }
}

function isDomain(host: string): boolean {
  const labels = host.split('.');
  const suffix = labels.at(-1) ?? '';
  return (
    host.length <= 253 &&
    labels.length >= 2 &&
    /^[a-z]/i.test(suffix) &&
    !['localhost', 'local', 'internal', 'lan', 'arpa'].includes(suffix) &&
    labels.every((label) => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(label))
  );
}

const handler: ExportedHandler<Env> = {
  async fetch(request, env, ctx): Promise<Response> {
    const headers = new Headers({
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, HEAD',
      'Content-Type': 'application/json',
      'X-Content-Type-Options': 'nosniff',
    });
    const head = request.method === 'HEAD';
    const reject = (status: number, error: string) =>
      new Response(head ? null : JSON.stringify({ error }), { headers, status });

    if (!head && request.method !== 'GET') {
      headers.set('Allow', 'GET, HEAD');
      return reject(405, 'Method not allowed');
    }
    const url = new URL(request.url);
    const input = url.searchParams.get('url');
    if (!input || input.length > 2048) return reject(400, 'Invalid or missing URL');
    let target: URL;
    try {
      target = new URL(input);
    } catch {
      return reject(400, 'Invalid URL');
    }
    if (
      (target.protocol !== 'https:' && target.protocol !== 'http:') ||
      target.username ||
      target.password ||
      target.port ||
      !isDomain(target.hostname)
    ) {
      return reject(403, 'URL not allowed');
    }

    const key = request.headers.get('CF-Connecting-IP') || 'unknown';
    if (!(await env.REQUEST_LIMIT.limit({ key })).success) return reject(429, 'Too many requests');

    target.hash = '';
    const cacheKey = new URL('/v2/results', url.origin);
    cacheKey.searchParams.set('url', target.href);
    const cache = caches.default;
    let response = await cache.match(cacheKey.href);
    if (!response) {
      try {
        const data = await fetchFile(target);
        const scraped = await scrape(convertToUtf(data, detectEncoding(data)));
        if (!scraped.pre.length || !scraped.routes.length)
          return reject(502, 'Invalid results document');
        const body =
          decideDocType(scraped) === 'intervals' ? parseIntervals(scraped) : parseResults(scraped);
        response = new Response(JSON.stringify(body), { headers });
      } catch {
        return reject(502, 'Could not load results');
      }
      response.headers.set('Cache-Control', 's-maxage=3600');
      ctx.waitUntil(cache.put(cacheKey.href, response.clone()));
    }
    return head ? new Response(null, { headers: response.headers }) : response;
  },
};

export default handler;

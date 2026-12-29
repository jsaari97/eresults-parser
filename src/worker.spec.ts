import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { fetchFile } from './utils';
import worker from './worker';

const source = 'https://results.test/file.html';
const html = { 'content-type': 'text/html; charset=utf-8' };
const fetchMock = vi.fn<typeof fetch>();
const put = vi.fn();
const match = vi.fn();
const limit = vi.fn<RateLimit['limit']>(async () => ({ success: true }));

beforeEach(() => {
  vi.stubGlobal('fetch', fetchMock);
});

async function run(target: string | null = source, method = 'GET', ip = '192.0.2.1') {
  vi.stubGlobal('caches', { default: { match, put } });
  const req = new Request(
    'https://api.test/?extra=1' + (target === null ? '' : '&url=' + encodeURIComponent(target)),
    {
      method,
      headers: { 'CF-Connecting-IP': ip },
    },
  );
  return worker.fetch!(
    req,
    { REQUEST_LIMIT: { limit } } as unknown as Env,
    { waitUntil: vi.fn() } as unknown as ExecutionContext,
  );
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.resetAllMocks();
});

it.each([
  [null, 400],
  ['', 400],
  ['bad', 400],
  [source + 'x'.repeat(2048), 400],
  ['ftp://results.test', 403],
  ['https://host.local', 403],
  ['http://localhost', 403],
  ['http://[::1]', 403],
  ['http://2130706433', 403],
  ['http://bad_name.test', 403],
  ['https://user@results.test', 403],
  ['https://results.test:8080', 403],
  ['https://127.0.0.1', 403],
] as const)('rejects invalid target %#', async (target, status) => {
  expect((await run(target)).status).toBe(status);
  expect(match).not.toHaveBeenCalled();
  expect(fetchMock).not.toHaveBeenCalled();
});

it('limits methods and requests before cache access', async () => {
  expect((await run(source, 'POST')).status).toBe(405);
  limit.mockResolvedValueOnce({ success: false });
  expect((await run()).status).toBe(429);
  expect(match).not.toHaveBeenCalled();
});

it.each([
  () =>
    new Response(resultsHtml, {
      status: 302,
      headers: { ...html, location: 'https://other.test' },
    }),
  () => new Response(resultsHtml, { status: 500, headers: html }),
  () => new Response(resultsHtml),
  () => new Response('bad html', { headers: html }),
])('does not cache upstream failure %#', async (make) => {
  fetchMock.mockImplementationOnce(async () => make());
  expect((await run()).status).toBe(502);
  expect(put).not.toHaveBeenCalled();
});

it('shares a validated cache entry between GET and HEAD', async () => {
  fetchMock.mockResolvedValueOnce(
    new Response('<h2>Title</h2><h3>A</h3><pre>(Startade: 0)</pre>', { headers: html }),
  );
  const result = await run(source + '#fragment');
  expect(result.status).toBe(200);
  expect(result.headers.get('X-Content-Type-Options')).toBe('nosniff');
  expect(fetchMock).toHaveBeenCalledWith(source, {
    redirect: 'manual',
    signal: expect.any(AbortSignal),
  });
  expect(put).toHaveBeenCalledOnce();
  match.mockResolvedValueOnce(result);
  expect((await run(source, 'HEAD')).body).toBeNull();
  expect(match.mock.calls[1][0]).toBe(put.mock.calls[0][0]);
  expect(fetchMock).toHaveBeenCalledOnce();
});

it('accepts HTTP domains on the default port', async () => {
  match.mockResolvedValueOnce(new Response('{}'));
  expect((await run('http://club.example.org:80/results.htm')).status).toBe(200);
});

const resultsHtml = `<h2>Åbo &amp; Österby</h2><h3>A 5,2 km</h3>
<pre>(Startade: 3, Avbröt: 1, Ej godkänd: 0)
1. Åsa Berg  OK  32:04
2. Erik Holm  34:12  +02:08</pre>`;

it('returns complete results with decoded names, optional fields and statistics', async () => {
  fetchMock.mockResolvedValueOnce(new Response(resultsHtml, { headers: html }));
  const response = await run();
  expect(response.status).toBe(200);
  expect(response.headers.get('Cache-Control')).toBe('s-maxage=3600');
  expect(response.headers.get('Access-Control-Allow-Origin')).toBe('*');
  expect(await response.json()).toStrictEqual({
    title: 'Åbo & Österby',
    routes: [{ name: 'A', length: 5.2 }],
    results: [
      {
        route: { name: 'A', length: 5.2 },
        statistics: { started: 3, exited: 1, disqualified: 0 },
        participants: [
          { name: 'Åsa Berg', position: 1, association: 'OK', time: '32:04', diff: null },
          { name: 'Erik Holm', position: 2, association: null, time: '34:12', diff: '+02:08' },
        ],
      },
    ],
  });
});

it('keeps cumulative times, split times and rank changes in the correct columns', async () => {
  const document = `<h2>Cup</h2><h3>B 2 km</h3><pre>
             1. [031]  2. [042]  3. [100]  Result
1. Jo Li      2-01:10   1-02:20   1-03:40  03:40
              2-01:10   1-01:10   3-01:20</pre>`;
  fetchMock.mockResolvedValueOnce(new Response(document, { headers: html }));
  const response = await run();
  expect(response.status).toBe(200);
  expect(await response.json()).toStrictEqual({
    title: 'Cup',
    routes: [{ name: 'B', length: 2 }],
    results: [
      {
        route: { name: 'B', length: 2 },
        points: [
          { identifier: '031', position: 1 },
          { identifier: '042', position: 2 },
          { identifier: '100', position: 3 },
        ],
        participants: [
          {
            name: 'Jo Li',
            position: 1,
            time: '03:40',
            increments: [
              { rank: 2, time: '01:10', diff: 0 },
              { rank: 1, time: '02:20', diff: 1 },
              { rank: 1, time: '03:40', diff: 0 },
            ],
            splits: [
              { rank: 2, time: '01:10', diff: 0 },
              { rank: 1, time: '01:10', diff: 1 },
              { rank: 3, time: '01:20', diff: -2 },
            ],
          },
        ],
      },
    ],
  });
});

it.each([
  ['missing route', '<pre>(Started: 1)</pre>'],
  ['missing data', '<h3>A</h3><pre></pre>'],
  ['incomplete participant', '<h3>A</h3><pre>(Started: 1)\n1. Jo Li</pre>'],
])('rejects %s without caching', async (_, body) => {
  fetchMock.mockResolvedValueOnce(new Response(body, { headers: html }));
  const response = await run();
  expect(response.status).toBe(502);
  expect(await response.json()).toEqual({ error: expect.any(String) });
  expect(put).not.toHaveBeenCalled();
});

const maxSize = 5 * 1024 * 1024;
it('accepts exactly 5 MiB and preserves bytes across chunks', async () => {
  const bytes = new Uint8Array(maxSize);
  bytes.set([21, 42], maxSize - 2);
  const stream = new ReadableStream({
    start(controller) {
      controller.enqueue(bytes.subarray(0, -1));
      controller.enqueue(bytes.subarray(-1));
      controller.close();
    },
  });
  fetchMock.mockResolvedValueOnce(
    new Response(stream, { headers: { ...html, 'content-length': String(maxSize) } }),
  );
  const result = await fetchFile(new URL(source));
  expect(result.byteLength).toBe(maxSize);
  expect(result.slice(-2)).toEqual(new Uint8Array([21, 42]));
});

it('rejects excessive declared size before reading a valid small body', async () => {
  const response = new Response(resultsHtml, { headers: html });
  response.headers.set('content-length', String(maxSize + 1));
  fetchMock.mockResolvedValueOnce(response);
  await expect(fetchFile(new URL(source))).rejects.toThrow('Invalid upstream response');
  expect(response.bodyUsed).toBe(true);
});

it.each([{}, { 'content-length': '10' }])(
  'cancels the stream one byte over the limit %#',
  async (headers) => {
    const cancel = vi.fn();
    const stream = new ReadableStream({
      start(controller) {
        controller.enqueue(new Uint8Array(maxSize));
        controller.enqueue(new Uint8Array(1));
      },
      cancel,
    });
    fetchMock.mockResolvedValueOnce(new Response(stream, { headers: { ...html, ...headers } }));
    await expect(fetchFile(new URL(source))).rejects.toThrow('File too large');
    expect(cancel).toHaveBeenCalledOnce();
  },
);

it('aborts a stalled body with the ten-second download signal', async () => {
  const deadline = new AbortController();
  const timeout = vi.spyOn(AbortSignal, 'timeout').mockReturnValue(deadline.signal);
  fetchMock.mockImplementationOnce(async (_, options) => {
    const stream = new ReadableStream({
      start(controller) {
        options?.signal?.addEventListener('abort', () => controller.error(new Error('aborted')));
      },
    });
    return new Response(stream, { headers: html });
  });
  const pending = run();
  await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledOnce());
  expect(timeout).toHaveBeenCalledWith(10000);
  deadline.abort();
  expect((await pending).status).toBe(502);
  expect(put).not.toHaveBeenCalled();
});

it('uses separate rate limits but shares public results between clients', async () => {
  const seen = new Set<string>();
  limit.mockImplementation(async ({ key }: { key: string }) => {
    const success = !seen.has(key);
    seen.add(key);
    return { success };
  });
  match.mockResolvedValue(new Response('{}'));
  expect((await run()).status).toBe(200);
  expect((await run(source + '?race=2')).status).toBe(429);
  expect((await run(source, 'GET', '192.0.2.2')).status).toBe(200);
  expect(match.mock.calls[0][0]).toBe(match.mock.calls[1][0]);
});

it('keeps different source queries in separate cache entries', async () => {
  match.mockResolvedValue(new Response('{}'));
  await run(source + '?race=1');
  await run(source + '?race=2');
  expect(match.mock.calls[0][0]).not.toBe(match.mock.calls[1][0]);
});

it('returns CORS headers and no body for a HEAD error', async () => {
  const response = await run('bad', 'HEAD');
  expect(response.status).toBe(400);
  expect(response.headers.get('Access-Control-Allow-Origin')).toBe('*');
  expect(response.body).toBeNull();
});

it('accepts a 2048-character URL with an international domain and rejects one more character', async () => {
  const url = 'https://åbo.example.org/'.padEnd(2048, 'a');
  match.mockResolvedValueOnce(new Response('{}'));
  expect((await run(url)).status).toBe(200);
  expect((await run(url + 'a')).status).toBe(400);
  expect(match).toHaveBeenCalledOnce();
});

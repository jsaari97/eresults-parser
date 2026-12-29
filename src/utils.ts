/// <reference lib="dom" />

import * as iconv from 'iconv-lite';
import { decode } from 'html-entities';
import chardet from 'chardet';
import { RawScrapeData, Route } from './types';

export const detectEncoding = (input: Uint8Array): string => {
  const results = chardet.detect(input);
  return results ?? 'utf-8';
};

export const convertToUtf = (data: Uint8Array, encoding: string): string =>
  decode(iconv.decode(data, encoding)).replace(/Ĺ/g, 'Å').replace(/ĺ/g, 'å').replace(/<br>/g, '\n');

const maxBytes = 5 * 1024 * 1024;

export const fetchFile = async (url: URL): Promise<Uint8Array> => {
  const res = await fetch(url.href, { redirect: 'manual', signal: AbortSignal.timeout(10000) });
  const type = res.headers.get('content-type')?.split(';')[0].trim().toLowerCase();
  if (
    !res.ok ||
    !res.body ||
    type !== 'text/html' ||
    Number(res.headers.get('content-length')) > maxBytes
  ) {
    await res.body?.cancel();
    throw new Error('Invalid upstream response');
  }

  const reader = res.body.getReader();
  let bytes = new Uint8Array(16384);
  let length = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) return bytes.subarray(0, length);
    const next = length + value.length;
    if (next > maxBytes) {
      await reader.cancel();
      throw new Error('File too large');
    }
    if (next > bytes.length) {
      const larger = new Uint8Array(Math.min(maxBytes, Math.max(next, bytes.length * 2)));
      larger.set(bytes);
      bytes = larger;
    }
    bytes.set(value, length);
    length = next;
  }
};

export const decideDocType = ({ pre }: RawScrapeData): 'results' | 'intervals' => {
  const parsed = pre.map((item) => item.replace(/\s/g, ''));
  const ratio = parsed.map((item) => (item.match(/(-|\[|\])/g) || []).length / item.length);

  return ratio.filter((r) => r > 0.1).length > ratio.length / 2 ? 'intervals' : 'results';
};

const collectText = (values: string[]): HTMLRewriterElementContentHandlers => {
  let index: number;
  return {
    element() {
      index = values.push('') - 1;
    },
    text(chunk) {
      values[index] += chunk.text;
    },
  };
};

export const scrape = async (data: string): Promise<RawScrapeData> => {
  const titles: string[] = [];
  const routes: string[] = [];
  const pre: string[] = [];
  const rewriter = new HTMLRewriter()
    .on('h2', collectText(titles))
    .on('h3', collectText(routes))
    .on('h3 a', collectText(routes))
    .on('pre', collectText(pre));

  // Consume the transformed stream so all text handlers run.
  await rewriter.transform(new Response(data)).arrayBuffer();

  return {
    title: decode(titles.join('')),
    routes: routes.filter(Boolean).map((text) => decode(text)),
    // HTML parsers discard the first newline immediately after <pre>.
    pre: pre.map((text) => decode(text.replace(/\r\n?/g, '\n')).replace(/^\n/, '')).filter(Boolean),
  };
};

export const constructRoute = (route: string): Route => {
  const [name, length = null] = route
    .replace(',', '.')
    .replace(/(-|bana|rata|km|:)/gi, ' ')
    .trim()
    .split(/\s+/g);

  return {
    length: length && length.match(/\d+/g) ? Number(length) : null,
    name: name.replace(/[^a-zA-Z]/g, ''),
  };
};

export const mergeObj = <T1, T2>(a: T1[], b: T2[]): (T1 & T2)[] =>
  a.map((one, i) => ({ ...one, ...b[i] }));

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
  // iconv-lite types are broken
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  decode(iconv.decode(data as any, encoding))
    .replace(/Ĺ/g, 'Å')
    .replace(/ĺ/g, 'å')
    .replace(/<br>/g, '\n');

export const fetchFile = async (url: string): Promise<Uint8Array | null> => {
  const res = await fetch(url);
  const arrayBuffer = await res.arrayBuffer();

  return new Uint8Array(arrayBuffer);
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

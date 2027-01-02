import { RawScrapeData, Participant, Statistics, Results } from '../types';
import { constructRoute, mergeObj } from '../utils';

export const resolvePositionAndName = (col: string): [string, string] | [string] => {
  const field = col.trim();
  const rank = field.match(/^(\d+)\.?$/);
  if (rank) {
    return [rank[1]];
  }

  const name = field.replace(/^(?:[A-Z]{3}|-)\s+/, '').replace(/\s+/g, ' ');
  return ['null', name];
};

export const constructParticipant = (row: string[]): Participant => {
  const [pos, name] = row;

  let association = null;
  if (row[2] && row[2].toLowerCase().match(/[a-z]/g)) {
    association = row[3] && row[3].toLowerCase().match(/(\d+|[a-z])/g) ? row[2] : null;
  }

  const [time, diff = null] = row.slice(association ? 3 : 2);
  const position = pos.match(/\d+/g);

  return {
    association,
    diff,
    name,
    position: position ? Number(position[0]) : null,
    time: time.match(/\d+/g) ? time : null,
  };
};

const labels = ['started', 'exited', 'disqualified', 'other'];

export const constructStatistics = (row: string[]): Statistics =>
  row
    .slice(0, 3)
    .filter(Boolean)
    .reduce(
      (acc: Statistics, cur: string, i: number): Statistics => {
        const count = cur.match(/\d+/g);

        return {
          ...acc,
          [labels[i]]: count ? parseInt(count[0], 10) : 0,
        };
      },
      { started: 0, exited: 0, disqualified: 0 },
    );

export const cleanTags = (data: string): string[][] =>
  data
    .split('\n')
    .map((row) =>
      row
        .trim()
        .replace(/\s\s+/g, ',')
        .replace('\r', '')
        .split(/(^\d+\.\s|,)/)
        .map((col) => col.trim())
        .filter((col) => col && col !== ','),
    )
    .filter((row) => row.length);

const parsePre = (pre: string): { participants: Participant[]; statistics: Statistics } => {
  const rows = cleanTags(pre);

  const statistics = constructStatistics(rows.shift() || []);

  const participants = rows.map((row: string[]): Participant => {
    const first = resolvePositionAndName(row.shift() || '');
    return constructParticipant([...first, ...row]);
  });

  return {
    participants,
    statistics,
  };
};

export const parseResults = (data: RawScrapeData): Results => {
  const { title } = data;
  const routes = data.routes.map(constructRoute);

  const results = mergeObj(
    data.pre.map(parsePre),
    routes.map((route) => ({ route })),
  );

  return {
    results,
    routes,
    title,
  };
};

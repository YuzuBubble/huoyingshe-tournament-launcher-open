import builtinPool from '../../../shared/bp-default-pool.json';
import type { BpNinja } from '../../types';
import { byQuality } from './quality';

const normalize = (value: string) => value.normalize('NFKC').toLowerCase()
  .replace(/[\s【】「」『』\[\]()·・•]/g, '');
const indexTerms = (ninja: BpNinja) => [ninja.name, ...(ninja.aliases ?? [])].map(normalize);
const builtinById = new Map(builtinPool.map(ninja => [ninja.id, { ...ninja, terms: indexTerms(ninja) }]));

// Only enrich entries that the server included in this tournament, never append bundled names.
export function searchablePool(entries: BpNinja[]) {
  return byQuality(entries.map(entry => {
    const bundled = builtinById.get(entry.id);
    const terms = bundled?.name === entry.name ? bundled.terms : [...indexTerms(entry), ...(bundled?.terms ?? [])];
    return { ...bundled, ...entry, terms };
  }));
}

export function ninjaQuery(search: string) {
  const words = search.split(/\s+/).map(normalize).filter(Boolean);
  return (entry: { terms: string[] }) => words.every(word => entry.terms.some(term => term.includes(word)));
}

// Include today and the previous 59 calendar days in China.
export function recentReleases(now: number) {
  const day = (offset: number) => new Date(now + (8 - offset * 24) * 3600_000).toISOString().slice(0, 10);
  const start = day(59), end = day(0);
  return (entry: { releaseDate?: string }) => !!entry.releaseDate && entry.releaseDate >= start && entry.releaseDate <= end;
}

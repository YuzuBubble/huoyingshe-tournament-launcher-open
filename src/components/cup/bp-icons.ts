// Offline distributions supply these images at build time. Resolve by the
// server's stable ID, keeping portraits distinct even when names are similar.
const icons = import.meta.glob<string>('../../assets/bp/*.{png,webp}', {
  eager: true, import: 'default', query: '?url&no-inline',
});
const urls = new Map(Object.entries(icons).map(([path, url]) => [path.split('/').pop()!.split('.')[0], url]));
export const bpIcon = (id?: string) => id ? urls.get(id) : undefined;

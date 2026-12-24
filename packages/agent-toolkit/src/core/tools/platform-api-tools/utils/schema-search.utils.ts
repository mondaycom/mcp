import { normalizeString } from '../../../../utils/string.utils';

export const filterByName = <T extends { name: string }>(entries: T[], search?: string): T[] => {
  const wanted = normalizeString(search ?? '');
  return wanted ? entries.filter(({ name }) => normalizeString(name).includes(wanted)) : entries;
};

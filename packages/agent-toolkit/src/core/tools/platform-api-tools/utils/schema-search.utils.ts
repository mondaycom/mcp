import { normalizeString } from '../../../../utils/string.utils';

const hasSearchTerm = (search?: string): search is string => Boolean(search?.trim());

export const filterByName = <T extends { name: string }>(entries: T[], search?: string): T[] => {
  if (!hasSearchTerm(search)) {
    return entries;
  }

  const wanted = normalizeString(search);
  if (!wanted) {
    return [];
  }

  return entries.filter(({ name }) => normalizeString(name).includes(wanted));
};

export const formatSearchMessage = (
  baseMessage: string,
  search: string | undefined,
  matched: number,
  total: number,
): string => {
  if (!hasSearchTerm(search)) {
    return baseMessage;
  }

  const summary = `${baseMessage}: ${matched} of ${total} names match "${search}"`;
  return matched === 0 ? `${summary}. Try a shorter keyword (e.g. "item" or "board").` : summary;
};

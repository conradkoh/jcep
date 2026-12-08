import {
  BATCH_NAMESPACE,
  batchYearsOf,
  labelOfNamespace,
} from '@workspace/backend/application/directory/tags';

export interface TagView {
  namespace: string;
  value: string;
  startedAt: number;
  endedAt: number | null;
}

export interface TagGroup {
  namespace: string;
  active: TagView[];
  removed: TagView[];
}

/** The batch years a contact holds, ascending, as strings. */
export function batchYearsFromTags(tags: readonly string[]): string[] {
  return batchYearsOf(tags).map(String);
}

/** Active batch years from record tags, ascending. */
export function activeBatchYears(tags: readonly TagView[]): string[] {
  return tags
    .filter((tag) => tag.namespace === BATCH_NAMESPACE && tag.endedAt === null)
    .map((tag) => tag.value)
    .sort((left, right) => Number(left) - Number(right));
}

/** The years a row shows: matched years when a filter is active, else every year. */
export function visibleBatchYears(tags: readonly string[], selected: readonly string[]): string[] {
  const years = batchYearsFromTags(tags);
  if (selected.length === 0) return years;
  return years.filter((year) => selected.includes(year));
}

/** `jcep_batch` reads as the product term; any other namespace reads as itself. */
export function formatTagNamespace(namespace: string): string {
  return labelOfNamespace(namespace);
}

/** `jcep_batch` group first; active by value ascending; removed by newest removal. */
export function groupTagsByNamespace(tags: readonly TagView[]): TagGroup[] {
  const groups = new Map<string, TagGroup>();
  for (const tag of tags) {
    const group = groups.get(tag.namespace) ?? {
      namespace: tag.namespace,
      active: [],
      removed: [],
    };
    if (tag.endedAt === null) group.active.push(tag);
    else group.removed.push(tag);
    groups.set(tag.namespace, group);
  }
  return [...groups.values()]
    .sort((left, right) => {
      if (left.namespace === right.namespace) return 0;
      if (left.namespace === BATCH_NAMESPACE) return -1;
      if (right.namespace === BATCH_NAMESPACE) return 1;
      return left.namespace.localeCompare(right.namespace);
    })
    .map((group) => ({
      ...group,
      active: [...group.active].sort((left, right) => Number(left.value) - Number(right.value)),
      removed: [...group.removed].sort((left, right) => (right.endedAt ?? 0) - (left.endedAt ?? 0)),
    }));
}

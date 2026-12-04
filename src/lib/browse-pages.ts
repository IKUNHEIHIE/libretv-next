import type { BrowseResponse, BrowseTarget, SearchResultItem } from './types';

const MAX_PAGES = 100;

const keyOf = (item: SearchResultItem) => `${item.sourceKey}:${item.vodId}`;

/** 分类查询键：必须包含 URL，否则在设置里改源地址后不会重新取分类 */
export function sourceFingerprint(sources: { key: string; url: string }[]): string {
  return sources.map((s) => `${s.key}@${s.url}`).join('|');
}

/** 浏览查询键：同样包含 URL，避免改地址后用旧 type_id 请求新源 */
export function browseTargetsFingerprint(targets: BrowseTarget[]): string {
  return targets.map((t) => `${t.sourceKey}@${t.url}:${t.typeId}`).join(',');
}

/** 跨页去重：同一源同一 vod_id 只保留首次出现 */
export function dedupeAcrossPages(pages: BrowseResponse[]): SearchResultItem[] {
  const seen = new Set<string>();
  const out: SearchResultItem[] = [];
  for (const page of pages) {
    for (const item of page.list) {
      const key = keyOf(item);
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(item);
    }
  }
  return out;
}

/**
 * 下一页页码；返回 undefined 表示停止加载：
 * - 服务端说没有下一页；
 * - 本页去重后没有新增条目（源重复返回同一页 / 空页）；
 * - 已达 100 页上限。
 */
export function nextBrowsePageParam(
  lastPage: BrowseResponse,
  allPages: BrowseResponse[]
): number | undefined {
  if (!lastPage.hasMore) return undefined;
  if (allPages.length >= MAX_PAGES) return undefined;

  const previousKeys = new Set(dedupeAcrossPages(allPages.slice(0, -1)).map(keyOf));
  const hasNewItem = lastPage.list.some((item) => !previousKeys.has(keyOf(item)));
  if (!hasNewItem) return undefined;

  return allPages.length + 1;
}
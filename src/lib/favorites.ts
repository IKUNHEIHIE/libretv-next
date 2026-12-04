/** 影片收藏（本机 IndexedDB，按「源 + 影片」各存一条） */

export interface FavoriteEntry {
  /** 主键：`${sourceKey}_${vodId}` */
  id: string;
  sourceKey: string;
  sourceUrl?: string;
  sourceName?: string;
  vodId: string;
  title: string;
  pic?: string;
  typeName?: string;
  year?: string;
  remarks?: string;
  /** 收藏时所在集数；详情弹窗收藏为 0 */
  episodeIndex: number;
  /** 收藏时间（epoch ms） */
  timestamp: number;
}

export type FavoriteDraft = Omit<FavoriteEntry, 'id' | 'timestamp'>;

export function favoriteId(sourceKey: string, vodId: string): string {
  return `${sourceKey}_${vodId}`;
}

/**
 * 收藏项重新打开时怎么定位：
 * 普通影片用 vodId 走详情；纯直链播放（vodId 就是媒体 URL）必须作为 url 参数，
 * 否则会被当成无效视频 ID，详情拿不到剧集，最终无法播放。
 */
export function favoriteWatchTarget(entry: { vodId: string }): {
  vodId?: string;
  episodeUrl?: string;
} {
  if (/^https?:\/\//i.test(entry.vodId)) return { episodeUrl: entry.vodId };
  return { vodId: entry.vodId };
}
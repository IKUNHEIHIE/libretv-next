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
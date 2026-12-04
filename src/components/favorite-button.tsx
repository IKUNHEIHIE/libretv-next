'use client';

import { useLiveQuery } from 'dexie-react-hooks';
import { addFavorite, db, removeFavorite } from '@/lib/db';
import { favoriteId, type FavoriteDraft } from '@/lib/favorites';
import { cn } from '@/lib/utils';
import { Icon } from './icon';
import { useToast } from './toast';

/** 星标收藏按钮：详情弹窗与播放页共用，状态直接订阅 IndexedDB */
export function FavoriteButton({
  entry,
  showLabel = false,
  className,
}: {
  entry: FavoriteDraft;
  showLabel?: boolean;
  className?: string;
}) {
  const id = favoriteId(entry.sourceKey, entry.vodId);
  const saved = useLiveQuery(() => db.favorites.get(id), [id]);
  const { toast } = useToast();
  const active = Boolean(saved);

  const toggle = async () => {
    try {
      if (active) {
        await removeFavorite(entry.sourceKey, entry.vodId);
        toast('已取消收藏', 'info');
      } else {
        await addFavorite(entry);
        toast('已收藏', 'success');
      }
    } catch {
      toast(active ? '取消收藏失败，请稍后重试' : '收藏失败，请稍后重试', 'error');
    }
  };

  return (
    <button
      type="button"
      className={cn(
        'btn-ghost btn-sm',
        active && 'text-accent border-accent/40',
        className
      )}
      aria-pressed={active}
      aria-label={active ? '取消收藏' : '收藏'}
      title={active ? '取消收藏' : '收藏'}
      onClick={() => void toggle()}
    >
      <Icon name={active ? 'starFilled' : 'star'} className="w-4 h-4" />
      {showLabel && <span>{active ? '已收藏' : '收藏'}</span>}
    </button>
  );
}
'use client';

import { useEffect, useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import Link from 'next/link';
import { Drawer } from './drawer';
import { ConfirmDialog } from './confirm-dialog';
import { EmptyState, LoadingState } from './states';
import { Icon } from './icon';
import { SmartImage } from './smart-image';
import { clearAllFavorites, db, removeFavorite } from '@/lib/db';
import { buildWatchUrl, cn, formatRelativeTime } from '@/lib/utils';
import { useToast } from './toast';
import { resolveSource, useAppStore } from '@/lib/store';
import { favoriteWatchTarget, type FavoriteEntry } from '@/lib/favorites';

/** 影片收藏面板（IndexedDB 实时查询）：搜索、打开、单条删除可撤销、清空确认 */
export function FavoritePanel({ open, onClose }: { open: boolean; onClose: () => void }) {
  const favorites = useLiveQuery(() => db.favorites.orderBy('timestamp').reverse().toArray(), [open]);
  const { toast } = useToast();
  const [confirmClear, setConfirmClear] = useState(false);
  const [query, setQuery] = useState('');

  useEffect(() => {
    if (!open) setQuery('');
  }, [open]);

  const keyword = query.trim().toLowerCase();
  const visible = useMemo(() => {
    const all = favorites ?? [];
    if (!keyword) return all;
    return all.filter((f) => f.title.toLowerCase().includes(keyword));
  }, [favorites, keyword]);

  const total = favorites?.length ?? 0;

  return (
    <Drawer
      open={open}
      onClose={onClose}
      title="收藏"
      width="max-w-lg"
      subheader={
        total > 0 ? (
          <div className="flex items-center gap-2">
            <div className="relative flex-1">
              <Icon
                name="search"
                className="absolute left-2.5 top-1/2 -translate-y-1/2 w-4 h-4 text-faint pointer-events-none"
              />
              <input
                type="text"
                className="w-full h-9 pl-8 pr-8 rounded-lg border border-line bg-chip text-sm text-content placeholder:text-faint focus:outline-none focus:border-accent focus:ring-1 focus:ring-accent/40"
                placeholder="搜索收藏..."
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                aria-label="搜索收藏"
              />
              {query && (
                <button
                  type="button"
                  className="absolute right-1.5 top-1/2 -translate-y-1/2 p-1 rounded-full text-faint hover:text-content hover:bg-hover transition-colors"
                  onClick={() => setQuery('')}
                  aria-label="清空搜索"
                >
                  <Icon name="close" className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
            <button
              className="shrink-0 px-2 py-1.5 rounded-md text-xs text-faint hover:text-danger hover:bg-hover transition-colors"
              onClick={() => setConfirmClear(true)}
            >
              清空收藏
            </button>
          </div>
        ) : undefined
      }
    >
      {!favorites ? (
        <LoadingState />
      ) : total === 0 ? (
        <EmptyState
          icon="star"
          title="暂无收藏"
          description="在详情弹窗或播放页点星标即可收藏，之后可在这里快速找回。"
        />
      ) : visible.length === 0 ? (
        <EmptyState variant="plain" title={`没有匹配「${query.trim()}」的收藏`} />
      ) : (
        <ul className="space-y-2">
          {visible.map((item) => (
            <FavoriteItem key={item.id} item={item} />
          ))}
        </ul>
      )}

      <ConfirmDialog
        open={confirmClear}
        danger
        title="清空全部收藏？"
        message={favorites ? `将删除 ${favorites.length} 条收藏，此操作不可撤销。` : undefined}
        confirmLabel="清空"
        onCancel={() => setConfirmClear(false)}
        onConfirm={() => {
          void clearAllFavorites().then(() => toast('收藏已清空', 'success'));
          setConfirmClear(false);
        }}
      />
    </Drawer>
  );
}

function FavoriteItem({ item }: { item: FavoriteEntry }) {
  const imageProxyMode = useAppStore((s) => s.imageProxyMode);
  const customImageProxy = useAppStore((s) => s.customImageProxy);
  const customAPIs = useAppStore((s) => s.customAPIs);
  const envSources = useAppStore((s) => s.envSources);
  const { toast } = useToast();
  const [imgFailed, setImgFailed] = useState(false);
  const source = resolveSource({ customAPIs, envSources }, item.sourceKey);
  const sourceName = item.sourceName ?? source?.name ?? item.sourceKey;

  const target = favoriteWatchTarget(item);
  const href = buildWatchUrl({
    sourceKey: item.sourceKey,
    vodId: target.vodId,
    index: item.episodeIndex,
    title: item.title,
    episodeUrl: target.episodeUrl,
    sourceUrl: item.sourceUrl ?? source?.url,
    detail: source?.detail,
  });

  const remove = () => {
    void removeFavorite(item.sourceKey, item.vodId).then(() => {
      const draft = {
        sourceKey: item.sourceKey,
        sourceUrl: item.sourceUrl,
        sourceName: item.sourceName,
        vodId: item.vodId,
        title: item.title,
        pic: item.pic,
        typeName: item.typeName,
        year: item.year,
        remarks: item.remarks,
        episodeIndex: item.episodeIndex,
      };
      toast('已移除收藏', 'info', {
        action: {
          label: '撤销',
          onClick: () => {
            // 撤销要还原原收藏时间，而不是把条目顶到最前
            void db.favorites.put({ ...draft, id: item.id, timestamp: item.timestamp }).then(() =>
              toast('已恢复收藏', 'success')
            );
          },
        },
      });
    });
  };

  const meta = [item.typeName, item.year].filter(Boolean).join(' · ');

  return (
    <li className="relative group">
      <Link href={href} className="block bg-card hover:bg-hover rounded-lg p-3 pr-10 transition-colors">
        <div className="flex items-center gap-3">
          {item.pic && !imgFailed ? (
            <SmartImage
              url={item.pic}
              mode={imageProxyMode}
              customProxy={customImageProxy}
              alt=""
              className="w-10 h-14 object-cover rounded bg-chip"
              onExhausted={() => setImgFailed(true)}
            />
          ) : (
            <div className="w-10 h-14 rounded bg-chip flex items-center justify-center shrink-0">
              <Icon name="star" className="w-4 h-4 text-faint" />
            </div>
          )}
          <div className="min-w-0 flex-1">
            <div className="text-sm font-medium text-content truncate">{item.title}</div>
            <div className="text-xs text-faint mt-0.5 flex items-center gap-1.5 flex-wrap">
              <span className="truncate max-w-[10rem]">{sourceName}</span>
              {meta && <span>· {meta}</span>}
              <span>· 收藏于 {formatRelativeTime(item.timestamp)}</span>
            </div>
            {item.remarks && (
              <div className="text-xs text-muted mt-0.5 truncate">{item.remarks}</div>
            )}
          </div>
        </div>
      </Link>
      <button
        className={cn(
          'absolute right-2 top-2 p-2 rounded-full text-faint hover:text-danger',
          // 触屏没有 hover：手机上常显，桌面端悬停/聚焦时出现
          'opacity-100 sm:opacity-0 sm:group-hover:opacity-100 focus:opacity-100 transition-opacity'
        )}
        aria-label="移除收藏"
        title="移除收藏（可在提示中撤销）"
        onClick={remove}
      >
        <Icon name="close" className="w-4 h-4" />
      </button>
    </li>
  );
}
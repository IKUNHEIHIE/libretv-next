'use client';

import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { keepPreviousData, useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { api } from '@/lib/client-api';
import { useAppStore } from '@/lib/store';
import { cn } from '@/lib/utils';
import {
  browseTargetsFingerprint,
  dedupeAcrossPages,
  nextBrowsePageParam,
  sourceFingerprint,
} from '@/lib/browse-pages';
import type { BrowseTarget, SearchResultItem, SourceCategoryNode, SourceConfig } from '@/lib/types';
import { AggregatedCard, aggregateResults } from './video-card';

const ALL_CHIP = '__all__';
const MAX_TARGETS = 50;

/**
 * 首页分类浏览：分类来自已勾选的采集源（服务端合并同名/同义词），
 * 点分类后跨源拉取该分类的影片，同名影片聚合为一张卡片。
 */
export function SourceCategorySection({
  sources,
  onOpen,
}: {
  sources: SourceConfig[];
  onOpen: (item: SearchResultItem) => void;
}) {
  const yellowFilter = useAppStore((s) => s.yellowFilter);
  const sourceByKey = useMemo(() => new Map(sources.map((s) => [s.key, s])), [sources]);

  const categories = useQuery({
    queryKey: ['source-categories', sourceFingerprint(sources), yellowFilter],
    queryFn: ({ signal }) => api.sourceCategories(sources, yellowFilter, signal),
    enabled: sources.length > 0,
    staleTime: 10 * 60 * 1000,
    // 源增减/过滤切换时保留上一批分类，避免选中项被清空后跳回第一个标签
    placeholderData: keepPreviousData,
    retry: false,
  });

  const nodes = useMemo(() => categories.data?.nodes ?? [], [categories.data]);
  const topNodes = useMemo(() => nodes.filter((n) => !n.parent), [nodes]);
  const nodeByName = useMemo(() => new Map(nodes.map((n) => [n.name, n])), [nodes]);

  const defaultChip = (node: SourceCategoryNode): string | null =>
    node.children.length === 0 ? null : node.refs.length > 0 ? ALL_CHIP : (node.children[0] ?? null);

  const [activeTab, setActiveTab] = useState<string | null>(null);
  const [activeChip, setActiveChip] = useState<string | null>(null);

  // 分类变化（源增删、成人过滤切换）后校正选中项，避免停在已消失的分类上
  useEffect(() => {
    if (topNodes.length === 0) {
      setActiveTab(null);
      setActiveChip(null);
      return;
    }
    const current = activeTab ? nodeByName.get(activeTab) : undefined;
    if (!current) {
      const first = topNodes[0];
      setActiveTab(first.name);
      setActiveChip(defaultChip(first));
      return;
    }
    if (current.children.length === 0) {
      if (activeChip !== null) setActiveChip(null);
      return;
    }
    const chipValid =
      activeChip === ALL_CHIP
        ? current.refs.length > 0
        : Boolean(activeChip && current.children.includes(activeChip));
    if (!chipValid) setActiveChip(defaultChip(current));
  }, [topNodes, nodeByName, activeTab, activeChip]);

  const activeNode = activeTab ? nodeByName.get(activeTab) : undefined;
  const currentRefs = useMemo(() => {
    if (!activeNode) return [];
    if (activeNode.children.length === 0) return activeNode.refs;
    if (activeChip === ALL_CHIP) return activeNode.refs;
    return nodeByName.get(activeChip ?? '')?.refs ?? [];
  }, [activeNode, activeChip, nodeByName]);

  const targets = useMemo<BrowseTarget[]>(
    () =>
      currentRefs.slice(0, MAX_TARGETS).flatMap((ref) => {
        const source = sourceByKey.get(ref.sourceKey);
        if (!source) return [];
        return [{ sourceKey: ref.sourceKey, name: source.name, url: source.url, typeId: ref.typeId }];
      }),
    [currentRefs, sourceByKey]
  );
  const truncated = currentRefs.length > MAX_TARGETS;
  const targetKey = browseTargetsFingerprint(targets);

  const browse = useInfiniteQuery({
    queryKey: ['source-browse', targetKey, yellowFilter],
    initialPageParam: 1,
    queryFn: ({ pageParam, signal }) => api.browse(targets, pageParam as number, yellowFilter, signal),
    getNextPageParam: (lastPage, allPages) => nextBrowsePageParam(lastPage, allPages),
    enabled: targets.length > 0,
    retry: false,
  });

  const items = useMemo(() => dedupeAcrossPages(browse.data?.pages ?? []), [browse.data]);
  const groups = useMemo(() => aggregateResults(items), [items]);
  const { hasNextPage, isFetchingNextPage, isFetchNextPageError, fetchNextPage } = browse;

  const loadMoreRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const target = loadMoreRef.current;
    if (!target || !hasNextPage || isFetchingNextPage || isFetchNextPageError) return;
    if (typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) void fetchNextPage({ cancelRefetch: false });
      },
      { rootMargin: '600px 0px' }
    );
    observer.observe(target);
    return () => observer.disconnect();
  }, [hasNextPage, isFetchingNextPage, isFetchNextPageError, fetchNextPage, targetKey]);

  const selectTab = (node: SourceCategoryNode) => {
    setActiveTab(node.name);
    setActiveChip(defaultChip(node));
  };

  if (sources.length === 0) {
    return (
      <section aria-label="分类浏览">
        <div className="border border-dashed border-line rounded-xl p-10 text-center max-w-lg mx-auto">
          <h3 className="text-content font-medium mb-2">添加点播源后，这里会出现分类</h3>
          <p className="text-sm text-muted leading-relaxed">
            点击右上角「设置 → 添加 API」，填入 Apple CMS 采集站地址并勾选；网站会自动读取该源的分类。
          </p>
        </div>
      </section>
    );
  }

  if (categories.isLoading) {
    return (
      <section aria-label="分类浏览" className="space-y-4">
        <ChipsSkeleton />
        <GridSkeleton />
      </section>
    );
  }

  if (categories.isError) {
    return (
      <section aria-label="分类浏览" className="text-center text-sm text-faint py-8">
        <p>分类加载失败，请稍后重试</p>
        <button className="btn-ghost btn-sm mt-2" onClick={() => void categories.refetch()}>
          重试
        </button>
      </section>
    );
  }

  if (topNodes.length === 0) {
    return (
      <section aria-label="分类浏览" className="text-center text-sm text-faint py-8">
        <p>暂无可浏览的分类</p>
        <p className="mt-1">
          {categories.data?.failures.length
            ? `${categories.data.failures.length} 个源没有返回分类，请检查源地址`
            : '请确认已勾选的点播源支持分类接口'}
        </p>
      </section>
    );
  }

  const categoryFailures = categories.data?.failures ?? [];
  const browseFailures = (() => {
    const bySource = new Map<string, string>();
    for (const page of browse.data?.pages ?? []) {
      for (const failure of page.failures) bySource.set(failure.sourceKey, failure.error);
    }
    return [...bySource].map(([sourceKey, error]) => ({ sourceKey, error }));
  })();

  return (
    <section aria-label="分类浏览">
      <div className="flex flex-wrap gap-1.5 mb-2">
        {topNodes.map((node) => (
          <button
            key={node.name}
            type="button"
            aria-pressed={node.name === activeTab}
            className={cn(
              'px-3 py-1.5 rounded-full text-xs font-medium transition-colors',
              node.name === activeTab
                ? 'bg-accent text-on-accent'
                : 'bg-chip text-muted hover:text-content hover:bg-hover'
            )}
            onClick={() => selectTab(node)}
          >
            {node.name}
          </button>
        ))}
      </div>

      {activeNode && activeNode.children.length > 0 && (
        <div className="flex flex-wrap gap-1.5 mb-4">
          {activeNode.refs.length > 0 && (
            <ChipButton active={activeChip === ALL_CHIP} onClick={() => setActiveChip(ALL_CHIP)}>
              全部
            </ChipButton>
          )}
          {activeNode.children.map((child) => (
            <ChipButton
              key={child}
              active={activeChip === child}
              onClick={() => setActiveChip(child)}
            >
              {child}
            </ChipButton>
          ))}
        </div>
      )}

      {categoryFailures.length > 0 && (
        <p className="mb-3 text-xs text-faint">
          {categoryFailures.length} 个源的分类获取失败：
          {categoryFailures.map((f) => f.name).join('、')}
        </p>
      )}
      {truncated && (
        <p className="mb-3 text-xs text-faint">该分类来源较多，仅前 {MAX_TARGETS} 个源参与浏览</p>
      )}
      {browseFailures.length > 0 && (
        <p className="mb-3 text-xs text-faint">
          部分源暂时不可用：
          {browseFailures.map((f) => sourceByKey.get(f.sourceKey)?.name ?? f.sourceKey).join('、')}
        </p>
      )}

      {browse.isError && items.length === 0 ? (
        <div className="text-center text-sm text-faint py-8">
          <p>内容加载失败</p>
          <button className="btn-ghost btn-sm mt-2" onClick={() => void browse.refetch()}>
            重试
          </button>
        </div>
      ) : browse.isLoading ? (
        <GridSkeleton />
      ) : groups.length === 0 ? (
        <p className="text-center text-sm text-faint py-8">该分类暂无内容</p>
      ) : (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 items-start">
            {groups.map((group) => (
              <AggregatedCard
                key={group.key}
                group={group}
                sources={sources}
                onOpen={(item) => onOpen(item)}
              />
            ))}
          </div>
          <div ref={loadMoreRef} className="text-center text-sm text-muted py-6">
            {isFetchingNextPage ? (
              <p role="status">正在加载更多...</p>
            ) : isFetchNextPageError ? (
              <div role="status">
                <p>加载更多失败，已加载内容仍可浏览</p>
                <button
                  className="btn-ghost btn-sm mt-2"
                  onClick={() => void browse.fetchNextPage({ cancelRefetch: false })}
                >
                  重试加载更多
                </button>
              </div>
            ) : hasNextPage ? (
              <button
                className="btn-ghost btn-sm"
                onClick={() => void browse.fetchNextPage({ cancelRefetch: false })}
              >
                加载更多
              </button>
            ) : (
              <p role="status">已显示全部 {groups.length} 部</p>
            )}
          </div>
        </>
      )}
    </section>
  );
}

function ChipButton({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-pressed={active}
      className={cn(
        'px-2.5 py-1 rounded-full text-xs transition-colors',
        active ? 'bg-accent text-on-accent' : 'bg-chip text-muted hover:text-content hover:bg-hover'
      )}
      onClick={onClick}
    >
      {children}
    </button>
  );
}

function ChipsSkeleton() {
  return (
    <div className="flex flex-wrap gap-1.5">
      {Array.from({ length: 8 }).map((_, i) => (
        <div key={i} className="h-7 w-16 rounded-full bg-chip animate-pulse" />
      ))}
    </div>
  );
}

function GridSkeleton() {
  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
      {Array.from({ length: 6 }).map((_, i) => (
        <div key={i} className="card flex h-28 overflow-hidden">
          <div className="w-[105px] sm:w-[120px] shrink-0 bg-chip animate-pulse" />
          <div className="flex-1 p-2.5 space-y-2">
            <div className="h-4 w-3/4 rounded bg-chip animate-pulse" />
            <div className="h-3 w-1/2 rounded bg-chip animate-pulse" />
            <div className="h-3 w-full rounded bg-chip animate-pulse" />
          </div>
        </div>
      ))}
    </div>
  );
}
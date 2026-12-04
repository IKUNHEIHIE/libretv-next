import { describe, expect, it } from 'vitest';
import {
  browseTargetsFingerprint,
  dedupeAcrossPages,
  nextBrowsePageParam,
  sourceFingerprint,
} from './browse-pages';
import type { BrowseResponse, SearchResultItem } from './types';

function item(sourceKey: string, vodId: string, name = `影片${vodId}`): SearchResultItem {
  return { sourceKey, sourceName: sourceKey, vodId, name };
}

function page(list: SearchResultItem[], hasMore: boolean): BrowseResponse {
  return { list, failures: [], hasMore };
}

describe('sourceFingerprint', () => {
  it('仅 key 相同、URL 改变时指纹必须变化（编辑源地址后要重新取分类）', () => {
    expect(sourceFingerprint([{ key: 'a', url: 'https://x.example.com/api.php' }])).not.toBe(
      sourceFingerprint([{ key: 'a', url: 'https://y.example.com/api.php' }])
    );
  });

  it('包含全部源且顺序稳定', () => {
    const a = { key: 'a', url: 'https://a.example.com' };
    const b = { key: 'b', url: 'https://b.example.com' };
    expect(sourceFingerprint([a, b])).toBe(sourceFingerprint([a, b]));
    expect(sourceFingerprint([a, b])).not.toBe(sourceFingerprint([b, a]));
  });
});

describe('browseTargetsFingerprint', () => {
  it('源地址变化会改变浏览指纹', () => {
    const base = { sourceKey: 'a', name: '源A', typeId: '6' };
    expect(browseTargetsFingerprint([{ ...base, url: 'https://x.example.com' }])).not.toBe(
      browseTargetsFingerprint([{ ...base, url: 'https://y.example.com' }])
    );
  });
});

describe('dedupeAcrossPages', () => {
  it('按 sourceKey + vodId 跨页去重，保留首次出现', () => {
    const pages = [
      page([item('a', '1', '第一页 A1'), item('b', '1', '第一页 B1')], true),
      page([item('a', '1', '重复 A1'), item('a', '2', '第二页 A2')], false),
    ];
    expect(dedupeAcrossPages(pages).map((i) => `${i.sourceKey}:${i.vodId}`)).toEqual([
      'a:1',
      'b:1',
      'a:2',
    ]);
  });
});

describe('nextBrowsePageParam', () => {
  it('正常返回下一页页码', () => {
    const pages = [page([item('a', '1')], true)];
    expect(nextBrowsePageParam(pages[0], pages)).toBe(2);
  });

  it('hasMore=false 时停止', () => {
    const pages = [page([item('a', '1')], false)];
    expect(nextBrowsePageParam(pages[0], pages)).toBeUndefined();
  });

  it('本页去重后没有新增条目时停止（源重复返回同一页）', () => {
    const pages = [page([item('a', '1')], true), page([item('a', '1'), item('a', '1')], true)];
    expect(nextBrowsePageParam(pages[1], pages)).toBeUndefined();
  });

  it('空页但 hasMore=true 时停止', () => {
    const pages = [page([], true)];
    expect(nextBrowsePageParam(pages[0], pages)).toBeUndefined();
  });

  it('达到 100 页上限停止', () => {
    const pages = Array.from({ length: 100 }, (_, i) => page([item('a', String(i))], true));
    expect(nextBrowsePageParam(pages[99], pages)).toBeUndefined();
  });
});
import { describe, expect, it } from 'vitest';
import { appendQuery, buildImageCandidates, buildImageUrl, mapLimit } from './utils';

describe('buildImageUrl', () => {
  it('proxy 模式走查询串形式（路径形式会被 EdgeOne 等网关归一化破坏）', () => {
    expect(buildImageUrl('https://img.example.com/a.jpg', 'proxy', '')).toBe(
      '/api/proxy?url=' + encodeURIComponent('https://img.example.com/a.jpg')
    );
  });

  it('direct 与 custom 模式', () => {
    expect(buildImageUrl('https://x.com/a.jpg', 'direct', '')).toBe('https://x.com/a.jpg');
    expect(buildImageUrl('https://x.com/a.jpg', 'custom', 'https://p.example.com/?u=')).toBe(
      'https://p.example.com/?u=' + encodeURIComponent('https://x.com/a.jpg')
    );
    expect(buildImageUrl(undefined, 'proxy', '')).toBeUndefined();
  });
});

describe('appendQuery', () => {
  it('无查询串时用 ?，已有查询串时用 &', () => {
    expect(appendQuery('https://a.com/vod', { ac: 'list' })).toBe('https://a.com/vod?ac=list');
    expect(appendQuery('https://a.com/vod?type=json', { ac: 'list' })).toBe(
      'https://a.com/vod?type=json&ac=list'
    );
  });

  it('已存在的同名参数不覆盖', () => {
    expect(appendQuery('https://a.com/vod?ac=videolist', { ac: 'list' })).toBe(
      'https://a.com/vod?ac=videolist'
    );
    expect(appendQuery('https://a.com/vod', { ac: 'videolist', t: 6, pg: 2 })).toBe(
      'https://a.com/vod?ac=videolist&t=6&pg=2'
    );
  });
});

describe('mapLimit', () => {
  it('限制并发数并保持结果顺序', async () => {
    let active = 0;
    let peak = 0;
    const result = await mapLimit([3, 1, 2], 2, async (n) => {
      active++;
      peak = Math.max(peak, active);
      await new Promise((resolve) => setTimeout(resolve, n * 5));
      active--;
      return n * 10;
    });
    expect(result).toEqual([30, 10, 20]);
    expect(peak).toBeLessThanOrEqual(2);
  });
});

describe('buildImageCandidates', () => {
  const IMG = 'https://img.example.com/poster.jpg';

  it('direct 模式：直连 → 内置代理', () => {
    expect(buildImageCandidates(IMG, 'direct', '')).toEqual([
      IMG,
      '/api/proxy?url=' + encodeURIComponent(IMG),
    ]);
  });

  it('proxy 模式：内置代理 → 直连（代理故障可回退）', () => {
    expect(buildImageCandidates(IMG, 'proxy', '')).toEqual([
      '/api/proxy?url=' + encodeURIComponent(IMG),
      IMG,
    ]);
  });

  it('custom 模式为单一候选（模板错误显式暴露，不静默回退）', () => {
    expect(buildImageCandidates(IMG, 'custom', 'https://p.example.com/?u=')).toHaveLength(1);
    expect(buildImageCandidates(undefined, 'direct', '')).toEqual([]);
  });
});

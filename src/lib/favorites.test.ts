import { describe, expect, it } from 'vitest';
import { favoriteId, favoriteWatchTarget } from './favorites';

describe('favoriteId', () => {
  it('按源与影片 ID 生成稳定主键', () => {
    expect(favoriteId('custom_0', '225717')).toBe('custom_0_225717');
  });

  it('同片不同源不会互相覆盖', () => {
    expect(favoriteId('a', '1')).not.toBe(favoriteId('b', '1'));
  });
});

describe('favoriteWatchTarget', () => {
  it('普通 vodId 作为详情 id 打开', () => {
    expect(favoriteWatchTarget({ vodId: '225717' })).toEqual({ vodId: '225717' });
  });

  it('直链收藏把 URL 放进 episodeUrl，且不再作为详情 id', () => {
    expect(favoriteWatchTarget({ vodId: 'https://cdn.example.com/a/index.m3u8' })).toEqual({
      episodeUrl: 'https://cdn.example.com/a/index.m3u8',
    });
  });
});
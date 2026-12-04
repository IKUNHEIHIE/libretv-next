import { describe, expect, it } from 'vitest';
import { favoriteId } from './favorites';

describe('favoriteId', () => {
  it('按源与影片 ID 生成稳定主键', () => {
    expect(favoriteId('custom_0', '225717')).toBe('custom_0_225717');
  });

  it('同片不同源不会互相覆盖', () => {
    expect(favoriteId('a', '1')).not.toBe(favoriteId('b', '1'));
  });
});
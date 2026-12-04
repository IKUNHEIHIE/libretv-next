import { describe, expect, it } from 'vitest';
import {
  mergeSourceCategories,
  normalizeCategoryName,
  parseClassList,
  type SourceCategoryInput,
} from './source-categories';

const A: SourceCategoryInput = {
  sourceKey: 'a',
  classes: [
    { type_id: 1, type_name: '电影片' },
    { type_id: 2, type_name: '连续剧' },
    { type_id: 6, type_name: '动作片', type_pid: 1 },
    { type_id: 13, type_name: '国产剧', type_pid: 2 },
    { type_id: 34, type_name: '伦理片', type_pid: 1 },
    { type_id: 46, type_name: '短剧' },
    { type_id: 52, type_name: 'AI漫剧' },
  ],
};

const B: SourceCategoryInput = {
  sourceKey: 'b',
  classes: [
    { type_id: 1, type_name: '电影' },
    { type_id: 2, type_name: '电视剧' },
    { type_id: 6, type_name: '动作片', type_pid: 1 },
    { type_id: 13, type_name: '大陆剧', type_pid: 2 },
    { type_id: 31, type_name: '短剧' },
    { type_id: 44, type_name: '古装仙侠', type_pid: 31 },
    { type_id: 51, type_name: '擦边短剧', type_pid: 31 },
  ],
};

function find(nodes: ReturnType<typeof mergeSourceCategories>, name: string) {
  return nodes.find((n) => n.name === name);
}

describe('normalizeCategoryName', () => {
  it('去空白并应用同义词', () => {
    expect(normalizeCategoryName(' 大陆剧 ')).toBe('国产剧');
    expect(normalizeCategoryName('电影片')).toBe('电影');
    expect(normalizeCategoryName('动作片')).toBe('动作片');
  });
});

describe('mergeSourceCategories', () => {
  it('同名与同义词合并，父级名称统一', () => {
    const nodes = mergeSourceCategories([A, B], false);
    const movie = find(nodes, '电影');
    expect(movie?.parent).toBeUndefined();
    expect(movie?.children).toEqual(expect.arrayContaining(['动作片', '伦理片']));
    expect(find(nodes, '电影片')).toBeUndefined();

    const drama = find(nodes, '国产剧');
    expect(drama?.parent).toBe('电视剧');
    expect(drama?.refs).toEqual([
      { sourceKey: 'a', typeId: '13' },
      { sourceKey: 'b', typeId: '13' },
    ]);
    expect(find(nodes, '大陆剧')).toBeUndefined();
    expect(find(nodes, '连续剧')).toBeUndefined();
  });

  it('只有叶子分类作为浏览目标：父级 type_id 不进 refs', () => {
    const nodes = mergeSourceCategories([A, B], false);
    expect(find(nodes, '电影')?.refs).toEqual([]);
    expect(find(nodes, '电视剧')?.refs).toEqual([]);
    expect(find(nodes, '动作片')?.refs).toEqual([
      { sourceKey: 'a', typeId: '6' },
      { sourceKey: 'b', typeId: '6' },
    ]);
  });

  it('一个源是叶子、另一个源有子类时，保留叶子 refs 并挂子类', () => {
    const nodes = mergeSourceCategories([A, B], false);
    const short = find(nodes, '短剧');
    expect(short?.refs).toEqual([{ sourceKey: 'a', typeId: '46' }]);
    expect(short?.children).toEqual(['古装仙侠', '擦边短剧']);
  });

  it('成人过滤隐藏成人分类及子树', () => {
    const nodes = mergeSourceCategories([A, B], true);
    expect(find(nodes, '伦理片')).toBeUndefined();
    expect(find(nodes, '擦边短剧')).toBeUndefined();
    expect(find(nodes, '电影')?.children).not.toContain('伦理片');
    expect(find(nodes, '短剧')?.children).toEqual(['古装仙侠']);
  });

  it('过滤后没有任何可达内容的节点被剪掉', () => {
    const onlyAdult: SourceCategoryInput = {
      sourceKey: 'x',
      classes: [
        { type_id: 1, type_name: '电影' },
        { type_id: 34, type_name: '伦理片', type_pid: 1 },
      ],
    };
    expect(mergeSourceCategories([onlyAdult], true)).toEqual([]);
  });

  it('父名冲突取第一个非空值，循环父子降级为顶级', () => {
    const cycle: SourceCategoryInput = {
      sourceKey: 'c',
      classes: [
        { type_id: 1, type_name: '甲', type_pid: 2 },
        { type_id: 2, type_name: '乙', type_pid: 1 },
      ],
    };
    const nodes = mergeSourceCategories([cycle], false);
    expect(find(nodes, '甲')?.parent).toBeUndefined();
    expect(find(nodes, '乙')?.parent).toBeUndefined();
  });

  it('同一源重复分类只保留一个 ref', () => {
    const dup: SourceCategoryInput = {
      sourceKey: 'd',
      classes: [
        { type_id: 6, type_name: '动作片' },
        { type_id: 6, type_name: '动作片' },
      ],
    };
    expect(find(mergeSourceCategories([dup], false), '动作片')?.refs).toEqual([
      { sourceKey: 'd', typeId: '6' },
    ]);
  });

  it('顶级分类按固定优先级排序', () => {
    const nodes = mergeSourceCategories([A, B], false).filter((n) => !n.parent);
    expect(nodes.map((n) => n.name).slice(0, 4)).toEqual(['电影', '电视剧', '短剧', 'AI漫剧']);
  });
});

describe('parseClassList', () => {
  it('接受合法数组，拒绝缺 class 或非法条目', () => {
    expect(parseClassList({ class: [{ type_id: 1, type_name: '电影' }] })).toEqual([
      { type_id: 1, type_name: '电影' },
    ]);
    expect(parseClassList({ list: [] })).toBeNull();
    expect(parseClassList({ class: [{ type_id: 'x' }] })).toBeNull();
    expect(parseClassList(null)).toBeNull();
  });
});
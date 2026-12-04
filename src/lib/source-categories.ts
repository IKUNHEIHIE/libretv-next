import { isAdultContent } from './cms-parser';
import type { SourceCategoryNode, SourceCategoryRef } from './types';

/** 采集源 class[] 的原始条目（Apple CMS） */
export type RawSourceCategory = {
  type_id: string | number;
  type_name: string;
  type_pid?: string | number | null;
};

export type SourceCategoryInput = {
  sourceKey: string;
  classes: RawSourceCategory[];
};

/**
 * 常见同义词：不同采集站对同一分类的叫法不一致，按规范化名合并。
 * 未列出的名字原样保留；新增映射只影响展示与合并，不改变源站的 type_id。
 */
const CATEGORY_ALIASES: Record<string, string> = {
  电影片: '电影',
  连续剧: '电视剧',
  综艺片: '综艺',
  动漫片: '动漫',
  体育赛事: '体育',
  大陆剧: '国产剧',
  港澳剧: '香港剧',
  韩剧: '韩国剧',
  日剧: '日本剧',
  泰剧: '泰国剧',
  台剧: '台湾剧',
  中国动漫: '国产动漫',
  日本动漫: '日韩动漫',
  纪录片: '记录片',
  影视解说: '电影解说',
};

/** 顶级分类的固定展示顺序；其余按首次出现顺序追加 */
const TOP_PRIORITY = ['电影', '电视剧', '综艺', '动漫', '体育', '短剧', '电影解说', 'AI漫剧'];

export function normalizeCategoryName(name: string): string {
  const trimmed = name.trim();
  return CATEGORY_ALIASES[trimmed] ?? trimmed;
}

/** 解析采集源响应里的 class[]；缺字段或格式非法返回 null（该源视为取分类失败） */
export function parseClassList(data: unknown): RawSourceCategory[] | null {
  if (!data || typeof data !== 'object') return null;
  const list = (data as { class?: unknown }).class;
  if (!Array.isArray(list) || list.length === 0) return null;
  const out: RawSourceCategory[] = [];
  for (const item of list) {
    if (!item || typeof item !== 'object') return null;
    const raw = item as Record<string, unknown>;
    const id = raw.type_id;
    const name = raw.type_name;
    if ((typeof id !== 'string' && typeof id !== 'number') || typeof name !== 'string' || !name.trim()) {
      return null;
    }
    out.push({
      type_id: id,
      type_name: name,
      ...(typeof raw.type_pid === 'string' || typeof raw.type_pid === 'number'
        ? { type_pid: raw.type_pid }
        : {}),
    });
  }
  return out;
}

interface NodeAccumulator {
  refs: SourceCategoryRef[];
  refSeen: Set<string>;
  parent?: string;
  order: number;
}

/**
 * 合并多个源的分类：
 * - 同名（含同义词）合并为一个节点；
 * - 只把「在自身源里没有子类」的分类作为浏览目标（父级分类基本无内容）；
 * - 父名取第一个非空值，循环父子降级为顶级；
 * - filterAdult 时隐藏成人分类及其子树；
 * - 剪掉没有任何可达浏览目标的节点。
 */
export function mergeSourceCategories(
  inputs: SourceCategoryInput[],
  filterAdult: boolean
): SourceCategoryNode[] {
  const nodes = new Map<string, NodeAccumulator>();
  let order = 0;
  const ensure = (name: string): NodeAccumulator => {
    let node = nodes.get(name);
    if (!node) {
      node = { refs: [], refSeen: new Set(), order: order++ };
      nodes.set(name, node);
    }
    return node;
  };

  for (const input of inputs) {
    const byId = new Map<string, RawSourceCategory>();
    for (const c of input.classes) byId.set(String(c.type_id), c);
    const parentIds = new Set<string>();
    for (const c of input.classes) {
      if (c.type_pid !== undefined && c.type_pid !== null && String(c.type_pid) !== '') {
        parentIds.add(String(c.type_pid));
      }
    }

    for (const c of input.classes) {
      if (!c.type_name.trim()) continue;
      const name = normalizeCategoryName(c.type_name);
      const node = ensure(name);
      const typeId = String(c.type_id);
      const pid = c.type_pid !== undefined && c.type_pid !== null ? String(c.type_pid) : '';
      if (pid && pid !== typeId && node.parent === undefined) {
        const parentClass = byId.get(pid);
        const parentName = parentClass ? normalizeCategoryName(parentClass.type_name) : '';
        if (parentName && parentName !== name) node.parent = parentName;
      }
      // 叶子规则：本源内没有子类的分类才可作为浏览目标
      if (!parentIds.has(typeId)) {
        const key = `${input.sourceKey}:${typeId}`;
        if (!node.refSeen.has(key)) {
          node.refSeen.add(key);
          node.refs.push({ sourceKey: input.sourceKey, typeId });
        }
      }
    }
  }

  // 父分类可能没有出现在 class 列表里：补占位节点，保证子分类有归属
  for (const node of [...nodes.values()]) {
    if (node.parent && !nodes.has(node.parent)) ensure(node.parent);
  }

  // 循环父子（甲→乙→甲）会互相挂载：整环降级为顶级
  for (const name of nodes.keys()) {
    const chain: string[] = [];
    const seen = new Set<string>();
    let cur: string | undefined = name;
    while (cur && !seen.has(cur)) {
      seen.add(cur);
      chain.push(cur);
      cur = nodes.get(cur)?.parent;
    }
    if (cur) {
      const start = chain.indexOf(cur);
      for (const member of chain.slice(start)) {
        const node = nodes.get(member);
        if (node) node.parent = undefined;
      }
    }
  }

  const children = new Map<string, string[]>();
  for (const [name, node] of nodes) {
    if (!node.parent) continue;
    const list = children.get(node.parent) ?? [];
    if (!list.includes(name)) list.push(name);
    children.set(node.parent, list);
  }

  // 成人分类及其子树整体移除
  const removed = new Set<string>();
  const markRemoved = (name: string) => {
    if (removed.has(name)) return;
    removed.add(name);
    for (const child of children.get(name) ?? []) markRemoved(child);
  };
  if (filterAdult) {
    for (const name of nodes.keys()) {
      if (isAdultContent(name)) markRemoved(name);
    }
  }

  const reachableCache = new Map<string, boolean>();
  const hasReachableRefs = (name: string): boolean => {
    if (removed.has(name)) return false;
    const cached = reachableCache.get(name);
    if (cached !== undefined) return cached;
    const node = nodes.get(name);
    let ok = Boolean(node && node.refs.length > 0);
    if (!ok) {
      for (const child of children.get(name) ?? []) {
        if (hasReachableRefs(child)) {
          ok = true;
          break;
        }
      }
    }
    reachableCache.set(name, ok);
    return ok;
  };

  const result: SourceCategoryNode[] = [];
  const emit = (name: string) => {
    const node = nodes.get(name);
    if (!node || removed.has(name) || !hasReachableRefs(name)) return;
    const keptChildren = (children.get(name) ?? []).filter(
      (child) => !removed.has(child) && hasReachableRefs(child)
    );
    result.push({
      name,
      ...(node.parent ? { parent: node.parent } : {}),
      refs: node.refs,
      children: keptChildren,
    });
    for (const child of keptChildren) emit(child);
  };

  const topLevel = [...nodes.keys()]
    .filter((name) => !nodes.get(name)?.parent && !removed.has(name))
    .sort((a, b) => {
      const pa = TOP_PRIORITY.indexOf(a);
      const pb = TOP_PRIORITY.indexOf(b);
      const va = pa === -1 ? Number.MAX_SAFE_INTEGER : pa;
      const vb = pb === -1 ? Number.MAX_SAFE_INTEGER : pb;
      if (va !== vb) return va - vb;
      return (nodes.get(a)?.order ?? 0) - (nodes.get(b)?.order ?? 0);
    });
  for (const name of topLevel) emit(name);

  return result;
}
import { NextResponse } from 'next/server';
import { guardRequest, jsonError } from '@/lib/api-guard';
import { checkUpstreamAllowed } from '@/lib/ssrf';
import { fetchUpstream, getCache, setCache } from '@/lib/fetch-utils';
import { appendQuery, mapLimit } from '@/lib/utils';
import { filterAdultResults, parseSearchList } from '@/lib/cms-parser';
import type { BrowseResponse, BrowseTarget, SearchResultItem } from '@/lib/types';

export const runtime = 'nodejs';

const MAX_TARGETS = 50;
const MAX_PAGE = 100;
const CONCURRENCY = 6;
const CACHE_TTL_MS = 60 * 1000;
const UA =
  process.env.USER_AGENT ||
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36';

interface TargetResult {
  target: BrowseTarget;
  list: SearchResultItem[];
  hasMore: boolean;
  error?: string;
}

function normalizeTargets(value: unknown): BrowseTarget[] {
  if (!Array.isArray(value)) return [];
  const out: BrowseTarget[] = [];
  for (const item of value) {
    if (!item || typeof item !== 'object') continue;
    const raw = item as Record<string, unknown>;
    const url = typeof raw.url === 'string' ? raw.url.trim().replace(/\/+$/, '') : '';
    const typeId = typeof raw.typeId === 'string' || typeof raw.typeId === 'number' ? String(raw.typeId) : '';
    if (!/^https?:\/\//.test(url) || !/^\d+$/.test(typeId)) continue;
    out.push({
      sourceKey: typeof raw.sourceKey === 'string' ? raw.sourceKey : url,
      name: typeof raw.name === 'string' ? raw.name : url,
      url,
      typeId,
    });
  }
  return out;
}

async function fetchTarget(target: BrowseTarget, page: number, filterAdult: boolean): Promise<TargetResult> {
  const cacheKey = `browse:${target.url}:${target.typeId}:${page}:${filterAdult ? 1 : 0}`;
  const cached = getCache<TargetResult>(cacheKey);
  if (cached) return cached;

  const upstream = appendQuery(target.url, { ac: 'videolist', t: target.typeId, pg: page });
  const res = await fetchUpstream(upstream, {
    timeoutMs: 8000,
    headers: { 'User-Agent': UA, Accept: 'application/json' },
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);

  const text = await res.text();
  const data = JSON.parse(text) as Record<string, unknown>;
  let list = parseSearchList(data, {
    key: target.sourceKey,
    name: target.name,
    url: target.url,
  });
  if (filterAdult) list = filterAdultResults(list, true);

  const current = Number(data.page ?? page);
  const pagecount = Number(data.pagecount);
  const hasMore =
    Number.isFinite(current) && Number.isFinite(pagecount) && pagecount > 0 && current < pagecount;

  const result: TargetResult = { target, list, hasMore };
  setCache(cacheKey, result, CACHE_TTL_MS);
  return result;
}

export async function POST(req: Request) {
  const guarded = guardRequest(req);
  if (guarded) return guarded;

  let body: { targets?: unknown; page?: unknown; filterAdult?: unknown };
  try {
    body = (await req.json()) as typeof body;
  } catch {
    return jsonError('请求格式错误', 400);
  }

  if (!Array.isArray(body.targets) || body.targets.length === 0) {
    return jsonError('请提供至少一个分类目标', 400);
  }
  if (body.targets.length > MAX_TARGETS) {
    return jsonError(`分类目标不能超过 ${MAX_TARGETS} 个`, 400);
  }
  const page = Number(body.page);
  if (!Number.isInteger(page) || page < 1 || page > MAX_PAGE) {
    return jsonError(`页码必须在 1-${MAX_PAGE} 之间`, 400);
  }
  const targets = normalizeTargets(body.targets);
  if (targets.length === 0) return jsonError('分类目标无效', 400);
  const filterAdult = body.filterAdult === true;

  const results = await mapLimit(targets, CONCURRENCY, async (target): Promise<TargetResult> => {
    const verdict = await checkUpstreamAllowed(target.url);
    if (!verdict.ok) return { target, list: [], hasMore: false, error: verdict.reason };
    try {
      return await fetchTarget(target, page, filterAdult);
    } catch (err) {
      return {
        target,
        list: [],
        hasMore: false,
        error: err instanceof Error ? err.message : '请求失败',
      };
    }
  });

  const payload: BrowseResponse = {
    list: results.flatMap((r) => r.list),
    failures: results
      .filter((r): r is TargetResult & { error: string } => Boolean(r.error))
      .map((r) => ({ sourceKey: r.target.sourceKey, error: r.error })),
    hasMore: results.some((r) => r.hasMore),
  };
  return NextResponse.json(payload);
}
import { NextResponse } from 'next/server';
import { guardRequest, jsonError } from '@/lib/api-guard';
import { checkUpstreamAllowed } from '@/lib/ssrf';
import { fetchUpstream, getCache, setCache } from '@/lib/fetch-utils';
import { appendQuery, mapLimit } from '@/lib/utils';
import { mergeSourceCategories, parseClassList, type RawSourceCategory } from '@/lib/source-categories';
import type { SourceCategoriesResponse } from '@/lib/types';

export const runtime = 'nodejs';

const CACHE_TTL_MS = 10 * 60 * 1000;
const MAX_SOURCES = 100;
const CONCURRENCY = 5;
const UA =
  process.env.USER_AGENT ||
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36';

interface SourceInput {
  key: string;
  name: string;
  url: string;
}

type SourceClassesResult =
  | { ok: true; source: SourceInput; classes: RawSourceCategory[] }
  | { ok: false; source: SourceInput; error: string };

async function fetchClasses(source: SourceInput): Promise<RawSourceCategory[]> {
  const cacheKey = `categories:${source.url}`;
  const cached = getCache<RawSourceCategory[]>(cacheKey);
  if (cached) return cached;

  const attempt = async (target: string): Promise<RawSourceCategory[] | null> => {
    const res = await fetchUpstream(target, {
      timeoutMs: 8000,
      headers: { 'User-Agent': UA, Accept: 'application/json' },
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    // 部分源把 JSON 标成 text/html：先取文本再解析，不依赖 content-type
    const text = await res.text();
    return parseClassList(JSON.parse(text));
  };

  const primary = appendQuery(source.url, { ac: 'list' });
  let firstError: unknown;
  try {
    const classes = await attempt(primary);
    if (classes) {
      setCache(cacheKey, classes, CACHE_TTL_MS);
      return classes;
    }
  } catch (err) {
    firstError = err;
  }

  if (primary !== source.url) {
    try {
      const classes = await attempt(source.url);
      if (classes) {
        setCache(cacheKey, classes, CACHE_TTL_MS);
        return classes;
      }
    } catch (err) {
      firstError = err;
    }
  }

  if (firstError instanceof Error && firstError.message.startsWith('HTTP ')) throw firstError;
  throw new Error('未返回分类列表');
}

function normalizeSources(value: unknown): SourceInput[] {
  if (!Array.isArray(value)) return [];
  const out: SourceInput[] = [];
  for (const item of value) {
    if (!item || typeof item !== 'object') continue;
    const raw = item as Record<string, unknown>;
    const url = typeof raw.url === 'string' ? raw.url.trim().replace(/\/+$/, '') : '';
    if (!/^https?:\/\//.test(url)) continue;
    const key = typeof raw.key === 'string' && raw.key ? raw.key : url;
    const name = typeof raw.name === 'string' && raw.name ? raw.name : url;
    out.push({ key, name, url });
    if (out.length >= MAX_SOURCES) break;
  }
  return out;
}

export async function POST(req: Request) {
  const guarded = guardRequest(req);
  if (guarded) return guarded;

  let body: { sources?: unknown; filterAdult?: unknown };
  try {
    body = (await req.json()) as typeof body;
  } catch {
    return jsonError('请求格式错误', 400);
  }

  const sources = normalizeSources(body.sources);
  if (sources.length === 0) return jsonError('请提供至少一个有效的点播源', 400);
  const filterAdult = body.filterAdult === true;

  const outcomes = await mapLimit(sources, CONCURRENCY, async (source): Promise<SourceClassesResult> => {
    const verdict = await checkUpstreamAllowed(source.url);
    if (!verdict.ok) return { ok: false, source, error: verdict.reason };
    try {
      return { ok: true, source, classes: await fetchClasses(source) };
    } catch (err) {
      const message = err instanceof Error ? err.message : '请求失败';
      return { ok: false, source, error: message };
    }
  });

  const inputs = outcomes
    .filter((o): o is Extract<SourceClassesResult, { ok: true }> => o.ok)
    .map((o) => ({ sourceKey: o.source.key, classes: o.classes }));
  const failures = outcomes
    .filter((o): o is Extract<SourceClassesResult, { ok: false }> => !o.ok)
    .map((o) => ({ sourceKey: o.source.key, name: o.source.name, error: o.error }));

  const payload: SourceCategoriesResponse = {
    nodes: mergeSourceCategories(inputs, filterAdult),
    failures,
    sourceCount: sources.length,
  };
  return NextResponse.json(payload);
}
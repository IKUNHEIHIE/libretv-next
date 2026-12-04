import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { POST } from './route';
import { SESSION_COOKIE, signSession } from '@/lib/auth';
import type { SourceCategoriesResponse } from '@/lib/types';

function makeRequest(body: unknown, withCookie = true): Request {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (withCookie) headers.cookie = `${SESSION_COOKIE}=${signSession().token}`;
  return new Request('https://local.test/api/categories', {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
  });
}

function cmsClasses(items: Array<Record<string, unknown>>): Response {
  return new Response(JSON.stringify({ code: 1, class: items }), {
    status: 200,
    headers: { 'content-type': 'text/html' },
  });
}

const CLASSES_A = [
  { type_id: 1, type_name: '电影片' },
  { type_id: 6, type_name: '动作片', type_pid: 1 },
  { type_id: 34, type_name: '伦理片', type_pid: 1 },
];
const CLASSES_B = [
  { type_id: 6, type_name: '动作片' },
  { type_id: 13, type_name: '大陆剧' },
];

const SOURCES = [
  { key: 'a', name: '源A', url: 'https://cms-a.example.com/api.php/provide/vod' },
  { key: 'b', name: '源B', url: 'https://cms-b.example.com/api.php/provide/vod' },
];

beforeAll(() => {
  process.env.PASSWORD = 'test-password-123';
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('POST /api/categories', () => {
  it('未登录返回 401', async () => {
    const res = await POST(makeRequest({ sources: SOURCES }, false));
    expect(res.status).toBe(401);
  });

  it('一个源成功、一个源失败时仍返回分类并记录失败源', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes('cms-a.example')) return cmsClasses(CLASSES_A);
        return new Response('server error', { status: 500 });
      })
    );
    const res = await POST(makeRequest({ sources: SOURCES, filterAdult: false }));
    expect(res.status).toBe(200);
    const data = (await res.json()) as SourceCategoriesResponse;
    expect(data.sourceCount).toBe(2);
    expect(data.failures.map((f) => f.sourceKey)).toEqual(['b']);
    expect(data.nodes.find((n) => n.name === '动作片')?.refs).toEqual([
      { sourceKey: 'a', typeId: '6' },
    ]);
  });

  it('?ac=list 没有 class 时回退原始地址再取一次', async () => {
    const fn = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('ac=list')) return new Response(JSON.stringify({ code: 1, list: [] }), { status: 200 });
      return cmsClasses(CLASSES_B);
    });
    vi.stubGlobal('fetch', fn);
    const res = await POST(
      makeRequest({ sources: [{ key: 'c', name: '源C', url: 'https://cms-c.example.com/api.php' }] })
    );
    expect(res.status).toBe(200);
    const data = (await res.json()) as SourceCategoriesResponse;
    expect(data.nodes.map((n) => n.name)).toContain('动作片');
    expect(fn).toHaveBeenCalledTimes(2);
  });

  it('响应不是 JSON 时记为该源失败，不影响其他源', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes('cms-d.example')) return new Response('<html>oops</html>', { status: 200 });
        return cmsClasses(CLASSES_B);
      })
    );
    const res = await POST(
      makeRequest({
        sources: [
          { key: 'd', name: '源D', url: 'https://cms-d.example.com/api.php/provide/vod' },
          { key: 'b2', name: '源B2', url: 'https://cms-b2.example.com/api.php/provide/vod' },
        ],
      })
    );
    const data = (await res.json()) as SourceCategoriesResponse;
    expect(data.failures.map((f) => f.sourceKey)).toEqual(['d']);
    expect(data.nodes.map((n) => n.name)).toContain('动作片');
  });

  it('filterAdult=true 时过滤成人分类', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => cmsClasses(CLASSES_A))
    );
    const res = await POST(
      makeRequest({
        sources: [{ key: 'e', name: '源E', url: 'https://cms-e.example.com/api.php/provide/vod' }],
        filterAdult: true,
      })
    );
    const data = (await res.json()) as SourceCategoriesResponse;
    expect(data.nodes.map((n) => n.name)).not.toContain('伦理片');
  });
});
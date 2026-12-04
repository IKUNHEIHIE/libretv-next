import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { POST } from './route';
import { SESSION_COOKIE, signSession } from '@/lib/auth';
import type { BrowseResponse } from '@/lib/types';

function makeRequest(body: unknown, withCookie = true): Request {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (withCookie) headers.cookie = `${SESSION_COOKIE}=${signSession().token}`;
  return new Request('https://local.test/api/browse', {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
  });
}

function vod(id: number, name: string, typeName = '动作片'): Record<string, unknown> {
  return { vod_id: id, vod_name: name, type_name: typeName };
}

function cmsPage(list: Array<Record<string, unknown>>, page = 1, pagecount?: number): Response {
  return new Response(JSON.stringify({ code: 1, page, pagecount, list }), {
    status: 200,
    headers: { 'content-type': 'text/html' },
  });
}

function target(url: string, key = 'a', typeId = '6') {
  return { sourceKey: key, name: `源${key}`, url, typeId };
}

beforeAll(() => {
  process.env.PASSWORD = 'test-password-123';
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('POST /api/browse', () => {
  it('未登录返回 401', async () => {
    const res = await POST(makeRequest({ targets: [target('https://b1.example.com/api.php')], page: 1 }, false));
    expect(res.status).toBe(401);
  });

  it('targets 超过 50 或 page 越界返回 400', async () => {
    const many = Array.from({ length: 51 }, (_, i) =>
      target(`https://many-${i}.example.com/api.php`, `m${i}`)
    );
    expect((await POST(makeRequest({ targets: many, page: 1 }))).status).toBe(400);
    expect(
      (await POST(makeRequest({ targets: [target('https://b2.example.com/api.php')], page: 0 }))).status
    ).toBe(400);
  });

  it('多源分页聚合：list 合并、hasMore 取任一源 page < pagecount', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes('b3.example')) {
          return cmsPage(Array.from({ length: 20 }, (_, i) => vod(i + 1, `A${i + 1}`)), 1, 3);
        }
        return cmsPage(Array.from({ length: 5 }, (_, i) => vod(100 + i, `B${i + 1}`)), 1, 1);
      })
    );
    const res = await POST(
      makeRequest({
        targets: [target('https://b3.example.com/api.php', 'a'), target('https://b4.example.com/api.php', 'b')],
        page: 1,
      })
    );
    expect(res.status).toBe(200);
    const data = (await res.json()) as BrowseResponse;
    expect(data.list).toHaveLength(25);
    expect(data.hasMore).toBe(true);
    expect(data.list[0]).toMatchObject({ sourceKey: 'a', name: 'A1' });
  });

  it('pagecount 缺失时视为没有下一页', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => cmsPage([vod(1, '测试')]))
    );
    const res = await POST(
      makeRequest({ targets: [target('https://b5.example.com/api.php')], page: 1 })
    );
    const data = (await res.json()) as BrowseResponse;
    expect(data.hasMore).toBe(false);
  });

  it('filterAdult=true 时过滤成人分类结果', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        cmsPage([vod(1, '正常影片'), vod(2, '成人影片', '伦理片')], 1, 1)
      )
    );
    const res = await POST(
      makeRequest({
        targets: [target('https://b6.example.com/api.php')],
        page: 1,
        filterAdult: true,
      })
    );
    const data = (await res.json()) as BrowseResponse;
    expect(data.list.map((i) => i.name)).toEqual(['正常影片']);
  });

  it('单个源失败不影响其他源', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes('b7.example')) return new Response('server error', { status: 500 });
        return cmsPage([vod(1, '正常影片')], 1, 1);
      })
    );
    const res = await POST(
      makeRequest({
        targets: [target('https://b7.example.com/api.php', 'x'), target('https://b8.example.com/api.php', 'y')],
        page: 1,
      })
    );
    const data = (await res.json()) as BrowseResponse;
    expect(data.list).toHaveLength(1);
    expect(data.failures.map((f) => f.sourceKey)).toEqual(['x']);
  });
});
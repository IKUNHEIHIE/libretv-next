# 首页分类改用采集源动态分类 — 实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 删除豆瓣/Bangumi/热榜首页推荐，改为由已勾选采集源动态聚合分类，并支持按分类跨源浏览。

**Architecture:** 新增服务端 `/api/categories`（拉取各源 `class` 并合并）与 `/api/browse`（按 `type_id` 分页拉取影片）；首页用 `SourceCategorySection` 替换 `RecommendSection`，复用现有 `aggregateResults`/`AggregatedCard`/`DetailModal`。分类聚合逻辑做成纯函数并单测。

**Tech Stack:** Next.js 15 App Router、React 19、TypeScript、Zustand、TanStack Query v5、Vitest。

**Spec:** `docs/superpowers/specs/2026-12-05-source-categories-design.md`

> 注意：当前目录不是 git 仓库，计划中的“提交”以“跑测试检查点”代替；除非用户明确要求，不执行 `git init`。

## Global Constraints

- 所有上游请求在服务端发起；新接口必须 `guardRequest` 鉴权并 `checkUpstreamAllowed` 做 SSRF 校验。
- 分类拉取：优先 `${url}?ac=list`，无 `class` 回退原始 `url`；文本转 JSON，不依赖 content-type。
- 浏览：`${url}?ac=videolist&t=<typeId>&pg=<page>`，每页 20 条；`hasMore = 任一目标 page < pagecount`，`pagecount` 缺失视为无下一页。
- 只有“在自身源里没有子类”的分类条目才作为浏览目标；父名冲突取第一个非空值；过滤后无任何 refs 的节点剪掉。
- 同义词表初版：电影片→电影、连续剧→电视剧、综艺片→综艺、动漫片→动漫、体育赛事→体育、大陆剧→国产剧、港澳剧→香港剧、韩剧→韩国剧、日剧→日本剧、泰剧→泰国剧、台剧→台湾剧、中国动漫→国产动漫、日本动漫→日韩动漫、纪录片→记录片、影视解说→电影解说。
- 数量上限：`/api/categories` sources ≤ 100，并发 5；`/api/browse` targets ≤ 50，并发 6，page 1~100。
- 缓存：分类 10 分钟；浏览 60 秒；失败不缓存或短缓存。
- 成人过滤：开启时用 `isAdultContent` 过滤分类名，用 `filterAdultResults` 过滤结果。
- 删除范围：首页推荐 UI、设置项、store 字段、`/api/douban`、`/api/bangumi`、`/api/hot-list`、相关 lib/测试、`DEFAULT_RECOMMEND_SOURCE`/`60S_API_BASE`/`FALLBACK_CORS_PROXY`，不留死代码。
- 分类不写入 localStorage；仅服务端内存缓存 + React Query 缓存。

## Review Focus

1. 源没有 `class` 或返回非 JSON：其他源分类仍要显示，失败源只进提示（Task 2 测试）。
2. `pagecount` 缺失或源重复返回同一页：滚动不能无限触发（Task 3/4 测试）。
3. 父级分类几乎无内容：不能把父级 type_id 当浏览目标，避免点开空白（Task 1 测试）。
4. 成人分类过滤开关切换：分类隐藏/显示，当前选中项失效要回退（Task 1 测试 + Task 5 手工验收）。
5. 多个源用同义词命名同一分类（国产剧/大陆剧）：合并成一个，且卡片能切换源（Task 1 测试 + Task 5 手工验收）。

---

### Task 1: 分类聚合纯函数与类型

**Files:**
- Modify: `src/lib/types.ts`（新增类型；本任务不删除旧类型）
- Modify: `src/lib/utils.ts`（新增 `appendQuery`）
- Create: `src/lib/source-categories.ts`
- Create: `src/lib/source-categories.test.ts`
- Modify: `src/lib/utils.test.ts`

**Interfaces:**
- Produces:
  - `type RawSourceCategory = { type_id: string | number; type_name: string; type_pid?: string | number | null }`
  - `type SourceCategoryInput = { sourceKey: string; classes: RawSourceCategory[] }`
  - `normalizeCategoryName(name: string): string`
  - `parseClassList(data: unknown): RawSourceCategory[] | null`
  - `mergeSourceCategories(inputs: SourceCategoryInput[], filterAdult: boolean): SourceCategoryNode[]`
  - `appendQuery(url: string, params: Record<string, string | number>): string`
  - Types `SourceCategoryRef`、`SourceCategoryNode`、`SourceCategoriesResponse`、`BrowseTarget`、`BrowseResponse` 与 spec 5.1 一致；`BrowseTarget = { sourceKey: string; name: string; url: string; typeId: string }`。

- [ ] **Step 1: 写失败测试 `src/lib/source-categories.test.ts`**

覆盖：
- 同义词合并：`大陆剧` 与 `国产剧` 只产生一个节点，refs 含两个源。
- 父级挂载：`动作片` 的 parent 为 `电影`；`电影片`/`电影` 合并为 `电影`。
- 叶子规则：同一源里 `电影`(id=1) 有子类，其 refs 不包含 `{sourceKey:'a',typeId:'1'}`。
- 短剧例外：源 a 的 `短剧`(46) 是叶子、源 b 的 `短剧`(31) 有子类 → 节点 `短剧` 同时有 refs(`a:46`) 和 children。
- 剪枝：父节点下所有子节点都被成人过滤 → 父节点不返回。
- 成人过滤：`filterAdult=true` 时 `伦理片`、`擦边短剧` 不出现。
- 父名冲突与防环：两个源父名不同取第一个非空；父名等于自身时不挂载。
- `normalizeCategoryName(' 国产剧 ') === '国产剧'`（去空白）。
- `parseClassList`：合法数组返回；`null`/缺 `class` 返回 `null`。

- [ ] **Step 2: 跑测试确认失败**

Run: `npx vitest run src/lib/source-categories.test.ts`
Expected: FAIL，模块/函数不存在。

- [ ] **Step 3: 实现类型与 `source-categories.ts`**

实现要点：每个源先建 `typeId → class` 映射并标记“有子类”；叶子才写 refs；按规范化名合并；父名挂载并去重；防环；按固定优先级排序（电影、电视剧、综艺、动漫、体育、短剧、电影解说、AI漫剧，其余首次出现顺序）；过滤成人；递归剪枝。`appendQuery` 在 `utils.ts` 中实现：已含 `?` 用 `&`，已存在同名参数不覆盖。

- [ ] **Step 4: 跑测试确认通过**

Run: `npx vitest run src/lib/source-categories.test.ts src/lib/utils.test.ts`
Expected: PASS。

---

### Task 2: `/api/categories`

**Files:**
- Create: `src/app/api/categories/route.ts`
- Create: `src/app/api/categories/route.test.ts`

**Interfaces:**
- Consumes: `parseClassList`、`mergeSourceCategories`、`appendQuery`、`guardRequest`、`checkUpstreamAllowed`、`fetchUpstream`、`getCache/setCache`。
- Produces: `POST` handler，返回 `SourceCategoriesResponse`。

- [ ] **Step 1: 写失败测试（按 `src/app/api/search/route.test.ts` 的 mock 方式）**

覆盖：
- 无 cookie → 401。
- 两个源：a 返回 `class`，b 返回 500 → 200，`nodes` 非空，`failures` 含 b；a 的分类存在。
- 只请求 `${url}?ac=list`；若 `?ac=list` 无 `class`，回退原始 URL 再试一次（mock 计数断言）。
- 返回非 JSON / `class` 缺失 → 记 failure，不影响其他源。
- `filterAdult=true` 时 `nodes` 不含 `伦理片`。

- [ ] **Step 2: 跑测试确认失败**

Run: `npx vitest run src/app/api/categories/route.test.ts`
Expected: FAIL。

- [ ] **Step 3: 实现 route**

`runtime = 'nodejs'`；校验 body（sources 数组、≤100、http(s)）；并发上限 5 拉取；缓存原始 class 10 分钟；合并后返回。

- [ ] **Step 4: 跑测试确认通过**

Run: `npx vitest run src/app/api/categories/route.test.ts`
Expected: PASS。

---

### Task 3: `/api/browse`

**Files:**
- Create: `src/app/api/browse/route.ts`
- Create: `src/app/api/browse/route.test.ts`

**Interfaces:**
- Consumes: `appendQuery`、`guardRequest`、`checkUpstreamAllowed`、`fetchUpstream`、`parseSearchList`、`filterAdultResults`、`getCache/setCache`。
- Produces: `POST` handler，返回 `BrowseResponse`。

- [ ] **Step 1: 写失败测试**

覆盖：
- 无 cookie → 401；targets 超过 50 → 400；page=0 → 400。
- 两个目标：a 返回 20 条 `pagecount=3`，b 返回 5 条 `pagecount=1` → 200，`list.length=25`，`hasMore=true`。
- 响应缺 `pagecount` → `hasMore=false`。
- `filterAdult=true` 时 `type_name=伦理片` 的条目被过滤。
- b 返回 500 → `failures` 含 b，a 的结果仍在。

- [ ] **Step 2: 跑测试确认失败**

Run: `npx vitest run src/app/api/browse/route.test.ts`
Expected: FAIL。

- [ ] **Step 3: 实现 route**

`runtime = 'nodejs'`；校验 targets ≤50、page 1~100、typeId 为数字字符串；并发上限 6；每 target 结果缓存 60 秒；`hasMore` 聚合。

- [ ] **Step 4: 跑测试确认通过**

Run: `npx vitest run src/app/api/browse/route.test.ts`
Expected: PASS。

---

### Task 4: 客户端 API 与分页停止规则

**Files:**
- Modify: `src/lib/client-api.ts`
- Create: `src/lib/browse-pages.ts`
- Create: `src/lib/browse-pages.test.ts`

**Interfaces:**
- Produces:
  - `api.sourceCategories(sources: SourceConfig[], filterAdult: boolean, signal?: AbortSignal): Promise<SourceCategoriesResponse>`
  - `api.browse(targets: BrowseTarget[], page: number, filterAdult: boolean, signal?: AbortSignal): Promise<BrowseResponse>`
  - `dedupeAcrossPages(pages: BrowseResponse[]): SearchResultItem[]`（按 `sourceKey + vodId` 去重）
  - `nextBrowsePageParam(lastPage: BrowseResponse, allPages: BrowseResponse[]): number | undefined`（`hasMore=false`、本页去重后无新增、或 `allPages.length >= 100` 时返回 `undefined`）

- [ ] **Step 1: 写失败测试 `browse-pages.test.ts`**

覆盖：跨页去重；重复页无新增时停止；`hasMore=false` 停止；100 页上限停止；正常下一页返回 `page+1`。

- [ ] **Step 2: 跑测试确认失败**

Run: `npx vitest run src/lib/browse-pages.test.ts`
Expected: FAIL。

- [ ] **Step 3: 实现 `browse-pages.ts` 与 `client-api.ts` 两个方法**

`request` 复用现有封装；`categories`/`browse` 使用 POST JSON。

- [ ] **Step 4: 跑测试确认通过**

Run: `npx vitest run src/lib/browse-pages.test.ts`
Expected: PASS。

---

### Task 5: 首页分类区与页面接线

**Files:**
- Create: `src/components/source-category-section.tsx`
- Modify: `src/app/page.tsx`（替换 `RecommendSection` 引用）

**Interfaces:**
- Consumes: `api.sourceCategories`、`api.browse`、`aggregateResults`、`AggregatedCard`、`dedupeAcrossPages`、`nextBrowsePageParam`。
- Produces: `SourceCategorySection({ sources, onOpen }: { sources: SourceConfig[]; onOpen: (item: SearchResultItem) => void })`。

- [ ] **Step 1: 实现组件**

- 一级标签 + 二级胶囊 + 网格；选中项回退；「全部」胶囊规则；refs>50 提示；分类/浏览失败提示；空状态；骨架；IntersectionObserver 触底 + 手动“加载更多”；搜索页隐藏由 page.tsx 控制。
- 组件内用 `useAppStore((s) => s.yellowFilter)`。

- [ ] **Step 2: 接入 `page.tsx`**

把 `<RecommendSection ... />` 换成 `<SourceCategorySection sources={selectedSources} onOpen={(item) => setDetailItem(item)} />`；删除 `RecommendSection` 导入。

- [ ] **Step 3: 类型检查**

Run: `npm run typecheck`
Expected: PASS（若 Task 6/7 尚未删除旧代码，此处不应报错）。

- [ ] **Step 4: 手工冒烟（开发服务器）**

Run: `PASSWORD=dev-password npm run dev`
用 guangsu + lzzy 两个源验证：分类出现、同名合并、切换标签、滚动加载、详情可打开、成人过滤生效。

---

### Task 6: 删除推荐相关的 UI / 设置 / 状态 / 接口字段

**Files:**
- Modify: `src/components/source-manager.tsx`
- Modify: `src/lib/store.ts`、`src/lib/store.test.ts`
- Modify: `src/lib/subscription-sync.ts`、`src/lib/subscription-sync.test.ts`
- Modify: `src/app/api/status/route.ts`
- Modify: `src/lib/types.ts`（删除 `AuthStatusResponse.defaultRecommendSource`）

- [ ] **Step 1: 删除 HomePanel 中的推荐项与自定义栏目编辑器**

移除「首页推荐」开关、「推荐数据源」下拉、`DoubanCategoryEditor`、`DOUBAN_TYPE_OPTIONS`、`MAX_DOUBAN_CATEGORIES` 与相关 import；保留「成人内容过滤」。

- [ ] **Step 2: 删除 store 字段与逻辑**

删除 `doubanEnabled`、`recommendSource`、`recommendSourceTouched`、`doubanCategories` 的声明、默认值、`updateSettings` 分支、`partialize` 字段、迁移逻辑；同步删改 `store.test.ts`。

- [ ] **Step 3: 删除默认推荐源下发逻辑**

`subscription-sync.ts` 移除 `DEFAULT_RECOMMEND_SOURCE` 应用段；同步删改测试。`status` route 与类型移除字段。

- [ ] **Step 4: 跑相关测试与类型检查**

Run: `npx vitest run src/lib/store.test.ts src/lib/subscription-sync.test.ts && npm run typecheck`
Expected: PASS。

---

### Task 7: 删除推荐后端与豆瓣专属图片逻辑

**Files:**
- Delete: `src/components/douban-section.tsx`
- Delete: `src/app/api/douban/`、`src/app/api/bangumi/`、`src/app/api/hot-list/`
- Delete: `src/lib/douban.ts`、`douban-weekly.ts`、`douban-categories.ts`、`bangumi.ts`、`recommendation-pages.ts`、`env-recommend-source.ts` 及对应 `.test.ts`
- Modify: `src/components/video-card.tsx`（删 `DoubanCard`）
- Modify: `src/lib/client-api.ts`（删 douban/bangumiCalendar/hotList）
- Modify: `src/lib/types.ts`（删 `DoubanItem`、`DoubanResponse`、`Bangumi*`）
- Modify: `src/lib/proxy-handlers.ts`、`src/lib/utils.ts` 及测试（删豆瓣图片白名单/镜像分支）
- Modify: `README.md`、`.env.example`、`docker-compose.yml`

- [ ] **Step 1: 删除文件与引用**

按清单删除；用 `grep -rli "douban\|bangumi\|hot-list\|recommendSource\|60S_API_BASE\|FALLBACK_CORS_PROXY" src README.md .env.example docker-compose.yml` 复核到 0（允许保留无关注释则一并清理）。

- [ ] **Step 2: 清理图片代理中的豆瓣专属逻辑**

移除 `isDoubanHost` 及未登录图片白名单分支、`buildImageCandidates` 的 doubanio 镜像候选；更新 `utils.test.ts`/`proxy` 相关测试；未登录代理一律要求登录。

- [ ] **Step 3: 更新文档与环境变量**

README 删除“首页推荐”特性、相关环境变量行与推荐 wiki 链接；`.env.example`、`docker-compose.yml` 删除对应项。

- [ ] **Step 4: 跑全量检查**

Run: `npm test && npm run typecheck && npm run lint`
Expected: 全部通过。

---

### Task 8: 端到端验收

**Files:** 无（验证）

- [ ] **Step 1: 启动开发服务器**

Run: `PASSWORD=dev-password npm run dev`

- [ ] **Step 2: 按 spec 第 8 节逐项验收**

两个源：`https://lzzyapi.com/api.php/provide/vod/`、`https://api.guangsuapi.com/api.php/provide/vod/josn`。确认：分类自动出现、同名/同义词合并、短剧“全部”可翻、跨源切换、成人过滤、取消勾选后分类消失、错误源降级提示。

- [ ] **Step 3: 汇报**

记录实际结果与残余风险（源站限流、分类命名差异、`/api/browse` 对 pagecount 的信任）。
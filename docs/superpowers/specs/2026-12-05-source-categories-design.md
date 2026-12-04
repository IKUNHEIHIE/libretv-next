# 首页分类改为采集源动态分类 — 设计文档

- 日期：2026-12-05
- 状态：待确认
- 项目：LibreTV 2.24.1（Next.js 15 + React 19 + Zustand）

## 1. 意图与目标

删除首页现有的豆瓣 / Bangumi / 影视热榜三套推荐栏目及其设置入口，改为由用户已添加（且勾选）的采集源动态提供分类：

- 采集源返回 `class` 分类列表，服务端拉取并聚合；
- 同名分类合并（另加一张常见同义词映射表），不同名的新分类自动追加；
- 首页展示合并后的分类，点分类即可浏览该分类下的影片，点影片进入现有详情弹窗与播放页；
- 多个源都有同一分类时，该分类下的结果跨源合并（同名影片聚合为一张卡片，沿用现有逻辑）。

这样做是因为：站点的真实内容来自采集源，而豆瓣等推荐源与可播放内容没有对应关系；用户想要的分类应当反映自己添加的源。

## 2. 已确认的决策

| 决策点 | 选择 | 说明 |
| --- | --- | --- |
| 首页形态 | 分类胶囊 + 海报网格 | 顶部一级分类标签，下面二级分类胶囊；选中后下方是海报网格，滚动加载。复用现有推荐区的视觉结构。 |
| 同名合并 | 同名合并 + 内置同义词表 | 国产剧=大陆剧、香港剧=港澳剧、韩国剧=韩剧等；映射表写在代码常量里，后续可扩展。 |
| 删除范围 | 一并删除 | 首页入口、设置项、store 字段、`/api/douban`、`/api/bangumi`、`/api/hot-list`、相关 lib/测试、`DEFAULT_RECOMMEND_SOURCE` 等全部移除，不留死代码。 |

被否决的方案：

- 多行横滑栏目：首屏请求量 = 分类数 × 源数，几十个分类时页面过长，需要处处懒加载。
- 独立分类页：首页最轻，但浏览分类必须多一次跳转，返回后重新选择。
- 只按完全同名合并：实测两个源只有约 20 个分类同名，会出现「国产剧」与「大陆剧」并列，体验差。
- 设置里手动合并分类：功能更完整但需要新增设置界面、存储与迁移，工作量与本需求不匹配。

## 3. 目标 / 非目标 / 反目标

**目标**

- 添加/勾选采集源后，其分类自动出现在首页；删除/取消勾选源后，仅由它提供的分类消失。
- 分类浏览可播放：海报 → 详情 → 播放，流程与搜索结果一致。
- 分类聚合失败可降级：单个源取分类失败不影响其他源。
- 成人内容过滤继续生效（隐藏「伦理片」「擦边短剧」等分类及结果）。

**非目标**

- 不做分类的手动增删改、排序、别名管理界面。
- 不改动搜索、直播、播放器、源管理的主体逻辑。
- 不把分类列表持久化到 localStorage；以服务端缓存 + React Query 缓存为准。

**反目标**

- 保留豆瓣/Bangumi 的死代码或隐藏开关。
- 每次首页加载都对每个源打多次请求。
- 在浏览器端直接请求采集源（跨域 + 暴露用户 IP）。

## 4. 事实与约束（已实测）

- 两个源（lzzy `?ac=list` 根地址、guangsu `/josn`）都在根响应里返回 `class` 数组：
  - 字段：`type_id`、`type_name`、`type_pid`（父分类 id，可能为空）。
  - lzzy 40 类，guangsu 44 类；按名字合并且加同义词后为 6 个主分类（电影/电视剧/综艺/动漫/体育/短剧）加若干独立分类。
- 父级分类基本没有直属影片（两个源的电影/电视剧/综艺/动漫父级只有 0~4 条）；实际内容都在叶子分类。因此**只有「在自身源里没有子类」的分类才作为浏览目标**（叶子规则）。
  - 例外处理：lzzy 的「短剧」是叶子（2.6 万条），guangsu 的「短剧」是父级。合并后「短剧」是标签页且带子分类，此时额外显示一个「全部」胶囊，使用 lzzy 的叶子 type_id。
- 分类浏览接口：`?ac=videolist&t=<type_id>&pg=<page>`，每页 20 条，响应含 `page`/`pagecount`/`total`。
- guangsu 响应的 `Content-Type` 写成 `text/html`，但 body 是 JSON；解析时先取文本再 `JSON.parse`，不要依赖 `res.json()` 对 content-type 的判断（Node 的 `res.json()` 本身会解析文本，但显式处理更稳）。
- 采集源地址由用户填写，必须在服务端请求前过 SSRF 校验（`checkUpstreamAllowed`），并加登录校验（`guardRequest`），与现有搜索/详情一致。
- 源列表存在浏览器 localStorage（Zustand persist），因此分类拉取必须以「源数组」作为请求参数发给服务端，服务端不持久化用户源。
- 新增源默认勾选（`addCustomApi` 中 `selectable` 为真时写入 `selectedKeys`），所以「添加源 → 分类出现」可以通过「勾选源集合变化触发分类查询」自然实现。
- 现有 `aggregateResults` / `AggregatedCard` / `DetailModal` 可直接复用。
- 现有 `isAdultContent` / `filterAdultResults` 的分类关键词表可复用。

## 5. 详细设计

### 5.1 数据模型（`src/lib/types.ts`）

```ts
/** 某分类在某个源里的浏览目标（type_id） */
export interface SourceCategoryRef {
  sourceKey: string;
  typeId: string;
}

export interface SourceCategoryNode {
  /** 规范化后的展示名，如「国产剧」 */
  name: string;
  /** 规范化后的父分类名；顶级分类为空 */
  parent?: string;
  /** 可浏览的叶子目标（只收自身源里没有子类的分类） */
  refs: SourceCategoryRef[];
  /** 子分类名（按展示顺序） */
  children: string[];
}

export interface SourceCategoriesResponse {
  nodes: SourceCategoryNode[];
  failures: { sourceKey: string; name: string; error: string }[];
  /** 参与聚合的源数量，用于前端提示 */
  sourceCount: number;
}

export interface BrowseResponse {
  list: SearchResultItem[];
  failures: { sourceKey: string; error: string }[];
  /** 是否还有下一页（任一源 page < pagecount） */
  hasMore: boolean;
}
```

删除 `DoubanItem`、`DoubanResponse`、`BangumiCalendarDay`、`BangumiCalendarResponse` 及 `AuthStatusResponse.defaultRecommendSource`。

### 5.2 分类聚合纯函数（新增 `src/lib/source-categories.ts`）

输入：每个源原始的 `class[]`（同源内可判断父子与叶子）+ 源 key。输出：合并后的节点列表。

同义词表（初版，写在常量里；未列出的名字原样保留）：

```
电影片/电影 → 电影
连续剧/电视剧 → 电视剧
综艺片/综艺 → 综艺
动漫片/动漫 → 动漫
体育/体育赛事 → 体育
大陆剧 → 国产剧
港澳剧 → 香港剧
韩剧 → 韩国剧
日剧 → 日本剧
泰剧 → 泰国剧
台剧 → 台湾剧
中国动漫 → 国产动漫
日本动漫 → 日韩动漫
纪录片 → 记录片
影视解说 → 电影解说
```

算法：

1. 对每个源，先建 `typeId → class` 映射，标记哪些 type_id 有子类。
2. 对每个 class：`name = alias(type_name)`；`parent = type_pid ? alias(父类名) : undefined`。
3. 只有叶子（本源内无子类）的条目写入节点的 `refs`，按 `sourceKey + typeId` 去重。
4. 节点按规范化名合并；父名取第一个非空值（父名冲突时以先出现者为准）；父节点即使没在 class 列表里出现也创建占位。
5. 子节点挂到父节点 `children`，去重，保持首次出现顺序。
6. 防环：父名等于自身或形成环时丢弃 parent，降级为顶级。
7. 顶层排序：固定的主分类优先级（电影、电视剧、综艺、动漫、体育、短剧、电影解说、AI漫剧），其余按首次出现顺序。
8. `filterAdult=true` 时，用 `isAdultContent(name)` 过滤掉节点及其子分类（与设置里的「成人内容过滤」一致）。
9. 剪枝：过滤后递归删除「自身无 refs 且所有子节点都无 refs」的节点；空的 `children` 一并移除，避免出现点了没内容的胶囊或标签。

UI 取数规则：

- 一级标签 = 无 parent 的节点。
- 二级胶囊 = 父节点的 children。
- 选中节点有 children 且自身有 refs 时，胶囊最前面加「全部」（对应节点自身 refs），例如「短剧」。
- 选中节点只有 refs、没有 children 时（如「AI漫剧」），直接浏览 refs。
- 节点有 children 但自身无 refs 时，默认选中第一个子分类。
- 已剪枝的空节点不渲染；分类整体为空时显示空状态引导。
- 单个分类的 refs 超过 50 时，按源顺序取前 50 个参与浏览，并提示「部分源未参与此分类」。

### 5.3 服务端接口

#### `POST /api/categories`

请求：

```json
{
  "sources": [{ "key": "custom_0", "name": "示例源", "url": "https://example.com/api.php/provide/vod" }],
  "filterAdult": true
}
```

处理：

1. `guardRequest` 鉴权；参数校验（数组、上限 100、地址为 http(s)）。
2. 每个源独立处理：`checkUpstreamAllowed` → 取分类（见下）→ 读取 `class`。
   - 取分类地址：优先 `${url}?ac=list`（源码地址已带查询参数时用 `&` 拼接，已带 `ac=` 则不重复追加）；若无 `class`，回退请求原始 `url` 一次。两者都没有 `class` 或格式非法 → 记为该源失败（不拖垮整体）。
   - `fetchUpstream(..., { timeoutMs: 8000, headers: UA + Accept: application/json })`，取文本后 `JSON.parse`（不依赖 content-type）。
   - 成功结果按 URL 做内存缓存 10 分钟（缓存原始 class 列表）；失败不缓存或短缓存 30 秒。
   - 并发上限 5，单源失败只记入 `failures`。
   - 不做内置分类兜底：拿不到分类的源只显示在失败提示里，仍可正常参与搜索。
3. 调 `mergeSourceCategories` 聚合；按 `filterAdult` 过滤。
4. 返回 `SourceCategoriesResponse`。

#### `POST /api/browse`

请求：

```json
{
  "targets": [{ "sourceKey": "custom_0", "name": "示例源", "url": "https://example.com/api.php/provide/vod", "typeId": "6" }],
  "page": 1,
  "filterAdult": true
}
```

处理：

1. 鉴权与参数校验（targets ≤ 50，page 1~100）。
2. 每个 target：SSRF 校验 → 请求 `${url}?ac=videolist&t=${typeId}&pg=${page}` → 文本转 JSON → `parseSearchList(data, source)`；`filterAdult` 时用 `filterAdultResults` 过滤。
3. 读取原始 `page` / `pagecount`；`hasMore = 任一 target 的 page < pagecount`。`pagecount` 缺失或非正数时视为没有下一页；`list` 缺失视为空页。
4. 响应按 URL + typeId + page + filterAdult 缓存 60 秒。
5. 单源失败只记 `failures`，其他源结果照常返回。
6. 并发上限 6，单源超时 8 秒。

两个接口都 `export const runtime = 'nodejs'`，与现有搜索/详情一致。

### 5.4 客户端 API（`src/lib/client-api.ts`）

新增：

```ts
categories: (sources, filterAdult, signal) => request<SourceCategoriesResponse>('/api/categories', {...})
browse: (targets, page, filterAdult, signal) => request<BrowseResponse>('/api/browse', {...})
```

删除 `douban`、`bangumiCalendar`、`hotList` 方法。

### 5.5 首页组件（新增 `src/components/source-category-section.tsx`，替换 `douban-section.tsx`）

- 由 `page.tsx` 传入当前的 `selectedSources`（已过滤停用源、订阅停用源，与搜索一致）和 `onOpen` 回调。
- `useQuery(['source-categories', keys, yellowFilter])`，`staleTime` 10 分钟；源集合变化自动重新取。
- 分类加载中：胶囊骨架 + 网格骨架；失败：提示 + 重试。
- 无源/未勾选：沿用现有引导文案「添加并勾选点播源后，这里会自动出现分类」。
- 选中状态（当前一级标签 / 二级胶囊）保存在组件 state；分类列表变化后若当前项不存在，回退到第一项。
- `useInfiniteQuery` 调 `api.browse`，`initialPageParam: 1`，`hasMore` 来自服务端；IntersectionObserver 触底自动加载（`rootMargin: 600px`），同时保留「加载更多」按钮兜底。
- 停止条件（任一满足即停）：服务端 `hasMore=false`；某页去重后没有新增条目（按 `sourceKey + vodId` 跨页去重）；已加载页数达到 100。
- 结果用 `aggregateResults` 合并同名影片，`AggregatedCard` 渲染；`sources` 传当前选中的源列表，保证换源可用。
- 成人过滤开启时，服务端已过滤分类和结果；前端无需重复过滤，但要处理当前选中项消失的回退。
- 有搜索词时（`?s=`）整块不渲染，与现在一致。
- 复用现有网格样式（`grid-cols-3 sm:4 md:6 lg:8`）、骨架和空状态。

### 5.6 设置与状态清理

- `source-manager.tsx` 的 `HomePanel`：删除「首页推荐」开关、「推荐数据源」下拉、自定义栏目编辑器及其常量/组件；保留「成人内容过滤」。
- `store.ts`：删除 `doubanEnabled`、`recommendSource`、`recommendSourceTouched`、`doubanCategories` 及 `updateSettings` 中的相关分支、`partialize` 字段、版本迁移里的相关逻辑。持久化快照里残留的旧字段在下一次写入时自然消失（无需专门迁移，但 rehydrate 后不得参与任何逻辑）。
- `subscription-sync.ts`：删除 `DEFAULT_RECOMMEND_SOURCE` 的应用逻辑。
- `/api/status` 与 `AuthStatusResponse`：删除 `defaultRecommendSource`。
- 环境变量与文档：删除 `DEFAULT_RECOMMEND_SOURCE`、`60S_API_BASE`、`FALLBACK_CORS_PROXY`（分别用于推荐数据源与榜单/豆瓣降级），同步更新 `.env.example`、`README.md`、`docker-compose.yml` 注释。

### 5.7 删除清单

- 组件：`src/components/douban-section.tsx`；`video-card.tsx` 中的 `DoubanCard`。
- API 路由：`src/app/api/douban/route.ts`、`src/app/api/bangumi/calendar/route.ts`、`src/app/api/hot-list/route.ts`。
- lib：`douban.ts`、`douban-weekly.ts`、`douban-categories.ts`、`bangumi.ts`、`recommendation-pages.ts`、`env-recommend-source.ts`，以及对应 `.test.ts`。
- 与豆瓣图片相关的专属逻辑：`proxy-handlers.ts` 中「未登录会话放行豆瓣图片域名」的白名单分支、`utils.ts` 中 `buildImageCandidates` 的 doubanio 镜像分支（收藏源封面不使用该镜像），同步更新测试。
- 类型：`DoubanItem`、`DoubanResponse`、`Bangumi*`、`AuthStatusResponse.defaultRecommendSource`。
- 设置/状态/环境变量：见 5.6。

删除前用 `grep -ri "douban\|bangumi\|hot-list\|recommendSource"` 复核，避免漏掉引用。

## 6. 错误处理与降级

- 分类接口：某个源超时/返回非 JSON/无 class → 该源记入 `failures`，其他源正常展示；首页显示「N 个源分类获取失败」的轻提示，不阻塞。
- 浏览接口：某源失败 → 展示其他源结果 + 失败提示；全部失败 → 空状态 + 重试。
- 采集源分页异常（重复返回同一页或空页）→ `hasMore` 以 `pagecount` 为准；前端按「去重后无新增条目」自动停止，最多 100 页，不会无限触发。
- 分类更新后原选中项消失 → 自动回退到第一个可用项，不显示空白。

## 7. 性能

- 首页只发「每个选中源 1 次」分类请求，服务端缓存 10 分钟；源数量多时并发上限 5。
- 分类浏览只请求当前分类，每源 1 页（20 条），滚动再取下一页；服务端缓存 60 秒。
- 首屏不预取其他分类，避免 N×M 请求。

## 8. 测试与验收

自动化：

- 新增 `source-categories.test.ts`：同义词合并、父子挂载、叶子规则（父级 type_id 不进 refs）、父名冲突、防环、成人过滤、排序稳定性、refs 去重。
- 新增 browse 解析测试：`page/pagecount → hasMore`、无效数据、成人结果过滤。
- 路由级测试（mock fetch）：一个源成功 + 一个源失败时仍返回分类；SSRF 拒绝；未登录 401。
- 删除相关测试文件；`npm test`、`npm run typecheck`、`npm run lint` 全绿。

手工验收（用两个源 lzzy + guangsu）：

1. 添加 guangsu 源（`https://api.guangsuapi.com/api.php/provide/vod/josn`）后，首页自动出现其分类。
2. 同时添加 lzzy 源，确认「动作片」「短剧」等同名分类只出现一次；「国产剧/大陆剧」合并为一个；「短剧」下能看到 guangsu 的子类，同时「全部」能翻到 lzzy 的短剧。
3. 切换一级标签/二级胶囊，网格内容随分类变化；滚动加载第二页。
4. 点海报打开详情弹窗，能选源并进入播放页。
5. 开启成人内容过滤，「伦理片」「擦边短剧」不出现；关闭后出现。
6. 取消勾选一个源，其独有分类消失；重新勾选后恢复。
7. 断网/错误源：页面仍可用，失败提示可见。

## 9. 留给实现者的决定

- 一级分类固定优先级之外的兜底顺序（按首次出现即可）。
- 同义词表是否补充更多别名（按实际接入的源逐步扩；初版见 5.2）。
- 剪枝/去重的具体实现细节（纯函数内部，不影响接口）。
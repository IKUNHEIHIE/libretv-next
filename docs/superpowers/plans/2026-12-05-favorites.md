# 影片收藏 — 实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 为详情弹窗、播放页和顶部抽屉增加本地影片收藏。

**Architecture:** IndexedDB 新增 `favorites` 表（Dexie v4）；详情/播放页共用 `FavoriteButton`；顶部 `FavoritePanel` 复用观看历史的抽屉模式；纯函数放 `src/lib/favorites.ts` 并单测。

**Tech Stack:** Next.js 15、React 19、TypeScript、Dexie、dexie-react-hooks、Vitest。

**Spec:** `docs/superpowers/specs/2026-12-05-favorites-design.md`

## Global Constraints

- 收藏只存本机 IndexedDB，不走服务端/账号同步。
- 主键 `${sourceKey}_${vodId}`；同一源同一片一条；不设条数上限。
- 收藏项记录收藏时集数：详情弹窗 = 0，播放页 = 当前集。
- 收藏列表按 `timestamp` 倒序；单条删除可撤销；清空需确认。
- 打开收藏项用 `buildWatchUrl`，携带 `sourceUrl` 兜底；不存全集 URL。
- 所有界面文案中文、简洁，不泄露内部字段/实现细节。

## Review Focus

1. 源被删除后收藏仍在：用保存的 `sourceUrl` 打开播放页，失败要有明确提示（Task 1/4 手工 E2E）。
2. 同一片不同源：两条收藏互不覆盖（Task 1 测试 `favoriteId` + E2E）。
3. 重复收藏：更新元数据与时间但不产生重复行（Task 1 实现 + E2E）。
4. 收藏按钮状态：在任何页面切换后星标与抽屉实时一致（Task 2/3 E2E）。
5. 删除/清空收藏不可误伤观看历史（Task 1 独立表 + E2E）。

---

### Task 1: 收藏数据层

**Files:**
- Create: `src/lib/favorites.ts`
- Create: `src/lib/favorites.test.ts`
- Modify: `src/lib/db.ts`

**Interfaces:**
- Produces:
  - `favoriteId(sourceKey: string, vodId: string): string`
  - `FavoriteDraft = Omit<FavoriteEntry, 'id' | 'timestamp'>`
  - `addFavorite(entry: FavoriteDraft): Promise<void>`
  - `removeFavorite(sourceKey: string, vodId: string): Promise<void>`
  - `clearAllFavorites(): Promise<void>`
  - `isFavorite(sourceKey: string, vodId: string): Promise<boolean>`
  - `FavoriteEntry`（字段见设计文档）
  - DB 版本 4：`favorites: 'id, timestamp'`

- [ ] **Step 1: 写失败测试 `src/lib/favorites.test.ts`**

断言：
- `favoriteId('a','1') === 'a_1'`
- 不同源同 id 得到不同 key：`favoriteId('a','1') !== favoriteId('b','1')`

- [ ] **Step 2: 跑测试确认失败**

Run: `npx vitest run src/lib/favorites.test.ts`
Expected: FAIL（模块/函数不存在）。

- [ ] **Step 3: 实现 `favorites.ts` 纯函数，并扩展 `db.ts`**

`favorites.ts` 只放 `favoriteId` 与 `FavoriteEntry`/`FavoriteDraft` 类型；`db.ts` 导入并实现 4 个异步函数。
`addFavorite` 用 `db.favorites.put({ ...entry, id, timestamp: Date.now() })`；`isFavorite` 用 `db.favorites.get(id)`。

- [ ] **Step 4: 跑测试确认通过**

Run: `npx vitest run src/lib/favorites.test.ts`
Expected: PASS。

- [ ] **Step 5: 提交**

```bash
git add src/lib/favorites.ts src/lib/favorites.test.ts src/lib/db.ts
git commit -m "feat: add favorites IndexedDB store"
```

---

### Task 2: FavoriteButton

**Files:**
- Create: `src/components/favorite-button.tsx`
- Modify: `src/components/icon.tsx`（新增 `star` / `starFilled`）

**Interfaces:**
- Consumes: `favoriteId`、`addFavorite`、`removeFavorite`、`db`、`useLiveQuery`、`useToast`
- Produces: `<FavoriteButton entry={FavoriteDraft} showLabel?: boolean className?: string />`

- [ ] **Step 1: 实现组件**

用 `useLiveQuery(() => db.favorites.get(favoriteId(entry.sourceKey, entry.vodId)), [entry.sourceKey, entry.vodId])` 得到当前状态；点击时已收藏则 `removeFavorite` + toast「已取消收藏」，否则 `addFavorite` + toast「已收藏」。
已收藏用 `starFilled` 且 `text-accent`；未收藏用 `star`。`showLabel` 时显示「收藏 / 已收藏」。
按钮 `type="button"`、`aria-pressed`、`aria-label`。

- [ ] **Step 2: 类型检查**

Run: `npm run typecheck`
Expected: PASS。

---

### Task 3: FavoritePanel 与顶部入口

**Files:**
- Create: `src/components/favorite-panel.tsx`
- Modify: `src/components/header.tsx`

**Interfaces:**
- Consumes: `db.favorites`、`useLiveQuery`、`Drawer`、`ConfirmDialog`、`EmptyState`、`LoadingState`、`SmartImage`、`buildWatchUrl`、`resolveSource`
- Produces: `<FavoritePanel open onClose />`

- [ ] **Step 1: 实现抽屉**

参照 `HistoryPanel`：
- `db.favorites.orderBy('timestamp').reverse().toArray()`，搜索按片名过滤；
- 每项显示海报、片名、来源名、类型/年份、收藏时间；
- 点击用 `buildWatchUrl({ sourceKey, vodId, index: episodeIndex, title, sourceUrl })`；
- 单条删除用 toast 撤销（恢复时 `addFavorite` 原数据）；
- 清空用 ConfirmDialog；
- 空状态「暂无收藏」。

- [ ] **Step 2: 接入 header**

桌面：观看历史图标旁加星标按钮，打开 `FavoritePanel`。
手机折叠菜单：加「收藏」MenuAction。
`header.tsx` 增加 `favoritesOpen` state 与 `<FavoritePanel>` 渲染。

- [ ] **Step 3: 类型检查**

Run: `npm run typecheck && npm run lint`
Expected: PASS。

---

### Task 4: 详情弹窗与播放页接入

**Files:**
- Modify: `src/components/detail-modal.tsx`
- Modify: `src/app/watch/page.tsx`

**Interfaces:**
- Consumes: `FavoriteButton`、`FavoriteDraft`

- [ ] **Step 1: 详情弹窗**

在「在线播放 / 复制链接」按钮组加 `<FavoriteButton showLabel entry={{ sourceKey: item.sourceKey, sourceUrl: item.sourceUrl, sourceName: item.sourceName, vodId: item.vodId, title: item.name, pic: item.pic, typeName: info?.typeName, year: info?.year, remarks: info?.remarks, episodeIndex: 0 }} />`。
注意 `detail` 未加载时 favorit 数据仍可用 item 字段；按钮不依赖 detail。

- [ ] **Step 2: 播放页**

顶栏「下载本集 / 切换资源」旁加 `<FavoriteButton showLabel entry={{ sourceKey, sourceUrl: source?.url, sourceName: source?.name, vodId: vodId || currentUrl, title: videoTitle, pic: detailQuery.data?.videoInfo?.cover, typeName: ..., year: ..., remarks: ..., episodeIndex: currentIndex }} />`。
`vodId` 为空（纯直连）时用 `currentUrl` 作 id 的兜底，与历史逻辑一致。

- [ ] **Step 3: 类型检查与构建**

Run: `npm run typecheck && npm run lint && npm run build`
Expected: PASS。

---

### Task 5: 验证与部署

**Files:** 无（验证）

- [ ] **Step 1: 浏览器 E2E（本地或线上）**

1. 详情弹窗点星标 → 显示「已收藏」，顶部抽屉出现；
2. 播放页点星标 → 收藏当前集，抽屉点击后回到该集；
3. 取消收藏 → 抽屉消失；
4. 抽屉内删除单条可撤销、清空需确认；
5. 搜索、空状态、手机菜单入口。

- [ ] **Step 2: 提交、推送、部署**

```bash
git add src docs
git commit -m "feat: add video favorites"
git push origin main
```

服务器：`cd /opt/libretv-next && git pull --ff-only && docker compose -p libretv-next -f docker-compose.prod.yml up -d --build`
验证 `http://127.0.0.1:8090/api/status` 与新页面。

- [ ] **Step 3: 汇报**

记录测试结果、部署版本、残余风险（IndexedDB 清站点数据会丢收藏；源失效时靠 sourceUrl 兜底）。
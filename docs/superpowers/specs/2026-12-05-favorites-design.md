# 影片收藏 — 设计

- 日期：2026-12-05
- 状态：待确认

## 意图

给影片/剧集增加显式「收藏」：用户主动收藏后，可以在站点内随时找回并重新打开播放。收藏与观看历史分离——历史是自动记录，收藏是用户手动标记。

## 已确认的决策

| 决策点 | 选择 |
| --- | --- |
| 列表位置 | 顶部「收藏」抽屉，复用观看历史的面板形态（搜索、单条删除可撤销、清空确认） |
| 收藏入口 | 详情弹窗 + 播放页；两处都放星标按钮 |
| 多来源 | 按「源 + 影片」各存一条；同一片从两个源收藏会出现两条 |

## 范围

**做**

- IndexedDB 新表 `favorites`（Dexie v4），本地持久化，不涉及服务端、不做跨设备同步
- 详情弹窗与播放页的星标按钮：点击收藏/取消收藏，带 toast 反馈
- 顶部收藏抽屉：搜索、点击打开播放、单条删除（可撤销）、清空（确认）、空状态
- 桌面顶栏图标 + 手机折叠菜单入口
- 收藏时记录当时所在集数（详情弹窗默认第 1 集，播放页记当前集），点击收藏项直接打开该集

**不做**

- 收藏分组/标签/排序/置顶
- 收藏与账号或服务端同步
- 收藏导出到配置文件
- 直播频道收藏（已有独立实现，不改）

## 数据模型

`src/lib/db.ts` 新增：

```ts
export interface FavoriteEntry {
  /** `${sourceKey}_${vodId}` */
  id: string;
  sourceKey: string;
  sourceUrl?: string;
  sourceName?: string;
  vodId: string;
  title: string;
  pic?: string;
  typeName?: string;
  year?: string;
  remarks?: string;
  /** 收藏时所在集数；详情弹窗收藏为 0 */
  episodeIndex: number;
  /** 收藏时间（epoch ms） */
  timestamp: number;
}
```

Dexie v4：`favorites: 'id, timestamp'`。不设条数上限（单条体积极小；不像观看历史会被自动淘汰）。

新增函数：

- `addFavorite(entry: Omit<FavoriteEntry, 'id' | 'timestamp'>): Promise<void>`（重复收藏会更新元数据与时间）
- `removeFavorite(sourceKey, vodId): Promise<void>`
- `clearAllFavorites(): Promise<void>`
- `isFavorite(sourceKey, vodId): Promise<boolean>`（按钮可改用 `useLiveQuery` 订阅）

## 组件

1. **`FavoriteButton`**（新）
   - 入参：`entry`（要保存的收藏数据）、可选 `showLabel`（详情/播放页显示“收藏/已收藏”文字）
   - 用 `useLiveQuery` 订阅 `db.favorites.get(id)`；已收藏显示实心星，未收藏显示空心星
   - 点击切换：收藏 → `addFavorite` + toast「已收藏」；取消 → `removeFavorite` + toast「已取消收藏」
   - 不阻止事件冒泡；用于详情弹窗操作栏与播放页顶栏

2. **`FavoritePanel`**（新，顶部抽屉）
   - 结构参照 `HistoryPanel`：标题「收藏」、搜索框、`useLiveQuery` 按 `timestamp` 倒序
   - 每项：海报（SmartImage，复用代理模式）、片名、来源名、类型/年份、收藏时间
   - 点击项 → `buildWatchUrl({ sourceKey, vodId, index: episodeIndex, title, sourceUrl })`（播放页按需重新拉详情，不存全集 URL）
   - 单条删除 → toast 撤销窗口，恢复时写回原记录
   - 清空 → ConfirmDialog
   - 空状态：「暂无收藏」

3. **顶部入口**
   - `header.tsx`：桌面在观看历史旁加星标图标，手机菜单加「收藏」一项
   - 新增图标 `star`（空心）与 `starFilled`（实心）

4. **详情弹窗**（`detail-modal.tsx`）
   - 在「在线播放 / 复制链接」旁放 `FavoriteButton`，数据来自 `item` + `detail.videoInfo`，`episodeIndex: 0`
   - 已收藏时按钮显示「已收藏」，再次点击取消

5. **播放页**（`watch/page.tsx`）
   - 顶栏「下载本集 / 切换资源」旁放星标按钮；数据来自当前 `source`、`videoTitle`、`detailQuery.data.videoInfo`，`episodeIndex: currentIndex`
   - 收藏后切换集数不会改变已收藏项（不做“自动跟随当前集更新”，避免用户收藏被静默改写）

## 关键行为

- 收藏主键 `sourceKey_vodId`：同一源同一片只保留一条；重复收藏覆盖元数据与时间
- 源被删除后，收藏仍保留；打开时用保存的 `sourceUrl` 兜底解析源（与观看历史一致），失败则页面提示源不存在
- 收藏列表按收藏时间倒序；不做自动淘汰
- 所有数据只在本浏览器 IndexedDB，站点登录门禁已在服务端生效

## 验证

- `npm run typecheck`、`npm run lint`、`npm run build`
- 浏览器 E2E（部署后）：
  1. 详情弹窗点星标 → 变「已收藏」，顶部抽屉出现该片
  2. 播放页点星标 → 收藏当前集；抽屉点击后回到该集播放
  3. 再次点星标取消 → 抽屉消失
  4. 抽屉内删除单条可撤销、清空需确认
  5. 搜索收藏列表、空状态、手机菜单入口
- 已确认的具体源：奥斯卡资源站（guangsu）单集电影与多集剧各测一条

## 留给实现者的决定

- 星标按钮的精确位置/间距（详情操作栏、播放页顶栏）
- 抽屉列表项的信息密度（是否显示类型/年份）
- 是否在顶部图标上显示收藏数量角标（默认不加，避免顶栏拥挤）
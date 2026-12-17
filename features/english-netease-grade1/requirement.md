# L0 Intent Snapshot — 添加小学英语一年级上册口语跟读视频

> 创建时间：2026-12-17
> 需求级别：L0（Micro Flow）

## 1. 用户原始诉求

> 添加一份英语跟读视频：`…/小学英语一年级上册口语/`；视频标题/时长/远端地址/本地位置等信息都在该目录 `视频清单.csv` 中；按单独分组添加到英语跟读下；H5 版和小程序版本都需要加上。

## 2. 本次做什么

- 目标：在英语跟读目录中新增独立分组「小学英语一年级上册口语」，纳入清单中的 60 集视频；H5（`english/data/media.json`）与小程序（`miniprogram/shared/media-data.js`）同步可见可播。
- 影响范围：英语媒体清单与地址解析；本地媒体分组目录（硬链，便于本机 HTTP 点播）；目录构建脚本可从清单导入远端条目。
- 预期改动文件/模块：
  - `english/js/catalog.js` / `miniprogram/shared/catalog.js`（绝对 URL 直通）
  - `english/scripts/build-catalog.py`（合并 CSV 远端条目）
  - `english/data/media.json`、`miniprogram/shared/media-data.js`
  - `english/小学英语一年级上册口语/`（本地硬链媒体，可不入库）
  - `tests/catalog.test.js`

## 3. 本次不做什么

- 不改播放器 UI/断点/倍速逻辑，不改古诗与游戏。
- 不把约 575MB 视频 blob 强制提交进 Git；线上小程序与 H5 优先用清单远端地址播放。
- 不新增 API / 路由 / 数据库 / 权限 / 生产配置。

## 4. 风险分类

| 检查项 | 结论 | 说明 |
|--------|------|------|
| `classify-change-risk.sh` | L0_SAFE | advisory |
| Agent 语义复核 | L0_SAFE | 仅媒体清单与地址解析，无 high-risk |
| 推荐流程 | L0_SAFE | |

## 5. 验收条件

| 编号 | 验收条件 | 验证方式 |
|------|----------|----------|
| AC-01 | 视频组出现独立文件夹「小学英语一年级上册口语」，含 60 集且标题为第 01～60 集风格 | 读 media.json / media-data.js；catalog 分组断言 |
| AC-02 | H5 与小程序清单同源，条目 `src` 为清单远端 https 地址 | 对比两份产物前几条与 CSV |
| AC-03 | `resolveSrc` 对 https 绝对地址不再错误编码 | `node --test tests/catalog.test.js` |
| AC-04 | 改动未超出第 2 章声明范围 | git diff |

## 6. 轻量验证计划

- 自动验证：`python3 english/scripts/build-catalog.py`；`bash …/verify.sh --repo …`
- 手工验证：打开英语跟读列表，确认新分组与点播地址为 https
- 预期 evidence：verify Error=0；catalog 测试含绝对 URL 用例

## 7. 自治执行判定

| 判定项 | 结论 | 说明 |
|--------|------|------|
| 需求目的明确 | 是 | 按 CSV 单独分组加到英语跟读双端 |
| 修改范围可控 | 是 | 仅清单、catalog 解析与构建脚本 |
| 影响范围可控 | 是 | 无接口/权限/生产配置变更 |
| 验证路径明确 | 是 | build-catalog + verify + catalog 单测 |
| 回滚方式明确 | 是 | 还原清单与脚本；删除新分组目录 |
| 风险分类 safe/low-risk | 是 | L0_SAFE |

## 8. 自治确认门禁

`AGENT_AUTO_APPROVED`：四条件与风险检查均满足，进入 Execute。

## 9. 对下游 Agent 的交接说明

- 给 Developer：最小实现；远端 URL 入库；本地硬链可选便于离线。
- 给 Reviewer / EvalLite：核对 AC、60 条分组、resolveSrc、verify。

## 10. L0 简要记录说明

本文件是 L0 的最小 SOP 记录，替代完整 P1；保留用户原话、范围、风险、验收与确认证据。

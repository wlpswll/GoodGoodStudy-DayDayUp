# 跨仓治理计划 — 添加小学英语一年级上册口语跟读视频

> Feature ID：`english-netease-grade1`  
> 创建时间：2026-12-17  
> 本文件描述“本次需求”涉及哪些仓库、哪些子模块、如何验证和发布。它不替代 `harness/repo-topology.yaml`，而是在需求级别选择拓扑中的参与仓库。

## 1. 治理根

- SOP 产物根：
- 本次需求级别：L0 / L1 / L2
- 是否跨仓 / 跨子模块：否 / 是
- 若是，是否已读取 `harness/repo-topology.yaml`：否 / 是

## 2. 参与仓库

| Repo ID | 角色 | Git 地址 / 服务 | 仓库内路径或子模块 | 本次动作 | 分支策略 | 本地路径解析 |
| --- | --- | --- | --- | --- | --- | --- |
| root | primary |  | . | modify / verify / context-only / readonly |  | registry / resolver / explicit |

本次动作取值建议：
- `modify`：本需求会修改该仓库代码或文档。
- `verify`：不改代码，但必须运行验证或读取 CI 证据。
- `context-only`：只作为上下文读取，不作为发布对象。
- `readonly`：只读依赖，不得修改。

## 3. 跨仓执行顺序

| 顺序 | Repo ID | 动作 | 前置条件 | 失败回退 |
| --- | --- | --- | --- | --- |
| 1 | root |  |  |  |

## 4. 验证与证据

| Repo ID | 本地验证 | CI/CD 证据 | Traceability | Eval 证据 | 说明 |
| --- | --- | --- | --- | --- | --- |
| root |  | optional / unknown |  |  |  |

## 5. 发布与回滚

| Repo ID | 发布入口 | 发布顺序 | 回滚入口 | 人工确认 |
| --- | --- | --- | --- | --- |
| root | optional / unknown |  |  |  |

## 6. P0 用户补全项

> 源码无法可靠推断的信息由用户确认。L2 / 跨仓需求进入 P4/P7 前，以下阻塞项不得仍为 `unknown`。

| 信息项 | 状态 | 用户确认内容 |
| --- | --- | --- |
| 参与仓库是否完整 | unknown |  |
| 分支 / MR 策略 | unknown |  |
| 验证或 CI 入口 | unknown |  |
| 发布与回滚入口 | unknown |  |
| 权限与人工确认边界 | unknown |  |

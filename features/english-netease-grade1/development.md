# 开发实现记录 — 添加小学英语一年级上册口语跟读视频

> 创建时间：2026-12-17
> 输入文档：requirement.md

## 1. 实现目标

- 对应需求：AC-01～AC-04；英语跟读新增独立分组 60 集，H5 + 小程序同源清单
- 变更类型：代码 + 媒体清单数据

## 2. 实现步骤

1. `english/js/catalog.js`：`resolveSrc` 对 `http(s)://` 绝对地址直通。
2. `english/scripts/build-catalog.py`：读取分组目录内 `视频清单.csv`，生成远端 `src` 条目。
3. 拷贝清单到 `english/小学英语一年级上册口语/`，硬链本地 mp4（gitignore，不入库）。
4. 运行 `build-catalog.py` 同步 `media.json` 与 `miniprogram/shared/media-data.js` / `catalog.js`。
5. 补充 catalog 单测；`verify.sh` PASSED。

## 3. 代码变更清单

| 文件路径 | 改动类型 | 改动说明 |
|----------|----------|----------|
| english/js/catalog.js | 修改 | 绝对 URL 直通 |
| english/scripts/build-catalog.py | 修改 | CSV 清单导入 |
| english/data/media.json | 修改 | +60 集 |
| miniprogram/shared/media-data.js | 修改 | 同源 +60 集 |
| miniprogram/shared/catalog.js | 修改 | 与 H5 catalog 同步 |
| english/小学英语一年级上册口语/视频清单.csv | 新增 | 分组元数据 |
| .gitignore | 修改 | 忽略该组本地 mp4 |
| tests/catalog.test.js | 修改 | 绝对 URL + 分组断言 |

## 4. 关键实现说明

- 播放地址优先用清单远端 https，避免 575MB 入库；本机可硬链对照。
- 标题统一为「第NN集」；附带 `duration` 秒数字段（可选，播放器未强制依赖）。

## 5. 自验证结果

```
Summary: 7 PASS / 0 WARN / 0 FAIL / 3 SKIP / 0 BASELINE_FAIL (total 10)
Result:  PASSED
C.1: 46 tests passed
```

### 5.1 L0 EvalLite

- AC-01 PASS：media.json 含文件夹「小学英语一年级上册口语」60 条
- AC-02 PASS：media-data.js 同源，src 为 https://flv0.bn.netease.com/...
- AC-03 PASS：catalog 绝对 URL 单测
- AC-04 PASS：diff 限于声明范围（另有 TASK_BOARD / 需求包）

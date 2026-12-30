# AXIOM · 离线任务编排实验台 · 开发指南

[使用说明](README.md) · [English](README.en.md)

## 运行路径

```mermaid
flowchart TD
    A["画布与依赖编辑"] --> B["server.js 接收指令"] --> C["store.js 管理运行状态"] --> D["engine.js 推进任务图"]
    D --> E["检查点写入 SQLite"]
    E --> C
    C --> F["服务端事件流"] --> A
```

`public/model.js` 让编辑器和引擎共用图校验逻辑。`engine.js` 的 `schedule` 选择可运行节点，`advance` 推进时间，`control` 处理重试和暂停。`store.js` 负责恢复持久化状态。模拟计算与系统时间分开，便于在测试中固定输入、重现失败。

## 怎样验证改动

1. 用 Node.js 22.13 以上版本运行 `npm test`。`test/engine.test.js` 适合添加依赖和资源争用用例，`test/process.test.js` 检查独立进程的中断与恢复。
2. 执行 `npm start`，打开 4317 端口的画布，给同级节点配置同名互斥资源，检查两者的执行区间没有重叠。
3. 在长任务中途停止服务，使用同一数据目录重启。确认已完成的上游结果仍可用。测试时请指定独立的 `AXIOM_DATA` 目录。

## 后续计划

- 给阻塞节点列出依赖未完成、资源被占用等具体原因。
- 增加归档运行之间的耗时与重试次数对比。

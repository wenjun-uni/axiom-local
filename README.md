# AXIOM · 离线任务编排实验台

![AXIOM](showcase/cover.svg)

[English](README.en.md) · [架构、开发与路线图](DEVELOPMENT.md) · [自动测试](https://github.com/wenjun-uni/axiom-local/actions/workflows/checks.yml) · [操作动图](showcase/demo.gif) · [发布版本](https://github.com/wenjun-uni/axiom-local/releases)

把一个工作流画成任务图，调整并发数和失败条件，观察哪些节点会等待、重试或恢复。AXIOM 用确定性模拟器生成文本和耗时指标，适合学习有向无环图调度与检查点恢复。全程在本机执行，不需要 API 密钥或第三方运行时包。

![AXIOM · 示例画面](showcase/preview.png)

<details>
<summary>展开查看实际操作</summary>

尝试一轮六节点调度并查看输出。

![展开查看实际操作](showcase/demo.gif)

</details>

## 安装与启动

准备支持内置 SQLite 的 Node.js 22.13 或更高版本。在仓库根目录运行以下命令。

```sh
npm start
```

打开 [本地画布](http://127.0.0.1:4317/)。首次访问会启动一个六节点示例。部分 Node.js 版本会显示内置 SQLite 的实验性提示。

## 试一次失败恢复

1. 等待示例结束，双击一个分支节点。将“模拟前 N 次失败”设为 2，自动重试次数设为 1。
2. 启动执行，查看底部日志。该分支会在两次尝试后停下，独立分支仍可完成。
3. 选择“重试失败节点”，观察上游已完成的输出如何复用。
4. 给两个并行节点配置相同的“互斥资源”名称，重新执行，查看等待顺序。

拖动节点调整位置，按空格拖动画布，滚轮缩放，按 F 适配视图。停止执行后，可以拖动节点两侧的端点来编辑依赖。顶栏的时钟图标可查看最近 20 次归档。

## 持久化与限制

| 设置 | 默认值 | 用途 |
| --- | --- | --- |
| `PORT` | `4317` | 本机监听端口 |
| `AXIOM_DATA` | `data/` | SQLite 数据目录 |

服务只监听回环地址。每个数据库供一个进程使用，支持一个工作流、最多 32 个节点、128 条边和 8 个并发任务。浏览器通过服务端事件流接收状态，调度器约每 200 毫秒写入一次检查点。按 Ctrl+C 退出，再用相同配置启动即可接续。意外中断可能丢失最后一个检查点后的进度。

任务输出由节点配置与上游结果共同决定。示例不会调用外部模型、执行系统命令或检索网页。工作流内容保存在本机，请勿提交数据库文件。

## 验证

```sh
npm test
```

测试覆盖环路检测、互斥、失败分支重试、暂停与取消、重复提交和服务重启。中断测试在隔离的临时目录中启动并终止自己的子进程，建议使用支持 POSIX 信号的系统。

## 相关项目

[Swarm OS](https://github.com/wenjun-uni/swarm-os) · [Learn by Building](https://github.com/wenjun-uni/learn-by-building) · [作品目录](https://github.com/wenjun-uni/wenjun-uni)

## 许可范围

本项目的原创代码采用 [MIT 许可](LICENSE)。上游代码、第三方数据、素材和商标分别遵循原有条款。

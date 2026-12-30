# AXIOM · Local workflow simulator

![AXIOM](showcase/cover.svg)

[简体中文](README.md) · [Architecture & roadmap · 中文](DEVELOPMENT.md) · [Checks](https://github.com/wenjun-uni/axiom-local/actions/workflows/checks.yml) · [Watch demo](showcase/demo.gif) · [Releases](https://github.com/wenjun-uni/axiom-local/releases)

Draw a dependency graph and watch a scheduler handle parallel work, failures and recovery. Each task produces deterministic sample output. The simulator runs offline without a model key, shell commands or third-party packages.

![AXIOM · Sample session](showcase/preview.png)

<details>
<summary>View the walkthrough</summary>

Run a six-node graph and inspect its output.

![View the walkthrough](showcase/demo.gif)

</details>

## Run the sample

Use Node.js 22.13 or later with built-in SQLite support. From the project root, run `npm start` and open the [local canvas](http://127.0.0.1:4317/).

1. Let the six-node example finish. Double-click a branch node and set it to fail on the first two attempts with one automatic retry.
2. Start a run. The branch stops after two attempts while independent work can finish.
3. Choose **重试失败节点** to retry failed nodes. Compare the upstream results with the first run.
4. Give two parallel nodes the same resource name and repeat. Check which one waits in the event log.

Press **F** to fit the graph. Stop execution before rewiring edges.

## State and tests

`PORT` defaults to 4317. `AXIOM_DATA` defaults to `data/`. Use one process per database and keep the database private. Restart with the same settings to resume from a checkpoint. A crash can lose changes since the most recent checkpoint.

One workflow supports up to 32 nodes, 128 edges and eight concurrent tasks. Run `npm test` on a system with POSIX signals to exercise scheduling and restart behavior.

## Related projects

[Swarm OS](https://github.com/wenjun-uni/swarm-os) · [Learn by Building](https://github.com/wenjun-uni/learn-by-building) · [All projects](https://github.com/wenjun-uni/wenjun-uni)

## License

[MIT](LICENSE) applies to the original code contributed here. Upstream code, third-party data, assets and trademarks retain their own terms.

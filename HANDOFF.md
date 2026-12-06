# 开发与维护交接

## dsh-control 1.12.4

入口是 `src/dsh-control/index.js`，客户端是 `client.js`。主要模块：

- `lib/browser.js`：CDP 浏览器、原生标签组归属、实时控件校验、父子独占交接。
- `lib/managed-browser.js` / `tab-groups.js` / `browser-extension/`：独立浏览器进程、归属元数据、原生颜色分组。
- `lib/policy.js` / `consent.js`：会话权限、Auto Review 协作、同类授权。
- `lib/vision.js`：独立视觉模型只读解释截图，严校输出，不执行或批准操作。
- `lib/batch.js`：登记批量与单调用 sequence；部分失败不重放。
- `lib/presence.js` / `native/`：页面/桌面提示、人工停止、空闲回收、UIA 与鼠标输入。
- `lib/lossless.js`：工具出口的无损 JSON 校验与兜底转换。

### 已修复的问题

1. 页面无关动画和焦点变化导致输入被误拦：绑定具体可编辑节点；输入前核验身份、焦点、可用性。
2. 长上下文超过 60 秒导致持续过期：10 分钟内可重新核验同一浏览器控件；不续期整张截图，原始坐标仍严格。
3. 移动/缩放窗口后控件矩形变化：只指定 elementId 时取当前坐标；绝对坐标/拖拽路径不自动迁移。
4. 15 分钟无浏览器调用误取消整个任务：仅回收操控资源，不标记人工停止。真实停止和接管照常。
5. DSH 重启关闭浏览器：专用浏览器独立运行，恢复原组与原标签；只持久化控制归属，不保存表单内容。
6. 每步都需要模型往返：sequence 一次提交同页 1..8 步；后续已观察禁用按钮最多等待 5 秒自然启用。
7. 子代理新开标签丢失标签页内登录：handoff 移交原页面，不导航、不复制凭据。双方不能同时操作同一标签。
8. DSH 0.2.2-rc.2 起工具返回值必须是可无损往返的 JSON，页面含带 `role` 的 SVG/MathML 节点时观察结果出现 `undefined`（`isContentEditable`）和 `SVGAnimatedString`（`href`），整次 `open`/`observe`/`screenshot` 以 `value is not lossless JSON` 失败而浏览器已打开。`elementInfo` 规范这两个字段，工具出口用 `lib/lossless.js` 兜底并写审计。
9. 对后台标签执行动作后返回值带的是会话活动标签的 `tabId`，`postObservation` 因此取到另一个标签的观察（输入本身落在正确标签上）。`execute` 现在返回被观察标签的 `tabId`，与 `paths()` 一致；仅在观察未命名标签时回退到活动标签。
10. 标签组名称读 `session.title`，DSH 0.2.3 的 `Session` 没有该字段，名称退回会话 ID 后 6 位。改用 `ctx.get('sessionTitle').get(session).title`，监听 `session/title` 事件，并在标题晚到或被改名时用扩展侧新增的 `rename` 操作同步原生组名。
11. 专用浏览器保存的会话记录在没有存活标签（`tabs: []`）时仍被视为有效组，GUI 的“连接用户浏览器”因此保持禁用并返回 `BROWSER_ALREADY_OPEN`；`saved()` 现在要求至少一个标签，实时记录为空时 `connectUser` 先关闭再连接。
12. Chrome 对每个新调试连接弹出“要允许远程调试吗？”并挂起连接，15 秒超时原先只回显 Playwright 超时文本；现在返回 `BROWSER_CONSENT_REQUIRED` 并提示在浏览器点允许后重连。
13. 常驻的专用浏览器重启 DSH 后可能仍运行旧版扩展服务线程，没有 `rename` 操作，标题晚到时改名会失败。`rename` 现在优先用存活页面走 `assign()`（该操作带 `groupId` 时本来就会更新组名），旧扩展同样可用；仅在没有页面时退回 `rename` 操作。

### 重要边界

- 同一 profile 的标签共享 Cookie，不代表任意新标签都共享页面内存或 sessionStorage。
- 持久浏览器能保留活着的页面；浏览器自身关闭、崩溃或机器重启后，不保证恢复内存草稿。
- 交接必须是真实直接父子关系；归还/收回须带本次 loanId。借用标签不能再次转借或由借用方关闭。
- 交接不自动发送代理消息、不唤醒代理、不解除任务暂停、不复制审批授权。
- 仅变更位置时允许重新定位；节点替换、语义/链接/类型改变、遮挡和需要保护的值变化仍拒绝。
- sequence 不支持任意脚本、导航到未知页面、嵌套或猜测目标；失败需看 completed 后重新决策。
- GUI 中用户已有浏览器的连接需要浏览器自己的调试许可；不要通过修改全局浏览器安全策略绕过。
- 不把这里的实现描述为 Codex 内部代码的复制。

### 后续检查建议

复现登录交接时使用临时本地页面，在 sessionStorage 中设置假登录标记，检查原 Page 对象、DOM 状态与草稿在交接前后不变。不要用真实账号 Cookie 或实际业务发送作为回归夹具。

实机测试应使用自有窗口；鼠标/键盘人工干预导致 HUMAN_INPUT_BUSY 是安全停止，不应为测试方便关闭接管保护。

## dsh-agent-supervisor 0.1.3-dsh021rc3.3

入口 `index.js`，关键是 `supervisor.js`、`model.js`、`client.js`。保留原插件暂停与级联停止设计，仅修复状态投影的读时序与显示：

- 旧路径在异步读取投影后，再读取 live Agent 状态；恰好跨过结束时刻时，会把旧 open 状态与新 idle 状态拼成 stopped。
- 修复后在 await 后同步重采样当前 Session 投影和运行状态。
- 单有“日志尚未结束 + 当前不运行”不足以证明停止：显示“同步中”；明确 aborted/interrupted 或暂停锁仍显示中止。
- 显示状态说明和时间；暂停时间取暂停事件，避免错误使用更早的进度消息时间。

`test/message-status.test.js` 包含旧版失败、修复通过的时序复现。用户历史截图之前没有保存逐帧状态，因此不能断言每一次历史中止都来自这一个缺陷；报告明确区分可复现缺陷与历史未知来源。不要为了消除“已中止”文字而清除真实暂停锁。

## 测试与环境

源码保留各自 package.json 的测试入口。多数核心测试可通过 Node 执行；涉及 DSH 的集成测试需要匹配的官方 peer 包，GUI 测试还需 React/react-dom/esbuild 与已安装 Chrome。原工作目录的测试依赖没有打包。

本机验收使用过 DSH 官方测试环境、临时 Chrome profile 和 WinForms 夹具；远端视觉模型使用确定性适配器测试传递协议，没有付费视觉推理准确率测试。

版本边界：电脑操控的独立 DSH 集成报告记录的测试依赖版本为 0.2.0-rc.2；侧栏补丁声明面向 0.2.1-rc.2/rc.3，当前安装目标是 rc.3。源码、打包与本机安装一致已核对，但不能把“已安装”表述成在所有 DSH 版本的生产界面都跑过全部场景。

1.12.1 的无损 JSON 修复在 DSH 0.2.3-alpha.3 上用本地复现页实机验证：含 `<svg role="img">` 的页面在 1.12.0 上 `open`/`observe`/`screenshot` 全部以 `value is not lossless JSON` 失败，1.12.1 返回正常观察与截图；1.12.2 的 tabId 修复在同一次实机复测中确认（后台标签点击后 `postObservation` 之前是另一标签）。1.12.3 的用户浏览器连接在用户 Chrome 158.0.8127.89 上实机验证：`connectOverCDP`、`Extensions.loadUnpacked` 与扩展服务线程就绪均成功，随后卸载扩展并断开；未读取或输出任何标签标题与网址。同一端点在 Chrome 弹出“要允许远程调试吗？”期间拒绝新连接（HTTP 404、WebSocket 挂起），`BROWSER_CONSENT_REQUIRED` 由此确认。1.12.3/1.12.4 的标题与改名在专用浏览器上实机验证：重启后原生组名由 `DSH · <会话 ID 后 6 位>` 变为 `DSH · Test · 84594d`（与该会话日志最新 `session/title` 事件一致），随后用 `NativeGroups.rename` 把组名改成探针值并恢复，确认旧扩展服务线程也能改名。`node --test test/*.test.mjs` 111 项通过（新增 `test/session-title.test.mjs` 与 `test/browser-connect.test.mjs`，均已在旧代码上验证会失败）。浏览器实机验证使用本机 Chrome 与临时页面，未使用真实账号站点。

`reports/control-summary.json`、`reports/supervisor-summary.json` 说明既有验收范围。原 `dsh-control` 验收中一轮额外实体鼠标绘制测试因人工输入被中止，未计入通过数量。不要把未跑或中止的检查写成通过。

## 安装器与数据

本交接安装器只复制 TGZ 到 DSH 数据目录并安装；源码供审查。profile 配置与依赖声明会被备份。发生迁移残留的 pnpm 绝对路径时，仅在旧 store 与旧虚拟目录都不存在的情况下，修正这个 profile 的路径并保存元数据备份，不修改全局 pnpm。

回滚是恢复安装前 profile 配置并同步依赖，不是删除用户资料。安装后另有配置修改时默认拒绝覆盖；请先核对。模型 provider、密钥、现有暂停记录和专用浏览器 profile 不属于交接包，不能从本包还原真实账号状态。

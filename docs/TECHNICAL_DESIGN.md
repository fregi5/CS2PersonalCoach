# CS2 战术复盘助手：技术设计与开发路线

2026-12-02 工具增量：统一工厂现注册 6 个工具。补枪接口 v3 与 get_death_context 已实现；新增 analyze_flash_support 封装既有闪光分析器，提供爆闪窗口/玩家筛选、分页、稳定证据引用及独立的源事件/雷达来源。标签和分数仍为未校准规则结果。新增 get_analysis_capabilities 显式返回当前运行时能力：碰撞资产和校准烟雾计算器未接入，实际射击机会 unavailable/unknown。该查询不生成比赛证据。接口参数与使用限制见 agent_python/README.md 当前工具状态节；Python Prompt 更新为 evidence-investigation-v5。下文路线中的待实现项按此增量修正。

版本：v0.2｜日期：2026-12-01｜状态：工程现状与目标设计

选型更新：Agent 主线迁移至 Python，模型调用、评估、Verifier 与后续训练围绕 Python 核心发展。Go Parser、React UI 和已有 TS 分析器保留。原 TS Runtime 作为兼容参考保留，不再作为新增编排功能的主线。

新增实现：agent_python/runtime.py 提供模型中立 Loop；agent_python/bridge.py 通过子进程调用 src/agent/bridge.ts；工具定义仍从 TS Factory 导出，不在 Python 复制分析规则。npm run agent:demo 现在执行 Python 演示，旧入口为 npm run agent:demo:legacy。

桥接协议为 stdin/stdout 单请求 JSON，version=1，支持 definitions 和 invoke。数据文件路径由本地调用方配置，模型只提供工具参数。每次请求新建进程，invoke 重新读取 canonical；这适合初版验证，大文件性能尚未验证。后续按实测考虑常驻进程，而非现在引入网络服务。

Python 已新增 DeepSeek Provider（agent_python/deepseek.py）及 agent:run 入口：普通 function calling、非思考模式、请求超时、usage 与耗时记录。协议测试通过，但当前缺少 API 密钥，尚未在线验收。agent:demo 仍使用脚本模型。轨迹落盘和 Judge 尚未实现，消息轨迹由 run_agent 返回，可 JSON 序列化。

对应 [产品需求文档](PRODUCT_REQUIREMENTS.md)。本文不表示新增功能已经实现；“现状”和“计划”分别标注。

## 1. 架构与职责

```text
.dem → Go Parser → Canonical MatchData
                       ├─ Replay Bundle → React 2D Replay
                       └─ 确定性查询/分析 → Tool Factory / Registry
                                                   ↕
用户问题与任务范围 → Agent Runtime ↔ Model Provider
                       ↓
               Trajectory + 候选报告
                       ↓
              Rule Verifier → 可选 LLM Judge
                       ↓
                 报告与证据跳转
```

代码负责事实、数学计算和局部指标；模型负责选择调查、整合解释与条件化建议。Environment 是已结束比赛的数据与工具，不是可以执行反事实玩家行动的游戏模拟器。

## 2. 已核对的工程状态

| 模块 | 文件/目录 | 当前能力与限制 |
| --- | --- | --- |
| Go Parser | services/demo-parser-go | 已有 demoinfocs 生产解析、时钟和事件生命周期处理 |
| Canonical | src/domain/model.ts | 已有 MatchData、RoundData、状态与事件；复用，不另建平行模型 |
| 回放 | src/replay、packages/replay-core、apps/web | 已有回放资源构建与 React UI |
| 地图与感知 | src/collision、src/information、src/sound | 已有 importer/BVH、烟雾与信息相关代码；实现存在不等于真实地图校准完成 |
| 分析器 | src/analysis | 首死距离筛查、闪光效果等；完整战术判断仍受限 |
| Tool 契约 | src/agent/tool-contract.ts | 已有输入 Schema、结果状态、证据与版本字段 |
| Factory | src/agent/tool-factory.ts | 已有参数校验、execute/invoke 与错误包装；仅支持自定义 Schema 子集 |
| 基础工具 | src/agent/tools.ts | get_round_context、get_event_timeline、analyze_tradeability；兼容 analyze_round |
| Runtime | src/agent/runtime.ts | Registry、多轮调用、多调用结果关联、调用次数预算、重复结果缓存 |
| 演示 | src/agent/demo.ts | npm run agent:demo 使用脚本模型与 fixture，未接真实 API |
| 日志 | Runtime 返回值 | 已有 messages 与调用计数；未持久化，缺 Token/耗时/完整版本元数据 |
| 报告、Verifier | 尚未实现 | 当前最终输出为字符串，completed 不代表事实或战术正确 |

上一轮工程验证记录：Node 测试 120/120、类型检查和生产构建通过。本次文档编写未重跑测试；历史通过不等于真实模型端到端验收完成。

## 3. 技术选择

| 部分 | 选择 | 原因/状态 |
| --- | --- | --- |
| Demo 解析 | Go + 现有 demoinfocs 依赖 | 保留生产解析与已有测试 |
| 确定性工具 | TypeScript + Node | 复用分析器和契约，通过 JSON 桥接供 Python 调用 |
| Agent、评估与训练编排 | Python | 复用同一核心支持 CLI、服务与后续 rollout；训练尚未实现 |
| 回放与报告 UI | React + Vite | 扩展已有客户端 |
| 模型连接 | AgentModel Provider 适配器 | 保持 Loop 与厂商协议解耦；具体模型待选 |
| 工具传输 | 本地函数优先 | 当前不需要 MCP 或独立微服务 |
| Schema | 当前自定义校验先审计补齐 | 需要复杂嵌套/输出验证时评估标准校验库，避免维护不完整通用实现 |
| 轨迹 | 本地版本化 JSON，计划实现 | 开发阶段方便复查；暂不需要数据库 |
| 验证 | Node test、Vitest、类型检查 | 沿用现有基础 |
| 部署 | 本地 Python 执行端 + Node 工具进程 + Web UI，拟定 | Web 服务协议和启动方式在 UI 集成阶段确定 |

RAG、SFT、DPO、RL 不作为当前依赖。没有必要为了 Agent 形式先引入复杂框架或多 Agent 架构。

## 4. Tool 层修正与扩展

进度更新：已新增 get_death_context v1（src/agent/death-context.ts），按原始死亡事件索引或 victimId 定位，默认首死，提供限定时间窗口、分页、稳定原始索引引用及双方采样状态。支持歧义、无事件和缺失状态降级。本地真实数据与跨语言测试已验证，真实模型的该工具验收待进行。后文扩展项仍以各自实现状态为准。

优先修正现有接口，再增加死亡上下文查询：

1. 区分“已评估无触发”“没有目标事件”“数据不足”；缺失状态不能返回等同可靠否定的空 Findings。
2. 将首死工具明确标为距离规则评估，输出阈值、双方位置、采样 Tick、状态年龄和缺失检查；不要把旧 Finding 名称直接解释成真实补枪结论。
3. 删除或明确标记未经校准的 0.8/0.6 置信度；不作为概率。
4. Timeline Evidence ID 基于比赛身份、回合和原始事件索引生成，不依赖筛选后的序号；同一事件跨查询引用稳定。
5. 为大事件窗口增加结果上限或分页，保留截断标识，避免把未返回事件视为不存在。
6. 当前模型定义统一声明 strict，但 Timeline 存在可选字段；接入时按 Provider 规范处理 required、nullable 和 Schema 子集，并做协议契约测试。
7. 校验使用对象自身字段，避免继承属性满足 required；语义非法窗口归为 INVALID_ARGUMENTS。
8. 统一 Registry 错误与 ToolEvidence 包装；完善结果校验及 dataVersion，纳入源数据与采样/分析配置的版本身份。

计划新增的 analyze_death_context 接收 roundNumber 与明确死亡事件标识，返回有界前后窗口、相关状态、原始时钟、来源和限制。第一版不把全知敌人位置表示成死者已知信息。

所有 Tool 描述应说明：可回答的问题、输入范围、证据含义、能力限制与无数据语义。对模型只暴露实际可用且适合当前任务的工具。

## 5. Agent 工作方式

采用有界的工具调用循环。调查策略是待验证的产品假设，尚未证明模型具备可靠的 CS2 战术判断能力。

拟定流程：

1. 明确任务范围，提供比赛/回合身份、地图及能力摘要。
2. 获取基本局势，定位用户关注的事件。
3. 根据观察选择问题和查询，不强制先提出败因。
4. 汇总支持与反证，允许改变调查方向。
5. 证据充分、能力不足或预算结束时停止。
6. 输出结构化候选报告，交由验证层处理。

缺失信息可动态产生。维护的“问题、假设、证据”是简短可审计摘要，不是模型隐藏思维链。

计划状态包括 taskId、demoId、roundNumber、playerId、窗口、问题、已收集证据、未解决问题和剩余预算。Runtime 在工具分发前约束任务范围；不能只靠 Prompt 防止查询错误回合。

现有默认上限为 8 次模型调用、12 次工具调用尝试，重复调用仍消耗预算。它们是工程默认值，不是实测产品预算。计划增加超时、取消、Token/结果大小限制和必要的受限重试。

将来区分“模型完成输出”与“报告通过检查”；当前 completed 仅表示模型返回非空文本且无工具调用。验证失败可有限次修订，次数计入同一全局预算，不允许 Judge 引入无限循环。

## 6. Provider 与真实 API 闭环

复用 Python Model.complete 协议。Provider 负责消息/Tool Schema 转换、调用 ID 关联、返回协议解析、超时与错误映射。模型名称和密钥由本地执行端配置，密钥不发送前端或写入轨迹。

第一轮真实接入验收：

- 模型获得工具定义并实际选择工具。
- 本地工具执行，结果带原始 call ID 回填。
- 模型基于结果继续调查或回答。
- 记录实际模型版本、请求耗时及可获得的 Token usage。
- 网络失败、非法响应和限流有明确退出/重试行为。

先使用 fixture 验证协议，再使用有权限的真实 canonical 数据验收。不把脚本模型演示称为真实 LLM 调用成功。

## 7. 报告与证据契约（计划）

建议报告字段：

- taskId、question、scope、summary。
- facts：结构化事实类型、值、evidenceIds。
- findings：解释、支持证据、反证、限制。
- recommendations：动作建议、依据及成立条件。
- unresolvedQuestions、usedTools、stopReason。
- verification：各项检查状态及错误，不用单一“可信分”覆盖失败。

证据至少定位 demoId、roundNumber、tick、源事件/状态与 Tool 版本；采样证据保留 demoFrame、demoTimeMs 和状态年龄。工具返回的已知信息与 world truth 必须可区分。

UI 使用结构化定位字段跳转，不从自然语言中猜测 Tick。证据不存在或定位失败时明确显示不可跳转。

## 8. Verifier 设计

当前已实现基础引用完整性检查（agent_python/verification.py）：校验最终文本中独立反引号包裹的 Evidence ID 是否来自本次工具返回。单独返回 verification，不把 completed 当作验证通过；CLI 遇到引用失败退出码为 1。当前不验证语义蕴含、时间措辞或战术正确性；下表中其他检查仍是规划。

| 检查 | 实现方式 | 能力边界 |
| --- | --- | --- |
| 执行合法性 | Rule | 工具、参数、ID、预算、任务范围 |
| 事实与引用 | Rule | 回查 canonical 和结构化 Claim；仅存在 Evidence ID 不足以证明支持关系 |
| 数学指标 | Rule + 独立样例/实现 | 固定采样、单位与缺失处理；避免同一代码自证正确 |
| 能力越界 | 结构化规则优先 | 自由文本完整语义不能保证自动判定 |
| 战术解释与建议 | 可选 LLM Judge + 人工 | 检查遗漏、反证与条件，不能充当客观真值 |

规则硬失败不能被 LLM 高分抵消。Judge 接收候选报告和相关证据，可返回保留、修改、补查、删除或无法判断，不强迫打分。在线启用前先离线校准；LLM Judge 不是 MVP 基础事实闭环的前置条件。

人工校准：建立有依据的标注，比较 Judge 与人工分歧，在调试集调整标准，在保留集评估。优先统计无依据结论的放过情况、合理分析的误拒情况和无法判定比例。

训练需另立任务：只有稳定失败无法通过工具、提示或证据改进解决，且有足够可靠数据时，才考虑 Agent 或 Judge 的 SFT/偏好训练。RL 必须以可信奖励为前提。

## 9. Trajectory 与可观测性（计划）

每次运行保存：任务范围、数据/工具/Prompt/模型版本、模型调用、Tool Call/Result、错误、预算消耗、停止原因、报告与验证结果。

记录简短可观察决策，不保存或依赖隐藏思维链。记录 Token、耗时、缓存命中和重试；密钥排除，公开样本匿名化。

原始消息保留便于诊断；可重放工具调用核对确定性输出，不承诺真实模型重复采样得到相同措辞。文件持久化使用独立任务 ID，避免覆盖已有运行。

## 10. 开发里程碑与出口条件

| 阶段 | 工作 | 出口条件 |
| --- | --- | --- |
| M0：接口可靠化 | 修复 Tool 缺失语义、引用稳定性、Schema 与错误分类 | 针对缺失/筛选/边界的自动测试通过 |
| M1：真实调用 | Provider、任务范围、超时与轨迹落盘 | 真模型完成事实查询闭环，失败路径可追踪 |
| M2：首死报告 | 死亡上下文、结构化 Claim、规则验证 | 首批 20 个真实问题人工复核，保留集结果记录 |
| M3：产品闭环 | 本地执行端与 Web 联动、证据跳转 | 用户完成选择、提问、查看报告、定位证据 |
| M4：评估扩展 | 道具/任意死亡等需求驱动工具、可选 Judge | 在独立案例证明新增能力有收益 |

M0、M1 是近期主线；不要求先完成所有地图感知，也不允许借此宣称受限能力可用。日期和人力估算待范围与 Provider 确定后补充。

## 11. 风险与验证策略

- **采样遗漏/陈旧状态**：携带状态年龄并允许拒绝判断；不用未来帧填补玩家历史信息。
- **模型听起来专业但缺证据**：结构化事实检查、反证评审和人工案例。
- **几何与烟雾未校准**：能力门控，实验性结果不升级生产结论。
- **上下文过大/调用失控**：窗口限制、分页、总预算与超时。
- **不同合理调查路径**：按必要证据和结论边界评估，不要求唯一 Tool 顺序。
- **规则与模型共同遗漏条件**：人工复核真实失败案例，保留争议和未知，不以回合胜负当标签。

文档变更无需重跑代码测试；实现变更按影响运行相关 Node/Web 测试、类型检查和构建。新增 Provider 需独立协议测试与真实 API 验收，新增战术判断需真实案例评估。

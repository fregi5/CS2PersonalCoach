# Python Agent 核心

## 意图首步验收（2026-12-07）

`npm run agent:eval:intent -- --list` 离线列出 10 个手写案例，覆盖默认展开、回合翻盘、整场逆转、未知玩家、歧义措辞和简单事实。它们是初始验收样例，不是已人工标注的大规模黄金集。

设置本地 DEEPSEEK_API_KEY 后运行 `npm run agent:eval:intent`，或用 `--case default_explicit` 只跑一个案例。每个案例调用模型一次，使用当前生产提示词与全部工具定义，但不执行比赛工具，不发送真实 demo 内容。默认整套最多 10 次 API 调用；没有自动重试。结果逐次保存至 output/intent-evaluations，包含模型响应、规则评分、版本及用量。

检查任务类型、明确回合、虚构玩家、模型是否主动澄清及简单问题是否绕过规划。不把程序自动补发澄清算成模型成功。多工具首批调用标记不符合本套首步基线；其他合理路径需人工复核。objective 是否忠实、澄清是否相关、因果是否臆测必须人工看原始响应。passed 仅表示首步结构检查通过，不代表战术正确或整个 Agent 流程通过。

当前环境缺少 API Key，因此真实模型验收仍未执行；已验证评分器和现有运行时回归测试。多轮恢复暂未扩展。

## 任务解析与调查模板（2026-12-03）

Prompt v6 在原有 6 个比赛工具之外，增加 Python 运行时工具 `plan_investigation`。模型针对战术问题先提交 intent（default_setup / advantage_loss / other）、objective、roundNumber、playerId、clarification。后两种身份/范围字段可为空；缺少回合的两类专项任务自动转为 needs_clarification。简单事实查询保持原有路径，不增加固定模型调用。

模板列出优先核实项、候选调查维度、工具能力缺口和禁止推断，不自动执行整套工具。默认评估涵盖购买、分布、信息、首死支援及闪光；优势丢失调查要求先核实优势，再定位转折和关键死亡。购买与区域信息尚无对应完整工具，不会伪装为已分析。

运行结果包含结构化 task，随轨迹存档。声明范围后查询其他回合返回 SCOPE_MISMATCH；需要澄清时立即返回 needs_clarification 和问题，不继续调用比赛工具。CLI 此状态退出码为 1，当前需用户带补充信息重新运行，尚不支持会话自动恢复。

边界：这是模型驱动的任务解析原型，不是独立分类模型。是否先调用规划工具仍由提示词引导；任务内容尚不能独立证明正确理解了原文，玩家身份和阶段尚未硬校验。未实施上下文压缩、完整任务状态机或真实模型任务识别评估。任务记录不是比赛证据。

## 当前工具状态（2026-12-02）

当前注册 6 个工具，Prompt 为 `evidence-investigation-v5`。下文 v2/v3/v4 记录属于历史迭代，以本节和实际工具定义为准。

| 工具 | 当前能力 |
| --- | --- |
| get_round_context | 回合边界、首次击杀和已记录事件概况 |
| get_event_timeline | 指定 Tick 窗口的事件 |
| analyze_tradeability | v3 采样距离、missingDistanceEvidence、未评估射击条件、状态年龄及证据引用 |
| get_death_context | 指定死亡前后窗口、相关采样状态、稳定事件 ID 和分页 |
| analyze_flash_support | 闪光受影响记录、后续接触时序和启发式标签 |
| get_analysis_capabilities | 当前 Agent 运行时的几何、烟雾与射击机会能力限制 |

`analyze_flash_support` 必填 roundNumber；可选 fromTick/toTick（闭区间筛选爆闪 Tick）、playerId（投掷者或受闪者）、offset/limit（默认 10，最多 20）。先分析完整回合，再筛选爆闪，后续接触证据可能超出窗口。查看 hasMore/nextOffset 续页；同一闪光的 Evidence ID 不随分页或筛选改变。源事件索引和雷达状态变化索引分别标识，不可混用。

没有匹配记录返回 insufficient_data，不证明没有闪光支持。缺少受闪记录、未知队伍或 partial 回合同样保留不充分状态；success 也只表示规则查询成功。durationMs 不是精确全白时间，flashEndTick 是估计；标签、分数未经校准，不证明闪光导致击杀。每条结果保留自身限制，未输出概率式 confidence。

射击机会核查已完成：当前 AgentToolContext 未接入碰撞资产或烟雾计算器；静态几何 productionAvailable 仍为 false，坐标和碰撞分组待人工验证；烟雾需要 calibrated 配置。现有 direct-visual 计算提供候选，不构成已经验证的可射击窗口。`get_analysis_capabilities` 因此明确返回 shootingOpportunity unavailable/unknown；它是能力查询，不生成比赛证据。真正射击评估还需校准、接入及武器/视角/受闪/连续采样联合验证。

```powershell
npm run agent:run -- --match json/9214543212454230284_0.canonical-v1.json --question "第1回合记录了哪些闪光支持？查询工具并引用完整证据，区分受闪记录、后续接触与因果判断。"
```

本轮提供离线工具、跨语言桥和运行时回归验证；不将其等同于新版工具的 DeepSeek 在线回答验收。

本地真实 canonical 的 24 个回合共返回 72 条闪光分析、624 条证据引用，逐条来源与分页合并检查通过。该旧数据缺少 engineSpottedTransitions 集合，工具保留可用结果并返回 radarRecordsAvailable=false / insufficient_data，不能解释为没有雷达接触。

## 运行自动存档与离线批量检查

agent:run 现在默认将结果保存到 output/agent-runs/，包含调用轨迹、Provider usage、验证结果和问题/本地数据路径。每个文件使用 UTC 时间与随机 ID，不覆盖历史运行；--output-dir 可改目录。文件包含比赛片段，默认 output 被 Git 忽略。存档失败时仍输出结果，退出码为 2。

```powershell
npm run agent:eval:local -- --match json/9214543212454230284_0.canonical-v1.json
npm run agent:eval:local -- --match json/9214543212454230284_0.canonical-v1.json --rounds 1 7 12
```

离线检查逐回合核对首杀 Tick、死亡窗口事件、分页合并、稳定 ID 与相对时间，报告写入 output/agent-evaluations/。它不调用模型、不产生 API 费用，也不评估战术质量或证明解析器数据真实正确。无死亡分支仅在输入实际存在无死亡回合时覆盖。

2026-12-02 开发前 GitHub 存档点：049a92f（main）；后续自动存档/评估功能位于 codex/evaluation-and-run-artifacts 分支。

在仓库根目录运行。需要 Python 3.10+ 与 Node（遵守根 package.json 的版本要求），Python 侧仅用标准库，无需 pip 安装。当前验证环境为 Python 3.14.2。

```powershell
npm run agent:demo
npm run test:agent
```

也可直接运行 python -m agent_python.demo 和 python -m unittest agent_python.test_runtime -v。

runtime.run_agent 接受 question、Model 和 Tools；返回 answer、stopReason、messages、modelCalls、toolCalls。Model.complete 接收 messages/tools，返回 content 和 toolCalls（id/name/JSON 字符串 arguments）。NodeTools 负责获取工具定义与本地执行，canonical 不传给模型。

示例模型固定请求回合概况和击杀时间线，根据工具结果回答。它验证 Python → Node → TS 分析器 → Python 的链路，不代表已接入真实 LLM。

桥接使用 subprocess 参数列表，禁用 shell；stdout 专用于版本化 JSON。每次请求独立启动 Node，默认超时 30 秒，路径由调用端配置。当前不提供完整 canonical schema 验证，也不限制结果字节数；仅对可信本地 canonical 使用。

成功或 unavailable/insufficient_data 结果可在单次运行内缓存；错误结果允许重试，每次尝试仍消耗调用预算。预算用尽会为批次中未执行的调用补齐错误响应。模型异常或不合法响应明确终止。

## DeepSeek 真实模型入口

已实现 DeepSeek Chat Completions Provider，使用 Python 标准库，无需安装 SDK。
默认模型 deepseek-flash，可通过 DEEPSEEK_MODEL 或 --model 修改。首版显式关闭 thinking，暂不支持思考模式的 reasoning_content 回传。使用普通 function calling，本地 Schema 校验继续生效；不发送原定义中的 strict 标志。

在本地 PowerShell 配置 DEEPSEEK_API_KEY 后运行（不要将密钥提交到仓库或聊天）：

```powershell
npm run agent:run -- --match test/fixtures/parsed-match.json --question "第1回合首杀发生在哪个Tick？请先查询工具并引用证据。"
```

CLI 不自动加载 .env。运行将发送用户问题及必要工具结果到 DeepSeek，并产生 API 费用。完整 canonical 留在本地。默认每次模型请求超时 60 秒，最多 8 次模型调用、12 次工具调用；可使用 --timeout、--max-model-calls、--max-tool-calls 调整。每次请求最大输出 4096 tokens，不代表全任务 Token 预算。

返回 JSON 包括消息轨迹、调用次数和 Provider 的 usage/耗时；不输出密钥或 HTTP 响应错误正文。无密钥/配置错误退出码 2，未完成的运行退出码 1，正常结束退出码 0。不自动重试付费请求。

协议测试模拟 HTTP 响应但实际执行 Node 工具，覆盖参数转换、调用 ID 回填、认证错误、超时、截断和畸形响应。尚未使用真实密钥进行在线验收。

官方协议参考：[Tool Calls](https://api-docs.deepseek.com/guides/tool_calls/)、[Thinking Mode](https://api-docs.deepseek.com/guides/thinking_mode/)（2026-12-01 核对）。

未实现：全任务 Token 预算、结构化报告验证、持久化日志、训练及 Web 集成。原 TS 工具的语义限制继续适用，尤其距离不证明实际补枪能力。

## 事实查询验收

### 死亡上下文工具 get_death_context v1

现有工具共四个。新工具默认查询指定回合的首次记录死亡及前 3000ms、后 2000ms 的回合内事件；beforeMs/afterMs 各上限 10000ms。窗口按 demoTimeMs 闭区间过滤，保留 Tick/demoFrame/demoTimeMs。

可用 victimId 过滤，或使用返回的 sourceIndex 作为 deathEventIndex 精确选择（canonical round.events 的原始索引，不是死亡序号）。同钟首死或同玩家多次死亡时返回 ambiguous_death 与候选，不自行猜测。没有匹配死亡返回 insufficient_data。

每页默认 60 个事件、最多 100 个，hasMore/nextOffset 指示续查；更换窗口或分页不改变事件 ID。事件覆盖窗口内所有已记录玩家，不代表都参与了目标交战。states 只返回受害者与攻击者在死亡前/同刻的最近采样，16 ticks 以上标为 stale；该状态是事后全知信息，不是玩家认知。

```powershell
npm run agent:run -- --match json/9214543212454230284_0.canonical-v1.json --question "第1回合首死前3秒、后2秒记录了什么？请查询死亡上下文，引用事件证据，区分采样状态与死亡时刻，不要推断死因。"
```

本地工具核对：首死 tick 1814，默认窗口 9 个事件（7 开火、1 伤害、1 击杀），hasMore=false，双方状态年龄均为 109ms。这是本地数据验证，尚未在线验收新工具的模型回答。提示词已更新为 evidence-investigation-v4。

### 当前版本：tradeability v3 / prompt evidence-investigation-v3

v3 替代下文 v2 的字段说明：missingEvidence 已移除，改为 missingDistanceEvidence，仅表示距离输入缺失。unassessedShootingConditions 独立列出未评估的射击条件；shootingOpportunity 仍为 unknown。

每个有采样的 observation 带 evidenceId，距离带 distanceEvidenceIds（双方状态引用）。stateAgeDemoTimeMs 直接使用死亡与采样的 demoTimeMs 差，stateAgeTicks 保留 Tick 差；temporalScope 明确是采样位置而非死亡瞬间。即使 Tick 相同也不证明同帧事件顺序。

Python 在最终回答后返回 verification，检查独立反引号内含 round: 的完整 Evidence ID 是否在本次有效工具结果中。引用缩写、占位符、未知 ID 或取得证据后无引用会失败。检查仅覆盖该引用格式，不能验证事实支持关系、时间措辞、引用覆盖率或战术正确性。

stopReason=completed 仅表示模型完成；verification.status=failed 时 CLI 返回退出码 1，保留候选回答与问题供检查，不自动追加付费修订调用。not_checked 不等于通过。尚未完成本轮新版提示词的在线模型验收。

analyze_tradeability 已升级为 v2，返回 assessment（no_death_recorded / insufficient_data / within_distance_threshold / outside_distance_threshold），不再使用空 findings 或未经校准的 confidence。结果包括死亡时钟、采样位置/年龄、各队友状态与距离、缺失项，shootingOpportunity 固定为 unknown。数据不足仍可返回部分观察；完整距离评估要求队友状态可用。无存活队友采样时保守返回 insufficient_data。

该改变仅针对面向 Agent 的工具；旧 analyze_round 的 Finding 接口保留兼容，不能将其旧标签当作真实补枪结论。现有 900 units / 16 ticks 是启发式配置，不是经校准的游戏补枪标准；XY 距离不考虑高度、路径或 LOS。

支援距离查询示例：

```powershell
npm run agent:run -- --match json/9214543212454230284_0.canonical-v1.json --question "第1回合首死前队友的位置和距离如何？请引用采样证据，区分距离条件与实际补枪机会。"
```

本地工具验证：最近队友采样距离约 372.57 units，采样 tick 1807，死亡 tick 1814；仅证明当前数据满足距离规则。尚未完成此次 v2 工具的真实模型回答验收。

提示词版本 evidence-investigation-v2 随运行结果返回：简单事实查询优先最小查询，证据足够即停止。工具仍由模型选择，这不是硬编码路由，也不保证每次都只调用一次。

对 fixture 的首杀问题，预期 tick 3220、引用 round:1:first-elimination，理想为一次 get_round_context 调用，不包含补枪分析或无关炸弹判断。

本地已有真实数据可手动验收：

```powershell
npm run agent:run -- --match json/9214543212454230284_0.canonical-v1.json --question "第1回合首杀发生在哪个Tick？请调用工具并引用证据。"
```

2026-12-01 本地检查：该数据为 Mirage、24 回合，第 1 回合最早 elimination Tick 为 1814，工具返回一致。这是 canonical 与工具的对照，不是游戏客户端人工复核，也不代表上述新提示词已通过真实模型验收。该命令会将工具返回的比赛片段发送到 DeepSeek。

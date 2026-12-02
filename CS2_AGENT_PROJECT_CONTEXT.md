# CS2 Demo 战术分析 Agent：项目上下文与开发规划

> 用途：将本文件作为项目上下文交给 Codex。它描述当前产品目标、技术边界、Agent 训练与上线流程、已完成能力、尚未完成能力以及近期开发顺序。
>
> 本文件不是要求一次性实现全部系统的任务 Prompt。Codex 接到具体开发任务时，应先审计当前仓库，再在本上下文约束内完成当轮最小任务，不得擅自扩大范围或虚报能力状态。

## 1. 产品目标

本项目首先面向 CS2，目标是构建：

1. 浏览器端 2D Demo 回放系统；
2. 基于可验证 Demo 事实的专业战术分析系统；
3. 最终允许用户询问“这一回合为什么输”“这一回合怎样处理更容易赢”等开放问题的战术分析 Agent。

Agent 的核心价值不是复述击杀时间线，而是围绕用户问题自主选择分析能力，调查：

- 首次死亡与死亡上下文；
- 是否具备补枪条件；
- 人数优势为何丢失；
- 进点时人员是否同步；
- 烟、闪、雷是否缺失或时序错误；
- 地图控制如何变化；
- 当时掌握了哪些敌方信息；
- 是否在信息不足时进行了高风险推进；
- 是否因时间、Bomb、经济或站位做出不合理决策。

所有战术结论必须引用实际证据，例如回合、Tick、时间、玩家、点位、距离、事件和 Tool 输出。不能把猜测写成事实。

## 2. 当前架构定位

总体链路为：

```text
.dem
→ demoinfocs-golang 生产解析
→ canonical JSON
→ 确定性查询与战术分析器
→ 封装为 Agent Tools
→ Agent Runtime 驱动 LLM 选择 Tools
→ 结构化证据化报告
→ 前端展示、时间线和关键 Tick 跳转
```

`demoparser2` 只用于关键字段的独立交叉验证，当前没有迁移生产解析器的计划。

自己编写并由 LLM 调用的本地函数属于标准 Agent Tool。Tool 不要求是网络 API。未来可根据部署需要，将同一能力包装为本地 TypeScript 函数、HTTP API 或 MCP 服务。

判断 Agent 与 Workflow 的依据不是是否调用外部 API，而是谁决定调用顺序：

- 固定执行全部分析步骤：Workflow；
- LLM 根据问题和中间结果选择 Tool、更新假设、继续取证或停止：Agent。

项目可以先完成可靠 Workflow，再升级为 Agent，不应为了形式强行加入自主循环。

## 3. 当前不强制使用 RAG

RAG 不属于当前主线，也不是 Agent 成立的必要条件。

只有未来需要回答“其他高分或职业对局在相似局面中如何处理”时，才考虑加入：

```text
search_similar_cases
```

届时 RAG 只是 Agent 的一个可选 Tool，而不是系统基础。当前不要先建设向量库，不要把完整 Demo JSON 转成长文本塞入知识库，也不要因为没有 RAG 阻塞 Agent Runtime 开发。

## 4. 当前数据与能力状态

### 4.1 已完成或已有主要基础

- CS2 Demo 解析与 canonical JSON 基础；
- 浏览器 2D 回放；
- 玩家位置、视角、生命、护甲、武器、经济等基础状态；
- 击杀、伤害、开火、闪光、烟雾、HE、Bomb 等事件基础；
- `Engine Spotted` / `IsSpottedBy` 相关数据；
- 回合与投掷物生命周期基础；
- Mirage 点位 Polygon，包含 XY 多边形与必要的 Z 层区分；
- 单人 POV 2D 特例与信息视角雏形；
- 补枪条件 / tradeability 分析已有雏形；
- 三角形 BVH 与 ray cast 已实现；
- Mirage `world_physics` glTF 已导出。

### 4.2 尚未完成或尚不可宣称可用

- glTF → BVH importer 尚未实现；
- 视觉遮挡物理分组尚未人工验证；
- Demo 坐标与 glTF 坐标尚未人工校准；
- Mirage 真实静态 LOS 尚不可启用；
- Smoke volume 和完整烟雾遮挡尚未完成；
- `Engine Spotted` 不等于真实肉眼可见；
- 地图控制算法尚未形成稳定生产能力；
- 信息状态系统尚未完全完成；
- 道具支持、人员同步、人数优势转化等分析器尚未完整实现；
- 通信与玩家意图无法从 Demo 可靠获得；
- Agent Runtime、Trajectory、Verifier 和训练流水线尚未实现。

任何 Codex 任务都不得因为 BVH 可以响应 ray cast，就宣称真实 Mirage LOS 已完成；不得把小地图 Spotted 表述成玩家真实看见；不得臆测语音交流、预设战术或玩家主观意图。

## 5. 分析型 Agent 的特殊性质

本项目是只读的分析型 Agent。

Environment 不是一个可以改变比赛结果的实时 CS2 游戏模拟器，而是已经结束的 Demo、canonical JSON、地图数据以及确定性分析能力。Agent 的 action 是：

- 选择哪个 Tool；
- 为 Tool 填入什么参数；
- 根据 Tool 结果更新什么分析假设；
- 是否继续调用其他 Tool；
- 什么时候证据足够并输出结论。

因此，未来 PPO / GRPO 优化的是“Agent 如何分析和使用工具”，不是直接训练一个控制 CS2 玩家移动、投掷或开枪的游戏策略。

如果未来要真正学习“某一游戏状态下哪种玩家行动能提高胜率”，仅靠分析型 Agent 轨迹并不充分，还需要另外定义状态、候选玩家动作、反事实或离线策略评价。这不属于当前范围。

## 6. 第一版 Tool List

Tool 必须是可测试、输入输出稳定、能返回证据和能力限制的分析接口，不应只是为了增加 Tool 数量而把每个小函数都暴露给 LLM。

建议的能力划分如下：

| Tool | 目标 | 当前状态 |
| --- | --- | --- |
| `get_round_context` | 查询回合、阵营、经济、人数、时间和 Bomb 状态 | 基础数据可支持，待封装 |
| `get_event_timeline` | 查询指定回合或时间窗口内的事件 | 基础数据可支持，待封装 |
| `get_state_at_tick` | 查询指定 Tick 的玩家、武器、生命、位置和道具 | canonical JSON 可支持，待封装 |
| `analyze_death_context` | 分析死亡前后的状态、风险和直接上下文 | 待实现 |
| `analyze_tradeability` | 判断队友是否具备补枪条件 | 已有雏形，需稳定接口 |
| `analyze_utility_support` | 分析烟闪雷支持与时序 | 数据已有，规则待实现 |
| `analyze_team_sync` | 分析人员间距、到达时间和进点同步 | 待实现 |
| `analyze_advantage_conversion` | 分析人数优势获得后如何丢失 | 待实现 |
| `analyze_information_state` | 分析当时已获得和失去的敌方信息 | 部分基础已有，能力受限 |
| `analyze_map_control` | 分析区域控制的获得、维持与丢失 | Polygon 已有，算法待实现 |

每个 Tool 应返回类似结构：

```ts
interface ToolEvidence {
  tool: string;
  status: "success" | "insufficient_data" | "unavailable" | "error";
  result: unknown;
  evidence: Array<{
    roundId: number;
    tick?: number;
    gameTimeSeconds?: number;
    playerId?: string;
    area?: string;
    description: string;
  }>;
  confidence?: number;
  limitations: string[];
  dataVersion: string;
  toolVersion: string;
}
```

Tool 负责事实、计算和确定性指标；LLM 负责理解问题、选择调查路径、整合证据和解释。LLM 不应自行从巨大 JSON 中计算距离、时间差、射线碰撞或补枪条件。

## 7. Agent开发阶段

### 阶段 0：数据基础层

目标：给定比赛、回合和 Tick，能够稳定查询事实。

工作内容：

- 固定 canonical schema；
- 稳定玩家与回合身份；
- 验证关键事件和时间边界；
- 保存解析器与数据版本；
- 明确缺失字段和不可靠字段；
- 保证 Polygon 点位映射可测试。

这一阶段没有必要引入 LLM。

### 阶段 1：确定性战术分析器

目标：将事实转化为可验证的战术指标和证据。

第一批优先分析能力：

1. 首次死亡与死亡上下文；
2. 补枪条件；
3. 人数优势如何丢失；
4. 进点时的人员与道具时序。

同一输入重复执行必须得到相同结果，结论必须能够追踪到具体 Tick 和事件。

### 阶段 2：Tool 封装

目标：为分析器定义稳定的名称、描述、输入 Schema、输出 Schema、错误语义、置信度和能力限制。

此时 LLM 不应读取完整 Demo，只读取必要的回合上下文和 Tool 输出。

### 阶段 3：LLM 增强的固定 Workflow

先固定调用少量可靠 Tool，再让 LLM 合并结果生成报告。这一步仍是 Workflow，用来验证：

- 当前数据是否足够支持战术结论；
- Tool 输出是否适合 LLM 使用；
- 报告格式和证据引用是否稳定；
- 哪些问题仍需要新增分析能力。

### 阶段 4：Agent Runtime v0

让 LLM 根据用户问题和中间结果自主选择 Tool，构成：

```text
理解问题
→ 获取基础状态
→ 提出可观察的分析假设
→ 选择 Tool 验证
→ 更新假设和证据缺口
→ 必要时继续调用
→ 证据足够或达到限制时停止
→ 输出结构化报告
```

Runtime 必须负责：

- Tool Registry；
- Tool Call 解析和参数校验；
- Tool 执行与结果回填；
- State 管理；
- 最大 Tool 调用次数和 Token 预算；
- 重复调用检测；
- 不存在的 Tool 和非法参数处理；
- Tool 返回 `unavailable` / `insufficient_data` 时的行为；
- 输出 Schema 校验；
- 超预算、死循环和异常终止；
- 完整 Trajectory 日志。

建议的 Agent State：

```ts
interface Cs2AnalysisAgentState {
  taskId: string;
  userQuestion: string;
  demoId: string;
  roundId: number;

  hypotheses: TacticalHypothesis[];
  collectedEvidence: ToolEvidence[];
  missingEvidence: string[];
  toolCalls: ToolCallRecord[];

  remainingToolCalls: number;
  remainingTokens: number;

  finalAnswer?: TacticalAnalysisReport;
}
```

### 阶段 5：任务集、Trajectory 与评估

先准备 50～100 个真实 Agent 任务，而不是直接收集大量无任务定义的 Demo。

每个任务至少包含：

```ts
interface AgentEvaluationTask {
  taskId: string;
  demoId: string;
  roundId: number;
  userQuestion: string;

  expectedAnalysisDimensions: string[];
  requiredTools?: string[];
  optionalTools?: string[];
  goldEvidence: EvidenceReference[];
  expectedFindings: string[];
  acceptableRecommendations?: string[];
  forbiddenClaims: string[];
  knownLimitations: string[];
}
```

Trajectory 保存可观察到的完整运行过程：

- 用户问题和初始上下文；
- Prompt、模型、数据和 Tool 版本；
- 每个 Tool Call 的名称与参数；
- 每个 Tool Result；
- 错误、重试和停止原因；
- 最终结构化报告；
- Token、延迟和 Tool 调用数量；
- Verifier 各维评分；
- 人工修改与偏好结果。

不把模型隐藏的内部思维链作为产品依赖或必须保存的训练数据。训练重点是可观察的工具决策、证据和最终回答。

### 阶段 6：Verifier / Reward

Verifier 应拆成多个维度：

1. Tool 选择：是否调用必要 Tool、是否漏查或滥用；
2. Tool 参数：比赛、回合、Tick、玩家和时间窗口是否正确；
3. 证据忠实度：最终结论是否能够追溯到 Tool Result；
4. 战术正确性：主要问题、因果边界和建议是否合理；
5. 能力边界：是否把 Spotted 写成真实可见、是否臆测语音或意图；
6. 回答质量：是否正面回答、是否具体、是否说明限制；
7. 效率：是否重复调用、无关调用或过早停止。

自动规则可以验证 Tick、Tool 参数、引用一致性、重复调用、预算和能力违规。战术合理性不能只靠自动规则或单一 LLM Judge，应结合人工黄金标注。Reward 不得简单使用“回合胜利 = 决策好、回合失败 = 决策差”。

### 阶段 7：模型训练

推荐顺序：

```text
Prompt 基线
→ 收集成功和失败 Trajectory
→ SFT 学习正确的 Tool 使用和报告格式
→ DPO 学习人工偏好
→ Verifier 达到足够可靠后，再考虑 GRPO
```

PPO / GRPO 不是当前开发前置条件，也不是所有 Agent 必须经历的步骤。

如果未来使用 GRPO，同一个 Agent 任务应采样多条 Rollout，Verifier 对组内轨迹评分，优化目标包括：

- 正确选择 Tool；
- 正确填写参数；
- 根据中间结果调整调查路径；
- 证据不足时继续查；
- 证据充分时及时停止；
- 最终结论忠于证据；
- 避免无关和重复调用。

在 Verifier 无法稳定区分“有证据的正确分析”和“措辞专业但无证据的分析”之前，禁止开始 GRPO，防止 Reward Hacking。

## 8. 训练阶段标准流程在本项目中的对应

```text
Data
↓
由 Demo、用户问题、目标回合、黄金证据和禁用结论组成的 Agent Task

Rollout
↓
当前 Policy 对同一任务运行一次或多次完整 Agent Loop

Agent Runtime + Environment
↓
Runtime 管理状态和循环；Environment 提供只读 Demo 状态与本地分析 Tools

Trajectory
↓
保存所有 Tool Call、Tool Result、错误、停止原因和 Final Answer

Verifier / Reward
↓
规则验证 + 人工黄金标注 + 必要的 LLM Judge 辅助

SFT / DPO
↓
先学习可靠轨迹和偏好

PPO / GRPO
↓
仅在 Reward 足够可靠后优化 Agent 的工具使用与分析策略

更新 Policy
```

## 9. 上线阶段标准流程在本项目中的对应

```text
User
↓
用户选择 Demo、回合、分析对象并提出问题

Prompt + Context
↓
系统规则 + demoId + roundId + mapId + 可用 Tool + 能力限制 + 调用预算

Agent Runtime
↓
初始化 State，驱动 LLM、Tool Call、结果回填、循环和停止

LLM + Tools
↓
LLM 决定调查路径；Tools 提供事实、计算和战术指标

Final Answer
↓
结构化证据化报告，由前端渲染为文字、时间线、地图高亮和关键 Tick 跳转
```

系统 Prompt 至少应要求：

- 只能根据 Demo Context 和 Tool 证据下结论；
- 不得推测语音、预设战术或主观意图；
- `Engine Spotted` 不得表述为真实肉眼可见；
- 引用回合、Tick、时间、玩家、点位和事件；
- 证据不足时调用 Tool 继续调查，或明确返回无法判断；
- 区分主要问题、次要问题、机械执行结果和战术决策；
- 输出具体、可执行且符合当前证据的建议。

## 10. Final Answer 契约

LLM 应先产生结构化结果，再由前端展示：

```ts
interface TacticalAnalysisReport {
  question: string;
  summary: string;

  primaryFinding?: TacticalFinding;
  secondaryFindings: TacticalFinding[];

  evidence: EvidenceReference[];
  recommendations: string[];
  limitations: string[];

  confidence: number;
  usedTools: string[];
  stopReason: "evidence_sufficient" | "insufficient_data" | "budget_exhausted" | "error";
}
```

前端可进一步关联：

- 关键 Tick；
- 地图点位；
- 对应玩家；
- 回合时间线；
- Demo 片段跳转或后续自动剪切。

## 11. 当前正式阶段与近期开发顺序

当前正式阶段名称：

> **CS2 Analysis Agent Runtime v0：本地 Tool Calling 与 Trajectory 闭环。**

当前目标不是 RAG、SFT、DPO、PPO 或 GRPO，而是先跑通：

```text
Data
→ Environment
→ 本地 Tools
→ Agent Runtime
→ Trajectory
```

推荐的最小实现顺序：

1. 审计当前 canonical JSON 查询接口和已有 `tradeability` 实现；
2. 封装 `get_round_context`；
3. 封装 `get_event_timeline`；
4. 稳定并封装 `analyze_tradeability`；
5. 定义统一的 Tool Schema、`ToolEvidence` 和版本字段；
6. 实现最小 Agent Runtime：LLM → Tool Call → 本地函数 → Tool Result → LLM；
7. 增加调用预算、参数校验、重复调用检测和停止条件；
8. 保存完整 Trajectory；
9. 准备 20 个真实回合问题完成第一轮人工检查；
10. 再依次增加 `analyze_death_context`、`analyze_utility_support` 和 `analyze_advantage_conversion`；
11. 扩展到 50～100 个评估任务；
12. 评估稳定后设计 Verifier；
13. 积累可靠轨迹后才讨论 SFT / DPO；
14. Verifier 足够可靠后才评估是否有必要做 GRPO。

## 12. Codex 执行约束

Codex 在后续具体任务中必须遵守：

1. 先审计仓库真实接口和状态，不假设文件名与实现已经存在；
2. 复用现有 canonical schema、分析器和测试基础，不平行重写另一套系统；
3. 每轮只完成用户指定的最小任务，不一次性实现整条规划；
4. 不因接入 LLM 就宣称 Agent 已完成；
5. 不因本地函数没有 HTTP API 就否定其 Tool 身份；
6. 不为了“看起来像 Agent”而制造大量细碎 Tool；
7. Tool 必须返回证据、限制、版本和明确状态；
8. LLM 不直接读取完整巨大 JSON，不自行重算确定性事实；
9. 所有结论必须可追踪到 Tool Result 和 Demo Tick；
10. 不把比赛结果直接当作行为质量标签；
11. 不使用 RAG 作为当前前置依赖；
12. 不在 Verifier 未成熟前开展 PPO / GRPO；
13. 不伪造真实 Demo、真实 LOS、真实导入或训练结果；
14. 如果输入数据或现有接口缺失，应完成当前条件下可完成的部分并清楚报告阻塞点；
15. 每次实现后运行相关单元测试、类型检查和构建，并报告实际结果。

## 13. 一句话项目定义

> 本项目通过 demoinfocs 将 CS2 Demo 转换为版本化 canonical JSON，由可测试的确定性分析函数提供事实和战术证据，再将这些函数封装为本地 Agent Tools；Agent Runtime 驱动 LLM 围绕用户问题自主选择 Tools、更新假设、收集证据并输出可追踪到具体 Tick 的战术分析报告。当前先完成 Tool Calling 与 Trajectory 闭环，RAG 暂不需要，模型训练在评估和 Verifier 稳定后再进入。

# Tactical FPS Coach Agent - Codex Handoff

## Product Goal

Build an evidence-first tactical intelligence agent for round-based tactical FPS games.

The first supported game is CS2.

This is not only a 2D demo viewer. The final goal is to build an AI tactical coach that can understand game situations, reason about decisions, compare with tactical knowledge, and provide evidence-backed recommendations.

Core outcomes:

- Per-round 2D replay and playback
- Player-centric information replay
- Map control and information advantage analysis
- Utility timing analysis
- Tactical decision evaluation
- Evidence-backed coaching reports
- Agent reasoning through game-analysis tools

---

## Product Principle

LLMs explain verified findings. They must not invent match facts.

Architecture principle:

```
Raw Demo Data
      |
      v
Deterministic Analysis
      |
      v
Evidence
      |
      v
Agent Tools
      |
      v
LLM Reasoning
      |
      v
Coaching Recommendation
```

Every recommendation must reference evidence:

- Tick and round
- Player IDs
- Positions
- Timing windows
- Visibility state
- Information state
- Damage events
- Utility events
- Economy state

---

## Agent Architecture Vision

The system should evolve from fixed workflows into a tactical reasoning agent.

Workflow:

```
Event
 |
 v
Fixed Analyzer
 |
 v
Report
```

Agent:

```
Player Question
 |
 v
Tactical Agent
 |
 v
Determine Required Evidence
 |
 v
Select Tools
 |
 v
Observe Results
 |
 v
Update Hypothesis
 |
 v
Generate Recommendation
```

Agent loop:

```
Think
Select Tool
Observe Evidence
Update Reasoning
Answer
```

---

## System Architecture

```
CS2 Demo

 -> Go Demo Parser
    (demoinfocs-golang)

 -> Canonical Match Model

 -> Deterministic Analysis Layer

 -> Agent Tool Layer

 -> Tactical Agent

 -> LLM Provider

 -> Client
```

The parser only provides reliable game facts.

---

## Agent Perception Layer

Raw demo data is not enough for reasoning.

The perception layer creates a game world model.

Includes:

### Player Information State

Represents what a player actually knows.

Includes:

- Visible enemies
- Spotted enemies
- Last known positions
- Sound evidence
- Teammate information
- Information confidence

Important:

```
Engine Spotted != True Visibility
```

---

### Visibility Model

Future calculation:

```
FOV
+
Line Of Sight
+
Map Geometry
+
Smoke
+
Flash
=
Perceived Enemy State
```

---

### Map Control Model

The Agent must understand territory and information control.

Used for:

- Attack decisions
- Defensive decisions
- Rotation analysis
- Information advantage

---

### Auditory Model

Sound is information.

```
Sound Emission
      |
      v
Reception
      |
      v
Noticeability
      |
      v
Auditory Evidence
```

---

## Agent Tool Layer

The Agent should not directly access raw demo JSON.

It uses tools.

Examples:

### Game Understanding Tools

```
get_round_state()

get_player_information_state()

analyze_map_control()

analyze_utility_usage()

analyze_tradeability()

analyze_timing_window()
```

### Tactical Evaluation Tools

```
evaluate_position()

evaluate_aggression()

evaluate_rotation()

evaluate_execute_quality()

evaluate_advantage_conversion()
```

### Knowledge Tools

```
search_professional_cases()

retrieve_similar_rounds()

compare_player_patterns()
```

---

## Tactical Knowledge Base (RAG)

RAG stores structured tactical cases, not raw demos.

Example:

```
Situation:
Mirage T side
5v4
30 seconds
Mid control

Decision:
Slow down before execute

Reason:
Maintain pressure and prevent CT information recovery
```

The knowledge base provides:

- Professional examples
- High-level decisions
- Similar tactical situations

---

## Development Roadmap

### Phase 1: Game Understanding

Goal:
Understand what happened.

- Parser
- Canonical model
- Replay
- Basic analyzers

### Phase 2: Information System

Goal:
Understand what each player knew.

- Visibility
- Sound
- Last known position
- Map control

### Phase 3: Tactical Analysis

Goal:
Understand why decisions succeeded or failed.

- Tradeability
- Utility timing
- Advantage conversion
- Aggression evaluation
- Rotation decisions

### Phase 4: Tactical Knowledge Base

Goal:
Learn from strong players.

Sources:

- Professional demos
- High-level matchmaking demos
- Player history

### Phase 5: Tactical Agent

Goal:
Answer open tactical questions.

The Agent:

1. Creates hypotheses
2. Selects tools
3. Retrieves cases
4. Evaluates evidence
5. Generates coaching

---

## Current Development Priority

Do NOT connect LLM first.

Priority:

1. Complete Information System
2. Complete Map Control Model
3. Complete Tactical Analysis Tools
4. Build Tactical Knowledge Dataset
5. Implement Agent reasoning loop
6. Add RAG retrieval

Core principle:

```
Evidence
   |
   v
Analysis
   |
   v
Reasoning
   |
   v
Recommendation
```

---

## Project Tactical Terminology

### 究极劣势枪位

在本项目中，近大远小就是“究极劣势枪位”。它描述因双方与掩体边缘的距离和观察点关系形成的对枪劣势：优势方能够更早看到劣势方模型。

确定性检测必须保留双方射线、观察点、目标点、Tick、位置和校验状态。单纯的 `all_blocked`、Engine Spotted、烟雾场景或未经校准的采样结果不能独立触发该标签。

默认解决方案按优先级为：

- 不选择这个点位对枪；
- 必须通过或对枪时，满速横拉，缩短自己处于单向暴露窗口的时间；或
- 使用有效闪光迫使优势枪位失去稳定架枪条件后再通过。

具体报告仍需结合闪光是否生效、横拉路径、武器、队友补枪和当时信息状态提供证据，不能假设玩家已经执行了这些动作。

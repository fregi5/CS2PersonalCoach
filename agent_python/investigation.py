"""Model-selected investigation templates; hypotheses are never match facts."""
from copy import deepcopy

TEMPLATES = {
    "default_setup": {
        "goal": "评估开局默认展开",
        "firstSteps": ["确认回合、玩家或队伍和默认阶段范围", "先查询回合背景与早期事件，再定位值得调查的交战"],
        "dimensions": [
            {"topic": "购买与道具分配", "requires": "冻结期经济、库存和队伍分工", "tool": None},
            {"topic": "人员分布与信息获取", "requires": "阶段位置、区域与玩家信息状态", "tool": None},
            {"topic": "首死与支援", "tools": ["get_death_context", "analyze_tradeability"]},
            {"topic": "闪光时序", "tools": ["analyze_flash_support"]},
        ],
        "forbiddenInferences": ["没买满道具就一定购买错误", "默认分散就是脱节", "队员距离近就一定能补枪"],
    },
    "advantage_loss": {
        "goal": "调查回合内优势如何丢失",
        "firstSteps": ["核实所谓优势是人数、时间、炸弹还是其他优势，不预设存在优势", "查询回合与事件，定位优势建立和丢失的转折，再调查具体死亡"],
        "dimensions": [
            {"topic": "优势与转折事件", "tools": ["get_round_context", "get_event_timeline"]},
            {"topic": "关键死亡", "tools": ["get_death_context"]},
            {"topic": "支援距离", "tools": ["analyze_tradeability"], "limit": "仅首死采样距离，不可用于任意后续死亡"},
            {"topic": "闪光支持", "tools": ["analyze_flash_support"]},
            {"topic": "实际射击机会", "tools": ["get_analysis_capabilities"]},
        ],
        "forbiddenInferences": ["输了就证明决策错误", "预设没补枪或没有集中进点是翻盘原因", "把整场比分领先当成回合内人数优势"],
    },
    "other": {"goal": "其他任务", "firstSteps": ["按用户实际目标选最小必要查询"], "dimensions": [], "forbiddenInferences": []},
}

PLAN_TOOL = {
    "type": "function", "name": "plan_investigation",
    "description": "Parse a tactical request into an investigation task before querying match tools. Use default_setup for opening defaults, advantage_loss for round advantage loss, other otherwise. Record ambiguous/missing scope as clarification; never invent player IDs or round numbers. Templates are optional investigation dimensions, not findings or mandatory tool sequences.",
    "parameters": {"type": "object", "additionalProperties": False,
        "required": ["intent", "objective", "roundNumber", "playerId", "clarification"],
        "properties": {
            "intent": {"type": "string", "enum": list(TEMPLATES)},
            "objective": {"type": "string"},
            "roundNumber": {"type": ["integer", "null"], "minimum": 1},
            "playerId": {"type": ["string", "null"]},
            "clarification": {"type": ["string", "null"], "description": "Question to user if scope or meaning is ambiguous; null otherwise."},
        }}, "strict": True,
}


def plan(arguments):
    if set(arguments) != set(PLAN_TOOL["parameters"]["required"]):
        raise ValueError("Expected exactly the task fields")
    if not isinstance(arguments["intent"], str) or arguments["intent"] not in TEMPLATES:
        raise ValueError("Unknown investigation intent")
    if not isinstance(arguments["objective"], str) or not arguments["objective"].strip():
        raise ValueError("Objective is required")
    number = arguments["roundNumber"]
    if number is not None and (type(number) is not int or number < 1):
        raise ValueError("Invalid round")
    for key in ("playerId", "clarification"):
        if arguments[key] is not None and (not isinstance(arguments[key], str) or not arguments[key].strip()):
            raise ValueError("Invalid optional text")
    task = deepcopy(arguments)
    if task["intent"] != "other" and number is None and not task["clarification"]:
        task["clarification"] = "你想分析哪一回合？如果说的是整场翻盘，也请说明。"
    task["status"] = "needs_clarification" if task["clarification"] else "ready"
    return {"status": "success", "result": {"task": task, "template": deepcopy(TEMPLATES[task["intent"]])},
            "evidence": [], "limitations": ["Task interpretation is model-proposed, not verified match evidence.", "Unavailable dimensions must be reported, not inferred."]}

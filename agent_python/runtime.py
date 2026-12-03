"""Model-neutral synchronous core shared by CLI, future server and rollouts."""
from copy import deepcopy
import json
from typing import Protocol
from .verification import verify_references
from .investigation import PLAN_TOOL, plan

PROMPT_VERSION = "evidence-investigation-v6"
SYSTEM_PROMPT = (
    "For tactical evaluation requests, first call plan_investigation to record intent, objective and scope. "
    "This includes opening default reviews and advantage-loss investigations. Simple fact questions need no plan. "
    "If the user's identity, round, phase or meaning is ambiguous, set clarification instead of guessing. "
    "A match comeback is not automatically a round advantage-loss task. Do not silently correct ambiguous tactical wording. "
    "Use template dimensions selectively as evidence warrants; unavailable tools mean capability gaps, not negative findings. "
    "Use tool evidence for match facts; cite round, tick and evidence IDs. "
    "Answer the actual question in the user's language, concisely. "
    "For simple fact questions start with the smallest relevant query. "
    "get_round_context provides firstEliminationTick and its evidence; "
    "do not call tactical analyzers for first-kill timing questions. "
    "Once sufficient evidence is returned, answer and stop without unrelated statistics or coaching. "
    "For tactical questions, query further when it resolves a relevant evidence gap. "
    "Use get_death_context for events before/after a death; inspect selection, hasMore and state ages. "
    "Window events may be unrelated; their order alone does not prove causality or a trade. "
    "Attacker state is retrospective world truth, not evidence of what the victim knew. "
    "Use analyze_flash_support for recorded flash/contact timing; its labels and scores are uncalibrated heuristics, not causal judgments. "
    "Flash tool windows select pop ticks, not all effects overlapping a window. "
    "Use get_analysis_capabilities when actual LOS or shooting opportunity is required; "
    "if evaluators are unavailable, state the limit and stop that branch instead of guessing or repeating calls. "
    "Spotted is not actual visibility; distance does not prove tradeability. "
    "Empty findings do not prove absence of problems. "
    "Event counts and bomb flags describe recorded events only: false means not recorded, "
    "not proof of non-occurrence. Official round status does not prove event completeness. "
    "Do not invent communications, intent or causality. Respect missing data."
    " Cite complete evidence IDs individually in backticks; never abbreviate or use placeholders. "
    "Use observation evidenceId and distanceEvidenceIds for sampled positions and distances. "
    "State stateTick and stateAgeDemoTimeMs; never call earlier samples death-instant facts. "
    "An empty missingDistanceEvidence means distance inputs are complete only; "
    "unassessedShootingConditions still remain unknown. Do not say there is no missing evidence overall."
)


class Model(Protocol):
    def complete(self, *, messages: list, tools: list) -> dict: ...


class Tools(Protocol):
    def definitions(self) -> list: ...
    def invoke(self, name: str, arguments: dict) -> dict: ...


def failure(code, message):
    return {"status": "error", "error": {"code": code, "message": message}}


def parse_arguments(raw):
    def invalid_constant(value):
        raise ValueError("Non-JSON constant")
    value = json.loads(raw, parse_constant=invalid_constant)
    if not isinstance(value, dict):
        raise ValueError("Arguments must be an object")
    return value


def run_agent(question, model: Model, tools: Tools, *, max_model_calls=8, max_tool_calls=12):
    for value in (max_model_calls, max_tool_calls):
        if type(value) is not int or value < 1:
            raise ValueError("Budgets must be positive integers")
    definitions = tools.definitions() + [deepcopy(PLAN_TOOL)]
    names = [item["name"] for item in definitions]
    if len(names) != len(set(names)):
        raise ValueError("Duplicate tool definitions")
    messages = [
        {"role": "system", "content": SYSTEM_PROMPT},
        {"role": "user", "content": question},
    ]
    model_calls = tool_calls = 0
    ids, cache = set(), {}
    task = None

    def finish(reason, answer=None):
        result = {
            "stopReason": reason, "answer": answer, "messages": messages,
            "modelCalls": model_calls, "toolCalls": tool_calls,
            "promptVersion": PROMPT_VERSION,
            "task": deepcopy(task),
        }
        if answer is not None:
            result["verification"] = verify_references(answer, messages)
        return result

    while model_calls < max_model_calls:
        model_calls += 1
        try:
            response = model.complete(messages=deepcopy(messages), tools=deepcopy(definitions))
        except Exception:
            return finish("model_error")
        if not isinstance(response, dict) or not isinstance(response.get("content"), str) or not isinstance(response.get("toolCalls"), list):
            return finish("invalid_response")
        calls = response["toolCalls"]
        batch_ids = set()
        for call in calls:
            if (not isinstance(call, dict)
                    or not all(isinstance(call.get(k), str) for k in ("id", "name", "arguments"))
                    or not call["id"] or not call["name"]
                    or call["id"] in ids or call["id"] in batch_ids):
                return finish("invalid_response")
            batch_ids.add(call["id"])
        messages.append({"role": "assistant", "content": response["content"], "toolCalls": deepcopy(calls)})
        if not calls:
            return finish("completed", response["content"]) if response["content"].strip() else finish("invalid_response")
        exhausted = False
        for call in calls:
            ids.add(call["id"])
            if tool_calls >= max_tool_calls:
                exhausted = True
                output = failure("BUDGET_EXHAUSTED", "Tool budget exhausted")
            else:
                tool_calls += 1
                if call["name"] not in names:
                    output = failure("UNKNOWN_TOOL", "Unknown tool")
                else:
                    try:
                        arguments = parse_arguments(call["arguments"])
                    except (ValueError, TypeError):
                        output = failure("INVALID_ARGUMENTS", "Expected a JSON object")
                    else:
                        if call["name"] == "plan_investigation":
                            try:
                                output = plan(arguments)
                                task = output["result"]["task"]
                            except (ValueError, TypeError):
                                output = failure("INVALID_ARGUMENTS", "Invalid investigation task")
                            messages.append({"role": "tool", "toolCallId": call["id"], "name": call["name"],
                                             "content": json.dumps(output, ensure_ascii=False)})
                            if task and task["status"] == "needs_clarification":
                                return finish("needs_clarification", task["clarification"])
                            continue
                        if task and task["roundNumber"] is not None and "roundNumber" in arguments and arguments["roundNumber"] != task["roundNumber"]:
                            output = failure("SCOPE_MISMATCH", "Tool round differs from the investigation task")
                            messages.append({"role": "tool", "toolCallId": call["id"], "name": call["name"], "content": json.dumps(output)})
                            continue
                        key = (call["name"], json.dumps(arguments, sort_keys=True, allow_nan=False))
                        if key in cache:
                            output = deepcopy(cache[key])
                        else:
                            try:
                                output = tools.invoke(call["name"], arguments)
                                json.dumps(output, allow_nan=False)
                            except Exception:
                                output = failure("EXECUTION_ERROR", "Tool execution failed")
                            # Transient errors must remain retryable.
                            if isinstance(output, dict) and output.get("status") != "error":
                                cache[key] = deepcopy(output)
            messages.append({
                "role": "tool", "toolCallId": call["id"], "name": call["name"],
                "content": json.dumps(output, ensure_ascii=False, allow_nan=False),
            })
        if exhausted:
            return finish("budget_exhausted")
    return finish("budget_exhausted")

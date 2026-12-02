"""DeepSeek Chat Completions adapter, non-thinking mode, standard library only."""
import json
import os
import time
from urllib.request import Request, urlopen
from urllib.error import HTTPError, URLError


class DeepSeekError(RuntimeError):
    """Safe error: never includes headers, credentials or response bodies."""


class DeepSeekModel:
    def __init__(self, *, api_key=None, model=None, timeout=60, max_tokens=4096):
        self._api_key = api_key or os.environ.get("DEEPSEEK_API_KEY", "")
        if not self._api_key.strip():
            raise ValueError("Set DEEPSEEK_API_KEY in your local environment.")
        self.model = model or os.environ.get("DEEPSEEK_MODEL") or "deepseek-flash"
        if timeout <= 0 or max_tokens < 1:
            raise ValueError("Timeout and max_tokens must be positive.")
        self.timeout, self.max_tokens = timeout, max_tokens
        self.calls = []
        self.last_error = None

    def complete(self, *, messages, tools):
        wire_messages = []
        for message in messages:
            wire = {"role": message["role"], "content": message["content"]}
            if message["role"] == "tool":
                wire["tool_call_id"] = message["toolCallId"]
            elif message["role"] == "assistant" and message.get("toolCalls"):
                wire["tool_calls"] = [
                    {"id": call["id"], "type": "function",
                     "function": {"name": call["name"], "arguments": call["arguments"]}}
                    for call in message["toolCalls"]
                ]
            wire_messages.append(wire)
        payload = {
            "model": self.model, "messages": wire_messages,
            "tools": [{"type": "function", "function": {
                "name": tool["name"], "description": tool["description"],
                "parameters": tool["parameters"],
            }} for tool in tools],
            "tool_choice": "auto", "stream": False,
            "thinking": {"type": "disabled"}, "max_tokens": self.max_tokens,
        }
        request = Request(
            "https://api.deepseek.com/chat/completions",
            data=json.dumps(payload, ensure_ascii=False, allow_nan=False).encode("utf-8"),
            headers={"Authorization": "Bearer " + self._api_key, "Content-Type": "application/json"},
            method="POST",
        )
        started = time.monotonic()
        record = {"model": self.model, "status": "error"}
        self.last_error = None
        try:
            with urlopen(request, timeout=self.timeout) as response:
                body = json.load(response)
            choice = body["choices"][0]
            if choice["finish_reason"] not in ("stop", "tool_calls"):
                raise DeepSeekError("Model output incomplete or filtered.")
            message = choice["message"]
            calls = message.get("tool_calls") or []
            if not isinstance(calls, list):
                raise ValueError("Invalid tool calls")
            normalized = []
            for call in calls:
                if call.get("type") != "function":
                    raise ValueError("Unsupported tool call type")
                normalized.append({
                    "id": call["id"], "name": call["function"]["name"],
                    "arguments": call["function"]["arguments"],
                })
            content = message.get("content")
            if content is not None and not isinstance(content, str):
                raise ValueError("Invalid message content")
            if choice["finish_reason"] == "tool_calls" and not normalized:
                raise ValueError("Missing tool calls")
            record.update(status="success", usage=body.get("usage"), responseModel=body.get("model"))
            return {"content": content or "", "toolCalls": normalized}
        except HTTPError as error:
            self.last_error = f"DeepSeek HTTP {error.code}; check credentials, balance or service availability."
            error.close()
            raise DeepSeekError(self.last_error) from None
        except (URLError, TimeoutError, OSError):
            self.last_error = "DeepSeek network request failed or timed out."
            raise DeepSeekError(self.last_error) from None
        except DeepSeekError as error:
            self.last_error = str(error)
            raise
        except (ValueError, KeyError, IndexError, TypeError):
            self.last_error = "Invalid DeepSeek response."
            raise DeepSeekError(self.last_error) from None
        finally:
            record["elapsedSeconds"] = round(time.monotonic() - started, 3)
            if self.last_error:
                record["error"] = self.last_error
            self.calls.append(record)

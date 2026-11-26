"""Groq client and ask_json(): call the LLM in JSON mode and validate the answer with Pydantic.

Guardrails that live here:
  * JSON mode, so the model is pushed to reply with one JSON object.
  * Pydantic validation (plus an optional extra `check`). On failure the error is sent back to
    the model and it gets to fix its answer, at most 2 times.
  * A short 429 (per-minute rate limit) waits for the time Groq asks for and retries once.
  * A long 429 (the free tier's daily token cap) switches to a fallback model instead of waiting.
  * Every call emits an "llm_call" event with its token usage, so each run's cost is visible.
"""

import asyncio
import os
import time
from typing import Callable, TypeVar

from dotenv import load_dotenv
from openai import APIError, AsyncOpenAI, BadRequestError, RateLimitError
from pydantic import BaseModel, ValidationError

import faults

load_dotenv()

MODEL = os.getenv("LLM_MODEL") or "openai/gpt-oss-120b"
FALLBACK_MODEL = os.getenv("LLM_FALLBACK_MODEL") or "openai/gpt-oss-20b"
MAX_REPAIRS = 2
MAX_WAIT_S = 45  # longer waits mean a daily cap, so switching model beats waiting

# model -> time.monotonic() until which it is rate limited (the daily cap is a rolling window)
_cooldown: dict[str, float] = {}

T = TypeVar("T", bound=BaseModel)
Emit = Callable[[str, str, dict | None], None]


class LLMError(Exception):
    """The LLM could not give a usable answer. The agent turns this into a readable error."""


_client: AsyncOpenAI | None = None


def get_client() -> AsyncOpenAI:
    global _client
    if _client is None:
        key = os.getenv("GROQ_API_KEY")
        if not key:
            raise LLMError("GROQ_API_KEY is not set. Copy backend/.env.example to backend/.env and add your key.")
        # max_retries=0: we handle retries ourselves so they are visible in the event log.
        _client = AsyncOpenAI(api_key=key, base_url="https://api.groq.com/openai/v1", timeout=60, max_retries=0)
    return _client


def _retry_after(err: RateLimitError) -> float:
    try:
        return max(float(err.response.headers.get("retry-after", 10)), 1)
    except (TypeError, ValueError):
        return 10


def _active_model() -> str | None:
    for model in dict.fromkeys([MODEL, FALLBACK_MODEL]):  # dedupe if both are the same
        if time.monotonic() >= _cooldown.get(model, 0):
            return model
    return None


async def complete(messages: list[dict], max_tokens: int, label: str, emit: Emit | None = None) -> str:
    """One chat completion in JSON mode. Returns the raw text (which may still be invalid JSON)."""
    waited = False
    while True:
        model = _active_model()
        if model is None:
            raise LLMError("Groq's daily free token limit is used up on all configured models. "
                           "Try again later or set LLM_MODEL / LLM_FALLBACK_MODEL in .env to other models.")
        extra = {"reasoning_effort": "low"} if "gpt-oss" in model else {}  # fewer hidden reasoning tokens
        t0 = time.perf_counter()
        try:
            resp = await get_client().chat.completions.create(
                model=model,
                messages=messages,
                response_format={"type": "json_object"},
                temperature=0.4,
                max_completion_tokens=max_tokens,
                extra_body=extra,
            )
        except RateLimitError as e:
            wait = _retry_after(e)
            if wait > MAX_WAIT_S or "per day" in str(e):
                _cooldown[model] = time.monotonic() + wait
                nxt = _active_model()
                if emit and nxt:
                    emit("model_switch", f"{model} hit its daily token limit, switching to {nxt}",
                         {"from": model, "to": nxt, "retry_after_s": round(wait)})
                continue
            if waited:
                raise LLMError("Groq rate limit hit twice in a row. Wait a minute and try again.") from e
            waited = True
            if emit:
                emit("rate_limited", f"Groq rate limit reached, waiting {wait:.0f}s", {"wait_s": wait})
            await asyncio.sleep(wait)
            continue
        except BadRequestError as e:
            # Groq checks JSON mode on its side. If the model wrote broken JSON, Groq returns a 400
            # with the broken text in "failed_generation". Hand it back so the repair loop can fix it.
            body = e.body if isinstance(e.body, dict) else {}
            body = body.get("error", body) if isinstance(body.get("error"), dict) else body
            if body.get("code") == "json_validate_failed":
                return body.get("failed_generation") or ""
            raise LLMError(f"LLM request rejected: {e.message}") from e
        except APIError as e:
            raise LLMError(f"LLM call failed: {e.message}") from e

        usage = resp.usage
        if emit:
            emit("llm_call", f"{label}: {usage.prompt_tokens} in / {usage.completion_tokens} out tokens "
                             f"({time.perf_counter() - t0:.1f}s, {model})",
                 {"label": label, "model": model, "prompt_tokens": usage.prompt_tokens,
                  "completion_tokens": usage.completion_tokens, "ms": int((time.perf_counter() - t0) * 1000)})
        return resp.choices[0].message.content or ""


def _short_errors(e: ValidationError) -> str:
    parts = []
    for err in e.errors()[:6]:
        where = ".".join(str(x) for x in err["loc"]) or "root"
        parts.append(f"{where}: {err['msg']}")
    return "; ".join(parts)


async def ask_json(
    system: str,
    user: str,
    schema: type[T],
    *,
    label: str,
    max_tokens: int = 1500,
    check: Callable[[T], str | None] | None = None,
    emit: Emit | None = None,
) -> T:
    """Ask the LLM for JSON matching `schema`. Repairs invalid answers up to MAX_REPAIRS times.

    check:          extra validation Pydantic can't express (e.g. "place_id must exist").
                    Returns an error message, or None if the answer is fine.
    """
    messages = [{"role": "system", "content": system}, {"role": "user", "content": user}]
    problem = ""
    for attempt in range(1 + MAX_REPAIRS):
        text = await complete(messages, max_tokens, label, emit)
        text = faults.corrupt_llm_output(label, text)  # demo failure injection, normally a no-op

        broken_syntax = False
        try:
            result = schema.model_validate_json(text)
            problem = check(result) if check else None
            if not problem:
                return result
        except ValidationError as e:
            problem = _short_errors(e)
            broken_syntax = any(err["type"] == "json_invalid" for err in e.errors())

        if attempt < MAX_REPAIRS:
            if emit:
                emit("llm_repair", f"{label}: the model's JSON was invalid, asking it to fix it",
                     {"label": label, "error": problem, "attempt": attempt + 1})
            if broken_syntax:
                # Cut-off or garbled JSON: ask for a fresh answer. If we ask the model to "fix" a
                # fragment, it tends to just close the brackets and silently drop the missing part.
                fix = (f"Your reply was cut off or was not valid JSON ({problem}). "
                       "Write your whole answer again from the start, as one complete JSON object.")
            else:
                fix = f"That answer was invalid: {problem}\nReply with the corrected, complete JSON object only."
            messages += [{"role": "assistant", "content": text}, {"role": "user", "content": fix}]
    raise LLMError(f"{label}: no valid JSON after {1 + MAX_REPAIRS} tries. Last problem: {problem}")

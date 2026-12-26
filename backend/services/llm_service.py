"""Groq Llama narrative analysis service for ResearchAI.

Important design guarantees:
- Deterministic ResearchAI scoring remains the single source of truth for prices,
  specifications, dimension scores, weighted totals, and rankings.
- The LLM only receives verified facts & calculated outputs from the engine.
- If GROQ_API_KEY is missing or any API/timeout/parse error occurs, the caller
  gracefully falls back to the deterministic summary without failing the request.
- API keys are never returned in responses or written to logs.
"""

import json
import logging
import os
import re
import time
from contextlib import nullcontext
from typing import Any, Dict, List, Optional, Tuple

logger = logging.getLogger("researchai.llm")

DEFAULT_GROQ_MODEL = "openai/gpt-oss-20b"
DEFAULT_LANGFUSE_HOST = "https://cloud.langfuse.com"
GROQ_PROVIDER = "groq"
GROQ_TIMEOUT_SECONDS = 20.0

_langfuse_client = None
_langfuse_init_signature: Optional[Tuple[str, str, str]] = None


def get_langfuse_config() -> dict:
    """Returns non-sensitive Langfuse runtime configuration."""
    public_key = os.getenv("LANGFUSE_PUBLIC_KEY", "").strip()
    secret_key = os.getenv("LANGFUSE_SECRET_KEY", "").strip()
    host = (
        os.getenv("LANGFUSE_HOST", "").strip()
        or os.getenv("LANGFUSE_BASE_URL", "").strip()
        or DEFAULT_LANGFUSE_HOST
    )
    return {
        "configured": bool(public_key and secret_key),
        "host": host,
    }


def _get_langfuse_client():
    """Returns a cached Langfuse client or None if unconfigured/unavailable. Never raises."""
    global _langfuse_client, _langfuse_init_signature

    public_key = os.getenv("LANGFUSE_PUBLIC_KEY", "").strip()
    secret_key = os.getenv("LANGFUSE_SECRET_KEY", "").strip()
    host = (
        os.getenv("LANGFUSE_HOST", "").strip()
        or os.getenv("LANGFUSE_BASE_URL", "").strip()
        or DEFAULT_LANGFUSE_HOST
    )
    if not public_key or not secret_key:
        return None

    sig = (public_key, secret_key, host)
    if _langfuse_client is not None and _langfuse_init_signature == sig:
        return _langfuse_client

    try:
        from langfuse import Langfuse

        _langfuse_client = Langfuse(
            public_key=public_key,
            secret_key=secret_key,
            host=host,
            base_url=host,
        )
        _langfuse_init_signature = sig
        logger.info("Langfuse client initialized | host=%s", host)
        return _langfuse_client
    except Exception as exc:
        logger.warning("Langfuse unavailable; continuing without tracing | error_type=%s", type(exc).__name__)
        return None


def flush_langfuse() -> None:
    """Flushes any buffered Langfuse spans safely on application shutdown."""
    global _langfuse_client
    if _langfuse_client is None:
        return
    try:
        _langfuse_client.flush()
    except Exception as exc:
        logger.warning("Langfuse flush failed | error_type=%s", type(exc).__name__)

SYSTEM_PROMPT = """You are ResearchAI's senior product research analyst.
Your job is to explain and interpret the deterministic product comparison results provided in JSON.

STRICT RULES:
1. Rely ONLY on the facts, prices (INR), specifications, ratings, sentiment percentages, weighted scores, ranks, and data-quality flags inside the provided JSON.
2. NEVER invent missing specs, prices, benchmarks, or features.
3. NEVER contradict or change the winner, ranking order, prices, or weighted scores calculated by the ResearchAI engine.
4. Keep every explanation concise, concrete, objective, and helpful for a real buyer.
5. Respond with valid JSON ONLY (no markdown fences, no commentary outside JSON) matching this exact schema:
{
  "summary": "2-3 sentence overall recommendation explaining the outcome.",
  "winner_explanation": "2-3 sentences explaining specifically why the #1 ranked product won based on scores, weights, budget, and reviews.",
  "trade_offs": [
    "Concise trade-off comparing a real strength vs compromise between the products.",
    "Second concise trade-off grounded in the provided data."
  ],
  "price_vs_performance": "2-3 sentences comparing INR pricing, budget fit, and performance/value scores.",
  "use_case_advice": "2-3 sentences tailored directly to the user's intended use case, mentioning if a runner-up fits a specific sub-need better."
}"""


def get_groq_config() -> dict:
    """Returns non-sensitive Groq runtime configuration."""
    api_key = os.getenv("GROQ_API_KEY", "").strip()
    model = os.getenv("GROQ_MODEL", "").strip() or DEFAULT_GROQ_MODEL
    return {
        "provider": GROQ_PROVIDER,
        "configured": bool(api_key),
        "model": model,
    }


def _strip_code_fences(raw_text: str) -> str:
    text = (raw_text or "").strip()
    if text.startswith("```"):
        text = re.sub(r"^```(?:json)?\s*", "", text, flags=re.IGNORECASE)
        text = re.sub(r"\s*```$", "", text)
    return text.strip()


def _parse_and_validate_analysis(raw_text: str) -> dict:
    cleaned = _strip_code_fences(raw_text)
    data = json.loads(cleaned)
    if not isinstance(data, dict):
        raise ValueError("LLM response was not a JSON object.")

    required_str_fields = (
        "summary",
        "winner_explanation",
        "price_vs_performance",
        "use_case_advice",
    )
    validated: Dict[str, Any] = {}
    for field in required_str_fields:
        val = str(data.get(field) or "").strip()
        if not val:
            raise ValueError(f"Missing required field '{field}' in LLM response.")
        validated[field] = val[:900]

    raw_trade_offs = data.get("trade_offs")
    if isinstance(raw_trade_offs, list):
        trade_offs = [str(item).strip()[:320] for item in raw_trade_offs if str(item).strip()][:5]
    elif isinstance(raw_trade_offs, str) and raw_trade_offs.strip():
        trade_offs = [raw_trade_offs.strip()[:320]]
    else:
        trade_offs = []

    if not trade_offs:
        raise ValueError("Missing 'trade_offs' list in LLM response.")
    validated["trade_offs"] = trade_offs

    return validated


def _extract_key_specs(specs: dict) -> dict:
    priority = (
        "processor",
        "gpu",
        "ram",
        "storage",
        "display",
        "camera",
        "battery",
        "weight",
        "build_material",
        "charging",
        "warranty",
        "anc",
        "sensor",
        "type",
        "power",
        "ports",
    )
    out = {}
    for key in priority:
        if key in specs and specs[key] not in ("", None):
            out[key] = str(specs[key])[:120]
        if len(out) >= 8:
            break
    if not out:
        for k, v in list(specs.items())[:6]:
            if k not in ("note", "source_domain") and v not in ("", None):
                out[k] = str(v)[:120]
    return out


def _build_comparison_facts(
    ranked_products: List[dict],
    use_case: str,
    budget: float,
    detected_category: str,
    weights_used: dict,
    deterministic_reasons: List[str],
    confidence: int,
    score_gap: float,
    data_quality: dict,
) -> dict:
    winner = ranked_products[0]
    runner_up = ranked_products[1] if len(ranked_products) > 1 else None

    product_facts = []
    for idx, p in enumerate(ranked_products):
        ra = p.get("review_analysis") or {}
        sent = ra.get("sentiment") or {}
        product_facts.append({
            "rank": idx + 1,
            "name": p["name"],
            "brand": p.get("brand", ""),
            "category": p.get("category", ""),
            "price_inr": float(p.get("price") or 0),
            "budget_status": p.get("budget_status", "unspecified"),
            "budget_delta_inr": float(p.get("budget_delta") or 0),
            "rating": float(p.get("rating") or 0),
            "review_count": int(p.get("review_count") or 0),
            "dimension_scores": p.get("dimension_scores") or {},
            "key_specs": _extract_key_specs(p.get("specs") or {}),
            "sentiment_pct": {
                "positive": sent.get("positive", 0),
                "neutral": sent.get("neutral", 0),
                "negative": sent.get("negative", 0),
            },
            "top_advantages": [a["label"] for a in (ra.get("advantages") or [])[:3]],
            "top_limitations": [l["label"] for l in (ra.get("limitations") or [])[:3]],
        })

    return {
        "detected_category": detected_category,
        "use_case": use_case,
        "budget_inr": float(budget or 0),
        "weights_used_pct": weights_used,
        "winner": {
            "name": winner["name"],
            "price_inr": float(winner.get("price") or 0),
            "weighted_score": (winner.get("dimension_scores") or {}).get("weighted_total", 0),
            "score_gap_over_runner_up": score_gap,
            "confidence_pct": confidence,
        },
        "runner_up": (
            {
                "name": runner_up["name"],
                "price_inr": float(runner_up.get("price") or 0),
                "weighted_score": (runner_up.get("dimension_scores") or {}).get("weighted_total", 0),
            }
            if runner_up
            else None
        ),
        "products": product_facts,
        "deterministic_reasons": deterministic_reasons,
        "data_quality": {
            "average_completeness_pct": data_quality.get("average_completeness", 0),
            "total_conflicts": data_quality.get("total_conflicts", 0),
            "total_missing_items": data_quality.get("total_missing_items", 0),
        },
    }


def _sanitize_error_message(exc: Exception, secrets: List[str]) -> str:
    msg = str(exc) or type(exc).__name__
    for s in secrets:
        if s:
            msg = msg.replace(s, "[REDACTED]")
    return msg[:300]


def _extract_token_usage(completion) -> Optional[dict]:
    usage = getattr(completion, "usage", None)
    if not usage:
        return None
    prompt_t = getattr(usage, "prompt_tokens", None)
    completion_t = getattr(usage, "completion_tokens", None)
    total_t = getattr(usage, "total_tokens", None)
    if prompt_t is None and completion_t is None and total_t is None:
        return None
    return {
        "prompt_tokens": int(prompt_t or 0),
        "completion_tokens": int(completion_t or 0),
        "total_tokens": int(total_t if total_t is not None else ((prompt_t or 0) + (completion_t or 0))),
    }


def generate_groq_comparison_analysis(
    ranked_products: List[dict],
    use_case: str,
    budget: float,
    detected_category: str,
    weights_used: dict,
    deterministic_reasons: List[str],
    confidence: int,
    score_gap: float,
    data_quality: dict,
) -> Tuple[Optional[dict], dict]:
    """Generates structured Llama comparison explanations via Groq.

    Returns (llm_analysis_or_none, llm_meta). Never raises on API errors and never exposes secrets.
    """
    cfg = get_groq_config()
    api_key = os.getenv("GROQ_API_KEY", "").strip()
    model = cfg["model"]

    if not api_key:
        logger.warning(
            "GROQ_API_KEY is not set; falling back to deterministic ResearchAI summary | model=%s",
            model,
        )
        return None, {
            "provider": GROQ_PROVIDER,
            "model": model,
            "used": False,
            "status": "disabled",
            "execution_time_ms": 0.0,
            "token_usage": None,
        }

    facts = _build_comparison_facts(
        ranked_products=ranked_products,
        use_case=use_case,
        budget=budget,
        detected_category=detected_category,
        weights_used=weights_used,
        deterministic_reasons=deterministic_reasons,
        confidence=confidence,
        score_gap=score_gap,
        data_quality=data_quality,
    )
    user_prompt = (
        "Analyze the following verified product comparison JSON calculated by ResearchAI "
        "and return the requested JSON explanation:\n\n"
        f"{json.dumps(facts, ensure_ascii=False)}"
    )

    started = time.perf_counter()
    messages = [
        {"role": "system", "content": SYSTEM_PROMPT},
        {"role": "user", "content": user_prompt},
    ]
    lf_client = _get_langfuse_client()
    lf_traced = False
    obs_metadata = {
        "provider": GROQ_PROVIDER,
        "detected_category": detected_category,
        "use_case": use_case,
        "budget_inr": float(budget or 0),
        "product_count": len(ranked_products),
    }

    obs_cm = nullcontext(None)
    if lf_client is not None:
        try:
            obs_cm = lf_client.start_as_current_observation(
                name="groq_llama_comparison",
                as_type="generation",
                input=messages,
                model=model,
                model_parameters={
                    "max_tokens": 650,
                    "temperature": 0.25,
                    "response_format": "json_object",
                },
                metadata=obs_metadata,
            )
            lf_traced = True
        except Exception as lf_exc:
            logger.warning("Langfuse span creation failed; continuing | error_type=%s", type(lf_exc).__name__)
            obs_cm = nullcontext(None)
            lf_traced = False

    try:
        from groq import Groq

        with obs_cm as generation:
            try:
                client = Groq(api_key=api_key, timeout=GROQ_TIMEOUT_SECONDS)
                completion = client.chat.completions.create(
                    model=model,
                    messages=messages,
                    response_format={"type": "json_object"},
                    max_tokens=650,
                    temperature=0.25,
                )
                elapsed_ms = round((time.perf_counter() - started) * 1000.0, 1)
                raw_content = completion.choices[0].message.content or ""
                usage = _extract_token_usage(completion)
                used_model = str(getattr(completion, "model", None) or model)
                analysis = _parse_and_validate_analysis(raw_content)

                if generation is not None:
                    try:
                        usage_details = (
                            {
                                "input": usage["prompt_tokens"],
                                "output": usage["completion_tokens"],
                                "total": usage["total_tokens"],
                            }
                            if usage
                            else None
                        )
                        generation.update(
                            output=raw_content,
                            model=used_model,
                            usage_details=usage_details,
                            metadata={
                                **obs_metadata,
                                "status": "success",
                                "execution_time_ms": elapsed_ms,
                            },
                        )
                    except Exception as lf_exc:
                        logger.warning("Langfuse generation update failed | error_type=%s", type(lf_exc).__name__)
            except Exception as inner_exc:
                elapsed_ms = round((time.perf_counter() - started) * 1000.0, 1)
                error_type = type(inner_exc).__name__
                safe_error = _sanitize_error_message(inner_exc, [api_key, os.getenv("LANGFUSE_SECRET_KEY", "").strip()])
                if generation is not None:
                    try:
                        generation.update(
                            level="ERROR",
                            status_message=f"{error_type}: {safe_error}",
                            metadata={
                                **obs_metadata,
                                "status": "fallback",
                                "execution_time_ms": elapsed_ms,
                                "error_type": error_type,
                                "error_message": safe_error,
                            },
                        )
                    except Exception:
                        pass
                raise

        logger.info(
            "Groq comparison explanation succeeded | model=%s latency_ms=%s total_tokens=%s langfuse_traced=%s",
            used_model,
            elapsed_ms,
            usage["total_tokens"] if usage else "n/a",
            lf_traced,
        )
        return analysis, {
            "provider": GROQ_PROVIDER,
            "model": used_model,
            "used": True,
            "status": "success",
            "execution_time_ms": elapsed_ms,
            "token_usage": usage,
            "langfuse_traced": lf_traced,
        }
    except Exception as exc:
        elapsed_ms = round((time.perf_counter() - started) * 1000.0, 1)
        error_type = type(exc).__name__
        safe_error = _sanitize_error_message(exc, [api_key, os.getenv("LANGFUSE_SECRET_KEY", "").strip()])
        logger.error(
            "Groq API call failed; using deterministic fallback | model=%s latency_ms=%s error_type=%s error=%s",
            model,
            elapsed_ms,
            error_type,
            safe_error,
        )
        return None, {
            "provider": GROQ_PROVIDER,
            "model": model,
            "used": False,
            "status": "fallback",
            "execution_time_ms": elapsed_ms,
            "token_usage": None,
            "error_type": error_type,
            "error_message": safe_error,
            "langfuse_traced": lf_traced,
        }

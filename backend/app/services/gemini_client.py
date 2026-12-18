import json
import logging
import re

from google import genai
from google.genai.errors import APIError
from google.genai import types
from google.genai.types import GenerateContentConfig
from pydantic import BaseModel, ValidationError

from app.core.config import settings

logger = logging.getLogger(__name__)


class GeminiServiceError(RuntimeError):
    def __init__(self, message: str, *, status_code: int = 502) -> None:
        super().__init__(message)
        self.status_code = status_code


def _google_search_is_unsupported(error: APIError) -> bool:
    if error.code != 400:
        return False
    details = f"{error.status or ''} {error.message or ''}".lower()
    return "search" in details and any(
        phrase in details
        for phrase in (
            "not supported",
            "unsupported",
            "not enabled",
            "not available",
            "cannot be used",
            "can't be used",
            "not compatible",
            "cannot be combined",
        )
    )


def _parse_json_response(response_text: str, *, model: str) -> object:
    text = response_text.strip()
    fenced_json = re.fullmatch(
        r"```(?:json)?\s*(.*?)\s*```",
        text,
        flags=re.IGNORECASE | re.DOTALL,
    )
    if fenced_json:
        text = fenced_json.group(1).strip()

    try:
        return json.loads(text)
    except json.JSONDecodeError as original_error:
        decoder = json.JSONDecoder()
        for index, character in enumerate(text):
            if character not in "{[":
                continue
            try:
                value, _ = decoder.raw_decode(text, index)
                return value
            except json.JSONDecodeError:
                continue

        logger.warning(
            "Gemini returned invalid JSON for model %s at line %s, column %s.",
            model,
            original_error.lineno,
            original_error.colno,
        )
        raise GeminiServiceError("Gemini returned invalid JSON.") from original_error


def create_gemini_client() -> genai.Client:
    api_key = settings.gemini_api_key.strip()
    if not api_key or api_key == "your_gemini_api_key_here":
        raise GeminiServiceError("Gemini API key is not configured.")
    return genai.Client(api_key=api_key)


async def generate_json(
    *,
    prompt: str,
    system_instruction: str,
    response_schema: type[BaseModel] | None = None,
    use_google_search: bool = False,
) -> object:
    model = settings.gemini_chat_model.strip()
    if not model:
        raise GeminiServiceError("Gemini chat model is not configured.")
    client = create_gemini_client()

    def make_config(include_google_search: bool) -> GenerateContentConfig:
        return GenerateContentConfig(
            system_instruction=system_instruction,
            response_mime_type=None if include_google_search else "application/json",
            response_schema=None if include_google_search else response_schema,
            temperature=0.2,
            tools=(
                [types.Tool(google_search=types.GoogleSearch())]
                if include_google_search
                else None
            ),
        )

    try:
        try:
            response = await client.aio.models.generate_content(
                model=model,
                contents=prompt,
                config=make_config(use_google_search),
            )
        except APIError as exc:
            if not use_google_search or not _google_search_is_unsupported(exc):
                raise
            logger.warning(
                "Gemini Google Search is unavailable for model %s "
                "(code=%s, status=%s): %s; retrying without grounding.",
                model,
                exc.code,
                exc.status,
                exc.message,
            )
            response = await client.aio.models.generate_content(
                model=model,
                contents=prompt,
                config=make_config(False),
            )
        if not response.text:
            logger.warning("Gemini returned an empty response for model %s.", model)
            raise GeminiServiceError("Gemini returned an empty structured response.")
    except APIError as exc:
        logger.error(
            "Gemini API request failed (model=%s, code=%s, status=%s): %s",
            model,
            exc.code,
            exc.status,
            exc.message,
        )
        if exc.code == 429 or exc.status == "RESOURCE_EXHAUSTED":
            raise GeminiServiceError(
                "Gemini quota or rate limit is exhausted. Check the configured "
                "Google AI project quota and billing, then retry.",
                status_code=429,
            ) from exc
        raise GeminiServiceError(
            "Exam question generation is temporarily unavailable."
        ) from exc
    except (ValidationError, TypeError, ValueError) as exc:
        logger.exception("Gemini request configuration failed for model %s.", model)
        raise GeminiServiceError(
            "Exam question generation could not be configured. Check backend logs."
        ) from exc
    finally:
        await client.aio.aclose()

    return _parse_json_response(response.text, model=model)

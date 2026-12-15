import json

from google import genai
from google.genai.errors import APIError
from google.genai.types import GenerateContentConfig

from app.core.config import settings


class GeminiServiceError(RuntimeError):
    pass


def create_gemini_client() -> genai.Client:
    api_key = settings.gemini_api_key.strip()
    if not api_key or api_key == "your_gemini_api_key_here":
        raise GeminiServiceError("Gemini API key is not configured.")
    return genai.Client(api_key=api_key)


async def generate_json(
    *,
    prompt: str,
    system_instruction: str,
) -> object:
    client = create_gemini_client()
    try:
        response = await client.aio.models.generate_content(
            model=settings.gemini_chat_model,
            contents=prompt,
            config=GenerateContentConfig(
                system_instruction=system_instruction,
                response_mime_type="application/json",
                temperature=0.2,
            ),
        )
        if not response.text:
            raise GeminiServiceError("Gemini returned an empty structured response.")
        try:
            return json.loads(response.text)
        except json.JSONDecodeError as exc:
            raise GeminiServiceError("Gemini returned invalid JSON.") from exc
    except APIError as exc:
        raise GeminiServiceError("Gemini structured generation failed.") from exc
    finally:
        await client.aio.aclose()

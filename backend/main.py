
import os
import re
import sqlite3
import json
import urllib.request
import urllib.error

from pathlib import Path
from dotenv import load_dotenv
from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field
from google import genai


# ==================================================
# 1. CONFIGURATION
# ==================================================

BASE_DIR = Path(__file__).resolve().parent
ENV_FILE = BASE_DIR / ".env"

load_dotenv(dotenv_path=ENV_FILE, override=True)

app = FastAPI(title="Friday AI Backend")


app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://localhost:5173",
        "http://127.0.0.1:5173",
        "https://friday-ai-assistant-beta.vercel.app",
    ],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

api_key = os.getenv("GEMINI_API_KEY", "").strip()

if not api_key:
    raise RuntimeError(
        "GEMINI_API_KEY is missing from the backend .env file"
    )

client = genai.Client(api_key=api_key)

CLOUDFLARE_ACCOUNT_ID = os.getenv(
    "CLOUDFLARE_ACCOUNT_ID", ""
).strip()

CLOUDFLARE_API_TOKEN = os.getenv(
    "CLOUDFLARE_API_TOKEN", ""
).strip()

CLOUDFLARE_MODEL = "@cf/black-forest-labs/flux-1-schnell"

DATABASE = str(BASE_DIR / "friday.db")

print("\n========== FRIDAY CONFIGURATION ==========")
print("Environment file:", ENV_FILE)
print("Environment file exists:", ENV_FILE.exists())

if CLOUDFLARE_ACCOUNT_ID:
    print(
        "Cloudflare Account ID:",
        f"{CLOUDFLARE_ACCOUNT_ID[:4]}...{CLOUDFLARE_ACCOUNT_ID[-4:]}"
    )
    print("Account ID length:", len(CLOUDFLARE_ACCOUNT_ID))
else:
    print("Cloudflare Account ID: MISSING")

print("Cloudflare API token loaded:", bool(CLOUDFLARE_API_TOKEN))
print("Cloudflare model:", CLOUDFLARE_MODEL)
print("==========================================\n")


# ==================================================
# 2. DATABASE CONNECTION
# ==================================================

def get_connection():
    connection = sqlite3.connect(DATABASE)
    connection.row_factory = sqlite3.Row
    return connection


def initialize_database():
    with get_connection() as connection:
        connection.execute("""
            CREATE TABLE IF NOT EXISTS memories (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                memory_key TEXT UNIQUE NOT NULL,
                memory_value TEXT NOT NULL
            )
        """)

        connection.execute("""
            CREATE TABLE IF NOT EXISTS advanced_memories (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                category TEXT NOT NULL DEFAULT 'general',
                content TEXT NOT NULL,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            )
        """)


initialize_database()


# ==================================================
# 3. OLD MEMORY FUNCTIONS
# ==================================================

def save_memory(key: str, value: str):
    with get_connection() as connection:
        connection.execute("""
            INSERT INTO memories (memory_key, memory_value)
            VALUES (?, ?)
            ON CONFLICT(memory_key)
            DO UPDATE SET memory_value = excluded.memory_value
        """, (key, value))


def get_old_memories():
    with get_connection() as connection:
        rows = connection.execute(
            "SELECT memory_key, memory_value FROM memories"
        ).fetchall()

    return {
        row["memory_key"]: row["memory_value"]
        for row in rows
    }


# ==================================================
# 4. ADVANCED MEMORY FUNCTIONS
# ==================================================

def detect_category(content: str):
    text = content.lower()

    if any(word in text for word in [
        "student", "college", "degree", "university",
        "studying", "education", "course"
    ]):
        return "education"

    if any(word in text for word in [
        "project", "building", "developing",
        "application", "website", "app"
    ]):
        return "projects"

    if any(word in text for word in [
        "prefer", "like", "dislike", "favorite",
        "favourite", "explanation"
    ]):
        return "preferences"

    if any(word in text for word in [
        "interested", "interest", "enjoy", "hobby"
    ]):
        return "interests"

    return "general"


def save_advanced_memory(content: str, category: str = None):
    content = content.strip()

    if not content:
        raise ValueError("Memory content cannot be empty")

    if len(content) > 1000:
        raise ValueError("Memory must be 1000 characters or less")

    if category is None:
        category = detect_category(content)

    with get_connection() as connection:
        cursor = connection.execute("""
            INSERT INTO advanced_memories (category, content)
            VALUES (?, ?)
        """, (category, content))

        return cursor.lastrowid


def get_advanced_memories():
    with get_connection() as connection:
        rows = connection.execute("""
            SELECT id, category, content, created_at, updated_at
            FROM advanced_memories
            ORDER BY id DESC
        """).fetchall()

    return [dict(row) for row in rows]


def update_advanced_memory(
    memory_id: int,
    content: str,
    category: str = None
):
    content = content.strip()

    if not content:
        raise ValueError("Memory content cannot be empty")

    if len(content) > 1000:
        raise ValueError("Memory must be 1000 characters or less")

    with get_connection() as connection:
        existing = connection.execute("""
            SELECT category
            FROM advanced_memories
            WHERE id = ?
        """, (memory_id,)).fetchone()

        if existing is None:
            return False

        if category is None:
            category = existing["category"]

        connection.execute("""
            UPDATE advanced_memories
            SET content = ?,
                category = ?,
                updated_at = CURRENT_TIMESTAMP
            WHERE id = ?
        """, (content, category, memory_id))

    return True


def delete_advanced_memory(memory_id: int):
    with get_connection() as connection:
        cursor = connection.execute("""
            DELETE FROM advanced_memories
            WHERE id = ?
        """, (memory_id,))

    return cursor.rowcount > 0


# ==================================================
# 5. REQUEST MODELS
# ==================================================

class Message(BaseModel):
    role: str
    content: str


class ChatRequest(BaseModel):
    message: str
    history: list[Message] = Field(default_factory=list)


class MemoryCreate(BaseModel):
    content: str
    category: str | None = None


class MemoryUpdate(BaseModel):
    content: str
    category: str | None = None


class ImageGenerationRequest(BaseModel):
    prompt: str = Field(min_length=1, max_length=2000)
    aspect_ratio: str = "1:1"

# ==================================================
# 6. IMAGE REQUEST DETECTION
# ==================================================

IMAGE_TRIGGERS = [
    r"\b(generate|create|make|draw|design|paint|render)\b.*\b(image|images|picture|pictures|photo|photos|illustration|illustrations|artwork|wallpaper|poster|logo)\b",

    r"\b(can you|could you|would you|please|i want you to|i need you to)\b.*\b(generate|create|make|draw|design|paint|render)\b",

    r"\b(show me|give me)\b.*\b(image|picture|photo|illustration|wallpaper|artwork)\b",

    r"\b(generate|create|make|draw|design|paint|render)\b.*\b(of|for|showing)\b",

    r"\bturn\s+this\s+into\s+(an?\s+)?image\b",

    r"\bi want an image\b",
    r"\bi need an image\b",
    r"\bi want a picture\b",
    r"\bi need a picture\b",
]


def is_image_request(message: str) -> bool:
    text = message.lower().strip()

    return any(
        re.search(pattern, text, re.IGNORECASE)
        for pattern in IMAGE_TRIGGERS
    )


def extract_image_prompt(message: str) -> str:
    prompt = message.strip()

    prompt = re.sub(
        r"^\s*(?:hey\s+friday[, ]*)?"
        r"(?:please\s+)?"
        r"(?:can you\s+|could you\s+|would you\s+)?"
        r"(?:generate|create|make|draw|design|paint|render)\s+"
        r"(?:me\s+)?(?:an?\s+)?"
        r"(?:image|picture|photo|illustration|artwork|wallpaper|poster|logo)\s*"
        r"(?:of|for|showing)?\s*",
        "",
        prompt,
        flags=re.IGNORECASE
    )

    return prompt.strip(" \t\n.,!?") or message.strip()

# ==================================================
# 7. CLOUDFLARE IMAGE GENERATION HELPER
# ==================================================

def create_image(prompt: str):
    prompt = prompt.strip()

    if not prompt:
        raise HTTPException(
            status_code=400,
            detail="Image prompt cannot be empty"
        )

    if not CLOUDFLARE_ACCOUNT_ID:
        raise HTTPException(
            status_code=500,
            detail="Cloudflare Account ID is missing from backend .env"
        )

    if not re.fullmatch(
        r"[a-fA-F0-9]{32}",
        CLOUDFLARE_ACCOUNT_ID
    ):
        raise HTTPException(
            status_code=400,
            detail=(
                "Invalid Cloudflare Account ID. "
                "It must contain exactly 32 hexadecimal characters."
            )
        )

    if not CLOUDFLARE_API_TOKEN:
        raise HTTPException(
            status_code=500,
            detail="Cloudflare API token is missing from backend .env"
        )

    url = (
        "https://api.cloudflare.com/client/v4/accounts/"
        f"{CLOUDFLARE_ACCOUNT_ID}/ai/run/{CLOUDFLARE_MODEL}"
    )

    request_body = {
        "prompt": prompt,
        "steps": 4
    }

    headers = {
        "Authorization": f"Bearer {CLOUDFLARE_API_TOKEN}",
        "Content-Type": "application/json"
    }

    try:
        request = urllib.request.Request(
            url=url,
            data=json.dumps(request_body).encode("utf-8"),
            headers=headers,
            method="POST"
        )

        with urllib.request.urlopen(request, timeout=180) as response:
            response_data = response.read()

        result_data = json.loads(
            response_data.decode("utf-8")
        )

        image_base64 = result_data.get(
            "result", {}
        ).get("image")

        if not image_base64:
            print("Cloudflare response:", result_data)

            raise HTTPException(
                status_code=502,
                detail="Cloudflare did not return an image."
            )

        return {
            "image": image_base64,
            "mime_type": "image/jpeg"
        }

    except HTTPException:
        raise

    except urllib.error.HTTPError as error:
        error_body = error.read().decode(
            "utf-8",
            errors="replace"
        )

        print(
            "Cloudflare HTTP error:",
            error.code,
            error_body
        )

        raise HTTPException(
            status_code=error.code if error.code < 500 else 502,
            detail={
                "message": "Cloudflare API returned an error",
                "status_code": error.code,
                "cloudflare_response": error_body
            }
        )

    except urllib.error.URLError as error:
        print("Cloudflare connection error:", str(error))

        raise HTTPException(
            status_code=502,
            detail=(
                "Could not connect to Cloudflare. "
                "Check your internet connection and try again."
            )
        )

    except Exception as error:
        print("Friday image generation error:", repr(error))

        raise HTTPException(
            status_code=500,
            detail="Friday could not generate the image."
        )


# ==================================================
# 8. BASIC ENDPOINTS
# ==================================================

@app.get("/")
def home():
    return {
        "message": "Friday AI Backend is running!"
    }


@app.get("/health")
def health():
    return {
        "status": "healthy"
    }


# ==================================================
# 9. MEMORY MANAGEMENT API
# ==================================================

@app.get("/memory")
def view_memory():
    return {
        "old_memories": get_old_memories(),
        "advanced_memories": get_advanced_memories()
    }


@app.post("/memory")
def create_memory(data: MemoryCreate):
    try:
        memory_id = save_advanced_memory(
            data.content,
            data.category
        )

        return {
            "message": "Memory saved successfully",
            "id": memory_id
        }

    except ValueError as error:
        raise HTTPException(
            status_code=400,
            detail=str(error)
        )


@app.put("/memory/{memory_id}")
def edit_memory(memory_id: int, data: MemoryUpdate):
    try:
        success = update_advanced_memory(
            memory_id,
            data.content,
            data.category
        )

        if not success:
            raise HTTPException(
                status_code=404,
                detail="Memory not found"
            )

        return {
            "message": "Memory updated successfully"
        }

    except ValueError as error:
        raise HTTPException(
            status_code=400,
            detail=str(error)
        )


@app.delete("/memory/{memory_id}")
def remove_memory(memory_id: int):
    success = delete_advanced_memory(memory_id)

    if not success:
        raise HTTPException(
            status_code=404,
            detail="Memory not found"
        )

    return {
        "message": "Memory deleted successfully"
    }


# ==================================================
# 10. CHAT WITH GEMINI + IMAGE GENERATION
# ==================================================

@app.post("/chat")
def chat(data: ChatRequest):

    user_message = data.message.strip()

    if not user_message:
        raise HTTPException(
            status_code=400,
            detail="Message cannot be empty"
        )

    # ----------------------------------------------
    # IMAGE REQUEST: GENERATE IMAGE DIRECTLY
    # ----------------------------------------------

    if is_image_request(user_message):
        image_prompt = extract_image_prompt(user_message)

        try:
            generated = create_image(image_prompt)

            return {
                "reply": "Here's the image you requested!",
                "image": generated["image"],
                "mime_type": generated["mime_type"],
                "memories": {
                    "old_memories": get_old_memories(),
                    "advanced_memories": get_advanced_memories()
                }
            }

        except HTTPException:
            raise

        except Exception as error:
            print("Image generation from chat failed:", repr(error))

            raise HTTPException(
                status_code=500,
                detail="Friday could not generate your image."
            )

    # ----------------------------------------------
    # NORMAL TEXT CHAT: GEMINI
    # ----------------------------------------------

    try:
        name_match = re.search(
            r"\bmy name is\s+([A-Za-z][A-Za-z '\-]{0,49})",
            user_message,
            re.IGNORECASE
        )

        if name_match:
            name = name_match.group(1).strip().rstrip(
                " .,!?:;"
            )

            if name:
                save_memory("name", name)

        remember_match = re.match(
            r"^\s*remember that\s+(.+?)\s*$",
            user_message,
            re.IGNORECASE
        )

        if remember_match:
            memory_content = remember_match.group(1).strip()
            save_advanced_memory(memory_content)

        old_memories = get_old_memories()
        advanced_memories = get_advanced_memories()

        memory_lines = []

        for key, value in old_memories.items():
            memory_lines.append(f"{key}: {value}")

        for memory in advanced_memories:
            memory_lines.append(
                f"{memory['category']}: {memory['content']}"
            )

        memory_text = (
            "\n".join(memory_lines)
            if memory_lines
            else "No saved memories yet."
        )

        conversation = []

        for item in data.history:
            if item.role not in ["user", "assistant"]:
                continue

            gemini_role = (
                "user" if item.role == "user" else "model"
            )

            conversation.append({
                "role": gemini_role,
                "parts": [{"text": item.content}]
            })

        if not conversation:
            conversation.append({
                "role": "user",
                "parts": [{"text": user_message}]
            })

        response = client.models.generate_content(
            model="gemini-3.5-flash-lite",
            contents=conversation,
            config={
                "system_instruction": (
                    "You are Friday, a helpful personal AI assistant. "
                    "Be friendly, intelligent and useful. "
                    "Remember the current conversation. "
                    "Use the saved memories below when relevant. "
                    "Do not invent personal information. "
                    "Do not claim to save or delete memories unless "
                    "the backend has actually performed that action. "
                    "Explain things simply when needed.\n\n"
                    "SAVED USER MEMORIES:\n"
                    f"{memory_text}"
                )
            }
        )

        if not response.text:
            raise ValueError("Gemini returned an empty response")

        return {
            "reply": response.text,
            "image": None,
            "mime_type": None,
            "memories": {
                "old_memories": old_memories,
                "advanced_memories": advanced_memories
            }
        }

    except Exception as error:
        print("Friday backend error:", repr(error))

        raise HTTPException(
            status_code=500,
            detail=(
                "Friday could not generate a response. "
                "Check the backend terminal."
            )
        )


# ==================================================
# 11. DIRECT IMAGE GENERATION ENDPOINT
# ==================================================

@app.post("/generate-image")
def generate_image(data: ImageGenerationRequest):

    generated = create_image(data.prompt)

    return {
        "message": "Image generated successfully",
        "image": generated["image"],
        "mime_type": generated["mime_type"]
    }

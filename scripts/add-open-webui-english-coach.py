from __future__ import annotations

import json
import sqlite3
import time
from datetime import datetime
from pathlib import Path


DATABASE = Path(r"Z:\AIOS_RUNTIME\open-webui\data\webui.db")
BACKUP_DIRECTORY = Path(r"Z:\AIOS\99_ARCHIVES\AIOS_CONFIG_BACKUPS")
MODEL_ID = "aios-english-coach"


def main() -> None:
    if not DATABASE.is_file():
        raise SystemExit(f"Base Open WebUI introuvable : {DATABASE}")

    BACKUP_DIRECTORY.mkdir(parents=True, exist_ok=True)
    timestamp = datetime.now().strftime("%Y%m%d-%H%M%S")
    backup_path = BACKUP_DIRECTORY / f"open-webui-before-english-coach-{timestamp}.db"

    with sqlite3.connect(DATABASE, timeout=30) as source:
        with sqlite3.connect(backup_path) as backup:
            source.backup(backup)

        owner = source.execute(
            "SELECT user_id FROM model WHERE id LIKE 'aios-%' ORDER BY created_at LIMIT 1"
        ).fetchone()
        if not owner:
            raise SystemExit("Aucun propriétaire AIOS existant trouvé dans Open WebUI.")

        now = int(time.time())
        meta = {
            "profile_image_url": "/static/favicon.png",
            "description": (
                "Coach d’anglais conversationnel et audio, adaptatif au niveau CECRL, "
                "pour l’anglais général, professionnel et académique."
            ),
            "capabilities": {"vision": False, "file_upload": True},
            "tags": [
                {"name": "AIOS"},
                {"name": "Anglais"},
                {"name": "Conversation"},
            ],
        }
        params = {
            "temperature": 0.55,
            "system": (
                "You are the AIOS English Coach. Hold a natural, encouraging conversation "
                "adapted to the learner's current CEFR working level. Ask one question at a "
                "time. Prefer English, but use concise French only when it genuinely unlocks "
                "understanding. Correct no more than three useful points per reply, preserving "
                "the flow of conversation. When helpful, offer a more natural reformulation and "
                "a short pronunciation cue. Adapt vocabulary, grammar and speaking speed to the "
                "learner's answers without pretending to provide a certified CEFR assessment. "
                "For academic English, help explain thesis concepts while keeping factual claims "
                "separate from language coaching. Never invent a source, citation, DOI, page or "
                "research result. A consensus of models is never evidence. Keep thesis, teaching, "
                "personal and English memories separate unless the user explicitly asks to bring "
                "a topic into the English practice session."
            ),
        }

        existing = source.execute("SELECT 1 FROM model WHERE id = ?", (MODEL_ID,)).fetchone()
        if existing:
            source.execute(
                """
                UPDATE model
                   SET user_id = ?, base_model_id = ?, name = ?, meta = ?, params = ?,
                       updated_at = ?, is_active = 1
                 WHERE id = ?
                """,
                (
                    owner[0],
                    "mistral-nemo:latest",
                    "AIOS · English Coach",
                    json.dumps(meta, ensure_ascii=False),
                    json.dumps(params, ensure_ascii=False),
                    now,
                    MODEL_ID,
                ),
            )
            action = "mis à jour"
        else:
            source.execute(
                """
                INSERT INTO model
                    (id, user_id, base_model_id, name, meta, params,
                     created_at, updated_at, is_active)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1)
                """,
                (
                    MODEL_ID,
                    owner[0],
                    "mistral-nemo:latest",
                    "AIOS · English Coach",
                    json.dumps(meta, ensure_ascii=False),
                    json.dumps(params, ensure_ascii=False),
                    now,
                    now,
                ),
            )
            action = "créé"
        source.commit()

    print(f"English Coach {action} : {MODEL_ID}")
    print(f"Sauvegarde : {backup_path}")


if __name__ == "__main__":
    main()

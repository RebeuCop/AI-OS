"""Service de transcription AIOS autonome, local et sans téléchargement.

Le modèle faster-whisper déjà présent dans le cache Windows est chargé une
seule fois. Les fichiers audio temporaires sont supprimés par le pont HTTP
réutilisé depuis Jarvis.
"""
from __future__ import annotations

import os
import sys
import time
from pathlib import Path

JARVIS_ROOT = Path(os.environ.get("AIOS_JARVIS_ROOT", r"Z:\jarvis-assistant-vocal"))
MODEL_NAME = os.environ.get("AIOS_STT_MODEL", "medium")
if not JARVIS_ROOT.is_dir():
    raise SystemExit("Dossier Jarvis local introuvable; STT non démarré.")
sys.path.insert(0, str(JARVIS_ROOT))

from faster_whisper import WhisperModel  # noqa: E402
from core.aios_stt import demarrer  # noqa: E402


def load_local_model() -> WhisperModel:
    attempts = (("cuda", "float16"), ("cpu", "int8"))
    errors: list[str] = []
    for device, compute_type in attempts:
        try:
            model = WhisperModel(
                MODEL_NAME,
                device=device,
                compute_type=compute_type,
                local_files_only=True,
            )
            print(f"AIOS STT: {MODEL_NAME} prêt sur {device} ({compute_type}).", flush=True)
            return model
        except Exception as exc:  # repli GPU vers CPU, sans réseau
            errors.append(f"{device}: {exc}")
    raise RuntimeError("Impossible de charger le modèle Whisper local: " + " | ".join(errors))


MODEL = load_local_model()


def transcribe(audio_path: str, language: str) -> str:
    segments, _ = MODEL.transcribe(
        audio_path,
        language="en" if language == "en" else "fr",
        beam_size=1,
        vad_filter=True,
        condition_on_previous_text=False,
    )
    return " ".join(segment.text.strip() for segment in segments if segment.text.strip())


demarrer(transcribe, port=8788)
while True:
    time.sleep(60)

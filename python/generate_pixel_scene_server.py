"""
Service local de génération d'images pixel-art pour les Capsules pixel d'AIOS.

Charge UNE SEULE FOIS, au démarrage, un modèle Stable Diffusion XL (base)
avec la LoRA « pixel-art-xl » sur le GPU (RTX 3090), puis répond aux requêtes
du gateway Node (src/pixel-capsules.mjs) en HTTP local, exactement comme le
pont TTS existant répond sur 127.0.0.1:5050.

Démarrage :
    python generate_pixel_scene_server.py

Premier démarrage : télécharge automatiquement, depuis Hugging Face, les poids
du modèle de base (stabilityai/stable-diffusion-xl-base-1.0, ~7 Go) et la LoRA
(nerijs/pixel-art-xl, quelques Mo). Les deux sont sous licence ouverte
(CreativeML OpenRAIL / OpenRAIL++) et ne nécessitent NI compte NI connexion
Hugging Face : le téléchargement se fait tout seul au premier lancement.
Les démarrages suivants sont rapides (poids mis en cache localement).

Voir CAPSULES_PIXEL_IA.md à la racine du gateway pour l'installation complète.
"""
import argparse
import io
import json
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

MODEL_ID = "stabilityai/stable-diffusion-xl-base-1.0"
LORA_REPO = "nerijs/pixel-art-xl"
LORA_WEIGHT = "pixel-art-xl.safetensors"
LORA_TRIGGER = "pixel art"

STATE = {"pipe": None, "loading": True, "error": None}


def load_pipeline():
    try:
        import torch
        from diffusers import StableDiffusionXLPipeline

        if not torch.cuda.is_available():
            raise RuntimeError(
                "aucun GPU CUDA détecté par PyTorch — vérifie les pilotes NVIDIA et "
                "que torch a bien été installé avec le support CUDA (voir CAPSULES_PIXEL_IA.md)"
            )

        print(f"[pixel-ai] GPU détecté : {torch.cuda.get_device_name(0)}")
        print("[pixel-ai] chargement de SDXL + LoRA pixel-art-xl... "
              "(peut prendre plusieurs minutes la 1re fois : téléchargement des poids)")
        pipe = StableDiffusionXLPipeline.from_pretrained(
            MODEL_ID, torch_dtype=torch.float16, variant="fp16", use_safetensors=True,
        )
        pipe.load_lora_weights(LORA_REPO, weight_name=LORA_WEIGHT, adapter_name="pixel")
        pipe.set_adapters(["pixel"], adapter_weights=[1.2])
        pipe = pipe.to("cuda")
        pipe.enable_attention_slicing()
        STATE["pipe"] = pipe
        STATE["loading"] = False
        print("[pixel-ai] modèle prêt sur GPU — le service peut générer des images.")
    except Exception as exc:  # noqa: BLE001
        STATE["error"] = str(exc)
        STATE["loading"] = False
        print(f"[pixel-ai] ERREUR de chargement : {exc}")


class Handler(BaseHTTPRequestHandler):
    def _json(self, status, payload):
        body = json.dumps(payload).encode("utf-8")
        self.send_response(status)
        self.send_header("content-type", "application/json; charset=utf-8")
        self.send_header("content-length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        if self.path == "/health":
            self._json(200, {"ready": STATE["pipe"] is not None, "loading": STATE["loading"], "error": STATE["error"]})
        else:
            self._json(404, {"error": "introuvable"})

    def do_POST(self):
        if self.path != "/v1/images/generate":
            self._json(404, {"error": "introuvable"})
            return
        if STATE["pipe"] is None:
            self._json(503, {"error": STATE["error"] or "modèle en cours de chargement, réessayez dans un instant"})
            return
        try:
            import torch

            length = int(self.headers.get("content-length", "0"))
            data = json.loads(self.rfile.read(length).decode("utf-8")) if length else {}
            prompt = f"{LORA_TRIGGER}, {data.get('prompt', '')}".strip(", ")
            negative = data.get("negative") or "blurry, photo, realistic, 3d render, text, watermark, low quality"
            width = int(data.get("width", 896))
            height = int(data.get("height", 1152))
            steps = max(1, min(60, int(data.get("steps", 28))))
            guidance = float(data.get("guidance", 7.0))
            seed = int(data.get("seed", 0)) or int(time.time())
            generator = torch.Generator(device="cuda").manual_seed(seed)
            with torch.inference_mode():
                image = STATE["pipe"](
                    prompt=prompt, negative_prompt=negative,
                    width=width, height=height, num_inference_steps=steps,
                    guidance_scale=guidance, generator=generator,
                ).images[0]
            buf = io.BytesIO()
            image.save(buf, format="PNG")
            payload = buf.getvalue()
            self.send_response(200)
            self.send_header("content-type", "image/png")
            self.send_header("content-length", str(len(payload)))
            self.end_headers()
            self.wfile.write(payload)
        except Exception as exc:  # noqa: BLE001
            self._json(500, {"error": str(exc)[:500]})

    def log_message(self, fmt, *args):
        pass  # silence les logs HTTP par défaut (trop verbeux pour un usage en continu)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--port", type=int, default=5051)
    args = parser.parse_args()
    threading.Thread(target=load_pipeline, daemon=True).start()
    server = ThreadingHTTPServer(("127.0.0.1", args.port), Handler)
    print(f"[pixel-ai] service d'images pixel-art démarré sur http://127.0.0.1:{args.port}")
    print("[pixel-ai] laisse ce terminal ouvert pendant que tu génères des capsules pixel.")
    server.serve_forever()


if __name__ == "__main__":
    main()

import sys

path = sys.argv[1]
with open(path, 'r', encoding='utf-8') as f:
    content = f.read()

ANCHOR = "  & $tailscaleExe serve --bg --yes --set-path /centre-lecture.js http://127.0.0.1:8787/centre-lecture.js | Out-Null\n"
if ANCHOR not in content:
    print('ANCHOR_NOT_FOUND'); sys.exit(1)

PATHS = [
    '/pdfjs/pdf.mjs',
    '/pdfjs/pdf.worker.mjs',
    '/api/reading-center',
    '/voice-api/reading-center',
    '/api/reading-center/prepare',
    '/voice-api/reading-center/prepare',
    '/api/reading-center/render',
    '/voice-api/reading-center/render',
    '/api/reading-center/progress',
    '/voice-api/reading-center/progress',
    '/api/reading-center/sync',
    '/voice-api/reading-center/sync',
    '/api/reading-center/markers',
    '/voice-api/reading-center/markers',
    '/api/reading-center/passages',
    '/voice-api/reading-center/passages',
    '/api/reading-center/voice-marker',
    '/voice-api/reading-center/voice-marker',
    '/api/reading-center/evidence',
    '/voice-api/reading-center/evidence',
]

ADDITION_LINES = ["  # --- Centre de lecture / PDF.js (routes jamais declarees, cause de l'erreur de chargement du module pdf.mjs) ---\n"]
for p in PATHS:
    ADDITION_LINES.append(f"  & $tailscaleExe serve --bg --yes --set-path {p} http://127.0.0.1:8787{p} | Out-Null\n")
ADDITION = ''.join(ADDITION_LINES)

content = content.replace(ANCHOR, ANCHOR + ADDITION, 1)

with open(path, 'w', encoding='utf-8') as f:
    f.write(content)
print('PATCHED_OK')

import sys

path = sys.argv[1]
with open(path, 'r', encoding='utf-8') as f:
    content = f.read()

ANCHOR = "  & $tailscaleExe serve --bg --yes --set-path /voice-api/capsules-pixel/file http://127.0.0.1:8787/voice-api/capsules-pixel/file | Out-Null\n"
if ANCHOR not in content:
    print('ANCHOR_NOT_FOUND'); sys.exit(1)

ADDITION = (
    "  & $tailscaleExe serve --bg --yes --set-path /diaporama http://127.0.0.1:8787/diaporama | Out-Null\n"
    "  & $tailscaleExe serve --bg --yes --set-path /diaporama.html http://127.0.0.1:8787/diaporama.html | Out-Null\n"
    "  & $tailscaleExe serve --bg --yes --set-path /diaporama.css http://127.0.0.1:8787/diaporama.css | Out-Null\n"
    "  & $tailscaleExe serve --bg --yes --set-path /diaporama.js http://127.0.0.1:8787/diaporama.js | Out-Null\n"
    "  & $tailscaleExe serve --bg --yes --set-path /api/diaporama http://127.0.0.1:8787/api/diaporama | Out-Null\n"
    "  & $tailscaleExe serve --bg --yes --set-path /api/diaporama/status http://127.0.0.1:8787/api/diaporama/status | Out-Null\n"
    "  & $tailscaleExe serve --bg --yes --set-path /api/diaporama/file http://127.0.0.1:8787/api/diaporama/file | Out-Null\n"
    "  & $tailscaleExe serve --bg --yes --set-path /voice-api/diaporama http://127.0.0.1:8787/voice-api/diaporama | Out-Null\n"
    "  & $tailscaleExe serve --bg --yes --set-path /voice-api/diaporama/status http://127.0.0.1:8787/voice-api/diaporama/status | Out-Null\n"
    "  & $tailscaleExe serve --bg --yes --set-path /voice-api/diaporama/file http://127.0.0.1:8787/voice-api/diaporama/file | Out-Null\n"
)
content = content.replace(ANCHOR, ANCHOR + ADDITION, 1)

with open(path, 'w', encoding='utf-8') as f:
    f.write(content)
print('PATCHED_OK')

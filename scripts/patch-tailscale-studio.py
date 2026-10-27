import sys

path = sys.argv[1]
with open(path, 'r', encoding='utf-8') as f:
    content = f.read()

ANCHOR = "  & $tailscaleExe serve --bg --yes --set-path /voice-api/diaporama/file http://127.0.0.1:8787/voice-api/diaporama/file | Out-Null\n"
if ANCHOR not in content:
    print('ANCHOR_NOT_FOUND'); sys.exit(1)

ADDITION = (
    "  & $tailscaleExe serve --bg --yes --set-path /studio http://127.0.0.1:8787/studio | Out-Null\n"
    "  & $tailscaleExe serve --bg --yes --set-path /studio.html http://127.0.0.1:8787/studio.html | Out-Null\n"
    "  & $tailscaleExe serve --bg --yes --set-path /studio.css http://127.0.0.1:8787/studio.css | Out-Null\n"
    "  & $tailscaleExe serve --bg --yes --set-path /studio.js http://127.0.0.1:8787/studio.js | Out-Null\n"
)
content = content.replace(ANCHOR, ANCHOR + ADDITION, 1)

with open(path, 'w', encoding='utf-8') as f:
    f.write(content)
print('PATCHED_OK')

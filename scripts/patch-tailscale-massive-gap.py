import sys

ps1_path = sys.argv[1]
missing_txt_path = sys.argv[2]

with open(ps1_path, 'r', encoding='utf-8') as f:
    content = f.read()

ANCHOR = "  & $tailscaleExe serve --bg --yes --set-path /api/library http://127.0.0.1:8787/api/library | Out-Null\n"
if content.count(ANCHOR) != 1:
    print('ANCHOR_COUNT_WRONG', content.count(ANCHOR)); sys.exit(1)

with open(missing_txt_path, 'r', encoding='utf-8') as f:
    missing_lines = f.read()

HEADER = ("\n  # --- Rattrapage massif (27/10/2026) : 458 routes declarees cote Node mais\n"
          "  # jamais enregistrees cote Tailscale Serve, detectees par\n"
          "  # scripts/check_tailscale_routes.py. Idempotent, sans danger a repeter. ---\n")

content = content.replace(ANCHOR, ANCHOR + HEADER + missing_lines, 1)

with open(ps1_path, 'w', encoding='utf-8') as f:
    f.write(content)
print('PATCHED_OK')

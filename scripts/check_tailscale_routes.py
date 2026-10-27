"""
Compare les routes HTTP declarees dans src/voice-console.mjs aux routes
enregistrees dans scripts/apply-tailscale-routes.ps1, pour detecter les
oublis (fonctionnalite ajoutee cote Node mais jamais exposee via Tailscale
Serve) avant qu'ils ne causent une panne en usage reel.

Usage : python3 check_tailscale_routes.py
"""
import re
import os

BASE = os.path.expanduser('~/mnt/z/AIOS/06_ASSISTANTS/07_TOOLS/aios_gateway')
VOICE_CONSOLE = os.path.join(BASE, 'src', 'voice-console.mjs')
TAILSCALE_SCRIPT = os.path.join(BASE, 'scripts', 'apply-tailscale-routes.ps1')

# Capture toutes les occurrences de url.pathname === '/xxx' (ou guillemets doubles)
PATHNAME_EQ_RE = re.compile(r"""url\.pathname\s*===\s*['"](/[^'"]*)['"]""")
# Capture le style ['/a','/b',...].includes(url.pathname)
PATHNAME_INCLUDES_RE = re.compile(r"""\[([^\]]*)\]\.includes\(url\.pathname\)""")
QUOTED_ITEM_RE = re.compile(r"""['"](/[^'"]*)['"]""")
# Capture les chemins statiques enregistres via --set-path /xxx
SETPATH_RE = re.compile(r"""--set-path\s+(/\S+)""")


def extract_declared_routes(source_text):
    routes = set(PATHNAME_EQ_RE.findall(source_text))
    for array_body in PATHNAME_INCLUDES_RE.findall(source_text):
        routes.update(QUOTED_ITEM_RE.findall(array_body))
    return routes

# Prefixes legitimement exclus (routes dynamiques avec parametres en query
# string uniquement, jamais en segment de chemin dans ce projet - donc rien
# a exclure a priori, mais on garde la porte ouverte si besoin).
IGNORE_EXACT = set()


def main():
    voice_console = open(VOICE_CONSOLE, encoding='utf-8').read()
    tailscale_script = open(TAILSCALE_SCRIPT, encoding='utf-8').read()

    declared_routes = sorted(extract_declared_routes(voice_console) - IGNORE_EXACT)
    registered_routes = sorted(set(SETPATH_RE.findall(tailscale_script)))

    declared_set = set(declared_routes)
    registered_set = set(registered_routes)

    missing = sorted(declared_set - registered_set)
    stale = sorted(registered_set - declared_set)

    print(f"Routes declarees dans voice-console.mjs : {len(declared_set)}")
    print(f"Routes enregistrees dans apply-tailscale-routes.ps1 : {len(registered_set)}")
    print()
    if missing:
        print(f"⚠️  {len(missing)} route(s) declaree(s) cote Node mais JAMAIS enregistree(s) cote Tailscale")
        print("   (= inaccessibles depuis l'URL Tailscale, meme si elles marchent en 127.0.0.1) :")
        for route in missing:
            print(f"   - {route}")
    else:
        print("✅ Aucune route manquante : tout ce qui est declare cote Node est aussi enregistre cote Tailscale.")
    print()
    if stale:
        print(f"ℹ️  {len(stale)} route(s) enregistree(s) cote Tailscale mais plus trouvee(s) dans le code "
              f"(probablement une route renommee/supprimee - verification manuelle conseillee, pas forcement un bug) :")
        for route in stale:
            print(f"   - {route}")

    if missing:
        ps1_lines_path = os.path.join(BASE, 'scripts', 'missing-tailscale-routes.ps1.txt')
        with open(ps1_lines_path, 'w', encoding='utf-8') as f:
            for route in missing:
                f.write(f"  & $tailscaleExe serve --bg --yes --set-path {route} http://127.0.0.1:8787{route} | Out-Null\n")
        print(f"\n📝 Lignes PowerShell pretes a inserer ecrites dans : {ps1_lines_path}")


if __name__ == '__main__':
    main()

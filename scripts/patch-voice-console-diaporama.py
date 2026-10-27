import sys

path = sys.argv[1]
with open(path, 'r', encoding='utf-8') as f:
    content = f.read()

# 1) import
OLD_IMPORT = "import {createPixelCapsuleManager} from './pixel-capsules.mjs';"
NEW_IMPORT = "import {createPixelCapsuleManager} from './pixel-capsules.mjs';\nimport {createDiaporamaManager} from './diaporama.mjs';"
if OLD_IMPORT not in content:
    print('IMPORT_NOT_FOUND'); sys.exit(1)
content = content.replace(OLD_IMPORT, NEW_IMPORT, 1)

# 2) manager instantiation
OLD_MANAGER = """const pixelCapsuleManager = createPixelCapsuleManager({
  ttsRegistry,
  learningProvider:getLearningState,
  hypothesesProvider:()=>thesisHypotheses.read(),
  libraryProvider:listLibrary,
  canRunHeavy:isHeavyWorkAllowed,
  chat:podcastChat,
  sourceResolver:resolvePodcastSourcesIsolated
});"""
NEW_MANAGER = OLD_MANAGER + """
const diaporamaManager = createDiaporamaManager({
  learningProvider:getLearningState,
  hypothesesProvider:()=>thesisHypotheses.read(),
  libraryProvider:listLibrary
});"""
if OLD_MANAGER not in content:
    print('MANAGER_NOT_FOUND'); sys.exit(1)
content = content.replace(OLD_MANAGER, NEW_MANAGER, 1)

# 3) routes — inserted right after the capsules-pixel file route block, mirroring its pattern
OLD_ROUTES_ANCHOR = """  if (req.method === 'GET' && url.pathname === '/capsules-pixel.css') {"""
NEW_ROUTES = """  if (req.method === 'GET' && url.pathname === '/diaporama.css') {
    res.writeHead(200,{'content-type':'text/css; charset=utf-8','cache-control':'no-store'}); return fs.createReadStream(path.join(PUBLIC,'diaporama.css')).pipe(res);
  }
  if (req.method === 'GET' && url.pathname === '/diaporama.js') {
    res.writeHead(200,{'content-type':'application/javascript; charset=utf-8','cache-control':'no-store'}); return fs.createReadStream(path.join(PUBLIC,'diaporama.js')).pipe(res);
  }
  if (req.method === 'GET' && ['/diaporama','/diaporama.html'].includes(url.pathname)) {
    if (!trustedPodcastRequest(req)) return reply(res,403,{error:'accès doctoral réservé au PC local et aux identités Tailscale'});
    res.writeHead(200, podcastPageHeaders()); return fs.createReadStream(path.join(PUBLIC,'diaporama.html')).pipe(res);
  }
  if (req.method === 'GET' && (url.pathname === '/api/diaporama' || url.pathname === '/voice-api/diaporama')) {
    if (!trustedPodcastRequest(req)) return reply(res,403,{error:'accès refusé'});
    try { return reply(res, 200, {catalog:diaporamaManager.catalog(), items:diaporamaManager.list()}); }
    catch (error) { return reply(res, 500, {error:`diaporamas indisponibles (${error.message})`}); }
  }
  if (req.method === 'POST' && (url.pathname === '/api/diaporama' || url.pathname === '/voice-api/diaporama')) {
    if (!trustedPodcastRequest(req,{mutation:true})) return reply(res,403,{error:'accès refusé'});
    try {
      const body = await readJson(req);
      const meta = diaporamaManager.render(String(body.course_id||''));
      return reply(res, 200, meta);
    } catch (error) { return reply(res, 400, {error:`génération refusée (${error.message})`}); }
  }
  if (req.method === 'GET' && (url.pathname === '/api/diaporama/status' || url.pathname === '/voice-api/diaporama/status')) {
    if (!trustedPodcastRequest(req)) return reply(res,403,{error:'accès refusé'});
    try { return reply(res, 200, diaporamaManager.get(url.searchParams.get('id'))); }
    catch (error) { return reply(res, 404, {error:`diaporama introuvable (${error.message})`}); }
  }
  if (req.method === 'DELETE' && (url.pathname === '/api/diaporama' || url.pathname === '/voice-api/diaporama')) {
    if (!trustedPodcastRequest(req,{mutation:true})) return reply(res,403,{error:'accès refusé'});
    try { return reply(res, 200, diaporamaManager.remove(url.searchParams.get('id'))); }
    catch (error) { return reply(res, 400, {success:false,error:`suppression impossible (${error.message})`}); }
  }
  if (req.method === 'GET' && (url.pathname === '/api/diaporama/file' || url.pathname === '/voice-api/diaporama/file')) {
    if (!trustedPodcastRequest(req)) return reply(res, 403, {error:'accès refusé'});
    try {
      const item = diaporamaManager.resolveFile(url.searchParams.get('id'));
      const download = url.searchParams.get('download') === '1';
      const disposition = download ? 'attachment' : item.disposition;
      const responseName = download ? item.name : item.name;
      res.writeHead(200, {
        'content-type':item.type, 'content-disposition':`${disposition}; filename*=UTF-8''${encodeURIComponent(responseName)}`,
        'cache-control':'private, no-store', 'x-content-type-options':'nosniff', 'content-length':item.size
      });
      return fs.createReadStream(item.file).pipe(res);
    } catch (error) { return reply(res, 404, {error:`fichier indisponible (${error.message})`}); }
  }
""" + OLD_ROUTES_ANCHOR

if OLD_ROUTES_ANCHOR not in content:
    print('ROUTES_ANCHOR_NOT_FOUND'); sys.exit(1)
content = content.replace(OLD_ROUTES_ANCHOR, NEW_ROUTES, 1)

with open(path, 'w', encoding='utf-8') as f:
    f.write(content)
print('PATCHED_OK')

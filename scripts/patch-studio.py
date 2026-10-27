import sys

path = sys.argv[1]
with open(path, 'r', encoding='utf-8') as f:
    content = f.read()

ANCHOR = """  if (req.method === 'GET' && url.pathname === '/diaporama.css') {"""
NEW_ROUTES = """  if (req.method === 'GET' && url.pathname === '/studio.css') {
    res.writeHead(200,{'content-type':'text/css; charset=utf-8','cache-control':'no-store'}); return fs.createReadStream(path.join(PUBLIC,'studio.css')).pipe(res);
  }
  if (req.method === 'GET' && url.pathname === '/studio.js') {
    res.writeHead(200,{'content-type':'application/javascript; charset=utf-8','cache-control':'no-store'}); return fs.createReadStream(path.join(PUBLIC,'studio.js')).pipe(res);
  }
  if (req.method === 'GET' && ['/studio','/studio.html'].includes(url.pathname)) {
    if (!trustedPodcastRequest(req)) return reply(res,403,{error:'accès doctoral réservé au PC local et aux identités Tailscale'});
    res.writeHead(200, podcastPageHeaders()); return fs.createReadStream(path.join(PUBLIC,'studio.html')).pipe(res);
  }
""" + ANCHOR

if ANCHOR not in content:
    print('ANCHOR_NOT_FOUND'); sys.exit(1)
content = content.replace(ANCHOR, NEW_ROUTES, 1)

with open(path, 'w', encoding='utf-8') as f:
    f.write(content)
print('PATCHED_OK')

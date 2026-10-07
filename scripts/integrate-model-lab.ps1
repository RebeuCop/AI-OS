$ErrorActionPreference='Stop';$root='Z:\AIOS\06_ASSISTANTS\07_TOOLS\aios_gateway';$utf8=New-Object Text.UTF8Encoding($false)
function Replace-Exact($file,$old,$new){$text=[IO.File]::ReadAllText($file);if(-not $text.Contains($old)){throw "Ancre absente : $file"};[IO.File]::WriteAllText($file,$text.Replace($old,$new),$utf8)}
$server=Join-Path $root 'src\voice-console.mjs';$old="import {getDoctoralAnalysis,listDoctoralAnalyses,runDoctoralAnalysis} from './doctoral-analysis-workshop.mjs';";Replace-Exact $server $old ($old+"`nimport {listModelBenchmarks,runModelBenchmark} from './model-lab.mjs';")
$anchor="async function doctoralAnalysisChat({system,user,maxTokens=3200,purpose='synthesis'}) {"
$block=@'
async function modelLabChat({model,system,user}) {
  const started=Date.now();
  const response=await fetch(OLLAMA,{method:'POST',signal:AbortSignal.timeout(Number(process.env.AIOS_MODEL_LAB_TIMEOUT_MS||300000)),headers:{'content-type':'application/json'},body:JSON.stringify({model,stream:false,think:false,keep_alive:'0',options:{num_ctx:16384,num_predict:1800,temperature:.2},messages:[{role:'system',content:system},{role:'user',content:user}]})});
  if(!response.ok)throw new Error(`Ollama HTTP ${response.status}`);const body=await response.json();const content=String(body?.message?.content||'').trim();if(!content)throw new Error('réponse vide');return content;
}

'@
Replace-Exact $server $anchor ($block+$anchor)
$route="  if (req.method === 'GET' && (url.pathname === '/api/mobile-sync/catalog' || url.pathname === '/voice-api/mobile-sync/catalog')) {"
$routes=@'
  if (req.method === 'GET' && (url.pathname === '/laboratoire-modeles' || url.pathname === '/laboratoire-modeles.html')) {
    if(!trustedPodcastRequest(req))return reply(res,403,{error:'accès privé requis'});res.writeHead(200,podcastPageHeaders());return fs.createReadStream(path.join(PUBLIC,'laboratoire-modeles.html')).pipe(res);
  }
  if (req.method === 'GET' && (url.pathname === '/api/model-lab' || url.pathname === '/voice-api/model-lab')) {
    if(!trustedPodcastRequest(req))return reply(res,403,{error:'accès refusé'});return reply(res,200,listModelBenchmarks());
  }
  if (req.method === 'POST' && (url.pathname === '/api/model-lab/run' || url.pathname === '/voice-api/model-lab/run')) {
    if(!trustedPodcastRequest(req,{mutation:true}))return reply(res,403,{error:'accès refusé'});
    try{const input=await readJson(req);const resolved=resolveLibraryFile(input.document_id);const benchmark=await runModelBenchmark({...input,source_paths:[resolved.fullPath]},{chat:modelLabChat,endpoint:OLLAMA});return reply(res,201,{success:true,benchmark});}catch(error){return reply(res,400,{success:false,error:'comparaison impossible ('+error.message+')'});}
  }
'@
Replace-Exact $server $route ($routes+$route)
$universe=Join-Path $root 'voice-console\univers.html';$card='<section class="director" data-searchable><div class="core"></div><div><h2>Laboratoire de modèles</h2><p>Comparer Qwen, Gemma et Mistral sur le même document avant de modifier le modèle directeur.</p></div><a class="button" href="/laboratoire-modeles">Comparer les modèles</a></section>';$u=[IO.File]::ReadAllText($universe);$marker='href="/analyse-doctorale"';if(-not $u.Contains($marker)){throw 'Carte atelier absente'};$pos=$u.IndexOf('</section>',$u.IndexOf($marker))+10;$u=$u.Insert($pos,"`n$card");[IO.File]::WriteAllText($universe,$u,$utf8)
$package=Join-Path $root 'package.json';$p=Get-Content -LiteralPath $package -Raw|ConvertFrom-Json;$p.scripts|Add-Member -NotePropertyName 'check:models' -NotePropertyValue 'node --check src/model-lab.mjs && node --check voice-console/laboratoire-modeles.js && node --check src/voice-console.mjs && node tests/model-lab-contract.mjs && node tests/model-lab-ui-contract.mjs';$p.scripts.'check:all'=$p.scripts.'check:all'+' && npm run check:models';[IO.File]::WriteAllText($package,($p|ConvertTo-Json -Depth 20)+"`n",$utf8);'model-lab integration: OK'

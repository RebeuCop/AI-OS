$ErrorActionPreference = 'Stop'
$root = 'Z:\AIOS\06_ASSISTANTS\07_TOOLS\aios_gateway'
$utf8 = New-Object System.Text.UTF8Encoding($false)
function Replace-Exact([string]$file,[string]$old,[string]$new) {
  $text = [IO.File]::ReadAllText($file)
  if (-not $text.Contains($old)) { throw "Ancre absente dans $file" }
  [IO.File]::WriteAllText($file,$text.Replace($old,$new),$utf8)
}
$server = Join-Path $root 'src\voice-console.mjs'
$importOld = "import {createZoteroReadingNote,listZoteroReadingNotes} from './zotero-reading-notes.mjs';"
$importNew = $importOld + "`nimport {getDoctoralAnalysis,listDoctoralAnalyses,runDoctoralAnalysis} from './doctoral-analysis-workshop.mjs';"
Replace-Exact $server $importOld $importNew
$functionAnchor = "const podcastManager = createPodcastManager({"
$functionBlock = @'
async function doctoralAnalysisChat({system,user,maxTokens=3200,purpose='synthesis'}) {
  const model=purpose==='synthesis'
    ? (process.env.AIOS_DOCTORAL_SYNTHESIS_MODEL||WRITING_MODEL)
    : (process.env.AIOS_DOCTORAL_ANALYSIS_MODEL||'qwen3.5:9b-q8_0');
  const response=await fetch(OLLAMA,{
    method:'POST',signal:AbortSignal.timeout(Number(process.env.AIOS_DOCTORAL_ANALYSIS_TIMEOUT_MS||300000)),
    headers:{'content-type':'application/json'},
    body:JSON.stringify({model,stream:false,think:false,format:'json',keep_alive:'5m',options:{num_ctx:24576,num_predict:Math.max(900,Math.min(Number(maxTokens||3200),5200))},messages:[{role:'system',content:system},{role:'user',content:user}]})
  });
  if(!response.ok)throw new Error(`moteur doctoral HTTP ${response.status}`);
  const body=await response.json(); const content=String(body?.message?.content||'').trim();
  if(!content)throw new Error('réponse doctorale vide');
  return content;
}

'@
Replace-Exact $server $functionAnchor ($functionBlock + $functionAnchor)
$routeAnchor = "  if (req.method === 'GET' && (url.pathname === '/api/mobile-sync/catalog' || url.pathname === '/voice-api/mobile-sync/catalog')) {"
$routeBlock = @'
  if (req.method === 'GET' && (url.pathname === '/analyse-doctorale' || url.pathname === '/analyse-doctorale.html')) {
    if (!trustedPodcastRequest(req)) return reply(res,403,{error:'accès doctoral réservé au PC local et aux identités Tailscale'});
    res.writeHead(200,podcastPageHeaders()); return fs.createReadStream(path.join(PUBLIC,'analyse-doctorale.html')).pipe(res);
  }
  if (req.method === 'GET' && (url.pathname === '/api/doctoral-analysis' || url.pathname === '/voice-api/doctoral-analysis')) {
    if (!trustedPodcastRequest(req)) return reply(res,403,{error:'accès refusé'});
    try { const id=url.searchParams.get('id'); return reply(res,200,id?getDoctoralAnalysis(id):listDoctoralAnalyses()); }
    catch(error){return reply(res,404,{error:'analyse indisponible ('+error.message+')'});}
  }
  if (req.method === 'POST' && (url.pathname === '/api/doctoral-analysis' || url.pathname === '/voice-api/doctoral-analysis')) {
    if (!trustedPodcastRequest(req,{mutation:true})) return reply(res,403,{error:'accès refusé'});
    try {
      const input=await readJson(req); const source_paths=[];
      for(const id of Array.isArray(input.document_ids)?input.document_ids:[]) source_paths.push(resolveLibraryFile(id).fullPath);
      const analysis=await runDoctoralAnalysis({...input,source_paths},{chat:doctoralAnalysisChat,endpoint:OLLAMA});
      return reply(res,201,{success:true,analysis});
    } catch(error){return reply(res,400,{success:false,error:'analyse impossible ('+error.message+')'});}
  }
'@
Replace-Exact $server $routeAnchor ($routeBlock + $routeAnchor)
$package = Join-Path $root 'package.json'
$oldCheck = 'node --check src/doctoral-coherence.mjs && node --check voice-console/coherence-doctorale.js && node --check src/voice-console.mjs && node tests/doctoral-coherence-contract.mjs && node tests/doctoral-coherence-ui-contract.mjs'
$newCheck = 'node --check src/doctoral-coherence.mjs && node --check src/doctoral-analysis-workshop.mjs && node --check voice-console/coherence-doctorale.js && node --check voice-console/analyse-doctorale.js && node --check src/voice-console.mjs && node tests/doctoral-coherence-contract.mjs && node tests/doctoral-coherence-ui-contract.mjs && node tests/doctoral-analysis-workshop-contract.mjs && node tests/doctoral-analysis-workshop-ui-contract.mjs'
Replace-Exact $package $oldCheck $newCheck
$universe = Join-Path $root 'voice-console\univers.html'
$universeAnchor = '<section class="director" data-searchable><div class="core"></div><div><h2>Matrice de cohérence doctorale</h2><p>Relier chaque hypothèse aux affirmations, preuves, contre-preuves, concepts et chapitres, puis repérer la prochaine lacune à traiter.</p></div><a class="button" href="/coherence-doctorale">Examiner la cohérence</a></section>'
$analysisExtra = @'
<section class="director" data-searchable><div class="core"></div><div><h2>Atelier d analyse doctorale</h2><p>Comparer les documents, expliciter leurs concepts et articulations, puis confronter la synthese a une contre-analyse sourcee.</p></div><a class="button" href="/analyse-doctorale">Analyser un corpus</a></section>
'@
$analysisCard = $universeAnchor + "`n" + $analysisExtra.Trim()
Replace-Exact $universe $universeAnchor $analysisCard
Write-Output 'doctoral-analysis integration: OK'

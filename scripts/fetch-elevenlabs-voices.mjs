const endpoints = [
  'https://api.elevenlabs.io/v2/voices?page_size=100',
  'https://api.elevenlabs.io/v1/voices'
];

function safeDetail(value, apiKey) {
  return String(value || '')
    .replaceAll(String(apiKey || ''), '[redacted]')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 700);
}

export async function fetchElevenLabsVoices({apiKey, fetchImpl=fetch} = {}) {
  if (!apiKey) throw new Error('Cle ElevenLabs absente.');
  const failures=[];
  for (const endpoint of endpoints) {
    let response;
    try {
      response=await fetchImpl(endpoint,{
        method:'GET',
        headers:{'xi-api-key':apiKey,'accept':'application/json'},
        signal:AbortSignal.timeout(30000)
      });
    } catch(error) {
      failures.push(`${endpoint}: reseau ${safeDetail(error.message,apiKey)}`);
      continue;
    }
    const raw=await response.text();
    if (!response.ok) {
      failures.push(`${endpoint}: HTTP ${response.status} ${safeDetail(raw,apiKey)}`);
      if ([401,403].includes(response.status)) break;
      continue;
    }
    let payload;
    try { payload=JSON.parse(raw); }
    catch { throw new Error('ElevenLabs a renvoye une reponse non JSON.'); }
    const voices=Array.isArray(payload.voices) ? payload.voices : [];
    return {voices,endpoint};
  }
  throw new Error(`Validation ElevenLabs refusee. ${failures.join(' | ')}`);
}

if (process.argv[1] && import.meta.url === new URL(`file:///${process.argv[1].replaceAll('\\','/')}`).href) {
  try {
    const result=await fetchElevenLabsVoices({apiKey:process.env.ELEVENLABS_API_KEY});
    process.stdout.write(JSON.stringify(result));
  } catch(error) {
    process.stderr.write(String(error?.message || error));
    process.exitCode=1;
  }
}

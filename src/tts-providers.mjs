const DEFAULT_LOCAL_ENDPOINT = process.env.AIOS_TTS_ENDPOINT || 'http://127.0.0.1:5050/v1/audio/speech';

function cleanText(value, limit = 3200) {
  return String(value ?? '').replace(/https?:\/\/\S+/g, '').replace(/[`*_#>|]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, limit);
}

async function fetchAudio(url, options, {timeoutMs = 60000, attempts = 3} = {}) {
  let lastError;
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    try {
      const timeoutSignal = AbortSignal.timeout(timeoutMs);
      const signal = options?.signal ? AbortSignal.any([options.signal, timeoutSignal]) : timeoutSignal;
      const response = await fetch(url, {...options, signal});
      if (!response.ok) throw new Error(`TTS HTTP ${response.status}`);
      const audio = Buffer.from(await response.arrayBuffer());
      if (!audio.length) throw new Error('synthèse vocale vide');
      return audio;
    } catch (error) {
      lastError = error;
      if (options?.signal?.aborted || error?.name === 'AbortError') throw error;
      if (attempt < attempts) await new Promise(resolve => setTimeout(resolve, 800 * attempt));
    }
  }
  throw lastError;
}

function configuredElevenVoices(env) {
  try {
    const parsed = JSON.parse(env.AIOS_ELEVENLABS_VOICES_JSON || '{}');
    return Object.entries(parsed).map(([id, label]) => ({id, label: String(label)})).filter(item => item.id && item.label).slice(0, 12);
  } catch {
    return [];
  }
}

export function createTtsRegistry({env = process.env, fetchAudioImpl = fetchAudio} = {}) {
  const localVoices = [
    {id: 'fr-FR-RemyMultilingualNeural', label: 'Rémy · français'},
    {id: 'fr-FR-VivienneMultilingualNeural', label: 'Vivienne · français'},
    {id: 'fr-FR-DeniseNeural', label: 'Denise · français'},
    {id: 'en-GB-SoniaNeural', label: 'Sonia · anglais'}
  ];
  const elevenVoices = configuredElevenVoices(env);
  const providers = {
    local: {
      id: 'local', label: 'Passerelle AIOS · Microsoft Edge TTS', configured: true, paid: false, voices: localVoices,
      async synthesize({text, voice, signal}) {
        const input = cleanText(text);
        if (!input) throw new Error('segment vocal vide');
        const selected = localVoices.some(item => item.id === voice) ? voice : localVoices[0].id;
        return fetchAudioImpl(DEFAULT_LOCAL_ENDPOINT, {
          method: 'POST',
          headers: {'content-type': 'application/json', authorization: 'Bearer aios-local-tts'},
          body: JSON.stringify({model: 'tts-1', voice: selected, input, response_format: 'mp3'}),
          signal
        }, {timeoutMs: Number(env.AIOS_TTS_TIMEOUT_MS || 90000)});
      },
      estimate() { return {currency: 'EUR', amount: 0, basis: 'local'}; }
    },
    elevenlabs: {
      id: 'elevenlabs', label: 'ElevenLabs', configured: Boolean(env.ELEVENLABS_API_KEY && elevenVoices.length), paid: true, voices: elevenVoices,
      async synthesize({text, voice, signal}) {
        if (!env.ELEVENLABS_API_KEY) throw new Error('clé ElevenLabs absente');
        if (!elevenVoices.some(item => item.id === voice)) throw new Error('voix ElevenLabs non configurée');
        const input = cleanText(text, 4800);
        const endpoint = `https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(voice)}`;
        return fetchAudioImpl(endpoint, {
          method: 'POST',
          headers: {'content-type': 'application/json', accept: 'audio/mpeg', 'xi-api-key': env.ELEVENLABS_API_KEY},
          body: JSON.stringify({text: input, model_id: env.AIOS_ELEVENLABS_MODEL || 'eleven_multilingual_v2', output_format: 'mp3_44100_128'}),
          signal
        }, {timeoutMs: Number(env.AIOS_TTS_TIMEOUT_MS || 120000)});
      },
      estimate(characters) {
        const perThousand = Number(env.AIOS_ELEVENLABS_EUR_PER_1K_CHARS || 0);
        return {currency: 'EUR', amount: perThousand > 0 ? Number((characters / 1000 * perThousand).toFixed(2)) : null, basis: perThousand > 0 ? 'configured_rate' : 'rate_not_configured'};
      }
    },
    openai: {
      id: 'openai', label: 'OpenAI TTS', configured: Boolean(env.OPENAI_API_KEY), paid: true,
      voices: ['alloy','ash','coral','echo','fable','nova','onyx','sage','shimmer'].map(id => ({id, label: id})),
      async synthesize({text, voice, signal}) {
        if (!env.OPENAI_API_KEY) throw new Error('clé OpenAI absente');
        const input = cleanText(text, 4000);
        const selected = this.voices.some(item => item.id === voice) ? voice : 'coral';
        return fetchAudioImpl(env.AIOS_OPENAI_TTS_ENDPOINT || 'https://api.openai.com/v1/audio/speech', {
          method: 'POST',
          headers: {'content-type': 'application/json', authorization: `Bearer ${env.OPENAI_API_KEY}`},
          body: JSON.stringify({model: env.AIOS_OPENAI_TTS_MODEL || 'gpt-4o-mini-tts', voice: selected, input, response_format: 'mp3'}),
          signal
        }, {timeoutMs: Number(env.AIOS_TTS_TIMEOUT_MS || 120000)});
      },
      estimate(characters) {
        const perMillion = Number(env.AIOS_OPENAI_EUR_PER_1M_CHARS || 0);
        return {currency: 'EUR', amount: perMillion > 0 ? Number((characters / 1_000_000 * perMillion).toFixed(2)) : null, basis: perMillion > 0 ? 'configured_rate' : 'rate_not_configured'};
      }
    }
  };

  return {
    publicConfig() {
      return Object.values(providers).map(({id, label, configured, paid, voices}) => ({id, label, configured, paid, voices}));
    },
    estimate(providerId, characters) {
      const provider = providers[providerId] || providers.local;
      return {...provider.estimate(characters), provider: provider.id, paid: provider.paid};
    },
    async synthesize({provider: providerId = 'local', voice, text, signal}) {
      const provider = providers[providerId];
      if (!provider) throw new Error('fournisseur TTS inconnu');
      if (!provider.configured) throw new Error(`fournisseur TTS ${provider.label} non configuré`);
      return provider.synthesize({voice, text, signal});
    }
  };
}

export const __test = {cleanText, configuredElevenVoices};

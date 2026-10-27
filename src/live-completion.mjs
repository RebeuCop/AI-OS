const TERMINAL_PUNCTUATION = /[.!?…»”\])}]\s*$/u;

function clamp(value, minimum, maximum) {
  return Math.max(minimum, Math.min(maximum, Number(value) || minimum));
}

async function readOllamaStream(response, onDelta) {
  if (!response.body) throw new Error('flux moteur indisponible');
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '', content = '', terminal = {};
  while (true) {
    const {value, done} = await reader.read();
    buffer += decoder.decode(value || new Uint8Array(), {stream: !done});
    const lines = buffer.split('\n');
    buffer = lines.pop() || '';
    for (const raw of lines) {
      const line = raw.trim();
      if (!line) continue;
      const event = JSON.parse(line);
      const delta = String(event?.message?.content || '');
      if (delta) { content += delta; if (onDelta) await onDelta(delta); }
      if (event?.done) terminal = event;
    }
    if (done) break;
  }
  if (buffer.trim()) {
    const event = JSON.parse(buffer.trim());
    const delta = String(event?.message?.content || '');
    if (delta) { content += delta; if (onDelta) await onDelta(delta); }
    if (event?.done) terminal = event;
  }
  return {...terminal, message:{...(terminal.message || {}), content}};
}

export function responseNeedsContinuation(body = {}, content = '', tokenBudget = 0) {
  const reason = String(body.done_reason || body.stop_reason || '').toLowerCase();
  if (['length', 'max_tokens', 'token_limit'].includes(reason)) return true;
  const text = String(content).trim();
  const incompleteEnding = text.length >= 120 && !TERMINAL_PUNCTUATION.test(text);
  if (incompleteEnding && (!reason || reason === 'stop')) return true;
  const used = Number(body.eval_count || body.output_tokens || 0);
  return Boolean(tokenBudget && used >= Math.max(1, tokenBudget - 4) && incompleteEnding);
}

export function mergeContinuation(previous = '', next = '') {
  const left = String(previous).trimEnd();
  let right = String(next).trimStart()
    .replace(/^(?:suite|continuation)\s*[:\-–—]\s*/iu, '')
    .replace(/^je (?:poursuis|continue)(?: exactement)?(?: la réponse)?\s*[:\-–—]?\s*/iu, '');
  if (!left) return right;
  if (!right) return left;
  const maxOverlap = Math.min(500, left.length, right.length);
  for (let size = maxOverlap; size >= 12; size -= 1) {
    if (left.slice(-size).toLocaleLowerCase('fr') === right.slice(0, size).toLocaleLowerCase('fr')) {
      right = right.slice(size).trimStart();
      break;
    }
  }
  return (left + (/\s$/.test(left) || /^[,.;:!?…)]/.test(right) ? '' : ' ') + right).trim();
}

export async function completeOllamaConversation({endpoint, payload, fetchImpl = fetch, timeoutMs = 240000, maxContinuations = 2, continuationTokens = 900, onDelta = null}) {
  const baseMessages = Array.isArray(payload?.messages) ? payload.messages : [];
  const initialBudget = clamp(payload?.options?.num_predict, 256, 4096);
  let answer = '', lastBody = null, continuations = 0, requestPayload = payload;
  while (true) {
    const live = typeof onDelta === 'function';
    const previousAnswer = answer;
    const response = await fetchImpl(endpoint, {method:'POST', signal:AbortSignal.timeout(timeoutMs), headers:{'content-type':'application/json'}, body:JSON.stringify({...requestPayload, stream:live})});
    if (!response.ok) throw new Error('moteur local HTTP ' + response.status);
    lastBody = live ? await readOllamaStream(response, continuations === 0 ? onDelta : null) : await response.json();
    const part = String(lastBody?.message?.content || '').trim();
    if (!part) throw new Error('le moteur local n’a pas produit de réponse exploitable');
    answer = mergeContinuation(answer, part);
    if (typeof onDelta === 'function' && continuations > 0 && answer.length > previousAnswer.length) await onDelta(answer.slice(previousAnswer.length));
    const budget = Number(requestPayload?.options?.num_predict) || initialBudget;
    if (!responseNeedsContinuation(lastBody, part, budget) || continuations >= maxContinuations) break;
    continuations += 1;
    requestPayload = {...payload, options:{...(payload.options || {}), num_predict:clamp(continuationTokens,400,2400)}, messages:[...baseMessages,{role:'assistant',content:answer},{role:'user',content:'Continue exactement à partir de l’endroit où la réponse a été interrompue. Termine le raisonnement et la dernière phrase. Ne répète rien, ne recommence pas l’introduction et n’annonce pas que tu continues.'}]};
  }
  return {answer, continuations, complete:!responseNeedsContinuation(lastBody,String(lastBody?.message?.content || ''),Number(requestPayload?.options?.num_predict) || initialBudget), done_reason:lastBody?.done_reason || null};
}



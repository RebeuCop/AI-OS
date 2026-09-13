function splitText(text, max) {
  const chunks = [];
  let remaining = String(text || '').trim();
  while (remaining) {
    if (remaining.length <= max) { chunks.push(remaining); break; }
    const window = remaining.slice(0, max + 1);
    const candidates = [
      window.lastIndexOf('\n'), window.lastIndexOf('. '), window.lastIndexOf('? '),
      window.lastIndexOf('! '), window.lastIndexOf('; '), window.lastIndexOf(' ')
    ];
    let cut = Math.max(...candidates);
    if (cut < Math.floor(max * 0.55)) cut = max;
    else if (remaining[cut] !== '\n' && remaining[cut] !== ' ') cut += 1;
    chunks.push(remaining.slice(0, cut).trim());
    remaining = remaining.slice(cut).trim();
  }
  return chunks;
}

export function telegramChunks(text, max = 3900) {
  const raw = splitText(text, max - 36);
  if (raw.length <= 1) return raw;
  return raw.map((part, index) => `[${index + 1}/${raw.length}${index === raw.length - 1 ? ' · fin' : ''}]\n${part}`);
}

export function speechChunks(answer, max = 520, maxParts = 6) {
  const normalized = String(answer || '')
    .replace(/https?:\/\/\S+/g, '')
    .replace(/[`*_#>|]/g, ' ')
    .replace(/\n— AIOS[\s\S]*$/i, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!normalized) return [];
  const parts = splitText(normalized, max);
  if (parts.length <= maxParts) return parts;
  const kept = parts.slice(0, maxParts);
  kept[maxParts - 1] = `${kept[maxParts - 1]} La suite complète reste disponible dans les messages texte.`;
  return kept;
}

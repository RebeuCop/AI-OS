const SUPPORTED_MIME_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);

function cleanCaption(value) {
  return String(value || '').replace(/\s+/g, ' ').trim().slice(0, 3000);
}

export function selectTelegramImage(message = {}) {
  const photos = Array.isArray(message.photo) ? message.photo.filter(item => item?.file_id) : [];
  if (photos.length) {
    const selected = photos
      .map((item, index) => ({item, index, score: Number(item.file_size || 0) || Number(item.width || 0) * Number(item.height || 0)}))
      .sort((left, right) => right.score - left.score || right.index - left.index)[0].item;
    return {fileId: selected.file_id, mimeType: 'image/jpeg', source: 'photo'};
  }
  const document = message.document;
  const mimeType = String(document?.mime_type || '').toLowerCase();
  if (document?.file_id && SUPPORTED_MIME_TYPES.has(mimeType)) {
    return {fileId: document.file_id, mimeType, source: 'document'};
  }
  return null;
}

export function buildTelegramImageQuestion(message = {}) {
  const caption = cleanCaption(message.caption);
  const request = caption ? `Demande de l’utilisateur : ${caption}` : 'Décris et analyse utilement cette image dans le contexte du cerveau actif.';
  return `Image Telegram jointe. ${request} Distingue ce que tu lis ou observes de tes inférences. Si un passage est illisible, dis-le. Ne fabrique aucune source, page ou citation et ne reproduis pas inutilement les données personnelles visibles.`;
}

export function validateTelegramImage({byteLength, mimeType, maxBytes = 12 * 1024 * 1024} = {}) {
  if (!SUPPORTED_MIME_TYPES.has(String(mimeType || '').toLowerCase())) throw new Error('format non pris en charge ; utilisez JPEG, PNG ou WebP');
  if (!Number.isFinite(byteLength) || byteLength <= 0) throw new Error('image vide');
  if (byteLength > maxBytes) throw new Error(`image trop volumineuse (maximum ${Math.round(maxBytes / 1024 / 1024)} Mo)`);
  return true;
}

export const __test = {SUPPORTED_MIME_TYPES};


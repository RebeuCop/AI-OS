import fs from 'node:fs';
import process from 'node:process';

export const DEFAULT_AUTHOR_STYLE_PROFILE = 'Z:\\AIOS\\06_ASSISTANTS\\00_CORE\\AUTHOR_STYLE_PROFILE_ELYES.md';

const STYLE_AWARE_ROLES = new Set(['academic_writing', 'thesis_review', 'thesis_director', 'text_humanization']);

export function loadAuthorStyleProfile(role, filePath = process.env.AIOS_AUTHOR_STYLE_PROFILE || DEFAULT_AUTHOR_STYLE_PROFILE) {
  if (!STYLE_AWARE_ROLES.has(String(role || ''))) return '';
  try {
    const content = fs.readFileSync(filePath, 'utf8').trim();
    return content ? content.slice(0, 14000) : '';
  } catch {
    return '';
  }
}

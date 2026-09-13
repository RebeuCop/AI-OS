import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

function safeSegment(value, fallback = 'default') {
  const cleaned = String(value || '').toLowerCase().replace(/[^a-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '');
  return cleaned || fallback;
}

function participantKey(userId) {
  return crypto.createHash('sha256').update(String(userId)).digest('hex').slice(0, 20);
}

function readJsonLines(file) {
  try {
    const stat = fs.statSync(file);
    const maxBytes = 2 * 1024 * 1024;
    const start = Math.max(0, stat.size - maxBytes);
    const descriptor = fs.openSync(file, 'r');
    const buffer = Buffer.alloc(stat.size - start);
    fs.readSync(descriptor, buffer, 0, buffer.length, start);
    fs.closeSync(descriptor);
    const text = buffer.toString('utf8');
    const usable = start > 0 ? text.slice(text.indexOf('\n') + 1) : text;
    return usable.split(/\r?\n/).filter(Boolean).flatMap(line => {
      try { return [JSON.parse(line)]; } catch { return []; }
    });
  } catch { return []; }
}

function eventStats(events, exists = false) {
  return {
    exists,
    turns: events.length,
    first_at: events[0]?.timestamp || null,
    last_at: events.at(-1)?.timestamp || null
  };
}

export function createConversationMemory({root, channel = 'telegram', instance = 'central', maxTurns = 10} = {}) {
  if (!root) throw new Error('conversation memory root is required');
  const channelSegment = safeSegment(channel);
  const instanceSegment = safeSegment(instance);

  function fileFor({project, userId, sessionId}) {
    return path.join(
      root,
      channelSegment,
      instanceSegment,
      safeSegment(project, 'personnel'),
      participantKey(userId),
      `${safeSegment(sessionId, 'main')}.jsonl`
    );
  }

  function appendTurn({project, userId, sessionId, user, assistant, inputType = 'text'}) {
    const file = fileFor({project, userId, sessionId});
    fs.mkdirSync(path.dirname(file), {recursive: true});
    const event = {
      timestamp: new Date().toISOString(),
      channel: channelSegment,
      bot: instanceSegment,
      project: safeSegment(project, 'personnel'),
      participant: participantKey(userId),
      session: safeSegment(sessionId, 'main'),
      input_type: ['voice', 'image'].includes(inputType) ? inputType : 'text',
      user: String(user || '').slice(0, 7000),
      assistant: String(assistant || '').slice(0, 14000)
    };
    fs.appendFileSync(file, `${JSON.stringify(event)}\n`, 'utf8');
    return event;
  }

  function recentMessages({project, userId, sessionId, turns = maxTurns}) {
    const events = readJsonLines(fileFor({project, userId, sessionId})).slice(-Math.max(1, turns));
    return events.flatMap(event => [
      {role: 'user', content: String(event.user || '')},
      {role: 'assistant', content: String(event.assistant || '')}
    ]);
  }

  function sessionStats({project, userId, sessionId}) {
    const file = fileFor({project, userId, sessionId});
    return eventStats(readJsonLines(file), fs.existsSync(file));
  }

  function latestSession({project, userId}) {
    const directory = path.dirname(fileFor({project, userId, sessionId: 'session'}));
    try {
      const candidates = fs.readdirSync(directory, {withFileTypes: true})
        .filter(entry => entry.isFile() && entry.name.endsWith('.jsonl'))
        .map(entry => {
          const file = path.join(directory, entry.name);
          const events = readJsonLines(file);
          return {
            sessionId: entry.name.slice(0, -'.jsonl'.length),
            lastAt: Date.parse(events.at(-1)?.timestamp || '') || 0,
            modifiedAt: fs.statSync(file).mtimeMs
          };
        })
        .sort((left, right) => right.lastAt - left.lastAt || right.modifiedAt - left.modifiedAt || right.sessionId.localeCompare(left.sessionId));
      return candidates[0]?.sessionId || null;
    } catch {
      return null;
    }
  }

  return {appendTurn, recentMessages, sessionStats, latestSession, fileFor};
}






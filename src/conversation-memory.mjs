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

  function appendTurn({project, userId, sessionId, user, assistant, inputType = 'text', specialist = 'director'}) {
    const file = fileFor({project, userId, sessionId});
    fs.mkdirSync(path.dirname(file), {recursive: true});
    const event = {
      timestamp: new Date().toISOString(),
      channel: channelSegment,
      bot: instanceSegment,
      project: safeSegment(project, 'personnel'),
      participant: participantKey(userId),
      session: safeSegment(sessionId, 'main'),
      specialist: safeSegment(specialist, 'director'),
      input_type: ['voice', 'image'].includes(inputType) ? inputType : 'text',
      user: String(user || '').slice(0, 7000),
      assistant: String(assistant || '').slice(0, 14000)
    };
    fs.appendFileSync(file, `${JSON.stringify(event)}\n`, 'utf8');
    return event;
  }

  function syncMessages({project, userId, sessionId, messages = []}) {
    const file = fileFor({project, userId, sessionId});
    const existing = readJsonLines(file);
    if (existing.length) return {imported: false, imported_turns: 0, ...eventStats(existing, true)};
    const clean = (Array.isArray(messages) ? messages : [])
      .filter(item => ['user', 'assistant'].includes(item?.role) && typeof item.content === 'string' && item.content.trim())
      .slice(-80);
    let pendingUser = '';
    let imported = 0;
    for (const item of clean) {
      if (item.role === 'user') pendingUser = item.content;
      else if (pendingUser) {
        appendTurn({project, userId, sessionId, user: pendingUser, assistant: item.content, inputType: 'text'});
        pendingUser = '';
        imported += 1;
      }
    }
    const events = readJsonLines(file);
    return {imported: imported > 0, imported_turns: imported, ...eventStats(events, fs.existsSync(file))};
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

  function listSessions({project, userId, limit = 60, query = ''}) {
    const directory = path.dirname(fileFor({project, userId, sessionId: 'session'}));
    const needle = String(query || '').trim().toLocaleLowerCase('fr');
    try {
      return fs.readdirSync(directory, {withFileTypes: true})
        .filter(entry => entry.isFile() && entry.name.endsWith('.jsonl'))
        .flatMap(entry => {
          const sessionId = entry.name.slice(0, -'.jsonl'.length), file = path.join(directory, entry.name), events = readJsonLines(file);
          if (!events.length) return [];
          const first = events[0], last = events.at(-1), compact = value => String(value || '').replace(/\s+/g, ' ').trim();
          const title = compact(first.user).slice(0, 92) || 'Nouvelle conversation';
          const preview = compact(last.user || last.assistant).slice(0, 150);
          const searchText = events.map(event => String(event.user || '')+' '+String(event.assistant || '')).join(' ').toLocaleLowerCase('fr');
          if (needle && !searchText.includes(needle)) return [];
          return [{session_id:sessionId,title,preview,specialist:safeSegment(last.specialist || first.specialist,'director'),turns:events.length,first_at:first.timestamp||null,last_at:last.timestamp||fs.statSync(file).mtime.toISOString()}];
        })
        .sort((left,right)=>Date.parse(right.last_at||'')-Date.parse(left.last_at||''))
        .slice(0,Math.max(1,Math.min(200,Number(limit)||60)));
    } catch { return []; }
  }

  function relatedSessions({project, userId, query = '', excludeSession = '', limit = 4}) {
    const stop = new Set(['avec','cette','dans','pour','mais','donc','plus','tout','tous','une','des','les','que','qui','quoi','comment','pourquoi','être','avoir','faire','mon','mes','notre','votre','sur','est','sont']);
    const tokens = [...new Set(String(query||'').toLocaleLowerCase('fr').normalize('NFD').replace(/[\u0300-\u036f]/g,'').match(/[a-z0-9]{4,}/g)||[])].filter(token=>!stop.has(token)).slice(0,24);
    if (!tokens.length) return [];
    const directory = path.dirname(fileFor({project,userId,sessionId:'session'}));
    try {
      return fs.readdirSync(directory,{withFileTypes:true}).filter(entry=>entry.isFile()&&entry.name.endsWith('.jsonl')).flatMap(entry=>{
        const sessionId=entry.name.slice(0,-'.jsonl'.length);if(sessionId===excludeSession)return[];
        const events=readJsonLines(path.join(directory,entry.name));if(!events.length)return[];
        const normalized=value=>String(value||'').toLocaleLowerCase('fr').normalize('NFD').replace(/[\u0300-\u036f]/g,'');
        let best=null,score=0;for(const event of events){const content=normalized(String(event.user||'')+' '+String(event.assistant||'')),current=tokens.reduce((sum,token)=>sum+(content.includes(token)?1:0),0);if(current>score){score=current;best=event}}
        if(score<1)return[];const first=events[0],last=events.at(-1),compact=value=>String(value||'').replace(/\s+/g,' ').trim();
        return[{session_id:sessionId,title:compact(first.user).slice(0,92)||'Conversation',excerpt:compact(best?.user||best?.assistant).slice(0,170),specialist:safeSegment(last.specialist||first.specialist,'director'),score,last_at:last.timestamp||null}]
      }).sort((a,b)=>b.score-a.score||Date.parse(b.last_at||'')-Date.parse(a.last_at||'')).slice(0,Math.max(1,Math.min(8,Number(limit)||4)));
    } catch { return []; }
  }

  return {appendTurn, syncMessages, recentMessages, sessionStats, latestSession, listSessions, relatedSessions, fileFor};
}






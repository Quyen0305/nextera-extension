const ENTITY_MAP = {amp:'&', lt:'<', gt:'>', quot:'"', apos:"'", '#39':"'", nbsp:' '};
const STOPWORDS = new Set([
  'the','and','for','are','that','with','this','from','have','what','which','when','where','how','why',
  'your','into','about','does','can','all','not','but','you','its','was','were','been','has','had',
  'will','one','two','use','using','select','apply','following','true','false','correct','incorrect',
  'choose','answer','answers','question','below','above','more','than','most','some','only','also'
]);

export function stripMarkup(value) {
  if (typeof value !== 'string' || !value) return '';
  return value
    .replace(/<\/(?:text|p|li|div|tr|h[1-6])>|<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&(#x?[0-9a-f]+|[a-z0-9#]+);/gi, (match, code) => {
      const lower = code.toLowerCase();
      if (ENTITY_MAP[lower]) return ENTITY_MAP[lower];
      if (lower.startsWith('#x')) {
        const cp = Number.parseInt(lower.slice(2), 16);
        return Number.isFinite(cp) ? String.fromCodePoint(cp) : match;
      }
      if (lower.startsWith('#')) {
        const cp = Number.parseInt(lower.slice(1), 10);
        return Number.isFinite(cp) ? String.fromCodePoint(cp) : match;
      }
      return match;
    })
    .split(/\r?\n/)
    .map(line => line.replace(/[ \t]+/g, ' ').trim())
    .filter(Boolean)
    .join('\n');
}

export function stripVtt(vtt) {
  if (typeof vtt !== 'string' || !vtt) return '';
  const lines = vtt.replace(/^\uFEFF/, '').split(/\r?\n/);
  const out = [];
  for (const raw of lines) {
    const line = raw.trim();
    if (!line || line === 'WEBVTT' || line.startsWith('NOTE') || /^\d+$/.test(line)) continue;
    if (/^\d{2}:\d{2}(?::\d{2})?[.,]\d{3}\s*-->\s*\d{2}:\d{2}/.test(line)) continue;
    const clean = stripMarkup(line);
    if (clean) out.push(clean);
  }
  return out.join('\n');
}

function normalizeCourseraApiPath(raw) {
  if (typeof raw !== 'string' || !raw.trim()) return null;
  try {
    const url = new URL(raw.trim(), 'https://www.coursera.org');
    if (url.origin !== 'https://www.coursera.org' || !url.pathname.startsWith('/api/')) return null;
    return url.pathname.slice('/api/'.length) + url.search;
  } catch {
    return null;
  }
}

function pickLanguageEntry(map) {
  if (!map || typeof map !== 'object') return null;
  const entries = Object.entries(map).filter(([, v]) => typeof v === 'string' && v.trim());
  if (!entries.length) return null;
  const exactEn = entries.find(([k]) => k.toLowerCase() === 'en');
  if (exactEn) return exactEn[1];
  const anyEn = entries.find(([k]) => /^en[-_]/i.test(k));
  if (anyEn) return anyEn[1];
  const exactVi = entries.find(([k]) => k.toLowerCase() === 'vi');
  if (exactVi) return exactVi[1];
  return entries[0][1];
}

export function pickSubtitleUrl(video) {
  if (!video || typeof video !== 'object') return null;
  const txtUrl = pickLanguageEntry(video.subtitlesTxt);
  if (txtUrl) {
    const path = normalizeCourseraApiPath(txtUrl);
    if (path) return {path, format:'txt'};
  }
  const vttUrl = pickLanguageEntry(video.subtitlesVtt);
  if (vttUrl) {
    const path = normalizeCourseraApiPath(vttUrl);
    if (path) return {path, format:'vtt'};
  }
  return null;
}

function lessonItemIds(lesson) {
  if (Array.isArray(lesson?.itemIds) && lesson.itemIds.length) return lesson.itemIds;
  if (Array.isArray(lesson?.elementIds)) {
    return lesson.elementIds
      .map(id => (typeof id === 'string' && id.startsWith('item~') ? id.slice(5) : id))
      .filter(Boolean);
  }
  return [];
}

export function findModuleStudyItems(targetItem, items = [], modules = [], lessons = []) {
  if (!targetItem?.id || !Array.isArray(items) || !items.length) return [];
  const itemById = new Map(items.map(i => [i.id, i]));
  const lessonById = new Map((lessons || []).map(l => [l.id, l]));
  const lessonToModule = new Map();
  for (const mod of modules || []) {
    for (const lid of mod?.lessonIds || []) lessonToModule.set(lid, mod.id);
  }
  for (const lesson of lessons || []) {
    if (lesson?.id && lesson?.moduleId && !lessonToModule.has(lesson.id)) {
      lessonToModule.set(lesson.id, lesson.moduleId);
    }
  }

  let targetLessonId = targetItem.lessonId || null;
  let targetModuleId = targetItem.moduleId || (targetLessonId ? lessonToModule.get(targetLessonId) : null) || null;
  if (!targetLessonId) {
    for (const lesson of lessons || []) {
      if (lessonItemIds(lesson).includes(targetItem.id)) {
        targetLessonId = lesson.id;
        targetModuleId = targetModuleId || lessonToModule.get(lesson.id) || lesson.moduleId || null;
        break;
      }
    }
  }
  if (!targetModuleId) return [];

  const isStudyItem = it => it && it.id !== targetItem.id && ['lecture', 'supplement'].includes(it.contentSummary?.typeName);
  const mod = (modules || []).find(m => m.id === targetModuleId);
  const orderedLessonIds = mod?.lessonIds?.length
    ? mod.lessonIds
    : (lessons || []).filter(l => (l.moduleId || lessonToModule.get(l.id)) === targetModuleId).map(l => l.id);

  if (!orderedLessonIds.length) {
    return items.filter(it => it.moduleId === targetModuleId && isStudyItem(it));
  }

  const sameLessonBefore = [];
  const earlierLessons = [];
  const afterItems = [];
  const targetLessonIdx = targetLessonId ? orderedLessonIds.indexOf(targetLessonId) : -1;
  const seen = new Set();

  orderedLessonIds.forEach((lid, lIdx) => {
    const lesson = lessonById.get(lid);
    if (!lesson) return;
    const ids = lessonItemIds(lesson);
    const targetPos = lid === targetLessonId ? ids.indexOf(targetItem.id) : -1;
    ids.forEach((iid, iIdx) => {
      if (seen.has(iid)) return;
      const it = itemById.get(iid);
      if (!isStudyItem(it)) return;
      seen.add(iid);
      if (lid === targetLessonId) {
        if (targetPos === -1 || iIdx < targetPos) sameLessonBefore.push(it);
        else afterItems.push(it);
      } else if (targetLessonIdx === -1 || lIdx < targetLessonIdx) {
        earlierLessons.push(it);
      } else {
        afterItems.push(it);
      }
    });
  });

  return [...sameLessonBefore, ...earlierLessons, ...afterItems];
}

function tokenize(text) {
  const tokens = new Set();
  const matches = stripMarkup(text).toLowerCase().match(/[a-z0-9\u00c0-\u024f\u1e00-\u1eff]{2,}/g) || [];
  for (const w of matches) {
    if (w.length < 3 && !/\d/.test(w)) continue;
    if (!STOPWORDS.has(w)) tokens.add(w);
  }
  return tokens;
}

function splitIntoChunks(text, maxChunkChars = 750) {
  const paras = String(text || '').split(/\n{2,}/).map(p => p.trim()).filter(Boolean);
  const chunks = [];
  for (const para of paras) {
    if (para.length <= maxChunkChars) {
      chunks.push(para);
      continue;
    }
    const lines = para.split('\n');
    let cur = '';
    for (const line of lines) {
      if (cur && cur.length + line.length + 1 > maxChunkChars) {
        chunks.push(cur);
        cur = line;
      } else {
        cur = cur ? `${cur}\n${line}` : line;
      }
      while (cur.length > maxChunkChars) {
        let cut = cur.lastIndexOf(' ', maxChunkChars);
        if (cut < maxChunkChars * 0.5) cut = maxChunkChars;
        chunks.push(cur.slice(0, cut).trim());
        cur = cur.slice(cut).trim();
      }
    }
    if (cur) chunks.push(cur);
  }
  return chunks;
}

export function selectRelevantContext(sources = [], questions = [], maxChars = 18000) {
  const valid = (sources || []).filter(s => s?.text?.trim());
  if (!valid.length) return '';

  const full = valid.map(s => `### ${s.title || 'Lesson'}\n${s.text.trim()}`).join('\n\n');
  if (full.length <= maxChars) return full;

  const queryTerms = new Set();
  for (const q of questions || []) {
    for (const t of tokenize(q?.text || '')) queryTerms.add(t);
    for (const opt of q?.options || []) {
      for (const t of tokenize(opt?.value || '')) queryTerms.add(t);
    }
  }

  const allChunks = [];
  valid.forEach((src, sIdx) => {
    const titleTerms = tokenize(src.title || '');
    let titleHits = 0;
    for (const t of titleTerms) if (queryTerms.has(t)) titleHits++;
    const parts = splitIntoChunks(src.text);
    parts.forEach((text, cIdx) => {
      const chunkTerms = tokenize(text);
      let hits = 0;
      for (const t of chunkTerms) if (queryTerms.has(t)) hits++;
      const score = hits * 3 + titleHits - sIdx * 0.05;
      allChunks.push({sIdx, cIdx, title:src.title || 'Lesson', text, score});
    });
  });

  allChunks.sort((a, b) => b.score - a.score || a.sIdx - b.sIdx || a.cIdx - b.cIdx);
  const picked = [];
  let used = 0;
  for (const ch of allChunks) {
    const cost = ch.text.length + ch.title.length + 10;
    if (used + cost > maxChars && picked.length > 0) continue;
    if (ch.text.length > maxChars) {
      picked.push({...ch, text:ch.text.slice(0, Math.max(100, maxChars - ch.title.length - 10))});
      used = maxChars;
      break;
    }
    picked.push(ch);
    used += cost;
    if (used >= maxChars) break;
  }

  picked.sort((a, b) => a.sIdx - b.sIdx || a.cIdx - b.cIdx);
  const grouped = new Map();
  for (const ch of picked) {
    if (!grouped.has(ch.sIdx)) grouped.set(ch.sIdx, {title:ch.title, parts:[]});
    grouped.get(ch.sIdx).parts.push(ch.text);
  }
  return [...grouped.values()].map(g => `### ${g.title}\n${g.parts.join('\n')}`).join('\n\n');
}

export function createModuleContextLoader({api, courseId, getSnapshot, maxItems = 12, maxChars = 18000}) {
  const moduleCache = new Map();

  async function fetchStudyItem(studyItem) {
    const cid = encodeURIComponent(courseId);
    const iid = encodeURIComponent(studyItem.id);
    const kind = studyItem.contentSummary?.typeName;
    if (kind === 'lecture') {
      const meta = await api(`onDemandLectureVideos.v1/${cid}~${iid}`, {
        params:{includes:'video', fields:'onDemandVideos.v1(subtitlesTxt,subtitlesVtt)'},
        timeoutMs:15000
      });
      const sub = pickSubtitleUrl(meta?.linked?.['onDemandVideos.v1']?.[0]);
      if (!sub) return null;
      const raw = await api(sub.path, {responseType:'text', timeoutMs:15000});
      if (typeof raw !== 'string' || !raw.trim()) return null;
      const text = sub.format === 'vtt' ? stripVtt(raw) : raw.replace(/\r\n/g, '\n').replace(/[ \t]+/g, ' ').trim();
      return text ? {title:`Video: ${studyItem.name || studyItem.id}`, text} : null;
    }
    if (kind === 'supplement') {
      const data = await api(`onDemandSupplements.v1/${cid}~${iid}`, {
        params:{includes:'asset', fields:'openCourseAssets.v1(typeName),openCourseAssets.v1(definition)'},
        timeoutMs:15000
      });
      const asset = data?.linked?.['openCourseAssets.v1']?.[0];
      const raw = asset?.definition?.value ?? asset?.definition?.renderableHtml ?? '';
      const text = stripMarkup(raw);
      return text ? {title:`Reading: ${studyItem.name || studyItem.id}`, text} : null;
    }
    return null;
  }

  return async function loadStudyContext(targetItem, questions = []) {
    if (typeof api !== 'function' || !targetItem?.id) return '';
    const snap = typeof getSnapshot === 'function' ? getSnapshot() : null;
    const studyItems = findModuleStudyItems(targetItem, snap?.items, snap?.modules, snap?.lessons).slice(0, maxItems);
    if (!studyItems.length) return '';

    const cacheKey = targetItem.moduleId || studyItems.map(i => i.id).sort().join(',');
    let sources = moduleCache.get(cacheKey);
    if (!sources) {
      sources = [];
      for (let i = 0; i < studyItems.length; i += 3) {
        const batch = studyItems.slice(i, i + 3);
        const results = await Promise.allSettled(batch.map(fetchStudyItem));
        for (const r of results) {
          if (r.status === 'fulfilled' && r.value) sources.push(r.value);
        }
      }
      moduleCache.set(cacheKey, sources);
    }
    return selectRelevantContext(sources, questions, maxChars);
  };
}

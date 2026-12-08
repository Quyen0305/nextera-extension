const ENTITY_MAP = {amp:'&', lt:'<', gt:'>', quot:'"', apos:"'", '#39':"'", nbsp:' '};
const STOPWORDS = new Set([
  'the','and','for','are','that','with','this','from','have','what','which','when','where','how','why',
  'your','into','about','does','can','all','not','but','you','its','was','were','been','has','had',
  'will','one','two','use','using','select','apply','following','true','false','correct','incorrect',
  'choose','answer','answers','question','below','above','more','than','most','some','only','also',
  'they','them','their','there','these','those','very','just','then','would','could','should','may',
  'might','must','our','out','over','under','such','each','other','between','through','because','while'
]);

const AUDIO_CUE_RE = /(?:\[|\()\s*(?:music|sound|audio|applause|laughter|laughing|chuckles?|chuckling|sighs?|cheering|silence|inaudible|crosstalk|noise|beeping|blank[_\s]audio|foreign|speaking\s+foreign\s+language|(?:background|upbeat|soft|intro|outro)\s+music|music\s+playing)\s*(?:\]|\))/gi;
const SPEAKER_PREFIX_RE = /^(?:>{1,3}\s*|(?:speaker\s*\d*|instructor|professor|narrator|host|interviewer|guest)\s*:\s*)/i;
const STRUCTURAL_LINE_RE = /^(?:#{1,6}\s|[-*•]\s|\d+[.)]\s)/;
const LONG_FILLER_RE = /\b(?:umm+|uhh+|uh-huh|erm+|hmm+|mm-?hmm)\b[,;]?/gi;
const COMMA_SHORT_FILLER_RE = /,\s*(?:um|uh|er|ah)\s*,/gi;
const SHORT_FILLER_RE = /(^|[\s,(])(?:um|uh|er|ah),?(?=[\s.;:?!)]|$)/g;
const CAP_FILLER_RE = /(^|[\s,(])(?:Um|Uh|Er|Ah)(?:,\s*|\.\.\.\s*)/g;
const PARENTHETICAL_FILLER_RE = /,\s*(?:you know|i mean|basically|actually|literally|sort of|kind of|right\??|okay|alright)\s*,/gi;
const STUTTER_WORD_RE = /\b(the|a|an|is|are|was|were|we|you|i|it|to|of|in|on|and|or|so|but|this|these|they|for|with|that|have|has|can|will)\s+\1\b/gi;
const START_DISCOURSE_RE = /^(?:(?:so|well|okay|ok|alright|all\s+right|right|now|yeah|basically|actually|literally|anyway|you\s+know|i\s+mean),\s+|(?:okay\s+so|alright\s+so|all\s+right\s+so|so\s+yeah|yeah\s+so)[,\s]+)/i;
const META_INTRO_RE = /^(?:in\s+this\s+(?:video|lecture|lesson|module|session|segment),?\s+(?:we(?:'re|\s+are)\s+going\s+to|we(?:'ll|\s+will)|i(?:'m|\s+am)\s+going\s+to|i(?:'ll|\s+will)|let(?:'s|\s+us))\s+(?:talk\s+about|discuss|look\s+at|explore|cover|learn\s+about|learn|see|go\s+over|walk\s+through|examine|introduce)\s+|trong\s+(?:video|bài\s+giảng|bài\s+học|chương)\s+này,?\s+(?:chúng\s+ta|tôi|mình)\s+(?:sẽ|hãy)\s+(?:cùng\s+)?(?:tìm\s+hiểu|nói\s+về|xem\s+xét|học\s+về|thảo\s+luận\s+về)\s+)/i;
const BOILERPLATE_SENTENCE_RE = /^(?:(?:hi|hello|hey|welcome)(?:[\s,]+(?:and[\s,]+)?(?:everyone|everybody|all|folks|back|again|welcome|to\s+(?:this|the|our)\s+(?:video|lecture|lesson|course|module|week|class|session)))*|(?:thanks?|thank\s+you)(?:\s+(?:so\s+much|very\s+much))?(?:\s+for\s+(?:watching|listening|joining(?:\s+me|\s+us)?))?|(?:i(?:'ll|\s+will)\s+)?see\s+you\s+(?:all\s+)?(?:in\s+the\s+next\s+(?:video|lecture|lesson|module|session)|soon|next\s+time)|let(?:'s|\s+us)\s+(?:get\s+started|dive(?:\s+right)?\s+in|jump(?:\s+right)?\s+in|begin|take\s+a\s+look|move\s+on)|that(?:'s|\s+is)\s+(?:it|all)\s+for\s+(?:this|today(?:'s)?)\s+(?:video|lecture|lesson|session)|that\s+wraps\s+up\s+(?:this|the)\s+(?:video|lecture|lesson|module)|happy\s+learning|xin\s+chào(?:\s+(?:các\s+bạn|mọi\s+người))?|chào\s+mừng(?:\s+(?:các\s+bạn|mọi\s+người))?(?:\s+(?:quay\s+)?(?:trở\s+)?lại)?|cảm\s+ơn(?:\s+(?:các\s+bạn|mọi\s+người))?(?:\s+đã\s+(?:theo\s+dõi|xem|lắng\s+nghe))?|hẹn\s+gặp\s+lại(?:\s+(?:các\s+bạn|ở\s+video\s+tiếp\s+theo|trong\s+bài\s+học\s+tiếp\s+theo))?|chúng\s+ta\s+(?:hãy\s+)?bắt\s+đầu(?:\s+thôi|\s+nào)?)[!.]*$/i;
const ABBREV_RE = /(?:^|[\s(])(?:mr|mrs|ms|dr|prof|sr|jr|st|vs|etc|fig|eq|no|vol|ch|inc|ltd|e\.g|i\.e)$/i;
const REFERENTIAL_START_RE = /^(?:it|its|they|their|this|these|that|those|such|here|however|therefore|thus|consequently|for\s+example|in\s+addition|specifically|namely|similarly|instead|otherwise|điều\s+này|nó|chúng|tuy\s+nhiên|do\s+đó|ví\s+dụ)\b/i;
const FACT_SIGNAL_RE = /\b(?:defined\s+as|refers\s+to|means\s+that|consists\s+of|default|formula|algorithm|equation|equals|percent|ratio|factor|complexity|protocol|architecture|layer|phase|stage|difference|advantage|disadvantage|requirement|property|step|rule)\b|[=<>%]|\d/i;

export function estimateTokens(text) {
  if (typeof text !== 'string' || !text.trim()) return 0;
  const trimmed = text.trim();
  const words = trimmed.split(/\s+/).length;
  return Math.max(Math.ceil(trimmed.length / 4), Math.ceil(words * 1.3));
}

export function stripMarkup(value) {
  if (typeof value !== 'string' || !value) return '';
  return value
    .replace(/<img\b[^>]*\balt=(["'])([^"']+)\1[^>]*>/gi, (_, _q, alt) => alt.trim() ? ` [Image: ${alt.trim()}] ` : '')
    .replace(/<asset\b[^>]*\bname=(["'])([^"']+)\1[^>]*\/?>/gi, (_, _q, name) => name.trim() ? ` [Asset: ${name.trim()}] ` : '')
    .replace(/<\/t[dh]>/gi, ' | ')
    .replace(/<\/(?:text|p|li|div|tr|h[1-6]|heading|code|pre|blockquote)>|<br\s*\/?>/gi, '\n')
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
    .map(line => line.replace(/[ \t]+/g, ' ').replace(/\s*\|\s*$/, '').trim())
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

function normalizeTerm(w) {
  if (w.length <= 4 || /\d/.test(w)) return w;
  const stem = w
    .replace(/(?:ation|ition|ment|ness|able|ible|less|ious|eous)$/, '')
    .replace(/(?:ings|ing|ers|ies|ied|es|ed|ly|s)$/, '');
  return stem.length >= 3 ? stem : w;
}

function tokenize(text) {
  const tokens = new Set();
  const matches = stripMarkup(text).toLowerCase().match(/[a-z0-9\u00c0-\u024f\u1e00-\u1eff]+/g) || [];
  for (const w of matches) {
    if (w.length < 3 && !/\d/.test(w)) continue;
    if (!STOPWORDS.has(w)) tokens.add(w);
  }
  return tokens;
}

function tokenizeWithStems(text) {
  const exact = tokenize(text);
  const stems = new Set();
  for (const w of exact) stems.add(normalizeTerm(w));
  return {exact, stems};
}

function splitLongClause(text, maxChars = 260) {
  const parts = [];
  let cur = text.trim();
  while (cur.length > maxChars) {
    let cut = -1;
    const minCut = Math.floor(maxChars * 0.55);
    for (const sep of ['; ', ', ', ' ']) {
      const idx = cur.lastIndexOf(sep, maxChars);
      if (idx >= minCut) {
        cut = idx + (sep === ' ' ? 0 : 1);
        break;
      }
    }
    if (cut < minCut) cut = maxChars;
    const head = cur.slice(0, cut).trim();
    if (head) parts.push(head);
    cur = cur.slice(cut).trim();
  }
  if (cur) parts.push(cur);
  return parts;
}

function splitSentences(text, maxSentenceChars = 260) {
  const out = [];
  const lines = String(text || '').split(/\n+/).map(l => l.trim()).filter(Boolean);
  for (const line of lines) {
    if (STRUCTURAL_LINE_RE.test(line)) {
      for (const piece of splitLongClause(line, maxSentenceChars)) out.push(piece);
      continue;
    }
    let start = 0;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch !== '.' && ch !== '!' && ch !== '?') continue;
      let end = i;
      while (end + 1 < line.length && (line[end + 1] === '.' || line[end + 1] === '!' || line[end + 1] === '?')) end++;
      const next = line[end + 1] || '';
      if (next && !/[\s"')\]}]/.test(next)) {
        i = end;
        continue;
      }
      if (ch === '.' && end === i) {
        const before = line.slice(start, i);
        if (/\d$/.test(before) && /^\d/.test(next)) continue;
        if (ABBREV_RE.test(before)) continue;
      }
      let closeEnd = end;
      while (closeEnd + 1 < line.length && /["')\]}]/.test(line[closeEnd + 1])) closeEnd++;
      if (closeEnd + 1 < line.length && !/\s/.test(line[closeEnd + 1])) {
        i = closeEnd;
        continue;
      }
      const seg = line.slice(start, closeEnd + 1).trim();
      if (seg) {
        for (const piece of splitLongClause(seg, maxSentenceChars)) out.push(piece);
      }
      start = closeEnd + 1;
      i = closeEnd;
    }
    const tail = line.slice(start).trim();
    if (tail) {
      for (const piece of splitLongClause(tail, maxSentenceChars)) out.push(piece);
    }
  }
  return out;
}

function unwrapCaptionLines(text) {
  const rawLines = String(text || '').split('\n');
  const paragraphs = [];
  let cur = '';
  const flush = () => {
    if (cur.trim()) paragraphs.push(cur.trim());
    cur = '';
  };
  for (const raw of rawLines) {
    const cleaned = raw.replace(SPEAKER_PREFIX_RE, '').replace(/[ \t]+/g, ' ').trim();
    if (!cleaned) {
      flush();
      continue;
    }
    if (STRUCTURAL_LINE_RE.test(cleaned)) {
      flush();
      paragraphs.push(cleaned);
      continue;
    }
    if (!cur) {
      cur = cleaned;
      continue;
    }
    const endsSentence = /[.!?:;]$/.test(cur);
    const startsLower = /^[a-z\u00e0-\u00ff\u1ea1-\u1eff]/.test(cleaned);
    if (!endsSentence && (startsLower || cur.length >= 35)) {
      cur = `${cur} ${cleaned}`;
    } else {
      flush();
      cur = cleaned;
    }
  }
  flush();
  return paragraphs;
}

function cleanSentence(raw) {
  let s = raw.trim();
  const stripLeading = value => {
    let cur = value;
    let prev;
    do {
      prev = cur;
      cur = cur
        .replace(START_DISCOURSE_RE, '')
        .replace(/^(?:um+|uh+|er+|erm+|ah+|hmm+|mm-?hmm)(?:,\s*|\.\.\.\s*|\s+)/i, '')
        .trim();
    } while (cur !== prev);
    return cur;
  };

  s = stripLeading(s)
    .replace(PARENTHETICAL_FILLER_RE, ' ')
    .replace(COMMA_SHORT_FILLER_RE, ' ')
    .replace(LONG_FILLER_RE, ' ')
    .replace(CAP_FILLER_RE, '$1')
    .replace(SHORT_FILLER_RE, '$1')
    .replace(STUTTER_WORD_RE, '$1')
    .replace(STUTTER_WORD_RE, '$1')
    .replace(/\s+([,.;:?!])/g, '$1')
    .replace(/\(\s*[,;]\s*/g, '(')
    .replace(/,{2,}/g, ',')
    .replace(/[ \t]{2,}/g, ' ')
    .trim();

  s = stripLeading(s);
  s = s.replace(META_INTRO_RE, '').replace(/^[,;:\s]+/, '').trim();
  if (!s) return '';
  if (!/\d/.test(s) && BOILERPLATE_SENTENCE_RE.test(s)) return '';
  if (/^[a-z\u00e0-\u00ff\u1ea1-\u1eff]/.test(s)) {
    s = s[0].toUpperCase() + s.slice(1);
  }
  return s;
}

function dedupKey(sentence) {
  return sentence.toLowerCase().replace(/[^a-z0-9\u00c0-\u024f\u1e00-\u1eff]+/g, ' ').trim();
}

export function compressTranscript(text) {
  if (typeof text !== 'string' || !text.trim()) return '';
  const cleaned = text
    .replace(/^\uFEFF/, '')
    .replace(/\r\n?/g, '\n')
    .replace(/♪[^♪\n]{0,80}♪|♪/g, ' ')
    .replace(AUDIO_CUE_RE, ' ');

  const paragraphs = unwrapCaptionLines(cleaned);
  const seen = new Set();
  const keptParagraphs = [];

  for (const para of paragraphs) {
    if (STRUCTURAL_LINE_RE.test(para)) {
      const k = dedupKey(para);
      if (k && !seen.has(k)) {
        seen.add(k);
        keptParagraphs.push(para);
      }
      continue;
    }
    const sentences = splitSentences(para, 600);
    const kept = [];
    for (const rawSent of sentences) {
      const s = cleanSentence(rawSent);
      if (!s) continue;
      const k = dedupKey(s);
      if (!k || seen.has(k)) continue;
      seen.add(k);
      kept.push(s);
    }
    if (kept.length) keptParagraphs.push(kept.join(' '));
  }

  return keptParagraphs.join('\n').trim();
}

function jaccardSimilarity(setA, setB) {
  if (!setA.size || !setB.size) return 0;
  let common = 0;
  for (const x of setA) if (setB.has(x)) common++;
  const union = setA.size + setB.size - common;
  return union > 0 ? common / union : 0;
}

export function selectRelevantContext(sources = [], questions = [], maxChars = 18000, options = {}) {
  const valid = [];
  for (const s of sources || []) {
    if (!s?.text?.trim()) continue;
    const text = s.compressed ? s.text.trim() : compressTranscript(s.text);
    if (text) valid.push({title:s.title || 'Lesson', text});
  }
  if (!valid.length) return '';

  const qList = Array.isArray(questions) ? questions.filter(Boolean) : [];
  const extraQuery = typeof options.extraQuery === 'string' ? options.extraQuery.trim() : '';
  const scoringQueries = extraQuery ? [...qList, {text:extraQuery, options:[]}] : qList;
  const charsPerQuestion = options.charsPerQuestion ?? 950;
  const minBudget = options.minBudget ?? 2400;
  const budget = qList.length > 0
    ? Math.min(maxChars, Math.max(minBudget, qList.length * charsPerQuestion))
    : maxChars;

  const full = valid.map(s => `### ${s.title}\n${s.text}`).join('\n\n');
  if (full.length <= budget) return full;

  const allSentences = [];
  const docFreq = new Map();
  const titleTermSets = valid.map(src => tokenizeWithStems(src.title));

  valid.forEach((src, sIdx) => {
    const sents = splitSentences(src.text, 260);
    sents.forEach((text, sentIdx) => {
      const {exact, stems} = tokenizeWithStems(text);
      const allTerms = new Set([...exact, ...stems]);
      for (const t of allTerms) docFreq.set(t, (docFreq.get(t) || 0) + 1);
      const factBonus = (FACT_SIGNAL_RE.test(text) ? 0.6 : 0) + (/\d/.test(text) ? 0.35 : 0);
      allSentences.push({
        id:allSentences.length,
        sIdx,
        sentIdx,
        title:src.title,
        text,
        exact,
        stems,
        factBonus
      });
    });
  });

  if (!allSentences.length) return '';
  const totalN = allSentences.length;
  const idf = term => Math.log((totalN + 1) / ((docFreq.get(term) || 0) + 1)) + 1;

  const bySource = new Map();
  for (const s of allSentences) {
    if (!bySource.has(s.sIdx)) bySource.set(s.sIdx, []);
    bySource.get(s.sIdx).push(s);
  }

  const perQuestionRanks = scoringQueries.map(q => {
    const combined = [q?.text || '', ...(q?.options || []).map(o => o?.value || '')].join(' ');
    const {exact:qExact, stems:qStems} = tokenizeWithStems(combined);
    const scored = [];
    for (const s of allSentences) {
      let lex = 0;
      for (const t of qExact) {
        if (s.exact.has(t)) lex += idf(t) * (/\d/.test(t) ? 2.6 : 2.0);
      }
      for (const st of qStems) {
        if (!s.exact.has(st) && s.stems.has(st)) lex += idf(st) * 1.1;
      }
      if (lex <= 0) continue;
      let titleBonus = 0;
      const tSet = titleTermSets[s.sIdx];
      for (const t of qExact) if (tSet.exact.has(t)) titleBonus += 0.6;
      const score = lex + titleBonus + s.factBonus - s.sIdx * 0.03;
      scored.push({sentence:s, score});
    }
    scored.sort((a, b) => b.score - a.score || a.sentence.sIdx - b.sentence.sIdx || a.sentence.sentIdx - b.sentence.sentIdx);
    return scored;
  });

  const pickedIds = new Set();
  const picked = [];
  const coveredStems = new Set();
  const usedSources = new Set();
  let usedChars = 0;

  const extraCostFor = sent => {
    const headerCost = usedSources.has(sent.sIdx)
      ? 0
      : (usedSources.size > 0 ? 2 : 0) + `### ${sent.title}\n`.length;
    const sepCost = usedSources.has(sent.sIdx) ? 1 : 0;
    return headerCost + sepCost + sent.text.length;
  };

  const isNearDuplicate = sent => {
    if (sent.stems.size < 4) return false;
    let covered = 0;
    for (const st of sent.stems) if (coveredStems.has(st)) covered++;
    if (covered / sent.stems.size >= 0.85) return true;
    for (const p of picked) {
      if (jaccardSimilarity(sent.stems, p.stems) >= 0.72) return true;
    }
    return false;
  };

  const tryAdd = (sent, allowTruncate = false) => {
    if (!sent || pickedIds.has(sent.id)) return false;
    if (isNearDuplicate(sent)) return false;
    const cost = extraCostFor(sent);
    if (usedChars + cost <= budget) {
      pickedIds.add(sent.id);
      picked.push(sent);
      for (const st of sent.stems) coveredStems.add(st);
      usedSources.add(sent.sIdx);
      usedChars += cost;
      return true;
    }
    if (allowTruncate && picked.length === 0) {
      const header = `### ${sent.title}\n`;
      const avail = Math.max(80, budget - header.length);
      const clipped = {...sent, text:sent.text.slice(0, avail).trim()};
      pickedIds.add(sent.id);
      picked.push(clipped);
      for (const st of sent.stems) coveredStems.add(st);
      usedSources.add(sent.sIdx);
      usedChars = budget;
      return true;
    }
    return false;
  };

  const cursors = perQuestionRanks.map(() => 0);
  let round = 0;
  let progress = true;
  while (progress && usedChars < budget) {
    progress = false;
    for (let qi = 0; qi < perQuestionRanks.length; qi++) {
      const list = perQuestionRanks[qi];
      while (cursors[qi] < list.length) {
        const cand = list[cursors[qi]++].sentence;
        if (pickedIds.has(cand.id)) continue;
        if (tryAdd(cand, picked.length === 0)) {
          progress = true;
          if (round <= 1) {
            const group = bySource.get(cand.sIdx) || [];
            if (cand.sentIdx > 0 && REFERENTIAL_START_RE.test(cand.text)) {
              tryAdd(group[cand.sentIdx - 1]);
            }
            const nextSent = group[cand.sentIdx + 1];
            if (nextSent && REFERENTIAL_START_RE.test(nextSent.text)) {
              tryAdd(nextSent);
            }
          }
          break;
        }
      }
      if (usedChars >= budget) break;
    }
    round++;
  }

  const unmatchedQuestions = perQuestionRanks.filter(list => list.length === 0).length;
  if (picked.length === 0 || (unmatchedQuestions > 0 && usedChars < budget)) {
    const fallbackCap = picked.length === 0
      ? Math.min(budget, 3000)
      : Math.min(budget, usedChars + unmatchedQuestions * 650);
    const ranked = [...allSentences].sort((a, b) => (b.factBonus - b.sIdx * 0.15) - (a.factBonus - a.sIdx * 0.15) || a.id - b.id);
    for (const s of ranked) {
      if (usedChars >= fallbackCap) break;
      tryAdd(s, picked.length === 0);
    }
  }

  picked.sort((a, b) => a.sIdx - b.sIdx || a.sentIdx - b.sentIdx);
  const grouped = new Map();
  for (const s of picked) {
    if (!grouped.has(s.sIdx)) grouped.set(s.sIdx, {title:s.title, items:[]});
    grouped.get(s.sIdx).items.push(s);
  }

  return [...grouped.values()].map(g => {
    const body = [];
    for (let i = 0; i < g.items.length; i++) {
      const cur = g.items[i];
      if (i > 0 && g.items[i - 1].sentIdx + 1 === cur.sentIdx) {
        body[body.length - 1] += ` ${cur.text}`;
      } else {
        body.push(cur.text);
      }
    }
    return `### ${g.title}\n${body.join('\n')}`;
  }).join('\n\n');
}

export function createModuleContextLoader({api, courseId, getSnapshot, maxItems = 12, maxChars = 18000, charsPerQuestion = 950, minBudget = 2400}) {
  const itemCache = new Map();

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
      const plain = sub.format === 'vtt' ? stripVtt(raw) : raw.replace(/\r\n/g, '\n').replace(/[ \t]+/g, ' ').trim();
      const text = compressTranscript(plain);
      return text ? {title:`Video: ${studyItem.name || studyItem.id}`, text, compressed:true} : null;
    }
    if (kind === 'supplement') {
      const data = await api(`onDemandSupplements.v1/${cid}~${iid}`, {
        params:{includes:'asset', fields:'openCourseAssets.v1(typeName),openCourseAssets.v1(definition)'},
        timeoutMs:15000
      });
      const asset = data?.linked?.['openCourseAssets.v1']?.[0];
      const raw = asset?.definition?.value ?? asset?.definition?.renderableHtml ?? '';
      const text = compressTranscript(stripMarkup(raw));
      return text ? {title:`Reading: ${studyItem.name || studyItem.id}`, text, compressed:true} : null;
    }
    return null;
  }

  return async function loadStudyContext(targetItem, questions = [], extraQuery = '') {
    if (typeof api !== 'function' || !targetItem?.id) return '';
    const snap = typeof getSnapshot === 'function' ? getSnapshot() : null;
    const studyItems = findModuleStudyItems(targetItem, snap?.items, snap?.modules, snap?.lessons).slice(0, maxItems);
    if (!studyItems.length) return '';

    const missing = studyItems.filter(it => !itemCache.has(it.id));
    for (let i = 0; i < missing.length; i += 3) {
      const batch = missing.slice(i, i + 3);
      const results = await Promise.allSettled(batch.map(fetchStudyItem));
      batch.forEach((it, idx) => {
        const r = results[idx];
        itemCache.set(it.id, r.status === 'fulfilled' ? r.value : null);
      });
    }
    const sources = studyItems.map(it => itemCache.get(it.id)).filter(Boolean);
    return selectRelevantContext(sources, questions, maxChars, {charsPerQuestion, minBudget, extraQuery});
  };
}

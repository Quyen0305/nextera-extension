// Adapted from Skipera 1.1.0 (MIT). See LICENSE.skipera.
export const videoTypes = ['lecture', 'supplement'];
export const peerTypes = ['phasedPeer', 'gradedPeer', 'closedPeer', 'peer'];
export const gradedAssessmentTypes = ['staffGraded'];
export const assignmentTypes = ['ungradedAssignment', 'staffGraded', 'discussionPrompt', ...peerTypes];
export function parseSlug(value) {
  let slug = String(value).trim();
  if (/^https?:/i.test(slug)) {
    const url = new URL(slug);
    if (url.protocol !== 'https:' || !['coursera.org','www.coursera.org'].includes(url.hostname)) throw new Error('Hãy dùng URL Coursera hợp lệ.');
    slug = url.pathname.match(/^\/learn\/([^/]+)/)?.[1] || '';
  }
  if (!/^[a-zA-Z0-9][a-zA-Z0-9_-]*$/.test(slug)) throw new Error('Nhập đường dẫn /learn/... hoặc slug khóa học.');
  return slug;
}
export function extractCourse(data) {
  const courseId = data?.elements?.[0]?.id;
  const items = data?.linked?.['onDemandCourseMaterialItems.v2'];
  if (!courseId || !Array.isArray(items)) throw new Error('Không đọc được khóa học. Kiểm tra đăng ký học hoặc API Coursera đã thay đổi.');
  const rawModules = data?.linked?.['onDemandCourseMaterialModules.v1'] || [];
  const moduleIds = data?.elements?.[0]?.moduleIds;
  let modules = rawModules;
  if (Array.isArray(moduleIds) && moduleIds.length) {
    const byId = new Map(rawModules.map(m => [m.id, m]));
    const ordered = moduleIds.map(id => byId.get(id)).filter(Boolean);
    const seen = new Set(ordered.map(m => m.id));
    modules = [...ordered, ...rawModules.filter(m => !seen.has(m.id))];
  }
  const lessons = data?.linked?.['onDemandCourseMaterialLessons.v1'] || [];
  const itemGroups = data?.linked?.['onDemandCourseMaterialPassableItemGroups.v1'] || [];
  const itemGroupChoices = data?.linked?.['onDemandCourseMaterialPassableItemGroupChoices.v1'] || [];
  return {courseId, items, modules, lessons, itemGroups, itemGroupChoices};
}
export function completedIds(progress) {
  const items = progress?.elements?.[0]?.items;
  if (!items || typeof items !== 'object' || Array.isArray(items)) throw new Error('Không đọc được tiến độ; đã dừng để tránh xử lý lại.');
  return new Set(Object.entries(items).filter(([,v])=>v?.progressState==='Completed').map(([id])=>id));
}
export function itemLocked(item) {
  return item?.isLocked===true || item?.lockedStatus==='LOCKED';
}
export function pendingItems(items, progress, attempted=new Set(), types=new Set(), includeCompleted=false) {
  const done=completedIds(progress);
  return items.filter(i=>(includeCompleted || !done.has(i.id)) && !itemLocked(i) && !attempted.has(i.id) && types.has(i.contentSummary?.typeName));
}
export function lockedItems(items, progress, attempted=new Set(), types=new Set()) {
  const done=completedIds(progress);
  return items.filter(i=>!done.has(i.id) && itemLocked(i) && !attempted.has(i.id) && types.has(i.contentSummary?.typeName));
}
const ITEM_TYPE_LABELS = {
  lecture:'Video', supplement:'Tài liệu', staffGraded:'Chấm điểm', ungradedAssignment:'Luyện tập',
  discussionPrompt:'Thảo luận', phasedPeer:'Đồng đẳng', gradedPeer:'Đồng đẳng', closedPeer:'Đồng đẳng', peer:'Đồng đẳng',
  ungradedWidget:'Widget', ungradedLti:'LTI', coach:'Coach', gradedProgramming:'Lập trình', ungradedProgramming:'Lập trình'
};
function formatModuleLabel(mod, idx) {
  const num = `Module ${idx + 1}`;
  const name = typeof mod?.name === 'string' ? mod.name.trim() : '';
  if (!name) return num;
  if (/^(?:module|week|chương|tuần)\s*\d+\b/i.test(name)) return name;
  return `${num}: ${name}`;
}
export function listMissingItems(snapshot, extraDoneIds=[]) {
  if (!snapshot || !Array.isArray(snapshot.items) || !snapshot.progress) return [];
  let done;
  try { done = completedIds(snapshot.progress); }
  catch { return []; }
  for (const id of extraDoneIds || []) done.add(id);

  const modules = Array.isArray(snapshot.modules) ? snapshot.modules : [];
  const lessons = Array.isArray(snapshot.lessons) ? snapshot.lessons : [];
  const itemGroups = Array.isArray(snapshot.itemGroups) ? snapshot.itemGroups : [];
  const itemGroupChoices = Array.isArray(snapshot.itemGroupChoices) ? snapshot.itemGroupChoices : [];

  const moduleMeta = new Map();
  const lessonToModule = new Map();
  modules.forEach((mod, idx) => {
    if (!mod?.id) return;
    const meta = {id:mod.id, order:idx, label:formatModuleLabel(mod, idx)};
    moduleMeta.set(mod.id, meta);
    for (const lid of mod.lessonIds || []) lessonToModule.set(lid, meta);
  });
  for (const lesson of lessons) {
    if (lesson?.id && lesson?.moduleId && !lessonToModule.has(lesson.id) && moduleMeta.has(lesson.moduleId)) {
      lessonToModule.set(lesson.id, moduleMeta.get(lesson.moduleId));
    }
  }

  const choiceById = new Map(itemGroupChoices.filter(c => c?.id).map(c => [c.id, c]));
  const groupItemIds = new Map();
  for (const group of itemGroups) {
    if (!group?.id) continue;
    const ids = [];
    for (const cid of group.passableItemGroupChoiceIds || []) {
      for (const iid of choiceById.get(cid)?.itemIds || []) ids.push(iid);
    }
    groupItemIds.set(group.id, ids);
  }

  const itemToModule = new Map();
  const itemOrder = new Map();
  let seq = 0;
  const bindLessonItems = (lesson, mod) => {
    const rawIds = [];
    if (Array.isArray(lesson?.itemIds) && lesson.itemIds.length) {
      for (const id of lesson.itemIds) rawIds.push(id);
    } else if (Array.isArray(lesson?.elementIds)) {
      for (const el of lesson.elementIds) {
        if (typeof el !== 'string') continue;
        if (el.startsWith('item~')) rawIds.push(el.slice(5));
        else if (el.startsWith('itemGroup~')) {
          for (const gid of groupItemIds.get(el.slice(10)) || []) rawIds.push(gid);
        } else {
          rawIds.push(el);
        }
      }
    }
    for (const iid of rawIds) {
      if (!iid) continue;
      if (mod && !itemToModule.has(iid)) itemToModule.set(iid, mod);
      if (!itemOrder.has(iid)) itemOrder.set(iid, seq++);
    }
  };

  const lessonById = new Map(lessons.filter(l => l?.id).map(l => [l.id, l]));
  const visitedLessons = new Set();
  for (const mod of modules) {
    const meta = moduleMeta.get(mod?.id);
    for (const lid of mod?.lessonIds || []) {
      const lesson = lessonById.get(lid);
      if (lesson && !visitedLessons.has(lid)) {
        visitedLessons.add(lid);
        bindLessonItems(lesson, meta);
      }
    }
  }
  for (const lesson of lessons) {
    if (lesson?.id && !visitedLessons.has(lesson.id)) {
      visitedLessons.add(lesson.id);
      bindLessonItems(lesson, lessonToModule.get(lesson.id) || moduleMeta.get(lesson.moduleId) || null);
    }
  }

  const missing = [];
  snapshot.items.forEach((item, idx) => {
    if (!item?.id || done.has(item.id)) return;
    const mod = itemToModule.get(item.id)
      || (item.lessonId ? lessonToModule.get(item.lessonId) : null)
      || (item.moduleId ? moduleMeta.get(item.moduleId) : null)
      || null;
    const typeName = item.contentSummary?.typeName || '';
    missing.push({
      id:item.id,
      name:String(item.name || item.originalName || item.id).trim(),
      moduleLabel:mod?.label || 'Chưa rõ module',
      moduleOrder:mod ? mod.order : Number.MAX_SAFE_INTEGER,
      itemOrder:itemOrder.has(item.id) ? itemOrder.get(item.id) : 100000 + idx,
      typeName,
      typeLabel:ITEM_TYPE_LABELS[typeName] || (typeName || 'Khác'),
      locked:itemLocked(item)
    });
  });

  missing.sort((a, b) => a.moduleOrder - b.moduleOrder || a.itemOrder - b.itemOrder);
  return missing;
}
export const answerTypes = {
  MULTIPLE_CHOICE:['multipleChoiceResponse','chosen'], CHECKBOX:['checkboxResponse','chosen'],
  CHECKBOX_REFLECT:['checkboxReflectResponse','chosen'], TEXT_REFLECT:['textReflectResponse','answer'], TEXT_EXACT_MATCH:['textExactMatchResponse','answer'],
  NUMERIC:['numericResponse','answer']
};
export function formatAnswers(questions, result) {
  if (!Array.isArray(result?.responses)) throw new Error('AI không trả về danh sách đáp án.');
  const mapped=new Map();
  for (const answer of result.responses) {
    const exact=questions.filter(q=>q.id===answer.question_id);
    const matches=exact.length?exact:questions.filter(q=>q.id.split('~').at(-1)===answer.question_id);
    if(matches.length!==1 || mapped.has(matches[0].id)) throw new Error('AI trả về ID câu hỏi không hợp lệ hoặc trùng lặp.');
    mapped.set(matches[0].id,answer);
  }
  return questions.map(q=>{
    const a=mapped.get(q.id), keys=answerTypes[q.type];
    if(!a || !keys) throw new Error('Thiếu đáp án hoặc loại câu hỏi chưa hỗ trợ.');
    let value;
    if(keys[1]==='chosen') {
      if(!Array.isArray(a.chosen) || !a.chosen.length || new Set(a.chosen).size!==a.chosen.length || a.chosen.some(id=>!q.options.some(o=>o.option_id===id)) || (q.type==='MULTIPLE_CHOICE' && a.chosen.length!==1)) throw new Error('AI chọn đáp án không hợp lệ.');
      value=q.type==='MULTIPLE_CHOICE'?a.chosen[0]:a.chosen;
    } else if(q.type==='NUMERIC') {
      const raw=typeof a.answer==='number'?(Number.isFinite(a.answer)?String(a.answer):''):typeof a.answer==='string'?a.answer.trim():'';
      if(!/^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/.test(raw) || !Number.isFinite(Number(raw))) throw new Error('AI trả về đáp án số không hợp lệ.');
      value=raw.replace(/^\+/,'');
    } else {
      if(typeof a.answer!=='string' || !a.answer.trim()) throw new Error('AI trả về câu trả lời trống.');
      value=a.answer.trim();
    }
    return {questionId:q.id,questionType:q.type,questionResponse:{[keys[0]]:{[keys[1]]:value}}};
  });
}
export async function processBasicItem(item, ctx) {
  const {api,userId,courseId,slug}=ctx, id=encodeURIComponent(item.id);
  const uid=encodeURIComponent(userId), cid=encodeURIComponent(courseId);
  switch(item.contentSummary.typeName) {
    case 'lecture': {
      const metadata=await api(`onDemandLectureVideos.v1/${cid}~${id}`,{params:{includes:'video',fields:'disableSkippingForward,startMs,endMs'}});
      const info=metadata.elements?.[0];
      if(typeof info?.disableSkippingForward!=='boolean') throw new Error('Thiếu metadata video.');
      const base=`opencourse.v1/user/${uid}/course/${encodeURIComponent(slug)}/item/${id}/lecture/videoEvents/`;
      const event={method:'POST',params:{autoEnroll:false},body:{contentRequestBody:{}}};
      if(info.disableSkippingForward) {
        const track=metadata.linked?.['onDemandVideos.v1']?.[0]?.id;
        if(!track || !Number.isFinite(item.timeCommitment)) throw new Error('Thiếu thời lượng hoặc mã video.');
        await api(base+'play',event);
        const progressId=`${userId}~${courseId}~${track}`;
        await api(`onDemandVideoProgresses.v1/${encodeURIComponent(progressId)}`,{method:'PUT',body:{videoProgressId:progressId,viewedUpTo:item.timeCommitment+2000}});
      }
      await api(base+'ended',event); return;
    }
    case 'supplement':
      await api('onDemandSupplementCompletions.v1',{method:'POST',body:{courseId,itemId:item.id,userId:Number(userId)}}); return;
    case 'ungradedWidget': {
      const data=await api(`onDemandWidgetSessions.v1/${uid}~${cid}~${id}`,{params:{fields:'session,sessionId'}});
      const sessionId=data.elements?.[0]?.sessionId;
      if(!sessionId) throw new Error('Không lấy được phiên widget.');
      await api(`onDemandWidgetProgress.v1/${uid}~${cid}~${id}`,{method:'PUT',body:{sessionId,progressState:'Completed'}}); return;
    }
    case 'ungradedLti':
      await api('rest/v1/lti/ungradedLaunches',{method:'POST',body:{courseId,itemId:item.id,learnerId:Number(userId),markItemCompleted:true}}); return;
    case 'coach': {
      const data=await api('onDemandSessionMemberships.v1/',{params:{q:'activeByUserAndCourse',userId,courseId,includes:'sessions',fields:'onDemandSessions.v1(branchId)'}});
      const branchId=data.linked?.['onDemandSessions.v1']?.[0]?.branchId;
      if(!branchId) throw new Error('Không tìm thấy phiên Coach.');
      const result=await ctx.graphql('UpdateCoachItemProgress',`mutation UpdateCoachItemProgress($courseId: ID!, $branchId: ID!, $itemId: ID!, $progressState: CoachItem_ProgressState!) { CoachItemProgress_UpdateCoachItemProgress(input: {courseId: $courseId, branchId: $branchId, itemId: $itemId, progressState: $progressState}) { _ __typename } }`,{courseId,branchId,itemId:item.id,progressState:'COMPLETED'});
      if(result?.CoachItemProgress_UpdateCoachItemProgress?._!==true) throw new Error('Coursera chưa xác nhận Coach.'); return;
    }
    default: throw new Error('Loại mục chưa hỗ trợ.');
  }
}
const PERMANENT_ITEM_ERROR_RE = /không có lượt làm bài khả dụng|chưa được hỗ trợ|không có câu hỏi được hỗ trợ|loại mục chưa hỗ trợ|tải tệp thủ công|không phải kiểu bài nộp/i;
function isPermanentItemError(error) {
  return Boolean(error?.fatal || error?.permanent || PERMANENT_ITEM_ERROR_RE.test(String(error?.message || '')));
}
export async function runCourse({scan,process,types,signal,onUpdate=()=>{},sleep=ms=>new Promise(r=>setTimeout(r,ms)),waitForUnlockMs=0,unlockPollMs=1000,includeCompleted=false,finalSweep=false,sweepDelayMs=2500}) {
  const attempted=new Set(),failed=new Set(),permanentFailed=new Set();
  let waitedForUnlockMs=0,swept=false,taskTotal=0;
  const makeStats=(items,doneSet)=>{
    const completed=items.filter(i=>doneSet.has(i.id)).length;
    return {
      completed,
      total:items.length,
      failed:failed.size,
      pending:items.length-completed,
      processed:attempted.size,
      ...(includeCompleted && taskTotal>0 ? {taskDone:Math.min(attempted.size,taskTotal),taskTotal} : {})
    };
  };
  while(true) {
    signal?.throwIfAborted();
    const snapshot=await scan();
    let activeItems=snapshot.items;
    let activeDone=completedIds(snapshot.progress);
    let pending=pendingItems(activeItems,snapshot.progress,attempted,types,includeCompleted);
    if(includeCompleted) taskTotal=Math.max(taskTotal,attempted.size+pending.length);
    const stats=makeStats(activeItems,activeDone);
    onUpdate({stats,snapshot});
    if(!pending.length) {
      const locked=lockedItems(activeItems,snapshot.progress,attempted,types);
      if(locked.length && waitedForUnlockMs<waitForUnlockMs) {
        const pause=Math.min(unlockPollMs,waitForUnlockMs-waitedForUnlockMs);
        onUpdate({item:locked[0],status:'waiting'});
        await sleep(pause);
        waitedForUnlockMs+=pause;
        continue;
      }
      if(finalSweep && !swept) {
        swept=true;
        onUpdate({status:'sweeping',stats,snapshot});
        if(sweepDelayMs>0) await sleep(sweepDelayMs);
        signal?.throwIfAborted();
        const sweepSnap=await scan();
        const sweepDone=completedIds(sweepSnap.progress);
        const missed=sweepSnap.items.filter(i=>{
          const kind=i.contentSummary?.typeName;
          if(!types.has(kind) || itemLocked(i) || permanentFailed.has(i.id)) return false;
          const isDone=sweepDone.has(i.id);
          if(!attempted.has(i.id)) return includeCompleted || !isDone;
          if(failed.has(i.id)) return includeCompleted || !isDone;
          if(!isDone && !peerTypes.includes(kind)) return true;
          return false;
        });
        if(!missed.length) {
          const sweepStats=makeStats(sweepSnap.items,sweepDone);
          onUpdate({status:'sweep_clean',stats:sweepStats,snapshot:sweepSnap});
          return sweepStats;
        }
        for(const m of missed) attempted.delete(m.id);
        if(includeCompleted) taskTotal=Math.max(taskTotal,attempted.size+missed.length);
        const sweepStats=makeStats(sweepSnap.items,sweepDone);
        onUpdate({status:'sweep_found',count:missed.length,stats:sweepStats,snapshot:sweepSnap});
        activeItems=sweepSnap.items;
        activeDone=sweepDone;
        pending=missed;
      } else {
        return stats;
      }
    }
    waitedForUnlockMs=0;
    for(const item of pending) {
      signal?.throwIfAborted();
      attempted.add(item.id);
      onUpdate({item,status:'running'});
      try {
        await process(item);
        failed.delete(item.id);
        if(!peerTypes.includes(item.contentSummary?.typeName)) activeDone.add(item.id);
        onUpdate({item,status:'sent',stats:makeStats(activeItems,activeDone)});
      } catch(error) {
        if(signal?.aborted || error.name==='AbortError') throw error;
        failed.add(item.id);
        if(isPermanentItemError(error)) permanentFailed.add(item.id);
        onUpdate({item,status:'error',error:error.message,stats:makeStats(activeItems,activeDone)});
        if(error.fatal) throw error;
      }
    }
  }
}

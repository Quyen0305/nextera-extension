import test from 'node:test';
import assert from 'node:assert/strict';
import {parseSlug, extractCourse, pendingItems, listMissingItems, formatAnswers, runCourse, processBasicItem, videoTypes, assignmentTypes, peerTypes, gradedAssessmentTypes} from '../core.js';

test('only accepts a slug or an actual Coursera course URL', () => {
  assert.equal(parseSlug(' https://www.coursera.org/learn/test-course/home/module/1 '), 'test-course');
  assert.equal(parseSlug('test-course'), 'test-course');
  for (const s of ['', 'https://evil.test/learn/test', 'https://coursera.org.evil.test/learn/test', '../test', 'https://www.coursera.org/learn/']) assert.throws(() => parseSlug(s));
});
test('missing course/progress structure fails rather than treating everything as pending', () => {
  assert.throws(() => extractCourse({elements: []}));
  assert.throws(() => pendingItems([{id:'1'}], {elements:[]}));
});
test('completed, locked, failed and disabled categories are not processed', () => {
  const items = [
    {id:'1',contentSummary:{typeName:'lecture'}},
    {id:'2',isLocked:true,contentSummary:{typeName:'lecture'}},
    {id:'3',contentSummary:{typeName:'supplement'}},
    {id:'4',contentSummary:{typeName:'staffGraded'}},
    {id:'5',contentSummary:{typeName:'lecture'}}
  ];
  assert.deepEqual(pendingItems(items, {elements:[{items:{'1':{progressState:'Completed'}}}]}, new Set(['5']), new Set(['lecture','supplement'])).map(x=>x.id), ['3']);
});
test('model output cannot submit missing, unknown or duplicate answers', () => {
  const q = [{id:'p~q',type:'MULTIPLE_CHOICE',options:[{option_id:'a'},{option_id:'b'}]}];
  assert.deepEqual(formatAnswers(q, {responses:[{question_id:'q',chosen:['b']}]}), [{questionId:'p~q',questionType:'MULTIPLE_CHOICE',questionResponse:{multipleChoiceResponse:{chosen:'b'}}}]);
  for (const responses of [[],[{question_id:'q',chosen:['x']}],[{question_id:'q',chosen:['a','b']}],[{question_id:'q',chosen:['a']},{question_id:'q',chosen:['b']}]]) assert.throws(()=>formatAnswers(q,{responses}));
});
test('numeric answers accept plain numbers as strings or JSON numbers and preserve formatting', () => {
  const q = [{id:'p~n',type:'NUMERIC',options:[]}];
  const cases = [
    ['42', '42'],
    [' -3.14 ', '-3.14'],
    ['0.50', '0.50'],
    ['.5', '.5'],
    ['1e-5', '1e-5'],
    [0, '0'],
    [-2.5, '-2.5'],
    ['+2.5', '2.5']
  ];
  for (const [input, expected] of cases) {
    assert.deepEqual(formatAnswers(q, {responses:[{question_id:'n',answer:input}]}), [{questionId:'p~n',questionType:'NUMERIC',questionResponse:{numericResponse:{answer:expected}}}]);
  }
});
test('numeric answers reject non-numeric, formatted, or non-finite values', () => {
  const q = [{id:'p~n',type:'NUMERIC',options:[]}];
  for (const bad of ['', '   ', '42 km', '1,000', '50%', 'NaN', 'Infinity', '0x10', '1e500', NaN, Infinity, -Infinity, null, undefined, true, []]) {
    assert.throws(() => formatAnswers(q, {responses:[{question_id:'n',answer:bad}]}), /đáp án số không hợp lệ/);
  }
});
test('lecture failure propagates instead of claiming successful completion', async () => {
  const api = async path => { if (path.startsWith('onDemandLecture')) return {elements:[{disableSkippingForward:false}],linked:{'onDemandVideos.v1':[{id:'v'}]}}; throw new Error('HTTP 403'); };
  await assert.rejects(processBasicItem({id:'i',contentSummary:{typeName:'lecture'}},{api,userId:'1',courseId:'c',slug:'s'}), /403/);
});
test('non-skippable video sends play, tracked watchtime, then ended in order', async () => {
  const calls=[];
  await processBasicItem({id:'i',timeCommitment:10000,contentSummary:{typeName:'lecture'}},{userId:'1',courseId:'c',slug:'s',api:async (p,o={})=>{calls.push([p,o]);return {elements:[{disableSkippingForward:true}],linked:{'onDemandVideos.v1':[{id:'v'}]}};}});
  assert.match(calls[1][0], /videoEvents\/play/);
  assert.equal(calls[2][1].body.viewedUpTo, 12000);
  assert.match(calls[3][0], /videoEvents\/ended/);
});
test('runner refreshes locks and verifies completion without repeating failed requests', async () => {
  const done = new Set(); const processed=[]; let rounds=0;
  const scan=async()=>({items:[{id:'a',contentSummary:{typeName:'supplement'}},{id:'b',isLocked:!done.has('a'),contentSummary:{typeName:'supplement'}},{id:'x',contentSummary:{typeName:'supplement'}}],progress:{elements:[{items:Object.fromEntries([...done].map(id=>[id,{progressState:'Completed'}]))}]}});
  const result=await runCourse({scan,types:new Set(['supplement']),process:async item=>{processed.push(item.id); if(item.id==='x')throw new Error('403');done.add(item.id);},onUpdate:()=>rounds++});
  assert.deepEqual(processed,['a','x','b']);
  assert.equal(result.completed,2);
  assert.equal(result.failed,1);
  assert.equal(result.total,3);
  assert.ok(rounds>0);
});
test('stop prevents the next item from being sent', async () => {
  const abort=new AbortController(); const processed=[];
  const scan=async()=>({items:['a','b'].map(id=>({id,contentSummary:{typeName:'supplement'}})),progress:{elements:[{items:{}}]}});
  await assert.rejects(runCourse({scan,types:new Set(['supplement']),signal:abort.signal,process:async item=>{processed.push(item.id);abort.abort();}}), {name:'AbortError'});
  assert.deepEqual(processed,['a']);
});
test('HTTP success without completed progress is reported as pending', async () => {
  const result=await runCourse({scan:async()=>({items:[{id:'a',contentSummary:{typeName:'supplement'}}],progress:{elements:[{items:{}}]}}),types:new Set(['supplement']),process:async()=>{}});
  assert.equal(result.completed,0); assert.equal(result.pending,1);
});


test('runner waits for a short lock and processes the item after unlock', async () => {
  let scans=0; const processed=[]; const done=new Set(); const sleeps=[];
  const scan=async()=>{
    scans++;
    const locked=scans<3;
    return {items:[{id:'a',isLocked:locked,lockedStatus:locked?'LOCKED':'UNLOCKED',contentSummary:{typeName:'supplement'}}],progress:{elements:[{items:Object.fromEntries([...done].map(id=>[id,{progressState:'Completed'}]))}]}};
  };
  const result=await runCourse({scan,types:new Set(['supplement']),waitForUnlockMs:35000,unlockPollMs:1000,sleep:async ms=>{sleeps.push(ms);},process:async item=>{processed.push(item.id);done.add(item.id);}});
  assert.deepEqual(processed,['a']);
  assert.equal(result.completed,1);
  assert.deepEqual(sleeps,[1000,1000]);
});
test('assignmentTypes includes discussionPrompt and peerTypes alongside assessments and videoTypes includes supplements', () => {
  assert.deepEqual(videoTypes, ['lecture', 'supplement']);
  assert.deepEqual(peerTypes, ['phasedPeer', 'gradedPeer', 'closedPeer', 'peer']);
  assert.deepEqual(gradedAssessmentTypes, ['staffGraded']);
  assert.deepEqual(assignmentTypes, ['ungradedAssignment', 'staffGraded', 'discussionPrompt', 'phasedPeer', 'gradedPeer', 'closedPeer', 'peer']);
});
test('pendingItems and runCourse include completed items once when includeCompleted is true', async () => {
  const items = [
    {id:'g1',contentSummary:{typeName:'staffGraded'}},
    {id:'g2',contentSummary:{typeName:'staffGraded'}},
    {id:'g3',isLocked:true,contentSummary:{typeName:'staffGraded'}},
    {id:'u1',contentSummary:{typeName:'ungradedAssignment'}}
  ];
  const progress = {elements:[{items:{g1:{progressState:'Completed'}, u1:{progressState:'Completed'}}}]};
  assert.deepEqual(pendingItems(items, progress, new Set(), new Set(gradedAssessmentTypes), false).map(x=>x.id), ['g2']);
  assert.deepEqual(pendingItems(items, progress, new Set(), new Set(gradedAssessmentTypes), true).map(x=>x.id), ['g1','g2']);
  assert.deepEqual(pendingItems(items, progress, new Set(['g1']), new Set(gradedAssessmentTypes), true).map(x=>x.id), ['g2']);

  const visited = [];
  const stats = await runCourse({
    scan: async () => ({items, progress}),
    types: new Set(gradedAssessmentTypes),
    includeCompleted: true,
    process: async item => { visited.push(item.id); }
  });
  assert.deepEqual(visited, ['g1', 'g2']);
  assert.equal(stats.processed, 2);
  assert.equal(stats.failed, 0);
});

test('runCourse finalSweep catches newly unlocked, transiently failed, and unfinished items once while skipping permanent blockers and submitted peers', async () => {
  const done = new Set();
  const processed = [];
  const statuses = [];
  let scanCount = 0;
  let transientAttempts = 0;
  let unfinishedAttempts = 0;

  const scan = async () => {
    scanCount++;
    // q-delayed unlocks only on the sweep scan (scanCount >= 3)
    const delayedLocked = scanCount < 3;
    return {
      items: [
        {id:'q-transient', contentSummary:{typeName:'staffGraded'}},
        {id:'q-unfinished', contentSummary:{typeName:'ungradedAssignment'}},
        {id:'q-perm', contentSummary:{typeName:'staffGraded'}},
        {id:'p-peer', contentSummary:{typeName:'phasedPeer'}},
        {id:'q-delayed', isLocked:delayedLocked, lockedStatus:delayedLocked?'LOCKED':'UNLOCKED', contentSummary:{typeName:'staffGraded'}}
      ],
      progress: {elements:[{items:Object.fromEntries([...done].map(id => [id, {progressState:'Completed'}]))}]}
    };
  };

  const stats = await runCourse({
    scan,
    types: new Set(assignmentTypes),
    finalSweep: true,
    sweepDelayMs: 50,
    sleep: async () => {},
    onUpdate: u => { if (u.status && !u.item) statuses.push(u.status); },
    process: async item => {
      processed.push(item.id);
      if (item.id === 'q-transient') {
        transientAttempts++;
        if (transientAttempts === 1) throw new Error('AI lỗi tạm thời (429)');
        done.add(item.id);
        return;
      }
      if (item.id === 'q-unfinished') {
        unfinishedAttempts++;
        if (unfinishedAttempts >= 2) done.add(item.id);
        return;
      }
      if (item.id === 'q-perm') {
        throw new Error('Không có lượt làm bài khả dụng.');
      }
      if (item.id === 'p-peer') {
        // Submitted peer stays NotCompleted while waiting for classmate reviews
        return;
      }
      if (item.id === 'q-delayed') {
        done.add(item.id);
      }
    }
  });

  assert.deepEqual(processed, [
    'q-transient', 'q-unfinished', 'q-perm', 'p-peer',
    'q-transient', 'q-unfinished', 'q-delayed'
  ]);
  assert.deepEqual(statuses, ['sweeping', 'sweep_found']);
  assert.equal(stats.completed, 3);
  assert.equal(stats.failed, 1, 'transient failure must clear on sweep success; only q-perm stays failed');
  assert.equal(stats.processed, 5);
});

test('runCourse finalSweep emits sweep_clean and stops after 1 sweep when no missed items remain', async () => {
  const done = new Set();
  const statuses = [];
  const stats = await runCourse({
    scan: async () => ({
      items: [{id:'q1', contentSummary:{typeName:'staffGraded'}}],
      progress: {elements:[{items:Object.fromEntries([...done].map(id => [id, {progressState:'Completed'}]))}]}
    }),
    types: new Set(assignmentTypes),
    finalSweep: true,
    sweepDelayMs: 0,
    onUpdate: u => { if (u.status && !u.item) statuses.push(u.status); },
    process: async item => { done.add(item.id); }
  });
  assert.deepEqual(statuses, ['sweeping', 'sweep_clean']);
  assert.equal(stats.completed, 1);
  assert.equal(stats.failed, 0);
});

test('runCourse emits live stats after each item completes before the next scan', async () => {
  const done = new Set();
  const snapshotsPerSent = [];
  let scans = 0;
  await runCourse({
    scan: async () => {
      scans++;
      return {
        items: ['a', 'b', 'c'].map(id => ({id, contentSummary:{typeName:'supplement'}})),
        progress: {elements:[{items:Object.fromEntries([...done].map(id => [id, {progressState:'Completed'}]))}]}
      };
    },
    types: new Set(['supplement']),
    onUpdate: u => {
      if (u.status === 'sent') snapshotsPerSent.push({id:u.item.id, completed:u.stats?.completed, pending:u.stats?.pending, scans});
    },
    process: async item => { done.add(item.id); }
  });
  assert.deepEqual(snapshotsPerSent, [
    {id:'a', completed:1, pending:2, scans:1},
    {id:'b', completed:2, pending:1, scans:1},
    {id:'c', completed:3, pending:0, scans:1}
  ]);

  const taskSteps = [];
  await runCourse({
    scan: async () => ({
      items: ['g1', 'g2'].map(id => ({id, contentSummary:{typeName:'staffGraded'}})),
      progress: {elements:[{items:{g1:{progressState:'Completed'}, g2:{progressState:'Completed'}}}]}
    }),
    types: new Set(['staffGraded']),
    includeCompleted: true,
    onUpdate: u => {
      if (u.status === 'sent') taskSteps.push([u.item.id, u.stats?.taskDone, u.stats?.taskTotal]);
    },
    process: async () => {}
  });
  assert.deepEqual(taskSteps, [['g1', 1, 2], ['g2', 2, 2]]);
});

test('listMissingItems resolves module labels via elementIds, itemGroups and moduleIds order and respects extraDoneIds', () => {
  const course = extractCourse({
    elements: [{id:'c1', moduleIds:['m1', 'm2']}],
    linked: {
      'onDemandCourseMaterialModules.v1': [
        {id:'m2', name:'Hadoop Ecosystem', lessonIds:['l2']},
        {id:'m1', name:'Module 1: Foundations', lessonIds:['l1']}
      ],
      'onDemandCourseMaterialLessons.v1': [
        {id:'l1', elementIds:['item~v1', 'item~q1']},
        {id:'l2', elementIds:['itemGroup~g1', 'item~p1']}
      ],
      'onDemandCourseMaterialPassableItemGroups.v1': [
        {id:'g1', passableItemGroupChoiceIds:['ch1']}
      ],
      'onDemandCourseMaterialPassableItemGroupChoices.v1': [
        {id:'ch1', itemIds:['q2']}
      ],
      'onDemandCourseMaterialItems.v2': [
        {id:'p1', name:'MapReduce Peer', isLocked:true, contentSummary:{typeName:'phasedPeer'}},
        {id:'q2', name:'HDFS Quiz', contentSummary:{typeName:'staffGraded'}},
        {id:'v1', name:'Welcome Video', contentSummary:{typeName:'lecture'}},
        {id:'q1', name:'Intro Quiz', contentSummary:{typeName:'ungradedAssignment'}}
      ]
    }
  });
  const snapshot = {...course, progress:{elements:[{items:{v1:{progressState:'Completed'}}}]}};
  const missing = listMissingItems(snapshot);
  assert.deepEqual(
    missing.map(m => [m.id, m.name, m.moduleLabel, m.typeLabel, m.locked]),
    [
      ['q1', 'Intro Quiz', 'Module 1: Foundations', 'Luyện tập', false],
      ['q2', 'HDFS Quiz', 'Module 2: Hadoop Ecosystem', 'Chấm điểm', false],
      ['p1', 'MapReduce Peer', 'Module 2: Hadoop Ecosystem', 'Đồng đẳng', true]
    ]
  );
  const afterLive = listMissingItems(snapshot, ['q1']);
  assert.deepEqual(afterLive.map(m => m.id), ['q2', 'p1']);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {JobController} from '../job.js';
function fixture(extra={}) {
  const done=new Set();const writes=[];
  const transport=()=>({api:async(path,options={})=>{
    if(path==='adminUserPermissions.v1')return {elements:[{id:'1'}]};
    if(path==='onDemandCourseMaterials.v2/')return {elements:[{id:'c'}],linked:{'onDemandCourseMaterialItems.v2':['a','b'].map(id=>({id,name:id,contentSummary:{typeName:'supplement'}}))}};
    if(path.startsWith('onDemandCoursesProgress'))return {elements:[{items:Object.fromEntries([...done].map(id=>[id,{progressState:'Completed'}]))}]};
    writes.push(options.body.itemId);done.add(options.body.itemId);return {};
  }});
  return {job:new JobController({transport,wait:async()=>{},...extra}),writes};
}
test('background continues independently, publishes progress and never persists API key',async()=>{
  const states=[];const {job,writes}=fixture({publish:s=>states.push(s)});
  await job.load({tabId:1,slug:'test'});
  await job.start({types:['supplement'],ai:{key:'secret-key'}});
  assert.deepEqual(writes,['a','b']);
  const runningCompleted=states.filter(s=>s.phase==='running'&&s.stats).map(s=>s.stats.completed);
  assert.ok(runningCompleted.includes(0) && runningCompleted.includes(1) && runningCompleted.includes(2),`expected incremental completed updates 0->1->2, got ${JSON.stringify(runningCompleted)}`);
  assert.equal(job.state.stats.completed,2);
  assert.equal(job.state.phase,'done');
  assert.equal(JSON.stringify(states).includes('secret-key'),false);
});
test('a second start is rejected while the background job is active',async()=>{
  let release;const wait=()=>new Promise(r=>{release=r;});
  const {job}=fixture({wait});await job.load({tabId:1,slug:'test'});
  const task=job.start({types:['supplement']});
  await assert.rejects(job.start({types:['supplement']}),/đang chạy/);
  job.stop();
  for(let i=0;i<20&&!release;i++)await Promise.resolve();
  release?.();await task;
  assert.equal(job.state.phase,'stopped');
});
test('restoring an interrupted worker never automatically repeats submissions',()=>{
  const {job,writes}=fixture({initial:{phase:'running',busy:true,loaded:{slug:'test'},logs:[]}});
  assert.equal(job.state.busy,false);assert.equal(job.state.phase,'interrupted');
  assert.equal(job.state.loaded,null);assert.deepEqual(writes,[]);
});
test('JobController supports perfect 100% mode across already-completed staffGraded items',async()=>{
  const queried=[];
  const transport=()=>({
    api:async(path)=>{
      if(path==='adminUserPermissions.v1')return {elements:[{id:'1'}]};
      if(path==='onDemandCourseMaterials.v2/')return {elements:[{id:'c'}],linked:{'onDemandCourseMaterialItems.v2':[
        {id:'g-perfect',name:'Quiz A',contentSummary:{typeName:'staffGraded'}},
        {id:'g-locked',name:'Quiz B',contentSummary:{typeName:'staffGraded'}},
        {id:'u-skip',name:'Practice',contentSummary:{typeName:'ungradedAssignment'}}
      ]}};
      if(path.startsWith('onDemandCoursesProgress'))return {elements:[{items:{'g-perfect':{progressState:'Completed'},'g-locked':{progressState:'Completed'}}}]};
      throw new Error('Unexpected api '+path);
    },
    graphql:async(op,q,vars)=>{
      queried.push([op,vars.itemId]);
      if(vars.itemId==='g-perfect')return {SubmissionState:{queryState:{allowedAction:'START_NEW_ATTEMPT',outcome:{isPassed:true,earnedGrade:1},feedback:{feedbackId:'f1',outcome:{latestScore:10,highestScore:10,maxScore:10}}}}};
      return {SubmissionState:{queryState:{allowedAction:'VIEW_FEEDBACK',outcome:{isPassed:true,earnedGrade:0.8},feedback:{feedbackId:'f2',outcome:{latestScore:8,highestScore:8,maxScore:10}},attempts:{rateLimiterConfig:{attemptsRemainingIncreasesAt:'2026-12-01T08:00:00Z'}}}}};
    }
  });
  const job=new JobController({transport,wait:async()=>{}});
  await job.load({tabId:1,slug:'test'});
  await job.start({types:['staffGraded'],includeCompleted:true,targetGrade:1,maxAttempts:10,ai:{provider:'gemini',model:'gemini-3.1-flash-lite',key:'k'}});
  assert.deepEqual(queried,[['QueryState','g-perfect'],['QueryState','g-locked']]);
  assert.equal(job.state.phase,'done');
  assert.match(job.state.message,/2 bài chấm điểm.*100%.*1/);
});

test('JobController runs a final sweep after assignments and completes a delayed-unlock discussion',async()=>{
  const done=new Set();
  const posted=[];
  let materialScans=0;
  const transport=()=>({
    api:async(path,options={})=>{
      if(path==='adminUserPermissions.v1')return {elements:[{id:'1'}]};
      if(path==='onDemandCourseMaterials.v2/'){
        materialScans++;
        // d2 unlocks only on the final sweep scan (load=1, pass1=2, post-pass1=3, sweep=4)
        const d2Locked=materialScans<4;
        return {elements:[{id:'c'}],linked:{'onDemandCourseMaterialItems.v2':[
          {id:'d1',name:'Discussion 1',contentSummary:{typeName:'discussionPrompt'}},
          {id:'d2',name:'Discussion 2',isLocked:d2Locked,lockedStatus:d2Locked?'LOCKED':'UNLOCKED',contentSummary:{typeName:'discussionPrompt'}}
        ]}};
      }
      if(path.startsWith('onDemandCoursesProgress'))return {elements:[{items:Object.fromEntries([...done].map(id=>[id,{progressState:'Completed'}]))}]};
      if(path.startsWith('onDemandDiscussionPrompts.v1/')){
        const iid=decodeURIComponent(path.slice('onDemandDiscussionPrompts.v1/'.length)).split('~').at(-1);
        return {elements:[{}],linked:{'onDemandDiscussionPromptQuestions.v1':[{id:`c~${iid}`}]}};
      }
      if(path==='onDemandCourseForumAnswers.v1/'){
        const iid=options.body.courseForumQuestionId.split('~').at(-1);
        posted.push(iid);done.add(iid);return {elements:[{id:`a-${iid}`}]};
      }
      throw new Error('Unexpected api '+path);
    }
  });
  const job=new JobController({transport,wait:async()=>{}});
  await job.load({tabId:1,slug:'test'});
  await job.start({types:['discussionPrompt']});
  assert.deepEqual(posted,['d1','d2']);
  assert.equal(job.state.stats.completed,2);
  assert.equal(job.state.phase,'done');
  assert.ok(job.state.logs.some(l=>l.includes('Phát hiện 1 bài tập còn sót')));
});

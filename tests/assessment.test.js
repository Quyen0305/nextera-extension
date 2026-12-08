import test from 'node:test';
import assert from 'node:assert/strict';
import {readQuestions, readQuizContext, solveAssessment, forumId, toCml, solveDiscussion} from '../assessment.js';
test('unsupported question stops assessment rather than submitting blanks',()=>{
  assert.throws(()=>readQuestions([{__typename:'Submission_FileUploadQuestion',partId:'x'}]),/hỗ trợ/);
});
test('text blocks are skipped and HTML prompts are understood',()=>{
  assert.deepEqual(readQuestions([{__typename:'Submission_TextBlock'}, {__typename:'Submission_TextExactMatchQuestion',partId:'x',questionSchema:{prompt:{value:'<b>Hi</b>'}}}]),[{id:'x',type:'TEXT_EXACT_MATCH',text:'<b>Hi</b>',options:[]}]);
});
test('saved draft ID is used for submission and no retry occurs without feedback',async()=>{
  const mutations=[];
  const state={allowedAction:'RESUME_DRAFT',attempts:{inProgressAttempt:{id:'attempt',draft:{id:'old',parts:[{__typename:'Submission_MultipleChoiceQuestion',partId:'q',questionSchema:{prompt:{cmlValue:'Q'},options:[{optionId:'a',display:{cmlValue:'A'}}]}}]}}}};
  const ctx={courseId:'c',maxAttempts:3,sleep:async()=>{},log:()=>{},askAI:async()=>({responses:[{question_id:'q',chosen:['a']}]}),graphql:async(op,query,variables)=>{
    if(op==='QueryState')return {SubmissionState:{queryState:state}};
    if(op==='AssignmentFeedback')return {SubmissionState:{queryState:{feedback:null}}};
    mutations.push([op,variables]);
    if(op==='Submission_SaveResponses')return {Submission_SaveResponses:{__typename:'Submission_SaveResponsesSuccess',submissionState:{attempts:{inProgressAttempt:{draft:{id:'new'}}}}}};
    if(op==='Submission_SubmitLatestDraft')return {Submission_SubmitLatestDraft:{__typename:'Submission_SubmitLatestDraftSuccess'}};
    throw new Error('Unexpected operation');
  }};
  await assert.rejects(solveAssessment({id:'i'},ctx),/phản hồi/);
  assert.equal(mutations.length,2);
  assert.equal(mutations[1][1].input.submissionId,'new');
});
test('reads Submission_NumericQuestion with CML and HTML prompts',()=>{
  assert.deepEqual(readQuestions([
    {__typename:'Submission_NumericQuestion',partId:'n1',questionSchema:{prompt:{cmlValue:'<co-content><text>2 + 2 = ?</text></co-content>'}}},
    {__typename:'Submission_NumericQuestion',partId:'n2',questionSchema:{prompt:{value:'<p>Pi to 2 decimals</p>'}}}
  ]),[
    {id:'n1',type:'NUMERIC',text:'<co-content><text>2 + 2 = ?</text></co-content>',options:[]},
    {id:'n2',type:'NUMERIC',text:'<p>Pi to 2 decimals</p>',options:[]}
  ]);
});
test('solves Submission_NumericQuestion and saves numericResponse payload',async()=>{
  const mutations=[];
  let aiPrompt,aiSystem;
  const state={allowedAction:'RESUME_DRAFT',attempts:{inProgressAttempt:{id:'attempt',draft:{id:'draft-1',parts:[{__typename:'Submission_NumericQuestion',partId:'p~num1',questionSchema:{prompt:{cmlValue:'Compute -3.14'}}}]}}}};
  const ctx={courseId:'c',maxAttempts:1,sleep:async()=>{},log:()=>{},askAI:async(prompt,system)=>{
    aiPrompt=prompt;aiSystem=system;
    return {responses:[{question_id:'num1',answer:-3.14}]};
  },graphql:async(op,query,variables)=>{
    if(op==='QueryState')return {SubmissionState:{queryState:state}};
    if(op==='AssignmentFeedback')return {SubmissionState:{queryState:{feedback:{outcome:{latestScore:1,maxScore:1},parts:[]}}}};
    mutations.push([op,variables]);
    if(op==='Submission_SaveResponses')return {Submission_SaveResponses:{__typename:'Submission_SaveResponsesSuccess',submissionState:{attempts:{inProgressAttempt:{draft:{id:'draft-2'}}}}}};
    if(op==='Submission_SubmitLatestDraft')return {Submission_SubmitLatestDraft:{__typename:'Submission_SubmitLatestDraftSuccess'}};
    throw new Error('Unexpected operation');
  }};
  await solveAssessment({id:'item-1'},ctx);
  assert.equal(aiPrompt.questions[0].type,'NUMERIC');
  assert.match(aiSystem,/NUMERIC/);
  assert.deepEqual(mutations[0],[
    'Submission_SaveResponses',
    {input:{courseId:'c',itemId:'item-1',attemptId:'attempt',questionResponses:[{questionId:'p~num1',questionType:'NUMERIC',questionResponse:{numericResponse:{answer:'-3.14'}}}]}}
  ]);
  assert.equal(mutations[1][0],'Submission_SubmitLatestDraft');
  assert.equal(mutations[1][1].input.submissionId,'draft-2');
});
test('defaults to 3 attempts, ignores stale feedbackId, and passes feedback to retry',async()=>{
  let attemptNum=0,fbPolls=0;
  const aiCalls=[],logs=[];
  const makeDraft=(id)=>({allowedAction:'RESUME_DRAFT',feedback:attemptNum>0?{feedbackId:'fb-1'}:null,attempts:{inProgressAttempt:{id:`att-${attemptNum}`,draft:{id,parts:[{__typename:'Submission_MultipleChoiceQuestion',partId:'p~q1',questionSchema:{prompt:{cmlValue:'Q1'},options:[{optionId:'o1',display:{cmlValue:'Wrong'}},{optionId:'o2',display:{cmlValue:'Right'}}]}}]}}}});
  const ctx={courseId:'c',sleep:async()=>{},log:m=>logs.push(m),askAI:async(prompt,system)=>{
    aiCalls.push({prompt:structuredClone(prompt),system});
    return {responses:[{question_id:'q1',chosen:[aiCalls.length===1?'o1':'o2']}]};
  },graphql:async(op)=>{
    if(op==='QueryState')return {SubmissionState:{queryState:makeDraft(`d-${attemptNum}`)}};
    if(op==='Submission_SaveResponses')return {Submission_SaveResponses:{__typename:'Submission_SaveResponsesSuccess',submissionState:{attempts:{inProgressAttempt:{draft:{id:`saved-${attemptNum}`}}}}}};
    if(op==='Submission_SubmitLatestDraft'){attemptNum++;return {Submission_SubmitLatestDraft:{__typename:'Submission_SubmitLatestDraftSuccess'}};}
    if(op==='AssignmentFeedback'){
      fbPolls++;
      if(attemptNum===1)return {SubmissionState:{queryState:{feedback:{feedbackId:'fb-1',outcome:{latestScore:0,maxScore:1},parts:[{__typename:'Submission_GradedMultipleChoiceQuestion',partId:'ev~q1',questionSchema:{prompt:{cmlValue:'Q1'},options:[{optionId:'o1',display:{cmlValue:'Wrong'}},{optionId:'o2',display:{cmlValue:'Right'}}]},multipleChoiceResponse:{chosen:'o1'},feedback:{correctness:'INCORRECT',autoGradedFeedbackOutcome:{score:0,maxScore:1}}}]}}}};
      if(fbPolls===2)return {SubmissionState:{queryState:{feedback:{feedbackId:'fb-1',outcome:{latestScore:0,maxScore:1},parts:[]}}}};
      return {SubmissionState:{queryState:{feedback:{feedbackId:'fb-2',outcome:{latestScore:1,maxScore:1},parts:[]}}}};
    }
    throw new Error('Unexpected operation '+op);
  }};
  await solveAssessment({id:'item-retry'},ctx);
  assert.equal(aiCalls.length,2);
  assert.equal(fbPolls,3);
  assert.match(aiCalls[1].system,/CORRECT/);
  assert.equal(aiCalls[1].prompt.previous_attempts.length,1);
  assert.equal(aiCalls[1].prompt.previous_attempts[0].feedback[0].correctness,'INCORRECT');
  assert.deepEqual(aiCalls[1].prompt.previous_attempts[0].feedback[0].submitted,['Wrong']);
  assert.deepEqual(logs,['Điểm 0% — lượt 1','Điểm 100% — lượt 2']);
});
test('seeds previous_attempts from existing Coursera feedback including null-response numeric answers',async()=>{
  let started=false,submitted=false;
  const aiCalls=[];
  const ctx={courseId:'c',maxAttempts:1,sleep:async()=>{},log:()=>{},askAI:async(prompt)=>{
    aiCalls.push(structuredClone(prompt));
    return {responses:[{question_id:'n1',answer:'31'}]};
  },graphql:async(op)=>{
    if(op==='QueryState')return {SubmissionState:{queryState:{
      allowedAction:started?'RESUME_DRAFT':'START_NEW_ATTEMPT',
      feedback:{feedbackId:'fb-prior',outcome:{latestScore:0,maxScore:1}},
      attempts:{
        lastSubmission:{submission:{parts:[{__typename:'Submission_NumericQuestion',partId:'res~n1',questionSchema:{prompt:{cmlValue:'Count Cheshire'}},numericResponse:{answer:'27'}}]}},
        inProgressAttempt:started?{id:'att-new',draft:{id:'d-new',parts:[{__typename:'Submission_NumericQuestion',partId:'res~n1',questionSchema:{prompt:{cmlValue:'Count Cheshire'}}}]}}:null
      }
    }}};
    if(op==='Submission_StartAttempt'){started=true;return {Submission_StartAttempt:{__typename:'Submission_StartAttemptSuccess'}};}
    if(op==='Submission_SaveResponses')return {Submission_SaveResponses:{__typename:'Submission_SaveResponsesSuccess',submissionState:{attempts:{inProgressAttempt:{draft:{id:'d-saved'}}}}}};
    if(op==='Submission_SubmitLatestDraft'){submitted=true;return {Submission_SubmitLatestDraft:{__typename:'Submission_SubmitLatestDraftSuccess'}};}
    if(op==='AssignmentFeedback'){
      if(!submitted)return {SubmissionState:{queryState:{feedback:{feedbackId:'fb-prior',outcome:{latestScore:0,maxScore:1},parts:[{__typename:'Submission_GradedNumericQuestion',partId:'ev~n1',questionSchema:{prompt:{cmlValue:'Count Cheshire'}},numericResponse:null,feedback:{correctness:'INCORRECT',autoGradedFeedbackOutcome:{score:0,maxScore:1}}}]}}}};
      return {SubmissionState:{queryState:{feedback:{feedbackId:'fb-new',outcome:{latestScore:1,maxScore:1},parts:[]}}}};
    }
    throw new Error('Unexpected operation '+op);
  }};
  await solveAssessment({id:'item-seed'},ctx);
  assert.equal(aiCalls.length,1);
  assert.equal(aiCalls[0].previous_attempts.length,1);
  assert.equal(aiCalls[0].previous_attempts[0].feedback[0].submitted,'27');
  assert.equal(aiCalls[0].previous_attempts[0].feedback[0].correctness,'INCORRECT');
});
test('stops when feedbackId remains stale after submission',async()=>{
  let submitCount=0;
  const ctx={courseId:'c',maxAttempts:3,sleep:async()=>{},log:()=>{},askAI:async()=>({responses:[{question_id:'n1',answer:'4'}]}),graphql:async(op)=>{
    if(op==='QueryState')return {SubmissionState:{queryState:{allowedAction:'RESUME_DRAFT',feedback:{feedbackId:'fb-old'},attempts:{inProgressAttempt:{id:'a1',draft:{id:'d1',parts:[{__typename:'Submission_NumericQuestion',partId:'n1',questionSchema:{prompt:{cmlValue:'Q'}}}]}}}}}};
    if(op==='Submission_SaveResponses')return {Submission_SaveResponses:{__typename:'Submission_SaveResponsesSuccess',submissionState:{attempts:{inProgressAttempt:{draft:{id:'d2'}}}}}};
    if(op==='Submission_SubmitLatestDraft'){submitCount++;return {Submission_SubmitLatestDraft:{__typename:'Submission_SubmitLatestDraftSuccess'}};}
    if(op==='AssignmentFeedback')return {SubmissionState:{queryState:{feedback:{feedbackId:'fb-old',outcome:{latestScore:0,maxScore:1},parts:[]}}}};
    throw new Error('Unexpected operation '+op);
  }};
  await assert.rejects(solveAssessment({id:'item-stale'},ctx),/phản hồi/);
  assert.equal(submitCount,1);
});
test('waits past 5 polls when Coursera takes longer to replace previous feedbackId',async()=>{
  let pollsAfterSubmit=0,submitted=false;
  const logs=[];
  const ctx={courseId:'c',maxAttempts:3,sleep:async()=>{},log:m=>logs.push(m),askAI:async()=>({responses:[{question_id:'n1',answer:'4'}]}),graphql:async(op)=>{
    if(op==='QueryState')return {SubmissionState:{queryState:{allowedAction:'RESUME_DRAFT',feedback:{feedbackId:'fb-old'},attempts:{inProgressAttempt:{id:'a1',draft:{id:'d1',parts:[{__typename:'Submission_NumericQuestion',partId:'n1',questionSchema:{prompt:{cmlValue:'Q'}}}]}}}}}};
    if(op==='Submission_SaveResponses')return {Submission_SaveResponses:{__typename:'Submission_SaveResponsesSuccess',submissionState:{attempts:{inProgressAttempt:{draft:{id:'d2'}}}}}};
    if(op==='Submission_SubmitLatestDraft'){submitted=true;return {Submission_SubmitLatestDraft:{__typename:'Submission_SubmitLatestDraftSuccess'}};}
    if(op==='AssignmentFeedback'){
      if(!submitted)return {SubmissionState:{queryState:{feedback:{feedbackId:'fb-old',outcome:{latestScore:3.35,maxScore:5},parts:[]}}}};
      pollsAfterSubmit++;
      if(pollsAfterSubmit<8)return {SubmissionState:{queryState:{feedback:{feedbackId:'fb-old',outcome:{latestScore:3.35,maxScore:5},parts:[]}}}};
      return {SubmissionState:{queryState:{feedback:{feedbackId:'fb-new',outcome:{latestScore:4.6,maxScore:5},parts:[]}}}};
    }
    throw new Error('Unexpected operation '+op);
  }};
  await solveAssessment({id:'item-slow'},ctx);
  assert.equal(pollsAfterSubmit,8);
  assert.deepEqual(logs,['Điểm 92% — lượt 1']);
});
test('solveDiscussion posts "me" in CML without calling AI API',async()=>{
  assert.equal(forumId('course1~item1~q1','course1'),'course1~q1');
  assert.equal(forumId('99~course1~item1~q1','course1'),'course1~q1');
  assert.equal(forumId('other~item1~q1','course1'),'');
  assert.equal(toCml('Line 1 & <tag>\n\nLine "2"'),'<co-content><text>Line 1 &amp; &lt;tag&gt;</text><text>Line &quot;2&quot;</text></co-content>');
  const calls=[];
  const ctx={
    userId:'10001',courseId:'course1',
    askAI:async()=>{throw new Error('solveDiscussion must not call AI');},
    api:async(path,opts={})=>{
      calls.push([path,opts]);
      if(path.startsWith('onDemandDiscussionPrompts.v1/')) {
        return {
          elements:[{promptType:{typeName:'questionPerSession',definition:{courseItemForumQuestionId:'course1~zBlBA~qABC'}}}],
          linked:{'onDemandDiscussionPromptQuestions.v1':[{id:'10001~course1~zBlBA~qABC'}]}
        };
      }
      return {};
    }
  };
  await solveDiscussion({id:'zBlBA'},ctx);
  assert.equal(calls.length,2);
  assert.equal(calls[1][0],'onDemandCourseForumAnswers.v1/');
  assert.equal(calls[1][1].method,'POST');
  assert.deepEqual(calls[1][1].body,{
    courseForumQuestionId:'course1~qABC',
    content:{typeName:'cml',definition:{dtdId:'discussion/1',value:'<co-content><text>me</text></co-content>'}}
  });
});
test('solveDiscussion spaces consecutive posts and retries politely on HTTP 401 forum flood limit',async()=>{
  let postTries=0;
  const sleeps=[],logs=[];
  const discussionState={lastPostAt:0,throttledCount:0};
  const ctx={
    userId:'10001',courseId:'course1',discussionState,discussionSpacingMs:6000,discussionRetryDelaysMs:[15000,30000],
    sleep:async ms=>{sleeps.push(ms);},log:m=>logs.push(m),
    api:async(path)=>{
      if(path.startsWith('onDemandDiscussionPrompts.v1/')) {
        return {
          elements:[{promptType:{typeName:'questionPerSession',definition:{courseItemForumQuestionId:'course1~zBlBA~qABC'}}}],
          linked:{'onDemandDiscussionPromptQuestions.v1':[{id:'10001~course1~zBlBA~qABC'}]}
        };
      }
      postTries++;
      if(postTries===1) {
        const err=new Error('Coursera HTTP 401');
        err.status=401;err.fatal=true;err.retryAfter='20';
        err.data={errorCode:'rateLimited',message:'Too many posts'};
        throw err;
      }
      return {};
    }
  };
  await solveDiscussion({id:'d1'},ctx);
  assert.equal(postTries,2);
  assert.deepEqual(sleeps,[20000],'must honor larger Retry-After on HTTP 401 retry');
  assert.ok(logs.some(l=>l.includes('HTTP 401') && l.includes('20 giây')));
  assert.equal(discussionState.throttledCount,0);

  // Second consecutive discussion right after first must pause for discussionSpacingMs
  await solveDiscussion({id:'d2'},ctx);
  assert.equal(sleeps.length,2);
  assert.ok(sleeps[1]>0 && sleeps[1]<=6000,`expected spacing pause <=6000ms, got ${sleeps[1]}`);
});
test('solveDiscussion downgrades exhausted POST 401 throttle to non-fatal retryable item error and distinguishes real GET 401 logout',async()=>{
  const sleeps=[];
  const discussionState={lastPostAt:0,throttledCount:0};
  const ctx={
    userId:'10001',courseId:'course1',discussionState,discussionRetryDelaysMs:[5000],
    sleep:async ms=>{sleeps.push(ms);},log:()=>{},
    api:async(path)=>{
      if(path.startsWith('onDemandDiscussionPrompts.v1/')) {
        return {elements:[{promptType:{definition:{courseItemForumQuestionId:'course1~z~q1'}}}],linked:{}};
      }
      const err=new Error('Coursera HTTP 401');
      err.status=401;err.fatal=true;err.data={message:'You have created too many posts'};
      throw err;
    }
  };
  await assert.rejects(
    solveDiscussion({id:'d-flood'},ctx),
    e=>e.fatal===false && !e.permanent && e.status===401 && /giới hạn tần suất đăng thảo luận/.test(e.message) && /too many posts/i.test(e.message)
  );
  assert.deepEqual(sleeps,[5000]);
  assert.equal(discussionState.throttledCount,1);

  // Real logout on GET (adminUserPermissions also fails 401) stays fatal=true
  await assert.rejects(
    solveDiscussion({id:'d-logout'},{
      userId:'10001',courseId:'course1',
      api:async()=>{const err=new Error('Coursera HTTP 401');err.status=401;err.fatal=true;throw err;}
    }),
    e=>e.fatal===true && e.status===401
  );
});
test('targetGrade=1 skips items already at 100% (including raw maxScore with late penalty) without AI or attempt',async()=>{
  const ops=[],logs=[];
  const ctx={
    courseId:'c',targetGrade:1,maxAttempts:10,sleep:async()=>{},log:m=>logs.push(m),
    askAI:async()=>{throw new Error('must not call AI when already 100%');},
    graphql:async(op)=>{
      ops.push(op);
      return {SubmissionState:{queryState:{
        allowedAction:'START_NEW_ATTEMPT',
        outcome:{isPassed:true,earnedGrade:0.8,latePenaltyRatio:0.8},
        feedback:{feedbackId:'fb-max',outcome:{latestScore:5,highestScore:5,maxScore:5}}
      }}};
    }
  };
  await solveAssessment({id:'already-perfect'},ctx);
  assert.deepEqual(ops,['QueryState']);
  assert.ok(logs.some(l=>l.includes('100%')));
});
test('targetGrade=1 retakes already-passed 80% graded quiz up to 100% beyond 3 attempts and passes correctAnswers in feedback',async()=>{
  let submitNum=0;
  const aiCalls=[],logs=[];
  const ctx={
    courseId:'c',targetGrade:1,maxAttempts:5,sleep:async()=>{},log:m=>logs.push(m),
    askAI:async(prompt,system)=>{
      aiCalls.push({prompt:structuredClone(prompt),system});
      return {responses:prompt.questions.map(q=>q.type==='TEXT_EXACT_MATCH'?{question_id:'q2',answer:'hadoop'}:{question_id:'q1',chosen:['o'+(submitNum+1)]})};
    },
    graphql:async(op)=>{
      if(op==='QueryState')return {SubmissionState:{queryState:{
        allowedAction:'RESUME_DRAFT',
        outcome:{isPassed:true,earnedGrade:submitNum===0?0.8:0.9},
        feedback:{feedbackId:`fb-${submitNum}`,outcome:{latestScore:submitNum===0?8:9,highestScore:submitNum===0?8:9,maxScore:10}},
        attempts:{inProgressAttempt:{id:`att-${submitNum}`,draft:{id:`d-${submitNum}`,parts:[
          {__typename:'Submission_MultipleChoiceQuestion',partId:'p~q1',questionSchema:{prompt:{cmlValue:'Q1'},options:[{optionId:'o1',display:{cmlValue:'A'}},{optionId:'o2',display:{cmlValue:'B'}},{optionId:'o3',display:{cmlValue:'C'}},{optionId:'o4',display:{cmlValue:'D'}}]}},
          {__typename:'Submission_TextExactMatchQuestion',partId:'p~q2',questionSchema:{prompt:{cmlValue:'Q2'}}}
        ]}}}
      }}};
      if(op==='Submission_SaveResponses')return {Submission_SaveResponses:{__typename:'Submission_SaveResponsesSuccess',submissionState:{attempts:{inProgressAttempt:{draft:{id:`saved-${submitNum}`}}}}}};
      if(op==='Submission_SubmitLatestDraft'){submitNum++;return {Submission_SubmitLatestDraft:{__typename:'Submission_SubmitLatestDraftSuccess'}};}
      if(op==='AssignmentFeedback'){
        if(submitNum===0)return {SubmissionState:{queryState:{feedback:{feedbackId:'fb-0',outcome:{latestScore:8,highestScore:8,maxScore:10},parts:[
          {__typename:'Submission_GradedTextExactMatchQuestion',partId:'ev~q2',questionSchema:{prompt:{cmlValue:'Q2'},correctAnswers:[{id:'ca1',answer:'hadoop'}]},textExactMatchResponse:{answer:'spark'},feedback:{correctness:'INCORRECT',autoGradedFeedbackOutcome:{score:0,maxScore:1}}}
        ]}}}};
        const score=submitNum<4?9:10;
        return {SubmissionState:{queryState:{feedback:{feedbackId:`fb-${submitNum}`,outcome:{latestScore:score,highestScore:score,maxScore:10},parts:[
          {__typename:'Submission_GradedMultipleChoiceQuestion',partId:'ev~q1',questionSchema:{prompt:{cmlValue:'Q1'},options:[{optionId:'o1',display:{cmlValue:'A'}},{optionId:'o2',display:{cmlValue:'B'}},{optionId:'o3',display:{cmlValue:'C'}},{optionId:'o4',display:{cmlValue:'D'}}]},multipleChoiceResponse:{chosen:'o'+submitNum},feedback:{correctness:score===10?'CORRECT':'INCORRECT',autoGradedFeedbackOutcome:{score:score===10?1:0,maxScore:1}}}
        ]}}}};
      }
      throw new Error('Unexpected '+op);
    }
  };
  await solveAssessment({id:'perfect-4'},ctx);
  assert.equal(submitNum,4);
  assert.deepEqual(aiCalls[0].prompt.previous_attempts[0].feedback[0].correct_answers,['hadoop']);
  assert.match(aiCalls[0].system,/NEVER repeat/i);
  assert.equal(logs.at(-1),'Điểm 100% — lượt 4');
});
test('targetGrade=1 reports non-fatal error instead of silent pass when passed quiz has no remaining attempts',async()=>{
  const ctx={
    courseId:'c',targetGrade:1,maxAttempts:5,sleep:async()=>{},log:()=>{},
    askAI:async()=>{throw new Error('must not call AI when rate limited');},
    graphql:async()=>({SubmissionState:{queryState:{
      allowedAction:'VIEW_FEEDBACK',
      outcome:{isPassed:true,earnedGrade:0.87},
      feedback:{feedbackId:'fb-1',outcome:{latestScore:87,highestScore:87,maxScore:100}},
      attempts:{rateLimiterConfig:{attemptsRemainingIncreasesAt:'2026-12-01T00:00:00Z'}}
    }}})
  };
  await assert.rejects(
    solveAssessment({id:'rate-limited'},ctx),
    err=>!err.fatal && /87%/.test(err.message) && /100%/.test(err.message) && /2026-12-01T00:00:00Z/.test(err.message)
  );
});
test('CHECKBOX feedback decodes selected === correctlyAnswered and deterministically locks 100% answer across shuffled optionIds without second AI call',async()=>{
  let submitNum=0;
  const aiCalls=[],savedResponses=[];
  const makeOptions=(prefix)=>([
    {optionId:prefix+'1',display:{cmlValue:'Volume'}},
    {optionId:prefix+'2',display:{cmlValue:'Velocity'}},
    {optionId:prefix+'3',display:{cmlValue:'Variety'}},
    {optionId:prefix+'4',display:{cmlValue:'Viscosity'}}
  ]);
  const ctx={
    courseId:'c',targetGrade:1,maxAttempts:3,sleep:async()=>{},log:()=>{},
    loadStudyContext:async()=>'### Module Lecture\nThe 3 Vs of Big Data are Volume, Velocity, and Variety.',
    askAI:async(prompt,system)=>{
      aiCalls.push({prompt:structuredClone(prompt),system});
      // Attempt 1 under-selects Volume + wrong Viscosity (missing Velocity, Variety)
      return {responses:[{question_id:'cb1',chosen:['a1','a4']}]};
    },
    graphql:async(op,q,vars)=>{
      if(op==='QueryState')return {SubmissionState:{queryState:{
        allowedAction:'RESUME_DRAFT',
        feedback:submitNum>0?{feedbackId:`fb-${submitNum}`}:null,
        attempts:{inProgressAttempt:{id:`att-${submitNum}`,draft:{id:`d-${submitNum}`,parts:[
          {__typename:'Submission_CheckboxQuestion',partId:'p~cb1',questionSchema:{prompt:{cmlValue:'Which are the 3 Vs of Big Data?'},options:makeOptions(submitNum===0?'a':'b')}}
        ]}}}
      }}};
      if(op==='Submission_SaveResponses'){
        savedResponses.push(vars.input.questionResponses);
        return {Submission_SaveResponses:{__typename:'Submission_SaveResponsesSuccess',submissionState:{attempts:{inProgressAttempt:{draft:{id:`saved-${submitNum}`}}}}}};
      }
      if(op==='Submission_SubmitLatestDraft'){submitNum++;return {Submission_SubmitLatestDraft:{__typename:'Submission_SubmitLatestDraftSuccess'}};}
      if(op==='AssignmentFeedback'){
        if(submitNum===1)return {SubmissionState:{queryState:{feedback:{feedbackId:'fb-1',outcome:{latestScore:0.25,maxScore:1},parts:[{
          __typename:'Submission_GradedCheckboxQuestion',partId:'ev~cb1',
          questionSchema:{prompt:{cmlValue:'Which are the 3 Vs of Big Data?'},options:[
            {optionId:'a1',display:{cmlValue:'Volume'},correctlyAnswered:true},
            {optionId:'a2',display:{cmlValue:'Velocity'},correctlyAnswered:false},
            {optionId:'a3',display:{cmlValue:'Variety'},correctlyAnswered:false},
            {optionId:'a4',display:{cmlValue:'Viscosity'},correctlyAnswered:false}
          ]},
          checkboxResponse:{chosen:['a1','a4']},
          feedback:{correctness:'INCORRECT',autoGradedFeedbackOutcome:{score:0.25,maxScore:1}}
        }]}}}};
        return {SubmissionState:{queryState:{feedback:{feedbackId:'fb-2',outcome:{latestScore:1,maxScore:1},parts:[]}}}};
      }
      throw new Error('Unexpected '+op);
    }
  };
  await solveAssessment({id:'cb-item'},ctx);
  assert.equal(aiCalls.length,1,'Attempt 2 should deterministically lock checkbox answer with 0 extra AI calls');
  assert.match(aiCalls[0].prompt.course_context,/Volume, Velocity, and Variety/);
  assert.match(aiCalls[0].system,/CHECKBOX.*independently|multi-select/i);
  assert.deepEqual(savedResponses[1],[{
    questionId:'p~cb1',questionType:'CHECKBOX',
    questionResponse:{checkboxResponse:{chosen:['b1','b2','b3']}}
  }]);
});
test('CHECKBOX retry annotates every option with selected status and refuses blind all-select if grader marks every option false',async()=>{
  let submitNum=0;
  const aiCalls=[];
  const ctx={
    courseId:'c',targetGrade:1,maxAttempts:2,sleep:async()=>{},log:()=>{},
    askAI:async(prompt)=>{
      aiCalls.push(structuredClone(prompt));
      return {responses:[{question_id:'cb1',chosen:submitNum===0?['o1']:['o1','o2']}]};
    },
    graphql:async(op)=>{
      if(op==='QueryState')return {SubmissionState:{queryState:{
        allowedAction:'RESUME_DRAFT',
        feedback:submitNum>0?{feedbackId:`fb-${submitNum}`}:null,
        attempts:{inProgressAttempt:{id:`att-${submitNum}`,draft:{id:`d-${submitNum}`,parts:[
          {__typename:'Submission_CheckboxQuestion',partId:'p~cb1',questionSchema:{prompt:{cmlValue:'Pick two'},options:[
            {optionId:'o1',display:{cmlValue:'Opt 1'}},
            {optionId:'o2',display:{cmlValue:'Opt 2'}},
            {optionId:'o3',display:{cmlValue:'Opt 3'}}
          ]}}
        ]}}}
      }}};
      if(op==='Submission_SaveResponses')return {Submission_SaveResponses:{__typename:'Submission_SaveResponsesSuccess',submissionState:{attempts:{inProgressAttempt:{draft:{id:`saved-${submitNum}`}}}}}};
      if(op==='Submission_SubmitLatestDraft'){submitNum++;return {Submission_SubmitLatestDraft:{__typename:'Submission_SubmitLatestDraftSuccess'}};}
      if(op==='AssignmentFeedback'){
        if(submitNum===1)return {SubmissionState:{queryState:{feedback:{feedbackId:'fb-1',outcome:{latestScore:0,maxScore:1},parts:[{
          __typename:'Submission_GradedCheckboxQuestion',partId:'ev~cb1',
          questionSchema:{prompt:{cmlValue:'Pick two'},options:[
            {optionId:'o1',display:{cmlValue:'Opt 1'},correctlyAnswered:false},
            {optionId:'o2',display:{cmlValue:'Opt 2'},correctlyAnswered:false},
            {optionId:'o3',display:{cmlValue:'Opt 3'},correctlyAnswered:false}
          ]},
          checkboxResponse:{chosen:[]},
          feedback:{correctness:'INCORRECT',autoGradedFeedbackOutcome:{score:0,maxScore:1}}
        }]}}}};
        return {SubmissionState:{queryState:{feedback:{feedbackId:'fb-2',outcome:{latestScore:1,maxScore:1},parts:[]}}}};
      }
      throw new Error('Unexpected '+op);
    }
  };
  await solveAssessment({id:'cb-guard'},ctx);
  assert.equal(aiCalls.length,2,'must delegate to AI when all options have correctlyAnswered=false');
  const optsFb=aiCalls[1].previous_attempts[0].feedback[0].options_feedback;
  assert.equal(optsFb.length,3);
  assert.equal(optsFb[0].selected,false);
  assert.equal(optsFb[0].correctly_answered,false);
});
test('retry locks already-CORRECT questions deterministically and only sends remaining questions to AI',async()=>{
  let submitNum=0;
  const aiCalls=[],savedResponses=[],contextQueries=[];
  const ctx={
    courseId:'c',targetGrade:1,maxAttempts:2,sleep:async()=>{},log:()=>{},
    loadStudyContext:async(_item,qs)=>{
      contextQueries.push(qs.map(q=>q.id));
      return `ctx:${qs.map(q=>q.id).join(',')}`;
    },
    askAI:async(prompt)=>{
      aiCalls.push(structuredClone(prompt));
      if(submitNum===0)return {responses:[{question_id:'q1',chosen:['a1']},{question_id:'q2',chosen:['b1']}]};
      return {responses:[{question_id:'q2',chosen:['b2']}]};
    },
    graphql:async(op,q,vars)=>{
      if(op==='QueryState')return {SubmissionState:{queryState:{
        allowedAction:'RESUME_DRAFT',
        feedback:submitNum>0?{feedbackId:`fb-${submitNum}`}:null,
        attempts:{inProgressAttempt:{id:`att-${submitNum}`,draft:{id:`d-${submitNum}`,parts:[
          {__typename:'Submission_MultipleChoiceQuestion',partId:'p~q1',questionSchema:{prompt:{cmlValue:'First Q'},options:[{optionId:'a1',display:{cmlValue:'Right 1'}},{optionId:'a2',display:{cmlValue:'Wrong 1'}}]}},
          {__typename:'Submission_MultipleChoiceQuestion',partId:'p~q2',questionSchema:{prompt:{cmlValue:'Second Q'},options:[{optionId:'b1',display:{cmlValue:'Wrong 2'}},{optionId:'b2',display:{cmlValue:'Right 2'}}]}}
        ]}}}
      }}};
      if(op==='Submission_SaveResponses'){savedResponses.push(vars.input.questionResponses);return {Submission_SaveResponses:{__typename:'Submission_SaveResponsesSuccess',submissionState:{attempts:{inProgressAttempt:{draft:{id:`saved-${submitNum}`}}}}}};}
      if(op==='Submission_SubmitLatestDraft'){submitNum++;return {Submission_SubmitLatestDraft:{__typename:'Submission_SubmitLatestDraftSuccess'}};}
      if(op==='AssignmentFeedback'){
        if(submitNum===1)return {SubmissionState:{queryState:{feedback:{feedbackId:'fb-1',outcome:{latestScore:1,maxScore:2},parts:[
          {__typename:'Submission_GradedMultipleChoiceQuestion',partId:'ev~q1',questionSchema:{prompt:{cmlValue:'First Q'},options:[{optionId:'a1',display:{cmlValue:'Right 1'}},{optionId:'a2',display:{cmlValue:'Wrong 1'}}]},multipleChoiceResponse:{chosen:'a1'},feedback:{correctness:'CORRECT',autoGradedFeedbackOutcome:{score:1,maxScore:1}}},
          {__typename:'Submission_GradedMultipleChoiceQuestion',partId:'ev~q2',questionSchema:{prompt:{cmlValue:'Second Q'},options:[{optionId:'b1',display:{cmlValue:'Wrong 2'}},{optionId:'b2',display:{cmlValue:'Right 2'}}]},multipleChoiceResponse:{chosen:'b1'},feedback:{correctness:'INCORRECT',autoGradedFeedbackOutcome:{score:0,maxScore:1}}}
        ]}}}};
        return {SubmissionState:{queryState:{feedback:{feedbackId:'fb-2',outcome:{latestScore:2,maxScore:2},parts:[]}}}};
      }
      throw new Error('Unexpected '+op);
    }
  };
  await solveAssessment({id:'lock-correct'},ctx);
  assert.deepEqual(contextQueries,[['p~q1','p~q2'],['p~q2']],'retry must narrow study context to remaining unsolved questions');
  assert.equal(aiCalls[0].course_context,'ctx:p~q1,p~q2');
  assert.equal(aiCalls[1].course_context,'ctx:p~q2');
  assert.deepEqual(aiCalls[1].questions.map(q=>q.id),['p~q2']);
  assert.deepEqual(savedResponses[1].map(r=>r.questionId),['p~q1','p~q2']);
  assert.equal(savedResponses[1][0].questionResponse.multipleChoiceResponse.chosen,'a1');
  assert.equal(savedResponses[1][1].questionResponse.multipleChoiceResponse.chosen,'b2');
});
test('readQuizContext and solveAssessment forward draft instructions and Submission_TextBlock setup blocks to AI and study context',async()=>{
  const draft={
    id:'d1',
    instructions:{overview:{cmlValue:'<co-content><text>Use the Hadoop Docker environment for all questions.</text></co-content>'}},
    parts:[
      {__typename:'Submission_TextBlock',partId:'tb1',title:'Setup',body:{cmlValue:'<co-content><text>Run docker cp ./alice.txt hadoop-namenode-1:/opt/hadoop/alice.txt to copy Alice in Wonderland.</text></co-content>'}},
      {__typename:'Submission_NumericQuestion',partId:'p~q1',questionSchema:{prompt:{cmlValue:'<co-content><text>How many times does Cheshire appear in alice.txt?</text></co-content>'}}},
      {__typename:'Submission_TextBlock',partId:'tb2',title:'',body:{cmlValue:'<co-content><text>After Question 1, run docker exec -it hadoop-namenode-1 /bin/bash for wordmedian.</text></co-content>'}},
      {__typename:'Submission_NumericQuestion',partId:'p~q2',questionSchema:{prompt:{cmlValue:'<co-content><text>What is the median word length?</text></co-content>'}}}
    ]
  };
  const onlyQ1=readQuizContext(draft,['p~q1']);
  assert.equal(onlyQ1.length,2,'must keep overview and top setup block while dropping block appearing after Q1');
  assert.equal(onlyQ1[0].scope,'overview');
  assert.equal(onlyQ1[1].scope,'quiz_setup');
  assert.deepEqual(onlyQ1[1].applies_to,['p~q1']);

  const onlyQ2=readQuizContext(draft,['p~q2']);
  assert.equal(onlyQ2.length,3,'must keep overview, top setup block, and mid-quiz block preceding Q2');
  assert.match(onlyQ2[1].text,/Alice in Wonderland/);
  assert.match(onlyQ2[2].text,/wordmedian/);
  assert.deepEqual(onlyQ2[2].applies_to,['p~q2']);

  let aiPrompt=null,extraQuerySeen='';
  const ctx={
    courseId:'c1',maxAttempts:1,sleep:async()=>{},log:()=>{},
    loadStudyContext:async(_item,_qs,extra)=>{extraQuerySeen=extra||'';return '### Reading: Hadoop Setup\nalice.txt wordcount guide';},
    askAI:async(prompt)=>{
      aiPrompt=structuredClone(prompt);
      return {responses:[{question_id:'q1',answer:'6'},{question_id:'q2',answer:'4'}]};
    },
    graphql:async(op)=>{
      if(op==='QueryState')return {SubmissionState:{queryState:{allowedAction:'RESUME_DRAFT',attempts:{inProgressAttempt:{id:'att1',draft}}}}};
      if(op==='Submission_SaveResponses')return {Submission_SaveResponses:{__typename:'Submission_SaveResponsesSuccess',submissionState:{attempts:{inProgressAttempt:{draft:{id:'saved1'}}}}}};
      if(op==='Submission_SubmitLatestDraft')return {Submission_SubmitLatestDraft:{__typename:'Submission_SubmitLatestDraftSuccess'}};
      if(op==='AssignmentFeedback')return {SubmissionState:{queryState:{feedback:{feedbackId:'fb1',outcome:{latestScore:2,maxScore:2},parts:[]}}}};
      throw new Error('Unexpected '+op);
    }
  };
  await solveAssessment({id:'quiz-setup'},ctx);
  assert.equal(aiPrompt.quiz_instructions.length,3);
  assert.match(aiPrompt.quiz_instructions[1].text,/alice\.txt/);
  assert.match(aiPrompt.quiz_instructions[2].text,/hadoop-namenode-1/);
  assert.match(extraQuerySeen,/Alice in Wonderland/);
  assert.match(extraQuerySeen,/wordmedian/);
});

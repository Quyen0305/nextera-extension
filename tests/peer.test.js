import test from 'node:test';
import assert from 'node:assert/strict';
import {buildPeerSubmissionParts, buildPeerReview, extractPeerValidationError, solvePeerAssignment} from '../peer.js';

test('buildPeerSubmissionParts formats all Coursera peer submission part types and preserves draft uploads', () => {
  const schemaParts = [
    {id:'p-text', details:{typeName:'plainText', definition:{required:true}}, prompt:{definition:{value:'Write summary'}}},
    {id:'p-rich', details:{typeName:'richText', definition:{required:true}}, prompt:{definition:{value:'Write details'}}},
    {id:'p-file-opt', details:{typeName:'fileUpload', definition:{required:false}}, prompt:{definition:{value:'Optional file'}}},
    {id:'p-file-draft', details:{typeName:'fileUpload', definition:{required:true}}, prompt:{definition:{value:'Required diagram'}}},
    {id:'p-url-opt', details:{typeName:'url', definition:{required:false}}, prompt:{definition:{value:'Optional link'}}},
    {id:'p-off', details:{typeName:'offPlatform', definition:{}}, prompt:{definition:{value:'Offline step'}}}
  ];
  const existing = {
    'p-file-draft': {typeName:'fileUpload', definition:{caption:'My chart', fileUrl:'https://coursera-uploads.example/chart.png', title:'chart.png'}}
  };
  const parts = buildPeerSubmissionParts(schemaParts, existing, {'p-text':'Plain summary', 'p-rich':'Line 1 & <2>\nLine 2'});
  assert.deepEqual(parts, {
    'p-text': {typeName:'plainText', definition:{plainText:'Plain summary'}},
    'p-rich': {typeName:'richText', definition:{richText:{typeName:'cml', definition:{dtdId:'peerSubmission/1', value:'<co-content><text>Line 1 &amp; &lt;2&gt;</text><text>Line 2</text></co-content>'}}}},
    'p-file-opt': {typeName:'fileUpload', definition:{caption:'', fileUrl:'', title:''}},
    'p-file-draft': {typeName:'fileUpload', definition:{caption:'My chart', fileUrl:'https://coursera-uploads.example/chart.png', title:'chart.png'}},
    'p-url-opt': {typeName:'url', definition:{caption:'', url:'', title:''}},
    'p-off': {typeName:'offPlatform', definition:{}}
  });
});

test('buildPeerSubmissionParts rejects required fileUpload without existing fileUrl and unknown part types', () => {
  assert.throws(() => buildPeerSubmissionParts([
    {id:'f1', details:{typeName:'fileUpload', definition:{required:true}}}
  ], {}, {}), /fileUpload|tải tệp/i);
  assert.throws(() => buildPeerSubmissionParts([
    {id:'u1', details:{typeName:'gitRepository', definition:{required:true}}}
  ], {}, {}), /Chưa hỗ trợ/);
});

test('buildPeerReview builds exact Coursera payloads for yesNo, options, singleLineInput and multiLineInput', () => {
  const review = buildPeerReview({
    parts: [
      {id:'r-yn', details:{typeName:'yesNo', definition:{points:2}}},
      {id:'r-opt', details:{typeName:'options', definition:{isScored:true, options:[{id:'o-low', points:0},{id:'o-high', points:5},{id:'o-mid', points:2}]}}},
      {id:'r-single', details:{typeName:'singleLineInput', definition:{}}},
      {id:'r-multi-scored', details:{typeName:'multiLineInput', definition:{points:3}}},
      {id:'r-multi-unscored', details:{typeName:'multiLineInput', definition:{}}}
    ]
  });
  assert.deepEqual(review, {
    parts: {
      'r-yn': {typeName:'yesNo', definition:{choice:'Yes'}},
      'r-opt': {typeName:'options', definition:{choice:'o-high'}},
      'r-single': {typeName:'singleLineInput', definition:{input:'Good work!'}},
      'r-multi-scored': {typeName:'multiLineInput', definition:{input:'Good work, clear and complete.', score:3}},
      'r-multi-unscored': {typeName:'multiLineInput', definition:{input:'Good work, clear and complete.'}}
    }
  });
  assert.throws(() => buildPeerReview({parts:[{id:'r-box', details:{typeName:'boxViewDocumentAnnotation', definition:{}}}]}), /Chưa hỗ trợ/);
});

test('extractPeerValidationError reports blocking draft validation errors', () => {
  assert.equal(extractPeerValidationError({blocksSubmit:false, validationErrors:{partsSummary:{}}}), '');
  assert.match(extractPeerValidationError({
    blocksSubmit:true,
    validationErrors:{title:{debugMessage:'Title required'}, partsSummary:{p1:{debugMessage:'Missing upload'}}}
  }), /Title required.*Missing upload/);
});

test('solvePeerAssignment submits text peer assignment and completes required peer reviews', async () => {
  const calls = [];
  const logs = [];
  let submitted = false;
  let authoredReviews = [];

  const reviewSchema = {
    parts: [
      {id:'rub-1', details:{typeName:'yesNo', definition:{points:2}}},
      {id:'rub-2', details:{typeName:'options', definition:{isScored:true, options:[{id:'low', points:0},{id:'max', points:4}]}}}
    ]
  };

  const ctx = {
    userId:'10001', courseId:'course1',
    sleep: async () => {},
    log: m => logs.push(m),
    askAI: async (prompt, system, json) => {
      assert.equal(json, true);
      assert.equal(prompt.parts.length, 1);
      assert.equal(prompt.parts[0].id, 'p1');
      return {responses:[{question_id:'p1', answer:'MapReduce partitions, maps, shuffles, and reduces shape counts.'}]};
    },
    api: async (path, opts={}) => {
      calls.push([opts.method || 'GET', path, opts]);
      if (path.startsWith('onDemandPeerAssignmentInstructions.v1')) {
        return {
          elements:[{instructions:{introduction:{definition:{value:'MapReduce steps'}}}}],
          linked:{
            'onDemandPeerAssignmentGradingMetadata.v1':[{requiredAuthoredReviewCount:2, isMentorGraded:false, assignmentDetails:{typeName:'phased'}}],
            'onDemandPeerSubmissionSchemas.v1':[{id:'10001~course1~70bpV~assign1@17', submissionSchema:{parts:[{id:'p1', details:{typeName:'richText', definition:{required:true}}, prompt:{definition:{value:'Explain MapReduce'}}}]}}],
            'onDemandPeerReviewSchemas.v1':[]
          }
        };
      }
      if (path.startsWith('onDemandPeerAssignmentPermissions.v1/')) {
        return {
          elements:[{reviewPeers:{isAllowed:submitted, reason:'noReason'}, listSubmissions:{isAllowed:true, reason:'noReason'}}],
          linked:{'onDemandPeerSubmissionProgresses.v1':[{isLatestSubmissionDeleted:false, latestSubmissionSummary:submitted?{computed:{id:'my-sub'}}:null}]}
        };
      }
      if (path.startsWith('onDemandPeerSubmissionDrafts.v1/') && opts.method === 'PUT') {
        assert.equal(opts.body.attachedAssignmentId, 'assign1@17');
        assert.equal(opts.body.submission.parts.p1.typeName, 'richText');
        return {elements:[{createdAt:1796033100000, blocksSubmit:false, validationErrors:{partsSummary:{}}}]};
      }
      if (path.startsWith('onDemandPeerSubmissions.v1') && opts.method === 'POST') {
        assert.deepEqual(opts.body, {courseId:'course1', itemId:'70bpV', draftCreatedAt:1796033100000, gradingType:'HUMAN'});
        submitted = true;
        return {elements:[{id:'10001~course1~70bpV~my-sub'}]};
      }
      if (path.startsWith('onDemandPeerAuthoredReviewSummaries.v1')) {
        return {elements:authoredReviews};
      }
      if (path.startsWith('onDemandPeerQueuedSubmissionSummaries.v1')) {
        return {
          elements:[
            {reviewingComplete:false, submissionSummary:{computed:{id:'peer-sub-1'}}},
            {reviewingComplete:false, submissionSummary:{computed:{id:'peer-sub-2'}}}
          ]
        };
      }
      if (path.startsWith('onDemandPeerSubmissions.v1/')) {
        return {
          elements:[{id:path.split('/')[1], submission:{title:'Peer work', parts:{}}}],
          linked:{'onDemandPeerReviewSchemas.v1':[{reviewSchema}]}
        };
      }
      if (path.startsWith('onDemandPeerAuthoredReviews.v1') && opts.method === 'POST') {
        authoredReviews.push({submissionId:opts.body.peerSubmissionId.split('~').at(-1)});
        return {elements:[{id:'rev-' + authoredReviews.length}]};
      }
      throw new Error('Unexpected API call: ' + path);
    }
  };

  await solvePeerAssignment({id:'70bpV', name:'Understand by Doing: MapReduce', contentSummary:{typeName:'phasedPeer'}}, ctx);
  const postedReviews = calls.filter(([m, p]) => m === 'POST' && p.startsWith('onDemandPeerAuthoredReviews.v1'));
  assert.equal(postedReviews.length, 2);
  assert.deepEqual(postedReviews[0][2].body, {
    peerSubmissionId:'course1~70bpV~peer-sub-1',
    review:{parts:{'rub-1':{typeName:'yesNo', definition:{choice:'Yes'}}, 'rub-2':{typeName:'options', definition:{choice:'max'}}}}
  });
  assert.equal(postedReviews[1][2].body.peerSubmissionId, 'course1~70bpV~peer-sub-2');
  assert.ok(logs.some(l => l.includes('Đã nộp')));
  assert.ok(logs.some(l => l.includes('2/2')));
});

test('solvePeerAssignment skips resubmission and AI when already submitted and only finishes remaining reviews', async () => {
  const calls = [];
  const ctx = {
    userId:'10001', courseId:'course1',
    sleep: async () => {},
    log: () => {},
    askAI: async () => { throw new Error('must not call AI when already submitted'); },
    api: async (path, opts={}) => {
      calls.push([opts.method || 'GET', path]);
      if (path.startsWith('onDemandPeerAssignmentInstructions.v1')) {
        return {
          elements:[{instructions:{}}],
          linked:{
            'onDemandPeerAssignmentGradingMetadata.v1':[{requiredAuthoredReviewCount:2, isMentorGraded:false}],
            'onDemandPeerSubmissionSchemas.v1':[{id:'10001~course1~70bpV~a@1', submissionSchema:{parts:[{id:'f1', details:{typeName:'fileUpload', definition:{required:false}}}]}}],
            'onDemandPeerReviewSchemas.v1':[{reviewSchema:{parts:[{id:'r1', details:{typeName:'yesNo', definition:{points:1}}}]}}]
          }
        };
      }
      if (path.startsWith('onDemandPeerAssignmentPermissions.v1/')) {
        return {
          elements:[{reviewPeers:{isAllowed:true}, listSubmissions:{isAllowed:true}}],
          linked:{'onDemandPeerSubmissionProgresses.v1':[{isLatestSubmissionDeleted:false, latestSubmissionSummary:{computed:{id:'existing-sub'}}}]}
        };
      }
      if (path.startsWith('onDemandPeerAuthoredReviewSummaries.v1')) {
        return {elements:[{submissionId:'already-done'}]};
      }
      if (path.startsWith('onDemandPeerQueuedSubmissionSummaries.v1')) {
        return {elements:[{reviewingComplete:false, submissionSummary:{computed:{id:'already-done'}}}, {reviewingComplete:false, submissionSummary:{computed:{id:'peer-2'}}}]};
      }
      if (path.startsWith('onDemandPeerSubmissions.v1/')) {
        return {elements:[{id:'10001~course1~70bpV~peer-2'}], linked:{'onDemandPeerReviewSchemas.v1':[{reviewSchema:{parts:[{id:'r1', details:{typeName:'yesNo', definition:{points:1}}}]}}]}};
      }
      if (path.startsWith('onDemandPeerAuthoredReviews.v1') && opts.method === 'POST') return {elements:[{id:'rev-2'}]};
      throw new Error('Unexpected call: ' + path);
    }
  };
  await solvePeerAssignment({id:'70bpV', name:'MapReduce', contentSummary:{typeName:'phasedPeer'}}, ctx);
  assert.equal(calls.some(([m, p]) => m === 'PUT' && p.startsWith('onDemandPeerSubmissionDrafts.v1')), false);
  assert.equal(calls.some(([m, p]) => m === 'POST' && p.startsWith('onDemandPeerSubmissions.v1')), false);
  assert.equal(calls.filter(([m, p]) => m === 'POST' && p.startsWith('onDemandPeerAuthoredReviews.v1')).length, 1);
});

test('solvePeerAssignment stops before submitting when draft blocksSubmit is true', async () => {
  const calls = [];
  const ctx = {
    userId:'10001', courseId:'course1',
    sleep: async () => {},
    log: () => {},
    askAI: async () => { throw new Error('must not call AI for optional fileUpload only'); },
    api: async (path, opts={}) => {
      calls.push([opts.method || 'GET', path]);
      if (path.startsWith('onDemandPeerAssignmentInstructions.v1')) {
        return {
          elements:[{instructions:{}}],
          linked:{
            'onDemandPeerAssignmentGradingMetadata.v1':[{requiredAuthoredReviewCount:3, isMentorGraded:false}],
            'onDemandPeerSubmissionSchemas.v1':[{id:'10001~course1~70bpV~a@1', submissionSchema:{parts:[{id:'f1', details:{typeName:'fileUpload', definition:{required:false}}}]}}]
          }
        };
      }
      if (path.startsWith('onDemandPeerAssignmentPermissions.v1/')) {
        return {elements:[{reviewPeers:{isAllowed:false}}], linked:{'onDemandPeerSubmissionProgresses.v1':[{isLatestSubmissionDeleted:false}]}};
      }
      if (path.startsWith('onDemandPeerSubmissionDrafts.v1/') && opts.method === 'PUT') {
        return {elements:[{createdAt:1234, blocksSubmit:true, validationErrors:{partsSummary:{f1:{debugMessage:'File upload required'}}}}]};
      }
      throw new Error('Unexpected call: ' + path);
    }
  };
  await assert.rejects(solvePeerAssignment({id:'70bpV', name:'MapReduce', contentSummary:{typeName:'phasedPeer'}}, ctx), /File upload required/);
  assert.equal(calls.some(([m, p]) => m === 'POST' && p.startsWith('onDemandPeerSubmissions.v1')), false);
});

test('solvePeerAssignment uses limit=1 when listSubmissions is disallowed and waits through stale queue head', async () => {
  const queueLimits = [];
  const posted = [];
  const queuePool = ['peer-1', 'peer-2', 'peer-3', 'peer-4'];
  let staleOnce = true;

  const ctx = {
    userId:'10001', courseId:'course1',
    sleep: async () => {},
    log: () => {},
    askAI: async () => { throw new Error('must not call AI'); },
    api: async (path, opts={}) => {
      if (path.startsWith('onDemandPeerAssignmentInstructions.v1')) {
        return {
          elements:[{instructions:{}}],
          linked:{
            'onDemandPeerAssignmentGradingMetadata.v1':[{requiredAuthoredReviewCount:4, isMentorGraded:false}],
            'onDemandPeerSubmissionSchemas.v1':[{id:'10001~course1~70bpV~a@17', submissionSchema:{parts:[{id:'f1', details:{typeName:'fileUpload', definition:{required:false}}}]}}],
            'onDemandPeerReviewSchemas.v1':[{reviewSchema:{parts:[{id:'r1', details:{typeName:'options', definition:{isScored:true, options:[{id:'o1', points:1},{id:'o0', points:0}]}}}]}}]
          }
        };
      }
      if (path.startsWith('onDemandPeerAssignmentPermissions.v1/')) {
        return {
          elements:[{reviewPeers:{isAllowed:true}, listSubmissions:{isAllowed:false}, anonymousPeerReview:{isAllowed:true}}],
          linked:{'onDemandPeerSubmissionProgresses.v1':[{isLatestSubmissionDeleted:false, latestSubmissionSummary:{computed:{id:'my-sub'}}}]}
        };
      }
      if (path.startsWith('onDemandPeerAuthoredReviewSummaries.v1')) return {elements:[]};
      if (path.startsWith('onDemandPeerQueuedSubmissionSummaries.v1')) {
        queueLimits.push(opts.params.limit);
        if (Number(opts.params.limit) > 1) {
          throw Object.assign(new Error('Coursera HTTP 403'), {status:403, fatal:true, data:{errorCode:null, message:'You may not list submissions or view the head of the review queue'}});
        }
        // Simulate eventual consistency returning peer-1 once more right after reviewing peer-1
        if (posted.length === 1 && staleOnce) {
          staleOnce = false;
          return {elements:[{reviewingComplete:false, submissionSummary:{computed:{id:'peer-1'}}}]};
        }
        const head = queuePool[posted.length];
        return {elements:head ? [{reviewingComplete:false, submissionSummary:{computed:{id:head}}}] : []};
      }
      if (path.startsWith('onDemandPeerSubmissions.v1/')) {
        return {
          elements:[{id:path.split('/')[1]}],
          linked:{'onDemandPeerReviewSchemas.v1':[{reviewSchema:{parts:[{id:'r1', details:{typeName:'options', definition:{isScored:true, options:[{id:'o1', points:1},{id:'o0', points:0}]}}}]}}]}
        };
      }
      if (path.startsWith('onDemandPeerAuthoredReviews.v1') && opts.method === 'POST') {
        posted.push(opts.body.peerSubmissionId);
        return {elements:[{id:'rev-' + posted.length}]};
      }
      throw new Error('Unexpected call: ' + path);
    }
  };

  await solvePeerAssignment({id:'70bpV', name:'MapReduce', contentSummary:{typeName:'phasedPeer'}}, ctx);
  assert.ok(queueLimits.length >= 5);
  assert.ok(queueLimits.every(l => l === 1), `expected all queue calls to use limit=1, got ${JSON.stringify(queueLimits)}`);
  assert.deepEqual(posted, ['course1~70bpV~peer-1', 'course1~70bpV~peer-2', 'course1~70bpV~peer-3', 'course1~70bpV~peer-4']);
});

test('solvePeerAssignment surfaces Coursera JSON 403 details as non-fatal item error', async () => {
  const ctx = {
    userId:'10001', courseId:'course1',
    sleep: async () => {},
    log: () => {},
    askAI: async () => { throw new Error('must not call AI'); },
    api: async (path) => {
      if (path.startsWith('onDemandPeerAssignmentInstructions.v1')) {
        return {
          elements:[{instructions:{}}],
          linked:{
            'onDemandPeerAssignmentGradingMetadata.v1':[{requiredAuthoredReviewCount:1, isMentorGraded:false}],
            'onDemandPeerSubmissionSchemas.v1':[{id:'10001~course1~70bpV~a@17', submissionSchema:{parts:[{id:'f1', details:{typeName:'fileUpload', definition:{required:false}}}]}}]
          }
        };
      }
      if (path.startsWith('onDemandPeerAssignmentPermissions.v1/')) {
        return {
          elements:[{reviewPeers:{isAllowed:true}, listSubmissions:{isAllowed:false}}],
          linked:{'onDemandPeerSubmissionProgresses.v1':[{isLatestSubmissionDeleted:false, latestSubmissionSummary:{computed:{id:'my-sub'}}}]}
        };
      }
      if (path.startsWith('onDemandPeerAuthoredReviewSummaries.v1')) return {elements:[]};
      if (path.startsWith('onDemandPeerQueuedSubmissionSummaries.v1')) {
        throw Object.assign(new Error('Coursera HTTP 403'), {status:403, fatal:true, data:{errorCode:'MustSubmit', message:'You may not list submissions or view the head of the review queue'}});
      }
      throw new Error('Unexpected call: ' + path);
    }
  };

  await assert.rejects(
    solvePeerAssignment({id:'70bpV', name:'MapReduce', contentSummary:{typeName:'phasedPeer'}}, ctx),
    err => err.fatal === false && /You may not list submissions|MustSubmit/.test(err.message)
  );
});

test('solvePeerAssignment uses 60s timeout without profile join on queue and recovers from read/post timeouts', async () => {
  const queueOpts = [];
  const authored = [{submissionId:'done-1'}, {submissionId:'done-2'}, {submissionId:'done-3'}];
  let queueAttempts = 0;
  let postAttempts = 0;

  const ctx = {
    userId:'10001', courseId:'course1',
    sleep: async () => {},
    log: () => {},
    askAI: async () => { throw new Error('must not call AI'); },
    api: async (path, opts={}) => {
      if (path.startsWith('onDemandPeerAssignmentInstructions.v1')) {
        return {
          elements:[{instructions:{}}],
          linked:{
            'onDemandPeerAssignmentGradingMetadata.v1':[{requiredAuthoredReviewCount:4, isMentorGraded:false}],
            'onDemandPeerSubmissionSchemas.v1':[{id:'10001~course1~70bpV~a@17', submissionSchema:{parts:[{id:'f1', details:{typeName:'fileUpload', definition:{required:false}}}]}}]
          }
        };
      }
      if (path.startsWith('onDemandPeerAssignmentPermissions.v1/')) {
        return {
          elements:[{reviewPeers:{isAllowed:true}, listSubmissions:{isAllowed:false}}],
          linked:{'onDemandPeerSubmissionProgresses.v1':[{isLatestSubmissionDeleted:false, latestSubmissionSummary:{computed:{id:'my-sub'}}}]}
        };
      }
      if (path.startsWith('onDemandPeerAuthoredReviewSummaries.v1')) return {elements:[...authored]};
      if (path.startsWith('onDemandPeerQueuedSubmissionSummaries.v1')) {
        queueOpts.push(opts);
        queueAttempts++;
        if (queueAttempts === 1) {
          throw Object.assign(new Error('Yêu cầu quá 60 giây; trạng thái chưa xác định.'), {status:0, fatal:true, timedOut:true});
        }
        return {elements:[{reviewingComplete:false, submissionSummary:{computed:{id:'peer-4'}}}]};
      }
      if (path.startsWith('onDemandPeerSubmissions.v1/')) {
        assert.equal(opts.timeoutMs, 60000);
        return {
          elements:[{id:path.split('/')[1]}],
          linked:{'onDemandPeerReviewSchemas.v1':[{reviewSchema:{parts:[{id:'r1', details:{typeName:'options', definition:{isScored:true, options:[{id:'o1', points:1}]}}}]}}]}
        };
      }
      if (path.startsWith('onDemandPeerAuthoredReviews.v1') && opts.method === 'POST') {
        assert.equal(opts.timeoutMs, 60000);
        postAttempts++;
        // Simulate server saved review before client hit timeout
        authored.push({submissionId:'peer-4'});
        throw Object.assign(new Error('Yêu cầu quá 60 giây; trạng thái chưa xác định.'), {status:0, fatal:true, timedOut:true});
      }
      throw new Error('Unexpected call: ' + path);
    }
  };

  await solvePeerAssignment({id:'70bpV', name:'MapReduce', contentSummary:{typeName:'phasedPeer'}}, ctx);
  assert.equal(queueAttempts, 2);
  assert.equal(postAttempts, 1, 'must not blindly re-POST after timeout when review already landed');
  assert.equal(queueOpts[0].timeoutMs, 60000);
  assert.equal(queueOpts[0].params.includes, undefined);
});

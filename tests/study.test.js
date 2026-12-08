import test from 'node:test';
import assert from 'node:assert/strict';
import {stripMarkup, stripVtt, pickSubtitleUrl, findModuleStudyItems, estimateTokens, compressTranscript, selectRelevantContext, createModuleContextLoader} from '../study.js';

test('stripMarkup and stripVtt produce clean plain text', () => {
  assert.equal(stripMarkup('<co-content><text>Map &amp; &lt;Reduce&gt;</text><li><text>HDFS &quot;blocks&quot;</text></li></co-content>'), 'Map & <Reduce>\nHDFS "blocks"');
  const vtt = 'WEBVTT\n\n1\n00:00:00.000 --> 00:00:03.000\nMapReduce relies on YARN.\n\n2\n00:00:03.500 --> 00:00:06.000\nIt processes <i>HDFS</i> blocks.\n';
  assert.equal(stripVtt(vtt), 'MapReduce relies on YARN.\nIt processes HDFS blocks.');
});

test('pickSubtitleUrl prefers English subtitlesTxt, falls back to VTT, and rejects non-Coursera-API paths', () => {
  assert.deepEqual(
    pickSubtitleUrl({subtitlesTxt:{vi:'/api/subtitleAssetProxy.v1/vi', en:'https://www.coursera.org/api/subtitleAssetProxy.v1/en?fileExtension=txt'}, subtitlesVtt:{en:'/api/subtitleAssetProxy.v1/en.vtt'}}),
    {path:'subtitleAssetProxy.v1/en?fileExtension=txt', format:'txt'}
  );
  assert.deepEqual(
    pickSubtitleUrl({subtitlesVtt:{'en-US':'/api/subtitleAssetProxy.v1/vtt1'}}),
    {path:'subtitleAssetProxy.v1/vtt1', format:'vtt'}
  );
  assert.equal(pickSubtitleUrl({subtitlesTxt:{en:'https://evil.test/api/subtitleAssetProxy.v1/x'}}), null);
  assert.equal(pickSubtitleUrl({subtitlesTxt:{en:'/not-api/file.txt'}}), null);
});

test('findModuleStudyItems locates same-module lectures and supplements ordered by relevance to quiz', () => {
  const modules = [
    {id:'m1', lessonIds:['l1','l2']},
    {id:'m2', lessonIds:['l3']}
  ];
  const lessons = [
    {id:'l1', moduleId:'m1', itemIds:['lec1','sup1']},
    {id:'l2', moduleId:'m1', itemIds:['lec2','quiz1','lecAfter']},
    {id:'l3', moduleId:'m2', itemIds:['lecOther']}
  ];
  const items = [
    {id:'lec1', name:'Intro', contentSummary:{typeName:'lecture'}},
    {id:'sup1', name:'Reading', contentSummary:{typeName:'supplement'}},
    {id:'lec2', name:'MapReduce Deep Dive', contentSummary:{typeName:'lecture'}},
    {id:'quiz1', name:'Module 1 Quiz', contentSummary:{typeName:'staffGraded'}},
    {id:'lecAfter', name:'Wrap-up', contentSummary:{typeName:'lecture'}},
    {id:'lecOther', name:'Module 2 Video', contentSummary:{typeName:'lecture'}}
  ];
  const found = findModuleStudyItems(items[3], items, modules, lessons);
  assert.deepEqual(found.map(x => x.id), ['lec2', 'lec1', 'sup1', 'lecAfter']);
});

test('selectRelevantContext prioritizes chunks matching quiz keywords when over budget', () => {
  const filler = 'unrelated background narrative about weather and cooking '.repeat(40);
  const sources = [
    {title:'Lecture 1', text:`${filler}\n\n${filler}`},
    {title:'Lecture 2', text:`${filler}\n\nHadoop HDFS uses 128MB default block size and replicates blocks 3 times across DataNodes.\n\n${filler}`}
  ];
  const questions = [{text:'What is the default HDFS block replication factor across DataNodes?', options:[{value:'3'}, {value:'5'}]}];
  const selected = selectRelevantContext(sources, questions, 600);
  assert.ok(selected.length <= 650);
  assert.match(selected, /128MB default block size/);
  assert.match(selected, /replicates blocks 3 times/);
});

test('createModuleContextLoader fetches lecture transcripts and supplements, caches per module, and ignores item errors', async () => {
  const calls = [];
  const snapshot = {
    modules:[{id:'m1', lessonIds:['l1']}],
    lessons:[{id:'l1', moduleId:'m1', itemIds:['lec1','lecBroken','sup1','quiz1']}],
    items:[
      {id:'lec1', name:'MapReduce Basics', contentSummary:{typeName:'lecture'}},
      {id:'lecBroken', name:'Missing Subs', contentSummary:{typeName:'lecture'}},
      {id:'sup1', name:'Key Concepts', contentSummary:{typeName:'supplement'}},
      {id:'quiz1', name:'Quiz 1', contentSummary:{typeName:'staffGraded'}}
    ]
  };
  const api = async (path, opts={}) => {
    calls.push([path, opts]);
    if (path === 'onDemandLectureVideos.v1/c1~lec1') {
      return {linked:{'onDemandVideos.v1':[{subtitlesTxt:{en:'/api/subtitleAssetProxy.v1/abc?fileExtension=txt'}}]}};
    }
    if (path === 'subtitleAssetProxy.v1/abc?fileExtension=txt') {
      assert.equal(opts.responseType, 'text');
      return 'MapReduce splits jobs into Map and Reduce phases.';
    }
    if (path === 'onDemandLectureVideos.v1/c1~lecBroken') throw new Error('404');
    if (path === 'onDemandSupplements.v1/c1~sup1') {
      return {linked:{'openCourseAssets.v1':[{typeName:'cml', definition:{value:'<co-content><text>YARN manages cluster resources.</text></co-content>'}}]}};
    }
    throw new Error('Unexpected ' + path);
  };

  const loader = createModuleContextLoader({api, courseId:'c1', getSnapshot:() => snapshot});
  const ctx1 = await loader(snapshot.items[3], [{text:'What does YARN manage?', options:[]}]);
  assert.match(ctx1, /MapReduce splits jobs/);
  assert.match(ctx1, /YARN manages cluster resources/);

  const callsAfterFirst = calls.length;
  const ctx2 = await loader(snapshot.items[3], [{text:'MapReduce phases', options:[]}]);
  assert.equal(calls.length, callsAfterFirst, 'must reuse cached module materials without re-fetching');
  assert.match(ctx2, /MapReduce splits jobs/);
});

test('compressTranscript strips cues, fillers, stutters, boilerplate and duplicates while preserving technical syntax', () => {
  const raw = [
    '[MUSIC]',
    '>> Hi everyone, welcome back to this video!',
    'Instructor: Um, so, well, in this video, we\'re going to talk about',
    'Hadoop HDFS and ER diagrams.',
    'Actually, the the default block size is, you know, 128MB (e.g. arr[0] = 3.14, O(n)).',
    'Actually, the default block size is 128MB (e.g. arr[0] = 3.14, O(n)).',
    '[APPLAUSE] ♪ upbeat music ♪',
    'Thanks for watching! See you in the next video.'
  ].join('\n');

  const out = compressTranscript(raw);
  assert.doesNotMatch(out, /MUSIC|APPLAUSE|♪|Hi everyone|Thanks for watching|See you in the next/i);
  assert.doesNotMatch(out, /\b(?:um|you know|the the)\b/i);
  assert.match(out, /Hadoop HDFS and ER diagrams\./);
  assert.match(out, /128MB \(e\.g\. arr\[0\] = 3\.14, O\(n\)\)\./);
  assert.equal((out.match(/128MB/g) || []).length, 1, 'duplicate sentence must be collapsed');
  assert.ok(estimateTokens(out) < estimateTokens(raw) * 0.55, `expected strong token savings: ${estimateTokens(out)} vs ${estimateTokens(raw)}`);
});

test('selectRelevantContext compresses below maxChars with adaptive budget, per-question coverage, neighbor pull and dedup', () => {
  const noiseA = Array.from({length: 25}, (_, i) => `Background anecdote ${i} describes casual campus stories without technical concepts.`).join(' ');
  const noiseB = Array.from({length: 25}, (_, i) => `Another introductory story ${i} talks about historical travel anecdotes and coffee shops.`).join(' ');
  const sources = [
    {
      title: 'Video: HDFS Architecture',
      text: `${noiseA} Hadoop HDFS splits files into 128MB blocks. It replicates every block 3 times across DataNodes for fault tolerance. ${noiseB}`
    },
    {
      title: 'Video: HDFS Recap',
      text: `Hadoop HDFS splits files into 128MB blocks and replicates every block 3 times across DataNodes. ${noiseA}`
    },
    {
      title: 'Video: YARN Scheduler',
      text: `${noiseB} YARN ResourceManager allocates containers across cluster nodes. ${noiseA}`
    }
  ];
  const questions = [
    {text: 'How many times does HDFS replicate each 128MB block?', options: [{value: '3'}, {value: '5'}]},
    {text: 'Which YARN component allocates containers?', options: [{value: 'ResourceManager'}, {value: 'NameNode'}]}
  ];
  const rawTotal = sources.map(s => s.text).join('\n');
  assert.ok(rawTotal.length < 18000, 'raw module fits under maxChars=18000 to verify adaptive compression activates');

  const out = selectRelevantContext(sources, questions, 18000, {charsPerQuestion: 300, minBudget: 500});
  assert.ok(out.length <= 600, `expected output within adaptive budget 600, got ${out.length}`);
  assert.match(out, /128MB blocks/);
  assert.match(out, /replicates every block 3 times/, 'must pull referential neighbor sentence');
  assert.match(out, /YARN ResourceManager allocates containers/, 'must guarantee coverage for question 2');
  assert.equal((out.match(/128MB/g) || []).length, 1, 'near-duplicate recap across lectures must be suppressed');
  assert.ok(estimateTokens(out) < estimateTokens(rawTotal) * 0.25);

  const neighborOut = selectRelevantContext(
    [{title: 'Video: HDFS', text: `${noiseA} Hadoop HDFS uses a 128MB block size. It achieves fault tolerance through triple replication. ${noiseB}`}],
    [{text: 'What is the default HDFS block size?', options: [{value: '128MB'}, {value: '64MB'}]}],
    18000,
    {charsPerQuestion: 250, minBudget: 250}
  );
  assert.match(neighborOut, /128MB block size/);
  assert.match(neighborOut, /triple replication/, 'must pull referential continuation sentence starting with "It"');

  assert.equal(
    stripMarkup('<table><tr><th>File</th><th>Command</th></tr><tr><td>alice.txt</td><td>wordmedian</td></tr></table><img alt="Cluster topology" src="x.png"><asset name="mapred-site.xml"/>'),
    'File | Command\nalice.txt | wordmedian\n[Image: Cluster topology] [Asset: mapred-site.xml]'
  );

  const extraOut = selectRelevantContext(
    [{title: 'Reading: Hands-On Hadoop', text: `${noiseA} The mapred-site.xml file configures MapReduce to run on YARN in Docker. ${noiseB}`}],
    [{text: 'What is the output number?', options: []}],
    18000,
    {charsPerQuestion: 300, minBudget: 300, extraQuery: 'Run docker cp ./mapred-site.xml hadoop-namenode-1'}
  );
  assert.match(extraOut, /mapred-site\.xml file configures MapReduce/);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {createAI, providers, providerConfigs} from '../llm.js';
test('Gemini JSON response excludes thought parts and API key stays in header',async t=>{
  let captured;
  t.mock.method(globalThis,'fetch',async(url,options)=>{captured={url,options};return new Response(JSON.stringify({candidates:[{content:{parts:[{thought:true,text:'internal'},{text:'{"responses":[]}'}]}}]}),{status:200});});
  assert.deepEqual(await createAI({provider:'gemini',model:'test-model',key:'test-secret'})({q:'Q'},'S',true),{responses:[]});
  assert.equal(captured.url.includes('test-secret'),false);
  assert.equal(captured.options.headers['x-goog-api-key'],'test-secret');
  assert.equal(JSON.parse(captured.options.body).generationConfig.responseMimeType,'application/json');
});
test('Perplexity uses the documented Sonar endpoint with structured output',async t=>{
  let captured;
  t.mock.method(globalThis,'fetch',async(url,options)=>{captured={url,options};return new Response(JSON.stringify({choices:[{message:{content:'{"responses":[]}'}}]}),{status:200});});
  assert.deepEqual(await createAI({provider:'perplexity',model:'sonar-pro',key:'test-secret'})({},'S',true),{responses:[]});
  assert.equal(captured.url,'https://api.perplexity.ai/v1/sonar');
  assert.equal(JSON.parse(captured.options.body).response_format.type,'json_schema');
});
test('AI errors do not expose provider response or API key in UI',async t=>{
  t.mock.method(globalThis,'fetch',async()=>new Response('sensitive upstream body',{status:401}));
  await assert.rejects(createAI({provider:'gemini',model:'m',key:'secret'})({},'S',false),e=>e.message.includes('401')&&!e.message.includes('sensitive')&&!e.message.includes('secret'));
});
test('Groq, Cerebras, and OpenRouter use verified OpenAI-compatible endpoints, JSON mode, and strip think tags',async t=>{
  assert.equal(providers.groq,'https://api.groq.com/*');
  assert.equal(providers.cerebras,'https://api.cerebras.ai/*');
  assert.equal(providers.openrouter,'https://openrouter.ai/*');
  assert.equal(providerConfigs.groq.defaultModel,'openai/gpt-oss-120b');
  assert.equal(providerConfigs.cerebras.defaultModel,'qwen-3.8-27b');
  assert.equal(providerConfigs.openrouter.defaultModel,'openrouter/free');

  const captured=[];
  t.mock.method(globalThis,'fetch',async(url,options)=>{
    captured.push({url,options});
    return new Response(JSON.stringify({choices:[{message:{content:'<think>reasoning here</think>\n```json\n{"responses":[{"question_id":"q1","answer":"42"}]}\n```'}}]}),{status:200});
  });

  const groqRes=await createAI({provider:'groq',model:'openai/gpt-oss-120b',key:'gsk_test'})({q:'Q'},'Return JSON',true);
  assert.deepEqual(groqRes,{responses:[{question_id:'q1',answer:'42'}]});
  assert.equal(captured[0].url,'https://api.groq.com/openai/v1/chat/completions');
  assert.equal(captured[0].options.headers.Authorization,'Bearer gsk_test');
  assert.deepEqual(JSON.parse(captured[0].options.body).response_format,{type:'json_object'});

  await createAI({provider:'cerebras',model:'qwen-3.8-27b',key:'csk_test'})({q:'Q'},'Return JSON',true);
  assert.equal(captured[1].url,'https://api.cerebras.ai/v1/chat/completions');
  assert.equal(captured[1].options.headers.Authorization,'Bearer csk_test');
  assert.deepEqual(JSON.parse(captured[1].options.body).response_format,{type:'json_object'});

  await createAI({provider:'openrouter',model:'openrouter/free',key:'or_test'})({q:'Q'},'Return JSON',true);
  assert.equal(captured[2].url,'https://openrouter.ai/api/v1/chat/completions');
  assert.equal(captured[2].options.headers.Authorization,'Bearer or_test');
  assert.equal(captured[2].options.headers['X-Title'],'Nextera');
  assert.deepEqual(JSON.parse(captured[2].options.body).response_format,{type:'json_object'});
  assert.deepEqual(JSON.parse(captured[2].options.body).provider,{require_parameters:true});
});
test('createAI retries politely on HTTP 429 rate limits and respects Retry-After without leaking key',async t=>{
  let calls=0;
  const sleeps=[];
  t.mock.method(globalThis,'fetch',async()=>{
    calls++;
    if(calls===1)return new Response('rate limit exceeded',{status:429,headers:{'retry-after':'3'}});
    return new Response(JSON.stringify({choices:[{message:{content:'{"responses":[]}'}}]}),{status:200});
  });
  const res=await createAI({provider:'groq',model:'openai/gpt-oss-120b',key:'secret'},undefined,{sleep:async ms=>{sleeps.push(ms);}})({},'JSON',true);
  assert.deepEqual(res,{responses:[]});
  assert.equal(calls,2);
  assert.deepEqual(sleeps,[3000]);
});

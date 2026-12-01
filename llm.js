export const providerConfigs={
  gemini:{
    origin:'https://generativelanguage.googleapis.com/*',
    defaultModel:'gemini-3.1-flash-lite',
    hint:'Miễn phí (Google AI Studio), hỗ trợ ngữ cảnh lớn.'
  },
  groq:{
    origin:'https://api.groq.com/*',
    defaultModel:'openai/gpt-oss-120b',
    hint:'Miễn phí: 30 req/phút, 1.000 req/ngày (8K token/phút). Model khác: openai/gpt-oss-20b, qwen/qwen3.8-27b.'
  },
  cerebras:{
    origin:'https://api.cerebras.ai/*',
    defaultModel:'qwen-3.8-27b',
    hint:'Free Trial tới 300 req/phút (qwen-3.8-27b không giới hạn token/ngày). Model khác: gpt-oss-120b.'
  },
  openrouter:{
    origin:'https://openrouter.ai/*',
    defaultModel:'openrouter/free',
    hint:'Router miễn phí (50 req/ngày; 1.000 req/ngày khi có ≥10 credits). Có thể nhập model :free cụ thể.'
  },
  perplexity:{
    origin:'https://api.perplexity.ai/*',
    defaultModel:'sonar-pro',
    hint:'Trả phí theo mức dùng (Sonar API).'
  }
};
export const providers=Object.fromEntries(Object.entries(providerConfigs).map(([k,v])=>[k,v.origin]));

const openAiEndpoints={
  groq:'https://api.groq.com/openai/v1/chat/completions',
  cerebras:'https://api.cerebras.ai/v1/chat/completions',
  openrouter:'https://openrouter.ai/api/v1/chat/completions'
};

function waitMs(ms,signal) {
  signal?.throwIfAborted();
  return new Promise((resolve,reject)=>{
    const onAbort=()=>{clearTimeout(timer);reject(signal.reason);};
    const timer=setTimeout(()=>{signal?.removeEventListener('abort',onAbort);resolve();},ms);
    signal?.addEventListener('abort',onAbort,{once:true});
  });
}

function retryDelayMs(response,attempt) {
  const raw=response.headers?.get?.('retry-after');
  const sec=raw?Number(raw):NaN;
  if(Number.isFinite(sec)&&sec>0)return Math.min(30000,Math.max(1000,Math.ceil(sec*1000)));
  return attempt===0?5000:15000;
}

function cleanJsonContent(raw) {
  return String(raw||'')
    .replace(/<think>[\s\S]*?<\/think>/gi,'')
    .trim()
    .replace(/^```(?:json)?\s*/i,'')
    .replace(/\s*```$/,'')
    .trim();
}

export function createAI({provider,key,model},signal,{sleep=waitMs}={}) {
  return async(prompt,system,json)=>{
    signal?.throwIfAborted();
    if(!key?.trim() || !model?.trim())throw new Error('Nhập API key và model trong phần AI.');
    const trimmedKey=key.trim(), trimmedModel=model.trim();
    const text=JSON.stringify(prompt);
    let url,headers={'Content-Type':'application/json'},body;
    if(provider==='gemini') {
      url=`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(trimmedModel)}:generateContent`;
      headers['x-goog-api-key']=trimmedKey;
      body={systemInstruction:{parts:[{text:system}]},contents:[{role:'user',parts:[{text}]}],generationConfig:json?{responseMimeType:'application/json'}:{}};
    } else if(provider==='perplexity') {
      url='https://api.perplexity.ai/v1/sonar';
      headers.Authorization=`Bearer ${trimmedKey}`;
      body={model:trimmedModel,messages:[{role:'system',content:system},{role:'user',content:text}]};
      if(json) body.response_format={type:'json_schema',json_schema:{schema:{type:'object',properties:{responses:{type:'array',items:{type:'object',properties:{question_id:{type:'string'},chosen:{type:'array',items:{type:'string'}},answer:{type:'string'}},required:['question_id']}}},required:['responses']}}};
    } else if(openAiEndpoints[provider]) {
      url=openAiEndpoints[provider];
      headers.Authorization=`Bearer ${trimmedKey}`;
      if(provider==='openrouter') {
        headers['HTTP-Referer']='https://github.com/Quyen0305/nextera-extension';
        headers['X-Title']='Nextera';
      }
      body={model:trimmedModel,messages:[{role:'system',content:system},{role:'user',content:text}]};
      if(json) {
        body.response_format={type:'json_object'};
        if(provider==='openrouter')body.provider={require_parameters:true};
      }
    } else throw new Error('Nhà cung cấp AI không hợp lệ.');

    let response;
    for(let attempt=0;attempt<3;attempt++) {
      signal?.throwIfAborted();
      response=await fetch(url,{method:'POST',headers,body:JSON.stringify(body),signal:signal?AbortSignal.any([signal,AbortSignal.timeout(120000)]):AbortSignal.timeout(120000)});
      if(response.status===429 && attempt<2) {
        await sleep(retryDelayMs(response,attempt),signal);
        continue;
      }
      break;
    }
    if(!response.ok)throw new Error(`AI HTTP ${response.status}. Kiểm tra API key, model hoặc hạn mức.`);
    const data=await response.json();
    const content=provider==='gemini'?data.candidates?.[0]?.content?.parts?.filter(p=>!p.thought).map(p=>p.text||'').join(''):data.choices?.[0]?.message?.content;
    if(!content)throw new Error('AI không trả về nội dung.');
    if(!json)return content.replace(/<think>[\s\S]*?<\/think>/gi,'').trim();
    try{return JSON.parse(cleanJsonContent(content));}
    catch{throw new Error('AI không trả về JSON hợp lệ.');}
  };
}

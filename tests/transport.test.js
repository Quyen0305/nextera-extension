import test from 'node:test';
import assert from 'node:assert/strict';
import {pageRequest, decodeResponse} from '../transport.js';
test('transport rejects other origins before making a network request', async()=>{
  assert.equal((await pageRequest('https://evil.test/api/',{},100)).ok,false);
});
test('authentication and rate limit failures stop the whole run',()=>{
  for(const status of [401,403,429]) assert.throws(()=>decodeResponse({ok:false,status,error:'HTTP '+status}),e=>e.fatal===true);
});
test('GraphQL errors in an HTTP 200 response are failures',()=>{
  assert.throws(()=>decodeResponse({ok:true,status:200,data:{errors:[{message:'Denied'}]}}), /Denied/);
  assert.deepEqual(decodeResponse({ok:true,status:204,data:null}),null);
});
test('decodeResponse preserves timedOut flag from pageRequest timeouts',()=>{
  assert.throws(
    ()=>decodeResponse({ok:false,status:0,timedOut:true,error:'Yêu cầu quá 60 giây; trạng thái chưa xác định. Hãy tải lại tiến độ.'}),
    e=>e.fatal===true && e.status===0 && e.timedOut===true && /60 giây/.test(e.message)
  );
});
test('decodeResponse returns plain text unchanged when responseType is text',()=>{
  assert.equal(decodeResponse({ok:true,status:200,data:'Plain subtitle text\nLine 2'}),'Plain subtitle text\nLine 2');
});
test('decodeResponse preserves retryAfter header on HTTP errors',()=>{
  assert.throws(
    ()=>decodeResponse({ok:false,status:401,retryAfter:'30',data:{message:'Too many posts'},error:'Coursera HTTP 401'}),
    e=>e.fatal===true && e.status===401 && e.retryAfter==='30' && e.data?.message==='Too many posts'
  );
});

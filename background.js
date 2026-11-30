import {pendingItems,peerTypes} from './core.js';
import {JobController} from './job.js';
import {providers} from './llm.js';
import {checkForUpdate,shouldAutoCheck,NATIVE_HOST_NAME} from './updater.js';
let saves=Promise.resolve();
let updateCache=null;
let pendingRuntimeUpdate=null;
function updateBadge(busy){
  const text=busy?'…':updateCache?.hasUpdate?'!':'';
  const color=busy?'#355f24':'#9e7d2b';
  chrome.action.setBadgeText({text}).catch(()=>{});
  chrome.action.setBadgeBackgroundColor({color}).catch(()=>{});
}
function publish(state){
  saves=saves.catch(()=>{}).then(()=>chrome.storage.session.set({jobState:state}));
  updateBadge(state.busy);
  if(!state.busy && pendingRuntimeUpdate) {
    saves.then(()=>chrome.runtime.reload()).catch(()=>{});
  }
}
async function refreshUpdate(force=false){
  const currentVersion=chrome.runtime.getManifest().version;
  if(!updateCache){
    const stored=(await chrome.storage.local.get('updateInfo')).updateInfo;
    if(stored && typeof stored==='object')updateCache=stored;
  }
  if(!force && !shouldAutoCheck(updateCache,currentVersion))return updateCache;
  try {
    const info=await checkForUpdate({currentVersion});
    updateCache=info;
    await chrome.storage.local.set({updateInfo:info}).catch(()=>{});
    const job=await ready;
    updateBadge(job.state.busy);
    return info;
  } catch(error) {
    if(force)throw error;
    return updateCache;
  }
}
async function applyNativeUpdate(job){
  if(job.state.busy)throw new Error('Hãy đợi tác vụ hiện tại kết thúc hoặc bấm Dừng trước khi cập nhật.');
  let res;
  try {
    res=await chrome.runtime.sendNativeMessage(NATIVE_HOST_NAME,{action:'applyUpdate'});
  } catch(error) {
    const msg=String(error?.message||'');
    if(/not found|forbidden|exited|host/i.test(msg)) {
      return {ok:false,needsSetup:true,extensionId:chrome.runtime.id,error:'Chưa kích hoạt tự cập nhật trên Windows. Chạy setup-autoupdate.bat 1 lần rồi bấm Cho phép cập nhật lại.'};
    }
    throw new Error(msg||'Không gọi được trình cập nhật trên máy.');
  }
  if(!res?.ok) throw new Error(res?.message||res?.error||'Cập nhật thất bại.');
  if(res.updated) {
    updateCache={...(updateCache||{}),currentVersion:res.latestVersion||updateCache?.latestVersion,latestVersion:res.latestVersion||updateCache?.latestVersion,hasUpdate:false,checkedAt:Date.now()};
    await chrome.storage.local.set({updateInfo:updateCache}).catch(()=>{});
    updateBadge(false);
    setTimeout(()=>chrome.runtime.reload(),300);
    return {ok:true,state:job.state,update:updateCache,updated:true,latestVersion:res.latestVersion,reloading:true,message:res.message};
  }
  return {ok:true,state:job.state,update:updateCache,updated:false,latestVersion:res.latestVersion,message:res.message||'Đang dùng phiên bản mới nhất.'};
}
const ready=(async()=>{
  await chrome.storage.local.setAccessLevel({accessLevel:'TRUSTED_CONTEXTS'});
  const {jobState}=await chrome.storage.session.get('jobState');
  const stored=(await chrome.storage.local.get('updateInfo')).updateInfo;
  if(stored && typeof stored==='object')updateCache=stored;
  const job=new JobController({initial:jobState,publish,keepAlive:()=>{
    const timer=setInterval(()=>chrome.runtime.getPlatformInfo().catch(()=>{}),20000);
    return ()=>clearInterval(timer);
  }});
  job.emit();return job;
})();
chrome.runtime.onInstalled.addListener(()=>{refreshUpdate(false).catch(()=>{});});
chrome.runtime.onStartup.addListener(()=>{refreshUpdate(false).catch(()=>{});});
chrome.runtime.onUpdateAvailable.addListener((details)=>{
  pendingRuntimeUpdate=details?.version||'new';
  ready.then(job=>{if(!job.state.busy)chrome.runtime.reload();}).catch(()=>{});
});
chrome.runtime.onMessage.addListener((message,sender,respond)=>{
  if(sender.id!==chrome.runtime.id || sender.url!==chrome.runtime.getURL('runner.html'))return;
  (async()=>{
    const job=await ready;
    if(message.type==='state')return {ok:true,state:job.state,update:updateCache};
    if(message.type==='checkUpdate')return {ok:true,state:job.state,update:await refreshUpdate(Boolean(message.options?.force))};
    if(message.type==='applyUpdate')return await applyNativeUpdate(job);
    if(message.type==='stop'){job.stop();return {ok:true,state:job.state};}
    if(!['load','start'].includes(message.type))throw new Error('Lệnh không hợp lệ.');
    if(job.state.busy)throw new Error('Một tác vụ đang chạy.');
    if(message.type==='start'){
      const reqTypes=message.options?.types||[];
      const quizTypes=new Set(reqTypes.filter(t=>['staffGraded','ungradedAssignment'].includes(t)));
      const reqPeers=new Set(reqTypes.filter(t=>peerTypes.includes(t)));
      const snap=job.state.loaded?.snapshot;
      const includeCompleted=Boolean(message.options?.includeCompleted);
      const hasPendingQuiz=quizTypes.size>0 && (!snap || pendingItems(snap.items,snap.progress,new Set(),quizTypes,includeCompleted).length>0);
      const hasPendingPeer=reqPeers.size>0 && snap && pendingItems(snap.items,snap.progress,new Set(),reqPeers,includeCompleted).length>0;
      const ai=message.options.ai;
      if(hasPendingQuiz){
        if(!ai?.key?.trim()||!ai.model?.trim()||!providers[ai.provider])throw new Error('Nhập API key và model trong Tùy chọn.');
        if(!await chrome.permissions.contains({origins:[providers[ai.provider]]}))throw new Error('Bấm Cho phép kết nối AI trong Tùy chọn.');
      } else if(hasPendingPeer && ai?.key?.trim() && providers[ai.provider]) {
        if(!await chrome.permissions.contains({origins:[providers[ai.provider]]}))throw new Error('Bấm Cho phép kết nối AI trong Tùy chọn.');
      }
    }
    // Reply immediately: closing the popup must not cancel the operation.
    const task=message.type==='load'?job.load(message.options):job.start(message.options);
    task.catch(error=>{job.state.message=error.message;job.emit();});
    return {ok:true,state:job.state};
  })().then(respond,error=>respond({ok:false,error:error.message}));
  return true;
});

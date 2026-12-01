import {parseSlug,pendingItems,listMissingItems,videoTypes,assignmentTypes,gradedAssessmentTypes} from './core.js';
import {providers,providerConfigs} from './llm.js';
import {isTrustedUpdateUrl} from './updater.js';
const $=id=>document.getElementById(id);
let state=null,updateInfo=null,updateDismissed=false,updating=false,requesting=false,initialized=false,missingKey=null,missingUserToggled=false,missingAutoSetting=false;
const labels={idle:'Sẵn sàng',loading:'Đang tải',ready:'Đã tải',running:'Đang chạy',stopping:'Đang dừng',stopped:'Đã dừng',done:'Đã kết thúc',error:'Có lỗi',interrupted:'Bị gián đoạn'};
async function sendRaw(type,options){const response=await chrome.runtime.sendMessage({type,options});if(!response?.ok&&!response?.needsSetup)throw new Error(response?.error||'Không kết nối được tác vụ nền.');return response;}
async function send(type,options){const response=await sendRaw(type,options);if(response.update!==undefined)renderUpdate(response.update);return response.state;}
function formatUpdateDate(iso){
  if(!iso)return '';
  const d=new Date(iso);
  return Number.isNaN(d.getTime())?'':d.toLocaleDateString('vi-VN');
}
function renderUpdate(info,forceShow=false){
  updateInfo=info||null;
  if(forceShow)updateDismissed=false;
  const current=chrome.runtime.getManifest().version;
  $('version').textContent=`v${current} · `;
  if(info?.hasUpdate){
    $('updateBanner').hidden=updateDismissed;
    const heading=info.title && info.title!==`Phiên bản v${info.latestVersion}`?`Có bản mới v${info.latestVersion} — ${info.title}`:`Có bản mới v${info.latestVersion} (hiện tại v${current})`;
    $('updateTitle').textContent=heading;
    $('updateDate').textContent=formatUpdateDate(info.publishedAt);
    $('updateNotes').textContent=info.notes||'Chưa có mô tả chi tiết cho bản cập nhật này trên GitHub.';
    if(!updating)$('updateAsk').textContent='Bạn có cho phép tải xuống và tự cập nhật không?';
    $('confirmUpdate').disabled=updating||Boolean(state?.busy);
    $('dismissUpdate').disabled=updating;
    $('updateStatus').textContent=`Có bản mới v${info.latestVersion}.`;
  } else {
    $('updateBanner').hidden=true;
    $('updateFallback').hidden=true;
    if(info?.latestVersion)$('updateStatus').textContent=`Đang dùng bản mới nhất (v${current}).`;
  }
}
function renderMissing(snapshot,liveDone){
  const box=$('missingBox'),list=$('missingList'),badge=$('missingCount');
  if(!snapshot){box.hidden=true;missingKey=null;return;}
  const items=listMissingItems(snapshot,liveDone);
  box.hidden=false;
  badge.textContent=items.length?`${items.length} mục`:'Đủ 100%';
  const key=items.map(i=>`${i.id}:${i.locked?1:0}:${i.moduleLabel}:${i.name}`).join('|');
  if(key===missingKey)return;
  missingKey=key;
  const frag=document.createDocumentFragment();
  if(!items.length){
    const li=document.createElement('li');
    li.className='missing-empty';
    li.textContent='Đã hoàn tất toàn bộ mục trong khóa học.';
    frag.append(li);
  } else {
    for(const item of items){
      const li=document.createElement('li');
      li.className='missing-item';
      const top=document.createElement('div');
      top.className='missing-top';
      const name=document.createElement('span');
      name.className='missing-name';
      name.textContent=item.name;
      const tag=document.createElement('span');
      tag.className=item.locked?'missing-tag locked':'missing-tag';
      tag.textContent=item.locked?`${item.typeLabel} · Khóa`:item.typeLabel;
      top.append(name,tag);
      const mod=document.createElement('div');
      mod.className='missing-mod';
      mod.textContent=item.moduleLabel;
      li.append(top,mod);
      frag.append(li);
    }
  }
  list.replaceChildren(frag);
  if(!missingUserToggled){
    missingAutoSetting=true;
    box.open=items.length>0;
    missingAutoSetting=false;
  }
}
function matching(){try{return state?.loaded?.slug===parseSlug($('slug').value)&&state.loaded.tabId===Number($('courseTab').value);}catch{return false;}}
function render(next=state){
  if(!next)return;state=next;const busy=state.busy||requesting;
  $('state').textContent=labels[state.phase]||state.phase;
  const showTask=Boolean(state.busy && state.stats?.taskTotal>0);
  $('progressLabel').textContent=showTask?'Đang kiểm tra 10 điểm':'Đã hoàn tất';
  const progDone=showTask?state.stats.taskDone:(state.stats?.completed??null);
  const progTotal=showTask?state.stats.taskTotal:(state.stats?.total??null);
  $('completed').textContent=progDone??'—';$('total').textContent=progTotal??'—';
  $('progress').max=progTotal||1;$('progress').value=progDone||0;
  $('current').textContent=state.current||'';$('notice').textContent=state.message;
  $('log').textContent=state.logs?.join('\n')||'Chưa có tác vụ.';
  for(const el of document.querySelectorAll('input,select,#load,#allowAI,#saveKey,#deleteKey'))el.disabled=busy;
  $('skipVideo').disabled=busy||!matching();$('doAssignments').disabled=busy||!matching();$('perfectGraded').disabled=busy||!matching();
  $('stop').hidden=!state.busy;$('stop').disabled=!state.busy||state.phase==='stopping';
  const snapshot=state.loaded?.snapshot;
  const count=types=>pendingItems(snapshot.items,snapshot.progress,new Set(),new Set(types)).length;
  $('selected').textContent=snapshot?`${count(videoTypes)} nội dung học · ${count(assignmentTypes)} bài tập`:'';
  renderMissing(snapshot,state.liveDone);
}
async function command(type,options){
  requesting=true;render();
  try{render(await send(type,options));}
  catch(e){$('notice').textContent=e.message;if(type==='start'&&options?.types?.includes('staffGraded'))$('options').open=true;}
  finally{requesting=false;const notice=$('notice').textContent;render();$('notice').textContent=notice;}
}
async function load(){await command('load',{tabId:Number($('courseTab').value),slug:$('slug').value});}
function savePrefs(){return chrome.storage.local.set({popupPrefs:{provider:$('provider').value,model:$('model').value,attempts:$('attempts').value}});}
async function restoreKey(provider){
  const slot=`apiKey_${provider}`;
  const saved=(await chrome.storage.local.get(slot))[slot];
  if($('provider').value!==provider)return;
  $('apiKey').value=typeof saved==='string'?saved:'';
  $('keyStatus').textContent=saved?'Đã dùng API key lưu trên trình duyệt.':'Chưa lưu API key.';
}
$('saveKey').addEventListener('click',async()=>{
  const provider=$('provider').value,key=$('apiKey').value.trim();
  if(!key){$('keyStatus').textContent='Nhập API key trước khi lưu.';return;}
  try{await chrome.storage.local.set({[`apiKey_${provider}`]:key});await savePrefs();$('keyStatus').textContent='Đã lưu API key trên trình duyệt.';}
  catch{$('keyStatus').textContent='Không lưu được API key. Hãy thử lại.';}
});
$('deleteKey').addEventListener('click',async()=>{
  const provider=$('provider').value;
  try{await chrome.storage.local.remove(`apiKey_${provider}`);if($('provider').value===provider){$('apiKey').value='';$('keyStatus').textContent='Đã xóa key của nhà cung cấp này.';}}
  catch{$('keyStatus').textContent='Không xóa được API key. Hãy thử lại.';}
});
$('missingBox').addEventListener('toggle',()=>{if(!missingAutoSetting)missingUserToggled=true;});
$('load').addEventListener('click',load);
$('skipVideo').addEventListener('click',()=>command('start',{types:videoTypes}));
$('doAssignments').addEventListener('click',()=>command('start',{types:assignmentTypes,maxAttempts:Number($('attempts').value),ai:{provider:$('provider').value,model:$('model').value,key:$('apiKey').value}}));
$('perfectGraded').addEventListener('click',()=>command('start',{types:gradedAssessmentTypes,includeCompleted:true,targetGrade:1,maxAttempts:Math.max(Number($('attempts').value),10),ai:{provider:$('provider').value,model:$('model').value,key:$('apiKey').value}}));
$('stop').addEventListener('click',()=>command('stop'));
$('slug').addEventListener('input',()=>{render();if(!matching())$('notice').textContent='Bấm Tải để cập nhật khóa học.';});
$('courseTab').addEventListener('change',()=>{try{$('slug').value=parseSlug($('courseTab').selectedOptions[0]?.dataset.url);}catch{$('slug').value='';}render();});
async function syncProviderUi(provider){
  $('providerHint').textContent=providerConfigs[provider]?.hint||'';
  try{
    const has=await chrome.permissions.contains({origins:[providers[provider]]});
    if($('provider').value===provider)$('aiStatus').textContent=has?'Đã cấp quyền kết nối cho nhà cung cấp này.':'Chưa cấp quyền AI cho nhà cung cấp này.';
  }catch{}
}
$('provider').addEventListener('change',()=>{
  const p=$('provider').value;
  $('model').value=providerConfigs[p]?.defaultModel||'';
  $('apiKey').value='';$('aiStatus').textContent='';
  syncProviderUi(p).catch(()=>{});
  restoreKey(p).catch(()=>{$('keyStatus').textContent='Không đọc được key đã lưu.';});
  savePrefs().catch(()=>{});
});
for(const id of ['model','attempts'])$(id).addEventListener('change',()=>savePrefs().catch(()=>{}));
$('allowAI').addEventListener('click',async()=>{try{const yes=await chrome.permissions.request({origins:[providers[$('provider').value]]});$('aiStatus').textContent=yes?'Đã cho phép kết nối.':'Chưa cấp quyền AI.';}catch(e){$('aiStatus').textContent=e.message;}});
$('downloadUpdate').addEventListener('click',()=>{
  const url=updateInfo?.downloadUrl||updateInfo?.releaseUrl;
  if(isTrustedUpdateUrl(url))chrome.tabs.create({url}).catch(()=>{});
});
$('dismissUpdate').addEventListener('click',()=>{updateDismissed=true;$('updateBanner').hidden=true;});
$('openExtPage').addEventListener('click',async()=>{
  const url=`chrome://extensions/?id=${chrome.runtime.id}`;
  try{await chrome.tabs.create({url});}
  catch{$('updateAsk').textContent=`Mở thủ công trên thanh địa chỉ: ${url}`;}
});
$('confirmUpdate').addEventListener('click',async()=>{
  if(updating)return;
  updating=true;
  $('confirmUpdate').disabled=true;$('dismissUpdate').disabled=true;$('updateFallback').hidden=true;
  $('updateAsk').textContent=`Đang tải xuống và cập nhật lên v${updateInfo?.latestVersion||''}…`;
  try{
    const res=await sendRaw('applyUpdate');
    if(res.needsSetup){
      $('updateAsk').textContent='Chưa kích hoạt tự cập nhật trên Windows. Bấm Mở vị trí tiện ích để xem thư mục nguồn, chạy setup-autoupdate.bat 1 lần rồi bấm Cho phép cập nhật lại.';
      $('updateFallback').hidden=false;
      $('updateStatus').textContent=res.error;
    } else if(res.updated){
      $('updateAsk').textContent=`Đã cập nhật lên v${res.latestVersion}! Đang tự nạp lại extension…`;
      $('updateStatus').textContent=res.message||'Đã cập nhật xong.';
    } else {
      $('updateAsk').textContent=res.message||'Đang dùng phiên bản mới nhất.';
      $('updateStatus').textContent=res.message||'Đang dùng phiên bản mới nhất.';
    }
  } catch(e){
    $('updateAsk').textContent=`Lỗi cập nhật: ${e.message}`;
    $('updateFallback').hidden=false;
    $('updateStatus').textContent=e.message;
  } finally{
    updating=false;
    $('confirmUpdate').disabled=Boolean(state?.busy);
    $('dismissUpdate').disabled=false;
  }
});
$('checkUpdate').addEventListener('click',async()=>{
  $('checkUpdate').disabled=true;
  $('updateStatus').textContent='Đang kiểm tra bản mới trên GitHub…';
  try{const res=await sendRaw('checkUpdate',{force:true});renderUpdate(res.update,true);}
  catch(e){$('updateStatus').textContent=e.message;}
  finally{$('checkUpdate').disabled=false;}
});
chrome.storage.onChanged.addListener((changes,area)=>{if(initialized&&area==='session'&&changes.jobState?.newValue)render(changes.jobState.newValue);});
async function init(){
  await chrome.storage.local.setAccessLevel({accessLevel:'TRUSTED_CONTEXTS'});
  const prefs=(await chrome.storage.local.get('popupPrefs')).popupPrefs;
  if(prefs){if(providers[prefs.provider])$('provider').value=prefs.provider;if(prefs.model)$('model').value=prefs.model;if(['1','2','3','5','10'].includes(prefs.attempts))$('attempts').value=prefs.attempts;}
  await Promise.all([restoreKey($('provider').value),syncProviderUi($('provider').value)]);
  state=await send('state');
  const tabs=await chrome.tabs.query({url:'https://www.coursera.org/*'});
  const active=(await chrome.tabs.query({active:true,currentWindow:true}))[0];
  for(const tab of tabs){const option=document.createElement('option');option.value=tab.id;option.textContent=tab.title||tab.url;option.dataset.url=tab.url;$('courseTab').append(option);}
  const selected=state.busy?state.loaded?.tabId:tabs.some(t=>t.id===active?.id)?active.id:state.loaded?.tabId;
  if(tabs.some(t=>t.id===selected))$('courseTab').value=String(selected);
  if(!tabs.length){const option=document.createElement('option');option.value='';option.textContent='Chưa mở Coursera';$('courseTab').append(option);}
  if(state.busy&&state.loaded)$('slug').value=state.loaded.slug;
  else{try{$('slug').value=parseSlug($('courseTab').selectedOptions[0]?.dataset.url||'');}catch{$('slug').value=state.loaded?.slug||'';}}
  // Fetch once more after async UI initialization, so no state transition is missed.
  state=await send('state');initialized=true;render(state);
  renderUpdate(updateInfo);
  sendRaw('checkUpdate',{force:false}).then(res=>renderUpdate(res.update)).catch(()=>{});
  if(!state.busy&&!matching()&&$('slug').value&&tabs.length)await load();
  else if(!tabs.length)$('notice').textContent='Mở khóa học tại www.coursera.org rồi mở lại popup.';
}
init().catch(e=>{$('notice').textContent=e.message;});

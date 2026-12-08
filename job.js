import {parseSlug,extractCourse,completedIds,processBasicItem,runCourse,peerTypes} from './core.js';
import {createTransport,sleep} from './transport.js';
import {solveAssessment,solveDiscussion} from './assessment.js';
import {solvePeerAssignment} from './peer.js';
import {createModuleContextLoader} from './study.js';
import {createAI} from './llm.js';
import {materialParams} from './materials.js';
// The service worker owns this controller, independently of the popup.
export class JobController {
  constructor({initial,publish=()=>{},transport=createTransport,wait=sleep,keepAlive=()=>()=>{}}={}) {
    this.publish=publish;this.transport=transport;this.wait=wait;this.keepAlive=keepAlive;
    this.state={phase:'idle',busy:false,loaded:null,stats:null,message:'Mở khóa học Coursera rồi bấm Tải.',current:'',logs:[],...initial};
    if(this.state.busy)Object.assign(this.state,{busy:false,phase:'interrupted',loaded:null,message:'Tác vụ đã gián đoạn. Tải lại tiến độ trước khi chạy tiếp.'});
  }
  emit(){this.publish(structuredClone(this.state));}
  log(text){this.state.logs.push(`[${new Date().toLocaleTimeString('vi-VN')}] ${text}`);this.state.logs=this.state.logs.slice(-100);}
  stop(){if(this.controller){this.controller.abort();this.state.phase='stopping';this.state.message='Đang dừng; yêu cầu đã gửi có thể vẫn hoàn tất.';this.emit();}}
  async load({tabId,slug}) {
    if(this.state.busy)throw new Error('Một tác vụ đang chạy.');
    slug=parseSlug(slug);if(!Number.isInteger(tabId)||tabId<=0)throw new Error('Mở tab Coursera và đăng nhập trước.');
    this.controller=new AbortController();const signal=this.controller.signal;
    Object.assign(this.state,{busy:true,phase:'loading',loaded:null,stats:null,current:'',logs:[],message:'Đang tải khóa học…'});this.emit();
    const release=this.keepAlive();
    try {
      const api=this.transport(tabId,signal).api;
      const user=await api('adminUserPermissions.v1',{params:{q:'my'}});
      const userId=String(user.elements?.[0]?.id||'');
      if(!/^\d+$/.test(userId))throw new Error('Không tìm thấy phiên đăng nhập Coursera.');
      const data=extractCourse(await api('onDemandCourseMaterials.v2/',{params:{...materialParams,slug}}));
      const progress=await api(`onDemandCoursesProgress.v1/${encodeURIComponent(userId+'~'+data.courseId)}`,{params:{fields:'gradedAssignmentGroupProgress'}});
      signal.throwIfAborted();const done=completedIds(progress);
      this.state.loaded={slug,tabId,userId,courseId:data.courseId,snapshot:{items:data.items,modules:data.modules,lessons:data.lessons,itemGroups:data.itemGroups,itemGroupChoices:data.itemGroupChoices,progress}};
      this.state.liveDone=[];
      this.state.stats={completed:data.items.filter(i=>done.has(i.id)).length,total:data.items.length};
      this.state.phase='ready';this.state.message='Chọn Skip video hoặc Làm bài tập. Bài tập cần API key AI.';this.log(`Đã tải ${slug}.`);
    }catch(e){this.state.phase=signal.aborted?'stopped':'error';this.state.message=signal.aborted?'Đã dừng tải khóa học.':e.message;this.log(this.state.message);}
    finally{release();this.controller=null;this.state.busy=false;this.emit();}
  }
  async start({types=[],ai={},maxAttempts=3,targetGrade=0.8,includeCompleted=false}) {
    if(this.state.busy)throw new Error('Một tác vụ đang chạy.');
    if(!this.state.loaded)throw new Error('Tải khóa học trước.');
    if(!types.length)throw new Error('Chọn ít nhất một tác vụ.');
    const run=this.state.loaded;
    this.controller=new AbortController();const signal=this.controller.signal;
    Object.assign(this.state,{busy:true,phase:'running',message:'Bạn có thể đóng popup. Giữ tab Coursera mở.',current:'',logs:[],liveDone:[]});this.emit();
    const release=this.keepAlive();
    try {
      const transport=this.transport(run.tabId,signal);
      const isGroq=ai?.provider==='groq';
      const loadStudyContext=createModuleContextLoader({
        api:transport.api,
        courseId:run.courseId,
        getSnapshot:()=>run.snapshot,
        maxChars:isGroq?8000:14000,
        charsPerQuestion:isGroq?700:950,
        minBudget:isGroq?1800:2400
      });
      const ctx={...run,...transport,signal,maxAttempts,targetGrade,loadStudyContext,discussionState:{lastPostAt:0,throttledCount:0},askAI:createAI(ai,signal),sleep:ms=>this.wait(ms,signal),log:text=>{this.log(text);this.emit();}};
      const user=await ctx.api('adminUserPermissions.v1',{params:{q:'my'}});
      if(String(user.elements?.[0]?.id)!==run.userId)throw new Error('Tài khoản đã đổi. Tải lại khóa học.');
      const scan=async()=>{
        const data=extractCourse(await ctx.api('onDemandCourseMaterials.v2/',{params:{...materialParams,slug:run.slug}}));
        if(data.courseId!==run.courseId)throw new Error('Khóa học thay đổi; hãy tải lại.');
        const progress=await ctx.api(`onDemandCoursesProgress.v1/${encodeURIComponent(run.userId+'~'+run.courseId)}`,{params:{fields:'gradedAssignmentGroupProgress'}});
        return run.snapshot={items:data.items,modules:data.modules,lessons:data.lessons,itemGroups:data.itemGroups,itemGroupChoices:data.itemGroupChoices,progress};
      };
      const process=async item=>{
        const kind=item.contentSummary?.typeName;
        if(kind==='discussionPrompt')await solveDiscussion(item,ctx);
        else if(peerTypes.includes(kind))await solvePeerAssignment(item,ctx);
        else if(['staffGraded','ungradedAssignment'].includes(kind))await solveAssessment(item,ctx);
        else await processBasicItem(item,ctx);
        if(!['lecture','supplement'].includes(kind)) await this.wait(800,signal);
      };
      const skipLearningOnly=types.every(t=>['lecture','supplement'].includes(t));
      const stats=await runCourse({scan,process,types:new Set(types),includeCompleted,finalSweep:!skipLearningOnly,sweepDelayMs:2500,signal,sleep:ms=>this.wait(ms,signal),waitForUnlockMs:skipLearningOnly?35000:0,unlockPollMs:1000,onUpdate:update=>{
        if(update.snapshot)this.state.liveDone=[];
        if(update.stats)this.state.stats=update.stats;
        if(update.item){
          if(update.status==='sent' && !peerTypes.includes(update.item.contentSummary?.typeName) && !this.state.liveDone.includes(update.item.id))this.state.liveDone.push(update.item.id);
          const statusText=update.status==='running'?'đang xử lý':update.status==='sent'?'đã gửi yêu cầu':update.status==='waiting'?'đang chờ Coursera mở khóa':update.error;this.state.current=update.item.name||update.item.id;this.log(this.state.current+': '+statusText);
        }
        else if(update.status==='sweeping'){this.state.current='Đang rà soát lại bài tập…';this.log('Đang lướt kiểm tra lại xem còn bài tập nào bị bỏ sót…');}
        else if(update.status==='sweep_found'){this.log(`Phát hiện ${update.count} bài tập còn sót — đang làm tiếp.`);}
        else if(update.status==='sweep_clean'){this.log('Đã rà soát xong: không bỏ sót bài tập nào.');}
        this.emit();
      }});
      this.state.stats=stats;
      this.state.phase='done';this.state.current='';this.state.message=targetGrade>=1-1e-6
        ?`Đã kiểm tra ${stats.processed} bài chấm điểm (mục tiêu 100%); ${stats.failed} mục chưa đạt hoặc lỗi.`
        :`Hoàn tất ${stats.completed}/${stats.total} mục. Còn ${stats.pending} mục; ${stats.failed} mục lỗi.`;
    }catch(e){this.state.phase=signal.aborted?'stopped':'error';this.state.message=signal.aborted?'Đã dừng. Bấm Tải để kiểm tra lại tiến độ.':e.message;}
    finally{release();this.controller=null;this.state.busy=false;this.log(this.state.message);this.emit();}
  }
}

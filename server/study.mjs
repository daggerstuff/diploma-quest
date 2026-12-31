// Ellie's study surface: the hosted chat-completions proxy, server-scored quizzes, saved
// notes and the ambient companion. The route chain passes the database, clock, economy,
// evidence briefing and response helper in once; this module owns the model boundary.
import {worldSealedFor,worldSealMessage} from './worlds.mjs';
export function createStudy({one,all,run,tx,uid,now,localDate,weekId,courseMap,curriculum,CURRICULUM_MODULES,account,moduleStates,reviewQueue,streakView,touchStreak,regularEarn,activity,dailyQuestView,moduleSummary,briefGrade,getPlayer,requirePlayer,json}){
  const fail=(status,message)=>Object.assign(new Error(message),{status});
const STUDY_KEY=process.env.STUDY_API_KEY||process.env.CLOUDFLARE_AI_API_KEY||process.env.GEMINI_API_KEY||process.env.GOOGLE_API_KEY||'';
const STUDY_URL=process.env.STUDY_API_URL||'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions';
const STUDY_MODEL=process.env.STUDY_MODEL||'gemini-2.5-flash';
const STUDY_CAP=Number(process.env.STUDY_DAILY_CAP||20);
const STUDY_SYSTEM='You are Ellie, the pixel-elephant study guide in Diploma Quest, helping a high-school student work through their U.S. Career Institute coursework. Answer in at most 180 words: plain language, one concrete example, and end with one small next step they can take today. Never invent school policy, grades or credit decisions, and never claim that practice in this app counts as official credit - real credit requires a Game Master reviewing their actual school evidence. Do not ask for or repeat personal information.';
// Ambient check-ins and player questions draw on the same provider budget but keep separate
// ledgers: a greeting must not consume the question allowance, and the "Ask Ellie one
// question" daily quest must only advance for a question the player actually asked.
const ELLIE_BUCKETS={question:'study_questions',checkin:'study_checkins'};
function ellieUsage(u,day){
  return {
    questions:one('SELECT count FROM study_questions WHERE player_id=? AND day=?',u.id,day)?.count||0,
    checkins:one('SELECT count FROM study_checkins WHERE player_id=? AND day=?',u.id,day)?.count||0
  };
}
// Every funded answer - the hosted provider or a local Goose agent - is charged through this
// one function, so the two dispatch paths cannot drift or bill the same turn twice. The row
// is charged on the day the answer completes, so a reply that crosses midnight credits the
// fresh day's ledger - and the daily "Ask Ellie one question" quest that reads it - instead
// of stranding progress on a day whose claim window has already closed. The allowance is
// read back from that same completion-day ledger, so the client sees the questions left on
// the day the charge was written to, never the admission day's stale count. Admission
// itself stays capped on the day the request was admitted (checked before any dispatch by
// ellieComplete and the companion route); only the charge and the allowance it reports
// follow the answer.
function ellieCharge(u,bucket,day){
  const table=ELLIE_BUCKETS[bucket]||ELLIE_BUCKETS.question;
  run(`INSERT INTO ${table}(player_id,day,count) VALUES(?,?,1) ON CONFLICT(player_id,day) DO UPDATE SET count=count+1`,u.id,day);
  const usage=ellieUsage(u,day);
  return {usage,remaining:Math.max(0,STUDY_CAP-usage.questions-usage.checkins)};
}// One Ellie turn runs at a time per account. A turn is reserved before any dispatch so two
// requests that both pass admission cannot both spend the last slot of the day; the
// reservation is released when the answer is charged or the dispatch fails.
const ellieInFlight=new Set();
async function withEllieTurn(u,fn){
  if(ellieInFlight.has(u.id))throw fail(429,'Ellie is still answering your last message.');
  ellieInFlight.add(u.id);
  try{return await fn()}finally{ellieInFlight.delete(u.id)}
}
async function ellieComplete(u,messages,bucket='question',timeoutMs=25000,admissionDay=localDate()){
  if(!STUDY_KEY)throw fail(503,'Ellie needs a study key on the server');
  // Admission - whether this request may start at all - is capped on the day it was
  // admitted; the charge below, and the allowance it reports, follow the day the answer
  // completes on.
  const day=admissionDay;
  const usage=ellieUsage(u,day);
  const used=usage.questions+usage.checkins;
  if(used>=STUDY_CAP)throw fail(429,'Ellie has answered a lot today. Ask again tomorrow.');
  // The caller's remaining budget, never longer than the provider's own ceiling.
  const timeout=Math.min(25000,Math.max(2000,Number(timeoutMs)||25000));
  const reply=await fetch(STUDY_URL,{method:'POST',headers:{'Content-Type':'application/json','Authorization':'Bearer '+STUDY_KEY},body:JSON.stringify({model:STUDY_MODEL,messages,max_tokens:900,temperature:0.5}),signal:AbortSignal.timeout(timeout)});
  if(!reply.ok)throw fail(502,'Ellie could not answer right now');
  const data=await reply.json();
  const answer=String(data.choices?.[0]?.message?.content||'').trim();
  if(!answer)throw fail(502,'Ellie could not answer right now');
  // The row records the day the answer completes, not the day it was admitted, so a
  // midnight-crossing reply credits the fresh day's ledger and its daily quest - and the
  // reported allowance is read back from that same fresh day's ledger.
  const charge=ellieCharge(u,bucket,localDate());
  return {answer,remaining:charge.remaining,usage:{...charge.usage,cap:STUDY_CAP}};
}
function studyContext(b){return [b.course&&`Course: ${String(b.course).slice(0,80)}`,b.module&&`Module: ${String(b.module).slice(0,120)}`,b.learn&&`Lesson focus: ${String(b.learn).slice(0,400)}`,b.mastery&&`Mastery goal: ${String(b.mastery).slice(0,200)}`].filter(Boolean).join('\n')}
function studyLesson(u,b){const course=courseMap.get(String(b.course_id||''));if(!course||!Number.isInteger(b.index)||b.index<0||b.index>=course.modules.length)throw fail(400,'Invalid module');if(u.role==='player'){const p=requirePlayer(u),credits=account(p.id).credits;if(worldSealedFor(course,credits))throw fail(403,worldSealMessage(course,credits))}return {course,module:course.modules[b.index]}}
function moduleContext(course,module){return `Course: ${course.id} — ${course.name}\nModule: ${module.name}\nFocus area: ${module.learn}\nMastery goal: ${module.mastery}`}
async function askEllie(u,res,b){
  const question=String(b.question||'').trim().slice(0,600);
  if(!question)throw fail(400,'Ask Ellie a question first');
  const context=studyContext(b);
  const prompt=(context?context+'\n\n':'')+'Student question: '+question;
  return json(res,200,await withEllieTurn(u,()=>ellieComplete(u,[{role:'system',content:STUDY_SYSTEM},{role:'user',content:prompt}])))
}
async function explainEllie(u,res,b){requirePlayer(u);const {course,module}=studyLesson(u,b);const result=await withEllieTurn(u,()=>ellieComplete(u,[{role:'system',content:STUDY_SYSTEM},{role:'user',content:moduleContext(course,module)+'\n\nWalk me through this module clearly: 1) Core concept breakdown, 2) One concrete worked example, 3) A two-minute check I can use to prove mastery.'}]));return json(res,200,{...result,course_id:course.id,index:b.index,module:module.name})}
function cleanQuestions(arr,status=502){const message=status===502?'Ellie returned an unreadable quiz':'Invalid review questions';if(!Array.isArray(arr)||arr.length!==3)throw fail(status,message);return arr.map(q=>{const options=Array.isArray(q?.options)?q.options.map(o=>String(o??'').trim()):[];const correctIndex=Number(q?.correctIndex);if(!String(q?.question||'').trim()||options.length<2||options.length>6||options.some(o=>!o)||!Number.isInteger(correctIndex)||correctIndex<0||correctIndex>=options.length)throw fail(status,message);return {question:String(q.question).trim().slice(0,300),options:options.map(o=>o.slice(0,160)),correctIndex,explanation:String(q.explanation||'').trim().slice(0,400)}})}
function parseQuiz(text){const start=text.indexOf('{'),end=text.lastIndexOf('}');if(start<0||end<=start)throw fail(502,'Ellie returned an unreadable quiz');let data;try{data=JSON.parse(text.slice(start,end+1))}catch{throw fail(502,'Ellie returned an unreadable quiz')}return cleanQuestions(data.questions)}
// One generation path for module quizzes: the study quiz route stores the result in
// study_quizzes, the Game Master's review-set route stores it in review_sets. Both pay
// the same daily Ellie allowance, so a battle never calls the model itself.
async function generateReviewSet(u,b){const {course,module}=studyLesson(u,b);const prompt=moduleContext(course,module)+'\n\nCreate exactly 3 multiple-choice mastery-check questions for this module. Return ONLY JSON shaped {"questions":[{"question":"...","options":["...","...","...","..."],"correctIndex":0,"explanation":"..."}]}. Use four options per question, correctIndex from 0 to 3, and keep every option plausible.';const result=await withEllieTurn(u,()=>ellieComplete(u,[{role:'system',content:STUDY_SYSTEM},{role:'user',content:prompt}]));return {course,index:b.index,module:module.name,questions:parseQuiz(result.answer),remaining:result.remaining}}
async function quizEllie(u,res,b){requirePlayer(u);const g=await generateReviewSet(u,b);const id=uid(),payload=JSON.stringify({questions:g.questions});run('INSERT INTO study_quizzes(id,user_id,course_id,module_index,payload,claimed,created) VALUES(?,?,?,?,?,0,?)',id,u.id,g.course.id,g.index,payload,now());return json(res,201,{quiz_id:id,total:g.questions.length,questions:g.questions.map(q=>({question:q.question,options:q.options})),remaining:g.remaining})}
function quizScore(u,res,b){const p=requirePlayer(u);return tx(()=>{const q=one('SELECT * FROM study_quizzes WHERE id=? AND user_id=? AND claimed=0',String(b.quiz_id||''),u.id);if(!q)throw fail(404,'Quiz not found or already scored');const questions=JSON.parse(q.payload).questions||[];const answers=Array.isArray(b.answers)?b.answers:[];if(answers.length!==questions.length)throw fail(400,'Answer every question');const results=questions.map((question,i)=>{const chosen=Number(answers[i]);return {correct:Number.isInteger(chosen)&&chosen===question.correctIndex,correctIndex:question.correctIndex,explanation:question.explanation||''}});const score=results.filter(r=>r.correct).length,total=questions.length;const baseXp=score===total?25:15;const coinWanted=score===total&&total>0?2:1;const day=localDate(),ref=`quiz:${day}:${q.course_id}::${q.module_index}:${q.id}`;if(one("SELECT 1 FROM activity WHERE player_id=? AND kind='quiz' AND ref LIKE ?",p.id,`quiz:${day}:${q.course_id}::${q.module_index}:%`))throw fail(409,'Module quiz already scored today');const streak=touchStreak(p.id);const xp=baseXp+streak.bonusXp;const coins=regularEarn(p.id,coinWanted+streak.bonusCoins,weekId());const r=activity(p.id,'quiz',ref,xp,coins,weekId());run('UPDATE study_quizzes SET claimed=1, score=?, scored=? WHERE id=?',score,day,q.id);return json(res,201,{...r,score,total,results,quiz_id:q.id,mastered:score>=3,streak:streakView(p.id)})})}
async function chatEllie(u,res,b){const question=String(b.question||'').trim().slice(0,600);if(!question)throw fail(400,'Ask Ellie a question first');const context=studyContext(b);const history=Array.isArray(b.history)?b.history.slice(-8).map(h=>({role:h?.role==='assistant'?'assistant':'user',content:String(h?.content||'').slice(0,1200)})).filter(h=>h.content):[];return json(res,200,await withEllieTurn(u,()=>ellieComplete(u,[{role:'system',content:STUDY_SYSTEM+(context?'\n\n'+context:'')},...history,{role:'user',content:question}])))}
function noteInput(b){const mode=['explain','quiz','chat'].includes(b.mode)?b.mode:'chat';const courseId=String(b.course_id||'GENERAL').trim().slice(0,24)||'GENERAL';const moduleName=String(b.module_name||'Study note').trim().slice(0,120)||'Study note';const prompt=String(b.prompt||'').trim().slice(0,600);const response=String(b.response||'').trim().slice(0,12000);if(!prompt||!response)throw fail(400,'Note needs a prompt and response');return {mode,courseId,moduleName,prompt,response}}
function saveNote(u,res,b){const p=requirePlayer(u),n=noteInput(b);run('INSERT INTO study_notes VALUES(?,?,?,?,?,?,?,?)',uid(),p.id,n.courseId,n.moduleName,n.prompt,n.response,n.mode,now());run('DELETE FROM study_notes WHERE player_id=? AND id NOT IN (SELECT id FROM study_notes WHERE player_id=? ORDER BY created DESC LIMIT 100)',p.id,p.id);return json(res,201,{ok:true})}
function deleteNote(u,res,b){const p=requirePlayer(u);run('DELETE FROM study_notes WHERE id=? AND player_id=?',String(b.id||''),p.id);return json(res,200,{ok:true})}
// Worlds unseal as verified credits accumulate (the same table the clients keep), and the
// board's one-line next step must always point at a module the player can actually open -
// a sealed region's courses join the ranking only once their credits arrive.
function nextStudyTarget(pid,states=moduleStates(pid)){
  const credits=account(pid).credits;
  const reviews=reviewQueue(pid,states).filter(r=>!worldSealedFor(courseMap.get(r.course_id),credits));
  if(reviews.length>0){
    return {type:'review',course_id:reviews[0].course_id,index:reviews[0].index,name:reviews[0].name,course_name:reviews[0].course_name,reason:`Due for spaced-repetition review (${reviews[0].days_since}d ago)`};
  }
  for(const c of curriculum){
    if(!c.modules?.length)continue;
    if(worldSealedFor(c,credits))continue;
    for(let i=0;i<c.modules.length;i++){
      const key=`${c.id}::${i}`;
      if(!states[key]){
        return {type:'next_module',course_id:c.id,index:i,name:c.modules[i].name,course_name:c.name,reason:'Next companion module in curriculum'};
      }
    }
  }
  return null;
}
function companionStudentContext(u){
  const p=getPlayer(u);
  if(!p)return 'Role: Game Master';
  if(u.role==='master'){
    const pendingEvidence=one("SELECT COUNT(*) n FROM evidence WHERE state='pending'")?.n||0;
    const pendingEvidenceRows=all(`
      SELECT e.id, e.course_id, e.grade, e.status, a.confidence, a.verdict, a.notes
      FROM evidence e
      LEFT JOIN evidence_audits a ON a.evidence_id=e.id
      WHERE e.state='pending'
      ORDER BY e.created ASC LIMIT 5
    `);
    const pendingClaims=one("SELECT COUNT(*) n FROM claims WHERE fulfilled=0")?.n||0;
    const latestFund=one("SELECT week, amount_cents FROM weekly_funds ORDER BY week DESC LIMIT 1");
    const a=account(p.id);
    // A grade is learner free text, so only a recognized numeric percentage reaches the
    // briefing; anything else is reported as unrecognized and never quoted into the prompt.
    const auditLines=pendingEvidenceRows.map(r=>{
      const grade=briefGrade(r.grade);
      return r.verdict
        ? `  - ${r.course_id} (${r.status}, Grade: ${grade}): ${r.confidence}% confidence, ${r.verdict}. ${r.notes}`
        : `  - ${r.course_id} (${r.status}, Grade: ${grade}): Audit pending`;
    });
    return [
      `User Role: Game Master (Academic Evaluator & Vault Manager)`,
      `Student Supervised: ${p.name||'Tay'} (Level ${a.level||1}, ${a.credits||0}/24 verified credits)`,
      `Pending Evidence Submissions: ${pendingEvidence} waiting for review`,
      auditLines.length ? `Pre-Screened Evidence Audits:\n${auditLines.join('\n')}` : null,
      `Pending Reward Claims: ${pendingClaims} waiting for fulfillment`,
      latestFund?`Latest Vault Funding: Week ${latestFund.week} ($${(latestFund.amount_cents/100).toFixed(2)})`:null
    ].filter(Boolean).join('\n');
  }
  const a=account(p.id);
  const streak=streakView(p.id);
  const dq=dailyQuestView(p.id);
  const mStates=moduleStates(p.id);
  const mSum=moduleSummary(mStates,p.id);
  // A learner who has touched one module is still on a curriculum of every module, so the
  // denominator comes from the curriculum itself rather than from the touched subset.
  const curriculumModules=CURRICULUM_MODULES;
  const target=nextStudyTarget(p.id,mStates);
  const verifiedList=(a.verified||[]).slice(0,10).join(', ');
  const today=localDate();
  const focusToday=all("SELECT created FROM activity WHERE player_id=? AND kind='focus'",p.id).filter(r=>localDate(new Date(r.created))===today).length;
  return [
    `Learner: ${p.name||'Tay'}`,
    `Level: ${a.level||1} (${a.xp||0} XP)`,
    `Credits: ${a.credits||0}/24 (${(a.verified||[]).length} courses verified${verifiedList?': '+verifiedList:''})`,
    streak?`Study Streak: ${streak.current} day${streak.current===1?'':'s'}${streak.studiedToday?' (Studied today!)':(streak.streakAtRisk?' (Streak at risk!)':'')}`:null,
    focusToday?`Focus Sessions Today: ${focusToday}`:null,
    `Curriculum: ${mSum.mastered} mastered, ${mSum.reviewed} reviewed, ${mSum.practiced} practiced of ${curriculumModules} companion modules`,
    target?`Next Study Target: ${target.course_id} ${target.course_name} — Module ${target.index+1}: "${target.name}" (${target.reason})`:null,
    dq?`Today's Quest: "${dq.label}" (${dq.progress}/${dq.target}${dq.claimed?' - Completed!':''})`:null,
    a.studyCoins?`Vault Coins: ${a.studyCoins} study coins`:null
  ].filter(Boolean).join('\n');
}
function generateQuickPrompts(u,target,streak,dq){
  if(u.role==='master'){
    return [
      'Audit pending evidence',
      'Check Tay’s study pace',
      'Review vault funding balance',
      'Milestone eligibility check'
    ];
  }
  const prompts=[];
  if(streak?.streakAtRisk)prompts.push('Protect my study streak!');
  if(target)prompts.push(`Walk me through ${target.name}`);
  if(dq&&!dq.claimed)prompts.push('Tips for today’s quest');
  prompts.push('Give me a 5-minute study boost');
  prompts.push('What should I focus on next?');
  return prompts.slice(0,4);
}
function generateRecommendedAction(target,u){
  if(u?.role==='master'){
    const pending=one(`
      SELECT e.id, e.course_id, a.verdict, a.confidence
      FROM evidence e
      LEFT JOIN evidence_audits a ON a.evidence_id=e.id
      WHERE e.state='pending'
      LIMIT 1
    `);
    if(pending){
      const confText=pending.confidence!=null?` (${pending.confidence}% match)`:'';
      return {type:'evidence_review',id:pending.id,course_id:pending.course_id,title:`Review ${pending.course_id} Evidence${confText}`,action_label:'Review Evidence',verdict:pending.verdict||'manual_review_required'};
    }
    return {type:'funding',title:'Weekly Vault Funding',action_label:'Manage Funds'};
  }
  if(target){
    return {type:'module',course_id:target.course_id,index:target.index,title:target.name,course_name:target.course_name,action_label:target.type==='review'?'Review Lesson':'Start Module'};
  }
  return {type:'focus',preset:'classic',title:'Focus 25m',action_label:'Start Timer'};
}
const COMPANION_SYSTEM='You are Ellie, the pixel-elephant mascot and encouraging study companion in Diploma Quest. You guide Tay on her journey to earn her high school diploma. Speak in a warm, encouraging, retro RPG companion voice (2-4 sentences, max 100 words). Incorporate her actual quest progress, streak, or current level naturally. Never invent school grades or official credit decisions (official credit requires Game Master review of school evidence). Never ask for or repeat personal secrets.';
function determineEllieMood(text){
  const lower=String(text||'').toLowerCase();
  if(/congrat|level|yay|celebrat|star|hooray|awesome|master|unlocked|amazing|woo/.test(lower))return 'celebrate';
  if(/think|ponder|analyz|focus|quiz|question|consider|lesson|concept/.test(lower))return 'thinking';
  if(/step|guide|path|map|next|curriculum|module|course|world/.test(lower))return 'guide';
  if(/keep going|you can|proud|strong|brave|push|streak|momentum/.test(lower))return 'encourage';
  return 'welcome';
}
async function companionEllie(u,res,b={},req=null){
  const message=String(b.message||b.question||'').trim().slice(0,600);
  const context=companionStudentContext(u);
  const p=getPlayer(u);
  const mStates=p?moduleStates(p.id):{};
  const target=p?nextStudyTarget(p.id,mStates):null;
  const streak=p?streakView(p.id):null;
  const dq=p?dailyQuestView(p.id):null;
  const quickPrompts=generateQuickPrompts(u,target,streak,dq);
  const recommendedAction=generateRecommendedAction(target,u);
  const history=Array.isArray(b.history)?b.history.slice(-8).map(h=>({role:h?.role==='assistant'?'assistant':'user',content:String(h?.content||'').slice(0,1200)})).filter(h=>h.content):[];
  const isDebrief = b.action === 'debrief' || b.mode === 'debrief';
  let streamed=false;
  let gooseAnswered=false;
  let userPrompt = message;
  const today = localDate();
  const latestRow = p ? one("SELECT ref, xp, coins, created FROM activity WHERE player_id=? AND kind='focus' ORDER BY created DESC LIMIT 1", p.id) : null;
  const latestFocus = latestRow && localDate(new Date(latestRow.created)) === today ? latestRow : null;
  if(!userPrompt){
    if(isDebrief){
      userPrompt = latestFocus
        ? `Celebrate Tay's finished focus session (${latestFocus.ref}). Acknowledge her hard work and suggest taking a brief stretch before her next adventure!`
        : 'Tay has not logged a focus session today yet - invite her to start one instead of celebrating a session that did not happen.';
    } else {
      userPrompt = u.role === 'master'
        ? 'Brief the Game Master on Tay’s current quest momentum and highlight any pending review items.'
        : 'Give Tay a warm, encouraging check-in greeting based on her current quest stats and suggest one small, positive action for today.';
    }
  }
  const wantsSse = req && (req.headers.accept?.includes('text/event-stream') || new URL(req.url, 'http://localhost').searchParams.get('stream') === '1');
  const sseFail = (e) => {
    // A client that painted the chunks above must discard them before showing the error:
    // they are not the answer this turn is going to produce.
    res.write(`data: ${JSON.stringify({ error: e.message, ...(streamed ? { reset: true } : {}) })}\n\n`);
    res.end();
  };
  if(wantsSse){
    res.writeHead(200,{
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      'Connection': 'keep-alive',
      'X-Content-Type-Options': 'nosniff'
    });
  }
  // One deadline covers the whole turn: the app gives up at 30 s, so the local agent and the
  // hosted provider share what is left instead of each spending a full timeout.
  const budgetMs=Math.min(25000,Math.max(5000,Number(process.env.COMPANION_BUDGET_MS)||22000));
  const deadline=Date.now()+budgetMs;
  const budgetLeft=()=>Math.max(0,deadline-Date.now()-500);
  // A check-in is a greeting the app asks for on its own; only a player-typed message
  // counts as a question for the daily quest and the question ledger.
  const bucket=message?'question':'checkin';
  // Admission is capped on the day the request arrives; the charge itself - and the
  // allowance it reports - lands on the completion day, so a midnight-crossing answer
  // credits the fresh day's ledger instead of reporting the admission day's stale count.
  const day=localDate();
  let usage=ellieUsage(u,day);
  let remaining=Math.max(0,STUDY_CAP-usage.questions-usage.checkins);
  let answer='';
  if(remaining===0){
    // The allowance is spent, so nothing is dispatched. A typed question is told so; the
    // greeting the app asks for on its own still falls through to the local greeting.
    if(message){
      const e=fail(429,'Ellie has answered a lot today. Ask again tomorrow.');
      if(wantsSse){sseFail(e);return}
      throw e;
    }
  }else if(ellieInFlight.has(u.id)){
    // Another turn is already running for this account, so admitting this one would let the
    // two of them spend the same remaining allowance. A typed question is told to wait; the
    // greeting the app asks for on its own still falls through to the local greeting.
    if(message){
      const e=fail(429,'Ellie is still answering your last message.');
      if(wantsSse){sseFail(e);return}
      throw e;
    }
  }else{
    // The reservation is what makes the cap atomic: it is taken before any dispatch, so
    // the local agent and the hosted provider below share one slot for one turn, and a
    // failed dispatch releases the slot for the next request.
    ellieInFlight.add(u.id);
    try{
      if(process.env.USE_GOOSE_ACP==='1'){
        try{
          const {GooseAcpClient}=await import('./companion-acp.mjs');
          const acp=new GooseAcpClient({timeoutMs:Math.max(1000,Math.min(15000,budgetLeft()))});
          const acpRes=await acp.prompt({
            prompt:userPrompt,
            systemPrompt:COMPANION_SYSTEM,
            context,
            history,
            onChunk: wantsSse ? (chunk) => { streamed=true; res.write(`data: ${JSON.stringify({ chunk })}\n\n`); } : null
          });
          if(acpRes?.answer){
            answer=acpRes.answer;
            gooseAnswered=true;
            // A local agent still spends the day's allowance; the ledger is shared, and it is
            // charged once here so the provider fallback below cannot bill the same turn again.
            const charge=ellieCharge(u,bucket,localDate());
            usage=charge.usage;
            remaining=charge.remaining;
          }
        }catch(e){
          console.warn('Goose ACP dispatch fallback:',e.message);
        }
      }
      if(!answer&&remaining>0&&STUDY_KEY&&budgetLeft()>2000){
        const messages=[
          {role:'system',content:COMPANION_SYSTEM+'\n\n[Student Quest Status]\n'+context},
          ...history,
          {role:'user',content:userPrompt}
        ];
        try{
          const resData=await ellieComplete(u,messages,bucket,budgetLeft(),day);
          answer=resData.answer;
          remaining=resData.remaining;
          usage=resData.usage;
        }catch(e){
          if(e.status===429){
            remaining=0;
            if(message){
              if(wantsSse){sseFail(e);return}
              throw e;
            }
          }
        }
      }
    }finally{
      ellieInFlight.delete(u.id);
    }
  }
  if(!answer){
    if(u.role==='master'){
      const pendingAudited=one("SELECT COUNT(*) n FROM evidence e JOIN evidence_audits a ON a.evidence_id=e.id WHERE e.state='pending'")?.n||0;
      const pendingRows=all("SELECT e.course_id, a.confidence, a.verdict FROM evidence e JOIN evidence_audits a ON a.evidence_id=e.id WHERE e.state='pending' LIMIT 3");
      const auditBrief=pendingAudited
        ? ` ${pendingAudited} pending submission${pendingAudited===1?'':'s'} pre-screened (${pendingRows.map(r=>`${r.course_id}: ${r.confidence+'% '+r.verdict.replaceAll('_',' ')}`).join(', ')}${pendingAudited>pendingRows.length?', …':''}).`
        : '';
      answer=`Hi Game Master! Ellie is here to assist with student progress audits and evidence review.${auditBrief}`;
    }else{
      const streakText=(streak&&streak.current>0)?` You have a ${streak.current}-day streak going!`:'';
      const targetText=isDebrief?(latestFocus?' Wonderful focus session, Tay! Keep that momentum going!':' Shall we start a focus session together?'):target?` How about we practice ${target.name} next?`:' Ready to tackle our next companion module together?';
      answer=`Hi ${p?.name||'Tay'}! Ellie is by your side.${streakText}${targetText}`;
    }
  }
  const mood=isDebrief?(latestFocus?'celebrate':'guide'):determineEllieMood(answer);
  const payload={answer,reset:streamed&&!gooseAnswered,mood,student_context:context,quick_prompts:quickPrompts,recommended_action:recommendedAction,remaining,usage:{...usage,cap:STUDY_CAP}};
  if(wantsSse){
    res.write(`data: ${JSON.stringify({ done: true, ...payload })}\n\n`);
    return res.end();
  }
  return json(res,200,payload);
}
  return {askEllie,explainEllie,quizEllie,quizScore,chatEllie,saveNote,deleteNote,companionEllie,generateReviewSet,cleanQuestions,nextStudyTarget};
}

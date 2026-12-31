import config from "./firebase-config.js";
const V="https://www.gstatic.com/firebasejs/13.5.1/firebase-";
const {initializeApp}=await import(V+"app.js");
const {getAuth,GoogleAuthProvider,signInWithPopup,signOut,onAuthStateChanged}=await import(V+"auth.js");
const F=await import(V+"firestore.js");
const app=initializeApp(config),auth=getAuth(app),db=F.getFirestore(app);
const el=id=>document.getElementById(id);
let uid=null,exam=null,unsub=null,students={},data={classes:[],subjects:[],exams:[]};
const col=(...p)=>F.collection(db,"teachers",uid,...p);
const ref=(...p)=>F.doc(db,"teachers",uid,...p);
const fail=e=>alert("雲端作業失敗："+(e.code||e.message));

async function loadAll(){
  for(const k of Object.keys(data))data[k]=(await F.getDocs(col(k))).docs.map(d=>({id:d.id,...d.data()}));
  fill("cls",data.classes,"選擇班級");fill("sub",data.subjects,"選擇科目");fillExams();
}
function fill(id,items,hint){
  const s=el(id),old=s.value;s.replaceChildren(new Option(hint,""),...items.map(x=>new Option(x.name,x.id)));s.value=old;
}
const fillExams=()=>fill("exam",data.exams.filter(x=>x.classId===el("cls").value&&x.subjectId===el("sub").value).map(x=>({id:x.id,name:x.title})),"選擇試卷");

async function add(kind,label,extra={}){
  const name=prompt(label)?.trim();if(!name)return;
  const d=await F.addDoc(col(kind),{name,...extra});await loadAll();return d.id;
}
const settings=()=>({title:S.title,n:S.n,opt:S.opt,full:S.full,idn:S.idn,key:Array.from({length:S.n},(_,i)=>S.key[i]||"")});

function syncInputs(){["title","n","opt","full","idn"].forEach(k=>el(k).value=S[k]);refresh();list()}
function leaveExam(){unsub?.();unsub=null;exam=null;students={};S.recs=[];list()}
function openExam(id){
  leaveExam();const x=data.exams.find(e=>e.id===id);if(!x)return;
  exam=x;students=data.classes.find(c=>c.id===x.classId)?.students||{};
  Object.assign(S,{title:x.title,n:x.n,opt:x.opt,full:x.full,idn:x.idn,key:[...x.key]});syncInputs();
  unsub=F.onSnapshot(col("exams",id,"results"),q=>{S.recs=q.docs.map(d=>d.data()).sort((a,b)=>a.id.localeCompare(b.id));list()},fail);
}

// 接上原本的閱卷功能：記分後寫入雲端
const local=record;
record=(id,answers,check)=>{
  local(id,answers,check);
  if(!exam){el("result").insertAdjacentHTML("afterbegin",'<p class="bad">尚未選擇試卷，這筆成績沒有存到雲端。</p>');return}
  const r=S.recs.find(x=>x.id===id);
  F.setDoc(ref("exams",exam.id,"results",id),{...r,answers,name:students[id]||"",at:F.serverTimestamp()}).catch(fail);
};
list=()=>{
  el("list").innerHTML=S.recs.length?"<table><tr><th>學號</th><th>姓名</th><th>分數</th><th>答對</th></tr>"+S.recs.map(r=>`<tr><td>${esc(r.id)}</td><td>${esc(students[r.id]||"")}</td><td>${esc(r.score)}</td><td>${esc(r.ok)}/${esc(r.n)}</td></tr>`).join("")+"</table>":"<p>這份試卷還沒有成績。</p>";
};
el("csv").onclick=()=>{
  const q=v=>'"'+String(v??"").replace(/^([=+\-@])/,"'$1").replace(/"/g,'""')+'"';
  download("scores.csv","\ufeff"+[["學號","姓名","分數","答對","題數","人工確認題號"],...S.recs.map(r=>[r.id,students[r.id],r.score,r.ok,r.n,r.check])].map(a=>a.map(q).join(",")).join("\n"));
};

el("cls").onchange=el("sub").onchange=()=>{leaveExam();el("exam").value="";fillExams()};
el("exam").onchange=e=>openExam(e.target.value);
el("addCls").onclick=()=>add("classes","班級名稱（例如：七年一班）").catch(fail);
el("addSub").onclick=()=>add("subjects","科目名稱").catch(fail);
el("addExam").onclick=async()=>{
  const classId=el("cls").value,subjectId=el("sub").value;
  if(!classId||!subjectId)return alert("請先選擇班級和科目。");
  const title=prompt("試卷名稱")?.trim();if(!title)return;
  try{const d=await F.addDoc(col("exams"),{...settings(),title,key:[],classId,subjectId});await loadAll();el("exam").value=d.id;openExam(d.id)}catch(e){fail(e)}
};
el("saveExam").onclick=async()=>{
  if(!exam)return alert("請先選擇試卷。");
  try{await F.updateDoc(ref("exams",exam.id),settings());Object.assign(exam,settings());await loadAll();alert("試卷已儲存。")}catch(e){fail(e)}
};
el("roster").onclick=async()=>{
  const c=data.classes.find(x=>x.id===el("cls").value);if(!c)return alert("請先選擇班級。");
  const text=el("names").value.trim();if(!text)return alert("請在下方欄位貼上名單，每行「學號,姓名」。");
  const m={};text.split("\n").forEach(line=>{const [id,name]=line.split(/[,，\t]/);if(id&&name)m[id.trim()]=name.trim()});
  try{await F.updateDoc(ref("classes",c.id),{students:m});c.students=m;if(exam?.classId===c.id){students=m;list()}alert(`已儲存 ${Object.keys(m).length} 位學生。`)}catch(e){fail(e)}
};
el("login").onclick=()=>signInWithPopup(auth,new GoogleAuthProvider()).catch(fail);
el("logout").onclick=async()=>{await signOut(auth);localStorage.removeItem("omr");location.reload()};
// 授權：admins/{uid} 是管理員；users/{uid}.approved 決定老師能否使用
let watch=[],isOn=false;
function setAccess(ok){
  el("app").hidden=el("bar").hidden=!ok;el("wait").hidden=ok;
  if(ok&&!isOn){S.recs=[];list();loadAll().catch(fail)}
  if(!ok&&isOn){stop();leaveExam();localStorage.removeItem("omr")}
  isOn=ok;
}
function showUsers(q){
  el("users").replaceChildren(...q.docs.map(d=>{
    const u=d.data(),row=document.createElement("p"),b=document.createElement("button");
    row.textContent=`${u.name}（${u.email}）${u.approved?"已授權":"待審核"} `;
    b.textContent=u.approved?"停權":"授權";
    b.onclick=()=>F.updateDoc(d.ref,{approved:!u.approved}).catch(fail);
    row.append(b);return row;
  }));
}
onAuthStateChanged(auth,async u=>{
  watch.forEach(f=>f());watch=[];uid=u?.uid||null;
  el("gate").hidden=!!u;el("admin").hidden=true;
  if(!u){el("app").hidden=el("bar").hidden=el("wait").hidden=true;return}
  el("who").textContent=el("me").textContent=u.displayName||u.email;
  try{
    if((await F.getDoc(F.doc(db,"admins",uid))).exists()){
      el("admin").hidden=false;setAccess(true);
      watch.push(F.onSnapshot(F.collection(db,"users"),showUsers,fail));return;
    }
    const mine=F.doc(db,"users",uid);
    if(!(await F.getDoc(mine)).exists())await F.setDoc(mine,{email:u.email,name:u.displayName||"",approved:false});
    watch.push(F.onSnapshot(mine,d=>setAccess(d.data()?.approved===true),()=>setAccess(false)));
  }catch(e){fail(e)}
});

// 自動儲存：試卷設定或答案一有變動，稍候即寫入雲端（依老師、試卷分開存）
const note=document.createElement("p"),timers={};
note.setAttribute("role","status");el("quick").closest("label").before(note);
const say=t=>note.textContent=t;
say("請先選擇或新增試卷，答案才會儲存。");
el("saveExam").hidden=true;
const redraw=refresh;
refresh=()=>{
  redraw();
  if(!exam){say("尚未選擇試卷，目前的答案不會儲存到雲端。");return}
  const id=exam.id,value=settings(),x=data.exams.find(e=>e.id===id);
  if(!x||Object.keys(value).every(k=>JSON.stringify(value[k])===JSON.stringify(x[k])))return;
  Object.assign(x,value);say("儲存中…");
  clearTimeout(timers[id]);
  const target=ref("exams",id);
  timers[id]=setTimeout(()=>F.updateDoc(target,value)
    .then(()=>say("已自動儲存"))
    .catch(e=>say("儲存失敗（"+(e.code||e.message)+"），請重新整理後確認答案。")),800);
};
el("exam").addEventListener("change",()=>{el("quick").value="";say(exam?"已載入，修改會自動儲存。":"請先選擇或新增試卷，答案才會儲存。")});

// 刪除目前試卷在雲端的全部成績
el("clear").textContent="刪除本試卷成績";
el("clear").onclick=async()=>{
  if(!exam)return alert("請先選擇試卷。");
  const {id,title}=exam,btn=el("clear");
  btn.disabled=true;
  try{
    const docs=(await F.getDocs(col("exams",id,"results"))).docs;
    if(!docs.length)alert("這份試卷沒有成績。");
    else if(confirm(`確定要永久刪除「${title}」的 ${docs.length} 筆成績嗎？刪除後無法復原。`)){
      for(let i=0;i<docs.length;i+=400){const b=F.writeBatch(db);docs.slice(i,i+400).forEach(d=>b.delete(d.ref));await b.commit()}
      clearLast();
      alert("已刪除。");
    }
  }catch(e){fail(e)}
  btn.disabled=false;
};

// 清掉最後一次掃描的照片與成績；刪除成績或切換班級、科目、試卷時使用
function clearLast(){
  el("result").replaceChildren();
  const v=el("view");v.getContext("2d").clearRect(0,0,v.width,v.height);v.hidden=true;
}
["cls","sub","exam"].forEach(i=>el(i).addEventListener("change",clearLast));

// 刪除試卷：連同這份試卷的全部成績
const delBtn=document.createElement("button");
delBtn.textContent="刪除試卷";delBtn.style.cssText="color:var(--bad);border-color:var(--bad)";
el("saveExam").after(delBtn);
delBtn.onclick=async()=>{
  if(!exam)return alert("請先選擇要刪除的試卷。");
  const {id,title}=exam;delBtn.disabled=true;
  try{
    const docs=(await F.getDocs(col("exams",id,"results"))).docs;
    if(confirm(`確定要永久刪除試卷「${title}」嗎？\n標準答案和 ${docs.length} 筆成績會一併刪除，無法復原。`)){
      clearTimeout(timers[id]);leaveExam();clearLast();
      for(let i=0;i<docs.length;i+=400){const b=F.writeBatch(db);docs.slice(i,i+400).forEach(d=>b.delete(d.ref));await b.commit()}
      await F.deleteDoc(ref("exams",id));
      el("exam").value="";await loadAll();
      el("quick").value="";say("試卷已刪除。請選擇或新增試卷。");
    }
  }catch(e){fail(e)}
  delBtn.disabled=false;
};

// 刪除班級或科目：底下的試卷和成績一併刪除
async function removeDocs(refs){
  for(let i=0;i<refs.length;i+=400){const b=F.writeBatch(db);refs.slice(i,i+400).forEach(r=>b.delete(r));await b.commit()}
}
function deleteGroup(kind,selectId,field,label){
  const btn=document.createElement("button");
  btn.textContent="刪除"+label;btn.style.cssText="color:var(--bad);border-color:var(--bad)";
  delBtn.before(btn);
  btn.onclick=async()=>{
    const id=el(selectId).value,item=data[kind].find(x=>x.id===id);
    if(!item)return alert(`請先選擇要刪除的${label}。`);
    btn.disabled=true;
    try{
      const exams=(await F.getDocs(col("exams"))).docs.filter(d=>d.data()[field]===id);
      const results=[];
      for(const x of exams)results.push(...(await F.getDocs(col("exams",x.id,"results"))).docs.map(d=>d.ref));
      const extra=kind==="classes"?"、學生名單":"";
      if(confirm(`確定要永久刪除${label}「${item.name}」嗎？\n${exams.length} 份試卷、${results.length} 筆成績${extra}會一併刪除，無法復原。`)){
        exams.forEach(x=>clearTimeout(timers[x.id]));leaveExam();clearLast();
        await removeDocs([...results,...exams.map(d=>d.ref),ref(kind,id)]);
        el(selectId).value="";el("exam").value="";el("quick").value="";el("names").value="";
        await loadAll();say(label+"已刪除。");
      }
    }catch(e){fail(e)}
    btn.disabled=false;
  };
}
deleteGroup("classes","cls","classId","班級");
deleteGroup("subjects","sub","subjectId","科目");

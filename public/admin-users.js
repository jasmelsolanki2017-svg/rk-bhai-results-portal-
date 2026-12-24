const $=s=>document.querySelector(s);
function setDefaultDemoPlayDate(){
 const input=$("#demoPlayDateFilter");if(!input||input.value)return;
 const parts=new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Kolkata",year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(new Date());
 const p=Object.fromEntries(parts.map(x=>[x.type,x.value]));
 input.value=p.year+"-"+p.month+"-"+p.day;
}
async function api(url,opts={}){const r=await fetch(url,{credentials:"same-origin",...opts,headers:{...(opts.body?{"Content-Type":"application/json"}:{}),...(opts.headers||{})}});const d=await r.json().catch(()=>({}));if(!r.ok){const error=new Error(d.error||"Request failed");error.status=r.status;throw error;}return d;}
function esc(v){return String(v??"").replace(/[&<>"]/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]));}
function show(on){$("#loginBox").hidden=on;$("#managePanel").hidden=!on;}
function applyDemoPage(){
 const page=new URLSearchParams(location.search).get("demoPage")||({"/admin-demo-all-users.html":"all","/admin-demo-plays.html":"plays","/admin-demo-ledger.html":"ledger","/admin-demo-approval.html":"approval"}[location.pathname]||"home");
 const sections={all:["demoAllUsers"],plays:["demoNotOkPanel"],ledger:["demoLedgerPanel"],approval:["demoAllUsers"]};
 const titles={all:"👥 All Demo Users",plays:"🛑 Demo Plays / Not OK",ledger:"📅 User-wise हिसाब",approval:"✅ Demo User Approval & Wallet"};
 const allowed=sections[page];
 if(!allowed)return;
 for(const id of ["demoAllUsers","demoNotOkPanel","demoLedgerPanel"]){const el=document.getElementById(id);if(el)el.hidden=!allowed.includes(id);}
 $("#userManagementTitle").textContent=titles[page];
 $("#userManagementDescription").textContent="Demo User Management · "+titles[page];
 document.title="👑 Satta king 👑 | "+titles[page];
}
function showUserTab(tab){
 const demo=tab==="demo";
 if(location.hash!==(demo?"#demo-users":"#superusers")) history.replaceState(null,"",demo?"#demo-users":"#superusers");
 $("#userManagementTitle").textContent=demo?"🎮 Demo User Management":"👑 Super User Management";
 $("#userManagementDescription").textContent=demo?"Demo Game users, उनकी Plays, Points और Calendar हिसाब manage करें।":"Superuser / Portal accounts, access duration और city assignments manage करें।";
 document.title="👑 Satta king 👑 | "+(demo?"Demo User Management":"Super User Management");
 $("#portalUsersPanel").hidden=demo;
 $("#portalCityPanel").hidden=demo;
 $("#demoUsersPanel").hidden=!demo;
 $("#demoQuickMenu").hidden=!demo;
}
$("#loadDemoLedger").addEventListener("click",loadDemoLedger);


$("#loadDemoPlays").addEventListener("click",loadDemoPlays);
async function loadDemoPlays(){
 const msg=$("#demoPlaysMsg"),out=$("#demoPlaysList"),status=$("#demoPlayStatusFilter")?.value||"PENDING",userId=$("#demoPlayUserFilter")?.value||"",date=$("#demoPlayDateFilter")?.value||"";
 if(!date){msg.textContent="पहले तारीख चुनें।";return;}
 msg.textContent="Plays लोड हो रही हैं…";out.innerHTML="";
 try{
  const d=await api("/api/admin/demo-plays?status="+encodeURIComponent(status)+"&date="+encodeURIComponent(date));
  const allPlays=d.plays||[],plays=userId?allPlays.filter(p=>String(p.playerId?._id||"")===String(userId)):allPlays;
  const userLabel=userId?($("#demoPlayUserFilter")?.selectedOptions[0]?.textContent||"चुना हुआ User"):"सभी Demo Users";
  msg.textContent=date+" · "+userLabel+" · कुल "+plays.length+" Groups";
  const cards=plays.map(p=>{
   const items=Array.isArray(p.selections)&&p.selections.length?p.selections:[p],total=items.reduce((sum,x)=>sum+Number(x.points||0),0);
   const resultPairs=new Set((String(p.result||"").match(/\d{2}/g)||[]));
   const stakeGroups=new Map();items.forEach(x=>{const isLine=x.playType==="LINE",value=isLine?"Line "+x.lineDigit:String(x.number||"").padStart(2,"0"),points=Number(x.points||0),key=String(points);if(!stakeGroups.has(key))stakeGroups.set(key,[]);const hit=!isLine&&resultPairs.has(value);stakeGroups.get(key).push(hit?'<span class="demo-result-hit" title="Published Result में आया नंबर">'+esc(value)+'</span>':esc(value));});
   const details=[...stakeGroups.entries()].map(([points,labels])=>labels.join(", ")+" — "+money(points)+" Points").join(" · ");
   return {time:new Date(p.createdAt).getTime(),html:'<article class="admin-row"><div class="admin-row-info"><b>'+esc(p.playerId?.name||"Deleted User")+' · '+esc(p.playerId?.mobile||"")+'</b><p><span class="demo-play-market">'+esc(p.market)+'</span><span class="demo-play-separator"> · </span>'+esc(p.playDate)+' · '+details+' · '+(p.result?'Result: <strong>'+esc(p.result)+'</strong> · ':'')+'कुल '+money(total)+' Points · <strong>'+esc(p.status)+'</strong> · Admin: <strong>'+(p.adminReviewStatus==="OK"?"OK · Accepted":p.adminReviewStatus==="NOT OK"?"NOT OK · Rejected":"Pending")+'</strong> · '+items.length+' नंबर/लाइन · एक Group</p></div><div class="actions">'+(p.status==="PENDING"&&p.adminReviewStatus!=="OK"?'<button type="button" data-playok="'+esc(p._id)+'">OK · स्वीकार करें</button>':'')+(p.status==="PENDING"&&!p.resolvedAt&&!p.settlementAudit?.outcome&&!items.some(x=>["WIN","NO MATCH","SETTLED","LOST"].includes(String(x.status||"").toUpperCase()))?'<button type="button" class="danger" data-playnotok="'+esc(p._id)+'">Not OK · पूरे Group के Points वापस करें</button>':'')+(p.status==="WIN"&&p.settlementReversal?.status!=="COMPLETE"&&String(p.playDate||"")===currentIndiaDate()?'<button type="button" class="danger" data-playundo="'+esc(p._id)+'">Undo गलत Settlement</button>':'')+'</div></article>'};
  }).sort((a,b)=>b.time-a.time);
  msg.textContent=date+" · "+userLabel+" · "+plays.length+" Groups";
  out.innerHTML=cards.length?cards.map(x=>x.html).join(""):'<p class="muted">कोई Play नहीं मिली।</p>';
 }catch(e){msg.textContent=e.message;}
}

function currentIndiaDate(){return new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Kolkata",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date());}
function currentIndiaMonth(){return new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Kolkata",year:"numeric",month:"2-digit"}).format(new Date());}
function money(v){return Number(v||0).toLocaleString("en-IN",{maximumFractionDigits:1});}
function renderLedgerPlayGroup(play){
  const selections=Array.isArray(play.selections)&&play.selections.length?play.selections:[play];
  const groups=new Map();
  for(const item of selections){
   const type=item.playType==="LINE"?"LINE":"NUMBER";
   const value=type==="LINE"?String(item.lineDigit??""):String(item.number??"").padStart(2,"0");
   const points=Number(item.points||0),status=String(item.status||play.status||"PENDING");
   const key=[type,points,status].join("|");
   if(!groups.has(key))groups.set(key,{type,points,status,values:[]});
   groups.get(key).values.push(value);
  }
  return [...groups.values()].map(group=>{
   const values=group.values.sort((a,b)=>group.type==="NUMBER"?Number(a)-Number(b):a.localeCompare(b,"en",{numeric:true}));
   let labels=[];
   if(group.type==="NUMBER"){
    const nums=values.map(Number);let start=nums[0],prev=nums[0];
    for(let i=1;i<=nums.length;i++){const current=nums[i];if(current===prev+1){prev=current;continue;}labels.push(start===prev?String(start).padStart(2,"0"):String(start).padStart(2,"0")+"–"+String(prev).padStart(2,"0"));start=current;prev=current;}
   }else labels=values;
   const label=group.type==="LINE"?"Line "+labels.join(", "):"Number "+labels.join(", ");
   const each=group.type==="NUMBER"?"प्रत्येक":"";
   return esc(label)+" · "+money(group.points)+" Points "+each+" · "+esc(group.status);
  }).join("<br>");
}
async function loadDemoLedger(){
 const userId=$("#demoLedgerUser").value,month=$("#demoLedgerMonth").value,msg=$("#demoLedgerMsg"),out=$("#demoLedgerResult");
 if(!userId||!month){msg.textContent="पहले Demo User और महीना चुनें।";return;}
 msg.textContent="हिसाब लोड हो रहा है…";out.innerHTML="";
 try{
  const d=await api("/api/admin/demo-players/"+encodeURIComponent(userId)+"/ledger?month="+encodeURIComponent(month));
  msg.textContent=d.player.name+" · "+month+" · कुल लगाए "+money(d.totals.staked)+" Points · Return "+money(d.totals.returned)+" Points · Net "+(d.totals.net>=0?"+":"")+money(d.totals.net)+" Points";
  out.innerHTML=d.markets.length?d.markets.map(m=> '<section class="admin-box" style="margin-top:12px"><h3>'+esc(m.market)+'</h3><p class="muted">कुल Play: '+m.totals.plays+' · जीत: '+m.totals.wins+' · हार: '+m.totals.losses+' · Pending: '+m.totals.pending+' · लगाए: '+money(m.totals.staked)+' · Return: '+money(m.totals.returned)+' · Net: '+(m.totals.net>=0?"+":"")+money(m.totals.net)+'</p><div style="overflow-x:auto"><table style="width:100%;border-collapse:collapse;min-width:650px"><thead><tr><th style="text-align:left;padding:8px">तारीख</th><th style="text-align:left;padding:8px">Number / Line और Points</th><th style="text-align:right;padding:8px">Play</th><th style="text-align:right;padding:8px">जीत / हार / Pending</th><th style="text-align:right;padding:8px">लगाए Points</th><th style="text-align:right;padding:8px">Return</th><th style="text-align:right;padding:8px">Net</th></tr></thead><tbody>'+m.days.map(day=> '<tr><td style="padding:8px">'+esc(day.date)+'</td><td style="padding:8px">'+(day.details||[]).map(p=>renderLedgerPlayGroup(p)).join("<br><br>")+'</td><td style="text-align:right;padding:8px">'+day.plays+'</td><td style="text-align:right;padding:8px">'+day.wins+' / '+day.losses+' / '+day.pending+'</td><td style="text-align:right;padding:8px">'+money(day.staked)+'</td><td style="text-align:right;padding:8px">'+money(day.returned)+'</td><td style="text-align:right;padding:8px">'+(day.net>=0?"+":"")+money(day.net)+'</td></tr>').join("")+'</tbody></table></div></section>').join(""):'<p class="muted">इस महीने इस User की कोई Play नहीं मिली।</p>';
  if(d.walletTransactions.length)out.innerHTML+= '<section class="admin-box" style="margin-top:12px"><h3>Wallet Transactions</h3>'+d.walletTransactions.map(t=> '<p style="padding:7px 0;border-bottom:1px solid #ddd">'+esc(t.date)+' · '+esc(String(t.reason||"—").replace(/^Demo Play\s*·\s*/i,""))+' · <b>'+(t.type==="CREDIT"?"+":"-")+money(t.amount)+'</b></p>').join("")+'</section>';
 }catch(e){msg.textContent=e.message;}
}
function indiaToday(){return new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Kolkata",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date());}
async function refreshDemoAutoApproval(){
 const button=$("#demoAutoApprovalToggle"),msg=$("#demoAutoApprovalMsg");
 if(!button)return;
 try{
  const data=await api("/api/admin/demo-auto-approval");
  button.dataset.enabled=String(data.enabled===true);
  button.textContent=data.enabled===true?"🟢 Auto Approval ON · बंद करें":"⚪ Auto Approval OFF · चालू करें";
  button.setAttribute("aria-pressed",String(data.enabled===true));
  if(msg)msg.textContent=data.enabled===true?"Auto Approval चालू है: पुराने Pending Plays OK और नई Plays 5 सेकंड बाद OK होंगी।":"Auto Approval बंद है: नई Plays पहले की तरह Admin के Manual OK का इंतजार करेंगी।";
 }catch(error){if(msg)msg.textContent="Approval Mode लोड नहीं हुआ: "+error.message;}
}
async function refreshDemoManagement(){
 const state=window.demoUsersPageState||{page:1,search:"",status:"ALL"};
 const params=new URLSearchParams({page:String(state.page||1),search:String(state.search||""),status:String(state.status||"ALL")});
 const data=await api("/api/admin/demo-players?"+params.toString());
 const demoPlayers=data.items||[];
 const requests=$("#demoPlayerRequests");
 if(requests)requests.innerHTML=demoPlayers.map(p=>'<details class="admin-row" style="display:block;padding:0;overflow:hidden;margin:8px 0"><summary style="display:flex;align-items:center;justify-content:space-between;gap:12px;cursor:pointer;list-style:none;padding:10px 14px;font-weight:700;min-height:0"><span>'+esc(p.name)+' · '+esc(p.mobile)+'</span><span aria-hidden="true" style="font-size:18px;color:#f1d58a">▼</span></summary><div class="admin-row-info" style="display:block;padding:0 14px 12px"><p>Email: '+esc(p.email||"—")+' · Registration: '+esc(new Date(p.createdAt).toLocaleString("hi-IN"))+' · Status: '+esc(p.status)+' · Wallet: <strong>'+Number(p.walletPoints||0).toLocaleString("en-IN")+' Points</strong></p><div class="demo-rate-fields" style="display:flex!important;flex-direction:row!important;flex-wrap:nowrap!important;align-items:flex-start;gap:8px;width:100%;margin:8px 0"><label style="display:block!important;flex:1 1 0!important;min-width:0!important;width:50%;font-size:11px;color:#f1d58a">Number Rate<input type="number" min="0.01" max="100000" step="0.01" inputmode="decimal" id="demo-number-rate-'+p._id+'" value="'+Number(p.numberRate??97)+'" style="display:block;width:100%;min-width:0;max-width:100%;box-sizing:border-box;padding:7px;border-radius:7px;margin-top:3px"></label><label style="display:block!important;flex:1 1 0!important;min-width:0!important;width:50%;font-size:11px;color:#f1d58a">Line Rate<input type="number" min="0.01" max="100000" step="0.01" inputmode="decimal" id="demo-line-rate-'+p._id+'" value="'+Number(p.lineRate??9.7)+'" style="display:block;width:100%;min-width:0;max-width:100%;box-sizing:border-box;padding:7px;border-radius:7px;margin-top:3px"></label></div><button type="button" data-demorates="'+p._id+'" style="display:block;width:100%;margin:0 0 8px">💾 Rate सेव करें</button><div style="margin:10px 0;padding:10px;border:1px solid #6d552d;border-radius:9px;background:#100e0a"><label for="demo-city-permissions-'+p._id+'" style="display:block;color:#f1d58a;font-weight:800;font-size:12px;margin-bottom:6px">🏙️ Superuser City Permission</label><select multiple id="demo-city-permissions-'+p._id+'" style="display:block;width:100%;min-height:88px;box-sizing:border-box;background:#090909;color:#fff;border:1px solid #70552a;border-radius:8px;padding:7px">'+(data.superCities||[]).map(c=>'<option value="'+esc(c)+'"'+((p.allowedSuperCities||[]).some(v=>String(v).toLowerCase()===String(c).toLowerCase())?' selected':'')+'>'+esc(c)+'</option>').join("")+'</select><small style="display:block;color:#bdb29b;margin:5px 0">केवल चुनी हुई Superuser City में यह User Play कर सकेगा। Main City की अनुमति अपने-आप रहेगी।</small><button type="button" data-democitypermissions="'+p._id+'" style="width:100%">🔐 Permission सेव करें</button></div><div class="actions"><a href="/admin-demo-user-view.html?id='+encodeURIComponent(p._id)+'" style="display:inline-block;padding:9px 12px;border-radius:8px;text-decoration:none;background:#59451d;color:#fff0c2">👁️ खाता देखें</a><input type="number" min="1" max="1000000" step="1" inputmode="numeric" placeholder="Points जोड़ें" id="demo-points-'+p._id+'" style="width:125px;padding:8px;border-radius:8px"><button type="button" data-demopoints="'+p._id+'">➕ Wallet में Points डालें</button><input type="number" min="1" max="1000000" step="1" inputmode="numeric" placeholder="Points काटें" id="demo-deduct-points-'+p._id+'" style="width:125px;padding:8px;border-radius:8px"><label for="demo-deduct-note-'+p._id+'" style="display:block;width:100%;font-size:13px;font-weight:700;color:#f1d58a;margin-top:8px">📝 कटौती का कारण लिखें</label><input type="text" maxlength="200" aria-label="Points काटने का कारण / Note" placeholder="जैसे: गलत Play, नियम उल्लंघन..." id="demo-deduct-note-'+p._id+'" style="display:block;width:min(100%,280px);box-sizing:border-box;padding:10px;border-radius:8px;margin:6px 0 10px"><button type="button" class="danger" data-demodeduct="'+p._id+'">➖ Points काटें</button></div><div class="actions" style="padding:0 16px 16px">'+(p.status!=="approved"?'<button type="button" data-demoplayer="'+p._id+'" data-demostatus="approved">Approve</button>':'')+ (p.status==="pending"?'<button type="button" data-demoplayer="'+p._id+'" data-demostatus="rejected">Reject</button>':'')+(p.status!=="disabled"?'<button type="button" class="danger" data-demoplayer="'+p._id+'" data-demostatus="disabled">Disable</button>':'<button type="button" data-demoplayer="'+p._id+'" data-demostatus="approved">Enable</button>')+'<button type="button" class="danger" data-demodelete="'+p._id+'">🗑️ Delete</button></div></div></details>').join("")||'<p class="muted">'+(data.total?"इस Search / Filter में कोई User नहीं मिला।":"अभी कोई Demo registration नहीं है।")+'</p>';
 const playUserSelect=$("#demoPlayUserFilter");
 const ledgerSelect=$("#demoLedgerUser");
 const needsOptions=[playUserSelect,ledgerSelect].some(el=>el&&!el.closest("[hidden]"));
 if(needsOptions){
  if(!window.demoPlayerOptionsCache)window.demoPlayerOptionsCache=await api("/api/admin/demo-players/options");
  const options=window.demoPlayerOptionsCache||[];
  const playerOptions=options.map(p=>'<option value="'+esc(p._id)+'">'+esc(p.name)+' · '+esc(p.mobile)+'</option>').join("");
  if(playUserSelect){
   const selectedPlayUser=playUserSelect.value;
   playUserSelect.innerHTML='<option value="">सभी Demo Users</option>'+playerOptions;
   if(options.some(p=>p._id===selectedPlayUser))playUserSelect.value=selectedPlayUser;
  }
  if(ledgerSelect){
   const selectedLedgerUser=ledgerSelect.value;
   ledgerSelect.innerHTML='<option value="">Demo User चुनें</option>'+playerOptions;
   if(options.some(p=>p._id===selectedLedgerUser))ledgerSelect.value=selectedLedgerUser;
  }
 }
 const ledgerMonth=$("#demoLedgerMonth");
 if(ledgerMonth&&!ledgerMonth.value)ledgerMonth.value=currentIndiaMonth();
 const playDate=$("#demoPlayDateFilter");
 if(playDate&&!playDate.value)playDate.value=currentIndiaDate();
 state.page=data.page||1;
 window.demoUsersPageState=state;
 if(typeof window.updateDemoUsersPager==="function")window.updateDemoUsersPager(data);
 await refreshDemoAutoApproval();
}
async function refresh(){
 const demoContext=location.pathname.startsWith("/admin-demo-")||location.hash==="#demo-users";
 if(demoContext)return refreshDemoManagement();
 return refreshPortalManagement();
}
async function refreshPortalManagement(){
 const users=await api("/api/admin/users");
 await loadAssignableChartCities();
 $("#usersList").innerHTML=users.map((u,i)=>'<article class="user-manage-card"><div class="user-card-head"><div class="user-identity"><span class="user-number">USER '+(i+1)+'</span><h3>'+esc(u.name||"नाम उपलब्ध नहीं")+'</h3><span class="username-tag">@'+esc(u.username)+'</span></div><span class="account-status '+(u.active?"is-active":"is-disabled")+'">'+(u.active?"ACTIVE":"DISABLED")+'</span></div><div class="user-details-grid"><div><small>मोबाइल नंबर</small><b>'+esc(u.mobile||"—")+'</b></div><div><small>Email ID</small><b>'+esc(u.email||"—")+'</b></div><div><small>अंतिम तारीख</small><b>'+(u.expiresAt?esc(new Date(u.expiresAt).toLocaleDateString("en-IN")):"तय नहीं")+'</b></div><div><small>शहर</small><b>'+((u.cities&&u.cities.length)?u.cities.map(c=>esc(c.name)+" ("+esc(c.status)+")").join(", "):"अभी नहीं")+'</b></div></div><div class="expiry-controls"><div class="expiry-field"><label for="days-'+u._id+'">कितने अतिरिक्त दिन बढ़ाने हैं?</label><input id="days-'+u._id+'" type="text" inputmode="numeric" pattern="[0-9]{1,4}" maxlength="4" autocomplete="off" placeholder="जैसे 30" data-days="'+u._id+'"><button type="button" data-setdays="'+u._id+'">दिन बढ़ाएँ</button></div><div class="expiry-field"><label for="date-'+u._id+'">किस तारीख तक चालू रखना है?</label><input id="date-'+u._id+'" type="date" min="'+indiaToday()+'" data-date="'+u._id+'"><button type="button" data-setdate="'+u._id+'">तारीख लागू करें</button></div><div class="actions"><button type="button" data-reset="'+u._id+'">Reset Password</button><button type="button" data-toggle="'+u._id+'" data-active="'+u.active+'">'+(u.active?"Disable":"Enable")+'</button><button type="button" class="danger" data-delete="'+u._id+'">Delete</button></div></div></article>').join("")||'<p class="muted">कोई User नहीं है।</p>';
 renderAssignmentOptions(users);
 const cities=await api("/api/admin/cities");
 $("#cityRequests").innerHTML='<article class="admin-row"><div class="admin-row-info"><b>Chart की पुरानी City / Market Assign करें</b><p>Chart में पहले से मौजूद किसी भी City का नाम और किसी भी active User का Username डालें। पुराने Results उसी User को मिलेंगे।</p></div><div class="actions"><button type="button" data-assignanychartcity>City Assign करें</button></div></article>'+cities.map(c=>'<article class="admin-row"><div class="admin-row-info"><b>'+esc(c.cityName)+'</b><p>User: '+esc(c.username)+' · समय: '+esc(c.expectedTime||"नहीं दिया")+' IST · '+esc(c.status)+'</p></div><div class="actions">'+(c.status==="pending"?'<button type="button" data-city="'+c._id+'" data-status="approved">Approve</button>':'')+'<button type="button" data-editcity="'+c._id+'" data-name="'+esc(c.cityName)+'">Name Edit</button><button type="button" data-returncity="'+c._id+'">Send Back</button><button type="button" data-hidecity="'+c._id+'">'+(c.status==="hidden"?"Unhide":"Hide")+'</button><button type="button" class="danger" data-deletecity="'+c._id+'">Remove</button></div></article>').join("")||'<p class="muted">कोई शहर नहीं है।</p>';
}
let assignableChartCities=[];
function renderAssignmentOptions(users){
 const citySelect=$("#assignCitySelect"),userSelect=$("#assignUserSelect"),button=$("#assignSelectedCity");
 if(!citySelect||!userSelect||!button)return;
 const previous=citySelect.value;
 citySelect.innerHTML='<option value="">City / Market चुनें</option>';
 assignableChartCities.forEach(name=>{const o=document.createElement("option");o.value=name;o.textContent=name;citySelect.appendChild(o);});
 if(assignableChartCities.includes(previous))citySelect.value=previous;
 const chosen=citySelect.value;
 userSelect.innerHTML='<option value="">User चुनें</option>';
 if(chosen){
  users.filter(u=>u.active).sort((a,b)=>String(a.name||"").localeCompare(String(b.name||""),"hi")).forEach(u=>{const o=document.createElement("option");o.value=u.username;o.textContent=(u.name||u.username)+" (@"+u.username+")";userSelect.appendChild(o);});
  userSelect.disabled=false;
 }else userSelect.disabled=true;
 button.disabled=!(chosen&&userSelect.value);
}
async function loadAssignableChartCities(){
 const rows=await api("/api/admin/results");
 assignableChartCities=[...new Set(rows.map(r=>String(r.title||"").trim()).filter(Boolean))].sort((a,b)=>a.localeCompare(b,"hi"));
}
$("#assignCitySelect").addEventListener("change",async()=>{
 const users=await api("/api/admin/users");
 renderAssignmentOptions(users);
 $("#assignCityMsg").textContent=$("#assignCitySelect").value?"अब इस City के लिए User चुनें।":"";
});
$("#assignUserSelect").addEventListener("change",()=>{$("#assignSelectedCity").disabled=!($("#assignCitySelect").value&&$("#assignUserSelect").value);});
$("#assignSelectedCity").addEventListener("click",async()=>{
 const cityName=$("#assignCitySelect").value,username=$("#assignUserSelect").value,msg=$("#assignCityMsg");
 if(!cityName||!username)return;
 if(!confirm(cityName+" के पुराने Chart Results "+username+" को assign करें?"))return;
 const button=$("#assignSelectedCity");button.disabled=true;msg.textContent="City assign हो रही है…";
 try{
  const result=await api("/api/admin/chart-city/assign-any",{method:"POST",body:JSON.stringify({cityName,username})});
  msg.textContent=result.cityName+" अब "+result.name+" (@"+result.username+") को assign हो गई। पुराने Results: "+result.movedResults;
  await refresh();
 }catch(err){msg.textContent=err.message;button.disabled=false;}
});
$("#loginForm").addEventListener("submit",async e=>{e.preventDefault();try{const f=new FormData(e.target);await api("/api/admin/login",{method:"POST",body:JSON.stringify({username:f.get("username"),password:f.get("password")})});show(true);clearManagementLoadNotice();try{await refresh();}catch(err){show(true);showManagementLoadNotice(err);}}catch(err){$("#loginMsg").textContent=err.message;}});
$("#createUserForm").addEventListener("submit",async e=>{e.preventDefault();const f=new FormData(e.target);try{await api("/api/admin/users",{method:"POST",body:JSON.stringify({name:f.get("name"),username:f.get("username"),mobile:f.get("mobile"),email:f.get("email"),expiresInDays:Number(f.get("expiresInDays"))})});e.target.reset();$("#userMsg").textContent="User बन गया। चुनी गई अवधि के बाद account अपने आप बंद हो जाएगा। Login Password: userlogin (पहली Login पर बदलना जरूरी)।";await refresh();}catch(err){$("#userMsg").textContent=err.message;}});
document.addEventListener("click",async e=>{
 const autoApprovalToggle=e.target.closest("#demoAutoApprovalToggle");
 const settleAll=e.target.closest("#settleAllDemoPlays");
 const playUndo=e.target.closest("[data-playundo]"),playOk=e.target.closest("[data-playok]"),playNotOk=e.target.closest("[data-playnotok]"),playNotOkGroup=e.target.closest("[data-playnotok-group]"),demoRates=e.target.closest("[data-demorates]"),demoPoints=e.target.closest("[data-demopoints]"),demoDeduct=e.target.closest("[data-demodeduct]"),demoPlayer=e.target.closest("[data-demoplayer]"),demoDelete=e.target.closest("[data-demodelete]"),demoCityPermissions=e.target.closest("[data-democitypermissions]"),assignany=e.target.closest("[data-assignanychartcity]"),city=e.target.closest("[data-city]"),editcity=e.target.closest("[data-editcity]"),returncity=e.target.closest("[data-returncity]"),hidecity=e.target.closest("[data-hidecity]"),deletecity=e.target.closest("[data-deletecity]"),toggle=e.target.closest("[data-toggle]"),del=e.target.closest("[data-delete]"),reset=e.target.closest("[data-reset]"),setdays=e.target.closest("[data-setdays]"),setdate=e.target.closest("[data-setdate]");
 if(!autoApprovalToggle&&!settleAll&&!playUndo&&!playOk&&!playNotOk&&!playNotOkGroup&&!demoRates&&!demoPoints&&!demoDeduct&&!demoPlayer&&!demoDelete&&!demoCityPermissions&&!assignany&&!city&&!editcity&&!returncity&&!hidecity&&!deletecity&&!toggle&&!del&&!reset&&!setdays&&!setdate)return;
 try{
  if(autoApprovalToggle){
   const enabled=autoApprovalToggle.dataset.enabled!=="true";
   if(enabled&&!confirm("Auto Approval चालू करें? सभी पुराने Pending Plays तुरंत OK होंगे और नई Plays 5 सेकंड बाद OK होंगी।"))return;
   autoApprovalToggle.disabled=true;
   try{
    const result=await api("/api/admin/demo-auto-approval",{method:"PATCH",body:JSON.stringify({enabled})});
    alert(result.message||(enabled?"Auto Approval चालू हो गया।":"Auto Approval बंद हो गया।"));
    await refreshDemoAutoApproval();
   }finally{autoApprovalToggle.disabled=false;}
  }
  if(settleAll){
   if(!confirm("सभी Demo Users की Pending Plays को उपलब्ध प्रकाशित Results से मिलाकर Wallet हिसाब Settle करना है? जिन Market/तारीख का Result प्रकाशित नहीं है, वे Pending रहेंगी।"))return;
   const msg=$("#settleAllDemoMsg");settleAll.disabled=true;if(msg)msg.textContent="सभी Users की Pending Plays का मिलान हो रहा है… कृपया प्रतीक्षा करें।";
   try{
    const result=await api("/api/admin/demo-plays/settle-all",{method:"POST",body:JSON.stringify({})});
    if(msg)msg.textContent="पूरा: "+result.settled+" Plays Settle · जीत "+result.wins+" · No Match "+result.losses+" · Result नहीं मिला "+result.unmatched+" · Error "+result.failed+"।";
    alert((result.message||"Settlement पूरा हुआ।")+"\nSettle: "+result.settled+" | Win: "+result.wins+" | No Match: "+result.losses+"\nResult नहीं मिला: "+result.unmatched+" | Error: "+result.failed);
    await loadDemoPlays();await refreshDemoManagement();
   }catch(error){if(msg)msg.textContent="Settlement पूरा नहीं हुआ: "+error.message;throw error;}
   finally{settleAll.disabled=false;}
  }
  if(playUndo){
   const detail=playUndo.closest(".admin-row")?.querySelector(".admin-row-info p")?.textContent||"";
   if(!confirm("इस settled Play का credited winning reward Wallet से वापस घटाकर Play को Pending करना है?\n\n"+detail+"\n\nOriginal Settlement और Ledger audit सुरक्षित रहेंगे।"))return;
   playUndo.disabled=true;
   try{const result=await api("/api/admin/demo-plays/"+encodeURIComponent(playUndo.dataset.playundo)+"/undo-settlement",{method:"POST",body:JSON.stringify({})});alert(result.message+"\n"+(result.player?.name||"User")+" · वापस घटाए: "+money(result.reversed)+" · नया Balance: "+money(result.player?.walletPoints));await loadDemoPlays();await refreshDemoManagement();}
   finally{playUndo.disabled=false;}
  }
  if(playOk){if(!confirm("इस Demo Play Group को OK करके User को Accepted दिखाना है? Result Settlement प्रकाशित Result आने पर सामान्य रूप से होगा।"))return;const result=await api("/api/admin/demo-plays/"+encodeURIComponent(playOk.dataset.playok)+"/ok",{method:"POST",body:JSON.stringify({})});alert("Play OK हो गई। "+(result.player?.name||"User")+" को Accepted स्थिति दिखाई देगी।");await loadDemoPlays();}
  if(playNotOk){if(!confirm("इस Play को Not OK करके "+(playNotOk.closest(".admin-row")?.querySelector(".admin-row-info p")?.textContent||"") +" के Points वापस User के Wallet में जोड़ने हैं?"))return;const result=await api("/api/admin/demo-plays/"+encodeURIComponent(playNotOk.dataset.playnotok)+"/not-ok",{method:"POST",body:JSON.stringify({})});alert(result.player.name+" की Play Not OK हुई। "+money(result.refunded)+" Points वापस Wallet में जोड़ दिए गए। नया Balance: "+money(result.player.walletPoints));await loadDemoPlays();}
  if(demoCityPermissions){const id=demoCityPermissions.dataset.democitypermissions,field=document.getElementById("demo-city-permissions-"+id),allowedSuperCities=[...field.selectedOptions].map(o=>o.value);const result=await api("/api/admin/demo-players/"+encodeURIComponent(id)+"/city-permissions",{method:"PATCH",body:JSON.stringify({allowedSuperCities})});alert("City Permission सेव हो गई। "+(result.player.allowedSuperCities.length?result.player.allowedSuperCities.join(", "):"कोई Superuser City अनुमति नहीं है।"));}
  if(demoRates){const id=demoRates.dataset.demorates,numberRate=Number(document.getElementById("demo-number-rate-"+id)?.value),lineRate=Number(document.getElementById("demo-line-rate-"+id)?.value);if(!Number.isFinite(numberRate)||numberRate<0.01||numberRate>100000||Math.abs(Math.round(numberRate*100)/100-numberRate)>1e-8)throw new Error("Number Rate 0.01 से 100000 तक, अधिकतम 2 दशमलव में रखें।");if(!Number.isFinite(lineRate)||lineRate<0.01||lineRate>100000||Math.abs(Math.round(lineRate*100)/100-lineRate)>1e-8)throw new Error("Line Rate 0.01 से 100000 तक, अधिकतम 2 दशमलव में रखें।");const result=await api("/api/admin/demo-players/"+id+"/rates",{method:"PATCH",body:JSON.stringify({numberRate,lineRate})});alert(result.player.name+" का Rate सेव हो गया। Number: "+numberRate+"x · Line: "+lineRate+"x");}
  if(demoPoints){const id=demoPoints.dataset.demopoints,field=document.getElementById("demo-points-"+id),points=Number(field?.value);if(!Number.isSafeInteger(points)||points<1||points>1000000)throw new Error("1 से 10,00,000 तक पूरे Points लिखें।");const result=await api("/api/admin/demo-players/"+id+"/points",{method:"POST",body:JSON.stringify({points})});alert(result.player.name+" के Wallet में "+points.toLocaleString("en-IN")+" Points जोड़ दिए गए। नया Balance: "+Number(result.player.walletPoints).toLocaleString("en-IN"));}if(demoDeduct){const id=demoDeduct.dataset.demodeduct,field=document.getElementById("demo-deduct-points-"+id),noteField=document.getElementById("demo-deduct-note-"+id),points=Number(field?.value),note=String(noteField?.value||"").trim();if(!Number.isSafeInteger(points)||points<1||points>1000000)throw new Error("1 से 10,00,000 तक पूरे Points लिखें।");if(!note)throw new Error("Points काटने का कारण / Note लिखें।");if(!confirm("इस User के Wallet से "+points.toLocaleString("en-IN")+" Points काटने हैं? कारण: "+note))return;const result=await api("/api/admin/demo-players/"+id+"/points",{method:"POST",body:JSON.stringify({points:-points,note})});alert(result.player.name+" के Wallet से "+points.toLocaleString("en-IN")+" Points काट दिए गए। नया Balance: "+Number(result.player.walletPoints).toLocaleString("en-IN"));field.value="";noteField.value="";}
  if(demoPlayer){const status=demoPlayer.dataset.demostatus;if(!confirm("इस Demo account का status "+status+" करना है?"))return;await api("/api/admin/demo-players/"+demoPlayer.dataset.demoplayer,{method:"PATCH",body:JSON.stringify({status})});}
  if(demoDelete){if(!confirm("इस Demo User को हमेशा के लिए हटाएँ? उसका Wallet और पूरा Play History भी delete हो जाएगा। यह वापस नहीं आएगा।"))return;await api("/api/admin/demo-players/"+demoDelete.dataset.demodelete,{method:"DELETE"});alert("Demo User और उसका Play History delete हो गया।");}
  if(setdays){const id=setdays.dataset.setdays,v=document.getElementById("days-"+id).value.trim();if(!/^\d{1,4}$/.test(v)||Number(v)<1||Number(v)>3650)throw new Error("1 से 3650 तक दिन लिखें।");const result=await api("/api/admin/users/"+id,{method:"PATCH",body:JSON.stringify({extendByDays:Number(v)})});alert("यूज़र की मौजूदा अवधि में "+v+" दिन बढ़ा दिए गए। नई अंतिम तारीख: "+new Date(result.expiresAt).toLocaleString("hi-IN"));document.getElementById("days-"+id).value="";}
  if(setdate){const id=setdate.dataset.setdate,v=document.getElementById("date-"+id).value;if(!v)throw new Error("पहले तारीख चुनें।");const expiry=new Date(v+"T23:59:59+05:30");if(Number.isNaN(expiry.getTime())||expiry<=new Date())throw new Error("आज के बाद की तारीख चुनें।");await api("/api/admin/users/"+id,{method:"PATCH",body:JSON.stringify({expiresAt:expiry.toISOString()})});alert("यूज़र की अंतिम तारीख सेट हो गई।");}
  if(reset){if(!confirm("इस User का password userlogin पर reset करें? अगली Login पर बदलना जरूरी होगा।"))return;await api("/api/admin/users/"+reset.dataset.reset,{method:"PATCH",body:JSON.stringify({resetPassword:true})});}
  if(assignany){const cityName=prompt("Chart में पहले से मौजूद City/Market का नाम बिल्कुल वैसा ही लिखें:");if(cityName===null)return;const identifier=prompt("जिस User को देना है उसका पूरा नाम या Username लिखें:");if(identifier===null)return;if(!confirm(cityName+" के पुराने Chart Results "+identifier+" को assign करें? कोई नया Chart result नहीं बनेगा।"))return;const result=await api("/api/admin/chart-city/assign-any",{method:"POST",body:JSON.stringify({cityName,username:identifier})});alert(result.cityName+" अब "+result.name+" (@"+result.username+") को assign है। पुराने Results मिलान: "+result.matchedResults+"; अपडेट: "+result.movedResults);}
  if(city)await api("/api/admin/cities/"+city.dataset.city,{method:"PATCH",body:JSON.stringify({status:city.dataset.status})});
  if(editcity){const cityName=prompt("शहर का नया नाम लिखें:",editcity.dataset.name);if(cityName===null)return;await api("/api/admin/cities/"+editcity.dataset.editcity,{method:"PATCH",body:JSON.stringify({cityName})});}
  if(returncity){if(!confirm("शहर User के पास वापस भेजें? User नाम edit करके दोबारा approval भेज सकेगा।"))return;await api("/api/admin/cities/"+returncity.dataset.returncity,{method:"PATCH",body:JSON.stringify({status:"returned"})});}
  if(hidecity)await api("/api/admin/cities/"+hidecity.dataset.hidecity,{method:"PATCH",body:JSON.stringify({status:hidecity.textContent.trim()==="Unhide"?"approved":"hidden"})});
  if(deletecity){if(!confirm("शहर हटाएँ? इससे उसके पुराने public records भी hide हो जाएंगे।"))return;await api("/api/admin/cities/"+deletecity.dataset.deletecity,{method:"DELETE"});}
  if(toggle)await api("/api/admin/users/"+toggle.dataset.toggle,{method:"PATCH",body:JSON.stringify(toggle.dataset.active==="true"?{active:false}:{active:true,clearExpiry:true})});
  if(del){if(!confirm("इस User को हटाएँ?"))return;await api("/api/admin/users/"+del.dataset.delete,{method:"DELETE"});}
  await refresh();
 }catch(err){alert(err.message);}
});
function clearManagementLoadNotice(){const notice=$("#managementLoadNotice");if(notice)notice.remove();}
function showManagementLoadNotice(error){let notice=$("#managementLoadNotice");if(!notice){notice=document.createElement("div");notice.id="managementLoadNotice";notice.className="admin-box";notice.style.marginBottom="14px";const panel=$("#managePanel");panel.insertBefore(notice,panel.firstChild);}const message=error?.message|| (error?.status===503?"Server/Database अभी अस्थायी रूप से उपलब्ध नहीं है। आपका Login सुरक्षित है—थोड़ी देर बाद Retry करें.":(error?.status>=500?"Server में अस्थायी समस्या है। आपका Login सुरक्षित है—Retry करें.":"नेटवर्क कनेक्शन में समस्या है। आपका Login सुरक्षित है—Retry करें."));notice.innerHTML="<strong>⚠️ User Management लोड नहीं हुआ</strong><p>"+esc(message)+"</p><button type=\"button\" id=\"retryManagementLoad\">🔄 Retry करें</button>";$("#retryManagementLoad").onclick=async()=>{notice.querySelector("button").disabled=true;try{await refresh();clearManagementLoadNotice();}catch(err){showManagementLoadNotice(err);}};}
(async()=>{const isDemoPage=location.pathname.startsWith("/admin-demo-")||location.hash==="#demo-users";const isDemoPlaysPage=location.pathname==="/admin-demo-plays.html";setDefaultDemoPlayDate();showUserTab(isDemoPage?"demo":"portal");applyDemoPage();try{await api("/api/admin/session");show(true);try{await refresh();clearManagementLoadNotice();}catch(err){show(true);showManagementLoadNotice(err);}if(isDemoPlaysPage)await loadDemoPlays();}catch(err){if(err.status===401){show(false);$("#loginMsg").textContent=err.message||"Login required";}else{show(true);showManagementLoadNotice(err);}}})();
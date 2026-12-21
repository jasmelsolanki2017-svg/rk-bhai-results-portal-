const $=s=>document.querySelector(s);
async function userApi(url,opts={}){
 const response=await fetch(url,{credentials:"same-origin",...opts,headers:{...(opts.body?{"Content-Type":"application/json"}:{}),...(opts.headers||{})}});
 const data=await response.json().catch(()=>({}));
 if(!response.ok)throw new Error(data.error||"Request failed");
 return data;
}

async function loadUserTopResults(){
 const box=$("#userTopResultCards");if(!box)return;
 try{
  const [rows,cities]=await Promise.all([userApi("/api/results?recent=2"),userApi("/api/public/cities")]);
  const today=new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Kolkata",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date());
  const start=new Date(today+"T00:00:00.000Z"),yesterday=new Date(start.getTime()-86400000).toISOString().slice(0,10);
  const byCity=new Map();
  rows.filter(r=>r.published!==false&&!r.deleted).forEach(r=>{const day=new Date(r.resultDate).toISOString().slice(0,10);if(day!==today&&day!==yesterday)return;if(!byCity.has(r.title))byCity.set(r.title,{today:null,yesterday:null});const slot=byCity.get(r.title);if(day===today)slot.today=r;else slot.yesterday=r;});
  const visible=[...new Set([...cities.map(c=>c.cityName),...byCity.keys()])].sort((a,b)=>a.localeCompare(b,"hi"));
  if(!visible.length){box.innerHTML='<p class="muted">अभी कोई प्रकाशित रिजल्ट नहीं है।</p>';return;}
  const fixed={"disawar":"05:00 AM","desawar":"05:00 AM","faridabad":"06:20 PM","ghaziabad":"10:05 PM","gali":"12:05 AM","delhi bazar":"03:15 PM","shri ganesh":"04:45 PM","shree ganesh":"04:45 PM"};
  box.innerHTML=visible.map(city=>{
   const result=byCity.get(city)||{},now=result.today,prev=result.yesterday,info=cities.find(c=>c.cityName===city)||{};
   const time=info.expectedTime||info.resultTime||info.time||fixed[city.trim().toLowerCase()]||"";
   const indiaHour=Number(new Intl.DateTimeFormat("en-GB",{timeZone:"Asia/Kolkata",hour:"2-digit",hourCycle:"h23"}).format(new Date()));
   const isGali=city.trim().toLowerCase()==="gali";
   const displayNow=now||(isGali&&indiaHour<12?prev:null);
   const value=displayNow?String(displayNow.resultText):"WAIT";
   const date=displayNow?new Date(displayNow.resultDate).toLocaleDateString("en-IN",{day:"2-digit",month:"short",year:"numeric",timeZone:"Asia/Kolkata"}):"";
   const shareDate=displayNow?new Date(displayNow.resultDate).toLocaleDateString("en-GB",{day:"2-digit",month:"short",year:"numeric",timeZone:"UTC"}).replace(/ /g,"-"):"";
   const message="💓 *"+city.toUpperCase()+"*💓\n*👇𝐋𝐢𝐯𝐞 𝐑𝐞𝐬𝐮𝐥𝐭👇*\n    ____\n    *✅((  "+value+"  ))✅*\n\n*https://jasmelsolanki2017-svg.github.io/rk-bhai-results-portal-/*\n*𝐃𝐚𝐭𝐞 :"+shareDate+"*";
   return '<article class="top-result-card"><h3>'+userEsc(city)+'</h3><p class="top-result-time">'+(time?'( '+userEsc(time)+' )':'&nbsp;')+'</p><div class="top-result-values"><span class="top-previous">'+(prev?userEsc(prev.resultText):"XX")+'</span><span class="top-result-arrow">➡️</span><span class="top-current-wrap">'+(displayNow?'<span class="new-result-badge">NEW</span>':'')+'<span class="top-current'+(displayNow?' result-blink':'')+'">'+userEsc(value)+'</span></span></div><a class="dashboard-whatsapp-share" '+(displayNow?'href="https://wa.me/?text='+encodeURIComponent(message)+'" target="_blank" rel="noopener"':'aria-disabled="true"')+'>WhatsApp पर शेयर करें</a></article>';
  }).join("");
 }catch(error){box.innerHTML='<p class="muted">रिजल्ट लोड नहीं हो पाए: '+userEsc(error.message)+'</p>';}
}

function showUser(on){$("#userLogin").hidden=on;$("#userContent").hidden=!on;$("#passwordChangeBox").hidden=true;}
function showExpiryWarning(expiresAt){
 const popup=$("#expiryWarning"),banner=$("#expiryStatusBanner");
 const bannerText=$("#expiryStatusText"),bannerDate=$("#expiryStatusDate");
 if(window.userExpiryTimer)clearInterval(window.userExpiryTimer);
 if(!expiresAt){
  if(popup)popup.hidden=true;
  if(banner){banner.hidden=false;bannerText.textContent="Admin ने अभी account की expiry date तय नहीं की है।";bannerDate.textContent="";}
  return;
 }
 const end=new Date(expiresAt);
 if(Number.isNaN(end.getTime())){
  if(popup)popup.hidden=true;
  if(banner){banner.hidden=false;bannerText.textContent="Account की अवधि की जानकारी उपलब्ध नहीं है।";bannerDate.textContent="";}
  return;
 }
 const update=()=>{
  const ms=end.getTime()-Date.now();
  const dateText="बंद होने की तारीख: "+end.toLocaleString("hi-IN",{dateStyle:"medium",timeStyle:"short"})+" (IST)";
  if(ms<=0){
   const msg="आपके account की अवधि समाप्त हो गई है।";
   if($("#expiryRemaining"))$("#expiryRemaining").textContent=msg;
   if($("#expiryDate"))$("#expiryDate").textContent="अब Admin से दोबारा अवधि बढ़वाएँ।";
   if(bannerText)bannerText.textContent=msg+" Admin से अवधि बढ़वाएँ।";
   if(bannerDate)bannerDate.textContent=dateText;
   return;
  }
  const days=Math.floor(ms/86400000),hours=Math.floor(ms%86400000/3600000),minutes=Math.floor(ms%3600000/60000),seconds=Math.floor(ms%60000/1000);
  const remaining=days+" दिन "+hours+" घंटे "+minutes+" मिनट "+seconds+" सेकंड बाकी";
  if($("#expiryRemaining"))$("#expiryRemaining").textContent=remaining;
  if($("#expiryDate"))$("#expiryDate").textContent=dateText;
  if(bannerText)bannerText.textContent=remaining+" — account अपने आप बंद हो जाएगा।";
  if(bannerDate)bannerDate.textContent=dateText;
 };
 update();
 if(banner)banner.hidden=false;
 if(popup)popup.hidden=false;
 window.userExpiryTimer=setInterval(update,1000);
}
$("#expiryClose")?.addEventListener("click",()=>{$("#expiryWarning").hidden=true;});
function showPasswordChange(on){$("#userLogin").hidden=true;$("#userContent").hidden=true;$("#passwordChangeBox").hidden=!on;}
$("#userLoginForm").addEventListener("submit",async e=>{
 e.preventDefault();$("#userMessage").textContent="Login हो रहा है…";
 try{const f=new FormData(e.target);const data=await userApi("/api/user/login",{method:"POST",body:JSON.stringify({username:f.get("username"),password:f.get("password")})});$("#userName").textContent=data.name||data.username;if(data.mustChangePassword){showPasswordChange(true);$("#passwordChangeMessage").textContent="Default password बदलना जरूरी है।";}else{showUser(true);showExpiryWarning(data.expiresAt);await loadMyCity();await loadUserTopResults();if(window.loadResults)loadResults();if(window.loadMonth)loadMonth();}$("#userMessage").textContent="";}
 catch(err){$("#userMessage").textContent=err.message;}
});
async function logoutUser(){try{await fetch("/api/user/logout",{method:"POST",credentials:"same-origin"});}catch{}showPasswordChange(false);showUser(false);$("#userLoginForm").reset();}
$("#userLogout").addEventListener("click",logoutUser);
$("#forcedLogout").addEventListener("click",logoutUser);
(async()=>{const checking=$("#sessionChecking");let data;try{data=await userApi("/api/user/session");}catch{if(checking)checking.hidden=true;showUser(false);return;}if(checking)checking.hidden=true;$("#userName").textContent=data.username;if(data.mustChangePassword){showPasswordChange(true);$("#passwordChangeMessage").textContent="पहले default password बदलें।";}else{showUser(true);showExpiryWarning(data.expiresAt);try{await loadMyCity();await loadUserTopResults();if(window.loadResults)await loadResults();if(window.loadMonth)await loadMonth();}catch(err){$("#cityStatus").textContent=err.message||"शहर की जानकारी लोड नहीं हो पाई।";}}})();

async function loadMyCity(){
 const city=await userApi("/api/user/city");
 const form=$("#cityForm"),status=$("#cityStatus"),box=$("#userRecordBox");
 const recordsPanel=$("#myRecordsPanel");
 if(!city){status.textContent="आपने अभी शहर नहीं बनाया है। एक ही शहर भेज सकते हैं; Admin approval जरूरी है।";form.hidden=false;box.hidden=true;if(recordsPanel)recordsPanel.hidden=true;return;}
 form.hidden=true;
 status.innerHTML="शहर: "+userEsc(city.cityName)+" · स्थिति: "+({pending:"Approval pending",approved:"Approved",rejected:"Rejected",returned:"Admin ने वापस भेजा — नाम edit करें",hidden:"Admin ने hide किया"}[city.status]||city.status)+"<br>परिणाम का समय: "+(city.expectedTime||"समय नहीं दिया गया")+" IST";
 if(city.status==="returned") status.innerHTML+='<form id="cityRenameForm" class="inline-time-form"><label>शहर का नाम सुधारें</label><input name="cityName" minlength="2" maxlength="60" required value="'+userEsc(city.cityName)+'"><label>परिणाम का समय</label><input name="expectedTime" type="time" required value="'+userEsc(city.expectedTime||"")+'"><button type="submit">दोबारा Approval भेजें</button></form>';
 if(city.status==="approved") status.innerHTML+='<form id="cityTimeForm" class="inline-time-form"><label>परिणाम आने का समय बदलें (IST)</label><input name="expectedTime" type="time" required value="'+userEsc(city.expectedTime||"")+'"><button type="submit">समय अपडेट करें</button></form>';
 const hasApprovedCity=city.status==="approved";
 window.assignedSuperUserCity=String(city.cityName||"").trim();
 const reportBox=$("#chandigarhPointsReport"),reportMenu=$("#chandigarhReportMenu");
 if(reportBox)reportBox.hidden=!hasApprovedCity;
 const refundPanel=$("#cityGameplayRefund"),refundMenu=$("#cityGameplayRefundMenu");if(refundPanel)refundPanel.hidden=!hasApprovedCity;if(refundMenu)refundMenu.hidden=!hasApprovedCity;
 if(reportMenu){reportMenu.hidden=!hasApprovedCity;reportMenu.textContent="📊 "+window.assignedSuperUserCity+" Points हिसाब";}const collectionMenu=$("#numberWiseCollectionMenu");if(collectionMenu)collectionMenu.hidden=!hasApprovedCity;
 if(reportBox){const heading=reportBox.querySelector("h2");if(heading)heading.textContent="📊 "+window.assignedSuperUserCity+" · Number-Wise Points";}
 if(hasApprovedCity){await loadChandigarhPointsReport();await loadCityGameplayRefunds();startCityGameplayPolling();}
 box.hidden=city.status!=="approved";
 if(recordsPanel)recordsPanel.hidden=city.status!=="approved";
 if(city.status==="approved") await loadMyRecords();
}
function userMonthKey(value){
 const d=new Date(value);return Number.isNaN(d.getTime())?"unknown":d.getUTCFullYear()+"-"+String(d.getUTCMonth()+1).padStart(2,"0");
}
function userMonthLabel(key){
 if(key==="unknown")return "तारीख उपलब्ध नहीं";
 const [year,month]=key.split("-").map(Number);
 return new Date(Date.UTC(year,month-1,1)).toLocaleDateString("hi-IN",{month:"long",year:"numeric",timeZone:"UTC"});
}
function currentUserMonthKey(){
 const parts=new Intl.DateTimeFormat("en",{timeZone:"Asia/Kolkata",year:"numeric",month:"2-digit"}).formatToParts(new Date());
 return parts.find(x=>x.type==="year").value+"-"+parts.find(x=>x.type==="month").value;
}
let selectedMyRecordsMonth=currentUserMonthKey();
function shiftUserMonth(key,amount){
 const [year,month]=key.split("-").map(Number),d=new Date(Date.UTC(year,month-1+amount,1));
 return d.getUTCFullYear()+"-"+String(d.getUTCMonth()+1).padStart(2,"0");
}
$("#myRecordsPrev").addEventListener("click",()=>{selectedMyRecordsMonth=shiftUserMonth(selectedMyRecordsMonth,-1);loadMyRecords().catch(err=>{$("#myRecordsByMonth").textContent=err.message;});});
$("#myRecordsNext").addEventListener("click",()=>{const next=shiftUserMonth(selectedMyRecordsMonth,1);if(next<=currentUserMonthKey()){selectedMyRecordsMonth=next;loadMyRecords().catch(err=>{$("#myRecordsByMonth").textContent=err.message;});}});
async function loadMyRecords(){
 const rows=await userApi("/api/user/results");
 const groups=new Map();
 rows.forEach(row=>{const key=userMonthKey(row.resultDate);if(!groups.has(key))groups.set(key,[]);groups.get(key).push(row);});
 const list=$("#myRecordsByMonth"),label=$("#myRecordsMonthLabel"),prev=$("#myRecordsPrev"),next=$("#myRecordsNext");
 if(!groups.has(selectedMyRecordsMonth)&&groups.size===1&&groups.has("unknown"))selectedMyRecordsMonth="unknown";
 prev.disabled=selectedMyRecordsMonth==="unknown";
 next.disabled=selectedMyRecordsMonth==="unknown"||selectedMyRecordsMonth>=currentUserMonthKey();
 const monthRows=(groups.get(selectedMyRecordsMonth)||[]).slice().sort((a,b)=>new Date(a.resultDate)-new Date(b.resultDate));
 label.textContent=userMonthLabel(selectedMyRecordsMonth)+" के रिकॉर्ड ("+monthRows.length+")";
 const firstHalf=monthRows.filter(r=>{const d=new Date(r.resultDate);return !Number.isNaN(d.getTime())&&d.getUTCDate()<=16;});
 const secondHalf=monthRows.filter(r=>{const d=new Date(r.resultDate);return !Number.isNaN(d.getTime())&&d.getUTCDate()>=17;});
 const renderRows=(items,empty)=>items.length?items.map(r=>{
  const d=new Date(r.resultDate),day=Number.isNaN(d.getTime())?"—":d.getUTCDate();
  return '<article class="my-record-item" role="button" tabindex="0" aria-label="दिन '+day+' का परिणाम edit करें" data-my-edit="'+userEsc(r._id)+'" style="cursor:pointer"><div class="my-record-day">'+day+'</div><div class="my-record-info"><b>'+userEsc(r.resultText)+'</b><span aria-hidden="true">✎ Edit</span></div></article>';
 }).join(""):'<p class="muted my-record-empty">'+empty+'</p>';
 list.innerHTML='<section class="my-record-half"><h3>1–16 तारीख <span>('+firstHalf.length+')</span></h3>'+renderRows(firstHalf,"इस हिस्से में कोई रिकॉर्ड नहीं")+'</section><section class="my-record-half"><h3>17–महीने का आखिरी दिन <span>('+secondHalf.length+')</span></h3>'+renderRows(secondHalf,"इस हिस्से में कोई रिकॉर्ड नहीं")+'</section>';
}

function indiaTodayKey(){return new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Kolkata",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date());}
async function loadChandigarhPointsReport(){
 const dateInput=$("#chandigarhReportDate"),status=$("#chandigarhReportStatus"),rows=$("#chandigarhReportRows"),summary=$("#chandigarhReportSummary");
 if(!dateInput||!status||!rows||!summary)return;
 if(!dateInput.value)dateInput.value=indiaTodayKey();
 status.textContent="हिसाब लोड हो रहा है…";rows.innerHTML="";summary.innerHTML="";
 try{
  const data=await userApi("/api/user/city-number-report?date="+encodeURIComponent(dateInput.value));
  const totalPoints=Number(data.totals?.points||0);
  const reportRows=Array.isArray(data.numbers)?data.numbers:[];
  summary.innerHTML='<p><b>कुल '+userEsc(data.market||window.assignedSuperUserCity||"City")+' Points:</b> '+totalPoints.toLocaleString("en-IN")+'</p>';
  if(!reportRows.length){rows.innerHTML='<p class="muted">इस तारीख को कोई '+(userEsc(data.market||window.assignedSuperUserCity||"City"))+' Play नहीं मिली।</p>';status.textContent=(data.market||window.assignedSuperUserCity||"City")+" का हिसाब · "+data.date+" · केवल देखने के लिए";return;}
  const numberRows=reportRows.filter(x=>String(x.playType||"").toUpperCase()==="NUMBER");
  const numberPoints=new Map(numberRows.map(x=>[String(x.number??"").padStart(2,"0"),Number(x.totalPoints||0)]));
  const numberGrid=Array.from({length:10},(_,row)=>'<tr>'+Array.from({length:10},(_,col)=>{
   const number=String(row*10+col).padStart(2,"0"),points=numberPoints.get(number)||0;
   return '<td class="city-number-cell"><span>'+number+'</span><b>'+points.toLocaleString("en-IN",{maximumFractionDigits:2})+'</b></td>';
  }).join("")+'</tr>').join("");
  const numberTotal=numberRows.reduce((sum,x)=>sum+Number(x.totalPoints||0),0);
  rows.innerHTML='<section class="city-number-points-table"><h3>🔢 नंबर के अनुसार लगे Points</h3><p class="muted">00 से 99 तक हर नंबर पर लगे कुल Points। जिन नंबरों पर कोई Play नहीं लगी, वहाँ 0 दिखेगा।</p><div style="overflow-x:auto"><table class="data-table city-number-grid" style="width:100%;min-width:320px;border-collapse:separate;border-spacing:4px"><tbody>'+numberGrid+'</tbody></table></div><p class="city-number-total"><b>00–99 पर कुल लगे Points: '+numberTotal.toLocaleString("en-IN",{maximumFractionDigits:2})+'</b></p></section>'+
  '<style>.city-number-grid td{padding:7px 3px;text-align:center;border:1px solid var(--border,#777);border-radius:7px;min-width:27px}.city-number-cell span{display:block;font-size:12px;color:var(--muted,#888)}.city-number-cell b{display:block;font-size:13px;overflow-wrap:anywhere}.city-number-total{margin:10px 0;padding:10px;border-radius:8px;background:var(--surface-2,rgba(128,128,128,.1))}</style>'+
  '<section class="chandigarh-number-calculator" style="margin-top:16px;padding:14px;border:1px solid var(--border,#777);border-radius:12px"><h3 style="margin-top:0">🧮 नंबर डालकर फायदा / नुकसान देखें</h3><label for="chandigarhCalcNumber">2 अंकों का नंबर भरें</label><input id="chandigarhCalcNumber" type="text" inputmode="numeric" maxlength="2" pattern="[0-9]{2}" placeholder="जैसे 56" autocomplete="off"><p class="muted" style="font-size:13px">नंबर भरते ही Number और उसकी आखिरी अंक वाली Line का हिसाब अपने आप निकलेगा।</p><div id="chandigarhCalcResult" aria-live="polite"><p>अभी नंबर नहीं भरा है।</p></div></section>';
  const calcInput=$("#chandigarhCalcNumber"),calcResult=$("#chandigarhCalcResult");
  const formatPoints=value=>Number(value||0).toLocaleString("en-IN",{maximumFractionDigits:2});
  const scenarios=Array.isArray(data.scenarioResults)?data.scenarioResults:[];
  if(scenarios.length){
   const ranked=[...scenarios].sort((a,b)=>Number(b.cityProfitLoss)-Number(a.cityProfitLoss));
   const best=ranked[0],worst=ranked[ranked.length-1];
   const scenarioBoxes=[scenarios.slice(0,34),scenarios.slice(34,67),scenarios.slice(67,100)].map((group,index)=>{
    const start=String(index===0?0:index===1?34:67).padStart(2,"0");
    const end=String(index===0?33:index===1?66:99).padStart(2,"0");
    const items=group.map(x=>{const v=Number(x.cityProfitLoss||0),sign=v>0?"+":v<0?"−":"";return '<div class="scenario-number-item"><b>'+userEsc(x.number)+'</b><strong style="color:'+(v>0?"#16803c":v<0?"#d13b35":"inherit")+'">'+sign+formatPoints(Math.abs(v))+'</strong></div>';}).join("");
    return '<div class="scenario-number-box"><h4>'+start+'–'+end+'</h4><div class="scenario-number-list">'+items+'</div></div>';
   }).join("");
   rows.insertAdjacentHTML("beforeend", '<section class="scenario-number-section"><h3>📊 00–99 सभी नंबरों का फायदा / नुकसान</h3><p class="muted scenario-number-note">हर नंबर आने पर City का अनुमानित फायदा (+) या नुकसान (−)। Settled Plays का वास्तविक हिसाब शामिल है। Refund Plays शामिल नहीं हैं।</p><p class="scenario-number-highlights"><b>सबसे ज्यादा फायदा:</b> '+userEsc(best.number)+' · '+formatPoints(best.cityProfitLoss)+' Points<br><b>सबसे ज्यादा नुकसान:</b> '+userEsc(worst.number)+' · '+formatPoints(worst.cityProfitLoss)+' Points</p><div class="scenario-number-grid">'+scenarioBoxes+'</div></section>');
  }
  const calculate=()=>{
   const raw=String(calcInput.value||"").replace(/\D/g,"").slice(0,2);
   if(calcInput.value!==raw)calcInput.value=raw;
   if(raw.length!==2){calcResult.innerHTML='<p>पूरा 2 अंकों का नंबर भरें।</p>';return;}
   const lineDigit=raw.slice(-1);
   const numberRow=reportRows.find(x=>x.playType==="NUMBER"&&String(x.number||"")===raw);
   const lineRow=reportRows.find(x=>x.playType==="LINE"&&String(x.number||"")===lineDigit);
   const numberStake=Number(numberRow?.totalPoints||0),lineStake=Number(lineRow?.totalPoints||0);
   const numberReturn=Number(numberRow?.returnPoints||0),lineReturn=Number(lineRow?.returnPoints||0),totalReturn=numberReturn+lineReturn;
   const userRows=(Array.isArray(data.userBets)?data.userBets:[]).map(user=>{
    const bets=Array.isArray(user.bets)?user.bets:[];
    let projectedReturn=Number(user.settledReturn||0),numberPoints=0,linePoints=0;
    bets.forEach(bet=>{
     const state=String(bet.status||"").toUpperCase(),isLine=String(bet.playType||"").toUpperCase()==="LINE";
     const wins=isLine?Number(bet.lineDigit)===Number(lineDigit):String(bet.number||"").padStart(2,"0")===raw;
     if(isLine&&wins)linePoints+=Number(bet.points||0);
     if(!isLine&&wins)numberPoints+=Number(bet.points||0);
     if(state==="PENDING"&&wins)projectedReturn+=Number(bet.points||0)*Number(bet.rate||(isLine?9.7:97));
    });
    return {...user,numberPoints,linePoints,projectedReturn,userNet:projectedReturn-Number(user.totalPoints||0)};
   });
   const cityStake=userRows.reduce((sum,user)=>sum+Number(user.totalPoints||0),0);
   const cityReturn=userRows.reduce((sum,user)=>sum+Number(user.projectedReturn||0),0);
   const cityNet=cityStake-cityReturn,citySign=cityNet>0?"+":cityNet<0?"−":"",cityColor=cityNet>0?"#16803c":cityNet<0?"#d13b35":"inherit";
   const userTable=userRows.length?'<div style="overflow-x:auto;margin-top:12px"><h4 style="margin:8px 0">👥 सभी Users का कुल हिसाब</h4><table class="data-table" style="width:100%;border-collapse:collapse"><thead><tr><th>User</th><th>कुल लगाए</th><th>Number '+raw+'</th><th>Line '+lineDigit+'</th><th>संभावित Return</th><th>फायदा / नुकसान</th></tr></thead><tbody>'+userRows.map(user=>{const n=user.userNet,sgn=n>0?"+":n<0?"−":"";return '<tr><td>'+userEsc(user.playerName)+'</td><td>'+formatPoints(user.totalPoints)+'</td><td>'+formatPoints(user.numberPoints)+'</td><td>'+formatPoints(user.linePoints)+'</td><td>'+formatPoints(user.projectedReturn)+'</td><td style="color:'+(n>0?"#16803c":n<0?"#d13b35":"inherit")+'"><b>'+sgn+formatPoints(Math.abs(n))+'</b></td></tr>';}).join("")+'</tbody><tfoot><tr><th>City कुल</th><th>'+formatPoints(cityStake)+'</th><th>'+formatPoints(numberStake)+'</th><th>'+formatPoints(lineStake)+'</th><th>'+formatPoints(cityReturn)+'</th><th style="color:'+cityColor+'">'+citySign+formatPoints(Math.abs(cityNet))+'</th></tr></tfoot></table></div>':'<p class="muted">इस तारीख को कोई User Play नहीं मिली।</p>';
   calcResult.innerHTML='<div style="display:grid;gap:7px"><div>Number '+raw+' पर लगे: <b>'+formatPoints(numberStake)+' Points</b> · Return: <b>'+formatPoints(numberReturn)+'</b></div><div>Line '+lineDigit+' पर लगे: <b>'+formatPoints(lineStake)+' Points</b> · Return: <b>'+formatPoints(lineReturn)+'</b></div><div>कुल Return: <b>'+formatPoints(totalReturn)+' Points</b></div><div>City के कुल लगे Points: <b>'+formatPoints(cityStake)+' Points</b></div><div style="padding-top:8px;border-top:1px solid var(--border,#777);font-size:18px;color:'+cityColor+'"><b>City का फायदा / नुकसान: '+citySign+formatPoints(Math.abs(cityNet))+' Points</b></div>'+userTable+'</div>';
  };
  calcInput.addEventListener("input",calculate);
  status.textContent=(data.market||window.assignedSuperUserCity||"City")+" का हिसाब · "+data.date+" · केवल देखने के लिए";
 }catch(error){status.textContent=error.message;}
}
$("#chandigarhReportRefresh")?.addEventListener("click",loadChandigarhPointsReport);
$("#chandigarhReportDate")?.addEventListener("change",loadChandigarhPointsReport);

let cityGameplayKnownPlayIds=null;
let cityGameplayKnownDate="";
let cityGameplayNewPlayIds=new Set();
let cityGameplayPollingStarted=false;
async function loadCityGameplayRefunds(options={}){
 const silent=!!options.silent;
 const panel=$("#cityGameplayRefund"),dateInput=$("#cityGameplayDate"),status=$("#cityGameplayStatus"),rows=$("#cityGameplayRows");
 if(!panel||!dateInput||!status||!rows)return;
 if(!dateInput.value)dateInput.value=indiaTodayKey();
 const selectedDate=dateInput.value;
 if(!silent){status.textContent="आपकी City की Gameplay लोड हो रही हैं…";rows.innerHTML="";}
 try{
  const data=await userApi("/api/user/city-pending-plays?date="+encodeURIComponent(selectedDate));
  const plays=Array.isArray(data.plays)?data.plays:[];
  const currentIds=new Set(plays.map(p=>String(p._id||"")).filter(Boolean));
  if(cityGameplayKnownDate!==selectedDate){cityGameplayKnownDate=selectedDate;cityGameplayKnownPlayIds=currentIds;cityGameplayNewPlayIds=new Set();}
  else if(cityGameplayKnownPlayIds){
   currentIds.forEach(id=>{if(!cityGameplayKnownPlayIds.has(id))cityGameplayNewPlayIds.add(id);});
   cityGameplayKnownPlayIds=currentIds;
  }else cityGameplayKnownPlayIds=currentIds;
  if(!plays.length){status.textContent=data.market+" · "+data.date+" · 0 Gameplay";rows.innerHTML='<p class="muted">इस तारीख को आपकी City में कोई Gameplay नहीं मिली।</p>';return;}
  const groups=new Map();
  plays.forEach(play=>{
   const playerKey=String(play.playerId||play.playerName||"unknown");
   if(!groups.has(playerKey))groups.set(playerKey,{name:play.playerName||"Demo User",plays:[],points:0,newCount:0,pending:0,accepted:0,notOk:0});
   const group=groups.get(playerKey);
   group.plays.push(play);group.points+=Number(play.totalPoints??play.points??0);
   if(cityGameplayNewPlayIds.has(String(play._id||"")))group.newCount++;
   const state=String(play.status||"").toUpperCase(),reviewed=String(play.adminReviewStatus||"").toUpperCase()==="OK";
   if(state==="NOT OK")group.notOk++;
   else if(state==="PENDING"&&reviewed)group.accepted++;
   else if(state==="PENDING")group.pending++;
  });
  const totalNew=cityGameplayNewPlayIds.size;
  status.textContent=data.market+" · "+data.date+" · "+groups.size+" Users · "+plays.length+" Gameplay"+(totalNew?" · "+totalNew+" नई Play":"");
  // Keep expanded user accounting panels open across the 20-second auto-refresh.
  const expandedPlayerKeys=new Set([...rows.querySelectorAll("details[open][data-city-player]")].map(el=>el.dataset.cityPlayer));
  rows.innerHTML='<div style="display:grid;gap:10px">'+Array.from(groups.entries()).map(([playerKey,group])=>{
   const cards=group.plays.map(play=>{
    const selections=Array.isArray(play.selections)&&play.selections.length?play.selections:[play];
    const labels=selections.map(x=>String(x.playType||play.playType).toUpperCase()==="LINE"?"Line "+String(x.lineDigit??x.number??""):String(x.number||"")).filter(Boolean);
    const amount=Number(play.totalPoints??play.points??0),state=String(play.status||"").toUpperCase();
    // Group plays store the stake once for the whole group. Split it evenly
    // across selections unless an individual selection already has its own points.
    const selectionBreakdown=selections.map((item,index)=>{
     const line=String(item.playType||play.playType).toUpperCase()==="LINE";
     const label=line?"Line "+String(item.lineDigit??item.number??""):String(item.number||"");
     const explicit=Number(item.points);
     const stake=Number.isFinite(explicit)&&explicit>0?explicit:(selections.length>1?amount/selections.length:amount);
     return {label:label||("Entry "+(index+1)),points:stake};
    });
    const uniqueStakes=[...new Set(selectionBreakdown.map(item=>Number(item.points.toFixed(2))))];
    const sameStake=uniqueStakes.length===1;
    const compactHeading=Number(selections.length)+' entries'+(sameStake?' · '+uniqueStakes[0].toLocaleString("en-IN",{maximumFractionDigits:2})+' Points Each':'');
    const breakdownHtml='<div style="display:flex;gap:5px;flex-wrap:wrap;margin-top:5px">'+selectionBreakdown.map(item=>'<span style="display:inline-flex;align-items:center;padding:3px 6px;border-radius:6px;background:var(--surface-2,rgba(128,128,128,.12));font-size:12px"><b>'+userEsc(item.label)+'</b>'+(sameStake?'':' <span>· '+item.points.toLocaleString("en-IN",{maximumFractionDigits:2})+' Points</span>')+'</span>').join("")+'</div>';
    const reviewed=String(play.adminReviewStatus||"").toUpperCase()==="OK";
    const stateLabel=state==="PENDING"?(reviewed?"OK · Accepted":"Pending"):state==="NOT OK"?"Not OK · Refund":state==="REFUND_PROCESSING"?"Refund प्रक्रिया में":state==="WIN"?"Win":state==="NO MATCH"?"No Match":state;
    const action=state==="PENDING"?(reviewed?'<span style="color:#16803c;font-weight:700">✓ OK · Accepted</span>':'<div style="display:flex;gap:6px;flex-wrap:wrap"><button type="button" data-ok-play="'+userEsc(play._id)+'">OK</button><button type="button" data-not-ok-play="'+userEsc(play._id)+'" data-refund-amount="'+amount+'">Not OK · Refund</button></div>'):state==="REFUND_PROCESSING"?'<span class="muted">Refund प्रक्रिया में…</span>':state==="NOT OK"?'<span style="color:#16803c;font-weight:700">Refund: '+Number(play.refundedAmount??amount).toLocaleString("en-IN")+' Points</span>':'<span class="muted">—</span>';
    const fresh=cityGameplayNewPlayIds.has(String(play._id||""));
    return '<article style="border:1px solid var(--border,#66502b);border-radius:10px;padding:9px;display:flex;gap:10px;align-items:center;justify-content:space-between;flex-wrap:wrap"><div style="min-width:0;flex:1"><div class="muted" style="font-size:13px">'+userEsc(labels.join(", ")||"Gameplay")+' · '+compactHeading+' · '+userEsc(stateLabel)+(fresh?' · <b style="color:#b7791f">NEW</b>':'')+'</div><div><b>'+amount.toLocaleString("en-IN")+' Points कुल</b> · '+userEsc(play.market)+'</div>'+breakdownHtml+'</div>'+action+'</article>';
   }).join("");
   const freshBadge=group.newCount?'<span style="background:#b7791f;color:#fff;padding:2px 7px;border-radius:12px;font-size:11px;font-weight:700">NEW '+group.newCount+'</span>':'';
   const summary='<span style="font-size:12px;color:#b7791f">Pending '+group.pending+'</span><span style="font-size:12px;color:#16803c">OK '+group.accepted+'</span><span style="font-size:12px;color:#c34b4b">Not OK '+group.notOk+'</span>';
   return '<details data-city-player="'+userEsc(playerKey)+'" style="border:1px solid var(--border,#66502b);border-radius:12px;padding:0 10px"><summary style="cursor:pointer;list-style: disclosure-closed;padding:11px 2px"><span style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap"><b>'+userEsc(group.name)+'</b><span style="display:flex;gap:8px;align-items:center;flex-wrap:wrap">'+freshBadge+'<span class="muted" style="font-size:12px">'+group.plays.length+' Plays · '+group.points.toLocaleString("en-IN")+' Points</span></span></span><span style="display:flex;gap:12px;flex-wrap:wrap;padding-top:5px">'+summary+'</span></summary><div style="display:grid;gap:7px;padding:0 0 10px">'+cards+'</div></details>';
  }).join("")+'</div>';
  rows.querySelectorAll("details[data-city-player]").forEach(el=>{if(expandedPlayerKeys.has(el.dataset.cityPlayer))el.open=true;});
 }catch(error){if(!silent)status.textContent=error.message;}
}
function startCityGameplayPolling(){
 if(cityGameplayPollingStarted)return;
 cityGameplayPollingStarted=true;
 window.cityGameplayPollTimer=setInterval(()=>{
  if(!document.hidden&&!$("#userContent")?.hidden&&$("#cityGameplayRefund")&&!$("#cityGameplayRefund").hidden){
   loadCityGameplayRefunds({silent:true});
  }
 },20000);
}
$("#cityGameplayRefresh")?.addEventListener("click",loadCityGameplayRefunds);
$("#cityGameplayDate")?.addEventListener("change",loadCityGameplayRefunds);
$("#cityGameplayRows")?.addEventListener("click",async e=>{
 const okButton=e.target.closest("[data-ok-play]");
 if(okButton){
  const playId=okButton.dataset.okPlay;
  if(!confirm("इस Gameplay को OK / Accept करना है? इसके बाद Not OK और Refund का विकल्प हट जाएगा।"))return;
  okButton.disabled=true;okButton.textContent="OK हो रहा है…";
  try{
   await userApi("/api/user/demo-plays/"+encodeURIComponent(playId)+"/ok",{method:"POST",body:JSON.stringify({})});
   $("#cityGameplayStatus").textContent="Gameplay OK / Accept हो गई। अब Not OK या Refund नहीं किया जा सकता।";
   await loadCityGameplayRefunds();
  }catch(error){alert(error.message);okButton.disabled=false;okButton.textContent="OK";}
  return;
 }
 const button=e.target.closest("[data-not-ok-play]");if(!button)return;
 const playId=button.dataset.notOkPlay,amount=Number(button.dataset.refundAmount||0);
 if(!confirm("इस Gameplay को Not OK करके "+amount.toLocaleString("en-IN")+" Points Demo User को Refund करने हैं? यह कार्रवाई वापस नहीं होगी।"))return;
 button.disabled=true;button.textContent="Refund हो रहा है…";
 try{
  const result=await userApi("/api/user/demo-plays/"+encodeURIComponent(playId)+"/not-ok",{method:"POST",body:JSON.stringify({})});
  const refunded=Number(result.refunded||0);
  $("#cityGameplayStatus").textContent="Gameplay Not OK हो गई। Refund: "+refunded.toLocaleString("en-IN")+" Points.";
  await loadCityGameplayRefunds();
  await loadChandigarhPointsReport();
 }catch(error){alert(error.message);button.disabled=false;button.textContent="Not OK · Refund";}
});

function userEsc(v){return String(v??"").replace(/[&<>"]/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]));}
$("#cityForm").addEventListener("submit",async e=>{
 e.preventDefault();const cityName=new FormData(e.target).get("cityName");
 try{await userApi("/api/user/city",{method:"POST",body:JSON.stringify({cityName,expectedTime:new FormData(e.target).get("expectedTime")})});await loadMyCity();}
 catch(err){$("#cityStatus").textContent=err.message;}
});
function setUserRecordToday(){const field=$("#userRecordForm [name=\"resultDate\"]");if(field)field.value=new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Kolkata",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date());}
setUserRecordToday();
$("#userRecordForm [name=\"resultDate\"]")?.addEventListener("focus",e=>{if(!e.target.value)setUserRecordToday();});
$("#userRecordForm").addEventListener("submit",async e=>{
 e.preventDefault();const f=new FormData(e.target);
 try{await userApi("/api/user/results",{method:"POST",body:JSON.stringify({resultText:f.get("resultText"),resultDate:f.get("resultDate"),sourceUrl:f.get("sourceUrl")})});e.target.reset();setUserRecordToday();$("#recordMessage").textContent="रिकॉर्ड सेव हो गया।";await loadMyRecords();await loadUserTopResults();if(window.loadResults)loadResults();if(window.loadMonth)loadMonth();}
 catch(err){$("#recordMessage").textContent=err.message;}
});
async function editMyRecordItem(item){
 const id=item?.dataset.myEdit;if(!id)return;
 const next=prompt("नया परिणाम लिखें:");if(next===null)return;
 const date=prompt("तारीख YYYY-MM-DD (खाली छोड़ें तो तारीख नहीं बदलेगी):");
 const payload={resultText:next};if(date)payload.resultDate=date;
 try{await userApi("/api/user/results/"+id,{method:"PATCH",body:JSON.stringify(payload)});await loadMyRecords();if(window.loadResults)loadResults();if(window.loadMonth)loadMonth();}
 catch(err){alert(err.message);}
}
$("#myRecordsByMonth").addEventListener("click",e=>editMyRecordItem(e.target.closest("[data-my-edit]")));
$("#myRecordsByMonth").addEventListener("keydown",e=>{
 if((e.key==="Enter"||e.key===" ")&&e.target.matches("[data-my-edit]")){e.preventDefault();editMyRecordItem(e.target);}
});

document.addEventListener("submit",async e=>{
 if(e.target.id==="cityRenameForm"){e.preventDefault();const f=new FormData(e.target);try{await userApi("/api/user/city/name",{method:"PATCH",body:JSON.stringify({cityName:f.get("cityName"),expectedTime:f.get("expectedTime")})});await loadMyCity();}catch(err){alert(err.message);}return;}
 if(e.target.id!=="cityTimeForm")return;
 e.preventDefault();const expectedTime=new FormData(e.target).get("expectedTime");
 try{await userApi("/api/user/city/time",{method:"PATCH",body:JSON.stringify({expectedTime})});await loadMyCity();await loadUserTopResults();if(window.loadMonth)loadMonth();}
 catch(err){alert(err.message);}
});

$("#passwordChangeForm").addEventListener("submit",async e=>{
 e.preventDefault();const f=new FormData(e.target),currentPassword=f.get("currentPassword"),newPassword=f.get("newPassword");
 if(newPassword!==f.get("confirmPassword")){$("#passwordChangeMessage").textContent="दोनों नए password एक जैसे नहीं हैं।";return;}
 try{await userApi("/api/user/change-password",{method:"POST",body:JSON.stringify({currentPassword,newPassword})});$("#passwordChangeMessage").textContent="Password बदल गया।";showUser(true);const session=await userApi("/api/user/session");showExpiryWarning(session.expiresAt);await loadMyCity();if(window.loadResults)loadResults();if(window.loadMonth)loadMonth();}
 catch(err){$("#passwordChangeMessage").textContent=err.message;}
});


// Show/hide password fields on explicit eye-button tap.
document.addEventListener("click",e=>{
 const button=e.target.closest(".password-toggle");
 if(!button)return;
 const input=button.parentElement.querySelector("input");
 if(!input)return;
 const visible=input.type==="password";
 input.type=visible?"text":"password";
 button.textContent=visible?"🙈":"👁";
 button.setAttribute("aria-label",visible?"Password छिपाएँ":"Password दिखाएँ");
 button.setAttribute("aria-pressed",String(visible));
});

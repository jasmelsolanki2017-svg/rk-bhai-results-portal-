/* Dedicated full-page assistant chat. Uses the same secure server endpoint as the homepage bot. */
(()=>{
 const form=document.getElementById("robotChatForm"),input=document.getElementById("robotChatInput"),messages=document.getElementById("robotChatMessages"),send=document.getElementById("robotChatSend");
 if(!form||!input||!messages||!send)return;
 const historyKey="rkSattaRobotChatHistoryV1";
 const welcome="नमस्ते! मैं आज के प्रकाशित नतीजे दिखा सकता हूँ, पुराने नतीजों के लिए मासिक चार्ट और तारीख़ से खोजने में मदद कर सकता हूँ, और वेबसाइट के फीचर समझा सकता हूँ। मैं केवल प्रकाशित ऐतिहासिक जानकारी देता हूँ—भविष्य के नतीजों की भविष्यवाणी नहीं करता।";
 const addMessage=(value,who,save=true)=>{const node=document.createElement("p");node.className="robot-chat-bubble "+(who==="user"?"robot-chat-user":"robot-chat-bot");node.textContent=value;messages.appendChild(node);messages.scrollTop=messages.scrollHeight;if(save){try{const old=JSON.parse(localStorage.getItem(historyKey)||"[]");old.push({text:value,who});localStorage.setItem(historyKey,JSON.stringify(old.slice(-40)));}catch(e){}}return node;};
 const restore=()=>{let rows=[];try{rows=JSON.parse(localStorage.getItem(historyKey)||"[]");}catch(e){}if(!Array.isArray(rows)||!rows.length){addMessage(welcome,"bot",false);return;}rows.slice(-40).forEach(x=>{if(x&&typeof x.text==="string"&&["user","bot"].includes(x.who))addMessage(x.text,x.who,false);});};
 const dateKey=value=>{const p=new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Kolkata",year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(new Date(value));const g=t=>p.find(x=>x.type===t)?.value||"";return g("year")+"-"+g("month")+"-"+g("day");};
 const monthNumber=value=>({jan:1,january:1,feb:2,february:2,mar:3,march:3,apr:4,april:4,may:5,jun:6,june:6,jul:7,july:7,aug:8,august:8,sep:9,sept:9,september:9,oct:10,october:10,nov:11,november:11,dec:12,december:12,"जनवरी":1,"फरवरी":2,"मार्च":3,"अप्रैल":4,"मई":5,"जून":6,"जुलाई":7,"अगस्त":8,"सितंबर":9,"अक्टूबर":10,"नवंबर":11,"दिसंबर":12})[String(value||"").toLowerCase()]||0;
 const loadRobotRecords=async question=>{
  let month="",exactDay="",m=question.match(/(20\d{2})[-/.](0?[1-9]|1[0-2])[-/.](0?[1-9]|[12]\d|3[01])/);
  if(m){month=m[1]+"-"+String(m[2]).padStart(2,"0");exactDay=month+"-"+String(m[3]).padStart(2,"0");}
  if(!month){m=question.match(/(0?[1-9]|[12]\d|3[01])[-/.](0?[1-9]|1[0-2])[-/.](20\d{2})/);if(m){month=m[3]+"-"+String(m[2]).padStart(2,"0");exactDay=month+"-"+String(m[1]).padStart(2,"0");}}
  if(!month){m=question.match(/(20\d{2})[-/.](0?[1-9]|1[0-2])(?:\b|$)/);if(m)month=m[1]+"-"+String(m[2]).padStart(2,"0");}
  if(!month){m=question.match(/\b(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\s+(20\d{2})\b/i)||question.match(/(जनवरी|फरवरी|मार्च|अप्रैल|मई|जून|जुलाई|अगस्त|सितंबर|अक्टूबर|नवंबर|दिसंबर)\s*(20\d{2})/);if(m){const n=monthNumber(m[1]);if(n)month=m[2]+"-"+String(n).padStart(2,"0");}}
  const base="https://raw.githubusercontent.com/jasmelsolanki2017-svg/rk-bhai-results-portal-/public-data/data/",file=month?"monthly/"+month+".json":"recent-results.json";
  const response=await fetch(base+file+"?v="+Math.floor(Date.now()/60000),{cache:"force-cache"});if(!response.ok)throw new Error("रिजल्ट रिकॉर्ड अभी उपलब्ध नहीं है।");
  const payload=await response.json();let rows=Array.isArray(payload.results)?payload.results:[];if(exactDay)rows=rows.filter(r=>r.resultDate&&dateKey(r.resultDate)===exactDay);
  const q=question.toLocaleLowerCase("hi"),names=[...new Set(rows.map(r=>String(r.title||"").trim()).filter(Boolean))],mentioned=names.filter(n=>q.includes(n.toLocaleLowerCase("hi")));if(mentioned.length)rows=rows.filter(r=>mentioned.includes(String(r.title||"").trim()));
  rows.sort((a,b)=>new Date(b.resultDate||0)-new Date(a.resultDate||0));return rows.slice(0,exactDay?35:month?60:20).map(r=>({market:String(r.title||"").slice(0,80),result:String(r.resultText||"").slice(0,40),date:r.resultDate?new Intl.DateTimeFormat("en-GB",{timeZone:"Asia/Kolkata",day:"2-digit",month:"2-digit",year:"numeric"}).format(new Date(r.resultDate)):""})).filter(r=>r.market&&r.result&&r.date);
 };
 restore();
 document.getElementById("robotChatNew")?.addEventListener("click",()=>{messages.innerHTML="";try{localStorage.removeItem(historyKey);}catch(e){}addMessage(welcome,"bot",false);input.focus();});
 document.getElementById("robotChatQuick")?.addEventListener("click",e=>{const q=e.target.closest("[data-chat-question]")?.getAttribute("data-chat-question");if(q){input.value=q;form.requestSubmit();}});
 form.addEventListener("submit",async e=>{
  e.preventDefault();const message=input.value.trim();if(!message)return;addMessage(message,"user");input.value="";send.disabled=true;send.textContent="…";
  const waiting=addMessage("जवाब तैयार कर रहा हूँ…","bot",false);
  try{
   let records=[];try{records=await loadRobotRecords(message);}catch(err){console.info("Record context unavailable",err);}
   let data={},lastError=null;
   for(let attempt=0;attempt<3;attempt++){
    try{const response=await fetch("https://rk-bhai-results-portal.onrender.com/api/robot/chat",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({message,records})});data=await response.json().catch(()=>({}));if(response.ok&&data.answer)break;if(![502,503,504].includes(response.status)||attempt===2)throw new Error(data.error||"अभी जवाब नहीं मिल पाया।");lastError=new Error(data.error||"AI सेवा व्यस्त है।");}
    catch(err){lastError=err;if(attempt===2)throw err;}
    await new Promise(resolve=>setTimeout(resolve,700*(attempt+1)));
   }
   waiting.remove();if(!data.answer)throw lastError||new Error("अभी जवाब नहीं मिल पाया।");addMessage(data.answer,"bot");
  }catch(err){waiting.remove();addMessage(err.message||"कनेक्शन में समस्या है। थोड़ी देर बाद कोशिश करें।","bot");}
  finally{send.disabled=false;send.textContent="भेजें";input.focus();}
 });
})();
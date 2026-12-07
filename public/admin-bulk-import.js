const $=s=>document.querySelector(s);
const statusBox=$("#bulkStatus"),previewBox=$("#bulkPreview"),importButton=$("#importBulk");
let prepared=[];
function parseNumbers(){return $("#bulkNumbers").value.trim().split(/[\\s,;]+/).filter(Boolean);}
function buildPreview(){
 const title=$("#bulkTitle").value.trim(),month=$("#bulkMonth").value,values=parseNumbers();
 if(!title)throw new Error("शहर / मार्केट का नाम लिखें।");
 if(!/^\\d{4}-\\d{2}$/.test(month))throw new Error("महीना चुनें।");
 const [year,monthNo]=month.split("-").map(Number),days=new Date(Date.UTC(year,monthNo,0)).getUTCDate();
 if(values.length!==days)throw new Error("इस महीने में "+days+" दिन हैं, लेकिन आपने "+values.length+" नंबर दिए हैं। हर दिन का एक नंबर दें।");
 if(values.some(v=>!/^\\d{1,2}$/.test(v)||Number(v)>99))throw new Error("सभी नंबर 00 से 99 के बीच होने चाहिए।");
 prepared=values.map((value,index)=>({resultDate:year+"-"+String(monthNo).padStart(2,"0")+"-"+String(index+1).padStart(2,"0"),resultText:String(Number(value)).padStart(2,"0")}));
 const rows=prepared.map(row=>"<tr><td>"+row.resultDate+"</td><td><strong>"+row.resultText+"</strong></td></tr>").join("");
 previewBox.innerHTML="<table><thead><tr><th>तारीख</th><th>रिजल्ट</th></tr></thead><tbody>"+rows+"</tbody></table>";
 importButton.disabled=false;
 statusBox.textContent="Preview तैयार: "+prepared.length+" रिकॉर्ड। जाँचकर Import करें।";
 statusBox.className="bulk-status bulk-ok";
}
$("#previewBulk").addEventListener("click",()=>{try{buildPreview();}catch(e){prepared=[];importButton.disabled=true;previewBox.innerHTML="";statusBox.textContent=e.message;statusBox.className="bulk-status bulk-warning";}});
importButton.addEventListener("click",async()=>{
 if(!prepared.length)return;
 if(!confirm($("#bulkTitle").value.trim()+" के "+prepared.length+" रिकॉर्ड एक साथ Import करने हैं? पहले से मौजूद तारीखें Skip होंगी।"))return;
 importButton.disabled=true;$("#previewBulk").disabled=true;statusBox.textContent="Import हो रहा है…";
 try{
  const response=await fetch("/api/admin/results/bulk-import",{method:"POST",credentials:"same-origin",headers:{"Content-Type":"application/json"},body:JSON.stringify({title:$("#bulkTitle").value.trim(),records:prepared,published:$("#bulkPublished").checked}),signal:AbortSignal.timeout(60000)});
  const data=await response.json().catch(()=>({}));
  if(!response.ok)throw new Error(data.error||"Import request failed ("+response.status+")");
  statusBox.textContent="Import सफल।\nकुल भेजे: "+data.received+"\nनए जोड़े: "+data.inserted+"\nपहले से मौजूद होने के कारण Skip: "+data.skippedExisting+"\nPublic publish: "+(data.published?"हाँ":"नहीं")+(data.skippedDates?.length?"\nSkip तारीखें: "+data.skippedDates.join(", "):"");
  statusBox.className="bulk-status bulk-ok";
 }catch(error){statusBox.textContent=error.message+(error.message.includes("Login required")?" Admin Dashboard में login करके इसी पेज को फिर खोलें।":"");statusBox.className="bulk-status bulk-warning";importButton.disabled=false;}
 finally{$("#previewBulk").disabled=false;}
});
try{buildPreview();}catch(error){statusBox.textContent=error.message;statusBox.className="bulk-status bulk-warning";}

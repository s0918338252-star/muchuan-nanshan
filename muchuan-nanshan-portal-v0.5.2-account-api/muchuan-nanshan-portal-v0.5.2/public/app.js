const state={step:1,product:'travel',insured:1,people:[],vehicles:[],registrationFiles:[],testCaseId:''};
const $=s=>document.querySelector(s), $$=s=>[...document.querySelectorAll(s)];
const productNames={travel:'旅遊保險',vehicle:'汽機車保險'};
const pageMeta={1:['STEP 01','選擇報件險種','請先選擇本次要辦理的商品類別。'],2:['STEP 02','設定投保內容','設定投保方式、人數或車輛數量。'],3:['STEP 03','填寫報件資料','填寫業務員、要保人／被保險人或車輛資料。'],4:['STEP 04','確認報件內容','確認資料摘要，完成後可產生測試完成畫面。']};
function field(label,key,placeholder='',type='text',required=true){return `<label class="field"><span>${label}${required?' <em>*</em>':''}</span><input data-key="${key}" type="${type}" placeholder="${placeholder}" ${required?'required':''} autocomplete="off"></label>`}
function selectField(label,key,options,required=true){return `<label class="field"><span>${label}${required?' <em>*</em>':''}</span><select data-key="${key}" ${required?'required':''}><option value="">請選擇</option>${options.map(x=>`<option value="${x}">${x}</option>`).join('')}</select></label>`}
function personFields(prefix=''){
  const applicant=prefix==='app_';
  if(applicant){
    return `<div class="field-grid person-fields">
      ${field('要保人／投保代理人姓名',prefix+'name','請輸入姓名')}
      ${field('統編／證號',prefix+'nationalId','身分證字號或統一編號')}
      ${selectField('國籍／註冊地',prefix+'nationality',['本國籍','外國籍'])}
      ${selectField('性別',prefix+'gender',['男','女'])}
      ${field('出生年月日',prefix+'birthDate','','date')}
      ${field('代表人',prefix+'representative','請輸入代表人姓名', 'text',false)}
      ${selectField('代表人國籍',prefix+'representativeNationality',['本國籍','外國籍'],false)}
      ${field('E-mail',prefix+'email','請輸入 Email','email')}
      ${field('聯絡電話（手機）',prefix+'phone','請輸入手機','tel')}
      ${field('聯絡電話（市話）',prefix+'landline','區碼／市話／分機','text',false)}
      ${field('郵遞區號',prefix+'postalCode','區號','text',false)}
      ${field('縣市',prefix+'city','請輸入縣市','text',false)}
      ${field('行政區',prefix+'district','請輸入行政區','text',false)}
      ${field('詳細地址',prefix+'address','請輸入詳細地址')}
      ${selectField('與被保險人關係',prefix+'relationship',['本人','配偶','父母','子女','其他'])}
      ${selectField('職業類別',prefix+'occupationType',['一般','註一所列職業'])}
      ${field('職業名稱',prefix+'occupation','請輸入職業名稱','text',false)}
      <label class="field"><span>是否索取電子保單</span><select data-key="${prefix}ePolicy"><option value="是">是</option><option value="否">否</option></select></label>
    </div>`;
  }
  return `<div class="field-grid person-fields">
    ${field('姓名',prefix+'name','請輸入姓名')}
    ${field('身分證字號／證號',prefix+'nationalId','請輸入證號')}
    ${field('出生年月日',prefix+'birthDate','','date')}
    ${selectField('性別',prefix+'gender',['男','女'])}
    ${selectField('國籍',prefix+'nationality',['本國籍','外國籍'])}
    ${selectField('受監護宣告？',prefix+'guardianDeclaration',['是','否'])}
    ${selectField('投保計劃別',prefix+'plan',['計劃一','計劃二','計劃三','計劃四','小三通計劃A'])}
    ${selectField('身故及失能保險金額（萬元）',prefix+'sumInsured',['依計劃別','自訂／待確認'])}
    ${field('護照號碼',prefix+'passport','外籍人士請填寫','text',false)}
    ${field('英文姓名',prefix+'englishName','依護照英文姓名','text',false)}
    ${field('聯絡電話（手機）',prefix+'phone','請輸入手機','tel',false)}
    ${selectField('身故受益人',prefix+'beneficiary',['法定繼承人','指定受益人'])}
    ${field('E-mail',prefix+'email','索取英文投保證明時必填','email',false)}
    ${field('與要保人關係',prefix+'relationship','例如：本人、配偶、子女','text',false)}
  </div>`;
}
function setStep(n){state.step=n;$$('.wizard-page').forEach(p=>p.classList.toggle('active',Number(p.dataset.page)===n));$$('.progress-step').forEach(p=>{const i=Number(p.dataset.stepLabel);p.classList.toggle('active',i===n);p.classList.toggle('done',i<n)});$('#stepKicker').textContent=pageMeta[n][0];$('#stepTitle').textContent=(isVehicle()&&n===2?'車主及車籍資料':isVehicle()&&n===3?'選擇投保險種':pageMeta[n][1]);$('#stepDesc').textContent=(isVehicle()&&n===2?'請依車主身分證明及行照正確填寫。':isVehicle()&&n===3?'強制險與任意險可單選或複選。':pageMeta[n][2]);$('#backBtn').classList.toggle('hidden',n===1);$('#nextBtn').classList.toggle('hidden',n===4);$('#finishBtn').classList.toggle('hidden',n!==4);$('#formMessage').textContent='';if(n===4){renderReview();$('#registrationUpload').classList.toggle('hidden',!isVehicle());}window.scrollTo({top:0,behavior:'smooth'});}
function isVehicle(){return state.product==='vehicle'}
function isTravelProduct(){return state.product==='travel'}
function normalizeInsuredCount(){
  if(!isTravelProduct())return;
  if($('#policyMode').value==='single'){
    state.insured=1;
    $('#insuredCount').value='1';
    $('#insuredCount').disabled=true;
    state.people=state.people.slice(0,1);
  }else{
    $('#insuredCount').disabled=false;
    state.insured=Math.max(2,Math.min(100,Number($('#insuredCount').value||state.insured||2)));
    $('#insuredCount').value=String(state.insured);
  }
}
function chooseProduct(p){state.product=p;const vehicle=isVehicle();$('#applicantSection').classList.toggle('hidden',vehicle);$('.insured-box').classList.toggle('hidden',vehicle);$$('.product-card').forEach(b=>b.classList.toggle('selected',b.dataset.product===p));$('#travelSetup').classList.toggle('hidden',vehicle);$('#vehicleSetup').classList.toggle('hidden',!vehicle);$('#vehicleCoverageStep').classList.toggle('hidden',!vehicle);$('#tripDetails').classList.toggle('hidden',vehicle);$('#vehicleNotice').classList.add('hidden');$('#travelRegion').disabled=false;if(vehicle)updateVehicleClass();}
function countFromSetup(){
  const single=$('#policyMode').value==='single';
  const requested=single?1:Number($('#insuredCount').value||1);
  const n=Math.max(single?1:2,Math.min(100,requested));
  state.insured=n;
  $('#insuredCount').value=n;
  $('#insuredCount').disabled=single;
  $('#insuredCountText').textContent=`共 ${n} 位被保險人`;
  $('#listStatus').textContent=`已建立 ${n} 組欄位`;
  $('#addInsured').classList.toggle('hidden',single);
  renderPeople();
}
function renderPeople(){
  const list=$('#insuredList');
  const existing=readPeople();
  const previous=Array.isArray(state.people)?state.people:[];
  const n=$('#policyMode').value==='single'?1:Math.max(2,Math.min(100,Number(state.insured)||2));
  state.insured=n;
  state.people=Array.from({length:n},(_,i)=>existing[i]||previous[i]||{});
  list.innerHTML=state.people.map((p,i)=>`<article class="person-card" data-person="${i}"><div class="person-card-head"><b>被保險人 ${String(i+1).padStart(2,'0')}</b>${n>1?`<button type="button" data-remove="${i}">移除此人</button>`:''}</div>${personFields(`p${i}_`)}</article>`).join('');
  state.people.forEach((p,i)=>Object.entries(p).forEach(([k,v])=>{const el=list.querySelector(`[data-key="p${i}_${k}"]`);if(el)el.value=v;}));
  list.querySelectorAll('[data-remove]').forEach(b=>b.addEventListener('click',()=>{
    const vals=readPeople(); vals.splice(Number(b.dataset.remove),1);
    const next=Math.max(1,vals.length);
    state.people=vals; state.insured=next;
    $('#insuredCount').value=next;
    if(next===1){$('#policyMode').value='single';$('#insuredCount').disabled=true;}else $('#insuredCount').disabled=false;
    $('#insuredCountText').textContent=`共 ${next} 位被保險人`;
    $('#listStatus').textContent=`已建立 ${next} 組欄位`;
    $('#addInsured').classList.toggle('hidden',$('#policyMode').value==='single');
    renderPeople();
  }));
}
function readPeople(){return $$('#insuredList .person-card[data-person]').map(card=>{const o={};card.querySelectorAll('[data-key]').forEach(el=>o[el.dataset.key.replace(/^p\d+_/,'')]=el.value);return o;});}
function syncApplicant(){if(!$('#applicantIsInsured').checked)return;const app={};$('#applicantFields').querySelectorAll('[data-key]').forEach(el=>app[el.dataset.key.replace(/^app_/,'')]=el.value);const first=$('.person-card');if(!first)return;Object.entries(app).forEach(([k,v])=>{const el=first.querySelector(`[data-key="p0_${k}"]`);if(el)el.value=v;});state.people[0]={...state.people[0],...app};}
function updateVehicleClass(){
  const type=document.querySelector('input[name="vehicleType"]:checked')?.value||'car';
  const opts=type==='car'?[['03','自用小客車'],['04','自用小貨車'],['22','客貨兩用車']]:[['01','普通重型機車'],['02','普通輕型機車'],['32','大型重型機車']];
  const el=$('#vehicleClass');const old=el.value;el.innerHTML='<option value="">請選擇</option>'+opts.map(([code,name])=>`<option value="${code}－${name}">${code}－${name}</option>`).join('');
  if(opts.some(([c,n])=>`${c}－${n}`===old))el.value=old;
}
function readVehicles(){return $$('#vehicleList [data-vehicle]').map(card=>{const o={};card.querySelectorAll('[data-vehicle-key]').forEach(el=>o[el.dataset.vehicleKey]=el.value);return o;});}
function esc(s){return String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));}
function downloadTemplate(){if(!window.XLSX){alert('Excel 元件尚未載入，請稍後再試。');return;}const headers=['姓名','身分證字號','出生日期','聯絡電話','聯絡地址','與要保人關係'];const ws=XLSX.utils.aoa_to_sheet([headers,['測試王小明','TEST123456','1990-01-01','0900000000','測試地址','本人']]);const wb=XLSX.utils.book_new();XLSX.utils.book_append_sheet(wb,ws,'被保險人名冊');XLSX.writeFile(wb,'沐川_測試被保險人名冊範本.xlsx');}
function importExcel(file){if(!window.XLSX){$('#formMessage').textContent='Excel 元件尚未載入，請重新整理頁面。';return;}const reader=new FileReader();reader.onload=e=>{try{const wb=XLSX.read(e.target.result,{type:'array',cellDates:true});const rows=XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]],{defval:''});const map={'姓名':'name','被保險人姓名':'name','身分證字號':'nationalId','身分證':'nationalId','出生日期':'birthDate','出生年月日':'birthDate','聯絡電話':'phone','電話':'phone','聯絡地址':'address','地址':'address','與要保人關係':'relationship','關係':'relationship'};const imported=rows.map(row=>{const o={};Object.entries(row).forEach(([k,v])=>{if(map[k])o[map[k]]=v instanceof Date?v.toISOString().slice(0,10):String(v)});return o}).filter(o=>Object.values(o).some(Boolean));if(!imported.length)throw Error('找不到可匯入的名冊資料，請使用系統範本。');state.insured=Math.max(1,imported.length);$('#policyMode').value=imported.length>1?'group':'single';$('#insuredCount').value=state.insured;$('#insuredCount').disabled=state.insured===1;state.people=imported.slice(0,state.insured);renderPeople();$('#formMessage').textContent=`成功讀取 ${imported.length} 位測試名冊資料，請逐筆檢查。`;}catch(err){$('#formMessage').textContent=err.message||'Excel 讀取失敗。';}};reader.readAsArrayBuffer(file);}

function renderFlights(rows){
  const list=$('#flightList'); if(!list)return;
  const flights=rows||readFlights();
  const data=flights.length?flights:[{date:'',number:''}];
  list.innerHTML=data.map((f,i)=>`<div class="field-grid flight-row" data-flight="${i}" style="margin-bottom:10px;padding:12px;background:#f3f7fa;border-radius:8px">
    <label class="field"><span>搭乘日期</span><input type="date" data-flight-key="date" value="${esc(f.date||'')}"></label>
    <label class="field"><span>航班編號</span><input type="text" data-flight-key="number" placeholder="請輸入航班編號" value="${esc(f.number||'')}"></label>
    <div class="field"><button type="button" class="btn-outline" data-remove-flight="${i}" ${data.length===1?'disabled':''}>移除此筆</button></div>
  </div>`).join('');
  list.querySelectorAll('[data-remove-flight]').forEach(b=>b.addEventListener('click',()=>{const a=readFlights();a.splice(Number(b.dataset.removeFlight),1);renderFlights(a);}));
}
function readFlights(){return $$('#flightList .flight-row').map(row=>({date:row.querySelector('[data-flight-key="date"]').value,number:row.querySelector('[data-flight-key="number"]').value}));}
function val(id){return $(id)?.value||'—'}
function renderReview(){const travel=isTravelProduct();const app={};$('#applicantFields').querySelectorAll('[data-key]').forEach(el=>app[el.dataset.key.replace(/^app_/,'')]=el.value);const people=readPeople(),vehicles=readVehicles();let html=`<div class="review-card"><h3>報件摘要</h3><div class="review-grid"><div class="review-item"><small>商品</small><b>${productNames[state.product]}</b></div><div class="review-item"><small>送件人 Email</small><b>${esc(val('#submitterEmail'))}</b></div>${travel?`<div class="review-item"><small>商品／專案</small><b>${val('#travelProductName')}／${val('#projectType')}</b></div><div class="review-item"><small>旅遊地區／目的地</small><b>${val('#travelRegion')}／${[val('#destination'),val('#destination2'),val('#destination3')].filter(x=>x!=='—').join('、')}</b></div><div class="review-item"><small>保障期間</small><b>${val('#departureDate')} ${val('#departureTime')} 至 ${val('#returnDate')} ${val('#returnTime')}</b></div>`:`<div class="review-item"><small>車輛類型</small><b>${document.querySelector('input[name="vehicleType"]:checked')?.value==='car'?'汽車':'機車'}</b></div><div class="review-item"><small>車種</small><b>${esc(val('#vehicleClass'))}</b></div>`}</div></div><div class="review-card"><h3>送件人資料</h3><div class="review-grid"><div class="review-item"><small>Email</small><b>${esc(val('#submitterEmail'))}</b></div></div></div>`;if(travel){html+=`<div class="review-card"><h3>要保人資料</h3><div class="review-grid">${Object.entries(app).map(([k,v])=>`<div class="review-item"><small>${({name:'姓名',nationalId:'身分證字號',birthDate:'出生日期',phone:'電話',address:'地址'})[k]||k}</small><b>${esc(v||'—')}</b></div>`).join('')}</div></div><div class="review-card"><h3>被保險人名冊（${people.length} 位）</h3><div class="review-grid">${people.map((p,i)=>`<div class="review-item"><small>被保險人 ${i+1}</small><b>${esc(p.name||'未填姓名')}｜${esc(p.birthDate||'未填生日')}</b></div>`).join('')}</div></div>`; }else{html+=`<div class="review-card"><h3>車主資料</h3><div class="review-grid"><div class="review-item"><small>身份</small><b>${esc(val('#ownerIdentity'))}</b></div><div class="review-item"><small>姓名／公司</small><b>${esc(val('#ownerName'))}</b></div><div class="review-item"><small>證號</small><b>${esc(val('#ownerId'))}</b></div><div class="review-item"><small>出生／設立日期</small><b>${esc(val('#ownerBirth'))}</b></div></div></div><div class="review-card"><h3>投保險種</h3><b>${[$('#coverageMandatory').checked?'強制險':'',$('#coverageVoluntary').checked?'任意險':''].filter(Boolean).join('、')}</b></div><div class="review-card"><h3>車籍資料</h3><div class="review-grid"><div class="review-item"><small>車牌</small><b>${esc(val('#vehiclePlate'))}</b></div><div class="review-item"><small>車種</small><b>${esc(val('#vehicleClass'))}</b></div><div class="review-item"><small>新／舊車</small><b>${esc(document.querySelector('input[name="vehicleAge"]:checked')?.value||'')}</b></div><div class="review-item"><small>純電動車</small><b>${esc(val('#vehicleElectric'))}</b></div><div class="review-item"><small>引擎／車身號碼</small><b>${esc(val('#vehicleSerial'))}</b></div><div class="review-item"><small>廠牌</small><b>${esc(val('#vehicleBrand'))}</b></div></div></div>`;}$('#reviewSummary').innerHTML=html;}
function validatePage(n){const msg=$('#formMessage');msg.className='form-message';msg.textContent='';if(n===1)return true;if(n===2){if(!isVehicle()){const ids=['#travelRegion','#travelProductName','#projectType','#destination','#departureDate','#departureTime','#returnDate','#returnTime'];if(ids.some(id=>!$(id).value)){msg.textContent='請完成投保地區、旅遊目的地、出發及結束日期時間。';return false;}const start=new Date(`${val('#departureDate')}T${val('#departureTime')}`),end=new Date(`${val('#returnDate')}T${val('#returnTime')}`);if(end<=start){msg.textContent='結束時間必須晚於出發時間。';return false;}if($('#flightDelayService').checked){
  const appPhone=$('[data-key="app_phone"]')?.value.trim();
  const appEmail=$('[data-key="app_email"]')?.value.trim()||$('#submitterEmail').value.trim();
  if(!appPhone&&!appEmail){msg.textContent='已勾選班機延誤通知服務，請至少填寫要保人手機或 Email。';return false;}
  if(!readFlights().length||readFlights().some(f=>!f.date||!f.number.trim())){msg.textContent='已勾選班機延誤通知服務，請完整填寫每筆搭乘日期及航班編號。';return false;}
}if($('#policyMode').value==='group'&&Number($('#insuredCount').value)<2){msg.textContent='團體投保請至少設定 2 位被保險人。';return false;} }else{
    const owner=['#ownerId','#ownerName','#ownerBirth','#vehicleClass','#vehicleElectric','#vehicleSerial','#vehicleBrand'];
    const plateRequired=document.querySelector('input[name="vehicleAge"]:checked')?.value!=='新車';
    if((plateRequired&&!$('#vehiclePlate').value.trim())||owner.some(id=>!$(id).value.trim())){msg.textContent='請完成車主及車籍資料。';return false;}
    if(!$('#vehiclePrivacy').checked){msg.textContent='請確認同意個人資料保護法告知事項。';return false;}
    const foreign=document.querySelector('input[name="ownerNation"]:checked')?.value==='外國';
    if(foreign&&!$('#ownerForeign').value.trim()){msg.textContent='請填寫外國國籍／註冊地區。';return false;}
  }return true;}if(n===3){
    if(isVehicle()&&!$('#coverageMandatory').checked&&!$('#coverageVoluntary').checked){msg.textContent='強制險與任意險至少選擇一種。';return false;}
    if(!$('#submitterEmail').value.trim()||!(/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test($('#submitterEmail').value))){msg.textContent='請填寫正確的送件人 Email。';return false;}
if(isTravelProduct()){normalizeInsuredCount();renderPeople();}if(!$('#submitterEmail').value.trim()){msg.textContent='請填寫送件人 Email。';return false;}if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test($('#submitterEmail').value)){msg.textContent='請輸入正確的 Email 格式。';return false;}if(isTravelProduct()){const app={};$('#applicantFields').querySelectorAll('[data-key]').forEach(el=>app[el.dataset.key.replace(/^app_/,'')]=el.value);if(!app.name||!app.nationalId||!app.nationality||!app.gender||!app.birthDate||!app.phone||!app.address||!app.relationship||!app.occupationType){msg.textContent='請完成要保人姓名、證號、國籍、性別、出生日期、手機、地址、關係及職業類別。';return false;}
if(app.ePolicy==='是'&&!app.email){msg.textContent='索取電子保單請填寫 Email。';return false;}const people=readPeople();const missing=people.findIndex(p=>!p.name||!p.nationalId||!p.birthDate||!p.gender||!p.nationality||!p.guardianDeclaration||!p.plan||!p.beneficiary);if(missing>=0){msg.textContent=`請完成第 ${missing+1} 位被保險人的姓名、證號、生日、性別、國籍、監護宣告、計劃別及受益人資料。`;return false;}}else{
  // 車主及車籍資料已於 STEP 02 完成；STEP 03 僅確認投保險種與送件 Email。
}return true;}return true;}
$$('.product-card').forEach(b=>b.addEventListener('click',()=>chooseProduct(b.dataset.product)));
$('#policyMode').addEventListener('change',()=>{
  if($('#policyMode').value==='single'){
    state.people=state.people.slice(0,1);state.insured=1;$('#insuredCount').value=1;
  }else if(Number($('#insuredCount').value)<2){
    $('#insuredCount').value=2;state.insured=2;
  }
  countFromSetup();
});
$('#insuredCount').addEventListener('input',()=>{
  if($('#policyMode').value==='group'){
    const n=Math.max(2,Math.min(100,Number($('#insuredCount').value||2)));
    $('#insuredCountText').textContent=`共 ${n} 位被保險人`;
    $('#listStatus').textContent=`設定 ${n} 位，按下下一步建立名冊欄位`;
  }
});
$('#insuredCount').addEventListener('change',countFromSetup);document.querySelectorAll('input[name="vehicleType"]').forEach(el=>el.addEventListener('change',updateVehicleClass));document.querySelectorAll('input[name="vehicleAge"]').forEach(el=>el.addEventListener('change',()=>{$('#vehiclePlate').placeholder=document.querySelector('input[name="vehicleAge"]:checked').value==='新車'?'新車尚未領牌可暫不填':'例如：AGS-8888';}));document.querySelectorAll('input[name="ownerNation"]').forEach(el=>el.addEventListener('change',()=>{$('#ownerForeign').disabled=document.querySelector('input[name="ownerNation"]:checked').value!=='外國';if($('#ownerForeign').disabled)$('#ownerForeign').value='';}));$('#addInsured').addEventListener('click',()=>{
  if($('#policyMode').value!=='group'||state.insured>=100)return;
  const old=readPeople();old.push({});
  state.insured=old.length;$('#insuredCount').value=String(state.insured);
  state.people=old;$('#insuredCountText').textContent=`共 ${state.insured} 位被保險人`;
  $('#listStatus').textContent=`已建立 ${state.insured} 組欄位`;
  renderPeople();
});$('#applicantIsInsured').addEventListener('change',syncApplicant);$('#applicantFields').addEventListener('input',syncApplicant);
$('#flightDelayService').addEventListener('change',()=>{const on=$('#flightDelayService').checked;$('#flightDelayFields').classList.toggle('hidden',!on);if(on&&$('#flightList').children.length===0)renderFlights([{date:'',number:''}]);});
$('#addFlight')?.addEventListener('click',()=>{const a=readFlights();a.push({date:'',number:''});renderFlights(a);});
$('#registrationPhotos').addEventListener('change',e=>{state.registrationFiles=[...e.target.files].filter(f=>f.type.startsWith('image/'));$('#registrationPhotoList').textContent=state.registrationFiles.length?`已選擇 ${state.registrationFiles.length} 張照片：${state.registrationFiles.map(f=>f.name).join('、')}`:'尚未選擇照片';});$('#downloadTemplate').addEventListener('click',downloadTemplate);$('#excelImport').addEventListener('change',e=>{if(e.target.files[0])importExcel(e.target.files[0]);e.target.value='';});
$('#nextBtn').addEventListener('click',()=>{if(!validatePage(state.step))return;if(state.step===2&&!isVehicle()){countFromSetup();if($('#policyMode').value==='single'&&state.insured!==1){state.insured=1;renderPeople();}}setStep(Math.min(4,state.step+1));});$('#backBtn').addEventListener('click',()=>setStep(Math.max(1,state.step-1)));$('#finishBtn').addEventListener('click',()=>{if(isVehicle()&&!state.registrationFiles.length){$('#formMessage').textContent='請先上傳至少一張行照照片。';return;}if(!$('#confirmCheck').checked){$('#formMessage').textContent='請勾選確認項目。';return;}state.testCaseId=`TEST-${new Date().toISOString().slice(0,10).replaceAll('-','')}-${Math.random().toString(36).slice(2,7).toUpperCase()}`;$('#reviewSummary').innerHTML=`<div class="review-card" style="text-align:center;padding:32px"><div style="font-size:42px;color:#25835e">✓</div><h2 style="color:#102b4e">測試送件完成！</h2><p>沐川｜南山產物報件系統</p><p><b>測試案件編號：${state.testCaseId}</b></p><p>狀態：測試完成（僅本次瀏覽器畫面產生，未建立正式案件）</p><p class="muted">此為流程測試，不代表正式承保；資料未傳送至南山產物，也未寄送通知。</p><button type="button" class="btn-outline" id="restartTest">重新開始測試</button></div>`;$('#finishBtn').disabled=true;$('#formMessage').className='form-message success';$('#formMessage').textContent='測試流程已完成。';$('#restartTest').addEventListener('click',()=>location.reload());});
$('#applicantFields').innerHTML=personFields('app_');renderFlights([{date:'',number:''}]);chooseProduct('travel');$('#policyMode').value='single';$('#insuredCount').disabled=true;countFromSetup();updateVehicleClass();setStep(1);

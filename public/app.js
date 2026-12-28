const $=s=>document.querySelector(s);
let customers=[];
const today=()=>new Date().toISOString().slice(0,10);
const money=n=>new Intl.NumberFormat('fa-IR').format(Number(n||0))+' تومان';
const dateFa=s=>s?new Date(s+'T12:00:00').toLocaleDateString('fa-IR'): '—';
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
async function api(path,options={}) {
  const r=await fetch('/api/'+path,{...options,headers:{'content-type':'application/json',...(options.headers||{})}});
  const data=await r.json().catch(()=>({}));
  if(!r.ok) throw new Error(data.error||'خطا در ارتباط با سرور');
  return data;
}
function toast(msg){const t=$('#toast');t.textContent=msg;t.classList.add('show');setTimeout(()=>t.classList.remove('show'),2600)}
function status(c){const t=today(),end=c.end_date;if(end<t)return ['منقضی‌شده','s-expired','expired'];const d=(new Date(end+'T00:00:00')-new Date(t+'T00:00:00'))/86400000;if(d<=3)return ['در آستانه انقضا','s-expiring','expiring'];return ['فعال','s-active','active']}
function open(id){$('#'+id).classList.remove('hidden')}
function closeAll(){$$('.modal').forEach(x=>x.classList.add('hidden'))}
function $$(s){return [...document.querySelectorAll(s)]}
async function load(){
  const [a,b]=await Promise.all([api('customers?q='+encodeURIComponent($('#search').value||'')),api('stats')]);
  customers=a.customers;$('#activeCount').textContent=money(b.stats.active);$('#expiringCount').textContent=money(b.stats.expiring);$('#expiredCount').textContent=money(b.stats.expired);$('#revenue').textContent=money(b.stats.revenue);
  render();
}
function render(){
  const f=$('#filter').value;
  const rows=customers.filter(c=>f==='all'||status(c)[2]===f);
  $('#customerRows').innerHTML=rows.length?rows.map(c=>{const s=status(c);return `<tr><td class="name-cell">${esc(c.name)}</td><td>${esc(c.phone)}</td><td>${dateFa(c.start_date)}</td><td>${dateFa(c.end_date)}</td><td>${money(c.agreed_amount)}</td><td><span class="status ${s[1]}">${s[0]}</span></td><td><button class="action-btn" data-renew="${c.id}">تمدید</button><button class="action-btn history" data-history="${c.id}">سوابق</button><button class="action-btn delete" data-delete="${c.id}">حذف</button></td></tr>`}).join(''):'<tr><td colspan="7" class="empty">مشتری‌ای پیدا نشد.</td></tr>';
  $('#mobileRows').innerHTML=rows.length?rows.map(c=>{const s=status(c);return `<div class="customer-card"><div class="customer-top"><b>${esc(c.name)}</b><span class="status ${s[1]}">${s[0]}</span></div><div class="customer-meta"><span>موبایل: ${esc(c.phone)}</span><span>پایان: ${dateFa(c.end_date)}</span><span>شروع: ${dateFa(c.start_date)}</span><span>توافقی: ${money(c.agreed_amount)}</span></div><div class="customer-actions"><button class="action-btn" data-renew="${c.id}">تمدید سرویس</button><button class="action-btn history" data-history="${c.id}">سوابق پرداخت</button><button class="action-btn delete" data-delete="${c.id}">حذف</button></div></div>`}).join(''):'<div class="empty">مشتری‌ای پیدا نشد.</div>';
}
function showApp(){ $('#login').classList.add('hidden');$('#app').classList.remove('hidden');load().catch(e=>toast(e.message))}
$('#loginForm').addEventListener('submit',async e=>{e.preventDefault();$('#loginError').textContent='';try{await api('login',{method:'POST',body:JSON.stringify({password:$('#password').value})});showApp()}catch(x){$('#loginError').textContent=x.message}});
$('#logout').onclick=async()=>{await api('logout',{method:'POST'});$('#app').classList.add('hidden');$('#login').classList.remove('hidden');$('#password').value=''};
$('#addBtn').onclick=$('#addTop').onclick=()=>{ $('#customerForm').reset();$('#customerForm').elements.start_date.value=today();$('#customerForm').elements.end_date.value=today();$('#customerError').textContent='';open('customerModal')};
$$('[data-close]').forEach(b=>b.onclick=closeAll);
$$('.modal').forEach(m=>m.addEventListener('click',e=>{if(e.target===m)closeAll()}));
$('#customerForm').addEventListener('submit',async e=>{e.preventDefault();const b=Object.fromEntries(new FormData(e.target));try{await api('customers',{method:'POST',body:JSON.stringify(b)});closeAll();toast('مشتری با موفقیت ثبت شد');await load()}catch(x){$('#customerError').textContent=x.message}});
$('#renewForm').addEventListener('submit',async e=>{e.preventDefault();const b=Object.fromEntries(new FormData(e.target));const id=b.id;try{await api(`customers/${id}/renew`,{method:'POST',body:JSON.stringify(b)});closeAll();toast('تمدید و پرداخت ثبت شد');await load()}catch(x){$('#renewError').textContent=x.message}});
document.addEventListener('click',async e=>{
 const r=e.target.closest('[data-renew]');if(r){const c=customers.find(x=>x.id==r.dataset.renew);const f=$('#renewForm');f.reset();f.elements.id.value=c.id;f.elements.start_date.value=c.end_date>=today()?c.end_date:today();f.elements.end_date.value=c.end_date>=today()?c.end_date:today();f.elements.amount.value=c.agreed_amount;f.elements.agreed_amount.value=c.agreed_amount;f.elements.paid_at.value=today();$('#renewCustomer').textContent=c.name+' · '+c.phone;$('#renewError').textContent='';open('renewModal')}
 const h=e.target.closest('[data-history]');if(h){const c=customers.find(x=>x.id==h.dataset.history);$('#historyName').textContent=c.name;$('#historyContent').innerHTML='<p class="empty">در حال دریافت…</p>';open('historyModal');try{const d=await api(`customers/${c.id}/renew`);$('#historyContent').innerHTML=d.payments.length?`<div class="table-wrap"><table><thead><tr><th>تاریخ پرداخت</th><th>مبلغ دریافتی</th><th>شروع دوره</th><th>پایان دوره</th></tr></thead><tbody>${d.payments.map(p=>`<tr><td>${dateFa(p.paid_at)}</td><td>${money(p.amount)}</td><td>${dateFa(p.service_start)}</td><td>${dateFa(p.service_end)}</td></tr>`).join('')}</tbody></table></div><div class="mobile-list">${d.payments.map(p=>`<div class="customer-card">پرداخت ${money(p.amount)} · ${dateFa(p.paid_at)}<small class="subtle">${dateFa(p.service_start)} تا ${dateFa(p.service_end)}</small></div>`).join('')}</div>`:'<p class="empty">هنوز پرداختی برای این مشتری ثبت نشده است.</p>'}catch(x){$('#historyContent').textContent=x.message}}
 const d=e.target.closest('[data-delete]');if(d){const c=customers.find(x=>x.id==d.dataset.delete);if(confirm(`مشتری «${c.name}» و سوابق پرداختش حذف شود؟`)){try{await api(`customers/${c.id}`,{method:'DELETE'});toast('مشتری حذف شد');await load()}catch(x){toast(x.message)}}}
});
$('#search').addEventListener('input',()=>{clearTimeout(window.st);window.st=setTimeout(()=>load().catch(e=>toast(e.message)),250)});
$('#filter').onchange=render;
api('stats').then(showApp).catch(()=>{});

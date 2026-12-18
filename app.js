/* Koppybara - frontend (Netlify) yang tersambung ke Google Sheet lewat Apps Script */
{
// URL Web App Apps Script diatur di config.js
const API_DEFAULT = String((window.KOPPYBARA_CONFIG&&window.KOPPYBARA_CONFIG.apiUrl)||'');

const $=id=>document.getElementById(id);
const V={c:'Creamy',a:'Gula Aren'},COL={c:'var(--cr)',a:'var(--ar)'};
const rp=n=>'Rp '+Math.round(n||0).toLocaleString('id-ID');
const num=x=>{x=Number(x);return isFinite(x)&&x>0?Math.floor(x):0};
const pad=n=>String(n).padStart(2,'0');
const ymd=d=>d.getFullYear()+'-'+pad(d.getMonth()+1)+'-'+pad(d.getDate());
const parse=s=>{const[y,m,d]=s.split('-').map(Number);return new Date(y,m-1,d)};
const addD=(s,n)=>{const d=parse(s);d.setDate(d.getDate()+n);return ymd(d)};
const today=()=>ymd(new Date());
const fmtL=s=>parse(s).toLocaleDateString('id-ID',{weekday:'long',day:'numeric',month:'short',year:'numeric'});
const fmtS=s=>parse(s).toLocaleDateString('id-ID',{weekday:'short',day:'numeric',month:'short'});
const OK=/^\d{4}-\d{2}-\d{2}$/;
const LS='koppybara.v1',LSQ='koppybara.queue',LSC='koppybara.conn';
const copy=o=>JSON.parse(JSON.stringify(o));
const uid=()=>Date.now().toString(36)+Math.random().toString(36).slice(2,8);

let days={},set={pc:0,pa:0,hc:0,ha:0},stok=[],cur=today(),range='7',showAll=false,showAllS=false,gV='c',gT=1;
let queue=[],conn={url:API_DEFAULT,session:'',user:''},syncing=false,lastErr='',loaded=false;
const undoH={};

const clean=(id,o)=>{const v=k=>({bawa:num(o?.[k]?.bawa),laku:num(o?.[k]?.laku),harga:num(o?.[k]?.harga)});
 const hr={};if(o?.hr&&typeof o.hr==='object')for(const h in o.hr){const H=+h,n=Math.round(Number(o.hr[h]));if(H>=0&&H<24&&n>0)hr[H]=n}
 return{d:id,c:v('c'),a:v('a'),hr}};
const cleanSet=x=>({pc:num(x?.pc),pa:num(x?.pa),hc:num(x?.hc),ha:num(x?.ha)});
const cleanStok=x=>{const q=Math.round(Number(x?.q)||0);const d=String(x?.d||'');if(!x?.id||!q||!OK.test(d))return null;
 return{id:String(x.id).slice(0,40),ts:Number(x.ts)||0,d,v:x.v==='a'?'a':'c',q:Math.max(-99999,Math.min(99999,q)),note:String(x.note||'').slice(0,200)}};
try{const s=JSON.parse(localStorage.getItem(LS)||'{}');
 if(s.days)for(const k in s.days)if(OK.test(k))days[k]=clean(k,s.days[k]);
 if(s.set)set=cleanSet(s.set);if(Array.isArray(s.stok))stok=s.stok.map(cleanStok).filter(Boolean)}catch(e){}
try{const q=JSON.parse(localStorage.getItem(LSQ)||'[]');if(Array.isArray(q))queue=q}catch(e){}
try{const c=JSON.parse(localStorage.getItem(LSC)||'{}');if(c.url&&!API_DEFAULT)conn.url=String(c.url);if(c.session)conn.session=String(c.session);if(c.user)conn.user=String(c.user)}catch(e){}
const persist=()=>{try{localStorage.setItem(LS,JSON.stringify({days,set,stok}));localStorage.setItem(LSQ,JSON.stringify(queue));localStorage.setItem(LSC,JSON.stringify(conn))}catch(e){}};

const blank=id=>({d:id,c:{bawa:0,laku:0,harga:set.pc},a:{bawa:0,laku:0,harga:set.pa},hr:{}});
const day=id=>days[id]||blank(id);
const ensure=id=>days[id]||(days[id]=blank(id));
const has=d=>d&&(d.c.bawa||d.c.laku||d.a.bawa||d.a.laku);
const omz=d=>d.c.laku*d.c.harga+d.a.laku*d.a.harga;
const lab=d=>d.c.laku*(d.c.harga-set.hc)+d.a.laku*(d.a.harga-set.ha);

let tt;
function toast(m){const t=$('toast');t.textContent=m;t.classList.add('show');clearTimeout(tt);tt=setTimeout(()=>t.classList.remove('show'),2600)}

/* ---------- sinkron ke Google Sheet ---------- */
function status(){const s=$('st'),t=s.querySelector('span');s.className='st';
 const n=queue.length;
 if(!conn.session){t.textContent=n?`Belum masuk · ${n} perubahan di HP`:'Belum masuk';}
 else if(syncing){s.classList.add('busy');t.textContent='Menyimpan ke Sheet…'}
 else if(lastErr){s.classList.add('err');t.textContent=(n?n+' perubahan menunggu · ':'')+lastErr}
 else if(n){s.classList.add('busy');t.textContent=n+' perubahan menunggu'}
 else{s.classList.add('on');t.textContent=loaded?'Tersimpan di Google Sheet':'Menghubungkan…'}
 $('aInfo').textContent=conn.session?`Masuk sebagai ${conn.user||'-'} · data disimpan ke Google Sheet.`:'Belum masuk.'}

function enqueue(op){
 if(op.t==='day')queue=queue.filter(x=>!(x.t==='day'&&x.day.d===op.day.d));
 if(op.t==='set')queue=queue.filter(x=>x.t!=='set');
 if(op.t==='sdel'&&queue.some(x=>x.t==='stok'&&x.id===op.id)){queue=queue.filter(x=>!(x.t==='stok'&&x.id===op.id));persist();status();return}
 queue.push(op);persist();status();schedule()}
let ft;function schedule(ms=700){clearTimeout(ft);ft=setTimeout(flush,ms)}

async function api(method,body,noAuth){
 if(!conn.url)throw new Error('URL server belum diisi');
 if(!noAuth&&!conn.session){const e=new Error('Silakan login');e.code='AUTH';throw e}
 let u;try{u=new URL(conn.url)}catch(e){throw new Error('URL server tidak valid')}
 let r;
 if(method==='GET'){u.searchParams.set('action','load');u.searchParams.set('token',conn.session);r=await fetch(u.toString())}
 else r=await fetch(u.toString(),{method:'POST',headers:{'Content-Type':'text/plain;charset=utf-8'},body:JSON.stringify(noAuth?body:{...body,token:conn.session})});
 let j;try{j=await r.json()}catch(e){throw new Error('Respons server bukan JSON, cek akses Web App')}
 if(!j.ok){const e=new Error(j.error||'Gagal');e.code=j.code||'';throw e}
 return j}
const netMsg=e=>e.message==='Failed to fetch'?'Tidak bisa menghubungi server (sinyal?)':e.message;
function authFail(e){if(e.code!=='AUTH')return false;conn.session='';persist();showLogin(e.message);return true}

async function flush(){
 if(syncing||!queue.length||!conn.url||!conn.session){status();return}
 if(navigator.onLine===false){lastErr='Offline';status();return}
 syncing=true;status();
 const batch=queue.slice(0,40);
 try{await api('POST',{ops:batch});queue=queue.filter(x=>!batch.includes(x));lastErr=''}
 catch(e){syncing=false;if(authFail(e)){status();return}lastErr=netMsg(e)}
 syncing=false;persist();status();
 if(queue.length)schedule(lastErr?15000:100)}

async function pull(){
 if(!conn.url||!conn.session){status();return false}
 try{const j=await api('GET');const next={};
  (j.days||[]).forEach(x=>{if(OK.test(x.d))next[x.d]=clean(x.d,x)});
  if(!(j.days||[]).length&&!loaded){for(const id in days)if(has(days[id])&&!queue.some(q=>q.t==='day'&&q.day.d===id))queue.push({t:'day',day:copy(days[id])})}
  for(const op of queue)if(op.t==='day'&&days[op.day.d])next[op.day.d]=days[op.day.d];
  for(const id in days)if(!next[id]&&queue.some(q=>q.t==='day'&&q.day.d===id))next[id]=days[id];
  days=next;
  if(Array.isArray(j.stok)){const del=new Set(queue.filter(q=>q.t==='sdel').map(q=>q.id));
   const st=j.stok.map(cleanStok).filter(x=>x&&!del.has(x.id));const ids=new Set(st.map(x=>x.id));
   for(const q of queue)if(q.t==='stok'&&!ids.has(q.id)){const c=cleanStok(q);if(c)st.push(c)}
   stok=st}
  if(!queue.some(x=>x.t==='set')&&j.settings)set=cleanSet(j.settings);
  loaded=true;lastErr='';persist();render();return true}
 catch(e){if(!authFail(e))lastErr=netMsg(e);status();return false}}

/* ---------- hari terpilih ---------- */
$('vars').innerHTML=['c','a'].map(k=>`
 <div class="var">
  <div class="vh"><span class="cup" style="background:${COL[k]}"></span><h3>${V[k]}</h3><span class="sisa" id="si_${k}">Sisa –</span></div>
  <div class="sell">
   <button class="minus" data-k="${k}" data-d="-1" aria-label="Kurangi 1 ${V[k]}">−</button>
   <div class="count"><div class="big" id="lk_${k}">0</div><small>cup terjual</small></div>
   <button class="plus" data-k="${k}" data-d="1" aria-label="Tambah 1 ${V[k]} terjual">+</button>
  </div>
  <div class="fields">
   <label>Stok dibawa (cup)<input type="number" id="bw_${k}" inputmode="numeric" min="0" placeholder="0"></label>
   <label>Harga / cup<input type="number" id="hg_${k}" inputmode="numeric" min="0" step="500" placeholder="0"></label>
  </div>
  <div class="gline" id="gl_${k}"></div>
  <div class="vfoot"><span>Omzet ${V[k]}</span><b id="om_${k}">Rp 0</b></div>
 </div>`).join('');

function setVal(el,v){if(document.activeElement!==el)el.value=v?String(v):''}
function renderDay(){const d=day(cur),t=today();
 $('dlabel').textContent=fmtL(cur);$('dpill').hidden=cur!==t;setVal($('dpick'),cur);$('next').disabled=cur>=t;
 let bw=0,lk=0;
 for(const k of['c','a']){const v=d[k];$('lk_'+k).textContent=v.laku;setVal($('bw_'+k),v.bawa);setVal($('hg_'+k),v.harga);
  $('om_'+k).textContent=rp(v.laku*v.harga);
  const si=$('si_'+k),s=v.bawa-v.laku;si.textContent=v.bawa?(s>0?'Sisa '+s:s===0?'Habis':'Lebih '+(-s)):'Stok belum diisi';
  si.classList.toggle('low',!!v.bawa&&s<=3);
  if(v.bawa){bw+=v.bawa;lk+=Math.min(v.laku,v.bawa)}
  const gl=$('gl_'+k);
  if(!stok.length){gl.className='gline';gl.textContent='Stok gudang belum dicatat'}
  else{const g=gudang(k);const over=v.bawa&&v.bawa>g.now+v.laku;gl.className='gline'+(over||g.now<0?' warn':'');
   gl.textContent=over?`Stok dibawa melebihi stok gudang (tersedia ${g.now+v.laku} cup)`:`Stok gudang tersisa ${g.now} cup`}}
 $('sCup').textContent=(d.c.laku+d.a.laku)+' cup';$('sOm').textContent=rp(omz(d));
 $('sLb').textContent=(set.hc||set.ha)?rp(lab(d)):'Isi HPP dulu';
 const p=bw?Math.round(lk/bw*100):0;$('sSt').textContent=bw?p+'%':'–';$('sBar').style.width=p+'%';
 $('nudge').hidden=!!(set.pc&&set.pa)}

$('vars').addEventListener('click',e=>{const b=e.target.closest('button[data-k]');if(!b)return;
 const k=b.dataset.k,dir=+b.dataset.d,d=ensure(cur),v=d[k],isToday=cur===today(),key=cur+k,n=new Date();
 if(dir>0){
  if(v.bawa&&v.laku>=v.bawa){toast('Stok '+V[k]+' habis. Tambah stok dulu kalau masih ada.');return}
  v.laku++;
  let time='';
  if(isToday){const H=n.getHours();d.hr[H]=(d.hr[H]||0)+1;(undoH[key]=undoH[key]||[]).push(H);time=pad(H)+':'+pad(n.getMinutes())}
  enqueue({t:'day',day:copy(d)});
  enqueue({t:'tx',id:uid(),d:cur,ts:n.getTime(),time,v:k,q:1});
 }else{
  if(!v.laku)return;v.laku--;
  let time='';
  if(isToday){const H=(undoH[key]&&undoH[key].length)?undoH[key].pop():n.getHours();if(d.hr[H]){d.hr[H]--;if(!d.hr[H])delete d.hr[H]}
   time=pad(H)+':'+(H===n.getHours()?pad(n.getMinutes()):'00')}
  enqueue({t:'day',day:copy(d)});
  enqueue({t:'tx',id:uid(),d:cur,ts:n.getTime(),time,v:k,q:-1});
 }
 render()});
$('vars').addEventListener('input',e=>{const m=/^(bw|hg)_([ca])$/.exec(e.target.id);if(!m)return;
 const d=ensure(cur);d[m[2]][m[1]==='bw'?'bawa':'harga']=num(e.target.value);enqueue({t:'day',day:copy(d)});render()});

const go=id=>{if(!OK.test(id))return;if(id>today())id=today();cur=id;render()};
$('prev').onclick=()=>go(addD(cur,-1));$('next').onclick=()=>go(addD(cur,1));
$('gotoday').onclick=()=>go(today());$('dpick').onchange=e=>go(e.target.value);
$('st').onclick=()=>conn.session?$('koneksi').scrollIntoView({behavior:'smooth'}):showLogin('');

/* ---------- stok gudang ---------- */
function gudang(k){let masuk=0,keluar=0,laku=0;
 for(const x of stok)if(x.v===k){if(x.q>0)masuk+=x.q;else keluar-=x.q}
 for(const id in days)laku+=days[id][k].laku;
 // rata-rata terjual per hari jualan, 14 hari terakhir
 let n=0,sum=0;const t=today();for(let i=0;i<14;i++){const d=days[addD(t,-i)];if(d&&(d.c.laku||d.a.laku)){n++;sum+=d[k].laku}}
 return{masuk,keluar,laku,now:masuk-keluar-laku,avg:n?sum/n:0}}
function renderGudang(){const has=stok.length>0;
 $('gcards').innerHTML=['c','a'].map(k=>{const g=gudang(k),low=has&&g.now<=10;
  const doi=g.avg>0&&g.now>0?Math.floor(g.now/g.avg):null;
  return`<div class="gcard${low?' low':''}"><div class="vh"><span class="cup" style="background:${COL[k]};border-color:#f6ebe0"></span><h3>${V[k]}</h3></div>
  <div class="big">${has?g.now:'–'}<span style="font-size:20px"> cup</span></div>
  <small>Masuk ${g.masuk} · Terjual ${g.laku}${g.keluar?' · Keluar '+g.keluar:''}</small>
  ${has?(low?`<span class="warn">${g.now<0?'Stok minus, cek catatan produksi':'Stok menipis, siapkan produksi'}</span>`:doi!==null?`<small>Cukup untuk sekitar ${doi} hari jualan</small>`:''):'<small>Catat stok masuk pertama di bawah</small>'}</div>`}).join('');
 const list=[...stok].sort((a,b)=>a.d<b.d?1:a.d>b.d?-1:b.ts-a.ts),show=showAllS?list:list.slice(0,20);
 $('sempty').hidden=has;$('stbl').hidden=!has;$('smore').hidden=showAllS||list.length<=20;
 $('sbody').innerHTML=show.map(x=>`<tr><td>${fmtS(x.d)}</td><td>${V[x.v]}</td><td class="n ${x.q>0?'qpos':'qneg'}">${x.q>0?'+':''}${x.q}</td><td class="note"></td><td class="n"><button class="del" data-id="${x.id.replace(/[^\w-]/g,'')}">Hapus</button></td></tr>`).join('');
 [...$('sbody').querySelectorAll('td.note')].forEach((td,i)=>td.textContent=show[i].note||'');
 if(!$('gDate').value)$('gDate').value=today()}
$('gVar').addEventListener('click',e=>{const b=e.target.closest('button');if(!b)return;gV=b.dataset.v;for(const x of $('gVar').children)x.setAttribute('aria-pressed',x===b)});
$('gType').addEventListener('click',e=>{const b=e.target.closest('button');if(!b)return;gT=+b.dataset.t;for(const x of $('gType').children)x.setAttribute('aria-pressed',x===b)});
$('gform').addEventListener('submit',e=>{e.preventDefault();
 const q=num($('gQty').value);if(!q){toast('Isi jumlah cup dulu');$('gQty').focus();return}
 let d=$('gDate').value;if(!OK.test(d))d=today();if(d>today()){toast('Tanggal tidak boleh di masa depan');return}
 const x={id:uid(),ts:Date.now(),d,v:gV,q:q*gT,note:$('gNote').value.trim().slice(0,200)};
 stok.push(x);enqueue({t:'stok',...x});
 $('gQty').value='';$('gNote').value='';render();
 toast((gT>0?'Stok masuk ':'Stok keluar ')+q+' cup '+V[gV]+' dicatat')});
$('sbody').addEventListener('click',e=>{const b=e.target.closest('button.del');if(!b)return;
 if(!b.classList.contains('sure')){b.classList.add('sure');b.textContent='Yakin?';setTimeout(()=>{if(b.isConnected){b.classList.remove('sure');b.textContent='Hapus'}},3000);return}
 const id=b.dataset.id;stok=stok.filter(x=>x.id!==id);enqueue({t:'sdel',id});render();toast('Catatan stok dihapus')});
$('smore').onclick=()=>{showAllS=true;renderGudang()};

/* ---------- rekap ---------- */
function span(r){const t=today();
 if(r==='7')return[addD(t,-6),t,addD(t,-13),addD(t,-7)];
 if(r==='30')return[addD(t,-29),t,addD(t,-59),addD(t,-30)];
 if(r==='m'){const n=parse(t),ps=new Date(n.getFullYear(),n.getMonth()-1,1),last=new Date(n.getFullYear(),n.getMonth(),0).getDate();
  return[t.slice(0,8)+'01',t,ymd(ps),ymd(new Date(n.getFullYear(),n.getMonth()-1,Math.min(n.getDate(),last)))]}
 const ks=Object.keys(days).filter(k=>has(days[k])).sort();return[ks[0]||t,t]}
function stats(a,b){const s={c:0,a:0,om:0,lb:0,bw:0,lk:0,dj:0,best:null,hr:{},list:[]};
 for(let id=a;id<=b;id=addD(id,1)){const d=days[id],c=d?d.c.laku:0,x=d?d.a.laku:0;s.list.push({id,c,a:x});if(!d)continue;
  s.c+=c;s.a+=x;const o=omz(d);s.om+=o;s.lb+=lab(d);if(c+x)s.dj++;
  for(const k of['c','a'])if(d[k].bawa){s.bw+=d[k].bawa;s.lk+=Math.min(d[k].laku,d[k].bawa)}
  if(c+x&&(!s.best||c+x>s.best.n))s.best={id,n:c+x,o};
  for(const h in d.hr)s.hr[h]=(s.hr[h]||0)+d.hr[h]}
 return s}
function chg(el,now,prev){if(!prev){el.textContent='';return}const p=Math.round((now-prev)/prev*100);
 el.className='chg '+(p>=0?'up':'dn');el.textContent=(p>=0?'▲ ':'▼ ')+Math.abs(p)+'% vs periode sebelumnya'}
function renderRekap(){const[a,b,pa,pb]=span(range),s=stats(a,b),p=pa?stats(pa,pb):null;
 $('rTitle').textContent={7:'Rekap 7 hari terakhir',30:'Rekap 30 hari terakhir',m:'Rekap bulan ini',all:'Rekap semua waktu'}[range];
 $('rOm').textContent=rp(s.om);$('rCup').textContent=(s.c+s.a)+' cup';
 chg($('rOmC'),s.om,p?.om);chg($('rCupC'),s.c+s.a,p&&(p.c+p.a));
 $('rLb').textContent=(set.hc||set.ha)?rp(s.lb):'Isi HPP dulu';
 $('rAvg').textContent=(s.dj?Math.round((s.c+s.a)/s.dj*10)/10:0)+' cup';
 $('rSt').textContent=s.bw?Math.round(s.lk/s.bw*100)+'%':'–';
 $('rC').textContent=s.c+' cup';$('rA').textContent=s.a+' cup';$('rDj').textContent=s.dj+' hari';
 $('rBest').textContent=s.best?fmtS(s.best.id)+' · '+s.best.n+' cup':'–';
 const tot=s.c+s.a;$('share').innerHTML=tot?`<i style="width:${s.c/tot*100}%;background:var(--cr)"></i><i style="width:${s.a/tot*100}%;background:var(--ar)"></i>`:'<i style="width:100%;background:var(--line)"></i>';
 let L=s.list;if(L.length>60)L=L.slice(-60);
 const mx=Math.max(1,...L.map(x=>x.c+x.a)),every=L.length<=10?1:L.length<=31?5:10;
 $('chartBox').innerHTML=tot?`<div class="chart">${L.map(x=>`<div class="col${x.a?'':' only'}" title="${fmtS(x.id)}: Creamy ${x.c}, Gula Aren ${x.a}"><i class="c" style="height:${x.c/mx*100}%"></i><i class="a" style="height:${x.a/mx*100}%"></i></div>`).join('')}</div>
  <div class="xl">${L.map((x,i)=>`<span>${(L.length-1-i)%every===0?parse(x.id).getDate():''}</span>`).join('')}</div>`:'<div class="empty">Belum ada penjualan di periode ini.</div>';
 const hs=Object.keys(s.hr).map(Number);
 if(hs.length){const lo=Math.min(...hs),hi=Math.max(...hs),hm=Math.max(...Object.values(s.hr));let top=lo;for(const h of hs)if(s.hr[h]>s.hr[top])top=h;
  const bars=[];for(let h=lo;h<=hi;h++)bars.push(`<i style="height:${(s.hr[h]||0)/hm*100}%" title="${pad(h)}.00: ${s.hr[h]||0} cup"></i>`);
  $('hrBox').innerHTML=`<div class="row"><span>Paling laku</span><b>${pad(top)}.00–${pad(top+1)}.00</b></div><div class="hrs">${bars.join('')}</div><div class="xl"><span style="text-align:start">${pad(lo)}.00</span><span style="text-align:end">${pad(hi)}.00</span></div>`}
 else $('hrBox').innerHTML='<div style="color:var(--mut);font-size:14px">Muncul otomatis dari jam setiap kali kamu tap + di hari yang sama.</div>'}
$('tabs').addEventListener('click',e=>{const b=e.target.closest('button');if(!b)return;range=b.dataset.r;
 for(const x of $('tabs').children)x.setAttribute('aria-pressed',x===b);renderRekap()});

/* ---------- riwayat ---------- */
const histDays=()=>Object.keys(days).filter(k=>has(days[k])).sort().reverse();
function renderHist(){const ks=histDays(),list=showAll?ks:ks.slice(0,30);
 $('hempty').hidden=!!ks.length;$('hist').hidden=!ks.length;$('hmore').hidden=showAll||ks.length<=30;
 $('hbody').innerHTML=list.map(id=>{const d=days[id],s=(d.c.bawa?d.c.bawa-d.c.laku:0)+(d.a.bawa?d.a.bawa-d.a.laku:0);
  return`<tr data-id="${id}" class="${id===cur?'cur':''}"><td>${fmtS(id)}</td><td class="n">${d.c.laku} / ${d.c.bawa}</td><td class="n">${d.a.laku} / ${d.a.bawa}</td><td class="n">${s}</td><td class="n">${rp(omz(d))}</td></tr>`}).join('')}
$('hbody').addEventListener('click',e=>{const r=e.target.closest('tr');if(!r)return;go(r.dataset.id);window.scrollTo({top:0,behavior:'smooth'})});
$('hmore').onclick=()=>{showAll=true;renderHist()};
function csv(){return['Tanggal,Creamy dibawa,Creamy terjual,Harga Creamy,Aren dibawa,Aren terjual,Harga Aren,Omzet']
 .concat(histDays().reverse().map(id=>{const d=days[id];return[id,d.c.bawa,d.c.laku,d.c.harga,d.a.bawa,d.a.laku,d.a.harga,omz(d)].join(',')})).join('\n')}
$('copy').onclick=()=>{const t=csv(),show=()=>{const o=$('csvOut');o.hidden=false;o.value=t;o.select();toast('Salin manual dari kotak di bawah')};
 if(navigator.clipboard)navigator.clipboard.writeText(t).then(()=>toast('CSV tersalin, tinggal paste ke Sheets/Excel')).catch(show);else show()};

/* ---------- pengaturan ---------- */
for(const k of['pc','pa','hc','ha'])$(k).addEventListener('input',e=>{set[k]=num(e.target.value);
 if(k==='pc'||k==='pa'){const v=k==='pc'?'c':'a';for(const id in days){const d=days[id];if(!d[v].harga&&set[k]&&has(d)){d[v].harga=set[k];enqueue({t:'day',day:copy(d)})}}}
 enqueue({t:'set',set:{...set}});render()});
function renderSet(){for(const k of['pc','pa','hc','ha'])setVal($(k),set[k])}

/* ---------- login ---------- */
function showLogin(msg){$('login').hidden=false;$('lSrv').hidden=!!API_DEFAULT;$('lMsg').textContent=msg||'';$('lUrl').value=conn.url;
 if(!conn.url)$('lSrv').open=true;if(conn.user&&!$('lId').value)$('lId').value=conn.user;
 setTimeout(()=>($('lId').value?$('lPw'):$('lId')).focus(),50)}
$('lform').addEventListener('submit',async e=>{e.preventDefault();
 const id=$('lId').value.trim(),pw=$('lPw').value,url=$('lUrl').value.trim();
 if(url)conn.url=url;
 if(!conn.url){$('lMsg').textContent='Isi URL server dulu di Pengaturan server';$('lSrv').open=true;return}
 if(!id||!pw){$('lMsg').textContent='Isi ID dan password';return}
 $('lBtn').disabled=true;$('lBtn').textContent='Memeriksa…';$('lMsg').textContent='';
 try{const j=await api('POST',{action:'login',id,pw},true);
  conn.session=j.session;conn.user=id;lastErr='';persist();
  $('lPw').value='';$('login').hidden=true;
  await pull();await flush();toast('Halo '+id+', data sudah dimuat dari Google Sheet')}
 catch(err){$('lMsg').textContent=netMsg(err)}
 $('lBtn').disabled=false;$('lBtn').textContent='Masuk'});
$('logout').onclick=async()=>{
 if(queue.length){await flush();if(queue.length){$('cMsg').style.color='var(--acc)';$('cMsg').textContent=`Masih ada ${queue.length} perubahan yang belum terkirim. Tunggu sinyal bagus, lalu coba keluar lagi.`;return}}
 const s=conn.session;conn.session='';
 try{await api('POST',{action:'logout',token:s},true)}catch(e){}
 days={};stok=[];queue=[];loaded=false;persist();render();showLogin('Kamu sudah keluar.')};
$('cSync').onclick=async()=>{await flush();if(!queue.length){await pull();toast(lastErr?'Gagal: '+lastErr:'Sudah sinkron dengan Google Sheet')}};

function render(){renderDay();renderGudang();renderRekap();renderHist();renderSet();status()}
render();

addEventListener('online',()=>{lastErr='';flush()});
addEventListener('offline',()=>{lastErr='Offline';status()});
document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible'&&conn.session){if(queue.length)flush();else pull()}});
setInterval(()=>{if(queue.length&&!syncing)flush()},20000);
if(conn.session)pull().then(flush);else showLogin('');
}

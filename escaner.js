/* Escáner de cartas en directo · página suelta (sin Claude y sin el resto de la app).
   Archivos al lado: reconocer.js (motor), motor.js (worker), firmas.bin (firmas de las 446 cartas), datos.json
   (precios del mercado con fuente y fecha), m0..m4.webp (miniaturas). Guarda solo en localStorage de este navegador. */
(function(){
'use strict';
const $=id=>document.getElementById(id);
const ASP=63/88,K_LOTE='nm_val_web_lote',K_CAR='nm_val_web_cartera',K_SON='nm_val_web_sonido';
const esc=s=>String(s==null?'':s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const eur=v=>v==null||isNaN(v)?'–':Number(v).toLocaleString('es-ES',{minimumFractionDigits:2,maximumFractionDigits:2})+' €';
const fecha=s=>{const m=/^(\d{4})-(\d{2})-(\d{2})$/.exec(s||'');return m?m[3]+'/'+m[2]+'/'+m[1]:''};
const leer=(k,d)=>{try{const v=JSON.parse(localStorage.getItem(k));return v==null?d:v}catch(_){return d}};
const guardar=(k,v)=>{try{localStorage.setItem(k,JSON.stringify(v));return true}catch(_){aviso('No se ha podido guardar en este navegador (¿modo privado o sin espacio?).');return false}};
const aviso=t=>{const a=$('aviso');a.textContent=t||'';a.hidden=!t};

/* ---------------- datos ---------------- */
let D=null,IMP=null,POR_IM=null,POR_COD=null,LAND=null;
const codigo=im=>(/^((?:KS|SS)-M?\d+)/.exec(im||'')||[])[1]||im;
function prepararDatos(d){D=d;IMP=new Map();POR_IM=new Map();POR_COD=new Map();LAND=new Set(d.land);
  const ord=(a,b)=>(b.vt||0)-(a.vt||0)||String(a.s).localeCompare(String(b.s));
  d.imp.forEach(r=>{IMP.set(r.n,r);if(r.im){(POR_IM.get(r.im)||POR_IM.set(r.im,[]).get(r.im)).push(r);const c=codigo(r.im);(POR_COD.get(c)||POR_COD.set(c,[]).get(c)).push(r)}});
  POR_IM.forEach(v=>v.sort(ord));POR_COD.forEach(v=>v.sort(ord))}
/* impresiones posibles para una imagen: primero las de esa misma foto, luego el resto de la carta */
function impresiones(i){const im=D.names[i],a=POR_IM.get(im)||[],b=(POR_COD.get(codigo(im))||[]).filter(r=>a.indexOf(r)<0);return a.concat(b)}
const impTxt=r=>(D.ed[r.s]||r.s)+' · '+r.no+' · '+(D.rar[r.r]||r.r)+(r.v?' · '+r.v:'');
function nombre(it){const r=it.n!=null&&IMP.get(it.n);if(r)return r.nm+(r.sub?' · '+r.sub:'');return D.names[it.i]||'¿?'}
const precio=it=>{const r=it.n!=null&&IMP.get(it.n);return r&&r.p!=null?r.p:null};
function th(i,el){if(i==null||i<0){el.style.backgroundImage='none';return}
  el.style.backgroundImage='url(m'+Math.floor(i/100)+'.webp)';el.style.backgroundPosition=((i%10)*100/9)+'% '+(Math.floor((i%100)/10)*100/9)+'%'}
const thHtml=i=>`<span class="th" style="background-image:url(m${Math.floor(i/100)}.webp);background-position:${(i%10)*100/9}% ${Math.floor((i%100)/10)*100/9}%"></span>`;

/* ---------------- lote y cartera (localStorage) ---------------- */
const nuevoId=()=>Date.now().toString(36)+Math.random().toString(36).slice(2,7);
const lote=()=>{const v=leer(K_LOTE,[]);return Array.isArray(v)?v.filter(x=>x&&Number.isInteger(x.i)):[]};
const cartera=()=>{const v=leer(K_CAR,[]);return Array.isArray(v)?v.filter(x=>x&&Number.isInteger(x.i)):[]};
function suma(L){let t=0,n=0,sin=0;L.forEach(x=>{const q=Math.max(1,x.q|0);n+=q;const p=precio(x);if(p==null)sin+=q;else t+=p*q});return {t,n,sin}}
function anadirLote(i){const L=lote(),pr=impresiones(i)[0],n=pr?pr.n:null,o=L.find(x=>x.i===i&&x.n===n);
  if(o){o.q=Math.min(99,o.q+1);guardar(K_LOTE,L);return o}
  const it={id:nuevoId(),i,n,q:1,ts:Date.now()};L.push(it);guardar(K_LOTE,L);return it}

/* ---------------- motor: worker con plan B en el hilo principal ---------------- */
let META=null,BUF=null,REFS_MAIN=null,W=null,W_OK=false,listo=false,pend=new Map(),sec=0;
async function cargar(){
  try{
    const [rd,rf]=await Promise.all([fetch('datos.json'),fetch('firmas.bin')]);
    if(!rd.ok||!rf.ok)throw new Error('no se han podido descargar los datos ('+(rd.ok?rf.status:rd.status)+')');
    prepararDatos(await rd.json());
    const ab=await rf.arrayBuffer(),hl=new DataView(ab).getUint32(0,true);
    META=JSON.parse(new TextDecoder().decode(new Uint8Array(ab,4,hl)));BUF=ab.slice(4+hl);
    if(META.n.length!==D.names.length)throw new Error('las firmas no corresponden a estos datos');
    await arrancarMotor();listo=true;
    $('carga').textContent='Listo: reconoce '+META.n.length+' cartas. Precios a '+fecha(D.fecha)+'.';
    $('fuente').textContent='Precios: '+D.fuente+'. Datos del '+fecha(D.fecha)+'. El precio de referencia de cada carta dice de qué ventas sale; si no hay ventas, no se suma.';
    pintar()}
  catch(e){$('carga').textContent='';aviso('No se ha podido preparar el escáner: '+(e&&e.message||e)+'. Recarga la página.')}}
function arrancarMotor(){return new Promise(ok=>{
  const plan_b=()=>{if(!REFS_MAIN)REFS_MAIN=VREC.unpack(META,BUF.slice(0));W=null;W_OK=false;ok()};
  try{W=new Worker('motor.js')}catch(_){plan_b();return}
  const t=setTimeout(()=>{try{W.terminate()}catch(_){}plan_b()},8000);
  W.onerror=()=>{clearTimeout(t);try{W.terminate()}catch(_){}plan_b()};
  W.onmessage=e=>{const m=e.data;
    if(m.tipo==='listo'){clearTimeout(t);W_OK=true;W.onmessage=recibir;ok()}
    else if(m.tipo==='error'){clearTimeout(t);plan_b()}};
  W.postMessage({tipo:'firmas',meta:META,buf:BUF.slice(0)})})}
function recibir(e){const m=e.data;if(m.tipo!=='res')return;const f=pend.get(m.id);if(f){pend.delete(m.id);f(m)}}
function analizar(img,rect){
  if(W_OK)return new Promise(ok=>{const id=++sec;pend.set(id,ok);W.postMessage({tipo:'foto',id,px:img.data,w:img.width,h:img.height,rect},[img.data.buffer])});
  const t0=performance.now(),top=VREC.directo({px:img.data,w:img.width,h:img.height,ch:4},REFS_MAIN,rect).slice(0,6).map(x=>({i:x.i,g:x.g,score:x.score}));
  return Promise.resolve({top,ms:performance.now()-t0})}

/* ---------------- directo ---------------- */
const ERR={NotAllowedError:'No hay permiso para usar la cámara. Revisa el permiso de cámara de esta página en el navegador y vuelve a intentarlo.',
  NotFoundError:'Este dispositivo no tiene ninguna cámara disponible.',
  NotReadableError:'La cámara está ocupada por otra aplicación. Ciérrala y vuelve a intentarlo.',
  OverconstrainedError:'La cámara no admite los ajustes pedidos.',
  SecurityError:'El navegador bloquea la cámara en esta página.',
  AbortError:'La cámara no ha llegado a abrirse. Vuelve a intentarlo.'};
const V=$('v'),CV=document.createElement('canvas'),CX=CV.getContext('2d',{willReadFrequently:true});
const DIR={on:false,stream:null,cara:'environment',luz:false,tm:0,seg:null,ms:[],ultima:null,sonido:leer(K_SON,true),ac:null,okTm:0};
function marco(){const r=$('directo').getBoundingClientRect(),ew=r.width,eh=r.height,gh=Math.min(eh*0.6,ew*0.84/ASP),gw=gh*ASP;
  return {x:(ew-gw)/2,y:(eh-gh)/2,w:gw,h:gh,ew,eh}}
function colocar(){const m=marco(),el=$('marco');el.style.left=m.x+'px';el.style.top=m.y+'px';el.style.width=m.w+'px';el.style.height=m.h+'px';
  $('pista').style.top=(m.y+m.h+10)+'px'}
/* marco de la pantalla → píxeles del vídeo (object-fit: cover) */
function marcoVideo(){const m=marco(),vw=V.videoWidth,vh=V.videoHeight,s=Math.max(m.ew/vw,m.eh/vh),ox=(m.ew-vw*s)/2,oy=(m.eh-vh*s)/2;
  return {vw,vh,r:{x:(m.x-ox)/s,y:(m.y-oy)/s,w:m.w/s,h:m.h/s}}}
async function abrir(){aviso('');
  if(!window.isSecureContext){aviso('La cámara solo funciona si la página se abre con https.');return}
  if(!navigator.mediaDevices||!navigator.mediaDevices.getUserMedia){aviso('Este navegador no permite abrir la cámara desde una página web.');return}
  if(!DIR.ac&&(window.AudioContext||window.webkitAudioContext)){try{DIR.ac=new (window.AudioContext||window.webkitAudioContext)()}catch(_){}}
  try{if(DIR.ac&&DIR.ac.state==='suspended')DIR.ac.resume()}catch(_){}
  $('directo').hidden=false;document.body.style.overflow='hidden';colocar();$('pausa').hidden=true;
  try{await encender()}catch(e){cerrarDirecto();aviso(ERR[e&&e.name]||('No se ha podido abrir la cámara ('+(e&&e.name||e)+').'));return}
  DIR.seg=VREC.seguidor({min:0.65,margen:0.05,n:3,salida:2});DIR.on=true;pintarDirecto();bucle()}
async function encender(){apagar();
  const s=await navigator.mediaDevices.getUserMedia({audio:false,video:{facingMode:{ideal:DIR.cara},width:{ideal:1280},height:{ideal:720}}});
  DIR.stream=s;V.srcObject=s;try{await V.play()}catch(_){}
  const t=s.getVideoTracks()[0];let caps={};try{caps=t.getCapabilities?t.getCapabilities():{}}catch(_){}
  $('luz').hidden=!caps.torch;DIR.luz=false;$('luz').textContent='Linterna';
  try{const ds=await navigator.mediaDevices.enumerateDevices();$('cambiar').hidden=ds.filter(d=>d.kind==='videoinput').length<2}catch(_){$('cambiar').hidden=true}}
function apagar(){if(DIR.stream){DIR.stream.getTracks().forEach(t=>t.stop());DIR.stream=null}V.srcObject=null}
function pausar(txt){DIR.on=false;clearTimeout(DIR.tm);apagar();$('pausa-t').textContent=txt||'Cámara en pausa.';$('pausa').hidden=false}
async function reanudar(){$('pausa').hidden=true;try{await encender();DIR.on=true;DIR.seg.soltar();bucle()}catch(e){pausar(ERR[e&&e.name]||'No se ha podido abrir la cámara.')}}
function cerrarDirecto(){DIR.on=false;clearTimeout(DIR.tm);apagar();$('directo').hidden=true;document.body.style.overflow='';$('ultima').hidden=true;pintar()}
const INTERVALO=140;
async function bucle(){if(!DIR.on)return;const t0=performance.now();
  if(listo&&V.readyState>=2&&V.videoWidth){
    const mv=marcoVideo(),Z=VREC.zona(mv.vw,mv.vh,mv.r);
    if(CV.width!==Z.ow||CV.height!==Z.oh){CV.width=Z.ow;CV.height=Z.oh}
    CX.drawImage(V,Z.x0,Z.y0,Z.cw,Z.chh,0,0,Z.ow,Z.oh);
    let img=null;try{img=CX.getImageData(0,0,Z.ow,Z.oh)}catch(_){pausar('El navegador no deja leer la imagen de la cámara.');return}
    const r=await analizar(img,Z.rect);if(!DIR.on)return;
    DIR.ms.push(r.ms);if(DIR.ms.length>20)DIR.ms.shift();
    const med=DIR.ms.slice().sort((a,b)=>a-b)[DIR.ms.length>>1];
    DIR.seg.o.n=med>220?2:3;                     // en móviles lentos, 2 fotogramas seguidos bastan para no pasar de ~1 s
    $('diag').textContent=Math.round(med)+' ms por fotograma';
    procesar(DIR.seg.paso(r.top))}
  DIR.tm=setTimeout(bucle,Math.max(20,INTERVALO-(performance.now()-t0)))}
function procesar(e){const mk=$('marco');
  if(e.estado==='nueva'){const it=anadirLote(e.i);DIR.ultima=it.id;aviso('');
    mk.className='marco ok';clearTimeout(DIR.okTm);DIR.okTm=setTimeout(()=>mk.className='marco',700);$('prog').style.width='0';
    pitar();if(navigator.vibrate)try{navigator.vibrate(60)}catch(_){}
    $('pista').textContent='Hecho. Pasa a la siguiente';pintarDirecto();return}
  if(mk.className!=='marco ok')mk.className=e.estado==='viendo'?'marco viendo':'marco';
  $('prog').style.width=e.estado==='viendo'?Math.round(e.prog*100)+'%':'0';
  $('pista').textContent=e.estado==='viendo'?'Reconociendo…':e.estado==='misma'?'Contada. Retira la carta o pulsa +1 si tienes otra igual':(lote().length?'Siguiente carta':'Pon una carta dentro del marco')}
function pitar(){if(!DIR.sonido||!DIR.ac)return;try{const o=DIR.ac.createOscillator(),g=DIR.ac.createGain(),t=DIR.ac.currentTime;
  o.type='sine';o.frequency.value=880;g.gain.setValueAtTime(0.0001,t);g.gain.exponentialRampToValueAtTime(0.12,t+0.01);g.gain.exponentialRampToValueAtTime(0.0001,t+0.12);
  o.connect(g).connect(DIR.ac.destination);o.start(t);o.stop(t+0.13)}catch(_){}}
function pintarDirecto(){const L=lote(),s=suma(L);$('d-n').textContent=s.n;$('d-tot').textContent=eur(s.t);
  $('sonido').setAttribute('aria-pressed',DIR.sonido?'true':'false');$('sonido').textContent=DIR.sonido?'Sonido':'Sin sonido';
  const it=L.find(x=>x.id===DIR.ultima);if(!it){$('ultima').hidden=true;return}
  $('ultima').hidden=false;th(it.i,$('u-th'));$('u-nm').textContent=nombre(it)+(it.q>1?' ×'+it.q:'');
  const p=precio(it),r=IMP.get(it.n);$('u-pr').textContent=(r?impTxt(r)+' · ':'')+(p==null?'sin precio (sin ventas)':eur(p))}

/* ---------------- revisión y cartera ---------------- */
function fila(it,donde){const r=it.n!=null?IMP.get(it.n):null,p=precio(it),ops=impresiones(it.i);
  const sel=ops.length>1?`<select data-acc="imp" data-id="${esc(it.id)}" data-donde="${donde}" aria-label="Impresión">${ops.map(o=>`<option value="${o.n}"${o.n===it.n?' selected':''}>${esc(impTxt(o)+(o.p!=null?' · '+eur(o.p):''))}</option>`).join('')}</select>`:(r?`<div class="d">${esc(impTxt(r))}</div>`:'');
  const det=[];if(r){if(r.t)det.push('Referencia: '+r.t);if(r.u)det.push('Última venta '+eur(r.u[1])+' el '+fecha(r.u[0]));if(r.lo!=null&&r.hi!=null&&r.vt>1)det.push('Entre '+eur(r.lo)+' y '+eur(r.hi));if(r.a!=null)det.push('A la venta desde '+eur(r.a)+' (anuncio activo)');
    if(r.g&&r.g.length)det.push('Gradeadas: '+r.g.slice(-3).reverse().map(g=>g[2]+' '+eur(g[1])+' ('+fecha(g[0])+')').join(' · '))}
  return `<div class="item">${thHtml(it.i)}<div><h3>${esc(nombre(it))}</h3>${sel}<div class="d">${esc(det.join(' · ')||'Sin ventas registradas')}</div>
    <div class="cant"><button class="peq" type="button" data-acc="menos" data-id="${esc(it.id)}" data-donde="${donde}" aria-label="Una menos">−</button><span>${it.q}</span><button class="peq" type="button" data-acc="mas" data-id="${esc(it.id)}" data-donde="${donde}" aria-label="Una más">+</button><button class="peq" type="button" data-acc="quitar" data-id="${esc(it.id)}" data-donde="${donde}">Quitar</button></div></div>
    <div class="pr">${p==null?'<small>sin precio</small>':eur(p*it.q)+(it.q>1?`<small>${eur(p)} c/u</small>`:'')}</div></div>`}
function pintar(){if(!D)return;
  const L=lote(),sl=suma(L);$('s-lote').hidden=!L.length;
  $('lote-n').textContent=sl.n+(sl.n===1?' carta':' cartas')+(sl.sin?' ('+sl.sin+' sin precio)':'');$('lote-tot').textContent=eur(sl.t);
  $('lote-lista').innerHTML=L.slice().reverse().map(x=>fila(x,'lote')).join('');
  const C=cartera(),sc=suma(C);$('car-n').textContent=sc.n+(sc.n===1?' carta':' cartas');$('car-tot').textContent=eur(sc.t);
  $('car-nota').textContent=C.length?('Valor con los precios de referencia del '+fecha(D.fecha)+(sc.sin?'; '+sc.sin+' sin precio no suman':'')+'.'):'';
  $('car-lista').innerHTML=C.length?C.slice().reverse().map(x=>fila(x,'car')).join(''):'<p class="vacio">Aún no hay cartas. Abre el escáner y pásalas por delante de la cámara.</p>';
  $('car-csv').disabled=$('car-borrar').disabled=!C.length}
function tocar(donde,id,fn){const k=donde==='car'?K_CAR:K_LOTE,L=donde==='car'?cartera():lote(),j=L.findIndex(x=>x.id===id);if(j<0)return;fn(L,j);guardar(k,L);pintar()}
document.addEventListener('click',e=>{const b=e.target.closest('button[data-acc]');if(!b)return;const {acc,id,donde}=b.dataset;
  if(acc==='mas')tocar(donde,id,(L,j)=>L[j].q=Math.min(99,L[j].q+1));
  else if(acc==='menos')tocar(donde,id,(L,j)=>{if(L[j].q>1)L[j].q--});
  else if(acc==='quitar'){if(donde==='car'&&!confirm('¿Quitar esta carta de la cartera?'))return;tocar(donde,id,(L,j)=>L.splice(j,1))}});
document.addEventListener('change',e=>{const s=e.target.closest('select[data-acc="imp"]');if(!s)return;const n=Number(s.value);if(!IMP.has(n))return;tocar(s.dataset.donde,s.dataset.id,(L,j)=>L[j].n=n)});
function csv(L){const num=v=>v==null?'':String(Math.round(v*100)/100).replace('.',',');const q=s=>'"'+String(s==null?'':s).replace(/"/g,'""')+'"';
  const out=[['carta','edicion','numero','rareza','variante','cantidad','precio_referencia','total','como_se_calcula','fecha_datos'].join(';')];
  L.forEach(it=>{const r=IMP.get(it.n)||{},p=precio(it);out.push([q(nombre(it)),q(D.ed[r.s]||r.s||''),q(r.no||''),q(D.rar[r.r]||r.r||''),q(r.v||''),it.q,num(p),num(p==null?null:p*it.q),q(r.t||'sin ventas'),q(fecha(D.fecha))].join(';'))});
  return out.join('\r\n')}
async function copiar(txt){try{await navigator.clipboard.writeText(txt);aviso('');alert('Copiado. Pégalo en una hoja de cálculo.')}
  catch(_){const t=document.createElement('textarea');t.value=txt;t.style.cssText='position:fixed;inset:10% 5%;z-index:20;width:90%;height:60%';document.body.appendChild(t);t.select();
    alert('No se ha podido copiar solo: el texto queda seleccionado, cópialo a mano. Toca fuera para cerrarlo.');t.addEventListener('blur',()=>t.remove())}}

/* ---------------- botones ---------------- */
$('abrir').addEventListener('click',abrir);
$('salir').addEventListener('click',cerrarDirecto);
$('terminar').addEventListener('click',()=>{cerrarDirecto();const s=$('s-lote');if(!s.hidden)s.scrollIntoView({behavior:'smooth'})});
$('reanudar').addEventListener('click',reanudar);
$('sonido').addEventListener('click',()=>{DIR.sonido=!DIR.sonido;guardar(K_SON,DIR.sonido);pintarDirecto()});
$('u-desh').addEventListener('click',()=>{const L=lote(),j=L.findIndex(x=>x.id===DIR.ultima);if(j<0)return;
  if(L[j].q>1)L[j].q--;else{L.splice(j,1);DIR.ultima=null}guardar(K_LOTE,L);pintarDirecto();$('pista').textContent='Deshecho'});
$('u-mas').addEventListener('click',()=>{const L=lote(),j=L.findIndex(x=>x.id===DIR.ultima);if(j<0)return;L[j].q=Math.min(99,L[j].q+1);guardar(K_LOTE,L);pintarDirecto()});
$('cambiar').addEventListener('click',async()=>{DIR.cara=DIR.cara==='environment'?'user':'environment';try{await encender();DIR.seg.soltar()}catch(e){pausar(ERR[e&&e.name]||'No se ha podido cambiar de cámara.')}});
$('luz').addEventListener('click',async()=>{const t=DIR.stream&&DIR.stream.getVideoTracks()[0];if(!t)return;DIR.luz=!DIR.luz;
  try{await t.applyConstraints({advanced:[{torch:DIR.luz}]});$('luz').textContent=DIR.luz?'Apagar linterna':'Linterna'}catch(_){DIR.luz=false;$('luz').textContent='Linterna';$('luz').hidden=true}});
$('lote-add').addEventListener('click',()=>{const L=lote();if(!L.length)return;const C=cartera();
  L.forEach(x=>{const o=C.find(c=>c.n===x.n&&c.i===x.i);if(o)o.q=Math.min(999,o.q+x.q);else C.push({id:x.id,i:x.i,n:x.n,q:x.q,ts:x.ts})});
  if(guardar(K_CAR,C)){guardar(K_LOTE,[]);pintar();$('s-cartera').scrollIntoView({behavior:'smooth'})}});
$('lote-seguir').addEventListener('click',abrir);
$('lote-vaciar').addEventListener('click',()=>{if(confirm('¿Descartar las cartas escaneadas sin añadirlas a la cartera?')){guardar(K_LOTE,[]);pintar()}});
$('car-csv').addEventListener('click',()=>copiar(csv(cartera())));
$('car-borrar').addEventListener('click',()=>{if(confirm('¿Vaciar toda la cartera? No se puede deshacer.')){guardar(K_CAR,[]);pintar()}});
addEventListener('resize',()=>{if(!$('directo').hidden)colocar()});
document.addEventListener('visibilitychange',()=>{if(document.hidden&&DIR.on)pausar('Cámara en pausa mientras no mirabas la página.')});
addEventListener('pagehide',()=>{DIR.on=false;apagar()});
addEventListener('storage',e=>{if(e.key===K_LOTE||e.key===K_CAR)pintar()});
cargar();
})();

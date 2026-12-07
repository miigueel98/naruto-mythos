/* ===== Reconocimiento visual de cartas (Valoraciones) =====
   Motor puro: trabaja con píxeles (RGBA o RGB), sin canvas, para poder medirlo en node.
   Firma de cada carta: rejilla de medias de color (luz + dos ejes de color), con paso alto en la luz
   (quita brillos y sombras suaves) y normalizada; en dos tamaños: gruesa 7×10 para cribar y fina
   14×20 para afinar. Búsqueda: hipótesis de dónde está la carta (tamaño, posición, ±5°), primero
   derecha y, si no convence, girada 90/180/270°; criba con la firma gruesa, afinado local con la
   fina y nota final descartando el 20 % de celdas que más discrepan (reflejos, dedos, funda).
   Medida y semillas: datos/valoraciones/MEDIDA.md. */
const VREC=(function(){
'use strict';
const ASP=63/88;                  // ancho/alto de una carta
const G1=[7,10],G2=[14,20];       // rejillas (ancho×alto en vertical)
const CW=0.55;                    // peso de los ejes de color frente a la luz
let KEEP=60;
let HP=0.7,HPC=0,R_HP=1;          // paso alto de la firma
let ROB=0.2;                      // fracción de celdas que se descartan al puntuar

/* imagen integral por canal (luz, rojo-verde, azul-amarillo) */
function integral(px,w,h,ch,rx,ry,iw){
  rx=rx||0;ry=ry||0;iw=iw||w;
  const W=w+1,n=W*(h+1),I=[new Float64Array(n),new Float64Array(n),new Float64Array(n)];
  for(let y=0;y<h;y++){let s0=0,s1=0,s2=0;const o=((y+ry)*iw+rx)*ch,r=(y+1)*W,p=y*W;
    for(let x=0;x<w;x++){const k=o+x*ch,R=px[k],Gg=px[k+1],B=px[k+2];
      s0+=(R+Gg+B)/3;s1+=(R-Gg)/2;s2+=(R+Gg-2*B)/4;
      I[0][r+x+1]=I[0][p+x+1]+s0;I[1][r+x+1]=I[1][p+x+1]+s1;I[2][r+x+1]=I[2][p+x+1]+s2}}
  return {I,w,h,W}}
function box(T,c,x0,y0,x1,y1){
  x0=x0<0?0:x0>T.w?T.w:x0;x1=x1<0?0:x1>T.w?T.w:x1;y0=y0<0?0:y0>T.h?T.h:y0;y1=y1<0?0:y1>T.h?T.h:y1;
  x0|=0;y0|=0;x1=Math.ceil(x1);y1=Math.ceil(y1);if(x1<=x0)x1=Math.min(T.w,x0+1),x0=Math.min(x0,x1-1);if(y1<=y0)y1=Math.min(T.h,y0+1),y0=Math.min(y0,y1-1);
  const I=T.I[c],W=T.W,a=(x1-x0)*(y1-y0);return a>0?(I[y1*W+x1]-I[y0*W+x1]-I[y1*W+x0]+I[y0*W+x0])/a:0}
/* normaliza una firma: cada canal a media 0; luz a desviación 1; color con la misma escala (con suelo) */
function norm(v,n){
  for(let c=0;c<3;c++){let m=0;for(let i=0;i<n;i++)m+=v[c*n+i];m/=n;for(let i=0;i<n;i++)v[c*n+i]-=m}
  let s=0;for(let i=0;i<n;i++)s+=v[i]*v[i];s=Math.sqrt(s/n)||1;
  for(let c=0;c<3;c++){let sc=0;for(let i=0;i<n;i++)sc+=v[c*n+i]*v[c*n+i];sc=Math.sqrt(sc/n);
    const d=c===0?s:Math.max(sc,s*0.35,6),wt=c===0?1:CW;for(let i=0;i<n;i++)v[c*n+i]*=wt/d}
  let t=0;for(let i=0;i<v.length;i++)t+=v[i]*v[i];t=Math.sqrt(t)||1;for(let i=0;i<v.length;i++)v[i]/=t;return v}
/* firma de una ventana: centro (cx,cy), tamaño de la carta (ancho,alto en su propia orientación),
   giro total en radianes. La rejilla va en el sistema de la carta. */
function sig(T,g,cx,cy,cw,chh,ang,out){
  const gw=g[0],gh=g[1],n=gw*gh,v=out||new Float32Array(3*n),co=Math.cos(ang),si=Math.sin(ang);
  const bw=cw/gw,bh=chh/gh,ac=Math.abs(co),as=Math.abs(si),hw=(bw*ac+bh*as)/2,hh=(bw*as+bh*ac)/2;
  for(let j=0;j<gh;j++)for(let i=0;i<gw;i++){const u=((i+.5)/gw-.5)*cw,w=((j+.5)/gh-.5)*chh;
    const x=cx+u*co-w*si,y=cy+u*si+w*co,k=j*gw+i;
    v[k]=box(T,0,x-hw,y-hh,x+hw,y+hh);v[n+k]=box(T,1,x-hw,y-hh,x+hw,y+hh);v[2*n+k]=box(T,2,x-hw,y-hh,x+hw,y+hh)}
  if(HP)hipass(v,gw,gh);
  return norm(v,n)}
/* resta a cada celda una parte de la media de su entorno: quita brillos y sombras suaves */
function hipass(v,gw,gh){const n=gw*gh,t=new Float32Array(n);
  for(let c=0;c<(HPC?3:1);c++){const o=c*n;
    for(let j=0;j<gh;j++)for(let i=0;i<gw;i++){let s=0,m=0;
      for(let b=-R_HP;b<=R_HP;b++)for(let a=-R_HP;a<=R_HP;a++){const x=i+a,y=j+b;if(x>=0&&y>=0&&x<gw&&y<gh){s+=v[o+y*gw+x];m++}}t[j*gw+i]=s/m}
    for(let k=0;k<n;k++)v[o+k]-=HP*t[k]}}
const dot=(a,b)=>{let s=0;for(let i=0;i<a.length;i++)s+=a[i]*b[i];return s};
const tr=g=>[g[1],g[0]];
/* parecido robusto: descarta la fracción de celdas que más discrepan (reflejos, dedos, funda)
   y vuelve a centrar y comparar con el resto */
function robust(q,r,n,frac){
  const d=new Float32Array(n);for(let k=0;k<n;k++){let s=0;for(let c=0;c<3;c++){const e=q[c*n+k]-r[c*n+k];s+=e*e}d[k]=s}
  const th=Float32Array.from(d).sort()[Math.floor(n*(1-frac))-1];
  let qq=0,rr=0,qr=0;
  for(let c=0;c<3;c++){let mq=0,mr=0,m=0;for(let k=0;k<n;k++)if(d[k]<=th){mq+=q[c*n+k];mr+=r[c*n+k];m++}mq/=m;mr/=m;
    for(let k=0;k<n;k++)if(d[k]<=th){const a=q[c*n+k]-mq,b=r[c*n+k]-mr;qq+=a*a;rr+=b*b;qr+=a*b}}
  return qr/Math.sqrt(qq*rr||1)}

/* referencias: recorta la carta dentro de su celda de la hoja (las misiones van apaisadas con bandas).
   Se calcula celda a celda para no gastar memoria en el móvil. */
function refFrom(px,w,ch,x0,y0,cw,chh,land){
  const k0=((y0+2)*w+x0+2)*ch,bg=[px[k0],px[k0+1],px[k0+2]];
  const dif=(x,y)=>{const k=((y0+y)*w+x0+x)*ch;return Math.abs(px[k]-bg[0])+Math.abs(px[k+1]-bg[1])+Math.abs(px[k+2]-bg[2])>40};
  let top=0,bot=chh-1,lef=0,rig=cw-1;
  const rowOn=y=>{let c=0;for(let x=0;x<cw;x+=2)if(dif(x,y))c++;return c>cw/2*0.3};
  const colOn=x=>{let c=0;for(let y=top;y<=bot;y+=2)if(dif(x,y))c++;return c>(bot-top)/2*0.3};
  while(top<bot&&!rowOn(top))top++;while(bot>top&&!rowOn(bot))bot--;
  while(lef<rig&&!colOn(lef))lef++;while(rig>lef&&!colOn(rig))rig--;
  if(bot-top<chh*0.3||rig-lef<cw*0.3){top=0;bot=chh-1;lef=0;rig=cw-1}
  const T=integral(px,cw,chh,ch,x0,y0,w);
  const cx=(lef+rig+1)/2,cy=(top+bot+1)/2,ww=rig-lef+1,hh=bot-top+1;
  const g1=land?tr(G1):G1,g2=land?tr(G2):G2;
  return {land:!!land,c:sig(T,g1,cx,cy,ww,hh,0),f:sig(T,g2,cx,cy,ww,hh,0)}}
/* una hoja: {px,w,h,ch}; celdas de cw×chh, 10 por fila, 100 por hoja. Devuelve las referencias de esa hoja. */
function refsOfSheet(S,si,names,landSet,cw,chh){const out=[];
  for(let k=0;k<100;k++){const i=si*100+k;if(i>=names.length)break;
    const r=refFrom(S.px,S.w,S.ch,(k%10)*cw,Math.floor(k/10)*chh,cw,chh,landSet.has(names[i]));r.i=i;r.n=names[i];out.push(r)}
  return out}
function buildRefs(sheets,names,landSet,cw,chh){const refs=[];sheets.forEach((S,si)=>refs.push(...refsOfSheet(S,si,names,landSet,cw,chh)));return refs}

/* hipótesis de dónde está la carta. rect opcional {x,y,w,h} (recorte manual, en píxeles de la foto);
   rots: giros de base (0..3 = 0/90/180/270°) */
function hyps(w,h,rect,rots){
  const H=[],L=Math.max(w,h),fine=[-5,0,5].map(a=>a*Math.PI/180);
  let ctr=[],sc=null;
  if(rect){const P=[-.08,-.04,0,.04,.08];for(const dx of P)for(const dy of P)ctr.push([rect.x+rect.w/2+dx*rect.w,rect.y+rect.h/2+dy*rect.h])}
  else{const P=[-.14,-.07,0,.07,.14];for(const dx of P)for(const dy of P)ctr.push([w/2+dx*w,h/2+dy*h]);
    sc=[.95,.86,.78,.7,.63,.57,.51,.46].map(f=>f*L)}
  for(const land of [false,true])for(const r of rots)for(const a of fine)for(const [cx,cy] of ctr){
    const alta=!(land^(r&1));               // ¿la carta se ve alta en la foto?
    let sizes;
    if(rect){const long=alta?Math.max(rect.h,rect.w/ASP):Math.max(rect.w,rect.h/ASP);sizes=[.66,.76,.87,1,1.1].map(f=>f*long)}
    else sizes=sc.map(s=>land?s:s);
    for(const s of sizes){if(!rect&&land&&alta===false&&s>w*1.02&&w<h)continue;
      H.push({land,cx,cy,cw:land?s:s*ASP,ch:land?s*ASP:s,ang:r*Math.PI/2+a})}}
  return H}

/* busca. img={px,w,h,ch}. Devuelve [{i,n,score}] de mayor a menor. */
function match(img,refs,opt){
  opt=opt||{};const T=opt.T||integral(img.px,img.w,img.h,img.ch),Hs=opt.H||hyps(img.w,img.h,opt.rect,opt.rots||[0]),NT=opt.topH||3;
  // criba: firma gruesa de cada hipótesis
  const best=new Float32Array(refs.length).fill(-2),top=refs.map(()=>[]);
  const bufP=new Float32Array(3*G1[0]*G1[1]);
  for(let h=0;h<Hs.length;h++){const Q=Hs[h],g=Q.land?tr(G1):G1,v=sig(T,g,Q.cx,Q.cy,Q.cw,Q.ch,Q.ang,bufP);
    for(let r=0;r<refs.length;r++){const R=refs[r];if(R.land!==Q.land)continue;const s=dot(v,R.c);
      const t=top[r];if(t.length<NT||s>t[NT-1][0]){t.push([s,h]);t.sort((a,b)=>b[0]-a[0]);if(t.length>NT)t.pop()}
      if(s>best[r])best[r]=s}}
  const order=[...best.keys()].sort((a,b)=>best[b]-best[a]).slice(0,opt.keep||KEEP);
  // afinado local con la firma fina
  const out=[];
  for(const r of order){const R=refs[r],g=R.land?tr(G2):G2;let bs=-2;
    for(const [,h] of top[r]){let Q={...Hs[h]},cur=dot(sig(T,g,Q.cx,Q.cy,Q.cw,Q.ch,Q.ang),R.f);
      let step=0.06;
      for(let it=0;it<(opt.iters||3);it++){let mej=true;
        while(mej){mej=false;
          const cands=[['cx',step*Q.ch],['cx',-step*Q.ch],['cy',step*Q.ch],['cy',-step*Q.ch],['s',1+step],['s',1/(1+step)],['ang',step*0.7],['ang',-step*0.7]];
          for(const [k,d] of cands){const P={...Q};if(k==='s'){P.cw*=d;P.ch*=d}else P[k]+=d;
            const s=dot(sig(T,g,P.cx,P.cy,P.cw,P.ch,P.ang),R.f);if(s>cur+1e-4){cur=s;Q=P;mej=true}}}
        step/=2}
      const rb=ROB?robust(sig(T,g,Q.cx,Q.cy,Q.cw,Q.ch,Q.ang),R.f,g[0]*g[1],ROB):cur;
      if(rb>bs){bs=rb;R._q=Q}}
    out.push({i:R.i,n:R.n,g:R.g,score:bs,q:R._q})}
  out.sort((a,b)=>b.score-a.score);return out}
/* búsqueda completa: primero derecha; si no convence, prueba la carta girada 90°, 180° y 270° */
function find(img,refs,opt){
  opt=opt||{};const T=integral(img.px,img.w,img.h,img.ch);
  let r=match(img,refs,{...opt,T,rots:[0]});
  if(!r.length||r[0].score<(opt.umbral||0.8)){const r2=match(img,refs,{...opt,T,rots:[1,2,3]});
    const m=new Map();[...r,...r2].forEach(x=>{const o=m.get(x.i);if(!o||x.score>o.score)m.set(x.i,x)});r=[...m.values()].sort((a,b)=>b.score-a.score)}
  return r}

/* ===== modo directo: la carta se sostiene dentro del marco guía (rect, en píxeles de la imagen) =====
   Pocas hipótesis (posición ±5 %, tamaño, ±5°), cartas en vertical y misiones apaisadas o giradas. */
function hypsMarco(rect){
  const H=[],C=[-.05,0,.05],A=[-5,0,5].map(a=>a*Math.PI/180);
  for(const a of A)for(const dx of C)for(const dy of C){const cx=rect.x+rect.w/2+dx*rect.w,cy=rect.y+rect.h/2+dy*rect.h;
    for(const f of [.7,.8,.9,1])H.push({land:false,cx,cy,cw:f*rect.h*ASP,ch:f*rect.h,ang:a});
    for(const f of [.8,.92,1.04])H.push({land:true,cx,cy,cw:f*rect.w,ch:f*rect.w*ASP,ang:a});
    for(const f of [.8,.9,1])H.push({land:true,cx,cy,cw:f*rect.h,ch:f*rect.h*ASP,ang:a+Math.PI/2})}
  return H}
function directo(img,refs,rect,opt){opt=opt||{};
  return match(img,refs,{H:hypsMarco(rect),keep:opt.keep||10,topH:opt.topH||2,iters:opt.iters||2})}
/* recorte y reducción por medias de caja (lo que en el navegador hace drawImage); sale RGB */
function recortar(px,w,h,ch,x0,y0,cw,chh,ow,oh){const out=new Uint8ClampedArray(ow*oh*3),sx=cw/ow,sy=chh/oh;
  for(let y=0;y<oh;y++){const ya=Math.max(0,Math.floor(y0+y*sy)),yb=Math.min(h,Math.max(ya+1,Math.floor(y0+(y+1)*sy)));
    for(let x=0;x<ow;x++){const xa=Math.max(0,Math.floor(x0+x*sx)),xb=Math.min(w,Math.max(xa+1,Math.floor(x0+(x+1)*sx)));
      let r=0,g=0,b=0,m=0;for(let yy=ya;yy<yb;yy++)for(let xx=xa;xx<xb;xx++){const k=(yy*w+xx)*ch;r+=px[k];g+=px[k+1];b+=px[k+2];m++}
      const o=(y*ow+x)*3;m=m||1;out[o]=r/m;out[o+1]=g/m;out[o+2]=b/m}}
  return out}
/* zona que se analiza: el marco con un 12 % de margen, reducida a que el marco mida ALTO px de alto */
const ALTO=200;
function zona(vw,vh,m){const mx=m.w*.12,my=m.h*.12,x0=Math.max(0,m.x-mx),y0=Math.max(0,m.y-my),x1=Math.min(vw,m.x+m.w+mx),y1=Math.min(vh,m.y+m.h+my);
  const k=ALTO/m.h,ow=Math.max(8,Math.round((x1-x0)*k)),oh=Math.max(8,Math.round((y1-y0)*k));
  return {x0,y0,cw:x1-x0,chh:y1-y0,ow,oh,rect:{x:(m.x-x0)*ow/(x1-x0),y:(m.y-y0)*oh/(y1-y0),w:m.w*ow/(x1-x0),h:m.h*oh/(y1-y0)}}}
/* grupos de cartas casi idénticas (misma ilustración): r.g */
function grupos(refs,th){th=th||0.97;const p=refs.map((_,k)=>k),f=k=>p[k]===k?k:(p[k]=f(p[k]));
  for(let a=0;a<refs.length;a++)for(let b=a+1;b<refs.length;b++){if(refs[a].land!==refs[b].land)continue;if(dot(refs[a].f,refs[b].f)>th)p[f(b)]=f(a)}
  refs.forEach((r,k)=>r.g=f(k));return refs}
/* seguidor de fotogramas: da por buena una carta cuando gana N fotogramas seguidos con nota y margen
   (frente a la mejor de otra ilustración); no la vuelve a contar hasta que sale del marco (S fotogramas sin carta clara) */
function seguidor(o){o=Object.assign({min:0.62,margen:0.05,n:3,salida:2},o||{});
  let racha=-1,cnt=0,votos=new Map(),bloq=-1,vacios=0;
  return {o,paso(res){const a=res&&res[0];let b=null;if(a)for(const x of res)if(x.g!==a.g){b=x;break}
      const mg=a?(b?a.score-b.score:1):0,ok=a&&a.score>=o.min&&mg>=o.margen;
      if(!ok){vacios++;racha=-1;cnt=0;votos.clear();if(vacios>=o.salida)bloq=-1;return {estado:'nada',a,mg}}
      vacios=0;
      if(a.g===bloq)return {estado:'misma',i:a.i,a,mg};
      if(racha===a.g)cnt++;else{racha=a.g;cnt=1;votos.clear()}
      votos.set(a.i,(votos.get(a.i)||0)+a.score);
      if(cnt>=o.n){let bi=a.i,bv=-1;votos.forEach((v,k)=>{if(v>bv){bv=v;bi=k}});bloq=a.g;racha=-1;cnt=0;votos.clear();return {estado:'nueva',i:bi,g:a.g,a,mg}}
      return {estado:'viendo',i:a.i,prog:cnt/o.n,a,mg}},
    soltar(){bloq=-1;racha=-1;cnt=0;votos.clear()}}}
/* firmas precalculadas: int8 con escala por vector. pack → {meta, buf}; unpack(meta, ArrayBuffer) → refs */
function pack(refs){const nc=refs[0].c.length,nf=refs[0].f.length,buf=new Int8Array(refs.length*(nc+nf)),esc=[];
  refs.forEach((r,k)=>{[r.c,r.f].forEach((v,j)=>{let m=0;for(let i=0;i<v.length;i++)m=Math.max(m,Math.abs(v[i]));const s=m/127||1;esc.push(+s.toPrecision(6));
    const o=k*(nc+nf)+(j?nc:0);for(let i=0;i<v.length;i++)buf[o+i]=Math.round(v[i]/s)})});
  return {meta:{v:1,nc,nf,n:refs.map(r=>r.n),land:refs.map(r=>r.land?1:0),g:refs.map(r=>r.g),esc},buf}}
function unpack(meta,ab){const b=new Int8Array(ab),nc=meta.nc,nf=meta.nf,refs=[];
  if(b.length!==meta.n.length*(nc+nf))throw new Error('firmas: tamaño inesperado');
  for(let k=0;k<meta.n.length;k++){const o=k*(nc+nf),c=new Float32Array(nc),f=new Float32Array(nf),s1=meta.esc[2*k],s2=meta.esc[2*k+1];
    for(let i=0;i<nc;i++)c[i]=b[o+i]*s1;for(let i=0;i<nf;i++)f[i]=b[o+nc+i]*s2;
    refs.push({i:k,n:meta.n[k],land:!!meta.land[k],g:meta.g[k],c,f})}
  return refs}
const api={refsOfSheet,hypsMarco,directo,recortar,zona,grupos,seguidor,pack,unpack,ALTO,set:o=>{if(o.rob!=null)ROB=o.rob;if(o.keep!=null)KEEP=o.keep;if(o.hp!=null)HP=o.hp;if(o.hpc!=null)HPC=o.hpc;if(o.rhp!=null)R_HP=o.rhp},buildRefs,match,find,integral,sig,G1,G2};
if(typeof module!=='undefined'&&module.exports)module.exports=api;
return api})();

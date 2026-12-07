/* Worker del escáner en directo: recibe la zona del marco (RGBA reducida) y devuelve las 6 cartas más parecidas. */
importScripts('reconocer.js');
let refs=null;
onmessage=e=>{const m=e.data;
  if(m.tipo==='firmas'){try{refs=VREC.unpack(m.meta,m.buf);postMessage({tipo:'listo',n:refs.length})}catch(err){postMessage({tipo:'error',msg:String(err&&err.message||err)})}return}
  if(m.tipo==='foto'&&refs){const t0=performance.now();let top=[];
    try{top=VREC.directo({px:m.px,w:m.w,h:m.h,ch:4},refs,m.rect).slice(0,6).map(x=>({i:x.i,g:x.g,score:x.score}))}catch(err){}
    postMessage({tipo:'res',id:m.id,ms:performance.now()-t0,top})}};

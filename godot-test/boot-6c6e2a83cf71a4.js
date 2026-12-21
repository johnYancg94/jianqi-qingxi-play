// 专供独立的 Godot 试玩地址。缓存只读写本目录的带指纹文件，原版存档和 SW 不参与。
(() => {
 'use strict';
 const $=id=>document.getElementById(id);
 const build=JSON.parse($('build').textContent), root=new URL('./',location.href);
 const params=new URL(location.href).searchParams;
 const cover=$('cover'),canvas=$('canvas'),bytes=n=>(n/1e6).toFixed(1)+' MB';
 const retry=$('retry'), title=$('title'), info=$('info'), meter=$('meter');
 const cacheName='qingxi-godot:'+root.href, packs=new Set();
 const wave=Math.max(1,Math.min(120,parseInt(params.get('wave'),10)||1));
 let engine,cache,active=false,playing=false,terminal=false,readyTimer;
 const total=build.packs.engine.transfer+build.packs.game.transfer;
 $('size').textContent='首次下载约 '+bytes(total);
 if(wave>1)$('lab').textContent='试剑 · 第 '+wave+' 波';
 function fit(){
   const {width,height}=canvas.getBoundingClientRect();
   if(width<1||height<1)return;
   const ratio=Math.min(devicePixelRatio||1,2,Math.sqrt(1800000/(width*height)));
   const w=Math.max(1,Math.round(width*ratio)),h=Math.max(1,Math.round(height*ratio));
   if(w!==canvas.width)canvas.width=w;
   if(h!==canvas.height)canvas.height=h;
 }
 new ResizeObserver(fit).observe($('stage'));
 fit();
 function loading(heading,note,dialog=false){
   cover.hidden=false;cover.classList.toggle('dialog',dialog);$('choose').hidden=true;$('load').hidden=false;
   title.textContent=heading;info.textContent=note;retry.hidden=true;$('track').hidden=false;
   meter.textContent='';progress(0);
 }
 function progress(f){
   const pc=Math.min(100,Math.round(100*f));
   $('fill').style.width=pc+'%';$('track').setAttribute('aria-valuenow',pc);
 }
 function fail(message,again=null){
   if(!again){terminal=true;clearTimeout(readyTimer)}
   cover.hidden=false;$('choose').hidden=true;$('load').hidden=false;
   title.textContent=again?'下载中断':'未能进入游戏';
   info.textContent=message;meter.textContent='';$('track').hidden=true;
   retry.textContent=again?'继续下载':'重新加载';retry.hidden=false;
   retry.onclick=()=>{retry.hidden=true;if(again)again();else location.reload()};
 }
 const hex=buffer=>Array.from(new Uint8Array(buffer),x=>x.toString(16).padStart(2,'0')).join('');
 async function check(body,part){
   if(body.byteLength!==part.size)throw Error('文件不完整');
   if(crypto.subtle&&hex(await crypto.subtle.digest('SHA-256',body))!==part.hash)throw Error('资源版本不符');
 }
 async function network(part,notify,attempt){
   const control=new AbortController();
   let timeout;
   function watch(){
     clearTimeout(timeout);
     timeout=setTimeout(()=>control.abort(),42000);
   }
   watch();
   try{
     const resp=await fetch(part.url,{signal:control.signal,cache:attempt?'reload':'default',credentials:'omit'});
     if(!resp.ok)throw Error('HTTP '+resp.status);
     const reader=resp.body.getReader(),data=new Uint8Array(part.size);
     let count=0;
     for(;;){
       const {value,done}=await reader.read();
       if(done)break;
       watch();
       if(count+value.length>part.size)throw Error('下载长度异常');
       data.set(value,count);count+=value.length;notify(count);
     }
     if(count!==data.length)throw Error('文件不完整');
     await check(data,part);
     return data;
   }finally{clearTimeout(timeout)}
 }
 // WebKit 的临时会话可能在刷新时清空 CacheStorage。优先用同源 IndexedDB
 // 保存压缩分段，事务提交后才算写入完成。没有存储权限时仍可试玩。
 async function openCache(){
   try{
     const db=await new Promise((resolve,reject)=>{
       const request=indexedDB.open(cacheName,1);
       request.onupgradeneeded=()=>request.result.createObjectStore('parts');
       request.onsuccess=()=>resolve(request.result);
       request.onerror=()=>reject(request.error);
       request.onblocked=()=>reject(Error('存储暂不可用'));
     });
     db.onversionchange=()=>db.close();
     const access=(mode,operation)=>new Promise((resolve,reject)=>{
       const tx=db.transaction('parts',mode);
       const req=operation(tx.objectStore('parts'));
       tx.oncomplete=()=>resolve(req.result);
       tx.onabort=()=>reject(tx.error);
     });
     const activeUrls=new Set(Object.values(build.packs).flatMap(pack=>pack.parts.map(part=>part.url)));
     const urls=await access('readonly',s=>s.getAllKeys());
     const parts={
       get:key=>access('readonly',s=>s.get(key)),
       put:(key,data)=>access('readwrite',s=>s.put(data.buffer,key)),
       delete:key=>access('readwrite',s=>s.delete(key))
     };
     for(const url of urls)if(!activeUrls.has(url))await parts.delete(url);
     return parts;
   }catch{
     try{
       const storage=await caches.open(cacheName);
       return {
         get:async key=>(await storage.match(key))?.arrayBuffer(),
         put:(key,data)=>storage.put(key,new Response(data)),
         delete:key=>storage.delete(key)
       };
     }catch{return null}
   }
 }
 async function readPart(part,notify){
   let data;
   if(cache){
     try{
       const body=await cache.get(part.url);
       if(body){
         await check(body,part);
         data=new Uint8Array(body);
       }
     }catch{await cache.delete(part.url).catch(()=>{})}
   }
   if(!data){
     for(let tries=0;tries<3;tries++){
       try{data=await network(part,notify,tries);break}
       catch(error){
         if(!navigator.onLine||tries===2)throw error;
         await new Promise(done=>setTimeout(done,400*(tries+1)));
       }
     }
     if(cache)await cache.put(part.url,data).catch(()=>{});
   }
   notify(part.size);
   if(!part.gzip)return data;
   const stream=new Blob([data]).stream().pipeThrough(new DecompressionStream('gzip'));
   return new Uint8Array(await new Response(stream).arrayBuffer());
 }
 function meterFor(size){
   const counts=Object.create(null);
   return (id,n)=>{
     if(terminal)return;
     counts[id]=Math.max(counts[id]||0,n);
     const current=Object.values(counts).reduce((a,b)=>a+b,0);
     progress(current/size);
     meter.textContent=bytes(current)+' / '+bytes(size)+' · '+Math.min(100,Math.floor(100*current/size))+'%';
   };
 }
 async function packageBytes(id,notify,lanes=3){
   const pack=build.packs[id],joined=new Uint8Array(pack.length);
   let cursor=0;
   let problem=null;
   await Promise.all(Array.from({length:Math.min(lanes,pack.parts.length)},async()=>{
     while(!problem&&cursor<pack.parts.length){
       const i=cursor++,part=pack.parts[i];
       try{
         const data=await readPart(part,n=>notify(id+'-'+i,n));
         if(data.length!==part.raw)throw Error('解压长度异常');
         joined.set(data,part.offset);
       }catch(err){problem=err}
     }
   }));
   if(problem)throw problem;
   return joined;
 }
 function watchStartup(){
   clearTimeout(readyTimer);
   readyTimer=setTimeout(()=>{
     if(!playing&&!terminal&&retry.hidden)fail('首次启动超时，请关闭其他网页后再试。');
   },95000);
 }
 async function loadPack(id){
   clearTimeout(readyTimer);
   if(!Object.prototype.hasOwnProperty.call(build.packs,id)||!/^atlas$|^court_[0-9]{2}$/.test(id)){
     fail('找不到本章场景，请重新打开试玩页。');return;
   }
   const desc=id==='atlas'?'山河图':'第 '+Number(id.slice(6))+' 章庭院';
   loading('下载中 · '+desc,'已下载的场景可以重复使用',playing);
   try {
     const data=await packageBytes(id,meterFor(build.packs[id].transfer));
     engine.copyToFS('/'+id+'.pck',data);
     packs.add(id);
   }catch(e){console.warn('下载',id,e);fail('网络中断，请检查连接后继续。已完成的部分会保留。',()=>loadPack(id))}
 }
 function gameplay(){
   cover.hidden=true;
   canvas.focus({preventScroll:true});
 }
 // 可选的实机观测。每类只保留第一次，避免后续流畅的动作冲淡首次卡顿。
 // 不拦截 WebGL，不记录手势坐标，不写缓存。测量期间不逐帧重排面板。
 function timingPanel(){
   const labels={match:'首消',skill:'技能',summon:'起阵',release:'齐射'};
   const panel=document.createElement('aside');
   panel.id='frameMeter';
   panel.innerHTML=`<button id="latency" aria-expanded="false" aria-controls="timings">帧间隔 ▸</button>
     <div id="timings" hidden><header>首次动作 · 帧间隔<button id="clearTimings">清空</button></header>
     <table><thead><tr><th>动作</th><th>中位</th><th>最长</th><th>超 50 ms</th></tr></thead>
     <tbody id="timingRows"></tbody></table>
     <small>每类取首次触发后 1.5 秒，遇下一动作时截止。只在本页显示，刷新即清空。</small></div>`;
   $('stage').insertBefore(panel,cover);
   const status=$('latency'),details=$('timings'),rows=$('timingRows');
   const first=new Map();
   let previous=0,activeAction='',until=0;
   for(const type of ['pointerdown','pointerup','mousedown','mouseup','touchstart','touchend','touchmove']){
     panel.addEventListener(type,e=>e.stopPropagation(),{passive:true});
   }
   function show(){
     rows.replaceChildren();
     for(const [key,values] of first){
       if(!values.length)continue;
       const sorted=values.slice().sort((a,b)=>a-b);
       const tr=rows.insertRow();
       tr.dataset.action=key;
       const ms=t=>Math.round(t)+' ms';
       const slow=sorted.filter(dt=>dt>50).length;
       for(const value of [labels[key],ms(sorted[Math.floor(sorted.length/2)]),ms(sorted.at(-1)),slow+' 次']){
         tr.insertCell().textContent=value;
       }
     }
     if(!rows.children.length)rows.insertRow().insertCell().textContent='等待动作';
   }
   status.onclick=()=>{
     details.hidden=!details.hidden;
     status.setAttribute('aria-expanded',String(!details.hidden));
     if(!details.hidden)show();
   };
   $('clearTimings').onclick=()=>{
     first.clear();activeAction='';previous=0;
     status.textContent='帧间隔 ▸';show();
   };
   function finish(){
     if(!activeAction)return;
     const gaps=first.get(activeAction);
     if(gaps.length)status.textContent=labels[activeAction]+' '+Math.round(Math.max(...gaps))+' ms ▸';
     else first.delete(activeAction);
     activeAction='';
     if(!details.hidden)show();
   }
   function reset(){
     previous=0;
     if(activeAction)first.delete(activeAction);
     activeAction='';
   }
   document.addEventListener('visibilitychange',reset);
   function sample(t){
     if(document.hidden||!cover.hidden||!playing)reset();
     else{
       if(activeAction){
         if(previous&&t>previous)first.get(activeAction).push(t-previous);
         if(t>=until)finish();
       }
       previous=t;
     }
     requestAnimationFrame(sample);
   }
   requestAnimationFrame(sample);
   return key=>{
     if(document.hidden||!cover.hidden||!playing)return;
     finish();
     if(!Object.hasOwn(labels,key)||first.has(key))return;
     first.set(key,[]);activeAction=key;
     until=performance.now()+1500;
   };
 }
 const timings=params.get('perf')==='1';
 const page=window.QingxiPage={
   lab:false,wave,timings,timeAction:timings?timingPanel():null,
   requestPack:id=>{void loadPack(id)},
   hasPack:id=>packs.has(id),
   mounted(id,ok){
     if(!ok){fail('场景读取失败，请重新加载。');return}
     if(playing)gameplay();
     else{title.textContent=page.lab?'准备试剑':'继续历练';watchStartup()}
   },
   ready(view){
     if(terminal)return;
     clearTimeout(readyTimer);
     playing=true;
     document.body.dataset.scene=view;
     requestAnimationFrame(()=>requestAnimationFrame(gameplay));
   },
   switchMode(lab){
     page.lab=lab;playing=false;
     loading(lab?'准备试剑':'进入历练','正在切换场景');
     progress(1);
     if(params.has('play')||params.has('lab')){
       const next=new URL(location.href);
       next.searchParams.delete(lab?'play':'lab');
       next.searchParams.set(lab?'lab':'play','1');
       history.replaceState(null,'',next.href);
     }
     watchStartup();
   }
 };
 function runScript(url){
   return new Promise((resolve,reject)=>{
     const tag=document.createElement('script');
     tag.src=url;tag.onload=resolve;tag.onerror=()=>reject(Error('引擎脚本下载失败'));
     document.head.append(tag);
   });
 }
 async function launch(lab){
   if(active)return;
   active=true;
   page.lab=lab;
   loading('资源下载中',lab?'彩球向右滑，再向上滑动发剑':'首次进入需要下载，完成后会在本机缓存');
   if(!window.WebAssembly||!window.DecompressionStream||!window.ReadableStream){
     fail('浏览器缺少解压或运行组件，请使用新版 Safari 打开。');return;
   }
   const notify=meterFor(total);
   try{
     if(!cache)cache=await openCache();
     if(!window.Engine)await runScript(build.runtime+'.js');
     if(Engine.getMissingFeatures({threads:false}).length){
       fail('设备无法启动 WebGL 2。请关闭其他 3D 网页，再用 Safari 打开。');return;
     }
     // 两个包共享下载进度。每段独立校验和解压，解压后写入固定长度的缓冲区。
     const jobs=await Promise.allSettled([packageBytes('engine',notify,2),packageBytes('game',notify,3)]);
     const error=jobs.find(job=>job.status==='rejected');
     if(error)throw error.reason;
     title.textContent='准备入场';
     info.textContent='正在启动 Godot，准备首帧画面';
     progress(1);meter.textContent='资源已就绪';
     let wasm=jobs[0].value;
     jobs[0].value=null;
     page.engineResponse=()=>{
       const response=new Response(wasm,{headers:{'Content-Type':'application/wasm'}});
       wasm=null;
       return Promise.resolve(response);
     };
     engine=new Engine({canvas,canvasResizePolicy:0,executable:build.runtime,locale:'zh_CN',focusCanvas:false,
        onPrint:(...v)=>console.log(...v),onPrintError:(...v)=>console.error(...v),
        onExit:()=>{if(!terminal)fail('游戏已经退出，可以重新进入。')}});
     fit();
     watchStartup();
     await engine.init(build.runtime);
     await engine.preloadFile(jobs[1].value,'game.pck');
     jobs[1].value=null;
     await engine.start({args:['--main-pack','game.pck']});
   }catch(e){
     console.warn('启动',e);
     if(engine)fail('游戏启动失败，请关闭其他网页后重新加载。');
     else fail('网络中断或文件未下载完整。请检查网络后继续。',()=>{active=false;void launch(lab)});
   }
 }
 canvas.addEventListener('webglcontextlost',()=>fail('图形上下文已中断，请重新进入。'));
 document.addEventListener('gesturestart',e=>e.preventDefault(),{passive:false});
 window.addEventListener('pageshow',event=>{if(event.persisted)fit()});
 $('play').onclick=()=>launch(false);
 $('lab').onclick=()=>launch(true);
 if(params.has('lab')||params.has('play'))void launch(params.has('lab'));
})();

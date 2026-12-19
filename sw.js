// One cache per release and scope. A failed download must never replace
// the last complete game. Another project (including /gm/) owns its cache.
const root=self.registration.scope;
const prefix='qingxi:'+root+':';
const build='3b7c529ca4046d';
const revision=prefix+build;
const files={"apple-touch-icon.png":"f133c30c580d5d618f559040b79ff8f527de3b8e7e95bb9bf92a6a141d3c3b48","icon-192.png":"683510aff6bb5f2bceddf676388690eee0780f806c7504bac0e43202e07ab0e0","icon-512.png":"09070c5bcc0f5547e0905dddf3ec03a09fbb3f4dc52c68194720e6f24a7b4a9a","maskable.png":"09070c5bcc0f5547e0905dddf3ec03a09fbb3f4dc52c68194720e6f24a7b4a9a","manifest.webmanifest":"df8bcc6d144fc532cf7b96483c547676aeb15ca4b00151b9f64207cc77f35c4f","game.1b01523ecc596a.js":"1b01523ecc596aac06580a7549bb8ceea1665b70f4f95af48f9541fbbea03ec4","media.5468e35848b143.bin":"5468e35848b1430808455d2b17e6afe905772f658e196780660fd2410e835f31","style.2e6bc7c4343615.css":"2e6bc7c434361585c3375901e0e2e63d80101d370794a47e067c75fd2e31f987","three-license.txt":"8b378ebe60e2fe500158cb0ac71cb5e8b7d92953c2abcc63a0eb90499653b5bc","index.html":"1446720a1f73108d2429d543c697d8f85fd1795d9555da92a3dee78833e6d9a4","play.html":"1446720a1f73108d2429d543c697d8f85fd1795d9555da92a3dee78833e6d9a4"};
const aliases=['index.html','play.html',...('gm.html' in files?['gm','gm.html']:[])];
const documents=new Set([root,...aliases.map(name=>new URL(name,root).href)]);
function canonical(href){
 const url=new URL(href);url.search='';url.hash='';
 return documents.has(url.href)?root:url.href;
}
const entries=new Map(Object.entries(files).map(([path,hash])=>[canonical(new URL(path,root).href),hash]));
const windows=async()=>(await self.clients.matchAll({type:'window',includeUncontrolled:true})).filter(client=>canonical(client.url)===root);

self.addEventListener('install',event=>event.waitUntil((async()=>{
 const staged=await caches.open(revision);
 try{
   // Hash-named files may reuse the initial download. The entry, manifest
   // and icons are mutable and are always fetched from the network.
   await Promise.all([...entries].map(async([url,hash])=>{
     const fixed=/\.[a-f0-9]{14}\.(css|js|bin)$/.test(url);
     const response=await fetch(url,{cache:fixed?'force-cache':'reload',credentials:'same-origin'});
     if(!response.ok||response.redirected)throw Error('Unusable offline resource: '+url);
     const bytes=await response.clone().arrayBuffer();
     const digest=await crypto.subtle.digest('SHA-256',bytes);
     const actual=Array.from(new Uint8Array(digest),n=>n.toString(16).padStart(2,'0')).join('');
     if(hash!==actual)throw Error('Inconsistent deployment: '+url);
     await staged.put(url,response);
   }));
 }catch(error){
   await caches.delete(revision);
   throw error;
 }
})()));
self.addEventListener('activate',event=>event.waitUntil((async()=>{
 const keys=await caches.keys();
 await Promise.all(keys.filter(k=>k.startsWith(prefix)&&k!==revision).map(k=>caches.delete(k)));
 await self.clients.claim();
 for(const client of await windows())client.postMessage({type:'qingxi-active',build});
})()));

// A game that is mid-battle, a frozen tab, or a legacy window that cannot
// answer keeps the current session. Closing all pages still works normally.
function safeToSwitch(client){
 return new Promise(resolve=>{
   const channel=new MessageChannel();
   const finish=ok=>{clearTimeout(timer);channel.port1.close();resolve(ok)};
   const timer=setTimeout(()=>finish(false),900);
   channel.port1.onmessage=e=>finish(e.data===true);
   client.postMessage({type:'qingxi-idle'},[channel.port2]);
 });
}
self.addEventListener('message',event=>{
 if(!event.source||canonical(event.source.url)!==root)return;
 if(event.data?.type==='qingxi-identify'){
   event.source.postMessage({type:'qingxi-active',build});return;
 }
 if(event.data?.type!=='qingxi-activate')return;
 event.waitUntil((async()=>{
   const clients=await windows();
   if((await Promise.all(clients.map(safeToSwitch))).every(Boolean))await self.skipWaiting();
 })());
});
self.addEventListener('fetch',event=>{
 const request=event.request;
 if(request.method!=='GET'||request.headers.get('X-Qingxi-Repair')==='1')return;
 const key=canonical(request.url);
 if(!entries.has(key))return;
 event.respondWith((async()=>{
   const cache=await caches.open(revision);
   return await cache.match(key)||fetch(request);
 })());
});

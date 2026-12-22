// Offline: keeps the app files and any map tiles that were viewed or saved.
const APP='digmap-app-v19', TILES='digmap-tiles-v1';
const SHELL=['./','./index.html','./leads.json','./manifest.json','./icon.svg'];
self.addEventListener('install',e=>e.waitUntil(caches.open(APP).then(c=>c.addAll(SHELL)).then(()=>self.skipWaiting())));
self.addEventListener('activate',e=>e.waitUntil(self.clients.claim()));
self.addEventListener('fetch',e=>{
  const u=new URL(e.request.url);
  if(/nationalmap\.gov$|arcgisonline\.com$/.test(u.hostname)){
    e.respondWith(caches.open(TILES).then(async c=>{const hit=await c.match(e.request);if(hit)return hit;try{const r=await fetch(e.request);if(r.ok)c.put(e.request,r.clone());return r}catch(err){return hit||Response.error()}}));
    return;
  }
  if(u.origin===location.origin||/cdnjs|jsdelivr|unpkg|gstatic/.test(u.hostname)){
    e.respondWith(fetch(e.request,u.origin===location.origin?{cache:'no-cache'}:{}).then(r=>{if(r.ok&&e.request.method==='GET'){const cl=r.clone();caches.open(APP).then(c=>c.put(e.request,cl))}return r}).catch(()=>caches.match(e.request)));
  }
});

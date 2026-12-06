import assert from 'node:assert/strict';
import { randomUUID, randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { request } from 'node:http';
import test from 'node:test';
import { createServer } from '../server.mjs';
import { openFairyStore } from '../lib/fairy-store.mjs';
import { createYouTrackBridge } from '../lib/fairy-youtrack.mjs';
const origin = 'https://copies.example.test';
function send(server, path, body, headers = {}) {
  return new Promise((resolve, reject) => {
    const req = request({ hostname:'127.0.0.1', port:server.address().port, path, method:body === undefined ? 'GET' : 'POST',
      headers:{Host:new URL(origin).host, ...(body === undefined ? {} : {'Content-Type':'application/json'}), ...headers} }, res => {
      let text=''; res.setEncoding('utf8'); res.on('data', x=>text+=x);
      res.on('end', ()=>resolve({status:res.statusCode, headers:res.headers, body:text ? JSON.parse(text) : null}));
    }); req.on('error',reject); req.end(body === undefined ? undefined : JSON.stringify(body));
  });
}
async function fixture(t) {
  const dir=mkdtempSync(join(tmpdir(),'atolye-copy-test-')), store=openFairyStore(dir,{inMemory:true});
  const file={path:'assets/Test/Main.xml', ...store.put(Buffer.from('<component size="100,80"/>'))};
  const source=store.create({entry:'Test.fairy',name:'Source',author:'Original author',files:[file]});
  const other=store.create({entry:'Other.fairy',name:'Other',author:'Other author',files:[]});
  const secret=randomBytes(32).toString('base64url'), previousSecret=randomBytes(32).toString('base64url');
  const config={origin,secret,previousSecret,workspaces:{PROJECT:source.id,OTHER:other.id}};
  const server=createServer({store,youTrack:config}); server.listen(0,'127.0.0.1'); await once(server,'listening');
  t.after(async()=>{server.closeAllConnections(); await new Promise(r=>server.close(r)); rmSync(dir,{recursive:true,force:true});});
  async function login(id='account-a',role='editor',projectId='PROJECT') {
    const launched=await send(server,'/api/youtrack/launch',{projectId,id,name:'Verified '+id,role},{Authorization:'Bearer '+secret});
    assert.equal(launched.status,201);
    const exchanged=await send(server,'/api/youtrack/session',{ticket:new URL(launched.body.url).hash.slice(1)},{Origin:origin});
    return {Cookie:exchanged.headers['set-cookie'][0].split(';')[0]};
  }
  return {server,store,source,other,file,login,config};
}
test('copies have independent workspace/revision/file state and preserve verified provenance and creator rights',async t=>{
  const f=await fixture(t), owner=await f.login(), peer=await f.login('account-b');
  const copied=await send(f.server,`/api/workspaces/${f.source.id}/copy`,{name:'Branch', creatorName:'Spoof',grantWorkspaceId:f.other.id},owner);
  assert.equal(copied.status,201); const branch=copied.body;
  assert.notEqual(branch.id,f.source.id); assert.equal(branch.revision,1); assert.equal(branch.creatorName,'Verified account-a');
  assert.equal(branch.sourceWorkspaceId,f.source.id); assert.equal(branch.sourceRevision,1); assert.equal(branch.teamVisible,true); assert.equal(branch.canManageView,true);
  assert.equal(f.store.history(branch.id)[0].author,'Verified account-a');
  assert.deepEqual(f.store.snapshot(branch.id).files,f.store.snapshot(f.source.id).files);
  f.store.commit(branch.id,{baseRevision:1,mutationId:'branch-only',message:'branch',files:[{path:f.file.path,hash:f.file.hash}]},'Verified account-a','branch',()=>Buffer.from('<component size="200,80"/>'));
  assert.equal(f.store.workspace(branch.id).revision,2); assert.equal(f.store.workspace(f.source.id).revision,1);
  assert.equal(f.store.file(f.source.id,f.file.path).hash,f.file.hash); assert.notEqual(f.store.file(branch.id,f.file.path).hash,f.file.hash);
  assert.deepEqual(f.store.notes(branch.id,f.file.path),[]);
  const list=await send(f.server,`/api/workspaces?workspace=${branch.id}`,undefined,owner);
  assert.equal(list.status,200); assert.equal(list.body.workspaces.find(x=>x.id===branch.id).canManageView,true);
  assert.equal((await send(f.server,`/api/workspaces/${branch.id}/view`,undefined,peer)).body.canManageView,false);
  assert.equal((await send(f.server,`/api/workspaces/${branch.id}/view`,{teamVisible:false},peer)).status,403);
  const nested=await send(f.server,`/api/workspaces/${branch.id}/copy`,{name:'Nested',revision:1},owner);
  assert.equal(nested.status,201); assert.equal(nested.body.sourceWorkspaceId,branch.id); assert.equal(nested.body.sourceRevision,1);
  assert.equal(f.store.access(nested.body.id).grantWorkspaceId,f.source.id);
  assert.equal(f.store.file(nested.body.id,f.file.path).hash,f.file.hash);
  const foreign=await f.login('account-a','editor','OTHER');
  assert.equal((await send(f.server,`/api/workspaces/${branch.id}/history`,undefined,foreign)).status,401);
  const viewer=await f.login('account-c','viewer');
  assert.equal((await send(f.server,`/api/workspaces/${branch.id}/history`,undefined,viewer)).status,200);
  assert.equal((await send(f.server,`/api/workspaces/${branch.id}/copy`,{},viewer)).status,403);
});
test('creator privacy blocks presence while files remain readable and parent/siblings stay independent',async t=>{
  const f=await fixture(t), owner=await f.login(), peer=await f.login('account-b');
  const branch=(await send(f.server,`/api/workspaces/${f.source.id}/copy`,{},owner)).body;
  const endpoint=`/api/workspaces/${branch.id}`, presence={session:randomUUID(),sequence:1,point:null};
  assert.equal((await send(f.server,endpoint+'/presence',presence,peer)).status,200);
  assert.equal((await send(f.server,endpoint+'/view',{teamVisible:false},owner)).status,200);
  assert.equal((await send(f.server,endpoint+'/presence',{...presence,sequence:2},peer)).body.error,'team_view_private');
  assert.equal((await send(f.server,endpoint+'/presence',undefined,peer)).status,403);
  assert.equal((await send(f.server,endpoint+'/history',undefined,peer)).status,200);
  const list=await send(f.server,`/api/workspaces?workspace=${branch.id}`,undefined,owner);
  assert.equal(list.body.workspaces.find(x=>x.id===branch.id).teamVisible,false);
  assert.equal(list.body.workspaces.find(x=>x.id===f.source.id).teamVisible,true);
  assert.equal((await send(f.server,endpoint+'/view',{teamVisible:true},owner)).body.teamVisible,true);
  const restored=await send(f.server,endpoint+'/presence',{...presence,sequence:3},peer);
  assert.equal(restored.status,200); assert.equal(restored.body.peers.length,0);
});
test('branch scoped recovery accepts only verified previous subject inherited from the mapped source',async t=>{
  const f=await fixture(t), owner=await f.login();
  const branch=(await send(f.server,`/api/workspaces/${f.source.id}/copy`,{},owner)).body;
  const old=createYouTrackBridge({...f.config,secret:f.config.previousSecret,previousSecret:undefined},f.store.workspace);
  const ticket=new URL(old.launch({projectId:'PROJECT',id:'account-a',name:'Verified account-a',role:'editor'}).url).hash.slice(1);
  const cookie=old.exchange({headers:{origin}},ticket).cookie.split(';')[0];
  const subject=old.authorize({headers:{cookie}},{workspaceId:f.source.id}).subject;
  const headers={...owner,'X-Atolye-Subject':subject};
  assert.equal((await send(f.server,`/api/workspaces/${branch.id}/history`,undefined,headers)).status,401);
  const recovered=await send(f.server,`/api/workspaces?workspace=${branch.id}`,undefined,headers);
  assert.equal(recovered.status,200); assert.equal(recovered.body.youTrack.previousSubject,subject);
  assert.ok(recovered.body.workspaces.some(x=>x.id===branch.id));
  const wrong=await f.login('account-b');
  assert.equal((await send(f.server,`/api/workspaces?workspace=${branch.id}`,undefined,{...wrong,'X-Atolye-Subject':subject})).status,403);
});

test('copy provenance, creator and privacy persist across store reopen with independent snapshot history',()=>{
  const dir=mkdtempSync(join(tmpdir(),'atolye-copy-persist-'));
  let store=openFairyStore(dir);
  try {
    const file={path:'assets/Test/Main.xml',...store.put(Buffer.from('<component/>'))};
    const source=store.create({entry:'Test.fairy',name:'Source',author:'Verified',creatorIdentity:'id:a',files:[file]});
    const branch=store.copy(source.id,{name:'Branch',author:'Creator',creatorIdentity:'id:b',grantWorkspaceId:source.id,grantOrigin:origin});
    store.setTeamVisible(branch.id,false);
    store.close(); store=openFairyStore(dir);
    assert.equal(store.workspace(branch.id).teamVisible,false);
    assert.equal(store.workspace(branch.id).creatorName,'Creator');
    assert.equal(store.workspace(branch.id).sourceWorkspaceId,source.id);
    assert.deepEqual(store.access(branch.id),{creatorIdentity:'id:b',grantWorkspaceId:source.id,grantOrigin:origin});
    assert.equal(store.workspace(source.id).teamVisible,true);
    assert.deepEqual(store.snapshot(branch.id).files.map(item=>({...item})),[file]);
  } finally { store.close(); rmSync(dir,{recursive:true,force:true}); }
});

test('privacy closes an existing live stream and clears its publisher before restoring visibility',async t=>{
  const f=await fixture(t), owner=await f.login(), peer=await f.login('account-b');
  const branch=(await send(f.server,`/api/workspaces/${f.source.id}/copy`,{},owner)).body;
  const session=randomUUID(), endpoint=`/api/workspaces/${branch.id}/presence?`+new URLSearchParams({path:f.file.path,rev:'1'});
  const scene={root:{tag:'component',key:'0',attrs:{size:'100,80'},children:[]},options:{},selection:[],editing:true};
  const posted=await send(f.server,endpoint,{session,sequence:1,point:null,live:{version:1,dirty:false,gesture:null,scene}},owner);
  assert.equal(posted.status,200);
  const stream=await new Promise((resolve,reject)=>{
    const req=request({hostname:'127.0.0.1',port:f.server.address().port,path:endpoint+'&session='+session,headers:{Host:new URL(origin).host,...owner}},res=>{
      res.resume(); resolve({status:res.statusCode,closed:new Promise(r=>res.on('end',r))});
    });req.on('error',reject);req.end();
  });
  assert.equal(stream.status,200);
  assert.equal((await send(f.server,`/api/workspaces/${branch.id}/view`,{teamVisible:false},owner)).status,200);
  await Promise.race([stream.closed,new Promise((_,reject)=>{const timer=setTimeout(()=>reject(new Error('live stream not closed')),1000);timer.unref();})]);
  assert.equal((await send(f.server,`/api/workspaces/${branch.id}/view`,{teamVisible:true},owner)).status,200);
  const restored=await send(f.server,endpoint,{session:randomUUID(),sequence:1,point:null},peer);
  assert.equal(restored.status,200); assert.equal(restored.body.livePeers.length,0);
});

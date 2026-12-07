import assert from 'node:assert/strict';
import { randomUUID, randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { request } from 'node:http';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { createServer } from '../server.mjs';
import { openFairyStore } from '../lib/fairy-store.mjs';
import { createYouTrackBridge } from '../lib/fairy-youtrack.mjs';
const origin = 'https://copies.example.test';
function send(server, path, body, headers = {}, method = body === undefined ? 'GET' : 'POST') {
  return new Promise((resolve, reject) => {
    const req = request({ hostname:'127.0.0.1', port:server.address().port, path, method,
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
  assert.equal(branch.sourceWorkspaceName,'Source'); assert.equal(branch.branchRootId,f.source.id); assert.equal(branch.canDeleteBranch,true);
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
  assert.equal(nested.body.sourceWorkspaceName,'Branch'); assert.equal(nested.body.branchRootId,f.source.id);
  assert.equal(f.store.access(nested.body.id).grantWorkspaceId,f.source.id);
  assert.equal(f.store.file(nested.body.id,f.file.path).hash,f.file.hash);
  const revised=await send(f.server,`/api/workspaces/${branch.id}/copy`,{name:'Latest branch',revision:2},owner);
  assert.equal(revised.status,201); assert.equal(revised.body.sourceRevision,2);
  assert.equal(revised.body.sourceWorkspaceName,'Branch');
  assert.equal(f.store.file(revised.body.id,f.file.path).hash,f.store.file(branch.id,f.file.path).hash);
  const foreign=await f.login('account-a','editor','OTHER');
  assert.equal((await send(f.server,`/api/workspaces/${branch.id}/history`,undefined,foreign)).status,401);
  const viewer=await f.login('account-c','viewer');
  assert.equal((await send(f.server,`/api/workspaces/${branch.id}/history`,undefined,viewer)).status,200);
  assert.equal((await send(f.server,`/api/workspaces/${branch.id}/copy`,{},viewer)).status,403);
});

test('hosted project listings load only granted workspaces and branches from this service origin', async t => {
  const f = await fixture(t);
  const copy = (id, name, grantWorkspaceId = f.source.id, grantOrigin = origin) => f.store.copy(id, {
    name, author:'Verified account-a', creatorIdentity:'id:account-a', grantWorkspaceId, grantOrigin,
  });
  const alpha = copy(f.source.id, 'Alpha');
  const nested = copy(alpha.id, 'Nested');
  const alternate = copy(f.other.id, 'Alternate', f.other.id);
  const deleted = copy(f.source.id, 'Deleted');
  f.store.deleteBranch(deleted.id);
  copy(f.source.id, 'Foreign branch', f.source.id, 'https://other.example.test');
  f.store.create({ name:'Local workspace', entry:'Local.fairy', author:'Local', files:[] });

  const list = f.store.list;
  const batches = [];
  f.store.list = (scope) => {
    assert.equal(scope?.grantOrigin, origin);
    const candidates = list(scope);
    batches.push(candidates.map(({ id }) => id));
    return candidates;
  };
  const owner = await f.login();
  const viewer = await f.login('account-a', 'viewer', 'OTHER');
  const selected = `/api/workspaces?workspace=${nested.id}`;
  const requestWorkspaces = async (Cookie) => {
    const response = await send(f.server, selected, undefined, { Cookie });
    assert.equal(response.status, 200);
    return response.body.workspaces.map(({ id, role, branchRootId, canDeleteBranch }) => [id, role, branchRootId, canDeleteBranch]);
  };
  assert.deepEqual(await requestWorkspaces(owner.Cookie), [
    [alpha.id, 'editor', f.source.id, true], [nested.id, 'editor', f.source.id, true], [f.source.id, 'editor', f.source.id, false],
  ]);
  assert.deepEqual(await requestWorkspaces(`${owner.Cookie}; ${viewer.Cookie}`), [
    [alpha.id, 'editor', f.source.id, true], [alternate.id, 'viewer', f.other.id, false], [nested.id, 'editor', f.source.id, true],
    [f.other.id, 'viewer', f.other.id, false], [f.source.id, 'editor', f.source.id, false],
  ]);
  assert.deepEqual(batches, [[alpha.id, nested.id, f.source.id], [alpha.id, alternate.id, nested.id, f.other.id, f.source.id]]);
});

test('legacy workspace rows migrate with stable roots and local creator deletion rights use the verified identity', async t => {
  const dir=mkdtempSync(join(tmpdir(),'atolye-branch-migrate-'));
  const legacy=new DatabaseSync(join(dir,'revisions.sqlite'));
  const id=randomUUID();
  legacy.exec('CREATE TABLE workspaces (id TEXT PRIMARY KEY, name TEXT NOT NULL, entry TEXT NOT NULL, revision INTEGER NOT NULL, source_key TEXT UNIQUE)');
  legacy.prepare('INSERT INTO workspaces VALUES (?, ?, ?, 1, NULL)').run(id,'Legacy','Legacy.fairy');
  legacy.close();
  const store=openFairyStore(dir);
  assert.equal(store.workspace(id).sourceWorkspaceName,null);
  assert.equal(store.workspace(id).branchRootId,id);
  assert.throws(()=>store.deleteBranch(id),error=>error.status===409);
  const source=store.create({entry:'Local.fairy',name:'Local',author:'Owner',creatorIdentity:'id:owner',files:[]});
  let paused;
  const server=createServer({store,authorize:async (request,options)=>{
    if (paused && request.url==='/api/workspaces' && options.workspaceId===paused.id) {
      paused.started.resolve();
      await paused.release.promise;
    }
    return {id:request.headers['x-actor']??'owner',name:'Local owner',role:'editor'};
  }});
  server.listen(0,'127.0.0.1'); await once(server,'listening');
  t.after(async()=>{server.closeAllConnections();await new Promise(resolve=>server.close(resolve));rmSync(dir,{recursive:true,force:true});});
  const owner={Host:'127.0.0.1:'+server.address().port};
  const branch=await send(server,`/api/workspaces/${source.id}/copy`,{name:'Local branch'},owner);
  assert.equal(branch.status,201); assert.equal(branch.body.canDeleteBranch,true);
  const list=await send(server,'/api/workspaces',undefined,owner);
  assert.equal(list.body.workspaces.find(x=>x.id===branch.body.id).canDeleteBranch,true);
  assert.equal((await send(server,`/api/workspaces/${branch.body.id}`,undefined,{...owner,'X-Actor':'peer'},'DELETE')).status,403);
  paused={id:branch.body.id,started:Promise.withResolvers(),release:Promise.withResolvers()};
  const stale=send(server,'/api/workspaces',undefined,owner);
  await paused.started.promise;
  try {
    assert.equal((await send(server,`/api/workspaces/${branch.body.id}`,undefined,owner,'DELETE')).status,200);
  } finally { paused.release.resolve(); }
  const after=await stale;
  assert.equal(after.status,200);
  assert.ok(!after.body.workspaces.some(x=>x.id===branch.body.id), 'a listing pending authorization excludes a deleted branch');
});

test('only a branch creator can delete it and descendants retain their snapshot and provenance', async t => {
  const f=await fixture(t), owner=await f.login(), peer=await f.login('account-b'), viewer=await f.login('account-c','viewer');
  const branch=(await send(f.server,`/api/workspaces/${f.source.id}/copy`,{name:'Parent branch'},owner)).body;
  const child=(await send(f.server,`/api/workspaces/${branch.id}/copy`,{name:'Child branch'},peer)).body;
  const endpoint=`/api/workspaces/${branch.id}`;
  const listBefore=await send(f.server,`/api/workspaces?workspace=${f.source.id}`,undefined,peer);
  assert.equal(listBefore.body.workspaces.find(x=>x.id===branch.id).canDeleteBranch,false);
  assert.equal(listBefore.body.workspaces.find(x=>x.id===child.id).canDeleteBranch,true);
  assert.equal((await send(f.server,`/api/workspaces/${f.source.id}`,undefined,owner,'DELETE')).status,403);
  assert.equal((await send(f.server,endpoint,undefined,peer,'DELETE')).status,403);
  assert.equal((await send(f.server,endpoint,undefined,viewer,'DELETE')).status,403);
  const deleted=await send(f.server,endpoint,undefined,owner,'DELETE');
  assert.equal(deleted.status,200); assert.deepEqual(deleted.body,{id:branch.id,deleted:true});
  for (const suffix of ['/history','/catalog','/view','/presence']) {
    assert.equal((await send(f.server,endpoint+suffix,undefined,owner)).status,404,suffix);
  }
  assert.equal((await send(f.server,endpoint+'/copy',{},owner)).status,404);
  assert.equal((await send(f.server,endpoint,undefined,owner,'DELETE')).status,404);
  assert.equal((await send(f.server,`/api/workspaces?workspace=${branch.id}`,undefined,owner)).status,404);
  const list=await send(f.server,`/api/workspaces?workspace=${f.source.id}`,undefined,owner);
  assert.ok(!list.body.workspaces.some(x=>x.id===branch.id));
  const surviving=list.body.workspaces.find(x=>x.id===child.id);
  assert.equal(surviving.sourceWorkspaceId,branch.id);
  assert.equal(surviving.sourceWorkspaceName,'Parent branch');
  assert.equal(surviving.branchRootId,f.source.id);
  assert.equal((await send(f.server,`/api/workspaces/${child.id}/history`,undefined,peer)).status,200);
  assert.equal(f.store.file(child.id,f.file.path).hash,f.file.hash);
  assert.equal(f.store.access(branch.id),null);
  const grandchild=await send(f.server,`/api/workspaces/${child.id}/copy`,{name:'Grandchild'},peer);
  assert.equal(grandchild.status,201);
  assert.equal(grandchild.body.branchRootId,f.source.id);
});

test('deleting a branch closes its existing presence stream and removes it after reopening the store', async t => {
  const f=await fixture(t), owner=await f.login();
  const branch=(await send(f.server,`/api/workspaces/${f.source.id}/copy`,{},owner)).body;
  const session=randomUUID(), endpoint=`/api/workspaces/${branch.id}/presence?`+new URLSearchParams({path:f.file.path,rev:'1'});
  const scene={root:{tag:'component',key:'0',attrs:{size:'100,80'},children:[]},options:{},selection:[],editing:true};
  assert.equal((await send(f.server,endpoint,{session,sequence:1,point:null,live:{version:1,dirty:false,gesture:null,scene}},owner)).status,200);
  const stream=await new Promise((resolve,reject)=>{
    const req=request({hostname:'127.0.0.1',port:f.server.address().port,path:endpoint+'&session='+session,headers:{Host:new URL(origin).host,...owner}},res=>{
      res.resume(); resolve({status:res.statusCode,closed:new Promise(r=>res.on('end',r))});
    });req.on('error',reject);req.end();
  });
  assert.equal(stream.status,200);
  assert.equal((await send(f.server,`/api/workspaces/${branch.id}`,undefined,owner,'DELETE')).status,200);
  await Promise.race([stream.closed,new Promise((_,reject)=>{const timer=setTimeout(()=>reject(new Error('deleted branch stream not closed')),1000);timer.unref();})]);

  const dir=mkdtempSync(join(tmpdir(),'atolye-delete-persist-'));
  let store=openFairyStore(dir);
  try {
    const source=store.create({entry:'Source.fairy',name:'Source',author:'Owner',creatorIdentity:'id:a',files:[]});
    const removed=store.copy(source.id,{name:'Removed',author:'Owner',creatorIdentity:'id:a'});
    const child=store.copy(removed.id,{name:'Kept',author:'Peer',creatorIdentity:'id:b'});
    store.deleteBranch(removed.id);
    store.close(); store=openFairyStore(dir);
    assert.throws(()=>store.workspace(removed.id),error=>error.status===404);
    assert.equal(store.list().length,2);
    assert.equal(store.workspace(child.id).sourceWorkspaceName,'Removed');
    assert.equal(store.workspace(child.id).branchRootId,source.id);
  } finally { store.close(); rmSync(dir,{recursive:true,force:true}); }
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

test('branch follow matches the same presenter while live tabs and unsaved edits stay in the branch', async t => {
  const f = await fixture(t);
  const owner = await f.login();
  const viewer = await f.login('observer', 'viewer');
  const branch = (await send(f.server, `/api/workspaces/${f.source.id}/copy`, {}, owner)).body;
  const destination = id => `/api/workspaces/${id}/presence?` + new URLSearchParams({ path: f.file.path, rev: '1' });
  const publisher = randomUUID(), follower = randomUUID();
  const publish = (id, sequence, live) => send(f.server, destination(id), {
    session: publisher, sequence, point: null, live: live && { gesture: null, ...live },
  }, owner);
  const watch = (id, sequence, target) => send(f.server, destination(id), { session: follower, sequence, point: null, watch: target }, viewer);
  const tabs = '<div><button>Main</button><button>Details</button></div>';
  const scene = { root: { tag: 'component', key: '0', attrs: { size: '100,80' }, children: [] },
    options: {}, selection: [], editing: true, panels: { tabs } };
  assert.equal((await publish(f.source.id, 1, { version: 1, dirty: false, scene })).status, 200);
  const parentPeer = (await watch(f.source.id, 1)).body.livePeers[0];
  assert.equal((await watch(branch.id, 2, { id: parentPeer.id, version: 0 })).body.liveView, undefined);
  assert.equal((await publish(f.source.id, 2, null)).status, 200);
  const initialTabs = '<div><button>Main</button></div>';
  const branchScene = { ...scene, panels: { tabs: initialTabs } };
  assert.equal((await publish(branch.id, 3, { version: 2, dirty: false, scene: branchScene })).status, 200);
  const branchPeer = (await watch(branch.id, 3)).body.livePeers[0];
  assert.notEqual(branchPeer.id, parentPeer.id);
  assert.match(branchPeer.followKey, /^[a-f0-9]{24}$/);
  assert.equal(branchPeer.followKey, parentPeer.followKey);
  const joined = await watch(branch.id, 4, { id: branchPeer.id, version: 0 });
  assert.equal(joined.body.liveView.scene.panels.tabs, initialTabs);

  const changes = { rootAttrs: [['0', 'size', '112,80']], tabs };
  assert.equal((await publish(branch.id, 4, { version: 3, dirty: true, delta: { base: 2, changes } })).status, 200);
  const updated = await watch(branch.id, 5, { id: branchPeer.id, version: 2, sceneVersion: 2, delta: true, rootAttrs: true });
  assert.equal(updated.body.liveView.dirty, true);
  assert.deepEqual(updated.body.liveView.delta, { base: 2, changes });
  assert.equal(f.store.workspace(branch.id).revision, 1);
  assert.equal(f.store.file(branch.id, f.file.path).hash, f.file.hash);
  const isolated = await watch(f.source.id, 6, { id: branchPeer.id, version: 0 });
  assert.equal(isolated.body.liveView, undefined);
  assert.deepEqual(isolated.body.livePeers, []);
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

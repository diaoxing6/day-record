const fs = require("node:fs"),vm=require("node:vm"),a=require("node:assert/strict"),S=require("../mac/sync.js");
const context={DaySync:S, document:{body:{classList:{contains:()=>false}}},setTimeout:()=>0};
vm.runInNewContext(fs.readFileSync(require("node:path").join(__dirname,"../mac/link.js"),"utf8"),context);
const cloud=new Map();
function create(device,existing=[],enabled=true){
  const meta={device,raw:JSON.stringify({version:1,entries:existing}),state:'',revision:'0',enabled};
  let status, drafting=false;
  const commands=async (key,arg)=>{
    if(key==='load') return {...meta};
    if(key==='save') {
      a.equal(arg.revision,meta.revision);
      meta.raw=arg.raw;meta.state=arg.state;meta.revision=String(+meta.revision+1);
      return meta.revision;
    }
    if(key==='connect'||key==='disconnect') {meta.enabled=key==='connect';return true;}
    if(key==='pull')return {snapshots:[...cloud.values()],waiting:false,peers:cloud.size-Number(cloud.has(device)),own:cloud.has(device),enabled:meta.enabled};
    if(key==='push'){a.equal(arg.state,meta.state);cloud.set(device,arg.state);return true;}
    throw Error(key);
  };
  const hooks={busy:()=>false,lock:()=>{},drafting:()=>drafting,update:()=>{},status:r=>{status=r;}};
  return {client:context.DayLink.create(commands,hooks),meta,rows:()=>JSON.parse(meta.raw).entries,hold:v=>drafting=v,state:()=>status};
}
(async()=>{
 const sleep=[1000,450,'睡觉'], play=[1450,30,'玩手机'];
 const mac=create("a-mac",[sleep],false),ios=create("b-phone");
 await mac.client.load();await ios.client.load();await mac.client.poll();a.equal(cloud.size,0);
 await mac.client.connect(true);await mac.client.poll();await ios.client.poll();
 a.deepEqual(ios.rows(),[sleep]);a.equal(cloud.size,2);
 await ios.client.save([sleep,play]);await ios.client.poll();mac.hold(true);await mac.client.poll();
 a.deepEqual(mac.rows(),[sleep]);mac.hold(false);await mac.client.poll();a.deepEqual(mac.rows(),[sleep,play]);
 await ios.client.save([[1000,415,'睡觉'],play]);await mac.client.save([[1000,400,'睡觉'],play]);
 await ios.client.poll();await mac.client.poll();await ios.client.poll();
 a.equal(mac.state().conflicts.length,1);
 await mac.client.resolve(mac.state().conflicts[0].id,true);await mac.client.poll();await ios.client.poll();a.equal(ios.state().conflicts.length,0);a.deepEqual(ios.rows(),mac.rows());
 await mac.client.save([play]);await mac.client.poll();await ios.client.poll();a.deepEqual(ios.rows(),[play]);
 const oldrev=mac.meta.revision;cloud.set("bad","{oops");await mac.client.poll();a.equal(mac.meta.revision,oldrev);a(mac.state().reason);
 console.log("Desktop/phone bridge integration passed, including migration, offline conflict and stale copies.")
})().catch(e=>{console.error(e);process.exitCode=1;});

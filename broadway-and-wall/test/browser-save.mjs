// Real storage paths in a disposable browser. A unique loopback URL and a
// temporary profile isolate the fixtures from any existing game saves.
import {build} from "esbuild";
import {createServer} from "node:http";
import {randomUUID} from "node:crypto";
import {spawn} from "node:child_process";
import {once} from "node:events";
import {existsSync,mkdtempSync,rmSync} from "node:fs";
import {join} from "node:path";
import {tmpdir} from "node:os";
import {fileURLToPath} from "node:url";
import assert from "node:assert/strict";
import {replacer,reviver} from "./rs-engine.mjs";

export async function browserSave(state) {
  const chrome=process.env.BW_CHROME??["/usr/bin/google-chrome","/usr/bin/chromium","/usr/bin/chromium-browser"].find(existsSync);
  assert(chrome,"Set BW_CHROME to test IndexedDB");
  const cwd=fileURLToPath(new URL("../",import.meta.url));
  const built=await build({absWorkingDir:cwd,entryPoints:["src/state/saves.ts"],bundle:true,
    format:"iife",globalName:"saves",write:false,alias:{"@":join(cwd,"src")}});
  const token="/"+randomUUID()+"/";
  const payload=JSON.stringify({kind:"broadway-and-wall-save",v:1,state},replacer);
  const html=`<script src="saves.js"></script><script>
    (async()=>{
      const text=await (await fetch("fixture")).text();
      const imported=await saves.importSaveText(text,"from-file");
      if(imported.err) throw Error(imported.err);
      const game=await saves.loadGame("from-file");
      await saves.saveGame("manual",game);
      const read=await saves.loadGame("manual");
      if(!(read.economy.f.id instanceof Float64Array)) throw Error("typed columns lost");
      const meta=await saves.listSaves();
      if(!["manual","from-file"].every(name=>meta.some(x=>x.slot===name&&x.month===game.month&&x.cash===game.cash)))
        throw Error("stale slot metadata");
      const invalid=await saves.importSaveText("{","broken");
      if(!invalid.err || await saves.loadGame("broken")) throw Error("accepted truncated save");
      await fetch("result",{method:"POST",body:saves.exportSaveText(read)});
    })().catch(err=>fetch("result",{method:"POST",body:JSON.stringify({error:String(err)})}));
  </script>`;
  const profile=mkdtempSync(join(tmpdir(),"bw-save-"));
  let child,timer;
  const {promise,resolve,reject}=Promise.withResolvers();
  const server=createServer((req,res)=>{
    if(req.url===token)res.writeHead(200,{"Content-Type":"text/html"}).end(html);
    else if(req.url===token+"saves.js")res.writeHead(200,{"Content-Type":"text/javascript"}).end(built.outputFiles[0].contents);
    else if(req.url===token+"fixture")res.end(payload);
    else if(req.url===token+"result"&&req.method==="POST"){
      let data="";
      req.setEncoding("utf8").on("data",s=>{data+=s;}).on("error",reject).on("end",()=>{
        res.end("ok");
        try {
          const doc=JSON.parse(data,reviver);
          if(doc.error)throw Error(doc.error);
          assert.equal(doc.kind,"broadway-and-wall-save");
          assert.equal(doc.v,1);
          resolve(doc.state);
        }catch(e){reject(e);}
      });
    }else res.writeHead(404).end();
  });
  try {
    server.listen(0,"127.0.0.1");
    await once(server,"listening");
    child=spawn(chrome,["--headless=new","--no-sandbox","--disable-background-networking",
      "--user-data-dir="+profile,"http://127.0.0.1:"+server.address().port+token],{stdio:"ignore",detached:true});
    child.on("error",reject).once("exit",code=>reject(Error("browser stopped "+code)));
    timer=setTimeout(()=>reject(Error("IndexedDB timeout")),90000);
    return await promise;
  }finally{
    clearTimeout(timer);
    server.close();server.closeAllConnections();
    // Chrome's helper processes outlive the browser and go on writing its profile, so removing the folder raced them
    // (ENOTEMPTY, after every check had passed). It runs in its own process group: end the whole group, then remove.
    if(child?.pid){
      const exit=child.exitCode===null&&child.signalCode===null?once(child,"exit"):null;
      try{process.kill(-child.pid,"SIGKILL");}catch(e){if(e.code!=="ESRCH")throw e;}
      await exit;
    }
    rmSync(profile,{recursive:true,force:true,maxRetries:20,retryDelay:100});
  }
}

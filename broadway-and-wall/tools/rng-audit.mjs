import {changed} from "./audit-delta.mjs";
import {inventory} from "./rust-scan.mjs";
const base=process.env.QA_BASE??"origin/main";
const changes=changed(inventory(),["random"],base);
for(const x of changes) console.log(x.file,x.line,x.code);
const added=changes.length;
console.log(added,"new or changed draw lines against",base);
if(added&&process.env.RNG_NOTE!=="1"&&!/RNG-NOTE:/i.test(process.env.GIT_COMMIT_MESSAGE??"")) process.exitCode=1;

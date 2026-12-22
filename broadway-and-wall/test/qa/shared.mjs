// What the adapters of several subjects need (test/qa/shared.rs is its other half).

/** a module's own readers: in Rust its names start with the module's (qa.rs), so no other module can answer them */
export const readerOf=(E,subject)=>(name,key="",...args)=>E.qaRead(`${subject}.${name}`,key,...args);

/** A firm crosses by its id when the state holds it as it is. An edited copy, or one the test made up, crosses whole and
 * stands in the state for that one read. */
export const firm=(g,r)=>{const own=g.rivals.find(x=>x.id===r.id);return own&&(own===r||JSON.stringify(own)===JSON.stringify(r))?r.id:r;};

// A DEAL VIEW CANNOT CROSS BACK. The test holds the fields Rust read off it; a read that takes one strikes the same
// view again, on the state and the lot it was struck on.
const struck=new WeakMap();
/** the view, remembered with what it was struck on (`ask`: shared.rs view_of) */
export const strike=(view,g,bbl,ask)=>{struck.set(view,{g,bbl,ask});return view;};
/** what `view` was struck on; an error on another state, or another lot than `bbl` */
export const struckOn=(what,view,g,bbl)=>{
  const q=struck.get(view);
  if(!q||q.g!==g||(bbl!==undefined&&q.bbl!==bbl)) throw Error(`${what}: a view struck on another state or lot`);
  return q;
};

/** An economy crosses as the fields a rule reads; one it lacks is absent for the rule too (shared.rs econ_with). */
export const econOf=(e,...fields)=>Object.fromEntries(fields.map(k=>[k,e[k]??null]));
/** the fields of the space market */
export const spaceOf=e=>econOf(e,"stock","occupied","darkSf","pool","turnMeas");

/** An engine table, read the first time a test asks for it (a state must be held by then). */
export const once=get=>{let v;return ()=>v??=get();};

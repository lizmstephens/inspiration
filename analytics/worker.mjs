import {createRemoteJWKSet,jwtVerify} from 'jose';
const site='https://thehummingbirds.net',project='hummingbird-4b053';
const keys=createRemoteJWKSet(new URL('https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com'));
const owners=['7a9e188b3092d6620e2f14e2731eeb10d8b304b85d6468a5015cc5db1c00e057','82300c1c724c2a70d4194488e0eb781d3d6bb56f93827c1aba678a3be51ee82b'];
async function permitted(req){
 try{
 const token=req.headers.get('Authorization')||'';
 if(!token.startsWith('Bearer '))return false;
 const {payload:p}=await jwtVerify(token.slice(7),keys,{algorithms:['RS256'],issuer:'https://securetoken.google.com/'+project,audience:project,requiredClaims:['exp','iat','sub','auth_time']});
 if(!p.sub||p.iat>Date.now()/1000+30||p.email_verified!==true)return false;
 const hash=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(p.email.toLowerCase()));
 return owners.includes(Array.from(new Uint8Array(hash),b=>b.toString(16).padStart(2,'0')).join(''));
 }catch{return false}
}
const date=ms=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/London'}).format(ms);
let initialized,ids,expires=0;
async function published(id){
 if(Date.now()>expires){
 const res=await fetch(site+'/inspiration.json');
 if(!res.ok)return false;
 ids=new Set((await res.json()).map(s=>s.id)); expires=Date.now()+300000;
 }
 return ids.has(id);
}
async function setup(db){
 if(!initialized)initialized=db.prepare('CREATE TABLE IF NOT EXISTS totals(day TEXT,kind TEXT,story TEXT,audience TEXT,n INTEGER NOT NULL,PRIMARY KEY(day,kind,story,audience)) WITHOUT ROWID').run().catch(e=>{initialized=null;throw e});
 await initialized;
}
export default {async fetch(req,env){
 const u=new URL(req.url);
 const headers={'Access-Control-Allow-Origin':site,'Access-Control-Allow-Methods':'GET,POST,OPTIONS','Access-Control-Allow-Headers':'Authorization,Content-Type','Cache-Control':'no-store','Content-Type':'application/json'};
 const reply=(status,data)=>new Response(data===undefined?null:JSON.stringify(data),{status,headers});
 if(u.pathname==='/health'&&req.method==='GET')return reply(200,{bound:!!env.DB,enabled:env.ENABLED==='yes'});
 if(req.headers.get('Origin')!==site||u.search)return reply(403);
 if(req.method==='OPTIONS')return reply(204);
 try{
 const day=date(Date.now());
 if(u.pathname==='/report'&&req.method==='GET'){
 if(!await permitted(req))return reply(403);
 await setup(env.DB);
 const {results}=await env.DB.prepare("SELECT day,kind,story,audience,n FROM totals WHERE day>=date(?,'-29 days') ORDER BY day").bind(day).all();
 return reply(200,{day,results,enabled:env.ENABLED==='yes'});
 }
 if(u.pathname!=='/count'||req.method!=='POST')return reply(404);
 if(env.ENABLED!=='yes')return reply(503);
 if(!/^text\/plain\b/.test(req.headers.get('content-type')||'')||!(Number(req.headers.get('content-length'))<=140))return reply(400);
 const reader=req.body?.getReader();if(!reader)return reply(400);
 let raw='';for(;;){const {done,value}=await reader.read();if(done)break;if(raw.length+value.length>140)return reply(413);raw+=String.fromCharCode(...value)}
 const hit=/^(book|story|reflection|source)\|(in|out)\|([a-z0-9-]{0,100})$/.exec(raw);
 if(!hit)return reply(400);
 const [,kind,audience,story]=hit;
 if(kind==='book'?story!=='':!story||!await published(story))return reply(400);
 await setup(env.DB);
 await env.DB.prepare('INSERT INTO totals VALUES(?,?,?,?,1) ON CONFLICT(day,kind,story,audience) DO UPDATE SET n=n+1 WHERE n<10000').bind(day,kind,story,audience).run();
 return reply(204);
 }catch{return reply(503)}
},async scheduled(event,env){
 await setup(env.DB);
 await env.DB.prepare("DELETE FROM totals WHERE day<date(?,'-29 days')").bind(date(Date.now())).run();
}};

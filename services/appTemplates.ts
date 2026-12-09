/**
 * NVK-AI-OS — verified app templates (Dec 8, 2026 builder upgrade).
 *
 * WHY TEMPLATES EXIST — measured, not assumed. The recommended engine
 * (CODEXA's free Workers AI gateway, /ai/generate) was tested live on
 * Dec 8 for a full chess game: a verbose prompt hit the gateway's
 * token budget and truncated mid-file (no </html>, no checkmate
 * logic); a compact prompt hit the same cap and truncated; a two-part
 * "continue from a marker" attempt produced invalid code (PHP tags in
 * a static HTML file) and ignored the marker. Round 5 found the real
 * cause: the OS never sent max_tokens, so the gateway silently gave
 * 512 tokens per call (~1,500 chars) — the "cap" was a default, not
 * a model limit. The builder now requests the full 4096-token cap
 * (GATEWAY_MAX_TOKENS in appBuilder.ts) and games split first, so a
 * complete rules-correct chess game fits the budget the endpoint
 * allows.
 *
 * Dec 8, 17:00 PT (NvK correction): "Chess is not supposed to be a
 * pre-made game, it is supposed to prove it can make it." The chess
 * template was REMOVED in round 5 — a chess request must GENERATE
 * through the gateway split path, never serve canned code. The same
 * rule covers every game/app prompt in the 50-prompt acceptance
 * suite (research_notes/os-builder-50-game-app-tests-2026-12-08.md).
 * The remaining templates (todo, calculator, pomodoro, 3D viz) are
 * the OFFLINE FALLBACK only: they serve ONLY when cloud generation
 * is off. When cloud is on, every request generates — see
 * buildApp in appBuilder.ts. A template is real, working,
 * deployable code — the same as any project scaffold. What it is NOT
 * is a model generation: the panel says which engine produced each
 * app.
 *
 * Dec 8 (earlier): the pomodoro timer joined the templates for the same
 * measured reason — the live gateway truncated a pomodoro app mid-file
 * in 2 of 5 live runs even after the compact-prompt + short-retry
 * repair, so a focus timer now builds offline every time cloud is off.
 */

export interface AppTemplate {
  id: string;
  /** Keywords (lowercase, substring-matched) that select this template. */
  keywords: string[];
  title: string;
  description: string;
  features: string[];
  /** Complete single-file HTML. {{TITLE}} is replaced at build time. */
  html: string;
}

import { threeSandboxImportMap } from './threeSandboxRuntime';

/**
 * 3D templates (Dec 8, 2026 — Top-50 #39). Each one is a verified
 * single-file app that imports the LOCAL three.js runtime via the
 * import map (services/threeSandboxRuntime) — zero CDN, zero external
 * requests. The THREE surface used is deliberately small (Scene,
 * PerspectiveCamera, WebGLRenderer, Points/BufferGeometry, Mesh,
 * OrbitControls) so the jsdom mount test can stub it. Every template
 * exposes window.NVK3D = { tick, setParam, state } as the test/debug
 * hook, and shows an honest message when WebGL is unavailable instead
 * of a blank canvas. A downloaded copy needs the three-sandbox folder
 * alongside it (see threeSandboxRuntime.ts).
 */
const IMPORTMAP_3D = threeSandboxImportMap('./');

export const ORBIT_PARTICLES_HTML = '<!DOCTYPE html>\n' +
'<html lang="en">\n' +
'<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">\n' +
'<title>{{TITLE}}</title>\n' +
'<style>body{font-family:system-ui,sans-serif;background:#05070d;color:#e8eef4;margin:0;padding:16px;text-align:center}h1{font-size:20px;margin:8px 0}#view{width:100%;max-width:640px;height:420px;margin:12px auto;border:1px solid #1e293b;border-radius:12px;overflow:hidden;background:#020617}#status{font-size:13px;opacity:.8;min-height:18px}.row{display:flex;gap:16px;justify-content:center;flex-wrap:wrap;margin-top:10px}.ctl{background:#0f172a;border:1px solid #1e293b;border-radius:8px;padding:10px 14px;min-width:160px;text-align:left}.ctl label{display:block;font-size:12px;opacity:.8;margin-bottom:4px}.ctl output{font-size:13px;color:#34d399}</style></head>\n' +
'<body><h1>{{TITLE}}</h1><div id="status">Loading 3D…</div><div id="view"></div>\n' +
'<div class="row"><div class="ctl"><label>Particles <output id="oCount">600</output></label><input id="sCount" type="range" min="100" max="2000" step="100" value="600"></div>' +
'<div class="ctl"><label>Spread <output id="oSpread">5.0</output></label><input id="sSpread" type="range" min="2" max="10" step="0.5" value="5"></div>' +
'<div class="ctl"><label>Spin speed <output id="oSpeed">1.0</output></label><input id="sSpeed" type="range" min="0" max="3" step="0.1" value="1"></div></div>\n' +
IMPORTMAP_3D + '\n' +
'<script type="module">\n' +
'import * as THREE from \'three\';\n' +
'import { OrbitControls } from \'three/addons/controls/OrbitControls.js\';\n' +
'var state={count:600,spread:5,speed:1};\n' +
'var status=document.getElementById("status");\n' +
'var renderer,scene,camera,points,controls;\n' +
'function buildPoints(){\n' +
'  var pos=new Float32Array(state.count*3);\n' +
'  for(var i=0;i<state.count;i++){var th=Math.random()*Math.PI*2,ph=Math.acos(2*Math.random()-1),r=state.spread*(0.6+Math.random()*0.4);pos[i*3]=r*Math.sin(ph)*Math.cos(th);pos[i*3+1]=r*Math.sin(ph)*Math.sin(th);pos[i*3+2]=r*Math.cos(ph);}\n' +
'  var g=new THREE.BufferGeometry();g.setAttribute("position",new THREE.BufferAttribute(pos,3));\n' +
'  var m=new THREE.PointsMaterial({color:0x00ffb3,size:0.06,transparent:true,opacity:0.85});\n' +
'  var p=new THREE.Points(g,m);if(points){scene.remove(points);points.geometry.dispose();points.material.dispose();}points=p;scene.add(p);\n' +
'}\n' +
'function tick(){if(!points)return;points.rotation.y+=0.003*state.speed;points.rotation.x+=0.001*state.speed;if(controls)controls.update();if(renderer)renderer.render(scene,camera);}\n' +
'function setParam(name,value){state[name]=value;if(name==="count"||name==="spread")buildPoints();document.getElementById("status").textContent=state.count+" particles · spread "+state.spread.toFixed(1)+" · speed "+state.speed.toFixed(1);}\n' +
'try{\n' +
'  scene=new THREE.Scene();camera=new THREE.PerspectiveCamera(60,640/420,0.1,100);camera.position.z=14;\n' +
'  renderer=new THREE.WebGLRenderer({antialias:true});renderer.setSize(640,420);\n' +
'  document.getElementById("view").appendChild(renderer.domElement);\n' +
'  controls=new OrbitControls(camera,renderer.domElement);\n' +
'  buildPoints();renderer.setAnimationLoop(tick);setParam("count",600);\n' +
'  status.textContent=state.count+" particles · spread "+state.spread.toFixed(1)+" · speed "+state.speed.toFixed(1);\n' +
'}catch(e){status.textContent="WebGL unavailable — 3D view cannot render in this browser: "+e.message;}\n' +
'document.getElementById("sCount").addEventListener("input",function(e){var v=parseInt(e.target.value,10);document.getElementById("oCount").textContent=v;setParam("count",v);});\n' +
'document.getElementById("sSpread").addEventListener("input",function(e){var v=parseFloat(e.target.value);document.getElementById("oSpread").textContent=v.toFixed(1);setParam("spread",v);});\n' +
'document.getElementById("sSpeed").addEventListener("input",function(e){var v=parseFloat(e.target.value);document.getElementById("oSpeed").textContent=v.toFixed(1);setParam("speed",v);});\n' +
'window.NVK3D={tick:tick,setParam:setParam,state:function(){return {count:state.count,spread:state.spread,speed:state.speed};}};\n' +
'</script></body></html>\n';

export const SCATTER_3D_HTML = '<!DOCTYPE html>\n' +
'<html lang="en">\n' +
'<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">\n' +
'<title>{{TITLE}}</title>\n' +
'<style>body{font-family:system-ui,sans-serif;background:#05070d;color:#e8eef4;margin:0;padding:16px;text-align:center}h1{font-size:20px;margin:8px 0}#view{width:100%;max-width:640px;height:420px;margin:12px auto;border:1px solid #1e293b;border-radius:12px;overflow:hidden;background:#020617}#status{font-size:13px;opacity:.8;min-height:18px}.row{display:flex;gap:16px;justify-content:center;flex-wrap:wrap;margin-top:10px}.ctl{background:#0f172a;border:1px solid #1e293b;border-radius:8px;padding:10px 14px;min-width:160px;text-align:left}.ctl label{display:block;font-size:12px;opacity:.8;margin-bottom:4px}.ctl output{font-size:13px;color:#38bdf8}</style></head>\n' +
'<body><h1>{{TITLE}}</h1><div id="status">Loading 3D…</div><div id="view"></div>\n' +
'<div class="row"><div class="ctl"><label>Points <output id="oCount">120</output></label><input id="sCount" type="range" min="20" max="300" step="10" value="120"></div>' +
'<div class="ctl"><label>Link distance <output id="oLink">2.5</output></label><input id="sLink" type="range" min="1" max="5" step="0.5" value="2.5"></div></div>\n' +
IMPORTMAP_3D + '\n' +
'<script type="module">\n' +
'import * as THREE from \'three\';\n' +
'import { OrbitControls } from \'three/addons/controls/OrbitControls.js\';\n' +
'var state={count:120,link:2.5,links:0};\n' +
'var status=document.getElementById("status");\n' +
'var renderer,scene,camera,group,controls,pts=[];\n' +
'function dist(a,b){var dx=a[0]-b[0],dy=a[1]-b[1],dz=a[2]-b[2];return Math.sqrt(dx*dx+dy*dy+dz*dz);}\n' +
'function build(){\n' +
'  pts=[];for(var i=0;i<state.count;i++)pts.push([(Math.random()-0.5)*10,(Math.random()-0.5)*10,(Math.random()-0.5)*10]);\n' +
'  if(group){scene.remove(group);}\n' +
'  group=new THREE.Group();\n' +
'  var pos=new Float32Array(state.count*3);\n' +
'  for(var j=0;j<state.count;j++){pos[j*3]=pts[j][0];pos[j*3+1]=pts[j][1];pos[j*3+2]=pts[j][2];}\n' +
'  var g=new THREE.BufferGeometry();g.setAttribute("position",new THREE.BufferAttribute(pos,3));\n' +
'  group.add(new THREE.Points(g,new THREE.PointsMaterial({color:0x38bdf8,size:0.12})));\n' +
'  var lp=[];var n=0;\n' +
'  for(var a=0;a<state.count;a++)for(var b=a+1;b<state.count;b++){if(dist(pts[a],pts[b])<state.link){lp.push(pts[a][0],pts[a][1],pts[a][2],pts[b][0],pts[b][1],pts[b][2]);n++;}}\n' +
'  state.links=n;\n' +
'  var lg=new THREE.BufferGeometry();lg.setAttribute("position",new THREE.BufferAttribute(new Float32Array(lp),3));\n' +
'  group.add(new THREE.LineSegments(lg,new THREE.LineBasicMaterial({color:0x38bdf8,transparent:true,opacity:0.35})));\n' +
'  scene.add(group);\n' +
'}\n' +
'function tick(){if(!group)return;group.rotation.y+=0.002;if(controls)controls.update();if(renderer)renderer.render(scene,camera);}\n' +
'function setParam(name,value){state[name]=value;build();status.textContent=state.count+" points · "+state.links+" links (distance < "+state.link.toFixed(1)+")";}\n' +
'try{\n' +
'  scene=new THREE.Scene();camera=new THREE.PerspectiveCamera(60,640/420,0.1,100);camera.position.z=16;\n' +
'  renderer=new THREE.WebGLRenderer({antialias:true});renderer.setSize(640,420);\n' +
'  document.getElementById("view").appendChild(renderer.domElement);\n' +
'  controls=new OrbitControls(camera,renderer.domElement);\n' +
'  build();renderer.setAnimationLoop(tick);status.textContent=state.count+" points · "+state.links+" links (distance < "+state.link.toFixed(1)+")";\n' +
'}catch(e){status.textContent="WebGL unavailable — 3D view cannot render in this browser: "+e.message;}\n' +
'document.getElementById("sCount").addEventListener("input",function(e){var v=parseInt(e.target.value,10);document.getElementById("oCount").textContent=v;setParam("count",v);});\n' +
'document.getElementById("sLink").addEventListener("input",function(e){var v=parseFloat(e.target.value);document.getElementById("oLink").textContent=v.toFixed(1);setParam("link",v);});\n' +
'window.NVK3D={tick:tick,setParam:setParam,state:function(){return {count:state.count,link:state.link,links:state.links};}};\n' +
'</script></body></html>\n';

export const PARAM_3D_HTML = '<!DOCTYPE html>\n' +
'<html lang="en">\n' +
'<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">\n' +
'<title>{{TITLE}}</title>\n' +
'<style>body{font-family:system-ui,sans-serif;background:#05070d;color:#e8eef4;margin:0;padding:16px;text-align:center}h1{font-size:20px;margin:8px 0}#view{width:100%;max-width:640px;height:420px;margin:12px auto;border:1px solid #1e293b;border-radius:12px;overflow:hidden;background:#020617}#status{font-size:13px;opacity:.8;min-height:18px}.row{display:flex;gap:16px;justify-content:center;flex-wrap:wrap;margin-top:10px}.ctl{background:#0f172a;border:1px solid #1e293b;border-radius:8px;padding:10px 14px;min-width:160px;text-align:left}.ctl label{display:block;font-size:12px;opacity:.8;margin-bottom:4px}.ctl output{font-size:13px;color:#f59e0b}</style></head>\n' +
'<body><h1>{{TITLE}}</h1><div id="status">Loading 3D…</div><div id="view"></div>\n' +
'<div class="row"><div class="ctl"><label>Twist (p) <output id="oTwist">2</output></label><input id="sTwist" type="range" min="1" max="5" step="1" value="2"></div>' +
'<div class="ctl"><label>Detail <output id="oDetail">64</output></label><input id="sDetail" type="range" min="16" max="128" step="16" value="64"></div>' +
'<div class="ctl"><label>Spin speed <output id="oSpeed">1.0</output></label><input id="sSpeed" type="range" min="0" max="3" step="0.1" value="1"></div></div>\n' +
IMPORTMAP_3D + '\n' +
'<script type="module">\n' +
'import * as THREE from \'three\';\n' +
'import { OrbitControls } from \'three/addons/controls/OrbitControls.js\';\n' +
'var state={twist:2,detail:64,speed:1};\n' +
'var status=document.getElementById("status");\n' +
'var renderer,scene,camera,mesh,controls;\n' +
'function build(){\n' +
'  var geo=new THREE.TorusKnotGeometry(2.2,0.7,Math.floor(state.detail*2),16,state.twist,3);\n' +
'  var mat=new THREE.MeshBasicMaterial({color:0xf59e0b,wireframe:true});\n' +
'  var m=new THREE.Mesh(geo,mat);if(mesh){scene.remove(mesh);mesh.geometry.dispose();mesh.material.dispose();}mesh=m;scene.add(m);\n' +
'}\n' +
'function tick(){if(!mesh)return;mesh.rotation.y+=0.01*state.speed;mesh.rotation.x+=0.004*state.speed;if(controls)controls.update();if(renderer)renderer.render(scene,camera);}\n' +
'function setParam(name,value){state[name]=value;if(name==="twist"||name==="detail")build();status.textContent="twist p="+state.twist+" · detail "+state.detail+" · speed "+state.speed.toFixed(1);}\n' +
'try{\n' +
'  scene=new THREE.Scene();camera=new THREE.PerspectiveCamera(60,640/420,0.1,100);camera.position.z=12;\n' +
'  renderer=new THREE.WebGLRenderer({antialias:true});renderer.setSize(640,420);\n' +
'  document.getElementById("view").appendChild(renderer.domElement);\n' +
'  controls=new OrbitControls(camera,renderer.domElement);\n' +
'  build();renderer.setAnimationLoop(tick);status.textContent="twist p="+state.twist+" · detail "+state.detail+" · speed "+state.speed.toFixed(1);\n' +
'}catch(e){status.textContent="WebGL unavailable — 3D view cannot render in this browser: "+e.message;}\n' +
'document.getElementById("sTwist").addEventListener("input",function(e){var v=parseInt(e.target.value,10);document.getElementById("oTwist").textContent=v;setParam("twist",v);});\n' +
'document.getElementById("sDetail").addEventListener("input",function(e){var v=parseInt(e.target.value,10);document.getElementById("oDetail").textContent=v;setParam("detail",v);});\n' +
'document.getElementById("sSpeed").addEventListener("input",function(e){var v=parseFloat(e.target.value);document.getElementById("oSpeed").textContent=v.toFixed(1);setParam("speed",v);});\n' +
'window.NVK3D={tick:tick,setParam:setParam,state:function(){return {twist:state.twist,detail:state.detail,speed:state.speed};}};\n' +
'</script></body></html>\n';

export const TODO_HTML = '<!DOCTYPE html>\n' +
'<html lang="en">\n' +
'<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">\n' +
'<title>{{TITLE}}</title>\n' +
'<style>body{font-family:system-ui,sans-serif;background:#101418;color:#e8eef4;max-width:560px;margin:0 auto;padding:20px}h1{font-size:22px}input[type=text]{flex:1;padding:10px;border-radius:8px;border:1px solid #334155;background:#1e293b;color:#fff}.row{display:flex;gap:8px}button{background:#38bdf8;border:0;border-radius:8px;padding:10px 14px;font-weight:700;cursor:pointer}ul{list-style:none;padding:0}li{display:flex;gap:10px;align-items:center;background:#1e293b;border-radius:8px;padding:10px;margin:8px 0}li.done span{text-decoration:line-through;opacity:.55}li span{flex:1}.del{background:#ef4444;color:#fff;padding:6px 10px}.f{margin-top:12px;font-size:14px;opacity:.8}.f button{background:#334155;color:#fff;padding:6px 10px}</style></head>\n' +
'<body><h1>{{TITLE}}</h1><div class="row"><input id="in" type="text" placeholder="Add a todo…"><button id="add">Add</button></div>' +
'<div class="f"><button data-f="all">All</button> <button data-f="open">Open</button> <button data-f="done">Done</button> <span id="count"></span></div>' +
'<ul id="list"></ul>\n' +
'<script>\n' +
'var KEY="nvk-todo-v1";var items=[];try{items=JSON.parse(localStorage.getItem(KEY)||"[]");}catch(e){items=[];}\n' +
'var filter="all";\n' +
'function save(){try{localStorage.setItem(KEY,JSON.stringify(items));}catch(e){}}\n' +
'function render(){var ul=document.getElementById("list");ul.innerHTML="";var shown=items.filter(function(t){return filter==="all"||(filter==="open"?!t.done:t.done);});shown.forEach(function(t){var li=document.createElement("li");if(t.done)li.className="done";var c=document.createElement("input");c.type="checkbox";c.checked=t.done;c.addEventListener("change",function(){t.done=c.checked;save();render();});var s=document.createElement("span");s.textContent=t.text;var d=document.createElement("button");d.className="del";d.textContent="Delete";d.addEventListener("click",function(){items=items.filter(function(x){return x!==t;});save();render();});li.appendChild(c);li.appendChild(s);li.appendChild(d);ul.appendChild(li);});document.getElementById("count").textContent=items.filter(function(t){return !t.done;}).length+" open / "+items.length+" total";}\n' +
'function add(){var inp=document.getElementById("in");var v=inp.value.trim();if(!v)return;items.push({text:v,done:false});inp.value="";save();render();}\n' +
'document.getElementById("add").addEventListener("click",add);\n' +
'document.getElementById("in").addEventListener("keydown",function(e){if(e.key==="Enter")add();});\n' +
'document.querySelectorAll("[data-f]").forEach(function(b){b.addEventListener("click",function(){filter=b.getAttribute("data-f");render();});});\n' +
'render();\n' +
'window.NVKTodo={items:function(){return items.slice();},add:function(t){items.push({text:t,done:false});save();render();}};\n' +
'</script></body></html>\n';

export const POMODORO_HTML = '<!DOCTYPE html>\n' +
'<html lang="en">\n' +
'<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">\n' +
'<title>{{TITLE}}</title>\n' +
'<style>body{font-family:system-ui,sans-serif;background:#101418;color:#e8eef4;display:flex;justify-content:center;padding:20px}.box{width:320px;background:#1e293b;border-radius:12px;padding:20px;text-align:center}h1{font-size:18px;margin:0 0 4px}#mode{font-size:13px;opacity:.75;margin-bottom:10px}#time{font-size:56px;font-weight:700;font-variant-numeric:tabular-nums;margin:8px 0}.modes{display:flex;gap:6px;justify-content:center;margin-bottom:14px}.modes button{background:#334155;color:#fff;border:0;border-radius:8px;padding:8px 10px;cursor:pointer;font-size:13px}.modes button.on{background:#f59e0b}.ctrl{display:flex;gap:8px;justify-content:center}button.big{background:#22c55e;color:#06281a;border:0;border-radius:8px;padding:12px 20px;font-weight:700;font-size:16px;cursor:pointer}button.ghost{background:#334155;color:#fff;border:0;border-radius:8px;padding:12px 16px;font-weight:700;cursor:pointer}#dots{margin-top:14px;font-size:18px;letter-spacing:4px}#done{margin-top:8px;font-size:13px;opacity:.75}</style></head>\n' +
'<body><div class="box"><h1>{{TITLE}}</h1><div id="mode">Focus</div><div id="time">25:00</div>' +
'<div class="modes"><button data-m="focus" class="on">Focus 25</button><button data-m="short">Break 5</button><button data-m="long">Long 15</button></div>' +
'<div class="ctrl"><button id="toggle" class="big">Start</button><button id="reset" class="ghost">Reset</button></div>' +
'<div id="dots">○○○○</div><div id="done">0 sessions done</div></div>\n' +
'<script>\n' +
'var DUR={focus:1500,short:300,long:900};var LABEL={focus:"Focus",short:"Short Break",long:"Long Break"};\n' +
'var mode="focus",left=DUR.focus,running=false,completed=0,timer=null;\n' +
'function fmt(s){var m=Math.floor(s/60),r=s%60;return (m<10?"0":"")+m+":"+(r<10?"0":"")+r;}\n' +
'function show(){document.getElementById("time").textContent=fmt(left);document.getElementById("mode").textContent=LABEL[mode];document.getElementById("toggle").textContent=running?"Pause":"Start";document.querySelectorAll("[data-m]").forEach(function(b){b.className=b.getAttribute("data-m")===mode?"on":"";});var filled=mode==="long"?4:completed%4;var d="";for(var i=0;i<4;i++)d+=i<filled?"●":"○";document.getElementById("dots").textContent=d;document.getElementById("done").textContent=completed+" session"+(completed===1?"":"s")+" done";try{document.title=fmt(left)+" — "+LABEL[mode];}catch(e){}}\n' +
'function beep(){try{var C=window.AudioContext||window.webkitAudioContext;if(!C)return;var ctx=new C();var o=ctx.createOscillator();var g=ctx.createGain();o.connect(g);g.connect(ctx.destination);o.frequency.value=880;g.gain.value=0.08;o.start();o.stop(ctx.currentTime+0.4);}catch(e){}}\n' +
'function finish(){beep();if(mode==="focus"){completed++;mode=completed%4===0?"long":"short";}else{mode="focus";}left=DUR[mode];running=false;if(timer){clearInterval(timer);timer=null;}show();}\n' +
'function tick(){if(left>0)left--;if(left<=0){finish();}else{show();}}\n' +
'function start(){if(running)return;running=true;timer=setInterval(tick,1000);show();}\n' +
'function pause(){running=false;if(timer){clearInterval(timer);timer=null;}show();}\n' +
'function reset(){pause();left=DUR[mode];show();}\n' +
'function setMode(m){if(!DUR[m])return;pause();mode=m;left=DUR[m];show();}\n' +
'document.getElementById("toggle").addEventListener("click",function(){running?pause():start();});\n' +
'document.getElementById("reset").addEventListener("click",reset);\n' +
'document.querySelectorAll("[data-m]").forEach(function(b){b.addEventListener("click",function(){setMode(b.getAttribute("data-m"));});});\n' +
'show();\n' +
'window.NVKPomodoro={state:function(){return {mode:mode,secondsLeft:left,running:running,completed:completed};},start:start,pause:pause,reset:reset,setMode:setMode,tick:tick,setSeconds:function(n){left=n;show();}};\n' +
'</script></body></html>\n';

/** Simple calculator — keyboard + buttons, no eval of user input beyond the expression builder. */
export const CALCULATOR_HTML = '<!DOCTYPE html>\n' +
'<html lang="en">\n' +
'<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">\n' +
'<title>{{TITLE}}</title>\n' +
'<style>body{font-family:system-ui,sans-serif;background:#101418;color:#e8eef4;display:flex;justify-content:center;padding:20px}.calc{width:300px;background:#1e293b;border-radius:12px;padding:16px}#disp{background:#0f172a;border-radius:8px;padding:14px;font-size:26px;text-align:right;min-height:34px;word-wrap:break-word}.grid{display:grid;grid-template-columns:repeat(4,1fr);gap:8px;margin-top:12px}button{padding:16px;font-size:18px;border:0;border-radius:8px;background:#334155;color:#fff;cursor:pointer}button.op{background:#f59e0b}button.eq{background:#22c55e}</style></head>\n' +
'<body><div class="calc"><h1 style="font-size:18px;margin:0 0 10px">{{TITLE}}</h1><div id="disp">0</div><div class="grid">' +
'<button data-k="7">7</button><button data-k="8">8</button><button data-k="9">9</button><button data-k="/" class="op">\u00f7</button>' +
'<button data-k="4">4</button><button data-k="5">5</button><button data-k="6">6</button><button data-k="*" class="op">\u00d7</button>' +
'<button data-k="1">1</button><button data-k="2">2</button><button data-k="3">3</button><button data-k="-" class="op">\u2212</button>' +
'<button data-k="0">0</button><button data-k=".">.</button><button data-k="C">C</button><button data-k="+" class="op">+</button>' +
'<button data-k="=" class="eq" style="grid-column:span 4">=</button></div></div>\n' +
'<script>\n' +
'var cur="0",acc=null,op=null,fresh=true;\n' +
'function show(){document.getElementById("disp").textContent=cur;}\n' +
'function calc(a,b,o){a=parseFloat(a);b=parseFloat(b);if(o==="+")return a+b;if(o==="-")return a-b;if(o==="*")return a*b;if(o==="/")return b===0?"Error":a/b;return b;}\n' +
'function press(k){if(k>="0"&&k<="9"||k==="."){if(fresh){cur=k==="."?"0.":k;fresh=false;}else{if(k==="."&&cur.indexOf(".")>=0)return;cur=cur==="0"&&k!=="."?k:cur+k;}}else if(k==="C"){cur="0";acc=null;op=null;fresh=true;}else if(k==="="){if(op!==null){cur=String(calc(acc,cur,op));acc=null;op=null;fresh=true;}}else{if(op!==null&&!fresh){cur=String(calc(acc,cur,op));}acc=cur;op=k;fresh=true;}show();}\n' +
'document.querySelectorAll("button[data-k]").forEach(function(b){b.addEventListener("click",function(){press(b.getAttribute("data-k"));});});\n' +
'document.addEventListener("keydown",function(e){var k=e.key;if((k>="0"&&k<="9")||k==="."||k==="+"||k==="-"||k==="*"||k==="/")press(k);else if(k==="Enter"||k==="=")press("=");else if(k==="Escape")press("C");});\n' +
'show();\n' +
'window.NVKCalc={press:press,display:function(){return cur;}};\n' +
'</script></body></html>\n';

export const APP_TEMPLATES: AppTemplate[] = [
  {
    id: 'todo',
    keywords: ['todo', 'to-do', 'task list', 'tasks', 'track my', 'daily todos', 'checklist'],
    title: 'Todo Tracker',
    description: 'A todo list that saves on the device — add, check off, delete, filter open/done.',
    features: ['Add / complete / delete', 'Saved on device', 'Open / done filter'],
    html: TODO_HTML,
  },
  {
    id: 'calculator',
    keywords: ['calculator', 'calc', 'math', 'arithmetic'],
    title: 'Calculator',
    description: 'A pocket calculator with buttons and keyboard support.',
    features: ['+ − × ÷', 'Keyboard support', 'Clear / equals'],
    html: CALCULATOR_HTML,
  },
  {
    id: 'pomodoro',
    keywords: ['pomodoro', 'pomodoro timer', 'focus timer', 'tomato timer'],
    title: 'Pomodoro Timer',
    description: 'A Pomodoro focus timer — 25-minute focus, 5-minute breaks, long break every 4 sessions.',
    features: ['25 / 5 / 15-minute modes', 'Start / pause / reset', 'Session tracker', 'Sound on finish'],
    html: POMODORO_HTML,
  },
  {
    id: 'orbit-particles',
    keywords: ['3d orbit', 'orbit particle', 'particle field', '3d particles', 'particle sphere', 'orbit field', '3d particle'],
    title: '3D Orbit Particle Field',
    description: 'A rotating 3D particle sphere with sliders for count, spread and spin — local three.js, no CDN.',
    features: ['Local three.js runtime (no CDN)', 'OrbitControls drag/zoom', 'Particle count / spread / spin sliders'],
    html: ORBIT_PARTICLES_HTML,
  },
  {
    id: 'scatter-3d',
    keywords: ['3d scatter', 'scatter plot 3d', '3d graph', 'graph topology', 'network graph 3d', '3d network'],
    title: '3D Scatter & Graph',
    description: 'A 3D scatter of points with links between near neighbours — sliders for point count and link distance.',
    features: ['Local three.js runtime (no CDN)', 'OrbitControls drag/zoom', 'Point count / link distance sliders'],
    html: SCATTER_3D_HTML,
  },
  {
    id: 'param-3d',
    keywords: ['3d sliders', 'parameter sliders', 'torus knot', 'parametric 3d', '3d visualization', '3d viz', '3d shape'],
    title: '3D Parameter Sliders',
    description: 'An interactive 3D torus knot — sliders change its twist, detail and spin live.',
    features: ['Local three.js runtime (no CDN)', 'OrbitControls drag/zoom', 'Twist / detail / spin sliders'],
    html: PARAM_3D_HTML,
  },
];

/** Lowercase substring match on the user's prompt. First match wins. */
export function detectTemplate(prompt: string): AppTemplate | null {
  const p = (prompt || '').toLowerCase();
  for (const t of APP_TEMPLATES) {
    for (const k of t.keywords) {
      if (p.includes(k)) return t;
    }
  }
  return null;
}

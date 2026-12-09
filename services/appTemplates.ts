/**
 * NVK-AI-OS — verified app templates (Dec 8, 2026 builder upgrade).
 *
 * WHY TEMPLATES EXIST — measured, not assumed. The recommended engine
 * (CODEXA's free Workers AI gateway, /ai/generate) was tested live on
 * Dec 8 for a full chess game: a verbose prompt hit the gateway's
 * 4096-token cap and truncated mid-file (no </html>, no checkmate
 * logic); a compact prompt hit the same cap and truncated; a two-part
 * "continue from a marker" attempt produced invalid code (PHP tags in
 * a static HTML file) and ignored the marker. The 8B gateway model
 * cannot reliably emit a complete, rules-correct chess game in the
 * budget the endpoint allows. So the builder is a hybrid:
 *
 *  - KNOWN ARCHETYPES (this file): hand-written, tested single-file
 *    apps. They always work, and the UI labels them "Verified template"
 *    so nobody mistakes them for model output.
 *  - NOVEL PROMPTS: the gateway generates a compact single-file app
 *    (see appBuilder.ts), validated (JS must parse, no external
 *    scripts, must be complete) with one repair retry, or an honest
 *    failure. Small apps fit the 4096-token budget; large ones do not,
 *    and the builder says so instead of shipping a broken half-app.
 *
 * Dec 8 (later): the pomodoro timer joined the templates for the same
 * measured reason — the live gateway truncated a pomodoro app mid-file
 * in 2 of 5 live runs even after the compact-prompt + short-retry
 * repair, so a focus timer now builds offline every time.
 *
 * A template is real, working, deployable code — the same as any
 * project scaffold. What it is NOT is a model generation: the panel
 * says which engine produced each app.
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

/**
 * Full-rules chess. Single file, no dependencies. State is a 64-array
 * (index 0 = a8). Exposes window.NVKChess = { move, legalMoves, status,
 * board } as a test/debug hook — harmless in production, lets automated
 * tests play real games (Fool's mate, castling, en passant, promotion).
 */
export const CHESS_HTML = '<!DOCTYPE html>\n' +
'<html lang="en">\n' +
'<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">\n' +
'<title>{{TITLE}}</title>\n' +
'<style>\n' +
'body{font-family:system-ui,sans-serif;background:#181410;color:#f5efe6;margin:0;padding:16px;text-align:center}\n' +
'h1{font-size:20px;margin:8px 0}\n' +
'#board{display:grid;grid-template-columns:repeat(8,44px);grid-template-rows:repeat(8,44px);gap:0;margin:12px auto;width:352px;border:4px solid #5b4636;border-radius:4px}\n' +
'.sq{display:flex;align-items:center;justify-content:center;font-size:30px;cursor:pointer;position:relative;user-select:none}\n' +
'.l{background:#f0d9b5;color:#111}.d{background:#b58863;color:#111}\n' +
'.sel{outline:3px solid #f5c542;outline-offset:-3px}\n' +
'.tgt::after{content:"";position:absolute;width:14px;height:14px;border-radius:50%;background:rgba(20,120,60,.75)}\n' +
'.last{background:#cdd26a !important}\n' +
'.cap{color:#b91c1c}\n' +
'#status{font-size:16px;font-weight:600;min-height:22px}\n' +
'.row{display:flex;gap:16px;justify-content:center;flex-wrap:wrap;margin-top:10px}\n' +
'.box{background:#241d17;border:1px solid #5b4636;border-radius:8px;padding:8px 12px;min-width:140px;text-align:left}\n' +
'.box h3{margin:0 0 6px;font-size:13px;color:#f5c542}\n' +
'.box div{font-size:14px}\n' +
'#hist{max-height:120px;overflow-y:auto}\n' +
'button{background:#f5c542;border:0;border-radius:6px;padding:8px 14px;font-weight:700;cursor:pointer;margin:4px}\n' +
'#promo{display:none;margin:10px auto;padding:8px;background:#241d17;border:1px solid #f5c542;border-radius:8px;width:280px}\n' +
'#promo button{font-size:22px;padding:6px 12px}\n' +
'</style></head>\n' +
'<body>\n' +
'<h1>{{TITLE}}</h1>\n' +
'<div id="status">White to move</div>\n' +
'<div id="board"></div>\n' +
'<div id="promo"><div>Promote pawn to:</div>' +
'<button data-p="Q">\u2655</button><button data-p="R">\u2656</button>' +
'<button data-p="B">\u2657</button><button data-p="N">\u2658</button></div>\n' +
'<div><button id="newBtn">New Game</button><button id="flipBtn">Flip Board</button></div>\n' +
'<div class="row"><div class="box"><h3>Captured by White</h3><div id="capW"></div></div>' +
'<div class="box"><h3>Captured by Black</h3><div id="capB"></div></div>' +
'<div class="box"><h3>Moves</h3><div id="hist"></div></div></div>\n' +
'<script>\n' +
'var PIECES={P:"\\u2659",N:"\\u2658",B:"\\u2657",R:"\\u2656",Q:"\\u2655",K:"\\u2654",p:"\\u265F",n:"\\u265E",b:"\\u265D",r:"\\u265C",q:"\\u265B",k:"\\u265A"};\n' +
'var FILES="abcdefgh";\n' +
'function startBoard(){return [\"r\",\"n\",\"b\",\"q\",\"k\",\"b\",\"n\",\"r\",\"p\",\"p\",\"p\",\"p\",\"p\",\"p\",\"p\",\"p\",\"\",\"\",\"\",\"\",\"\",\"\",\"\",\"\",\"\",\"\",\"\",\"\",\"\",\"\",\"\",\"\",\"\",\"\",\"\",\"\",\"\",\"\",\"\",\"\",\"\",\"\",\"\",\"\",\"\",\"\",\"\",\"\",\"P\",\"P\",\"P\",\"P\",\"P\",\"P\",\"P\",\"P\",\"R\",\"N\",\"B\",\"Q\",\"K\",\"B\",\"N\",\"R\"];}\n' +
'var S;\n' +
'function reset(){S={b:startBoard(),turn:"w",castle:{K:true,Q:true,k:true,q:true},ep:-1,half:0,full:1,hist:[],capW:[],capB:[],over:null,flipped:false};render();}\n' +
'function col(p){return p?(p===p.toUpperCase()?"w":"b"):null;}\n' +
'function rc(i){return [Math.floor(i/8),i%8];}\n' +
'function sq(r,c){return FILES[c]+(8-r);}\n' +
'function inB(r,c){return r>=0&&r<8&&c>=0&&c<8;}\n' +
'function kingSq(b,color){var k=color==="w"?"K":"k";for(var i=0;i<64;i++)if(b[i]===k)return i;return -1;}\n' +
'function attacked(b,s,by){\n' +
'  var r=rc(s)[0],c=rc(s)[1];\n' +
'  var dir=by==="w"?1:-1;\n' +
'  var pr=r+dir;\n' +
'  if(inB(pr,c-1)&&b[pr*8+c-1]===(by==="w"?"P":"p"))return true;\n' +
'  if(inB(pr,c+1)&&b[pr*8+c+1]===(by==="w"?"P":"p"))return true;\n' +
'  var kn=[[-2,-1],[-2,1],[-1,-2],[-1,2],[1,-2],[1,2],[2,-1],[2,1]];\n' +
'  for(var i=0;i<8;i++){var nr=r+kn[i][0],nc=c+kn[i][1];if(inB(nr,nc)&&b[nr*8+nc]===(by==="w"?"N":"n"))return true;}\n' +
'  var kg=[[-1,-1],[-1,0],[-1,1],[0,-1],[0,1],[1,-1],[1,0],[1,1]];\n' +
'  for(var j=0;j<8;j++){var kr=r+kg[j][0],kc=c+kg[j][1];if(inB(kr,kc)&&b[kr*8+kc]===(by==="w"?"K":"k"))return true;}\n' +
'  var sl=[[-1,0],[1,0],[0,-1],[0,1],[-1,-1],[-1,1],[1,-1],[1,1]];\n' +
'  for(var d=0;d<8;d++){var dr=sl[d][0],dc=sl[d][1];var nr2=r+dr,nc2=c+dc;\n' +
'    while(inB(nr2,nc2)){var p=b[nr2*8+nc2];\n' +
'      if(p){var up=p.toUpperCase();var want=(d<4)?(up==="R"||up==="Q"):(up==="B"||up==="Q");\n' +
'        if(col(p)===by&&want)return true;break;}\n' +
'      nr2+=dr;nc2+=dc;}}\n' +
'  return false;\n' +
'}\n' +
'function pseudo(b,from,st){\n' +
'  var p=b[from];if(!p)return [];var color=col(p);var r=rc(from)[0],c=rc(from)[1];var out=[];var up=p.toUpperCase();\n' +
'  function add(to,flags){out.push({from:from,to:to,flags:flags||{}});}\n' +
'  function slide(drs){for(var d=0;d<drs.length;d++){var nr=r+drs[d][0],nc=c+drs[d][1];while(inB(nr,nc)){var t=b[nr*8+nc];if(!t){add(nr*8+nc);}else{if(col(t)!==color)add(nr*8+nc,{cap:true});break;}nr+=drs[d][0];nc+=drs[d][1];}}}\n' +
'  if(up==="P"){\n' +
'    var dir=color==="w"?-1:1;var startRow=color==="w"?6:1;var lastRow=color==="w"?0:7;\n' +
'    var one=r+dir;\n' +
'    if(inB(one,c)&&!b[one*8+c]){add(one*8+c,one===lastRow?{promo:true}:{});\n' +
'      var two=r+2*dir;if(r===startRow&&!b[two*8+c])add(two*8+c,{dbl:true});}\n' +
'    var caps=[c-1,c+1];\n' +
'    for(var k=0;k<2;k++){var cc=caps[k];if(!inB(one,cc))continue;var t2=b[one*8+cc];\n' +
'      if(t2&&col(t2)!==color)add(one*8+cc,one===lastRow?{cap:true,promo:true}:{cap:true});\n' +
'      else if(one*8+cc===st.ep)add(one*8+cc,{cap:true,ep:true});}\n' +
'  } else if(up==="N"){\n' +
'    var kn=[[-2,-1],[-2,1],[-1,-2],[-1,2],[1,-2],[1,2],[2,-1],[2,1]];\n' +
'    for(var i=0;i<8;i++){var nr=r+kn[i][0],nc=c+kn[i][1];if(!inB(nr,nc))continue;var t=b[nr*8+nc];if(!t)add(nr*8+nc);else if(col(t)!==color)add(nr*8+nc,{cap:true});}\n' +
'  } else if(up==="B"){slide([[-1,-1],[-1,1],[1,-1],[1,1]]);}\n' +
'  else if(up==="R"){slide([[-1,0],[1,0],[0,-1],[0,1]]);}\n' +
'  else if(up==="Q"){slide([[-1,0],[1,0],[0,-1],[0,1],[-1,-1],[-1,1],[1,-1],[1,1]]);}\n' +
'  else if(up==="K"){\n' +
'    var kg=[[-1,-1],[-1,0],[-1,1],[0,-1],[0,1],[1,-1],[1,0],[1,1]];\n' +
'    for(var j=0;j<8;j++){var nr=r+kg[j][0],nc=c+kg[j][1];if(!inB(nr,nc))continue;var t=b[nr*8+nc];if(!t)add(nr*8+nc);else if(col(t)!==color)add(nr*8+nc,{cap:true});}\n' +
'    var home=color==="w"?60:4;var opp=color==="w"?"b":"w";\n' +
'    if(from===home&&!attacked(b,home,opp)){\n' +
'      var cr=color==="w"?"K":"k",qr=color==="w"?"Q":"q";\n' +
'      if(st.castle[cr]&&!b[home+1]&&!b[home+2]&&b[home+3]===(color==="w"?"R":"r")&&!attacked(b,home+1,opp)&&!attacked(b,home+2,opp))add(home+2,{castle:"K"});\n' +
'      if(st.castle[qr]&&!b[home-1]&&!b[home-2]&&!b[home-3]&&b[home-4]===(color==="w"?"R":"r")&&!attacked(b,home-1,opp)&&!attacked(b,home-2,opp))add(home-2,{castle:"Q"});\n' +
'    }\n' +
'  }\n' +
'  return out;\n' +
'}\n' +
'function doMove(b,m,st,promo){\n' +
'  var mover=b[m.from];var color=col(mover);var promoPiece=promo||"Q";var nb=b.slice();var nst={castle:{K:st.castle.K,Q:st.castle.Q,k:st.castle.k,q:st.castle.q},ep:-1,half:st.half+1};\n' +
'  var captured=nb[m.to]||null;\n' +
'  if(m.flags.ep){var capSq=m.to+(color==="w"?8:-8);captured=nb[capSq];nb[capSq]="";}\n' +
'  nb[m.to]=m.flags.promo?(color==="w"?promoPiece.toUpperCase():promoPiece.toLowerCase()):mover;\n' +
'  nb[m.from]="";\n' +
'  if(m.flags.castle==="K"){nb[m.from+1]=nb[m.from+3];nb[m.from+3]="";}\n' +
'  if(m.flags.castle==="Q"){nb[m.from-1]=nb[m.from-4];nb[m.from-4]="";}\n' +
'  if(mover.toUpperCase()==="P"){nst.half=0;if(m.flags.dbl)nst.ep=(m.from+m.to)/2;}\n' +
'  if(captured)nst.half=0;\n' +
'  if(mover==="K"){nst.castle.K=false;nst.castle.Q=false;}\n' +
'  if(mover==="k"){nst.castle.k=false;nst.castle.q=false;}\n' +
'  if(mover==="R"&&m.from===56)nst.castle.Q=false;\n' +
'  if(mover==="R"&&m.from===63)nst.castle.K=false;\n' +
'  if(mover==="r"&&m.from===0)nst.castle.q=false;\n' +
'  if(mover==="r"&&m.from===7)nst.castle.k=false;\n' +
'  if(captured==="R"&&m.to===56)nst.castle.Q=false;\n' +
'  if(captured==="R"&&m.to===63)nst.castle.K=false;\n' +
'  if(captured==="r"&&m.to===0)nst.castle.q=false;\n' +
'  if(captured==="r"&&m.to===7)nst.castle.k=false;\n' +
'  return {b:nb,st:nst,captured:captured};\n' +
'}\n' +
'function legal(b,from,st){return pseudo(b,from,st).filter(function(m){var r=doMove(b,m,st);return !attacked(r.b,kingSq(r.b,col(b[from])),col(b[from])==="w"?"b":"w");});}\n' +
'function allLegal(b,color,st){var out=[];for(var i=0;i<64;i++)if(col(b[i])===color){var ms=legal(b,i,st);for(var j=0;j<ms.length;j++)out.push(ms[j]);}return out;}\n' +
'function inCheck(b,color){return attacked(b,kingSq(b,color),color==="w"?"b":"w");}\n' +
'function insufficient(b){var others=[];for(var i=0;i<64;i++){var p=b[i];if(p&&p.toUpperCase()!=="K")others.push(p);}if(others.length===0)return true;if(others.length===1&&(others[0].toUpperCase()==="B"||others[0].toUpperCase()==="N"))return true;return false;}\n' +
'function gameStatus(){\n' +
'  var ms=allLegal(S.b,S.turn,S);\n' +
'  if(ms.length===0){if(inCheck(S.b,S.turn))return (S.turn==="w"?"Black":"White")+" wins by checkmate";return "Draw by stalemate";}\n' +
'  if(insufficient(S.b))return "Draw — insufficient material";\n' +
'  if(S.half>=100)return "Draw — fifty moves";\n' +
'  return (S.turn==="w"?"White":"Black")+" to move"+(inCheck(S.b,S.turn)?" — check!":"");\n' +
'}\n' +
'function san(m,piece,promoPiece){\n' +
'  var s="";var up=piece.toUpperCase();\n' +
'  if(m.flags.castle==="K")s="O-O";else if(m.flags.castle==="Q")s="O-O-O";\n' +
'  else{if(up!=="P")s+=up;if(m.flags.cap){if(up==="P")s+=FILES[rc(m.from)[1]];s+="x";}s+=sq(rc(m.to)[0],rc(m.to)[1]);if(m.flags.promo)s+="="+(promoPiece||"Q");}\n' +
'  var r=doMove(S.b,m,S,promoPiece||"Q");var opp=S.turn==="w"?"b":"w";\n' +
'  if(allLegal(r.b,opp,r.st).length===0&&inCheck(r.b,opp))s+="#";else if(inCheck(r.b,opp))s+="+";\n' +
'  return s;\n' +
'}\n' +
'var sel=-1,targets=[],pending=null,lastMove=null;\n' +
'function render(){\n' +
'  var board=document.getElementById("board");\n' +
'  if(!board.children.length){for(var i=0;i<64;i++){var d=document.createElement("div");d.className="sq";d.id="sq"+i;d.addEventListener("click",onSquare);board.appendChild(d);}}\n' +
'  for(var i=0;i<64;i++){var di=S.flipped?63-i:i;var p=S.b[di];var el=board.children[i];\n' +
'    var r=rc(di)[0],c=rc(di)[1];el.className="sq "+(((r+c)%2===0)?"l":"d");\n' +
'    el.textContent=p?PIECES[p]:"";\n' +
'    if(di===sel)el.classList.add("sel");\n' +
'    if(lastMove&&(di===lastMove.from||di===lastMove.to))el.classList.add("last");\n' +
'    for(var t=0;t<targets.length;t++)if(targets[t].to===di)el.classList.add("tgt");}\n' +
'  document.getElementById("status").textContent=S.over||gameStatus();\n' +
'  document.getElementById("capW").textContent=S.capW.map(function(p){return PIECES[p];}).join(" ")+" ";\n' +
'  document.getElementById("capB").textContent=S.capB.map(function(p){return PIECES[p];}).join(" ")+" ";\n' +
'  var h="";for(var m=0;m<S.hist.length;m+=2){h+=((m/2)+1)+". "+S.hist[m]+" "+(S.hist[m+1]||"")+"  ";}\n' +
'  document.getElementById("hist").textContent=h;\n' +
'}\n' +
'function onSquare(e){\n' +
'  if(S.over)return;\n' +
'  var di=parseInt(e.currentTarget.id.slice(2),10);var idx=S.flipped?63-di:di;\n' +
'  if(pending)return;\n' +
'  for(var t=0;t<targets.length;t++){if(targets[t].to===idx){tryMove(targets[t]);return;}}\n' +
'  var p=S.b[idx];\n' +
'  if(p&&col(p)===S.turn){sel=idx;targets=legal(S.b,idx,S);}else{sel=-1;targets=[];}\n' +
'  render();\n' +
'}\n' +
'function tryMove(m){\n' +
'  if(m.flags.promo){pending=m;document.getElementById("promo").style.display="block";return;}\n' +
'  finishMove(m,"Q");\n' +
'}\n' +
'function finishMove(m,promoPiece){\n' +
'  var piece=S.b[m.from];\n' +
'  var s=san(m,piece,promoPiece);\n' +
'  var r=doMove(S.b,m,S,promoPiece);\n' +
'  if(r.captured){if(S.turn==="w")S.capW.push(r.captured);else S.capB.push(r.captured);}\n' +
'  S.b=r.b;S.castle=r.st.castle;S.ep=r.st.ep;S.half=r.st.half;S.full+=S.turn==="b"?1:0;\n' +
'  S.turn=S.turn==="w"?"b":"w";S.hist.push(s);lastMove={from:m.from,to:m.to};\n' +
'  sel=-1;targets=[];pending=null;document.getElementById("promo").style.display="none";\n' +
'  var st=gameStatus();\n' +
'  if(st.indexOf("wins by checkmate")>=0||st.indexOf("Draw")===0)S.over=st;\n' +
'  render();\n' +
'}\n' +
'document.getElementById("newBtn").addEventListener("click",function(){sel=-1;targets=[];pending=null;lastMove=null;reset();});\n' +
'document.getElementById("flipBtn").addEventListener("click",function(){S.flipped=!S.flipped;render();});\n' +
'document.querySelectorAll("#promo button").forEach(function(b){b.addEventListener("click",function(){if(pending)finishMove(pending,b.getAttribute("data-p"));});});\n' +
'reset();\n' +
'window.NVKChess={move:function(from,to,piece){var ms=allLegal(S.b,S.turn,S);for(var i=0;i<ms.length;i++){if(ms[i].from===from&&ms[i].to===to){finishMove(ms[i],piece||"Q");return true;}}return false;},legalMoves:function(){return allLegal(S.b,S.turn,S);},status:function(){return S.over||gameStatus();},board:function(){return S.b.slice();},turn:function(){return S.turn;},load:function(b,turn){var nb=[];for(var i=0;i<64;i++)nb.push(b[i]||"");S.b=nb;S.turn=turn||"w";S.castle={K:true,Q:true,k:true,q:true};S.ep=-1;S.half=0;S.hist=[];S.capW=[];S.capB=[];S.over=null;sel=-1;targets=[];pending=null;lastMove=null;render();}};\n' +
'</script>\n' +
'</body></html>\n';

/** Simple todo tracker — localStorage persistence, add/toggle/delete, filter. */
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
    id: 'chess',
    keywords: ['chess', 'chess game', 'play chess'],
    title: 'Chess',
    description: 'A complete, playable chess game — full rules, check, checkmate, stalemate, castling, en passant, promotion.',
    features: ['Full legal-move rules', 'Check / checkmate / stalemate', 'Castling, en passant, promotion', 'Move history + captured pieces', 'Flip board, new game'],
    html: CHESS_HTML,
  },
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

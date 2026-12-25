const $=id=>document.getElementById(id);
const FILES=['Restore_CNN_VL.glsl','Upscale_CNN_x2_VL.glsl'];
const shader=async i=>$('s'+i)?.textContent??await fetch('shaders/'+FILES[i]).then(r=>{if(!r.ok)throw Error('Shader file missing: '+FILES[i]);return r.text()});
function parse(text){return text.split('//!DESC').slice(1).map(chunk=>{const p={binds:[],body:[]};
 for(const l of chunk.split('\n').slice(1)){const m=l.match(/^\/\/!(\w+)\s+(.*)/);
  if(!m)p.body.push(l);else if(m[1]==='BIND')p.binds.push(m[2].trim());else p[m[1]]=m[2].trim()}
 return p})}
function engine(){
 const gl=document.createElement('canvas').getContext('webgl2');
 if(!gl||!gl.getExtension('EXT_color_buffer_float'))throw Error('This browser can’t run the shaders (WebGL2 float textures are missing). Try a newer Chrome.');
 const sh=(type,s)=>{const o=gl.createShader(type);gl.shaderSource(o,s);gl.compileShader(o);if(!gl.getShaderParameter(o,gl.COMPILE_STATUS))throw Error('Shader failed: '+gl.getShaderInfoLog(o));return o};
 const vs=sh(gl.VERTEX_SHADER,'#version 300 es\nout vec2 v;void main(){vec2 p=vec2((gl_VertexID<<1)&2,gl_VertexID&2);v=p;gl_Position=vec4(p*2.-1.,0,1);}');
 const head='#version 300 es\nprecision highp float;precision highp sampler2D;in vec2 v;out vec4 o;\n';
 const link=fs=>{const p=gl.createProgram();gl.attachShader(p,vs);gl.attachShader(p,sh(gl.FRAGMENT_SHADER,head+fs));gl.linkProgram(p);if(!gl.getProgramParameter(p,gl.LINK_STATUS))throw Error('Shader failed: '+gl.getProgramInfoLog(p));return p};
 const build=p=>{p.prog=link(p.binds.map(n=>`uniform sampler2D ${n}_raw;uniform vec2 ${n}_size;\n#define ${n}_pos v\n#define ${n}_pt (1.0/${n}_size)\n#define ${n}_tex(q) texture(${n}_raw,q)\n#define ${n}_texOff(d) texture(${n}_raw,v+(d)/${n}_size)\n`).join('')+p.body.join('\n')+'\nvoid main(){o=hook();}');return p};
 const copy=link('uniform sampler2D s;void main(){o=vec4(clamp(texture(s,v).rgb,0.,1.),1);}');
 const cache={},fb=gl.createFramebuffer();
 function tex(key,w,h,float,data){let t=cache[key];
  if(!t){t=cache[key]={tex:gl.createTexture()};gl.bindTexture(gl.TEXTURE_2D,t.tex);
   for(const k of [gl.TEXTURE_WRAP_S,gl.TEXTURE_WRAP_T])gl.texParameteri(gl.TEXTURE_2D,k,gl.CLAMP_TO_EDGE);
   for(const k of [gl.TEXTURE_MIN_FILTER,gl.TEXTURE_MAG_FILTER])gl.texParameteri(gl.TEXTURE_2D,k,gl.LINEAR)}
  gl.bindTexture(gl.TEXTURE_2D,t.tex);
  if(data)gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA8,gl.RGBA,gl.UNSIGNED_BYTE,data);
  else if(t.w!==w||t.h!==h)gl.texImage2D(gl.TEXTURE_2D,0,float?gl.RGBA16F:gl.RGBA8,w,h,0,gl.RGBA,float?gl.HALF_FLOAT:gl.UNSIGNED_BYTE,null);
  t.w=w;t.h=h;return t}
 function render(prog,out){gl.bindFramebuffer(gl.FRAMEBUFFER,fb);gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,out.tex,0);gl.viewport(0,0,out.w,out.h);gl.drawArrays(gl.TRIANGLES,0,3)}
 return{build,run(img,chains){
  const map={MAIN:tex('in',img.width,img.height,false,img)};
  chains.forEach((passes,ci)=>{for(const p of passes){
   const ev=e=>{const s=[];for(const k of e.split(/\s+/)){const m=k.match(/^(\w+)\.([wh])$/);
     if(m)s.push(map[m[1]][m[2]]);else if(k==='*')s.push(s.pop()*s.pop());else s.push(+k)}return s[0]};
   const name=p.SAVE||'MAIN',out=tex(ci+name,ev(p.WIDTH||'MAIN.w'),ev(p.HEIGHT||'MAIN.h'),true);
   gl.useProgram(p.prog);
   p.binds.forEach((n,i)=>{gl.activeTexture(gl.TEXTURE0+i);gl.bindTexture(gl.TEXTURE_2D,map[n].tex);
    gl.uniform1i(gl.getUniformLocation(p.prog,n+'_raw'),i);gl.uniform2f(gl.getUniformLocation(p.prog,n+'_size'),map[n].w,map[n].h)});
   gl.activeTexture(gl.TEXTURE0);render(p.prog,out);map[name]=out}});
  const m=map.MAIN,out=tex('out',m.w,m.h,false);
  gl.useProgram(copy);gl.bindTexture(gl.TEXTURE_2D,m.tex);render(copy,out);
  const px=new Uint8ClampedArray(m.w*m.h*4);gl.readPixels(0,0,m.w,m.h,gl.RGBA,gl.UNSIGNED_BYTE,px);
  if(gl.isContextLost()||gl.getError())throw Error('The graphics chip ran out of memory. Try a smaller file.');
  return new ImageData(px,m.w,m.h)}}
}

const KEYS=['exposure','contrast','saturation','warmth','teal','vignette','grain'];
const PRESETS={Original:[0,0,0,0,0,0,0],Cinema:[-5,18,-8,8,45,45,8],Vivid:[4,14,35,4,0,0,0],'Warm dusk':[2,8,6,45,10,30,4],Noir:[0,30,-100,0,0,55,18],Soft:[8,-12,5,12,0,15,0]};
const val={};
function setLook(v){KEYS.forEach((k,i)=>{val[k]=v[i];$(k).value=v[i]});redraw()}
let G;
function grade(source,w=source.width,h=source.height){
 if(!G){const cv=document.createElement('canvas'),gl=cv.getContext('webgl2',{preserveDrawingBuffer:true});if(!gl)throw Error('This browser doesn’t support WebGL2.');
  const p=gl.createProgram();for(const [t,s] of [[gl.VERTEX_SHADER,'#version 300 es\nout vec2 v;void main(){vec2 p=vec2((gl_VertexID<<1)&2,gl_VertexID&2);v=vec2(p.x,p.y);gl_Position=vec4(p.x*2.-1.,1.-p.y*2.,0,1);}'],
   [gl.FRAGMENT_SHADER,`#version 300 es\nprecision highp float;in vec2 v;out vec4 o;uniform sampler2D s;uniform float ${KEYS.join(',')};
void main(){vec3 c=texture(s,v).rgb*(1.+exposure);c=(c-.5)*(1.+contrast)+.5;float l=dot(c,vec3(.2126,.7152,.0722));c=mix(vec3(l),c,1.+saturation);
c+=warmth*vec3(.1,.02,-.1);c+=teal*mix(vec3(-.07,.03,.08),vec3(.09,.02,-.07),smoothstep(.15,.85,l));
c*=1.-vignette*smoothstep(.25,.75,distance(v,vec2(.5)));c+=grain*.15*(fract(sin(dot(v,vec2(12.9898,78.233)))*43758.5453)-.5);o=vec4(clamp(c,0.,1.),1);}`]]){
   const o=gl.createShader(t);gl.shaderSource(o,s);gl.compileShader(o);gl.attachShader(p,o)}
  gl.linkProgram(p);gl.useProgram(p);gl.bindTexture(gl.TEXTURE_2D,gl.createTexture());
  for(const k of [gl.TEXTURE_MIN_FILTER,gl.TEXTURE_MAG_FILTER])gl.texParameteri(gl.TEXTURE_2D,k,gl.LINEAR);
  for(const k of [gl.TEXTURE_WRAP_S,gl.TEXTURE_WRAP_T])gl.texParameteri(gl.TEXTURE_2D,k,gl.CLAMP_TO_EDGE);
  G={cv,gl,p}}
 const {cv,gl,p}=G;cv.width=w;cv.height=h;gl.viewport(0,0,w,h);
 gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,source);
 KEYS.forEach(k=>gl.uniform1f(gl.getUniformLocation(p,k),val[k]/100));
 gl.drawArrays(gl.TRIANGLES,0,3);return cv}

let file,video,url,dl,enhanced,E,chains=[],busy=false,stop=false;
const msg=t=>$('msg').textContent=t, wait=()=>new Promise(r=>setTimeout(r,0));
const work=document.createElement('canvas');
(async()=>{try{dl=await window.claude?.use('downloads')}catch(e){}})();
async function save(blob,name){
 if(dl)return dl.save({filename:name,data:blob});
 const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),60000)}
const outName=ext=>'zani_xd0_'+file.name.replace(/\.\w+$/,'')+'_cc.'+ext;

function redraw(){const b=$('before');if(!b.width||$('work').hidden)return;
 const s=enhanced||b,k=Math.min(1,1600/Math.max(s.width,s.height)),g=grade(s,Math.round(s.width*k),Math.round(s.height*k)),a=$('after');
 a.width=g.width;a.height=g.height;a.getContext('2d').drawImage(g,0,0);a.style.clipPath=`inset(0 0 0 ${$('cmp').value}%)`}
function frame(el,w,h){const c=$('before');c.width=w;c.height=h;const x=c.getContext('2d');x.fillStyle='#fff';x.fillRect(0,0,w,h);x.drawImage(el,0,0);enhanced=null;redraw()}

async function enhance(input,out,progress){
 const R=$('restore').checked,U=$('up').checked,W=input.width,H=input.height;
 if(!R&&!U){out.width=W;out.height=H;out.getContext('2d').drawImage(input,0,0);return}
 if(W*H>(U?4e6:12e6))throw Error('Too large. Untick Upscale 2x or use a smaller file.');
 E=E||engine();const use=[];
 for(const i of [R&&'0',U&&'1'].filter(Boolean)){chains[i]=chains[i]||parse(await shader(+i)).map(E.build);use.push(chains[i])}
 const s=U?2:1,T=256,P=16,total=Math.ceil(W/T)*Math.ceil(H/T);let n=0;out.width=W*s;out.height=H*s;const ox=out.getContext('2d'),ix=input.getContext('2d');
 for(let y=0;y<H;y+=T)for(let x=0;x<W;x+=T){if(stop)return;
  const x0=Math.max(0,x-P),y0=Math.max(0,y-P),r=E.run(ix.getImageData(x0,y0,Math.min(W,x+T+P)-x0,Math.min(H,y+T+P)-y0),use);
  ox.putImageData(r,x0*s,y0*s,(x-x0)*s,(y-y0)*s,Math.min(T,W-x)*s,Math.min(T,H-y)*s);progress?.(++n/total);await wait()}}

function lock(v){busy=v;stop=false;document.querySelectorAll('#work input,#work button,#work select,#file').forEach(e=>e.disabled=v);
 $('cancel').hidden=!v;$('cancel').disabled=false;$('pp').hidden=!v;$('pp').value=0}
async function task(fn){lock(true);try{await fn();if(stop)msg('Cancelled.')}catch(e){msg(e.message||'That didn’t work. Try again.');E=null;chains=[]}lock(false)}
const pct=(f,label)=>{$('pp').value=f*100;msg(`${label} ${Math.round(f*100)}%`)};

$('go').onclick=()=>task(async()=>{msg('Preparing shaders…');await wait();const c=document.createElement('canvas');
 await enhance($('before'),c,f=>pct(f,'Applying CC…'));if(stop)return;enhanced=c;redraw();msg(`Done: ${c.width} × ${c.height}.`)});
$('png').onclick=()=>task(async()=>{const s=enhanced||$('before'),g=grade(s);
 const b=await new Promise(r=>g.toBlob(r,'image/png'));await save(b,outName('png'));msg('PNG saved.')});

const seek=t=>new Promise(r=>{video.onseeked=r;video.currentTime=t});
$('mp4').onclick=()=>task(async()=>{
 if(!window.VideoEncoder||!window.Mp4Muxer)throw Error('MP4 export isn’t available here. Try an up to date Chrome or Edge.');
 const fps=+$('fps').value,s=$('up').checked?2:1,w=(video.videoWidth*s)&~1,h=(video.videoHeight*s)&~1,n=Math.max(1,Math.floor(video.duration*fps));
 if(w*h>8.9e6)throw Error('Output would be larger than 4K. Untick Upscale 2x.');
 const vc={codec:'avc1.640033',width:w,height:h,bitrate:Math.round(Math.min(40e6,w*h*fps*.15)),framerate:fps};
 if(!(await VideoEncoder.isConfigSupported(vc)).supported)throw Error('This device can’t encode that size. Untick Upscale 2x.');
 let audio,ac;try{const ctx=new AudioContext();audio=await ctx.decodeAudioData(await file.arrayBuffer());ctx.close();
  ac={codec:'mp4a.40.2',sampleRate:audio.sampleRate,numberOfChannels:Math.min(2,audio.numberOfChannels),bitrate:128000};
  if(!(await AudioEncoder.isConfigSupported(ac)).supported)audio=null}catch(e){audio=null}
 const target=new Mp4Muxer.ArrayBufferTarget(),mux=new Mp4Muxer.Muxer({target,fastStart:'in-memory',video:{codec:'avc',width:w,height:h},
  ...(audio&&{audio:{codec:'aac',sampleRate:ac.sampleRate,numberOfChannels:ac.numberOfChannels}})});
 let err;const error=e=>err=e;
 const enc=new VideoEncoder({output:(c,m)=>mux.addVideoChunk(c,m),error});enc.configure(vc);
 const input=document.createElement('canvas');input.width=video.videoWidth;input.height=video.videoHeight;const ix=input.getContext('2d',{willReadFrequently:true});
 const back=+$('seek').value;
 try{
  for(let i=0;i<n&&!stop&&!err;i++){
   await seek(Math.min(video.duration-.001,(i+.5)/fps));ix.drawImage(video,0,0);await enhance(input,work);if(stop)break;
   const f=new VideoFrame(grade(work,w,h),{timestamp:Math.round(i*1e6/fps),duration:Math.round(1e6/fps)});
   enc.encode(f,{keyFrame:i%(fps*2)===0});f.close();while(enc.encodeQueueSize>4)await wait();pct((i+1)/n,`Frame ${i+1} of ${n},`)}
  if(err)throw err;if(stop)return;await enc.flush();
  if(audio){const a=new AudioEncoder({output:(c,m)=>mux.addAudioChunk(c,m),error});a.configure(ac);
   const rate=ac.sampleRate,ch=ac.numberOfChannels,len=Math.min(audio.length,Math.round(n/fps*rate));
   for(let o=0;o<len;o+=4096){const k=Math.min(4096,len-o),d=new Float32Array(k*ch);
    for(let c=0;c<ch;c++)d.set(audio.getChannelData(c).subarray(o,o+k),c*k);
    const ad=new AudioData({format:'f32-planar',sampleRate:rate,numberOfFrames:k,numberOfChannels:ch,timestamp:Math.round(o/rate*1e6),data:d});a.encode(ad);ad.close()}
   await a.flush();a.close()}
  if(err)throw err;mux.finalize();await save(new Blob([target.buffer],{type:'video/mp4'}),outName('mp4'));msg(audio?'MP4 saved.':'MP4 saved without sound.')
 }finally{if(enc.state!=='closed')enc.close();video.onseeked=show;video.currentTime=back}});
$('cancel').onclick=()=>stop=true;

const show=()=>{if(!busy)frame(video,video.videoWidth,video.videoHeight)};
$('file').onchange=e=>{
 file=e.target.files[0];if(!file)return;msg('');if(url)URL.revokeObjectURL(url);url=URL.createObjectURL(file);
 $('work').hidden=false;$('before').width=0;$('after').width=0;enhanced=null;
 $('info').textContent=`${file.name}, ${(file.size/1048576).toFixed(2)} MB, ${new Date(file.lastModified).toLocaleString()}`;
 const isVid=file.type.startsWith('video');$('vbox').hidden=!isVid;
 const bad=()=>msg('This file can’t be opened. Try a PNG, JPG or H.264 MP4.');
 if(isVid){video=document.createElement('video');video.muted=true;video.playsInline=true;video.preload='auto';video.onerror=bad;video.onseeked=show;
  video.onloadeddata=()=>{$('seek').max=video.duration;$('seek').value=0;show()};video.src=url}
 else{const i=new Image();i.onload=()=>frame(i,i.naturalWidth,i.naturalHeight);i.onerror=bad;i.src=url}};
$('seek').oninput=e=>video.currentTime=+e.target.value;
$('cmp').oninput=()=>$('after').style.clipPath=`inset(0 0 0 ${$('cmp').value}%)`;
$('restore').onchange=$('up').onchange=()=>{enhanced=null;redraw()};
for(const k of KEYS){const min=['vignette','grain','teal'].includes(k)?0:-100;
 $('sliders').insertAdjacentHTML('beforeend',`<label>${k[0].toUpperCase()+k.slice(1)}<input type="range" id="${k}" min="${min}" max="100" value="0"></label>`);
 $(k).oninput=e=>{val[k]=+e.target.value;redraw()}}
for(const n in PRESETS){const b=document.createElement('button');b.textContent=n;b.onclick=()=>setLook(PRESETS[n]);$('presets').append(b)}
setLook(PRESETS.Original);
$('cfgsave').onclick=()=>save(new Blob([JSON.stringify(val,null,1)],{type:'application/json'}),'zani_xd0_config.json').catch(()=>msg('Config wasn’t saved.'));
$('cfg').onchange=async e=>{try{const j=JSON.parse(await e.target.files[0].text());setLook(KEYS.map(k=>Math.max(-100,Math.min(100,+j[k]||0))))}catch(x){msg('That config file isn’t valid.')}};

const t0=performance.now(),tick=setInterval(()=>{const p=Math.min(100,Math.max(1,Math.round((performance.now()-t0)/19)));$('lp').value=p;$('lt').textContent=p+'%';
 if(p<100)return;clearInterval(tick);$('load').hidden=true;let seen;try{seen=localStorage.getItem('zs')}catch(e){}if(seen)return;
 const close=()=>{$('support').hidden=true;try{localStorage.setItem('zs','1')}catch(e){}};$('support').hidden=false;$('skip').onclick=close;setTimeout(close,3000)},30);

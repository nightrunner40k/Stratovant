/* WebGL2 renderer: GLB model, physical sky, volumetric clouds, shadows, particles. */
(function (root) {
'use strict';
let gl, W = 1, H = 1;
const PI = Math.PI;

/* ---------------- math ---------------- */
const M4 = {
  mul(a, b) {
    const o = new Float64Array(16);
    for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) {
      o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
    }
    return o;
  },
  ident() { const o = new Float64Array(16); o[0] = o[5] = o[10] = o[15] = 1; return o; },
  persp(fovy, asp, n, f) {
    const t = 1 / Math.tan(fovy / 2), o = new Float64Array(16);
    o[0] = t / asp; o[5] = t; o[10] = (f + n) / (n - f); o[11] = -1; o[14] = 2 * f * n / (n - f); return o;
  },
  ortho(l, r, b, t, n, f) {
    const o = M4.ident();
    o[0] = 2 / (r - l); o[5] = 2 / (t - b); o[10] = -2 / (f - n);
    o[12] = -(r + l) / (r - l); o[13] = -(t + b) / (t - b); o[14] = -(f + n) / (f - n); return o;
  },
  fromQT(q, t) {
    const [x, y, z, w] = q, o = new Float64Array(16);
    o[0] = 1 - 2 * (y * y + z * z); o[1] = 2 * (x * y + w * z); o[2] = 2 * (x * z - w * y);
    o[4] = 2 * (x * y - w * z); o[5] = 1 - 2 * (x * x + z * z); o[6] = 2 * (y * z + w * x);
    o[8] = 2 * (x * z + w * y); o[9] = 2 * (y * z - w * x); o[10] = 1 - 2 * (x * x + y * y);
    o[12] = t ? t[0] : 0; o[13] = t ? t[1] : 0; o[14] = t ? t[2] : 0; o[15] = 1; return o;
  },
  trans(t) { const o = M4.ident(); o[12] = t[0]; o[13] = t[1]; o[14] = t[2]; return o; },
  scale(s) { const o = M4.ident(); o[0] = s[0]; o[5] = s[1]; o[10] = s[2]; return o; },
  axisAngle(ax, an) { const s = Math.sin(an / 2); return M4.fromQT([ax[0] * s, ax[1] * s, ax[2] * s, Math.cos(an / 2)]); },
  // rotation about an axis through a pivot
  hinge(p, ax, an) { return M4.mul(M4.trans(p), M4.mul(M4.axisAngle(ax, an), M4.trans([-p[0], -p[1], -p[2]]))); },
  inv(m) {
    const a = m, o = new Float64Array(16);
    const a00 = a[0], a01 = a[1], a02 = a[2], a03 = a[3], a10 = a[4], a11 = a[5], a12 = a[6], a13 = a[7];
    const a20 = a[8], a21 = a[9], a22 = a[10], a23 = a[11], a30 = a[12], a31 = a[13], a32 = a[14], a33 = a[15];
    const b00 = a00 * a11 - a01 * a10, b01 = a00 * a12 - a02 * a10, b02 = a00 * a13 - a03 * a10, b03 = a01 * a12 - a02 * a11;
    const b04 = a01 * a13 - a03 * a11, b05 = a02 * a13 - a03 * a12, b06 = a20 * a31 - a21 * a30, b07 = a20 * a32 - a22 * a30;
    const b08 = a20 * a33 - a23 * a30, b09 = a21 * a32 - a22 * a31, b10 = a21 * a33 - a23 * a31, b11 = a22 * a33 - a23 * a32;
    let det = b00 * b11 - b01 * b10 + b02 * b09 + b03 * b08 - b04 * b07 + b05 * b06; det = 1 / det;
    o[0] = (a11 * b11 - a12 * b10 + a13 * b09) * det; o[1] = (a02 * b10 - a01 * b11 - a03 * b09) * det;
    o[2] = (a31 * b05 - a32 * b04 + a33 * b03) * det; o[3] = (a22 * b04 - a21 * b05 - a23 * b03) * det;
    o[4] = (a12 * b08 - a10 * b11 - a13 * b07) * det; o[5] = (a00 * b11 - a02 * b08 + a03 * b07) * det;
    o[6] = (a32 * b02 - a30 * b05 - a33 * b01) * det; o[7] = (a20 * b05 - a22 * b02 + a23 * b01) * det;
    o[8] = (a10 * b10 - a11 * b08 + a13 * b06) * det; o[9] = (a01 * b08 - a00 * b10 - a03 * b06) * det;
    o[10] = (a30 * b04 - a31 * b02 + a33 * b00) * det; o[11] = (a21 * b02 - a20 * b04 - a23 * b00) * det;
    o[12] = (a11 * b07 - a10 * b09 - a12 * b06) * det; o[13] = (a00 * b09 - a01 * b07 + a02 * b06) * det;
    o[14] = (a31 * b01 - a30 * b03 - a32 * b00) * det; o[15] = (a20 * b03 - a21 * b01 + a22 * b00) * det;
    return o;
  },
  xf(m, v, w = 1) { return [m[0] * v[0] + m[4] * v[1] + m[8] * v[2] + m[12] * w, m[1] * v[0] + m[5] * v[1] + m[9] * v[2] + m[13] * w, m[2] * v[0] + m[6] * v[1] + m[10] * v[2] + m[14] * w, m[3] * v[0] + m[7] * v[1] + m[11] * v[2] + m[15] * w]; }
};
const f32 = m => new Float32Array(m);
const nrm = v => { const l = Math.hypot(v[0], v[1], v[2]); return [v[0] / l, v[1] / l, v[2] / l]; };

/* ---------------- GL helpers ---------------- */
function compile(type, src, name) {
  const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s);
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
    const log = gl.getShaderInfoLog(s);
    const lines = src.split('\n').map((l, i) => (i + 1) + ': ' + l);
    const m = /0:(\d+)/.exec(log); const ln = m ? +m[1] : 0;
    throw new Error('Shader ' + name + ':\n' + log + '\n' + lines.slice(Math.max(0, ln - 4), ln + 2).join('\n'));
  }
  return s;
}
function program(vs, fs, name) {
  const p = gl.createProgram();
  gl.attachShader(p, compile(gl.VERTEX_SHADER, vs, name + '.vs'));
  gl.attachShader(p, compile(gl.FRAGMENT_SHADER, fs, name + '.fs'));
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error('Link ' + name + ': ' + gl.getProgramInfoLog(p));
  const u = {}, n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
  for (let i = 0; i < n; i++) { const inf = gl.getActiveUniform(p, i); u[inf.name.replace(/\[0\]$/, '')] = gl.getUniformLocation(p, inf.name); }
  return { p, u, name };
}
function tex2D(w, h, ifmt, fmt, type, filter, wrap, data) {
  const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t);
  gl.texImage2D(gl.TEXTURE_2D, 0, ifmt, w, h, 0, fmt, type, data || null);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrap);
  return t;
}
function fbo(colors, depth) {
  const f = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, f);
  colors.forEach((t, i) => gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0 + i, gl.TEXTURE_2D, t, 0));
  if (depth) {
    if (depth.isTex) gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, depth.t, 0);
    else gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, depth);
  }
  gl.drawBuffers(colors.map((_, i) => gl.COLOR_ATTACHMENT0 + i));
  const st = gl.checkFramebufferStatus(gl.FRAMEBUFFER);
  if (st !== gl.FRAMEBUFFER_COMPLETE) throw new Error('FBO incomplete ' + st);
  return f;
}
let quadVAO;
function drawQuad() { gl.bindVertexArray(quadVAO); gl.drawArrays(gl.TRIANGLES, 0, 3); }
const units = {};
function bindTex(prog, name, tex, unit, target = gl.TEXTURE_2D) {
  if (prog.u[name] === undefined) return;
  gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(target, tex); gl.uniform1i(prog.u[name], unit);
}
function set(prog, name, v) {
  const l = prog.u[name]; if (l === undefined || l === null) return;
  if (typeof v === 'number') gl.uniform1f(l, v);
  else if (v.length === 2) gl.uniform2fv(l, v);
  else if (v.length === 3) gl.uniform3fv(l, v);
  else if (v.length === 4) gl.uniform4fv(l, v);
  else if (v.length === 16) gl.uniformMatrix4fv(l, false, v instanceof Float32Array ? v : f32(v));
  else if (v.length === 9) gl.uniformMatrix3fv(l, false, v instanceof Float32Array ? v : f32(v));
}

/* ---------------- GLSL ---------------- */
const VQ = `#version 300 es
const vec2 P[3]=vec2[3](vec2(-1,-1),vec2(3,-1),vec2(-1,3));
out vec2 vUv; void main(){ vec2 p=P[gl_VertexID]; vUv=p*.5+.5; gl_Position=vec4(p,0,1); }`;
const HDR = `#version 300 es
precision highp float; precision highp sampler3D; precision highp sampler2DShadow;
#define PI 3.14159265
float sat(float x){return clamp(x,0.,1.);}
float remap(float x,float a,float b,float c,float d){return c+(x-a)/(b-a)*(d-c);}
`;
// --- atmosphere (km) ---
const ATMO = `
const float Rg=6360.0, Rt=6460.0;
const vec3 rayS=vec3(5.802,13.558,33.1)*1e-3;
const float mieS=3.996e-3, mieE=4.44e-3;
const vec3 ozA=vec3(0.650,1.881,0.085)*1e-3;
void medium(float h,out vec3 sR,out float sM,out vec3 ext){
  float dR=exp(-h/8.0), dM=exp(-h/1.2), dO=max(0.,1.-abs(h-25.)/15.);
  sR=rayS*dR; sM=mieS*dM; ext=sR+mieE*dM+ozA*dO;
}
float rsph(vec3 ro, vec3 rd, float r){ float b=dot(ro,rd), c=dot(ro,ro)-r*r, d=b*b-c; if(d<0.) return -1.; d=sqrt(d); float t0=-b-d, t1=-b+d; if(t0>0.) return t0; if(t1>0.) return t1; return -1.; }
vec2 transUV(float h, float mu){ return vec2(mu*.5+.5, sqrt(clamp(h/100.,0.,1.))); }
`;
const SKYCOMMON = `
uniform sampler2D uTransLUT, uSkyLUT, uTLight;
uniform vec3 uSunDir; uniform float uCamHkm, uSunIllum, uTileL, uHasTL;
vec2 tLight(vec3 wp){ if(uHasTL<.5) return vec2(1.); vec2 t=texture(uTLight, wp.xz/uTileL).rg; float hb=smoothstep(4500.,2500.,wp.y); return mix(vec2(1.), t, hb); }
vec3 sunTrans(float hkm, float mu){ return texture(uTransLUT, transUV(hkm, mu)).rgb; }
vec3 sunColorAt(float hm){ return uSunIllum*sunTrans(max(hm*1e-3,0.), uSunDir.y); }
vec3 skyColor(vec3 d){
  float h=Rg+max(uCamHkm,0.01);
  float vh=sqrt(max(h*h-Rg*Rg,0.)), cb=vh/h, beta=acos(cb), zha=PI-beta;
  float vz=acos(clamp(d.y,-1.,1.));
  float v;
  if(vz<zha){ float c=vz/zha; c=1.-c; c=sqrt(max(c,0.)); c=1.-c; v=c*.5; } else { float c=(vz-zha)/beta; c=sqrt(clamp(c,0.,1.)); v=c*.5+.5; }
  vec2 sh=normalize(uSunDir.xz+vec2(1e-6)), dh=d.xz; float dl=length(dh);
  float u = dl>1e-5 ? acos(clamp(dot(dh/dl,sh),-1.,1.))/PI : 0.;
  return texture(uSkyLUT, vec2(u, v)).rgb;
}
// height fog / aerial perspective; d in meters, h0 camera alt m
vec3 fogApply(vec3 col, vec3 rd, float d, float h0){
  const float b0=1.0/24000.0, Hf=1500.0;
  float e0=exp(-max(h0,0.)/Hf), h1=h0+rd.y*d;
  float od = abs(rd.y)<1e-4 ? b0*e0*d : b0*Hf*(e0-exp(-max(h1,0.)/Hf))/rd.y;
  od=max(od,0.);
  float T=exp(-od);
  vec3 fc=skyColor(normalize(vec3(rd.x,max(rd.y,0.015),rd.z)));
  return col*T+fc*(1.-T);
}
uniform sampler2D uAmb;
vec3 skyIrr(){ return texelFetch(uAmb, ivec2(0), 0).rgb; }
vec3 skyIrrCompute(){
  vec3 a=skyColor(vec3(0,1,0))*.4;
  a+=skyColor(normalize(vec3(1,.35,0)))*.15+skyColor(normalize(vec3(-1,.35,0)))*.15+skyColor(normalize(vec3(0,.35,1)))*.15+skyColor(normalize(vec3(0,.35,-1)))*.15;
  return a;
}
`;
const CLOUD = `
uniform sampler3D uShape, uDetail; uniform sampler2D uWeather;
uniform float uCov, uCB, uCT; uniform vec2 uWind;
const float SIG=0.042;
float gLod=0.;
float hgrad(float h, float top){ return smoothstep(0.,.03,h)*(1.-smoothstep(top*.25,top,h)); }
float densBase(vec3 p, out float hf){
  if(p.y<uCB||p.y>uCT){ hf=0.; return 0.; }
  vec2 q=p.xz+uWind;
  vec4 s=textureLod(uShape, vec3(q.x,p.y,q.y)/7200., max(gLod-.8,0.));
  float fb=s.g*.625+s.b*.25+s.a*.125;
  float sh=sat(remap(s.r, fb-1., 1., 0., 1.));
  float dc=0.;
  // --- cumulus with regionally varying base ---
  float baseOff=textureLod(uWeather, q/95000.+vec2(.61,.17),0.).g;
  float lcb=uCB+smoothstep(.2,.8,baseOff)*2000.;
  float hc=(p.y-lcb)/(uCT-uCB);
  if(hc>0.&&hc<1.){
    vec4 w=textureLod(uWeather, q/60000.,0.);
    float reg=textureLod(uWeather, q/210000.+vec2(.37,.71),0.).r;
    float typ=w.g*w.g*smoothstep(.25,.75,textureLod(uWeather, q/150000.+vec2(.13,.29),0.).g);
    float cov=sat(remap(w.r, 1.-uCov*1.15, 1., 0., 1.))*smoothstep(.12,.55,reg)*1.25;
    cov=sat(cov+typ*.35*step(.01,cov));
    float top=mix(.1,.97,typ);
    float g=hgrad(hc, top);
    if(cov>0.&&g>0.) dc=sat(remap(sh, 1.-cov*g, 1., 0., 1.));
  }
  hf=sat(hc*1.6);
  // --- altocumulus band ---
  float ha=(p.y-6200.)/800.;
  if(ha>0.&&ha<1.&&dc<=0.){
    float ca=sat(remap(textureLod(uWeather, q/42000.+vec2(.29,.83),0.).b, 1.-uCov*.9, 1., 0., 1.));
    float ga=smoothstep(0.,.25,ha)*(1.-smoothstep(.45,1.,ha));
    float s2=textureLod(uShape, vec3(q.x,p.y*3.,q.y)/2600., max(gLod-.5,0.)).g;
    float da=sat(remap(s2*.6+sh*.4, 1.-ca*ga*.75, 1., 0., 1.))*.7;
    if(da>dc){ dc=da; hf=ha; }
  }
  return dc;
}
float densFull(vec3 p, float b, float hf){
  vec2 q=p.xz+uWind*1.3;
  vec3 dt=textureLod(uDetail, vec3(q.x,p.y,q.y)/1000., max(gLod,0.)).rgb;
  float h=dt.r*.625+dt.g*.25+dt.b*.125;
  h=mix(1.-h,h,sat(hf*4.));
  return sat(remap(b, h*.42, 1., 0., 1.))*2.4;
}
float densityAt(vec3 p){ float hf; float b=densBase(p,hf); if(b<=0.) return 0.; return densFull(p,b,hf); }
float cheapDensity(vec3 p){ float hf; return densBase(p,hf)*.8; }
// shadow from clouds at world point (approx)
float cloudShadow(vec3 wp){
  if(wp.y>uCT) return 1.;
  float sy=max(uSunDir.y,.08), od=0.;
  for(int i=0;i<4;i++){
    float h=uCB+(uCT-uCB)*(float(i)+.5)/4.;
    if(h<wp.y) continue;
    float t=(h-wp.y)/sy;
    od+=cheapDensity(wp+uSunDir*t);
  }
  return mix(.18,1.,exp(-od*SIG*(uCT-uCB)/4./sy*.22));
}
`;

const GEO = `
uniform sampler2D uEarth, uLandHi, uNight; uniform float uHasNight; uniform mat3 uGeo; uniform vec2 uGeo0; uniform vec4 uHiBox; uniform float uHasGeo, uHasHi;
vec2 geoUV(vec3 nl){ vec3 e=uGeo*nl; float lat=asin(clamp(e.z,-1.,1.)); float lon=atan(e.y,e.x); return vec2(lon/6.2831853+.5, .5-lat/3.14159265); }
vec2 geoUVflat(vec2 w){ float lat=uGeo0.x-w.y/6371000.; float lon=uGeo0.y+w.x/(6371000.*cos(uGeo0.x)); return vec2(lon/6.2831853+.5, .5-lat/3.14159265); }
float landAt(vec2 w){
  if(uHasGeo<.5) return 1.;
  float lat=uGeo0.x-w.y/6371000., lon=uGeo0.y+w.x/(6371000.*cos(uGeo0.x));
  if(uHasHi>.5){ vec2 q=vec2((lon-uHiBox.z)/(uHiBox.w-uHiBox.z), (uHiBox.y-lat)/(uHiBox.y-uHiBox.x)); if(q.x>0.&&q.x<1.&&q.y>0.&&q.y<1.) return textureLod(uLandHi,q,0.).r; }
  return 1.-textureLod(uEarth, geoUVflat(w), 0.).a;
}
`;

/* sky LUT generation */
const FS_TRANS = HDR + ATMO + `
in vec2 vUv; out vec4 o;
void main(){
  float mu=vUv.x*2.-1., h=vUv.y*vUv.y*100.;
  vec3 ro=vec3(0,Rg+h,0), rd=vec3(sqrt(max(1.-mu*mu,0.)),mu,0);
  float tg=rsph(ro,rd,Rg);
  if(tg>0.){ o=vec4(0,0,0,1); return; }
  float tt=rsph(ro,rd,Rt); vec3 od=vec3(0); float dt=tt/40.;
  for(int i=0;i<40;i++){ vec3 p=ro+rd*(float(i)+.5)*dt; vec3 sR,ext; float sM; medium(length(p)-Rg,sR,sM,ext); od+=ext*dt; }
  o=vec4(exp(-od),1);
}`;
const FS_SKY = HDR + ATMO + `
uniform sampler2D uTransLUT; uniform float uCamHkm, uSunElev; uniform float uGroundAlb;
in vec2 vUv; out vec4 o;
float phR(float c){ return 3./(16.*PI)*(1.+c*c); }
float phM(float c){ const float g=.8; float g2=g*g; return 3./(8.*PI)*((1.-g2)*(1.+c*c))/((2.+g2)*pow(1.+g2-2.*g*c,1.5)); }
void main(){
  float h=Rg+max(uCamHkm,0.01);
  float vh=sqrt(max(h*h-Rg*Rg,0.)), cb=vh/h, beta=acos(cb), zha=PI-beta;
  float vz;
  if(vUv.y<.5){ float c=2.*vUv.y; c=1.-c; c*=c; c=1.-c; vz=zha*c; } else { float c=vUv.y*2.-1.; c*=c; vz=zha+beta*c; }
  float az=vUv.x*PI;
  vec3 rd=vec3(sin(vz)*cos(az), cos(vz), sin(vz)*sin(az));
  vec3 sd=vec3(cos(uSunElev),sin(uSunElev),0.);
  vec3 ro=vec3(0,h,0);
  float tg=rsph(ro,rd,Rg), tt=rsph(ro,rd,Rt);
  float tmax= tg>0.? tg : tt;
  float c=dot(rd,sd); float pr=phR(c), pm=phM(c);
  vec3 L=vec3(0), T=vec3(1);
  const int N=40; float dt=tmax/float(N);
  for(int i=0;i<N;i++){
    float t=(float(i)+.5)*dt; vec3 p=ro+rd*t; float hk=length(p)-Rg;
    vec3 sR,ext; float sM; medium(hk,sR,sM,ext);
    vec3 up=p/length(p); float mu=dot(up,sd);
    vec3 ts=texture(uTransLUT, transUV(hk,mu)).rgb;
    vec3 S=ts*(sR*pr+sM*pm) + (sR+sM)*(.06+.10*sat(sd.y*2.+.2))*sat(mu*4.+.4);
    vec3 st=exp(-ext*dt);
    L+=T*(S-S*st)/max(ext,vec3(1e-7));
    T*=st;
  }
  if(tg>0.){ vec3 p=ro+rd*tg; vec3 up=p/length(p); float mu=dot(up,sd); L+=T*texture(uTransLUT, transUV(0.,mu)).rgb*max(mu,0.)*uGroundAlb/PI; }
  o=vec4(L,1);
}`;

/* noise generation (tileable) */
const FS_NOISE = HDR + `
uniform float uZ, uSize; uniform int uKind;
in vec2 vUv; out vec4 o;
vec3 h33(vec3 p){ p=fract(p*vec3(.1031,.1030,.0973)); p+=dot(p,p.yxz+33.33); return fract((p.xxy+p.yxx)*p.zyx); }
float worley(vec3 p, float per){
  vec3 id=floor(p), f=fract(p); float md=1.;
  for(int z=-1;z<=1;z++)for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++){
    vec3 of=vec3(x,y,z); vec3 c=mod(id+of,per); vec3 r=of+h33(c)-f; md=min(md,dot(r,r)); }
  return 1.-sqrt(md);
}
vec3 grad(vec3 c,float per){ return normalize(h33(mod(c,per)+.17)*2.-1.); }
float perlin(vec3 p, float per){
  vec3 i=floor(p), f=fract(p), u=f*f*f*(f*(f*6.-15.)+10.);
  float n000=dot(grad(i,per),f), n100=dot(grad(i+vec3(1,0,0),per),f-vec3(1,0,0));
  float n010=dot(grad(i+vec3(0,1,0),per),f-vec3(0,1,0)), n110=dot(grad(i+vec3(1,1,0),per),f-vec3(1,1,0));
  float n001=dot(grad(i+vec3(0,0,1),per),f-vec3(0,0,1)), n101=dot(grad(i+vec3(1,0,1),per),f-vec3(1,0,1));
  float n011=dot(grad(i+vec3(0,1,1),per),f-vec3(0,1,1)), n111=dot(grad(i+vec3(1,1,1),per),f-vec3(1,1,1));
  return mix(mix(mix(n000,n100,u.x),mix(n010,n110,u.x),u.y),mix(mix(n001,n101,u.x),mix(n011,n111,u.x),u.y),u.z);
}
float pfbm(vec3 p, float fr, int oc){ float s=0., a=.5, n=0.; for(int i=0;i<8;i++){ if(i>=oc) break; s+=a*perlin(p*fr,fr); n+=a; a*=.5; fr*=2.; } return s/n; }
float wfbm(vec3 p, float fr){ return worley(p*fr,fr)*.625+worley(p*fr*2.,fr*2.)*.25+worley(p*fr*4.,fr*4.)*.125; }
void main(){
  vec3 p=vec3(vUv, (uZ+.5)/uSize);
  if(uKind==0){
    float pn=pfbm(p,4.,7)*.5+.5; pn=sat(remap(pn,.25,.85,0.,1.));
    float w=wfbm(p,4.);
    float pw=remap(pn,0.,1.,w,1.);
    o=vec4(sat(pw), w, wfbm(p,8.), wfbm(p,16.));
  } else if(uKind==1){
    o=vec4(wfbm(p,4.), wfbm(p,8.), wfbm(p,16.), 1.);
  } else {
    vec3 q=vec3(vUv,.37);
    float c=pfbm(q,5.,6)*.5+.5; float w=worley(q*9.,9.);
    float cov=sat(remap(c*.75+w*.45, .35, 1.0, 0., 1.));
    float typ=sat(pfbm(q+11.3,3.,4)*.9+.5);
    float ci=pfbm(vec3(vUv.x*1.,vUv.y*.25,.71),8.,6)*.5+.5;
    o=vec4(cov, typ, ci, 1.);
  }
}`;

/* mesh */
const VS_MESH = `#version 300 es
layout(location=0) in vec3 aPos; layout(location=1) in vec3 aNrm; layout(location=2) in vec2 aUv;
uniform mat4 uVP, uM, uL;
out vec3 vW; out vec3 vN; out vec2 vUv; out vec3 vMP; out vec3 vRP; out mat3 vNM;
void main(){ vec4 w=uM*vec4(aPos,1.); vW=w.xyz; vN=mat3(uM)*aNrm; vUv=aUv; vMP=(uL*vec4(aPos,1.)).xyz; vRP=aPos; vNM=mat3(uM); gl_Position=uVP*w; }`;
const CLIP = `uniform vec3 uClipMin, uClipMax; uniform float uClipOn; in vec3 vMP;
bool clipped(){ return uClipOn>.5 && (any(lessThan(vMP,uClipMin))||any(greaterThan(vMP,uClipMax))); }
`;
const FS_MESH = HDR + ATMO + SKYCOMMON + CLOUD + `
uniform sampler2D uTex, uSpecTex, uNrmTex; uniform float uNrmOn; uniform sampler2DShadow uShadow;
uniform mat4 uShadowM; uniform vec4 uTint, uMatColor; uniform float uSpecOn, uEmis, uAlpha, uGlass, uShadowOn, uMetal;
uniform vec3 uCam, uVelDir; uniform float uCloudSh, uAlphaTest, uHeat;
uniform vec3 uSpotP, uSpotD; uniform float uSpotI; uniform vec4 uDust; uniform vec3 uDustC;
in vec3 vW; in vec3 vN; in vec2 vUv; in vec3 vRP; in mat3 vNM;
uniform float uSuit;
` + CLIP + `
layout(location=0) out vec4 oC; layout(location=1) out vec4 oD;
/* spacesuit surface detail, in the suit's own rest space so it moves with the limbs */
float sh3(vec3 p){ p=fract(p*.3183099+.1); p*=17.; return fract(p.x*p.y*p.z*(p.x+p.y+p.z)); }
float sn3(vec3 x){ vec3 i=floor(x), f=fract(x); f=f*f*(3.-2.*f);
  return mix(mix(mix(sh3(i),sh3(i+vec3(1,0,0)),f.x),mix(sh3(i+vec3(0,1,0)),sh3(i+vec3(1,1,0)),f.x),f.y),
             mix(mix(sh3(i+vec3(0,0,1)),sh3(i+vec3(1,0,1)),f.x),mix(sh3(i+vec3(0,1,1)),sh3(i+vec3(1,1,1)),f.x),f.y),f.z); }
float sfbm(vec3 p){ return sn3(p)*.5+sn3(p*2.03)*.25+sn3(p*4.01)*.125; }
float suitH(vec3 p, float shell, float fab, float fd){
  float h=(sfbm(p*7.)-.44)*.9*(1.-shell*.85);               // folds and creases of the soft suit
  h+=(sfbm(p*29.)-.44)*.3*(1.-shell*.9);                     // fine wrinkles
  if(fab>.5){
    h+=(sin(p.x*880.+p.z*600.)*sin(p.y*880.))*.018*fd*fd;       // woven Ortho-fabric texture
    vec3 r=abs(fract(p*70.)-.5);                             // ripstop grid
    h-=(smoothstep(.465,.5,max(r.x,r.y))+smoothstep(.465,.5,max(r.y,r.z)))*.045*fd;
    float s=abs(fract(p.y*8.5+sn3(p*3.)*.3)-.5); h-=smoothstep(.44,.5,s)*.55; // stitched panel seams
  } else if(shell>.5) h+=(sn3(p*160.)-.5)*.02*fd;           // orange-peel on painted hard shell
  return h;
}

float shadowPCF(vec3 w, vec3 n){
  if(uShadowOn<.5) return 1.;
  vec4 s=uShadowM*vec4(w+n*.04,1.); vec3 c=s.xyz/s.w*.5+.5;
  if(any(lessThan(c.xy,vec2(0.)))||any(greaterThan(c.xy,vec2(1.)))) return 1.;
  float r=0.; vec2 px=vec2(1./2048.);
  for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++) r+=texture(uShadow, vec3(c.xy+vec2(x,y)*px*1.2, c.z-.0015));
  return r/9.;
}
void main(){
  if(clipped()) discard;
  vec4 tx=texture(uTex,vUv);
  if(uAlphaTest>.5 && tx.a<.45) discard;
  vec3 alb=tx.rgb*uTint.rgb*uMatColor.rgb;
  vec3 V=normalize(-vW);
  vec3 N=normalize(vN); if(dot(N,V)<0.) N=-N;
  float suitSm=-1., suitMirror=0., suitSheen=0., suitMetal=0.;
  if(uSuit>.5){
    vec3 p=vRP; float dist=length(vW), fd=1.-smoothstep(1.5,9.,dist), cls=uSuit;
    float shell = cls>7.5 && ((p.y>1.55&&abs(p.x)<.2) || (p.z>.05&&p.y>.95)) ? 1. : 0.;
    float boot = p.y<.26 ? 1. : 0.;
    float fab = (cls<1.5||cls>7.5||cls>1.5&&cls<2.5||cls>6.5&&cls<7.5) && shell<.5 && boot<.5 ? 1. : 0.;
    if(cls>4.5&&cls<5.5){ suitMirror=1.; suitSm=1.; alb=vec3(.03,.025,.015); }
    else {
      float h0=suitH(p,shell,fab,fd);
      if(fd>.01 && cls<4.5 || cls>5.5){
        const float e=.0016;
        vec3 g=vec3(suitH(p+vec3(e,0,0),shell,fab,fd)-h0, suitH(p+vec3(0,e,0),shell,fab,fd)-h0, suitH(p+vec3(0,0,e),shell,fab,fd)-h0)/e;
        vec3 gw=vNM*g; gw-=N*dot(gw,N); N=normalize(N-gw*.0028*max(fd,.25));
      }
      alb*=clamp(.9+h0*.28,.62,1.06)*(.95+.1*sfbm(p*2.5+3.));      // cavities darker, cloth not perfectly even
      float grime=smoothstep(.42,.02,p.y)*.75 + exp(-pow((p.y-.47)/.07,2.))*smoothstep(-.05,-.2,p.z)*.45 + smoothstep(.58,.8,sfbm(p*5.))*.35;
      grime+=smoothstep(.55,.75,sfbm(p*13.+7.))*.2*(1.-shell);
      alb=mix(alb, alb*vec3(.66,.6,.54), clamp(grime,0.,.75)*(cls>4.5&&cls<6.5?.3:1.));
      if(fab>.5){ suitSm=.04; suitSheen=1.; }
      else if(shell>.5){ suitSm=.62; }
      else if(boot>.5 || cls>2.5&&cls<3.5){ suitSm=.18; alb*=.92+.14*sfbm(p*45.); }
      else if(cls>3.5&&cls<4.5){ suitSm=.92; suitMetal=1.; alb*=.86+.2*sn3(vec3(p.x*500.,p.y*6.,p.z*500.)); }
      else if(cls>5.5&&cls<6.5){ suitSm=.78; }
      else suitSm=.1;
    }
  }
  if(uNrmOn>.5){   // tangent-space normal map without tangents: cotangent frame from screen-space derivatives
    vec3 nt=texture(uNrmTex,vUv).xyz*2.-1.; nt.y=-nt.y;
    vec3 dp1=dFdx(vW), dp2=dFdy(vW); vec2 du1=dFdx(vUv), du2=dFdy(vUv);
    vec3 d2p=cross(dp2,N), d1p=cross(N,dp1);
    vec3 Tg=d2p*du1.x+d1p*du2.x, Bg=d2p*du1.y+d1p*du2.y;
    float im=inversesqrt(max(max(dot(Tg,Tg),dot(Bg,Bg)),1e-20));
    vec3 Np=normalize(mat3(Tg*im,Bg*im,N)*nt);
    if(dot(Np,Np)>.5) N=Np;
  }
  vec3 wp=vW+uCam;
  vec3 sc=sunColorAt(wp.y);
  vec2 TL=tLight(wp);
  float sh=min(min(shadowPCF(vW,N), cloudShadow(wp)), TL.x);
  float ndl=max(dot(N,uSunDir),0.);
  vec3 Hh=normalize(V+uSunDir);
  float sm = suitSm>=0. ? suitSm : (uSpecOn>.5 ? texture(uSpecTex,vUv).a : .25);
  float gloss=mix(30.,90.,sm);
  float fres=.04+.96*pow(1.-max(dot(N,V),0.),5.);
  float spec=(gloss+8.)/(8.*PI)*pow(max(dot(N,Hh),0.),gloss)*mix(.03,.10,sm)*(1.+uMetal*3.);
  vec3 sky=skyIrr();
  vec3 gnd=sunColorAt(0.)*max(uSunDir.y,0.)*.82/PI*.7;
  vec3 amb=mix(gnd, sky*1.1, N.y*.5+.5)*mix(1.,TL.y,.8);
  vec3 col=alb*(sc*ndl*sh/PI*1.0 + amb) + sc*spec*sh*ndl*1.0;
  vec3 R=reflect(-V,N);
  vec3 env = R.y>0. ? skyColor(R) : gnd*1.2;
  col+=env*fres*mix(.12,.35,sm);
  if(uSuit>.5){
    col+=sc*ndl*sh*suitSheen*pow(1.-max(dot(N,V),0.),3.)*alb*.5;          // soft cloth sheen at grazing angles
    col+=env*alb*suitMetal*(.35+.65*fres)*.7 + sc*pow(max(dot(N,Hh),0.),180.)*suitMetal*sh*ndl*2.;
    if(suitMirror>0.){ vec3 gold=vec3(1.,.77,.34); col=env*gold*(.45+.55*fres)*1.15 + sc*gold*pow(max(dot(N,Hh),0.),600.)*60.*sh + alb*amb; }
  }
  col+=alb*uEmis*6.;
  if(uSpotI>0.){ vec3 Ls=uSpotP-vW; float ds=length(Ls); Ls/=max(ds,1e-3); float cone=smoothstep(.80,.93,dot(-Ls,uSpotD)); col+=alb*max(dot(N,Ls),0.)*cone*uSpotI*3./(1.+ds*ds*.012); }
  if(uHeat>.12){ float hf=uHeat*smoothstep(.1,.9,dot(N,uVelDir))*smoothstep(.12,.5,uHeat); vec3 hc=mix(vec3(1.,.22,.04),vec3(1.,.7,.38),sat(uHeat-.7)); col+=hc*pow(hf,1.5)*45.; }
  if(uClipOn>.5 && !gl_FrontFacing) col*=.1;   // seen through the cut of a cut-away body (first-person view): the inside reads as shadowed cloth
  float a=1.;
  if(uGlass>.5){ a=clamp(tx.a*uAlpha+fres*.35,0.,.9); col=env*fres*1.1+alb*(sc*ndl/PI+sky)*tx.a*uAlpha*.6; }
  float d=length(vW);
  col=fogApply(col, -V, d, uCam.y);
  if(uDust.x>0.) col=mix(col, uDustC*uDust.z, (1.-exp(-d*uDust.y))*uDust.x);
  oC=vec4(col*a, a);
  oD=vec4(d,0,0,1);
}`;
const FS_SHADOW = `#version 300 es
precision mediump float;
` + CLIP + `void main(){ if(clipped()) discard; }`;

/* clouds */
const FS_CLOUD = HDR + ATMO + SKYCOMMON + CLOUD + `
uniform sampler2D uDist; uniform mat4 uInvVP; uniform vec3 uCam; uniform vec2 uRes, uFull;
uniform float uFrame, uSteps, uScale;
in vec2 vUv;
layout(location=0) out vec4 o0; layout(location=1) out vec4 o1;
float hg(float c,float g){ float g2=g*g; return (1.-g2)/(4.*PI*pow(max(1.+g2-2.*g*c,1e-4),1.5)); }
float ign(vec2 p){ return fract(52.9829189*fract(dot(p,vec2(.06711056,.00583715)))); }
void main(){
  vec2 uv=gl_FragCoord.xy/uRes;
  vec4 w=uInvVP*vec4(uv*2.-1.,1.,1.); vec3 rd=normalize(w.xyz/w.w);
  // nearest scene distance in the block
  ivec2 fp=ivec2(gl_FragCoord.xy*uScale); float ds=1e9;
  int sc=int(uScale);
  for(int y=0;y<4;y++)for(int x=0;x<4;x++){ if(x<sc&&y<sc) ds=min(ds, texelFetch(uDist, min(fp+ivec2(x,y), ivec2(uFull)-1),0).r); }
  float tEnd=min(ds, 70000.);
  if(rd.y<0.) tEnd=min(tEnd, -uCam.y/rd.y);
  float t0, t1;
  if(uCam.y<uCB){ if(rd.y<=0.){ o0=vec4(0,0,0,1); o1=vec4(tEnd,ds,0,1); return; } t0=(uCB-uCam.y)/rd.y; t1=(uCT-uCam.y)/rd.y; }
  else if(uCam.y>uCT){ if(rd.y>=0.){ o0=vec4(0,0,0,1); o1=vec4(tEnd,ds,0,1); return; } t0=(uCT-uCam.y)/rd.y; t1=(uCB-uCam.y)/rd.y; }
  else { t0=0.; t1= rd.y>1e-4 ? (uCT-uCam.y)/rd.y : rd.y<-1e-4 ? (uCB-uCam.y)/rd.y : 1e9; }
  t1=min(t1,tEnd);
  if(t0>=t1){ o0=vec4(0,0,0,1); o1=vec4(tEnd,ds,0,1); return; }
  float cth=dot(rd,uSunDir);
  float ph0=mix(hg(cth,.82),hg(cth,-.25),.28);
  float ph1=mix(hg(cth,.41),hg(cth,-.12),.28);
  float ph2=mix(hg(cth,.2),hg(cth,-.06),.28);
  float ph3=1./(4.*PI);
  vec3 skyT=skyColor(vec3(0,1,0))*1.0, skyH=skyColor(normalize(vec3(rd.x,.1,rd.z)));
  vec3 ambTop=mix(skyH,skyT,.6)*1.05;
  vec3 ambBot=sunColorAt(0.)*max(uSunDir.y,0.)*.82/PI*.3 + skyH*.35;
  float jit=fract(ign(gl_FragCoord.xy)+uFrame*.61803398);
  float t=t0, T=1.; vec3 L=vec3(0); float dA=0., wA=0.;
  float st0=clamp(t0*.016,18.,380.);
  t+=st0*jit;
  int N=int(uSteps);
  float zeroRun=0.;
  for(int i=0;i<256;i++){
    if(i>=N||t>=t1||T<.008) break;
    float ds2=clamp(t*.016,18.,380.);
    gLod=log2(ds2/31.);
    vec3 p=uCam+rd*t;
    float hf; float b=densBase(p,hf);
    if(b<=0.){ t+=ds2*(1.+min(zeroRun,3.)*.6); zeroRun+=1.; continue; }
    if(zeroRun>1.){ t-=ds2*1.2; zeroRun=0.; continue; }
    zeroRun=0.;
    float d = t<9000. ? densFull(p,b,hf) : b*.85;
    if(d>.002){
      // light march toward the sun
      float od=0., ls=45.*(.7+.6*jit); vec3 q=p;
      int LN= t<5000.?5:3;
      for(int k=0;k<6;k++){ if(k>=LN) break; q+=uSunDir*ls; float hq; float bq=densBase(q,hq); if(bq>0.) od+=(k<2&&t<5000.? densFull(q,bq,hq):bq*.8)*ls; ls*=1.85; }
      vec3 sc=sunColorAt(p.y);
      float tau=od*SIG;
      vec3 S=sc*(ph0*exp(-tau)+ .6*ph1*exp(-tau*.5)+ .36*ph2*exp(-tau*.25)+.22*ph3*exp(-tau*.125))*1.6;
      float pw=1.-exp(-d*SIG*55.);
      S*=mix(1., pw*1.7, .45*sat(1.-cth));
      S+=mix(ambBot, ambTop, sat(hf*1.3))*(.35+.65*sat(hf*1.6))*.6;
      float se=d*SIG; float Tr=exp(-se*ds2);
      L+=T*S*(1.-Tr);
      dA+=t*T*(1.-Tr); wA+=T*(1.-Tr);
      T*=Tr;
    }
    t+=ds2;
  }
  float cd= wA>1e-4 ? dA/wA : tEnd;
  // aerial perspective on clouds
  vec3 Lf=fogApply(L, rd, cd, uCam.y);
  vec3 fogOnly=fogApply(vec3(0), rd, cd, uCam.y);
  L=Lf - fogOnly*T; // inscatter weighted by cloud opacity
  L=max(L,vec3(0));
  o0=vec4(L,T); o1=vec4(cd,ds,0,1);
}`;
const FS_RESOLVE = HDR + `
uniform sampler2D uCur, uCurD, uHist, uHistD; uniform mat4 uPrevVP, uInvVP; uniform vec3 uDelta; uniform vec2 uRes; uniform float uReset;
in vec2 vUv; layout(location=0) out vec4 o0; layout(location=1) out vec4 o1;
void main(){
  vec4 c=texture(uCur,vUv); vec4 cd=texture(uCurD,vUv);
  vec4 m1=vec4(0), m2=vec4(0);
  for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++){ vec4 s=texture(uCur, vUv+vec2(x,y)/uRes); m1+=s; m2+=s*s; }
  m1/=9.; vec4 sd=sqrt(max(m2/9.-m1*m1,0.));
  vec4 mn=m1-sd*2.2, mx=m1+sd*2.2;
  vec4 w=uInvVP*vec4(vUv*2.-1.,1.,1.); vec3 rd=normalize(w.xyz/w.w);
  vec3 wp=rd*min(cd.x,60000.)+uDelta;
  vec4 pc=uPrevVP*vec4(wp,1.); vec2 puv=pc.xy/pc.w*.5+.5;
  vec4 h=texture(uHist,puv);
  float ok= (pc.w>0. && all(greaterThan(puv,vec2(0.))) && all(lessThan(puv,vec2(1.)))) ? 1. : 0.;
  // reject history where the scene depth behind this block changed (aircraft silhouettes moving across the clouds)
  vec4 hd=texture(uHistD,puv); if(abs(log(clamp(hd.y,.1,6.e4))-log(clamp(cd.y,.1,6.e4)))>.12) ok=0.;
  h=clamp(h,mn,mx);
  float a= uReset>.5 ? 1. : mix(1., .1, ok);
  o0=mix(h,c,a); o1=cd;
}`;
const FS_COMPOSITE = HDR + ATMO + SKYCOMMON + CLOUD + GEO + `
uniform vec3 uCamW; uniform float uCirrus;
uniform sampler2D uCloudG; uniform vec3 uCamKm, uHomeDir; uniform float uPixA;
uniform vec3 uSpotP, uSpotD; uniform float uSpotI; uniform vec4 uDust; uniform vec3 uDustC;
uniform float uFlatG;
uniform vec3 uBRel[14]; uniform vec4 uBInfo[14]; uniform int uBN; uniform vec4 uMare[16]; uniform vec4 uCrat[8]; uniform vec3 uRingN, uMoonN, uMoonE;
#define uMoonRel uBRel[0]
 uniform float uHomeCov; uniform float uGlobeMix, uCloudFade, uTime, uSunSize;
float phR(float c){ return 3./(16.*PI)*(1.+c*c); }
float phM(float c){ const float g=.8; float g2=g*g; return 3./(8.*PI)*((1.-g2)*(1.+c*c))/((2.+g2)*pow(1.+g2-2.*g*c,1.5)); }
vec2 rsph2(vec3 ro, vec3 rd, float r){ float b=dot(ro,rd), c=dot(ro,ro)-r*r, d=b*b-c; if(d<0.) return vec2(-1.); d=sqrt(d); return vec2(-b-d,-b+d); }
vec3 starLayerD(vec3 rd, float sc, float th){
  vec3 p=rd*sc; vec3 i=floor(p);
  float h=fract(sin(dot(i,vec3(127.1,311.7,74.7)))*43758.5453);
  if(h<th) return vec3(0);
  vec3 f=fract(p)-.5-(vec3(fract(h*13.1),fract(h*71.7),fract(h*37.3))-.5)*.6;
  float b=pow(fract(h*917.3),5.)*.35+.012;
  vec3 tint=mix(vec3(1.,.82,.66),vec3(.72,.82,1.),fract(h*53.1));
  float rad=max(.1, uPixA*sc*.9);   // a star is a point: never smaller than about one pixel, or it falls between pixels and vanishes
  return tint*b*smoothstep(rad,0.,length(f))*min(1.,.1/rad)*2.2;
}
vec3 starLayer(vec3 rd){ return starLayerD(rd, 300., .993); }
vec3 starField(vec3 rd){
  vec3 s=starLayer(rd)*1.4+starLayer(normalize(rd.zxy+vec3(.01)))+starLayerD(normalize(rd.yzx+vec3(.03)),520.,.985)*.7+starLayerD(normalize(rd.xzy+vec3(.05)),900.,.975)*.45+starLayerD(normalize(rd+vec3(.07,0.,.02)),160.,.997)*2.2;
  // Milky Way: warm bulge toward the galactic centre, bluish star clouds along the arms, dark dust rifts, pink nebulae
  vec3 mwN=normalize(vec3(.35,.55,-.76));
  vec3 gx=normalize(cross(mwN,vec3(0.,1.,0.))), gy=cross(mwN,gx);
  float b=dot(rd,mwN), lon=atan(dot(rd,gy),dot(rd,gx));
  float core=exp(-lon*lon/.22), bulge=exp(-lon*lon/.05);
  float w=.022+.035*core;
  float n1=texture(uShape, rd*2.3).r, n2=texture(uShape, rd*6.1+.3).g, n3=texture(uShape, rd*15.+.7).b;
  float clouds=smoothstep(.25,.85,n1*.55+n2*.35+n3*.25);
  float band=exp(-b*b/w)*clouds + exp(-b*b/(w*3.))*.25 + bulge*exp(-b*b/.012)*.55;
  float dust=smoothstep(.36,.62,texture(uShape, rd*4.2+1.3).r*.7+n3*.4)*exp(-(b+.012)*(b+.012)/(w*.18));
  band*=1.-.85*dust;
  vec3 armC=vec3(.6,.72,1.), coreC=vec3(1.,.84,.62);
  vec3 col=mix(armC,coreC,clamp(core*1.2+bulge,0.,1.))*band;
  float hii=smoothstep(.72,.9,n2*.6+n3*.5)*exp(-b*b/(w*.5));
  col+=vec3(1.,.32,.45)*hii*.35*(1.-dust);
  // denser faint stars inside the band
  vec3 fs=starLayer(normalize(rd.yzx+vec3(.02)))*clamp(band*2.5,0.,1.)*.9;
  return s+fs+col*.02;
}
// ---- the Moon: a real sphere (radius 1737 km) at its true distance, with procedural maria and craters ----
bool bodyHit1(int i, vec3 rd, out float t){ float b=dot(rd,uBRel[i]); float d=b*b-uBInfo[i].y; if(d<0.) return false; t=b-sqrt(d); return t>0.; }
int gBody=0;
bool moonHit(vec3 rd, out float t){ t=1e30; gBody=-1; for(int i=0;i<14;i++){ if(i>=uBN) break; float ti; if(bodyHit1(i,rd,ti)&&ti<t){ t=ti; gBody=i; } } return gBody>=0; }
vec3 hash3(vec3 c){ return fract(sin(vec3(dot(c,vec3(127.1,311.7,74.7)),dot(c,vec3(269.5,183.3,246.1)),dot(c,vec3(113.5,271.9,124.6))))*43758.5453); }
vec4 craters(vec3 p, float fp){
  vec4 acc=vec4(0.); float amp=1., sc=4.;
  for(int o=0;o<6;o++){
    float fade=smoothstep(.2,.07,fp*sc*4.);
    if(fade<=0.) break;
    vec3 q=p*sc, i=floor(q);
    for(int z=-1;z<=1;z++) for(int y=-1;y<=1;y++) for(int x=-1;x<=1;x++){
      vec3 c=i+vec3(x,y,z); vec3 h=hash3(c+float(o)*17.);
      if(h.x>.5) continue;
      vec3 cc=c+.2+.6*h; float rad=.18+.32*pow(fract(h.y*7.3),2.);
      vec3 dv=q-cc; float dl=length(dv), rr=dl/rad;
      if(rr>1.7) continue;
      float hh, dh;
      if(rr<1.){ hh=(rr*rr-1.)*.55+.2; dh=1.1*rr; } else { float s=(rr-1.)/.7; hh=.2*(1.-s)*(1.-s); dh=-.4*(1.-s)/.7; }
      acc.x+=hh*amp*rad/sc*fade; acc.yzw+=dv/max(dl,1e-6)*dh*amp*fade;
    }
    amp*=.62; sc*=2.6;
  }
  return acc;
}
vec3 gasShade(int ty, vec3 n){
  vec3 pole=normalize(ty==5 ? uRingN : vec3(.05,1.,.1));
  float lat=asin(clamp(dot(n,pole),-1.,1.));
  vec3 e1=normalize(cross(pole,vec3(1,0,0.3))), e2=cross(pole,e1); float lon=atan(dot(n,e2),dot(n,e1));
  float tb=texture(uShape, vec3(lon*.6,lat*1.5,.3)).r, tb2=texture(uShape, vec3(lon*2.,lat*5.,.7)).g;
  float b=lat*(ty==4?9.:7.)+ (tb-.5)*1.4 + (tb2-.5)*.5;
  float band=.5+.5*sin(b*3.);
  vec3 c;
  if(ty==4){ c=mix(vec3(.50,.33,.20),vec3(.88,.82,.70),pow(band,1.4)); c=mix(c,vec3(.45,.28,.17),smoothstep(.7,1.,abs(sin(b*1.3)))*.55);
    vec2 sp=vec2(lon-1.2,(lat+.38)*2.2); float grs=smoothstep(.35,.2,length(sp)); c=mix(c,vec3(.72,.36,.22),grs); }
  else if(ty==5) c=mix(vec3(.72,.62,.44),vec3(.88,.80,.62),band*.7+.15);
  else c=mix(vec3(.85,.80,.62),vec3(.93,.90,.80),.5+.5*sin(b*1.5+tb*3.));   // Venus
  return c;
}
vec3 moonShade(vec3 rd, float t){
  int ty=int(uBInfo[gBody].z+.5); float RK=uBInfo[gBody].x;
  vec3 n=normalize(rd*t-uBRel[gBody]);
  vec3 L0=uSunDir; float ndl0=dot(n,L0);
  if(ty==2||ty==4||ty==5){
    vec3 c=gasShade(ty,n);
    float lit=max(ndl0,0.); float limb=pow(max(dot(n,-rd),0.),.35);
    return c*lit*limb*uSunIllum/PI*(ty==2?1.3:1.0);
  }
  float fp=t*uPixA/RK;
  float m1=texture(uShape,n*.9).r, m2=texture(uShape,n*2.7+.2).g, m3=texture(uShape,n*9.+.5).b, m4=texture(uShape,n*40.+.1).r;
  float mare=0.;
  if(ty==0){ for(int k=0;k<16;k++){ vec4 mr=uMare[k]; if(mr.w<=0.) continue; float a=acos(clamp(dot(n,mr.xyz),-1.,1.)); mare=max(mare, smoothstep(mr.w, mr.w*.72, a+(m2-.5)*.06+(m3-.5)*.03)); } }
  else if(ty==3) mare=smoothstep(.45,.62,m1*.8+m2*.35);
  else mare=smoothstep(.55,.7,m1*.8+m2*.3)*.5;
  float alb=mix(.15,.075,mare)*(.85+.25*m2)*(.9+.2*m3)*(.93+.14*m4);
  vec4 cr=craters(n, fp);
  vec3 g=cr.yzw-n*dot(cr.yzw,n);
  // fine regolith relief and albedo at close range (texture octaves faded by pixel footprint)
  vec3 gd=vec3(0.); float ad=0.;
  vec3 pm=rd*t-uBRel[gBody];
  for(int o=0;o<8;o++){ float sc=960.*pow(4.,float(o))*(1737.4/RK); float fade=smoothstep(.25,.06,fp*sc*2.); if(fade<=0.) break;
    vec3 q=pm*(sc/RK)+float(o)*3.1; float e=.35; float h0=texture(uShape,q).r;
    vec3 gg=vec3(texture(uShape,q+vec3(e,0,0)).r-h0, texture(uShape,q+vec3(0,e,0)).r-h0, texture(uShape,q+vec3(0,0,e)).r-h0)/e;
    gd+=gg*fade*.8/(1.+float(o)*.2); ad+=(h0-.5)*fade*.07/(1.+float(o)*.3); }
  gd-=n*dot(gd,n);
  // named craters (Moon): bowls, bright rays
  float rays=0.;
  if(ty==0) for(int k=0;k<8;k++){ vec4 cc=uCrat[k]; if(cc.w<=0.) continue; float ar=cc.w/1737.4; float a=acos(clamp(dot(n,cc.xyz),-1.,1.)); float rr=a/ar;
    if(rr<1.7){ vec3 dv=normalize(n-cc.xyz*dot(n,cc.xyz)+1e-6); float dh= rr<1.? 1.2*rr : -.5*(1.7-rr)/.7; g+=dv*dh*.9; mare*= smoothstep(.85,1.05,rr)*(k==3?0.:1.)+(k==3&&rr<.95?1.:0.); }
    if(k<3||k==5){ vec3 tA=normalize(cross(cc.xyz,vec3(0,1,0))), tB=cross(cc.xyz,tA); vec3 dv=n-cc.xyz*dot(n,cc.xyz); float th=atan(dot(dv,tB),dot(dv,tA));
      float rp=pow(texture(uShape,vec3(th*3.,cc.w*.01,.5)).r,3.)*2.5; rays=max(rays, rp*smoothstep(12.,1.5,rr)*smoothstep(.8,1.3,rr)); } }
  float crs= ty==3 ? .35 : 1.;
  vec3 ns=normalize(n-g*1.25*crs*(1.-mare*.5)-gd*.22);
  alb*=(1.+cr.x*2.2*crs)*(1.+ad);
  alb+=rays*.08;
  vec3 tint=vec3(1.,.97,.93);
  if(ty==3){ tint=mix(vec3(.95,.52,.28),vec3(.62,.34,.2),mare); float cap=smoothstep(.93,.97,abs(dot(n,vec3(0,1,0)))); tint=mix(tint,vec3(1.,1.,1.)*3.,cap); alb*=2.4; }
  if(ty==1){ tint=vec3(.85,.82,.80); }
  if(ty==6){ tint=mix(vec3(1.,.88,.42),vec3(.55,.22,.08),smoothstep(.5,.75,m1*.7+m3*.5)); tint=mix(tint,vec3(.12,.08,.05),smoothstep(.82,.9,m2*.6+m4*.6)); alb*=2.6; }   // Io: sulphur and volcanoes
  if(ty==7){ float ln=smoothstep(.47,.5,abs(texture(uShape,n*3.+.3).g-.5)+.47)*0.; float cr=1.-smoothstep(.0,.025,abs(texture(uShape,n*1.7).r-.5))*.7; tint=vec3(.96,.93,.86)*mix(vec3(1.),vec3(.72,.5,.35),1.-cr); alb*=4.5; }   // Europa: ice with brown cracks
  if(ty==8){ tint=mix(vec3(.55,.5,.45),vec3(.92,.9,.86),smoothstep(.45,.6,m1)); alb*=2.4; }   // Ganymede
  if(ty==9){ tint=vec3(.62,.56,.5); alb*=1.4; }   // Callisto: dark, cratered
  if(ty==10){ tint=vec3(.75,.74,.72); alb*=1.1; }  // Ceres
  if(ty==11){ tint=vec3(.5,.48,.46); alb*=.55; }   // comet nucleus
  float ndl=max(dot(ns,uSunDir),0.);
  float lit=ndl*smoothstep(-.03,.03,ndl0);
  vec3 col=vec3(alb)*tint*lit*uSunIllum/PI*3.;
  if(ty==3){ float limb=1.-max(dot(n,-rd),0.); col+=vec3(.9,.55,.4)*pow(limb,4.)*max(ndl0+.2,0.)*uSunIllum*.004; }
  if(uSpotI>0.){ vec3 pw=rd*t*1000.; vec3 Ls=uSpotP-pw; float ds=length(Ls); Ls/=max(ds,1e-3); float cone=smoothstep(.80,.93,dot(-Ls,uSpotD)); col+=vec3(alb)*tint*max(dot(ns,Ls),0.)*cone*uSpotI/(1.+ds*ds*.012); }
  return col;
}
// Saturn's rings (body index 6) and far-away planets as points of light
vec4 ringsOf(vec3 rd, float tLimit){
  if(uBN<6) return vec4(0.);
  vec3 C=uBRel[5]; float dn=dot(rd,uRingN); if(abs(dn)<1e-6) return vec4(0.);
  float t=dot(C,uRingN)/dn; if(t<=0.||t>tLimit) return vec4(0.);
  float r=length(rd*t-C);
  float a = r<74500.||r>140220. ? 0. : r<92000. ? .18 : r<117580. ? .85 : r<122170. ? .06 : r<136775. ? .6 : .25;
  a*= .75+.25*texture(uShape,vec3(r*.0007,.3,.5)).r;
  vec3 c=vec3(.80,.70,.54)*uSunIllum/PI*1.0*(.35+.65*abs(dot(uSunDir,uRingN)));
  return vec4(c*a,a);
}
vec3 bodyDots(vec3 rd){
  vec3 s=vec3(0.);
  for(int i=0;i<14;i++){ if(i>=uBN) break; float D=length(uBRel[i]); float ar=uBInfo[i].x/D; if(ar>uPixA*1.2) continue;
    float a=acos(clamp(dot(rd,uBRel[i]/D),-1.,1.)); float pw=uPixA*1.3;
    float ph=.5+.5*dot(normalize(-uBRel[i]),uSunDir);
    s+=vec3(1.,.95,.85)*exp(-a*a/(pw*pw))*min(1.,ar/uPixA*6.+.15)*ph*uSunIllum*.06; }
  return s;
}
vec3 globeBG(vec3 ro, vec3 rd, float tMesh, out vec3 L, out vec3 Tv){
  vec2 ta=rsph2(ro,rd,Rt), tgr=rsph2(ro,rd,Rg);
  float tg= tgr.x>0. ? tgr.x : -1.;
  vec3 bg=vec3(0);
  float tEnd= tg>0. ? tg : ta.y;
  tEnd=min(tEnd,tMesh);
  float tmo; bool mh=moonHit(rd,tmo)&&tmo<tMesh;
  if(mh) tEnd=min(tEnd,tmo);
  if(length(ro)>2e8) tg=-1.;
  if(tg>0.&&tg<tMesh&&!(mh&&tmo<tg)){
    vec3 p=ro+rd*tg; vec3 n=normalize(p);
    vec2 uv=geoUV(n);
    vec4 e=texture(uEarth,uv); if(uFlatG>.5) e.rgb=vec3(.8);
    float ndl=dot(n,uSunDir);
    vec3 sunT=texture(uTransLUT,transUV(0.,ndl)).rgb*uSunIllum;
    vec2 drift=vec2(uTime*2e-6,0.);
    float hm=mix(uHomeCov,1.,smoothstep(.025,.07,acos(clamp(dot(n,uHomeDir),-1.,1.))));
    float cl=smoothstep(.3,.85,texture(uCloudG,uv+drift).r)*hm;
    float cs=smoothstep(.3,.85,texture(uCloudG,geoUV(normalize(p+uSunDir*9.))+drift).r)*hm;
    vec3 amb=skyIrr()*sat(ndl*3.+.25)*.9;
    vec3 surf=e.rgb*(sunT*max(ndl,0.)*(1.-cs*.65)/PI+amb*(1.-cs*.3));
    if(e.a>.5){ vec3 V=-rd; vec3 Hh=normalize(V+uSunDir); float nh=max(dot(n,Hh),0.); float F=.02+.98*pow(1.-max(dot(n,V),0.),5.); float a2=.035; float D=a2/(PI*pow(nh*nh*(a2-1.)+1.,2.)); surf+=sunT*D*F*max(ndl,0.)*.2*(1.-cl)*(1.-cs*.7); surf+=skyIrr()*F*.4*sat(ndl*3.+.25); }
    vec3 cc=vec3(.8)*(sunT*max(ndl,0.)/PI*1.2+amb*1.15);
    bg=mix(surf,cc,cl*.93);
    // night side: city lights (dimmed under clouds) and the auroral ovals around the geomagnetic poles
    float night=smoothstep(.04,-.16,ndl);
    if(night>0.){
      if(uHasNight>.5){ vec3 nl=texture(uNight,uv).rgb; bg+=nl*nl*vec3(1.,.82,.55)*night*(1.-cl*.8)*2.5; }
      vec3 eg=uGeo*n; float lat=asin(clamp(eg.z,-1.,1.)), lon=atan(eg.y,eg.x);
      vec3 mN=vec3(.1490,-.4789,.8652), mS=vec3(-.3147,.3039,-.8993);
      float aN=acos(clamp(dot(eg,mN),-1.,1.)), aS=acos(clamp(dot(eg,mS),-1.,1.));
      float band=exp(-pow((aN-.33)/.035,2.))+exp(-pow((aS-.33)/.035,2.));
      if(band>.01){ float cur=texture(uShape,vec3(lon*1.6+uTime*.004,lat*2.2,uTime*.0015)).r; cur=smoothstep(.35,.75,cur);
        bg+=band*cur*night*(vec3(.15,1.,.45)+vec3(.5,.05,.35)*smoothstep(.6,.9,cur))*.012; }
    }
  } else if(mh){
    bg=moonShade(rd,tmo);
    if(uDust.x>0.) bg=mix(bg, uDustC*uDust.z, (1.-exp(-tmo*1000.*uDust.y))*uDust.x);
  } else if(tg<0.){
    bg=starField(rd)+bodyDots(rd);
    float cs=dot(rd,uSunDir);
    float sa=acos(clamp(cs,-1.,1.)), ss=max(uSunSize, uPixA*2.5);
    bg+=vec3(1.,.98,.95)*uSunIllum*(smoothstep(ss,ss*.8,sa)*900. + exp(-sa/(ss*1.1))*5. + exp(-sa/.04)*.22 + exp(-sa/.25)*.02);
    if(uDust.x>0.) bg=mix(bg, uDustC*uDust.z*(1.+exp(-sa/.3)*1.5), uDust.x*uDust.w);
  }
  { float tl= mh ? tmo : (tg>0. ? tg : 1e30); vec4 rg=ringsOf(rd, min(tl,tMesh)); bg=bg*(1.-rg.a)+rg.rgb; }
  L=vec3(0); Tv=vec3(1);
  if(ta.y>0.){
    float t0=max(ta.x,0.), t1=min(ta.y,tEnd);
    if(t1>t0){
      const int N=24; float dt=(t1-t0)/float(N);
      float c=dot(rd,uSunDir); float pr=phR(c), pm=phM(c);
      for(int i=0;i<N;i++){
        float t=t0+(float(i)+.5)*dt; vec3 p=ro+rd*t; float r=length(p); float hk=r-Rg;
        vec3 sR,ext; float sM; medium(max(hk,0.),sR,sM,ext);
        float mu=dot(p/r,uSunDir);
        vec3 ts=texture(uTransLUT,transUV(max(hk,0.),mu)).rgb;
        vec3 S=(ts*(sR*pr+sM*pm)+sR*(.03+.05*sat(mu*2.+.2))*sat(mu*4.+.4))*uSunIllum;
        vec3 st=exp(-ext*dt);
        L+=Tv*(S-S*st)/max(ext,vec3(1e-7)); Tv*=st;
      }
    }
  }
  return bg;
}
uniform sampler2D uMeshC, uMeshD, uCloud, uCloudD; uniform sampler2DShadow uShadow;
uniform mat4 uInvVP, uShadowM; uniform vec3 uCam, uCamTrue; uniform vec2 uCRes, uFull; uniform float uShadowOn;
in vec2 vUv; out vec4 o;
float gridLine(vec2 p, float w){ vec2 fw=fwidth(p); vec2 g=abs(fract(p-.5)-.5)/max(fw,1e-5); float l=min(g.x,g.y); return (1.-min(l/w,1.))*sat(1.-max(fw.x,fw.y)*3.); }
float shadowJet(vec3 w){
  if(uShadowOn<.5) return 1.;
  vec4 s=uShadowM*vec4(w,1.); vec3 c=s.xyz/s.w*.5+.5;
  if(any(lessThan(c.xy,vec2(0.)))||any(greaterThan(c.xy,vec2(1.)))||c.z>1.) return 1.;
  float r=0.; vec2 px=vec2(1./2048.);
  for(int y=-2;y<=2;y++)for(int x=-2;x<=2;x++) r+=texture(uShadow, vec3(c.xy+vec2(x,y)*px*1.6, c.z-.002));
  return r/25.;
}
vec3 runway(vec2 p, vec3 base){
  float ax=abs(p.x), az=abs(p.y);
  if(ax>30.||az>1560.) return base;
  vec3 asph=vec3(.11,.11,.115);
  float mark=0.;
  if(ax<23.){
    if(ax<.45 && fract(p.y/50.)<.55 && az<1380.) mark=1.;
    if(ax>21.2&&ax<22.1) mark=1.;
    if(az>1450.&&az<1490.&&fract((p.x+1.)/3.4)<.55&&ax<19.) mark=1.;
    if(az>1100.&&az<1160.&&ax>6.&&ax<10.) mark=1.;
    if(az>1240.&&az<1290.&&ax>4.&&ax<11.&&fract(p.y/10.)<.6) mark=1.;
  }
  vec3 c=ax<23.? mix(asph, vec3(.8), mark) : mix(asph*1.6, base, smoothstep(23.,30.,ax));
  return c;
}
void main(){
  vec4 w=uInvVP*vec4(vUv*2.-1.,1.,1.); vec3 rd=normalize(w.xyz/w.w);
  vec4 mc=texture(uMeshC,vUv); float dist=texture(uMeshD,vUv).r;
  // depth-aware cloud upsample: 4x4 low-res neighbourhood, weighted by distance and by how well each sample's depth
  // matches this full-res pixel; if none match (thin silhouettes like a wing edge) take the best-matching sample
  vec2 cp=vUv*uCRes-.5; vec2 f=fract(cp); ivec2 b=ivec2(floor(cp));
  vec4 acc=vec4(0); float ws=0., bestW=-1.; vec4 best=vec4(0);
  float lz=log(clamp(dist,.1,6.e4));   // cloud depths are stored as half floats, so compare on a common capped scale
  for(int y=-1;y<3;y++)for(int x=-1;x<3;x++){
    ivec2 q=clamp(b+ivec2(x,y),ivec2(0),ivec2(uCRes)-1);
    vec4 c=texelFetch(uCloud,q,0); float sd=texelFetch(uCloudD,q,0).g;
    vec2 o=vec2(float(x),float(y))-f;
    float bw=max(0., 1.-length(o)/1.9);
    float dm=abs(log(clamp(sd,.1,6.e4))-lz);
    float dw=exp(-dm*dm*18.);
    float wt=bw*bw*dw;
    acc+=c*wt; ws+=wt;
    float sc=dw*(.2+bw); if(sc>bestW){ bestW=sc; best=c; }
  }
  vec4 cl= ws>1e-3 ? acc/ws : best;
  vec3 bg;
  float tg = 1e12;
  if(mc.a>.99) bg=mc.rgb;
  else if(uGlobeMix>.999&&uHasGeo>.5) bg=vec3(0);
  else {
    vec3 sc=sunColorAt(uCam.y);
    vec3 env;
    float tgp = rd.y<0. ? (120.-uCam.y)/rd.y : 1e12;
    if(tgp>0.&&tgp<dist && tgp<1e7){
      vec3 gp=uCam+rd*tgp;
      vec3 alb= uHasGeo>.5 ? texture(uEarth, geoUVflat(gp.xz)).rgb : vec3(.11,.15,.06);
      float csh=cloudShadow(gp);
      vec3 sg=sunColorAt(0.);
      vec3 E=sg*max(uSunDir.y,0.)*csh + skyIrr()*PI*.9;
      env=alb*E/PI;
      env=fogApply(env, rd, tgp, uCam.y);
    } else {
      env=skyColor(rd);
      { float tmo; if(moonHit(rd,tmo)) env+=moonShade(rd,tmo)*8.*smoothstep(-.02,.05,rd.y); else env+=starField(rd)*smoothstep(.05,-.12,uSunDir.y)*smoothstep(-.05,.1,rd.y); }
      float cs=dot(rd,uSunDir);
      float ang=acos(clamp(cs,-1.,1.));
      if(ang<uSunSize){ float r=ang/uSunSize; float limb=1.-.6*(1.-sqrt(max(1.-r*r,0.))); env+=sc*limb*24000.*smoothstep(1.,.9,r)/(PI*uSunSize*uSunSize)*.00004; }
    }
    bg=env*(1.-mc.a)+mc.rgb;
  }
  // high cirrus layer (~10 km)
  float tc=(10200.-uCam.y)/rd.y;
  vec4 ci=vec4(0);
  if(tc>0.&&tc<220000.){
    vec2 cp=uCam.xz+rd.xz*tc+uWind*2.;
    float c=texture(uWeather, cp*vec2(1.,.4)/80000.+vec2(.5,.2)).b;
    float c2=texture(uDetail, vec3(cp.x/14000., .37, cp.y/3800.)).r;
    float c3=texture(uDetail, vec3(cp.x/5000., .61, cp.y/1600.)).g;
    float dn=sat(remap(c, .52, .85, 0., 1.))*sat(remap(c2*.7+c3*.5, .45, 1., 0., 1.))*uCirrus;
    float ct=dot(rd,uSunDir);
    float ph=.6+2.2*pow(sat(ct*.5+.5),8.);
    vec3 cc=sunColorAt(10200.)*ph*.16+skyIrr()*1.15;
    float fa=exp(-tc/90000.);
    ci=vec4(cc, dn*.62*fa*(1.-uGlobeMix));
  }
  cl=mix(vec4(0,0,0,1),cl,uCloudFade);
  vec3 col=bg*cl.a+cl.rgb;
  if(uGlobeMix>0.&&uHasGeo>.5){
    vec3 Lg,Tg; float tm= mc.a>.99 ? dist/1000. : 1e9;
    vec3 gb=globeBG(uCamKm, rd, tm, Lg, Tg);
    vec3 base= mc.a>.99 ? mc.rgb : gb*(1.-mc.a)+mc.rgb;
    if(mc.a>.99&&uCloudFade<1.){ float tc=rsph2(uCamKm,rd,Rg+6.).x; if(tc>0.&&tc<tm){ vec3 pc=uCamKm+rd*tc; vec3 nc=normalize(pc); float c=smoothstep(.3,.85,texture(uCloudG,geoUV(nc)+vec2(uTime*2e-6,0.)).r)*(1.-uCloudFade)*mix(uHomeCov,1.,smoothstep(.025,.07,acos(clamp(dot(nc,uHomeDir),-1.,1.)))); float ndc=dot(nc,uSunDir); vec3 st=texture(uTransLUT,transUV(6.,ndc)).rgb*uSunIllum; base=mix(base, vec3(.8)*(st*max(ndc,0.)/PI*1.2+skyIrr()*sat(ndc*3.+.25)*1.1), c*.93); } }
    vec3 gcol=(base*cl.a+cl.rgb)*Tg+Lg;
    col=mix(col,gcol,uGlobeMix);
  }
  if(uCam.y<10200.&&uGlobeMix<.99){ if(mc.a<.99 && !(tg<dist)) col=mix(col, ci.rgb*cl.a+cl.rgb, ci.a); }
  else col=mix(col, ci.rgb, ci.a);
  o=vec4(col,1.);
}`;
const VS_PART = `#version 300 es
layout(location=0) in vec4 aA; layout(location=1) in vec4 aB; layout(location=2) in vec4 aC;
uniform mat4 uVP; uniform vec3 uCamR, uCamU;
out vec4 vCol; out vec2 vUv; out float vKind; out float vDist; out vec3 vW;
void main(){
  // aA: pos.xyz, size ; aB: rgba ; aC: corner.xy, kind, rot
  vec2 cr=aC.xy; float s=aA.w;
  float ca=cos(aC.w), sa=sin(aC.w); vec2 rc=vec2(cr.x*ca-cr.y*sa, cr.x*sa+cr.y*ca);
  vec3 w=aA.xyz+(uCamR*rc.x+uCamU*rc.y)*s;
  vW=w; vCol=aB; vUv=cr; vKind=aC.z; vDist=length(w);
  gl_Position=uVP*vec4(w,1.);
}`;
const VS_RIBBON = `#version 300 es
layout(location=0) in vec4 aA; layout(location=1) in vec4 aB; layout(location=2) in vec4 aC;
uniform mat4 uVP;
out vec4 vCol; out vec2 vUv; out float vKind; out float vDist; out vec3 vW;
void main(){ vW=aA.xyz; vCol=aB; vUv=aC.xy; vKind=aC.z; vDist=length(aA.xyz); gl_Position=uVP*vec4(aA.xyz,1.); }`;
const FS_PART = HDR + ATMO + SKYCOMMON + `
uniform sampler2D uCloud, uCloudD, uMeshD; uniform vec2 uFull; uniform vec3 uCam; uniform float uTime;
in vec4 vCol; in vec2 vUv; in float vKind; in float vDist; in vec3 vW;
out vec4 o;
float h21(vec2 p){ return fract(sin(dot(p,vec2(12.9898,78.233)))*43758.5453); }
float vn(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f); return mix(mix(h21(i),h21(i+vec2(1,0)),f.x),mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),f.x),f.y); }
float fb(vec2 p){ return vn(p)*.5+vn(p*2.1+3.1)*.25+vn(p*4.3+7.7)*.125+vn(p*8.7+1.3)*.0625; }
void main(){
  vec2 suv=gl_FragCoord.xy/uFull;
  float md=texture(uMeshD,suv).r;
  float soft=sat((md-vDist)/2.);
  vec4 cl=texture(uCloud,suv); float cd=texture(uCloudD,suv).r;
  float occ= vDist>cd ? cl.a : 1.;
  vec3 col; float a;
  int k=int(vKind+.5);
  float r=length(vUv);
  if(k==0){ // lit smoke
    float n=vn(vUv*3.+vCol.a*7.)*.5+vn(vUv*7.-3.)*.25;
    a=sat(1.-r)*sat(1.-r)*(.55+n)*vCol.a;
    vec3 sc=sunColorAt(uCam.y+vW.y);
    col=vCol.rgb*(sc*(.35+.4*sat(.5+.5*dot(normalize(vec3(vUv,.6)),vec3(0,1,0))))/PI + skyIrr()*1.1);
  } else if(k==1){ // emissive glow (additive-ish)
    a=pow(sat(1.-r),2.2)*vCol.a; col=vCol.rgb*a*14.; o=vec4(col*occ*soft,0.); return;
  } else if(k==2){ // fireball: vCol.r=age 0..1, g=seed
    float age=vCol.r, sd=vCol.g;
    float n=fb(vUv*1.7+vec2(sd*17.3,-age*1.2+sd*5.));
    float shape=sat((1.-r)*1.5+(n-.55)*1.6);
    if(shape<=0.01) discard;
    float temp=sat(shape*1.25-age*1.35+(n-.5)*.4);
    vec3 fire=mix(vec3(.55,.06,.01),vec3(1.,.42,.07),sat(temp*2.));
    fire=mix(fire,vec3(1.,.88,.62),sat(temp*2.-1.));
    float em=temp*temp*38.*(1.-age*.7);
    vec3 sc=sunColorAt(uCam.y+vW.y);
    vec3 smk=vec3(.06,.055,.05)*(sc*.5/PI+skyIrr()*1.2);
    a=sat(shape*1.6)*vCol.a;
    col=mix(smk,vec3(0),sat(temp*3.))+fire*em;
    col=fogApply(col, normalize(vW), vDist, uCam.y);
    o=vec4(col*a*occ*soft,a*occ*soft); return;
  } else if(k==3){ // ribbon smoke trail: uv.x across [-1,1], uv.y age
    float n=vn(vec2(vUv.x*2.,vUv.y*30.))*.5+.5;
    a=sat(1.-abs(vUv.x))*vCol.a*(.6+.6*n);
    vec3 sc=sunColorAt(uCam.y+vW.y);
    col=vCol.rgb*(sc*.45/PI+skyIrr()*1.15);
  } else if(k==4){ // tracer / flame streak (additive)
    a=sat(1.-abs(vUv.x))*vCol.a; col=vCol.rgb*a*25.; o=vec4(col*occ*soft,0.); return;
  } else if(k==6){ // condensation shock ring
    float ring=exp(-pow((r-.88)*14.,2.))*vCol.a;
    vec3 sc=sunColorAt(uCam.y+vW.y);
    a=ring*.55; col=vec3(1.)*(sc*.6/PI+skyIrr()*1.3);
  } else { // afterburner plume: uv.x across [-1,1], uv.y 0 nozzle .. 1 tail
    float ax=vUv.y, rad=abs(vUv.x);
    float t=uTime;
    float turb=vn(vec2(vUv.x*3.,ax*7.-t*45.))*.6+vn(vec2(vUv.x*8.,ax*19.-t*80.))*.4;
    float wdt=mix(.6,1.,ax);
    float rr=rad/wdt;
    float dia=0.;
    for(int i=0;i<6;i++){ float c=.05+float(i)*.115; float s2=1.-float(i)*.15; dia+=exp(-pow((ax-c)*30.,2.))*exp(-rr*rr*9.)*s2; }
    float core=exp(-rr*rr*8.)*smoothstep(0.,.04,ax)*(1.-smoothstep(.1,.55,ax));
    float body=exp(-rr*rr*2.4)*pow(1.-ax,1.7)*(.45+.9*turb);
    vec3 c=vec3(1.,.36,.08)*body*.75+vec3(.45,.55,1.)*core*.9+vec3(1.,.72,.42)*dia*1.2;
    col=c*vCol.a*1.1; o=vec4(col*occ*soft,0.); return;
  }
  col=fogApply(col, normalize(vW), vDist, uCam.y);
  a*=occ*soft;
  o=vec4(col*a,a);
}`;
const FS_AMB = HDR + ATMO + SKYCOMMON + `
out vec4 o; void main(){ o=vec4(skyIrrCompute(),1.); }`;
const FS_POST = HDR + `
uniform sampler2D uHdr, uBloom; uniform float uExpo, uGloc, uRed, uFlash, uTime, uCockpit, uBloomOn; uniform vec2 uFull;
in vec2 vUv; out vec4 o;
vec3 aces(vec3 x){ const float a=2.51,b=.03,c=2.43,d=.59,e=.14; return clamp((x*(a*x+b))/(x*(c*x+d)+e),0.,1.); }
void main(){
  vec3 c=texture(uHdr,vUv).rgb;
  if(uBloomOn>.5) c+=texture(uBloom,vUv).rgb*.06;
  c*=uExpo;
  c=aces(c);
  vec2 q=vUv-.5; float r=length(q*vec2(uFull.x/uFull.y,1.));
  float vig=1.-.22*r*r;
  c*=vig;
  // G-LOC tunnel vision / redout
  float g=sat(uGloc);
  float tunnel=smoothstep(.95-g*.85, 1.25-g*.9, r*1.3);
  c=mix(c, c*vec3(.55,.55,.55)*(1.-g*.5), sat(g*1.4)*.6);
  c*=1.-tunnel*sat(g*1.2);
  c*=1.-smoothstep(.8,1.15,g);
  float rd=sat(uRed);
  c=mix(c, vec3(c.r*.8+.25,c.g*.15,c.b*.12), rd*.85);
  c+=uFlash*vec3(1.,.9,.8);
  c=pow(c,vec3(1./2.2));
  c+= (fract(sin(dot(gl_FragCoord.xy+uTime,vec2(12.9898,78.233)))*43758.5453)-.5)/255.;
  o=vec4(c,dot(c,vec3(.299,.587,.114)));
}`;
/* FXAA: smooths jagged edges of the final image (the scene renders without MSAA) */
const FS_FXAA = HDR + `
uniform sampler2D uSrc; uniform vec2 uRcp;
in vec2 vUv; out vec4 o;
void main(){
  vec2 p=vUv;
  float lNW=texture(uSrc,p+vec2(-1,-1)*uRcp).a, lNE=texture(uSrc,p+vec2(1,-1)*uRcp).a, lSW=texture(uSrc,p+vec2(-1,1)*uRcp).a, lSE=texture(uSrc,p+vec2(1,1)*uRcp).a;
  vec4 cM=texture(uSrc,p); float lM=cM.a;
  float lMin=min(lM,min(min(lNW,lNE),min(lSW,lSE))), lMax=max(lM,max(max(lNW,lNE),max(lSW,lSE)));
  if(lMax-lMin<max(.0312,lMax*.125)){ o=vec4(cM.rgb,1.); return; }
  vec2 dir=vec2(-((lNW+lNE)-(lSW+lSE)), (lNW+lSW)-(lNE+lSE));
  float red=max((lNW+lNE+lSW+lSE)*(.25/8.),1./128.), rcp=1./(min(abs(dir.x),abs(dir.y))+red);
  dir=clamp(dir*rcp,vec2(-8.),vec2(8.))*uRcp;
  vec3 a=.5*(texture(uSrc,p+dir*(1./3.-.5)).rgb+texture(uSrc,p+dir*(2./3.-.5)).rgb);
  vec3 b=a*.5+.25*(texture(uSrc,p-dir*.5).rgb+texture(uSrc,p+dir*.5).rgb);
  float lB=dot(b,vec3(.299,.587,.114));
  o=vec4((lB<lMin||lB>lMax)?a:b,1.);
}`;
const FS_BLOOM = HDR + `
uniform sampler2D uSrc; uniform vec2 uDir; uniform float uThresh; uniform vec2 uTexel;
in vec2 vUv; out vec4 o;
void main(){
  if(uThresh>0.){
    // downsample to bloom resolution with a proper box filter (4 bilinear taps = 4x4 full-res pixels), then threshold.
    // without this a tiny bright source such as the sun lands on some bloom pixels and misses others and turns into stripes and squares
    vec3 c=(texture(uSrc,vUv+uTexel*vec2(-1,-1)).rgb+texture(uSrc,vUv+uTexel*vec2(1,-1)).rgb+texture(uSrc,vUv+uTexel*vec2(-1,1)).rgb+texture(uSrc,vUv+uTexel*vec2(1,1)).rgb)*.25;
    c=max(c-uThresh,0.); c=c/(1.+dot(c,vec3(.3,.59,.11))/24.);
    o=vec4(c,1.); return;
  }
  vec3 s=vec3(0); float w[5]=float[5](.227,.194,.121,.054,.016);
  for(int i=-4;i<=4;i++) s+=texture(uSrc,vUv+uDir*float(i)).rgb*w[abs(i)];
  o=vec4(s,1.);
}`;

/* ---------------- state ---------------- */
const R = {};
let P = {}, T = {}, F = {}, sizes = {};
let model = null, transLUTdone = false, frame = 0;
let shadowSize = 2048, depthRB, cloudScale = 2;
const clampH = h => Math.min(99, Math.max(0.001, h / 1000));

R.init = function (canvas) {
  gl = canvas.getContext('webgl2', { antialias: false, depth: false, alpha: false, powerPreference: 'high-performance', preserveDrawingBuffer: false });
  if (!gl) throw new Error('WebGL2 is not available in this browser.');
  if (!gl.getExtension('EXT_color_buffer_float')) throw new Error('This GPU does not support float render targets (EXT_color_buffer_float).');
  gl.getExtension('OES_texture_float_linear');
  R.aniso = gl.getExtension('EXT_texture_filter_anisotropic');
  quadVAO = gl.createVertexArray();
  P.trans = program(VQ, FS_TRANS, 'trans');
  P.sky = program(VQ, FS_SKY, 'sky');
  P.noise = program(VQ, FS_NOISE, 'noise');
  P.mesh = program(VS_MESH, FS_MESH, 'mesh');
  P.shadow = program(VS_MESH, FS_SHADOW, 'shadow');
  P.cloud = program(VQ, FS_CLOUD, 'cloud');
  P.resolve = program(VQ, FS_RESOLVE, 'resolve');
  P.comp = program(VQ, FS_COMPOSITE, 'composite');
  P.part = program(VS_PART, FS_PART, 'particles');
  P.ribbon = program(VS_RIBBON, FS_PART, 'ribbons');
  P.post = program(VQ, FS_POST, 'post');
  P.fxaa = program(VQ, FS_FXAA, 'fxaa');
  P.amb = program(VQ, FS_AMB, 'amb');
  T.amb = tex2D(1, 1, gl.RGBA16F, gl.RGBA, gl.HALF_FLOAT, gl.NEAREST, gl.CLAMP_TO_EDGE); F.amb = fbo([T.amb]);
  P.bloom = program(VQ, FS_BLOOM, 'bloom');
  // LUTs
  T.trans = tex2D(256, 64, gl.RGBA16F, gl.RGBA, gl.HALF_FLOAT, gl.LINEAR, gl.CLAMP_TO_EDGE);
  F.trans = fbo([T.trans]);
  T.sky = tex2D(192, 108, gl.RGBA16F, gl.RGBA, gl.HALF_FLOAT, gl.LINEAR, gl.CLAMP_TO_EDGE);
  F.sky = fbo([T.sky]);
  // shadow map
  T.shadow = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, T.shadow);
  gl.texStorage2D(gl.TEXTURE_2D, 1, gl.DEPTH_COMPONENT24, shadowSize, shadowSize);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_FUNC, gl.LEQUAL);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  F.shadow = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, F.shadow);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, T.shadow, 0);
  gl.drawBuffers([gl.NONE]); gl.readBuffer(gl.NONE);
  // dynamic buffers for particles
  R.partVAO = gl.createVertexArray(); R.partBuf = gl.createBuffer();
  gl.bindVertexArray(R.partVAO); gl.bindBuffer(gl.ARRAY_BUFFER, R.partBuf);
  for (let i = 0; i < 3; i++) { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, 4, gl.FLOAT, false, 48, i * 16); }
  gl.bindVertexArray(null);
  R.buildMissileMesh();
};

R.genNoise = function (shapeSize = 128, detailSize = 32) {
  const mk3 = (n) => {
    const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_3D, t);
    gl.texStorage3D(gl.TEXTURE_3D, Math.floor(Math.log2(n)) + 1, gl.RGBA8, n, n, n);
    gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    for (const w of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T, gl.TEXTURE_WRAP_R]) gl.texParameteri(gl.TEXTURE_3D, w, gl.REPEAT);
    return t;
  };
  gl.disable(gl.DEPTH_TEST); gl.disable(gl.BLEND);
  gl.useProgram(P.noise.p);
  const f = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, f); gl.drawBuffers([gl.COLOR_ATTACHMENT0]);
  const gen3 = (tex, n, kind) => {
    gl.viewport(0, 0, n, n);
    gl.uniform1i(P.noise.u.uKind, kind); gl.uniform1f(P.noise.u.uSize, n);
    for (let z = 0; z < n; z++) {
      gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, tex, 0, z);
      gl.uniform1f(P.noise.u.uZ, z); drawQuad();
    }
    gl.bindTexture(gl.TEXTURE_3D, tex); gl.generateMipmap(gl.TEXTURE_3D);
  };
  T.shape = mk3(shapeSize); gen3(T.shape, shapeSize, 0);
  T.detail = mk3(detailSize); gen3(T.detail, detailSize, 1);
  T.weather = tex2D(512, 512, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, gl.LINEAR, gl.REPEAT);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, T.weather, 0);
  gl.viewport(0, 0, 512, 512); gl.uniform1i(P.noise.u.uKind, 2); gl.uniform1f(P.noise.u.uZ, 0); gl.uniform1f(P.noise.u.uSize, 512); drawQuad();
  gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.deleteFramebuffer(f);
  gl.finish();
};

R.resize = function (w, h, scale) {
  W = Math.max(2, w | 0); H = Math.max(2, h | 0); cloudScale = scale || cloudScale;
  for (const k of ['meshC', 'meshD', 'hdr', 'c0', 'c1', 'h0a', 'h0b', 'h1a', 'h1b', 'bl1', 'bl2', 'ldr']) if (T[k]) gl.deleteTexture(T[k]);
  T.ldr = tex2D(W, H, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, gl.LINEAR, gl.CLAMP_TO_EDGE); if (F.ldr) gl.deleteFramebuffer(F.ldr); F.ldr = fbo([T.ldr], null);
  if (depthRB) gl.deleteRenderbuffer(depthRB);
  depthRB = gl.createRenderbuffer(); gl.bindRenderbuffer(gl.RENDERBUFFER, depthRB); gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, W, H);
  T.meshC = tex2D(W, H, gl.RGBA16F, gl.RGBA, gl.HALF_FLOAT, gl.LINEAR, gl.CLAMP_TO_EDGE);
  T.meshD = tex2D(W, H, gl.R32F, gl.RED, gl.FLOAT, gl.NEAREST, gl.CLAMP_TO_EDGE);
  F.mesh = fbo([T.meshC, T.meshD], depthRB);
  T.hdr = tex2D(W, H, gl.RGBA16F, gl.RGBA, gl.HALF_FLOAT, gl.LINEAR, gl.CLAMP_TO_EDGE);
  F.hdr = fbo([T.hdr], depthRB);
  const cw = Math.ceil(W / cloudScale), ch = Math.ceil(H / cloudScale);
  sizes.cw = cw; sizes.ch = ch;
  const mk = () => tex2D(cw, ch, gl.RGBA16F, gl.RGBA, gl.HALF_FLOAT, gl.LINEAR, gl.CLAMP_TO_EDGE);
  T.c0 = mk(); T.c1 = mk(); F.cloud = fbo([T.c0, T.c1]);
  T.h0a = mk(); T.h1a = mk(); T.h0b = mk(); T.h1b = mk();
  F.ha = fbo([T.h0a, T.h1a]); F.hb = fbo([T.h0b, T.h1b]);
  const bw = Math.ceil(W / 4), bh = Math.ceil(H / 4); sizes.bw = bw; sizes.bh = bh;
  T.bl1 = tex2D(bw, bh, gl.RGBA16F, gl.RGBA, gl.HALF_FLOAT, gl.LINEAR, gl.CLAMP_TO_EDGE);
  T.bl2 = tex2D(bw, bh, gl.RGBA16F, gl.RGBA, gl.HALF_FLOAT, gl.LINEAR, gl.CLAMP_TO_EDGE);
  F.bl1 = fbo([T.bl1]); F.bl2 = fbo([T.bl2]);
  R.histReset = true;
};

/* ---------------- GLB loading ---------------- */
R.loadGLB = async function (buf, onProgress, setMain = true) {
  const dv = new DataView(buf);
  const jlen = dv.getUint32(12, true);
  const json = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 20, jlen)));
  const binOff = 20 + jlen + 8;
  const bv = json.bufferViews, acc = json.accessors;
  const accData = (i) => {
    const a = acc[i], v = bv[a.bufferView];
    const off = binOff + (v.byteOffset || 0) + (a.byteOffset || 0);
    const comps = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 }[a.type];
    const C = { 5126: Float32Array, 5123: Uint16Array, 5125: Uint32Array, 5121: Uint8Array }[a.componentType];
    const stride = v.byteStride;
    if (stride && stride !== comps * C.BYTES_PER_ELEMENT) {
      const out = new C(a.count * comps), src = new DataView(buf);
      for (let k = 0; k < a.count; k++) for (let c = 0; c < comps; c++) out[k * comps + c] = src.getFloat32(off + k * stride + c * 4, true);
      return out;
    }
    return new C(buf.slice(off, off + a.count * comps * C.BYTES_PER_ELEMENT));
  };
  // textures
  const imgs = json.images || [], texCache = {};
  let done = 0;
  const loadImg = async (ii, srgb) => {
    const key = ii + (srgb ? 's' : 'l'); if (texCache[key]) return texCache[key];
    const im = imgs[ii], v = bv[im.bufferView];
    const blob = new Blob([new Uint8Array(buf, binOff + (v.byteOffset || 0), v.byteLength)], { type: im.mimeType || 'image/png' });
    const bmp = await createImageBitmap(blob);
    const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.texImage2D(gl.TEXTURE_2D, 0, srgb ? gl.SRGB8_ALPHA8 : gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, bmp);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT);
    if (R.aniso) gl.texParameterf(gl.TEXTURE_2D, R.aniso.TEXTURE_MAX_ANISOTROPY_EXT, 8);
    bmp.close && bmp.close();
    done++; onProgress && onProgress(done / imgs.length);
    return (texCache[key] = t);
  };
  const white = tex2D(1, 1, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, gl.NEAREST, gl.REPEAT, new Uint8Array([255, 255, 255, 255]));
  const mats = await Promise.all((json.materials || []).map(async m => {
    const pb = m.pbrMetallicRoughness || {};
    const bt = pb.baseColorTexture ? await loadImg(json.textures[pb.baseColorTexture.index].source, true) : white;
    const sp = m.extensions && m.extensions.KHR_materials_specular && m.extensions.KHR_materials_specular.specularTexture;
    const st = sp ? await loadImg(json.textures[sp.index].source, false) : null;
    const nm = m.normalTexture ? await loadImg(json.textures[m.normalTexture.index].source, false) : null;
    const name = m.name || '';
    const SUIT = { astro_01: 1, astro_10: 1, astro_02: 8, astro_03: 2, astro_04: 3, astro_05: 3, astro_06: 4, astro_13: 4, astro_07: 5, astro_08: 6, astro_11: 6, astro_12: 6, astro_14: 6, astro_09: 7, astro_flag: 7 };
    return { suit: SUIT[name] || 0, name, tex: bt, spec: st, nrm: nm, mask: m.alphaMode === 'MASK', glass: /glass/.test(name), emis: /pos_lights|lights_t|screens|dials|ilit_/.test(name) ? (/ilit_/.test(name) ? 0.035 : /screens|dials/.test(name) ? 0.04 : 0.15) : 0, color: pb.baseColorFactor || [1, 1, 1, 1] };
  }));
  const nodes = [];
  for (const n of json.nodes) {
    if (n.mesh === undefined) continue;
    let m = M4.ident();
    if (n.translation) m = M4.mul(m, M4.trans(n.translation));
    if (n.rotation) m = M4.mul(m, M4.fromQT(n.rotation));
    if (n.scale) m = M4.mul(m, M4.scale(n.scale));
    const prims = json.meshes[n.mesh].primitives.map(p => {
      const vao = gl.createVertexArray(); gl.bindVertexArray(vao);
      const put = (loc, ai, size) => {
        if (ai === undefined) { gl.disableVertexAttribArray(loc); return; }
        const b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b);
        gl.bufferData(gl.ARRAY_BUFFER, accData(ai), gl.STATIC_DRAW);
        gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, size, gl.FLOAT, false, 0, 0);
      };
      put(0, p.attributes.POSITION, 3); put(1, p.attributes.NORMAL, 3); put(2, p.attributes.TEXCOORD_0, 2);
      const ib = gl.createBuffer(); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ib);
      const idx = accData(p.indices); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, idx, gl.STATIC_DRAW);
      gl.bindVertexArray(null);
      return { vao, count: idx.length, type: idx instanceof Uint32Array ? gl.UNSIGNED_INT : gl.UNSIGNED_SHORT, mat: mats[p.material] || { tex: white } };
    });
    let bmin = [1e9, 1e9, 1e9], bmax = [-1e9, -1e9, -1e9];
    for (const p of json.meshes[n.mesh].primitives) { const A = acc[p.attributes.POSITION]; if (A && A.min) for (let k = 0; k < 3; k++) { bmin[k] = Math.min(bmin[k], A.min[k]); bmax[k] = Math.max(bmax[k], A.max[k]); } }
    nodes.push({ name: n.name, base: m, prims, mirror: !!(n.scale && n.scale[0] < 0), bmin, bmax });
  }
  const mdl = { nodes, white, json };
  if (setMain) { model = mdl; R.model = mdl; }
  return mdl;
};

/* a plain-coloured mesh from raw arrays: parts = [{ pos:[...], nrm:[...], idx:[...], color:[r,g,b,1] }] (ejection seat, parachute) */
R.makeMesh = function (parts) {
  const white = tex2D(1, 1, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, gl.NEAREST, gl.REPEAT, new Uint8Array([255, 255, 255, 255]));
  let bmin = [1e9, 1e9, 1e9], bmax = [-1e9, -1e9, -1e9];
  const prims = parts.map(pt => {
    const vao = gl.createVertexArray(); gl.bindVertexArray(vao);
    const put = (loc, d, sz) => { const b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(d), gl.STATIC_DRAW); gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, sz, gl.FLOAT, false, 0, 0); };
    put(0, pt.pos, 3); put(1, pt.nrm, 3); put(2, new Array(pt.pos.length / 3 * 2).fill(0), 2);
    const ib = gl.createBuffer(); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ib); const idx = new Uint32Array(pt.idx); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, idx, gl.STATIC_DRAW);
    gl.bindVertexArray(null);
    for (let i = 0; i < pt.pos.length; i += 3) for (let k = 0; k < 3; k++) { bmin[k] = Math.min(bmin[k], pt.pos[i + k]); bmax[k] = Math.max(bmax[k], pt.pos[i + k]); }
    return { vao, count: idx.length, type: gl.UNSIGNED_INT, mat: { tex: white, color: pt.color || [1, 1, 1, 1], emis: pt.emis || 0 } };
  });
  return { nodes: [{ name: 'mesh', base: M4.ident(), prims, bmin, bmax }], white };
};
/* a flat textured quad driven by a 2D canvas (cockpit instrument panels) */
/* a colour texture from an image (sRGB, mipmapped), e.g. an alternative uniform for a loaded model */
R.makeTexture = function (img) {
  const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t); gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.SRGB8_ALPHA8, gl.RGBA, gl.UNSIGNED_BYTE, img); gl.generateMipmap(gl.TEXTURE_2D);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT);
  const an = gl.getExtension('EXT_texture_filter_anisotropic'); if (an) gl.texParameterf(gl.TEXTURE_2D, an.TEXTURE_MAX_ANISOTROPY_EXT, 8);
  return t;
};
R.makePanel = function (canvas, emis) {
  const tex = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, canvas);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  const vao = gl.createVertexArray(); gl.bindVertexArray(vao);
  const put = (loc, d, sz) => { const b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(d), gl.STATIC_DRAW); gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, sz, gl.FLOAT, false, 0, 0); };
  put(0, [-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0], 3); put(1, [0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1], 3); put(2, [0, 1, 1, 1, 1, 0, 0, 0], 2);
  const ib = gl.createBuffer(); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ib); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array([0, 1, 2, 0, 2, 3]), gl.STATIC_DRAW);
  gl.bindVertexArray(null);
  const mat = { tex, emis: emis || 0.2 };
  return { nodes: [{ name: 'panel', base: M4.ident(), prims: [{ vao, count: 6, type: gl.UNSIGNED_SHORT, mat }], bmin: [-0.5, -0.5, 0], bmax: [0.5, 0.5, 0] }], white: tex, mat };
};
R.updatePanel = function (pm, canvas) { gl.bindTexture(gl.TEXTURE_2D, pm.mat.tex); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, canvas); };
/* procedural missile mesh (cylinder + fins), along -Z, length 1, radius 1 scaled per missile */
R.buildMissileMesh = function () {
  const pos = [], nrm = [], uv = [], idx = [];
  const seg = 12;
  const ring = (z, r) => { const s = pos.length / 3; for (let i = 0; i <= seg; i++) { const a = i / seg * 2 * PI; pos.push(Math.cos(a) * r, Math.sin(a) * r, z); nrm.push(Math.cos(a), Math.sin(a), 0); uv.push(i / seg, z); } return s; };
  const rings = [[0.5, 1], [-0.42, 1], [-0.47, 0.75], [-0.5, 0.05]];
  let prev = ring(rings[0][0], rings[0][1]);
  for (let k = 1; k < rings.length; k++) {
    const cur = ring(rings[k][0], rings[k][1]);
    for (let i = 0; i < seg; i++) idx.push(prev + i, cur + i, prev + i + 1, prev + i + 1, cur + i, cur + i + 1);
    prev = cur;
  }
  // fins: 4 rear + 4 mid
  const fin = (z0, z1, span, ang) => {
    const c = Math.cos(ang), s = Math.sin(ang), b = pos.length / 3;
    const pts = [[1, z0], [1, z1], [1 + span, z1 + 0.03], [1 + span, z0 - 0.02]];
    for (const [r, z] of pts) { pos.push(c * r, s * r, z); nrm.push(-s, c, 0); uv.push(0.5, 0.5); }
    idx.push(b, b + 1, b + 2, b, b + 2, b + 3);
  };
  for (let i = 0; i < 4; i++) { fin(0.42, 0.5, 3.2, PI / 4 + i * PI / 2); fin(-0.05, 0.08, 1.8, PI / 4 + i * PI / 2); }
  const vao = gl.createVertexArray(); gl.bindVertexArray(vao);
  const put = (loc, d, sz) => { const b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(d), gl.STATIC_DRAW); gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, sz, gl.FLOAT, false, 0, 0); };
  put(0, pos, 3); put(1, nrm, 3); put(2, uv, 2);
  const ib = gl.createBuffer(); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ib); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(idx), gl.STATIC_DRAW);
  gl.bindVertexArray(null);
  R.missileMesh = { vao, count: idx.length };
  R.bombModel = { nodes: [{ name: 'bomb', base: M4.ident(), prims: [{ vao, count: idx.length, type: gl.UNSIGNED_SHORT, mat: { name: 'bomb', tex: null } }] }], white: null };
  R.missileTex = tex2D(1, 1, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, gl.NEAREST, gl.REPEAT, new Uint8Array([214, 216, 218, 255]));
  R.bombModel.nodes[0].prims[0].mat.tex = R.missileTex; R.bombModel.white = R.missileTex;
};

/* ---------------- frame ---------------- */
// fs: { cam:{pos,q,fov,near}, sun:[x,y,z], camTrue, jets:[{M (model->world, cam-relative Float64), partM(name)->mat, tint, shadow}], missiles:[{M, scale}], parts:Float32Array billboards, ribbons:Float32Array, q:{steps,scale,shadow,bloom}, post:{expo,gloc,red,flash,cockpit}, cov, wind, time }
R.render = function (fs) {
  frame++;
  const cam = fs.cam;
  const asp = W / H;
  const proj = M4.persp(cam.fov, asp, cam.near, 120000);
  const view = M4.fromQT([-cam.q[0], -cam.q[1], -cam.q[2], cam.q[3]]);
  const VP = M4.mul(proj, view);
  const invVP = M4.inv(VP);
  const sun = fs.sun, sunElev = Math.asin(sun[1]);
  const camH = fs.camAlt != null ? fs.camAlt : cam.pos[1];
  const camW = fs.camWrap; // cam pos with x/z wrapped (for clouds & noise)

  gl.disable(gl.BLEND); gl.disable(gl.CULL_FACE);
  // 1. LUTs
  if (!transLUTdone) {
    gl.bindFramebuffer(gl.FRAMEBUFFER, F.trans); gl.viewport(0, 0, 256, 64); gl.disable(gl.DEPTH_TEST);
    gl.useProgram(P.trans.p); drawQuad(); transLUTdone = true;
  }
  gl.bindFramebuffer(gl.FRAMEBUFFER, F.sky); gl.viewport(0, 0, 192, 108); gl.disable(gl.DEPTH_TEST);
  gl.useProgram(P.sky.p); bindTex(P.sky, 'uTransLUT', T.trans, 0);
  set(P.sky, 'uCamHkm', clampH(camH)); set(P.sky, 'uSunElev', sunElev); set(P.sky, 'uGroundAlb', 0.5);
  drawQuad();
  gl.bindFramebuffer(gl.FRAMEBUFFER, F.amb); gl.viewport(0, 0, 1, 1); gl.useProgram(P.amb.p);
  bindTex(P.amb, 'uTransLUT', T.trans, 0); bindTex(P.amb, 'uSkyLUT', T.sky, 1); set(P.amb, 'uSunDir', sun); set(P.amb, 'uCamHkm', clampH(camH)); set(P.amb, 'uSunIllum', fs.sunIllum || 1);
  drawQuad();

  const common = (p) => {
    set(p, 'uFlat', R.flat ? 1 : 0); set(p, 'uFlatG', R.flat ? 1 : 0);
    const sp = fs.spot, du = fs.dust;
    set(p, 'uSpotI', sp ? sp.i : 0); if (sp) { set(p, 'uSpotP', sp.p); set(p, 'uSpotD', sp.d); }
    set(p, 'uDust', du ? [du.k, du.dens, du.b, du.sky] : [0, 0, 0, 0]); if (du) set(p, 'uDustC', du.c);
    bindTex(p, 'uTransLUT', T.trans, 0); bindTex(p, 'uSkyLUT', T.sky, 1); bindTex(p, 'uAmb', T.amb, 14);
    set(p, 'uSunDir', sun); set(p, 'uCamHkm', clampH(camH)); set(p, 'uSunIllum', fs.sunIllum || 1);
    bindTex(p, 'uShape', T.shape, 2, gl.TEXTURE_3D); bindTex(p, 'uDetail', T.detail, 3, gl.TEXTURE_3D); bindTex(p, 'uWeather', T.weather, 4);
    if (T.night) bindTex(p, 'uNight', T.night, 11); set(p, 'uHasNight', T.night ? 1 : 0);
    if (T.earth) bindTex(p, 'uEarth', T.earth, 15); set(p, 'uHasGeo', T.earth ? 1 : 0); set(p, 'uGeo', fs.geoBasis || R.geo || [1, 0, 0, 0, 1, 0, 0, 0, 1]); set(p, 'uGeo0', fs.geo0 || [0.794, -2.162]);
    if (T.tlight) bindTex(p, 'uTLight', T.tlight, 13); set(p, 'uHasTL', T.tlight ? 1 : 0); set(p, 'uTileL', terr ? terr.tile : 65536);
    set(p, 'uCov', fs.cov); set(p, 'uCB', fs.cloudBase); set(p, 'uCT', fs.cloudTop); set(p, 'uWind', fs.wind);
  };

  // 2. shadow map (sun ortho around player)
  let shadowM = null;
  if (fs.shadowCenter && fs.q.shadow) {
    const c = fs.shadowCenter; // cam-relative
    // sun view: look along -sun
    const z = sun, up0 = Math.abs(z[1]) > 0.95 ? [1, 0, 0] : [0, 1, 0];
    const x = nrm([up0[1] * z[2] - up0[2] * z[1], up0[2] * z[0] - up0[0] * z[2], up0[0] * z[1] - up0[1] * z[0]]);
    const y = [z[1] * x[2] - z[2] * x[1], z[2] * x[0] - z[0] * x[2], z[0] * x[1] - z[1] * x[0]];
    const lv = new Float64Array([x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0, 0, 0, 0, 1]);
    const lvT = M4.mul(lv, M4.trans([-c[0], -c[1], -c[2]]));
    const sr = fs.shadowR || 15; shadowM = M4.mul(M4.ortho(-sr, sr, -sr, sr, -120, 120), lvT);
    gl.bindFramebuffer(gl.FRAMEBUFFER, F.shadow); gl.viewport(0, 0, shadowSize, shadowSize);
    gl.enable(gl.DEPTH_TEST); gl.depthMask(true); gl.clear(gl.DEPTH_BUFFER_BIT);
    gl.useProgram(P.shadow.p); set(P.shadow, 'uVP', shadowM);
    gl.enable(gl.POLYGON_OFFSET_FILL); gl.polygonOffset(1.5, 3);
    const j = fs.jets[0];
    if (j && j.shadow) drawModel(P.shadow, j, true);
    gl.disable(gl.POLYGON_OFFSET_FILL);
  }

  // 3. mesh pass
  gl.bindFramebuffer(gl.FRAMEBUFFER, F.mesh); gl.viewport(0, 0, W, H);
  gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]);
  gl.depthMask(true); gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL);
  gl.clearBufferfv(gl.COLOR, 0, [0, 0, 0, 0]); gl.clearBufferfv(gl.COLOR, 1, [1e9, 0, 0, 0]); gl.clearBufferfi(gl.DEPTH_STENCIL, 0, 1, 0);
  drawTerrainPass(fs, VP, camW, shadowM, common);
  const pm = P.mesh; gl.useProgram(pm.p); common(pm);
  set(pm, 'uVP', VP); set(pm, 'uCam', camW);
  bindTex(pm, 'uShadow', T.shadow, 6); set(pm, 'uShadowM', shadowM || M4.ident()); set(pm, 'uShadowOn', shadowM ? 1 : 0);
  set(pm, 'uGlass', 0); set(pm, 'uMetal', 0);
  for (const j of fs.jets) { set(pm, 'uCloudSh', j.cloudSh != null ? j.cloudSh : 1); drawModel(pm, j, false, false); }
  set(pm, 'uShadowOn', 0);
  for (const j of (fs.props || [])) drawModel(pm, j, false, false);
  set(pm, 'uAlphaTest', 0); set(pm, 'uShadowOn', shadowM ? 1 : 0);
  // missiles
  set(pm, 'uTint', [1, 1, 1, 1]); set(pm, 'uSpecOn', 0); set(pm, 'uEmis', 0); set(pm, 'uShadowOn', 0); set(pm, 'uCloudSh', 1); set(pm, 'uMetal', 0.3); set(pm, 'uHeat', 0); set(pm, 'uClipOn', 0);
  bindTex(pm, 'uTex', R.missileTex, 7);
  gl.bindVertexArray(R.missileMesh.vao);
  for (const m of fs.missiles) { set(pm, 'uM', m.M); gl.drawElements(gl.TRIANGLES, R.missileMesh.count, gl.UNSIGNED_SHORT, 0); }
  // glass
  gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.NONE]);
  gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); gl.depthMask(false);
  set(pm, 'uGlass', 1); set(pm, 'uAlpha', 0.14); set(pm, 'uMetal', 0); set(pm, 'uShadowOn', shadowM ? 1 : 0);
  for (const j of fs.jets) { set(pm, 'uCloudSh', j.cloudSh != null ? j.cloudSh : 1); drawModel(pm, j, false, true); }
  gl.disable(gl.BLEND); gl.depthMask(true);
  gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]);

  // 4. clouds (low res) + temporal resolve
  gl.disable(gl.DEPTH_TEST);
  const cw = sizes.cw, ch = sizes.ch;
  const doClouds = fs.cloudFade == null || fs.cloudFade > 0.001;
  gl.bindFramebuffer(gl.FRAMEBUFFER, F.cloud); gl.viewport(0, 0, cw, ch);
  if (!doClouds) { gl.clearBufferfv(gl.COLOR, 0, [0, 0, 0, 1]); gl.clearBufferfv(gl.COLOR, 1, [1e9, 1e9, 0, 1]); }
  const pc = P.cloud; gl.useProgram(pc.p); common(pc);
  bindTex(pc, 'uDist', T.meshD, 5);
  set(pc, 'uInvVP', invVP); set(pc, 'uCam', camW); set(pc, 'uRes', [cw, ch]); set(pc, 'uFull', [W, H]);
  set(pc, 'uFrame', frame % 64); set(pc, 'uSteps', fs.q.steps); set(pc, 'uScale', cloudScale);
  if (doClouds) drawQuad();
  const src = (frame & 1) ? [F.ha, T.h0b, T.h1b] : [F.hb, T.h0a, T.h1a];
  const dstTex = (frame & 1) ? [T.h0a, T.h1a] : [T.h0b, T.h1b];
  gl.bindFramebuffer(gl.FRAMEBUFFER, src[0]);
  const pr = P.resolve; gl.useProgram(pr.p);
  bindTex(pr, 'uCur', T.c0, 0); bindTex(pr, 'uCurD', T.c1, 1); bindTex(pr, 'uHist', src[1], 2); bindTex(pr, 'uHistD', src[2], 3);
  const prevVP = R.prevVP || VP;
  set(pr, 'uPrevVP', prevVP); set(pr, 'uInvVP', invVP);
  const pp = R.prevCam || camW;
  set(pr, 'uDelta', [camW[0] - pp[0], camW[1] - pp[1], camW[2] - pp[2]]);
  const jump = Math.hypot(camW[0] - pp[0], camW[1] - pp[1], camW[2] - pp[2]) > 500;
  set(pr, 'uRes', [cw, ch]); set(pr, 'uReset', (R.histReset || jump) ? 1 : 0);
  drawQuad();
  R.histReset = false; R.prevVP = VP; R.prevCam = camW.slice();
  const cloudTex = dstTex[0], cloudD = dstTex[1];

  // 5. composite to HDR
  gl.bindFramebuffer(gl.FRAMEBUFFER, F.hdr); gl.viewport(0, 0, W, H);
  const pq = P.comp; gl.useProgram(pq.p); common(pq);
  bindTex(pq, 'uMeshC', T.meshC, 5); bindTex(pq, 'uMeshD', T.meshD, 6); bindTex(pq, 'uCloud', cloudTex, 7); bindTex(pq, 'uCloudD', cloudD, 8);
  bindTex(pq, 'uShadow', T.shadow, 9);
  set(pq, 'uInvVP', invVP); set(pq, 'uShadowM', shadowM || M4.ident()); set(pq, 'uShadowOn', shadowM ? 1 : 0);
  set(pq, 'uCam', camW); set(pq, 'uCamTrue', fs.camTrue); set(pq, 'uCRes', [cw, ch]); set(pq, 'uFull', [W, H]); if (T.cloudG) bindTex(pq, 'uCloudG', T.cloudG, 12); set(pq, 'uCamKm', fs.camKm || [0, 6360 + fs.camTrue[1] / 1000, 0]); { const hx = -fs.camTrue[0] / 1000, hz = -fs.camTrue[2] / 1000, hl = Math.hypot(hx, 6360, hz); set(pq, 'uHomeDir', fs.homeDir || [hx / hl, 6360 / hl, hz / hl]); set(pq, 'uHomeCov', Math.min(1, fs.cov * 0.7)); } { const bs = fs.bodies || [{ rel: fs.moonRel || [0, 384400, 0], R: 1737.4, type: 0 }]; const rel = new Float32Array(42), inf = new Float32Array(56);
    bs.slice(0, 14).forEach((b, i) => { rel.set(b.rel, i * 3); const c2 = b.rel[0] * b.rel[0] + b.rel[1] * b.rel[1] + b.rel[2] * b.rel[2] - b.R * b.R; inf.set([b.R, c2, b.type, 0], i * 4); });
    const L = n => gl.getUniformLocation(pq.p, n);
    gl.uniform3fv(L('uBRel'), rel); gl.uniform4fv(L('uBInfo'), inf); gl.uniform1i(L('uBN'), Math.min(14, bs.length));
    if (fs.mare) gl.uniform4fv(L('uMare'), fs.mare); if (fs.craters) gl.uniform4fv(L('uCrat'), fs.craters); if (fs.ringN) set(pq, 'uRingN', fs.ringN);
    set(pq, 'uPixA', fs.cam.fov / H); } set(pq, 'uGlobeMix', fs.globeMix || 0); set(pq, 'uCloudFade', fs.cloudFade == null ? 1 : fs.cloudFade); set(pq, 'uTime', fs.time % 100000);
  set(pq, 'uSunSize', fs.sunSize || 0.0047); set(pq, 'uCirrus', fs.cirrus != null ? fs.cirrus : 0.8);
  drawQuad();

  // 6. particles & ribbons (depth test against meshes)
  gl.enable(gl.DEPTH_TEST); gl.depthMask(false); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  const camR = M4.xf(M4.fromQT(cam.q), [1, 0, 0], 0), camU = M4.xf(M4.fromQT(cam.q), [0, 1, 0], 0);
  const drawSet = (prog, data, n) => {
    if (!n) return;
    gl.useProgram(prog.p); common(prog);
    bindTex(prog, 'uCloud', cloudTex, 5); bindTex(prog, 'uCloudD', cloudD, 6); bindTex(prog, 'uMeshD', T.meshD, 7);
    set(prog, 'uVP', VP); set(prog, 'uCamR', camR.slice(0, 3)); set(prog, 'uCamU', camU.slice(0, 3)); set(prog, 'uFull', [W, H]); set(prog, 'uCam', camW); set(prog, 'uTime', fs.time % 1000);
    gl.bindVertexArray(R.partVAO); gl.bindBuffer(gl.ARRAY_BUFFER, R.partBuf);
    gl.bufferData(gl.ARRAY_BUFFER, data.subarray(0, n * 12), gl.STREAM_DRAW);
    gl.drawArrays(gl.TRIANGLES, 0, n);
  };
  drawSet(P.ribbon, fs.ribbons, fs.ribbonCount);
  drawSet(P.part, fs.parts, fs.partCount);
  gl.disable(gl.BLEND); gl.depthMask(true); gl.disable(gl.DEPTH_TEST);

  // 7. bloom (quarter res)
  if (fs.q.bloom) {
    gl.useProgram(P.bloom.p); gl.viewport(0, 0, sizes.bw, sizes.bh);
    gl.bindFramebuffer(gl.FRAMEBUFFER, F.bl2); bindTex(P.bloom, 'uSrc', T.hdr, 0); set(P.bloom, 'uThresh', 6.0); set(P.bloom, 'uTexel', [1 / W, 1 / H]); drawQuad();
    gl.bindFramebuffer(gl.FRAMEBUFFER, F.bl1); bindTex(P.bloom, 'uSrc', T.bl2, 0); set(P.bloom, 'uDir', [1.25 / sizes.bw, 0]); set(P.bloom, 'uThresh', 0); drawQuad();
    gl.bindFramebuffer(gl.FRAMEBUFFER, F.bl2); bindTex(P.bloom, 'uSrc', T.bl1, 0); set(P.bloom, 'uDir', [0, 1.25 / sizes.bh]); set(P.bloom, 'uThresh', 0); drawQuad();
  }
  // 8. post (tonemap) into an 8-bit image, then FXAA to the screen
  gl.bindFramebuffer(gl.FRAMEBUFFER, F.ldr); gl.viewport(0, 0, W, H);
  const pp2 = P.post; gl.useProgram(pp2.p);
  bindTex(pp2, 'uHdr', T.hdr, 0); bindTex(pp2, 'uBloom', T.bl2, 1);
  const po = fs.post;
  set(pp2, 'uExpo', po.expo); set(pp2, 'uGloc', po.gloc); set(pp2, 'uRed', po.red); set(pp2, 'uFlash', po.flash); set(pp2, 'uTime', fs.time % 100); set(pp2, 'uFull', [W, H]); set(pp2, 'uBloomOn', fs.q.bloom ? 1 : 0);
  drawQuad();
  gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.useProgram(P.fxaa.p); bindTex(P.fxaa, 'uSrc', T.ldr, 0); set(P.fxaa, 'uRcp', [1 / W, 1 / H]); drawQuad();
  R.VP = VP;
  return VP;
};

function drawModel(prog, j, shadowPass, glassPass) {
  const model = j.model || R.model;
  if (!model) return;
  if (!shadowPass) { set(prog, 'uTint', j.tint || [1, 1, 1, 1]); set(prog, 'uHeat', j.heat || 0); set(prog, 'uVelDir', j.vdir || [0, 0, 1]); }
  set(prog, 'uClipOn', j.clip ? 1 : 0);
  if (j.clip) { set(prog, 'uClipMin', j.clip[0]); set(prog, 'uClipMax', j.clip[1]); }
  for (const n of model.nodes) {
    if (j.hide && j.hide(n.name)) continue;
    const local = j.partM ? j.partM(n) : n.base;
    const M = M4.mul(j.M, local);
    set(prog, 'uM', M); if (j.clip) set(prog, 'uL', local);
    for (const p of n.prims) {
      const mat = p.mat;
      if (!shadowPass) {
        if (!!mat.glass !== !!glassPass) continue;
        bindTex(prog, 'uTex', mat.tex, 7);
        if (mat.spec) { bindTex(prog, 'uSpecTex', mat.spec, 8); set(prog, 'uSpecOn', 1); } else { bindTex(prog, 'uSpecTex', model.white, 8); set(prog, 'uSpecOn', 0); }
        if (mat.nrm && !shadowPass) { bindTex(prog, 'uNrmTex', mat.nrm, 10); set(prog, 'uNrmOn', 1); } else set(prog, 'uNrmOn', 0);
        set(prog, 'uEmis', mat.emis || 0); set(prog, 'uSuit', mat.suit || 0); set(prog, 'uAlphaTest', mat.mask ? 1 : 0); set(prog, 'uMatColor', mat.color || [1, 1, 1, 1]);
      } else if (mat.glass) continue;
      gl.bindVertexArray(p.vao);
      gl.drawElements(gl.TRIANGLES, p.count, p.type, 0);
    }
  }
}

/* ================= TERRAIN & TREES ================= */
const TERRAIN = GEO + `
uniform sampler2D uHeight; uniform float uTile, uHRes;
uniform sampler2D uL1, uL2, uLake; uniform vec2 uLE; uniform float uHasReal;
float realFar(vec2 w){ vec2 u1=w/uLE.x+.5, u2=w/uLE.y+.5; float h2=textureLod(uL2,u2,0.).r; float h1=textureLod(uL1,u1,0.).r; vec2 e=min(u1,1.-u1); float k=smoothstep(.0,.04,min(e.x,e.y)); return mix(h2,h1,k); }

float hTex(ivec2 i){ int n=int(uHRes); i=((i%n)+n)%n; return texelFetch(uHeight,i,0).r; }
float terrainH(vec2 w){ vec2 t=w/uTile*uHRes-.5; vec2 f=fract(t); ivec2 i=ivec2(floor(t));
  return mix(mix(hTex(i),hTex(i+ivec2(1,0)),f.x),mix(hTex(i+ivec2(0,1)),hTex(i+ivec2(1,1)),f.x),f.y); }
uniform float uFlat;
float flatH(vec2 w){ return mix(-40., 2., smoothstep(-11400., -11000., w.x)); }   // white floor, open sea to the west
float finalH(vec2 t, vec2 w){
  if(uFlat>.5) return flatH(w);
  float h=terrainH(t);
  if(uHasReal>.5){ vec2 u2=w/uLE.y+.5; if(u2.x>0.&&u2.x<1.&&u2.y>0.&&u2.y<1.){ float f=smoothstep(26500.,31500.,max(abs(w.x),abs(w.y))); return f>0. ? mix(h,realFar(w),f) : h; } }
  if(uHasGeo<.5) return h;
  // tile heights with the tile's own built-in sea strip swapped for a half-tile-shifted copy
  float x=fract(t.x/uTile);
  float wB=smoothstep(.49,.53,x)*(1.-smoothstep(.96,1.,x));
  float hL=mix(h, terrainH(t+vec2(uTile*.5,0.)), wB);
  float land=landAt(w);
  float sea=-14.-60.*clamp((.5-land)*2.,0.,1.);
  float hl=mix(sea, max(hL*clamp((land-.5)*3.,0.,1.), 1.5+3.*clamp((land-.5)*2.,0.,1.)), smoothstep(.38,.62,land));
  float f=smoothstep(14000.,22000.,length(w));
  return mix(h,hl,f);
}
vec3 terrainNe(vec2 w, float e){ float hl=terrainH(w-vec2(e,0.)), hr=terrainH(w+vec2(e,0.)), hd=terrainH(w-vec2(0.,e)), hu=terrainH(w+vec2(0.,e)); return normalize(vec3(hl-hr, 2.*e, hd-hu)); }
vec3 terrainN(vec2 w){ float e=uTile/uHRes; float hl=terrainH(w-vec2(e,0.)), hr=terrainH(w+vec2(e,0.)), hd=terrainH(w-vec2(0.,e)), hu=terrainH(w+vec2(0.,e)); return normalize(vec3(hl-hr, 2.*e, hd-hu)); }
uint hashu(uint x){ x^=x>>16; x*=0x7feb352dU; x^=x>>15; x*=0x846ca68bU; x^=x>>16; return x; }
float h2(ivec2 c){ uint a=(uint(c.x)*1597334677U) ^ (uint(c.y)*3812015801U); return float(hashu(a)&0xffffffU)/16777216.; }
float vnoiseP(vec2 p, int per){ ivec2 i=ivec2(floor(p)); vec2 f=fract(p); f=f*f*(3.-2.*f);
  ivec2 a0=((i%per)+per)%per, a1=(((i+ivec2(1,0))%per)+per)%per, a2=(((i+ivec2(0,1))%per)+per)%per, a3=(((i+ivec2(1,1))%per)+per)%per;
  return mix(mix(h2(a0),h2(a1),f.x),mix(h2(a2),h2(a3),f.x),f.y); }
float forestMask(vec2 w){ float n=vnoiseP(w/1024., int(uTile/1024.))*.65+vnoiseP(w/256., int(uTile/256.))*.35; return smoothstep(.40,.58,n); }
float airfieldClear(vec2 w){ vec2 a=abs(mod(w+uTile*.5,uTile)-uTile*.5); return 1.-(1.-smoothstep(450.,800.,a.x))*(1.-smoothstep(2200.,2700.,a.y)); }
float treeDensity(vec2 w, float h, float ny){ return forestMask(w)*smoothstep(1950.,1650.,h)*smoothstep(5.,18.,h)*smoothstep(.72,.86,ny)*airfieldClear(w); }
`;
const FS_HEIGHT = HDR + `
uniform float uTile, uCoast; in vec2 vUv; out vec4 o;
vec3 h33(vec3 p){ p=fract(p*vec3(.1031,.1030,.0973)); p+=dot(p,p.yxz+33.33); return fract((p.xxy+p.yxx)*p.zyx); }
vec3 grad(vec3 c,float per){ vec3 m=vec3(mod(c.xy,per),c.z); return normalize(h33(m+.17)*2.-1.); }
float perlin(vec3 p, float per){
  vec3 i=floor(p), f=fract(p), u=f*f*f*(f*(f*6.-15.)+10.);
  float n000=dot(grad(i,per),f), n100=dot(grad(i+vec3(1,0,0),per),f-vec3(1,0,0));
  float n010=dot(grad(i+vec3(0,1,0),per),f-vec3(0,1,0)), n110=dot(grad(i+vec3(1,1,0),per),f-vec3(1,1,0));
  float n001=dot(grad(i+vec3(0,0,1),per),f-vec3(0,0,1)), n101=dot(grad(i+vec3(1,0,1),per),f-vec3(1,0,1));
  float n011=dot(grad(i+vec3(0,1,1),per),f-vec3(0,1,1)), n111=dot(grad(i+vec3(1,1,1),per),f-vec3(1,1,1));
  return mix(mix(mix(n000,n100,u.x),mix(n010,n110,u.x),u.y),mix(mix(n001,n101,u.x),mix(n011,n111,u.x),u.y),u.z);
}
void main(){
  vec2 p=vUv;
  vec2 q=p+.03*vec2(perlin(vec3(p*6.,.3),6.), perlin(vec3(p*6.,7.7),6.));
  float base=0., a=.5, fr=3.;
  for(int i=0;i<5;i++){ base+=a*perlin(vec3(q*fr,1.3),fr); a*=.5; fr*=2.; }
  float r=0., wt=1., amp=.56; fr=8.;
  for(int i=0;i<8;i++){ float n=1.-abs(perlin(vec3(q*fr,2.7+float(i)*1.7),fr)); n*=n; r+=n*amp*wt; wt=clamp(n*1.7,0.,1.); amp*=.47; fr*=2.; }
  float mask=smoothstep(-.15,.3, perlin(vec3(p*2.,4.1),2.)*.8+perlin(vec3(p*4.,5.3),4.)*.4);
  float h=200.+base*450.+mask*(r*r*3300.+r*450.);
  vec2 d=abs(fract(p+.5)-.5)*uTile;
  float dd=length(d*vec2(1.,.5));
  float f=smoothstep(2400.,9500.,dd);
  float hl=mix(35., max(h,40.), f);
  float wig=perlin(vec3(p.y*5.,.5,9.1),5.)*.022+perlin(vec3(p.y*13.,.5,3.3),13.)*.008+perlin(vec3(p.y*31.,.5,6.1),31.)*.003;
  float wig2=perlin(vec3(p.y*4.,.5,5.7),4.)*.03+perlin(vec3(p.y*17.,.5,2.2),17.)*.006;
  float px=1.-p.x;
  float sd=min(px-(.078+wig), (.43+wig2)-px)*uTile;
  float cliff=sat(perlin(vec3(p.y*6.,.5,1.9),6.)*1.6+.25);
  float landF=smoothstep(0., mix(5000.,1100.,cliff), -sd);
  float dune=perlin(vec3(p*55.,7.),55.)*2.5+perlin(vec3(p*140.,3.),140.)*1.;
  float beach=.4+max(-sd,0.)*.011+dune*sat(-sd/250.);
  float hc=mix(beach, hl, landF);
  float sea=-(min(max(sd,0.),220.)*.028+max(sd-220.,0.)*.011); sea=max(sea,-120.);
  h=mix(hc, sea, smoothstep(-25.,25.,sd));
  if(uCoast<.5) h=hl+180.;
  o=vec4(h,0,0,1);
}`;
const VS_TERR = `#version 300 es
precision highp float;
layout(location=0) in vec2 aG;
uniform mat4 uVP; uniform vec2 uCRel, uCTex, uCWorld; uniform float uCamY;
` + TERRAIN + `
out vec3 vW; out vec2 vT; out vec2 vWo;
void main(){ vec2 t=uCTex+aG; vec2 wo=uCWorld+aG; float h=finalH(t,wo); vT=t; vWo=wo; vec2 rx=uCRel+aG; vW=vec3(rx.x, h-uCamY-dot(rx,rx)/12742000., rx.y); gl_Position=uVP*vec4(vW,1.); }`;
const FS_TERR = HDR + ATMO + SKYCOMMON + CLOUD + TERRAIN + `
uniform sampler2D uConcrete; uniform sampler2DShadow uShadow; uniform mat4 uShadowM; uniform float uShadowOn; uniform vec3 uCam; uniform float uGlobeMix, uTerrFade;
uniform vec4 uCity[8]; uniform int uCityN; uniform sampler2D uCityMap; uniform vec3 uCM; uniform float uHasCM;
uniform vec4 uScorch[4]; uniform int uScorchN;
uniform int uAir; uniform vec4 uRwy[3]; uniform vec4 uApr[4]; uniform sampler2D uLakeHi;
in vec3 vW; in vec2 vT; in vec2 vWo;
layout(location=0) out vec4 oC; layout(location=1) out vec4 oD;
float hs(vec2 p){ return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453); }
float vn(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f); return mix(mix(hs(i),hs(i+vec2(1,0)),f.x),mix(hs(i+vec2(0,1)),hs(i+vec2(1,1)),f.x),f.y); }
float gFp=1.;
float fbm(vec2 p, float sc){ float s=0.,a=.5,n=0.; for(int i=0;i<5;i++){ float fade=sat(2.-4.*gFp*exp2(float(i))/sc); if(fade<=0.){ s+=a*.5; n+=a; a*=.5; continue; } s+=a*vn(p)*fade+a*.5*(1.-fade); n+=a; a*=.5; p=p*2.03+vec2(1.7,9.2); } return s/n; }
float shadowPCF(vec3 w, vec3 n){
  if(uShadowOn<.5) return 1.;
  vec4 s=uShadowM*vec4(w+n*.05,1.); vec3 c=s.xyz/s.w*.5+.5;
  if(any(lessThan(c.xy,vec2(0.)))||any(greaterThan(c.xy,vec2(1.)))||c.z>1.) return 1.;
  float r=0.; vec2 px=vec2(1./2048.);
  for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++) r+=texture(uShadow, vec3(c.xy+vec2(x,y)*px*2., c.z-.002));
  return r/9.;
}
// generic runway paint in runway coordinates (a.x across, a.y along, 0 = centre), half-length L
vec3 rwyPaint(vec2 a, float L, vec3 c, float d, inout float spec){
  float ax=abs(a.x), al=abs(a.y);
  vec3 conc=texture(uConcrete, a/9.).rgb*vec3(.62,.62,.64);
  if(ax<160.&&al<L+260.) c=mix(c, c*vec3(1.05,1.1,.95)*(.9+.2*vn(a/4.)), .5);   // mown strips
  // parallel taxiway on the right-hand side
  if(abs(a.x-190.)<11.5&&al<L*.92){ c=conc; spec=.2; if(abs(a.x-190.)<.25) c=mix(c,vec3(.75,.6,.1),.9); }
  for(int k=-2;k<=2;k++){ float zc=float(k)*L*.42; if(abs(a.y-zc)<11.5&&a.x>24.&&a.x<190.){ c=conc; spec=.2; if(abs(a.y-zc)<.25) c=mix(c,vec3(.75,.6,.1),.9);} }
  if(ax<30.&&al<L+60.){
    c=vec3(.095,.095,.10)*(.85+.3*vn(a*1.3)); spec=.15;
    float m=0.;
    if(al<L){
      float e=L-al;
      if(ax<.45&&fract(a.y/50.)<.6&&e>60.) m=1.;
      if(abs(ax-22.5)<.45) m=1.;
      if(e>6.&&e<48.&&ax>2.&&ax<20.&&fract(ax/3.6)<.5) m=1.;
      if(e>150.&&e<200.&&ax>4.&&ax<10.&&fract(a.y/12.)<.7) m=1.;
      if(e>300.&&e<360.&&ax>6.&&ax<11.) m=1.;
      c*=1.-.35*smoothstep(800.,450.,e)*smoothstep(1.,4.,ax)*smoothstep(10.,4.,ax)*vn(a*vec2(4.,.2));
    }
    m*=1.-smoothstep(1500.,5000.,d);
    c=mix(c, vec3(.82), m);
  }
  return c;
}
vec3 airfield(vec2 a, vec3 base, float d, inout float spec){
  // a: local metres around the airfield centre (x east, y=z south)
  float ax=abs(a.x), az=abs(a.y);
  vec3 conc=texture(uConcrete, a/9.).rgb*vec3(.62,.62,.64);
  vec3 asph=vec3(.095,.095,.10)*(.85+.3*vn(a*1.3));
  vec3 c=base;
  // mown grass strips
  if(ax<500.&&az<2400.&&uFlat<.5) c=mix(c, c*vec3(1.15,1.2,1.05), .5+.5*step(.5,fract(a.y/40.)));
  bool paved=false;
  // runway 45 m x 3000 m
  if(ax<23.&&az<1560.){
    paved=true; c=asph*(.9+.25*texture(uConcrete,a/14.).r);
    float m=0.;
    if(ax<.45&&fract(a.y/50.)<.55&&az<1380.) m=1.;
    if(ax>21.2&&ax<22.1) m=1.;
    if(az>1450.&&az<1490.&&fract((a.x+1.)/3.4)<.55&&ax<19.) m=1.;
    if(az>1100.&&az<1160.&&ax>6.&&ax<10.) m=1.;
    if(az>1240.&&az<1290.&&ax>4.&&ax<11.&&fract(a.y/10.)<.6) m=1.;
    // tyre marks near touchdown zones
    float tm=smoothstep(1500.,1150.,az)*smoothstep(900.,1150.,az)*smoothstep(6.,1.,abs(ax-3.))*.5;
    c*=1.-tm*vn(a*vec2(4.,.2));
    c=mix(c, vec3(.82), m);
  }
  // parallel taxiway + connectors + apron
  float tw=abs(a.x-140.);
  if(tw<11.&&az<1500.){ paved=true; c=conc; if(abs(a.x-140.)<.25) c=mix(c,vec3(.75,.6,.1),.9); }
  for(int k=-2;k<=2;k++){ float zc=float(k)*700.; if(abs(a.y-zc)<11.&&a.x>23.&&a.x<140.){ paved=true; c=conc; if(abs(a.y-zc)<.25) c=mix(c,vec3(.75,.6,.1),.9);} }
  if(a.x>151.&&a.x<420.&&a.y>-260.&&a.y<260.){ paved=true; c=conc; if(fract(a.y/45.)<.012&&a.x>170.) c=mix(c,vec3(.75,.6,.1),.8); }
  if(paved) spec=.25;
  return c;
}
float ridged(vec2 p, float sc){ float s=0.,a=.5; for(int i=0;i<4;i++){ float fade=sat(2.-4.*gFp*exp2(float(i))/sc); s+=a*(1.-abs(vn(p)*2.-1.))*fade; a*=.5; p=p*2.1+vec2(3.1,1.7);} return s; }
void main(){
  if(uTerrFade>0.&&fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))))<uTerrFade) discard;
  vec3 wp=vW+uCam; wp.y+=dot(vW.xz,vW.xz)/12742000.; float h=wp.y; float d=length(vW);
  if(h<-2.) discard; // hidden under the opaque sea surface; avoids depth fighting from altitude
  gFp=max(length(fwidth(vT)), d*.0004);
  vec3 N0=terrainNe(vT, max(uTile/uHRes, gFp*2.));
  float ny0=N0.y;
  // material masks first (from the macro normal)
  float n1=fbm(vT/55.,55.), n2=fbm(vT/6.,6.), n3=fbm(vT/420.,420.), nM=fbm(vT/2600.,2600.);
  float rockW=smoothstep(.84,.70,ny0+(n1-.5)*.12)*(1.-smoothstep(4000.,30000.,length(vW))*.5);
  float alpine=smoothstep(1600.,2250.,h+(n1-.5)*380.);
  float sl=2650.+(n1-.5)*420.+(n3-.5)*520.+(nM-.5)*300.;
  float snowW=smoothstep(sl-140.,sl+180.,h)*smoothstep(.48,.72,ny0+(n2-.5)*.12);
  // detail normals: grass micro relief + strong rock relief
  float dn=sat(1.-d/900.);
  vec3 N=N0; float r0=.5;
  if(dn>0.&&rockW<.99){ float e=.7; float g0=fbm(vT/3.,3.), gx=fbm((vT+vec2(e,0.))/3.,3.), gz=fbm((vT+vec2(0.,e))/3.,3.); N+=vec3(g0-gx,0.,g0-gz)*1.1*dn*(1.-rockW); }
  if(rockW>.01&&d<6000.){ r0=ridged(vT/14.,14.); float rx=ridged((vT+vec2(2.,0.))/14.,14.), rz=ridged((vT+vec2(0.,2.))/14.,14.); N+=vec3(r0-rx,0.,r0-rz)*2.6*sat(1.-d/5000.)*rockW; }
  else if(rockW>.01) r0=.5;
  N=normalize(N);
  float ny=N.y;
  // palette (linear albedo, measured-ish values for natural surfaces)
  vec3 meadowA=vec3(.075,.095,.038), meadowB=vec3(.135,.140,.062), dryG=vec3(.20,.175,.10);
  vec3 grass=mix(meadowA,meadowB,n1);
  grass=mix(grass,dryG,smoothstep(.5,.85,n3)*.55+alpine*.3);
  grass=mix(grass,grass*vec3(1.08,1.,.85),nM);
  float clump= d<500. ? fbm(vT*1.3,.77) : .5;
  grass*=.72+.5*n2*(.6+.4*clump);
  vec3 soil=vec3(.16,.13,.095)*(.75+.5*n2);
  float strata=fbm(vec2(vT.x*.015+vT.y*.015, h/6.),66.);
  vec3 rockA=vec3(.19,.18,.17), rockB=vec3(.38,.36,.33);
  vec3 rock=mix(rockA,rockB,sat(strata*.8+n1*.4))*(.7+.55*r0)*(.85+.3*n2);
  vec3 scree=vec3(.30,.29,.27)*(.75+.5*fbm(vT*.7,1.43));
  vec3 snow=vec3(.86,.88,.92)*(.94+.08*n2);
  float tree=treeDensity(vT,h,ny0);
  float farS=smoothstep(3000.,25000.,d);
  vec3 col=mix(grass, mix(soil,scree,.6), alpine*.7);
  col=mix(col, vec3(.045,.052,.028)*(.8+.4*n2), tree*.85);
  col=mix(col, vec3(.028,.042,.022), tree*smoothstep(400.,2400.,d)*.9);
  col=mix(col, mix(scree,rock,smoothstep(.75,.6,ny0)), rockW);
  col=mix(col, snow, snowW);
  // farmland patchwork on gentle lowland slopes
  { float farmW=smoothstep(1000.,780.,h+(n3-.5)*200.)*smoothstep(.955,.985,ny0)*(1.-tree)*smoothstep(.3,.5,n3+.15)*(1.-rockW)*smoothstep(6.,20.,h);
    if(farmW>.01){
      vec2 fr=mat2(.94,.34,-.34,.94)*vWo; vec2 fq=fr/vec2(230.,150.)+(vec2(vn(vWo/420.),vn(vWo/420.+7.3))-.5)*.35;
      vec2 cl=floor(fq), ff=fract(fq); float hh=hs(cl+3.1), h2v=hs(cl+9.7);
      vec3 fc = hh<.38 ? mix(vec3(.075,.105,.035),vec3(.11,.13,.05),h2v) : hh<.58 ? mix(vec3(.19,.16,.07),vec3(.24,.20,.09),h2v) : hh<.74 ? mix(vec3(.10,.075,.05),vec3(.14,.11,.07),h2v) : vec3(.085,.115,.04);
      float rows=.9+.1*sin(dot(fr,vec2(.0,1.))*(hh<.58?1.4:.8));
      float aa=clamp(gFp/120.,0.,1.); float edge=mix(smoothstep(.0,.025,min(min(ff.x,1.-ff.x),min(ff.y,1.-ff.y))),1.,aa);
      col=mix(col, fc*(.85+.3*n2)*mix(1.,rows,1.-aa)*mix(.7,1.,edge), farmW);
    } }
  // OpenStreetMap layer (Zurich): real streets, parks, rivers and built-up land use
  float osmW=0., inCM=0.;
  if(uHasCM>.5){ vec2 cu=(vWo-uCM.xy)/uCM.z+.5; if(cu.x>0.&&cu.x<1.&&cu.y>0.&&cu.y<1.){ inCM=1.; vec4 m=texture(uCityMap,cu);
    if(m.a>.3){
      float built=step(max(m.r,max(m.g,m.b)),.2)*smoothstep(.3,.7,m.a);
      vec3 urbanC=mix(vec3(.15,.145,.14),vec3(.25,.15,.11),step(.55,vn(vWo/22.)))*(.8+.35*n2);
      col=mix(col, urbanC, built*.92);
      col=mix(col, (m.g>.75 ? vec3(.075,.11,.04) : vec3(.035,.05,.025))*(.8+.4*n2), smoothstep(.3,.5,m.g)*(1.-step(.3,m.r)));
      float rd=smoothstep(.25,.45,m.r);
      vec3 rc= m.r>.9 ? vec3(.10,.10,.105) : m.r<.6 ? vec3(.19,.16,.14) : vec3(.13,.13,.135);
      col=mix(col, rc*(.9+.2*vn(vWo*.5)), rd);
      osmW=smoothstep(.4,.6,m.b)*(1.-rd);
    } } }
  // towns and cities
  if(inCM<.5) { float urb=0., core=0.;
    for(int i=0;i<8;i++){ if(i>=uCityN) break; vec4 c=uCity[i]; float dd=length(vWo-c.xy); float u=smoothstep(c.z,c.z*.55,dd+(vn(vWo/900.+c.w)-.5)*c.z*.35); urb=max(urb,u); core=max(core,smoothstep(c.z*.35,0.,dd)); }
    if(urb>.01){
      vec2 gq=mod(vWo,90.); float aa=clamp(gFp/30.,0.,1.);
      float st=mix(1.-smoothstep(10.,13.,min(gq.x,gq.y)),.18,aa);
      float lot=hs(floor(vWo/90.)+.7);
      vec3 roof=mix(mix(vec3(.17,.16,.155),vec3(.26,.15,.11),step(.55,lot)*(1.-core)),vec3(.22,.22,.23),core*.7)*(.8+.4*n2);
      float park=smoothstep(.62,.72,vn(vWo/650.+3.))*(1.-core);
      vec3 uc=mix(roof,vec3(.09,.09,.095),st);
      uc=mix(uc, vec3(.06,.09,.035)*(.8+.4*n2), park*.85);
      col=mix(col, uc, urb*(1.-tree*.6)*(1.-snowW));
    } }
  // nuclear scorching: blackened ground zero, burnt brown out to the edge of the thermal pulse
  for(int i=0;i<4;i++){ if(i>=uScorchN) break; vec4 sc=uScorch[i]; float dd=length(vWo-sc.xy)+(vn(vWo/300.)-.5)*500.;
    col=mix(col, vec3(.13,.09,.05)*(.7+.5*n2), smoothstep(sc.z, sc.z*.55, dd)*.75);
    col=mix(col, vec3(.018,.016,.014)*(.8+.4*n2), smoothstep(sc.z*.62, sc.z*.25, dd)*.92); }
  // beach sand / wet sand / sea floor
  float sandW=smoothstep(6.+n1*4.,2.5,h)*smoothstep(.8,.9,ny0);
  vec3 sand=vec3(.42,.37,.27)*(.85+.25*n2)*(.9+.15*fbm(vT*2.3,.43));
  col=mix(col, sand, sandW);
  col=mix(col, sand*.55, smoothstep(1.,.15,h));
  float lum=dot(col,vec3(.3,.59,.11)); col=mix(vec3(lum),col,.82);
  if(uHasGeo>.5){ float gf=smoothstep(36000.,57000.,length(vW.xz)); if(gf>0.) col=mix(col, texture(uEarth, geoUVflat(vWo)).rgb, gf); }
  float spec=snowW*.35;
  if(uFlat>.5){ col=vec3(.80); spec=.03; }   // white floor; the runway and aprons are painted on top below
  vec2 a=mod(vT+uTile*.5,uTile)-uTile*.5;
  if(uAir==1){
    for(int k=0;k<4;k++){ vec4 ap=uApr[k]; vec2 q=abs(vWo-ap.xy); if(q.x<ap.z&&q.y<ap.w){ col=texture(uConcrete, vWo/9.).rgb*vec3(.6,.6,.62)*(.9+.15*vn(vWo/30.)); spec=.2; if(fract(vWo.x/48.)<.006||fract(vWo.y/60.)<.005) col=mix(col,vec3(.7,.58,.15),.7); } }
    for(int k=0;k<3;k++){ vec4 rw=uRwy[k]; vec2 u=vec2(sin(rw.z),cos(rw.z)); vec2 p=vWo-rw.xy; vec2 a=vec2(dot(p,vec2(u.y,-u.x)), dot(p,u)); if(abs(a.x)<220.&&abs(a.y)<rw.w+300.) col=rwyPaint(a, rw.w, col, d, spec); }
  } else if(abs(a.x)<600.&&abs(a.y)<2500.&&(uFlat<.5||max(abs(vT.x),abs(vT.y))<uTile*.5)) col=airfield(a, col, d, spec);   // white floor: only the one airfield at the start
  vec2 TL=tLight(wp);
  vec3 sc=sunColorAt(h);
  float sh=min(min(shadowPCF(vW,N), cloudShadow(wp)), TL.x);
  vec3 V=normalize(-vW);
  float ndl=max(dot(N,uSunDir),0.);
  vec3 Hh=normalize(V+uSunDir);
  float ao=mix(1.,TL.y,.85)*(.8+.2*sat(r0*1.5+(1.-rockW)));
  vec3 lit=col*(sc*ndl*sh/PI + skyIrr()*(.5+.5*N.y)*ao) + sc*sh*ndl*pow(max(dot(N,Hh),0.),60.)*spec*.5;
  if(uHasReal>.5||osmW>.5){ vec4 lk= uHasReal<.5 ? vec4(0.) : max(abs(vWo.x),abs(vWo.y))<32000. ? texture(uLakeHi, vWo/65536.+.5) : texture(uLake, vWo/uLE.x+.5); float lv=300.+lk.g*255.; if((lk.r>.5 && h<lv+1.2) || osmW>.5){
    vec3 Nw=normalize(vec3((vn(vWo*.11)-.5)*.05,1.,(vn(vWo*.11+5.7)-.5)*.05));
    float F=.02+.98*pow(1.-max(dot(Nw,V),0.),5.);
    vec3 Rr=reflect(-V,Nw);
    vec3 skyR=skyIrr()/PI*(1.1+.4*sat(Rr.y));
    vec3 body=vec3(.012,.03,.032)*(sc*max(uSunDir.y,0.)/PI+skyIrr()*.5);
    lit=mix(body,skyR,F)+sc*sh*pow(max(dot(Rr,uSunDir),0.),500.)*25.;
    lit=mix(lit, col*0.5*(sc*ndl/PI+skyIrr()), smoothstep(lv-.2,lv+1.2,h)*0.); } }
  lit=fogApply(lit, -V, d, uCam.y);
  oC=vec4(lit,1.); oD=vec4(d,0,0,1);
}`;
// ---- buildings: instanced boxes (x, z, width, height) + (base y, depth, yaw, seed), positions relative to uOrig ----
const VS_BLD = `#version 300 es
precision highp float;
layout(location=0) in vec3 aP; layout(location=1) in vec3 aN; layout(location=2) in vec4 aA; layout(location=3) in vec4 aB;
uniform mat4 uVP; uniform vec3 uOrig;
out vec3 vW; out vec3 vN; out vec3 vL; out float vSeed; out vec3 vSz;
void main(){
  float c=cos(aB.z), s=sin(aB.z);
  vec3 sz=vec3(aA.z, aA.w, aB.y);
  vec3 lp=aP*sz;
  if(aP.y>1.5) lp.y = sz.y + (aB.w>=5000. ? min(sz.x,sz.z)*.48 : 0.);   // old-town buildings get a pitched roof
  vL=lp; vSz=sz;
  vec3 p=vec3(c*lp.x+s*lp.z, lp.y, -s*lp.x+c*lp.z);
  vN=vec3(c*aN.x+s*aN.z, aN.y, -s*aN.x+c*aN.z);
  vW=vec3(aA.x, aB.x, aA.y)+uOrig+p; vW.y-=dot(vW.xz,vW.xz)/12742000.;
  vSeed=aB.w;
  gl_Position=uVP*vec4(vW,1.);
}`;
const FS_BLD = HDR + ATMO + SKYCOMMON + CLOUD + `
uniform vec3 uCam;
in vec3 vW; in vec3 vN; in vec3 vL; in float vSeed; in vec3 vSz;
layout(location=0) out vec4 oC; layout(location=1) out vec4 oD;
float hb(float n){ return fract(sin(n*91.7)*43758.5453); }
void main(){
  vec3 N=normalize(vN); float d=length(vW);
  vec3 wp=vW+uCam;
  float k=hb(vSeed);
  bool old=vSeed>=5000.;
  vec3 wall = old ? (k<.2 ? vec3(.62,.56,.44) : k<.4 ? vec3(.60,.52,.40) : k<.55 ? vec3(.58,.46,.42) : k<.7 ? vec3(.50,.52,.48) : k<.85 ? vec3(.64,.60,.54) : vec3(.52,.47,.40))
    : (k<.3 ? vec3(.42,.40,.36) : k<.55 ? vec3(.30,.29,.28) : k<.75 ? vec3(.46,.38,.30) : vec3(.20,.24,.27));
  vec3 col=wall;
  bool roof = vL.y>vSz.y+.02 || N.y>.5;
  if(old && roof) col=vec3(.36,.15,.10)*(.85+.3*hb(vSeed+5.))*(.9+.1*step(.5,fract(vL.y*1.6)));
  else if(N.y>.5) col = vSz.y>40. ? vec3(.18,.18,.19) : (hb(vSeed+3.)<.6 ? vec3(.28,.14,.10) : vec3(.20,.20,.20));
  else if(abs(N.x)>.5 && vL.y>vSz.y-.02 && old) col=wall;
  else {
    // windows: floors every 3.2 m, bays every 2.8 m, faded with distance
    float fl=fract(vL.y/3.2), bay=fract((abs(N.x)>.5?vL.z:vL.x)/2.8);
    float win=step(.28,fl)*step(fl,.82)*step(.18,bay)*step(bay,.82);
    float fw=fwidth(vL.y/3.2); win=mix(win,.35,clamp(fw*2.,0.,1.));
    vec3 glass = k>.75 ? vec3(.05,.08,.10) : vec3(.04,.045,.05);
    col=mix(col, glass, win*(vL.y>1.?1.:0.)*.85);
  }
  col*= .82+.18*clamp(vL.y/6.,0.,1.);
  vec3 sc=sunColorAt(wp.y);
  float ndl=max(dot(N,uSunDir),0.);
  float sh=cloudShadow(wp);
  vec3 lit=col*(sc*ndl*sh/PI + skyIrr()*(.55+.45*N.y)*.8);
  lit=fogApply(lit, normalize(vW), d, uCam.y);
  oC=vec4(lit,1.); oD=vec4(d,0,0,1);
}`;
const VS_IMP = `#version 300 es
precision highp float;
layout(location=0) in vec2 aC; layout(location=1) in vec4 aI; layout(location=2) in vec2 aJ;
uniform mat4 uVP; uniform vec3 uOrig; uniform vec3 uAsp;
out vec2 vUv; out vec3 vW; out float vSeed; out vec3 vR; out vec3 vU; out vec3 vTo;
void main(){
  vec3 base=aI.xyz+uOrig; float Hh=aI.w; int ty=int(aJ.x+.5);
  float asp= ty==0?uAsp.x:(ty==1?uAsp.y:uAsp.z);
  vec3 toC=-base; float L=length(toC);
  vec2 hz=normalize(toC.xz+vec2(1e-4)); vec3 right=vec3(hz.y,0.,-hz.x);
  float el=clamp(toC.y/max(L,1.),-1.,1.);
  float tilt=clamp(el,0.,.9)*.85;
  vec3 up=normalize(vec3(0,1,0)*cos(tilt)+vec3(hz.x,0.,hz.y)*sin(tilt));
  vec3 w=base+right*aC.x*asp*Hh*.5+up*aC.y*Hh;
  vUv=vec2((float(ty)+(aC.x*.5+.5))/3., aC.y);
  vW=w; vSeed=aJ.y; vR=right; vU=up; vTo=toC/max(L,1.);
  gl_Position=uVP*vec4(w,1.);
}`;
const FS_IMP = HDR + ATMO + SKYCOMMON + CLOUD + `
uniform sampler2D uAtlas; uniform vec3 uCam; uniform float uNear;
in vec2 vUv; in vec3 vW; in float vSeed; in vec3 vR; in vec3 vU; in vec3 vTo;
layout(location=0) out vec4 oC; layout(location=1) out vec4 oD;
float ign(vec2 p){ return fract(52.9829189*fract(dot(p,vec2(.06711056,.00583715)))); }
void main(){
  vec4 t=texture(uAtlas,vUv,-.5);
  if(t.a<.16) discard;
  float d=length(vW);
  float fade=smoothstep(uNear, uNear+40., d);
  if(ign(gl_FragCoord.xy)>fade) discard;
  float u=fract(vUv.x*3.)-.5;
  vec3 N=normalize(vR*u*1.5+vTo*.7+vU*.35);
  vec3 wp=vW+uCam;
  vec3 sc=sunColorAt(wp.y);
  vec2 TL=tLight(wp);
  float sh=TL.x;
  float ndl=sat(dot(N,uSunDir)*.6+.4);
  vec3 col=t.rgb*vec3(.42,.5,.38)*(sc*ndl*sh/PI*1.1+skyIrr()*.9*TL.y)*(.85+.25*vSeed);
  col=fogApply(col, normalize(vW), d, uCam.y);
  oC=vec4(col,1.); oD=vec4(d,0,0,1);
}`;
const VS_BAKE = `#version 300 es
layout(location=0) in vec3 aPos; layout(location=1) in vec3 aNrm; layout(location=2) in vec2 aUv;
uniform mat4 uVP; out vec3 vN; out vec2 vUv; out float vY;
void main(){ vN=aNrm; vUv=aUv; vY=aPos.y; gl_Position=uVP*vec4(aPos,1.); }`;
const FS_BAKE = `#version 300 es
precision highp float; uniform sampler2D uTex; uniform float uMask;
in vec3 vN; in vec2 vUv; in float vY; out vec4 o;
void main(){ vec4 t=texture(uTex,vUv); if(uMask>.5&&t.a<.5) discard; vec3 n=normalize(vN);
  float l=.55+.3*abs(n.y)+.15*abs(n.z); l*=.65+.35*vY; o=vec4(t.rgb*l,1.); }`;

const FS_TLIGHT = HDR + TERRAIN + `
uniform vec3 uSunDir; in vec2 vUv; out vec4 o;
void main(){
  vec2 w=vUv*uTile;
  float h0=terrainH(w)+3.;
  vec2 sd=normalize(uSunDir.xz+vec2(1e-6)); float tanS=uSunDir.y/max(length(uSunDir.xz),1e-4);
  float vis=1., dist=0., st=uTile/uHRes;
  for(int i=0;i<72;i++){ dist+=st; st*=1.07; float h=terrainH(w+sd*dist); float need=h0+dist*tanS; vis=min(vis, sat(1.+(need-h)/(dist*.025+6.))); if(dist>14000.) break; }
  float ao=0.;
  for(int k=0;k<8;k++){ float a=float(k)*.785398; vec2 dir=vec2(cos(a),sin(a)); float mx=0., dd=0., s2=uTile/uHRes*.7;
    for(int i=0;i<9;i++){ dd+=s2; s2*=1.55; float h=terrainH(w+dir*dd); mx=max(mx,(h-h0)/dd); } ao+=atan(mx)/1.5708; }
  ao=1.-ao/8.;
  o=vec4(vis, ao, 0, 1);
}`;
const VS_WATER = `#version 300 es
precision highp float;
layout(location=0) in vec2 aG;
uniform mat4 uVP; uniform vec2 uCRel, uCTex, uCWorld; uniform float uCamY;
out vec3 vW; out vec2 vT; out vec2 vWo;
void main(){ vec2 t=uCTex+aG; vT=t; vWo=uCWorld+aG; vec2 rx=uCRel+aG; vW=vec3(rx.x, -uCamY-dot(rx,rx)/12742000., rx.y); gl_Position=uVP*vec4(vW,1.); }`;
const FS_WATER = HDR + ATMO + SKYCOMMON + CLOUD + TERRAIN + `
uniform float uTime, uTerrFade; uniform vec3 uCam; uniform sampler2DShadow uShadow; uniform mat4 uShadowM; uniform float uShadowOn;
in vec3 vW; in vec2 vT; in vec2 vWo;
layout(location=0) out vec4 oC; layout(location=1) out vec4 oD;
float hs(vec2 p){ return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453); }
float vn(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f); return mix(mix(hs(i),hs(i+vec2(1,0)),f.x),mix(hs(i+vec2(0,1)),hs(i+vec2(1,1)),f.x),f.y); }
void main(){
  if(uTerrFade>0.&&fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))))<uTerrFade) discard;
  float depth=-finalH(vT,vWo);
  float d=length(vW);
  if(depth<-1.) discard;
  vec3 wp=vW+uCam;
  vec2 p=wp.xz;
  vec3 V=normalize(-vW);
  // directional wave spectrum (gradient of a sum of travelling waves)
  vec2 g=vec2(0.); float crest=0.;
  float fp=d*.0016+.001; // pixel footprint in metres
  int nw=d<3000.?14:(d<12000.?9:6);
  for(int i=0;i<14;i++){
    if(i>=nw) break;
    float fi=float(i);
    float r1=fract(sin(fi*12.9898)*43758.5453), r2=fract(sin(fi*78.233)*12345.678);
    float lam=110.*pow(.74,fi)*(.8+.4*r1);
    float ang=.5+(r2-.5)*2.2;
    vec2 dir=vec2(cos(ang),sin(ang));
    float k=6.2832/lam, w=sqrt(9.81*k);
    float amp=lam*.0075*smoothstep(lam*.7, lam*.12, fp*8.);
    float ph=dot(dir,p)*k-w*uTime+r1*6.28;
    g+=dir*amp*k*cos(ph);
    crest+=amp*sin(ph)/lam*24.;
  }
  // irregular mid-scale chop breaks up the regular wave pattern
  vec2 q2=p/18.+uTime*vec2(.05,.03); float e2=.15;
  float c0=vn(q2)*.6+vn(q2*2.3+4.)*.4;
  g+=vec2(vn(q2+vec2(e2,0.))*.6+vn((q2+vec2(e2,0.))*2.3+4.)*.4-c0, vn(q2+vec2(0.,e2))*.6+vn((q2+vec2(0.,e2))*2.3+4.)*.4-c0)/e2*.035*smoothstep(4000.,300.,d);
  // fine ripples
  float rf=smoothstep(60.,4.,d);
  vec2 q=p*.9+uTime*vec2(.35,.2);
  g+=(vec2(vn(q+vec2(.5,0.))-vn(q-vec2(.5,0.)), vn(q+vec2(0.,.5))-vn(q-vec2(0.,.5))))*.25*rf;
  // shallow water damps waves
  g*=smoothstep(0.,4.,depth)*.75+.25;
  vec3 N=normalize(vec3(-g.x,1.,-g.y));
  float cosV=max(dot(N,V),0.);
  float F=.02+.98*pow(1.-cosV,5.);
  vec3 R=reflect(-V,N); R.y=abs(R.y);
  vec3 refl=skyColor(normalize(R));
  vec2 TL=tLight(wp);
  float sh=min(cloudShadow(wp),TL.x);
  vec3 sc=sunColorAt(0.);
  // sun glint (GGX), roughness grows with distance to stand in for unresolved waves
  vec3 Hh=normalize(V+uSunDir);
  float rough=mix(.06,.28,sat(d/9000.)); float a2=rough*rough*rough*rough;
  float nh=max(dot(N,Hh),0.); float D=a2/(PI*pow(nh*nh*(a2-1.)+1.,2.));
  float glint=D*F/(4.*max(cosV,.05))*max(dot(N,uSunDir),0.)*sh;
  // water body: absorption by depth, scattering lit by sun + sky
  vec3 deep=vec3(.006,.022,.035), shallow=vec3(.03,.15,.14);
  float tAbs=exp(-max(depth,0.)/5.);
  vec3 lightIn=sc*max(uSunDir.y,0.)*sh/PI*.9+skyIrr()*.8;
  vec3 body=mix(deep,shallow,tAbs*.9)*lightIn*1.6;
  vec3 floorC=vec3(.40,.36,.27)*lightIn*exp(-max(depth,0.)*.55)*.9;
  body+=floorC;
  vec3 col=mix(body,refl,F)+sc*glint*.9;
  // shoreline foam and whitecaps
  float n=vn(p*.35+uTime*.15)*.6+vn(p*1.3-uTime*.25)*.4;
  n=mix(n,.5,smoothstep(400.,2500.,d));
  float shore=smoothstep(1.4,0.,depth)*smoothstep(.25,.75,n+.35*sin(depth*5.-uTime*1.6));
  float caps=smoothstep(1.35,1.75,crest+n*.6)*.35*smoothstep(3.,8.,depth)*smoothstep(5000.,1200.,d);
  float foam=sat(shore+caps);
  col=mix(col,vec3(.85)*lightIn*1.1,foam);
  col=fogApply(col,-V,d,uCam.y);
  oC=vec4(col,1.); oD=vec4(d,0,0,1);
}`;
const FS_EARTHGEN = HDR + `
uniform sampler2D uMask; uniform sampler3D uShape; in vec2 vUv; out vec4 o;
void main(){
  float lon=(vUv.x-.5)*6.2831853, lat=(.5-vUv.y)*3.14159265;
  vec3 dir=vec3(cos(lat)*cos(lon), cos(lat)*sin(lon), sin(lat));
  float land=texture(uMask,vUv).r;
  float coast=textureLod(uMask,vUv,3.).r, cont=textureLod(uMask,vUv,5.).r, cont2=textureLod(uMask,vUv,7.).r;
  vec3 q=dir*1.7;
  float n1=texture(uShape,q*.8).r, n2=texture(uShape,q*3.+.3).g, n3=texture(uShape,q*9.+.7).b, n4=texture(uShape,q*24.+.1).a;
  float n=n1*.55+n2*.3+n3*.15;
  float alat=abs(lat)*57.2958;
  float arid=exp(-pow((alat-23.)/8.5,2.))*(.3+cont2*1.)+smoothstep(.7,1.,cont2)*.3*exp(-pow((alat-43.)/9.,2.))+(n-.5)*.55;
  float wet=exp(-pow(alat/12.,2.))*(1.15-cont*.25);
  vec3 trop=vec3(.030,.068,.022), bor=vec3(.040,.058,.032), temp=vec3(.085,.105,.05), steppe=vec3(.22,.19,.12), des=vec3(.52,.40,.25), desR=vec3(.46,.29,.16), tund=vec3(.17,.165,.13), ice=vec3(.86,.89,.93);
  vec3 c=mix(temp, bor, smoothstep(44.,54.,alat)*(1.-smoothstep(63.,69.,alat)));
  c=mix(c, trop, sat(wet*1.3));
  c=mix(c, steppe, smoothstep(.33,.58,arid));
  c=mix(c, mix(des,desR,smoothstep(.4,.7,n2)), smoothstep(.58,.85,arid));
  c=mix(c, tund, smoothstep(61.,68.,alat));
  c*=.72+.45*n3+.2*(n4-.5);
  float iceW=lat<0. ? smoothstep(-58.,-64.,lat*57.2958) : smoothstep(68.,76.,alat+(n-.5)*10.)+smoothstep(.6,.85,cont)*smoothstep(58.,66.,alat);
  c=mix(c, ice*(.9+.12*n3), sat(iceW));
  vec3 deep=vec3(.006,.020,.055), shelf=vec3(.016,.060,.095);
  vec3 oc=mix(deep, shelf, smoothstep(.04,.6,coast)*.75)*(.9+.2*n2);
  oc=mix(oc, vec3(.80,.84,.88), smoothstep(74.,82.,alat)*step(0.,lat)*.85+smoothstep(-66.,-72.,lat*57.2958)*.8);
  float isLand=smoothstep(.42,.58,land);
  o=vec4(mix(oc,c,isLand), 1.-isLand);
}`;
const FS_CLOUDGEN = HDR + `
uniform sampler3D uShape; in vec2 vUv; out vec4 o;
void main(){
  float lon=(vUv.x-.5)*6.2831853, lat=(.5-vUv.y)*3.14159265;
  vec3 dir=vec3(cos(lat)*cos(lon), cos(lat)*sin(lon), sin(lat));
  vec3 q=dir*1.3; q+=(texture(uShape,dir*.6).gba-.5)*.5;
  float f=texture(uShape,q).r*.5+texture(uShape,q*2.6+.2).g*.3+texture(uShape,q*6.5+.5).b*.2;
  float alat=abs(lat)*57.2958, slat=lat*57.2958;
  float band=.5+.32*exp(-pow((slat-6.)/6.,2.))-.24*exp(-pow((alat-24.)/8.,2.))+.18*exp(-pow((alat-55.)/12.,2.));
  float c=sat((f-1.2+band)*2.5);
  c=c*c*(3.-2.*c);
  o=vec4(c,0,0,1);
}`;
let terr = null;
R.initTerrain = function (res, tile) {
  P.hgen = program(VQ, FS_HEIGHT, 'heightgen');
  P.terr = program(VS_TERR, FS_TERR, 'terrain');
  P.imp = program(VS_IMP, FS_IMP, 'impostor');
  P.bake = program(VS_BAKE, FS_BAKE, 'bake');
  P.tlight = program(VQ, FS_TLIGHT, 'tlight');
  P.water = program(VS_WATER, FS_WATER, 'water');
  P.bld = program(VS_BLD, FS_BLD, 'buildings');
  { // unit box: x,z in [-.5,.5], y in [0,1]
    const F = [[[1,0,0],[[.5,0,-.5],[.5,1,-.5],[.5,1,.5],[.5,0,.5]]],[[-1,0,0],[[-.5,0,.5],[-.5,1,.5],[-.5,1,-.5],[-.5,0,-.5]]],[[0,0,1],[[.5,0,.5],[.5,1,.5],[-.5,1,.5],[-.5,0,.5]]],[[0,0,-1],[[-.5,0,-.5],[-.5,1,-.5],[.5,1,-.5],[.5,0,-.5]]],[[0,1,0],[[-.5,1,-.5],[-.5,1,.5],[.5,1,.5],[.5,1,-.5]]]];
    const v = []; for (const [n, q] of F) for (const i of [0, 1, 2, 0, 2, 3]) v.push(...q[i], ...n);
    // gable roof on top (ridge vertices at y=2 are lifted by the roof height in the shader; flat-roofed buildings collapse it)
    const roofQ = [[[0, .7, .7], [[-.5, 1, .5], [.5, 1, .5], [.5, 2, 0], [-.5, 2, 0]]], [[0, .7, -.7], [[.5, 1, -.5], [-.5, 1, -.5], [-.5, 2, 0], [.5, 2, 0]]]];
    for (const [n, q] of roofQ) for (const i of [0, 1, 2, 0, 2, 3]) v.push(...q[i], ...n);
    for (const [n, q] of [[[1, 0, 0], [[.5, 1, .5], [.5, 1, -.5], [.5, 2, 0]]], [[-1, 0, 0], [[-.5, 1, -.5], [-.5, 1, .5], [-.5, 2, 0]]]]) for (const i of [0, 1, 2]) v.push(...q[i], ...n);
    const bvao = gl.createVertexArray(); gl.bindVertexArray(bvao);
    const bb = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, bb); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(v), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 24, 0);
    gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 24, 12);
    const ib2 = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, ib2);
    gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 4, gl.FLOAT, false, 32, 0); gl.vertexAttribDivisor(2, 1);
    gl.enableVertexAttribArray(3); gl.vertexAttribPointer(3, 4, gl.FLOAT, false, 32, 16); gl.vertexAttribDivisor(3, 1);
    gl.bindVertexArray(null);
    R.bld = { vao: bvao, buf: ib2, n: 0, verts: v.length / 6 };
  }

  // generate heightmap on GPU, read back for physics
  let hm = R.realHM;
  if (!hm) {
    const tmp = tex2D(res, res, gl.RGBA32F, gl.RGBA, gl.FLOAT, gl.NEAREST, gl.REPEAT);
    const f = fbo([tmp]);
    gl.viewport(0, 0, res, res); gl.disable(gl.DEPTH_TEST); gl.disable(gl.BLEND);
    gl.useProgram(P.hgen.p); set(P.hgen, 'uTile', tile); set(P.hgen, 'uCoast', R.coast == null ? 1 : R.coast); drawQuad();
    const px = new Float32Array(res * res * 4);
    gl.readPixels(0, 0, res, res, gl.RGBA, gl.FLOAT, px);
    hm = new Float32Array(res * res);
    for (let i = 0; i < res * res; i++) hm[i] = px[i * 4];
    gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.deleteFramebuffer(f); gl.deleteTexture(tmp);
  }
  T.height = tex2D(res, res, gl.R32F, gl.RED, gl.FLOAT, gl.NEAREST, gl.REPEAT, hm);
  // radial-exponential grid
  const N = 257, K = 6.2, Rm = 60000;
  const g = i => { const t = i / (N - 1) * 2 - 1; return Math.sign(t) * (Math.exp(Math.abs(t) * K) - 1) / (Math.exp(K) - 1) * Rm; };
  const verts = new Float32Array(N * N * 2);
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { verts[(j * N + i) * 2] = g(i); verts[(j * N + i) * 2 + 1] = g(j); }
  const idx = new Uint32Array((N - 1) * (N - 1) * 6); let k = 0;
  for (let j = 0; j < N - 1; j++) for (let i = 0; i < N - 1; i++) { const a = j * N + i; idx[k++] = a; idx[k++] = a + N; idx[k++] = a + 1; idx[k++] = a + 1; idx[k++] = a + N; idx[k++] = a + N + 1; }
  const vao = gl.createVertexArray(); gl.bindVertexArray(vao);
  const vb = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, vb); gl.bufferData(gl.ARRAY_BUFFER, verts, gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  const ib = gl.createBuffer(); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ib); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, idx, gl.STATIC_DRAW);
  gl.bindVertexArray(null);
  // impostor quad + instance buffer
  const ivao = gl.createVertexArray(); gl.bindVertexArray(ivao);
  const qb = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, qb);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, 0, 1, 0, 1, 1, -1, 0, 1, 1, -1, 1]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  const instB = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, instB);
  gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 4, gl.FLOAT, false, 24, 0); gl.vertexAttribDivisor(1, 1);
  gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 2, gl.FLOAT, false, 24, 16); gl.vertexAttribDivisor(2, 1);
  gl.bindVertexArray(null);
  terr = { res, tile, hm, vao, count: idx.length, ivao, instB, instN: 0 };
  R.terr = terr;
  return hm;
};
R.computeTerrainLight = function (sun, res = 1024) {
  if (!terr) return;
  if (!T.tlight) { T.tlight = tex2D(res, res, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, gl.LINEAR, gl.REPEAT); F.tlight = fbo([T.tlight]); terr.lres = res; }
  gl.bindFramebuffer(gl.FRAMEBUFFER, F.tlight); gl.viewport(0, 0, terr.lres, terr.lres); gl.disable(gl.DEPTH_TEST); gl.disable(gl.BLEND);
  const p = P.tlight; gl.useProgram(p.p);
  bindTex(p, 'uHeight', T.height, 0); set(p, 'uTile', terr.tile); set(p, 'uHRes', terr.res); set(p, 'uSunDir', sun);
  drawQuad(); gl.bindFramebuffer(gl.FRAMEBUFFER, null);
};
R.setReal = function (hm, L1, L2, N1, N2, LE, lakeCv, lakeHiCv) {
  if (lakeHiCv) { T.lakeHi = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, T.lakeHi); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, lakeHiCv); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE); }
  R.realHM = hm; R.LE = LE;
  T.L1 = tex2D(N1, N1, gl.R16F, gl.RED, gl.FLOAT, gl.LINEAR, gl.CLAMP_TO_EDGE, L1);
  T.L2 = tex2D(N2, N2, gl.R16F, gl.RED, gl.FLOAT, gl.LINEAR, gl.CLAMP_TO_EDGE, L2);
  T.lake = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, T.lake); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, lakeCv);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
};
R.setCityMap = function (cv, cm) { T.cityMap = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, T.cityMap); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, cv); gl.generateMipmap(gl.TEXTURE_2D); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE); R.cm = cm; };
R.setLandHi = function (cv, box) { T.landHi = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, T.landHi); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, cv); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE); R.hiBox = box; };
R.buildEarth = function (maskCanvas, geoBasis) {
  R.setNightLights = (cv) => { T.night = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, T.night); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, cv); gl.generateMipmap(gl.TEXTURE_2D); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE); };
  if (!P.earthgen) { P.earthgen = program(VQ, FS_EARTHGEN, 'earthgen'); P.cloudgen = program(VQ, FS_CLOUDGEN, 'cloudgen'); }
  const W2 = maskCanvas.width, H2 = maskCanvas.height;
  const mt = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, mt);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, maskCanvas);
  gl.generateMipmap(gl.TEXTURE_2D);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  T.earth = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, T.earth);
  gl.texStorage2D(gl.TEXTURE_2D, Math.floor(Math.log2(W2)) + 1, gl.SRGB8_ALPHA8, W2, H2);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  if (R.aniso) gl.texParameterf(gl.TEXTURE_2D, R.aniso.TEXTURE_MAX_ANISOTROPY_EXT, 8);
  let f = fbo([T.earth]); gl.viewport(0, 0, W2, H2); gl.disable(gl.DEPTH_TEST); gl.disable(gl.BLEND);
  gl.useProgram(P.earthgen.p); bindTex(P.earthgen, 'uMask', mt, 0); bindTex(P.earthgen, 'uShape', T.shape, 1, gl.TEXTURE_3D); drawQuad();
  gl.bindTexture(gl.TEXTURE_2D, T.earth); gl.generateMipmap(gl.TEXTURE_2D);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.deleteFramebuffer(f); gl.deleteTexture(mt);
  T.cloudG = tex2D(2048, 1024, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, gl.LINEAR, gl.REPEAT);
  f = fbo([T.cloudG]); gl.viewport(0, 0, 2048, 1024);
  gl.useProgram(P.cloudgen.p); bindTex(P.cloudgen, 'uShape', T.shape, 1, gl.TEXTURE_3D); drawQuad();
  gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.deleteFramebuffer(f);
  R.geo = new Float32Array(geoBasis);
};
R.loadTexture = async function (blob, srgb = true) {
  const bmp = await createImageBitmap(blob);
  const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t);
  gl.texImage2D(gl.TEXTURE_2D, 0, srgb ? gl.SRGB8_ALPHA8 : gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, bmp);
  gl.generateMipmap(gl.TEXTURE_2D);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT);
  if (R.aniso) gl.texParameterf(gl.TEXTURE_2D, R.aniso.TEXTURE_MAX_ANISOTROPY_EXT, 8);
  return t;
};
R.setConcrete = t => { T.concrete = t; };
// bake tree impostor atlas from the tree model: types = [{bark:node, leaf:node, asp}]
R.bakeTrees = function (treeModel, types) {
  const TW = 512, TH = 1024;
  T.atlas = tex2D(TW * 3, TH, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, gl.LINEAR, gl.CLAMP_TO_EDGE);
  const rb = gl.createRenderbuffer(); gl.bindRenderbuffer(gl.RENDERBUFFER, rb); gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, TW * 3, TH);
  const f = fbo([T.atlas], rb);
  gl.clearColor(0.09, 0.12, 0.06, 0); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT); gl.clearColor(0, 0, 0, 0);
  gl.enable(gl.DEPTH_TEST); gl.disable(gl.BLEND); gl.useProgram(P.bake.p);
  types.forEach((ty, i) => {
    gl.viewport(i * TW, 0, TW, TH);
    const w = ty.asp / 2;
    set(P.bake, 'uVP', M4.ortho(-w, w, 0, 1, -5, 5));
    for (const part of [ty.bark, ty.leaf]) for (const p of part.prims) {
      bindTex(P.bake, 'uTex', p.mat.tex, 0); set(P.bake, 'uMask', p.mat.mask ? 1 : 0);
      gl.bindVertexArray(p.vao); gl.drawElements(gl.TRIANGLES, p.count, p.type, 0);
    }
  });
  gl.bindTexture(gl.TEXTURE_2D, T.atlas); gl.generateMipmap(gl.TEXTURE_2D);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.deleteFramebuffer(f); gl.deleteRenderbuffer(rb);
  R.treeAsp = types.map(t => t.asp);
};
R.setBuildings = function (data, n) { if (R.flat) n = 0; if (!R.bld) return; gl.bindBuffer(gl.ARRAY_BUFFER, R.bld.buf); gl.bufferData(gl.ARRAY_BUFFER, data.subarray(0, n * 8), gl.DYNAMIC_DRAW); R.bld.n = n; };
R.setTreeInstances = function (data, n) {
  if (R.flat) n = 0;
  gl.bindBuffer(gl.ARRAY_BUFFER, terr.instB); gl.bufferData(gl.ARRAY_BUFFER, data.subarray(0, n * 6), gl.DYNAMIC_DRAW); terr.instN = n;
};
function drawTerrainPass(fs, VP, camW, shadowM, common) {
  if (!terr || !fs.terrain) return;
  const pt = P.terr; gl.useProgram(pt.p); common(pt);
  bindTex(pt, 'uHeight', T.height, 10); set(pt, 'uTile', terr.tile); set(pt, 'uHRes', terr.res);
  if (T.concrete) bindTex(pt, 'uConcrete', T.concrete, 11);
  bindTex(pt, 'uShadow', T.shadow, 6); set(pt, 'uShadowM', shadowM || M4.ident()); set(pt, 'uShadowOn', shadowM ? 1 : 0);
  if (T.landHi) { bindTex(pt, 'uLandHi', T.landHi, 9); set(pt, 'uHasHi', 1); set(pt, 'uHiBox', R.hiBox); }
  if (T.L1) { bindTex(pt, 'uL1', T.L1, 7); bindTex(pt, 'uL2', T.L2, 8); bindTex(pt, 'uLake', T.lake, 5); set(pt, 'uLE', R.LE); set(pt, 'uHasReal', 1); } else set(pt, 'uHasReal', 0);
  if (T.cityMap) { bindTex(pt, 'uCityMap', T.cityMap, 12); set(pt, 'uCM', R.cm); set(pt, 'uHasCM', 1); } else set(pt, 'uHasCM', 0);
  { const sc = fs.scorch || []; const a = new Float32Array(16); sc.slice(0, 4).forEach((c, i) => a.set(c, i * 4)); gl.uniform4fv(gl.getUniformLocation(pt.p, 'uScorch'), a); gl.uniform1i(gl.getUniformLocation(pt.p, 'uScorchN'), Math.min(4, sc.length)); }
  { const A = R.air; gl.uniform1i(gl.getUniformLocation(pt.p, 'uAir'), A ? 1 : 0); if (A) { gl.uniform4fv(gl.getUniformLocation(pt.p, 'uRwy'), A.rwy); gl.uniform4fv(gl.getUniformLocation(pt.p, 'uApr'), A.apr); } if (T.lakeHi && T.L1) bindTex(pt, 'uLakeHi', T.lakeHi, 9); }
  { const cs = fs.cities || []; const a = new Float32Array(32); cs.slice(0, 8).forEach((c, i) => a.set(c, i * 4)); gl.uniform4fv(gl.getUniformLocation(pt.p, 'uCity'), a); gl.uniform1i(gl.getUniformLocation(pt.p, 'uCityN'), Math.min(8, cs.length)); }
  set(pt, 'uVP', VP); set(pt, 'uCRel', fs.terrain.cRel); set(pt, 'uCTex', fs.terrain.cTex); set(pt, 'uCWorld', fs.terrain.cWorld); set(pt, 'uGlobeMix', fs.globeMix || 0); set(pt, 'uTerrFade', fs.terrFade || 0); set(pt, 'uCamY', fs.camTrue[1]); set(pt, 'uCam', camW);
  gl.bindVertexArray(terr.vao); gl.drawElements(gl.TRIANGLES, terr.count, gl.UNSIGNED_INT, 0);
  // buildings
  if (R.bld && R.bld.n > 0 && fs.buildings) {
    const pb = P.bld; gl.useProgram(pb.p); common(pb);
    set(pb, 'uVP', VP); set(pb, 'uOrig', fs.buildings.orig); set(pb, 'uCam', camW);
    gl.bindVertexArray(R.bld.vao); gl.drawArraysInstanced(gl.TRIANGLES, 0, R.bld.verts, R.bld.n);
  }
  // ocean
  const pw = P.water; gl.useProgram(pw.p); common(pw);
  bindTex(pw, 'uHeight', T.height, 10); set(pw, 'uTile', terr.tile); set(pw, 'uHRes', terr.res);
  if (T.landHi) { bindTex(pw, 'uLandHi', T.landHi, 9); set(pw, 'uHasHi', 1); set(pw, 'uHiBox', R.hiBox); }
  if (T.L1) { bindTex(pw, 'uL1', T.L1, 7); bindTex(pw, 'uL2', T.L2, 8); bindTex(pw, 'uLake', T.lake, 5); set(pw, 'uLE', R.LE); set(pw, 'uHasReal', 1); } else set(pw, 'uHasReal', 0);
  set(pw, 'uVP', VP); set(pw, 'uCRel', fs.terrain.cRel); set(pw, 'uCTex', fs.terrain.cTex); set(pw, 'uCWorld', fs.terrain.cWorld); set(pw, 'uTerrFade', fs.terrFade || 0); set(pw, 'uCamY', fs.camTrue[1]); set(pw, 'uCam', camW); set(pw, 'uTime', fs.time % 3600);
  gl.bindVertexArray(terr.vao); gl.drawElements(gl.TRIANGLES, terr.count, gl.UNSIGNED_INT, 0);
  // impostor trees
  if (T.atlas && terr.instN > 0 && fs.trees) {
    const pi = P.imp; gl.useProgram(pi.p); common(pi);
    bindTex(pi, 'uAtlas', T.atlas, 12);
    set(pi, 'uVP', VP); set(pi, 'uOrig', fs.trees.orig); set(pi, 'uAsp', R.treeAsp); set(pi, 'uCam', camW); set(pi, 'uNear', fs.trees.near);
    gl.bindVertexArray(terr.ivao); gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, terr.instN);
  }
}

R.M4 = M4;
R.project = function (VP, v) { const c = M4.xf(VP, v, 1); if (c[3] <= 0) return null; return [(c[0] / c[3] * 0.5 + 0.5) * W, (1 - (c[1] / c[3] * 0.5 + 0.5)) * H, c[3]]; };
R.projectDir = function (VP, d) { const c = M4.xf(VP, d, 0); if (c[3] <= 0) return null; return [(c[0] / c[3] * 0.5 + 0.5) * W, (1 - (c[1] / c[3] * 0.5 + 0.5)) * H]; };
R.size = () => [W, H];
root.R = R;
})(window);

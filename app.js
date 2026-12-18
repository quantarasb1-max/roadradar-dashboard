"use strict";
// ═══════════════════════════════════════════════════════════════
//  NatGas Forward — Road / Radar / RoadRadar / Guide
//  + spot line on every chart · per-contract period/expiry
//  + graph titles · H/L visual styles · y-axis unit · Diff $/%
// ═══════════════════════════════════════════════════════════════

const MONTH_SHORT = ["","Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];
const CODE_MONTH = { F:1,G:2,H:3,J:4,K:5,M:6,N:7,Q:8,U:9,V:10,X:11,Z:12 };
const PRICE_UNIT = "$/MMBtu";
function ngSeason(m) {
  if (m === 12 || m === 1 || m === 2) return { short:"Peak Winter", emoji:"❄️", col:"#3B82F6" };
  if (m === 3)                        return { short:"Late Winter", emoji:"🌨️", col:"#60A5FA" };
  if (m === 4 || m === 5)             return { short:"Spring",      emoji:"🌱", col:"#34D399" };
  if (m === 6 || m === 7 || m === 8)  return { short:"Summer",      emoji:"☀️", col:"#FBBF24" };
  if (m === 9 || m === 10)            return { short:"Fall",        emoji:"🍂", col:"#FB923C" };
  return { short:"Early Winter", emoji:"🧊", col:"#818CF8" };
}
function rrSeasonIcon(month,x,y,dim=false){
  const season=ngSeason(month);
  const motion=month>=4&&month<=5?"spring":month>=6&&month<=8?"summer":month>=9&&month<=10?"fall":"winter";
  const icon=el("g",{transform:`translate(${x} ${y})`,opacity:dim?0.5:1,class:"rr-season-icon"});
  icon.appendChild(el("title",{},season.short));
  icon.appendChild(el("text",{class:`rr-season-${motion}`,fill:season.col,"font-size":11,"text-anchor":"middle"},season.emoji));
  return icon;
}
const C_PRICE="#38bdf8", C_1M="#fb923c", C_WIN="#2dd4bf", C_MEAN="#facc15",
      C_PAST="#94a3b8", C_ACCENT="#a78bfa", C_SPOT="#f472b6", UP="#34d399", DN="#f87171";

const N = 12;
const SAMPLE_SYMS = ["NYMEX:NGU2026","NYMEX:NGV2026","NYMEX:NGX2026","NYMEX:NGZ2026",
  "NYMEX:NGF2027","NYMEX:NGG2027","NYMEX:NGH2027","NYMEX:NGJ2027",
  "NYMEX:NGK2027","NYMEX:NGM2027","NYMEX:NGN2027","NYMEX:NGQ2027"];
const SAMPLE_CUR = [3.20,3.35,3.70,4.10,4.30,4.20,3.95,3.40,3.35,3.45,3.55,3.50];

const state = {
  fullList: [...SAMPLE_SYMS], count: SAMPLE_SYMS.length, first: SAMPLE_SYMS[0], last: SAMPLE_SYMS[11],
  winStart: 0,
  syms: [...SAMPLE_SYMS], cur: [...SAMPLE_CUR], hi: SAMPLE_CUR.map(v=>+(v*1.08).toFixed(3)), lo: SAMPLE_CUR.map(v=>+(v*0.92).toFixed(3)),
  spot: null, spotSrc: null, spotInfo: null, baseYr: 2026, front: null, defaultStart: 0, plan: null, planErr: null, plans: [], planAt: 0, planBusy: false, monthPick: null,
  system: "combo", cmpWeeks: "month", pastPick: "", showSeriesHL: true, show1mValues: false,
  hlStyle: "ibeam", diffMode: "abs",
  db: {},
};
const todayISO = () => new Date().toISOString().slice(0, 10);
const getEl = id => document.getElementById(id);
const fmt = (v, d = 2) => (v == null || Number.isNaN(v)) ? "—" : v.toFixed(d);

function symParse(s){ const core=(s||"").split(":").pop(); const m=core.match(/([FGHJKMNQUVXZ])(\d{4})$/); return m?{mon:CODE_MONTH[m[1]],yr:+m[2],letter:m[1],code:core}:null; }
function shortSym(s){ const p=symParse(s); return p?"NG"+p.letter+String(p.yr).slice(2):(s||"").split(":").pop(); }
function monthForK(k){ const p=symParse(state.syms[k]); return p?p.mon:((7+k)%12)+1; }
// วันหยุดตลาด (CME) ที่ตกในช่วง 3 วันทำการก่อนต้นเดือนส่งมอบได้จริง: Thanksgiving (พฤหัสที่ 4 ของ พ.ย.) · Memorial Day (จันทร์สุดท้ายของ พ.ค.) · Good Friday
// (วันหยุดอื่น เช่น ปีใหม่/4 ก.ค./Labor Day ตกนอกช่วงนี้เสมอ) — ยืนยันกับ NGZ24 ที่หมดอายุ 26 พ.ย. 2024
function easterUTC(y){ const a=y%19,b=Math.floor(y/100),c=y%100,d=Math.floor(b/4),e=b%4,f=Math.floor((b+8)/25),g=Math.floor((b-f+1)/3),h=(19*a+b-d-g+15)%30,i=Math.floor(c/4),k=c%4,l=(32+2*e+2*i-h-k)%7,m=Math.floor((a+11*h+22*l)/451),mo=Math.floor((h+l-7*m+114)/31),da=((h+l-7*m+114)%31)+1; return Date.UTC(y,mo-1,da); }
function nymexHoliday(d){ const m=d.getUTCMonth(), day=d.getUTCDate(), wd=d.getUTCDay();
  if(m===10&&wd===4&&day>=22&&day<=28)return true;
  if(m===4&&wd===1&&day>=25)return true;
  return d.getTime()===easterUTC(d.getUTCFullYear())-2*864e5; }
// last-trade (expiry) = 3 business days before the 1st of the delivery month (นับวันหยุดตลาดข้างบนด้วย)
function contractExpiry(sym){ const p=symParse(sym); if(!p)return null; let d=new Date(Date.UTC(p.yr,p.mon-1,1)); let biz=0; while(biz<3){ d.setUTCDate(d.getUTCDate()-1); const wd=d.getUTCDay(); if(wd!==0&&wd!==6&&!nymexHoliday(d))biz++; } return d; }
// contract "birth" = day after the previous month's contract expires (chain, no gap)
const MON_CODE=["","F","G","H","J","K","M","N","Q","U","V","X","Z"];
function prevContractSym(sym){ const p=symParse(sym); if(!p)return null; let mon=p.mon-1, yr=p.yr; if(mon<1){mon=12;yr--;} return "NG"+MON_CODE[mon]+yr; }
function contractStart(sym){ const e=contractExpiry(prevContractSym(sym)); if(!e)return null; const d=new Date(e); d.setUTCDate(d.getUTCDate()+1); return d; }
function dmShort(d){ return d?`${d.getUTCDate()}/${d.getUTCMonth()+1}`:"?"; }
function periodRange(sym){ const e=contractExpiry(sym); if(!e)return ""; return `${dmShort(contractStart(sym))}–${dmShort(e)}`; }
function periodText(sym){ const p=symParse(sym); if(!p)return ""; const s=contractStart(sym), e=contractExpiry(sym); const dd=String(e.getUTCDate()).padStart(2,"0"); const sd=s?`${String(s.getUTCDate()).padStart(2,"0")} ${MONTH_SHORT[s.getUTCMonth()+1]}`:"?"; return `ส่งมอบ ${MONTH_SHORT[p.mon]} ${p.yr} · เกิด ${sd} → จบ ~${dd} ${MONTH_SHORT[e.getUTCMonth()+1]} ${e.getUTCFullYear()}`; }
function periodShort(sym){ const p=symParse(sym); if(!p)return ""; const e=contractExpiry(sym); return `${MONTH_SHORT[p.mon]} ${String(p.yr).slice(2)} · ${periodRange(sym)}`; }
function todayUTC(){ const n=new Date(); return new Date(Date.UTC(n.getUTCFullYear(),n.getUTCMonth(),n.getUTCDate())); }   // UTC ล้วน — เขตเวลาของเครื่องต้องไม่ทำให้สัญญาแรกเลื่อนวัน
function contractExpired(sym){ const e=contractExpiry(sym); return e? e<todayUTC() : false; }
function firstActiveIdx(list){ const t=todayUTC(); const i=(list||[]).findIndex(s=>{ const e=contractExpiry(s); return e&&e>=t; }); return i<0?0:i; }
// ช่องเข้ม = 7 สัญญาในกรอบ H/L ที่แผนกลยุทธ์ใช้ (สัญญาแรก + 6 เดือนถัดไป) — เดิมเน้นตามปีปฏิทิน ทำให้เข้มแค่ 2 ช่องและกลับด้านทุกปีใหม่
const PLAN_WIN=7;
const inWin=k=>k<PLAN_WIN;

// ═══════════════ COMPUTE ═══════════════
function computeRadar(cur){ const out=[]; for(let k=0;k<6;k++){ let hi=null,lo=null,sum=0,n=0; for(let j=0;j<=6;j++){ const v=cur[k+j]; if(v!=null&&!Number.isNaN(v)){hi=hi===null?v:Math.max(hi,v);lo=lo===null?v:Math.min(lo,v);sum+=v;n++;} } const base=cur[k],ok=n===7&&base!=null; out.push({ok,base:ok?base:null,hi:ok?hi:null,lo:ok?lo:null,mean:ok?sum/7:null,m:monthForK(k),k}); } return out; }
function computeRoad(cur){ const p=[]; for(let k=0;k<N;k++){ const v=cur[k]; p.push({k,m:monthForK(k),v:(v!=null&&!Number.isNaN(v))?v:null}); } return p; }
function regression(vals){ let n=0,sx=0,sy=0,sxy=0,sxx=0; vals.forEach((v,k)=>{ if(v==null)return; const x=k+1; n++;sx+=x;sy+=v;sxy+=x*v;sxx+=x*x; }); if(n<2)return null; const den=n*sxx-sx*sx; return {slope:den?(n*sxy-sx*sy)/den:0}; }
function alignPast(past){ if(!past)return null; const m={}; (past.syms||[]).forEach((s,i)=>{ m[s]={v:past.cur?past.cur[i]:null,hi:past.hi?past.hi[i]:null,lo:past.lo?past.lo[i]:null}; }); return {date:past.date,sample:past.sample,auto:past.auto,cur:state.syms.map(s=>m[s]?m[s].v:null),hi:state.syms.map(s=>m[s]?m[s].hi:null),lo:state.syms.map(s=>m[s]?m[s].lo:null)}; }

// diff arrays honour $/% mode
function diffOf(curArr, pastArr){ return curArr.map((v,k)=>{ const pv=pastArr[k]; if(v==null||pv==null)return null; return state.diffMode==="pct"?(pv?(v-pv)/pv*100:null):v-pv; }); }
function fmtDiff(v){ if(v==null)return ""; return (v>=0?"+":"")+v.toFixed(state.diffMode==="pct"?1:2)+(state.diffMode==="pct"?"%":""); }
function diffStats(d){ let up={v:-1e9,k:-1},dn={v:1e9,k:-1},s=0,n=0,f=0,fc=0,b=0,bc=0; d.forEach((v,k)=>{ if(v==null)return; s+=v;n++; if(v>up.v)up={v,k}; if(v<dn.v)dn={v,k}; if(k<d.length/2){f+=v;fc++;}else{b+=v;bc++;} }); return n?{avg:s/n,up,dn,front:fc?f/fc:0,back:bc?b/bc:0}:null; }

// ═══════════════ SVG ═══════════════
const NS="http://www.w3.org/2000/svg";
function el(tag,attrs,text){ const e=document.createElementNS(NS,tag); for(const k in attrs)e.setAttribute(k,attrs[k]); if(text!=null)e.textContent=text; return e; }
function drawLegend(svg,items,x0,y0){ let x=x0; items.forEach(it=>{ svg.appendChild(el("line",{x1:x,y1:y0,x2:x+16,y2:y0,stroke:it.color,"stroke-width":it.w||3,...(it.dash?{"stroke-dasharray":it.dash}:{})})); svg.appendChild(el("text",{x:x+20,y:y0+3.5,fill:"#cbd5e1","font-size":9.5},it.label)); x+=26+it.label.length*6.0; }); }
function axisLabels(svg,x,xc,yBase){ for(let k=0;k<xc;k++){ const m=monthForK(k); svg.appendChild(el("text",{x:x(k),y:yBase,fill:"#cbd5e1","font-size":10,"text-anchor":"middle"},MONTH_SHORT[m])); svg.appendChild(el("text",{x:x(k),y:yBase+13,fill:ngSeason(m).col,"font-size":11,"text-anchor":"middle"},ngSeason(m).emoji)); const ct=el("text",{x:x(k),y:yBase+25,fill:"#7c8aa0","font-size":8,"text-anchor":"middle"},shortSym(state.syms[k])); ct.appendChild(el("title",{},periodText(state.syms[k]))); svg.appendChild(ct); const rg=el("text",{x:x(k),y:yBase+35,fill:"#5b6b82","font-size":7.5,"text-anchor":"middle"},periodRange(state.syms[k])); rg.appendChild(el("title",{},periodText(state.syms[k]))); svg.appendChild(rg); } }
function scaffold(target,o){
  target.innerHTML="";
  const extra=o.priceRows?32:0;                                  // เพิ่มแถวราคาใต้แกน x (ตอนนี้ / อดีต)
  const W=860,H=344+extra,padL=58,padR=64,padT=o.legend?40:26,padB=70+extra;
  const svg=el("svg",{viewBox:`0 0 ${W} ${H}`,preserveAspectRatio:"xMidYMid meet"});
  const xc=o.xCount;
  const hasSpot=o.spotSlot&&o.spot!=null;   // reserve a leftmost "spot" column
  const S=xc+(hasSpot?1:0), off=hasSpot?1:0;
  const INSET=34;
  const colX=i=>padL+INSET+(W-padL-INSET*2-padR)*(S>1?i/(S-1):0.5);
  const x=k=>colX(k+off);
  const xSpot=colX(0);
  const y=v=>padT+(H-padT-padB)*(1-(v-o.yMin)/((o.yMax-o.yMin)||1));
  const colW=(W-padL-INSET*2-padR)/(S-1||1);
  if(o.legend)drawLegend(svg,o.legend,padL,12);
  // y-axis unit
  svg.appendChild(el("text",{x:padL-7,y:12,fill:"#94a3b8","font-size":9,"text-anchor":"end"},o.yUnit||PRICE_UNIT));
  if(o.showBg)for(let k=0;k<xc;k++){ const s=ngSeason(monthForK(k)); const cy=inWin(k); svg.appendChild(el("rect",{x:x(k)-colW/2,y:padT,width:colW,height:H-padT-padB,fill:s.col,opacity:cy?0.17:0.05})); if(cy)svg.appendChild(el("rect",{x:x(k)-colW/2,y:padT,width:colW,height:3,fill:s.col,opacity:0.9})); }
  for(let t=0;t<=4;t++){ const val=o.yMin+(o.yMax-o.yMin)*(t/4),yy=y(val); svg.appendChild(el("line",{x1:padL,y1:yy,x2:W-padR,y2:yy,stroke:"#1f2937","stroke-width":1})); svg.appendChild(el("text",{x:padL-7,y:yy+4,fill:"#64748b","font-size":10,"text-anchor":"end"},val.toFixed(2))); }
  if(o.zeroLine&&o.yMin<0&&o.yMax>0)svg.appendChild(el("line",{x1:padL,y1:y(0),x2:W-padR,y2:y(0),stroke:"#475569","stroke-width":1.5,"stroke-dasharray":"4 3"}));
  axisLabels(svg,x,xc,H-padB+22);
  if(o.priceRows){ const yb=H-padB+22+49, fp=v=>v==null||isNaN(v)?"—":(+v).toFixed(2), pr=o.priceRows;
    [["ตอนนี้",C_PRICE,pr.now,0],["อดีต",C_PAST,pr.past,13]].forEach(r=>{ svg.appendChild(el("text",{x:padL-7,y:yb+r[3],fill:r[1],"font-size":8.5,"text-anchor":"end"},r[0]));
      for(let k=0;k<xc;k++)svg.appendChild(el("text",{x:x(k),y:yb+r[3],fill:r[1],"font-size":9.5,"font-weight":"bold","text-anchor":"middle"},fp((r[2]||[])[k]))); }); }
  // spot as a leftmost column in this graph's own style + "spot" x-axis label
  if(hasSpot){ const ys=y(o.spot);
    if(o.spotConnectTo!=null) svg.appendChild(el("line",{x1:xSpot,y1:ys,x2:x(0),y2:y(o.spotConnectTo),stroke:C_SPOT,"stroke-width":2,"stroke-dasharray":"4 3",opacity:0.75}));
    svg.appendChild(el("circle",{cx:xSpot,cy:ys,r:3.6,fill:C_SPOT}));
    svg.appendChild(el("text",{x:xSpot,y:ys-8,fill:C_SPOT,"font-size":9,"text-anchor":"middle"},o.spot.toFixed(2)));
    svg.appendChild(el("text",{x:xSpot,y:H-padB+22,fill:C_SPOT,"font-size":10,"text-anchor":"middle","font-weight":"bold"},"spot"));
  }
  target.appendChild(svg);
  return {svg,x,y,colW,xSpot};
}
function scChart(id,xCount,dom,opts,draw){
  const key=state.system+":"+id, ov=rrOv(key), k=ov?state.syms.findIndex(s=>shortSym(s)===ov.sym):-1, ok=k>=0&&k<xCount, vs=ok?ov.pts.map(p=>opts.zero?rrOvDiff(ov,p):p.v).filter(v=>v!=null):[];
  if(vs.length){ const pad=(dom[1]-dom[0])*0.05; dom=[Math.min(dom[0],Math.min(...vs)-pad),Math.max(dom[1],Math.max(...vs)+pad)]; }
  const sc=scaffold(getEl(id),{xCount,yMin:dom[0],yMax:dom[1],showBg:opts.bg,zeroLine:opts.zero,legend:opts.legend,spot:opts.spot,spotSlot:opts.spotSlot,spotConnectTo:opts.spotConnectTo,yUnit:opts.yUnit,priceRows:opts.priceRows}); draw(sc);
  rrOvCol(sc.svg,key,ok?ov:null,sc.x,sc.y,sc.colW,!!opts.zero,640,4); }
function polyline(vals,x,y,attrs){ const pts=[]; vals.forEach((v,k)=>{ if(v!=null)pts.push(`${x(k).toFixed(1)},${y(v).toFixed(1)}`); }); if(pts.length<2)return null; return el("polyline",Object.assign({points:pts.join(" "),fill:"none"},attrs)); }
function yDomain(arrays){ let mn=Infinity,mx=-Infinity; arrays.forEach(a=>a.forEach(v=>{ if(v!=null){mn=Math.min(mn,v);mx=Math.max(mx,v);} })); if(!isFinite(mn))return[0,1]; const pad=(mx-mn)*0.14||0.1; return [mn-pad,mx+pad]; }
function symmetric(vals){ let m=0; vals.forEach(v=>{ if(v!=null)m=Math.max(m,Math.abs(v)); }); return [-(m||0.1)*1.25,(m||0.1)*1.25]; }
const spanHL=wins=>[].concat(...wins.map(w=>w.ok?[w.lo,w.hi]:[]));
const spotArr=()=>state.spot!=null?[state.spot]:[];

// ═══════════════ DRAW ═══════════════
function drawLine(sc,pts,o){ const pl=polyline(pts.map(p=>p.v),sc.x,sc.y,{stroke:o.color,"stroke-width":2.4,...(o.dash?{"stroke-dasharray":o.dash}:{})}); if(pl)sc.svg.appendChild(pl); if(o.dots)pts.forEach(p=>{ if(p.v!=null)sc.svg.appendChild(el("circle",{cx:sc.x(p.k),cy:sc.y(p.v),r:2.4,fill:o.color})); }); if(o.values)pts.forEach(p=>{ if(p.v!=null&&p.k!==o.skipValueAt)sc.svg.appendChild(el("text",{x:sc.x(p.k),y:sc.y(p.v)-9,fill:o.color,"font-size":9,"text-anchor":"middle"},p.v.toFixed(2))); }); else if(o.label){ const v=pts.filter(p=>p.v!=null); if(v.length){const l=v[v.length-1]; sc.svg.appendChild(el("text",{x:sc.x(l.k),y:sc.y(l.v)-8,fill:o.color,"font-size":10,"text-anchor":"middle"},l.v.toFixed(3)));} } }
// range mark honoring H/L style
// caps: capHiLo=true → High red / Low green (used for H/L 1 เดือน only);
// otherwise caps use the series color (H/L 6 เดือนหน้า stays teal as before)
const HICOL = DN, LOCOL = UP;
function drawRangeMark(sc,x,hi,lo,o){
  const yh=sc.y(hi),yl=sc.y(lo),w=o.width,col=o.color,st=o.style||state.hlStyle;
  const da=o.dash?{"stroke-dasharray":o.dash}:{};
  const hc=o.capHiLo?HICOL:col, lc=o.capHiLo?LOCOL:col;
  if(st==="box"){
    sc.svg.appendChild(el("rect",{x:x-w,y:Math.min(yh,yl),width:w*2,height:Math.abs(yl-yh)||1,fill:col,"fill-opacity":o.fill!=null?o.fill:0.14,stroke:col,"stroke-opacity":o.capHiLo?0.25:0.55,"stroke-width":1,rx:2,...da}));
    if(o.capHiLo){ sc.svg.appendChild(el("line",{x1:x-w,y1:yh,x2:x+w,y2:yh,stroke:HICOL,"stroke-width":2,...da})); sc.svg.appendChild(el("line",{x1:x-w,y1:yl,x2:x+w,y2:yl,stroke:LOCOL,"stroke-width":2,...da})); }
  } else if(st==="hilo"){
    sc.svg.appendChild(el("line",{x1:x-w,y1:yh,x2:x+w,y2:yh,stroke:hc,"stroke-width":o.lw||2.4,...da}));
    sc.svg.appendChild(el("line",{x1:x-w,y1:yl,x2:x+w,y2:yl,stroke:lc,"stroke-width":o.lw||2.4,...da}));
  } else { // ibeam
    sc.svg.appendChild(el("line",{x1:x,y1:yh,x2:x,y2:yl,stroke:col,"stroke-width":o.lw||2,opacity:o.vopacity!=null?o.vopacity:1,...da}));
    sc.svg.appendChild(el("line",{x1:x-w,y1:yh,x2:x+w,y2:yh,stroke:hc,"stroke-width":o.lw||2.2,...da}));
    sc.svg.appendChild(el("line",{x1:x-w,y1:yl,x2:x+w,y2:yl,stroke:lc,"stroke-width":o.lw||2.2,...da}));
  }
}
// 1-month High/Low per contract (orange)
function drawSeriesHL(sc,cur,hi,lo,o){ const w=sc.colW*(state.hlStyle==="box"?0.12:0.11),col=o.color||C_1M; for(let k=0;k<cur.length;k++){ const h=hi[k],l=lo[k]; if(h==null||l==null||h<=l)continue; const x=sc.x(k); drawRangeMark(sc,x,h,l,{width:w,color:col,lw:1.4,vopacity:0.28,fill:0.12,dash:o.dash,capHiLo:true}); if(o.values){ sc.svg.appendChild(el("text",{x:x-w-3,y:sc.y(h)-3,fill:HICOL,"font-size":8,"text-anchor":"end",opacity:0.95},h.toFixed(2))); sc.svg.appendChild(el("text",{x:x-w-3,y:sc.y(l)+10,fill:LOCOL,"font-size":8,"text-anchor":"end",opacity:0.95},l.toFixed(2))); } } }
// BB H/L: แถบต่อเนื่องจาก H/L จริง — spot ในอดีต/ปัจจุบัน ต่อกับ H/L 1 เดือนของ future
// เป็น price envelope จาก H/L จริง ไม่ใช่ Bollinger ที่คำนวณจากค่าเฉลี่ยและส่วนเบี่ยงเบนมาตรฐาน
function drawHLBand(sc,hi,lo,o={}){ const col=o.color||C_1M; let seg=[];
  const flush=()=>{ if(seg.length>1){ const up=seg.map(p=>`${sc.x(p.k).toFixed(1)},${sc.y(p.h).toFixed(1)}`), dn=[...seg].reverse().map(p=>`${sc.x(p.k).toFixed(1)},${sc.y(p.l).toFixed(1)}`);
      sc.svg.appendChild(el("polygon",{points:up.concat(dn).join(" "),fill:col,opacity:o.opacity||0.10,"data-line":"bbhl"}));
      sc.svg.appendChild(el("polyline",{points:up.join(" "),fill:"none",stroke:col,"stroke-width":1.2,opacity:0.75}));
      sc.svg.appendChild(el("polyline",{points:[...dn].reverse().join(" "),fill:"none",stroke:col,"stroke-width":1.2,opacity:0.75})); } seg=[]; };
  for(let k=0;k<Math.max(hi.length,lo.length);k++){ const h=hi[k],l=lo[k]; if(h==null||l==null||!isFinite(h)||!isFinite(l)||h<=l)flush(); else seg.push({k,h:+h,l:+l}); } flush(); }
// 6-month-ahead window High/Low (teal) + mean line
function drawWindowBars(sc,wins,o){ const w=sc.colW*(state.hlStyle==="box"?0.22:0.2),col=o.color||C_WIN; wins.forEach(x0=>{ if(!x0.ok)return; const x=sc.x(x0.k); if(o.bars!==false)drawRangeMark(sc,x,x0.hi,x0.lo,{width:w,color:col,lw:2,dash:o.dash}); if(o.mean&&o.meanTick!==false)sc.svg.appendChild(el("line",{x1:x-w,y1:sc.y(x0.mean),x2:x+w,y2:sc.y(x0.mean),stroke:C_MEAN,"stroke-width":1.5,"stroke-dasharray":"2 3"})); if(o.showBase){ const bc=col===C_PAST?C_PAST:(x0.base>=x0.mean?UP:DN); sc.svg.appendChild(el("line",{x1:x-w,y1:sc.y(x0.base),x2:x+w,y2:sc.y(x0.base),stroke:bc,"stroke-width":4})); if(o.showPct){ const pos=x0.hi>x0.lo?(x0.base-x0.lo)/(x0.hi-x0.lo)*100:50; sc.svg.appendChild(el("text",{x:x+w+4,y:sc.y(x0.base)+4,fill:bc,"font-size":9},pos.toFixed(0)+"%")); } } if(o.values){ sc.svg.appendChild(el("text",{x:x,y:sc.y(x0.hi)-4,fill:col,"font-size":8,"text-anchor":"middle"},x0.hi.toFixed(2))); sc.svg.appendChild(el("text",{x:x,y:sc.y(x0.lo)+11,fill:col,"font-size":8,"text-anchor":"middle"},x0.lo.toFixed(2))); } }); if(o.meanLine){ const pl=polyline(wins.map(x0=>x0.mean),sc.x,sc.y,{stroke:C_MEAN,"stroke-width":1.6,"stroke-dasharray":"5 4"}); if(pl)sc.svg.appendChild(pl); } }
function drawDiffLine(sc,diff){ const pl=polyline(diff,sc.x,sc.y,{stroke:C_ACCENT,"stroke-width":2.4}); if(pl)sc.svg.appendChild(pl); diff.forEach((v,k)=>{ if(v==null)return; sc.svg.appendChild(el("circle",{cx:sc.x(k),cy:sc.y(v),r:2.6,fill:v>=0?UP:DN})); sc.svg.appendChild(el("text",{x:sc.x(k),y:sc.y(v)+(v>=0?-6:13),fill:v>=0?UP:DN,"font-size":8,"text-anchor":"middle"},fmtDiff(v))); }); }
function drawDiffBars(sc,diff){ diff.forEach((v,k)=>{ if(v==null)return; const x=sc.x(k),col=v>=0?UP:DN; sc.svg.appendChild(el("line",{x1:x,y1:sc.y(0),x2:x,y2:sc.y(v),stroke:col,"stroke-width":8,opacity:0.85})); sc.svg.appendChild(el("text",{x:x,y:sc.y(v)+(v>=0?-5:13),fill:col,"font-size":8,"text-anchor":"middle"},fmtDiff(v))); }); const pl=polyline(diff,sc.x,sc.y,{stroke:C_ACCENT,"stroke-width":1.4}); if(pl)sc.svg.appendChild(pl); }
function empty(sc,msg){ const vb=sc.svg.getAttribute("viewBox").split(" "); sc.svg.appendChild(el("text",{x:vb[2]/2,y:vb[3]/2,fill:"#fb923c","font-size":12,"text-anchor":"middle"},msg||"ยังไม่มี snapshot อดีต")); }
const diffUnit = () => state.diffMode==="pct"?"%":"$";

// ═══════════════ SYSTEMS ═══════════════
function renderRoad(cur,past){
  const c=computeRoad(cur),p=past?computeRoad(past.cur):null;
  const cv=c.map(o=>o.v),pv=p?p.map(o=>o.v):[];
  const hl=state.showSeriesHL,cHi=state.hi,cLo=state.lo,pHi=past?past.hi:null,pLo=past?past.lo:null;
  const legC=[{color:C_PRICE,label:"ราคา"},{color:C_SPOT,label:"spot",dash:"6 3"}]; if(hl)legC.push({color:C_1M,label:"H/L 1 เดือน"});
  scChart("chartCurrent",N,yDomain([cv,hl?cHi:[],hl?cLo:[],spotArr()]),{bg:true,legend:legC,spot:state.spot,spotSlot:true,spotConnectTo:cv.find(v=>v!=null)},sc=>{ if(hl)drawSeriesHL(sc,cur,cHi,cLo,{values:state.show1mValues}); drawLine(sc,c,{color:C_PRICE,dots:true,values:true}); });
  scChart("chartPast",N,past?yDomain([pv,hl&&pHi?pHi:[],hl&&pLo?pLo:[],spotArr()]):[0,1],{bg:true,legend:[{color:C_PAST,label:"ราคาอดีต"},{color:C_SPOT,label:"spot"}],spot:state.spot,spotSlot:true,spotConnectTo:pv.find(v=>v!=null)},sc=>{ if(!p)return empty(sc); if(hl&&pHi)drawSeriesHL(sc,past.cur,pHi,pLo,{color:C_PAST,values:state.show1mValues}); drawLine(sc,p,{color:C_PAST,dots:true,values:true}); });
  scChart("chartCompare",N,yDomain([cv,pv,spotArr()]),{bg:true,legend:[{color:C_PRICE,label:"ปัจจุบัน"},{color:C_PAST,label:"อดีต",dash:"5 4"},{color:C_SPOT,label:"spot"}],spot:state.spot,spotSlot:true,spotConnectTo:cv.find(v=>v!=null)},sc=>{ if(!p)return empty(sc); drawLine(sc,p,{color:C_PAST,dash:"5 4",label:true}); drawLine(sc,c,{color:C_PRICE,dots:true,values:true}); });
  const d=p?diffOf(cv,pv):[];
  scChart("chartDiff",N,d.some(v=>v!=null)?symmetric(d):[-0.1,0.1],{bg:false,zero:true,legend:[{color:UP,label:"แพงขึ้น"},{color:DN,label:"ถูกลง"}],yUnit:diffUnit(),priceRows:{now:cv,past:pv}},sc=>d.some(v=>v!=null)?drawDiffBars(sc,d):empty(sc,"ต้องมีทั้งปัจจุบันและอดีต"));
}
function radarLegend(withPast){ const l=[{color:C_WIN,label:"H/L 6 เดือนหน้า"},{color:C_1M,label:"H/L 1 เดือน"},{color:C_MEAN,label:"mean",dash:"5 3"},{color:C_SPOT,label:"spot",dash:"6 3"}]; if(withPast)l.push({color:C_PAST,label:"อดีต",dash:"4 4"}); return l; }
function renderRadar(cur,past){
  const w=computeRadar(cur),pw=past?computeRadar(past.cur):null;
  const hl=state.showSeriesHL,cHi=state.hi,cLo=state.lo;
  scChart("chartCurrent",N,yDomain([spanHL(w),hl?cHi:[],hl?cLo:[],spotArr()]),{bg:true,legend:radarLegend(false),spot:state.spot,spotSlot:true,spotConnectTo:cur.find(v=>v!=null)},sc=>{ if(hl)drawSeriesHL(sc,cur,cHi,cLo,{values:state.show1mValues}); drawWindowBars(sc,w,{color:C_WIN,mean:true,meanLine:true,showBase:true,showPct:true,values:state.show1mValues}); });
  scChart("chartPast",N,past?yDomain([spanHL(pw),hl&&past.hi?past.hi:[],hl&&past.lo?past.lo:[],spotArr()]):[0,1],{bg:true,legend:radarLegend(false),spot:state.spot,spotSlot:true,spotConnectTo:past?past.cur.find(v=>v!=null):null},sc=>{ if(!pw)return empty(sc); if(hl&&past.hi)drawSeriesHL(sc,past.cur,past.hi,past.lo,{color:C_PAST,values:state.show1mValues}); drawWindowBars(sc,pw,{color:C_WIN,mean:true,meanLine:true,showBase:true}); });
  scChart("chartCompare",N,yDomain([spanHL(w),pw?spanHL(pw):[],spotArr()]),{bg:true,legend:radarLegend(true),spot:state.spot,spotSlot:true,spotConnectTo:cur.find(v=>v!=null)},sc=>{ if(!pw)return empty(sc); drawWindowBars(sc,pw,{color:C_PAST,dash:"4 4",showBase:true}); drawWindowBars(sc,w,{color:C_WIN,showBase:true,mean:true,meanLine:true}); });
  const d=pw?diffOf(w.map(x=>x.base),pw.map(x=>x.base)):[];
  scChart("chartDiff",6,d.some(v=>v!=null)?symmetric(d):[-0.1,0.1],{bg:false,zero:true,legend:[{color:UP,label:"base แพงขึ้น"},{color:DN,label:"ถูกลง"}],yUnit:diffUnit(),priceRows:{now:w.map(x=>x.base),past:pw?pw.map(x=>x.base):[]}},sc=>d.some(v=>v!=null)?drawDiffBars(sc,d):empty(sc,"ต้องมีทั้งปัจจุบันและอดีต"));
}
// ═══════════════ RoadRadar: แกนเวลา อดีต · ปัจจุบัน · อนาคต + Seasonal + เหตุการณ์ข้างหน้า ═══════════════
// แกน x เป็นเดือนต่อเนื่อง: อดีต = spot ย้อนหลัง RR_PAST_MONTHS เดือน · ปัจจุบัน = spot เดือนนี้ · อนาคต = ราคา future 12 สัญญา (เดือนส่งมอบ)
const RR_PAST_MONTHS=2, RR_MONTH_BACK=6, C_SEAS="#a3e635", C_SPOTW="#f8fafc", C_PASTL="#93c5fd";   // RoadRadar: spot = ขาว · อดีต = ฟ้าอ่อน
const RR_Z={past:{col:"#94a3b8",bg:0.08,label:"Spot History"},now:{col:C_SPOT,bg:0.13,label:"Now"},future:{col:C_PRICE,label:"Futures"}};
const RR_LV={urgent:"#f87171",warn:"#fbbf24",info:"#94a3b8"};
function rrCols(){
  const t=todayUTC(), y=t.getUTCFullYear(), m=t.getUTCMonth()+1, out=[];
  for(let back=RR_PAST_MONTHS;back>=0;back--){ let mm=m-back, yy=y; while(mm<1){ mm+=12; yy--; } out.push({yr:yy,mon:mm,zone:back?"past":"now"}); }
  const p0=symParse(state.syms[0]);
  if(p0){ const gap=(p0.yr*12+p0.mon)-(y*12+m)-1;                  // เดือนที่หายไประหว่างเดือนนี้กับสัญญาแรก (สัญญาหมดอายุแล้ว) — ใส่ให้ถ้าขาด 1–2 เดือน
    if(gap>=1&&gap<=2)for(let g=1;g<=gap;g++){ let mm=m+g, yy=y; while(mm>12){ mm-=12; yy++; } out.push({yr:yy,mon:mm,zone:"future",gap:true,sym:"NG"+MON_CODE[mm]+String(yy).slice(2)}); } }
  for(let k=0;k<N;k++){ const p=symParse(state.syms[k]); out.push({yr:p?p.yr:null,mon:p?p.mon:monthForK(k),zone:"future",k}); }
  return out;
}
// วันที่ → ตำแหน่ง x ภายในช่องของเดือนนั้น (null = เดือนนั้นไม่อยู่บนแกน)
function rrXDate(cols,colX,colW,ms){ const d=new Date(ms), yy=d.getUTCFullYear(), mm=d.getUTCMonth()+1; const i=cols.findIndex(c=>c.yr===yy&&c.mon===mm); if(i<0)return null; const dim=new Date(Date.UTC(yy,mm,0)).getUTCDate(); return colX(i)-colW/2+colW*((d.getUTCDate()-0.5)/dim); }
const rrISO=ms=>new Date(ms).toISOString().slice(0,10);
function rrDateEN(iso,withYear=false){
  const [year,month,day]=iso.split("-");
  return Number(day)+" "+MONTH_SHORT[Number(month)]+(withYear?" "+year:"");
}
// ราคา spot ตอนนี้ = Pepperstone สดจาก MT5 (สำรอง: TradingView PEPPERSTONE:NATGAS → ราคาล่าสุดที่ backend บันทึก)
function rrSpotNow(){
  if(state.spot!=null) return {v:state.spot,src:state.spotSrc==="mt5"?"Pepperstone (MT5 สด)":"Pepperstone (TradingView)",live:true};
  const h=state.spotHist; if(h&&h.last_price!=null) return {v:+h.last_price,src:"Pepperstone (ล่าสุดที่บันทึก "+String(h.last_at||"").replace("T"," ").slice(0,16)+" UTC)",live:false};
  return null;
}
function rrSeasonVals(cols){ const s=state.spotSeas; if(!s||!s.months||!planShow("seasonal"))return null; const v=cols.map(c=>{ const m=s.months[String(c.mon)]; return m&&m.avg!=null?+m.avg:null; }); return v.some(x=>x!=null)?v:null; }
// เทียบเส้น Seasonal กับราคา spot วันนี้และต่อระดับราคาที่รอยต่อปี
const rrPctBase=()=>{ try{ return localStorage.getItem("rr.seas.pctbase")==="now"?"now":"tv"; }catch{ return "tv"; } };
const rrPctBaseSet=v=>{ try{ localStorage.setItem("rr.seas.pctbase",v); }catch{} };
function rrSeasonPct(ms){ const d=state.spotSeas&&state.spotSeas.daily; if(!d||!d.pct)return null; if(!d._ix){ d._ix={}; d.md.forEach((k,i)=>{ d._ix[k]=i; }); } let k=rrISO(ms).slice(5); if(k==="02-29"&&d._ix[k]==null)k="02-28"; const i=d._ix[k]; return i==null||d.pct[i]==null?null:d.pct[i]/100; }
function rrSeasonProj(cols,xDate,anchor,range){
  const daily=state.spotSeas?.daily;
  if(!daily?.pct||!planShow("seasonal")||!Number.isFinite(anchor))return null;
  const today=todayUTC(), year=today.getUTCFullYear(), base=rrSeasonPct(today.getTime());
  const yearEnd=rrSeasonPct(Date.UTC(year,11,31));
  if(base==null||base<=-1||yearEnd==null||yearEnd<=-1)return null;
  const first=cols[0], last=cols[cols.length-1];
  const {t0,t1}=range||{t0:Date.UTC(first.yr,first.mon-1,1),t1:Date.UTC(last.yr,last.mon,1)};
  const out=[];
  for(let ms=t0;ms<t1;ms+=864e5){
    const date=new Date(ms), yr=date.getUTCFullYear(), p=rrSeasonPct(ms), x=xDate(ms);
    if(x==null||p==null){ out.push(null); continue; }
    const v=anchor/(1+base)*(1+yearEnd)**(yr-year)*(1+p);
    const i=cols.findIndex(c=>c.yr===yr&&c.mon===date.getUTCMonth()+1);
    out.push({x,v,ms,p,c:cols[i],i});
  }
  return out.some(Boolean)?out:null;
}
function rrSeasonPctTip(mon){
  const d=state.spotSeas&&state.spotSeas.daily; if(!d||!d.pct)return rrSeasonTip(mon);
  const k=String(mon).padStart(2,"0")+"-15", i=d.md.indexOf(k), f=v=>v==null?"—":(v>=0?"+":"")+(+v).toFixed(1)+"%";
  return "Seasonal "+TH_MON[mon]+" (กลางเดือน 15 "+TH_MON[mon]+"): เฉลี่ย "+f(d.pct[i])+" จากต้นปี · "+(d.years||[]).map(y=>y+" "+f(d.pct_by_year[y][i])).join(" · ")+"\n(แบบ TradingView Seasonals: % จากราคาปิดวันแรกของแต่ละปี แล้วเฉลี่ย 3 ปี)";
}
function rrSeasonTip(mon){ const s=state.spotSeas, m=s&&s.months&&s.months[String(mon)]; if(!m||m.avg==null)return "Seasonal "+MONTH_SHORT[mon]+": ไม่มีข้อมูล"; return "Seasonal "+TH_MON[mon]+" = "+(+m.avg).toFixed(3)+" · "+(s.years||[]).map(y=>m.by_year[y]?y+" "+(+m.by_year[y].avg).toFixed(2)+" ("+m.by_year[y].n+" วัน)":y+" —").join(" · ")+(m.n_years<(s.years||[]).length?" · เฉลี่ยเฉพาะ "+m.n_years+" ปีที่มีข้อมูล":""); }

// ── ปฏิทินเหตุการณ์ (คำนวณจากวันที่ล้วน ไม่ต้องต่อเน็ต) ──
function rrNthWd(y,m,wd,n){ if(n>0){ const d=new Date(Date.UTC(y,m-1,1)); return Date.UTC(y,m-1,1+(wd-d.getUTCDay()+7)%7+(n-1)*7); } const d=new Date(Date.UTC(y,m,0)); return Date.UTC(y,m-1,d.getUTCDate()-(d.getUTCDay()-wd+7)%7); }
function rrObs(ms){ const wd=new Date(ms).getUTCDay(); return wd===6?ms-864e5:wd===0?ms+864e5:ms; }
function rrHolidays(y){ const ny=Date.UTC(y,0,1), nyWd=new Date(ny).getUTCDay(); return [
  ...(nyWd===6?[]:[[nyWd===0?ny+864e5:ny,"New Year's Day"]]),
  [rrNthWd(y,1,1,3),"Martin Luther King Jr. Day"],[rrNthWd(y,2,1,3),"Presidents' Day"],[easterUTC(y)-2*864e5,"Good Friday"],
  [rrNthWd(y,5,1,-1),"Memorial Day"],[rrObs(Date.UTC(y,5,19)),"Juneteenth"],[rrObs(Date.UTC(y,6,4)),"Independence Day"],
  [rrNthWd(y,9,1,1),"Labor Day"],[rrNthWd(y,11,4,4),"Thanksgiving"],[rrObs(Date.UTC(y,11,25)),"Christmas"]]; }
function rrUsDst(ms){ const y=new Date(ms).getUTCFullYear(); return ms>=rrNthWd(y,3,0,2)&&ms<rrNthWd(y,11,0,1); }
function rrPrevBiz(ms){ let d=ms; do{ d-=864e5; }while([0,6].includes(new Date(d).getUTCDay())||nymexHoliday(new Date(d))); return d; }
function rrEvents(cols){
  const t=todayUTC().getTime(), last=cols[cols.length-1], end=Date.UTC(last.yr||2100,last.mon||12,0), out=[], N7=rollN();
  const lv=(days,warnN)=>days<=1?"urgent":days<=(warnN||7)?"warn":"info";
  const add=(ms,o)=>{ if(ms<t||ms>end)return; const days=Math.round((ms-t)/864e5); out.push(Object.assign({ms,days,level:o.level||lv(days,o.warnN)},o)); };
  const hol={}; [new Date(t).getUTCFullYear(),new Date(t).getUTCFullYear()+1].forEach(y=>rrHolidays(y).forEach(([ms,n])=>{ hol[ms]=n; }));
  // 1) สัญญาหมดอายุ (last trade) — 3 สัญญาถัดไป
  for(let k=0;k<3&&k<N;k++){ const sym=state.syms[k], e=contractExpiry(sym); if(!e)continue; const ms=e.getTime(), nx=state.syms[k+1];
    let det=`last trade ${thDate(rrISO(ms))} · options หมดอายุ ${thDate(rrISO(rrPrevBiz(ms)))} · หลังจากนี้สัญญาแรกบนกราฟเปลี่ยนเป็น ${nx?shortSym(nx):"สัญญาถัดไป"} · CFD ของโบรกจะ roll ราว ๆ ช่วงนี้ (ตรวจวัน roll จริงกับโบรก)`;
    const p=state.plan, rl=p&&p.ok&&p.roll; if(k===0&&rl&&rl.next_pos!=null&&p.pos!=null) det+=` · ตำแหน่งในกรอบแผนจะกระโดด ${p.pos.toFixed(0)}% → ${rl.next_pos.toFixed(0)}%${rl.changes_status?" (สถานะ ไม่BUY/ไม่SELL เปลี่ยน)":""}`;
    add(ms,{icon:"⏳",kind:"expiry",title:`${shortSym(sym)} หมดอายุ${k===0?" (สัญญาแรก)":""}`,detail:det,warnN:N7}); }
  // 2) รายงานสต็อกก๊าซ EIA — พฤหัส 10:30 ET (วันหยุดเลื่อนเป็นพุธ) · 2 ครั้งถัดไป
  { let d=t+((4-new Date(t).getUTCDay()+7)%7)*864e5, n=0; while(n<2){ let ms=d, moved=""; if(hol[ms]||nymexHoliday(new Date(ms))){ ms-=864e5; moved=" · เลื่อนเป็นวันพุธเพราะวันหยุด"; }
      const th=rrUsDst(ms)?"21:30":"22:30"; add(ms,{icon:"🛢️",kind:"eia",title:"รายงานสต็อกก๊าซ EIA",detail:`10:30 น. ET ≈ ${th} น. เวลาไทย${moved} · ตัวเลขต่างจากคาดการณ์มาก ราคามักกระชากแรง · วันหยุดอาจเลื่อนวัน (ตรวจตารางที่ ir.eia.gov/ngs/schedule.html)`,warnN:3}); d+=7*864e5; n++; } }
  // 3) ตลาด US หยุด (CME) — 120 วันข้างหน้า
  Object.keys(hol).map(Number).filter(ms=>ms-t<=120*864e5).forEach(ms=>add(ms,{icon:"🏖️",kind:"holiday",title:"ตลาด US หยุด — "+hol[ms],detail:"CME Globex ปิดหรือปิดเร็ว · สภาพคล่องต่ำ ราคาอาจกระโดด/spread กว้าง · swap อาจคิดข้ามวันหยุด",warnN:5}));
  // 4) จุดเปลี่ยนฤดูของตลาดก๊าซ (ข้อมูลประกอบ ไม่ใช่สัญญาณ)
  [new Date(t).getUTCFullYear(),new Date(t).getUTCFullYear()+1].forEach(y=>[
    [Date.UTC(y,3,1),"🌱","เริ่มฤดูอัดก๊าซเข้าคลัง (injection)","ดีมานด์ทำความร้อนลด สต็อกเริ่มเพิ่ม — ช่วงใบไม้ผลิราคามักอ่อน (แนวโน้มทั่วไป ไม่ใช่สัญญาณ)"],
    [Date.UTC(y,5,1),"🌀","เริ่มฤดูเฮอริเคนแอตแลนติก (ถึง 30 พ.ย.)","พายุในอ่าวเม็กซิโกกระทบทั้งฝั่งผลิตและส่งออก LNG — ติดตามข่าวพายุ"],
    [Date.UTC(y,10,1),"❄️","เริ่มฤดูดึงก๊าซออกจากคลัง (withdrawal)","ดีมานด์ทำความร้อนเริ่ม — สภาพอากาศหนาวมีผลกับราคามากขึ้น"]
  ].forEach(([ms,icon,title,detail])=>add(ms,{icon,kind:"season",title,detail,level:"info"})));
  return out.sort((a,b)=>a.ms-b.ms);
}
const rrLeft=d=>d<=0?"วันนี้":d===1?"พรุ่งนี้":"อีก "+d+" วัน";
const RR_WD=["อา.","จ.","อ.","พ.","พฤ.","ศ.","ส."];
// ── กราฟขยายรายวัน (ใต้กราฟ RoadRadar): อดีต 2 เดือน → เดือนนี้ → เดือนของสัญญาแรก · ทุกเส้นเป็นรายวัน
//    spot ปิด + สูง-ต่ำ · เฉลี่ยเคลื่อนที่ 7/14/30 วัน · Seasonal จากวันนี้ · Radar เดือนนี้ · สัญญาแรก + H/L 1 เดือน · เส้นเหลือง · เหตุการณ์ · ชี้เมาส์ดูทุกค่าของวันนั้น
// ═══════════════ RoadRadar: แกน % · แถบเลือกช่วง · Treemap ลากใส่กราฟ ═══════════════
const C_OV="#fb7185";
let rrDragging=false;                                              // กำลังลาก: renderAll หยุดชั่วคราว ไม่ให้กราฟถูกสร้างใหม่กลางทาง
const rrLS=(k,v)=>{ try{ if(v===undefined)return localStorage.getItem(k); if(v===null)localStorage.removeItem(k); else localStorage.setItem(k,v); }catch{} return null; };

// ── แกน % ของ Seasonal (ใช้ทั้งกราฟหลักและกราฟขยาย) — คลิกปุ่มสลับฐาน: แบบ TradingView (จากต้นปี) ⇄ จาก spot วันนี้
function rrPctAxis(svg,seasPts,o){
  const pts=(seasPts||[]).filter(Boolean); if(!pts.length)return; const {xa,RA,top,bot,dom,Y}=o, ny=todayUTC().getUTCFullYear()+1, today=pts.find(p=>p.ms===todayUTC().getTime()), spot=rrSpotNow()?.v??today?.v;
  if(!Number.isFinite(spot))return;
  const base=rrSeasonPct(todayUTC().getTime()), yearEnd=rrSeasonPct(Date.UTC(ny-1,11,31));
  if(base==null||yearEnd==null||base<=-1)return;
  const jan=spot*(1+yearEnd)/(1+base);
  const pb=rrPctBase()==="now"?{B:spot,short:"Spot",long:"0% = current spot "+spot.toFixed(2)}:{B:jan,short:"Jan "+String(ny).slice(2),long:"0% = Jan "+ny+" ("+jan.toFixed(2)+")"};
  if(pb.B<=0)return;
  const lo=dom[0]/pb.B-1, hi=dom[1]/pb.B-1;
  const steps=[0.005,0.01,0.02,0.025,0.05,0.1,0.2,0.25,0.5,1,2,5];
  const st=steps.find(v=>(hi-lo)/v<=10)||Math.ceil((hi-lo)/10);
  svg.appendChild(el("line",{x1:xa,y1:top,x2:xa,y2:bot,stroke:C_SEAS,"stroke-width":1,opacity:0.5}));
  for(let i=Math.ceil(lo/st-1e-9);i*st<=hi+1e-9;i++){ const v=i*st, yy=Y(pb.B*(1+v)); svg.appendChild(el("line",{x1:xa,y1:yy,x2:xa+4,y2:yy,stroke:C_SEAS,"stroke-width":1}));
    svg.appendChild(el("text",{x:xa+6,y:yy+3.5,fill:C_SEAS,"font-size":i===0?9:8.5,"font-weight":i===0?"bold":"normal","paint-order":"stroke",stroke:"#0a0e1a","stroke-width":3,"data-pct":v},(v>0?"+":"")+Number((v*100).toFixed(1))+"%")); }
  const g=el("g",{style:"cursor:pointer"}); g.appendChild(el("title",{},"Seasonal % · "+pb.long+"\nClick to switch between year start and current spot"));
  g.appendChild(el("rect",{x:xa+1,y:bot+3,width:RA-2,height:24,rx:4,fill:C_SEAS,"fill-opacity":0.12,stroke:C_SEAS,"stroke-opacity":0.5}));
  g.appendChild(el("text",{x:xa+RA/2,y:bot+13,fill:C_SEAS,"font-size":8,"font-weight":"bold","text-anchor":"middle"},"% ⇄")); g.appendChild(el("text",{x:xa+RA/2,y:bot+23,fill:C_SEAS,"font-size":6.8,"text-anchor":"middle"},pb.short));
  g.addEventListener("click",()=>{ rrPctBaseSet(rrPctBase()==="now"?"tv":"now"); renderAll(); }); svg.appendChild(g);
}
// ── ประวัติ spot เต็ม (ย้อนถึง 2015 จาก TradingView) — ดึงเมื่อเลือกช่วงที่เก่ากว่าที่มี
async function rrFullEnsure(){
  if(state.sfBusy||Date.now()-(state.sfAt||0)<(state.spotFull?3600e3:60e3))return; state.sfBusy=true;
  try{ const r=await fetch("/api/mt5/spot_hist",{cache:"no-store"}), j=r.ok?await r.json():null; if(j&&j.ok&&Array.isArray(j.d))state.spotFull=j.d.map((d,i)=>({date:d,close:j.c[i],high:j.h[i],low:j.l[i]})); }catch{}
  state.sfAt=Date.now(); state.sfBusy=false; if(state.system==="combo")renderAll();
}
function rrDailyAll(){ const a=state.spotFull||[], b=(state.spotHist&&state.spotHist.daily)||[]; if(!a.length)return b; const f=b.length?b[0].date:"9999"; return a.filter(r=>r.date<f).concat(b); }
function rrSerRange(t0,t1){
  const lo=rrISO(t0), td=todayISO(), hi=rrISO(t1), out=rrDailyAll().filter(r=>r.date>=lo&&r.date<hi&&r.date<=td&&r.close!=null).map(r=>({date:r.date,ms:Date.parse(r.date+"T00:00:00Z"),v:+r.close,lo:r.low,hi:r.high})), sn=rrSpotNow();
  if(sn&&sn.live&&td>=lo&&td<hi){ const i=out.findIndex(r=>r.date===td), o=i>=0?out[i]:null, pt={date:td,ms:Date.parse(td+"T00:00:00Z"),v:sn.v,live:true,lo:o&&o.lo!=null?Math.min(+o.lo,sn.v):null,hi:o&&o.hi!=null?Math.max(+o.hi,sn.v):null}; if(i>=0)out[i]=pt; else out.push(pt); }
  return out;
}
// ── แถบเลือกช่วง (ลากหัวซ้าย/ขวา หรือลากแถบขาวตรงกลาง)
function rrSlider(host,o){
  const pc=v=>(v-o.min)/(o.max-o.min)*100, w=document.createElement("div"); w.className="rr-sl"; w.dataset.sl=o.id;
  w.innerHTML=`<div class="rr-sl-n">${o.name}</div><div class="rr-sl-b"><div class="rr-sl-t">${o.ticks.map(t=>`<span style="left:${pc(t[0])}%" class="${t[0]>=o.a-1e-9&&t[0]<=o.b+1e-9?"on":""}">${t[1]}</span>`).join("")}</div><div class="rr-sl-r"><i class="rr-sl-m"><em></em></i><b class="rr-sl-h" data-h="a"></b><b class="rr-sl-h" data-h="b"></b></div></div><div class="rr-sl-v"></div>`;
  host.appendChild(w); const tr=w.querySelector(".rr-sl-r"), mid=w.querySelector(".rr-sl-m"), [ha,hb]=w.querySelectorAll(".rr-sl-h"), lab=w.querySelector(".rr-sl-v"); let a=o.a,b=o.b;
  const paint=()=>{
    const start=pc(a), end=pc(b);
    ha.style.left=start+"%";
    hb.style.left=end+"%";
    mid.style.left=start+"%";
    mid.style.width=(end-start)+"%";
    // Keep both handles reachable when the user selects a single seasonal year.
    tr.classList.toggle("rr-sl-stacked",o.id==="years"&&a===b);
    lab.textContent=o.fmt(a,b);
  };
  paint();
  const start=(e,k)=>{ e.preventDefault(); e.stopPropagation(); rrDragging=true; const W=tr.getBoundingClientRect().width||1, x0=e.clientX, a0=a, b0=b, sn=o.snap||(v=>v);
    const mv=ev=>{ const d=(ev.clientX-x0)/W*(o.max-o.min); if(k==="a")a=sn(Math.max(o.min,Math.min(a0+d,b-o.span))); else if(k==="b")b=sn(Math.min(o.max,Math.max(b0+d,a+o.span))); else { const q=Math.max(o.min-a0,Math.min(d,o.max-b0)); a=sn(a0+q); b=sn(b0+q); } paint(); };
    const up=()=>{ window.removeEventListener("pointermove",mv); window.removeEventListener("pointerup",up); window.removeEventListener("pointercancel",up); rrDragging=false; if(a!==a0||b!==b0)o.on(a,b); else renderAll(); };
    window.addEventListener("pointermove",mv); window.addEventListener("pointerup",up); window.addEventListener("pointercancel",up); };
  ha.addEventListener("pointerdown",e=>start(e,"a")); hb.addEventListener("pointerdown",e=>start(e,"b")); mid.addEventListener("pointerdown",e=>start(e,"m"));
}
// ปีที่ใช้คิด Seasonal (ค่าเริ่มต้น = 3 ปีเต็มล่าสุด)
function rrSeasYears(){ const ly=todayUTC().getUTCFullYear()-1, m=String(rrLS("rr.seas.years")||"").match(/^(\d{4})-(\d{4})$/); if(m){ const a=Math.max(2015,+m[1]), b=Math.min(ly,+m[2]); if(a<=b)return {a,b,set:true}; } return {a:ly-2,b:ly,set:false}; }
function rrSeasonYearCount(){
  return state.spotSeas?.daily?.years?.length||state.spotSeas?.years?.length||3;
}
const rrSeasName=()=>`Seasonal ${rrSeasonYearCount()} ปี`;
const rrSeasonLabel=()=>`Seasonal ${rrSeasonYearCount()}Y`;
const rrSpotAvgLabel=days=>`Spot Avg ${days}D`;
// Alert เส้น Seasonal: ดูทิศทาง 7/14/30 วันของแต่ละปี แล้วใช้ spot เทียบ Avg14 เป็นตัวยืนยันเท่านั้น
function rrSeasonFwd(arr,days){
  const d=state.spotSeas&&state.spotSeas.daily; if(!d||!d.md||!arr)return null;
  if(!d._ix){ d._ix={}; d.md.forEach((k,i)=>{ d._ix[k]=i; }); }
  const at=ms=>{ let k=rrISO(ms).slice(5); if(k==="02-29")k="02-28"; const i=d._ix[k], v=i==null?null:arr[i]; return v==null?null:+v/100; };
  const t0=todayUTC().getTime(), t1=t0+days*864e5, p0=at(t0), p1=at(t1); if(p0==null||p1==null)return null;
  if(new Date(t0).getUTCFullYear()===new Date(t1).getUTCFullYear())return (1+p1)/(1+p0)-1;
  const pe=at(Date.UTC(new Date(t0).getUTCFullYear(),11,31)); return pe==null?null:(1+pe)/(1+p0)*(1+p1)-1;
}
function rrSeasonAlert(){
  const d=state.spotSeas&&state.spotSeas.daily, sn=rrSpotNow(), a14=spotAvgCalc(14); if(!d||!d.pct||!sn||!a14)return null;
  const hs=[7,14,30], av={}; hs.forEach(n=>{ av[n]=rrSeasonFwd(d.pct,n); });
  const yrs=(d.years||[]).map(String), by={}; hs.forEach(n=>{ by[n]=yrs.map(y=>rrSeasonFwd(d.pct_by_year&&d.pct_by_year[y],n)).filter(v=>v!=null); });
  if(av[7]==null||av[14]==null||av[30]==null||!by[14].length)return null;
  const eps=.005, near=av[7]>eps?"up":av[7]<-eps?"down":"flat", far=av[30]>eps?"up":av[30]<-eps?"down":"flat";
  let kind="mixed", icon="🟡", title="ทิศทางยังไม่ชัด", color="#fbbf24";
  if(near==="down"&&far==="up"){ kind="turnup"; title="ระวังอ่อนตัวก่อน แล้วมีโอกาสฟื้น"; }
  else if(near==="up"&&far==="down"){ kind="turndown"; title="ระวังขึ้นก่อน แล้วมีโอกาสอ่อน"; }
  else if(near==="down"){ kind="down"; icon="🔴"; title="ระวังอ่อนตัว"; color="#fb7185"; }
  else if(near==="up"){ kind="up"; icon="🟢"; title="จับตาฟื้นตัว"; color="#34d399"; }
  const vote=by[14].reduce((o,v)=>{ if(v>eps)o.up++; else if(v<-eps)o.down++; else o.flat++; return o; },{up:0,down:0,flat:0});
  const gap=sn.v/a14.avg-1, confirm=(near==="up"&&gap>=eps)||(near==="down"&&gap<=-eps), agree=Math.max(vote.up,vote.down,vote.flat), confidence=confirm&&agree===by[14].length?"ปานกลาง":"ต่ำ";
  return {kind,icon,title,color,av,years:yrs,vote,gap,confirm,confidence,spot:sn.v,a14,down:a14.avg*(1-eps),up:a14.avg*(1+eps)};
}
// ช่วงเวลาของกราฟขยายรายวัน (null = อัตโนมัติ: 2 เดือนก่อน → สิ้นเดือนของสัญญาแรก)
function rrDetailRange(auto,max){ const m=String(rrLS("rr.detail.range")||"").match(/^(\d{4}-\d\d-\d\d),(\d{4}-\d\d-\d\d)$/), td=todayUTC().getTime(); if(!m)return Object.assign({set:false},auto);
  let a=Date.parse(m[1]+"T00:00:00Z"), b=Date.parse(m[2]+"T00:00:00Z"); a=Math.max(Date.UTC(2015,0,1),Math.min(a,td-10*864e5)); b=Math.min(max,Math.max(b,a+14*864e5)); return {t0:a,t1:b,set:true}; }

// ── ข้อมูลที่ลากใส่กราฟ: ราคาปิดรายวันของสัญญาแรก
const rrOvAll=()=>{ try{ return JSON.parse(rrLS("rr.ov")||"{}")||{}; }catch{ return {}; } };
function rrOvSet(key,dates,replace){ const o=rrOvAll(), f=state.futHist; if(!f)return; const old=!replace&&o[key]&&o[key].sym===f.sym&&Array.isArray(o[key].dates)?o[key].dates:[]; const d=[...new Set([...old,...dates])].sort(); if(d.length)o[key]={sym:f.sym,dates:d}; else delete o[key]; rrLS("rr.ov",JSON.stringify(o)); }
function rrOvClear(key){ const o=rrOvAll(); if(key)delete o[key]; rrLS("rr.ov",JSON.stringify(key?o:{})); renderAll(); }
function rrOv(key){ const o=rrOvAll()[key], f=state.futHist; if(!o||!f||o.sym!==f.sym||!Array.isArray(o.dates))return null; const by={}; f.daily.forEach(r=>{ by[r.date]=r; }); const pts=o.dates.filter(d=>by[d]).map(d=>({date:d,ms:Date.parse(d+"T00:00:00Z"),v:+by[d].close})); return pts.length?{sym:o.sym,pts}:null; }
const rrOvVals=ov=>ov?ov.pts.map(p=>p.v):[];
function rrOvDraw(svg,key,ov,xf,yf,cx,cy,tip){
  svg.setAttribute("data-rrdrop",key); if(!ov)return; const P=ov.pts.map(p=>({p,x:xf(p),y:yf(p)})).filter(o=>o.x!=null&&o.y!=null);
  if(P.length>1)svg.appendChild(el("polyline",{points:P.map(o=>o.x.toFixed(1)+","+o.y.toFixed(1)).join(" "),fill:"none",stroke:C_OV,"stroke-width":1.8,"stroke-linejoin":"round","data-ov":key}));
  P.forEach(o=>{ const c=el("circle",{cx:o.x,cy:o.y,r:P.length>12?2.2:3.6,fill:C_OV,stroke:"#0a0e1a","stroke-width":0.8,"data-ovp":o.p.date}); c.appendChild(el("title",{},ov.sym+" ปิด "+thDate(o.p.date)+" "+o.p.v.toFixed(3)+(tip?tip(o.p):""))); svg.appendChild(c); });
  const g=el("g",{style:"cursor:pointer","data-ovx":key}); g.appendChild(el("title",{},"เอา "+ov.sym+" ที่ลากมาออกจากกราฟนี้")); const t="✕ "+ov.sym+" ปิด "+ov.pts.length+" วัน"+(P.length<ov.pts.length?" (อยู่ในกราฟ "+P.length+")":"");
  g.appendChild(el("rect",{x:cx,y:cy,width:t.length*5.4+10,height:15,rx:7,fill:"#0a0e1a",stroke:C_OV,"stroke-width":1,opacity:0.95})); g.appendChild(el("text",{x:cx+6,y:cy+11,fill:C_OV,"font-size":9.5,"font-weight":"bold"},t)); g.addEventListener("click",()=>rrOvClear(key)); svg.appendChild(g);
}
// กราฟแกนสัญญา (Road/Radar/Diff): วางในช่องของสัญญานั้น กระจายตามวันที่จากซ้ายไปขวา · กราฟ Diff = ราคาตอนนี้ − ราคาปิดวันนั้น
function rrOvCol(svg,key,ov,xf,Y,colW,isDiff,cx,cy){ const k=ov?state.syms.findIndex(s=>shortSym(s)===ov.sym):-1, n=ov?ov.pts.length:0, val=p=>isDiff?rrOvDiff(ov,p):p.v;
  rrOvDraw(svg,key,k<0?null:ov,p=>xf(k)+(n>1?ov.pts.indexOf(p)/(n-1)-0.5:0)*colW*0.8,p=>{ const v=val(p); return v==null?null:Y(v); },cx,cy,isDiff?p=>" · ตอนนี้ − ปิดวันนั้น = "+fmtDiff(val(p)):null); }
function rrOvDiff(ov,p){ const k=state.syms.findIndex(s=>shortSym(s)===ov.sym), c=k<0?null:state.cur[k]; return c==null?null:diffOf([c],[p.v])[0]; }

// ── Treemap: ราคาปิดสัญญาแรกทุกวัน 2 เดือน (ขนาด = % เปลี่ยนจากวันก่อน · เขียวขึ้น แดงลง) + กราฟเส้น · เลือก/ลากใส่กราฟไหนก็ได้
const rrSel=new Set();
function rrSquarify(items,x,y,w,h){                                // items เรียงมากไปน้อย {a} → เติม x,y,w,h
  const tot=items.reduce((s,i)=>s+i.a,0); if(!tot)return; const k=w*h/tot; let rest=items.map(i=>({i,s:i.a*k}));
  const worst=(r,L)=>{ const S=r.reduce((s,e)=>s+e.s,0), mx=Math.max(...r.map(e=>e.s)), mn=Math.min(...r.map(e=>e.s)); return Math.max(L*L*mx/(S*S),S*S/(L*L*mn)); };
  while(rest.length){ const L=Math.min(w,h); let row=[rest[0]], n=1; while(n<rest.length&&worst([...row,rest[n]],L)<=worst(row,L)){ row.push(rest[n]); n++; }
    const S=row.reduce((s,e)=>s+e.s,0), t=S/L; let p=0; row.forEach(e=>{ const l=e.s/t; if(w>=h)Object.assign(e.i,{x,y:y+p,w:t,h:l}); else Object.assign(e.i,{x:x+p,y,w:l,h:t}); p+=l; }); if(w>=h){ x+=t; w-=t; } else { y+=t; h-=t; } rest=rest.slice(n); }
}
const RR_DROPS={combo:[["main","กราฟหลัก"],["d","ขยายรายวัน"],["m","ขยายรายเดือน"],["diff","Diff"]],road:[["chartCurrent","Current"],["chartPast","Past"],["chartCompare","Compare"],["chartDiff","Diff"]]}; RR_DROPS.radar=RR_DROPS.road;
const rrDropKey=id=>state.system==="combo"?id:state.system+":"+id;
function rrTree(){
  let box=getEl("rrTree"); const on=["combo","road","radar"].includes(state.system), ch=getEl("chartCurrent");
  if(!on||!ch){ if(box)box.style.display="none"; return; }
  if(!box){ box=document.createElement("div"); box.id="rrTree"; ch.insertAdjacentElement("afterend",box); }
  box.style.display="";
  const f=state.futHist, t=todayUTC(), from=rrISO(Date.UTC(t.getUTCFullYear(),t.getUTCMonth()-RR_PAST_MONTHS,1)), comboDiff=state.system==="combo"?ch.querySelector('[data-rr-view="diff"]'):null;
  if(!f||!f.daily||f.daily.length<3){ box.innerHTML='<div class="rt-h"><b>🧩 ราคาปิดรายวันของสัญญาแรก</b><span>ยังไม่มีข้อมูล (รอ backend)</span></div>'; return; }
  const rows=f.daily.map((r,i)=>({date:r.date,v:+r.close,p:i?(r.close/f.daily[i-1].close-1)*100:0})).filter(r=>r.date>=from), dates=new Set(rows.map(r=>r.date)); [...rrSel].forEach(d=>{ if(!dates.has(d))rrSel.delete(d); });
  const W=600,H=330, items=rows.map(r=>({r,a:Math.max(0.6,Math.abs(r.p))})).sort((a,b)=>b.a-a.a), mxP=Math.max(...rows.map(r=>Math.abs(r.p)),0.01); rrSquarify(items,0,0,W,H);
  const fd=iso=>thDate(iso).replace(/ \d{4}$/,""), tile=it=>{ const {r,x,y,w,h}=it, q=0.28+0.6*Math.min(1,Math.abs(r.p)/mxP), col=r.p>=0?"52,211,153":"248,113,113", fs=Math.max(7,Math.min(17,w/4.6,h/2.6)), sel=rrSel.has(r.date);
    return `<g data-d="${r.date}" style="cursor:grab"><title>${f.sym} ปิด ${thDate(r.date)} ${r.v.toFixed(3)} (${r.p>=0?"+":""}${r.p.toFixed(2)}% จากวันก่อน) · คลิก = เลือก · ลากไปวางบนกราฟ</title><rect x="${(x+1).toFixed(1)}" y="${(y+1).toFixed(1)}" width="${Math.max(1,w-2).toFixed(1)}" height="${Math.max(1,h-2).toFixed(1)}" fill="rgb(${col})" fill-opacity="${q.toFixed(2)}" stroke="${sel?"#fff":"none"}" stroke-width="2.5"/>${w>30&&h>20?`<text x="${x+5}" y="${y+4+fs}" font-size="${fs.toFixed(1)}" fill="#fff" font-weight="700" pointer-events="none">${fd(r.date)}</text><text x="${x+5}" y="${y+h-6}" font-size="${fs.toFixed(1)}" fill="#fff" pointer-events="none">${r.v.toFixed(3)}</text>`:""}</g>`; };
  const GW=380, pl=40,pr=10,pt=14,pb=26, dom=yDomain([rows.map(r=>r.v)]), X=i=>pl+(GW-pl-pr)*(rows.length>1?i/(rows.length-1):0.5), Y=v=>pt+(H-pt-pb)*(1-(v-dom[0])/(dom[1]-dom[0]));
  const ticks=state.system==="combo"?5:3;
  const g=Array.from({length:ticks+1},(_,i)=>{ const v=dom[0]+(dom[1]-dom[0])*i/ticks; return `<line x1="${pl}" x2="${GW-pr}" y1="${Y(v)}" y2="${Y(v)}" stroke="#1f2937"/><text x="${pl-5}" y="${Y(v)+3.5}" font-size="10" fill="#64748b" text-anchor="end">${v.toFixed(2)}</text>`; }).join("")+rows.map((r,i)=>new Date(r.date+"T00:00:00Z").getUTCDay()===1?`<text x="${X(i)}" y="${H-9}" font-size="9" fill="#94a3b8" text-anchor="middle">${+r.date.slice(8)}/${+r.date.slice(5,7)}</text>`:"").join("")+`<polyline points="${rows.map((r,i)=>X(i).toFixed(1)+","+Y(r.v).toFixed(1)).join(" ")}" fill="none" stroke="${C_PRICE}" stroke-width="2"/>`+rows.map((r,i)=>`<circle data-d="${r.date}" style="cursor:grab" cx="${X(i).toFixed(1)}" cy="${Y(r.v).toFixed(1)}" r="${rrSel.has(r.date)?5:3}" fill="${rrSel.has(r.date)?"#fff":C_PRICE}"><title>${thDate(r.date)} ${r.v.toFixed(3)}</title></circle>`).join("");
  box.innerHTML=`<div class="rt-h"><b>🧩 ${f.sym} ราคาปิดทุกวัน 2 เดือน + Diff</b><span>${rows.length} วัน · ขนาด = % เปลี่ยนจากวันก่อน · เขียวขึ้น แดงลง · ${planEsc(f.source||"")}</span></div>
  <div class="rt-b"><svg class="rt-t" viewBox="0 0 ${W} ${H}">${items.map(tile).join("")}</svg><svg class="rt-g" viewBox="0 0 ${GW} ${H}">${g}</svg></div>
  <div class="rt-c"><span class="rt-chip" data-d="*">⠿ ลาก${rrSel.size?" "+rrSel.size+" วันที่เลือก":"ทั้งเส้น "+f.sym}ไปวางบนกราฟ</span><span>หรือใส่ใน:</span>${RR_DROPS[state.system].map(d=>`<button type="button" data-put="${d[0]}">${d[1]}</button>`).join("")}<button type="button" data-put="*">ทุกกราฟ</button>${rrSel.size?'<button type="button" data-sel="0">เลิกเลือก</button>':""}<button type="button" data-clr="1">ล้างที่ใส่ไว้ทั้งหมด</button></div>${state.system==="combo"?'<div class="rt-diff"></div>':""}`;
  rrExpandBind(box,box.querySelector(".rt-h")); const diffHost=box.querySelector(".rt-diff"); if(comboDiff&&diffHost){
    diffHost.appendChild(comboDiff);
    comboDiff.querySelector(".rr-plot").scrollLeft=rrPlotScroll.get("diff")||0;
  }
  box.querySelectorAll("[data-d]").forEach(e=>e.addEventListener("pointerdown",ev=>rrTreeDown(ev,e.dataset.d,rows)));
  box.querySelectorAll("[data-put]").forEach(b=>b.addEventListener("click",()=>{ const ds=rrSel.size?[...rrSel]:rows.map(r=>r.date); (b.dataset.put==="*"?RR_DROPS[state.system].map(d=>d[0]):[b.dataset.put]).forEach(k=>rrOvSet(rrDropKey(k),ds)); b.blur(); renderAll(); }));
  const cl=box.querySelector("[data-clr]"); cl.addEventListener("click",()=>{ cl.blur(); rrOvClear(); }); const s0=box.querySelector("[data-sel]"); if(s0)s0.addEventListener("click",()=>{ rrSel.clear(); renderAll(); });
}
function rrTreeSoon(){ Promise.resolve().then(()=>{ if(!rrDragging)try{ rrTree(); }catch(e){ console.error(e); } }); }      // วาดหลังกราฟหลักเสร็จ
function rrTreeDown(ev,d,rows){
  if(ev.button>0)return; ev.preventDefault(); const x0=ev.clientX,y0=ev.clientY; let ghost=null, over=null, lx=x0, ly=y0, raf=0;
  const ds=()=>d==="*"?(rrSel.size?[...rrSel]:rows.map(r=>r.date)):(rrSel.has(d)?[...rrSel]:[d]);
  const hit=()=>{ const e=document.elementFromPoint(lx,ly), t=e&&e.closest?e.closest("[data-rrdrop]"):null; if(t!==over){ if(over)over.classList.remove("rr-over"); over=t; if(over)over.classList.add("rr-over"); } };
  const roll=()=>{ if(!ghost)return; const m=70; if(ly<m+90)window.scrollBy(0,-14); else if(ly>innerHeight-m)window.scrollBy(0,14); hit(); raf=requestAnimationFrame(roll); };
  const mv=e=>{ lx=e.clientX; ly=e.clientY; if(!ghost&&Math.hypot(lx-x0,ly-y0)>6){ rrDragging=true; ghost=document.createElement("div"); ghost.className="rr-ghost"; ghost.textContent="⠿ "+state.futHist.sym+" "+ds().length+" วัน"; document.body.appendChild(ghost); raf=requestAnimationFrame(roll); } if(ghost){ ghost.style.left=(lx+12)+"px"; ghost.style.top=(ly+10)+"px"; hit(); } };
  const end=ok=>{ window.removeEventListener("pointermove",mv); window.removeEventListener("pointerup",up); window.removeEventListener("pointercancel",cn); cancelAnimationFrame(raf); const was=!!ghost; if(ghost)ghost.remove(); ghost=null; rrDragging=false; if(over)over.classList.remove("rr-over");
    if(ok&&was&&over)rrOvSet(over.getAttribute("data-rrdrop"),ds()); else if(ok&&!was&&d!=="*"){ if(rrSel.has(d))rrSel.delete(d); else rrSel.add(d); } renderAll(); };
  const up=()=>end(true), cn=()=>end(false); window.addEventListener("pointermove",mv); window.addEventListener("pointerup",up); window.addEventListener("pointercancel",cn);
}
function rrExtraCss(){ if(getEl("rrExtraCss"))return; const st=document.createElement("style"); st.id="rrExtraCss"; st.textContent=`
  .rr-sl{display:flex;align-items:center;gap:12px;margin:6px 4px 2px;user-select:none} .rr-sl-n{flex:0 0 118px;color:#94a3b8;font-size:11px} .rr-sl-v{flex:0 0 150px;color:#e5e7eb;font-size:11px;text-align:right} .rr-sl-b{flex:1;min-width:120px;padding:0 12px}
  .rr-sl-t{position:relative;height:16px} .rr-sl-t span{position:absolute;transform:translateX(-50%);font-size:10.5px;color:#94a3b8;white-space:nowrap} .rr-sl-t span.on{color:#fff;font-weight:700}
  .rr-sl-r{position:relative;height:18px} .rr-sl-r:before{content:"";position:absolute;left:0;right:0;top:5px;height:8px;border-radius:4px;background:#2e2e2e}
  .rr-sl-m{position:absolute;top:5px;height:8px;background:#f1f5f9;cursor:grab;touch-action:none;min-width:2px} .rr-sl-m em{position:absolute;left:50%;top:1px;transform:translateX(-50%);width:11px;height:6px;background:radial-gradient(#64748b 1px,transparent 1.2px) 0 0/4px 3px}
  .rr-sl-h{position:absolute;top:0;width:14px;height:14px;margin-left:-9px;border:2px solid #fff;border-radius:50%;background:#0a0e1a;cursor:ew-resize;touch-action:none;z-index:1}
  .rr-pre{display:flex;gap:4px;margin:2px 4px 0 134px;flex-wrap:wrap} .rr-pre button,#rrTree button{border:1px solid #334155;background:#111827;color:#cbd5e1;border-radius:9px;padding:1px 9px;font:inherit;font-size:11px;cursor:pointer} .rr-pre button.on{background:#22d3ee;border-color:#22d3ee;color:#04222a;font-weight:700}
  #rrTree{margin-top:8px;border:1px solid var(--border,#1f2937);border-radius:10px;padding:8px 10px;background:#0b1220;color:#e5e7eb;font-size:12px} #rrTree .rt-h{display:flex;flex-wrap:wrap;gap:4px 14px;align-items:baseline;margin-bottom:6px} #rrTree .rt-h b{font-size:13px} #rrTree .rt-h span,#rrTree .rt-c span{color:#94a3b8}
  #rrTree .rt-b{display:grid;grid-template-columns:minmax(0,600fr) minmax(0,380fr);gap:10px} #rrTree svg{width:100%;height:auto;display:block;user-select:none} @media(max-width:760px){#rrTree .rt-b{grid-template-columns:1fr}}
  #rrTree .rt-c{display:flex;flex-wrap:wrap;gap:6px;align-items:center;margin-top:8px} #rrTree .rt-chip{border:1px dashed ${C_OV};color:${C_OV}!important;border-radius:9px;padding:2px 10px;cursor:grab;font-weight:700;touch-action:none}
  #rrTree .rt-diff{margin-top:10px;border-top:1px solid #334155;padding-top:6px} #rrTree .rt-diff svg{width:100%;max-height:330px}
  .rr-exp-row{display:flex;justify-content:flex-end;align-items:center;padding-top:7px}
  .rr-exp{border:1px solid #334155!important;background:#111827!important;color:#cbd5e1!important;border-radius:9px!important;padding:3px 12px!important;font-size:11px!important;font-weight:700!important;font-family:inherit!important;cursor:pointer!important;white-space:nowrap}
  .rr-full{position:fixed!important;inset:8px!important;z-index:99990!important;overflow:auto!important;max-width:none!important;max-height:none!important;width:auto!important;height:auto!important;margin:0!important;background:#080d18!important;box-shadow:0 0 0 9999px #000c!important;border:1px solid #475569!important;border-radius:12px!important;padding:12px!important}
  body.rr-full-lock{overflow:hidden!important}.rr-ghost{position:fixed;z-index:99999;pointer-events:none;background:${C_OV};color:#2a0410;font:700 12px sans-serif;border-radius:9px;padding:3px 10px;box-shadow:0 4px 14px #0008} svg.rr-over{outline:2px dashed ${C_OV};outline-offset:-2px;border-radius:8px}`; document.head.appendChild(st); }
function rrExpandBind(host){ if(!host)return; let row=host.querySelector(":scope > .rr-exp-row"); if(row){ host.appendChild(row); return; } row=document.createElement("div"); row.className="rr-exp-row"; const b=document.createElement("button"); b.type="button"; b.className="rr-exp"; b.textContent="⛶ Expand"; b.title="Expand chart";
  b.addEventListener("click",e=>{ e.preventDefault(); e.stopPropagation(); const on=host.classList.toggle("rr-full"); b.textContent=on?"↙ Collapse":"⛶ Expand"; document.body.classList.toggle("rr-full-lock",!!document.querySelector(".rr-full")); }); row.appendChild(b); host.appendChild(row); }
function rrExpandEnsure(){ document.querySelectorAll(".chartbox").forEach(rrExpandBind); }
const rrDetailOpen=()=>{ try{ return localStorage.getItem("rr.detail.open")!=="0"; }catch{ return true; } };
// ค่าเฉลี่ยเคลื่อนที่รายวัน: ณ แต่ละวัน = เฉลี่ยราคาปิดในช่วง N วันปฏิทินย้อนหลัง (กติกาเดียวกับ /api/spot_avg)
function rrMovAvg(daily,n){ const rows=(daily||[]).filter(r=>r.close!=null).map(r=>({ms:Date.parse(r.date+"T00:00:00Z"),v:+r.close,date:r.date})); const out={};
  rows.forEach((r,i)=>{ const lo=r.ms-(n-1)*864e5; let s=0,c=0; for(let j=i;j>=0&&rows[j].ms>=lo;j--){ s+=rows[j].v; c++; } out[r.date]={v:s/c,n:c,full:rows[0].ms<=lo+4*864e5}; }); return out; }
const rrDetailMode=()=>{ try{ return localStorage.getItem("rr.detail.mode")==="m"?"m":"d"; }catch{ return "d"; } };
function rrSeasonYearsControl(box,today){
  const sy=rrSeasYears(), ly=new Date(today).getUTCFullYear()-1, yt=[]; for(let y=2015;y<=ly;y+=2)yt.push([y,y]); if((ly-2015)%2)yt.push([ly,ly]);
  rrSlider(box,{id:"years",name:"Seasonal Years",min:2015,max:ly,a:sy.a,b:sy.b,span:0,ticks:yt,snap:v=>Math.round(v),fmt:(a,b)=>{ const u=state.spotSeas&&state.spotSeas.daily&&state.spotSeas.daily.years; return a+"–"+b+(u&&u.length<b-a+1&&a===sy.a&&b===sy.b?" ("+u.length+"Y of data)":""); },on:(a,b)=>{ rrLS("rr.seas.years",a===ly-2&&b===ly?null:a+"-"+b); state.saAt=0; spotAvgFetch(); renderAll(); }});
}

const rrMonthIndex=(year,month)=>year*12+month-1;
const rrMonthStart=index=>Date.UTC(Math.floor(index/12),index%12,1);

function rrMonthlyRange(cols,today,key="rr.detail.months",monthsBack=RR_MONTH_BACK){
  const current=new Date(today);
  const now=rrMonthIndex(current.getUTCFullYear(),current.getUTCMonth()+1);
  const min=rrMonthIndex(2015,1);
  const last=cols.filter(c=>c.yr!=null).at(-1);
  const max=Math.max(now+1,last?rrMonthIndex(last.yr,last.mon)+1:now+1);
  const defaultStart=Math.max(min,now-monthsBack);
  const saved=/^(\d+),(\d+)$/.exec(rrLS(key)||"");
  const b=saved?Math.min(max,Math.max(min+1,+saved[2])):max;
  const a=saved?Math.min(b-1,Math.max(min,+saved[1])):defaultStart;
  return {min,max,now,a,b,set:!!saved,t0:rrMonthStart(a),t1:rrMonthStart(b),key,defaultStart};
}

function rrColumnsInRange(cols,range){
  const byMonth=new Map(cols.map(c=>[rrMonthIndex(c.yr,c.mon),c]));
  const months=[];
  for(let month=range.a;month<range.b;month++){
    const c=byMonth.get(month);
    const yr=Math.floor(month/12), mon=month%12+1;
    months.push(c?{...c}:{yr,mon,zone:month<range.now?"past":"future",gap:month>=range.now});
  }
  return months;
}

function rrMonthlyControls(box,range,id="months"){
  const {min,max,now,a,b,set,key,defaultStart}=range;
  const ticks=[];
  for(let month=min;month<=max;month+=24)ticks.push([month,Math.floor(month/12)]);
  const monthLabel=m=>`${MONTH_SHORT[m%12+1]} ${Math.floor(m/12)}`;
  const save=(start,end)=>{ rrLS(key,`${start},${end}`); renderAll(); };
  rrSlider(box,{id,name:"Chart Range",min,max,a,b,span:1,ticks,snap:Math.round,
    fmt:(start,end)=>monthLabel(start)+" – "+monthLabel(end-1),on:save});
  const presets=document.createElement("div");
  presets.className="rr-pre";
  const options=[["Default",defaultStart],["2M",now-2],["6M",now-6],["1Y",now-12],["3Y",now-36],["All (2015)",min]];
  for(const [label,start] of options){
    const active=label==="Default"?!set:set&&a===Math.max(min,start)&&b===max;
    const button=Object.assign(document.createElement("button"),{type:"button",textContent:label});
    button.classList.toggle("on",active);
    button.setAttribute("aria-pressed",String(active));
    button.addEventListener("click",()=>{
      if(label==="Default"){ rrLS(key,null); renderAll(); }
      else save(Math.max(min,start),max);
    });
    presets.appendChild(button);
  }
  box.appendChild(presets);
}

// The chart views share one plot size, price axis and independently scrollable frame.
const RR_PLOT={W:990,padL:58,padR:64,RA:34,height:272};
const rrPlotScroll=new Map();

function rrPlot(host,svg,key,label){
  const frame=document.createElement("div");
  frame.className="rr-plot-frame";
  frame.dataset.rrView=key;
  const hint=document.createElement("p");
  hint.className="rr-plot-hint";
  hint.textContent="Scroll chart horizontally";
  hint.setAttribute("aria-hidden","true");
  const plot=document.createElement("div");
  plot.className="rr-plot";
  plot.tabIndex=0;
  plot.setAttribute("role","region");
  plot.setAttribute("aria-label",label);
  plot.appendChild(svg);
  frame.append(hint,plot);
  host.appendChild(frame);
  plot.scrollLeft=rrPlotScroll.get(key)||0;
  plot.addEventListener("scroll",()=>rrPlotScroll.set(key,plot.scrollLeft),{passive:true});
}

function rrPriceAxis(svg,domain,y,titleY,divisions=8){
  const {W,padL,padR}=RR_PLOT;
  const step=(domain[1]-domain[0])/divisions;
  const digits=Math.max(2,Math.min(6,Math.ceil(-Math.log10(step))));
  for(let i=0;i<=divisions;i++){
    const value=domain[0]+step*i, yy=y(value);
    svg.appendChild(el("line",{x1:padL,y1:yy,x2:W-padR,y2:yy,stroke:"#334155","stroke-opacity":i%2===0?0.65:0.4,"data-grid":"price"}));
    svg.appendChild(el("text",{x:padL-7,y:yy+4,fill:"#94a3b8","font-size":10.5,"text-anchor":"end"},value.toFixed(digits)));
  }
  if(titleY!=null)svg.appendChild(el("text",{x:padL-7,y:titleY,fill:"#94a3b8","font-size":9,"text-anchor":"end"},PRICE_UNIT));
}

function rrTimeTick(svg,x,top,bottom,label){
  if(!Number.isFinite(x))return;
  const tick=el("g",{"data-grid":"time"});
  tick.appendChild(el("line",{x1:x,y1:top,x2:x,y2:bottom,stroke:"#94a3b8","stroke-opacity":0.13}));
  tick.appendChild(el("line",{x1:x,y1:bottom,x2:x,y2:bottom+4,stroke:"#475569","stroke-width":1}));
  if(label)tick.appendChild(el("text",{x,y:bottom+16,fill:"#94a3b8","font-size":9.5,"text-anchor":"middle"},label));
  svg.appendChild(tick);
}

function rrDailyTicks(svg,start,end,x,top,bottom){
  const dayMs=864e5, days=(end-start)/dayMs;
  if(days<=175){
    const step=days<=24?1:days<=48?2:days<=96?4:7;
    const first=step===7?start+((8-new Date(start).getUTCDay())%7)*dayMs:start;
    for(let ms=first;ms<end;ms+=step*dayMs){
      const date=new Date(ms);
      rrTimeTick(svg,x(ms),top,bottom,date.getUTCDate()+"/"+(date.getUTCMonth()+1));
    }
    return;
  }
  const first=new Date(start);
  let month=rrMonthIndex(first.getUTCFullYear(),first.getUTCMonth()+1);
  const step=days<=730?1:days<=1500?2:days<=2500?3:6;
  for(;rrMonthStart(month)<end;month+=step){
    const firstDay=rrMonthStart(month);
    const label=month%12+1;
    if(firstDay>=start){
      const text=days<=365?"1/"+label:label+"/"+String(Math.floor(month/12)).slice(2);
      rrTimeTick(svg,x(firstDay),top,bottom,text);
    }
    const midMonth=firstDay+14*dayMs;
    if(days<=365&&midMonth>=start&&midMonth<end)rrTimeTick(svg,x(midMonth),top,bottom,"15/"+label);
  }
}

function rrMonthGrid(svg,months,top,bottom,showBoundaryDates=false){
  const {W,padL,padR}=RR_PLOT, count=months.length;
  const columnWidth=(W-padL-padR)/count;
  const step=count<=24?0.5:Math.ceil(count/24);
  for(let i=step;i<count;i+=step){
    const label=showBoundaryDates&&count<=24&&Number.isInteger(i)?"1/"+months[i].mon:"";
    rrTimeTick(svg,padL+i*columnWidth,top,bottom,label);
  }
}

function rrDetail(cols,host,pRoad){
  if(!host)return;
  const box=document.createElement("div"); box.id="rrDetail"; host.appendChild(box);
  if(!getEl("rrDetailCss")){ const st=document.createElement("style"); st.id="rrDetailCss"; st.textContent=`
    #rrDetail{margin-top:8px;border:1px solid var(--border,#1f2937);border-radius:10px;padding:8px 10px;background:rgba(15,23,42,.35);font-size:12px}
    #rrDetail .rd-b{margin-left:auto;display:flex;gap:4px} #rrDetail .rd-b button{border:1px solid #334155;background:#111827;color:#cbd5e1;border-radius:9px;padding:2px 12px;font:inherit;font-size:11.5px;font-weight:700;cursor:pointer} #rrDetail .rd-b button.on{background:#22d3ee;border-color:#22d3ee;color:#04222a}
    #rrDetail .rd-h{display:flex;flex-wrap:wrap;gap:4px 14px;align-items:baseline;cursor:pointer;user-select:none}
    #rrDetail .rd-h b{font-size:13px}
    #rrDetail svg{width:100%;height:auto;display:block;margin-top:4px}`; document.head.appendChild(st); }
  const mode=rrDetailMode(), ON=planShow, open=rrDetailOpen(), fp=v=>(+v).toFixed(3), fd=rrDateEN;
  // ── ช่วงเวลา: อัตโนมัติ = ต้นเดือนแรกของอดีต → สิ้นเดือนของสัญญาแรก (ถ้าอยู่ไม่เกิน 2 เดือนจากเดือนนี้) · เลือกเองได้ด้วยแถบ
  const c0=cols[0], iNow=cols.findIndex(c=>c.zone==="now"), atFront=state.syms[0]===state.fullList[firstActiveIdx(state.fullList)], f0=symParse(state.syms[0]), cN=cols[iNow], today=todayUTC().getTime();
  const endMon=f0&&atFront&&(f0.yr*12+f0.mon)-(cN.yr*12+cN.mon)<=2?{yr:f0.yr,mon:f0.mon}:{yr:cN.yr,mon:cN.mon}, cL=cols[cols.length-1], maxT=Date.UTC(cL.yr,cL.mon,1), auto={t0:Date.UTC(c0.yr,c0.mon-1,1),t1:Date.UTC(endMon.yr,endMon.mon,1)};
  const rg=mode==="m"?rrMonthlyRange(cols,today):rrDetailRange(auto,maxT), {t0,t1}=rg;
  const daily=state.spotHist?.daily;
  if(open&&daily?.length&&rrISO(t0)<daily[0].date)rrFullEnsure();
  const ser=rrSerRange(t0,t1);
  const first=ser[0], last=ser.at(-1), chg=first?last.v-first.v:0;
  const hiOf=p=>p.hi!=null?+p.hi:p.v, loOf=p=>p.lo!=null?+p.lo:p.v, hiP=ser.reduce((a,b)=>!a||hiOf(b)>hiOf(a)?b:a,null), loP=ser.reduce((a,b)=>!a||loOf(b)<loOf(a)?b:a,null);
  const rng=ser.filter(p=>p.hi!=null&&p.lo!=null), rngC=rng.filter(p=>!p.live), avgR=rngC.length?rngC.reduce((a,p)=>a+(+p.hi-+p.lo),0)/rngC.length:null;
  box.innerHTML=`<div class="rd-h">
    <button type="button" class="rr-detail-toggle" id="rrDetailHead" aria-expanded="${open}" aria-controls="rrDetailContent">
      <span>${mode==="m"?"Monthly Detail":"Daily Detail"}</span><span aria-hidden="true">${open?"▾":"▸"}</span>
    </button>
    <div class="rd-b" aria-label="ความละเอียดของกราฟ"><button type="button" data-rdm="d" aria-pressed="${mode==="d"}" class="${mode==="d"?"on":""}">Daily</button><button type="button" data-rdm="m" aria-pressed="${mode==="m"}" class="${mode==="m"?"on":""}">Monthly</button></div>
    </div><div id="rrDetailContent" ${open?"":"hidden"}></div>`;
  box.querySelectorAll("[data-rdm]").forEach(button=>button.addEventListener("click",()=>{
    rrLS("rr.detail.mode",button.dataset.rdm);
    rrLS("rr.detail.open","1");
    renderAll();
    getEl("rrDetail")?.querySelector("[data-rdm].on")?.focus();
  }));
  getEl("rrDetailHead").addEventListener("click",()=>{
    rrLS("rr.detail.open",open?"0":"1");
    renderAll();
    getEl("rrDetailHead")?.focus();
  });
  if(!open)return;
  const content=getEl("rrDetailContent"), summary=document.createElement("div");
  summary.className="rr-detail-stats";
  if(first){
    summary.innerHTML=`<span>Spot <b>${fd(first.date)} – ${fd(last.date)}</b> · ${ser.length} trading days</span>
      <span>Change <b style="color:${chg>=0?UP:DN}">${chg>=0?"+":""}${chg.toFixed(3)} (${first.v?(chg/first.v*100).toFixed(1):"—"}%)</b></span>
      <span>High <b>${fp(hiOf(hiP))}</b> · ${fd(hiP.date)}</span><span>Low <b>${fp(loOf(loP))}</b> · ${fd(loP.date)}</span>
      ${avgR!=null?`<span>Avg Daily Range <b>${avgR.toFixed(3)}</b></span>`:""}`;
    content.appendChild(summary);
  }
  if(mode==="m"){
    rrMonthlyControls(content,rg);
    rrSeasonYearsControl(content,today);
    rrDetailMonthly(content,cols,pRoad,rg,ser);
    rrExpandBind(box);
    return;
  }
  // ── แถบเลือก: ช่วงเวลาบนกราฟ + ปีที่ใช้คิด Seasonal
  { const yr=ms=>new Date(ms).getUTCFullYear(), ticks=[]; for(let y=2015;y<=yr(maxT);y+=2)ticks.push([Date.UTC(y,0,1),y]);
    rrSlider(content,{id:"time",name:"Chart Range",min:Date.UTC(2015,0,1),max:maxT,a:t0,b:t1,span:14*864e5,ticks,snap:v=>Math.round(v/864e5)*864e5,fmt:(a,b)=>rrDateEN(rrISO(a))+" – "+rrDateEN(rrISO(b),true),on:(a,b)=>{ rrLS("rr.detail.range",rrISO(a)+","+rrISO(b)); renderAll(); }});
    const pr=document.createElement("div"); pr.className="rr-pre"; pr.innerHTML=[["","2M"],["6","6M"],["12","1Y"],["36","3Y"],["all","All (2015)"]].map(p=>`<button type="button" data-pre="${p[0]}" class="${p[0]===""&&!rg.set?"on":""}">${p[1]}</button>`).join(""); content.appendChild(pr);
    pr.querySelectorAll("button").forEach(b=>b.addEventListener("click",()=>{ const k=b.dataset.pre, n=new Date(today); rrLS("rr.detail.range",k===""?null:rrISO(k==="all"?Date.UTC(2015,0,1):Date.UTC(n.getUTCFullYear(),n.getUTCMonth()-(+k),1))+","+rrISO(auto.t1)); renderAll(); }));
  }
  rrSeasonYearsControl(content,today);
  if(ser.length<2){
    const message=document.createElement("p");
    message.className="rr-detail-empty";
    message.textContent="Not enough daily prices";
    content.appendChild(message);
    return;
  }
  const {W,padL,padR,RA,height}=RR_PLOT, top=52, bot=top+height, H=bot+60, nDays=(t1-t0)/864e5, dense=nDays>170;
  const X=ms=>padL+(ms-t0)/(t1-t0)*(W-padL-padR), XD=ms=>X(ms+432e5), dayW=(W-padL-padR)/((t1-t0)/864e5);
  // ── ข้อมูลรายวันทุกเส้น
  const sNow=rrSpotNow(), sa=spotAvgOn()?state.spotAvg:null, N=sa?sa.days:spotAvgDays(), ma=ON("spotavg")?rrMovAvg(rrDailyAll(),N):{}, ovD=rrOv("d");
  const maPts=ser.filter(p=>ma[p.date]).map(p=>({ms:p.ms,v:p.live?null:ma[p.date].v,date:p.date})).filter(p=>p.v!=null);
  if(sa&&sNow&&today<t1)maPts.push({ms:today,v:sa.avg,date:rrISO(today),live:true});          // วันนี้ = ค่าเฉลี่ยปัจจุบัน (รวมราคาสด)
  const seasAll=(rrSeasonProj(cols,XD,sNow?sNow.v:null,{t0,t1})||[]), seasP=seasAll.filter(Boolean);
  const rN=(()=>{ if(!sNow||!atFront)return null; const vs=[sNow.v,...state.cur.slice(0,6)]; if(vs.some(v=>v==null||isNaN(v)))return null; return {hi:Math.max(...vs),lo:Math.min(...vs),mean:vs.reduce((a,b)=>a+b,0)/7}; })();
  const futK=atFront?state.syms.map((sm,k)=>{ const q=symParse(sm); return q&&state.cur[k]!=null?{k,q,ms:Date.UTC(q.yr,q.mon-1,15),v:+state.cur[k],hi:state.hi[k],lo:state.lo[k],sym:shortSym(sm)}:null; }).filter(o=>o&&o.ms>=t0&&o.ms<t1):[], winK=ON("win")?computeRadar(state.cur).filter(w=>w.ok&&futK.some(o=>o.k===w.k)):[];
  const bbD=[...ser.map(p=>({ms:p.ms,hi:hiOf(p),lo:loOf(p)})),...futK.map(o=>({ms:o.ms,hi:o.hi,lo:o.lo}))].filter(o=>o.hi!=null&&o.lo!=null).sort((a,b)=>a.ms-b.ms);
  const futIn=futK.length>0, yel=planMatchesChart()&&ON("yellow")?planMid(state.plan):null;
  const evs=ON("events")?rrEvents(cols).filter(e=>e.ms<t1):[];
  const dom=yDomain([ON("spot")?ser.map(p=>p.v):[],ON("spot")?rng.map(p=>+p.hi):[],ON("spot")?rng.map(p=>+p.lo):[],maPts.map(p=>p.v),seasP.map(p=>p.v),rN&&ON("win")&&today<t1?[rN.hi,rN.lo]:[],ON("future")?futK.map(o=>o.v):[],ON("hl1m")?futK.flatMap(o=>[o.hi,o.lo]):[],ON("bbhl")?bbD.flatMap(o=>[o.hi,o.lo]):[],winK.flatMap(w=>[w.hi,w.lo]),ovD?ovD.pts.filter(p=>p.ms>=t0&&p.ms<t1).map(p=>p.v):[],yel!=null?[yel]:[]]);
  const Y=v=>top+(bot-top)*(1-(v-dom[0])/((dom[1]-dom[0])||1));
  const svg=el("svg",{viewBox:`0 0 ${W} ${H}`,preserveAspectRatio:"xMidYMid meet","data-mode":"d"});
  // พื้นหลังแยกโซน + ชื่อเดือน
  const byY=nDays>430, nowA=Date.UTC(cN.yr,cN.mon-1,1), nowB=Date.UTC(cN.yr,cN.mon,1);
  for(let m=0, ms=t0; ms<t1; m++){ const d=new Date(ms), y=d.getUTCFullYear(), mo=d.getUTCMonth()+1, nx=Math.min(t1,byY?Date.UTC(y+1,0,1):Date.UTC(y,mo,1)), now=!byY&&ms>=nowA&&ms<nowB, fu=ms>=nowB, col=now?C_SPOT:fu?C_PRICE:"#94a3b8", w=X(nx)-X(ms);
    svg.appendChild(el("rect",{x:X(ms),y:top,width:w,height:bot-top,fill:col,opacity:now?0.10:fu?0.08:(m%2?0.07:0.035)}));
    if(w>26)svg.appendChild(el("text",{x:X(ms)+w/2,y:top-30,fill:now?C_SPOT:fu?C_PRICE:"#cbd5e1","font-size":w<50?9:11,"font-weight":"bold","text-anchor":"middle"},byY?y:MONTH_SHORT[mo]+" "+String(y).slice(2)+(w<90?"":now?" · Now":fu?" · Futures":" · Past"))); ms=nx; }
  if(byY&&nowB>t0&&nowA<t1)svg.appendChild(el("rect",{x:X(Math.max(t0,nowA)),y:top,width:Math.max(2,X(Math.min(t1,nowB))-X(Math.max(t0,nowA))),height:bot-top,fill:C_SPOT,opacity:0.16}));
  rrPriceAxis(svg,dom,Y,top-12);
  rrDailyTicks(svg,t0,t1,XD,top,bot);
  svg.appendChild(el("text",{x:padL,y:bot+34,fill:"#64748b","font-size":9},"Hover for values · Use the legend above to toggle lines"));
  // เส้นวันนี้
  if(today>=t0&&today<t1)svg.appendChild(el("line",{x1:XD(today),y1:top,x2:XD(today),y2:bot,stroke:C_SPOT,"stroke-width":1,opacity:0.6}));
  if(today>=t0&&today<t1)svg.appendChild(el("text",{x:XD(today)+3,y:bot-4,fill:C_SPOT,"font-size":8.5,"font-weight":"bold"},"Today "+fd(rrISO(today))));
  const labels=[];
  // Radar เดือนนี้ = แถบช่วง H/L ตลอดเดือนปัจจุบัน + mean
  if(rN&&today<t1&&(ON("win")||ON("mean"))){ const a=X(Math.max(t0,nowA)), b=X(Math.min(t1,nowB)), g=el("g",{});
    g.appendChild(el("title",{},"Radar เดือนปัจจุบัน: H/L ของ spot ตอนนี้ + 6 สัญญาถัดไป · H "+fp(rN.hi)+" · L "+fp(rN.lo)+" · mean "+fp(rN.mean)));
    if(ON("win")){ g.appendChild(el("rect",{x:a,y:Y(rN.hi),width:b-a,height:Y(rN.lo)-Y(rN.hi),fill:C_WIN,opacity:0.07})); [rN.hi,rN.lo].forEach(v=>g.appendChild(el("line",{x1:a,y1:Y(v),x2:b,y2:Y(v),stroke:C_WIN,"stroke-width":1.6}))); if(state.show1mValues)g.appendChild(el("text",{x:a+3,y:Y(rN.hi)-3,fill:C_WIN,"font-size":9},"Radar H "+rN.hi.toFixed(2))); if(state.show1mValues)g.appendChild(el("text",{x:a+3,y:Y(rN.lo)+11,fill:C_WIN,"font-size":9},"Radar L "+rN.lo.toFixed(2))); }
    if(ON("mean")){
      g.appendChild(el("line",{x1:a,y1:Y(rN.mean),x2:b,y2:Y(rN.mean),stroke:C_MEAN,"stroke-width":1.4,"stroke-dasharray":"5 4"}));
      labels.push({x:b,y:Y(rN.mean),color:C_MEAN,name:"6M Mean",value:rN.mean});
    }
    svg.appendChild(g); }
  // เส้นเหลือง (ระดับเดียวกับกราฟบน)
  if(yel!=null){ svg.appendChild(el("line",{x1:padL,y1:Y(yel),x2:W-padR,y2:Y(yel),stroke:C_MEAN,"stroke-width":2,opacity:0.8})); labels.push({x:W-padR,y:Y(yel),color:C_MEAN,name:"Plan Mid",value:yel}); }
  // สัญญา future ในช่วง (กลางเดือนส่งมอบ) + Radar + H/L 1 เดือน + เส้นตรงต่อจาก spot
  if(ON("bbhl")&&bbD.length>1)drawHLBand({svg,x:i=>XD(bbD[i].ms),y:Y},bbD.map(o=>o.hi),bbD.map(o=>o.lo),{color:C_1M});
  winK.forEach(w=>{ const o=futK.find(o=>o.k===w.k); drawRangeMark({svg,y:Y},XD(o.ms),w.hi,w.lo,{width:Math.min(9,dayW*8),color:C_WIN,lw:1.5,vopacity:0.6}); });
  futK.forEach(o=>{ if(ON("hl1m")&&o.hi!=null&&o.lo!=null)drawRangeMark({svg,y:Y},XD(o.ms),o.hi,o.lo,{width:Math.min(7,dayW*6),color:C_1M,lw:1.4,vopacity:0.5,capHiLo:true}); });
  if(ON("future")&&futK.length){ const st=sNow&&ON("spot")&&today>=t0&&today<t1?[[XD(today),Y(sNow.v)]]:[]; svg.appendChild(el("polyline",{points:[...st,...futK.map(o=>[XD(o.ms),Y(o.v)])].map(q=>q[0].toFixed(1)+","+q[1].toFixed(1)).join(" "),fill:"none",stroke:C_PRICE,"stroke-width":2.2,"data-line":"futcurve"}));
    futK.forEach((o,i)=>{ const g=el("g",{}); g.appendChild(el("title",{},o.sym+" (ราคา future เดือนส่งมอบ "+TH_MON[o.q.mon]+") "+fp(o.v)+(o.hi!=null?" · H/L 1 เดือน "+fp(o.hi)+" / "+fp(o.lo):""))); g.appendChild(el("circle",{cx:XD(o.ms),cy:Y(o.v),r:dense?2.5:4.5,fill:C_PRICE,stroke:"#0a0e1a","stroke-width":1})); if(i<futK.length-1&&(!dense||i===0))g.appendChild(el("text",{x:XD(o.ms),y:Y(o.v)-9,fill:C_PRICE,"font-size":dense?8.5:10,"font-weight":"bold","text-anchor":"middle","paint-order":"stroke",stroke:"#0a0e1a","stroke-width":3},o.sym+" "+o.v.toFixed(2))); svg.appendChild(g); });
    const point=futK.at(-1);
    labels.push({x:XD(point.ms),y:Y(point.v),color:C_PRICE,name:`Fut ${point.sym}`,value:point.v});
  }
  // Seasonal รายวันตลอดช่วงที่เลือก
  if(seasP.length>1){ svg.appendChild(el("path",{d:seasAll.map((p,i)=>p?(seasAll[i-1]?"L":"M")+p.x.toFixed(1)+" "+Y(p.v).toFixed(1):"").join(" "),fill:"none",stroke:C_SEAS,"stroke-width":1.9,"stroke-dasharray":"6 3","data-line":"seasonal"})); const lp=seasP[seasP.length-1]; labels.push({x:lp.x,y:Y(lp.v),color:C_SEAS,name:rrSeasonLabel(),value:lp.v}); }
  // เฉลี่ยเคลื่อนที่ N วัน (รายวัน)
  if(maPts.length>1){ svg.appendChild(el("polyline",{points:maPts.map(p=>XD(p.ms).toFixed(1)+","+Y(p.v).toFixed(1)).join(" "),fill:"none",stroke:C_SPOT,"stroke-width":1.8,"stroke-dasharray":"7 4"})); const lp=maPts[maPts.length-1]; labels.push({x:XD(lp.ms),y:Y(lp.v),color:C_SPOT,name:rrSpotAvgLabel(N),value:lp.v}); }
  // spot: สูง-ต่ำ + ราคาปิด
  if(ON("spot")){ const bw=Math.max(2,Math.min(7,dayW*0.55));
    if(dense)svg.appendChild(el("path",{d:ser.filter(p=>p.hi!=null&&p.lo!=null).map(p=>"M"+XD(p.ms).toFixed(1)+" "+Y(+p.hi).toFixed(1)+"V"+Y(+p.lo).toFixed(1)).join(""),stroke:"#94a3b8","stroke-width":Math.max(0.5,Math.min(2,dayW)),opacity:0.4,fill:"none"}));
    else ser.forEach(p=>{ if(p.hi==null||p.lo==null)return; svg.appendChild(el("rect",{x:XD(p.ms)-bw/2,y:Y(+p.hi),width:bw,height:Math.max(1,Y(+p.lo)-Y(+p.hi)),rx:1,fill:"#94a3b8",opacity:0.35})); });
    svg.appendChild(el("polyline",{points:ser.map(p=>XD(p.ms).toFixed(1)+","+Y(p.v).toFixed(1)).join(" "),fill:"none",stroke:C_SPOTW,"stroke-width":dense?1.3:2,"stroke-linejoin":"round"}));
    ser.forEach(p=>{ if(!dense||p.live)svg.appendChild(el("circle",{cx:XD(p.ms),cy:Y(p.v),r:p.live?4.2:2.1,fill:C_SPOTW,stroke:p.live?"#0a0e1a":"none","stroke-width":1.2})); });
    const mark=(p,v,txt,col,dy)=>{
      const xx=XD(p.ms), yy=Y(v), dot=el("circle",{cx:xx,cy:yy,r:4,fill:"none",stroke:col,"stroke-width":1.6});
      dot.appendChild(el("title",{},txt));
      svg.appendChild(dot);
      if(state.show1mValues)svg.appendChild(el("text",{x:Math.min(W-padR-4,Math.max(padL+30,xx)),y:yy+dy,fill:col,"font-size":10,"font-weight":"bold","text-anchor":"middle","paint-order":"stroke",stroke:"#0a0e1a","stroke-width":3},txt));
    };
    mark(hiP,hiOf(hiP),"High "+fp(hiOf(hiP))+" · "+fd(hiP.date),DN,-9); mark(loP,loOf(loP),"Low "+fp(loOf(loP))+" · "+fd(loP.date),UP,16);
    labels.push({x:XD(last.ms),y:Y(last.v),color:C_SPOTW,name:"Spot",value:last.v}); }
  // เหตุการณ์: ไอคอนเหนือกราฟตามวันที่
  { const lx=[-1e9,-1e9]; evs.forEach(ev=>{ const xx=XD(ev.ms); const lane=xx-lx[0]>15?0:xx-lx[1]>15?1:0; lx[lane]=xx; const yy=top-(lane?6:18), c=RR_LV[ev.level], g=el("g",{style:"cursor:help"});
    g.appendChild(el("title",{},ev.icon+" "+ev.title+" — "+thDate(rrISO(ev.ms))+" ("+rrLeft(ev.days)+")\n"+ev.detail));
    g.appendChild(el("rect",{x:xx-7.5,y:yy-8.5,width:15,height:13,rx:4,fill:c,"fill-opacity":ev.level==="info"?0.12:0.3,stroke:c,"stroke-opacity":0.8,"stroke-width":ev.level==="urgent"?1.6:0.8}));
    g.appendChild(el("text",{x:xx,y:yy+1.5,"font-size":8.5,"text-anchor":"middle"},ev.icon)); svg.appendChild(g); }); }
  if(seasP.length)rrPctAxis(svg,seasAll,{xa:W-padR,RA,top,bot,dom,Y});
  // ชี้เมาส์ดูทุกค่าของวันนั้น (ช่วงยาว: รวมหลายวันต่อช่อง แสดงค่าของวันทำการล่าสุดในช่อง)
  const hs=Math.max(1,Math.ceil(nDays/420));
  const WD=["Sun","Mon","Tue","Wed","Thu","Fri","Sat"], byDate={}; ser.forEach((p,i)=>{ byDate[p.date]={p,prev:ser[i-1]}; }); const sByD={}; seasP.forEach(p=>{ sByD[rrISO(p.ms)]=p; });
  for(let m0=t0; m0<t1; m0+=hs*864e5){ let ms=m0; if(hs>1)for(let q=hs-1;q>=0;q--){ const z=m0+q*864e5; if(byDate[rrISO(z)]||z===m0){ ms=z; break; } } const iso=rrISO(ms), e=byDate[iso], sp=sByD[iso], m=ma[iso], evd=evs.filter(x=>rrISO(x.ms)===iso), lines=[WD[new Date(ms).getUTCDay()]+" "+rrDateEN(iso,true)+(ms===today?" (Today)":"")];
    if(e){ const p=e.p, d=e.prev?p.v-e.prev.v:null; lines.push("Spot "+(p.live?"live ":"close ")+fp(p.v)+(p.hi!=null&&p.lo!=null?" · H "+fp(p.hi)+" · L "+fp(p.lo):"")+(d!=null?" · Δ prev close "+(d>=0?"+":"")+d.toFixed(3)+" ("+(d>=0?"+":"")+(d/e.prev.v*100).toFixed(2)+"%)":"")); }
    if(m&&!(e&&e.p.live))lines.push(rrSpotAvgLabel(N)+" "+fp(m.v)+(m.full?"":" (partial data)"));
    if(e&&e.p.live&&sa)lines.push(rrSpotAvgLabel(N)+" incl. live spot "+fp(sa.avg));
    if(sp)lines.push("Seasonal "+fp(sp.v)+" ("+(sp.p>=0?"+":"")+(sp.p*100).toFixed(1)+"% from year start, "+rrSeasonYearCount()+"Y avg)");
    if(rN&&new Date(ms).getUTCMonth()+1===cN.mon&&new Date(ms).getUTCFullYear()===cN.yr)lines.push("Radar H "+fp(rN.hi)+" · L "+fp(rN.lo)+" · Mean "+fp(rN.mean));
    { const dd=new Date(ms), o=futK.find(o=>o.q.mon===dd.getUTCMonth()+1&&o.q.yr===dd.getUTCFullYear()); if(o)lines.push(o.sym+" "+fp(o.v)+(o.hi!=null?" · 1M H/L "+fp(o.hi)+" / "+fp(o.lo):"")); }
    if(yel!=null)lines.push("Plan Mid "+yel.toFixed(3));
    evd.forEach(x=>lines.push(x.icon+" "+x.title));
    if(lines.length<2)continue;
    const r=el("rect",{x:X(m0),y:top,width:dayW*hs,height:bot-top,fill:"#fff",opacity:0,style:"cursor:crosshair"}); r.appendChild(el("title",{},lines.join("\n"))); svg.appendChild(r); }
  rrOvDraw(svg,"d",ovD,p=>p.ms>=t0&&p.ms<t1?XD(p.ms):null,p=>Y(p.v),padL+6,top+6);
  rrPlot(content,svg,"daily","Daily price chart");
  rrLineLabels(svg,labels,padL,W-padR,top,bot);
  rrExpandBind(box);
}
// ── มุมมองรายเดือนของกราฟขยาย: spot 6 เดือนย้อนหลัง → เดือนนี้ → future 12 สัญญา (1 ช่อง = 1 เดือน)
function rrDetailMonthly(box,cols,pRoad,range,day){
  const ON=planShow, fp=v=>(+v).toFixed(3), cN=cols.find(c=>c.zone==="now"), sNow=rrSpotNow(), sa=spotAvgOn()?state.spotAvg:null, N=sa?sa.days:spotAvgDays();
  const atFront=state.syms[0]===state.fullList[firstActiveIdx(state.fullList)];
  const M=rrColumnsInRange(cols,range);
  const pricesByMonth=new Map();
  for(const point of day){
    const key=point.date.slice(0,7);
    if(!pricesByMonth.has(key))pricesByMonth.set(key,[]);
    pricesByMonth.get(key).push(point);
  }
  const ma=rrMovAvg(rrDailyAll(),N), seas=rrSeasonProj(M,()=>0,sNow?sNow.v:null)||[], wins=computeRadar(state.cur);
  M.forEach(m=>{ const pre=m.yr+"-"+String(m.mon).padStart(2,"0"), rs=pricesByMonth.get(pre)||[];
    if(rs.length){ m.hi=Math.max(...rs.map(p=>p.hi!=null?+p.hi:p.v)); m.lo=Math.min(...rs.map(p=>p.lo!=null?+p.lo:p.v)); m.c=rs[rs.length-1].v; m.avg=rs.reduce((a,p)=>a+p.v,0)/rs.length; m.n=rs.length; const lr=[...rs].reverse().find(p=>!p.live&&ma[p.date]); m.ma=m.zone==="now"?(sa?sa.avg:null):(lr?ma[lr.date].v:null); }
    const ss=seas.filter(p=>p&&p.c&&p.c.yr===m.yr&&p.c.mon===m.mon); if(ss.length){ m.seas=ss.reduce((a,p)=>a+p.v,0)/ss.length; m.seasN=ss.length; }
    if(m.k!=null){ const v=state.cur[m.k]; if(v!=null&&!isNaN(v))m.f=+v; m.fh=state.hi[m.k]; m.fl=state.lo[m.k]; m.pv=pRoad&&pRoad[m.k]?pRoad[m.k].v:null; const w=wins.find(w=>w.ok&&w.k===m.k); if(w)m.w=w; }
    if(m.zone==="now"&&sNow&&atFront){ const vs=[sNow.v,...state.cur.slice(0,6)]; if(!vs.some(v=>v==null||isNaN(v)))m.w={hi:Math.max(...vs),lo:Math.min(...vs),mean:vs.reduce((a,b)=>a+b,0)/7}; } });
  const bbHi=M.map(m=>m.zone==="future"?m.fh:m.hi), bbLo=M.map(m=>m.zone==="future"?m.fl:m.lo);
  const ovY=rrOv("m"), yel=planMatchesChart()&&ON("yellow")?planMid(state.plan):null, evs=ON("events")?rrEvents(cols):[];
  const pick=(k,key)=>key&&!ON(key)?[]:M.map(m=>m[k]==null?null:m[k]);
  const dom=yDomain([pick("hi","spot"),pick("lo","spot"),pick("ma","spotavg"),pick("seas","seasonal"),pick("f","future"),ON("hl1m")?M.map(m=>m.fh):[],ON("hl1m")?M.map(m=>m.fl):[],ON("bbhl")?bbHi:[],ON("bbhl")?bbLo:[],pick("pv","past"),ON("win")?M.map(m=>m.w?m.w.hi:null):[],ON("win")?M.map(m=>m.w?m.w.lo:null):[],ON("mean")?M.map(m=>m.w?m.w.mean:null):[],yel!=null?[yel]:[],rrOvVals(ovY)]);
  const {W,padL,padR,RA,height}=RR_PLOT, top=46, bot=top+height, H=bot+62;
  const cw=(W-padL-padR)/M.length, X=i=>padL+cw*(i+0.5), Y=v=>top+(bot-top)*(1-(v-dom[0])/((dom[1]-dom[0])||1));
  const svg=el("svg",{viewBox:`0 0 ${W} ${H}`,preserveAspectRatio:"xMidYMid meet","data-mode":"m"}), tx=(x,y,t,a)=>svg.appendChild(el("text",Object.assign({x,y,"font-size":9,"text-anchor":"middle"},a),t));
  const XM=ms=>{ const d=new Date(ms), i=M.findIndex(m=>m.yr===d.getUTCFullYear()&&m.mon===d.getUTCMonth()+1); return i<0?null:X(i)+((d.getUTCDate()-0.5)/new Date(Date.UTC(d.getUTCFullYear(),d.getUTCMonth()+1,0)).getUTCDate()-0.5)*cw; };
  M.forEach((m,i)=>{ const col=m.zone==="now"?C_SPOT:m.zone==="past"?"#94a3b8":m.gap?"#475569":ngSeason(m.mon).col; svg.appendChild(el("rect",{x:X(i)-cw/2,y:top,width:cw,height:bot-top,fill:col,opacity:m.zone==="now"?0.12:0.07}));
    const step=Math.ceil(M.length/24);
    if(i%step===0){
      tx(X(i),bot+15,MONTH_SHORT[m.mon]+" "+String(m.yr).slice(2),{fill:m.zone==="future"?"#cbd5e1":RR_Z[m.zone].col,"font-size":9.5,"font-weight":"bold"});
      svg.appendChild(rrSeasonIcon(m.mon,X(i),bot+28));
      tx(X(i),bot+40,m.zone==="future"?(m.gap?"—":shortSym(state.syms[m.k])):"Spot",{fill:m.zone==="future"?"#7c8aa0":C_SPOTW,"font-size":8});
    }
  });
  rrPriceAxis(svg,dom,Y,top-12);
  rrMonthGrid(svg,M,top,bot);
  tx(padL,bot+56,"Monthly Spot H/L in gray · Spot line shows month-end close · Seasonal shows the monthly average",{fill:"#64748b","text-anchor":"start"});
  const labels=[], line=(key,k,o)=>{ if(!ON(key))return; let seg=[]; const fl=()=>{ if(seg.length>1)svg.appendChild(el("polyline",Object.assign({points:seg.join(" "),fill:"none"},o.a))); seg=[]; }; M.forEach((m,i)=>{ const v=o.get?o.get(m):m[k]; if(v==null)fl(); else seg.push(X(i).toFixed(1)+","+Y(v).toFixed(1)); }); fl(); if(o.lab){ const i=M.findLastIndex(m=>(o.get?o.get(m):m[k])!=null); if(i>=0){ const v=o.get?o.get(M[i]):M[i][k]; labels.push({x:X(i),y:Y(v),color:o.a.stroke,name:o.lab,value:v}); } } };
  if(yel!=null){ svg.appendChild(el("line",{x1:padL,y1:Y(yel),x2:W-padR,y2:Y(yel),stroke:C_MEAN,"stroke-width":2,opacity:0.8})); labels.push({x:W-padR,y:Y(yel),color:C_MEAN,name:"Plan Mid",value:yel}); }
  if(ON("bbhl"))drawHLBand({svg,x:X,y:Y},bbHi,bbLo,{color:C_1M});
  M.forEach((m,i)=>{ const x=X(i);
    if(m.w&&ON("win"))drawRangeMark({svg,y:Y},x,m.w.hi,m.w.lo,{width:cw*0.28,color:C_WIN,lw:1.8});
    if(m.fh!=null&&m.fl!=null&&ON("hl1m"))drawRangeMark({svg,y:Y},x,m.fh,m.fl,{width:cw*0.14,color:C_1M,lw:1.4,vopacity:0.4,capHiLo:true});
    if(m.hi!=null&&ON("spot"))svg.appendChild(el("rect",{x:x-cw*0.16,y:Y(m.hi),width:cw*0.32,height:Math.max(1,Y(m.lo)-Y(m.hi)),rx:2,fill:"#94a3b8",opacity:0.35})); });
  line("mean",null,{lab:"6M Mean",get:m=>m.w?m.w.mean:null,a:{stroke:C_MEAN,"stroke-width":1.5,"stroke-dasharray":"5 4"}});
  line("past","pv",{lab:"Prev Fut",a:{stroke:C_PASTL,"stroke-width":2,"stroke-dasharray":"5 4"}});
  line("seasonal","seas",{a:{stroke:C_SEAS,"stroke-width":1.9,"stroke-dasharray":"6 3"},lab:rrSeasonLabel()});
  line("spotavg","ma",{a:{stroke:C_SPOT,"stroke-width":1.8,"stroke-dasharray":"7 4"},lab:rrSpotAvgLabel(N)});
  const iN=M.findIndex(m=>m.zone==="now"), i0=M.findIndex(m=>m.k===0);
  if(ON("spot")&&ON("future")&&atFront&&iN>=0&&M[iN].c!=null&&i0>0&&M[i0].f!=null)svg.appendChild(el("line",{x1:X(iN),y1:Y(M[iN].c),x2:X(i0),y2:Y(M[i0].f),stroke:C_PRICE,"stroke-width":2.4}));
  line("future","f",{a:{stroke:C_PRICE,"stroke-width":2.4},lab:"Futures"}); line("spot","c",{a:{stroke:C_SPOTW,"stroke-width":2.2},lab:"Spot"});
  M.forEach((m,i)=>{ const showValue=i%Math.ceil(M.length/24)===0; const dot=(v,col)=>{ svg.appendChild(el("circle",{cx:X(i),cy:Y(v),r:3,fill:col})); if(showValue)tx(X(i),Y(v)-7,v.toFixed(2),{fill:col,"font-weight":"bold","paint-order":"stroke",stroke:"#0a0e1a","stroke-width":3}); }; if(m.c!=null&&ON("spot"))dot(m.c,C_SPOTW); if(m.f!=null&&ON("future"))dot(m.f,C_PRICE); });
  M.forEach((m,i)=>{ const es=evs.filter(e=>{ const d=new Date(e.ms); return d.getUTCFullYear()===m.yr&&d.getUTCMonth()+1===m.mon; }); if(es.length)tx(X(i),top-12,[...new Set(es.map(e=>e.icon))].join(""),{"font-size":9.5}); m.es=es; });
  rrPctAxis(svg,seas,{xa:W-padR,RA,top,bot,dom,Y});
  M.forEach((m,i)=>{ const L=[MONTH_SHORT[m.mon]+" "+m.yr+(m.zone==="past"?" · Past":m.zone==="now"?" · Now":" · Futures")];
    if(m.c!=null)L.push("Spot "+(m.zone==="now"?"now ":"month-end ")+fp(m.c)+" · H "+fp(m.hi)+" · L "+fp(m.lo)+" · Avg "+fp(m.avg)+" ("+m.n+" days)");
    if(m.ma!=null)L.push(rrSpotAvgLabel(N)+(m.zone==="now"?" today ":" month-end ")+fp(m.ma)); if(m.seas!=null)L.push("Seasonal Monthly Avg "+fp(m.seas));
    if(m.f!=null)L.push(shortSym(state.syms[m.k])+" "+fp(m.f)+(m.fh!=null?" · 1M H/L "+fp(m.fh)+" / "+fp(m.fl):"")+(m.pv!=null?" · Prev "+fp(m.pv):"")); if(m.w)L.push("Radar H "+fp(m.w.hi)+" · L "+fp(m.w.lo)+" · Mean "+fp(m.w.mean)); if(m.gap)L.push(m.sym?m.sym+" expired":"No futures contract"); m.es.forEach(e=>L.push(e.icon+" "+rrDateEN(rrISO(e.ms))+" "+e.title));
    const r=el("rect",{x:X(i)-cw/2,y:top,width:cw,height:bot-top,fill:"#fff",opacity:0,style:"cursor:crosshair"}); r.appendChild(el("title",{},L.join("\n"))); svg.appendChild(r); });
  rrOvDraw(svg,"m",ovY,p=>XM(p.ms),p=>Y(p.v),padL+6,top+6);
  rrPlot(box,svg,"monthly","Monthly price chart");
  rrLineLabels(svg,labels,padL,W-padR,top,bot);
}
// Position labels beside their own data points, clearing existing text and other labels.
function rrLineLabels(svg,labels,left,right,top,bottom){
  const occupied=Array.from(svg.querySelectorAll("text"),node=>node.getBBox())
    .filter(b=>b.width&&b.x<right&&b.x+b.width>left&&b.y<bottom&&b.y+b.height>top);
  for(const item of labels){
    const {x,y,color,name,value,title}=item;
    if(!Number.isFinite(value)||!Number.isFinite(x)||!Number.isFinite(y)||y<top||y>bottom)continue;
    const text=el("text",{class:"rr-line-label","data-series-label":name,style:`--line-color:${color}`},
      `${name} ${value.toFixed(2)}`);
    const group=el("g",{});
    svg.appendChild(group);
    group.appendChild(text);
    const {width,height,y:textTop}=text.getBBox();
    const candidates=[];
    for(const dy of [-9,9,-22,22,-35,35,-48,48,-61,61]){
      const ty=Math.max(top+height/2+3,Math.min(bottom-height/2-3,y+dy));
      for(const tx of [x+8,x-width-8,x-width/2]){
        const bx=Math.max(left+4,Math.min(right-width-4,tx));
        const box={x:bx,y:ty-height/2,width,height};
        const overlaps=occupied.filter(b=>box.x<b.x+b.width+5&&box.x+width+5>b.x&&
          box.y<b.y+b.height+3&&box.y+height+3>b.y).length;
        candidates.push({box,ty,score:overlaps*1000+Math.hypot(ty-y,Math.max(bx-x,x-bx-width,0))});
      }
    }
    const {box,ty}=candidates.reduce((best,c)=>c.score<best.score?c:best);
    occupied.push(box);
    const lineX=Math.max(box.x,Math.min(box.x+width,x)), lineY=ty<y?box.y+height:box.y;
    group.prepend(el("line",{x1:x,y1:y,x2:lineX,y2:lineY,stroke:color,class:"rr-line-leader"}));
    text.setAttribute("x",box.x);
    text.setAttribute("y",box.y-textTop);
    group.appendChild(el("title",{},title||`${name} · ${value.toFixed(3)} ${PRICE_UNIT}`));
  }
}
function rrPanel(evs,seas,cols){
  let box=getEl("rrEvents"); const ch=getEl("chartCurrent"); if(!ch)return;
  if(!box){ box=document.createElement("div"); box.id="rrEvents"; ch.insertAdjacentElement("afterend",box); }
  if(!getEl("rrEvCss")){ const st=document.createElement("style"); st.id="rrEvCss"; st.textContent=`
    #rrEvents{margin-top:8px;display:grid;grid-template-columns:repeat(auto-fit,minmax(340px,1fr));gap:10px;font-size:12px;line-height:1.45}
    #rrEvents .rr-card{border:1px solid var(--border,#1f2937);border-radius:10px;padding:8px 10px;background:rgba(15,23,42,.35)}
    #rrEvents h4{margin:0 0 6px;font-size:13px} #rrEvents table{width:100%;border-collapse:collapse}
    #rrEvents td{padding:3px 5px;border-top:1px solid rgba(148,163,184,.12);vertical-align:top}
    #rrEvents td.d{white-space:nowrap;font-family:var(--fx-num,inherit)} #rrEvents .lv{display:inline-block;min-width:58px;text-align:center;border-radius:9px;padding:0 6px;font-size:11px;font-weight:700}
    #rrEvents small{color:var(--muted,#94a3b8)} #rrEvents .ln{display:flex;gap:8px;margin:4px 0} #rrEvents .ln i{flex:0 0 26px;height:0;margin-top:8px;border-top:3px solid}
    #rrEvents .warnbox{margin-top:6px;padding:5px 8px;border-radius:8px;background:rgba(251,191,36,.10);color:#fbbf24}
    #rrEvents .rr-alert{grid-column:1/-1;border-width:1.5px;padding:10px 12px}.rr-alert h4{display:flex;align-items:center;gap:7px}.rr-alert .rr-big{font-size:15px;font-weight:800}.rr-alert .rr-metrics{display:flex;flex-wrap:wrap;gap:6px;margin:6px 0}.rr-alert .rr-metrics b{padding:2px 7px;border-radius:8px;background:rgba(15,23,42,.65);font-family:var(--fx-num,inherit)}
    #rrEvents .rr-caution{margin-top:5px;color:#fbbf24}`; document.head.appendChild(st); }
  const rows=evs.slice(0,14).map(e=>{ const d=new Date(e.ms), c=RR_LV[e.level];
    return `<tr style="${e.level!=="info"?`background:${c}14`:""}"><td>${e.icon}</td><td class="d">${RR_WD[d.getUTCDay()]} ${thDate(rrISO(e.ms))}</td><td><span class="lv" style="color:${c};border:1px solid ${c}66">${rrLeft(e.days)}</span></td><td><b>${planEsc(e.title)}</b><br><small>${planEsc(e.detail)}</small></td></tr>`; }).join("");
  const s=state.spotSeas, yrs=s&&s.years?s.years.join(" · "):"3 ปีก่อน", sa=state.spotAvg, nowC=cols.find(c=>c.zone==="now"), al=rrSeasonAlert();
  let warn="";
  if(!s) warn=`⚠ ยังไม่มีเส้น Seasonal — ดึงข้อมูลจาก backend ไม่ได้ (/api/spot_seasonal ไม่ตอบ) · ระบบจะลองใหม่ทุก 5 นาที`;
  else if(s.daily&&s.daily.pct&&!rrSpotNow()&&planShow("seasonal")) warn=`⚠ ยังวางเส้น Seasonal ไม่ได้ — ไม่มีราคา spot Pepperstone ให้เป็นจุดเริ่ม (ต้องมีเทอร์มินัล Pepperstone ออนไลน์และมีไม้ NatGas เปิดอยู่)`;
  else if(!s.months_with_data) warn=`⚠ ยังไม่มีเส้น Seasonal — backend มีราคาปิด spot ตั้งแต่ ${s.first?thDate(s.first):"—"} เท่านั้น ยังไม่มีปี ${yrs} (ต้องรัน reader/backfill_spot_d1.py ดึงย้อนหลัง ~3 ปีจาก MT5 Pepperstone)`;
  else if(!s.full) warn=`⚠ Seasonal บางเดือนมีข้อมูลไม่ครบ ${(s.years||[]).length} ปี — เฉลี่ยเฉพาะปีที่มี (ชี้เมาส์ที่จุดบนเส้นเพื่อดูรายปี)`;
  const pc=v=>(v==null?"—":(v>=0?"+":"")+(v*100).toFixed(1)+"%"), pt=(v,p)=>v==null?"—":(p*(1+v)).toFixed(3), alert=al?`<div class="rr-card rr-alert" style="border-color:${al.color}88;background:${al.color}0f"><h4><span class="rr-big" style="color:${al.color}">${al.icon} Seasonal Alert · ${al.title}</span><small>· ความเชื่อมั่น${al.confidence}</small></h4><div class="rr-metrics"><b>7 วัน ${pc(al.av[7])} → ${pt(al.av[7],al.spot)}</b><b>14 วัน ${pc(al.av[14])} → ${pt(al.av[14],al.spot)}</b><b>30 วัน ${pc(al.av[30])} → ${pt(al.av[30],al.spot)}</b><b>${al.vote.up} ปีขึ้น · ${al.vote.down} ปีลง · ${al.vote.flat} ปีทรงตัว</b></div><div>Spot ${al.spot.toFixed(3)} เทียบ Avg14 ${al.a14.avg.toFixed(3)} (${pc(al.gap)}) · <b style="color:${al.confirm?al.color:"#fbbf24"}">${al.confirm?"ราคาปัจจุบันยืนยันทิศทางระยะใกล้":"ราคาปัจจุบันยังไม่ยืนยันทิศทาง"}</b></div><div class="rr-caution">ระวัง: ต่ำกว่า ${al.down.toFixed(3)} = เริ่มยืนยันแรงลง · เหนือ ${al.up.toFixed(3)} = เริ่มยืนยันแรงขึ้น · เป็น Alert ความเสี่ยงจากรูปแบบย้อนหลัง ไม่ใช่ BUY/SELL</div></div>`:"";
  box.innerHTML=`${alert}<div class="rr-card"><h4>🔔 เหตุการณ์ข้างหน้า <small>· ไอคอนบนกราฟ = วันที่เกิด · แดง ≤1 วัน · เหลืองใกล้แล้ว</small></h4>${rows?`<table>${rows}</table>`:"<small>ไม่มีเหตุการณ์ในช่วงกราฟ</small>"}</div>
  <div class="rr-card"><h4>📘 เส้นบนกราฟ (3 เส้นหลัก)</h4>
    <div class="ln"><i style="border-color:${C_SPOTW}"></i><div><b style="color:${C_SPOTW}">Spot Pepperstone</b> — ราคาปิดรายวัน NatGas (CFD) ของ Pepperstone ย้อนหลัง 2 เดือน ต่อด้วยราคาสดตอนนี้จาก MT5 · อยู่ในโซน<span style="color:${RR_Z.past.col}"> อดีต</span>→<span style="color:${C_SPOT}">ปัจจุบัน</span> แล้วเส้นประพาไปหาราคา future สัญญาแรก</div></div>
    <div class="ln"><i style="border-color:${C_SEAS};border-top-style:dashed"></i><div><b style="color:${C_SEAS}">${rrSeasName()}${s&&s.daily&&s.daily.pct?" แบบ TradingView":""} (${yrs})</b> — ${s&&s.daily&&s.daily.pct?"วิธีเดียวกับ TradingView Seasonals: แต่ละปีคิด % เปลี่ยนจากราคาปิดวันแรกของปี แล้วเฉลี่ย % ของปีที่เลือก · บนกราฟเริ่มที่ราคา spot ตอนนี้ (โซนปัจจุบัน) แล้วปรับตาม % เฉลี่ยทั้งย้อนหลังและล่วงหน้า = ทิศทาง ปกติ ตามฤดูกาล":"ทุกเดือนบนแกน = ราคาปิดรายวันเฉลี่ยของ spot ในเดือนเดียวกันของ 3 ปีก่อน (แต่ละปีเฉลี่ยรายเดือนก่อน แล้วเฉลี่ย 3 ปี)"} · บอกว่า "ปกติ" ราคาเดือนนั้นอยู่ระดับไหนตามฤดูกาล — ราคา future สูงกว่าเส้น = ตลาดคาดแพงกว่าปกติ · ต่ำกว่า = ถูกกว่าปกติ · <i>ไม่ใช่การพยากรณ์</i></div></div>
    <div class="ln"><i style="border-color:${C_SPOT};border-top-style:dashed"></i><div><b style="color:${C_SPOT}">เฉลี่ย spot ${sa?sa.days:spotAvgDays()} วัน</b> — แต่ละจุดคือค่าเฉลี่ยราคาปิดย้อนหลังถึงวันนั้น · เส้นแนวนอนจากวันนี้คือค่าอ้างอิงปัจจุบัน · เลือก 7 / 14 / 30 วันที่ปุ่มเหนือกราฟ${sa?` · ตอนนี้ ${sa.avg.toFixed(3)} จาก ${sa.n_days} วันทำการ`:""}</div></div>
    <div class="ln"><i style="border-color:${C_PRICE}"></i><div><b style="color:${C_PRICE}">ราคา future</b> (เดิม) — 12 สัญญาในโซน<span style="color:${C_PRICE}"> อนาคต</span> · พื้นหลัง: <span style="color:${RR_Z.past.col}">เทา = อดีต</span> · <span style="color:${C_SPOT}">ชมพู = ปัจจุบัน (${nowC?TH_MON[nowC.mon]:""})</span> · สีฤดู = อนาคต</div></div>
    ${warn?`<div class="warnbox">${warn}</div>`:""}</div>`;
}

// ปุ่มเลือกช่วงเฉลี่ย spot (7/14/30 วัน) — จำในเบราว์เซอร์นี้
const SA_OPTS=[7,14,30];
function spotAvgDays(){ let n=30; try{ const v=+localStorage.getItem("rr.spotavg.days"); if(SA_OPTS.includes(v))n=v; }catch{} return n; }
function spotAvgSetDays(n){ try{ localStorage.setItem("rr.spotavg.days",String(n)); }catch{} try{ localStorage.setItem("plan.show.spotavg","1"); }catch{} state.spotAvg=spotAvgCalc(); renderAll(); }
// เฉลี่ยราคาปิดรายวันในช่วง N วันปฏิทิน (กติกาเดียวกับ backend /api/spot_avg: วันละ 1 ค่า · ไม่มีเสาร์-อาทิตย์/วันหยุด · วันนี้ใช้ราคาล่าสุด)
function spotAvgCalc(daysOverride){
  const h=state.spotHist; if(!h||!h.daily)return null;
  const days=SA_OPTS.includes(daysOverride)?daysOverride:spotAvgDays(), t=todayUTC().getTime(), lo=rrISO(t-(days-1)*864e5), rows=h.daily.filter(r=>r.date>=lo&&r.close!=null); if(!rows.length)return null;
  const cl=rows.map(r=>+r.close);
  return {ok:true,days,avg:cl.reduce((a,b)=>a+b,0)/cl.length,n_days:rows.length,min:Math.min(...cl),max:Math.max(...cl),first:rows[0].date,last:rows[rows.length-1].date,full:rows[0].date<=rrISO(t-(days-1-4)*864e5),source:h.source};
}

function rrChartControls(host,items){
  const restoreFocus=host.dataset.rrControlFocus;
  delete host.dataset.rrControlFocus;
  const bar=document.createElement("div");
  bar.className="rr-chart-controls";
  const legend=document.createElement("div");
  legend.className="rr-chart-legend";
  legend.setAttribute("role","group");
  legend.setAttribute("aria-label","Chart series");
  const settings=document.createElement("div");
  settings.className="rr-chart-settings";
  bar.append(legend,settings);
  const buttons=new Map();
  const addButton=(group,key,text,active,action)=>{
    const button=document.createElement("button");
    button.type="button";
    button.textContent=text;
    if(active!=null)button.setAttribute("aria-pressed",String(active));
    button.addEventListener("click",()=>{
      host.dataset.rrControlFocus=key;
      action();
    });
    buttons.set(key,button);
    group.appendChild(button);
    return button;
  };
  for(const item of items){
    const button=addButton(legend,item.key,item.label,planShow(item.key),()=>{
      planShowSet(item.key,!planShow(item.key));
      renderAll();
    });
    button.dataset.legend=item.key;
    button.title=item.title||item.label;
    const swatch=document.createElement("span");
    swatch.className=item.dash?"rr-legend-swatch dashed":"rr-legend-swatch";
    swatch.style.setProperty("--rr-series",item.color);
    if(item.w)swatch.style.setProperty("--rr-stroke",item.w+"px");
    swatch.setAttribute("aria-hidden","true");
    button.prepend(swatch);
  }
  if(items.some(item=>planShow(item.key)!==PLAN_SHOW_DEF[item.key])){
    addButton(legend,"reset","Reset",null,()=>{
      items.forEach(item=>planShowSet(item.key,PLAN_SHOW_DEF[item.key]));
      renderAll();
    });
  }

  const addGroup=label=>{
    const group=document.createElement("div");
    group.className="rr-chart-setting";
    group.setAttribute("role","group");
    group.setAttribute("aria-label",label);
    const text=document.createElement("span");
    text.textContent=label;
    group.appendChild(text);
    settings.appendChild(group);
    return group;
  };
  if(state.spotHist||state.spotFull?.length){
    const average=addGroup("Spot Avg"), selected=planShow("spotavg")?spotAvgDays():null;
    for(const days of SA_OPTS){
      const choice=addButton(average,"avg"+days,days+"D",selected===days,()=>spotAvgSetDays(days));
      choice.title=`Spot average over ${days} days`;
    }
  }
  const compare=addGroup("Compare To");
  const periodLabels={"1":"1W","2":"2W",month:"1M"};
  for(const [period] of DP_OPTS){
    const option=addButton(compare,"compare"+period,periodLabels[period],!state.pastPick&&state.cmpWeeks===period,()=>diffPickSet(period));
    option.dataset.dpick=period;
    option.setAttribute("aria-label",`Compare to ${periodLabels[period]} ago`);
  }
  host.appendChild(bar);
  if(restoreFocus)(buttons.get(restoreFocus)||buttons.get("spot"))?.focus({preventScroll:true});
}

function renderCombo(cur,past){
  const target=getEl("chartCurrent"); target.innerHTML="";
  const baseCols=rrCols(), today=todayUTC().getTime();
  const range=rrMonthlyRange(baseCols,today,"rr.overview.months",RR_PAST_MONTHS);
  const cols=range.set?rrColumnsInRange(baseCols,range):baseCols;
  const iNow=cols.findIndex(c=>c.zone==="now");
  const {W,padL,padR,RA,height}=RR_PLOT;
  let svg=el("svg",{preserveAspectRatio:"xMidYMid meet"});
  const colW=(W-padL-padR)/cols.length, colX=i=>padL+colW*(i+0.5);
  const contractColumns=new Map();
  cols.forEach((c,i)=>{ if(c.k!=null)contractColumns.set(c.k,i); });
  const x=k=>colX(contractColumns.get(k));
  const xSpot=colX(iNow), xDate=ms=>rrXDate(cols,colX,colW,ms);
  const allRoad=computeRoad(cur), allPastRoad=past?computeRoad(past.cur):null;
  const visibleSeries=points=>points.map(point=>contractColumns.has(point.k)?point:{...point,v:null});
  const road=visibleSeries(allRoad), pRoad=allPastRoad?visibleSeries(allPastRoad):null;
  const spotDate=new Date(today);
  const nextMonthMidpoint=new Date(Date.UTC(spotDate.getUTCFullYear(),spotDate.getUTCMonth()+1,15));
  const nextMonthColumn=cols.findIndex(c=>c.yr===nextMonthMidpoint.getUTCFullYear()&&c.mon===nextMonthMidpoint.getUTCMonth()+1);
  const nextContract=cols[nextMonthColumn]?.k;
  const contractLabelPoint=points=>{
    if(nextMonthColumn<0)return points.findLast(point=>point.v!=null);
    const point=points[nextContract];
    return point?.v!=null?point:null;
  };
  const win=computeRadar(cur).map(point=>contractColumns.has(point.k)?point:{...point,ok:false,mean:null});
  const ON=planShow, hl=state.showSeriesHL&&ON("hl1m"), bb=ON("bbhl");
  const visibleValues=values=>values.map((value,k)=>contractColumns.has(k)?value:null);
  const cHi=visibleValues(state.hi), cLo=visibleValues(state.lo);
  const sNow=rrSpotNow(), seas=rrSeasonVals(cols), evs=rrEvents(baseCols);
  const avgDays=spotAvgDays(), showAverage=ON("spotavg");
  const sa=spotAvgOn()?state.spotAvg:null;
  const avgFrom=rrISO(range.t0-(showAverage?avgDays-1:0)*864e5);
  const firstSpot=state.spotHist?.daily?.[0]?.date;
  if(firstSpot&&range.t0<today&&avgFrom<firstSpot)rrFullEnsure();
  const sHist=rrSerRange(range.t0,range.t1);
  const xToday=xDate(today);
  const avgHistory=showAverage?rrMovAvg(rrDailyAll().filter(row=>row.date>=avgFrom),avgDays):{};
  const avgPoints=[];
  for(const point of sHist){
    const average=avgHistory[point.date], position=xDate(point.ms);
    if(!average||position==null||point.live||(sa&&point.ms===today))continue;
    avgPoints.push({x:position,date:point.date,v:average.v,n:average.n});
  }
  if(sa&&xToday!=null)avgPoints.push({x:xToday,date:todayISO(),v:sa.avg,n:sa.n_days});
  const avgReference=sa&&range.t1>today?{x:xToday??padL,v:sa.avg}:null;
  const spotMonths=new Map();
  for(const point of sHist){
    const key=point.date.slice(0,7);
    if(!spotMonths.has(key))spotMonths.set(key,[]);
    spotMonths.get(key).push(point);
  }
  const spotStats=cols.map(c=>{
    if(c.zone==="future")return null;
    const rows=spotMonths.get(`${c.yr}-${String(c.mon).padStart(2,"0")}`);
    if(!rows?.length)return null;
    return {
      hi:Math.max(...rows.map(p=>p.hi??p.v)),
      lo:Math.min(...rows.map(p=>p.lo??p.v)),
      avg:rows.reduce((sum,p)=>sum+p.v,0)/rows.length,
      count:rows.length
    };
  });
  const bbHi=cols.map((c,i)=>c.zone==="future"?cHi[c.k]:spotStats[i]?.hi);
  const bbLo=cols.map((c,i)=>c.zone==="future"?cLo[c.k]:spotStats[i]?.lo);
  const ovM=rrOv("main");
  const seasD=rrSeasonProj(cols,xDate,sNow?.v??sHist.at(-1)?.v,range);
  const atFront=state.syms[0]===state.fullList[firstActiveIdx(state.fullList)];
  const radarPrices=sNow?[sNow.v,...cur.slice(0,6)]:[];
  const rNow=iNow>=0&&atFront&&radarPrices.length===7&&radarPrices.every(Number.isFinite)?{
    hi:Math.max(...radarPrices),lo:Math.min(...radarPrices),mean:radarPrices.reduce((a,b)=>a+b,0)/7
  }:null;
  const planContracts=[...contractColumns.keys()].filter(k=>k<PLAN_WIN);
  const showPlan=planContracts.length>0&&planMatchesChart();
  const overviewRange=document.createElement("div");
  overviewRange.className="rr-overview-range";
  rrMonthlyControls(overviewRange,range,"overview-range");
  target.appendChild(overviewRange);
  const sy=state.spotSeas?.daily?.years||state.spotSeas?.years;
  rrChartControls(target,[
    {key:"spot",color:C_SPOTW,label:"Spot (Pepperstone)"},
    ...(state.spotSeas?[{key:"seasonal",color:C_SEAS,label:rrSeasonLabel()+(sy?.length?` (${sy[0]}–${sy.at(-1)})`:""),dash:"6 3"}]:[]),
    ...(state.spotHist||state.spotFull?.length?[{key:"spotavg",color:C_SPOT,label:rrSpotAvgLabel(avgDays),dash:"7 4"}]:[]),
    {key:"future",color:C_PRICE,label:"Futures"},
    {key:"bbhl",color:C_1M,label:"BB H/L",title:"High/Low band",w:6},
    {key:"hl1m",color:C_1M,label:"1M H/L",title:"1-month High/Low"},
    {key:"win",color:C_WIN,label:"6M H/L",title:"6-month forward High/Low"},
    {key:"mean",color:C_MEAN,label:"6M Mean",dash:"5 3"},
    {key:"past",color:C_PASTL,label:past?"Prev Fut · "+rrDateEN(past.date):"Prev Fut",title:"Previous futures snapshot",dash:"5 4"},
    ...planLegend(),
    {key:"events",color:"#fbbf24",label:"Events"}
  ]);
  const zoneY=9, evRow1=zoneY+31, evRow0=zoneY+47, mainTop=zoneY+60, mainBot=mainTop+height, monY=mainBot+32, dividerY=monY+42, diffTop=dividerY+50, diffBot=diffTop+112, H=diffBot+86;
  svg.setAttribute("viewBox",`0 0 ${W} ${dividerY}`);
  const mainDom=yDomain([
    ON("future")?road.map(o=>o.v):[],
    ON("win")?spanHL(win):[],
    ON("win")&&rNow?[rNow.hi,rNow.lo]:[],
    ON("mean")?win.map(w=>w.mean).concat(rNow?[rNow.mean]:[]):[],
    hl?cHi:[],hl?cLo:[],bb?bbHi:[],bb?bbLo:[],
    pRoad&&ON("past")?pRoad.map(o=>o.v):[],
    ON("spot")?sHist.map(p=>p.v):[],
    sNow&&iNow>=0&&ON("spot")?[sNow.v]:[],
    seasD?seasD.filter(Boolean).map(p=>p.v):(seas||[]),
    avgPoints.map(point=>point.v),
    avgReference?[avgReference.v]:[],
    ovM?ovM.pts.filter(p=>xDate(p.ms)!=null).map(p=>p.v):[],
    showPlan&&ON("yellow")?[planMid(state.plan)]:[],
    showPlan&&ON("old")?[state.plan.L,state.plan.H,state.plan.base,state.plan.lines.no_buy,state.plan.lines.no_sell]:[]
  ]);
  const yMain=v=>mainTop+(mainBot-mainTop)*(1-(v-mainDom[0])/((mainDom[1]-mainDom[0])||1));
  if(seasD)seasD.forEach(p=>{ if(p)p.y=yMain(p.v); });
  const scMain={svg,x,y:yMain,colW}, labels=[];
  // ── พื้นหลังแยกโซน: อดีต (เทา) · ปัจจุบัน (ชมพู) · อนาคต (สีฤดู — 7 สัญญาในกรอบแผนเข้มกว่า)
  cols.forEach((c,i)=>{ const xl=colX(i)-colW/2;
    if(c.gap){ svg.appendChild(el("rect",{x:xl,y:mainTop,width:colW,height:mainBot-mainTop,fill:"#475569",opacity:0.10})); return; }
    if(c.zone==="future"){ const s=ngSeason(c.mon), cy=inWin(c.k); svg.appendChild(el("rect",{x:xl,y:mainTop,width:colW,height:mainBot-mainTop,fill:s.col,opacity:cy?0.17:0.05})); if(cy)svg.appendChild(el("rect",{x:xl,y:mainTop,width:colW,height:3,fill:s.col,opacity:0.9})); }
    else { const z=RR_Z[c.zone]; svg.appendChild(el("rect",{x:xl,y:mainTop,width:colW,height:mainBot-mainTop,fill:z.col,opacity:z.bg})); svg.appendChild(el("rect",{x:xl,y:mainTop,width:colW,height:3,fill:z.col,opacity:0.9})); } });
  for(const [name,zone] of Object.entries(RR_Z)){
    const first=cols.findIndex(c=>c.zone===name);
    if(first<0)continue;
    const last=cols.findLastIndex(c=>c.zone===name);
    const left=colX(first)-colW/2, right=colX(last)+colW/2;
    svg.appendChild(el("rect",{x:left+1.5,y:zoneY,width:Math.max(0,right-left-3),height:15,rx:4,fill:zone.col,"fill-opacity":0.16,stroke:zone.col,"stroke-opacity":0.55,"stroke-width":1}));
    if(right-left>=28){
      const label=right-left<68?(name==="past"?"Spot":name==="future"?"Fut":"Now"):zone.label;
      svg.appendChild(el("text",{x:(left+right)/2,y:zoneY+11,fill:zone.col,"font-size":9.5,"font-weight":"bold","text-anchor":"middle"},label));
    }
  }
  rrPriceAxis(svg,mainDom,yMain,mainTop-12);
  if(cols.length<=4)rrDailyTicks(svg,range.t0,range.t1,xDate,mainTop,mainBot);
  else rrMonthGrid(svg,cols,mainTop,mainBot,true);
  if(bb)drawHLBand({svg,x:colX,y:yMain},bbHi,bbLo,{color:C_1M});
  if(hl)drawSeriesHL(scMain,cur,cHi,cLo,{values:state.show1mValues});
  if(ON("win")||ON("mean"))drawWindowBars(scMain,win,{color:C_WIN,bars:ON("win"),mean:ON("mean"),meanTick:false,meanLine:ON("mean"),showBase:false});
  if(rNow){ const g=el("g",{style:"cursor:help"}), nm=TH_MON[cols[iNow].mon];
    g.appendChild(el("title",{},"Radar เดือนปัจจุบัน ("+nm+"): H/L ของ spot ตอนนี้ + 6 สัญญาถัดไป ("+shortSym(state.syms[0])+"–"+shortSym(state.syms[5])+") · H "+rNow.hi.toFixed(3)+" · L "+rNow.lo.toFixed(3)+" · mean "+rNow.mean.toFixed(3)+"\nเหมือนแท่ง H/L 6 เดือนหน้าของช่องอื่น แต่ใช้ราคา spot แทนสัญญาเดือนนี้ (สัญญา "+nm+" หมดอายุไปแล้ว)"));
    if(ON("win"))drawRangeMark({svg:g,y:yMain},xSpot,rNow.hi,rNow.lo,{width:colW*(state.hlStyle==="box"?0.22:0.2),color:C_WIN,lw:2});
    svg.appendChild(g);
    if(ON("mean")){ const m0=win.find(w=>w.ok); if(m0)svg.appendChild(el("line",{x1:xSpot,y1:yMain(rNow.mean),x2:x(m0.k),y2:yMain(m0.mean),stroke:C_MEAN,"stroke-width":1.6,"stroke-dasharray":"5 4"})); } }
  if(showPlan)drawPlanLines(svg,x,yMain,colW,labels,planContracts);
  const lastAverage=avgPoints.at(-1), averageLabel=rrSpotAvgLabel(avgDays);
  if(avgPoints.length>1){
    const line=el("polyline",{
      points:avgPoints.map(point=>point.x.toFixed(1)+","+yMain(point.v).toFixed(1)).join(" "),
      fill:"none",stroke:C_SPOT,"stroke-width":1.9,"stroke-dasharray":"7 4","data-line":"spotavg-history"
    });
    line.appendChild(el("title",{},`${averageLabel} · Trailing ${avgDays} calendar days at each close`));
    svg.appendChild(line);
  }else if(lastAverage){
    svg.appendChild(el("circle",{cx:lastAverage.x,cy:yMain(lastAverage.v),r:2.5,fill:C_SPOT,"data-line":"spotavg-history"}));
  }
  if(avgReference){
    const y=yMain(avgReference.v);
    const reference=el("line",{x1:avgReference.x,y1:y,x2:W-padR,y2:y,stroke:C_SPOT,"stroke-width":1.7,
      "stroke-dasharray":"3 4",opacity:0.65,"data-line":"spotavg-reference"});
    reference.appendChild(el("title",{},`Current ${averageLabel} reference · ${avgReference.v.toFixed(3)} ${PRICE_UNIT}`));
    svg.appendChild(reference);
  }
  if(lastAverage){
    labels.push({x:lastAverage.x,y:yMain(lastAverage.v),color:C_SPOT,name:averageLabel,value:lastAverage.v,
      title:`${rrDateEN(lastAverage.date,true)} · ${lastAverage.v.toFixed(3)} ${PRICE_UNIT} from ${lastAverage.n} trading-day closes`});
  }else if(avgReference){
    labels.push({x:avgReference.x,y:yMain(avgReference.v),color:C_SPOT,name:averageLabel,value:avgReference.v});
  }
  if(seasD||(seas&&!(state.spotSeas.daily&&state.spotSeas.daily.pct))){                                                // เส้น Seasonal เทียบกับ spot ตอนนี้ตลอดช่วงกราฟ · backend เก่า → รายเดือน
    const pts=seasD||cols.map((c,i)=>seas[i]==null?null:{x:colX(i),y:yMain(seas[i]),v:seas[i],c,i});
    let seg=[]; const flush=()=>{ if(seg.length>1){ svg.appendChild(el("polyline",{points:seg.map(p=>p.x.toFixed(1)+","+p.y.toFixed(1)).join(" "),fill:"none",stroke:C_SEAS,"stroke-width":seasD?1.9:2.3,"stroke-dasharray":"6 3","stroke-linejoin":"round",opacity:0.95,"data-line":"seasonal"})); } seg=[]; };
    pts.forEach(p=>{ if(p)seg.push(p); else flush(); }); flush();
    const pointsByMonth=new Map();
    for(const point of pts){
      if(!point)continue;
      if(!pointsByMonth.has(point.i))pointsByMonth.set(point.i,[]);
      pointsByMonth.get(point.i).push(point);
    }
    cols.forEach((c,i)=>{ const cp=pointsByMonth.get(i); if(!cp?.length)return; const h=el("polyline",{points:cp.map(p=>p.x.toFixed(1)+","+p.y.toFixed(1)).join(" "),fill:"none",stroke:"#000","stroke-width":10,opacity:0,style:"cursor:help"}); h.appendChild(el("title",{},seasD?rrSeasonPctTip(c.mon):rrSeasonTip(c.mon))); svg.appendChild(h); });
    if(!seasD)pts.forEach(p=>{ if(!p)return; svg.appendChild(el("circle",{cx:p.x,cy:p.y,r:2.8,fill:"#0a0e1a",stroke:C_SEAS,"stroke-width":1.6})); });
    const point=nextMonthColumn<0?pts.findLast(Boolean):pointsByMonth.get(nextMonthColumn)
      ?.find(p=>p.ms==null||p.ms===nextMonthMidpoint.getTime());
    if(point){
      const month=MONTH_SHORT[point.c.mon];
      const date=point.ms==null?month:rrDateEN(rrISO(point.ms),true);
      labels.push({x:point.x,y:point.y,color:C_SEAS,name:`${rrSeasonLabel()} ${month}`,value:point.v,
        title:`${rrSeasonLabel()} · ${date} · ${point.v.toFixed(3)} ${PRICE_UNIT}`});
    }
  }
  rrPctAxis(svg,seasD,{xa:W-padR,RA,top:mainTop,bot:mainBot,dom:mainDom,Y:yMain});
  if(pRoad&&ON("past")){
    drawLine(scMain,pRoad,{color:C_PASTL,dash:"5 4"});
    const point=contractLabelPoint(pRoad);
    if(point)labels.push({x:x(point.k),y:yMain(point.v),color:C_PASTL,name:`Prev Fut ${MONTH_SHORT[point.m]}`,value:point.v,
      title:`Futures snapshot on ${rrDateEN(past.date,true)} · ${shortSym(state.syms[point.k])} · ${point.v.toFixed(3)} ${PRICE_UNIT}`});
  }
  if(ON("future")){
    const point=contractLabelPoint(road);
    drawLine(scMain,road,{color:C_PRICE,dots:true,values:true,skipValueAt:point?.k});
    if(point)labels.push({x:x(point.k),y:yMain(point.v),color:C_PRICE,name:`Fut ${shortSym(state.syms[point.k])}`,value:point.v});
  }
  if(ON("mean")){
    const point=win.findLast(w=>w.ok);
    if(point)labels.push({x:x(point.k),y:yMain(point.mean),color:C_MEAN,name:"6M Mean",value:point.mean});
  }
  // ── เส้น spot: ราคาปิดรายวันย้อนหลัง 2 เดือน → ราคาตอนนี้ (Pepperstone)
  if(ON("spot")){ const sp=sHist.map(p=>({x:xDate(p.ms),y:yMain(p.v),p})).filter(o=>o.x!=null);
    if(sp.length>1)svg.appendChild(el("polyline",{points:sp.map(o=>o.x.toFixed(1)+","+o.y.toFixed(1)).join(" "),fill:"none",stroke:C_SPOTW,"stroke-width":2.2,"stroke-linejoin":"round"}));
    const hoverStep=Math.ceil(sp.length/600);
    sp.forEach((o,i)=>{ if(i%hoverStep!==0)return; const g=el("g",{}); g.appendChild(el("title",{},"spot Pepperstone "+thDate(o.p.date)+(o.p.live?" (ตอนนี้)":" ปิด")+" "+o.p.v.toFixed(3)+(o.p.lo!=null&&o.p.hi!=null&&!o.p.live?" · L "+(+o.p.lo).toFixed(3)+" H "+(+o.p.hi).toFixed(3):""))); g.appendChild(el("circle",{cx:o.x,cy:o.y,r:o.p.live?0:1.5,fill:C_SPOTW,opacity:0.8})); svg.appendChild(g); });
  }
  if(xToday!=null){ svg.appendChild(el("line",{x1:xToday,y1:mainTop,x2:xToday,y2:mainBot,stroke:C_SPOT,"stroke-width":1,opacity:0.6})); svg.appendChild(el("text",{x:xToday+3,y:mainBot-4,fill:C_SPOT,"font-size":8.5,"font-weight":"bold"},"Today "+rrDateEN(todayISO()))); }
  if(sNow&&xToday!=null&&ON("spot")){
    const xs=xToday, ys=yMain(sNow.v), first=road.find(point=>point.v!=null);
    if(first?.k===0&&ON("future")&&atFront)svg.appendChild(el("line",{x1:xs,y1:ys,x2:x(0),y2:yMain(first.v),stroke:C_PRICE,"stroke-width":2.4}));
    const g=el("g",{}); const si=state.spotInfo; g.appendChild(el("title",{},"spot ตอนนี้ "+sNow.v.toFixed(3)+" · "+sNow.src+(si&&si.bid!=null&&si.ask!=null?" · bid "+si.bid.toFixed(3)+" / ask "+si.ask.toFixed(3):"")));
    g.appendChild(el("circle",{cx:xs,cy:ys,r:4.2,fill:C_SPOTW,stroke:"#0a0e1a","stroke-width":1.2}));
    labels.push({x:xs,y:ys,color:C_SPOTW,name:"Spot",value:sNow.v,
      title:`${sNow.live?"Live":"Last"} Pepperstone spot · ${sNow.v.toFixed(3)} ${PRICE_UNIT}`});
    svg.appendChild(g); }
  // ── เหตุการณ์ข้างหน้า: ไอคอนเหนือกราฟ + เส้นตั้งตามวันที่
  if(ON("events")){ const lastX=[-1e9,-1e9];
    evs.forEach(ev=>{ const ex=xDate(ev.ms); if(ex==null)return; const lane=ex-lastX[0]>15?0:ex-lastX[1]>15?1:0; lastX[lane]=ex; const yy=lane?evRow1:evRow0, c=RR_LV[ev.level];
      const g=el("g",{style:"cursor:help"}); g.appendChild(el("title",{},ev.icon+" "+ev.title+" — "+thDate(rrISO(ev.ms))+" ("+rrLeft(ev.days)+")\n"+ev.detail));
      g.appendChild(el("rect",{x:ex-7.5,y:yy-8.5,width:15,height:13,rx:4,fill:c,"fill-opacity":ev.level==="info"?0.12:0.3,stroke:c,"stroke-opacity":0.8,"stroke-width":ev.level==="urgent"?1.6:0.8}));
      g.appendChild(el("text",{x:ex,y:yy+1.5,"font-size":8.5,"text-anchor":"middle"},ev.icon)); svg.appendChild(g); }); }
  // ── แกนเดือน: อดีต/ปัจจุบัน = spot (เขียนเดือนกำกับ) · อนาคต = สัญญา future
  const monthLabelStep=Math.ceil(cols.length/24);
  cols.forEach((c,i)=>{
    if((i-Math.max(0,iNow))%monthLabelStep!==0)return;
    const xx=colX(i), stats=spotStats[i];
    if(c.gap){ const t=el("text",{x:xx,y:monY,fill:"#64748b","font-size":10,"text-anchor":"middle"},MONTH_SHORT[c.mon]); t.appendChild(el("title",{},c.sym?c.sym+" expired":"No futures contract")); svg.appendChild(t);
      svg.appendChild(rrSeasonIcon(c.mon,xx,monY+13,true));
      svg.appendChild(el("text",{x:xx,y:monY+24,fill:"#64748b","font-size":8,"text-anchor":"middle"},c.sym||"—"));
      if(c.sym)svg.appendChild(el("text",{x:xx,y:monY+34,fill:"#64748b","font-size":7.5,"text-anchor":"middle"},"Expired")); return; }
    if(c.zone==="future"){ const k=c.k, m=c.mon; svg.appendChild(el("text",{x:xx,y:monY,fill:"#cbd5e1","font-size":10,"text-anchor":"middle"},MONTH_SHORT[m])); svg.appendChild(rrSeasonIcon(m,xx,monY+13)); const ct=el("text",{x:xx,y:monY+24,fill:"#7c8aa0","font-size":8,"text-anchor":"middle"},shortSym(state.syms[k])); ct.appendChild(el("title",{},periodText(state.syms[k]))); svg.appendChild(ct); const rg=el("text",{x:xx,y:monY+34,fill:"#5b6b82","font-size":7.5,"text-anchor":"middle"},periodRange(state.syms[k])); rg.appendChild(el("title",{},periodText(state.syms[k]))); svg.appendChild(rg); return; }
    const z=RR_Z[c.zone], now=c.zone==="now";
    svg.appendChild(el("text",{x:xx,y:monY,fill:z.col,"font-size":10,"font-weight":"bold","text-anchor":"middle"},MONTH_SHORT[c.mon]+" "+String(c.yr).slice(2)));
    svg.appendChild(rrSeasonIcon(c.mon,xx,monY+13));
    const sl=el("text",{x:xx,y:monY+24,fill:C_SPOTW,"font-size":8.5,"font-weight":"bold","text-anchor":"middle"},now?"Spot Now":"Spot "+MONTH_SHORT[c.mon]); sl.appendChild(el("title",{},"spot Pepperstone เดือน "+TH_MON[c.mon]+" "+c.yr+(stats?" · เฉลี่ยราคาปิด "+stats.avg.toFixed(3)+" จาก "+stats.count+" วัน":" · ไม่มีข้อมูล"))); svg.appendChild(sl);
    svg.appendChild(el("text",{x:xx,y:monY+34,fill:"#7c8aa0","font-size":7.5,"text-anchor":"middle"},now?(sNow?"Last "+sNow.v.toFixed(2):"—"):(stats?"Avg "+stats.avg.toFixed(2):"No data"))); });
  rrOvDraw(svg,"main",ovM,p=>xDate(p.ms),p=>yMain(p.v),padL+6,mainTop+6);
  rrPanel(evs,seas,baseCols);
  svg.classList.add("rr-chart");
  rrPlot(target,svg,"overview","RoadRadar overview price chart");
  rrLineLabels(svg,labels,padL,W-padR,mainTop,mainBot);
  rrDetail(baseCols,target,allPastRoad);            // ลำดับ: กราฟหลัก → กราฟขยาย → Diff
  svg=el("svg",{preserveAspectRatio:"xMidYMid meet",viewBox:`0 ${dividerY-6} ${W} ${H-dividerY+6}`,"data-part":"diff"});
  svg.appendChild(el("line",{x1:padL,y1:dividerY,x2:W-padR,y2:dividerY,stroke:"#334155","stroke-width":1}));
  // ── Diff (ทำใหม่): หัวบอกวันที่ · แท่งส่วนต่าง · แกน x = ซีรีส์ราคา future (สัญญา / ราคาตอนนี้ / ราคาอดีต) ──
  const dNow=todayISO(), dPast=past?past.date:null, gapD=dPast?daysBetween(dPast,dNow):null;
  svg.appendChild(el("text",{x:padL,y:diffTop-30,fill:"#e2e8f0","font-size":12,"font-weight":"bold"},`Price Diff · ${rrDateEN(dNow,true)} vs ${dPast?rrDateEN(dPast,true):"—"} (${diffUnit()})`));
  svg.appendChild(el("text",{x:padL,y:diffTop-15,fill:"#94a3b8","font-size":9.5},dPast?`Snapshot from ${gapD} days ago${past.sample?" · Sample":""} · Change the date with Compare to`:"No prior snapshot available"));
  const diffColW=(W-padL-padR)/baseCols.length, diffColX=i=>padL+diffColW*(i+0.5);
  const diffX=k=>diffColX(baseCols.findIndex(c=>c.k===k));
  const diffSpot=baseCols.findIndex(c=>c.zone==="now"), diffSpotX=diffColX(diffSpot);
  const diff=allPastRoad?diffOf(allRoad.map(o=>o.v),allPastRoad.map(o=>o.v)):[];
  const ovX=rrOv("diff"), hasDiff=diff.some(v=>v!=null),dDom=hasDiff||ovX?symmetric(diff.concat(ovX?ovX.pts.map(p=>rrOvDiff(ovX,p)):[])):[-0.1,0.1];
  const yDiff=v=>diffTop+(diffBot-diffTop)*(1-(v-dDom[0])/((dDom[1]-dDom[0])||1));
  rrPriceAxis(svg,dDom,yDiff,null,4);
  svg.appendChild(el("line",{x1:padL,y1:yDiff(0),x2:W-padR,y2:yDiff(0),stroke:"#64748b","stroke-width":1.2}));
  const scDiff={svg,x:diffX,y:yDiff,colW:diffColW};
  if(hasDiff)drawDiffBars(scDiff,diff); else svg.appendChild(el("text",{x:(padL+W-padR)/2,y:(diffTop+diffBot)/2,fill:"#fb923c","font-size":11,"text-anchor":"middle"},"A prior snapshot is needed to show the difference"));
  rrOvCol(svg,"diff",ovX,diffX,yDiff,diffColW,true,padL+300,diffTop-41);
  // แกน x = ซีรีส์ราคา future: ชื่อสัญญา · ราคาตอนนี้ · ราคาอดีต
  const axY=diffBot+8, fp=v=>v==null||isNaN(v)?"—":(+v).toFixed(2);
  svg.appendChild(el("line",{x1:padL,y1:axY,x2:W-padR,y2:axY,stroke:"#334155","stroke-width":1}));
  const rowY=[axY+15,axY+30,axY+45];
  [["Contract","#7c8aa0"],["Now",C_PRICE],["Prev",C_PASTL]].forEach((r,i)=>svg.appendChild(el("text",{x:padL-7,y:rowY[i],fill:r[1],"font-size":8.5,"text-anchor":"end"},r[0])));
  for(let k=0;k<N;k++){
    rrTimeTick(svg,diffX(k),diffTop,axY);
    const sy=el("text",{x:diffX(k),y:rowY[0],fill:"#cbd5e1","font-size":9,"font-weight":"bold","text-anchor":"middle"},shortSym(state.syms[k])); sy.appendChild(el("title",{},periodText(state.syms[k]))); svg.appendChild(sy);
    svg.appendChild(el("text",{x:diffX(k),y:rowY[1],fill:C_PRICE,"font-size":9.5,"font-weight":"bold","text-anchor":"middle"},fp(allRoad[k].v)));
    svg.appendChild(el("text",{x:diffX(k),y:rowY[2],fill:C_PASTL,"font-size":9.5,"font-weight":"bold","text-anchor":"middle"},allPastRoad?fp(allPastRoad[k].v):"—"));
  }
  if(diffSpot>=0){ svg.appendChild(el("text",{x:diffSpotX,y:rowY[0],fill:C_SPOTW,"font-size":9,"font-weight":"bold","text-anchor":"middle"},"spot "+MONTH_SHORT[baseCols[diffSpot].mon])); svg.appendChild(el("text",{x:diffSpotX,y:rowY[1],fill:C_SPOTW,"font-size":9.5,"font-weight":"bold","text-anchor":"middle"},fp(sNow?sNow.v:null))); svg.appendChild(el("text",{x:diffSpotX,y:rowY[2],fill:"#64748b","font-size":9.5,"text-anchor":"middle"},"—")); }
  svg.appendChild(el("text",{x:padL,y:rowY[2]+20,fill:"#64748b","font-size":9},`Δ = Current futures price − Previous futures price`));
  rrPlot(target,svg,"diff","Futures price difference chart");
}

// ═══════════════ ANALYSIS ═══════════════
function analyzeCurve(cur,hi,lo){ const pts=cur.map((v,k)=>({k,v,mon:monthForK(k),sym:shortSym(state.syms[k])})).filter(p=>p.v!=null); if(pts.length<2)return "ข้อมูลไม่พอวิเคราะห์"; const front=pts[0],back=pts[pts.length-1]; let peak=pts[0],trough=pts[0]; pts.forEach(p=>{ if(p.v>peak.v)peak=p; if(p.v<trough.v)trough=p; }); const pct=(peak.v-front.v)/front.v*100,reg=regression(cur); const shape=reg?(reg.slope>0.01?"ชันขึ้น = พรีเมียมหน้าหนาว (contango)":reg.slope<-0.01?"ชันลง (backwardation)":"ค่อนข้างแบน"):"—"; let hlTxt=""; if(state.showSeriesHL&&hi&&lo){ let wk=-1,wr=-1; for(let k=0;k<cur.length;k++){ if(hi[k]!=null&&lo[k]!=null&&hi[k]-lo[k]>wr){wr=hi[k]-lo[k];wk=k;} } if(wk>=0)hlTxt=` · ช่วง 1 เดือนกว้างสุด <b>${shortSym(state.syms[wk])}</b> ${fmt(lo[wk])}–${fmt(hi[wk])}`; } let spotTxt=state.spot!=null?` · spot ${fmt(state.spot,3)}`:""; return `หน้าสุด <b>${front.sym}</b>(${MONTH_SHORT[front.mon]}) <b>${fmt(front.v,3)}</b> → พีค <b>${peak.sym}</b>(${MONTH_SHORT[peak.mon]}) <b>${fmt(peak.v,3)}</b> <span style="color:${UP}">(+${pct.toFixed(1)}%)</span> → ปลาย <b>${back.sym}</b> ${fmt(back.v,3)} · โครงสร้าง <b>${shape}</b>${hlTxt}${spotTxt}`; }
function analyzeRadar(cur){ const w=computeRadar(cur).filter(x=>x.ok); if(!w.length)return "ข้อมูลไม่พอ"; let wide=w[0]; w.forEach(x=>{ if((x.hi-x.lo)>(wide.hi-wide.lo))wide=x; }); const above=w.filter(x=>x.base>=x.mean).length; return `H/L 6 เดือนหน้า: กรอบกว้างสุด <b>${MONTH_SHORT[wide.m]}</b> ${fmt(wide.lo)}–${fmt(wide.hi)} (กว้าง ${fmt(wide.hi-wide.lo)}) · base เหนือ mean <b>${above}/${w.length}</b> เดือน`; }

// ═══════════════ ORCHESTRATION ═══════════════
function pickPast(){ const dates=Object.keys(state.db).filter(d=>d!==todayISO()).sort(); if(!dates.length)return null; if(state.pastPick&&state.db[state.pastPick])return state.db[state.pastPick]; if(state.cmpWeeks==="last")return state.db[dates[dates.length-1]];
  if(state.cmpWeeks==="month"){   // snapshot ที่ใกล้ "วันเดียวกันของเดือนก่อน" ที่สุด (UTC) — เก็บไว้ถาวร ไม่ลบ
    const t=new Date(); t.setUTCMonth(t.getUTCMonth()-1); const tg=Date.UTC(t.getUTCFullYear(),t.getUTCMonth(),t.getUTCDate());
    let best=null,bd=Infinity; dates.forEach(d=>{ const df=Math.abs(new Date(d+"T00:00:00Z").getTime()-tg); if(df<bd){bd=df;best=d;} });
    state.monthPick=best?{date:best,off:Math.round(bd/864e5)}:null; return best?state.db[best]:null; } const weeks=parseInt(state.cmpWeeks)||3,target=Date.now()-weeks*7*864e5; let best=null,bestD=Infinity; dates.forEach(d=>{ const diff=Math.abs(new Date(d).getTime()-target); if(diff<bestD){bestD=diff;best=d;} }); return best?state.db[best]:null; }
const daysBetween=(a,b)=>Math.round(Math.abs(new Date(b)-new Date(a))/864e5);

function setPanelsForSystem(){
  const sys=state.system, combo=sys==="combo", guide=sys==="guide", mt5=sys==="mt5", bw=sys==="bw", wx=sys==="wx";
  const mp=getEl("mt5Panel"); if(mp)mp.classList.toggle("collapsed",!mt5);
  const wp=getEl("wxPanel"); if(wp)wp.classList.toggle("collapsed",!wx);
  const bn=getEl("banner"); if(bn)bn.style.display=(bw||wx)?"none":"";
  const bp=getEl("bwPanel"); if(bp)bp.classList.toggle("collapsed",!bw);
  document.body.classList.toggle("mt5-active",mt5||bw||wx);
  document.body.classList.toggle("rr-active",combo);
  const compact=combo&&rrLS("rr.summary.compact")==="1";
  document.body.classList.toggle("rr-compact-summary",compact);
  const summaryToggle=getEl("rrSummaryToggle");
  if(summaryToggle){
    summaryToggle.hidden=!combo;
    summaryToggle.textContent=compact?"แสดงสรุป":"ย่อสรุป";
    summaryToggle.setAttribute("aria-expanded",String(!compact));
  }
  { const onCombo=combo&&!mt5&&!bw&&!guide;
    const pb=getEl("planBox"); if(pb)pb.classList.toggle("collapsed",!onCombo);
    const ev=getEl("rrEvents"); if(ev)ev.style.display=onCombo?"":"none";
    const rd=getEl("rrDetail"); if(rd)rd.style.display=onCombo?"":"none";
    const ps=getEl("planStrip"); if(ps&&!onCombo)ps.classList.remove("show");
    const sw=getEl("seriesWarn"); if(sw&&(mt5||bw||wx||guide))sw.classList.remove("show"); }
  getEl("guidePanel").classList.toggle("collapsed",!guide||mt5||bw||wx);
  getEl("boxCurrent").classList.toggle("collapsed",guide||mt5||bw||wx);
  ["boxPast","boxCompare","boxDiff"].forEach(id=>getEl(id).classList.toggle("collapsed",guide||combo||mt5||bw||wx));
  if(mt5||bw||wx)return;
  getEl("hCurrent").textContent=combo?"RoadRadar · Natural Gas":"Current · วันนี้";
  getEl("hDiff").textContent=`Diff · ส่วนต่าง ปัจจุบัน − อดีต (${diffUnit()})`;
}
function setSubtitles(past){
  const sys=state.system, d=past?`เทียบ ${past.date}`:"ยังไม่มีอดีต";
  const T={
    road:{ cur:"กราฟแสดง: เส้นราคา futures 12 เดือนล่วงหน้า ณ วันนี้ + ช่วง High/Low 1 เดือนของแต่ละสัญญา", past:`กราฟแสดง: เส้นราคาล่วงหน้า ณ วันอดีต (${d})`, cmp:"กราฟแสดง: เส้นราคาปัจจุบันซ้อนกับอดีต เพื่อดูการขยับ", diff:`กราฟแสดง: ส่วนต่างราคาปัจจุบันลบอดีต ราย contract (หน่วย ${diffUnit()})` },
    radar:{ cur:"กราฟแสดง: High/Low 2 แบบ — 6 เดือนหน้า (teal) + 1 เดือน/สัญญา (orange) + mean", past:`กราฟแสดง: High/Low ณ วันอดีต (${d})`, cmp:"กราฟแสดง: กรอบ High/Low ปัจจุบันซ้อนอดีต", diff:`กราฟแสดง: ส่วนต่างราคา base ราย window (หน่วย ${diffUnit()})` },
    combo:{ cur:"Spot, seasonal pattern and the 12-contract futures curve" },
  }[sys]||{};
  getEl("subCurrent").textContent=T.cur||"";
  getEl("subPast").textContent=T.past||"";
  getEl("subCompare").textContent=T.cmp||"";
  getEl("subDiff").textContent=T.diff||"";
}

function renderAll(){
  if(rrDragging)return;
  rrExtraCss();
  setPanelsForSystem();
  rrExpandEnsure();
  rrTreeSoon();
  fxTabFade();
  if(state.system==="mt5"){ mt5Activate(); return; }
  mt5Deactivate();
  if(state.system==="bw"){ bwRender(); bwRefresh(true); return; }
  if(state.system==="wx"){ wxActivate(); return; }
  const rawPast=pickPast(),past=alignPast(rawPast);
  if(state.system==="guide"){ renderPrinciples(); renderDbLine(); return; }
  getEl("tagCurrent").textContent=todayISO();
  getEl("tagPast").textContent=past?(past.date+(past.sample?" · ตัวอย่าง":past.auto?" · auto":"")+(!state.pastPick?({month:" · ~1 เดือนก่อน","1":" · ~1 สัปดาห์ก่อน","2":" · ~2 สัปดาห์ก่อน"}[state.cmpWeeks]||""):"")):"— ไม่มีข้อมูล —";
  getEl("tagCompare").textContent=past?`${todayISO()} ↔ ${past.date}`:"—";
  getEl("tagDiff").textContent=past?`${thDate(past.date)} → ${thDate(todayISO())} · Δ ${daysBetween(past.date,todayISO())} วัน`:"—";
  getEl("hDiff").textContent=`Diff · ปัจจุบัน ${thDate(todayISO())} − อดีต ${past?thDate(past.date):"—"} (${diffUnit()})`;
  setSubtitles(rawPast);
  diffPickEnsure(past);
  renderSeriesWarn(rawPast);
  if(["road","radar"].includes(state.system))spotAvgEnsure();
  if(state.system==="combo"){ planEnsure(); wxEnsure(); spotAvgEnsure(); planRender(); }
  if(state.system==="road")renderRoad(state.cur,past);
  else if(state.system==="radar")renderRadar(state.cur,past);
  else renderCombo(state.cur,past);
  renderExplain(past);
  renderPrinciples();
  renderDbLine();
}
function renderExplain(past){
  const sys=state.system;
  if(sys==="combo"){ const ana=analyzeCurve(state.cur,state.hi,state.lo); let cmp=""; if(past){ const d=diffOf(computeRoad(state.cur).map(o=>o.v),computeRoad(past.cur).map(o=>o.v)); const s=diffStats(d); if(s)cmp=` · <b>เทียบ ${daysBetween(past.date,todayISO())} วัน:</b> เฉลี่ย ${fmtDiff(s.avg)} (ขึ้นสุด ${MONTH_SHORT[monthForK(s.up.k)]} ${fmtDiff(s.up.v)}, ลงสุด ${MONTH_SHORT[monthForK(s.dn.k)]} ${fmtDiff(s.dn.v)})`; } if(past&&state.cmpWeeks==="month"&&!state.pastPick&&state.monthPick&&state.monthPick.off>4)cmp+=` · ⚠ ยังไม่มี snapshot ช่วง 1 เดือนก่อน — ใกล้สุดคือ ${state.monthPick.date} (ห่างเป้า ${state.monthPick.off} วัน)`; getEl("expCurrent").innerHTML=`📊 <b>อ่านกราฟนี้:</b> ${ana}${cmp}`; return; }
  const curAna=sys==="radar"?analyzeRadar(state.cur):analyzeCurve(state.cur,state.hi,state.lo);
  getEl("expCurrent").innerHTML=`📊 <b>วิเคราะห์:</b> ${curAna}`;
  if(past){
    getEl("expPast").innerHTML=`ข้อมูล <b>${past.date}</b> (ห่าง ${daysBetween(past.date,todayISO())} วัน) · 📊 ${sys==="radar"?analyzeRadar(past.cur):analyzeCurve(past.cur,past.hi,past.lo)}`;
    const arrs= sys==="radar" ? [computeRadar(state.cur).map(x=>x.base),computeRadar(past.cur).map(x=>x.base)] : [computeRoad(state.cur).map(o=>o.v),computeRoad(past.cur).map(o=>o.v)];
    const s=diffStats(diffOf(arrs[0],arrs[1]));
    getEl("expCompare").innerHTML=s?`📊 ขยับเฉลี่ย <b>${fmtDiff(s.avg)}</b> · ขึ้นสุด ${MONTH_SHORT[monthForK(s.up.k)]} <span style="color:${UP}">${fmtDiff(s.up.v)}</span> · ลงสุด ${MONTH_SHORT[monthForK(s.dn.k)]} <span style="color:${DN}">${fmtDiff(s.dn.v)}</span>`:"—";
    getEl("expDiff").innerHTML=s?`📊 ครึ่งหน้า ${fmtDiff(s.front)} · ครึ่งหลัง ${fmtDiff(s.back)} → ${Math.abs(s.front-s.back)<(state.diffMode==="pct"?0.3:0.01)?"ขยับขนานกัน":s.front>s.back?"หน้าขึ้นแรงกว่า (curve ชันขึ้น)":"หลังขึ้นแรงกว่า (curve แบนลง)"}`:"—";
  } else { getEl("expPast").innerHTML="ยังไม่มีอดีต"; getEl("expCompare").innerHTML="—"; getEl("expDiff").innerHTML="—"; }
}
function renderPrinciples(){
  getEl("principlesBody").innerHTML=`
    <h3>3 ระบบ</h3>
    <p><b>🛣️ Road</b> — เส้นราคา futures ต่อกัน + แท่ง High/Low <b>1 เดือน</b> ของแต่ละสัญญา (สีส้ม)</p>
    <p><b>📡 Radar</b> — High/Low <b>2 แบบ</b>: <span style="color:${C_WIN}">6 เดือนหน้า</span> (กรอบราคาข้าม 7 สัญญา) + <span style="color:${C_1M}">1 เดือน/สัญญา</span> · เส้นปะเหลือง = mean 7 สัญญา (ลากเชื่อมกัน)</p>
    <p><b>🛰️ RoadRadar</b> — รวมทุกอย่างในกราฟเดียว: ราคา + H/L 1 เดือน + H/L 6 เดือนหน้า + mean + spot + เส้นอดีต และมีแถบ <b>Diff</b> ด้านล่าง</p>
    <h3>4 กราฟต่อระบบ</h3>
    <p><b>Current</b> วันนี้ · <b>Past</b> อดีต · <b>Compare</b> ซ้อนปัจจุบัน+อดีต · <b>Diff</b> ส่วนต่าง (สลับหน่วย $ / % ได้)</p>
    <h3>ความหมายของสี</h3>
    <p><span style="color:${C_PRICE}">■ ราคา</span> · <span style="color:${C_1M}">■ H/L 1 เดือน</span> · <span style="color:${C_WIN}">■ H/L 6 เดือนหน้า</span> · <span style="color:${C_MEAN}">■ mean</span> · <span style="color:${C_SPOT}">● spot (Pepperstone Natural Gas Spot — จุดซ้ายสุดบนแกน X)</span> · <span style="color:${C_PAST}">■ อดีต</span></p>
    <p>H/L 1 เดือน: <span style="color:${DN}">■ High = แดง</span> · <span style="color:${UP}">■ Low = เขียว</span> · (H/L 6 เดือนหน้า ยังเป็น <span style="color:${C_WIN}">teal</span>) · Diff: <span style="color:${UP}">■ แพงขึ้น</span> / <span style="color:${DN}">■ ถูกลง</span></p>
    <h3>🎯 แผนกลยุทธ์ เส้นไม่BUY / ไม่SELL (แท็บ RoadRadar)</h3>
    <p>กรอบ = H/L ของ <b>7 สัญญา</b> (สัญญาแรก + 6 เดือนถัดไป) · <span style="color:${C_NOBUY}">■ เส้นไม่BUY</span> = L + 70%×(H−L) — ราคาสัญญาแรกสูงกว่าเส้นนี้ = ไม่เปิด BUY ใหม่ · <span style="color:${C_NOSELL}">■ เส้นไม่SELL</span> = L + 30%×(H−L) — ต่ำกว่าเส้นนี้ = ไม่เปิด SELL ใหม่ · ระหว่างสองเส้นเปิดได้ทั้งสองฝั่ง</p>
    <p>เส้นคำนวณที่ backend ทุกครั้งที่ราคา future เปลี่ยน และ <b>ประกาศเป็นแผนประจำวัน 06:00 เวลาไทย</b> (เก็บถาวรให้ย้อนดูและให้ระบบอื่นอ่าน) · ตอนสัญญาแรกหมดอายุ ตำแหน่งในกรอบจะกระโดดโดยราคาไม่ขยับ — แผงแผนมีพรีวิวล่วงหน้า · ช่องพื้นหลังเข้ม = 7 สัญญาที่อยู่ในกรอบของแผน</p>
    <p><b>แสดงเท่านั้น</b> ไม่ส่งคำสั่งเทรด · ค่า 70/30 เป็นค่าตั้งต้นที่ปรับได้ ไม่ใช่คำแนะนำซื้อขาย · เส้นเป็นหน่วยราคา future ส่วน CFD ใน MT5 ต่างจาก future เล็กน้อย (แผงแสดง basis และเส้นประมาณในหน่วย CFD)</p>
    <h3>อิโมจิฤดูกาล (Henry Hub)</h3>
    <p>❄️ <b>Peak Winter</b> (ธ.ค.–ก.พ.) heating สูงสุด ราคามักแพงสุด · 🌨️ <b>Late Winter</b> (มี.ค.) · 🌱 <b>Spring</b> (เม.ย.–พ.ค.) ดีมานด์ต่ำ<br>☀️ <b>Summer</b> (มิ.ย.–ส.ค.) ดีมานด์แอร์ · 🍂 <b>Fall</b> (ก.ย.–ต.ค.) · 🧊 <b>Early Winter</b> (พ.ย.)</p>
    <h3>รูปแบบ High/Low (เลือกได้)</h3>
    <p><b>I-beam</b> เส้นตั้ง+cap · <b>กล่อง (box)</b> สี่เหลี่ยมโปร่ง · <b>เส้นบน/ล่าง</b> ขีดเฉพาะ High กับ Low — ทุกแบบมีตัวเลข High/Low กำกับ</p>
    <h3>หน่วย & ที่มา</h3>
    <p>ราคาหน่วย <b>${PRICE_UNIT}</b> · แต่ละสัญญามีวันหมดอายุ (last trade ~3 วันทำการก่อนต้นเดือนส่งมอบ — เอาเมาส์ชี้รหัสสัญญาบนแกนเพื่อดู)</p>
    <p>ราคา futures + spot จาก <span class="kbd">TradingView</span> (delayed ~10 นาที) · ประวัติจริงจาก <span class="kbd">Yahoo Finance</span> · server เก็บ snapshot อัตโนมัติวันละครั้ง</p>`;
}
function renderDbLine(){ const dates=Object.keys(state.db).sort(); getEl("dbline").innerHTML=`Database: <b>${dates.length}</b> วัน`+(dates.length?` · ${dates[0]} → ${dates[dates.length-1]}`:""); }
function updateContractsInfo(){ getEl("contractsInfo").innerHTML=`NG futures: <b>${state.count}</b> สัญญา<br>${shortSym(state.first)} → ${shortSym(state.last)}`; getEl("windowLabel").textContent=`${shortSym(state.syms[0])}–${shortSym(state.syms[N-1])} [${state.winStart+1}–${state.winStart+N}/${state.count}]`; }
function renderSpot(){ const si=state.spotInfo; getEl("spotLine").innerHTML=state.spot!=null?`Spot (Pepperstone${state.spotSrc==="mt5"?" · MT5":""}): <b>${fmt(state.spot,3)}</b> ${PRICE_UNIT}`+(si&&si.bid!=null&&si.ask!=null?` <span class="hint">bid ${fmt(si.bid,3)} / ask ${fmt(si.ask,3)}</span>`:"")+(si&&si.age!=null?` <span class="hint">· ${si.age<5?"สด":si.age.toFixed(0)+" วิที่แล้ว"}</span>`:""):'Spot: — <span class="hint">(ไม่มีข้อมูล: backend MT5 ไม่ตอบ หรือไม่มีไม้ NatGas เปิดในบัญชี Pepperstone ที่ออนไลน์ — spot อ่านจากราคาไม้ใน MT5)</span>'; }

// ═══════════════ DB / CONTRACTS / IO ═══════════════
async function loadContracts(){ try{ const j=await(await fetch("/api/contracts")).json(); if(j.ok&&j.list&&j.list.length){ state.fullList=j.list;state.count=j.count;state.first=j.first;state.last=j.last; state.front=j.front||null; const fi=state.front?state.fullList.indexOf(state.front):-1; setWindow(fi>=0?fi:firstActiveIdx(state.fullList),false); state.defaultStart=state.winStart; return; } }catch{} setWindow(firstActiveIdx(state.fullList),false); state.defaultStart=state.winStart; }
function setWindow(start,wipe){ const max=Math.max(0,state.fullList.length-N); state.winStart=Math.min(Math.max(0,start),max); state.syms=state.fullList.slice(state.winStart,state.winStart+N); while(state.syms.length<N)state.syms.push(state.syms[state.syms.length-1]||"NYMEX:NG"); if(wipe){state.cur=Array(N).fill(null);state.hi=Array(N).fill(null);state.lo=Array(N).fill(null);} state.baseYr=+(state.syms[0].match(/\d{4}/)||[2026])[0]; updateContractsInfo(); }
async function loadDB(){ try{ state.db=(await(await fetch("/api/snapshots")).json()).snapshots||{}; }catch{ state.db={}; } refreshPastPicker(); updateBanner(); }
async function saveSnapshot(snap,silent){ try{ const j=await(await fetch("/api/snapshot",{method:"PUT",headers:{"Content-Type":"application/json"},body:JSON.stringify(snap)})).json(); if(j.ok)state.db[snap.date]=j.snapshot; if(!silent){refreshPastPicker();renderAll();} return j.ok; }catch{ return false; } }
let saveTimer=null;
function autoSaveToday(){ clearTimeout(saveTimer); saveTimer=setTimeout(()=>{ saveSnapshot({date:todayISO(),syms:state.syms,cur:state.cur,hi:state.hi,lo:state.lo,spot:state.spot,baseYr:state.baseYr,sample:false},true).then(()=>{refreshPastPicker();renderDbLine();updateBanner();}); },700); }
function updateBanner(){ const real=Object.keys(state.db).filter(d=>!state.db[d].sample); const hasSample=Object.keys(state.db).some(d=>state.db[d].sample); const b=getEl("banner"); b.classList.remove("hidden"); b.innerHTML=`<span class="rr-banner-copy">🤖 <b>อัตโนมัติ</b>: server เก็บราคาจริงวันละครั้ง · ประวัติจริง <b>${real.length}</b> วัน</span> <button id="btnBackfill">ดึงประวัติจริงย้อนหลัง (Yahoo)</button>`+(hasSample?` <button id="btnClearSample">ล้างข้อมูลตัวอย่างเก่า</button>`:""); const bb=getEl("btnBackfill"); if(bb)bb.addEventListener("click",backfillHistory); const cs=getEl("btnClearSample"); if(cs)cs.addEventListener("click",async()=>{ await fetch("/api/clear-sample",{method:"POST"}); await loadDB(); renderAll(); }); }
async function backfillHistory(){ const bb=getEl("btnBackfill"); if(bb){bb.disabled=true;bb.textContent="⏳ กำลังดึงประวัติจริง...";} try{ await fetch("/api/backfill",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({syms:state.syms,offsets:[7,14,21,28]})}); }catch{} await loadDB(); renderAll(); }
function refreshPastPicker(){ const sel=getEl("pastPick"),cur=sel.value; const dates=Object.keys(state.db).filter(d=>d!==todayISO()).sort().reverse(); sel.innerHTML=`<option value="">— อัตโนมัติ —</option>`+dates.map(d=>`<option value="${d}">${d}${state.db[d].sample?" · ตัวอย่าง":state.db[d].auto?" · auto":""}</option>`).join(""); sel.value=cur; }

// ═══════════════ TRADINGVIEW FETCH ═══════════════
async function fetchTV(){
  const btn=getEl("btnFetch"),st=getEl("fetchStatus");
  btn.disabled=true; st.className="fetchstatus"; st.textContent="⏳ กำลังดึงราคา...";
  try{
    const [j,sj,sm]=await Promise.all([
      fetch("/api/quotes?symbols="+encodeURIComponent(state.syms.join(","))).then(r=>r.json()),
      fetch("/api/spot").then(r=>r.json()).catch(()=>null),
      fetch("/api/mt5/spot").then(r=>r.json()).catch(()=>null)
    ]);
    let live=0,delayed=0,fail=0;
    state.syms.forEach((s,i)=>{ const q=j.quotes[s],inp=document.querySelector(`input.num[data-i="${i}"]`),cell=document.querySelector(`td.qstat[data-i="${i}"]`);
      if(q&&q.price!=null){ state.cur[i]=q.price; if(q.hi1m!=null)state.hi[i]=q.hi1m; if(q.lo1m!=null)state.lo[i]=q.lo1m; if(inp){inp.value=q.price;inp.classList.add("updated");setTimeout(()=>inp.classList.remove("updated"),1000);} if(q.live){live++;if(cell){cell.className="qstat live";cell.textContent="●";}}else{delayed++;if(cell){cell.className="qstat delayed";cell.textContent="◔";}} }
      else{ fail++; if(cell){cell.className="qstat fail";cell.textContent="×";cell.title=(q&&q.error)||"no data";} } });
    if(sm&&sm.ok&&sm.price!=null){ state.spot=sm.price; state.spotSrc="mt5"; state.spotInfo=sm; }          // Pepperstone จากราคาไม้ใน MT5 (สด)
    else if(sj&&sj.price!=null){ state.spot=sj.price; state.spotSrc="tradingview"; state.spotInfo=null; }  // สำรอง: TradingView
    else { state.spot=null; state.spotSrc=null; state.spotInfo=null; }                                    // ไม่มีข้อมูล = ว่าง ไม่ค้างค่าเก่า
    renderSpot();
    st.className="fetchstatus "+(fail===N?"err":"ok");
    st.textContent=`TradingView · live ${live} · delayed ${delayed} · fail ${fail}${state.spot!=null?` · spot ${state.spot.toFixed(2)}`:""} · ${new Date().toLocaleTimeString("th-TH")}`;
    renderAll(); autoSaveToday();
  }catch(e){ st.className="fetchstatus err"; st.textContent="❌ ดึงไม่สำเร็จ: "+String(e).slice(0,60); }
  finally{ btn.disabled=false; }
}

// ═══════════════ INPUTS / CONTROLS ═══════════════
function renderInputs(){
  const body=getEl("inputBody"); body.innerHTML="";
  for(let i=0;i<N;i++){ const tr=document.createElement("tr"); tr.innerHTML=`<td class="idx">${i+1}</td><td><input class="sym" data-i="${i}" value="${state.syms[i]||""}"></td><td><input class="num" data-i="${i}" type="number" step="0.001" value="${state.cur[i]??""}"></td><td class="period" data-i="${i}">${periodShort(state.syms[i])}</td><td class="qstat" data-i="${i}"></td>`; body.appendChild(tr); }
  body.querySelectorAll("input.sym").forEach(inp=>inp.addEventListener("input",e=>{ state.syms[+e.target.dataset.i]=e.target.value; const pc=document.querySelector(`td.period[data-i="${e.target.dataset.i}"]`); if(pc)pc.textContent=periodShort(e.target.value); renderAll(); }));
  body.querySelectorAll("input.num").forEach(inp=>inp.addEventListener("input",e=>{ const i=+e.target.dataset.i,v=e.target.value===""?null:parseFloat(e.target.value); state.cur[i]=Number.isNaN(v)?null:v; renderAll(); autoSaveToday(); }));
}
function flash(btn,msg){ const t=btn.textContent; btn.textContent=msg; setTimeout(()=>btn.textContent=t,1200); }
let autoTimer=null;
function setAutoRefresh(){ clearInterval(autoTimer); autoTimer=null; if(getEl("tAuto").checked){ const ms=(parseInt(getEl("autoInt").value)||120)*1000; autoTimer=setInterval(fetchTV,ms); } }
function initControls(){
  getEl("rrSummaryToggle")?.addEventListener("click",()=>{
    rrLS("rr.summary.compact",rrLS("rr.summary.compact")==="1"?null:"1");
    setPanelsForSystem();
  });
  getEl("cmpWeeks").addEventListener("change",e=>{state.cmpWeeks=e.target.value; try{ localStorage.setItem("natgas_cmp",state.cmpWeeks); }catch{} renderAll();});
  getEl("pastPick").addEventListener("change",e=>{state.pastPick=e.target.value;renderAll();});
  getEl("hlStyle").addEventListener("change",e=>{state.hlStyle=e.target.value;renderAll();});
  getEl("diffMode").addEventListener("change",e=>{state.diffMode=e.target.value;renderAll();});
  document.querySelectorAll("#systemTabs .tab").forEach(t=>t.addEventListener("click",()=>{ document.querySelectorAll("#systemTabs .tab").forEach(x=>x.classList.remove("active")); t.classList.add("active"); state.system=t.dataset.sys; renderAll(); }));
  getEl("btnSave").addEventListener("click",async()=>{ await saveSnapshot({date:todayISO(),syms:state.syms,cur:state.cur,hi:state.hi,lo:state.lo,spot:state.spot,baseYr:state.baseYr,sample:false,manual:true}); flash(getEl("btnSave"),"✓"); });
  getEl("btnFetch").addEventListener("click",fetchTV);
  getEl("tSeriesHL").addEventListener("change",e=>{state.showSeriesHL=e.target.checked;renderAll();});
  getEl("tHLValues").addEventListener("change",e=>{state.show1mValues=e.target.checked;renderAll();});
  getEl("btnPrev").addEventListener("click",()=>{ setWindow(state.winStart-6,true); renderInputs(); renderAll(); fetchTV(); });
  getEl("btnNext").addEventListener("click",()=>{ setWindow(state.winStart+6,true); renderInputs(); renderAll(); fetchTV(); });
  getEl("tAuto").addEventListener("change",setAutoRefresh);
  getEl("autoInt").addEventListener("change",setAutoRefresh);
}

// ═══════════════ MT5 ACCOUNTS (แท็บมอนิเตอร์บัญชี MT5) ═══════════════
// dashboard เลือกกราฟเองได้ · KPI พอร์ต · คลังกราฟ 14 แบบ · equity รายวัน · โพลทุก 2 วิ
// ปลายทาง = same-origin proxy (/api/mt5/state, /api/mt5/history) → 127.0.0.1:8000
const MT5_STATE_URL   = (typeof window!=="undefined" && window.MT5_STATE_URL)   || "/api/mt5/state";
const MT5_HISTORY_URL = (typeof window!=="undefined" && window.MT5_HISTORY_URL) || "/api/mt5/history";
const MT5_CAT = ["#3987e5","#d95926","#199e70","#c98500","#d55181"];   // categorical (validate ผ่าน CVD)
const MT5_LS = "mt5.widgets.v5";
const mt5State = { data:null, error:null, lastOk:0, timer:null, built:false,
  eq:[], acctEq:{}, hist:[], histAt:0, eqRange:"today", eqScale:null, widgets:null, picker:false, profitTarget:null, collapsed:null };

function mt5Esc(s){ return String(s==null?"":s).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;","\"":"&quot;","'":"&#39;"}[c])); }
function mt5Num(v,d=2){ return (v==null||Number.isNaN(+v))?"—":Number(v).toLocaleString("en-US",{minimumFractionDigits:d,maximumFractionDigits:d}); }
function mt5Signed(v,d=2){ if(v==null||Number.isNaN(+v))return "—"; return (v>=0?"+":"")+mt5Num(v,d); }
function mt5K(v){ if(v==null)return "—"; const a=Math.abs(v); if(a>=1000)return (v/1000).toFixed(1)+"k"; return mt5Num(v,0); }
function mt5MlColor(ml){ if(ml==null)return "var(--muted)"; if(ml<150)return "var(--dn)"; if(ml<300)return "var(--mean)"; return "var(--up)"; }
function mt5PlColor(v){ return v>0?"var(--up)":v<0?"var(--dn)":"var(--muted)"; }
function mt5PlClass(v){ return v>0?"cUp":v<0?"cDn":"cMuted"; }
function mt5Clock(t){ const d=new Date(t); return String(d.getHours()).padStart(2,"0")+":"+String(d.getMinutes()).padStart(2,"0"); }
function mt5AccLabel(a){ return String(a.login||a.label||"?"); }
// ราคาของแต่ละโบรกไม่เท่ากัน (Pepperstone NatGas ≠ IC Markets XNGUSD) → แยกกลุ่มตามโบรกเกอร์ (อ่านจาก company/server ที่ MT5 รายงาน)
var MT5_BROKER_COLS=['#22d3ee','#c084fc','#fb923c','#a3e635','#f472b6'];
function mt5BrokerOf(a){
  var s=((a.company||'')+' '+(a.server||'')).toLowerCase();
  if(/pepperstone/.test(s)) return {k:'pepperstone',n:'Pepperstone',sh:'Pepperstone',col:MT5_BROKER_COLS[0]};
  if(/icmarkets|ic markets|raw trading/.test(s)) return {k:'icm',n:'IC Markets',sh:'IC',col:MT5_BROKER_COLS[1]};
  var n=String(a.company||a.server||'').trim()||'โบรกเกอร์อื่น';
  return {k:'x:'+n.toLowerCase(),n:n,sh:n.split(/\s+/)[0],col:null};
}
// กลุ่มบัญชีรายโบรกเกอร์ (เฉพาะบัญชีที่มีไม้) เรียงตามที่เจอก่อน · price = ราคาปัจจุบันถ่วง lot ของไม้ทั้งกลุ่ม
function mt5BrokerGroups(accs){
  var gs=[], by={}, nx=2;
  (accs||[]).forEach(function(a){
    if(!(a.positions||[]).length) return;
    var b=mt5BrokerOf(a), g=by[b.k];
    if(!g){ g=by[b.k]={k:b.k,n:b.n,sh:b.sh,col:b.col||MT5_BROKER_COLS[Math.min(nx++,MT5_BROKER_COLS.length-1)],accs:[],pos:[],syms:{}}; gs.push(g); }
    g.accs.push(a); (a.positions||[]).forEach(function(p){ g.pos.push(p); if(p.symbol) g.syms[p.symbol]=1; });
  });
  gs.forEach(function(g){ g.st=mt5xPosStats(g.pos,{floating:0}); g.price=g.st.price; g.sym=Object.keys(g.syms).join(', '); });
  return gs;
}

// จำว่า widget ไหนเคยเห็นแล้ว: widget ใหม่ (def:false) จะโผล่เองโดยไม่ล้างตัวที่ผู้ใช้เคยปิด
const MT5_LS_SEEN = MT5_LS + ".seen";
function mt5LoadWidgets(){
  if(mt5State.widgets)return mt5State.widgets;
  const allIds=MT5_WIDGETS.map(x=>x.id);
  let w=null, seen=null;
  try{ w=JSON.parse(localStorage.getItem(MT5_LS)||"null"); }catch{}
  try{ seen=JSON.parse(localStorage.getItem(MT5_LS_SEEN)||"null"); }catch{}
  if(!Array.isArray(w)) w=MT5_WIDGETS.filter(x=>x.def).map(x=>x.id);
  // ครั้งแรกที่มีระบบ seen: ถือว่าเห็นทุกตัวยกเว้นตัวที่เพิ่มในรุ่นนี้ (จะโผล่เองถ้า def:false)
  const NEW_IN_THIS_RELEASE=["posReport","posGroups","entryMap","pnlBars","expBar","ageBars"];
  if(!Array.isArray(seen)) seen=allIds.filter(id=>!NEW_IN_THIS_RELEASE.includes(id));
  const add=MT5_WIDGETS.filter(x=>x.def&&!seen.includes(x.id)).map(x=>x.id);
  const keep=w.concat(add);
  mt5State.widgets=allIds.filter(id=>keep.includes(id));
  try{ localStorage.setItem(MT5_LS_SEEN,JSON.stringify(allIds)); localStorage.setItem(MT5_LS,JSON.stringify(mt5State.widgets)); }catch{}
  return mt5State.widgets;
}
function mt5SaveWidgets(){ try{ localStorage.setItem(MT5_LS,JSON.stringify(mt5State.widgets)); localStorage.setItem(MT5_LS_SEEN,JSON.stringify(MT5_WIDGETS.map(x=>x.id))); }catch{} }
// ── ขนาดตัวอักษรของ widget MT5 (6 ระดับ · ค่าเริ่มต้น = ระดับ 2 = 125%) ──
const MT5_FS_LEVELS=[1,1.12,1.25,1.4,1.55,1.7];
function mt5FsLevel(){ if(mt5State.fs==null){ let v=2; try{ const raw=localStorage.getItem("mt5_fs"); if(raw!==null&&isFinite(+raw))v=+raw; }catch{} mt5State.fs=Math.max(0,Math.min(MT5_FS_LEVELS.length-1,Math.round(v))); } return mt5State.fs; }
function mt5Scale(){ return MT5_FS_LEVELS[mt5FsLevel()]; }
function mt5FsHTML(){ const l=mt5FsLevel(), n=MT5_FS_LEVELS.length-1; return `<div class="mt5-fs" title="ขนาดตัวอักษร"><button data-fs="-1" ${l<=0?"disabled":""}>A−</button><span id="mt5FsLbl">${Math.round(mt5Scale()*100)}%</span><button data-fs="1" ${l>=n?"disabled":""}>A+</button></div>`; }
function mt5ApplyFs(){ const panel=getEl("mt5Panel"); if(!panel)return; panel.style.setProperty("--mt5f",String(mt5Scale())); panel.classList.toggle("mt5-big",mt5Scale()>=1.25); const lb=getEl("mt5FsLbl"); if(lb){ const l=mt5FsLevel(), n=MT5_FS_LEVELS.length-1; lb.textContent=Math.round(mt5Scale()*100)+"%"; const bs=panel.querySelectorAll(".mt5-fs button"); if(bs[0])bs[0].disabled=l<=0; if(bs[1])bs[1].disabled=l>=n; } }
function mt5SetFs(l){ mt5State.fs=Math.max(0,Math.min(MT5_FS_LEVELS.length-1,l)); try{ localStorage.setItem("mt5_fs",String(mt5State.fs)); }catch{} mt5ApplyFs(); renderMT5(); }
function mt5SaveCollapsed(){ try{ localStorage.setItem("mt5_collapsed",JSON.stringify(mt5State.collapsed||{})); }catch{} }
function mt5LoadCollapsed(){ if(mt5State.collapsed!=null)return; try{ mt5State.collapsed=JSON.parse(localStorage.getItem("mt5_collapsed")||"{}")||{}; }catch{ mt5State.collapsed={}; } }

function mt5Init(){ mt5InjectStyle(); mt5InjectDom(); }

// ─────────────── STYLE ───────────────
function mt5InjectStyle(){
  if(getEl("mt5-style"))return;
  const css=`
  body.mt5-active .side{display:none;}
  body.mt5-active main{grid-template-columns:1fr;}
  .mt5-head{display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;margin-bottom:14px;}
  .mt5-head h2{margin:0;font-size:16px;display:flex;align-items:center;gap:8px;}
  .mt5-status{font-size:11px;color:var(--muted);font-family:var(--fx-num);text-align:right;line-height:1.5;}
  .mt5-status .on{color:var(--up);} .mt5-status .off{color:var(--dn);}
  /* KPI */
  #mt5Kpis{zoom:var(--mt5f,1);}
  .mt5-kpis{display:grid;grid-template-columns:repeat(auto-fill,minmax(140px,1fr));gap:11px;margin-bottom:14px;}
  .mt5-kpi{position:relative;background:linear-gradient(160deg,#141d31,#0d1322);border:1px solid #1e2942;border-radius:13px;padding:12px 14px;overflow:hidden;}
  .mt5-kpi::before{content:"";position:absolute;inset:0 auto 0 0;width:3px;background:var(--bar,#3987e5);opacity:.9;}
  .mt5-kpi.hero{grid-column:span 2;background:linear-gradient(150deg,#16233d,#0d1322);border-color:#274068;}
  .mt5-kpi .k{font-size:10px;color:var(--muted);text-transform:uppercase;letter-spacing:.5px;}
  .mt5-kpi .v{font-weight:700;font-family:var(--fx-num);font-variant-numeric:tabular-nums;margin-top:5px;line-height:1.05;}
  .mt5-kpi .v.big{font-size:31px;} .mt5-kpi .v.mid{font-size:18px;}
  .mt5-kpi .sub{font-size:11px;margin-top:4px;font-family:var(--fx-num);}
  /* toolbar */
  .mt5-tools{display:flex;justify-content:space-between;align-items:center;gap:10px;margin:2px 0 14px;flex-wrap:wrap;}
  .mt5-tools .seg{display:flex;gap:2px;background:var(--panel-2);border:1px solid var(--border);border-radius:9px;padding:3px;}
  .mt5-tools .seg button{background:transparent;border:none;color:var(--muted);font-size:11px;font-weight:600;padding:5px 11px;border-radius:6px;cursor:pointer;}
  .mt5-tools .seg button.on{background:var(--panel);color:var(--aqua);}
  .mt5-add{background:linear-gradient(135deg,#1b3a63,#12233d);border:1px solid #2b4a78;color:#8ec5ff;font-size:12px;font-weight:700;padding:8px 15px;border-radius:9px;cursor:pointer;}
  .mt5-add:hover{border-color:var(--aqua);color:var(--aqua);}
  /* widgets grid */
  .mt5-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,calc(640px * var(--mt5f,1))),1fr));grid-auto-rows:calc(var(--mt5h,620px) * var(--mt5f,1));gap:14px;}
  .mt5-w{background:linear-gradient(180deg,#101728,#0d1322);border:1px solid #1c2740;border-radius:14px;padding:13px 15px;min-width:0;box-shadow:0 1px 0 #ffffff08 inset,0 6px 20px #0004;}
  .mt5-w.span2{grid-column:span 2;} .mt5-w.span3{grid-column:span 3;}
  @media(max-width:1000px){.mt5-w.span3{grid-column:span 2;}}
  @media(max-width:720px){.mt5-w.span2,.mt5-w.span3{grid-column:span 1;}}
  .mt5-w{zoom:var(--mt5f,1);}
  /* ═ ทุกการ์ดต้องเท่ากัน: กว้าง 1 ช่องเท่ากัน · สูงเท่ากัน · เนื้อหาน้อยขยายเต็ม เนื้อหามากเลื่อนในการ์ด ═ */
  .mt5-grid .mt5-w{grid-column:span 1 !important;display:flex;flex-direction:column;min-height:0;overflow:hidden;}
  .mt5-grid .mt5-w .mt5-wh,.mt5-grid .mt5-w .mt5-wcap{flex:0 0 auto;}
  .mt5-grid .mt5-wb{flex:1 1 auto;min-height:0;overflow:auto;display:flex;flex-direction:column;}
  .mt5-grid .mt5-wb > .mt5-tablewrap,.mt5-stretch > .mt5-tablewrap{max-height:none;flex:1 1 auto;min-height:0;overflow:auto;}
  .mt5-grid .mt5-wb .mt5-tablewrap table{min-height:100%;}
  .mt5-stretch{flex:1 1 auto;display:flex;flex-direction:column;min-height:0;}
  .mt5-grid .mt5-wb > .mt5-mini{margin:auto;}
  /* การ์ด Trailing + ไม้เสี่ยง กว้างเต็มแถว — ตาราง 16 คอลัมน์ไม่พอดีครึ่งแถว (คอลัมน์สถานะถูกตัดออกนอกการ์ด) */
  .mt5-grid .mt5-w[data-wid="trailRisk"]{grid-column:1 / -1 !important;}
  .mt5-grid .mt5-wb > svg{flex:0 0 auto;}
  .mt5-w[data-wid="entryMap"] .mt5-wb{justify-content:center;gap:8px;}
  .mt5-fs{display:inline-flex;align-items:center;gap:2px;background:var(--panel-2);border:1px solid var(--border);border-radius:9px;padding:2px;margin-left:auto;margin-right:10px;}
  .mt5-fs button{background:none;border:none;color:var(--muted);cursor:pointer;font-weight:700;font-size:13px;padding:4px 10px;border-radius:7px;} .mt5-fs button:hover{color:var(--aqua);background:var(--panel);} .mt5-fs button:disabled{opacity:.3;cursor:default;}
  .mt5-fs span{min-width:44px;text-align:center;font-size:11px;color:var(--text);font-family:var(--fx-num);}
  .mt5-w.mt5-dragging{opacity:.4;outline:2px dashed var(--accent);}
  .mt5-w.mt5-drop{outline:2px dashed var(--aqua);outline-offset:2px;}
  .mt5-wh .mt5-drag{cursor:grab;color:#5b6b82;font-size:15px;line-height:1;user-select:none;flex:0 0 auto;}
  .mt5-wh .mt5-drag:hover{color:var(--aqua);}
  .mt5-wh .mt5-wc{margin-left:auto;background:none;border:none;color:var(--muted);cursor:pointer;font-size:15px;line-height:1;opacity:.6;padding:0 3px;}
  .mt5-wh .mt5-wc:hover{opacity:1;color:var(--aqua);}
  .mt5-w.mt5-collapsed .mt5-wcap{display:none;}
  .mt5-keys{display:flex;flex-wrap:wrap;gap:8px 10px;margin:4px 0 10px;flex:0 0 auto;} .mt5-keys:empty{display:none;}
  .mt5-key{position:relative;flex:1 1 118px;min-width:0;background:linear-gradient(160deg,#141d31,#0d1322);border:1px solid #1e2942;border-radius:11px;padding:8px 11px 8px 13px;overflow:hidden;}
  .mt5-key::before{content:"";position:absolute;inset:0 auto 0 0;width:3px;background:var(--bar,#3987e5);opacity:.95;}
  .mt5-key .k{font-size:10px;color:var(--muted);text-transform:uppercase;letter-spacing:.5px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}
  .mt5-key .v{font-size:18px;font-weight:700;font-family:var(--fx-num);font-variant-numeric:tabular-nums;margin-top:4px;line-height:1.08;white-space:nowrap;}
  .mt5-key .s{font-size:11px;color:var(--muted);margin-top:3px;font-family:var(--fx-num);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}
  .mt5-w.mt5-collapsed .mt5-wb{opacity:.95;}
  .mt5-wh{display:flex;justify-content:flex-start;align-items:center;gap:8px;}
  .mt5-wh h4{margin:0;font-size:15px;font-weight:700;letter-spacing:.2px;}
  .mt5-wx{background:none;border:none;color:var(--muted);cursor:pointer;font-size:16px;line-height:1;opacity:.55;padding:0 2px;}
  .mt5-wx:hover{opacity:1;color:var(--dn);}
  .mt5-wcap{font-size:11.5px;color:var(--muted);margin:1px 0 9px;line-height:1.4;}
  .mt5-wb svg{display:block;width:100%;height:auto;}
  /* horizontal bars */
  .mt5-bars{display:flex;flex-direction:column;gap:8px;}
  .mt5-brow{display:grid;grid-template-columns:74px 1fr auto;align-items:center;gap:9px;font-size:12px;}
  .mt5-brow .acc{font-family:var(--fx-num);color:var(--muted);white-space:nowrap;}
  .mt5-track{position:relative;height:15px;background:#0a0f1c;border-radius:5px;overflow:hidden;border:1px solid #1c2740;}
  .mt5-fill{position:absolute;top:0;bottom:0;border-radius:4px;transition:width .5s ease,left .5s ease;}
  .mt5-brow .val{font-family:var(--fx-num);font-variant-numeric:tabular-nums;min-width:62px;text-align:right;}
  .mt5-zero{position:absolute;top:-2px;bottom:-2px;width:1px;background:var(--muted);opacity:.5;left:50%;}
  .mt5-lgd{display:flex;flex-wrap:wrap;gap:4px 12px;margin-top:9px;font-size:12px;color:var(--muted);}
  .mt5-lgd span{display:inline-flex;align-items:center;gap:5px;}
  .mt5-lgd i{width:9px;height:9px;border-radius:2px;display:inline-block;}
  /* chart hover */
  .mt5-chart{position:relative;}
  .mt5-cross{position:absolute;top:0;width:1px;background:var(--aqua);opacity:.5;pointer-events:none;display:none;}
  .mt5-tip{position:absolute;pointer-events:none;display:none;background:#0b1020;border:1px solid var(--border);border-radius:7px;padding:6px 9px;font-size:11px;font-family:var(--fx-num);line-height:1.5;z-index:5;white-space:nowrap;box-shadow:0 4px 14px #0009;}
  .mt5-tip b{color:var(--text);} .mt5-tip .t{color:var(--muted);}
  /* table */
  .mt5-pos{width:100%;border-collapse:collapse;font-size:12.5px;}
  .mt5-pos th{text-align:right;color:var(--muted);font-size:10px;text-transform:uppercase;letter-spacing:.3px;padding:4px 5px;border-bottom:1px solid var(--border);position:sticky;top:0;background:#101728;}
  .mt5-pos th:nth-child(-n+3),.mt5-pos td:nth-child(-n+3){text-align:left;}
  .mt5-pos td{padding:3px 5px;text-align:right;font-family:var(--fx-num);font-variant-numeric:tabular-nums;border-bottom:1px solid #141c2e;}
  .mt5-side{font-weight:700;} .mt5-side.buy{color:#3b82f6;} .mt5-side.sell{color:var(--dn);}
  .mt5-tablewrap{max-height:340px;overflow:auto;margin-top:2px;}
  .cUp{color:var(--up);} .cDn{color:var(--dn);} .cWarn{color:var(--mean);} .cMuted{color:var(--muted);}
  /* ตารางรายงานพอร์ต (แถว = ตัวชี้วัด, คอลัมน์ = บัญชี + รวม) */
  .mt5-rpt{width:100%;border-collapse:collapse;font-size:13px;}
  .mt5-rpt th{text-align:right;color:var(--muted);font-size:10.5px;font-weight:600;padding:5px 6px;border-bottom:1px solid var(--border);font-family:var(--fx-num);white-space:nowrap;}
  .mt5-rpt th:first-child,.mt5-rpt td:first-child{text-align:left;}
  .mt5-rpt td{padding:4px 6px;text-align:right;font-family:var(--fx-num);font-variant-numeric:tabular-nums;border-bottom:1px solid #141c2e;white-space:nowrap;}
  .mt5-rpt td.lbl{font-family:inherit;color:var(--muted);font-size:12px;white-space:normal;min-width:120px;max-width:190px;line-height:1.3;}
  .mt5-rpt.tight th,.mt5-rpt.tight td{padding:4px 3px;font-size:12px;}
  .mt5-rpt.tight td.lbl{max-width:96px;word-break:break-all;}
  .mt5-rpt tr.grp td{background:var(--panel-2);color:var(--aqua);font-weight:700;font-size:12.5px;text-align:left;padding:6px 8px;letter-spacing:.3px;}
  .mt5-rpt th.tot,.mt5-rpt td.tot{background:#12203a55;font-weight:700;}
  .mt5-map text{font-family:var(--fx-num);}
  .mt5-empty{padding:34px 16px;text-align:center;color:var(--mean);font-size:13px;line-height:1.8;}
  .mt5-mini{color:var(--muted);font-size:11px;text-align:center;padding:20px 0;}
  .mt5-warn{margin-bottom:14px;font-size:11.5px;color:var(--mean);background:#42200633;border:1px solid #92400e;border-radius:9px;padding:9px 12px;line-height:1.6;}
  .mt5-panel code{font-family:ui-monospace,monospace;background:var(--bg);padding:1px 5px;border-radius:4px;border:1px solid var(--border);font-size:11px;}
  /* picker modal */
  .mt5-modal{position:fixed;inset:0;background:#05070ccc;backdrop-filter:blur(3px);z-index:50;display:flex;align-items:center;justify-content:center;padding:20px;}
  .mt5-modal-in{background:#0e1526;border:1px solid #22314f;border-radius:16px;max-width:860px;width:100%;max-height:86vh;overflow:auto;padding:18px 20px;box-shadow:0 20px 60px #000a;}
  .mt5-modal-h{display:flex;justify-content:space-between;align-items:center;margin-bottom:6px;}
  .mt5-modal-h h3{margin:0;font-size:15px;}
  .mt5-mx{background:none;border:none;color:var(--muted);font-size:20px;cursor:pointer;}
  .mt5-gallery{display:grid;grid-template-columns:repeat(auto-fill,minmax(180px,1fr));gap:11px;margin-top:12px;}
  .mt5-gcard{text-align:left;background:#0c1220;border:1px solid #1c2740;border-radius:12px;padding:12px;cursor:pointer;color:var(--text);transition:border-color .15s;}
  .mt5-gcard:hover{border-color:#2f4a78;}
  .mt5-gcard.on{border-color:var(--aqua);background:#0e1b2e;}
  .mt5-gi{font-size:22px;margin-bottom:6px;}
  .mt5-gt{font-size:12.5px;font-weight:700;}
  .mt5-gd{font-size:10.5px;color:var(--muted);margin-top:3px;line-height:1.4;min-height:28px;}
  .mt5-gadd{margin-top:8px;font-size:11px;font-weight:700;color:var(--muted);}
  .mt5-gcard.on .mt5-gadd{color:var(--aqua);}
  `;
  const st=document.createElement("style"); st.id="mt5-style"; st.textContent=css; document.head.appendChild(st);
}

// ─────────────── DOM / lifecycle ───────────────
function mt5InjectDom(){
  const tabs=getEl("systemTabs");
  if(tabs && !tabs.querySelector('[data-sys="mt5"]')){
    const b=document.createElement("button"); b.className="tab"; b.dataset.sys="mt5"; b.textContent="💹 MT5";
    b.addEventListener("click",()=>{ document.querySelectorAll("#systemTabs .tab").forEach(x=>x.classList.remove("active")); b.classList.add("active"); state.system="mt5"; renderAll(); });
    tabs.appendChild(b);
  }
  const stack=document.querySelector(".stack");
  if(stack && !getEl("mt5Panel")){
    const sec=document.createElement("section"); sec.className="panel mt5-panel collapsed"; sec.id="mt5Panel";
    sec.innerHTML=`<div class="mt5-empty">⏳ กำลังโหลด…</div>`;
    stack.appendChild(sec);
  }
}
function mt5Activate(){ mt5LoadWidgets(); mt5FetchHistory(); renderMT5(); mt5Fetch(); if(!mt5State.timer)mt5State.timer=setInterval(mt5Fetch,2000); }
function mt5Deactivate(){ if(mt5State.timer){ clearInterval(mt5State.timer); mt5State.timer=null; } }

async function mt5FetchHistory(){
  try{ const r=await fetch(MT5_HISTORY_URL,{cache:"no-store"}); if(!r.ok)return; const j=await r.json();
    mt5State.hist=(j.points||[]).filter(p=>p&&p.equity!=null).map(p=>({t:(p.ts||0)*1000,eq:p.equity,bal:p.balance})); mt5State.histAt=Date.now();
  }catch{}
}
async function mt5Fetch(){
  try{
    const r=await fetch(MT5_STATE_URL,{cache:"no-store"});
    if(!r.ok)throw new Error("HTTP "+r.status);
    mt5State.data=await r.json(); mt5State.error=null; mt5State.lastOk=Date.now();
    const t=mt5State.data.totals||{};
    if(t.accounts_live>0){
      const last=mt5State.eq[mt5State.eq.length-1];
      if(!last||Date.now()-last.t>900){ mt5State.eq.push({t:Date.now(),eq:t.equity,bal:t.balance}); if(mt5State.eq.length>240)mt5State.eq.shift(); }
    }
    (mt5State.data.accounts||[]).forEach(a=>{ const k=mt5AccLabel(a); const buf=mt5State.acctEq[k]||(mt5State.acctEq[k]=[]);
      const l=buf[buf.length-1]; if(!l||Date.now()-l.t>900){ buf.push({t:Date.now(),eq:a.equity}); if(buf.length>120)buf.shift(); } });
    if(Date.now()-mt5State.histAt>20000)mt5FetchHistory();
  }catch(e){ mt5State.error=String((e&&e.message)||e); }
  if(state.system==="mt5")renderMT5();
}

// ─────────────── tiny SVG helpers ───────────────
function mt5svg(w,h,inner,cls){ return `<svg viewBox="0 0 ${w} ${h}" preserveAspectRatio="xMidYMid meet" class="${cls||""}">${inner}</svg>`; }
function mt5grid(x0,x1,yFn,vals){ return vals.map(v=>`<line x1="${x0}" y1="${yFn(v).toFixed(1)}" x2="${x1}" y2="${yFn(v).toFixed(1)}" stroke="#182236" stroke-width="1"/><text x="${x0-6}" y="${(yFn(v)+3.5).toFixed(1)}" fill="#5f6b82" font-size="9" text-anchor="end">${mt5K(v)}</text>`).join(""); }
function mt5ticks(mn,mx,n){ const o=[]; for(let i=0;i<=n;i++)o.push(mn+(mx-mn)*i/n); return o; }

// ─────────────── WIDGET registry ───────────────

// ตารางสรุปรายบัญชีแบบกะทัดรัด ใช้ใน "โหมดย่อ" ให้การ์ดมีข้อมูลเต็ม
function mt5AcctStats(a){ var pos=a.positions||[], lots=0, vb=0, sb=0; pos.forEach(function(p){ var v=p.volume||0; lots+=v; if((p.side||'').toLowerCase()==='buy'){vb+=v; sb+=v*(p.price_open||0);} }); var eq=a.equity||0, bal=a.balance||0, fl=a.profit!=null?a.profit:(eq-bal); return {a:a,n:pos.length,lots:lots,eq:eq,bal:bal,fl:fl,ml:a.margin_level,mg:a.margin||0,avgBuy:vb?sb/vb:null,net:mt5NetLot([a])}; }
function mt5MiniAcctTable(ctx, cols){
  var rows=(ctx.accs||[]).map(mt5AcctStats); if(!rows.length) return '';
  var th=cols.map(function(c){return '<th>'+c.h+'</th>';}).join('');
  var tb=rows.map(function(r){ return '<tr><td>'+mt5Esc(mt5AccLabel(r.a))+'</td>'+cols.map(function(c){return '<td'+(c.cls?' class="'+c.cls(r)+'"':'')+(c.st?' style="'+c.st(r)+'"':'')+'>'+c.f(r)+'</td>';}).join('')+'</tr>'; }).join('');
  return '<div class="mt5-tablewrap" style="margin-top:7px"><table class="mt5-pos"><thead><tr><th>บัญชี</th>'+th+'</tr></thead><tbody>'+tb+'</tbody></table></div>';
}
var MT5_COL_EQ={h:'Equity',f:function(r){return mt5Num(r.eq);}};
var MT5_COL_FL={h:'ลอยตัว ($)',f:function(r){return mt5Signed(r.fl,2);},cls:function(r){return mt5PlClass(r.fl);}};
var MT5_COL_PCT={h:'% Bal',f:function(r){return r.bal?mt5Signed(r.fl/r.bal*100,1)+'%':'—';},cls:function(r){return mt5PlClass(r.fl);}};
var MT5_COL_ML={h:'Margin Lv',f:function(r){return r.ml!=null?mt5Num(r.ml,0)+'%':'—';},st:function(r){return 'color:'+mt5MlColor(r.ml);}};
var MT5_COL_LOT={h:'Lot',f:function(r){return mt5Num(r.lots,2);}};
var MT5_COL_N={h:'ไม้',f:function(r){return r.n;}};
var MT5_COL_AVG={h:'Avg BUY',f:function(r){return r.avgBuy!=null?mt5Num(r.avgBuy,3):'—';}};
var MT5_COL_NET={h:'Net lot',f:function(r){return mt5Signed(r.net,2);}};
// ── สรุปสั้น (แสดงตอน "ย่อ") — compact KPI row ──
function mt5MiniRow(items){ return ''; }   // แถวสรุปเดิมย้ายไปเป็นแถบ .mt5-keys แล้ว
function mt5NetLot(accs){ var b=0,s=0; (accs||[]).forEach(function(a){ (a.positions||[]).forEach(function(p){ if((p.side||'').toLowerCase()==='buy')b+=p.volume||0; else s+=p.volume||0; }); }); return b-s; }
function mt5sumReport(ctx){ var t=ctx.t||{}; return mt5MiniRow([{k:'Equity รวม',v:mt5Num(t.equity)},{k:'ลอยตัว',v:mt5Signed(t.profit),c:mt5PlColor(t.profit)},{k:'Margin Lv ต่ำสุด',v:t.worst_margin_level!=null?mt5Num(t.worst_margin_level,0)+'%':'—',c:mt5MlColor(t.worst_margin_level)},{k:'Lot',v:mt5Num(t.lots)},{k:'ไม้',v:t.positions||0}])+mt5MiniAcctTable(ctx,[MT5_COL_EQ,MT5_COL_FL,MT5_COL_PCT,MT5_COL_ML,MT5_COL_LOT,MT5_COL_N,MT5_COL_NET]); }
function mt5sumTable(ctx){ var t=ctx.t||{}; return mt5MiniRow([{k:'ไม้ทั้งหมด',v:t.positions||0},{k:'Lot รวม',v:mt5Num(t.lots)},{k:'ลอยตัวรวม',v:mt5Signed(t.profit),c:mt5PlColor(t.profit)}])+mt5MiniAcctTable(ctx,[MT5_COL_N,MT5_COL_LOT,MT5_COL_AVG,MT5_COL_FL,MT5_COL_PCT]); }
function mt5sumPt(ctx){ var accs=ctx.accs||[]; var cur=mt5PtCurPrice(accs); var T=(mt5State.profitTarget!=null&&!isNaN(mt5State.profitTarget))?mt5State.profitTarget:cur; var r=mt5PtCompute(accs,T);
  var tb=r.rows.map(function(x){ return '<tr><td>'+mt5Esc(mt5AccLabel(x.a))+'</td><td class="'+mt5PlClass(x.cur)+'">'+mt5Signed(x.cur,2)+'</td><td style="font-weight:700;color:'+mt5PlColor(x.proj)+'">'+mt5Signed(x.proj,2)+'</td><td>'+mt5Num(x.eq,2)+'</td><td class="'+mt5PlClass(x.delta)+'">'+mt5Signed(x.delta,2)+'</td></tr>'; }).join('');
  return mt5MiniRow([{k:'@ ราคา',v:mt5Num(T,3)},{k:'P&L รวม',v:mt5Signed(r.tot.proj,2),c:mt5PlColor(r.tot.proj)},{k:'Equity รวม',v:mt5Num(r.tot.eq,2)},{k:'ตอนนี้',v:mt5Signed(r.tot.cur,2),c:mt5PlColor(r.tot.cur)}])
   +'<div class="mt5-tablewrap" style="margin-top:7px"><table class="mt5-pos"><thead><tr><th>บัญชี</th><th>ตอนนี้</th><th>P&amp;L @ '+mt5Num(T,3)+'</th><th>Equity @ ราคา</th><th>Δ</th></tr></thead><tbody>'+tb+'</tbody></table></div>'; }
function mt5sumBreak(ctx){ var t=ctx.t||{}; return mt5MiniRow([{k:'Margin Lv ต่ำสุด',v:t.worst_margin_level!=null?mt5Num(t.worst_margin_level,0)+'%':'—',c:mt5MlColor(t.worst_margin_level)},{k:'บัญชีเสี่ยงสุด',v:t.worst_margin_account||'—'},{k:'Net Lot',v:mt5Signed(mt5NetLot(ctx.accs),2)}])+mt5MiniAcctTable(ctx,[MT5_COL_EQ,MT5_COL_ML,MT5_COL_NET,MT5_COL_LOT,MT5_COL_FL]); }
function mt5sumEntry(ctx){ var t=ctx.t||{}; var cur=mt5PtCurPrice(ctx.accs||[]); return mt5MiniRow([{k:'ราคาปัจจุบัน',v:mt5Num(cur,3)},{k:'ไม้',v:t.positions||0},{k:'Net Lot',v:mt5Signed(mt5NetLot(ctx.accs),2)}])+mt5MiniAcctTable(ctx,[MT5_COL_N,MT5_COL_LOT,MT5_COL_AVG,MT5_COL_NET,MT5_COL_FL]); }

// ── KPI แยกรายบัญชี (การ์ดต่อบัญชี: Equity/Balance/P&L/Margin/Lot/ไม้) ──
function mt5wAcctKpi(ctx){
  var accs=ctx.accs||[]; if(!accs.length) return '<div class="mt5-mini">ไม่มีข้อมูลบัญชี</div>';
  return '<div class="mt5-stretch" style="gap:9px">'+accs.map(function(a){
    var eq=a.equity||0, bal=a.balance||0, fl=eq-bal, ml=a.margin_level, lots=0, n=(a.positions||[]).length;
    (a.positions||[]).forEach(function(p){ lots+=p.volume||0; });
    var plpct=bal?fl/bal*100:0;
    return '<div style="flex:1 1 0;display:flex;flex-direction:column;justify-content:center;border:1px solid var(--border);border-radius:10px;padding:9px 12px;background:var(--panel-2);border-left:3px solid '+mt5PlColor(fl)+'">'
      +'<div style="display:flex;justify-content:space-between;align-items:baseline;margin-bottom:5px"><b style="font-size:13px">'+mt5Esc(mt5AccLabel(a))+'</b>'
        +'<span style="font-size:13px;color:'+mt5PlColor(fl)+';font-weight:700">'+mt5Signed(fl,2)+' <span style="font-size:10px">('+mt5Signed(plpct,1)+'%)</span></span></div>'
      +'<div style="display:flex;flex-wrap:wrap;gap:14px;font-size:11px">'
        +'<div><span style="color:var(--muted)">Equity</span> <b>'+mt5Num(eq)+'</b></div>'
        +'<div><span style="color:var(--muted)">Balance</span> <b>'+mt5Num(bal)+'</b></div>'
        +'<div><span style="color:var(--muted)">Margin Lv</span> <b style="color:'+mt5MlColor(ml)+'">'+(ml!=null?mt5Num(ml,0)+'%':'—')+'</b></div>'
        +'<div><span style="color:var(--muted)">Lot</span> <b>'+mt5Num(lots,2)+'</b></div>'
        +'<div><span style="color:var(--muted)">ไม้</span> <b>'+n+'</b></div>'
      +'</div></div>';
  }).join('')+'</div>';
}
// ── ไม้ที่ตั้ง trailing (ตรวจจาก SL ที่ถูกตั้ง — PineConnector เลื่อน SL เมื่อกำไรถึง trigger) ──
function mt5TrailRows(accs){ var rows=[]; (accs||[]).forEach(function(a){ (a.positions||[]).forEach(function(p){ if(p.sl!=null && p.sl!==0) rows.push({a:a,p:p}); }); }); return rows; }
function mt5wTrailing(ctx){
  var rows=mt5TrailRows(ctx.accs);
  if(!rows.length) return '<div class="mt5-mini">ยังไม่มีไม้ที่ SL/trailing ทำงาน — trailing จะตั้ง SL ให้เมื่อกำไรถึง trigger (ตอนนี้ไม้ยังไม่ถึงเกณฑ์)</div>';
  var CS=10000, body=rows.map(function(x){ var p=x.p, dir=(p.side||'').toLowerCase()==='buy'?1:-1, cur=p.price_current||0, sl=p.sl;
    var dist=cur? (cur-sl)*dir/cur*100 : null;
    var locked=(sl-(p.price_open||0))*dir*(p.volume||0)*CS+(p.swap||0);
    return '<tr><td>'+mt5Esc(mt5AccLabel(x.a))+'</td><td class="cMuted">'+mt5Esc(p.comment||'')+'</td><td>'+String(p.side||'').toUpperCase()+'</td><td>'+mt5Num(p.volume,2)+'</td><td>'+mt5Num(p.price_open,3)+'</td><td>'+mt5Num(cur,3)+'</td><td style="font-weight:700">'+mt5Num(sl,3)+'</td><td>'+(dist!=null?mt5Num(dist,1)+'%':'—')+'</td><td class="'+mt5PlClass(locked)+'">'+mt5Signed(locked,2)+'</td></tr>';
  }).join('');
  return '<div class="mt5-tablewrap"><table class="mt5-pos"><thead><tr><th>บัญชี</th><th>comment</th><th>ข้าง</th><th>Lot</th><th>เปิด</th><th>ปัจจุบัน</th><th>SL</th><th>ห่าง SL</th><th>ถ้าโดน SL ($ รวม swap)</th></tr></thead><tbody>'+body+'</tbody></table></div>'
    +'<div class="mt5-wcap" style="margin-top:7px">ตรวจจาก SL ที่ถูกตั้ง (trailing เลื่อน SL ตามราคา) · ถ้าโดน SL = P&amp;L ที่ SL รวม swap · สัญญา 10,000/lot · ถ้าราคายังไม่ถึง trigger จะยังไม่มี SL</div>';
}
// ── Trailing + ไม้เสี่ยง swap — คิดแบบเดียวกับ EA trailing-tang v1.5 ──
// eff = ราคาเปิด ± swap ที่ติดลบ (ต้นทุนจริง) · EA ตั้ง break-even (SL = eff) เมื่อกำไรจาก eff ≥ trig แล้วขยับตาม swap
// สุทธิ = กำไร + swap · ถ้าโดน SL = (SL−เปิด)×lot×10,000 + swap · สัญญา 10,000/lot (ค่า tick จริงของโบรกอาจต่างเล็กน้อย)
var MT5_TR={trig:7,cs:10000};
var MT5_TR_ST={
  slLoss:{sev:1,t:'SL เก่า · โดนแล้วขาดทุน',c:'var(--dn)'},
  swapEat:{sev:2,t:'swap กินกำไรหมด · ไม่มี SL',c:'var(--dn)'},
  under:{sev:3,t:'ติดลบ · ไม่มี SL',c:'var(--dn)'},
  needSl:{sev:4,t:'ถึง trig แล้ว · ยังไม่มี SL',c:'var(--mean)'},
  wait:{sev:5,t:'รอถึง trig',c:'var(--muted)'},
  locked:{sev:6,t:'SL ล็อกแล้ว · ไม่ขาดทุน',c:'var(--up)'}
};
function mt5TrCalc(a,p){
  var CS=MT5_TR.cs, TRIG=MT5_TR.trig, buy=String(p.side||'').toLowerCase()==='buy', dir=buy?1:-1;
  var vol=p.volume||0, open=p.price_open||0, cur=p.price_current||0, swap=p.swap||0;
  var sl=(p.sl!=null&&p.sl!==0)?p.sl:null;
  var off=(swap<0&&vol>0)?(-swap)/(vol*CS):0, eff=buy?open+off:open-off;
  var net=(p.profit||0)+swap, move=open?(cur-open)*dir/open*100:0;
  var prof=eff>0?(cur-eff)*dir/eff*100:null;
  var trigPx=eff>0?eff*(1+dir*TRIG/100):null;
  var need=(trigPx!=null&&cur)?(trigPx-cur)*dir/cur*100:null;
  var slNet=sl!=null?(sl-open)*dir*vol*CS+swap:null;
  var k;
  if(sl!=null) k=(slNet<-1)?'slLoss':'locked';
  else if(net<0) k=(move>0)?'swapEat':'under';
  else if(prof!=null&&prof>=TRIG) k='needSl';
  else k='wait';
  var st=MT5_TR_ST[k];
  return {a:a,p:p,k:k,sev:st.sev,t:st.t,c:st.c,buy:buy,eff:eff,off:off,trigPx:trigPx,need:need,net:net,move:move,sl:sl,slNet:slNet,loss:(sl!=null?Math.min(net,slNet):net),risky:(k==='slLoss'||k==='swapEat'||k==='under'),
    show:(sl!=null||swap<0||net<0||(prof!=null&&prof>=TRIG))};
}
function mt5TrRows(accs){ var rows=[]; (accs||[]).forEach(function(a){ (a.positions||[]).forEach(function(p){ var r=mt5TrCalc(a,p); if(r.show) rows.push(r); }); });
  // อันดับ = ขาดทุนที่เห็น (หลัง swap) หรือจะเห็นถ้าโดน SL — มากสุดก่อน · เฉพาะไม้เสี่ยง (slLoss / swapEat / under)
  var grp=function(r){ return r.risky?0:(r.k==='needSl'?1:(r.k==='wait'?2:3)); };
  rows.sort(function(x,y){ var g=grp(x)-grp(y); if(g)return g; if(x.risky)return x.loss-y.loss; if(x.k==='wait')return (x.need==null?1e9:x.need)-(y.need==null?1e9:y.need); return x.net-y.net; });
  // rank = อันดับรวมทุกพอร์ต · rankAcc = อันดับในพอร์ตเดียวกัน
  var n=0, ca={}; rows.forEach(function(r){ r.rank=r.risky?++n:null; if(r.risky){ var k=mt5AccLabel(r.a); ca[k]=(ca[k]||0)+1; r.rankAcc=ca[k]; } else r.rankAcc=null; }); return rows; }
function mt5TrStats(rows){ var s={hi:0,hiNet:0,slLoss:0,slLossN:0,locked:0,needSl:0,near:null};
  rows.forEach(function(r){ if(r.sev<=3){ s.hi++; s.hiNet+=r.net; } if(r.k==='slLoss'){ s.slLoss+=r.slNet; s.slLossN++; } if(r.k==='locked')s.locked++; if(r.k==='needSl')s.needSl++;
    if(r.sl==null&&r.need!=null&&r.need>0&&(!s.near||r.need<s.near.need))s.near=r; }); return s; }
// ปุ่มกรองแยกพอร์ต (กดแล้วตารางและ Top 5 เหลือเฉพาะพอร์ตนั้น) — state อยู่ที่ mt5State.trAcc ('all' = ทุกพอร์ต)
function mt5TrChips(all,sel){ var cnt={}, order=[];
  all.forEach(function(r){ var k=mt5AccLabel(r.a); if(!(k in cnt)){ cnt[k]=0; order.push(k); } if(r.risky)cnt[k]++; });
  var chip=function(id,label,on){ return '<button data-tra="'+mt5Esc(id)+'" style="cursor:pointer;border:1px solid '+(on?'var(--aqua)':'var(--border)')+';background:'+(on?'var(--panel)':'transparent')+';color:'+(on?'var(--aqua)':'var(--muted)')+';font-size:11px;font-weight:700;padding:4px 10px;border-radius:14px">'+label+'</button>'; };
  return '<div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;margin-bottom:10px"><span style="font-size:11px;color:var(--muted)">แยกพอร์ต:</span>'
    +chip('all','ทุกพอร์ต ('+all.filter(function(r){return r.risky;}).length+')',sel==='all')
    +order.map(function(k){ return chip(k,mt5Esc(k)+' ('+cnt[k]+')',sel===k); }).join('')
    +(mt5State.trSort?'<button data-trs="__reset" style="cursor:pointer;margin-left:auto;border:1px solid var(--border);background:transparent;color:var(--muted);font-size:11px;font-weight:700;padding:4px 10px;border-radius:14px">↺ กลับไปเรียงตามความเสี่ยง</button>':'')+'</div>'; }
// อันดับบัญชีเสี่ยง (บนสุด) → ปุ่มแยกพอร์ต (chips) → การ์ดรายพอร์ต · ไม่มีไม้เสี่ยงเลย = โชว์แค่ปุ่ม
function mt5TrRankPanel(rows,sel,chips){
  var risky=rows.filter(function(r){return r.risky;}); if(!risky.length) return chips||'';
  var one=!!(sel&&sel!=='all'), byAcc={};
  risky.forEach(function(r){ var k=mt5AccLabel(r.a), o=byAcc[k]||(byAcc[k]={k:k,n:0,loss:0,bal:r.a.balance||0}); o.n++; o.loss+=r.loss; });
  var accs=Object.keys(byAcc).map(function(k){return byAcc[k];}).sort(function(x,y){return x.loss-y.loss;});
  var mx=Math.max.apply(null,accs.map(function(o){return Math.abs(o.loss);}))||1;
  var box='flex:1 1 420px;border:1px solid var(--border);border-radius:10px;padding:10px 14px;background:var(--panel-2)';
  var accH=accs.map(function(o,i){ var w=Math.round(Math.abs(o.loss)/mx*100), pct=o.bal?o.loss/o.bal*100:null;
    return '<div style="display:flex;gap:10px;align-items:center;font-size:12px;padding:3px 0"><b style="width:24px;color:'+(i===0?'var(--dn)':'var(--muted)')+'">#'+(i+1)+'</b><span style="min-width:70px;font-weight:'+(o.k===sel?'700':'400')+';color:'+(o.k===sel?'var(--aqua)':'inherit')+'">'+mt5Esc(o.k)+'</span>'
      +'<div style="flex:1;height:8px;border-radius:4px;background:var(--border)"><div style="width:'+w+'%;height:100%;border-radius:4px;background:var(--dn)"></div></div>'
      +'<b class="'+mt5PlClass(o.loss)+'" style="min-width:76px;text-align:right">'+mt5Signed(o.loss,2)+'</b><span class="cMuted" style="min-width:100px;text-align:right">'+o.n+' ไม้'+(pct!=null?' · '+mt5Signed(pct,1)+'%':'')+'</span></div>'; }).join('');
  // การ์ดแยกรายพอร์ต (เห็นทุกพอร์ตพร้อมกัน): อันดับพอร์ต · ขาดทุนรวม · Top 3 ไม้ของพอร์ตนั้น (อันดับในพอร์ต)
  var cards='';
  {
    var per=accs.map(function(o,i){ return {o:o,i:i,rows:risky.filter(function(r){return mt5AccLabel(r.a)===o.k;})}; });
    if(one) per=per.filter(function(g){ return g.o.k===sel; });   // เลือกพอร์ตเดียว → โชว์เฉพาะการ์ดพอร์ตนั้น
    cards='<div style="display:flex;gap:12px;flex-wrap:wrap;margin-bottom:12px">'+per.map(function(g){ var o=g.o, i=g.i, pct=o.bal?o.loss/o.bal*100:null, t3=g.rows.slice(0,3);
      return '<div style="flex:1 1 300px;border:1px solid var(--border);border-left:3px solid var(--dn);border-radius:10px;padding:10px 14px;background:var(--panel-2)">'
        +'<div style="display:flex;justify-content:space-between;align-items:baseline;margin-bottom:4px"><b style="font-size:13px">พอร์ต '+mt5Esc(o.k)+'</b><span style="font-size:11px;color:var(--muted)">อันดับพอร์ต #'+(i+1)+'</span></div>'
        +'<div style="font-size:12px;margin-bottom:6px"><b class="'+mt5PlClass(o.loss)+'">'+mt5Signed(o.loss,2)+'</b> <span class="cMuted">'+o.n+' ไม้เสี่ยง'+(pct!=null?' · '+mt5Signed(pct,1)+'% ของ balance':'')+'</span></div>'
        +t3.map(function(r){ return '<div style="display:flex;gap:8px;align-items:baseline;font-size:11px;padding:2px 0"><b style="width:22px;color:'+(r.rankAcc<=3?'var(--dn)':'var(--muted)')+'">#'+r.rankAcc+'</b><span class="cMuted" style="min-width:78px">'+mt5Esc(String(r.p.ticket||''))+'</span><span style="min-width:34px;font-weight:700;color:'+(r.buy?'#3b82f6':'#f87171')+'">'+(r.buy?'BUY':'SELL')+'</span><b class="'+mt5PlClass(r.loss)+'" style="min-width:68px;text-align:right">'+mt5Signed(r.loss,2)+'</b></div>'; }).join('')
        +(g.rows.length>3?'<div class="cMuted" style="font-size:11px;margin-top:2px">และอีก '+(g.rows.length-3)+' ไม้ — ดูในตารางด้านล่าง</div>':'')
        +'</div>'; }).join('')+'</div>';
  }
  return '<div style="display:flex;gap:12px;flex-wrap:wrap;margin-bottom:12px">'
    +'<div style="'+box+'"><div style="font-size:12px;font-weight:700;margin-bottom:4px">🏦 อันดับบัญชีเสี่ยง (รวมขาดทุน · % ของ balance)</div>'+accH+'</div></div>'+(chips||'')+cards;
}
// กดหัวคอลัมน์เพื่อเรียง: ครั้งแรก = มากไปน้อย (first:'asc' = คอลัมน์อันดับ/สถานะ เอาอันดับ 1 หรือเสี่ยงสุดขึ้นก่อน) · กดซ้ำ = กลับทิศ · ค่าว่างอยู่ท้ายเสมอ
// state = mt5State.trSort {k:คอลัมน์, d:-1 มากไปน้อย | 1 น้อยไปมาก}
var MT5_TR_COLS=[
  {k:'rank',t:'#',tip:'อันดับรวมทุกพอร์ต (1 = เสี่ยงสุด)',first:'asc',v:function(r){return r.rank;}},
  {k:'rankAcc',t:'#พอร์ต',tip:'อันดับในพอร์ตเดียวกัน',first:'asc',v:function(r){return r.rankAcc;}},
  {k:'acc',t:'บัญชี',first:'desc',v:function(r){ var s=mt5AccLabel(r.a), n=Number(s); return isNaN(n)?s:n; }},
  {k:'ticket',t:'Ticket',first:'desc',v:function(r){return Number(r.p.ticket)||null;}},
  {k:'side',t:'ข้าง',first:'desc',v:function(r){return r.buy?1:0;}},
  {k:'lot',t:'Lot',first:'desc',v:function(r){return r.p.volume;}},
  {k:'open',t:'เปิด',first:'desc',v:function(r){return r.p.price_open;}},
  {k:'cur',t:'ปัจจุบัน',first:'desc',v:function(r){return r.p.price_current;}},
  {k:'swap',t:'Swap',first:'desc',v:function(r){return r.p.swap;}},
  {k:'net',t:'สุทธิ (หลัง swap)',first:'desc',v:function(r){return r.net;}},
  {k:'eff',t:'eff',first:'desc',v:function(r){return r.eff>0?r.eff:null;}},
  {k:'trig',t:'trig',first:'desc',v:function(r){return r.trigPx;}},
  {k:'need',t:'ต้องขยับอีก',first:'desc',v:function(r){return r.need;}},
  {k:'sl',t:'SL',first:'desc',v:function(r){return r.sl;}},
  {k:'slNet',t:'ถ้าโดน SL',first:'desc',v:function(r){return r.slNet;}},
  {k:'sev',t:'สถานะ',tip:'เรียงตามความเสี่ยง (แดงก่อน)',first:'asc',v:function(r){return r.sev;}}
];
function mt5TrSortRows(rows,so){ var c=MT5_TR_COLS.filter(function(x){return x.k===so.k;})[0]; if(!c)return rows;
  return rows.slice().sort(function(x,y){ var a=c.v(x), b=c.v(y), an=(a==null||a!==a), bn=(b==null||b!==b);
    if(an||bn) return an&&bn?0:(an?1:-1);
    var d=(typeof a==='string'||typeof b==='string')?String(a).localeCompare(String(b)):(a-b);
    return (d*so.d)||(x.net-y.net); }); }
function mt5TrHead(so){ return '<thead><tr>'+MT5_TR_COLS.map(function(c){ var on=!!(so&&so.k===c.k), arrow=on?(so.d<0?' ▼':' ▲'):'', t=(c.k==='trig')?('trig '+MT5_TR.trig+'%'):c.t;
    return '<th data-trs="'+c.k+'" title="'+(c.tip?c.tip+' · ':'')+'กดเพื่อเรียง'+(c.first==='asc'?' (อันดับ 1 / เสี่ยงสุดก่อน)':'จากมากไปน้อย')+' · กดซ้ำเพื่อกลับทิศ" style="cursor:pointer;user-select:none;white-space:nowrap'+(on?';color:var(--aqua)':'')+'">'+t+arrow+'</th>'; }).join('')+'</tr></thead>'; }
function mt5wTrailRisk(ctx){
  var rows=mt5TrRows(ctx.accs);
  var all=rows, labels=[]; all.forEach(function(r){ var k=mt5AccLabel(r.a); if(labels.indexOf(k)<0)labels.push(k); });
  var sel=mt5State.trAcc||'all'; if(sel!=='all'&&labels.indexOf(sel)<0)sel='all';
  if(sel!=='all') rows=all.filter(function(r){ return mt5AccLabel(r.a)===sel; });
  if(!rows.length) return '<div class="mt5-mini">ไม่มีไม้ที่เข้าข่าย — ไม่มี SL ที่ต้องดู และไม่มีไม้ที่ swap/ขาดทุนค้างอยู่</div>';
  if(mt5State.trSort) rows=mt5TrSortRows(rows,mt5State.trSort);
  var body=rows.map(function(r){ var p=r.p;
    return '<tr><td style="font-weight:700;color:'+(r.rank&&r.rank<=3?'var(--dn)':'var(--muted)')+'">'+(r.rank?r.rank:'—')+'</td><td style="font-weight:700;color:'+(r.rankAcc&&r.rankAcc<=3?'var(--dn)':'var(--muted)')+'">'+(r.rankAcc?r.rankAcc:'—')+'</td><td>'+mt5Esc(mt5AccLabel(r.a))+'</td><td class="cMuted">'+mt5Esc(String(p.ticket||''))+'</td><td class="mt5-side '+(r.buy?'buy':'sell')+'">'+(r.buy?'BUY':'SELL')+'</td><td>'+mt5Num(p.volume,2)+'</td><td>'+mt5Num(p.price_open,3)+'</td><td>'+mt5Num(p.price_current,3)+'</td><td class="cMuted">'+mt5Num(p.swap,2)+'</td>'
      +'<td class="'+mt5PlClass(r.net)+'" style="font-weight:700">'+mt5Signed(r.net,2)+'</td><td>'+(r.eff>0?mt5Num(r.eff,3):'—')+'</td><td>'+(r.trigPx!=null?mt5Num(r.trigPx,3):'—')+'</td>'
      +'<td>'+(r.need==null?'—':(r.need<=0?'ถึงแล้ว':mt5Num(r.need,1)+'%'))+'</td><td style="font-weight:700">'+(r.sl!=null?mt5Num(r.sl,3):'—')+'</td>'
      +'<td class="'+(r.slNet!=null?mt5PlClass(r.slNet):'cMuted')+'">'+(r.slNet!=null?mt5Signed(r.slNet,2):'—')+'</td>'
      +'<td style="color:'+r.c+';font-weight:700;white-space:nowrap">'+r.t+'</td></tr>';
  }).join('');
  return mt5TrRankPanel(all,sel,mt5TrChips(all,sel))+'<div class="mt5-tablewrap" style="flex:none;max-height:560px;overflow:auto"><table class="mt5-pos">'+mt5TrHead(mt5State.trSort)+'<tbody>'+body+'</tbody></table></div>'
    +'<div class="mt5-wcap" style="margin-top:7px">eff = ราคาเปิด + swap ที่ติดลบ (ต้นทุนจริง) · EA trailing-tang ตั้ง break-even (SL = eff) เมื่อกำไรจาก eff ≥ '+MT5_TR.trig+'% แล้วขยับตาม swap · สุทธิ = กำไร + swap · ถ้าโดน SL = P&amp;L ที่ SL + swap · กดหัวคอลัมน์เพื่อเรียงจากมากไปน้อย (กดซ้ำ = กลับทิศ) · สัญญา 10,000/lot · # = อันดับรวมทุกพอร์ต · #พอร์ต = อันดับในพอร์ตเดียวกัน · อันดับคิดจาก: ขาดทุนที่เห็นหลัง swap หรือที่จะเห็นถ้าโดน SL (มากสุดก่อน) เฉพาะไม้ 3 สถานะแดง · ก่อนถึง trig จะไม่มี SL จาก EA</div>';
}
function mt5kTrailRisk(ctx){ var rows=mt5TrRows(ctx.accs); if(!rows.length)return []; var s=mt5TrStats(rows);
  var it=[{k:'ไม้เสี่ยงสูง',v:String(s.hi),s:'swap กินกำไร / ติดลบไม่มี SL / SL เก่าขาดทุน',c:s.hi?'var(--dn)':'var(--up)'},
    {k:'สุทธิรวมของไม้เสี่ยง',v:mt5Signed(s.hiNet,2),s:'หลังหัก swap แล้ว',c:mt5PlColor(s.hiNet)},
    {k:'ถ้า SL เก่าโดน',v:s.slLossN?mt5Signed(s.slLoss,2):'—',s:s.slLossN?(s.slLossN+' ไม้ · SL ต่ำกว่า eff'):'ไม่มี SL เก่าที่ขาดทุน',c:s.slLossN?'var(--dn)':'var(--muted)'},
    {k:'SL ล็อกแล้ว',v:String(s.locked),s:'ไม่ขาดทุน swap · ถึง trig แต่ไม่มี SL '+s.needSl+' ไม้',c:s.locked?'var(--up)':'var(--muted)'}];
  var top1=rows.filter(function(r){return r.risky;})[0];
  if(top1) it.push({k:'อันดับ 1 เสี่ยงสุด',v:mt5Signed(top1.loss,2),s:mt5Esc(mt5AccLabel(top1.a))+' #'+mt5Esc(String(top1.p.ticket||'')),c:'var(--dn)'});
  if(s.near) it.push({k:'ใกล้ trig สุด',v:mt5Num(s.near.need,1)+'%',s:mt5Esc(mt5AccLabel(s.near.a))+' #'+mt5Esc(String(s.near.p.ticket||'')),c:'#22d3ee'});
  return it; }
function mt5sumTrailRisk(ctx){ var s=mt5TrStats(mt5TrRows(ctx.accs)); return mt5MiniRow([{k:'ไม้เสี่ยงสูง',v:s.hi,c:s.hi?'var(--dn)':'var(--up)'},{k:'SL ล็อกแล้ว',v:s.locked},{k:'ใกล้ trig สุด',v:s.near?mt5Num(s.near.need,1)+'%':'—'}]); }
function mt5sumTrail(ctx){ var rows=mt5TrailRows(ctx.accs); var CS=10000, locked=0; rows.forEach(function(x){ var p=x.p, dir=(p.side||'').toLowerCase()==='buy'?1:-1; locked+=((p.sl||0)-(p.price_open||0))*dir*(p.volume||0)*CS+(p.swap||0); }); return mt5MiniRow([{k:'ไม้ trailing',v:rows.length},{k:'ถ้าโดน SL รวม',v:rows.length?mt5Signed(locked,2):'—',c:rows.length?mt5PlColor(locked):'var(--muted)'}]); }


// ═══ แถบ "สรุปที่ต้องรู้" ของแต่ละการ์ด (สไตล์เดียวกับ KPI: ตัวเลข 18px ตัวหนา สีบอกดี/ร้าย) ═══
function mt5KeyRow(items){ return (items||[]).map(function(it){ return '<div class="mt5-key" style="--bar:'+(it.bar||it.c||'#3987e5')+'"><div class="k">'+it.k+'</div><div class="v"'+(it.c?' style="color:'+it.c+'"':'')+'>'+it.v+'</div>'+(it.s?'<div class="s">'+it.s+'</div>':'')+'</div>'; }).join(''); }
function mt5RefreshKey(id){ var w=MT5_WIDGETS.find(function(x){return x.id===id;}), el=getEl("mt5wk_"+id); if(!w||!el||!w.key)return; var d=mt5State.data||{}; try{ el.innerHTML=mt5KeyRow(w.key({accs:d.accounts||[],t:d.totals||{}})); }catch(e){} fxNums(el,".mt5-key .v","wk"+id); }
function mt5AllPos(accs){ var a=[]; (accs||[]).forEach(function(x){ (x.positions||[]).forEach(function(p){ a.push(Object.assign({__acc:mt5AccLabel(x)},p)); }); }); return a; }
function mt5kEntry(ctx){ var accs=ctx.accs||[], pos=mt5AllPos(accs); if(!pos.length)return [];
  var fl=0; accs.forEach(function(a){ fl+=(a.profit||0); });
  var st=mt5xPosStats(pos,{floating:fl}), cur=st.price, net=st.net;
  var gs=mt5BrokerGroups(accs).filter(function(g){return g.price!=null;}), priceCard={k:'ราคาปัจจุบัน',v:mt5Num(cur,3),c:'#22d3ee'};
  if(gs.length>1){                                                    // หลายโบรก: ราคาไม่เท่ากัน → โชว์แยก ไม่เอามาเฉลี่ยปน
    var main=gs.slice().sort(function(a,b){return b.pos.length-a.pos.length;})[0];
    priceCard={k:'ราคา '+mt5Esc(main.sh),v:mt5Num(main.price,3),c:main.col,
      s:gs.filter(function(g){return g!==main;}).map(function(g){ return '<span style="color:'+g.col+'" title="'+mt5Esc(g.n)+' '+mt5Num(g.price,3)+'">'+mt5Esc(g.sh)+' '+mt5Num(g.price,3)+' ('+mt5Signed(g.price-main.price,3)+')</span>'; }).join(' · ')};
  }
  var it=[priceCard,
    {k:'Net lot',v:mt5Signed(net,2)+(Math.abs(net)<1e-9?'':(net>0?' BUY':' SELL')),c:net>0?'#3b82f6':net<0?'#f87171':'var(--muted)'},
    {k:'Avg entry รวม',v:mt5Num(st.avgAll,3),c:'#facc15'}];
  if(st.be!=null&&cur){ var g=(st.be-cur)/cur*100; it.push({k:'Break-even รวม',v:mt5Num(st.be,3),s:'ต้อง'+(g>=0?'ขึ้น':'ลง')+'อีก '+mt5Num(Math.abs(g),1)+'%',c:'var(--text)'}); }
  it.push({k:'ไม้ทั้งหมด',v:String(st.n),s:st.nb+' BUY / '+st.ns+' SELL'}); return it; }
function mt5kReport(ctx){ var t=ctx.t||{}, bal=t.balance||0, pct=bal?(t.profit||0)/bal*100:null;
  return [{k:'Equity รวม',v:mt5Num(t.equity),c:'#facc15'},{k:'กำไร/ขาดทุนลอยตัว',v:mt5Signed(t.profit),s:pct!=null?mt5Signed(pct,1)+'% ของ balance':'',c:mt5PlColor(t.profit)},
    {k:'Margin Lv ต่ำสุด',v:t.worst_margin_level!=null?mt5Num(t.worst_margin_level,0)+'%':'—',s:t.worst_margin_account?('บัญชี '+t.worst_margin_account):'',c:mt5MlColor(t.worst_margin_level)},
    {k:'Lot รวม',v:mt5Num(t.lots)},{k:'ไม้',v:String(t.positions||0)}]; }
function mt5kTable(ctx){ var pos=mt5AllPos(ctx.accs); if(!pos.length)return []; var win=0,los=0,w=null,l=null;
  pos.forEach(function(p){ var n=(p.profit||0)+(p.swap||0); if(n>=0)win++; else los++; if(!w||n>w.n)w={n:n,p:p}; if(!l||n<l.n)l={n:n,p:p}; });
  var sub=function(x){ return x.p.__acc+' · '+mt5Num(x.p.volume,2)+' lot @ '+mt5Num(x.p.price_open,3); };
  return [{k:'ไม้ทั้งหมด',v:String(pos.length)},{k:'กำไร / ขาดทุน',v:'<span style="color:var(--up)">'+win+'</span> / <span style="color:var(--dn)">'+los+'</span>',s:'ไม้ (รวม swap)'},
    {k:'ไม้ขาดทุนมากสุด',v:mt5Signed(l.n,2),s:sub(l),c:'var(--dn)'},{k:'ไม้กำไรมากสุด',v:mt5Signed(w.n,2),s:sub(w),c:w.n>=0?'var(--up)':'var(--dn)'}]; }
function mt5BreakRows(accs){ var CS=10000, rows=[]; (accs||[]).forEach(function(a){ var pos=a.positions||[]; if(!pos.length)return; var cur=0,cnt=0,vb=0,vs=0;
    pos.forEach(function(p){ if(p.price_current!=null){cur+=p.price_current;cnt++;} if((p.side||'').toLowerCase()==='buy')vb+=p.volume||0; else vs+=p.volume||0; });
    var price=cnt?cur/cnt:0, eq=a.equity||0, mg=a.margin||0, net=vb-vs, slope=net*CS, hedged=Math.abs(net)<1e-9, pCall=hedged?null:price+(mg-eq)/slope, safe=hedged||(slope>0&&pCall<=0);
    rows.push({label:mt5AccLabel(a),price:price,pCall:pCall,safe:safe,move:(!safe&&price)?(pCall-price)/price*100:null}); }); return rows; }
function mt5kBreak(ctx){ var rows=mt5BreakRows(ctx.accs); if(!rows.length)return []; var t=ctx.t||{};
  var risky=rows.filter(function(r){return !r.safe&&r.move!=null;}).sort(function(a,b){return Math.abs(a.move)-Math.abs(b.move);}), it=[];
  if(risky.length){ var r=risky[0], col=Math.abs(r.move)<6?'var(--dn)':Math.abs(r.move)<15?'var(--mean)':'var(--up)';
    it.push({k:'พอร์ตที่ใกล้แตกสุด',v:r.label,s:'Margin Call @ '+mt5Num(r.pCall,3),c:col}); it.push({k:'ต้องขยับอีก',v:mt5Signed(r.move,1)+'%',s:'ราคาตอนนี้ '+mt5Num(r.price,3),c:col}); }
  it.push({k:'พอร์ตที่ถือไม้',v:String(rows.length),s:risky.length+' มีจุดแตก · '+(rows.length-risky.length)+' ไม่แตก'});
  it.push({k:'Margin Lv ต่ำสุด',v:t.worst_margin_level!=null?mt5Num(t.worst_margin_level,0)+'%':'—',c:mt5MlColor(t.worst_margin_level)}); return it; }
function mt5kPt(ctx){ var accs=ctx.accs||[], cur=mt5PtCurPrice(accs), T=(mt5State.profitTarget!=null&&!isNaN(mt5State.profitTarget))?mt5State.profitTarget:cur, r=mt5PtCompute(accs,T), d=r.tot.proj-r.tot.cur;
  return [{k:'ราคาเป้าหมาย',v:mt5Num(T,3),s:'ปัจจุบัน '+mt5Num(cur,3),c:'#22d3ee'},{k:'P&L รวม @ เป้า',v:mt5Signed(r.tot.proj,2),c:mt5PlColor(r.tot.proj)},
    {k:'Equity รวม @ เป้า',v:mt5Num(r.tot.eq,2),c:'#facc15'},{k:'เปลี่ยนจากตอนนี้',v:mt5Signed(d,2),s:'ตอนนี้ '+mt5Signed(r.tot.cur,2),c:mt5PlColor(d)}]; }
function mt5kAcct(ctx){ var rows=(ctx.accs||[]).map(mt5AcctStats); if(!rows.length)return []; var tot=0,bal=0; rows.forEach(function(r){tot+=r.fl;bal+=r.bal;});
  var worst=rows.slice().sort(function(a,b){return a.fl-b.fl;})[0], best=rows.slice().sort(function(a,b){return b.fl-a.fl;})[0], ml=rows.filter(function(r){return r.ml!=null;}).sort(function(a,b){return a.ml-b.ml;})[0];
  var it=[{k:'กำไร/ขาดทุนรวม',v:mt5Signed(tot,2),s:bal?mt5Signed(tot/bal*100,1)+'% ของ balance':'',c:mt5PlColor(tot)},
    {k:'บัญชีแย่สุด',v:mt5AccLabel(worst.a),s:mt5Signed(worst.fl,2)+(worst.bal?' ('+mt5Signed(worst.fl/worst.bal*100,1)+'%)':''),c:'var(--dn)'},
    {k:'บัญชีดีสุด',v:mt5AccLabel(best.a),s:mt5Signed(best.fl,2),c:best.fl>=0?'var(--up)':'var(--muted)'}];
  if(ml)it.push({k:'Margin Lv ต่ำสุด',v:mt5Num(ml.ml,0)+'%',s:'บัญชี '+mt5AccLabel(ml.a),c:mt5MlColor(ml.ml)}); return it; }
function mt5kTrail(ctx){ var rows=mt5TrailRows(ctx.accs), CS=10000, locked=0, total=(ctx.t&&ctx.t.positions)||0;
  rows.forEach(function(x){ var p=x.p, dir=(p.side||'').toLowerCase()==='buy'?1:-1; locked+=((p.sl||0)-(p.price_open||0))*dir*(p.volume||0)*CS+(p.swap||0); });
  return [{k:'ไม้ที่ SL ทำงาน',v:String(rows.length),s:'จากทั้งหมด '+total+' ไม้',c:rows.length?'#facc15':'var(--muted)'},
    {k:'ถ้าโดน SL ทุกไม้ (รวม swap)',v:rows.length?mt5Signed(locked,2):'—',s:rows.length?'P&amp;L ที่ SL + swap':'ยังไม่มีไม้ถึง trigger',c:rows.length?mt5PlColor(locked):'var(--muted)'}]; }

const MT5_WIDGETS = [
  { id:"rollWatch", def:true, icon:"⏰", title:"Roll / วันหมดอายุสัญญา", desc:"นับถอยหลังวันหมดอายุสัญญาหน้า เตือนล่วงหน้า N วัน (ตั้งเองได้) พร้อมไม้ NatGas ที่ต้องดูตอน roll แยกรายบัญชี",
    sum:mt5sumRoll, key:mt5kRoll, render:mt5wRoll },
  { id:"equity", def:false, span2:true, icon:"📈", title:"Equity รวมตามเวลา", desc:"เส้นทุนรวมของพอร์ตแบบรายวัน/สด",
    cap:"เส้นทอง = equity · เส้นปะ = balance · เลือกช่วงเวลาได้", render:mt5wEquity },
  { id:"ddGauge", def:false, icon:"🎛️", title:"เกจกำไร/ขาดทุนลอยตัว", desc:"% เทียบ balance รวม (มาตรวัด)", render:mt5wGauge },
  { id:"plAccount", def:false, icon:"📊", title:"กำไรลอยตัวรายบัญชี", desc:"บาร์ diverging เขียว/แดง รอบ 0", render:mt5wPlAccount },
  { id:"marginRisk", def:false, icon:"🛡️", title:"ความเสี่ยง Margin Level", desc:"สี status · ยิ่งต่ำยิ่งใกล้ stop-out", render:mt5wMarginRisk },
  { id:"allocDonut", def:false, icon:"🍩", title:"สัดส่วน Equity รายบัญชี", desc:"โดนัทน้ำหนักพอร์ตแต่ละบัญชี", render:mt5wDonut },
  { id:"eqVsBal", def:false, icon:"📶", title:"Equity vs Balance", desc:"เทียบทุนจริงกับทุน+ลอยตัวรายบัญชี", render:mt5wEqBal },
  { id:"lots", def:false, icon:"⚖️", title:"Lots รายบัญชี", desc:"ขนาดไม้รวมแต่ละบัญชี", render:mt5wLots },
  { id:"plSymbol", def:false, icon:"🧭", title:"กำไรตาม Symbol", desc:"รวมกำไรลอยตัวแยกตามสัญลักษณ์", render:mt5wPlSymbol },
  { id:"posCount", def:false, icon:"🔢", title:"จำนวนไม้รายบัญชี", desc:"นับออเดอร์ที่เปิดอยู่", render:mt5wPosCount },
  { id:"marginStack", def:false, icon:"📚", title:"Margin ใช้ vs ว่าง", desc:"สัดส่วน margin ที่ใช้ต่อ equity", render:mt5wMarginStack },
  { id:"radar", def:false, icon:"🕸️", title:"เรดาร์สุขภาพบัญชี", desc:"เทียบ 5 มิติของแต่ละบัญชี", render:mt5wRadar },
  { id:"entryMap", def:true, span2:true, icon:"🗺️", title:"Price + Entry Map", desc:"ราคาปัจจุบัน + จุด entry ของทุกไม้ + Avg Entry + Break-even แยกตามบัญชี", sum:mt5sumEntry, key:mt5kEntry, render:mt5wEntryMap },
  { id:"posReport", def:true, span2:true, icon:"📑", title:"รายงานพอร์ตปัจจุบัน", desc:"สรุปไม้ที่ถืออยู่: โครงสร้าง ความเสี่ยง ราคาเฉลี่ย Break-even รายบัญชี + รวม", sum:mt5sumReport, key:mt5kReport, render:mt5wReport },
  { id:"posGroups", def:false, span2:true, icon:"🏷️", title:"ไม้แยกตาม comment", desc:"lot ราคาเฉลี่ย และ P&L แยกตามกลุ่ม comment/strategy", render:mt5wGroups },
  { id:"pnlBars", def:false, span2:true, icon:"📶", title:"P&L รายไม้", desc:"กำไร/ขาดทุนของแต่ละไม้ เรียงจากมากไปน้อย หาไม้ที่แบกพอร์ต", render:mt5wPnlBars },
  { id:"expBar", def:false, icon:"⚖️", title:"BUY vs SELL Exposure", desc:"lot ฝั่ง BUY เทียบ SELL รายบัญชี + รวม ดู bias ของพอร์ต", render:mt5wExpBar },
  { id:"ageBars", def:false, span2:true, icon:"⏳", title:"อายุไม้", desc:"ไม้แต่ละตัวถือมานานเท่าไหร่ สีตามกำไร/ขาดทุน", render:mt5wAgeBars },
  { id:"posTable", def:true, span2:true, icon:"📋", title:"ตารางไม้ทั้งหมด", desc:"ทุกออเดอร์ที่เปิดอยู่ ทุกบัญชี", sum:mt5sumTable, key:mt5kTable, render:mt5wTable },
  { id:"breakPrice", def:true, span2:true, icon:"💥", title:"ราคาที่พอร์ตจะแตก", desc:"ราคาที่ margin call รายบัญชี (คำนวณจากไม้ BUY)", sum:mt5sumBreak, key:mt5kBreak, render:mt5wBreak },
  { id:"profitTarget", def:true, span2:true, icon:"🎯", title:"กำไรที่ราคาเป้าหมาย", desc:"ใส่ราคา NatGas → กำไร/equity ที่คาด รายพอร์ต + รวมทุกพอร์ต (กำหนดราคาได้)", sum:mt5sumPt, key:mt5kPt, render:mt5wProfitTarget },
  { id:"acctKpi", def:true, span2:true, icon:"🧮", title:"KPI รายบัญชี", desc:"Equity/Balance/P&L/Margin/Lot แยกแต่ละบัญชี (แบบการ์ด)", sum:mt5sumReport, key:mt5kAcct, render:mt5wAcctKpi },
  { id:"trailRisk", def:true, span2:true, icon:"🚨", title:"Trailing + ไม้เสี่ยง swap", desc:"ระยะถึงจุดเริ่ม trailing (eff +7%) กำไรสุทธิหลัง swap และ SL ของทุกไม้ที่เสี่ยง · จัดอันดับไม้และบัญชีที่เสี่ยง (แนวคิดเดียวกับ EA trailing-tang)", sum:mt5sumTrailRisk, key:mt5kTrailRisk, render:mt5wTrailRisk },
  { id:"trailing", def:true, span2:true, icon:"🪤", title:"ไม้ที่ตั้ง trailing (มี SL)", desc:"ออเดอร์ที่ SL/trailing ทำงาน + ระยะ SL + กำไรที่ล็อก", sum:mt5sumTrail, key:mt5kTrail, render:mt5wTrailing },
  { id:"plHist", def:false, icon:"📉", title:"การกระจายกำไรต่อไม้", desc:"ฮิสโตแกรมกำไร/ขาดทุนรายออเดอร์", render:mt5wHist },
  { id:"sparklines", def:false, icon:"✨", title:"เทรนด์ Equity ย่อรายบัญชี", desc:"เส้นย่อ (sparkline) ต่อบัญชี", render:mt5wSpark },
];

// 1. equity area + range toggle + hover
function mt5wEquity(ctx){
  const R=mt5State.eqRange; let S;
  if(R==="live") S=mt5State.eq;
  else { const h=mt5State.hist; const today=new Date(); today.setHours(0,0,0,0);
    S=(R==="today")?h.filter(p=>p.t>=today.getTime()):h;
    if(S.length<2 && mt5State.eq.length>=2)S=mt5State.eq; }
  const seg=`<div class="seg" style="margin-bottom:8px">${["live","today","all"].map(r=>`<button data-eqr="${r}" class="${R===r?"on":""}">${{live:"สด",today:"วันนี้",all:"ทั้งหมด"}[r]}</button>`).join("")}</div>`;
  const W=880,H=250,padL=60,padR=16,padT=14,padB=26;
  if(!S||S.length<2){ mt5State.eqScale=null; return seg+`<div class="mt5-chart" id="mt5EqBox">${mt5svg(W,H,`<text x="${W/2}" y="${H/2}" fill="var(--muted)" font-size="12" text-anchor="middle">กำลังเก็บข้อมูล equity ช่วงนี้…</text>`)}<div class="mt5-cross"></div><div class="mt5-tip"></div></div>`; }
  let mn=Infinity,mx=-Infinity; S.forEach(p=>[p.eq,p.bal].forEach(v=>{ if(v!=null){mn=Math.min(mn,v);mx=Math.max(mx,v);} }));
  const pad=(mx-mn)*0.12||1; mn-=pad; mx+=pad; const n=S.length;
  const x=i=>padL+(W-padL-padR)*(n>1?i/(n-1):.5), y=v=>padT+(H-padT-padB)*(1-(v-mn)/((mx-mn)||1));
  mt5State.eqScale={W,H,padL,padR,padT,padB,mn,mx,n};
  let g=mt5grid(padL,W-padR,y,mt5ticks(mn,mx,4)),lab="";
  [0,Math.floor((n-1)/2),n-1].forEach(i=>{ lab+=`<text x="${x(i).toFixed(1)}" y="${H-8}" fill="#5f6b82" font-size="9.5" text-anchor="middle">${mt5Clock(S[i].t)}</text>`; });
  const eqP=S.map((p,i)=>`${x(i).toFixed(1)},${y(p.eq).toFixed(1)}`).join(" ");
  const balP=S.map((p,i)=>`${x(i).toFixed(1)},${y(p.bal).toFixed(1)}`).join(" ");
  const area=`${x(0).toFixed(1)},${y(mn).toFixed(1)} ${eqP} ${x(n-1).toFixed(1)},${y(mn).toFixed(1)}`; const last=S[n-1];
  const inner=`<defs><linearGradient id="mt5eqg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#facc15" stop-opacity=".28"/><stop offset="1" stop-color="#facc15" stop-opacity="0"/></linearGradient></defs>
    ${g}<polygon points="${area}" fill="url(#mt5eqg)"/>
    <polyline points="${balP}" fill="none" stroke="#94a3b8" stroke-width="1.3" stroke-dasharray="5 4" opacity=".7"/>
    <polyline points="${eqP}" fill="none" stroke="#facc15" stroke-width="2.2"/>
    <circle cx="${x(n-1).toFixed(1)}" cy="${y(last.eq).toFixed(1)}" r="3.4" fill="#facc15"/>${lab}
    <text x="${padL-6}" y="11" fill="#94a3b8" font-size="9" text-anchor="end">USD</text>`;
  return seg+`<div class="mt5-chart" id="mt5EqBox">${mt5svg(W,H,inner)}<div class="mt5-cross"></div><div class="mt5-tip"></div></div>`;
}
function mt5BindEquityHover(){
  const box=getEl("mt5EqBox"); if(!box)return; const cross=box.querySelector(".mt5-cross"),tip=box.querySelector(".mt5-tip");
  const R=mt5State.eqRange; const S=(R==="live")?mt5State.eq:mt5State.hist;
  box.onmousemove=(ev)=>{ const sc=mt5State.eqScale, Ser=(mt5State.eqRange==="live")?mt5State.eq:(function(){const h=mt5State.hist,t=new Date();t.setHours(0,0,0,0);let s=(mt5State.eqRange==="today")?h.filter(p=>p.t>=t.getTime()):h;if(s.length<2&&mt5State.eq.length>=2)s=mt5State.eq;return s;})();
    if(!sc||!Ser||Ser.length<2){cross.style.display="none";tip.style.display="none";return;}
    const rect=box.getBoundingClientRect(); const plotL=sc.padL/sc.W*rect.width, plotR=(sc.W-sc.padR)/sc.W*rect.width;
    let f=(ev.clientX-rect.left-plotL)/((plotR-plotL)||1); f=Math.max(0,Math.min(1,f)); const i=Math.round(f*(sc.n-1)); const p=Ser[i]; if(!p)return;
    const cx=plotL+(plotR-plotL)*(sc.n>1?i/(sc.n-1):.5); cross.style.display="block"; cross.style.left=cx+"px"; cross.style.top="0"; cross.style.height=((sc.H-sc.padB)/sc.H*rect.height)+"px";
    const fl=(p.eq!=null&&p.bal!=null)?p.eq-p.bal:null;
    tip.innerHTML=`<span class="t">${mt5Clock(p.t)}</span><br>Equity <b>${mt5Num(p.eq)}</b>`+(fl!=null?`<br>ลอยตัว <b class="${mt5PlClass(fl)}">${mt5Signed(fl)}</b>`:"");
    tip.style.display="block"; let tx=cx+12; if(tx+150>rect.width)tx=cx-150; tip.style.left=Math.max(4,tx)+"px"; tip.style.top="8px"; };
  box.onmouseleave=()=>{cross.style.display="none";tip.style.display="none";};
}

// 2. gauge — floating P/L % of balance
function mt5wGauge(ctx){
  const t=ctx.t; const pct=(t.balance>0)?(t.profit/t.balance*100):0; const RANGE=8;
  const W=300,H=190,cx=150,cy=160,r=118; const a0=Math.PI,a1=0; // semicircle
  const clamp=Math.max(-RANGE,Math.min(RANGE,pct)); const frac=(clamp+RANGE)/(2*RANGE);
  const ang=a0+(a1-a0)*frac;
  const pt=(rad,ang)=>[cx+rad*Math.cos(ang),cy-rad*Math.sin(ang)];
  const arc=(from,to,rad)=>{ const [x1,y1]=pt(rad,from),[x2,y2]=pt(rad,to); const large=(from-to)>Math.PI?1:0; return `M${x1.toFixed(1)},${y1.toFixed(1)} A${rad},${rad} 0 ${large} 1 ${x2.toFixed(1)},${y2.toFixed(1)}`; };
  // colored zones: red left, muted mid, green right
  const zRed=arc(a0,a0+(a1-a0)*0.42,r), zMid=arc(a0+(a1-a0)*0.42,a0+(a1-a0)*0.58,r), zGrn=arc(a0+(a1-a0)*0.58,a1,r);
  const [nx,ny]=pt(r-14,ang); const col=mt5PlColor(t.profit);
  const inner=`<path d="${zRed}" fill="none" stroke="#f87171" stroke-width="13" stroke-linecap="round" opacity=".85"/>
    <path d="${zMid}" fill="none" stroke="#475569" stroke-width="13"/>
    <path d="${zGrn}" fill="none" stroke="#34d399" stroke-width="13" stroke-linecap="round" opacity=".85"/>
    <line x1="${cx}" y1="${cy}" x2="${nx.toFixed(1)}" y2="${ny.toFixed(1)}" stroke="${col}" stroke-width="3.5" stroke-linecap="round"/>
    <circle cx="${cx}" cy="${cy}" r="6" fill="${col}"/>
    <text x="${cx}" y="${cy-34}" fill="${col}" font-size="30" font-weight="700" text-anchor="middle" font-family="ui-monospace">${mt5Signed(pct,2)}%</text>
    <text x="${cx}" y="${cy-14}" fill="var(--muted)" font-size="11" text-anchor="middle">${mt5Signed(t.profit)} USD</text>
    <text x="${pt(r,a0)[0]-2}" y="${cy+16}" fill="#5f6b82" font-size="9" text-anchor="middle">-${RANGE}%</text>
    <text x="${pt(r,a1)[0]+2}" y="${cy+16}" fill="#5f6b82" font-size="9" text-anchor="middle">+${RANGE}%</text>`;
  return mt5svg(W,H,inner);
}

// generic horizontal bars (magnitude) — rows:[{label,val,color,fmt}]
function mt5HBars(rows,fmt){ const mx=Math.max(1,...rows.map(r=>Math.abs(r.val)));
  return `<div class="mt5-bars">`+rows.map(r=>{ const w=Math.abs(r.val)/mx*100;
    return `<div class="mt5-brow"><span class="acc">${mt5Esc(r.label)}</span><div class="mt5-track"><div class="mt5-fill" style="left:0;width:${w.toFixed(1)}%;background:${r.color}"></div></div><span class="val" style="color:${r.color}">${fmt(r.val)}</span></div>`; }).join("")+`</div>`;
}
// 3. floating P/L per account (diverging)
function mt5wPlAccount(ctx){ const mx=Math.max(1,...ctx.accs.map(a=>Math.abs(a.profit||0)));
  return `<div class="mt5-bars">`+ctx.accs.map(a=>{ const v=a.profit||0,half=Math.abs(v)/mx*50,col=mt5PlColor(v);
    const st=v>=0?`left:50%;width:${half.toFixed(1)}%`:`left:${(50-half).toFixed(1)}%;width:${half.toFixed(1)}%`;
    return `<div class="mt5-brow"><span class="acc">${mt5AccLabel(a)}</span><div class="mt5-track"><div class="mt5-zero"></div><div class="mt5-fill" style="${st};background:${col}"></div></div><span class="val" style="color:${col}">${mt5Signed(v)}</span></div>`; }).join("")+`</div>`;
}
// 4. margin risk (capped 1500%)
function mt5wMarginRisk(ctx){ const CAP=1500;
  return `<div class="mt5-bars">`+ctx.accs.map(a=>{ const ml=a.margin_level,on=a.online!==false,w=ml==null?0:Math.min(100,ml/CAP*100),col=mt5MlColor(ml);
    return `<div class="mt5-brow"><span class="acc">${mt5AccLabel(a)}</span><div class="mt5-track"><div class="mt5-fill" style="left:0;width:${w.toFixed(1)}%;background:${on?col:"var(--muted)"}"></div></div><span class="val" style="color:${on?col:"var(--muted)"}">${ml!=null?mt5Num(ml,0)+"%":"—"}</span></div>`; }).join("")+`</div>`;
}
// 5. donut equity allocation
function mt5wDonut(ctx){ const accs=ctx.accs.filter(a=>a.online!==false&&(a.equity||0)>0); const tot=accs.reduce((s,a)=>s+(a.equity||0),0)||1;
  const W=300,H=200,cx=100,cy=100,r=78,rin=48; let a0=-Math.PI/2,seg="";
  accs.forEach((a,i)=>{ const frac=(a.equity||0)/tot,a1=a0+frac*Math.PI*2; const large=frac>0.5?1:0;
    const p=(rad,an)=>[cx+rad*Math.cos(an),cy+rad*Math.sin(an)]; const[x1,y1]=p(r,a0),[x2,y2]=p(r,a1),[x3,y3]=p(rin,a1),[x4,y4]=p(rin,a0);
    seg+=`<path d="M${x1.toFixed(1)},${y1.toFixed(1)} A${r},${r} 0 ${large} 1 ${x2.toFixed(1)},${y2.toFixed(1)} L${x3.toFixed(1)},${y3.toFixed(1)} A${rin},${rin} 0 ${large} 0 ${x4.toFixed(1)},${y4.toFixed(1)} Z" fill="${ctx.cat[i%ctx.cat.length]}" stroke="#0d1322" stroke-width="2"/>`; a0=a1; });
  const lgd=accs.map((a,i)=>`<span><i style="background:${ctx.cat[i%ctx.cat.length]}"></i>${mt5AccLabel(a)} · ${(100*(a.equity||0)/tot).toFixed(0)}%</span>`).join("");
  const inner=`${seg}<text x="${cx}" y="${cy-4}" fill="var(--text)" font-size="15" font-weight="700" text-anchor="middle" font-family="ui-monospace">${mt5K(tot)}</text><text x="${cx}" y="${cy+12}" fill="var(--muted)" font-size="9" text-anchor="middle">equity รวม</text>`;
  return `<div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap">${mt5svg(W,H,inner)}</div><div class="mt5-lgd">${lgd}</div>`;
}
// 6. equity vs balance grouped bar
function mt5wEqBal(ctx){ const accs=ctx.accs; const W=380,H=210,padL=44,padR=8,padT=12,padB=34;
  let mx=Math.max(1,...accs.map(a=>Math.max(a.equity||0,a.balance||0))); const y=v=>padT+(H-padT-padB)*(1-v/mx);
  const bw=(W-padL-padR)/accs.length; let bars="";
  accs.forEach((a,i)=>{ const cx=padL+bw*i+bw/2; const w=Math.min(20,bw*0.3);
    bars+=`<rect x="${(cx-w-2).toFixed(1)}" y="${y(a.balance||0).toFixed(1)}" width="${w}" height="${(H-padB-y(a.balance||0)).toFixed(1)}" rx="3" fill="#3987e5" opacity=".55"/>`;
    bars+=`<rect x="${(cx+2).toFixed(1)}" y="${y(a.equity||0).toFixed(1)}" width="${w}" height="${(H-padB-y(a.equity||0)).toFixed(1)}" rx="3" fill="#facc15"/>`;
    bars+=`<text x="${cx.toFixed(1)}" y="${H-18}" fill="#8b98ad" font-size="8.5" text-anchor="middle">${mt5AccLabel(a)}</text>`; });
  const g=mt5grid(padL,W-padR,y,mt5ticks(0,mx,4));
  return mt5svg(W,H,g+bars)+`<div class="mt5-lgd"><span><i style="background:#3987e5;opacity:.55"></i>Balance</span><span><i style="background:#facc15"></i>Equity</span></div>`;
}
// 7. lots per account
function mt5wLots(ctx){ const rows=ctx.accs.map((a,i)=>({label:mt5AccLabel(a),val:(a.positions||[]).reduce((s,p)=>s+(p.volume||0),0),color:ctx.cat[i%ctx.cat.length]}));
  return mt5HBars(rows,v=>mt5Num(v,2)); }
// 8. P/L by symbol
function mt5wPlSymbol(ctx){ const m={}; ctx.accs.forEach(a=>(a.positions||[]).forEach(p=>{ const s=p.symbol||"?"; m[s]=(m[s]||0)+(p.profit||0); }));
  const rows=Object.keys(m).map(s=>({label:s,val:m[s],color:mt5PlColor(m[s])})); if(!rows.length)return `<div class="mt5-mini">ไม่มีไม้เปิด</div>`;
  const mx=Math.max(1,...rows.map(r=>Math.abs(r.val)));
  return `<div class="mt5-bars">`+rows.map(r=>{ const half=Math.abs(r.val)/mx*50; const st=r.val>=0?`left:50%;width:${half.toFixed(1)}%`:`left:${(50-half).toFixed(1)}%;width:${half.toFixed(1)}%`;
    return `<div class="mt5-brow"><span class="acc">${mt5Esc(r.label)}</span><div class="mt5-track"><div class="mt5-zero"></div><div class="mt5-fill" style="${st};background:${r.color}"></div></div><span class="val" style="color:${r.color}">${mt5Signed(r.val)}</span></div>`; }).join("")+`</div>`;
}
// 9. positions count
function mt5wPosCount(ctx){ const rows=ctx.accs.map((a,i)=>({label:mt5AccLabel(a),val:(a.positions||[]).length,color:ctx.cat[i%ctx.cat.length]}));
  return mt5HBars(rows,v=>String(v)); }
// 10. margin used vs free (100% stacked)
function mt5wMarginStack(ctx){
  return `<div class="mt5-bars">`+ctx.accs.map(a=>{ const eq=a.equity||1,mu=a.margin||0,pct=Math.min(100,mu/eq*100);
    return `<div class="mt5-brow"><span class="acc">${mt5AccLabel(a)}</span><div class="mt5-track"><div class="mt5-fill" style="left:0;width:${pct.toFixed(1)}%;background:var(--mean)"></div><div class="mt5-fill" style="left:${pct.toFixed(1)}%;width:${(100-pct).toFixed(1)}%;background:#1baf7a;opacity:.5"></div></div><span class="val cWarn">${pct.toFixed(1)}%</span></div>`; }).join("")+`</div><div class="mt5-lgd"><span><i style="background:var(--mean)"></i>margin ใช้</span><span><i style="background:#1baf7a;opacity:.6"></i>ว่าง</span></div>`;
}
// 11. radar — 5 dims normalized across accounts
function mt5wRadar(ctx){ const accs=ctx.accs.slice(0,5); if(accs.length<2)return `<div class="mt5-mini">ต้องมี ≥2 บัญชี</div>`;
  const dims=[{k:"equity",l:"Equity",f:a=>a.equity||0},{k:"free",l:"Free",f:a=>a.free_margin||0},{k:"ml",l:"Mgn Lv",f:a=>Math.min(a.margin_level||0,3000)},{k:"lots",l:"Lots",f:a=>(a.positions||[]).reduce((s,p)=>s+(p.volume||0),0)},{k:"pl",l:"P/L",f:a=>a.profit||0}];
  const mins=dims.map(d=>Math.min(...accs.map(d.f))),maxs=dims.map(d=>Math.max(...accs.map(d.f)));
  const W=320,H=250,cx=160,cy=120,r=92,N=dims.length;
  const ang=i=>-Math.PI/2+i/N*2*Math.PI; const pt=(rad,i)=>[cx+rad*Math.cos(ang(i)),cy+rad*Math.sin(ang(i))];
  let grid=""; [0.25,0.5,0.75,1].forEach(f=>{ grid+=`<polygon points="${dims.map((d,i)=>pt(r*f,i).map(n=>n.toFixed(1)).join(",")).join(" ")}" fill="none" stroke="#1c2740" stroke-width="1"/>`; });
  dims.forEach((d,i)=>{ const[ax,ay]=pt(r,i); grid+=`<line x1="${cx}" y1="${cy}" x2="${ax.toFixed(1)}" y2="${ay.toFixed(1)}" stroke="#1c2740" stroke-width="1"/>`; const[lx,ly]=pt(r+13,i); grid+=`<text x="${lx.toFixed(1)}" y="${(ly+3).toFixed(1)}" fill="#8b98ad" font-size="9" text-anchor="middle">${d.l}</text>`; });
  let polys=""; accs.forEach((a,ai)=>{ const c=ctx.cat[ai%ctx.cat.length]; const pts=dims.map((d,i)=>{ const rng=(maxs[i]-mins[i])||1; const nv=(d.f(a)-mins[i])/rng; return pt(r*(0.12+0.88*nv),i); });
    polys+=`<polygon points="${pts.map(p=>p.map(n=>n.toFixed(1)).join(",")).join(" ")}" fill="${c}" fill-opacity=".1" stroke="${c}" stroke-width="1.6"/>`; });
  const lgd=accs.map((a,i)=>`<span><i style="background:${ctx.cat[i%ctx.cat.length]}"></i>${mt5AccLabel(a)}</span>`).join("");
  return mt5svg(W,H,grid+polys)+`<div class="mt5-lgd">${lgd}</div>`;
}
// 12. positions table
function mt5wTable(ctx){ const rows=[]; ctx.accs.forEach(a=>(a.positions||[]).forEach(p=>rows.push({acc:mt5AccLabel(a),...p})));
  if(!rows.length)return `<div class="mt5-mini">ไม่มีไม้เปิด</div>`;
  rows.sort((x,y)=>(y.profit||0)-(x.profit||0));
  return `<div class="mt5-tablewrap"><table class="mt5-pos"><thead><tr><th>บัญชี</th><th>Symbol</th><th>ข้าง</th><th>Lot</th><th>เปิด</th><th>ปัจจุบัน</th><th>Swap</th><th>กำไร</th></tr></thead><tbody>${
    rows.map(p=>{ const side=(p.side||"").toLowerCase(); return `<tr><td>${mt5Esc(p.acc)}</td><td>${mt5Esc(p.symbol)}</td><td class="mt5-side ${side==="buy"?"buy":"sell"}">${side==="buy"?"BUY":"SELL"}</td><td>${mt5Num(p.volume,2)}</td><td>${mt5Num(p.price_open,3)}</td><td>${mt5Num(p.price_current,3)}</td><td class="cMuted">${mt5Num(p.swap,2)}</td><td class="${mt5PlClass(p.profit)}">${mt5Signed(p.profit)}</td></tr>`; }).join("")
  }</tbody></table></div>`;
}
// 13. histogram of per-position P/L
function mt5wHist(ctx){ const vals=[]; ctx.accs.forEach(a=>(a.positions||[]).forEach(p=>vals.push(p.profit||0)));
  if(vals.length<2)return `<div class="mt5-mini">ไม้ไม่พอทำฮิสโตแกรม</div>`;
  let mn=Math.min(...vals),mx=Math.max(...vals); if(mn===mx){mn-=1;mx+=1;} const B=9,bw=(mx-mn)/B; const bins=Array(B).fill(0);
  vals.forEach(v=>{ let b=Math.floor((v-mn)/bw); if(b>=B)b=B-1; if(b<0)b=0; bins[b]++; });
  const W=380,H=200,padL=30,padR=8,padT=12,padB=30; const cmx=Math.max(...bins)||1; const y=c=>padT+(H-padT-padB)*(1-c/cmx);
  const cw=(W-padL-padR)/B; let bars="";
  bins.forEach((c,i)=>{ const x0=padL+cw*i,mid=mn+bw*(i+0.5); const col=mid>0?"#34d399":mid<0?"#f87171":"#94a3b8";
    bars+=`<rect x="${(x0+2).toFixed(1)}" y="${y(c).toFixed(1)}" width="${(cw-4).toFixed(1)}" height="${(H-padB-y(c)).toFixed(1)}" rx="2" fill="${col}" opacity=".85"/>`;
    if(c)bars+=`<text x="${(x0+cw/2).toFixed(1)}" y="${(y(c)-3).toFixed(1)}" fill="#8b98ad" font-size="8" text-anchor="middle">${c}</text>`; });
  const lab=`<text x="${padL}" y="${H-8}" fill="#5f6b82" font-size="8.5" text-anchor="start">${mt5Signed(mn,0)}</text><text x="${W-padR}" y="${H-8}" fill="#5f6b82" font-size="8.5" text-anchor="end">${mt5Signed(mx,0)}</text><text x="${(padL+W-padR)/2}" y="${H-8}" fill="#5f6b82" font-size="8.5" text-anchor="middle">กำไร/ไม้ (USD)</text>`;
  return mt5svg(W,H,bars+lab);
}
// 14. sparklines per account
function mt5wSpark(ctx){ return ctx.accs.map(a=>{ const buf=mt5State.acctEq[mt5AccLabel(a)]||[]; let spark;
    if(buf.length<2)spark=`<span class="cMuted" style="font-size:10px">กำลังเก็บ…</span>`;
    else{ const W=120,H=26; let mn=Math.min(...buf.map(p=>p.eq)),mx=Math.max(...buf.map(p=>p.eq)); if(mn===mx){mn-=1;mx+=1;}
      const x=i=>(W)*(i/(buf.length-1)),y=v=>2+(H-4)*(1-(v-mn)/(mx-mn)); const up=buf[buf.length-1].eq>=buf[0].eq;
      spark=mt5svg(W,H,`<polyline points="${buf.map((p,i)=>x(i).toFixed(1)+","+y(p.eq).toFixed(1)).join(" ")}" fill="none" stroke="${up?"#34d399":"#f87171"}" stroke-width="1.6"/>`); }
    return `<div style="display:grid;grid-template-columns:70px 1fr auto;align-items:center;gap:8px;padding:5px 0;border-bottom:1px solid #141c2e"><span style="font-family:var(--fx-num);font-size:11px;color:var(--muted)">${mt5AccLabel(a)}</span><span>${spark}</span><span class="${mt5PlClass(a.profit)}" style="font-family:var(--fx-num);font-size:11px">${mt5Num(a.equity)}</span></div>`; }).join("");
}


// ราคาที่พอร์ตจะแตก (margin call) — ไม้ BUY, สัญญา 10,000/lot
function mt5wBreak(ctx){
  var CS=10000;
  var accs=(ctx.accs||[]).filter(function(a){return (a.positions||[]).length;});
  if(!accs.length) return '<div class="mt5-mini">ไม่มีไม้เปิด</div>';
  // ราคาเฉลี่ยถ่วงน้ำหนักด้วย lot + จำนวน lot/ไม้ ใต้ราคา (ว่างถ้าไม่มีไม้ฝั่งนั้น)
  function avgCell(lots, sumPx, n){
    if(!lots) return '<td class="cMuted">-</td>';
    return '<td>'+mt5Num(sumPx/lots,3)+'<div class="cMuted" style="font-size:9px">'+mt5Num(lots,2)+' lot - '+n+' ไม้</div></td>';
  }
  var body=accs.map(function(a){
    var pos=a.positions||[], cur=0, cnt=0, syms={};
    var Vb=0, Vs=0, Sb=0, Ss=0, Nb=0, Ns=0;
    pos.forEach(function(p){
      var v=p.volume||0, op=p.price_open||0, buy=(p.side||'').toLowerCase()==='buy';
      if(p.price_current!=null){cur+=p.price_current;cnt++;}
      if(buy){Vb+=v;Sb+=v*op;Nb++;} else {Vs+=v;Ss+=v*op;Ns++;}
      if(p.symbol)syms[p.symbol]=1;
    });
    var price=cnt?cur/cnt:0, eq=a.equity||0, mg=a.margin||0;
    var net=Vb-Vs, slope=net*CS;                       // กำไร/ขาดทุนต่อ 1 หน่วยราคา (net exposure)
    var hedged=Math.abs(net)<1e-9;
    var pCall = hedged? null : price+(mg-eq)/slope;    // ราคาที่ Margin Level แตะ 100%
    var pWipe = hedged? null : price+(0-eq)/slope;     // ราคาที่ equity เหลือ 0
    // net long: ต้องลงมาถึง ถ้าต่ำกว่า 0 = ราคาตกไม่ถึง = ไม่แตก | net short: ต้องขึ้นไป (ไม่มีเพดาน)
    var safe = hedged || (slope>0 && pCall<=0);
    var wipeSafe = hedged || (slope>0 && pWipe<=0);
    var move = (!safe && price)? (pCall-price)/price*100 : null;
    var mcol = move==null?'#8b98ad':(Math.abs(move)<6?'#f87171':(Math.abs(move)<15?'#facc15':'#34d399'));
    var symList=Object.keys(syms).join('/');
    var avgAllN=Vb+Vs, avgAllS=Sb+Ss;
    return '<tr><td>'+mt5Esc(mt5AccLabel(a))+'</td><td class="cMuted">'+mt5Esc(symList)+'</td>'
      +'<td>'+mt5Num(price,3)+'</td>'
      +avgCell(avgAllN, avgAllS, pos.length)
      +avgCell(Vb, Sb, Nb)
      +avgCell(Vs, Ss, Ns)
      +'<td style="font-weight:700;color:'+(safe?'#34d399':'#f87171')+'">'+(safe?'ไม่แตก':mt5Num(pCall,3))+'</td>'
      +'<td class="cMuted">'+(wipeSafe?'ไม่แตก':mt5Num(pWipe,3))+'</td>'
      +'<td style="font-weight:700;color:'+mcol+'">'+(move!=null?mt5Signed(move,1)+'%':'-')+'</td></tr>';
  }).join('');
  return '<div class="mt5-tablewrap"><table class="mt5-pos"><thead><tr><th>บัญชี</th><th>Symbol</th><th>ราคาปัจจุบัน</th><th>เฉลี่ยรวม</th><th>เฉลี่ย BUY</th><th>เฉลี่ย SELL</th><th>Margin Call</th><th>ล้างพอร์ต</th><th>ต้องขยับ</th></tr></thead><tbody>'+body+'</tbody></table></div>'
    +'<div class="mt5-wcap" style="margin-top:7px">ราคาเฉลี่ย = ถ่วงน้ำหนักด้วย lot จากราคาเปิดของทุกไม้ - Margin Call = ราคาที่ Margin Level แตะ 100% - ล้างพอร์ต = equity เหลือ 0 - คำนวณจาก net exposure (BUY - SELL) สัญญา 10,000/lot (natgas &amp; XNGUSD) คง margin ปัจจุบันไว้ - "ไม่แตก" = ราคาต้องลงต่ำกว่า 0 ถึงจะแตก หรือ BUY/SELL หักกันหมด - เป็นค่าประมาณ โบรกอาจ stop-out ก่อนถึง Margin Call</div>';
}

// ═══ กำไรที่ราคาเป้าหมาย (what-if) — ใส่ราคา NatGas แล้วดูกำไร/equity รายพอร์ต + รวม ═══
var MT5_PT_CS = 10000;  // contract size NatGas/XNGUSD = 10,000 ต่อ 1 lot ต่อ 1 หน่วยราคา
function mt5PtCurPrice(accs){
  var sum=0,n=0;
  (accs||[]).forEach(function(a){ (a.positions||[]).forEach(function(p){ if(p.price_current!=null){ sum+=p.price_current; n++; } }); });
  return n? sum/n : 0;
}
function mt5PtCompute(accs, T){
  var rows=[], tot={cur:0, proj:0, eq:0, bal:0, swap:0};
  (accs||[]).forEach(function(a){
    var pos=a.positions||[], curFloat=0, projFloat=0, swap=0;
    pos.forEach(function(p){
      var v=p.volume||0, op=p.price_open||0, dir=((p.side||'').toLowerCase()==='buy')?1:-1;
      swap += (p.swap||0);
      var pc=(p.price_current!=null)?p.price_current:op;
      curFloat  += (p.profit||0);                             // P&L ราคาปัจจุบัน (ไม่รวม swap)
      projFloat += (p.profit||0) + (T-pc)*dir*v*MT5_PT_CS;    // ยึดกำไรจริง + ปรับตาม delta ราคาถึงเป้าหมาย
    });
    var bal=a.balance||0, cur=curFloat+swap, proj=projFloat+swap, eq=bal+proj;
    rows.push({a:a, cur:cur, proj:proj, eq:eq, delta:proj-cur, n:pos.length, swap:swap});
    tot.cur+=cur; tot.proj+=proj; tot.eq+=eq; tot.bal+=bal; tot.swap+=swap;
  });
  return {rows:rows, tot:tot};
}
function mt5PtResultHTML(){
  var d=mt5State.data, accs=(d&&d.accounts)||[];
  if(!accs.length) return '<div class="mt5-mini">ไม่มีข้อมูลบัญชี</div>';
  var cur=mt5PtCurPrice(accs);
  var T=(mt5State.profitTarget!=null && !isNaN(mt5State.profitTarget))? mt5State.profitTarget : cur;
  var r=mt5PtCompute(accs, T);
  var body=r.rows.map(function(x){
    return '<tr><td>'+mt5Esc(mt5AccLabel(x.a))+'</td><td class="cMuted">'+x.n+'</td>'
      +'<td class="'+mt5PlClass(x.swap)+'">'+mt5Signed(x.swap,2)+'</td>'
      +'<td class="'+mt5PlClass(x.cur)+'">'+mt5Signed(x.cur,2)+'</td>'
      +'<td style="font-weight:700;color:'+mt5PlColor(x.proj)+'">'+mt5Signed(x.proj,2)+'</td>'
      +'<td>'+mt5Num(x.eq,2)+'</td>'
      +'<td class="'+mt5PlClass(x.delta)+'">'+mt5Signed(x.delta,2)+'</td></tr>';
  }).join('');
  var td=r.tot.proj-r.tot.cur;
  var totRow='<tr style="font-weight:700;border-top:2px solid var(--border)"><td>รวมทุกพอร์ต</td><td class="cMuted">—</td>'
    +'<td class="'+mt5PlClass(r.tot.swap)+'">'+mt5Signed(r.tot.swap,2)+'</td>'
    +'<td class="'+mt5PlClass(r.tot.cur)+'">'+mt5Signed(r.tot.cur,2)+'</td>'
    +'<td style="color:'+mt5PlColor(r.tot.proj)+'">'+mt5Signed(r.tot.proj,2)+'</td>'
    +'<td>'+mt5Num(r.tot.eq,2)+'</td>'
    +'<td class="'+mt5PlClass(td)+'">'+mt5Signed(td,2)+'</td></tr>';
  return '<div class="mt5-tablewrap"><table class="mt5-pos"><thead><tr><th>บัญชี</th><th>ไม้</th><th>Swap ($)</th><th>P&amp;L ตอนนี้ ($)</th><th>P&amp;L @ '+mt5Num(T,3)+' ($)</th><th>Equity @ ราคา ($)</th><th>Δ P&amp;L ($)</th></tr></thead><tbody>'+body+totRow+'</tbody></table></div>'
    +'<div class="mt5-wcap" style="margin-top:7px">P&amp;L คิดจากไม้ที่เปิดอยู่ · ราคา NatGas เดียวกับทุกไม้ · สัญญา 10,000/lot · รวม swap · Equity@ราคา = balance + P&amp;L@ราคา · เป็นค่าประมาณ</div>';
}
// อัปเดตทุกส่วนที่ผูกกับราคาเป้าหมาย (ช่องพิมพ์ · สไลเดอร์ · ตาราง · แถบ key) — ตัวเลขนับวิ่งไปหาค่าใหม่
function mt5PtApply(){
  try{ localStorage.setItem("mt5_pt", String(mt5State.profitTarget)); }catch(e){}
  var T=mt5State.profitTarget, inp=document.getElementById("mt5ptInput"), rg=document.getElementById("mt5ptRange");
  if(inp && document.activeElement!==inp) inp.value=T;
  if(rg){ if(document.activeElement!==rg) rg.value=T; var lo=+rg.min, hi=+rg.max; rg.style.setProperty("--p", Math.max(0,Math.min(100,(T-lo)/((hi-lo)||1)*100)).toFixed(1)+"%"); }
  var el=document.getElementById("mt5ptResult"); if(el){ el.innerHTML=mt5PtResultHTML(); fxNums(el,"td:not(:first-child)","pt"); }
  mt5RefreshKey("profitTarget");
}
function mt5PtSet(v){
  var n=parseFloat(v); if(!isNaN(n)) mt5State.profitTarget=n;
  mt5PtApply();
}
function mt5PtStep(dstep){
  var base=(mt5State.profitTarget!=null && !isNaN(mt5State.profitTarget))? mt5State.profitTarget : mt5PtCurPrice((mt5State.data&&mt5State.data.accounts)||[]);
  mt5State.profitTarget=+( (base+dstep).toFixed(3) );
  mt5PtApply();
}
function mt5wProfitTarget(ctx){
  var accs=(ctx&&ctx.accs)||[];
  if(!accs.length) return '<div class="mt5-mini">ไม่มีข้อมูลบัญชี</div>';
  var cur=mt5PtCurPrice(accs);
  if(mt5State.profitTarget==null || isNaN(mt5State.profitTarget)){
    try{ var s=localStorage.getItem("mt5_pt"); if(s!=null && !isNaN(+s)) mt5State.profitTarget=+s; }catch(e){}
    if(mt5State.profitTarget==null || isNaN(mt5State.profitTarget)) mt5State.profitTarget=+(cur.toFixed(3));
  }
  var T=mt5State.profitTarget;
  var bs='background:var(--panel-2);border:1px solid var(--border);color:var(--muted);border-radius:7px;padding:5px 9px;font-size:11px;cursor:pointer';
  var ctrl='<div style="display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin-bottom:10px">'
    +'<label style="font-size:12px;color:var(--muted)">ราคา NatGas เป้าหมาย</label>'
    +'<input id="mt5ptInput" type="number" step="0.01" value="'+T+'" oninput="mt5PtSet(this.value)" '
      +'style="width:120px;background:var(--panel-2);border:1px solid var(--border);color:var(--text);border-radius:8px;padding:7px 9px;font-size:15px;font-weight:700">'
    +'<span style="font-size:11px;color:var(--muted)">ปัจจุบัน '+mt5Num(cur,3)+'</span>'
    +'<button onclick="mt5PtSet('+(+cur.toFixed(3))+')" style="'+bs+'">= ปัจจุบัน</button>'
    +'<button onclick="mt5PtStep(-0.1)" style="'+bs+'">−0.10</button>'
    +'<button onclick="mt5PtStep(-0.05)" style="'+bs+'">−0.05</button>'
    +'<button onclick="mt5PtStep(0.05)" style="'+bs+'">+0.05</button>'
    +'<button onclick="mt5PtStep(0.1)" style="'+bs+'">+0.10</button>'
    +'</div>';
  var lo=Math.max(0.1,+(cur-1.5).toFixed(2)), hi=+(cur+1.5).toFixed(2), span=(hi-lo)||1;
  var pv=Math.max(0,Math.min(100,(T-lo)/span*100)), pc=Math.max(0,Math.min(100,(cur-lo)/span*100));
  var slider='<div class="fx-slwrap"><div class="fx-slbar"><span class="fx-curtick" style="left:'+pc.toFixed(1)+'%" title="ราคาปัจจุบัน"></span>'
    +'<input id="mt5ptRange" class="fx-range" type="range" min="'+lo+'" max="'+hi+'" step="0.01" value="'+T+'" style="--p:'+pv.toFixed(1)+'%" oninput="mt5PtSet(this.value)" aria-label="เลื่อนราคา NatGas เป้าหมาย"></div>'
    +'<div class="fx-rtick"><span>'+mt5Num(lo,2)+'</span><span>แถบเหลือง = ราคาปัจจุบัน '+mt5Num(cur,3)+'</span><span>'+mt5Num(hi,2)+'</span></div></div>';
  return ctrl+slider+'<div id="mt5ptResult" class="mt5-stretch">'+mt5PtResultHTML()+'</div>';
}

// ═══ รายงานพอร์ตปัจจุบัน (เฉพาะไม้ที่ถืออยู่) ═══
function mt5xAge(ms){
  if(ms==null||!isFinite(ms)||ms<0) return '-';
  var m=Math.floor(ms/60000), h=Math.floor(m/60), d=Math.floor(h/24);
  if(d>0) return d+' วัน '+(h%24)+' ชม.';
  if(h>0) return h+' ชม. '+(m%60)+' นาที';
  return m+' นาที';
}
// สถิติของชุดไม้ 1 ชุด · o.floating = กำไร/ขาดทุนลอยตัวรวมของชุดนั้น (ตามที่ MT5 รายงาน รวม swap)
function mt5xPosStats(pos, o){
  var CS=10000, now=Date.now();
  var s={n:pos.length,nb:0,ns:0,Vb:0,Vs:0,Sb:0,Ss:0,plB:0,plS:0,pxS:0,pxV:0,best:null,worst:null,maxLot:0,lv:{},ages:[]};
  pos.forEach(function(p){
    var v=p.volume||0, op=p.price_open||0, buy=(p.side||'').toLowerCase()==='buy', net=(p.profit||0)+(p.swap||0);
    if(buy){ s.nb++; s.Vb+=v; s.Sb+=v*op; s.plB+=net; } else { s.ns++; s.Vs+=v; s.Ss+=v*op; s.plS+=net; }
    if(p.price_current!=null){ s.pxS+=v*p.price_current; s.pxV+=v; }
    if(!s.best||net>s.best.v) s.best={v:net,lot:v};
    if(!s.worst||net<s.worst.v) s.worst={v:net,lot:v};
    if(v>s.maxLot) s.maxLot=v;
    s.lv[op.toFixed(3)]=1;
    var t=Date.parse(p.opened_at||''); if(!isNaN(t)) s.ages.push(now-t);
  });
  s.V=s.Vb+s.Vs; s.net=s.Vb-s.Vs;
  s.avgB=s.Vb?s.Sb/s.Vb:null; s.avgS=s.Vs?s.Ss/s.Vs:null; s.avgAll=s.V?(s.Sb+s.Ss)/s.V:null;
  s.price=s.pxV?s.pxS/s.pxV:null;
  var lv=Object.keys(s.lv).map(Number).sort(function(a,b){return a-b;});
  s.levels=lv.length; s.lvMin=lv.length?lv[0]:null; s.lvMax=lv.length?lv[lv.length-1]:null;
  s.spacing=lv.length>1?(s.lvMax-s.lvMin)/(lv.length-1):null;
  s.oldest=s.ages.length?Math.max.apply(null,s.ages):null;
  s.avgAge=s.ages.length?s.ages.reduce(function(a,b){return a+b;},0)/s.ages.length:null;
  s.floating=o.floating;
  // Break-even: ราคาที่ floating P&L กลับเป็น 0 โดยคง net exposure เดิม (net = 0 → กำไรล็อกแล้ว ไม่มีจุด)
  s.be=(s.price!=null&&Math.abs(s.net)>1e-9)? s.price-o.floating/(s.net*CS) : null;
  return s;
}
function mt5wReport(ctx){
  var accs=ctx.accs||[];
  if(!accs.length) return '<div class="mt5-mini">ไม่มีข้อมูลบัญชี</div>';
  var cols=accs.map(function(a){
    return {head:mt5AccLabel(a), total:false, s:mt5xPosStats(a.positions||[],{floating:a.profit||0}),
      o:{equity:a.equity||0,balance:a.balance||0,margin:a.margin||0,free:a.free_margin||0,ml:a.margin_level}};
  });
  // คอลัมน์รวม: ถือ natgas (Pepperstone) และ XNGUSD (IC Markets) เป็นสินทรัพย์เดียวกัน
  var allPos=[], T={equity:0,balance:0,margin:0,free:0,floating:0};
  accs.forEach(function(a){ allPos=allPos.concat(a.positions||[]); T.equity+=a.equity||0; T.balance+=a.balance||0; T.margin+=a.margin||0; T.free+=a.free_margin||0; T.floating+=a.profit||0; });
  T.ml=T.margin>0?T.equity/T.margin*100:null;
  cols.push({head:'รวม', total:true, s:mt5xPosStats(allPos,{floating:T.floating}), o:T});
  // Drawdown จากจุดสูงสุดของ equity รวม (จากประวัติที่เก็บไว้)
  var peak=null; (mt5State.hist||[]).forEach(function(p){ if(p.eq!=null&&(peak==null||p.eq>peak)) peak=p.eq; });
  if(peak!=null&&T.equity>peak) peak=T.equity;
  var ddPeak=(peak&&peak>0)?(peak-T.equity)/peak*100:null;
  var hist=mt5State.hist||[], histHrs=hist.length>1?(hist[hist.length-1].t-hist[0].t)/36e5:null;

  var NA='<span class="cMuted">-</span>';
  function pl(v){ return (v==null||isNaN(v))?NA:'<span class="'+mt5PlClass(v)+'">'+mt5Signed(v,2)+'</span>'; }
  function px(v){ return v==null?NA:mt5Num(v,3); }
  function sub(t){ return ' <span class="cMuted">'+t+'</span>'; }
  var groups=[
    {t:'สรุปพอร์ต', rows:[
      ['Equity', function(c){ return mt5Num(c.o.equity); }],
      ['Balance', function(c){ return mt5Num(c.o.balance); }],
      ['Floating P&amp;L (%Equity)', function(c){ var e=c.o.equity; return pl(c.s.floating)+(e?sub('('+mt5Signed(c.s.floating/e*100,1)+'%)'):''); }],
      ['Margin Level', function(c){ var ml=c.o.ml; return ml==null?NA:'<span style="color:'+mt5MlColor(ml)+'">'+mt5Num(ml,0)+'%</span>'; }],
      ['Total Lot', function(c){ return c.s.V?mt5Num(c.s.V,2):NA; }],
      ['Net Exposure (BUY - SELL)', function(c){ var n=c.s.net; if(!c.s.V) return NA; if(Math.abs(n)<1e-9) return '0.00'+sub('(ล็อก)'); return mt5Signed(n,2)+sub(n>0?'BUY':'SELL'); }]
    ]},
    {t:'โครงสร้างไม้', rows:[
      ['ไม้ที่ถือ (BUY / SELL)', function(c){ return c.s.n?c.s.n+sub('('+c.s.nb+' / '+c.s.ns+')'):NA; }],
      ['Lot BUY / SELL', function(c){ return c.s.V?mt5Num(c.s.Vb,2)+' / '+mt5Num(c.s.Vs,2):NA; }],
      ['Avg Entry BUY', function(c){ return px(c.s.avgB); }],
      ['Avg Entry SELL', function(c){ return px(c.s.avgS); }],
      ['Avg Entry รวม (Basket)', function(c){ return px(c.s.avgAll); }],
      ['ราคาปัจจุบัน', function(c){ return px(c.s.price); }],
      ['Break-even (รวม swap)', function(c){ return c.s.be!=null?px(c.s.be):(c.s.V?sub('ล็อกแล้ว'):NA); }],
      ['ระยะห่างระหว่างไม้ (เฉลี่ย)', function(c){ return c.s.spacing==null?NA:mt5Num(c.s.spacing,3)+sub('('+c.s.levels+' ระดับ)'); }],
      ['ช่วงราคาเข้า', function(c){ return c.s.lvMin==null?NA:mt5Num(c.s.lvMin,3)+' - '+mt5Num(c.s.lvMax,3); }],
      ['ไม้เก่าสุด', function(c){ return mt5xAge(c.s.oldest); }],
      ['อายุไม้เฉลี่ย', function(c){ return mt5xAge(c.s.avgAge); }]
    ]},
    {t:'ความเสี่ยง', rows:[
      ['ไม้แย่สุด (P&amp;L ต่ำสุด)', function(c){ return c.s.worst?pl(c.s.worst.v)+sub('('+mt5Num(c.s.worst.lot,2)+' lot)'):NA; }],
      ['ไม้ดีสุด (P&amp;L สูงสุด)', function(c){ return c.s.best?pl(c.s.best.v)+sub('('+mt5Num(c.s.best.lot,2)+' lot)'):NA; }],
      ['ไม้ใหญ่สุด (% ของ lot รวม)', function(c){ return c.s.V?mt5Num(c.s.maxLot,2)+' lot'+sub('('+(c.s.maxLot/c.s.V*100).toFixed(0)+'%)'):NA; }],
      ['สัดส่วนฝั่ง BUY / SELL', function(c){ return c.s.V?(c.s.Vb/c.s.V*100).toFixed(0)+'% / '+(c.s.Vs/c.s.V*100).toFixed(0)+'%':NA; }],
      ['Margin ที่ใช้', function(c){ return mt5Num(c.o.margin); }],
      ['Free Margin', function(c){ return mt5Num(c.o.free); }],
      ['Basket DD (ลอยตัวลบ / Balance)', function(c){ return (c.s.floating<0&&c.o.balance)?'<span class="cDn">'+mt5Num(c.s.floating/c.o.balance*100,2)+'%</span>':sub('0%'); }],
      ['DD จากจุดสูงสุดของ Equity', function(c){ if(!c.total||ddPeak==null) return NA; var win=histHrs!=null?sub('(ย้อนหลัง '+Math.round(histHrs)+' ชม.)'):''; return (ddPeak>0.005?'<span class="cDn">-'+mt5Num(ddPeak,2)+'%</span>':sub('0%'))+win; }]
    ]},
    {t:'ช่วยตัดสินใจ', rows:[
      ['ห่างจาก Avg Entry รวม', function(c){ if(c.s.price==null||c.s.avgAll==null) return NA; var d=c.s.price-c.s.avgAll; return mt5Signed(d,3)+sub('('+mt5Signed(d/c.s.avgAll*100,1)+'%)'); }],
      ['ห่างจาก Break-even (ต้องขยับ)', function(c){ if(c.s.be==null||!c.s.price) return NA; var d=c.s.be-c.s.price; return mt5Signed(d,3)+sub('('+mt5Signed(d/c.s.price*100,1)+'%)'); }],
      ['P&L ฝั่ง BUY', function(c){ return c.s.nb?pl(c.s.plB):NA; }],
      ['P&L ฝั่ง SELL', function(c){ return c.s.ns?pl(c.s.plS):NA; }]
    ]}
  ];
  var thead='<tr><th>ตัวชี้วัด</th>'+cols.map(function(c){ return '<th'+(c.total?' class="tot"':'')+'>'+mt5Esc(c.head)+'</th>'; }).join('')+'</tr>';
  var tbody=groups.map(function(g){
    return '<tr class="grp"><td colspan="'+(cols.length+1)+'">'+g.t+'</td></tr>'
      +g.rows.map(function(r){
        return '<tr><td class="lbl">'+r[0]+'</td>'+cols.map(function(c){ return '<td'+(c.total?' class="tot"':'')+'>'+r[1](c)+'</td>'; }).join('')+'</tr>';
      }).join('');
  }).join('');
  return '<div class="mt5-tablewrap" style="max-height:none"><table class="mt5-rpt"><thead>'+thead+'</thead><tbody>'+tbody+'</tbody></table></div>'
    +'<div class="mt5-wcap" style="margin-top:7px">คิดจากไม้ที่เปิดอยู่ ณ ตอนนี้ - ราคาเฉลี่ยถ่วงน้ำหนักด้วย lot - Break-even = ราคาที่ Floating P&L (รวม swap) กลับมาเป็น 0 โดยคง net exposure เดิม สัญญา 10,000/lot - คอลัมน์ "รวม" ถือ natgas และ XNGUSD เป็นสินทรัพย์เดียวกัน - DD จากจุดสูงสุดคิดจากประวัติ equity รวมที่ backend ส่งมา (สูงสุด 720 จุด ช่วงที่ใช้จริงแสดงในวงเล็บ) ไม่ปรับตามการฝาก/ถอน</div>';
}
// ไม้แยกตาม comment (ตัวเดียวที่มีเป็น signal metadata ตอนนี้: SMALLTF10, LHBUY6 ฯลฯ)
function mt5wGroups(ctx){
  var m={};
  (ctx.accs||[]).forEach(function(a){ (a.positions||[]).forEach(function(p){
    var k=String(p.comment||'').trim()||'(ไม่มี comment)';
    var g=m[k]||(m[k]={k:k,n:0,v:0,sv:0,pl:0});
    var v=p.volume||0;
    g.n++; g.v+=v; g.sv+=v*(p.price_open||0); g.pl+=(p.profit||0)+(p.swap||0);
  }); });
  var keys=Object.keys(m);
  if(!keys.length) return '<div class="mt5-mini">ไม่มีไม้เปิด</div>';
  keys.sort(function(x,y){ return m[y].v-m[x].v; });
  var rows=keys.map(function(k){
    var g=m[k], cl=mt5PlClass(g.pl);
    return '<tr><td class="lbl" style="color:var(--text)">'+mt5Esc(g.k)+'</td><td>'+g.n+'</td><td>'+mt5Num(g.v,2)+'</td><td>'+(g.v?mt5Num(g.sv/g.v,3):'-')+'</td><td class="'+cl+'">'+mt5Signed(g.pl,2)+'</td><td class="'+cl+'">'+(g.v?mt5Signed(g.pl/g.v,0):'-')+'</td></tr>';
  }).join('');
  return '<div class="mt5-tablewrap" style="max-height:none"><table class="mt5-rpt"><thead><tr><th>comment</th><th>ไม้</th><th>Lot</th><th>เฉลี่ยเข้า</th><th>P&amp;L</th><th>P&amp;L/lot</th></tr></thead><tbody>'+rows+'</tbody></table></div>'
    +'<div class="mt5-wcap" style="margin-top:7px">รวมทุกบัญชี - เรียงตาม lot มากไปน้อย - P&amp;L รวม swap</div>';
}

// ═══ Visual ของไม้ที่ถืออยู่ ═══
// Price + Entry Map: แกน x = ราคา · 1 เลน/บัญชี · จุด = ไม้ (วงกลม BUY / สี่เหลี่ยม SELL, สี = กำไร/ขาดทุน, ขนาด = lot)
// ไม้ที่ราคาเข้าใกล้กันซ้อนขึ้นด้านบน (ทำหน้าที่เป็น histogram ของจุดเข้าด้วย)
function mt5EntryMapBuild(ctx,W){
  var accs=(ctx.accs||[]).filter(function(a){return (a.positions||[]).length;});
  if(!accs.length) return '<div class="mt5-mini">ไม่มีไม้เปิด</div>';
  var groups=mt5BrokerGroups(accs), lanes=[];
  groups.forEach(function(g,gi){ g.accs.forEach(function(a){ var pos=a.positions||[]; lanes.push({a:a,pos:pos,gi:gi,st:mt5xPosStats(pos,{floating:a.profit||0})}); }); });   // เลนของโบรกเดียวกันอยู่ติดกัน
  var multi=groups.length>1, anyHedge=false;
  var lo=Infinity, hi=-Infinity, cs=0, cn=0, maxLot=0;
  lanes.forEach(function(L){
    L.pos.forEach(function(p){
      if(p.price_open!=null){ lo=Math.min(lo,p.price_open); hi=Math.max(hi,p.price_open); }
      if(p.price_current!=null){ lo=Math.min(lo,p.price_current); hi=Math.max(hi,p.price_current); }
      if((p.volume||0)>maxLot) maxLot=p.volume;
    });
  });
  if(!isFinite(lo)||!isFinite(hi)) return '<div class="mt5-mini">ไม่มีข้อมูลราคา</div>';
  groups.forEach(function(g){ if(g.price!=null){ lo=Math.min(lo,g.price); hi=Math.max(hi,g.price); } });
  var padP=Math.max((hi-lo)*0.07,0.01); lo-=padP; hi+=padP;
  var padL=104, padR=22, padT=30, axisH=26, laneGap=8, step=15.5, stepX=18.5;
  var plotW=W-padL-padR;
  var x=function(v){ return padL+plotW*(v-lo)/(hi-lo); };
  var binW=(hi-lo)/(plotW/stepX);
  // วางจุดซ้อนในเลน
  var y=padT, defs='', body='', grid='';
  for(var k=0;k<=5;k++){ var v=lo+(hi-lo)*k/5; grid+='<line x1="'+x(v).toFixed(1)+'" y1="'+(padT-6)+'" x2="'+x(v).toFixed(1)+'" y2="__BOTTOM__" stroke="#182236"/>'+'<text x="'+x(v).toFixed(1)+'" y="__AXIS__" text-anchor="middle" fill="#8b98ad" font-size="11">'+mt5Num(v,3)+'</text>'; }
  lanes.forEach(function(L,li){
    var G=groups[L.gi]; if(li>0 && L.gi!==lanes[li-1].gi) y+=20;      // เว้นช่องระหว่างโบรก (ใส่ป้ายราคาของโบรกถัดไป)
    if(G.y0==null) G.y0=y;
    var bins={}, maxStack=1, items=[];
    L.pos.forEach(function(p){
      var op=p.price_open||0, key=Math.round(op/binW), idx=bins[key]||0; bins[key]=idx+1; if(idx+1>maxStack) maxStack=idx+1;
      items.push({p:p,idx:idx,op:op});
    });
    var laneH=Math.max(64,maxStack*step+18), base=y+laneH-8;
    body+='<rect x="'+padL+'" y="'+y+'" width="'+plotW+'" height="'+laneH+'" fill="'+(li%2?'#ffffff05':'#ffffff0a')+'" rx="4"/>';
    body+='<line x1="'+padL+'" y1="'+base+'" x2="'+(W-padR)+'" y2="'+base+'" stroke="#2a3447"/>';
    var ly0=y+laneH/2-27, lx=padL-10;
    body+='<text x="'+lx+'" y="'+(ly0+9)+'" text-anchor="end" fill="#e2e8f0" font-size="13" font-weight="800">'+mt5Esc(mt5AccLabel(L.a))+'</text>';
    body+='<text x="'+lx+'" y="'+(ly0+22)+'" text-anchor="end" fill="#8b98ad" font-size="10.5">'+L.pos.length+' ไม้ - '+mt5Num(L.st.V,2)+' lot</text>';
    // Avg entry / Break-even แยกรายพอร์ต (ตัวเลขตรงกับเส้นเหลือง และ ▲ ขาว ในเลนนั้น)
    var beGap=(L.st.be!=null&&L.st.price)?(L.st.be-L.st.price)/L.st.price*100:null;
    var hedge=null;
    if(L.st.be==null && L.st.Vb>0 && L.st.Vs>0 && Math.abs(L.st.net)<1e-9){
      var sidePx=function(isBuy){ var sm=0,vv=0; L.pos.forEach(function(p){ if(((p.side||'').toLowerCase()==='buy')===isBuy && p.price_current!=null){ sm+=(p.volume||0)*p.price_current; vv+=(p.volume||0); } }); return vv?sm/vv:null; };
      var pB=sidePx(true), pS=sidePx(false), F=L.st.floating||0;
      hedge={F:F, A:pB!=null?pB-F/(L.st.Vb*MT5_PT_CS):null, B:pS!=null?pS+F/(L.st.Vs*MT5_PT_CS):null, pB:pB, pS:pS, V:L.st.Vb};
      hedge.main=L.st.nb>=L.st.ns?'A':'B';                         // ฝั่งที่มีไม้มากกว่าถือเป็นฝั่งหลัก (อีกฝั่งคือไม้ hedge)
      hedge.be=hedge[hedge.main]; anyHedge=true;
    }
    var beShow=L.st.be!=null?L.st.be:(hedge?hedge.be:null);
    var hedgeTip=hedge?(mt5Esc(mt5AccLabel(L.a))+' hedge เต็ม: BUY '+mt5Num(L.st.Vb,2)+' lot = SELL '+mt5Num(L.st.Vs,2)+' lot → net 0 ราคาขึ้นลงไม่ทำให้ P&L เปลี่ยน จึงไม่มี Break-even จริง (P&L ล็อกที่ '+mt5Signed(hedge.F,2)+' รวม swap) · ถ้าปิดฝั่ง SELL แล้วถือ BUY ต่อ ต้องขึ้นถึง '+mt5Num(hedge.A,3)+' จึงเท่าทุน (ตอนนี้ '+mt5Num(hedge.pB,3)+') · ถ้าปิดฝั่ง BUY แล้วถือ SELL ต่อ ต้องลงถึง '+mt5Num(hedge.B,3)+' (ตอนนี้ '+mt5Num(hedge.pS,3)+') · เลขที่แสดง = ฝั่งที่มีไม้มากกว่า ('+(hedge.main==='A'?'ปิด SELL':'ปิด BUY')+') · swap ยังถูกหักต่อทุกวัน'):'';
    body+='<text x="'+lx+'" y="'+(ly0+36)+'" text-anchor="end" font-size="11.5" font-weight="800" font-family="ui-monospace,Consolas,monospace"><tspan fill="#8b98ad" font-size="9" font-weight="600">AVG </tspan><tspan fill="#facc15">'+(L.st.avgAll!=null?mt5Num(L.st.avgAll,3):'-')+'</tspan><title>Avg entry '+mt5Esc(mt5AccLabel(L.a))+' (ถ่วงน้ำหนักด้วย lot)</title></text>';
    body+='<text x="'+lx+'" y="'+(ly0+50)+'" text-anchor="end" font-size="11.5" font-weight="800" font-family="ui-monospace,Consolas,monospace"><tspan fill="#8b98ad" font-size="9" font-weight="600">BE </tspan><tspan fill="'+(hedge?'#94a3b8':'#f1f5f9')+'">'+(beShow!=null?mt5Num(beShow,3):'-')+'</tspan>'+(hedge?'<tspan fill="#94a3b8" font-size="9" font-weight="600"> △</tspan><title>'+hedgeTip+'</title>':'<title>Break-even '+mt5Esc(mt5AccLabel(L.a))+(beGap!=null?' - ต้อง'+(beGap>=0?'ขึ้น':'ลง')+'อีก '+mt5Num(Math.abs(beGap),1)+'%':'')+'</title>')+'</text>';
    // Avg Entry (เหลือง) + Break-even (สามเหลี่ยมขาว)
    if(L.st.avgAll!=null) body+='<line x1="'+x(L.st.avgAll).toFixed(1)+'" y1="'+(y+3)+'" x2="'+x(L.st.avgAll).toFixed(1)+'" y2="'+base+'" stroke="#facc15" stroke-width="2.2" opacity=".9"><title>Avg Entry '+mt5Num(L.st.avgAll,3)+'</title></line>';
    if(L.st.be!=null && L.st.be>lo && L.st.be<hi){ var bx=x(L.st.be); body+='<polygon points="'+(bx-4.5).toFixed(1)+','+(base+8)+' '+(bx+4.5).toFixed(1)+','+(base+8)+' '+bx.toFixed(1)+','+(base+1)+'" fill="#e2e8f0"><title>Break-even '+mt5Num(L.st.be,3)+'</title></polygon>'; }
    else if(hedge && beShow!=null && beShow>lo && beShow<hi){ var hx=x(beShow); body+='<polygon points="'+(hx-4.5).toFixed(1)+','+(base+8)+' '+(hx+4.5).toFixed(1)+','+(base+8)+' '+hx.toFixed(1)+','+(base+1)+'" fill="none" stroke="#94a3b8" stroke-width="1.3"><title>'+hedgeTip+'</title></polygon>'; }
    items.forEach(function(it){
      var p=it.p, pr=p.profit||0, sw=p.swap||0, net=pr+sw, col=net>=0?'#34d399':'#f87171';
      var cx=x(it.op), cy=base-6-it.idx*step-step/2+3, buy=(p.side||'').toLowerCase()==='buy';
      var lotN=Math.round((p.volume||0)*100);   // 0.01 -> 1 , 0.02 -> 2 , 0.1 -> 10
      // กำไรจากราคา แต่ swap สะสมกินจนสุทธิติดลบ → ตัวเลขแดง ขีดเส้นใต้เขียว
      var swapEaten=(pr>0&&net<0);
      var tip=mt5Esc(mt5AccLabel(L.a))+' - '+(buy?'BUY':'SELL')+' '+mt5Num(p.volume,2)+' lot @ '+mt5Num(it.op,3)+' - กำไรจากราคา '+mt5Signed(pr,2)+' / swap '+mt5Signed(sw,2)+' = สุทธิ '+mt5Signed(net,2)+(swapEaten?' (swap กินกำไร)':'');
      var tw=String(lotN).length*8.2+5.5;
      if(!buy) body+='<rect x="'+(cx-tw/2).toFixed(1)+'" y="'+(cy-8.4).toFixed(1)+'" width="'+tw.toFixed(1)+'" height="16.4" rx="3" fill="none" stroke="'+col+'" stroke-width="1.1"/>';
      body+='<text x="'+cx.toFixed(1)+'" y="'+(cy+5).toFixed(1)+'" text-anchor="middle" font-size="14.5" font-weight="800" font-family="ui-monospace,Consolas,monospace" fill="'+col+'" stroke="#0b1020" stroke-width="2.6" paint-order="stroke" stroke-linejoin="round">'+lotN+'<title>'+tip+'</title></text>';
      if(swapEaten) body+='<line x1="'+(cx-tw/2+1).toFixed(1)+'" y1="'+(cy+8.8).toFixed(1)+'" x2="'+(cx+tw/2-1).toFixed(1)+'" y2="'+(cy+8.8).toFixed(1)+'" stroke="#34d399" stroke-width="1.6"/>';
    });
    G.y1=y+laneH;
    y+=laneH+laneGap;
  });
  var bottom=y-laneGap, H=bottom+axisH;
  grid=grid.replace(/__BOTTOM__/g,bottom).replace(/__AXIS__/g,bottom+16);
  // เส้นราคาปัจจุบัน: 1 เส้นต่อโบรกเกอร์ ลากเฉพาะเลนของโบรกนั้น (โบรกเดียว = เหมือนเดิม)
  var curLine='';
  groups.forEach(function(g){
    if(g.price==null||g.y0==null) return;
    var gx=x(g.price), lx2=Math.max(padL+58,Math.min(W-padR-58,gx));
    var others=groups.filter(function(o){return o!==g&&o.price!=null;}).map(function(o){ return o.n+' '+mt5Num(o.price,3)+' ('+mt5Signed(g.price-o.price,3)+')'; }).join(' · ');
    var tip=mt5Esc(g.n)+' ('+mt5Esc(g.sym)+') ราคาปัจจุบัน '+mt5Num(g.price,3)+' — '+g.accs.length+' บัญชี '+g.pos.length+' ไม้'+(others?' · เทียบ '+mt5Esc(others):'');
    curLine+='<line x1="'+gx.toFixed(1)+'" y1="'+(g.y0-8)+'" x2="'+gx.toFixed(1)+'" y2="'+g.y1+'" stroke="'+g.col+'" stroke-width="1.6" stroke-dasharray="5 4"><title>'+tip+'</title></line>'
      +'<text x="'+lx2.toFixed(1)+'" y="'+(g.y0-13)+'" text-anchor="middle" fill="'+g.col+'" font-size="12.5" font-weight="800" stroke="#0b1020" stroke-width="3" paint-order="stroke" stroke-linejoin="round">'+(multi?mt5Esc(g.n)+' ':'ราคาปัจจุบัน ')+mt5Num(g.price,3)+'<title>'+tip+'</title></text>';
  });
  var legend='<div class="mt5-lgd"><span style="color:#34d399;font-weight:800">7</span><span style="margin-left:-8px">กำไร</span><span style="color:#f87171;font-weight:800">7</span><span style="margin-left:-8px">ขาดทุน</span><span style="text-decoration:underline;text-decoration-color:#34d399;text-decoration-thickness:2px;color:#f87171;font-weight:800">7</span><span style="margin-left:-8px">กำไรจากราคา แต่ swap กินจนติดลบ</span><span style="border:1px solid #94a3b8;border-radius:3px;padding:0 4px;font-weight:800">7</span><span style="margin-left:-8px">SELL = มีกรอบ</span><span><i style="background:#facc15;width:3px"></i>Avg Entry</span><span style="color:#e2e8f0">&#9650; Break-even</span>'+(anyHedge?'<span style="color:#94a3b8">&#9651; BE ถ้าปิดไม้ hedge (เลน net 0 ไม่มี BE จริง)</span>':'')+''+(multi?groups.map(function(g){ return '<span><i style="background:'+g.col+';width:3px"></i>ราคาปัจจุบัน '+mt5Esc(g.n)+'</span>'; }).join(''):'<span><i style="background:#22d3ee;width:3px"></i>ราคาปัจจุบัน</span>')+'<span><b>ตัวเลข = lot ×100</b> (0.01→1 · 0.04→4 · 0.1→10) - ไม้ที่เข้าราคาใกล้กันซ้อนขึ้น</span></div>';
  return '<svg class="mt5-map" viewBox="0 0 '+W+' '+H.toFixed(0)+'" style="width:100%;height:auto" xmlns="http://www.w3.org/2000/svg">'+grid+body+curLine+'</svg>'+legend;
}

// Entry Map: ปรับสเกลอัตโนมัติ — เลือกสเกลที่ใหญ่ที่สุดที่ยังพอดีความสูงการ์ด เพื่อให้ตัวเลข lot ใหญ่ใกล้เคียงตัวเลข KPI
function mt5wEntryMap(ctx){
  var wb=getEl("mt5wb_entryMap"), r=wb&&wb.getBoundingClientRect(), cw=r?r.width:0, ch=r?r.height:0, FS=mt5Scale();
  if(!cw||!ch) return mt5EntryMapBuild(ctx,Math.round(760/FS));          // เลย์เอาต์ยังไม่พร้อม (เช่น แท็บถูกซ่อน)
  var html=null, legendH=96;
  for(var sc=1.25*FS; sc>=0.95; sc-=0.05){
    var W=Math.max(360,Math.round(cw/sc)); html=mt5EntryMapBuild(ctx,W);
    var m=html.match(/viewBox="0 0 \d+ (\d+)"/); if(!m) return html;
    if(+m[1]*(cw/W)<=ch-legendH) return html;
  }
  return html;
}

// แท่งแนวตั้งเรียงตามค่า (ใช้ร่วมกันระหว่าง P&L รายไม้ และ อายุไม้) · items: {v, color, tip}
function mt5xCols(items, o){
  var n=items.length, W=760, H=o.h||210, padL=48, padR=10, padT=20, padB=20;
  var vs=items.map(function(i){return i.v;});
  var lo=Math.min(0,Math.min.apply(null,vs)), hi=Math.max(0,Math.max.apply(null,vs));
  if(hi===lo) hi=lo+1;
  var pad=(hi-lo)*0.12; if(hi>0) hi+=pad; if(lo<0) lo-=pad;
  var y=function(v){ return padT+(H-padT-padB)*(1-(v-lo)/(hi-lo)); };
  var step=(W-padL-padR)/n, bw=Math.max(3,Math.min(26,step*0.74)), y0=y(0), g='', b='';
  for(var k=0;k<=4;k++){ var tv=lo+(hi-lo)*k/4; g+='<line x1="'+padL+'" y1="'+y(tv).toFixed(1)+'" x2="'+(W-padR)+'" y2="'+y(tv).toFixed(1)+'" stroke="#182236"/>'+'<text x="'+(padL-6)+'" y="'+(y(tv)+3.5).toFixed(1)+'" text-anchor="end" fill="#5f6b82" font-size="9.5">'+o.fmt(tv)+'</text>'; }
  if(lo<0) g+='<line x1="'+padL+'" y1="'+y0.toFixed(1)+'" x2="'+(W-padR)+'" y2="'+y0.toFixed(1)+'" stroke="#475569" stroke-dasharray="4 3"/>';
  var iMax=0, iMin=0; items.forEach(function(it,i){ if(it.v>items[iMax].v) iMax=i; if(it.v<items[iMin].v) iMin=i; });
  items.forEach(function(it,i){
    var bx=padL+i*step+(step-bw)/2, by=it.v>=0?y(it.v):y0, bh=Math.max(1,Math.abs(y(it.v)-y0));
    b+='<rect x="'+bx.toFixed(1)+'" y="'+by.toFixed(1)+'" width="'+bw.toFixed(1)+'" height="'+bh.toFixed(1)+'" rx="2" fill="'+it.color+'" fill-opacity=".9"><title>'+mt5Esc(it.tip)+'</title></rect>';
  });
  var lab=function(i,above){ var it=items[i], bx=padL+i*step+step/2; return '<text x="'+bx.toFixed(1)+'" y="'+(above?y(it.v)-4:y(it.v)+11).toFixed(1)+'" text-anchor="middle" fill="#cbd5e1" font-size="10" font-weight="700">'+o.fmt(it.v)+'</text>'; };
  if(n>1){ b+=lab(iMax,true); if(items[iMin].v<0) b+=lab(iMin,false); }
  return '<svg viewBox="0 0 '+W+' '+H+'" style="width:100%;height:auto" xmlns="http://www.w3.org/2000/svg">'+g+b+'</svg>';
}
function mt5xAllPositions(ctx){
  var rows=[];
  (ctx.accs||[]).forEach(function(a){ (a.positions||[]).forEach(function(p){
    var t=Date.parse(p.opened_at||'');
    rows.push({acc:mt5AccLabel(a), buy:(p.side||'').toLowerCase()==='buy', lot:p.volume||0, open:p.price_open||0, pl:(p.profit||0)+(p.swap||0), age:isNaN(t)?null:Date.now()-t});
  }); });
  return rows;
}
function mt5xTip(r){ return r.acc+' - '+(r.buy?'BUY':'SELL')+' '+mt5Num(r.lot,2)+' lot @ '+mt5Num(r.open,3)+' - P&L '+mt5Signed(r.pl,2)+(r.age!=null?' - อายุ '+mt5xAge(r.age):''); }

// Position P&L Bar: กำไร/ขาดทุนของแต่ละไม้ เรียงมากไปน้อย (หาไม้ที่แบก/ลากพอร์ต)
function mt5wPnlBars(ctx){
  var rows=mt5xAllPositions(ctx);
  if(!rows.length) return '<div class="mt5-mini">ไม่มีไม้เปิด</div>';
  rows.sort(function(a,b){ return b.pl-a.pl; });
  var win=rows.filter(function(r){return r.pl>0;}), lose=rows.filter(function(r){return r.pl<0;});
  var sum=function(a){ return a.reduce(function(s,r){return s+r.pl;},0); };
  var svg=mt5xCols(rows.map(function(r){ return {v:r.pl,color:r.pl>=0?'#34d399':'#f87171',tip:mt5xTip(r)}; }), {fmt:function(v){ return mt5Num(v,0); }});
  return svg+'<div class="mt5-lgd"><span style="color:#34d399">กำไร '+win.length+' ไม้ ('+mt5Signed(sum(win),2)+')</span><span style="color:#f87171">ขาดทุน '+lose.length+' ไม้ ('+mt5Signed(sum(lose),2)+')</span><span>รวม '+mt5Signed(sum(rows),2)+' USD - ชี้ที่แท่งเพื่อดูรายละเอียดไม้</span></div>';
}

// Position Age Bar: ไม้แต่ละตัวถือมานานแค่ไหน (สี = กำไร/ขาดทุน → เห็นไม้เก่าที่ยังติดลบ)
function mt5wAgeBars(ctx){
  var rows=mt5xAllPositions(ctx).filter(function(r){return r.age!=null;});
  if(!rows.length) return '<div class="mt5-mini">ไม่มีข้อมูลเวลาเปิดไม้</div>';
  rows.sort(function(a,b){ return b.age-a.age; });
  var days=rows[0].age/864e5>=2, unit=days?864e5:36e5;
  var svg=mt5xCols(rows.map(function(r){ return {v:r.age/unit,color:r.pl>=0?'#34d399':'#f87171',tip:mt5xTip(r)}; }), {fmt:function(v){ return mt5Num(v,v<10?1:0)+(days?' วัน':' ชม.'); }});
  return svg+'<div class="mt5-lgd"><span>เรียงจากไม้เก่าสุด - เขียว = กำไร, แดง = ขาดทุน - เก่าสุด '+mt5xAge(rows[0].age)+'</span></div>';
}

// BUY vs SELL Exposure: SELL ซ้าย (แดง) / BUY ขวา (น้ำเงิน) ตามธรรมเนียม MT5 · แถวสุดท้าย = รวม
function mt5wExpBar(ctx){
  var accs=ctx.accs||[], rows=[], TB=0, TS=0;
  accs.forEach(function(a){
    var vb=0, vs=0; (a.positions||[]).forEach(function(p){ if((p.side||'').toLowerCase()==='buy') vb+=p.volume||0; else vs+=p.volume||0; });
    rows.push({label:mt5AccLabel(a),vb:vb,vs:vs}); TB+=vb; TS+=vs;
  });
  if(!TB&&!TS) return '<div class="mt5-mini">ไม่มีไม้เปิด</div>';
  rows.push({label:'รวม',vb:TB,vs:TS,total:true});
  var mx=Math.max.apply(null,rows.map(function(r){return Math.max(r.vb,r.vs);}))||1;
  var W=400, labelW=74, rowH=32, top=22, H=top+rows.length*rowH+4, cx=labelW+(W-labelW)/2, half=(W-labelW)/2-42, s='';
  s+='<text x="'+(cx-8)+'" y="12" text-anchor="end" fill="#f87171" font-size="10" font-weight="700">SELL</text><text x="'+(cx+8)+'" y="12" fill="#3b82f6" font-size="10" font-weight="700">BUY</text>';
  s+='<line x1="'+cx+'" y1="16" x2="'+cx+'" y2="'+(H-2)+'" stroke="#475569"/>';
  rows.forEach(function(r,i){
    var yy=top+i*rowH+6, bh=16, wb=r.vb/mx*half, ws=r.vs/mx*half;
    if(r.total) s+='<line x1="8" y1="'+(yy-5)+'" x2="'+(W-8)+'" y2="'+(yy-5)+'" stroke="#1c2740"/>';
    s+='<text x="'+(labelW-8)+'" y="'+(yy+bh/2+4)+'" text-anchor="end" fill="'+(r.total?'#e2e8f0':'#8b98ad')+'" font-size="11" '+(r.total?'font-weight="700"':'')+'>'+mt5Esc(r.label)+'</text>';
    if(wb>0.5) s+='<rect x="'+cx+'" y="'+yy+'" width="'+wb.toFixed(1)+'" height="'+bh+'" rx="3" fill="#3b82f6"><title>BUY '+mt5Num(r.vb,2)+' lot</title></rect>';
    if(ws>0.5) s+='<rect x="'+(cx-ws).toFixed(1)+'" y="'+yy+'" width="'+ws.toFixed(1)+'" height="'+bh+'" rx="3" fill="#f87171"><title>SELL '+mt5Num(r.vs,2)+' lot</title></rect>';
    s+='<text x="'+(cx+wb+5).toFixed(1)+'" y="'+(yy+bh/2+4)+'" fill="'+(r.vb?'#cbd5e1':'#5f6b82')+'" font-size="10.5">'+mt5Num(r.vb,2)+'</text>';
    s+='<text x="'+(cx-ws-5).toFixed(1)+'" y="'+(yy+bh/2+4)+'" text-anchor="end" fill="'+(r.vs?'#cbd5e1':'#5f6b82')+'" font-size="10.5">'+mt5Num(r.vs,2)+'</text>';
  });
  var net=TB-TS;
  return '<svg viewBox="0 0 '+W+' '+H+'" style="width:100%;height:auto" xmlns="http://www.w3.org/2000/svg">'+s+'</svg>'
    +'<div class="mt5-lgd"><span>Net Exposure <b style="color:'+(Math.abs(net)<1e-9?'#8b98ad':(net>0?'#3b82f6':'#f87171'))+'">'+(Math.abs(net)<1e-9?'0.00 (ล็อก)':mt5Signed(net,2)+' lot '+(net>0?'BUY':'SELL'))+'</b></span></div>';
}

// ─────────────── picker ───────────────
function mt5PickerHTML(){
  return `<div class="mt5-modal" id="mt5Modal"><div class="mt5-modal-in">
    <div class="mt5-modal-h"><h3>เลือกกราฟที่จะแสดง</h3><button class="mt5-mx" data-close="1">×</button></div>
    <div class="mt5-gallery">${MT5_WIDGETS.map(w=>{ const on=mt5State.widgets.includes(w.id); return `<button class="mt5-gcard ${on?"on":""}" data-tog="${w.id}"><div class="mt5-gi">${w.icon}</div><div class="mt5-gt">${mt5Esc(w.title)}</div><div class="mt5-gd">${mt5Esc(w.desc)}</div><div class="mt5-gadd">${on?"✓ กำลังแสดง":"+ เพิ่ม"}</div></button>`; }).join("")}</div>
  </div></div>`;
}

// ─────────────── main render ───────────────
function mt5BuildStructure(){
  const panel=getEl("mt5Panel");
  panel.innerHTML=`<div class="mt5-head"><h2>💹 ห้องควบคุมบัญชี MT5</h2><div class="mt5-status" id="mt5Status"></div></div><div id="mt5Body"></div><div id="mt5PickerHost"></div>`;
  panel.onclick=(ev)=>{ const t=ev.target.closest("[data-rm],[data-tog],[data-close],[data-add],[data-eqr],[data-col],[data-fs],[data-tra],[data-trs]"); if(!t)return;
    /* คลิกจริงทำให้ปุ่มได้โฟกัส → renderMT5 ข้ามการรีเรนเดอร์การ์ดที่มีโฟกัส (กัน input หลุด) → กดแล้วหน้าไม่เปลี่ยน · เอาโฟกัสออกก่อน */
    if(t.tagName==="BUTTON"&&document.activeElement===t)t.blur();
    if(t.dataset.fs!=null){ mt5SetFs(mt5FsLevel()+(+t.dataset.fs)); return; }
    if(t.dataset.col!=null){ const cid=t.dataset.col; if(!mt5State.collapsed)mt5State.collapsed={}; const nowCol=!mt5State.collapsed[cid]; mt5State.collapsed[cid]=nowCol; mt5SaveCollapsed(); const card=t.closest(".mt5-w"); if(card)card.classList.toggle("mt5-collapsed",nowCol); t.textContent=nowCol?"＋":"－";
      const w=MT5_WIDGETS.find(x=>x.id===cid), el=getEl("mt5wb_"+cid);
      if(w&&el){ const cx={accs:(mt5State.data&&mt5State.data.accounts)||[], t:(mt5State.data&&mt5State.data.totals)||{}, cat:(typeof MT5_CAT!=="undefined"?MT5_CAT:null)}; try{ el.innerHTML=(nowCol&&w.sum)?w.sum(cx):w.render(cx); }catch(e){} }
      return; }
    if(t.dataset.add!=null){ mt5State.picker=true; getEl("mt5PickerHost").innerHTML=mt5PickerHTML(); return; }
    if(t.dataset.close!=null || t.id==="mt5Modal"){ mt5State.picker=false; getEl("mt5PickerHost").innerHTML=""; return; }
    if(t.dataset.eqr){ mt5State.eqRange=t.dataset.eqr; renderMT5(); return; }
    if(t.dataset.tra!=null){ mt5State.trAcc=t.dataset.tra; renderMT5(); return; }
    if(t.dataset.trs!=null){ const k=t.dataset.trs, s=mt5State.trSort, c=MT5_TR_COLS.find(x=>x.k===k);
      if(!c){ mt5State.trSort=null; } else mt5State.trSort=(s&&s.k===k)?{k:k,d:-s.d}:{k:k,d:(c.first==="asc"?1:-1)};
      renderMT5(); return; }
    if(t.dataset.rm){ mt5State.widgets=mt5State.widgets.filter(x=>x!==t.dataset.rm); mt5SaveWidgets(); renderMT5(); return; }
    if(t.dataset.tog){ const id=t.dataset.tog; if(mt5State.widgets.includes(id))mt5State.widgets=mt5State.widgets.filter(x=>x!==id); else{ const order=MT5_WIDGETS.map(w=>w.id); mt5State.widgets=order.filter(x=>mt5State.widgets.includes(x)||x===id); } mt5SaveWidgets(); getEl("mt5PickerHost").innerHTML=mt5PickerHTML(); renderMT5(); return; } };
  // ── ลากย้าย/จัดเรียง widget (drag & drop) — ผูกที่ panel ครั้งเดียว ──
  panel.addEventListener("dragstart",(e)=>{ const card=e.target.closest(".mt5-w"); if(!card)return;
    if(e.target.closest("input,button,select,textarea,a,label")){ e.preventDefault(); return; }  // คลิกที่ช่องกรอก/ปุ่ม = ไม่ลากการ์ด
    mt5DragId=card.dataset.wid; try{ e.dataTransfer.effectAllowed="move"; e.dataTransfer.setData("text/plain",mt5DragId); }catch(_){}
    card.classList.add("mt5-dragging"); });
  panel.addEventListener("dragover",(e)=>{ if(!mt5DragId)return; const card=e.target.closest(".mt5-w"); if(!card)return; e.preventDefault(); try{ e.dataTransfer.dropEffect="move"; }catch(_){}
    document.querySelectorAll(".mt5-w.mt5-drop").forEach(x=>{ if(x!==card)x.classList.remove("mt5-drop"); }); if(card.dataset.wid!==mt5DragId)card.classList.add("mt5-drop"); });
  panel.addEventListener("drop",(e)=>{ if(!mt5DragId)return; const card=e.target.closest(".mt5-w"); if(!card)return; e.preventDefault(); mt5ReorderWidget(mt5DragId,card.dataset.wid); mt5DragId=null; });
  panel.addEventListener("dragend",()=>{ document.querySelectorAll(".mt5-w.mt5-dragging,.mt5-w.mt5-drop").forEach(x=>x.classList.remove("mt5-dragging","mt5-drop")); mt5DragId=null; });
  mt5State.built=true;
}
var mt5DragId=null;
function mt5ReorderWidget(fromId,toId){
  if(!fromId||fromId===toId)return;
  var arr=mt5State.widgets.slice(); var fi=arr.indexOf(fromId); if(fi<0)return;
  arr.splice(fi,1);
  var ti=arr.indexOf(toId); if(ti<0)arr.push(fromId); else arr.splice(ti,0,fromId);
  mt5State.widgets=arr; mt5SaveWidgets(); renderMT5();
}
function mt5KpisHTML(t,todayPL,ddPct){
  const worstBar=mt5MlColor(t.worst_margin_level)==="var(--up)"?"#34d399":mt5MlColor(t.worst_margin_level)==="var(--mean)"?"#facc15":"#f87171";
  // Avg Entry (ถ่วงน้ำหนักด้วย lot) และ Net Exposure (BUY - SELL) ของทุกบัญชีรวมกัน
  var kVb=0,kVs=0,kSx=0;
  ((mt5State.data&&mt5State.data.accounts)||[]).forEach(function(a){ (a.positions||[]).forEach(function(p){ var v=p.volume||0; if((p.side||"").toLowerCase()==="buy")kVb+=v; else kVs+=v; kSx+=v*(p.price_open||0); }); });
  var kAvg=(kVb+kVs)?kSx/(kVb+kVs):null, kNet=kVb-kVs;
  var kNetTxt=(kVb+kVs)===0?"—":(Math.abs(kNet)<1e-9?"0.00 (ล็อก)":mt5Signed(kNet,2)+" "+(kNet>0?"BUY":"SELL"));
  return `<div class="mt5-kpis">
    <div class="mt5-kpi hero" style="--bar:#facc15">${fxSparkHTML()}<div class="k">Equity รวม</div><div class="v big">${mt5Num(t.equity)}</div><div class="sub ${mt5PlClass(t.profit)}">ลอยตัว ${mt5Signed(t.profit)} (${mt5Signed(ddPct,2)}%)</div></div>
    <div class="mt5-kpi" style="--bar:#3987e5"><div class="k">Balance รวม</div><div class="v mid">${mt5Num(t.balance)}</div></div>
    <div class="mt5-kpi" style="--bar:${(t.profit||0)>=0?"#34d399":"#f87171"}"><div class="k">กำไร/ขาดทุนรวม</div><div class="v mid ${mt5PlClass(t.profit)}">${t.profit!=null?mt5Signed(t.profit):"—"}</div><div class="sub" style="font-size:10px;color:var(--muted)">${t.balance?mt5Signed((t.profit||0)/t.balance*100,1)+"% ของ balance":""}${todayPL!=null?" · วันนี้ "+mt5Signed(todayPL,0):""}</div></div>
    <div class="mt5-kpi" style="--bar:#facc15"><div class="k">Margin ใช้</div><div class="v mid">${mt5Num(t.margin)}</div></div>
    <div class="mt5-kpi" style="--bar:#1baf7a"><div class="k">Free Margin</div><div class="v mid">${mt5Num(t.equity-t.margin)}</div></div>
    <div class="mt5-kpi" style="--bar:${worstBar}"><div class="k">Mgn Lv ต่ำสุด</div><div class="v mid" style="color:${mt5MlColor(t.worst_margin_level)}">${t.worst_margin_level!=null?mt5Num(t.worst_margin_level,0)+"%":"—"}</div></div>
    <div class="mt5-kpi" style="--bar:#818cf8"><div class="k">Lots · ไม้</div><div class="v mid">${mt5Num(t.lots)} · ${t.positions||0}</div></div>
    <div class="mt5-kpi" style="--bar:#facc15"><div class="k">Avg Entry รวม</div><div class="v mid">${kAvg!=null?mt5Num(kAvg,3):"—"}</div></div>
    <div class="mt5-kpi" style="--bar:${Math.abs(kNet)<1e-9?"#8b98ad":(kNet>0?"#3b82f6":"#f87171")}"><div class="k">Net Exposure</div><div class="v mid" style="color:${Math.abs(kNet)<1e-9?"var(--muted)":(kNet>0?"#3b82f6":"#f87171")}">${kNetTxt}</div></div>
    <div class="mt5-kpi" style="--bar:#3987e5"><div class="k">บัญชีสด</div><div class="v mid">${t.accounts_live||0}/${t.accounts_total||0}</div></div>
  </div>`;
}
// รีเรนเดอร์การ์ดทุก 2 วิ แทนที่ element ตาราง (.mt5-tablewrap) ใหม่ → ตำแหน่งเลื่อนในตารางเด้งกลับไปบนสุด
// จำตำแหน่งเลื่อนของการ์ดและของตารางข้างในไว้ก่อน แล้วคืนหลังเรนเดอร์ (จับคู่ตามลำดับ)
function mt5SaveScroll(el){ return {t:el.scrollTop,l:el.scrollLeft,w:Array.prototype.map.call(el.querySelectorAll(".mt5-tablewrap"),function(x){return [x.scrollTop,x.scrollLeft];})}; }
function mt5RestoreScroll(el,s){ if(!s)return; if(s.t)el.scrollTop=s.t; if(s.l)el.scrollLeft=s.l;
  var ws=el.querySelectorAll(".mt5-tablewrap"); s.w.forEach(function(p,i){ var x=ws[i]; if(x&&(p[0]||p[1])){ x.scrollTop=p[0]; x.scrollLeft=p[1]; } }); }
function renderMT5(){
  const panel=getEl("mt5Panel"); if(!panel)return;
  mt5LoadCollapsed(); mt5ApplyFs();
  if(!mt5State.built)mt5BuildStructure();
  const d=mt5State.data, accs=(d&&d.accounts)||[]; const agoS=mt5State.lastOk?Math.round((Date.now()-mt5State.lastOk)/1000):null;
  const statusEl=getEl("mt5Status"); if(statusEl)statusEl.innerHTML=(mt5State.error?`<span class="off">● ต่อ backend ไม่ได้</span>`:(agoS!=null?`<span class="on">● สด · อัปเดต ${agoS} วิที่แล้ว</span>`:`<span>—</span>`))+`<br>ปลายทาง <code>${mt5Esc(MT5_STATE_URL)}</code> · ทุก 2 วิ`;
  const body=getEl("mt5Body"); if(!body)return;
  if(!accs.length){ body.innerHTML=`<div class="mt5-empty">${mt5State.error?`⚠️ ต่อ backend ไม่ได้<br><span class="cMuted">${mt5Esc(mt5State.error)}</span>`:`⏳ ยังไม่มีข้อมูลบัญชี — รอ reader/EA ส่งเข้ามา`}</div>`; mt5State.bodySig=null; return; }

  const t=d.totals||{}; const ctx={accs,t,cat:MT5_CAT};
  let todayPL=null; if(mt5State.hist.length){ const t0=new Date(); t0.setHours(0,0,0,0); const first=mt5State.hist.find(p=>p.t>=t0.getTime()); if(first&&t.equity!=null)todayPL=t.equity-first.eq; }
  const ddPct=(t.balance>0)?(t.profit/t.balance*100):0; let allBuy=true,anyPos=false; accs.forEach(a=>(a.positions||[]).forEach(p=>{anyPos=true;if((p.side||"").toLowerCase()!=="buy")allBuy=false;}));

  // สร้างโครง (KPI shell + toolbar + grid shell) เฉพาะตอน widget/บัญชีเปลี่ยน — กัน flicker/ปุ่มหาย
  const sig=mt5State.widgets.join(",")+"|"+accs.length+"|"+(anyPos&&allBuy?1:0);
  if(mt5State.bodySig!==sig){
    const shells=mt5State.widgets.map(id=>{ const w=MT5_WIDGETS.find(x=>x.id===id); if(!w)return "";
      const _col=!!(mt5State.collapsed&&mt5State.collapsed[w.id]);
      return `<div class="mt5-w ${w.span3?"span3":(w.span2?"span2":"")}${_col?" mt5-collapsed":""}" draggable="true" data-wid="${w.id}"><div class="mt5-wh"><span class="mt5-drag" title="ลากเพื่อย้าย">⠿</span><h4>${w.icon} ${mt5Esc(w.title)}</h4><button class="mt5-wc" data-col="${w.id}" title="ย่อ/ขยาย">${_col?"＋":"－"}</button><button class="mt5-wx" data-rm="${w.id}" title="เอาออก">×</button></div>${w.cap?`<div class="mt5-wcap">${mt5Esc(w.cap)}</div>`:""}<div class="mt5-keys" id="mt5wk_${w.id}"></div><div class="mt5-wb" id="mt5wb_${w.id}"></div></div>`; }).join("");
    body.innerHTML=`<div id="mt5Kpis"></div><div id="mt5Warn"></div><div class="mt5-tools"><div style="font-size:12px;color:var(--muted)">แสดง <b style="color:var(--text)">${mt5State.widgets.length}</b> กราฟ</div>${mt5FsHTML()}<button class="mt5-add" data-add="1">＋ เพิ่ม/จัดการกราฟ</button></div><div class="mt5-grid">${shells}</div>`;
    mt5State.bodySig=sig;
  }
  getEl("mt5Kpis").innerHTML=mt5KpisHTML(t,todayPL,ddPct);
  fxNums(getEl("mt5Kpis"),".mt5-kpi .v","kpi");
  getEl("mt5Warn").innerHTML=((anyPos&&allBuy)?`<div class="mt5-warn">⚠️ ทุกไม้ที่เปิดอยู่เป็น <b>BUY</b> ทั้งหมด — ทุกบัญชีไปทิศเดียวกัน ไม่ใช่การกระจายความเสี่ยง ถ้าราคาก๊าซลงจะขาดทุนพร้อมกันทุกบัญชี</div>`:"")+rollBannerHTML(accs);
  mt5State.widgets.forEach(id=>{ const w=MT5_WIDGETS.find(x=>x.id===id); const el=getEl("mt5wb_"+id); if(!w||!el)return; { const kel=getEl("mt5wk_"+id); if(kel){ try{ kel.innerHTML=w.key?mt5KeyRow(w.key(ctx)):""; }catch(e){ kel.innerHTML=""; } fxNums(kel,".mt5-key .v","wk"+id); } } if(el.contains(document.activeElement))return; /* ไม่รีเรนเดอร์ widget ที่ผู้ใช้กำลังพิมพ์อยู่ (กัน input หลุดโฟกัส) */ const _col=mt5State.collapsed&&mt5State.collapsed[id]; const _sv=mt5SaveScroll(el); try{el.innerHTML=(_col&&w.sum)?w.sum(ctx):w.render(ctx);}catch(e){el.innerHTML=`<div class="mt5-mini">เรนเดอร์ไม่ได้</div>`;} mt5RestoreScroll(el,_sv); });
  if(mt5State.widgets.includes("equity"))mt5BindEquityHover();
}


// ═══════════════ BRIDGE WATER (โหวตถ่วงน้ำหนักตามความน่าเชื่อถือ · ล็อกอินด้วยอีเมล · เชิญ/ประกาศผลทางอีเมล) ═══════════════
// draft 3: เกณฑ์ตัดสิน+วันตรวจผล · ผู้รับผิดชอบล้มมติ · คนค้านบังคับ (pre-mortem) · Issue Log · สรุปผลนำร่อง
// ข้อมูลอยู่ที่ backend (mt5-control /api/bw/*) ผ่าน same-origin proxy → /api/mt5/bw/* — ไม่เก็บอะไรในเบราว์เซอร์นอกจากคุกกี้ session
const BW_API="/api/mt5/bw";
const bwS={view:"loading",st:null,sig:"",notice:null,focus:null,msg:"",busy:false,timer:null,help:false};
const bwEsc=s=>String(s==null?"":s).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;","\"":"&quot;","'":"&#39;"}[c]));
const bwPct=x=>Math.round((x||0)*100)+"%";
const bwDate=ts=>ts?new Date(ts*1000).toLocaleDateString("th-TH",{day:"numeric",month:"short",year:"2-digit"}):"";
const BW_STAGES=["ร่าง","เปิดโหวต","ประกาศผล","บันทึกผลจริง"];
const BW_STAGE_IDX={draft:0,open:1,closed:2,resolved:3};

async function bwApi(path,method,body){
  const r=await fetch(BW_API+path,{method:method||"GET",headers:{"X-BW":"1","Content-Type":"application/json"},body:body?JSON.stringify(body):undefined,cache:"no-store"});
  let j=null; try{ j=await r.json(); }catch{}
  if(!r.ok){ const e=new Error((j&&(typeof j.detail==="string"?j.detail:(j.detail&&j.detail[0]&&j.detail[0].msg)))||("HTTP "+r.status)); e.status=r.status; throw e; }
  return j;
}

function bwInit(){
  bwInjectStyle(); bwInjectDom();
  if(location.hash==="#bw-help"){ bwS.help=true; setTimeout(bwOpenTab,0); }
  const m=/#bw-login=([\w-]+)(?:&d=(\d+))?/.exec(location.hash);
  if(m){
    try{ history.replaceState(null,"",location.pathname+location.search); }catch{}
    bwS.view="redeeming"; bwS.focus=m[2]?+m[2]:null;
    bwApi("/auth/redeem","POST",{token:m[1]}).then(()=>{ bwOpenTab(); return bwRefresh(); })
      .catch(e=>{ bwS.view="login"; bwS.msg="⚠ "+e.message; bwOpenTab(); bwRender(); });
  } else bwRefresh();
  if(!bwS.timer) bwS.timer=setInterval(()=>{ if(state.system==="bw"&&bwS.view==="app"&&!document.hidden)bwRefresh(true); },8000);
}
function bwOpenTab(){ const b=document.querySelector('#systemTabs [data-sys="bw"]'); if(b)b.click(); }

async function bwRefresh(quiet){
  try{
    const st=await bwApi("/state");
    const sig=JSON.stringify(st);
    bwS.st=st; if(bwS.view!=="app"||sig!==bwS.sig){ bwS.view="app"; bwS.sig=sig; if(state.system==="bw")bwRender(); }
  }catch(e){
    if(e.status===401){ if(bwS.view!=="login"){ bwS.view="login"; if(state.system==="bw")bwRender(); } }
    else if(!quiet){ bwS.view="error"; bwS.msg=e.message; if(state.system==="bw")bwRender(); }
  }
}

function bwInjectStyle(){
  if(getEl("bw-style"))return;
  const st=document.createElement("style"); st.id="bw-style";
  st.textContent=`
  #bwPanel{padding:12px 14px;}
  .bw-top{display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin-bottom:10px;}
  .bw-top b{font-size:14px;} .bw-top .sp{margin-left:auto;}
  .bw-note{font-size:11.5px;color:var(--muted);line-height:1.5;}
  .bw-grid{display:grid;grid-template-columns:minmax(0,1.55fr) minmax(0,1fr);gap:10px;align-items:start;}
  @media(max-width:900px){.bw-grid{grid-template-columns:minmax(0,1fr);}}
  .bw-card{background:var(--panel-2);border:1px solid var(--border);border-radius:10px;margin-bottom:10px;overflow:hidden;}
  .bw-card>h3{margin:0;padding:8px 12px;font-size:13px;border-bottom:1px solid var(--border);display:flex;justify-content:space-between;gap:8px;align-items:center;}
  .bw-card>h3 small{color:var(--muted);font-weight:400;font-size:11px;}
  .bw-body{padding:10px 12px;}
  .bw-form{display:grid;gap:6px;}
  .bw-form input,.bw-form textarea,.bw-form select{background:var(--panel);color:var(--text);border:1px solid var(--border);border-radius:7px;padding:6px 9px;font:inherit;font-size:12.5px;width:100%;}
  .bw-form input[type=checkbox]{width:auto;}
  .bw-form textarea{min-height:46px;resize:vertical;}
  .bw-form label{font-size:11.5px;color:var(--muted);display:flex;gap:6px;align-items:center;}
  .bw-row{display:flex;gap:6px;flex-wrap:wrap;} .bw-row>*{flex:1 1 110px;}
  .bw-btn{background:var(--panel);color:var(--text);border:1px solid var(--border);border-radius:7px;padding:6px 11px;font:inherit;font-size:12px;cursor:pointer;}
  .bw-btn:hover{border-color:var(--aqua);} .bw-btn:disabled{opacity:.45;cursor:not-allowed;}
  .bw-btn.pri{background:#0e3a44;border-color:var(--aqua);color:#a5f3fc;font-weight:600;}
  .bw-btn.sm{padding:2px 7px;font-size:11px;flex:0 0 auto;}
  .bw-chip{display:inline-block;padding:1px 8px;border-radius:999px;font-size:11px;border:1px solid var(--border);color:var(--muted);white-space:nowrap;}
  .bw-chip.ok{color:var(--up);border-color:#14532d;background:#0b2a1e;} .bw-chip.warn{color:var(--mean);border-color:#5a4416;background:#2a2110;} .bw-chip.dn{color:var(--dn);border-color:#5b1f1f;background:#2a1212;}
  .bw-dec{padding:10px 12px;border-bottom:1px solid var(--border);} .bw-dec:last-child{border-bottom:0;}
  .bw-dec.focus{outline:2px solid var(--aqua);outline-offset:-2px;}
  .bw-dec h4{margin:0;font-size:13.5px;} .bw-why{font-size:12px;color:#b6c0d1;margin:3px 0 0;white-space:pre-wrap;}
  .bw-meta{font-size:11.5px;color:var(--muted);margin-top:3px;line-height:1.6;} .bw-meta b{color:#b6c0d1;font-weight:500;}
  .bw-steps{display:flex;gap:4px;margin:6px 0 2px;flex-wrap:wrap;}
  .bw-steps span{font-size:10.5px;padding:1px 8px;border-radius:999px;border:1px solid var(--border);color:var(--muted);}
  .bw-steps span.done{color:var(--up);border-color:#14532d;} .bw-steps span.cur{color:#a5f3fc;border-color:var(--aqua);background:#0e3a44;font-weight:600;}
  .bw-ann{margin-top:8px;border:1px solid #14532d;background:#0b1f1a;border-radius:9px;padding:8px 10px;}
  .bw-ann.fail{border-color:#5a4416;background:#1d170a;}
  .bw-ann h5{margin:0 0 4px;font-size:12.5px;}
  .bw-sub{margin-top:6px;padding:6px 9px;border-radius:8px;border:1px solid var(--border);background:var(--panel);font-size:12px;white-space:pre-wrap;}
  .bw-sub.pm{border-color:#5a4416;} .bw-sub.ov{border-color:var(--aqua);}
  .bw-bar{height:8px;border-radius:99px;background:#3a2f12;overflow:hidden;} .bw-bar i{display:block;height:100%;background:var(--up);}
  .bw-brow{display:grid;grid-template-columns:78px minmax(0,1fr) 84px;gap:8px;align-items:center;font-size:11.5px;margin-top:5px;}
  .bw-vote{font-size:12px;padding:4px 0;border-top:1px dashed var(--border);display:flex;gap:6px;flex-wrap:wrap;align-items:flex-start;}
  .bw-vote .t{flex:1 1 180px;color:#b6c0d1;white-space:pre-wrap;}
  .bw-tbl{width:100%;border-collapse:collapse;font-size:12px;} .bw-tbl th{text-align:left;color:var(--muted);font-weight:500;font-size:10.5px;padding:5px 8px;border-bottom:1px solid var(--border);}
  .bw-tbl td{padding:5px 8px;border-bottom:1px solid var(--border);vertical-align:top;} .bw-tbl .r{text-align:right;font-family:var(--fx-num);} .bw-tbl tr:last-child td{border-bottom:0;}
  .bw-issue{padding:8px 12px;border-bottom:1px solid var(--border);font-size:12px;} .bw-issue:last-child{border-bottom:0;}
  .bw-sum{display:grid;gap:5px;font-size:12px;} .bw-sum div{display:flex;justify-content:space-between;gap:10px;} .bw-sum span:first-child{color:var(--muted);}
  .bw-help{max-width:760px;margin:0 auto;} .bw-help h2{font-size:16px;margin:0 0 4px;} .bw-help h3{font-size:13.5px;margin:0;padding:8px 12px;border-bottom:1px solid var(--border);}
  .bw-help p,.bw-help li{font-size:12.8px;line-height:1.7;margin:4px 0;} .bw-help ol,.bw-help ul{margin:4px 0;padding-left:20px;} .bw-help .bw-card{margin-bottom:10px;} .bw-help .bw-body{padding:8px 14px;}
  .bw-help table{width:100%;border-collapse:collapse;font-size:12.5px;margin:6px 0;} .bw-help th,.bw-help td{border:1px solid var(--border);padding:4px 8px;text-align:left;} .bw-help th{color:var(--muted);font-weight:500;}
  .bw-help code.k{background:var(--panel);padding:1px 6px;border-radius:5px;font-size:12px;} .bw-help .link{word-break:break-all;user-select:all;}
  .bw-login{max-width:420px;margin:30px auto;} .bw-empty{padding:18px 12px;text-align:center;color:var(--muted);font-size:12.5px;}
  .bw-notice{background:#0e2a35;border:1px solid var(--aqua);border-radius:9px;padding:8px 12px;margin-bottom:10px;font-size:12px;line-height:1.55;}
  .bw-notice.warn{border-color:#5a4416;background:#2a2110;color:#fcd34d;}
  .bw-notice code{display:block;word-break:break-all;background:var(--panel);padding:4px 6px;border-radius:6px;margin:3px 0;font-size:11px;user-select:all;}`;
  document.head.appendChild(st);
}
function bwInjectDom(){
  const tabs=getEl("systemTabs");
  if(tabs&&!tabs.querySelector('[data-sys="bw"]')){
    const b=document.createElement("button"); b.className="tab"; b.dataset.sys="bw"; b.textContent="🗳️ Bridge Water";
    b.addEventListener("click",()=>{ document.querySelectorAll("#systemTabs .tab").forEach(x=>x.classList.remove("active")); b.classList.add("active"); state.system="bw"; renderAll(); });
    tabs.appendChild(b);
  }
  const stack=document.querySelector(".stack");
  if(stack&&!getEl("bwPanel")){
    const sec=document.createElement("section"); sec.className="panel collapsed"; sec.id="bwPanel";
    sec.addEventListener("click",bwClick);
    sec.addEventListener("keydown",e=>{ if(e.key==="Enter"&&e.target.id==="bwEmail"){ e.preventDefault(); BW_ACTS.requestLink(); } });
    stack.appendChild(sec);
  }
}

// ─── การกระทำ ───
const bwVal=id=>{ const e=getEl(id); return e?e.value.trim():""; };
const bwCard=el=>el.closest("[data-card]");
async function bwDo(fn,after){
  if(bwS.busy)return; bwS.busy=true;
  try{ const r=await fn(); if(after)after(r); await bwRefresh(); }
  catch(e){ if(e.status===401){ bwS.view="login"; } else alert(e.message); }
  finally{ bwS.busy=false; bwRender(); }
}
function bwDeliveryNotice(title,list){
  const fail=list.filter(x=>!x.sent), ok=list.length-fail.length;
  let h=`<b>${bwEsc(title)}</b> — ส่งอีเมลสำเร็จ ${ok}/${list.length}`;
  if(fail.length){
    h+=`<div class="bw-note" style="color:#fcd34d">ส่งอีเมลไม่ได้${fail[0].error?` (${bwEsc(fail[0].error)})`:""} — ก๊อปลิงก์ส่วนตัวของแต่ละคนไปส่งเองได้ (LINE ฯลฯ) ลิงก์ใช้ได้ครั้งเดียว:</div>`+
      fail.map(x=>x.link?`<div>${bwEsc(x.name)}<code>${bwEsc(x.link)}</code></div>`:"").join("");
  }
  bwS.notice=h+`<div style="margin-top:4px"><button class="bw-btn sm" data-act="dismiss">ปิด</button></div>`;
}
const BW_ACTS={
  async requestLink(){
    const email=bwVal("bwEmail"); if(!email)return;
    bwS.busy=true;
    try{ await bwApi("/auth/request","POST",{email}); bwS.msg="✅ ถ้าอีเมลนี้อยู่ในทีม จะได้รับลิงก์เข้าสู่ระบบภายในไม่กี่นาที (ตรวจโฟลเดอร์สแปมด้วย)"; }
    catch(e){ bwS.msg="⚠ "+e.message; } finally{ bwS.busy=false; bwRender(); }
  },
  logout(){ bwDo(()=>bwApi("/auth/logout","POST"),()=>{ bwS.view="login"; bwS.st=null; bwS.sig=""; bwS.msg=""; }); },
  dismiss(){ bwS.notice=null; bwRender(); },
  help(){ bwS.help=true; bwRender(); window.scrollTo(0,0); },
  closeHelp(){ bwS.help=false; bwRender(); window.scrollTo(0,0); },
  addMem(){ const email=bwVal("bwMEmail"),name=bwVal("bwMName"); if(!email||!name)return;
    bwDo(()=>bwApi("/members","POST",{email,name}),r=>{ getEl("bwMEmail").value=""; getEl("bwMName").value=""; bwDeliveryNotice("เชิญ "+name+" เข้าทีม",[r.delivery]); }); },
  delMem(el){ if(!confirm("ลบสมาชิกคนนี้? เสียงและจุดของเขาจะหายไปด้วย"))return; bwDo(()=>bwApi("/members/"+el.dataset.id,"DELETE")); },
  reinvite(el){ bwDo(()=>bwApi("/members/"+el.dataset.id+"/invite","POST"),r=>bwDeliveryNotice("ส่งลิงก์ใหม่ให้ "+r.delivery.name,[r.delivery])); },
  addDec(){
    const title=bwVal("bwTitle"),criteria=bwVal("bwCriteria"),risk=getEl("bwRisk").checked,adv=getEl("bwAdv").value;
    if(!title)return;
    if(criteria.length<5){ alert("ต้องใส่เกณฑ์ตัดสินถูก/ผิดล่วงหน้า (อย่างน้อย 5 ตัวอักษร) — เช่น \"ราคาไม่ลงเกิน 5% ใน 14 วัน\""); return; }
    if(risk&&!adv){ alert("ประเด็นที่เพิ่มความเสี่ยงต้องเลือกคนค้าน"); return; }
    const resp=getEl("bwResp").value;
    bwDo(()=>bwApi("/decisions","POST",{title,domain:getEl("bwDomain").value,detail:bwVal("bwDetail"),criteria,due_date:getEl("bwDue").value,
        responsible_id:resp?+resp:null,risk_up:risk,advocate_id:risk&&adv?+adv:null}),
      ()=>{ ["bwTitle","bwDetail","bwCriteria","bwDue"].forEach(i=>{ getEl(i).value=""; }); getEl("bwRisk").checked=false; }); },
  openDec(el){ if(!confirm("เปิดโหวตและส่งอีเมลเชิญสมาชิกทุกคนเลยไหม?"))return;
    bwDo(()=>bwApi("/decisions/"+el.dataset.id+"/open","POST"),r=>bwDeliveryNotice("เปิดโหวต",r.deliveries)); },
  closeDec(el){ if(!confirm("ปิดโหวตและประกาศผล (ส่งอีเมลสรุปให้ทุกคน) ?"))return;
    bwDo(()=>bwApi("/decisions/"+el.dataset.id+"/close","POST"),r=>bwDeliveryNotice("ประกาศผล",r.deliveries)); },
  delDec(el){ if(!confirm("ลบประเด็นนี้?"))return; bwDo(()=>bwApi("/decisions/"+el.dataset.id,"DELETE")); },
  truth(el){ bwDo(()=>bwApi("/decisions/"+el.dataset.id+"/resolve","POST",{truth:el.dataset.v})); },
  vote(el){ const why=bwCard(el).querySelector("[data-why]").value.trim();
    if(!why){ alert("ต้องใส่เหตุผลก่อนโหวต — เสียงที่ไม่มีเหตุผลไม่นับ"); return; }
    bwDo(()=>bwApi("/decisions/"+el.dataset.id+"/vote","POST",{v:el.dataset.v,why})); },
  premortem(el){ const text=bwCard(el).querySelector("[data-pm]").value.trim();
    if(text.length<10){ alert("เขียนให้ชัดอย่างน้อย 10 ตัวอักษร: ถ้ามตินี้ผิด จะผิดเพราะอะไร?"); return; }
    bwDo(()=>bwApi("/decisions/"+el.dataset.id+"/premortem","POST",{text})); },
  override(el){ const c=bwCard(el),v=c.querySelector("[data-ovv]").value,reason=c.querySelector("[data-ovr]").value.trim();
    if(reason.length<10){ alert("ต้องใส่เหตุผลที่ล้มมติ (อย่างน้อย 10 ตัวอักษร) — จะถูกบันทึกใน Issue Log และส่งอีเมลแจ้งทุกคน"); return; }
    if(!confirm("ยืนยันล้มมติทีม? ทำได้ครั้งเดียว และทุกคนจะเห็นเหตุผล"))return;
    bwDo(()=>bwApi("/decisions/"+el.dataset.id+"/override","POST",{v,reason}),r=>bwDeliveryNotice("ล้มมติ",r.deliveries)); },
  lesson(el){ const text=bwCard(el).querySelector("[data-ls]").value.trim(); if(!text)return;
    bwDo(()=>bwApi("/issues/"+el.dataset.id+"/lesson","POST",{text})); },
  addDot(){ const to=+getEl("bwDTo").value; if(!to)return;
    bwDo(()=>bwApi("/dots","POST",{to,attr:getEl("bwDAttr").value,sign:+getEl("bwDSign").value,note:bwVal("bwDNote")}),()=>{ getEl("bwDNote").value=""; }); },
};
function bwClick(e){ const el=e.target.closest("[data-act]"); if(!el||el.disabled||!BW_ACTS[el.dataset.act])return; BW_ACTS[el.dataset.act](el); }

// ─── วาดหน้า ───
const bwOpts=(list,sel)=>list.map(x=>`<option value="${bwEsc(x.v)}"${String(x.v)===String(sel)?" selected":""}>${bwEsc(x.t)}</option>`).join("");
function bwStepper(d){ const cur=BW_STAGE_IDX[d.status]; return `<div class="bw-steps">`+BW_STAGES.map((s,i)=>`<span class="${i<cur?"done":i===cur?"cur":""}">${i<cur?"✓ ":""}${s}</span>`).join("")+`</div>`; }
const bwVerdictTxt={pass:["ผ่าน","ok"],fail:["ไม่ผ่าน","warn"],tie:["เสมอ","idle"],none:["ไม่มีผู้โหวต","idle"]};
function bwAnnounce(d){
  const r=d.result; if(!r)return "";
  const [vt,vc]=bwVerdictTxt[r.verdict]||bwVerdictTxt.none, fin=d.final&&bwVerdictTxt[d.final];
  let h=`<div class="bw-ann ${(d.final||r.verdict)==="pass"?"":"fail"}"><h5>📢 ประกาศผล · มติถ่วงน้ำหนัก: <span class="bw-chip ${vc}">${vt}</span> ${r.quorum?"":`<span class="bw-chip warn">ผู้โหวต ${r.n}/${r.minVoters} ไม่ครบองค์ประชุม</span>`} ${r.flip?`<span class="bw-chip warn">เสียงคนที่แม่นกว่าพลิกผลจากเสียงเท่ากัน</span>`:""}</h5>`+
    `<div class="bw-brow"><span>ถ่วงน้ำหนัก</span><div class="bw-bar"><i style="width:${(r.wAgree*100).toFixed(1)}%"></i></div><span>เห็นด้วย ${bwPct(r.wAgree)}</span></div>`+
    `<div class="bw-brow bw-note"><span>เสียงเท่ากัน</span><div class="bw-bar"><i style="width:${(r.eAgree*100).toFixed(1)}%"></i></div><span>${r.ea} : ${r.eb}</span></div>`+
    r.voters.map(v=>`<div class="bw-vote"><span class="bw-chip ${v.v==="agree"?"ok":"warn"}">${v.v==="agree"?"เห็นด้วย":"ไม่เห็นด้วย"}</span><b>${bwEsc(v.name)}</b><span class="bw-note">น้ำหนัก ${v.weight.toFixed(2)}</span><span class="t">${bwEsc(v.why)}</span></div>`).join("");
  if(d.risk_up&&d.premortem) h+=`<div class="bw-sub pm"><b>🛡 ข้อโต้แย้งจากคนค้าน (${bwEsc(d.advocate||"?")}) — ถ้ามตินี้ผิด จะผิดเพราะ:</b>\n${bwEsc(d.premortem)}</div>`;
  if(d.override) h+=`<div class="bw-sub ov"><b>⚖ ผู้รับผิดชอบ ${bwEsc(d.override.byName)} ล้มมติ → <span class="bw-chip ${fin?fin[1]:""}">${fin?fin[0]:""}</span></b>\n${bwEsc(d.override.reason)}</div>`;
  if(d.status==="resolved") h+=`<div class="bw-note" style="margin-top:4px">ผลจริง: ฝั่ง "${d.truth==="agree"?"เห็นด้วย":"ไม่เห็นด้วย"}" ถูก</div>`;
  return h+`</div>`;
}
function bwDecHtml(d,me){
  const admin=me.role==="admin", id=bwEsc(d.id);
  let h=`<div class="bw-dec${bwS.focus===d.id?" focus":""}" id="bwd${id}" data-card><div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap"><h4>${bwEsc(d.title)}</h4><span class="bw-chip">${bwEsc(d.domain)}</span>`+
    (d.risk_up?`<span class="bw-chip warn">⚠ เพิ่มความเสี่ยง</span>`:"")+(d.overdue?`<span class="bw-chip dn">⏰ เลยกำหนดตรวจผล</span>`:"")+`</div>`+
    (d.detail?`<p class="bw-why">${bwEsc(d.detail)}</p>`:"")+
    `<div class="bw-meta">`+(d.criteria?`<div><b>เกณฑ์ตัดสินถูก/ผิด:</b> ${bwEsc(d.criteria)}</div>`:"")+
    `<div>${d.due_at?`<b>ตรวจผลภายใน:</b> ${bwDate(d.due_at)} · `:""}${d.responsible?`<b>ผู้รับผิดชอบ:</b> ${bwEsc(d.responsible)} · `:""}${d.risk_up&&d.advocate?`<b>คนค้าน:</b> ${bwEsc(d.advocate)}${d.status==="open"?(d.premortem_done?" ✓ ส่ง pre-mortem แล้ว":" (ยังไม่ส่ง pre-mortem)"):""}`:""}</div></div>`+
    bwStepper(d);
  if(d.status==="draft"&&admin) h+=`<div class="bw-row" style="margin-top:6px"><button class="bw-btn pri" data-act="openDec" data-id="${id}">เปิดโหวต &amp; ส่งอีเมลเชิญ</button><button class="bw-btn" data-act="delDec" data-id="${id}" style="flex:0 0 auto">ลบ</button></div>`;
  if(d.status==="open"){
    h+=`<div class="bw-note" style="margin-top:4px">โหวตแล้ว ${d.voted}/${d.members} คน · เสียงของแต่ละคนจะเปิดเผยหลังปิดโหวต</div>`;
    if(d.risk_up&&d.advocate_id===me.id) h+=`<div class="bw-sub pm"><b>🛡 คุณคือคนค้านของประเด็นนี้</b> — เขียนล่วงหน้าว่าถ้ามติผิด จะผิดเพราะอะไร (เปิดเผยหลังปิดโหวต)<div class="bw-form" style="margin-top:4px"><textarea data-pm data-keep="pm${id}" maxlength="600" placeholder="ถ้ามตินี้ผิด จะผิดเพราะ…">${bwEsc(d.premortem||"")}</textarea><button class="bw-btn" data-act="premortem" data-id="${id}">${d.premortem_done?"แก้ pre-mortem":"ส่ง pre-mortem"}</button></div></div>`;
    h+=`<div class="bw-form" style="margin-top:6px">`+(d.my_vote?`<div class="bw-note">เสียงของคุณ: <span class="bw-chip ${d.my_vote.v==="agree"?"ok":"warn"}">${d.my_vote.v==="agree"?"เห็นด้วย":"ไม่เห็นด้วย"}</span> (แก้ได้จนกว่าจะปิดโหวต)</div>`:"")+
      `<textarea data-why data-keep="why${id}" maxlength="400" placeholder="เหตุผล (บังคับ) — เห็นอะไร อนุมานอย่างไร">${bwEsc(d.my_vote?d.my_vote.why:"")}</textarea>`+
      `<div class="bw-row"><button class="bw-btn pri" data-act="vote" data-v="agree" data-id="${id}">เห็นด้วย</button><button class="bw-btn" data-act="vote" data-v="disagree" data-id="${id}">ไม่เห็นด้วย</button>`+
      (admin?`<button class="bw-btn" data-act="closeDec" data-id="${id}"${d.risk_up&&!d.premortem_done?' disabled title="คนค้านยังไม่ส่ง pre-mortem"':""}>ปิดโหวต &amp; ประกาศผล</button><button class="bw-btn" data-act="delDec" data-id="${id}" style="flex:0 0 auto">ลบ</button>`:"")+`</div></div>`;
  }
  if(d.status==="closed"||d.status==="resolved") h+=bwAnnounce(d);
  if(d.status==="closed"&&d.responsible_id===me.id&&!d.override){
    const v=d.result&&d.result.verdict, opts=[["pass","ผ่าน"],["fail","ไม่ผ่าน"]].filter(o=>o[0]!==v);
    h+=`<div class="bw-sub ov"><b>⚖ คุณคือผู้รับผิดชอบ — ล้มมติได้ 1 ครั้ง</b> (ต้องมีเหตุผล · บันทึกลง Issue Log · แจ้งทุกคนทางอีเมล)<div class="bw-form" style="margin-top:4px"><select data-ovv>${opts.map(o=>`<option value="${o[0]}">เปลี่ยนมติเป็น "${o[1]}"</option>`).join("")}</select><textarea data-ovr data-keep="ov${id}" maxlength="400" placeholder="เหตุผลที่ล้มมติ…"></textarea><button class="bw-btn" data-act="override" data-id="${id}">ล้มมติ</button></div></div>`;
  }
  if(d.status==="closed"&&admin) h+=`<div class="bw-row" style="margin-top:6px;align-items:center"><span class="bw-note" style="flex:1 1 100%">เมื่อรู้ผลจริง ${d.criteria?"(ตามเกณฑ์ข้างบน) ":""}ฝั่งไหนถูก? ปรับน้ำหนักของผู้โหวตในหัวข้อนี้</span><button class="bw-btn" data-act="truth" data-v="agree" data-id="${id}">ฝั่ง "เห็นด้วย" ถูก</button><button class="bw-btn" data-act="truth" data-v="disagree" data-id="${id}">ฝั่ง "ไม่เห็นด้วย" ถูก</button></div>`;
  return h+`</div>`;
}
function bwTeamHtml(st,admin){
  const doms=st.domains;
  return `<div style="overflow-x:auto"><table class="bw-tbl"><thead><tr><th>ชื่อ</th>${doms.map(d=>`<th class="r" title="${bwEsc(d)}">${bwEsc(d.split(" ")[0])}</th>`).join("")}<th class="r">Dot</th></tr></thead><tbody>`+
    st.members.map(m=>`<tr><td><b>${bwEsc(m.name)}</b>${m.role==="admin"?` <span class="bw-chip">แอดมิน</span>`:""}${admin&&m.email?`<div class="bw-note">${bwEsc(m.email)}</div>`:""}`+
      (admin?`<div style="margin-top:3px"><button class="bw-btn sm" data-act="reinvite" data-id="${m.id}" title="ส่งลิงก์เข้าสู่ระบบใหม่">ส่งลิงก์</button> ${m.id!==st.me.id?`<button class="bw-btn sm" data-act="delMem" data-id="${m.id}">ลบ</button>`:""}</div>`:"")+`</td>`+
      doms.map(d=>{ const x=m.domains[d]; return `<td class="r" title="ถูก ${x.hit}/${x.n}">${x.weight.toFixed(2)}${x.thin?'<span class="bw-note">*</span>':""}</td>`; }).join("")+
      `<td class="r">${m.dotNet>0?"+":""}${m.dotNet}<div class="bw-note">×${m.factor.toFixed(2)}</div></td></tr>`).join("")+
    `</tbody></table></div><div class="bw-note" style="padding:4px 8px">น้ำหนักต่อหัวข้อ · * = ตัดสินแล้วน้อยกว่า ${st.minRecord} ครั้ง (ข้อมูลน้อย)</div>`;
}
function bwSummaryHtml(s){
  const row=(k,v)=>`<div><span>${k}</span><span>${v}</span></div>`;
  const pctTxt=s.resolvedPct==null?"—":bwPct(s.resolvedPct), pctOk=s.resolvedPct!=null&&s.resolvedPct>=s.targetResolvedPct;
  return `<div class="bw-body"><div class="bw-sum">`+
    row("ปิดผลจริงแล้ว",`${s.resolved}/${s.closed} ประเด็น · <span class="bw-chip ${s.resolvedPct==null?"":pctOk?"ok":"warn"}">${pctTxt} (เป้า ${bwPct(s.targetResolvedPct)})</span>`)+
    row("เฉลี่ยจากเปิดโหวตถึงปิด",s.avgHoursToClose==null?"—":`${s.avgHoursToClose} ชม.`)+
    row("เลยกำหนดตรวจผล",s.overdue?`<span class="bw-chip dn">${s.overdue} ประเด็น</span>`:"ไม่มี")+
    row("ความแม่นที่เทียบได้ ("+s.compared+" ประเด็น)",s.compared?`ถ่วงน้ำหนัก ${s.weightedRight}/${s.compared} · เสียงเท่ากัน ${s.equalRight}/${s.compared}`:"—")+
    (s.flips?row("เมื่อ 2 แบบให้ผลต่างกัน "+s.flips+" ครั้ง",`ถ่วงน้ำหนักถูก ${s.flipWeightedRight} · เสียงเท่ากันถูก ${s.flipEqualRight}`):"")+
    row("ผู้รับผิดชอบล้มมติ",s.overrides?`${s.overrides} ครั้ง · ถูก ${s.overrideRight}`:"ยังไม่มี")+
    `</div>`+(s.enough?`<div class="bw-note" style="margin-top:6px">ข้อมูลเริ่มพอเปรียบเทียบได้แล้ว (≥${s.minCompare} ประเด็น)</div>`:`<div class="bw-note" style="margin-top:6px">⚠ ข้อมูลยังน้อย (ต้อง ≥${s.minCompare} ประเด็นที่เทียบได้ ตอนนี้ ${s.compared}) — ใช้ประกอบ ไม่ใช่ข้อสรุปว่าถ่วงน้ำหนักดีกว่า</div>`)+`</div>`;
}
function bwIssuesHtml(st,me){
  if(!st.issues.length)return `<div class="bw-empty">ยังไม่มีรายการ — ระบบบันทึกให้อัตโนมัติเมื่อมีการล้มมติ หรือมติไม่ตรงกับผลจริง</div>`;
  return st.issues.map(i=>{
    const d=st.decisions.find(x=>x.id===i.decision_id), can=me.role==="admin"||(d&&d.responsible_id===me.id);
    return `<div class="bw-issue" data-card><span class="bw-chip ${i.kind==="override"?"warn":"dn"}">${i.kind==="override"?"⚖ ล้มมติ":"✗ มติผิด"}</span> <b>${bwEsc(i.title||"")}</b> <span class="bw-note">${bwDate(i.created)}</span>`+
      `<div class="bw-note" style="color:#b6c0d1">${bwEsc(i.text)}</div>`+
      (i.lesson?`<div class="bw-sub">📝 บทเรียน: ${bwEsc(i.lesson)}</div>`:"")+
      (can?`<div class="bw-form" style="margin-top:4px"><textarea data-ls data-keep="ls${i.id}" maxlength="600" placeholder="${i.lesson?"แก้บทเรียน":"บทเรียนแบบไม่กล่าวโทษ: ข้อมูลอะไรที่เรามองไม่เห็น?"}"></textarea><button class="bw-btn sm" data-act="lesson" data-id="${i.id}" style="justify-self:start">บันทึกบทเรียน</button></div>`:"")+`</div>`;
  }).join("");
}
function bwRenderApp(st){
  const me=st.me, admin=me.role==="admin", order={open:0,draft:1,closed:2,resolved:3};
  const decs=st.decisions.slice().sort((a,b)=>order[a.status]-order[b.status]||b.id-a.id);
  const others=st.members.filter(m=>m.id!==me.id), memOpt=st.members.map(m=>({v:m.id,t:m.name}));
  const od=st.summary.overdue;
  return `<div class="bw-top"><b>🗳️ Bridge Water</b><span class="bw-chip">${bwEsc(me.name)} · ${admin?"แอดมิน":"สมาชิก"}</span>`+
    `<span class="bw-note">โหวตถ่วงน้ำหนักตามความแม่นในอดีต · ไม่ได้ส่งคำสั่งเทรดจริง</span><button class="bw-btn sm sp" data-act="help">📖 วิธีใช้ / หลักการ</button><button class="bw-btn sm" data-act="logout">ออกจากระบบ</button></div>`+
    (bwS.notice?`<div class="bw-notice">${bwS.notice}</div>`:"")+
    (od?`<div class="bw-notice warn">⏰ ${od} ประเด็นเลยกำหนดตรวจผล — ปิดผลจริงที่ประเด็นด้านล่าง (ถ้าไม่บันทึกผล น้ำหนักจะไม่ขยับ)</div>`:"")+
    (admin&&!st.smtp?`<div class="bw-notice warn">ยังไม่ได้ตั้งค่า SMTP บนเซิร์ฟเวอร์ — ระบบจะไม่ส่งอีเมล แต่จะแสดงลิงก์ส่วนตัวให้ก๊อปไปส่งเอง</div>`:"")+
    `<div class="bw-grid"><div><div class="bw-card"><h3>ประเด็น <small>${decs.length} รายการ</small></h3>`+
    (decs.length?decs.map(d=>bwDecHtml(d,me)).join(""):`<div class="bw-empty">${admin?"ยังไม่มีประเด็น — เสนอประเด็นแรกทางขวา":"ยังไม่มีประเด็นให้โหวต"}</div>`)+`</div>`+
    `<div class="bw-card"><h3>Issue Log <small>บทเรียนแบบไม่กล่าวโทษ</small></h3>${bwIssuesHtml(st,me)}</div></div><div>`+
    (admin?`<div class="bw-card"><h3>เสนอประเด็นใหม่</h3><div class="bw-body bw-form"><input id="bwTitle" data-keep="title" maxlength="120" placeholder="เช่น เพิ่ม lot natgas อีก 0.05 ทุกบัญชี?"><select id="bwDomain" data-keep="domain">${bwOpts(st.domains.map(x=>({v:x,t:x})))}</select><textarea id="bwDetail" data-keep="detail" maxlength="600" placeholder="รายละเอียด / ข้อมูลประกอบ"></textarea>`+
      `<textarea id="bwCriteria" data-keep="criteria" maxlength="400" placeholder="เกณฑ์ตัดสินถูก/ผิด (ตั้งล่วงหน้า) เช่น ราคาไม่ลงเกิน 5% ใน 14 วัน"></textarea>`+
      `<div class="bw-row"><div><div class="bw-note">ตรวจผลภายใน</div><input id="bwDue" type="date" data-keep="due"></div><div><div class="bw-note">ผู้รับผิดชอบ (ล้มมติได้)</div><select id="bwResp" data-keep="resp"><option value="">— ไม่ระบุ —</option>${bwOpts(memOpt)}</select></div></div>`+
      `<label><input id="bwRisk" type="checkbox" data-keep="risk"> ประเด็นนี้เพิ่มความเสี่ยง → ต้องมีคนค้านเขียน pre-mortem</label><select id="bwAdv" data-keep="adv"><option value="">— เลือกคนค้าน (ถ้าติ๊กเพิ่มความเสี่ยง) —</option>${bwOpts(memOpt)}</select>`+
      `<button class="bw-btn pri" data-act="addDec">สร้างเป็นร่าง</button><div class="bw-note">สร้างแล้วยังไม่ส่งอีเมล — กด "เปิดโหวต" ที่ประเด็นเมื่อพร้อม</div></div></div>`:"")+
    `<div class="bw-card"><h3>สรุปผลนำร่อง <small>ถ่วงน้ำหนักดีกว่าจริงไหม</small></h3>${bwSummaryHtml(st.summary)}</div>`+
    `<div class="bw-card"><h3>ทีม &amp; ความน่าเชื่อถือ <small>${st.members.length} คน</small></h3>${bwTeamHtml(st,admin)}`+
    (admin?`<div class="bw-body bw-form" style="border-top:1px solid var(--border)"><div class="bw-row"><input id="bwMName" data-keep="mname" maxlength="60" placeholder="ชื่อ"><input id="bwMEmail" data-keep="memail" maxlength="200" placeholder="อีเมล (Gmail)"></div><button class="bw-btn" data-act="addMem">เพิ่มสมาชิก &amp; ส่งอีเมลเชิญ</button></div>`:"")+`</div>`+
    `<div class="bw-card"><h3>Dot Collector <small>ให้จุด +/−</small></h3><div class="bw-body bw-form">`+
    (others.length?`<div class="bw-row"><select id="bwDTo" data-keep="dto">${bwOpts(others.map(m=>({v:m.id,t:"ให้จุด "+m.name})))}</select><select id="bwDAttr" data-keep="dattr">${bwOpts(st.attrs.map(x=>({v:x,t:x})))}</select><select id="bwDSign" data-keep="dsign"><option value="1">+ บวก</option><option value="-1">− ลบ</option></select></div><input id="bwDNote" data-keep="dnote" maxlength="120" placeholder="หลักฐาน/เหตุการณ์ที่เห็น (แนะนำ)"><button class="bw-btn" data-act="addDot">ให้จุด</button>`:`<div class="bw-note">ต้องมีสมาชิกคนอื่นก่อน</div>`)+
    `<div class="bw-note">ตัวคูณ = 1 + 0.04 × จุดสุทธิ (0.6–1.4) · ให้ในนามคุณเท่านั้น ให้ตัวเองไม่ได้ · ประเมินวิธีคิดที่เห็นในที่ประชุม ไม่ใช่ตัวตนของคน</div>`+
    (st.dots.length?`<div class="bw-note">ล่าสุด: ${st.dots.slice(0,4).map(d=>`${d.sign>0?"+":"−"} ${bwEsc(d.attr)} · ${bwEsc(d.frm)}→${bwEsc(d.tto)}`).join(" | ")}</div>`:"")+`</div></div></div></div>`;
}
function bwHelpHtml(){
  const link=location.origin+"/#bw-help";
  return `<div class="bw-help"><div class="bw-top"><button class="bw-btn sm" data-act="closeHelp">← กลับ</button><b>📖 คู่มือสั้น: ระบบโหวตของทีม (Bridge Water)</b></div>
  <div class="bw-card"><h3>1) ระบบนี้ทำอะไร</h3><div class="bw-body">
    <p>ช่วยให้ทีมตัดสินใจเรื่องสำคัญร่วมกัน เช่น "จะเพิ่ม lot ไหม" โดย <b>ไม่นับเสียงคนละ 1 เท่ากัน</b> แต่ให้น้ำหนักเสียงของคนที่ <b>เคยตัดสินถูกในเรื่องนั้นบ่อยกว่า</b> มากกว่า — ความน่าเชื่อถือมาจากผลจริงที่ตรวจสอบได้ ไม่ใช่ตำแหน่งหรือเสียงดัง</p>
    <p>ผลโหวตเป็น <b>มติของทีมเท่านั้น ไม่ได้สั่งเทรดอัตโนมัติ</b></p></div></div>

  <div class="bw-card"><h3>2) คุณต้องทำอะไรบ้าง (สมาชิก)</h3><div class="bw-body"><ol>
    <li>แอดมินเชิญคุณทางอีเมล → กดลิงก์ในอีเมลเพื่อเข้าสู่ระบบ (ไม่มีรหัสผ่าน ลิงก์ใช้ได้ครั้งเดียว ระบบจะจำเครื่องคุณไว้ 30 วัน)</li>
    <li>อ่านประเด็น และ <b>เกณฑ์ตัดสินถูก/ผิด</b> ที่ตั้งไว้ล่วงหน้า</li>
    <li>เลือก <b>เห็นด้วย / ไม่เห็นด้วย</b> และ <b>เขียนเหตุผลเสมอ</b> (ไม่มีเหตุผล โหวตไม่ได้) — แก้ได้จนกว่าจะปิดโหวต</li>
    <li>รอประกาศผล (ทางอีเมลและในหน้านี้) — ที่เหลือแอดมินเป็นคนจัดการ</li></ol></div></div>

  <div class="bw-card"><h3>3) 1 ประเด็นผ่าน 4 ขั้น</h3><div class="bw-body"><table>
    <tr><th>ขั้น</th><th>เกิดอะไรขึ้น</th></tr>
    <tr><td>ร่าง</td><td>แอดมินตั้งหัวข้อ เกณฑ์ตัดสิน วันตรวจผล ผู้รับผิดชอบ (ยังไม่มีใครเห็น ยังไม่ส่งอีเมล)</td></tr>
    <tr><td>เปิดโหวต</td><td>ส่งอีเมลเชิญทุกคน ทุกคนโหวต <b>ลับ</b> — เห็นแค่ "โหวตแล้ว X/N คน" เพื่อไม่ให้ตามกัน</td></tr>
    <tr><td>ประกาศผล</td><td>ปิดโหวต ระบบคำนวณมติ 2 แบบ (ถ่วงน้ำหนัก / เสียงเท่ากัน) แล้ว <b>เปิดเผยทุกเสียงพร้อมเหตุผล</b> ส่งอีเมลสรุปให้ทุกคน</td></tr>
    <tr><td>บันทึกผลจริง</td><td>เมื่อถึงเวลาตรวจตามเกณฑ์ แอดมินกดว่าฝั่งไหนถูก — <b>ขั้นนี้สำคัญที่สุด</b> เพราะทำให้น้ำหนักของทุกคนขยับตามความจริง</td></tr></table></div></div>

  <div class="bw-card"><h3>4) น้ำหนักเสียงมาจากไหน</h3><div class="bw-body">
    <p><code class="k">น้ำหนัก = ความแม่นในหัวข้อนั้น × ตัวคูณ Dot</code></p>
    <ul><li><b>ความแม่น</b> = (ถูก + 1) ÷ (ตัดสินแล้ว + 2) · ทุกคนเริ่มที่ <b>0.50</b> เท่ากัน และขยับตามผลจริง ถูก 1 จาก 1 ครั้งได้ 0.67 (ไม่ใช่ 1.00 เพราะข้อมูลครั้งเดียวยังไม่พอให้เชื่อเต็มที่)</li>
    <li><b>แยกตามหมวด</b> (NatGas / ความเสี่ยงและขนาดไม้ / ระบบ-EA) — คนที่แม่นเรื่องราคาอาจไม่แม่นเรื่องขนาดไม้</li>
    <li><b>Dot Collector</b> — สมาชิกให้จุด + / − แก่กันเรื่อง "วิธีคิดที่เห็นในที่ประชุม" ตัวคูณ = 1 + 0.04 × จุดสุทธิ จำกัด 0.6–1.4 เพื่อไม่ให้ความชอบกลบความแม่นจริง</li></ul>
    <p><b>ตัวอย่าง</b> A, B, C โหวต: A เห็นด้วย / B, C ไม่เห็นด้วย</p>
    <table><tr><th></th><th>ประวัติ</th><th>น้ำหนัก</th></tr><tr><td>A</td><td>ถูก 3 จาก 3 ครั้ง</td><td>0.80</td></tr><tr><td>B</td><td>ผิด 2 จาก 2 ครั้ง</td><td>0.25</td></tr><tr><td>C</td><td>ผิด 2 จาก 2 ครั้ง</td><td>0.25</td></tr></table>
    <p>เสียงเท่ากัน = 1 : 2 → <b>ไม่ผ่าน</b> · ถ่วงน้ำหนัก = 0.80 ÷ (0.80+0.25+0.25) = 62% เห็นด้วย → <b>ผ่าน</b> · ระบบจะแจ้งว่า "เสียงคนที่แม่นกว่าพลิกผล" ให้ทีมคุยกันก่อนเดินต่อ</p></div></div>

  <div class="bw-card"><h3>5) กติกาที่ต้องรู้</h3><div class="bw-body"><ul>
    <li><b>เกณฑ์ตัดสินตั้งล่วงหน้า</b> เช่น "ราคาไม่ลงเกิน 5% ใน 14 วัน" — กันการเถียงทีหลังว่าอะไรคือถูก</li>
    <li><b>คนค้านบังคับ</b> — ถ้าประเด็นเพิ่มความเสี่ยง จะมีคนหนึ่งต้องเขียนล่วงหน้าว่า "ถ้ามตินี้ผิด จะผิดเพราะอะไร" ก่อนปิดโหวตได้</li>
    <li><b>ผู้รับผิดชอบล้มมติได้ 1 ครั้ง</b> หลังประกาศผล แต่ต้องใส่เหตุผล ทุกคนจะเห็นและถูกบันทึกใน Issue Log</li>
    <li><b>Issue Log</b> — บันทึกการล้มมติ และมติที่ผิดจากผลจริง เพื่อเรียนรู้ ไม่ใช่เพื่อหาคนผิด</li>
    <li><b>Dot Collector</b> — ให้จุดจากสิ่งที่เห็นจริง พร้อมหลักฐานสั้น ๆ ให้ตัวเองไม่ได้ และไม่ใช้ประเมินตัวตนของคน</li></ul></div></div>

  <div class="bw-card"><h3>6) คำถามที่พบบ่อย</h3><div class="bw-body"><ul>
    <li><b>ทำไมน้ำหนักทุกคนเท่ากัน (0.50)?</b> เพราะยังไม่มีประวัติ ป้าย * = ตัดสินแล้วน้อยกว่า 3 ครั้ง ช่วงแรกตัวเลขยังไม่มีความหมายมาก คุณค่าอยู่ที่ "ต้องเขียนเหตุผล" และ "ต้องปิดผลให้ครบ"</li>
    <li><b>ผู้โหวตไม่ถึง 3 คนเป็นอย่างไร?</b> ระบบเตือนว่า "ไม่ครบองค์ประชุม" แต่ยังประกาศผลได้ ทีมตัดสินเองว่าจะเชื่อหรือไม่</li>
    <li><b>ถ้ามติ "เสมอ"?</b> ผู้รับผิดชอบของประเด็นนั้นใช้สิทธิ์ล้มมติเพื่อตัดสินได้ (ต้องใส่เหตุผล)</li>
    <li><b>ใครเห็นอะไร?</b> ระหว่างโหวต: เห็นแค่จำนวนคนที่โหวตแล้ว · หลังปิดโหวต: สมาชิกทุกคนเห็นทุกเสียงและเหตุผล · เฉพาะแอดมินที่เห็นอีเมลของสมาชิก</li>
    <li><b>ลิงก์หมดอายุ/เข้าไม่ได้?</b> กด "ส่งลิงก์เข้าสู่ระบบ" ที่หน้าล็อกอินด้วยอีเมลเดิม (ขอซ้ำได้ทุก 60 วินาที)</li>
    <li><b>เห็นว่าระบบสั่งเทรดให้ไหม?</b> ไม่ — เป็นแค่มติของทีม การเปิด/ปิดออเดอร์จริงยังต้องทำเองตามปกติ</li></ul></div></div>

  <div class="bw-card"><h3>7) ข้อจำกัด (ควรรู้ก่อนเชื่อตัวเลข)</h3><div class="bw-body"><ul>
    <li>นี่คือ <b>การทดลองกับทีมเล็ก</b> — กับสมาชิกไม่กี่คน น้ำหนักจะเป็นเสียงรบกวนจนกว่าจะมีหลายสิบประเด็น (ดูหน้า "สรุปผลนำร่อง" ว่าวิธีนี้ดีกว่าเสียงเท่ากันจริงหรือไม่)</li>
    <li>ความแม่นวัดได้เฉพาะเรื่องที่ตรวจผลได้ชัดเจน ประเด็นที่ตัดสินถูกผิดยาก น้ำหนักจะไม่มีความหมาย</li>
    <li>ยังไม่พบงานวิจัยอิสระที่พิสูจน์ว่าวิธีนี้ทำให้ผลงานดีขึ้นในองค์กรอื่น จึงออกแบบให้ระบบวัดตัวเองได้</li></ul></div></div>

  <div class="bw-card"><h3>ลิงก์คู่มือนี้ (ส่งให้เพื่อนร่วมทีมได้)</h3><div class="bw-body"><p class="link">${bwEsc(link)}</p><p class="bw-note">เปิดอ่านได้โดยไม่ต้องล็อกอิน ส่วนการโหวตต้องมีอีเมลที่แอดมินเชิญไว้</p></div></div>
  <div style="text-align:center;margin-bottom:8px"><button class="bw-btn" data-act="closeHelp">← กลับ</button></div></div>`;
}

function bwRender(){
  const p=getEl("bwPanel"); if(!p)return;
  const keep={}; p.querySelectorAll("[data-keep]").forEach(e=>{ keep[e.dataset.keep]=e.type==="checkbox"?e.checked:e.value; });
  const af=document.activeElement&&p.contains(document.activeElement)?document.activeElement.dataset.keep:null;
  let h;
  if(bwS.help) h=bwHelpHtml();
  else if(bwS.view==="app"&&bwS.st) h=bwRenderApp(bwS.st);
  else if(bwS.view==="login") h=`<div class="bw-card bw-login"><h3>เข้าสู่ระบบ Bridge Water</h3><div class="bw-body bw-form"><div class="bw-note">ระบบนี้สำหรับสมาชิกทีมที่แอดมินเชิญไว้ — กรอกอีเมลแล้วเราจะส่งลิงก์เข้าสู่ระบบให้ (ไม่มีรหัสผ่าน)</div><input id="bwEmail" type="email" data-keep="email" placeholder="อีเมลของคุณ" autocomplete="email"><button class="bw-btn pri" data-act="requestLink"${bwS.busy?" disabled":""}>ส่งลิงก์เข้าสู่ระบบ</button><button class="bw-btn sm" data-act="help" style="justify-self:start">📖 วิธีใช้ / หลักการ (อ่านก่อนเริ่ม)</button>${bwS.msg?`<div class="bw-note" style="color:var(--text)">${bwEsc(bwS.msg)}</div>`:""}</div></div>`;
  else if(bwS.view==="error") h=`<div class="bw-empty">⚠ โหลดไม่ได้: ${bwEsc(bwS.msg)}<div style="margin-top:8px"><button class="bw-btn" onclick="bwRefresh()">ลองใหม่</button> <button class="bw-btn" data-act="help">📖 วิธีใช้ / หลักการ</button></div></div>`;
  else h=`<div class="bw-empty">⏳ กำลังโหลด…</div>`;
  p.innerHTML=h;
  p.querySelectorAll("[data-keep]").forEach(e=>{ const v=keep[e.dataset.keep]; if(v===undefined)return;
    if(e.type==="checkbox"){ e.checked=!!v; } else if(v!==""){ e.value=v; } });
  if(af){ const e=p.querySelector(`[data-keep="${af}"]`); if(e)e.focus(); }
  if(bwS.focus){ const e=getEl("bwd"+bwS.focus); if(e){ e.scrollIntoView({block:"center"}); bwS.focus=null; } }
}

// ═══════════════ แผนกลยุทธ์ เส้นไม่BUY / ไม่SELL (แท็บ RoadRadar) ═══════════════
// กรอบ = H/L ของ 7 สัญญา (สัญญาแรก + 6 เดือนถัดไป) · เส้นไม่BUY = L+70%·R · เส้นไม่SELL = L+30%·R (ปรับได้ที่ backend)
// คำนวณที่ backend (server/roadradar.py → /api/mt5/plan) แหล่งเดียว — หน้านี้แค่แสดง · อัปเดตทุกวัน (ประกาศ 06:00 เวลาไทย) + คำนวณสดตามราคา
// แสดงเท่านั้น: ไม่ส่งคำสั่งเทรด และไม่ได้ต่อกับ EA เอง (EA กรองตามเส้นก็ต่อเมื่อผู้ใช้เปิด gate ที่ EA)
const C_NOBUY="#3987e5", C_NOSELL="#f87171";            // ธรรมเนียม MT5: buy น้ำเงิน / sell แดง
const TH_MON=["","ม.ค.","ก.พ.","มี.ค.","เม.ย.","พ.ค.","มิ.ย.","ก.ค.","ส.ค.","ก.ย.","ต.ค.","พ.ย.","ธ.ค."];
const thDate=iso=>{ const m=String(iso||"").match(/^(\d{4})-(\d{2})-(\d{2})/); return m?(+m[3])+" "+TH_MON[+m[2]]+" "+m[1]:"—"; };
const planEsc=s=>String(s==null?"":s).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;","\"":"&quot;","'":"&#39;"}[c]));
const planMatchesChart=()=>{ const p=state.plan; return !!(p&&p.ok&&p.front===shortSym(state.syms[0])); };

// ── เลือกอดีตที่ใช้เทียบ (กราฟ Diff): 1 สัปดาห์ / 2 สัปดาห์ / 1 เดือน — ใช้ค่าเดียวกับช่อง "เทียบอดีต" ด้านซ้าย ──
const DP_OPTS=[["1","1 สัปดาห์"],["2","2 สัปดาห์"],["month","1 เดือน"]];
function diffPickSet(v){
  state.cmpWeeks=v; state.pastPick=""; try{ localStorage.setItem("natgas_cmp",v); }catch{}
  const sel=getEl("cmpWeeks"); if(sel)sel.value=v; const pp=getEl("pastPick"); if(pp)pp.value="";
  renderAll();
}
function diffPickEnsure(past){
  const sub=getEl("subDiff"); if(!sub)return;
  let bar=getEl("diffPick");
  if(!bar){
    if(!getEl("dpCss")){ const st=document.createElement("style"); st.id="dpCss";
      st.textContent=".dp-seg{display:flex;flex-wrap:wrap;align-items:center;gap:6px;margin:4px 0 8px;font-size:12px;color:var(--muted)} .dp-seg button{background:var(--panel-2);border:1px solid var(--border);color:var(--text);border-radius:14px;padding:4px 12px;font-size:12px;cursor:pointer;font-weight:700} .dp-seg button:hover{border-color:var(--aqua)} .dp-seg button.on{background:var(--aqua);border-color:var(--aqua);color:#04222a} .dp-info{margin-left:8px;color:var(--muted)}";
      document.head.appendChild(st); }
    bar=document.createElement("div"); bar.id="diffPick"; bar.className="dp-seg"; sub.parentNode.insertBefore(bar,sub.nextSibling);
    bar.addEventListener("click",ev=>{ const b=ev.target.closest("[data-dp]"); if(b)diffPickSet(b.dataset.dp); });
  }
  const act=state.pastPick?"":state.cmpWeeks;
  bar.innerHTML='<span>เทียบกับอดีต:</span>'+DP_OPTS.map(o=>'<button type="button" data-dp="'+o[0]+'" class="'+(act===o[0]?"on":"")+'">'+o[1]+'</button>').join("")
    +'<small class="dp-info">'+(past?'อดีต = '+thDate(past.date)+' ('+daysBetween(past.date,todayISO())+' วันก่อนวันนี้)':'ยังไม่มี snapshot อดีต')+'</small>';
}

function planInject(){
  if(getEl("planBox"))return;
  const st=document.createElement("style"); st.id="planCss";
  st.textContent=`
  #planBox.collapsed{display:none}
  #planBox .pl-chip{display:inline-block;padding:2px 8px;border-radius:999px;border:1px solid var(--border);font-size:11px;color:var(--muted);margin-left:6px}
  #planBox .pl-chip.warn{border-color:#c98500;color:#facc15}
  #planBox .pl-mono{font-family:"IBM Plex Mono",ui-monospace,Consolas,monospace;font-variant-numeric:tabular-nums}
  #planBox .pl-kpis{display:grid;grid-template-columns:repeat(auto-fit,minmax(118px,1fr));gap:8px;margin:10px 0}
  #planBox .pl-kpi{background:var(--panel-2);border:1px solid var(--border);border-radius:8px;padding:8px 10px}
  #planBox .pl-kpi b{display:block;font-size:17px;margin-top:2px}
  #planBox .pl-kpi span{font-size:11px;color:var(--muted)}
  #planBox .pl-lines{display:grid;grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:10px;margin:10px 0}
  #planBox .pl-card{border:1px solid var(--border);border-left-width:4px;border-radius:8px;padding:10px 12px;background:var(--panel-2)}
  #planBox .pl-card h3{margin:0 0 4px;font-size:13px}
  #planBox .pl-card .v{font-size:24px;font-weight:700}
  #planBox .pl-card p{margin:4px 0 0;font-size:12px;color:var(--muted)}
  #planBox .pl-ok{color:var(--up)} #planBox .pl-no{color:var(--dn)}
  #planBox .pl-bar{position:relative;height:26px;margin:14px 6px 22px;background:linear-gradient(90deg,rgba(248,113,113,.22) 0,rgba(248,113,113,.22) var(--s),rgba(148,163,184,.10) var(--s),rgba(148,163,184,.10) var(--b),rgba(57,135,229,.22) var(--b),rgba(57,135,229,.22) 100%);border-radius:6px;border:1px solid var(--border)}
  #planBox .pl-bar i{position:absolute;top:-4px;bottom:-4px;width:2px;background:#e5e7eb}
  #planBox .pl-bar em{position:absolute;top:28px;font-style:normal;font-size:10.5px;color:var(--muted);transform:translateX(-50%);white-space:nowrap}
  #planBox .pl-note{font-size:12.5px;margin:6px 0;padding:8px 10px;border-radius:8px;background:rgba(250,204,21,.07);border:1px solid rgba(250,204,21,.28)}
  #planBox .pl-note.info{background:rgba(129,140,248,.07);border-color:rgba(129,140,248,.28)}
  #planBox table{width:100%;border-collapse:collapse;font-size:12px;margin-top:6px}
  #planBox th,#planBox td{padding:4px 6px;text-align:right;border-bottom:1px solid var(--border)}
  #planBox th:first-child,#planBox td:first-child{text-align:left}
  #planBox th{color:var(--muted);font-weight:500}
  #planBox .pl-foot{font-size:11.5px;color:var(--muted);margin-top:10px;line-height:1.6}
  #planBox .pl-ctl{font-size:12px;margin:8px 0 2px;color:var(--muted);line-height:2}
  #planBox .pl-ctl input{width:58px;background:var(--panel-2);border:1px solid var(--border);color:var(--text);border-radius:6px;padding:3px 6px;font-family:"IBM Plex Mono",ui-monospace,Consolas,monospace}
  #planBox .pl-ctl button{background:var(--panel-2);border:1px solid var(--border);color:var(--text);border-radius:6px;padding:3px 10px;cursor:pointer;font-size:12px}
  #planBox .pl-ctl .pl-msg{margin-left:6px}
  #planStrip{display:none;margin:0 0 10px;padding:8px 12px;border-radius:8px;border:1px solid var(--border);background:var(--panel-2);font-size:13px}
  #planStrip.show{display:block}
  #planStrip .pl-mono{font-family:"IBM Plex Mono",ui-monospace,Consolas,monospace;font-variant-numeric:tabular-nums}
  #planStrip .pl-tgs{display:inline-flex;gap:12px;flex-wrap:wrap;margin-left:10px;font-size:11.5px;color:var(--muted)} #planStrip .pl-tgs label{cursor:pointer;white-space:nowrap} #planStrip .pl-tgs input{vertical-align:-2px;margin-right:3px}
  #seriesWarn{display:none;margin:0 0 10px;padding:8px 12px;border-radius:8px;border:1px solid #c98500;background:rgba(250,204,21,.08);color:#facc15;font-size:12.5px}
  #seriesWarn.show{display:block}`;
  document.head.appendChild(st);
  const sec=document.createElement("section"); sec.className="panel chartbox collapsed"; sec.id="planBox";
  sec.innerHTML=`<div class="cb-head"><h2>🎯 แผนกลยุทธ์ · เส้นไม่ BUY / ไม่ SELL <span class="pl-chip">อัปเดตทุกวัน</span></h2><span class="cb-tag" id="planTag"></span></div>
    <div class="cb-sub">กรอบ H/L ของ 7 สัญญา (สัญญาแรก + 6 เดือนถัดไป) · เส้นขยับตามราคา future ของ RoadRadar อัตโนมัติ</div>
    <div class="pl-ctl" id="planCtl">ลองปรับเส้น (ดูเฉย ๆ — ไม่เปลี่ยนค่าจริงของ server / EA / แผนประกาศ):
      เส้นไม่BUY ที่ <input id="plBuy" type="number" min="0" max="100" step="1"> % ของกรอบ ·
      เส้นไม่SELL ที่ <input id="plSell" type="number" min="0" max="100" step="1"> %
      <button id="plApply">ใช้ค่านี้</button> <button id="plReset">คืนค่าของ server</button><span class="pl-msg" id="plMsg"></span></div>
    <div id="planBody"><div class="pl-note info">⏳ กำลังโหลดแผน…</div></div>`;
  planLoadLs();
  sec.querySelector("#plApply").addEventListener("click",()=>{
    const b=parseFloat(getEl("plBuy").value), sl=parseFloat(getEl("plSell").value);
    if(!isFinite(b)||!isFinite(sl)||b<0||b>100||sl<0||sl>100){ getEl("plMsg").textContent="ใส่ตัวเลข 0–100 ทั้งสองช่อง"; return; }
    state.planBuy=b; state.planSell=sl; planSaveLs(); state.planAt=0; planFetch(); });
  sec.querySelector("#plReset").addEventListener("click",()=>{ state.planBuy=null; state.planSell=null; planSaveLs(); state.planAt=0; planFetch(); });
  const anchor=getEl("boxCurrent");
  if(anchor&&anchor.parentNode){
    anchor.parentNode.insertBefore(sec,anchor.nextSibling);          // แผงแผนอยู่ใต้กราฟ (กราฟเป็นพระเอก)
    const sw=document.createElement("div"); sw.id="seriesWarn"; anchor.parentNode.insertBefore(sw,anchor);
    const ps=document.createElement("div"); ps.id="planStrip"; anchor.parentNode.insertBefore(ps,anchor);   // สรุปแผน 1 บรรทัดเหนือกราฟ
    ps.addEventListener("change",ev=>{ const t=ev.target; if(t&&t.dataset&&t.dataset.plshow){ planShowSet(t.dataset.plshow,t.checked); renderAll(); } });
  }
}

// ── ซีรีส์ต้องเรียงเดือนต่อเนื่อง + ตรงกฎวันหมดอายุของ server — ไม่ตรงให้เตือนชัด ไม่เงียบ ──
function frontSymOn(iso){ const t=new Date(iso+"T00:00:00Z"); if(isNaN(t))return null; let y=t.getUTCFullYear(), m=t.getUTCMonth()+1;
  for(let i=0;i<14;i++){ const s="NYMEX:NG"+MON_CODE[m]+y; const e=contractExpiry(s); if(e&&e>=t)return s; m++; if(m>12){m=1;y++;} } return null; }
function seriesIssues(past){
  const out=[], S=state.syms;
  for(let k=1;k<S.length;k++){
    const a=symParse(S[k-1]), b=symParse(S[k]);
    if(!a||!b){ out.push(`สัญลักษณ์ช่องที่ ${k+1} อ่านไม่ได้ (${planEsc(S[k])})`); continue; }
    const nm=a.mon===12?1:a.mon+1, ny=a.mon===12?a.yr+1:a.yr;
    if(b.mon!==nm||b.yr!==ny) out.push(`ช่อง ${k}→${k+1}: ${shortSym(S[k-1])} ตามด้วย ${shortSym(S[k])} แต่ต้องเป็น ${MONTH_SHORT[nm]} ${ny}`);
  }
  if(!out.length&&state.front&&state.winStart===state.defaultStart&&S[0]!==state.front)
    out.push(`สัญญาแรกบนกราฟคือ ${shortSym(S[0])} แต่ตามกฎวันหมดอายุของ server ต้องเป็น ${shortSym(state.front)}`);
  if(past&&past.date){ const exp=frontSymOn(past.date); const got=(past.syms||[])[0];
    if(past.front_ok===false||(past.front_ok===undefined&&exp&&got&&got!==exp))
      out.push(`snapshot อดีต ${past.date} เก็บก่อนแก้กฎสัญญาแรก (เริ่มที่ ${shortSym(got)} ควรเป็น ${shortSym(exp)}) — กราฟจับคู่ตามชื่อสัญญา จึงยังตรงเดือน แต่ซีรีส์ท้ายอาจขาด`); }
  return out;
}
function renderSeriesWarn(past){
  const w=getEl("seriesWarn"); if(!w)return;
  const show=["road","radar","combo"].includes(state.system); const is=show?seriesIssues(past):[];
  w.classList.toggle("show",show&&is.length>0);
  w.innerHTML=is.length?`⚠ <b>ซีรีส์ไม่ตรงเดือน</b> — ${is.join(" · ")}`:"";
}

// ค่าที่ผู้ใช้ลองปรับ เก็บในเบราว์เซอร์นี้เท่านั้น (ไม่มีผลกับ server/EA) — ครอบ try/catch เผื่อ localStorage ใช้ไม่ได้
function planLoadLs(){ try{ const b=localStorage.getItem("plan.buy"), sl=localStorage.getItem("plan.sell"); if(b!==null&&sl!==null&&isFinite(+b)&&isFinite(+sl)){ state.planBuy=+b; state.planSell=+sl; } }catch{} }
function planSaveLs(){ try{ if(state.planBuy==null){ localStorage.removeItem("plan.buy"); localStorage.removeItem("plan.sell"); } else { localStorage.setItem("plan.buy",String(state.planBuy)); localStorage.setItem("plan.sell",String(state.planSell)); } }catch{} }
function planCtlSync(){
  const p=state.plan, bi=getEl("plBuy"), si=getEl("plSell"), msg=getEl("plMsg"); if(!bi||!si)return;
  const d=(p&&p.params_default)||(p&&p.params)||null;
  if(document.activeElement!==bi&&document.activeElement!==si){
    bi.value=state.planBuy!=null?state.planBuy:(d?d.buy_pct:""); si.value=state.planSell!=null?state.planSell:(d?d.sell_pct:""); }
  msg.innerHTML=p&&p.ok?(p.custom?`<b style="color:#facc15">กำลังดูค่าลอง ${p.params.buy_pct}/${p.params.sell_pct}</b> · ค่าของ server = ${p.params_default.buy_pct}/${p.params_default.sell_pct}`:`ค่าของ server = ${p.params.buy_pct}/${p.params.sell_pct} (ค่าตั้งต้น ไม่ใช่ค่าแนะนำ)`):"";
}

// ── ดึงแผนจาก backend ──
async function planFetch(){
  if(state.planBusy)return; state.planBusy=true;
  try{
    const [a,b]=await Promise.all([
      fetch("/api/mt5/plan"+(state.planBuy!=null&&state.planSell!=null?`?buy_pct=${state.planBuy}&sell_pct=${state.planSell}`:"")).then(r=>r.json()),
      fetch("/api/mt5/plans?days=30").then(r=>r.json()).catch(()=>null)]);
    state.plan=a||null; state.plans=(b&&b.plans)||[];
    state.planErr=(a&&a.ok)?null:(a&&a.reason)?a.reason:(a&&a.error)?"backend แผน (/api/plan) ไม่ตอบ — ตรวจว่า mt5control รันอยู่ ("+String(a.error).slice(0,60)+")":"ไม่มีข้อมูลแผน";
  }catch(e){ state.plan=null; state.plans=[]; state.planErr="เชื่อมต่อ backend ไม่ได้ (/api/mt5/plan)"; }
  state.planAt=Date.now(); state.planBusy=false;
  if(state.system==="combo")renderAll();
}
function planEnsure(){ if(!state.planBusy&&Date.now()-(state.planAt||0)>55000)planFetch(); }

// ── เส้นแผนบนกราฟ RoadRadar ──
// สวิตช์เส้นบนกราฟ (เก็บในเบราว์เซอร์นี้): เหลือง = กึ่งกลางของกรอบ H/L · old = เส้นไม่BUY/ไม่SELL เดิม (ซ่อนเป็นค่าเริ่มต้น) · zone = โซน Weather (ซ่อนเป็นค่าเริ่มต้นเช่นกัน)
const PLAN_SHOW_DEF={yellow:true,old:false,zone:false,spotavg:true,seasonal:true,spot:true,future:true,bbhl:true,hl1m:true,win:true,mean:true,past:true,events:true};
function planShow(k){ try{ const v=localStorage.getItem("plan.show."+k); if(v==="1")return true; if(v==="0")return false; }catch{} return PLAN_SHOW_DEF[k]; }
function planShowSet(k,v){ try{ localStorage.setItem("plan.show."+k,v?"1":"0"); }catch{} }
// เส้นเหลือง = กึ่งกลางระหว่างเส้นไม่BUY กับไม่SELL = L + ((buy%+sell%)/2)×R (70/30 → 50%) — สูตรเดียวกับ "Mean · buy↓ sell↑" ใน Pine · ด่านแบบเหลือง: BUY ได้เมื่อต่ำกว่า · SELL ได้เมื่อสูงกว่า
function planMidPct(p){ const par=p.params||{}; return ((+par.buy_pct||70)+(+par.sell_pct||30))/2; }
function planMid(p){ return p.L+p.R*planMidPct(p)/100; }
const planMidIs50=p=>Math.abs(planMidPct(p)-50)<0.05;
const planMidName=p=>planMidIs50(p)?"กึ่งกลาง H/L":`จุด ${planMidPct(p)}% ของ H/L`;                                  // ชื่อสั้น (บอกว่าคิดจากอะไร)
const planMidCalc=p=>planMidIs50(p)?`(H ${p.H.toFixed(2)} + L ${p.L.toFixed(2)}) ÷ 2`:`L ${p.L.toFixed(2)} + ${planMidPct(p)}% × (H−L)`;
const planMidSrc=p=>`${p.window.short[0]}–${p.window.short[6]}`;
function planLegend(){
  if(!planMatchesChart())return [];
  const out=[{key:"yellow",color:C_MEAN,label:"Plan Mid",w:3},{key:"old",color:C_NOBUY,label:"Buy/Sell Limits",dash:"8 4"}];
  if(wxZoneForPlan(state.plan))out.push({key:"zone",color:WX_SKY,label:"Weather Zone",dash:"2 4"});
  return out;
}

// ── ราคา spot เฉลี่ยย้อนหลัง (backend เก็บสะสมเอง — /api/mt5/spot_avg) ──
async function spotAvgFetch(){
  if(state.saBusy)return; state.saBusy=true;
  const get=u=>fetch(u,{cache:"no-store"}).then(r=>r.ok?r.json():null).catch(()=>null);
  const t=todayUTC(), from=Date.UTC(t.getUTCFullYear(),t.getUTCMonth()-RR_MONTH_BACK,1), days=Math.max(31,Math.round((t.getTime()-from)/864e5)+1)+31;   // +31 วัน: ไว้คำนวณค่าเฉลี่ยเคลื่อนที่ 30 วันตั้งแต่วันแรกของกราฟ
  const sy0=rrSeasYears(), fs=state.fullList[firstActiveIdx(state.fullList)], fsym=fs?shortSym(fs):"";
  const [h,s,f]=await Promise.all([get("/api/mt5/spot_avg?days="+days),get(sy0.set?"/api/mt5/spot_seasonal?y_from="+sy0.a+"&y_to="+sy0.b:"/api/mt5/spot_seasonal?years=3"),fsym?get("/api/mt5/fut_hist?sym="+fsym):null]);
  if(rrSeasYears().a!==sy0.a||rrSeasYears().b!==sy0.b){ state.saBusy=false; return spotAvgFetch(); }
  state.futHist=(f&&f.ok&&Array.isArray(f.daily))?f:null;
  state.spotHist=(h&&h.ok&&Array.isArray(h.daily))?h:null; state.spotSeas=(s&&s.ok&&s.months)?s:null; state.spotAvg=spotAvgCalc();
  state.saAt=Date.now(); state.saBusy=false; if(["combo","road","radar"].includes(state.system))renderAll();
}
function spotAvgEnsure(){ if(!state.saBusy&&Date.now()-(state.saAt||0)>300000)spotAvgFetch(); }
const spotAvgOn=()=>!!(planShow("spotavg")&&state.spotAvg&&state.spotAvg.ok&&state.spotAvg.avg!=null);

// ── เส้นแผนบนกราฟ RoadRadar ──
function drawPlanLines(svg,x,y,colW,labels,contracts){
  const p=state.plan, nb=p.lines.no_buy, ns=p.lines.no_sell;
  const x0=x(contracts[0])-colW/2, x1=x(contracts.at(-1))+colW/2, w=x1-x0;


  if(planShow("old")){                                           // เส้นไม่BUY/ไม่SELL เดิม — ซ่อนเป็นค่าเริ่มต้น
    svg.appendChild(el("rect",{x:x0,y:y(p.H),width:w,height:Math.max(0,y(nb)-y(p.H)),fill:C_NOBUY,opacity:0.10}));
    svg.appendChild(el("rect",{x:x0,y:y(ns),width:w,height:Math.max(0,y(p.L)-y(ns)),fill:C_NOSELL,opacity:0.10}));
    const ln=(v,col)=>svg.appendChild(el("line",{x1:x0,y1:y(v),x2:x1,y2:y(v),stroke:col,"stroke-width":2,"stroke-dasharray":"8 4"}));
    ln(nb,C_NOBUY); ln(ns,C_NOSELL);
    labels.push({x:x1,y:y(nb),color:C_NOBUY,name:"Buy Limit",value:nb},
      {x:x1,y:y(ns),color:C_NOSELL,name:"Sell Limit",value:ns});
    if(contracts.includes(0)&&(!p.status.buy_ok||!p.status.sell_ok)) // ราคาสัญญาแรกอยู่ในโซนห้าม → มาร์กวงรอบจุดแรก
      svg.appendChild(el("circle",{cx:x(0),cy:y(p.base),r:8,fill:"none",stroke:p.status.buy_ok?C_NOSELL:C_NOBUY,"stroke-width":2}));
  }
  if(planShow("yellow")){
    const mid=planMid(p), ym=y(mid);
    svg.appendChild(el("line",{x1:x0,y1:ym,x2:x1,y2:ym,stroke:C_MEAN,"stroke-width":2.8,opacity:0.95}));
    labels.push({x:x1,y:ym,color:C_MEAN,name:"Plan Mid",value:mid,
      title:`Plan Mid · ${planMidSrc(p)} · ${planMidCalc(p)} = ${mid.toFixed(3)} ${PRICE_UNIT}`});
  }
  if(planShow("zone"))wxDrawZoneLines(svg,x0,x1,y,p);
}

// ── แผงแผนกลยุทธ์ ──
function planRender(){
  const body=getEl("planBody"), tag=getEl("planTag"); if(!body)return;
  const p=state.plan;
  if(!p||!p.ok){
    tag.textContent="—"; planCtlSync(); const ps0=getEl("planStrip"); if(ps0){ ps0.classList.add("show"); ps0.innerHTML=`🎯 <b>แผนกลยุทธ์</b> — ยังไม่มีแผน: ${planEsc(state.planErr||"รอข้อมูล")}`; }
    body.innerHTML=`<div class="pl-note">ยังไม่มีแผนให้แสดง — ${planEsc(state.planErr||"รอข้อมูลจาก backend")}<br><span style="color:var(--muted)">แผนคำนวณจากราคา future 7 สัญญาแรก ต้องมีครบทุกตัว (ไม่เดาค่าที่ขาด)</span></div>`;
    return;
  }
  const st=p.status, ln=p.lines, par=p.params, rl=p.roll, sp=p.spot;
  tag.textContent=thDate(p.date)+(p.custom?" · ค่าลอง (ไม่ใช่แผนประกาศ)":(p.published?" · ประกาศแล้ว":" · ยังไม่ประกาศ (คำนวณสด)"));
  planCtlSync();
  const dNb=ln.no_buy-p.base, dNs=p.base-ln.no_sell;
  const ps=getEl("planStrip"); if(ps){ ps.classList.add("show");
    ps.innerHTML=`🎯 <b>แผนกลยุทธ์ ${thDate(p.date)}</b>${p.custom?` <b style="color:#facc15">(ค่าลอง ${par.buy_pct}/${par.sell_pct})</b>`:""} · กรอบ 7 สัญญา <span class="pl-mono">${planEsc(p.window.short[0])}–${planEsc(p.window.short[6])}</span> H <span class="pl-mono">${fmt(p.H,3)}</span> / L <span class="pl-mono">${fmt(p.L,3)}</span> · <b style="color:${C_NOBUY}">ไม่BUY &gt; <span class="pl-mono">${fmt(ln.no_buy,3)}</span></b> · <b style="color:${C_NOSELL}">ไม่SELL &lt; <span class="pl-mono">${fmt(ln.no_sell,3)}</span></b> · <b style="color:${C_MEAN}" title="${planEsc(planMidCalc(p))}">${planMidName(p)} <span class="pl-mono">${fmt(planMid(p),3)}</span></b> · ราคาสัญญาแรก <span class="pl-mono">${fmt(p.base,3)}</span> (${p.pos.toFixed(0)}%) → BUY ${st.buy_ok?"<b class=\"pl-ok\" style=\"color:var(--up)\">✓ ได้</b>":"<b style=\"color:var(--dn)\">⛔ บล็อก</b>"} · SELL ${st.sell_ok?"<b style=\"color:var(--up)\">✓ ได้</b>":"<b style=\"color:var(--dn)\">⛔ บล็อก</b>"} · <span style="color:var(--muted)">แสดงเท่านั้น (ดูรายละเอียดใต้กราฟ)</span>
      <span class="pl-tgs">เส้นบนกราฟ: <label><input type="checkbox" data-plshow="yellow" ${planShow("yellow")?"checked":""}> เส้นเหลือง = ${planMidName(p)}</label> <label><input type="checkbox" data-plshow="old" ${planShow("old")?"checked":""}> ไม่BUY/ไม่SELL เดิม</label> <label><input type="checkbox" data-plshow="spotavg" ${planShow("spotavg")?"checked":""}> เฉลี่ยปิด spot ${spotAvgDays()} วัน</label> <label><input type="checkbox" data-plshow="seasonal" ${planShow("seasonal")?"checked":""}> ${rrSeasName()}</label> <label><input type="checkbox" data-plshow="zone" ${planShow("zone")?"checked":""}> โซน Weather 🌦</label></span>`; }
  const fm=v=>fmt(v,3);
  const verdict=(ok,txt)=>`<b class="${ok?"pl-ok":"pl-no"}">${ok?"✓":"⛔"} ${txt}</b>`;
  let h=`<div class="pl-kpis pl-mono">
    <div class="pl-kpi"><span>ราคาสัญญาแรก ${planEsc(p.front)}</span><b>${fm(p.base)}</b></div>
    <div class="pl-kpi"><span>H สูงสุดของกรอบ (${planEsc(p.H_at)})</span><b>${fm(p.H)}</b></div>
    <div class="pl-kpi"><span>L ต่ำสุดของกรอบ (${planEsc(p.L_at)})</span><b>${fm(p.L)}</b></div>
    <div class="pl-kpi"><span>ความกว้างกรอบ R</span><b>${fm(p.R)}</b></div>
    <div class="pl-kpi"><span>mean 7 สัญญา</span><b>${fm(p.mean)}</b></div>
    <div class="pl-kpi"><span>ตำแหน่งในกรอบ</span><b>${p.pos.toFixed(1)}%</b></div></div>`;
  h+=`<div class="pl-lines pl-mono">
    <div class="pl-card" style="border-left-color:${C_NOBUY}"><h3 style="color:${C_NOBUY}">เส้นไม่ BUY · L + ${par.buy_pct}%×R</h3><div class="v">${fm(ln.no_buy)}</div>
      <p>สูงกว่าเส้นนี้ = ไม่เปิด BUY ใหม่ · ตอนนี้ราคาสัญญาแรก${dNb>=0?"ต่ำกว่า":"สูงกว่า"}เส้น ${fm(Math.abs(dNb))}<br>${verdict(st.buy_ok,st.buy_ok?"BUY ได้ตามแผน":"BUY ถูกบล็อกตามแผน")}</p></div>
    <div class="pl-card" style="border-left-color:${C_NOSELL}"><h3 style="color:${C_NOSELL}">เส้นไม่ SELL · L + ${par.sell_pct}%×R</h3><div class="v">${fm(ln.no_sell)}</div>
      <p>ต่ำกว่าเส้นนี้ = ไม่เปิด SELL ใหม่ · ตอนนี้ราคาสัญญาแรก${dNs>=0?"สูงกว่า":"ต่ำกว่า"}เส้น ${fm(Math.abs(dNs))}<br>${verdict(st.sell_ok,st.sell_ok?"SELL ได้ตามแผน":"SELL ถูกบล็อกตามแผน")}</p></div></div>`;
  { const mid=planMid(p), midPct=((+par.buy_pct+ +par.sell_pct)/2), dMid=mid-p.base, basis=sp&&sp.basis!=null?sp.basis:null;
    h=h.replace(/<\/div>$/,`<div class="pl-card" style="border-left-color:${C_MEAN}"><h3 style="color:${C_MEAN}">เส้นเหลือง · ${planMidName(p)} ของ 7 สัญญา</h3><div class="v">${fm(mid)}</div>
      <p>คิดจาก ${planMidCalc(p)} = ${fm(mid)} · H สูงสุด ${fm(p.H)} (${planEsc(p.H_at)}) · L ต่ำสุด ${fm(p.L)} (${planEsc(p.L_at)}) · กรอบ ${planEsc(planMidSrc(p))}<br>BUY ได้เมื่อราคาต่ำกว่า · SELL ได้เมื่อสูงกว่า · ตอนนี้ราคาสัญญาแรก${dMid>=0?"ต่ำกว่า":"สูงกว่า"}เส้น ${fm(Math.abs(dMid))} → ผ่านด่านเหลืองฝั่ง <b>${dMid>=0?"BUY":"SELL"}</b>${basis!=null?`<br>สเกล spot (CFD): <b>${fm(mid+basis)}</b>`:""}</p></div></div>`); }
  h+=`<div class="pl-bar" style="--s:${par.sell_pct}%;--b:${par.buy_pct}%"><i style="left:${Math.min(100,Math.max(0,p.pos))}%" title="ราคาสัญญาแรก"></i>
      <em style="left:0">L ${fm(p.L)}</em><em style="left:${par.sell_pct}%;color:${C_NOSELL}">ไม่SELL ${fm(ln.no_sell)}</em>
      <em style="left:${Math.min(96,Math.max(4,p.pos))}%;color:#e5e7eb;top:-18px">▼ ${p.pos.toFixed(0)}%</em>
      <em style="left:${par.buy_pct}%;color:${C_NOBUY}">ไม่BUY ${fm(ln.no_buy)}</em><em style="left:100%">H ${fm(p.H)}</em></div>`;
  h+=wxPlanCardHTML(p);
  const notes=[];
  if(p.custom) notes.push(["warn",`ค่าที่เห็นคือ <b>ค่าลอง ${par.buy_pct}/${par.sell_pct}</b> ที่คุณตั้งในเบราว์เซอร์นี้ — ไม่ใช่ค่าของ server (${p.params_default.buy_pct}/${p.params_default.sell_pct}) / EA / แผนประกาศรายวัน`]);
  if(st.flat) notes.push(["warn",`กรอบแคบกว่า ${par.min_range} (R=${fm(p.R)}) — เส้นไม่มีความหมาย แผนจึงไม่กรองทั้งสองฝั่ง`]);
  if(st.front_is_H) notes.push(["warn",`ราคาสัญญาแรกเป็นจุดสูงสุด (H) ของกรอบพอดี → ตำแหน่ง 100% ถูกบล็อก BUY เสมอ ไม่ว่าจะตั้งเส้นกี่ %`]);
  if(st.front_is_L) notes.push(["warn",`ราคาสัญญาแรกเป็นจุดต่ำสุด (L) ของกรอบพอดี → ตำแหน่ง 0% ถูกบล็อก SELL เสมอ ไม่ว่าจะตั้งเส้นกี่ %`]);
  if(rl&&rl.next_pos!=null&&rl.days<=45){
    notes.push([rl.changes_status?"warn":"info",`📅 อีก <b>${rl.days} วัน</b> (${thDate(rl.expiry)}) สัญญาแรก ${planEsc(p.front)} หมดอายุ → สัญญาแรกเปลี่ยนเป็น <b>${planEsc(rl.next_front)}</b> ตำแหน่งในกรอบจะกระโดด <b>${p.pos.toFixed(0)}% → ${rl.next_pos.toFixed(0)}%</b> (${rl.pos_jump>=0?"+":""}${rl.pos_jump.toFixed(1)}) โดยราคาไม่ต้องขยับ · เส้นใหม่ ไม่BUY ${fm(rl.next_nobuy)} / ไม่SELL ${fm(rl.next_nosell)} · BUY ${rl.next_buy_ok?"ได้":"<b>ถูกบล็อก</b>"} / SELL ${rl.next_sell_ok?"ได้":"<b>ถูกบล็อก</b>"}${rl.changes_status?" — <b>สถานะเปลี่ยน</b>":""}${(()=>{ const dn=Math.min(Math.abs(rl.next_pos-par.buy_pct),Math.abs(rl.next_pos-par.sell_pct)); return dn<=3?` · ⚠ <b>ชิดเส้นมาก (ห่าง ${dn.toFixed(1)} จุด)</b> สถานะอาจสลับไปมาตามราคาหลังเปลี่ยนสัญญา`:""; })()}`]);
  }
  if(sp) notes.push(["info",`spot Pepperstone <b class="pl-mono">${fm(sp.price)}</b> ต่างจากสัญญาแรก <b class="pl-mono">${sp.basis>=0?"+":""}${fm(sp.basis)}</b> → เส้นในหน่วยราคา CFD ≈ ไม่BUY <b class="pl-mono">${fm(sp.nobuy_cfd)}</b> / ไม่SELL <b class="pl-mono">${fm(sp.nosell_cfd)}</b> (ประมาณการ: ราคา future ช้า ~10 นาที${p.delayed?" และตอนนี้ทุกสัญญาเป็นราคาช้า":""})`]);
  else notes.push(["warn","ยังไม่มี spot Pepperstone (ต้องมีไม้ NatGas เปิดอยู่ในบัญชี Pepperstone ที่ออนไลน์) — เทียบเส้นกับราคา CFD ไม่ได้ตอนนี้"]);
  if(p.stale) notes.push(["warn",`ข้อมูลเก่า ${Math.round(p.age)} วินาที — เส้นอาจไม่ตรงราคาปัจจุบัน`]);
  h+=notes.map(([k,t])=>`<div class="pl-note ${k==="info"?"info":""}">${t}</div>`).join("");
  h+=`<div class="pl-note info">ℹ️ <b>แสดงเท่านั้น</b> — แผนนี้ไม่ส่งคำสั่งเทรด และไม่ได้ต่อกับ EA เอง (EA จะกรองตามเส้นก็ต่อเมื่อเปิด <span class="pl-mono">InpRrGateUse</span> ที่ EA) · ค่า ${par.buy_pct}/${par.sell_pct} เป็นค่าตั้งต้นที่ปรับได้ ไม่ใช่คำแนะนำซื้อขาย · ข้อมูลย้อนหลังยังสั้นเกินจะพิสูจน์ว่าเส้นช่วยได้</div>`;
  // แผนล่วงหน้า: ถ้าเส้นโค้งวันนี้ไม่เปลี่ยน สัญญาแรกแต่ละช่วงอยู่โซนไหน (สมมติราคาคงที่ ไม่ใช่การพยากรณ์)
  const sc=(p.schedule||[]);
  if(sc.length){
    const near=(r)=>Math.abs(r.pos-par.buy_pct)<=3||Math.abs(r.pos-par.sell_pct)<=3;
    h+=`<div style="margin-top:10px"><b style="font-size:13px">📆 แผนล่วงหน้า — ถ้าเส้นโค้งวันนี้ไม่เปลี่ยน</b><span style="color:var(--muted);font-size:11.5px"> (สมมติราคาแต่ละสัญญาคงที่ · ไม่ใช่การพยากรณ์ราคา · เปลี่ยนทุกวันตามราคา future)</span>
    <table class="pl-mono"><thead><tr><th>ช่วงที่เป็นสัญญาแรก</th><th>สัญญา</th><th>ราคา</th><th>pos</th><th>ไม่BUY</th><th>ไม่SELL</th><th>BUY</th><th>SELL</th></tr></thead><tbody>${sc.map(r=>`<tr style="${r.k===0?"background:rgba(129,140,248,.10)":""}"><td>${thDate(r.from)} – ${thDate(r.to)}${r.k===0?" (วันนี้)":""}</td><td>${planEsc(r.front)}</td><td>${fmt(r.base,3)}</td><td>${r.pos.toFixed(0)}%${near(r)?" ≈":""}</td><td style="color:${C_NOBUY}">${fmt(r.no_buy,3)}</td><td style="color:${C_NOSELL}">${fmt(r.no_sell,3)}</td><td>${r.buy_ok?"✓":"⛔"}</td><td>${r.sell_ok?"✓":"⛔"}</td></tr>`).join("")}</tbody></table>
    <div style="font-size:11.5px;color:var(--muted);margin-top:4px">≈ = ชิดเส้น (ห่างไม่เกิน 3 จุด) · ช่วงที่สัญญาแรกเป็น H หรือ L ของกรอบ pos จะเป็น 100%/0% ทันที จึงถูกบล็อกฝั่งนั้นเสมอ — เป็นผลของรูปทรงเส้นโค้งตามฤดูกาล ไม่ใช่สัญญาณถูก/แพง</div></div>`;
  }
  const rows=(state.plans||[]).slice(0,14);
  h+=`<div style="margin-top:10px"><b style="font-size:13px">แผนที่ประกาศแล้ว (ล่าสุด ${rows.length} วัน)</b><span style="color:var(--muted);font-size:11.5px"> · ใช้ค่าของ server ณ วันประกาศ</span>`;
  h+=rows.length?`<table class="pl-mono"><thead><tr><th>วันที่</th><th>สัญญาแรก</th><th>base</th><th>H</th><th>L</th><th>ไม่BUY</th><th>ไม่SELL</th><th>pos</th><th>BUY</th><th>SELL</th></tr></thead><tbody>${rows.map(r=>`<tr><td>${thDate(r.date)}</td><td>${planEsc(r.front)}</td><td>${fmt(r.base,3)}</td><td>${fmt(r.H,3)}</td><td>${fmt(r.L,3)}</td><td style="color:${C_NOBUY}">${fmt(r.no_buy,3)}</td><td style="color:${C_NOSELL}">${fmt(r.no_sell,3)}</td><td>${r.pos==null?"—":r.pos.toFixed(0)+"%"}</td><td>${r.buy_ok?"✓":"⛔"}</td><td>${r.sell_ok?"✓":"⛔"}</td></tr>`).join("")}</tbody></table>`
    :`<div class="pl-note info" style="margin-top:6px">ยังไม่มีแผนที่ประกาศ — ระบบจะบันทึกแผนของวันนี้อัตโนมัติหลัง 06:00 เวลาไทย (ต้องมีข้อมูล future ครบและไม่เก่า)</div>`;
  h+=`</div><div class="pl-foot">สำหรับระบบอื่น (EA / TradingView / ที่จะต่อเพิ่มในอนาคต): <span class="pl-mono">/api/mt5/plan</span> (แผนสด JSON · <span class="pl-mono">?fmt=kv</span> แบบ key=value · <span class="pl-mono">?date=YYYY-MM-DD</span> แผนที่ประกาศแล้ว) · <span class="pl-mono">/api/mt5/plans</span> (ประวัติรายวัน) — โครงข้อมูลเดียวกันทุกที่</div>`;
  body.innerHTML=h;
}

// ── spot Pepperstone (MT5) อัปเดตเองทุก 10 วินาที เมื่ออยู่หน้ากราฟ ──
let spotTimer=null;
async function refreshSpot(){
  try{
    const sm=await(await fetch("/api/mt5/spot")).json(); const had=state.spot;
    if(sm&&sm.ok&&sm.price!=null){ state.spot=sm.price; state.spotSrc="mt5"; state.spotInfo=sm; }
    else if(state.spotSrc==="mt5"){ state.spot=null; state.spotSrc=null; state.spotInfo=null; }
    renderSpot();
    if(["road","radar","combo"].includes(state.system)&&((had==null)!==(state.spot==null)||(had!=null&&state.spot!=null&&Math.abs(had-state.spot)>=0.0005)))renderAll();
  }catch{}
}
function startSpotPoll(){ if(spotTimer)return; spotTimer=setInterval(()=>{ if(!document.hidden&&["road","radar","combo"].includes(state.system))refreshSpot(); },10000); }


function initPastOption(){ const sel=getEl("cmpWeeks"); if(!sel)return;
  try{ const v=localStorage.getItem("natgas_cmp"); if(v&&["1","2","3","4","month","last"].includes(v))state.cmpWeeks=v; }catch{}
  if(!sel.querySelector('option[value="1"]')){ const o2=sel.querySelector('option[value="2"]'); const html='<option value="1">1 สัปดาห์ก่อน</option>'; if(o2)o2.insertAdjacentHTML("beforebegin",html); else sel.insertAdjacentHTML("beforeend",html); } if(!sel.querySelector('option[value="month"]'))sel.insertAdjacentHTML("afterbegin",'<option value="month">1 เดือนก่อน (ค่าเริ่มต้น)</option>'); sel.value=state.cmpWeeks; }

const WX_GEO={"world":{"d":"M269.7,284L273.3,284L251.7,284L269.7,284ZM117.6,284L122.6,284L114.8,284L117.6,284ZM108.9,284L111.9,284L105.4,284L108.9,284ZM162,284L167.6,284L155.3,284L162,284ZM224.5,275.7L229.9,277.4L229,278.4L227.1,278.5L226.1,277.8L223.7,279.2L221.5,279L215.5,277L210.7,273.7L217.8,276.1L219.5,273.9L221.3,273L222.7,273.3L224.5,275.7ZM242.9,270.2L244.5,271.1L243.9,271.8L241.2,272.4L240.3,271.7L238.6,272.6L237.6,271.7L240,270.5L241.7,271L242.9,270.2ZM500.6,267.4L497.5,267.5L497.9,265.2L501.1,266.1L500.6,267.4ZM650.8,249.6L652.7,250.3L656.6,249.7L656.7,252.1L655.8,254.4L655.1,253.9L653.7,255.3L652.1,255.1L649.4,250.3L649.5,249.4L650.8,249.6ZM706,249.8L706.5,250.7L707.9,249.9L708.5,250.7L708.5,251.5L705.4,254.7L706.2,255.7L702.9,256.5L701.2,259.8L698.7,261.3L693.4,260.4L693,259.7L694.1,258.2L701,254.1L704.2,249.9L705.6,249L706,249.8ZM709.2,240.3L710.7,242.4L710.7,241.1L711.6,241.6L711.9,243.1L713.5,243.8L717,243.4L715.9,246.3L714.4,246.3L712,250.6L710.5,251.4L709.3,250.6L710.5,248.9L709.8,247.8L707.6,247L707.7,246.3L709.1,245.6L709.4,242.8L705.3,237.1L708.7,238.5L709.2,240.3ZM694.2,212.3L693.5,212.8L690.9,211.4L688.1,208.2L690,208.9L694.2,212.3ZM716.7,202.7L717.4,203.3L717.1,204.3L714.8,204.3L714.6,203.4L715.3,202.8L716.7,202.7ZM0,201.1L718.7,201.6L717.5,202L717.2,201.3L718.8,200.8L0.4,200L0,201.1ZM460.1,195.1L460.8,199.4L460.4,200L459.7,198.8L459.3,199.4L459.6,201.7L454.2,217.9L450.8,219.2L448.1,218L446.5,212.1L448.8,208.1L447.9,202.8L448.9,200.4L452.6,199.6L455.4,197.2L455.7,195.3L456.6,195.6L458.4,192.1L460.1,195.1ZM647.1,195.5L647.8,197.1L649.1,196.3L650.7,198L652.8,205.9L657.7,208.8L659.4,212.7L660.2,212.2L661,213.1L661.5,212.8L661.8,214.9L665.7,218.5L666.3,220.1L666.2,222.5L667.1,224.2L666.2,229.8L664.9,233.1L663.4,234.1L660.7,239.3L660,242.9L656.6,243.6L652.6,246.1L649.8,244.8L650.1,243.8L647.2,245.6L641.3,244L640,242.8L639.2,240.3L636.2,239.2L636.9,238.3L636.4,236.8L635.4,238.2L633.7,238.5L635.8,235.3L635.6,233.8L632.7,236.2L632,237.8L630.4,237L630.5,235.9L628.2,233.7L628.5,233.2L622.7,231L612.3,232.4L608.4,233.9L607.3,235.8L599.8,236L596.1,238.1L593.2,238.1L590.1,236.4L590.1,235.2L591.4,234.5L591.4,231.2L590.1,226.9L586.7,220.2L587.6,221.1L586.9,219.2L588.5,220.6L586.8,216.8L588.3,211.5L588.4,213L589.3,211.7L593.4,209.4L601.7,207.4L604.5,204.4L604.6,202.5L606,200.8L606.9,202.5L607.7,202.1L607,201.2L607.6,200.2L608.5,200.7L608.8,199.1L611.4,196.5L612.3,196.7L614.1,195.6L616.7,197.7L619.2,197.9L618.8,196.8L621.2,193.1L625.2,192.2L625.1,191.2L623.6,190.5L624.7,190.3L630.6,192.5L633,191.7L633.9,192.7L631.9,194.6L631,198L640.4,203.4L641.7,202.7L642.5,200.8L643.4,198.1L643.4,192.8L645,189.3L647,193.7L647.1,195.5ZM601.4,188.5L597.9,187.1L599.8,186.7L601.6,187.9L601.4,188.5ZM683.4,187.2L683.1,187.6L681.2,184.6L681.8,184.6L683.4,187.2ZM608.9,188.3L606.9,188.5L608,186.6L610.2,185.3L614.7,184.8L610.2,186.8L608.9,188.3ZM595.8,184.2L597.8,184.6L598.3,185.4L593.5,186.1L594.2,184.9L595.8,184.2ZM605.8,184.2L605.5,185.3L599.8,185.6L599.8,184.9L601.4,184.5L602.7,185.1L605.8,184.2ZM577.2,181.6L581.1,181.8L581.5,180.9L585.2,181.9L586,183.2L589,183.6L591.4,184.7L589.1,185.5L586.9,184.7L576.6,183.5L570.7,181.7L572.1,179.8L574.5,179.9L577,180.8L577.2,181.6ZM629.5,180.4L628.4,181.8L628.2,180.3L629,178.9L629.5,180.4ZM671.8,181.6L670.3,181.1L669,178.3L672,181.1L671.8,181.6ZM664,179L660.5,180.6L656.6,179.5L656.8,178.9L659.7,179L660.3,178L660.5,179.1L661.6,178.9L663.3,177.5L663.1,176.3L664.7,176.6L664,179ZM614.5,174.9L613.7,175.6L612.4,175.2L612,174.4L614,174.3L614.5,174.9ZM620.9,174.2L621.7,175.7L620,174.9L615.8,174.8L616.3,173.7L620.9,174.2ZM666.3,177L665.7,177.5L664.8,175.6L661.3,173.5L661.9,173L664.5,174.5L666.3,177ZM628.3,170.3L628.8,173.5L630.9,174.7L632.6,172.6L634.9,171.4L636.7,171.4L649.2,175.7L651.7,177.8L652,178.9L655.3,180.2L655.8,181.2L653.9,181.4L654.4,182.8L656.2,184.1L657.5,186.2L658.6,186.1L658.5,187L661.6,188.6L661.4,189.2L655.8,188.3L652.1,184.1L649.5,183.3L646.6,184.5L646.8,186L645.3,186.7L642.1,186.2L640.3,184.6L638.3,184.2L637.8,184.8L635.2,184.8L636.1,183.2L637.3,182.6L635.9,178.8L630.3,176.9L627.3,175.1L626,176.2L625.5,174.6L624,173.6L627.6,173L627.4,172.4L624.5,172.4L623.7,171.2L621.9,170.9L621,169.9L624.8,168.7L628,169.6L628.3,170.3ZM610.5,165.2L608.9,167.1L607.4,167.5L600.4,167.5L600.1,169L601.9,170.8L602.9,169.9L606.7,169.2L606.5,170.2L605.6,169.9L603,171.8L604.9,174.4L604.5,175.1L606.3,177.4L606.3,178.7L605.3,179.3L604.5,178.6L605.4,176.9L603.5,177.7L603,177.1L603.2,176.4L601.8,175.2L601.9,173.3L600.6,173.9L600.9,179.1L599.6,179.3L598.7,178.8L599,175L598.2,175L597.5,173.6L600.1,166.9L601.8,165.4L605.9,166.2L608.2,166.2L610.1,164.7L610.5,165.2ZM617.4,165.7L617.3,167.5L616.2,167.3L615.9,168.5L616.8,169.6L616.2,169.8L614.8,166L615.9,163.7L616,164.7L617.2,164.9L617.4,165.7ZM571.6,179.7L569.4,179.7L565.2,176.4L558.5,167.6L557.2,164.4L550.8,158.1L550.6,157L555,157.5L561.3,163.8L563.3,163.8L567.7,167.8L566.9,169.4L568.7,170.2L569.8,172.7L571.2,172.9L572.2,174.1L571.6,179.7ZM595.7,164.3L598,166.2L595.6,166.4L595,169.6L593.1,171L592.3,176L592,175.3L589.7,176.2L588.9,175L586.5,174.2L584.1,175L583.4,174L580.4,173.9L580.1,171.2L578.2,168.9L578.1,165.3L579.3,164L580.8,164.7L582.3,164.3L582.7,162.6L586,161.8L593.5,154.2L594.3,154.1L595.4,156L598.4,157.2L598.2,158L596.9,158.1L597.2,159L595.8,159.7L594.6,161.5L596.1,163.4L595.7,164.3ZM612.8,151.2L613.1,153.6L612.4,155.5L611.7,153.4L610.7,154.4L611.4,155.9L610.8,156.8L608.4,155.7L607.9,154.2L608.5,153.3L607.2,152.3L604.2,154.2L603.8,153.6L604.6,151.9L607,150.6L607.7,151.5L609.2,151L609.5,150.1L610.9,150L610.8,148.5L612.4,149.4L612.8,151.2ZM522.4,155.6L520.7,156.1L519.7,154.5L519.4,151.6L520.3,148.4L521.7,149.5L523.6,153L523.3,155L522.4,155.6ZM608,147.4L606,150L604.8,148.6L605.9,146.2L607,146.1L606.7,147.5L608.2,145.5L608,147.4ZM597,149.4L594.4,151.3L599,145.3L599.4,146.9L597,149.4ZM603.8,144.2L606.2,144.8L606.2,145.7L604,147.1L603.8,144.2ZM611,143.7L611.6,145.9L610,145.4L610.6,147.3L609.6,147.7L608.6,145L609.8,145.2L609.8,144.4L608.5,142.9L610.5,142.9L611,143.7ZM603.1,141.9L602.5,143.6L600.6,141.1L602.4,141.1L603.1,141.9ZM602.6,131L603.9,131.6L604.5,131L605,133.8L604.5,135.5L603.3,136.1L603.5,139.3L605.4,139.3L607.9,140.4L608.2,142.9L605.9,140.9L605.3,141.6L604.1,140.4L601.3,140.3L602,138.9L601.4,138.5L601.1,139.2L600.1,138.1L599.8,135.3L600.6,135.9L601.4,131L602.6,131ZM228.8,131.5L225.6,132.1L225.5,131.3L227.4,131L228.8,131.5ZM206.2,132.3L205.6,132.6L203.3,131.5L204.4,131L206.2,131.2L207.6,132.2L206.2,132.3ZM214.8,128.3L220.1,128.7L223.4,130.8L222.6,131.6L218.7,131.1L217.2,132.8L215.3,131.6L212.2,131.9L211.1,131.3L211.3,130.7L215.3,130.7L214.4,129L213.2,128.7L214.8,128.3ZM580.7,130.6L579,131.6L577.3,131L577.3,129.3L578.2,128.4L581.6,127.8L582,128.6L580.7,130.6ZM48.9,129.8L48.1,129.9L48.3,127.5L50.4,129L48.9,129.8ZM200.6,122.5L201.4,123.2L203.3,123L207,125.6L208.8,126L208.7,126.5L211.6,127.4L210.1,128.2L204.5,128.3L205.8,127.2L203.7,126.5L202.6,124.8L195.7,123.2L196.4,122.7L194.4,122.6L191.9,124.2L190.1,124.2L192.4,122.4L195.5,121.6L200.6,122.5ZM204.9,120.5L203.2,118.9L203.6,117.6L204.2,117.7L204.9,120.5ZM602.4,122.4L601.5,124.1L600.2,120.9L603,117.4L603.9,118L602.4,122.4ZM629.3,99.7L629.5,100.4L628.4,101.6L627.6,101L626,102.6L624.7,102L625.9,99.9L627,100.1L627.8,99.3L629.3,99.7ZM429.2,96.7L427.8,97.5L428,98L426,98.9L424.5,97.8L429.2,96.7ZM407.4,96.6L408.5,97.3L412.6,97.4L412.3,98L409.4,98.2L407,97.4L407.4,96.6ZM391,91.5L390.2,94.8L384.9,92.8L385.1,91.7L391,91.5ZM378.4,85.6L379.6,87L379.3,89.6L377.6,90.2L376.9,89.7L376.3,86.1L378.4,85.6ZM642,93.7L641.2,95.3L641.5,96.3L640.5,97.7L637.9,98.7L634.4,98.8L631.6,101.1L630.2,100.3L630.2,98.8L622,100.2L624,101.7L622.7,105.1L621.4,105.9L620.4,105.2L620.9,103.4L618.8,101.4L620.7,100.8L625.2,97.1L629.2,96.5L631.4,96.9L633.4,93.4L634.8,94.3L638.9,91.6L640.1,89.1L639.8,86.9L640.6,85.6L642.7,85.2L643.8,89.6L641.9,91.7L642,93.7ZM379.1,83.7L378.5,85.2L377.6,84.8L377.1,83.5L378.8,82L379.1,83.7ZM647.8,79.7L649.2,80.1L650.6,79.2L651.1,81.5L648.1,82L646.4,84L643.2,82.6L642.1,84.8L639.9,84.9L639.6,82.9L640.6,81.3L642.8,81.2L643.9,76.9L647.8,79.7ZM232.7,74.9L236,75.1L234.3,76.1L231.2,74.5L232,73.9L232.7,74.9ZM236.4,69.8L231,68.3L234.3,68.6L236.4,69.8ZM113,71L108.7,70.3L105.9,68.4L103.9,68L103.3,66.5L108.5,67.4L113,71ZM247.7,66.6L246.4,68.4L247.7,67.7L249.1,68.1L248.4,68.8L253,69.5L252.4,71L253.8,70.6L254.7,72.9L253.9,74.7L251.6,74.4L252.1,72.7L251.5,72.5L249.2,74.2L248,74.2L249.4,73.2L247.5,72.7L241.5,72.8L241.2,72.2L242.4,71.5L241.5,71L243.2,69.7L245.3,66.6L246.5,65.4L249.2,64.8L247.7,66.6ZM94.6,59.9L96.5,59.8L95.9,62L97.6,63.6L93.9,61.2L93.6,59.7L94.6,59.9ZM647.3,66.5L649.3,70L646.4,69.4L645.1,72.3L647.1,74.3L647,75.7L645.5,74.5L644.2,76.1L643.8,70.3L644.4,66.1L643.2,64.1L643.4,61.4L645.2,60.5L644.4,59.5L645.3,59.3L647.3,66.5ZM346.4,63.5L342.9,64.7L340,64.4L341.7,62.3L340.6,60.2L344.9,57.7L346.5,57.7L348.7,58.9L347.6,60.3L347.9,61.7L346.4,63.5ZM385.4,56.8L384.2,58.4L382.1,57.3L381.8,56.4L384.7,55.8L385.4,56.8ZM54,53.8L52,54.5L50.7,53.1L53.5,52.1L55.7,52.8L54,53.8ZM354,50.7L351.9,52.9L356.1,52.6L355.6,54.3L353.8,56.1L355.8,56.2L357.8,58.8L359.1,59.1L360.9,62.1L363.4,62.5L363.1,63.8L362.1,64.4L362.9,65.4L361.1,66.5L354.1,66.6L352.8,67.5L350.9,67.3L349.5,68.1L348.4,67.7L351.4,65.6L353.2,65.1L350,64.8L349.5,64L351.6,63.4L350.5,62.3L350.8,61L353.8,61.2L354.1,60L352.7,58.8L350.3,58.4L349.8,57.9L350.6,57L349.9,56.4L348.8,57.4L348.7,55.5L347.7,54.4L348.4,52.4L350,50.7L354,50.7ZM28.8,48.2L27.6,48.5L25.1,47.6L28.6,47.4L28.8,48.2ZM196.2,42.6L193.9,43.7L192,43.1L193.5,42.2L196.2,42.6ZM16.5,40.4L22.6,41.4L20.9,42L16.9,41.4L16.5,40.4ZM189.7,36.7L190,37.6L191.1,37.3L196.7,39.1L196.9,40L199.8,40.5L198,41.2L194.9,40.7L193.8,39.8L189,41.9L188.3,40.7L185.6,40.9L187.3,39.9L188.2,36.5L189.7,36.7ZM331,35.1L330.5,36.4L332.8,37.7L330.2,39.3L322.7,41L314.5,40.1L316.4,39.2L312.1,38.2L315.6,37.8L315.5,37.2L311.3,36.8L312.7,35.5L315.7,35.2L318.8,36.5L321.9,35.4L324.4,36L327.7,34.9L331,35.1ZM208.3,33.7L206,33.8L205.5,32.8L206.4,31.7L209.8,32L209.6,33.1L208.3,33.7ZM0,30.1L10.1,33.6L10,34.8L11.3,35.3L10.9,33.9L16.3,34.2L20.2,36L18.2,36.9L14.9,37.1L14.9,39.1L14.1,39.5L8,38.2L7.6,37.3L3.3,37.2L2.2,36.5L2.6,35.8L0.2,36.3L1.1,37.2L0,38L720,38.1L717.4,38.9L714.8,38.8L718.7,42L718.5,43.4L714.7,43L707.4,44.7L701.4,47.3L700.7,48.2L697.8,46.9L692.6,48.4L691.7,47.7L689.8,48.5L687.1,48.3L684,51.5L684.1,52.3L686.4,52.8L686.1,55.7L684.3,55.8L683.4,57.4L684.2,58.3L680.7,59.3L680,61.6L677.1,62.1L676.5,64.1L673.6,66L670.9,57.2L671.8,54.5L673.5,53.3L673.6,52.3L676.7,51.9L687.3,45.7L688.9,42.9L686.5,43.1L685.3,44.7L680.2,46.9L678.6,44.5L673.4,45.1L668.4,48.5L670.1,49.7L662.5,50.4L662.7,49L659.6,48.7L657.1,49.7L651,49.3L644.4,49.9L630.3,58.5L633.4,58.8L634.4,60L636.3,60.5L637.6,59.5L639.8,59.6L642.7,61.8L642.8,63.5L641.2,65.5L640.1,71.1L636.4,75.4L629.7,81.2L627.1,82.4L625.8,82.4L624.6,81.4L619.9,84.1L619.4,86.2L615.1,88.5L614.8,89.6L616.7,90.8L618.9,94.4L618.9,96.7L618.2,97.8L613,99.2L613.1,96.6L612.2,94.5L613.7,94.2L612.4,92.5L611.4,92.1L610.6,92.7L609.4,91.8L610.4,90.7L610.6,88.9L608.5,88.1L602.1,90.2L603.2,89.3L602.8,88.5L604.3,87.2L603.3,86.1L598,89.5L596.1,89.6L595.1,90.5L596.1,91.9L597.8,92.2L597.8,93.1L599.4,93.7L601.6,92.3L604.7,93.1L605,94.1L602.2,94.7L598.3,98.2L600.5,99.3L603.8,104.6L603.8,106.1L602.5,106.6L604.2,108.3L603.4,111.5L602.3,111.7L597.3,118.9L591.8,122.4L589.5,122.7L588.3,123.6L587.6,122.9L586.5,123.9L581.6,125.2L580.9,127.3L579.8,127.4L579.3,126L579.7,125.2L577,124.6L573.4,126.6L571.8,128.5L571.3,129.9L574.7,134.6L577.8,137.4L578.7,141.1L578.4,144.7L570.3,150.8L569.6,149.5L570.2,148.2L567,146.7L565.2,143.6L563.4,142.7L561.7,142.7L562,141.2L560.2,141.2L558.4,149.5L559.7,149.6L560.9,153.1L565.9,156.9L566.8,158.3L567,162.4L568.5,165.4L567,165.5L562.8,162.5L560.4,157.4L560.2,155.1L557,151.2L556.7,152.4L556.3,151.3L557.5,145.1L556.9,143.9L557,141.8L554.3,134.1L550.7,136.6L548.4,135.9L549.1,133.4L548.7,131.6L547.1,129.3L547.3,128.5L546.2,128.3L544.7,126.7L542.8,122.5L541,122.4L540.5,124.3L538.1,123.9L537.8,124.6L534,125L534.1,126.5L533,127.7L530.1,129L524.4,134L524.4,134.9L520.7,136.2L520,137.7L520.6,142L519.7,143.9L519.7,147.3L518.7,147.4L517.8,148.9L518.4,149.6L516.6,150.1L515.1,152.1L513.2,150.2L509.7,142.5L508.9,138.8L507.1,136L505.3,125.3L502.3,126.5L500.9,126.2L498.3,123.8L499.3,123.1L498.7,122.3L494.9,120.1L492.7,117.2L483,117.8L474.8,116.5L473.9,114.1L473,113.7L469.4,115L463,112.3L460.2,107.7L459.2,108L457.9,107.4L457.1,108.1L456,108L457.6,112.6L460.3,114.6L460.2,116.1L461.6,118.5L462,116L463.2,116.4L462.8,118.7L463.6,120L468,119.8L472.7,115.2L472.8,118.1L473.7,119.5L477.5,120.9L479.6,123.4L477,127.1L475.7,127.5L475.4,130.1L473.2,130.9L472.6,132.2L470.5,132.7L470.5,133.5L464.8,135.2L464.3,136.8L459.1,138.6L457.4,140L451.3,141.4L450,142.6L447,142.7L445.2,137.6L445.3,134.4L441.9,129L438.3,125.4L438.1,122.8L437,120.6L435,119.4L433.9,116.8L430.3,111.9L429.3,111.9L429.8,109L427.8,112.7L424.8,108.3L428.2,115.7L431.4,120.1L431.1,121.8L433.7,124L435,130.8L436.8,132L438.5,136.2L446.6,143.2L446.6,144L445.4,144.5L448.2,147.1L449.2,147.1L462.2,144L462.1,146.7L458.9,154.4L455.5,159.6L453.1,162.3L446.3,167.4L443.2,171.4L440.5,173.1L438.4,177.4L437.6,181L438.9,181.7L438.4,185L441,189.5L441.6,197.4L438.9,201.4L434.8,203.2L429.6,207.6L429.4,209L431.1,212.2L430.9,216.2L425.1,219.5L425.8,220.4L424.4,225.5L416.4,233.5L411.6,235.9L405.1,235.7L399.2,237.6L396.5,235.7L395.9,233.2L396.5,232.9L396.4,231.3L390.4,222.2L388.5,212.2L383.6,204.1L383.6,199.6L385,195.1L387.3,192.1L387.4,189.5L385.8,186.3L386.5,185.1L383.8,178.1L377.6,170.2L379.6,161.9L378.8,160.5L377.9,160.2L377,158.5L371.8,159.5L368.7,155.5L363.7,155.7L356.1,158.6L350.7,157.7L345,159.3L342,158.3L335.1,153.5L334.1,152.4L333.5,150.2L330.3,146.2L326.8,143.7L326.6,140.8L324.8,138.5L327.1,135.7L327.7,131.8L327.4,127.8L325.9,126L326.1,124.2L327.5,122.6L328,120.6L329.8,119L331.1,115.5L334.8,111.9L336.6,111.7L340.9,108.1L340.4,105.6L341.4,102.9L346.2,99.8L348.1,96.5L355.7,97.7L362.9,94.8L370.6,94.6L372.5,93.8L376.8,94.1L379,93.3L380.4,93.5L380.4,94.6L382.2,94.2L381.2,95.2L381.9,96.6L381.6,98.3L380.3,99.3L380.7,100.4L381.7,100.5L383,101.7L390.5,103.5L391.4,105.2L398.2,107.5L400.1,106L399.6,104.5L400.3,103.5L403.1,102.3L405.8,102.7L406.5,103.6L409.8,104.2L410.3,104.9L413,104.8L417.8,106.3L422,104.9L423.4,105.1L423.9,106.1L424.4,105.5L427.5,106.1L429.1,104.9L432,98.7L432.3,96.4L431.6,95.4L432.3,94.7L429.4,94.4L428.1,95.6L425,95.8L423.4,94.7L421.2,94.6L420.8,95.5L419.4,95.7L417.5,94.6L415.3,94.7L412.6,91.6L413.6,90L412.3,89.1L414.6,87.2L417.6,87.1L418.5,85.6L422.3,85.8L427,84L430.3,83.9L436.7,86.1L440.7,86L443.1,84.9L443.4,84.1L442.9,82.7L433.4,77.5L434.8,77.2L436.5,75.5L435.3,74.7L438.2,73.5L429.9,75.5L430,76.7L433.1,77.1L432.7,77.8L427.8,79.3L426.7,78.9L427.1,77.9L424.9,77.3L427.2,76.3L426.6,75.8L423.5,75.3L423.3,74.6L421.5,74.8L419.3,77.9L417.7,78.2L417.1,80.6L415.4,82.8L416.2,84.8L418,85.4L417.6,85.9L415.2,86L412.7,87.7L412.1,86.4L409.8,86.1L407.4,86.6L408.8,87.8L407.8,88.1L406.7,88.1L405.6,87L405.3,87.5L406.7,89.6L405.9,90.1L408,91.6L408.1,92.7L406.2,92.2L406.8,93.2L405.6,93.4L406.3,95.2L405,95.2L403.3,94.3L402.2,91.4L398.8,87.5L399.1,84.6L392,81L390.4,79.5L389.8,77.8L388.5,77.5L387.9,78.4L387.3,77.7L387.9,76.8L386.3,76.5L384.7,77.2L385.2,79.8L390.3,84.1L391.8,84.1L392.3,84.5L391.8,84.9L397,87.7L396.6,88.4L393.7,87.1L392.9,88.4L394.3,89.1L394.1,90.2L393.3,90.3L392.2,92L391.4,92.2L392.2,90.1L390.8,87.9L384.2,84.6L381,82.1L380.4,80.2L377.8,79.3L373.1,81.7L369.1,81.2L366.2,81.9L366.1,84.2L364.2,85.5L361.6,86L359.4,89.4L360.2,90.5L358.6,92.7L357.1,93.1L355.7,94.7L351.3,94.6L349.2,96.1L348.3,95.9L347,94.1L342.2,94.3L342.3,91.5L340.9,90.5L342.5,86.5L342,82.8L341.2,81.9L344,80.5L356.2,81.2L357.2,80L357.6,76L354.1,72.9L351,72.1L350.8,70.6L353.4,70.2L356.8,70.7L356.1,68.4L358,69.3L362.7,67.7L363.3,66.1L367.7,64.8L369.4,61.8L374.2,60.6L376.2,60.9L377.6,60L376.2,57L376.2,54.9L377.1,53.8L381.2,52.5L380.5,54.2L381.8,55.1L379.3,57.1L379.9,58.8L381.9,59.3L381.9,60L385,59.1L388.2,60.5L395.2,58.3L399.3,59.1L399.8,58.3L402.5,57.6L402.2,54.4L403.2,53.2L405,52.5L406.6,54L408.2,53.9L408.9,51.2L406.9,50.8L406.7,49.6L411.7,48.8L416,49L418.2,47.9L416.1,47L405.7,48.3L402.6,46.6L403.1,44.6L402.1,42.8L403.1,41.6L410.8,37.8L410.6,36.9L407.8,36L404.4,36.6L402.4,37.9L402.7,39.2L395.7,42.5L394.2,45.3L397.6,47.8L395.7,50.1L393.7,50.6L391.8,55.8L389.3,55.6L388.2,57.2L385.9,57.3L382.1,50.3L380.7,49.1L376.8,51.4L374.1,51.8L371.3,50.8L370,44.1L371.8,42.8L381.1,39L389.5,32.4L398.4,28.4L406,27.6L409.1,25.9L416.3,25.6L422.6,27.1L420,27.6L422.2,28.9L424.3,28.2L427.5,29.4L433,29.9L442.1,33.1L442.3,34.4L436.8,36L426.4,34.7L429.6,36.2L429.9,39.2L434,40.3L434.3,39.3L433,38.4L434.4,37.7L439.2,39L440.9,38.5L439.5,37L444.2,35L447.9,35.9L449.1,34.5L447.4,33.3L448.4,32.1L446.9,30.9L452.5,31.5L453.6,32.6L451.1,32.9L451.1,34L452.7,34.7L455.8,34.2L456.3,33L467.4,30.3L468.9,30.4L467,31.6L469.5,31.8L477.6,30.2L479.9,31.4L482.2,30.1L480.1,29L481.1,28.3L487,28.9L497,31.8L498.4,30.8L496.3,29.3L493.9,29.1L494.5,28.1L493.4,25.9L497.1,24.1L498.4,22.3L505.2,22.4L505.6,23.6L503.7,25.2L504.9,25.8L505.6,27.2L505.1,30L507.3,31.2L502.6,35.4L504.8,35.7L507.8,34.4L510.1,32.5L508.9,31.3L509.9,30L507.7,29.9L507.2,28.7L508.8,26.7L506.2,25.1L509.8,23.8L509.3,22.3L510.3,22.3L511.4,23.4L510.6,25.3L512.7,25.7L511.8,24.3L515.2,23.5L519.3,23.4L523,24.5L521.2,22.8L521,20.7L533.6,20.1L532,19.1L534.3,17.8L546.5,15.9L553.4,16.2L557.8,15.1L561.5,15.1L564,13.4L568.7,12.6L572.1,13.3L569.4,13.7L573.9,14.1L574.5,15L582.2,14.6L588.3,16.3L587.8,17.3L578.8,19.6L584.2,20.4L586,20L587.1,21.3L591.1,20.5L597.6,20.8L598,21.8L606.4,22.1L606.5,20.5L614,20.9L617.2,21.9L618.1,23.2L616.9,24L619.4,25.6L622.6,26.4L624.5,24.3L627.7,25.2L631.1,24.7L635,25.3L636.5,24.7L639.7,25L638.3,23.2L640.9,22.3L659,23.6L660.7,24.8L665.9,26.3L678,26.3L679.7,27.1L679.4,28.6L681.9,29.1L695.7,28.8L699.2,30.6L701.6,30L700,28.7L700.9,27.8L711.4,28.2L717.2,29.2L0,30.1ZM458.2,85.4L459.2,86.9L460.8,87.5L459.1,87.6L457.7,90.4L458.4,92.8L461.7,94.3L467.7,94.1L467.8,90.1L466.2,89.4L466.7,88L465.4,87.9L465.8,86.2L467.7,86.7L469.5,86.1L467.4,83.8L465.8,84.3L465.6,85.7L465,82.4L462.7,81.7L460.6,78.8L462.6,79L462.6,77.5L466.1,77.5L466.1,74.3L462.4,73.9L458.2,75.2L457.3,76.4L455.4,76.7L453.4,78.8L455.2,80.7L455,82L458.2,85.4ZM168.7,29.8L167.5,30.5L160.4,29.2L163.6,27.7L168.7,29.8ZM0,25L720,26.3L717.8,26.4L717.5,25.8L0,25ZM0,25L4.8,25.5L0,26.3L0,25ZM178.9,29L178.9,31.1L181.6,29.5L184,30.8L183.4,32.3L185.3,33.6L188.8,30.4L189,28.2L194.8,28.7L197.4,29.7L197.6,30.7L196.1,31.7L197.5,32.8L197.2,33.8L193.3,35.2L190.5,35.5L188.5,34.9L185.4,38.4L183,39.8L180.2,39.9L178.6,40.8L178.5,42.1L176.1,42.3L173.7,44L171.5,46.2L170.6,50.1L173.6,50.4L175.4,53.8L178.2,53.4L190,57.4L195.5,57.7L195.1,59.4L195.7,61.4L197.2,63.7L200.2,65.6L201.7,64.9L202.8,62.9L201.8,59.7L200.3,58.7L203.5,57.7L206.9,54.9L206.8,53.6L205.4,51.9L203,50.4L205.3,48.3L203.8,43.4L205.2,42.9L210.7,43.6L212.3,43.1L217.3,45.7L220.8,45.9L221.4,50.1L223.3,50.4L224.7,51.6L227.6,50.5L230.8,47.3L237.2,54.1L236.4,55.3L240.9,57.6L245.3,58.7L246.1,60.4L248.5,61.5L248.6,63.7L242.4,65.9L239.9,67.5L227.2,67.5L225.5,69L223,69.9L217.8,74.4L219.5,74L222.7,71.4L226.9,69.7L229.9,69.5L231.7,70.5L229.8,71.9L231.1,75.5L233.7,76.5L237,76.2L239,74L239.1,75.4L240.4,76.2L229.3,80.9L227.8,80.8L227.7,79.1L231.2,77.4L225.7,77.7L226.1,78.4L219.8,80.6L218.6,81.9L218.3,83.3L219,84.4L219.8,84.4L219.6,83.7L220.2,84.2L220.1,84.7L212.6,86.1L216.1,86.1L212.1,86.5L211.5,87.1L212.1,87.1L211.6,88.6L210.2,90.1L208.9,89L209.9,91.2L208.1,93.6L208.6,92.1L207.5,91.4L207.3,89.7L207.3,91.8L206.1,91.5L207.4,92.2L208.5,96.9L207.3,98.4L201.9,101L197.3,105.1L197.4,107.9L199.9,114.2L199.2,117.6L197.7,117.6L196.6,116.3L194.3,112.2L194.7,110.9L194.1,109.8L191.8,107.8L189.8,108.7L187.2,107.2L181.6,107.4L180.8,107.6L181.6,109.4L179.7,109.8L178.2,109.7L176.7,108.6L172.3,108.6L166.8,111.4L165.3,113.2L165.7,116.3L164.3,123.1L167.4,129.4L171.1,131.7L175.9,130.6L178.5,129.4L179.4,126L185.9,124.9L186.3,126.3L184.8,128.7L184.3,131.5L183.4,131L183.3,134.9L182.1,136.2L190,136L193.2,137.5L193.6,139.4L192.4,145.8L195.6,150L197.1,150.4L200.9,148.8L206.3,150.7L208.7,149.1L209,146.8L210.2,145.8L213.2,145.5L216.5,143.1L217.7,143.8L217.3,144.9L216.1,145.2L216.7,147.1L215.9,148.3L216.6,149.9L217.5,149.7L217.9,148.3L217.2,146.1L219.7,145.2L219.4,144.3L220.1,143.7L220.8,145.1L222.2,145.1L223.6,146.9L227.5,146.7L230.2,147.8L231.4,146.7L236.2,146.6L234.5,147.2L235.2,148.1L238.3,149.2L238.7,150.8L241.8,152L243.1,154.3L245.7,156.1L252.1,156.5L254.2,157.2L256.7,159.7L257.4,159.6L259,164.2L260.1,164.5L260.1,165.9L258.6,167.6L259.2,168.2L262.8,168.5L262.8,170.5L264.4,169.2L270.2,171.1L271.2,172.3L270.8,173.4L273.2,172.8L277.1,173.8L280,173.7L285.6,177.6L288.8,178.3L290.5,182.7L289.7,186L282.7,194.1L281.5,203.7L280.5,207.2L278.4,209.8L278.1,211.9L276.5,212.7L276,213.9L270.7,214.7L264.7,217.8L263,219.8L262.2,225.3L258.6,230L255.5,232.5L252.4,236.8L250.1,237.9L247.6,237.7L244.4,236.9L243.1,235.8L243,236.9L245.6,238.6L245.3,240L246.5,240.8L246.4,241.8L244.5,244.4L241.5,245.4L235.3,245.7L235.7,249.4L234.5,250.1L232.5,250.3L230.5,249.6L229.8,250.1L230,252.1L231.4,252.7L232.5,252.1L233.1,253.1L229.6,255L228.9,258.1L227,258.1L225.4,259.1L224.8,260.6L226.8,262.1L228.7,262.5L228,264.3L225.7,265.4L224.4,267.7L221.7,269.5L222.4,271.5L223.7,272.7L221.1,272.6L218.3,273.8L218,275.7L214.9,275.1L210.1,272.5L208.8,265.3L209.6,263.4L211.7,261.9L208.7,261.3L210.6,259.5L211.3,256.2L213.5,256.9L214.6,252.8L213.2,252.2L212.6,254.7L211.3,254.5L212.6,247.9L213.6,246.5L212.8,242.3L213.7,242.2L217.1,232.8L217,225.7L218.2,223.3L219.7,207.5L219.3,204.7L217.2,203.5L217.1,202.7L208,197.3L207.5,195.1L200.5,182.4L197.5,180.3L198.1,179.4L197.2,177.5L200.5,173.3L200,172.4L199.3,173.4L198.1,172.5L198.1,170.1L198.8,169.8L199.8,166.5L202.3,165.2L202,164.6L202.8,164.5L203.1,162.7L204.1,162.6L205.7,160.3L205,159.8L205,154.6L203.6,153L203.1,151.9L203.6,151.4L201.8,150L200.9,150.1L199,151.8L200,152.9L198.2,153.6L197.9,152.4L193,151.1L192.7,149.9L190,147.8L189.8,148.9L188.7,148.1L188.7,146.5L188.1,146.2L188.6,145.8L184.7,142.2L185.4,142L185,141.4L183,141.7L177.5,140.1L173.3,136.8L170.6,135.6L166.9,136.7L153,131.4L149,128.1L148.5,127.1L149.2,126.9L149.5,125.2L147.9,122.5L143.2,117.7L141.5,116.8L141.4,115.1L139.2,113.7L138.7,112.3L137.6,112.1L135.5,110.1L133.7,105.7L130.4,104.4L130.7,107.7L136.8,114.7L138.7,119.4L139.7,119.5L141.1,121.6L139.9,122.4L139.4,121.1L135.6,118.5L135.4,116L129.9,112.6L130.9,112.5L131.7,110.9L129,108.9L125.4,101.9L123,99.9L118.8,98.8L111.2,87.4L111.6,84L110.9,82.5L112.2,77L110.6,71.6L113.8,71.9L114.8,73.8L115.3,73.3L114.3,70L108.7,67.2L105.1,66.3L104,64.6L104.3,63.3L101.7,62.5L101.4,60.9L99,59.4L98.9,58.4L96.1,57L95.5,55.3L92.9,53.6L91.8,51.8L86.7,51.6L80.3,48.9L74.9,47.8L72.1,48L65.8,46.2L63.5,46.7L64,48L56.6,49.7L56.3,48.5L57.2,46.5L59.3,45.9L58.8,45.4L52,49.3L53.4,50.3L51.5,51.7L47.4,53.2L46.9,54L43.8,55.1L43.1,56L30.4,59.2L30.1,58.9L36.4,56.2L38.9,56L44.6,52.9L45.9,50.2L41.9,51.2L40.6,50.1L40,50.9L39.3,49.9L36.1,50.7L36.3,48.7L35,48L32.4,48.4L29.3,47L29.3,45.9L27.8,45L30.9,41.7L33.9,41.9L38.5,40.5L38.1,39.6L37,39.2L38.4,38.4L34.5,39.3L30.1,39.1L27.2,38.6L23.8,36.7L31.1,34.8L32.7,34.8L32.4,35.8L36.6,35.8L29.2,31.9L26.5,31.3L27.6,30.2L31.1,30.2L33.7,29.3L34.1,28.3L36.2,27.3L43.8,26.4L46.8,25.3L49.9,25.7L51.3,26.6L55.6,26.3L55.5,26.8L58.5,27.1L72.8,27.7L87,30.2L91.2,28.7L94.1,29L100.4,27.6L101.8,28.4L103.3,28L103.7,27L108.5,29L111.1,27.7L111.4,29.2L114.6,28.3L117.1,28.4L124.8,30L129.5,30.2L132.2,31.2L129.4,32.2L133,32.6L140.1,32L142.2,33.2L144.4,32.2L142.4,31.4L143.7,30.7L147.7,30.4L151.3,32L157.1,32.7L163.1,32.4L162.9,31.2L164.7,30.8L167.8,31.5L167.7,33.4L169,31.8L170.6,31.9L171.5,29.9L167.1,27.8L167.2,25.6L169.6,24.2L174.2,25.4L177,27.6L175.2,28.6L178.9,29ZM131.7,21.8L130.7,22.7L135.1,22.1L137.9,23.1L140.2,22.1L142,22.7L143.6,24.7L144.6,23.9L143.2,21.8L147,21.8L149.2,22.7L151.1,26L158,27.9L157.8,28.8L154.5,29L155.8,29.8L155.1,30.5L148.1,29.6L133.4,30.9L132.3,30L127.8,29.7L125.3,28.1L135.2,27.3L124.2,26.9L123.1,26.2L127.8,25.4L121.2,24.9L124.3,22.6L129.6,21.4L131.7,21.8ZM151,21.2L149.2,22.5L146.1,21.1L151,21.2ZM207.3,21.8L207.5,22.3L201,22.5L198.2,21.3L198.3,20.6L199.3,20.5L203.9,20.7L207.3,21.8ZM186.9,21.7L188.5,22.9L190.3,21.3L195.4,20.5L198.8,22.6L198.5,23.9L204.4,22.5L211.5,24.5L211.8,25.3L215.5,24.9L217.6,26.2L222.4,27L226.1,29.6L222.4,30.6L230.3,32.3L233.2,34.1L236.3,34.3L235.7,35.7L232.2,38L226.6,35.2L224,35.5L223.7,36.6L229.4,39.2L230.7,41.2L230,42.7L222.4,40.5L227.7,44.1L218,42.2L215.5,41.2L216.2,40.6L210.3,38.6L210.4,39.2L204.6,39.5L202.9,38.9L204.2,37.4L212.1,37.1L211.4,36.4L214.7,33.4L214.1,32.5L210.3,30.9L206.3,30.2L207.5,29.7L202.1,27.7L197.4,28.5L190.1,28.1L182.6,27.2L181,26.5L183.1,25.6L180.2,25.6L179.6,23.5L181.1,21.7L188.3,20.4L186.9,21.7ZM159.3,20.3L165.2,20.5L165.8,21.1L163.9,22L166.9,22.9L166.6,24.7L161.4,25.3L155,23L155,22.3L159.1,22.6L156.9,21.3L159.3,20.3ZM647.2,21.6L639.7,21.3L644.1,20.3L647.2,21.6ZM173.6,22.5L171.5,24L169.2,23.9L168,21.1L171,19.7L179,20.3L176,22.1L173.6,22.5ZM119.1,25.2L113.8,26.2L112.8,25.3L108.1,24.3L112.1,20.6L110.2,19.4L124.9,19.6L129,21.1L121.6,23L119.1,24.4L119.1,25.2ZM661.5,17.8L659.2,18.6L652.2,17.7L652.7,17L661.5,17.8ZM172.8,18L171.7,18.8L166.4,18.1L167.4,17.2L170.3,16.7L172.8,18ZM650.2,16.9L648.6,18.4L637.9,18.8L634,17.5L635,16.1L637.7,15.7L650.2,16.9ZM163,14.6L164.5,15.5L163.7,18L160.4,18.2L158.2,17.9L158.3,16.7L155,16.9L154.9,15.3L163,14.6ZM143.6,15.6L144.4,16.3L148.2,16.1L148.6,17L147.4,18L135.6,19.2L132.5,19.2L132.3,18.6L136.4,17.7L124.6,17.6L129.2,15L141.9,17.1L139,15.1L140.8,14.4L142.9,14.6L143.6,15.6ZM475.1,26.6L467.4,26.5L466.8,25.6L463.2,25.1L462.9,24L465,23.5L464.9,22.4L468.9,20.7L467,20.5L471.8,18.7L471.3,17.8L482.3,15.5L492.4,14.4L496.3,14.1L497.7,14.9L483.2,17.5L477,19.4L470.8,23.3L471.2,24.9L475.1,26.6ZM170.6,13.8L176.8,14.4L178.5,15.1L178.1,15.9L181.6,16.8L197.7,16.6L199.9,17.3L200.3,18.2L196.1,19.1L180.5,19L175.2,18.3L174.2,16.2L172.2,15.4L165.8,14.5L166.5,13.7L170.6,13.8ZM127.6,12.7L127.3,14.2L125.8,14.9L117,16.2L114.3,15.8L121.8,13L127.6,12.7ZM172.3,13L167.7,12.9L167.1,12.3L171.2,12.4L172.3,13ZM139.6,12.6L135.9,13.2L132.9,12.5L134.5,11.9L140.3,12L139.6,12.6ZM409.4,12.3L405,13.1L401.5,12.6L402.8,12.1L401.6,11.5L405.8,11.1L406.6,11.8L409.4,12.3ZM140.7,10.8L134.9,11.2L137,10.3L140.7,10.8ZM168.3,11.9L163.8,11.8L162.7,10.3L168.9,11.2L168.3,11.9ZM159.9,11.3L160.7,12.2L149.6,11.2L151.6,10.6L149.2,10.2L149,9.4L158.4,10.4L159.9,11.3ZM570.2,11.4L558.9,12.2L562.5,9.5L564.2,9.3L570.7,10.6L570.2,11.4ZM396.5,8.6L403.1,10.1L398.1,10.9L396.9,12.3L395.2,12.7L394.2,14.4L391.8,14.5L387.5,13.2L389.3,12.5L382.4,10.3L380.9,8.7L386.3,8L387.4,8.7L390.3,8.7L391,8L394,7.9L396.5,8.6ZM410.9,7.2L414.8,7.9L411.9,9L406,9.2L400.2,8.9L394.7,7.4L400.9,6.8L403.8,7.3L405.8,6.7L410.9,7.2ZM462.3,6.9L455.2,8L453,7.5L454.1,6.9L449.7,6.8L456.6,6.4L457,7L460.1,6.2L463,6.6L462.3,6.9ZM559.9,10.2L549.9,9.9L546.6,9.1L545.1,7.7L542.4,7.3L551.9,5.5L560.4,8.4L559.9,10.2ZM186,8.7L188.4,9.3L181.9,11.4L178.4,11.6L174.2,11.3L172.1,10.5L172.1,9.8L173.7,9.2L170.1,9.3L166.6,7.7L169.4,6.2L171.4,6L170.5,5.6L175.2,5.5L177.7,6.6L184.4,7.4L186,8.7ZM223,1.8L236.3,2.7L236.2,3.3L224.7,5L229,5L221.1,6.8L217.6,8.4L206.2,9.4L208.9,9.6L207.6,10L209.2,10.9L200.5,13.6L204.2,14L204.2,14.4L198.9,15.6L181,15.1L180.8,14.1L184.5,13.6L183.5,12.2L190,12.9L187.3,11.6L184.1,11.3L189.2,10L189.8,9.3L187,8.5L186.1,7.5L193.2,7.8L196.3,7.1L184.8,7L181.3,6.3L176.8,4.2L189,2.7L193.6,3.4L195.2,2.3L201.4,1.7L223,1.8ZM305.8,1L318.3,2.5L314.6,3.3L296.2,3.6L310.3,4.4L314.2,3.8L315.9,4.5L313.7,5.7L328.5,4.2L334.5,4.6L335.6,5.4L326.3,7.3L319.9,7.6L324.5,7.7L320.6,10.5L320.7,12.7L323.1,14L316.6,14.7L320.3,15.8L320.8,17.5L318.7,17.7L321.3,19.4L316.8,19.6L319.1,20.4L318.5,21.1L312.9,21.4L315.4,22.7L315.4,23.6L311.4,22.8L310.4,23.3L315.7,25.1L316.5,26.7L312.9,27.1L308.9,25.1L309.6,26.5L307.3,27.5L315.3,27.7L304.5,31.1L296.4,31.8L291.6,34.6L287.3,36L280.4,37.1L278.7,38.3L278.6,39.7L277.6,41L274.4,42.6L275.2,44.2L273.2,47.8L270.4,47.9L267.5,46.3L263.5,46.3L256.7,40.7L255.4,37.6L252.7,35.8L253.4,34.3L252.1,33.6L254,31.3L257,30.5L258.3,28.1L253.1,29.4L250.6,28.8L250.5,27.4L251.3,26.4L257.2,26.9L252,24.9L248.3,24.7L250.6,22.8L245.3,18.6L242.8,17.8L242.8,17L237.5,15.8L223,15.9L217.2,14L226.5,13.2L213.4,11.9L213.7,11.1L228.6,9.2L229.4,8.5L224,7.8L235.5,5.4L234.7,4.5L245.6,3.6L251.7,3.6L253.9,4.2L259.2,3.1L271,4.7L266.2,3.6L266.5,2.7L282.8,0.9L305.8,1Z","w":720,"h":284,"sc":2,"latTop":84},"us":{"regions":{"east":"M793.7,604.2L800.5,597.7L805.1,600.1L793.7,604.2ZM777.4,558.3L779.8,562.4L783.3,563.1L781.7,563.9L779.5,562.7L777.4,558.3ZM710.8,468.8L714.2,475L765.8,471.5L767.3,476L769.7,475.6L768.7,466L770,464.9L780.5,466.3L787,486.3L794.9,499.6L804.6,511L806.1,513.6L805,517.2L806.6,521.9L822.1,549L823.8,574.5L822.7,572.9L821.8,573.7L820.9,583.7L824,577.8L823.8,580.3L821.6,586.6L816.4,593.2L819.7,586.1L806.9,589.7L805.5,588.9L805.3,585L800.6,577.8L793.1,574.2L791.9,575.4L786.5,564.2L783,561.3L781.4,562.6L779.2,558.4L781,558.5L780.4,552L778.5,553.2L779.5,555.9L777.3,557.8L765.2,540.9L767,541L770.6,535L770.6,531.9L769,531.7L769.7,533.8L767.9,533.5L767.6,530.8L764.7,529.8L764.2,531.7L767.4,534.3L765.1,539.2L761.9,533.4L760.7,526.1L762.7,529.5L761.9,527.3L763.6,520.7L761.9,510.2L758.9,505.1L755,504.9L754,506.1L752.9,503.1L746.1,498.3L745.3,494.9L742.8,494.1L739.3,489.9L732.2,486.7L727.4,487.4L725.8,489.7L726.4,492.2L722.7,492.3L716.3,497.4L715.7,496L714.3,497.8L711.8,498L714.2,499.9L720.1,496L713.7,500.8L710,499.1L707.4,499.8L706.2,495L707.6,499.1L708.1,496.6L705.7,493.6L688.8,486.2L678.4,486.1L663.7,490.1L666.3,486.4L664.6,484.7L665.1,480.9L660.3,477L660.7,474L710.8,468.8ZM689.2,379.7L734.9,373.7L731.6,379L731.7,381.5L738.4,385.4L741.1,385.4L748.3,396.2L761.9,405.8L761.6,407.7L765.7,411.8L771.3,414.4L774,422.7L778.7,425.8L781.4,433.4L786.9,434.7L784.7,438.9L783.3,438.7L783.6,441.1L781.4,442.3L782.9,444.6L780.7,447L782.4,447.1L781.3,454.4L778.3,460.2L779.9,459.9L780.1,466.1L770,464.9L768.7,466L769.7,475.6L767.3,476L765.8,471.5L713.2,474.2L708.3,464.8L708.6,457.1L705.9,450.1L706.7,443.2L709.6,439.9L707.3,438.8L707.8,436.5L702.5,427L689.2,379.7ZM938,116.1L937.9,114.5L939.8,115.7L939.2,116.8L938,116.1ZM936.3,112.2L936.5,111.3L937.3,112.6L936.3,112.2ZM931.4,119.2L932.7,117.1L934.3,119.4L933,120.8L931.4,119.2ZM910.2,150.1L907.8,149.2L907.5,147.2L903.6,143.5L890.9,102.4L891.8,101.2L894.8,103.1L894.3,99.3L897.3,98.8L895.2,96.3L900,86.1L897.7,79.7L899.9,73.8L899.1,67.5L905.9,47.6L908.8,47.5L910,51.5L912.5,52.3L919.6,47.6L919.7,45.9L922.6,45.8L929.7,49.7L938.7,79.9L944.6,79.9L946.1,87L949.5,89.7L949.8,88.1L952,88.1L957.1,94.8L955,99.4L953.8,100.3L952.8,98.6L951.5,99.6L952.4,100.5L949.6,103.1L951.1,104.1L950.2,105.6L946.8,104.3L946.3,107.5L944,108.4L943.8,110.3L941.4,109.7L942.2,113L938.9,113.7L937.4,111.9L938.1,109.7L935.4,111.3L937,114L936.3,116.8L937.3,119.8L934.5,117L934.5,114.7L931.9,114.3L931,110.1L928.5,112.6L929.7,113.9L928.9,118.7L930.2,122.9L928.6,123.2L927.1,126.5L927,124.7L924.8,124.8L924.4,127.8L923.5,127L919.7,132.2L918.1,130.9L915.1,134.1L914.8,137.5L912.8,138.3L912.9,142.3L911.2,143.3L910.2,150.1ZM927.7,186.8L930.2,186.4L931.5,184.3L933,186L930.7,187.6L927.7,186.8ZM918.3,188.3L921.3,184.4L923.8,186L924.2,185.1L924.6,186.7L919.6,189.2L918.3,188.3ZM871,167.6L902.9,160.7L906.2,156L909.5,154.8L911.2,158.5L914.3,158.4L913.8,160.4L910.6,162.2L910,168.6L911.8,167.4L915,169L917,171.2L916.4,173.3L919.4,174.4L921.7,177.7L925.5,177.8L928.8,175.1L926.2,170L923.6,170L926.7,169.7L930.1,174.2L930.9,178.5L930.6,179.8L929.7,177.6L924.7,179.9L916.1,187.6L920,183.3L919.6,179.8L917.9,179.4L917.7,181.7L915.4,182.8L915.4,185.3L912.8,186.4L911.6,182.9L907.7,181L905.5,176L882.3,182.5L871.2,184L871,167.6ZM849.2,245.8L850.8,241.4L854.8,238.7L854.8,236.9L860.6,230.8L853.7,226.4L849.9,220.8L851.5,216.1L849.6,213.8L853.2,205.9L855,204L870.1,209L869.2,216.4L866.9,218.3L866.6,221.4L868,222.5L871.5,221.5L873.2,237.3L871.2,244.6L867.1,250.9L864.4,258.6L862.6,259L862.9,253.8L860.3,253.1L858.6,254.3L850.4,249.5L849.2,245.8ZM863.3,349.7L870.9,343.2L870.3,335.7L868.6,332.1L870.7,335.7L871.3,344.1L863.3,349.7ZM755.5,334L794.2,328.7L858.8,315.9L868.4,331.7L864,327.6L859.7,318.9L856.8,316.9L855.9,317.5L858.4,318.9L862.3,326.4L859.3,323L860,324.7L854.4,322.8L857.3,325.6L855.3,326.7L853.3,325.7L854.8,327.4L850.1,326.4L853.3,327.6L848.7,330.8L845.6,328.1L845.5,325.1L845,328.3L847.4,332.7L858,329.2L859.9,336.6L860.2,329.5L861.9,328.7L864.9,331.9L865.7,336.1L863,337.9L859.7,344.3L853.4,344.7L850.9,342L853.1,340.5L850.1,342.1L851.6,344.7L843,343.4L844.4,345L853.4,345.8L854.2,347.1L852.7,351.9L849.6,355L845.9,353.5L846.2,354.7L850.5,355.8L854.8,352.9L855,351.4L856.9,353.2L858,353.1L857.1,351.8L858.7,352.1L859.2,353.5L855.9,360.3L853.7,358.3L853.1,360.2L856.1,360.9L862.9,350L856.1,362.4L853.1,360.6L846.8,362.6L838,370.5L834.5,376.7L833.4,384.1L829.2,383.5L822.8,386.1L798.1,368.4L777.6,371.5L777.5,368.8L774.1,365.4L772.4,367.1L772,364.7L747.2,367L734.9,373.7L712.7,376.8L712.6,371.4L717.3,369.2L717,366.7L719.2,363.8L726.3,361.7L731.6,356.5L734.6,355.9L735.7,351.7L737.2,352.1L740.1,348.3L741.8,350.7L746.1,345.9L750.7,345.5L752.4,341.1L755.7,339.8L755.5,334ZM756.1,209L767.5,200.3L768.6,206.4L840.9,192.1L843.2,194.8L846.3,195.3L849.7,202.4L853.9,202.5L855,204L849.6,213.8L851.5,216.1L849.9,220.8L853.7,226.4L860.6,230.8L854.8,236.9L854.8,238.7L850.8,241.4L846.5,241.9L844.9,244.6L764.5,259.9L756.1,209ZM871.2,184L882.3,182.5L898.7,177.7L902.1,192.8L890.9,197.9L885,199.4L884.7,198.4L881.9,202.6L874.1,208.3L872.3,206L875.7,202.6L874.1,201L871.2,184ZM733.2,294.8L737.9,293.5L738,290.5L739.9,289.3L738.6,285.4L741.4,279.5L744,282.7L746,281.3L744.6,277.8L746.4,273.1L748.1,273L749.8,269.4L751.7,270.6L753.7,269.4L758.8,263L760.9,246.6L758.9,241L761.1,239.2L764.5,259.9L782.3,256.9L784.1,268.5L789.7,261.4L792.3,261.6L794.2,256.7L797,258.6L800.4,258.3L800.4,256.6L804.5,253.4L807.7,255L810.8,254.4L810.6,256.4L813.9,260.3L812.9,264.9L802.6,259.1L802.9,266L796.6,276.6L794,275L790.3,285.9L783.8,282.9L782.6,290.6L776,305.1L777.5,306.3L775.9,308.1L776.6,309.3L768.8,313.7L767,312.7L766.7,315.4L761.3,318.1L758.5,316.2L755.4,319.7L753.4,320.1L748.2,316.7L746.8,314.7L747.9,313.7L740.9,311.1L733.2,300.7L733.2,294.8ZM844.9,244.6L846.5,241.9L850.8,241.4L848.6,245.5L849.3,249.3L852.8,252.5L856.8,260.7L861.3,262.7L863.7,270.3L852.6,272.5L844.9,244.6ZM825.9,267L827,265.3L829.7,267.2L827.9,269.9L825.9,267ZM847.3,281.5L847.7,279.6L849,282.2L847.3,281.5ZM782.3,256.9L844.9,244.6L852.6,272.5L863.7,270.3L862.5,280.5L851.6,285.3L852.5,281.9L851.2,281.8L851.9,280.3L849.9,281.2L849.6,279.5L851.2,278.7L849.7,277.8L850.2,275.4L848.9,278.3L847.7,275.6L847.6,278.7L846.1,279.2L841.4,274.1L842.6,273.6L842.5,270.7L846.4,271.3L841.6,268.4L840.3,269.8L840.8,265.9L842.3,266.1L841.6,263.9L839,266.3L839.4,261.7L840.1,262.9L841.9,262.2L841.8,260L841.1,262.1L839.3,259.3L840.2,254.7L842.9,253.3L842.6,248.9L840.5,249.9L841.6,251.7L839.2,254.5L838.3,252.4L838.5,255.8L836.8,254L837.6,257L836.3,258.8L833.5,257.8L838,262.7L836.2,268.8L838.1,274L841,276.7L839.9,278.3L841.6,278.7L843.8,284.2L841.2,281.9L840.8,283.3L838.3,281.3L834.6,281.5L833,279L833.8,281.3L832.2,280.7L829.9,277.6L826.1,279.8L825.6,276L829.7,267.2L827,265.3L825.9,267L819.4,265L818.2,264.2L818.7,261.5L813.2,260.2L810.1,255.4L810.8,254.4L807.7,255L804.5,253.4L798.6,258.6L794.2,256.7L792.3,261.6L789.7,261.4L784.1,268.5L782.3,256.9ZM886.1,110.5L885.8,105.4L887.8,103.3L890.5,103.9L890.9,102.4L903.6,143.5L907.5,147.2L907.8,149.2L910.2,150.1L909.5,154.8L906.2,156L902.9,160.7L884.1,164.8L881.7,161.7L882.7,158.5L880.6,145.8L883.1,133L881.8,127.9L885.1,126.3L887.9,122.1L885.6,116.8L886.1,110.5ZM868.9,217.2L868.5,220.3L866.6,221.4L866.9,218.3L868.9,217.2ZM767.5,200.3L776.4,192.1L780.3,186.1L775.5,180.1L774.8,176L783.8,171.7L795.8,170.3L799.8,171.9L811.4,167.8L819.6,159.9L818.1,154.9L816.9,154.4L819.3,152.5L814.7,150.3L815,146.4L820.5,141.3L828.6,127.9L834.4,123.1L857.6,117.8L859.2,127.3L861.4,130.5L861.3,139.5L864.1,145.3L863.9,149.7L865.6,148.3L867.1,150.3L871,167.6L870.6,183.2L874.1,201L875.7,202.6L872.3,206L874.1,208.3L872.2,212L873,213L877.1,208.5L881.6,208.4L882.7,206.7L890.9,204.2L896.5,198.7L895.6,200.6L899.5,201.8L903.1,198.9L885.7,213L871.7,219.3L869.2,216.4L870.1,209L855,204L853.9,202.5L849.7,202.4L846.3,195.3L843.2,194.8L840.9,192.1L768.6,206.4L767.5,200.3ZM855.5,283.8L862.5,280.5L861.3,284.3L859.2,285.8L856.6,301.3L854.2,304.2L852.6,296.6L853.7,287.9L855.6,285.9L854.2,285.2L855.5,283.8ZM747.1,313.2L748.2,316.7L753.4,320.1L755.4,319.7L758.5,316.2L761.3,318.1L766.7,315.4L767,312.7L768.8,313.7L776.6,309.3L775.9,308.1L777.5,306.3L776,305.1L782.6,290.6L783.8,282.9L790.3,285.9L794,275L796.6,276.6L802.9,266L802.6,259.1L812.9,264.9L813.9,260.3L816.6,260.2L818.7,261.5L818.2,264.2L826.9,267.6L828.2,271.6L827.1,273.8L825.1,274L824.5,278.6L825.8,280.9L829.6,278.7L831.9,282.6L838.2,282.9L840.5,285.2L845.9,287.3L845.1,289.3L846.2,293.2L845.1,294L842.3,293.8L833.9,287.2L842.2,294.6L846.4,294.9L845.5,296.1L847.8,297.3L848,300.4L845.1,298.9L846.9,301.5L844.5,302.6L848.6,304.6L849,307.5L847.3,308.7L842.9,306L841.9,303.8L836.6,304.6L840.5,305.7L841.3,304.4L842.2,307.4L846.3,310.5L849.3,310.1L849.8,308.1L854.4,308L858.8,315.9L780.3,331.1L719.8,338.7L729,334.2L729.8,331.5L733.1,330.3L735.2,324.6L741.2,320.4L747.1,313.2ZM734.9,373.7L747.2,367L772,364.7L772.4,367.1L774.1,365.4L777.5,368.8L777.6,371.5L798.1,368.4L822.8,386.1L816.3,392.2L813.5,398.8L813.6,403.6L811,407.9L806.9,408.6L807.4,410.8L802.9,415.1L802.1,414.5L802.5,416.8L800.6,419L794.9,422.9L792.2,422.9L793,426.9L790,428.8L788.3,427.5L787.4,428.4L789.5,429.8L785.3,434.5L781.4,433.4L778.7,425.8L774,422.7L771.3,414.4L765.7,411.8L761.6,407.7L761.9,405.8L748.3,396.2L741.1,385.4L738.4,385.4L731.7,381.5L731.6,379L734.9,373.7ZM857.6,117.8L886.1,110.5L885.6,116.8L887.9,122.1L885.1,126.3L881.8,127.9L883.1,133L880.6,145.8L882.7,158.5L881.7,161.7L884.1,164.8L871,167.6L870.3,166.5L867.1,150.3L865.6,148.3L863.9,149.7L864.1,145.3L861.3,139.5L861.4,130.5L859.2,127.3L857.6,117.8ZM910.5,182.8L911.6,182.9L912.8,186.4L911.8,187.6L910.5,184L911,187.2L909.1,188.3L910.5,182.8ZM906.7,196L907,194.3L907.8,195.9L906.7,196ZM901.7,193.5L902.2,191.1L898.8,178L905.5,176L909.9,183L909.3,184L906.7,181.2L907.6,190.7L901.7,193.5Z","midwest":"M640.3,229.8L644.9,231.4L651.9,227.6L685.6,223.9L692.5,284.3L691.3,285.7L692.2,289.1L693.7,289.3L693.5,291.6L687.5,294.5L682.9,294.1L683.6,298.2L678.7,305.1L677.1,305.1L676,311L674.1,312.8L669.8,310.7L668.2,307.9L664.4,316.1L659.7,313.6L655.3,318.7L650.6,315.6L648.3,316.5L646.7,315L646.7,318.3L645.3,316.8L642.7,317.7L641.3,316.7L640.9,320.2L638,317.4L639.5,317.5L638.7,314.3L640.5,311.8L639.4,310.3L640.2,308.2L641.5,308.6L646.8,296.6L643.5,287.9L645,283.6L640.3,229.8ZM393.9,271.9L453.9,274.6L509.9,275.2L513.1,278.1L516.5,277.7L517.3,281.4L516.1,281L513.5,285.8L517.3,289.1L518.5,293.2L522.6,294.4L522.8,343.8L458.9,343.6L389.7,340.7L393.9,271.9ZM479.5,70.7L510.8,70.8L510.7,62.2L513.7,62.5L515.6,64.1L518.6,76.5L530.7,78.8L531.5,81.3L536.5,80.5L538.2,78.6L543.7,78.5L549.1,80.2L548,82L551.1,82.2L553.4,87.3L554.9,86.6L554.9,84.2L558.1,84L559.7,86.7L565.9,89.3L565.8,90.7L570.6,89.6L576,85.7L578.1,88.9L587.6,88L591.8,90.6L597.6,89.5L579,99.5L558.9,119.4L560.2,121.1L559,120.2L555.9,122.3L556.4,135.6L550.1,139.9L547.6,144L547.5,147.3L549.3,147.4L551.3,149.9L549.7,153.6L549.3,165.9L553.6,169.9L556.9,170.1L563.9,174.9L564.9,177.8L572.3,182.2L575.6,187.1L576.3,193.3L490.6,195.2L490.8,154.3L487.1,151.7L484.4,147.3L488.8,142.5L489.3,136.5L485.5,123.3L484.9,102.5L480.5,89.4L481.4,77.7L479.5,70.7ZM376.9,65.7L431.2,69.3L479.5,70.7L481.4,77.7L480.5,89.4L484.9,102.5L485.5,123.3L488.6,130.9L489.1,139.9L432.2,138.3L371.1,134.3L376.9,65.7ZM369.1,155.7L371.1,134.3L432.2,138.3L489.1,139.9L488.8,142.5L484.4,147.3L487.1,151.7L490.8,154.3L490.6,195.2L488.2,195.2L489.5,197.9L488.8,201.5L490,201.5L490.8,203.9L487.5,211.9L490.6,218.3L488,217.9L486.6,214.7L477.9,210.1L467.8,209.4L464.3,211.7L456.8,206.2L365.3,201L369.1,155.7ZM502,261.9L530.6,261.8L570.9,259.6L572.8,261.1L576.5,264.7L575.2,270.5L578.1,279.5L589.7,289.9L591.3,297.3L593.4,298.3L594.9,296.1L601,298.4L597.6,309.3L597.6,313.2L605.6,318.5L605.2,320.3L607.1,319.7L613.3,324.3L615.4,331L613.8,333.4L616.7,338.9L618.6,340L618.8,338.2L621.8,340.3L620.2,349.5L617.4,348.6L616.3,352.2L615.6,349.8L614,350.3L615.4,354.2L613.6,355.9L615.1,356.7L612.1,357.7L614.2,360.1L612.4,363.1L600.2,364L605.2,357.3L603.6,352.2L523,355.3L522.6,294.4L518.5,293.2L517.3,289.1L513.5,285.8L516.1,281L517.3,281.4L516.5,277.7L513.1,278.1L508.2,274.5L508.4,272.3L503.3,264.5L503.6,262.4L502.1,263.2L502,261.9ZM576.5,264.7L576.5,260.9L581.2,257.8L581.5,254.5L583.6,251.8L583.7,247.9L580.7,244.7L581.6,240.8L591.3,237.7L595.5,231L595.5,223.8L591.6,221.6L587,215.4L634.2,212.4L634,216.8L640.3,229.8L645,283.6L643.5,287.9L646.8,296.6L641.5,308.6L640.2,308.2L639.4,310.3L640.5,311.8L638.7,314.3L639.5,317.5L638,317.4L639.4,319.7L637.3,323.1L639,327.3L632.2,329.8L633.1,336.9L624.4,334.1L620.6,337.5L621.2,339.9L618.8,338.2L618.6,340L616.7,338.9L613.8,333.4L615.4,331L613.3,324.3L607.1,319.7L605.2,320.3L605.6,318.5L597.6,313.2L597.6,309.3L601,298.4L594.9,296.1L592.7,298.5L590.2,294.4L589.7,289.9L578.1,279.5L575.2,270.5L576.5,264.7ZM490.6,195.2L576.3,193.3L576.5,196.3L579.2,198.7L577.4,201.6L579.9,210.5L585.6,212.4L591.6,221.6L595.5,223.8L595.5,231L591.3,237.7L581.6,240.8L580.7,244.7L583.7,247.9L583.6,251.8L581.5,254.5L581.2,257.8L576.5,260.9L576.5,264.7L570.9,259.6L530.6,261.8L502,261.9L499.9,258.5L501.2,255.1L500.7,248.2L499.5,248.1L499.3,241.9L496.4,239.9L495.9,230.2L493.5,228.5L491.1,221.5L491.4,218.4L487.6,213.3L490.8,203.9L490,201.5L488.8,201.5L489.5,197.9L488.2,195.2L490.6,195.2ZM621.2,339.9L620.6,337.5L623.1,334.2L633.1,336.9L632.2,329.8L639,327.3L637.3,323.1L639.4,319.7L641.5,319.4L641.3,316.7L642.7,317.7L645.3,316.8L646.7,318.3L646.7,315L648.3,316.5L650.6,315.6L655.3,318.7L656.7,315.7L660.8,313.4L664.4,316.1L668.2,307.9L669.8,310.7L674.1,312.8L676,311L677.1,305.1L678.7,305.1L683.6,298.2L682.9,294.1L687.5,294.5L693.5,291.6L693.7,289.3L692.2,289.1L691.3,285.7L693.7,283.2L696.4,284.6L698.5,283.2L701.7,285.5L703.9,289.8L710.2,290.2L713.9,292.7L716.2,290.6L720.6,292.4L727,287.9L728.4,291.7L732.8,293.7L734.1,298.3L733.2,300.7L736.9,304.4L736.4,305.6L740.9,311.1L747.1,313.2L741.2,320.4L735.2,324.6L733.1,330.3L729.8,331.5L729,334.2L719.6,339.2L644.8,346.1L640.8,345.4L641.4,349.5L616.9,351.3L617.4,348.6L620.2,349.5L621.2,347.2L621.2,339.9ZM615.6,351.5L614.4,349.7L615.6,349.8L615.6,351.5ZM677.1,130.8L682,132.3L679.8,133.4L677.1,130.8ZM662.4,138.6L663,134.8L664,134.8L664.5,138.1L662.4,138.6ZM656.6,149.6L658,149.5L658.2,151.3L656.6,149.6ZM651.9,227.6L655.1,224.2L659.8,210.2L659.4,200.2L652.4,184.3L653.8,180.1L651.9,174.9L655.2,168L654.7,161.1L657.1,158.7L657.1,154.9L661.1,153.5L664.8,147.2L663.9,155.9L665,157.2L666.3,152L666.1,157.6L667.8,153.2L667.3,145.5L674.2,141.9L671.2,140.3L670.5,138.3L672.9,134.4L671.7,133.8L675.4,132.7L680.6,135.2L684.6,135.1L686.6,137.8L696.7,139.9L701.3,147L699.1,146.2L698.4,147.2L702.2,153.9L702.4,162.5L699.8,164.4L699.2,169.4L694.4,173.2L694.1,177.1L695.1,178.8L699,180.2L702,176.6L702.1,173L702.5,173.9L703.7,172.6L702.4,172.1L709.9,167.7L713,169.1L721.5,191.2L720.9,199.8L718.5,202.2L717.8,200.5L719.1,198.7L716.3,199.4L715.1,206.5L712.9,207.6L712.5,212.9L708.3,221.7L685.8,225.4L685.6,223.9L651.9,227.6ZM601.4,92.4L613.6,84.4L610.1,88.7L605.2,91.4L606.6,91.7L603.5,93.3L601.4,92.4ZM585.3,123.1L591.3,120.2L594.8,116.8L600.5,115.8L606.9,111.9L618.6,100.5L624.4,99.7L625.9,101.1L622.2,101.8L615.4,111.8L615.6,116.6L620.1,111.5L618.2,114.7L619.7,113L624,112.5L628.3,114.3L633.1,120.8L638.5,119.7L641.8,121.6L642.2,120.6L643.6,121.4L643.2,119L645.3,120.6L651.8,115.2L662,114L670,111L669,112.8L669.8,117.6L675.7,116.8L676.5,118.3L679,116.1L683.4,114.8L684.4,121.5L682.5,123L684.5,122.7L689,126.3L690.2,126.2L689.4,123.8L692.3,123.4L695.2,125.8L694,127.6L685.2,127.2L681.2,128.8L676.5,126.6L675.7,131.6L671.2,128.3L662.9,127.3L660.4,130.5L651.3,131.9L646.8,140L645,138.4L647.3,133.5L645.8,134.9L643.6,134.5L643,137.7L641.4,138.5L639.9,135.4L632.4,153L629.9,151.5L630.2,146.5L627.3,147L628.2,140.2L624.6,137.7L623.1,138.1L622.7,135L611.9,133.8L606.7,131.4L590.3,128L588.3,124.2L585.3,123.1ZM685.8,225.4L708.3,221.7L717.6,225.5L719,223.6L725.6,227.4L733,223.3L737.5,223.2L744.2,215.9L756.1,209L761.1,239.2L758.9,241L760.9,246.6L758.8,263L753.7,269.4L751.7,270.6L749.8,269.4L748.1,273L746.4,273.1L744.6,277.8L746,281.3L744,282.7L741.4,279.5L740.2,281L738.6,285.4L739.9,289.3L738,290.5L737.9,293.5L733.2,294.8L728.4,291.7L727,287.9L720.6,292.4L716.2,290.6L713.9,292.7L710.2,290.2L703.9,289.8L701.7,285.5L698.5,283.2L696.4,284.6L693.7,283.2L692.5,284.3L685.8,225.4ZM641.9,146.3L642.2,144.7L643.9,144.9L642.9,146.9L641.9,146.3ZM581.2,115.2L583.1,114.1L582.8,115.3L581.2,115.2ZM579.1,113L581.1,112.2L582.7,113.4L580.9,114.6L579.1,113ZM560.2,121.1L563.3,121.4L578.3,114.6L579.7,116.1L577,122.8L580.2,120.5L588.3,124.2L590.3,128L606.7,131.4L611.9,133.8L622.7,135L623.1,138.1L624.6,137.7L628.2,140.2L627.3,147L630.2,146.5L629.9,151.5L632.4,153L632,155.7L629,156.6L626.9,162.1L626.8,166.2L630.6,163.3L632.6,158.9L635.8,158.1L637.9,150.9L641.6,147.6L641,152.4L635.5,165.1L635.4,173.6L633.5,175.5L632.5,180.8L633.4,185.3L630.8,195.3L634.1,205.7L634.2,212.4L587,215.4L585.6,212.4L579.9,210.5L577.4,201.6L579.2,198.7L576.5,196.3L574.9,185.5L572.3,182.2L564.9,177.8L563.9,174.9L556.9,170.1L553.6,169.9L549.3,165.9L549.7,153.6L551.3,149.9L549.3,147.4L547.5,147.3L547.6,144L550.1,139.9L556.4,135.6L555.9,122.3L559,120.2L560.2,121.1ZM365.3,201L456.8,206.2L464.3,211.7L467.8,209.4L476.4,209.5L484.7,213.4L488,217.9L491.4,218.4L492.3,225.8L494.2,229.6L495.9,230.2L495.3,231.7L496.9,234L496.4,239.9L499.3,241.9L498.9,244.7L500.1,245.2L499.2,245.8L499.5,248.1L500.7,248.2L501.2,255.1L499.9,258.5L502.3,261.3L502.1,263.2L503.6,262.4L504.7,268.1L507.1,270L508.2,274.5L509.9,275.2L453.9,274.6L393.9,271.9L395.3,249L361.4,246.5L365.3,201Z","south_central":"M648,492.4L651.9,491L652.9,491.8L648,492.4ZM641.6,384L689.2,379.7L702.5,427L707.8,436.5L707.3,438.8L709.6,439.9L706.7,443.2L705.9,450.1L708.6,457.1L708.3,464.8L710.8,468.8L660.7,474L660.3,477L665.4,481.9L664.6,484.7L666.3,486.4L664.7,489.5L655.2,492L659.1,490.2L655.9,487.8L655.4,483.1L653.4,481.7L651.6,490.2L646.5,489.5L642.2,455L643.7,386.2L641.6,384ZM372.5,339.4L443.3,343.1L522.8,343.8L523,355.3L526.8,380.5L526.4,420.7L519.6,418.5L517.3,415.7L512.4,413.5L511.4,415.4L506.5,415.4L506.2,414.2L500.9,416.3L499.2,415.2L496.1,416.1L491.6,419.8L486.2,416L487.1,415.2L485.4,414.7L483.8,416.6L479.4,413.7L477.5,418.8L476.1,418.5L475.4,414.4L471.3,416.6L470.7,414.6L466.5,412.7L463.1,415.8L460.9,414.6L461.7,412.5L459,412.1L458.5,408.7L457.6,409.6L454,408.5L451.7,410.6L448.7,408.2L446.6,409.1L442.5,406.8L438.7,406.8L438.4,404L435.3,401.1L434.9,402.9L429.4,402.6L425.9,398.5L423.9,398.3L425.8,353.9L371.6,350.8L372.5,339.4ZM371.6,350.8L425.8,353.9L423.9,398.3L425.9,398.5L429.4,402.6L434.9,402.9L435.3,401.1L438.4,404L438.7,406.8L442.5,406.8L446.6,409.1L448.7,408.2L451.7,410.6L454,408.5L457.6,409.6L458.5,408.7L459,412.1L461.7,412.5L460.9,414.6L463.1,415.8L467.5,412.8L472.3,416.6L475.4,414.4L476.1,418.5L477.5,418.8L479.4,413.7L483.8,416.6L485.4,414.7L487.1,415.2L486.2,416L491.6,419.8L496.1,416.1L499.2,415.2L500.9,416.3L506.2,414.2L506.5,415.4L511.4,415.4L512.4,413.5L517.3,415.7L519.6,418.5L525.8,421.2L526.9,420.5L528.8,422.8L532.1,421.6L534.8,422.5L535.5,457.9L539.8,463L539.6,467L541.8,469.1L546.1,479.9L545.5,484.5L542.1,491L543.1,502.1L538.9,507.5L540.6,510.6L534.8,511.5L522.2,518.2L524.2,515.5L527.7,514.4L526.7,513.3L522.1,514.3L523.8,510.6L522.5,508.6L520.2,511.2L518.4,510.5L517.4,513.8L519.6,515.1L519.9,519.4L514.7,522.2L514.6,523.9L521.5,518.4L523.1,518.8L510.3,529.5L492,539.2L477.8,551.1L471.8,561.9L470,570.2L474.2,592.2L471.8,581.9L470.1,581.5L471.3,581L469.5,574L470.4,563.6L476.2,551L482.2,544.8L489.2,541.4L489,539.7L484.3,542L483.8,539.9L482.5,539.9L482,544L479.3,546.3L477.2,544.8L473.6,547L475.2,547.7L477.4,546.5L474.1,553L468,551.5L472.7,555.8L469.4,564.3L467.4,565.3L467.3,563.3L465,566L469.2,565.7L468.5,580.3L471.8,588L471.5,591.7L474.3,592.7L474.4,595.1L469.7,596.1L469.7,597.6L466.7,596.6L464.1,593.5L451.8,592.1L447.4,588.6L443.2,588.2L440.1,585.1L434.9,584.3L431.4,574.1L427.9,569.9L428.2,564.8L426.3,563.3L427.1,557.7L419.9,552.1L419,548L412,540.8L411.3,535.8L408.3,532.1L405.1,521.7L398.1,513.5L394.2,511.5L394.2,509.3L393.6,510.6L391.5,506.3L377.8,504.7L373.4,502.6L372.4,504.9L366.4,505.5L362,513.6L362,516.1L359.4,517.5L356.8,521.6L350.7,519.8L348.3,517L337.2,510.9L331.3,505.3L327.7,497.8L328.1,492L325.2,486.9L324.4,481.9L315.8,475.4L306.2,462.7L301.7,459.9L299,453.5L294.9,450.9L295.1,447L362.9,453.3L371.6,350.8ZM523,355.3L603.6,352.2L605.2,357.3L600.2,364L611.9,363.1L613.7,365.2L611.5,365.7L612.7,367.3L608.4,369.4L609,371.2L610.1,370.8L608.4,372.9L609.2,374.5L607,373.8L606.9,377.1L606.6,375.7L604.8,376.8L606.6,377.6L605.1,379.7L607.1,383.2L605.2,383.8L604.6,385.9L603.1,385.7L604,388.7L600.9,390.5L599.8,389.5L600.5,392.4L599.4,393L599.3,391.4L598.4,393L600.4,394.3L598.9,395.3L598.1,394.5L598.6,400.4L597.3,402.4L595.3,401.6L593.9,405.3L592.3,405.2L594.5,405.8L592,407L593.4,409.4L589.7,410.8L591.8,415.1L588.9,415.5L588.9,416.6L591.1,417.7L587.4,417.8L589.3,419.6L587.6,420.4L588.5,421.8L587.6,423.2L588.9,421.8L588.9,424.5L590.9,423.3L589.5,425.1L590.4,427.7L591.4,426.9L590.7,429.8L588.6,430.7L590.1,431.7L589.4,433.1L535,434.7L534.8,422.5L532.1,421.6L528.8,422.8L526.4,420.7L526.8,380.5L523,355.3ZM589.4,433.1L590.1,431.7L588.6,430.7L590.7,429.8L591.4,426.9L590.4,427.7L589.5,425.1L590.9,423.3L588.9,424.5L588.9,421.8L587.6,423.2L588.5,421.8L587.6,420.4L589.3,419.6L587.4,417.8L591.1,417.7L588.9,416.6L588.9,415.5L591.8,415.1L589.7,410.8L593.4,409.4L592,407L594.5,405.8L592.3,405.2L593.9,405.3L595.3,401.6L597.3,402.4L598.6,400.4L598.1,394.5L598.9,395.3L600.4,394.3L598.4,393L599.3,391.4L599.4,393L600.5,392.4L599.8,389.5L600.9,390.5L604,388.7L602.8,386.7L641.6,384L643.7,386.2L642.2,455L646.5,489.5L644.4,490.8L636.2,489.7L629.1,492.3L628.5,490.7L626.2,495.2L623.9,495.5L617.6,484.9L619.6,477.2L582.6,479.2L584,478.2L582.2,473.1L584.6,472.8L583.3,470L583.9,469.2L585.3,470.7L584.4,467L586.4,466L584.2,465.1L586.5,464.8L586.4,462.8L589,461.4L587,461.4L587.4,459.5L592.3,455.5L590.6,454.6L591.8,454.8L593.4,452.2L590.5,452.9L590.4,451.5L593.6,450.9L595.4,448.2L593.6,447.8L593.3,445.5L590.9,444.9L591.2,443.9L593.4,444.5L591.5,443.2L592.5,441.1L590.8,442.6L590.1,441.4L591.8,439.3L589.8,439L591.3,435.6L590.9,433.6L589.8,435.4L588.6,434.8L589.4,433.1ZM611.9,363.1L614.2,360.1L612.2,357.3L615.1,356.7L613.6,355.9L615.4,354.2L614.7,351.5L641.4,349.5L640.8,345.4L644.8,346.1L704.2,340.8L756,333.4L755.7,339.8L752.4,341.1L750.7,345.5L746.1,345.9L741.8,350.7L740.1,348.3L737.2,352.1L735.7,351.7L734.6,355.9L731.6,356.5L726.3,361.7L719.2,363.8L717,366.7L717.3,369.2L712.6,371.4L712.7,376.8L602.8,386.7L607.1,383.2L605.1,379.7L606.6,377.6L604.8,376.8L606.6,375.7L606.9,377.1L607,373.8L609.2,374.5L608.4,372.9L610.1,370.8L609,371.2L608.4,369.4L612.7,367.3L611.5,365.7L613.7,365.2L611.9,363.1ZM637.5,497.4L639,500L638.2,504L637.5,497.4ZM628.5,497.9L631.3,495.4L630.8,499.1L628.5,497.9ZM576.5,511.5L579.9,510.5L582.6,512L580,513.9L576.5,511.5ZM535,434.7L589.4,433.1L588.6,434.8L589.8,435.4L590.9,433.6L589.8,439L591.8,439.3L590.1,441.4L590.8,442.6L592.5,441.1L591.5,443.2L593.4,444.5L591.2,443.9L590.9,444.9L593.3,445.5L593.6,447.8L595.4,448.2L593.6,450.9L590.4,451.5L590.5,452.9L593.4,452.2L591.8,454.8L590.6,454.6L592.3,455.5L587.4,459.5L587,461.4L589,461.4L586.4,462.8L586.5,464.8L584.2,465.1L586.4,466L584.4,467L585.3,470.7L583.9,469.2L583.3,470L584.6,472.8L582.2,473.1L584,478.2L582.6,479.2L619.6,477.2L617.6,484.9L621.2,489.5L622.9,494.5L624.8,495.4L621.2,499.1L618.5,499.8L619,501.1L621.1,500.7L621.9,502.7L623.8,502.3L625.7,497.6L627.9,498.5L626.9,499.9L628.2,501.3L631.1,499.7L629.2,501.8L630.5,502.2L628,503L630.2,503.5L629.7,504.7L628.1,504.1L626.7,507.3L625.4,505.7L625.4,507.5L622.8,507.8L624.1,509.1L622.5,508.2L622.5,509.6L626.3,513.4L630.2,513.1L631.7,514.7L632.4,513.8L634.8,517.2L636.1,516.6L634.2,521.8L631.8,519.9L628.8,523.6L631.1,517.7L628.6,519.1L623.8,515.7L619.8,515.3L612.6,521.1L610.8,517.1L609.8,516.3L608.8,518L608.1,515.4L607.3,516.7L604.9,516.6L603.2,520.7L599.9,522.5L597.9,519.8L591.5,518.6L590.3,517.5L591.6,516L594.6,518.3L594.3,516.3L592.5,514.3L590.2,515.4L589.6,512.7L587.7,513.7L585.7,510.1L583.8,510.2L584.2,507.9L579.1,508.6L580,505.9L572.8,507.9L576.1,511.6L570.6,513.1L553.6,508.2L540.6,510.4L538.9,507.5L543.1,502.1L542.1,491L545.5,484.5L546.1,479.9L541.8,469.1L539.6,467L539.8,463L535.5,457.9L535,434.7Z","mountain":"M145.1,407L148.8,406.9L150.3,405.1L150.2,400.8L147.4,400.1L147,398.6L148.3,394.9L147.5,393.9L148,391.7L152.4,389.1L153.9,380.5L156.8,377L162.8,373.6L158.9,369.3L158.5,363.2L156.2,359.1L157.1,354L158.7,352.8L159.5,331.4L166.6,331.5L168.4,334.8L170,334.9L172.6,331.5L176,313.3L264.6,328L246.8,456.3L208.2,450.5L142.3,411.7L145.1,407ZM277.1,237.2L333.1,244L395.3,249L389.7,340.7L336.7,336.5L264.6,328L277.1,237.2ZM369.1,155.7L361.4,246.5L301.1,240.3L243.5,232.2L257.8,142L320.8,150.9L369.1,155.7ZM264.6,328L315.3,334.3L372.5,339.4L362.9,453.3L295.1,447L294.3,449.3L296.3,452.1L264.2,448.2L262.9,458.4L246.8,456.3L264.6,328ZM198.1,39L284.5,54.8L376.9,65.7L369.4,155.7L320.8,150.9L257.8,142L256,153.9L251.5,146.7L249.9,147.5L249.1,151.2L243.8,151.1L243.3,149.7L239.3,150.1L236.7,148.5L234.6,150.9L228.5,149L227,151.6L224.8,149.1L224.1,141.5L222.5,140.1L220.8,140.7L219.4,138.5L220.2,134.2L216.9,127.4L216.9,121L214.6,118.2L208.1,122.6L205.2,119.7L206.4,117.5L205.8,114.9L209.1,113.1L208.1,107.3L213.4,96.3L208.9,95.6L208.1,93.1L206.8,93.8L200.8,79.7L195.3,74.3L197,74.2L195.8,71.8L196.8,68.7L193.3,61.5L198.1,39ZM197.7,201.1L247.2,209.6L243.5,232.2L277.1,237.2L264.6,328L176,313.3L197.7,201.1ZM170.5,102.4L171.3,98.5L170.1,94.1L183.6,35.9L198.1,39L193.3,61.5L196.8,68.7L195.8,71.8L197,74.2L195.3,74.3L200.8,79.7L206.8,93.8L208.1,93.1L208.9,95.6L213.4,96.3L208.1,107.3L209.1,113.1L205.8,114.9L206.4,117.5L205.2,119.7L208.1,122.6L214.6,118.2L216.9,121L216.9,127.4L220.2,134.2L219.4,138.5L220.8,140.7L222.5,140.1L224.1,141.5L224.8,149.1L227,151.6L228.5,149L234.6,150.9L236.7,148.5L239.3,150.1L243.3,149.7L243.8,151.1L249.1,151.2L249.9,147.5L251.5,146.7L256,153.9L247.2,209.6L200.2,201.7L148.9,190.7L157.9,150.5L161.7,143.3L160.9,141.2L157.9,139.9L157.4,136.6L161.9,129.9L166.6,126.2L166.8,124.1L175.7,112.3L175,109L172,106.8L170.5,102.4ZM100.5,179.2L197.7,201.1L172.6,331.5L170,334.9L168.4,334.8L166.6,331.5L159.5,331.4L158.7,352.8L156.8,356.2L83.3,245.5L100.5,179.2Z","pacific":"M77.2,374.3L81.1,376.9L81.3,379.5L78.9,378.3L79,376.1L77.2,374.3ZM74.7,384.2L78.3,390L75.8,388.7L74.7,384.2ZM56.6,355L63.6,357.8L59.5,358.6L56.9,357.4L56.6,355ZM50.3,355.2L54.1,355.4L54.9,357.8L51.9,358.1L50.3,355.2ZM46.8,353.4L48.6,353.1L49.4,354.4L46.8,353.4ZM32.6,160L100.5,179.2L83.3,245.5L156.8,356.2L156.2,359.1L158.5,363.2L158.9,369.3L162.8,373.6L156.8,377L153.9,380.5L152.4,389.1L148,391.7L147,398.6L147.4,400.1L150.2,400.8L150.7,403.8L148.8,406.9L99.5,401.7L99.7,399.5L97.9,398.1L98.7,387.7L96.5,382.3L87.9,371L82.1,369.3L83,367.2L81.7,362.5L76.4,361.8L71,358.1L65,349.3L48.8,344.3L46.5,340.5L49.8,328.1L46.4,325.7L46.9,320.1L41.6,313.3L39.7,305L34.8,296.1L35.1,289.9L38.1,289L39.7,285.9L39.2,282.7L38.3,281.4L35.1,281L31.4,274.3L33.3,260.8L35.3,260.7L34.7,265.7L39.3,270.3L38.6,265L36.4,261.7L37.3,259L35.8,257.2L39.2,256.3L38.9,254.7L35.7,253.7L34.4,257.6L35.2,259L34.2,258.4L33.2,259.9L28.5,253.7L26.2,253.5L28.5,247.8L20.1,229.8L24,209.2L18.5,197.2L18.9,193.1L27.7,181.7L27.7,178.9L31.3,172.9L31.6,165.8L30.4,164.4L32.6,160ZM71,70.2L72.9,73.5L77,73.8L79.5,76.9L79,86.8L84.9,91.1L93.8,89.9L101.1,91.9L102.8,94.7L112,93.9L115.3,95.9L129.4,94.2L136.2,95.7L138.7,94.8L170.5,102.4L172,106.8L175,109L175.7,112.3L166.8,124.1L166.6,126.2L161.9,129.9L157.4,136.6L157.9,139.9L160.9,141.2L161.7,143.3L157.9,150.5L148.9,190.7L83.7,174.8L32.6,160L31.6,158.4L31.4,151.6L33.8,144.6L32.8,139.9L45.4,120.7L58.3,89.6L62.2,75L63.6,73.9L63.8,68.9L65.7,71.1L71,70.2ZM93.2,50.9L94.9,47.8L95.7,50.9L93.2,50.9ZM95,31L98.5,27.7L99.3,30.6L95.8,31.6L97.4,32.7L97.1,36.6L98.3,35.1L99.6,36.9L98.7,39.7L97.9,37.5L96.7,37.6L96.8,33.1L95,31ZM91,21.2L92.6,21.1L94,22.9L93.4,21.4L95.9,19.9L98.1,21.8L95.6,26.6L91.6,23.8L91,21.2ZM183.6,35.9L170.1,94.1L171.3,98.5L170.5,102.4L138.7,94.8L136.2,95.7L129.4,94.2L115.3,95.9L112,93.9L102.8,94.7L101.1,91.9L93.8,89.9L84.9,91.1L79,86.8L80.1,80L77,73.8L72.9,73.5L72,70.3L68.6,68.5L65.9,69.2L64.2,66.9L63,67.6L65.5,59.8L64.7,65.5L65.6,65.8L65.9,63.1L67.5,62.7L67.2,60.2L69.7,59L65.9,57.2L66.3,53.6L66.8,54.6L70.7,53.9L67.5,50.7L65.8,52.9L67.2,47.5L67.6,34.1L65.5,28.3L66,23.6L68.1,20.5L67.4,19.1L76.9,27.1L85.2,30.8L88.9,30.7L90.2,33L92,33.3L92,35.6L92.7,33.1L94.6,32.9L93.7,33.9L93.9,35L95.3,34L94.3,36L95.3,39.1L91,42.7L92,40.3L91.1,40.4L83.8,48.2L87.7,48.6L88.5,48L84.6,47.6L95.6,39.9L95.7,37.9L96.6,39L92.4,52.4L91.2,53.6L90.2,51.8L91.1,50.1L90.1,50.6L90.5,53.7L89.1,55.2L87.9,51.7L89.1,50.1L87.6,51.3L87,53.6L89.4,55.7L92.8,51.7L93.9,53.2L96.1,51.9L96.1,46.6L97.5,46.2L96.5,44.8L101.5,38.7L100.5,32.6L99.1,33.1L100,36.3L98.2,34.1L98.7,31.6L100.5,32L100.9,30.4L99.5,27.4L97.9,27.5L97.5,26.4L99.1,25.3L100.9,27L101,24.9L102.4,24.4L101.9,20.2L99.6,20.5L98.8,15.5L100,14.4L183.6,35.9Z"},"bbox":[14,10,947,598],"labels":{"east":[806,307.2],"midwest":[542.2,220.3],"south_central":[515.9,437.8],"mountain":[254.6,252.6],"pacific":[97,193.7]}}};

// ═══════════════ WEATHER DESK — แผนที่โลก + agent + โซนผนวก RoadRadar ═══════════════
// ข้อมูลมาจาก backend /api/mt5/weather (พร็อกซีไป /api/weather) — backend ดึง/แคช NatGas weather API ภายนอกให้ (เบราว์เซอร์ดึงตรงไม่ได้: ไม่มี CORS)
// agent = กฎ + สถิติ (ไม่ใช่ LLM) · "ความน่าจะเป็น" = ความเอนเอียงเชิงทิศทางที่ถ่วงด้วยความน่าเชื่อถือ ไม่ใช่ความถี่ที่วัดได้
const wxS={ data:null, err:"", at:0, tryAt:0, busy:false, colorBy:"demand", sel:null, timer:null, built:false, order:null, drag:null };
const WX_BULL="#34d399", WX_BEAR="#f87171", WX_NEU="#475569", WX_SKY="#38bdf8";
const WX_CODE={oni:"ONI",soi:"SOI",pdo:"PDO",pna:"PNA",ao:"AO",nao:"NAO",snow_eurasia:"SNOW",qbo:"QBO",mjo:"MJO",aao:"AAO"};
const WX_SIDE={oni:"r",soi:"b",pdo:"b",pna:"r",ao:"r",nao:"l",snow_eurasia:"r",qbo:"b",mjo:"r",aao:"r",eu_storage:"r",eu_sendout:"l",arb:"l",feedgas:"l"};

function wxEsc(s){ return String(s==null?"":s).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;","\"":"&quot;","'":"&#39;"}[c])); }
function wxMix(a,b,t){ const p=h=>[1,3,5].map(i=>parseInt(h.slice(i,i+2),16)); const A=p(a),B=p(b); return "#"+A.map((v,i)=>Math.round(v+(B[i]-v)*t).toString(16).padStart(2,"0")).join(""); }
function wxSigColor(s){ if(s==null||isNaN(s))return "#334155"; const t=Math.min(1,Math.sqrt(Math.abs(s))); return s>=0?wxMix("#334155",WX_BULL,t):wxMix("#334155",WX_BEAR,t); }
const WX_HOT="#ef4444", WX_COLD="#38bdf8";   // โหมด "สี = อุณหภูมิ": ร้อนกว่าปกติ = แดง · เย็นกว่าปกติ = ฟ้า (ค่า °F ภายใน, เต็มสีที่ ±6°F ≈ ±3.3°C)
function wxTempColor(a){ if(a==null||isNaN(a))return "#334155"; const t=Math.min(1,Math.sqrt(Math.abs(a)/6)); return a>=0?wxMix("#334155",WX_HOT,t):wxMix("#334155",WX_COLD,t); }
function wxBiasColor(b){ return b==="bull"||b==="BULL"?WX_BULL:b==="bear"||b==="BEAR"?WX_BEAR:"#94a3b8"; }
function wxLvColor(v,rev){ const g=WX_BULL,y="#facc15",r=WX_BEAR; if(rev) return v<30?g:v<55?y:r; return v>=65?g:v>=40?y:r; }   // rev = ยิ่งต่ำยิ่งดี (ความเสี่ยง)
// อุณหภูมิจาก API/โมเดลเป็น °F ทั้งหมด (ส่วนต่างจากค่าปกติ ไม่ใช่อุณหภูมิจริง) — แปลงเป็น °C เฉพาะตอนแสดงผล: ส่วนต่าง × 5/9 (ไม่บวก 32) · ค่าที่โมเดล/สีใช้ยังเป็นเดิม
function wxC(v){ return v==null||isNaN(v)?null:v*5/9; }
function wxCs(v,dec){ const c=wxC(v); return c==null?"—":c.toFixed(dec==null?1:dec).replace(/^-(0\.0+)$/,"$1"); }
function wxCtxt(s){   // ข้อความที่ backend สร้างมีเลข °F ฝังอยู่ (เหตุผลของ agent) → แปลงเป็น °C ในข้อความ
  return String(s==null?"":s).replace(/([+\-]?)(\d+(?:\.\d+)?)\s?°F/g,(m,sg,n)=>{ const v=(sg==="-"?-1:1)*parseFloat(n)*5/9, t=v.toFixed(1).replace(/^-(0\.0+)$/,"$1"); return (sg==="+"&&v>=0?"+":"")+t+"°C"; });
}
function wxX(lon){ return (lon+180)*WX_GEO.world.sc; }
function wxY(lat){ return (WX_GEO.world.latTop-lat)*WX_GEO.world.sc; }

// ── โหลดข้อมูล ──
function wxEnsure(){ if(!wxS.busy&&Date.now()-wxS.tryAt>300000)wxFetch(); }
async function wxFetch(force){
  if(wxS.busy)return; wxS.busy=true; wxS.tryAt=Date.now();
  try{
    const r=await fetch("/api/mt5/weather",{cache:"no-store"}); let j=null; try{ j=await r.json(); }catch{}
    if(!r.ok||!j||!j.ok) throw new Error((j&&j.reason)||("HTTP "+r.status));
    const first=!wxS.data; wxS.data=j; wxS.err=""; wxS.at=Date.now(); if(first)wxGo();
  }catch(e){ wxS.err=String(e.message||e); }
  wxS.busy=false; wxBadge();
  if(state.system==="wx")wxRender(); else if(state.system==="combo")renderAll();
}

// ── แท็บ + ฝัง DOM ──
function wxInit(){ wxInjectStyle(); wxInjectDom(); }
function wxInjectDom(){
  const tabs=getEl("systemTabs");
  if(tabs&&!tabs.querySelector('[data-sys="wx"]')){
    const b=document.createElement("button"); b.className="tab"; b.dataset.sys="wx"; b.textContent="🌍 Weather";
    b.addEventListener("click",()=>{ document.querySelectorAll("#systemTabs .tab").forEach(x=>x.classList.remove("active")); b.classList.add("active"); state.system="wx"; renderAll(); });
    const combo=tabs.querySelector('[data-sys="combo"]'); if(combo)combo.after(b); else tabs.appendChild(b);
  }
  const stack=document.querySelector(".stack");
  if(stack&&!getEl("wxPanel")){
    const sec=document.createElement("section"); sec.className="panel collapsed"; sec.id="wxPanel";
    sec.addEventListener("click",wxClick); sec.addEventListener("pointerdown",wxDragStart); sec.addEventListener("keydown",wxGripKey); stack.appendChild(sec);
  }
}
function wxClick(ev){
  const t=ev.target.closest("[data-wxsel],[data-wxcolor],[data-wxrefresh],[data-wxreset]"); if(!t)return;
  if(t.dataset.wxreset!=null){ wxS.order=null; try{ localStorage.removeItem(WX_LS); }catch{} wxRender(); return; }
  if(t.dataset.wxrefresh!=null){ wxS.tryAt=0; wxFetch(true); return; }
  if(t.dataset.wxcolor){ wxS.colorBy=t.dataset.wxcolor; wxRender(); return; }
  if(t.dataset.wxsel){ wxS.sel=(wxS.sel===t.dataset.wxsel)?null:t.dataset.wxsel; wxRender(); }
}
function wxActivate(){ wxEnsure(); wxGo(); wxRender(); if(!wxS.timer)wxS.timer=setInterval(()=>{ if(state.system==="wx"&&!document.hidden)wxFetch(); },300000);
  if(!wxS.ftimer)wxS.ftimer=setInterval(()=>{ if(state.system==="wx"&&!document.hidden)wxfTick(); },30000); }

// ── แผนที่โลก ──
function wxWorldSVG(d){
  const G=WX_GEO.world, W=G.w, H=G.h; let s=`<svg class="wx-svg" viewBox="0 0 ${W} ${H}" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="แผนที่โลกปัจจัยขับสภาพอากาศ">`;
  s+=`<rect width="${W}" height="${H}" fill="#0a1222"/>`;
  [60,30,-30].forEach(la=>{ s+=`<line x1="0" y1="${wxY(la)}" x2="${W}" y2="${wxY(la)}" stroke="#142039" stroke-width=".6"/><text x="3" y="${wxY(la)-2}" fill="#2b3a5c" font-size="6">${la>0?la+"°N":-la+"°S"}</text>`; });
  s+=`<line x1="0" y1="${wxY(0)}" x2="${W}" y2="${wxY(0)}" stroke="#1d2c4a" stroke-width=".8" stroke-dasharray="3 3"/>`;
  for(let lo=-150;lo<=150;lo+=30) s+=`<line x1="${wxX(lo)}" y1="0" x2="${wxX(lo)}" y2="${H}" stroke="#101a30" stroke-width=".5"/>`;
  s+=`<path d="${G.d}" fill="#1e2d52" stroke="#4467a3" stroke-width=".6" stroke-linejoin="round"/>`;
  const us=[wxX(-98),wxY(39)];
  // เส้นไหลอิทธิพล: ดัชนีที่มี contribution → สหรัฐ (ความหนา = ขนาดผลต่อความต้องการแก๊ส)
  (d.drivers||[]).forEach(r=>{ if(r.effect==null)return; const x=wxX(r.lon),y=wxY(r.lat); const mx=(x+us[0])/2, my=Math.min(y,us[1])-Math.min(42,Math.hypot(us[0]-x,us[1]-y)*0.28);
    const col=r.effect>0?WX_BULL:WX_BEAR, w=Math.min(3.6,0.7+Math.abs(r.effect)*6);
    s+=`<path class="wx-flow" d="M${x.toFixed(1)},${y.toFixed(1)} Q${mx.toFixed(1)},${my.toFixed(1)} ${us[0].toFixed(1)},${us[1].toFixed(1)}" fill="none" stroke="${col}" stroke-width="${w.toFixed(2)}" opacity=".55" stroke-linecap="round"/>`; });
  // จุดสหรัฐ (ผลรวมความต้องการ)
  const ag=d.agent||{}; const uc=wxSigColor(ag.weather_signal);
  s+=`<circle cx="${us[0]}" cy="${us[1]}" r="9" fill="${uc}" fill-opacity=".35" stroke="${uc}" stroke-width="1.4"/><text x="${us[0]}" y="${us[1]+3}" text-anchor="middle" font-size="7.5" font-weight="700" fill="#e5e7eb">US</text>`;
  const label=(x,y,side,txt,col,sel)=>{ const dx=side==="r"?9:side==="l"?-9:0, dy=side==="b"?16:side==="t"?-11:3, an=side==="r"?"start":side==="l"?"end":"middle";
    return `<text x="${(x+dx).toFixed(1)}" y="${(y+dy).toFixed(1)}" text-anchor="${an}" font-size="7.6" font-weight="${sel?800:600}" fill="${col}" stroke="#0a1222" stroke-width="2.4" paint-order="stroke" stroke-linejoin="round">${wxEsc(txt)}</text>`; };
  // ปัจจัยขับสภาพอากาศ
  (d.drivers||[]).forEach(r=>{ const x=wxX(r.lon),y=wxY(r.lat); const col=r.effect==null?"#94a3b8":(r.effect>0?WX_BULL:WX_BEAR); const rad=4.6+Math.min(3.6,Math.abs(r.z||0)*1.5); const sel=wxS.sel===r.id;
    const tip=`${r.label}: ${r.value!=null?mt5Num(r.value,r.id==="snow_eurasia"?0:2):"—"} · z ${r.z!=null?mt5Num(r.z,2):"—"} (${r.z_basis||""})${r.effect!=null?" · ผลต่อแก๊ส "+mt5Signed(wxC(r.effect),2)+"°C-equiv":""}`;
    s+=`<g class="wx-pt${sel?" sel":""}" data-wxsel="${r.id}">${r.extreme?`<circle class="wx-pulse" cx="${x}" cy="${y}" r="${rad+4}" fill="none" stroke="${col}" stroke-width="1.2"/>`:""}<circle cx="${x}" cy="${y}" r="${rad.toFixed(1)}" fill="${col}" fill-opacity=".78" stroke="${sel?"#fff":"#0a1222"}" stroke-width="${sel?2:1}"/><title>${wxEsc(tip)}</title></g>`;
    s+=label(x,y,WX_SIDE[r.id]||"r",(WX_CODE[r.id]||r.id.toUpperCase())+" "+(r.value!=null?(r.id==="snow_eurasia"?(r.value/1e6).toFixed(2)+"M":mt5Num(r.value,Math.abs(r.value)>=10?1:2)):""),col,sel); });
  // ปัจจัยตลาด LNG/ยุโรป (สี่เหลี่ยมข้าวหลามตัด)
  (d.edges||[]).forEach(e=>{ if(e.lat==null)return; const x=wxX(e.lon),y=wxY(e.lat),col=wxBiasColor(e.bias),k=4+(e.strength||0)*3; const sel=wxS.sel===e.id;
    s+=`<g class="wx-pt${sel?" sel":""}" data-wxsel="${e.id}"><polygon points="${x},${y-k} ${x+k},${y} ${x},${y+k} ${x-k},${y}" fill="${col}" fill-opacity=".8" stroke="${sel?"#fff":"#0a1222"}" stroke-width="${sel?2:1}"/><title>${wxEsc(e.label+": "+mt5Num(e.value,1)+" "+(e.unit||"")+" · "+(e.context||"")+" · "+(e.bias||""))}</title></g>`;
    s+=label(x,y,WX_SIDE[e.id]||"r",(e.label||"").replace("Export ","")+" "+mt5Num(e.value,e.unit&&e.unit.indexOf("%")>=0?0:1),col,sel); });
  return s+`</svg>`;
}

// ── แผนที่สหรัฐ 5 โซนความต้องการแก๊ส ──
function wxUSSVG(d){
  const U=WX_GEO.us, bb=U.bbox; let s=`<svg class="wx-svg" viewBox="${bb.join(" ")}" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="แผนที่สหรัฐ 5 โซนความต้องการแก๊ส">`;
  const rg={}; (d.regions||[]).forEach(r=>rg[r.id]=r);
  Object.keys(U.regions).forEach(id=>{ const r=rg[id]; const fill=wxS.colorBy==="demand"?wxSigColor(r&&r.ok?r.signal:null):wxTempColor(r&&r.ok?r.anomaly_f:null);
    s+=`<path class="wx-ur" d="${U.regions[id]}" fill="${fill}" stroke="#0a1222" stroke-width="2.4" stroke-linejoin="round"><title>${wxEsc(r?`${r.label}: พยากรณ์ ${r.ok?mt5Signed(wxC(r.anomaly_f),1)+"°C vs ปกติ":"ไม่มีข้อมูล"} · แรงต่อความต้องการแก๊ส ${r.ok?mt5Signed(r.signal,2):"—"} · น้ำหนัก ${Math.round((r.weight||0)*100)}% · R² ${r.oos_r2!=null?r.oos_r2:"—"}`:id)}</title></path>`; });
  Object.keys(U.labels).forEach(id=>{ let [x,y]=U.labels[id]; const r=rg[id]; if(!r)return;
    const NS=40, VS=50, val=r.ok?mt5Signed(wxC(r.anomaly_f),1)+"°":"—";
    const hw=[...val].reduce((a,c)=>a+(c==="."?.3:c==="°"?.45:.6),0)*VS/2+10;   // ครึ่งความกว้างแผ่นไฮไลต์ (ประมาณจากความกว้างหลัก)
    const half=Math.max(hw,[...r.label].length*NS*.25+4); x=Math.max(bb[0]+half+4,Math.min(bb[0]+bb[2]-half-4,x));   // ไม่ให้ป้ายล้นขอบแผนที่
    const g=wxS.colorBy==="demand"?(r.ok?r.signal:null):(r.ok?r.anomaly_f:null);
    const edge=g==null||isNaN(g)?"#64748b":wxS.colorBy==="demand"?(g>=0?WX_BULL:WX_BEAR):(g>=0?WX_HOT:WX_COLD);   // ขอบแผ่น = สีตามเครื่องหมาย (โหมดอุณหภูมิ แดง/ฟ้า)
    s+=`<text x="${x}" y="${y-20}" text-anchor="middle" font-size="${NS}" font-weight="800" fill="#fff" stroke="#0a1222" stroke-width="8" paint-order="stroke" stroke-linejoin="round">${wxEsc(r.label)}</text>`;
    s+=`<rect x="${(x-hw).toFixed(1)}" y="${y-2}" width="${(hw*2).toFixed(1)}" height="56" rx="15" fill="#0a1222" fill-opacity=".84" stroke="${edge}" stroke-width="3.5"/>`;
    s+=`<text x="${x}" y="${y+42}" text-anchor="middle" font-size="${VS}" font-weight="900" fill="#fff" style="font-variant-numeric:tabular-nums">${val}</text>`; });
  return s+`</svg>`;
}

// ── ชิ้นส่วน UI ──
function wxMeter(v,color,labelL,labelR){ return `<div class="wx-meter"><i style="width:${Math.max(2,Math.min(100,v))}%;background:${color}"></i></div>${labelL!=null?`<div class="wx-mlab"><span>${labelL}</span><span>${labelR}</span></div>`:""}`; }
function wxCardsHTML(d){
  const a=d.agent, bc=wxBiasColor(a.bias), pu=Math.round(a.p_up*100), pd=100-pu;
  const rp=a.reliability_parts||{}, kp=a.risk_parts||{};
  const mini=(arr)=>arr.map(([n,v])=>`<div class="wx-mini"><span>${n}</span><b>${v==null?"—":Math.round(v*100)+"%"}</b></div>`).join("");
  return [   // 4 การ์ด คืนแยกกัน — แต่ละใบเป็นช่องที่ลากย้ายได้เอง
    `<div class="wx-card" style="--c:${bc}"><div class="wx-k">ทิศทางที่เอน (≈10-21 วัน)</div><div class="wx-big" style="color:${bc}">${a.bias==="BULL"?"▲ BULL":a.bias==="BEAR"?"▼ BEAR":"◆ NEUTRAL"}</div>
      <div class="wx-sub">คะแนนรวม <b>${mt5Signed(a.score,2)}</b> = อากาศ ${mt5Signed(a.weather_signal,2)}×0.65 + พื้นฐาน ${mt5Signed(a.fundamental_signal,2)}×0.35</div></div>`,
    `<div class="wx-card" style="--c:${WX_SKY}"><div class="wx-k">ความเป็นไปได้ (ทิศราคาแก๊ส)</div><div class="wx-big">${pu}% <span style="font-size:12px;color:var(--muted)">ขึ้น</span> · ${pd}% <span style="font-size:12px;color:var(--muted)">ลง</span></div>
      <div class="wx-split"><i style="width:${pd}%;background:${WX_BEAR}"></i><i style="width:${pu}%;background:${WX_BULL}"></i></div>
      <div class="wx-sub">ถ่วงด้วยความน่าเชื่อถือ · เป็นความเอนเอียง ไม่ใช่ความถี่ที่วัดได้</div></div>`,
    `<div class="wx-card" style="--c:${wxLvColor(a.reliability)}"><div class="wx-k">ความน่าเชื่อถือของสัญญาณ</div><div class="wx-big" style="color:${wxLvColor(a.reliability)}">${Math.round(a.reliability)}<span style="font-size:12px;color:var(--muted)">/100 · ${wxEsc(a.reliability_level)}</span></div>
      ${wxMeter(a.reliability,wxLvColor(a.reliability))}<div class="wx-minis">${mini([["โมเดล",rp.model_skill],["lead",rp.lead_skill],["ensemble",rp.ensemble],["ความสด",rp.freshness]])}</div></div>`,
    `<div class="wx-card" style="--c:${wxLvColor(a.risk,true)}"><div class="wx-k">ความเสี่ยง</div><div class="wx-big" style="color:${wxLvColor(a.risk,true)}">${Math.round(a.risk)}<span style="font-size:12px;color:var(--muted)">/100 · ${wxEsc(a.risk_level)}</span></div>
      ${wxMeter(a.risk,wxLvColor(a.risk,true))}<div class="wx-minis">${mini([["ไม่แน่นอน",kp.uncertainty],["ขัดกัน",kp.disagreement],["ระบอบสุดโต่ง",kp.extreme_regime],["พอร์ต",kp.portfolio]])}</div></div>`
  ];
}
function wxDetailHTML(d){
  const id=wxS.sel; if(!id)return `<div class="wx-detail wx-dim">คลิกจุดบนแผนที่เพื่อดูรายละเอียดปัจจัยนั้น</div>`;
  const r=(d.drivers||[]).find(x=>x.id===id); if(r){
    const line=[["ค่าล่าสุด",r.value!=null?mt5Num(r.value,r.id==="snow_eurasia"?0:3)+(r.extra?" · "+r.extra:""):"—"],["วันที่ข้อมูล",(r.date||"—")+(r.age_days!=null?` (เก่า ${r.age_days} วัน)`:"")],["สถานะ",r.state||"—"],
      ["z-score",r.z!=null?mt5Num(r.z,2)+` (${r.z_basis||""}) · ${r.intensity}`:"—"],["เปอร์เซ็นไทล์",r.pctile!=null?mt5Num(r.pctile,1)+"%":"—"],
      ["อุณหภูมิที่ดัชนีบอกเป็นนัย",r.implied_f!=null?mt5Signed(wxC(r.implied_f),2)+"°C":"—"],["ส่วนที่โมเดลใช้จริง",r.contribution_f!=null?mt5Signed(wxC(r.contribution_f),2)+"°C":"—"],
      ["ผลต่อความต้องการแก๊ส",r.effect!=null?`<b style="color:${r.effect>0?WX_BULL:WX_BEAR}">${mt5Signed(wxC(r.effect),2)} (${r.effect>0?"BULL":"BEAR"})</b>`:"ไม่เข้าโมเดล"],["เชื่อถือได้ (spread)",r.reliable==null?"—":r.reliable?"ใช่":"ไม่"]];
    return `<div class="wx-detail"><h4>${wxEsc(r.label)}</h4>${line.map(([k,v])=>`<div><span>${k}</span><b>${v}</b></div>`).join("")}</div>`; }
  const e=(d.edges||[]).find(x=>x.id===id); if(e) return `<div class="wx-detail"><h4>${wxEsc(e.label)}</h4>${[["ค่า",mt5Num(e.value,2)+" "+wxEsc(e.unit||"")],["บริบท",wxEsc(e.context||"—")],["ทิศ",`<b style="color:${wxBiasColor(e.bias)}">${(e.bias||"").toUpperCase()}</b>`],["ความแรง",Math.round((e.strength||0)*100)+"%"]].map(([k,v])=>`<div><span>${k}</span><b>${v}</b></div>`).join("")}</div>`;
  return "";
}
function wxZoneBar(z){
  const L=z.L,H=z.H,R=H-L||1, pc=v=>Math.max(0,Math.min(100,(v-L)/R*100));
  return `<div class="wx-zbar"><div class="wx-zfill" style="left:${pc(z.no_sell_w)}%;width:${pc(z.no_buy_w)-pc(z.no_sell_w)}%"></div>
    <span class="t old" style="left:${pc(z.no_sell)}%" title="ไม่SELL เดิม ${mt5Num(z.no_sell,3)}"></span><span class="t old" style="left:${pc(z.no_buy)}%" title="ไม่BUY เดิม ${mt5Num(z.no_buy,3)}"></span>
    <span class="t new" style="left:${pc(z.no_sell_w)}%" title="ไม่SELL ใหม่ ${mt5Num(z.no_sell_w,3)}"></span><span class="t new" style="left:${pc(z.no_buy_w)}%" title="ไม่BUY ใหม่ ${mt5Num(z.no_buy_w,3)}"></span>
    <i class="px" style="left:${pc(z.base)}%" title="ราคาสัญญาแรก"></i>
    <em style="left:0">L ${mt5Num(L,3)}</em><em style="left:100%">H ${mt5Num(H,3)}</em></div>`;
}
function wxZoneHTML(d){
  const z=d.zone||{}; if(!z.ok) return `<div class="wx-note">🧭 โซน RoadRadar ยังคำนวณไม่ได้ — ${wxEsc(z.reason||"ไม่มีแผน")}</div>`;
  const dir=z.tilt_pts>0.5?WX_BULL:z.tilt_pts<-0.5?WX_BEAR:"#94a3b8";
  const v=(ok)=>`<b class="${ok?"wx-ok":"wx-no"}">${ok?"✓ ทำได้":"⛔ ห้าม"}</b>`;
  return `<div class="wx-zone">
    <div class="wx-zhead"><b>🧭 โซนใหม่ = แผน RoadRadar ${wxEsc(z.front||"")} × สภาพอากาศ</b><span style="color:${dir}">${wxEsc(z.direction)} (${mt5Signed(z.tilt_pts,1)} จุด)</span></div>
    ${wxZoneBar(z)}
    <div class="wx-zrows pl-mono">
      <div><span>ไม่ BUY</span><s>${mt5Num(z.no_buy,3)}</s> → <b style="color:${WX_SKY}">${mt5Num(z.no_buy_w,3)}</b> <small>(${z.buy_pct}% → ${z.buy_pct_w}%)</small></div>
      <div><span>ไม่ SELL</span><s>${mt5Num(z.no_sell,3)}</s> → <b style="color:${WX_SKY}">${mt5Num(z.no_sell_w,3)}</b> <small>(${z.sell_pct}% → ${z.sell_pct_w}%)</small></div>
      <div><span>ตำแหน่งราคา</span><b>${mt5Num(z.pos,1)}%</b> ของ H–L</div>
      <div><span>BUY ใหม่</span>${v(z.buy_ok_w)} <small>${z.buy_ok===z.buy_ok_w?"(เหมือนแผนเดิม)":"(เปลี่ยนจากแผนเดิม)"}</small></div>
      <div><span>SELL ใหม่</span>${v(z.sell_ok_w)} <small>${z.sell_ok===z.sell_ok_w?"(เหมือนแผนเดิม)":"(เปลี่ยนจากแผนเดิม)"}</small></div>
    </div>
    <div class="wx-fine">${wxEsc(z.note||"")}<br>เส้นประสีฟ้าบนกราฟ RoadRadar = โซนใหม่ · CFD: ไม่BUY ${z.no_buy_cfd_w!=null?mt5Num(z.no_buy_cfd_w,3):"—"} / ไม่SELL ${z.no_sell_cfd_w!=null?mt5Num(z.no_sell_cfd_w,3):"—"}</div></div>`;
}
function wxDriversTable(d){
  const rows=(d.drivers||[]).map(r=>`<tr class="${wxS.sel===r.id?"sel":""}" data-wxsel="${r.id}"><td><b>${wxEsc(r.label)}</b></td><td class="r">${r.value!=null?mt5Num(r.value,r.id==="snow_eurasia"?0:2):"—"}</td><td class="r">${r.z!=null?mt5Signed(r.z,2):"—"}<small> ${wxEsc(r.z_basis||"")}</small></td><td>${wxEsc(r.state||"—")}</td>
    <td class="r">${r.pctile!=null?mt5Num(r.pctile,0)+"%":"—"}</td><td class="r">${r.contribution_f!=null?mt5Signed(wxC(r.contribution_f),2):"—"}</td><td class="r" style="color:${r.effect==null?"var(--muted)":r.effect>0?WX_BULL:WX_BEAR};font-weight:700">${r.effect!=null?mt5Signed(wxC(r.effect),2):"—"}</td><td class="r">${r.date?wxfWhen(r.date)+" · ":""}${r.age_days!=null?r.age_days+" วัน":"—"}</td><td class="r" style="font-weight:700;color:${r.src_weight==null||r.src_weight>=0.999?"var(--muted)":r.src_weight<0.6?WX_BEAR:"#fbbf24"}" title="${r.src_status==="ok"||r.src_status==="soon"?"ข้อมูลตรงเวลา":"เลยกำหนด → agent ลดน้ำหนัก"}">${r.src_weight!=null?Math.round(r.src_weight*100)+"%":"—"}</td></tr>`).join("");
  return `<div class="mt5-tablewrap"><table class="mt5-pos wx-tbl"><thead><tr><th>ปัจจัยขับ</th><th>ค่า</th><th>z</th><th>สถานะ</th><th>%ile</th><th>ส่วนที่โมเดลใช้ (°C)</th><th title="หน่วยเทียบเท่า °C (ส่วนที่โมเดลใช้ × ความไวตามฤดู)">ผลต่อแก๊ส</th><th>ข้อมูลวันที่ · อายุ</th><th>น้ำหนักข้อมูล</th></tr></thead><tbody>${rows}</tbody></table></div>`;
}
function wxEdgesTable(d){
  const rows=(d.edges||[]).map(e=>`<tr data-wxsel="${e.id}" class="${wxS.sel===e.id?"sel":""}"><td><b>${wxEsc(e.label)}</b></td><td class="r">${mt5Num(e.value,2)} <small>${wxEsc(e.unit||"")}</small></td><td>${wxEsc(e.context||"")}</td><td style="color:${wxBiasColor(e.bias)};font-weight:700">${(e.bias||"").toUpperCase()}</td><td><div class="wx-meter sm"><i style="width:${Math.round((e.strength||0)*100)}%;background:${wxBiasColor(e.bias)}"></i></div></td></tr>`).join("");
  return `<div class="mt5-tablewrap"><table class="mt5-pos wx-tbl"><thead><tr><th>ปัจจัยตลาด</th><th>ค่า</th><th>บริบท</th><th>ทิศ</th><th>ความแรง</th></tr></thead><tbody>${rows}</tbody></table></div>`;
}
function wxSkillSVG(d){
  /* rmse_f ในฟังก์ชันนี้ = °C แล้ว */ const c=(d.lead_skill||[]).map(p=>({...p,rmse_f:wxC(p.rmse_f)})); if(c.length<2)return ""; const W=300,H=100,pl=26,pb=16,pt=8,pr=6; const mx=Math.max(...c.map(p=>p.rmse_f))*1.1, n=c.length;
  const X=i=>pl+(W-pl-pr)*i/(n-1), Y=v=>pt+(H-pt-pb)*(1-v/mx);
  let s=`<svg viewBox="0 0 ${W} ${H}" class="wx-svg" style="max-width:340px">`;
  [0,mx/2,mx].forEach(v=>{ s+=`<line x1="${pl}" y1="${Y(v)}" x2="${W-pr}" y2="${Y(v)}" stroke="#182236"/><text x="${pl-3}" y="${Y(v)+3}" text-anchor="end" font-size="7" fill="#5f6b82">${v.toFixed(1)}</text>`; });
  s+=`<polyline class="fx-line" pathLength="1" points="${c.map((p,i)=>X(i).toFixed(1)+","+Y(p.rmse_f).toFixed(1)).join(" ")}" fill="none" stroke="${WX_SKY}" stroke-width="1.8"/>`;
  c.forEach((p,i)=>{ if(i%2===0||i===n-1)s+=`<text x="${X(i)}" y="${H-4}" text-anchor="middle" font-size="7" fill="#5f6b82">${p.lead_days}d</text>`; s+=`<circle cx="${X(i)}" cy="${Y(p.rmse_f)}" r="1.6" fill="${WX_SKY}"><title>วันที่ ${p.lead_days}: RMSE ${p.rmse_f!=null?p.rmse_f.toFixed(2):"—"}°C</title></circle>`; });
  return s+`</svg>`;
}

function wxRender(){
  const p=getEl("wxPanel"); if(!p)return; const d=wxS.data;
  if(!d){ p.innerHTML=`<div class="wx-head"><h2>🌍 Weather Desk</h2></div><div class="wx-note">${wxS.err?`⚠️ โหลดข้อมูลไม่ได้: ${wxEsc(wxS.err)}<br><small>backend ต้องอัปเดตให้มี /api/weather (deploy-plan) และต่อ NatGas weather API ภายนอกได้</small>`:"⏳ กำลังโหลดข้อมูลสภาพอากาศ…"} <button class="wx-btn" data-wxrefresh="1">ลองใหม่</button></div>`; return; }
  const a=d.agent, se=d.season, ens=d.ensemble;
  const ageMin=Math.round((Date.now()-wxS.at)/60000);
  const stale=d.errors&&Object.keys(d.errors).length;
  if(wxS.drag)return;   // กำลังลากอยู่ — ปล่อยแล้วจะเรนเดอร์ใหม่เอง
  const cd=wxCardsHTML(d);
  const head=`<div class="wx-head"><h2>🌍 Weather Desk <small>แผนที่โลก · ปัจจัยขับ · agent · โซน RoadRadar</small></h2>
    <div class="wx-meta">${wxS.err?`<span class="wx-bad">⚠️ รีเฟรชล่าสุดล้มเหลว (${wxEsc(wxS.err)}) — แสดงข้อมูลเดิม</span>`:""}<span>อัปเดต ${ageMin<1?"เมื่อครู่":ageMin+" นาทีก่อน"} (cache ฝั่ง server ${Math.round(d.age)} วิ)</span><span>↕ ลากแถบจุดบนขอบแต่ละช่องเพื่อย้าย</span><button class="wx-btn" data-wxreset="1" title="คืนลำดับช่องเป็นค่าเริ่มต้น (แผนที่โลก+โซนสหรัฐอยู่บนสุด)">↺ จัดเรียงใหม่</button><button class="wx-btn" data-wxrefresh="1">⟳ รีเฟรช</button></div></div>`;
  const B={
  season:`<div class="wx-season">📅 ฤดูกาลเป้าหมาย <b>${wxEsc(se.target_date)}</b> — ${wxEsc(se.label)} · <b>${wxEsc(se.meaning)}</b> · ความไวตามฤดู ${mt5Signed(se.sens,2)} · น้ำหนักโซน: ${wxEsc(se.weights_source)}${stale?` · <span class="wx-bad">ดึงบางส่วนไม่ได้: ${wxEsc(Object.keys(d.errors).join(", "))}</span>`:""}</div>`,
  alerts:wxAlertsHTML(d), c_dir:cd[0], c_prob:cd[1], c_rel:cd[2], c_risk:cd[3],
  fresh:wxFreshHTML(d),
  map:`<div class="wx-box wx-mapbox"><div class="wx-bh"><b>แผนที่โลก · จุดปัจจัยขับ</b><span class="wx-legend"><i style="background:${WX_BULL}"></i>หนุน BULL <i style="background:${WX_BEAR}"></i>กด BEAR <i style="background:#94a3b8"></i>ไม่เข้าโมเดล <b>◆</b> ตลาด LNG/ยุโรป · ขนาด = |z| · เส้นไหล = อิทธิพลต่อสหรัฐ · วงกะพริบ = สุดโต่ง</span></div>${wxWorldSVG(d)}</div>`,
  us:`<div class="wx-box"><div class="wx-bh"><b>สหรัฐ 5 โซนความต้องการแก๊ส</b>
      <span class="wx-seg"><button class="${wxS.colorBy==="demand"?"on":""}" data-wxcolor="demand">สี = แก๊ส</button><button class="${wxS.colorBy==="temp"?"on":""}" data-wxcolor="temp">สี = อุณหภูมิ</button></span></div>${wxUSSVG(d)}
      <div class="wx-fine">ตัวเลข = พยากรณ์ anomaly ${"10–21"} วัน (°C เทียบค่าปกติ 1991-2020) · ${wxS.colorBy==="temp"?`<span class="wx-legend" style="display:inline-flex;vertical-align:middle"><i style="background:${WX_HOT}"></i>แดง = ร้อนกว่าปกติ <i style="background:${WX_COLD}"></i>ฟ้า = เย็นกว่าปกติ</span> (ยิ่งต่างมากยิ่งเข้ม)`:"เขียว = ความต้องการสูงกว่าปกติ · แดง = ต่ำกว่า"} · ขอบเขตโซนเป็นการจัดกลุ่มรัฐโดยประมาณ</div></div>`,
  agent:`<div class="wx-box"><div class="wx-bh"><b>🤖 Agent วิเคราะห์ (กฎ + สถิติ)</b></div><ol class="wx-reasons">${(a.reasons||[]).map(r=>`<li>${wxEsc(wxCtxt(r))}</li>`).join("")}</ol>
      ${a.portfolio?`<div class="wx-pf">พอร์ต: BUY ${a.portfolio.buy_lot} / SELL ${a.portfolio.sell_lot} lot · net <b>${mt5Signed(a.portfolio.net_lot,2)}</b> · equity ${mt5Num(a.portfolio.equity,0)} · ราคาไปผิดทาง 10% ≈ −$${mt5Num(a.portfolio.loss_if_10pct,0)}</div>`:`<div class="wx-pf wx-dim">ยังไม่มีข้อมูลพอร์ตสด — ความเสี่ยงคำนวณจาก 3 ส่วน (ไม่แน่นอน/ขัดกัน/ระบอบสุดโต่ง)</div>`}
      <div class="wx-fine">${wxEsc(a.method)}</div></div>`,
  zone:`<div class="wx-box">${wxZoneHTML(d)}</div>`,
  detail:`<div class="wx-box"><div class="wx-bh"><b>รายละเอียดจุดที่เลือก</b></div>${wxDetailHTML(d)}
      <div class="wx-bh" style="margin-top:12px"><b>ความแม่นยำพยากรณ์ตามวันล่วงหน้า (RMSE °C)</b></div>${wxSkillSVG(d)}
      ${ens?`<div class="wx-fine">GEFS spread: วัน 1-5 = ${wxCs(ens.d1_5_spread_f)}°C (z ${ens.z_vs_recent_baseline}) · วัน 6-10 = ${wxCs(ens.d6_10_spread_f)}°C —ยิ่งสูงยิ่งไม่แน่นอน</div>`:""}</div>`,
  score:wxScoreHTML(d),
  drivers:`<div class="wx-box"><div class="wx-bh"><b>ปัจจัยขับสภาพอากาศโลก (Teleconnections)</b></div>${wxDriversTable(d)}</div>`,
  edges:`<div class="wx-box"><div class="wx-bh"><b>ปัจจัยตลาด (cross-check พื้นฐาน)</b></div>${wxEdgesTable(d)}</div>`,
  sent:`<div class="wx-box"><div class="wx-bh"><b>Sentiment ภายนอก</b></div>${d.sentiment?`<div class="wx-sent"><b style="color:${wxBiasColor((d.sentiment.overall||"").slice(0,4)==="BULL"?"bull":(d.sentiment.overall||"").slice(0,4)==="BEAR"?"bear":"n")}">${wxEsc(d.sentiment.overall||"—")}</b> · ความมั่นใจ ${d.sentiment.confidence!=null?Math.round(d.sentiment.confidence*100)+"%":"—"} · ข้อมูล ${wxEsc(d.sentiment.as_of||"")}</div><p class="wx-sentp">${wxEsc(d.sentiment.summary_th||"")}</p>`:`<div class="wx-dim">ไม่มี</div>`}
      <div class="wx-fine">ที่มา: ${wxEsc(d.source)} · เป็นข้อมูลอ้างอิง ไม่ได้นับเป็นสัญญาณซื้อขาย</div></div>`
  };
  const cells=wxOrder().map(id=>{ const b=WX_BLK.find(x=>x[0]===id); if(!b||!B[id])return "";
    return `<div class="wx-blk wx-${b[1]}" data-wxb="${id}"><button type="button" class="wx-grip" title="ลากเพื่อย้ายช่อง “${b[2]}” (หรือโฟกัสแล้วกดปุ่มลูกศร)" aria-label="ย้ายช่อง ${b[2]}"></button>${B[id]}</div>`; }).join("");
  p.innerHTML=head+`<div class="wx-board">${cells}</div>`;
}

// ── จัดเลย์เอาต์: ลากสลับช่องได้ทุกช่อง (จำลำดับใน localStorage ต่อเบราว์เซอร์) ──
// ทุกช่องอยู่ในกริด 12 คอลัมน์เดียว (คลาสกำหนดความกว้าง/จุดพับตามหน้าจอ) · ลำดับเริ่มต้น = แผนที่โลก + โซนสหรัฐ อยู่บนสุด
const WX_LS="natgas_wx_order";
const WX_BLK=[["map","m8","แผนที่โลก"],["us","m4","สหรัฐ 5 โซนความต้องการแก๊ส"],["season","f","ฤดูกาลเป้าหมาย"],["alerts","f","เตือนแหล่งข้อมูลเลยกำหนด"],
  ["c_dir","q","ทิศทางที่เอน"],["c_prob","q","ความเป็นไปได้"],["c_rel","q","ความน่าเชื่อถือของสัญญาณ"],["c_risk","q","ความเสี่ยง"],
  ["fresh","f","วันที่ของข้อมูล"],["agent","t","Agent วิเคราะห์"],["zone","t","โซนใหม่ RoadRadar"],["detail","t","รายละเอียดจุดที่เลือก"],
  ["score","f","scorecard"],["drivers","f","ปัจจัยขับสภาพอากาศโลก"],["edges","p7","ปัจจัยตลาด"],["sent","p5","Sentiment ภายนอก"]];
function wxOrder(){
  if(!wxS.order){ let s=[]; try{ const j=JSON.parse(localStorage.getItem(WX_LS)||"[]"); if(Array.isArray(j))s=j; }catch{}
    const ids=WX_BLK.map(b=>b[0]), keep=s.filter((id,i)=>ids.includes(id)&&s.indexOf(id)===i);   // ช่องใหม่ที่เพิ่มทีหลังต่อท้าย · ช่องที่เลิกใช้ตัดทิ้ง
    wxS.order=keep.concat(ids.filter(id=>!keep.includes(id))); }
  return wxS.order;
}
function wxSaveOrder(){ try{ localStorage.setItem(WX_LS,JSON.stringify(wxS.order)); }catch{} }
function wxMoveTo(id,toId){ const o=wxOrder(), from=o.indexOf(id), to=o.indexOf(toId); if(from<0||to<0||from===to)return false; o.splice(to,0,o.splice(from,1)[0]); return true; }
function wxDragStart(ev){
  const g=ev.target.closest&&ev.target.closest(".wx-grip"); if(!g||ev.button>0||wxS.drag)return;
  const blk=g.closest(".wx-blk"), board=blk&&blk.parentNode; if(!board)return;
  ev.preventDefault(); const r=blk.getBoundingClientRect();
  wxS.drag={blk,board,id:blk.dataset.wxb,gx:ev.clientX-r.left,gy:ev.clientY-r.top,x:ev.clientX,y:ev.clientY,t:0,raf:0};
  blk.classList.add("wx-drag"); board.classList.add("wx-sorting"); wxOrder();
  document.addEventListener("pointermove",wxDragMove); document.addEventListener("pointerup",wxDragEnd); document.addEventListener("pointercancel",wxDragEnd);
  wxDragLoop();
}
function wxDragMove(ev){ const d=wxS.drag; if(d){ d.x=ev.clientX; d.y=ev.clientY; } }
function wxDragSwap(force){   // ช่องใต้เมาส์ (ไม่ใช่ตัวที่ลาก) → สลับลำดับ · throttle กันกระพริบเมื่อกริดจัดใหม่ใต้เมาส์
  const d=wxS.drag, t=document.elementsFromPoint(d.x,d.y).map(e=>e.closest(".wx-blk")).find(b=>b&&b!==d.blk&&b.parentNode===d.board);
  if(t&&(force||Date.now()-d.t>120)&&wxMoveTo(d.id,t.dataset.wxb)){ d.t=Date.now(); const o=wxS.order; d.board.querySelectorAll(".wx-blk").forEach(b=>{ b.style.order=o.indexOf(b.dataset.wxb); }); }
}
function wxDragLoop(){   // เฟรมละครั้ง: เลื่อนหน้าจอเมื่อชิดขอบ → สลับช่อง → ให้ช่องที่ลากลอยตามเมาส์
  const d=wxS.drag; if(!d)return;
  const m=70, vh=innerHeight, dy=d.y<m?-Math.ceil((m-d.y)/4):d.y>vh-m?Math.ceil((d.y-(vh-m))/4):0; if(dy)scrollBy(0,dy);
  wxDragSwap(false);
  d.blk.style.transform="none"; const r=d.blk.getBoundingClientRect(); d.blk.style.transform=`translate(${d.x-d.gx-r.left}px,${d.y-d.gy-r.top}px)`;
  d.raf=requestAnimationFrame(wxDragLoop);
}
function wxDragEnd(ev){
  const d=wxS.drag; if(!d)return; cancelAnimationFrame(d.raf);
  if(ev&&ev.type==="pointerup"){ d.x=ev.clientX; d.y=ev.clientY; wxDragSwap(true); }   // ตำแหน่งที่ปล่อยจริง ไม่รอเฟรมถัดไป
  document.removeEventListener("pointermove",wxDragMove); document.removeEventListener("pointerup",wxDragEnd); document.removeEventListener("pointercancel",wxDragEnd);
  wxS.drag=null; wxSaveOrder(); wxRender();
}
function wxGripKey(ev){   // คีย์บอร์ด: โฟกัสแถบจุดแล้วกดลูกศรเพื่อเลื่อนช่องทีละตำแหน่ง
  const g=ev.target.closest&&ev.target.closest(".wx-grip"); const k=g&&{ArrowLeft:-1,ArrowUp:-1,ArrowRight:1,ArrowDown:1}[ev.key]; if(!k)return;
  ev.preventDefault(); const blk=g.closest(".wx-blk"), ids=[...blk.parentNode.children].map(b=>b.dataset.wxb), nb=ids[ids.indexOf(blk.dataset.wxb)+k];
  if(nb&&wxMoveTo(blk.dataset.wxb,nb)){ wxSaveOrder(); wxRender(); const n=getEl("wxPanel").querySelector('.wx-blk[data-wxb="'+blk.dataset.wxb+'"] .wx-grip'); if(n)n.focus(); }
}

// ── ผนวก RoadRadar: เส้นโซนใหม่บนกราฟ + การ์ดในแผงแผน ──
function wxZoneForPlan(p){ const z=wxS.data&&wxS.data.zone; return (z&&z.ok&&p&&z.front===p.front)?z:null; }
function wxDrawZoneLines(svg,x0,x1,y,p){
  const z=wxZoneForPlan(p); if(!z)return;
  const mk=(v,txt)=>{ svg.appendChild(el("line",{x1:x0,y1:y(v),x2:x1,y2:y(v),stroke:WX_SKY,"stroke-width":2.2,"stroke-dasharray":"2 4","stroke-linecap":"round"}));
    svg.appendChild(el("text",{x:x0+5,y:y(v)-4,fill:WX_SKY,"font-size":9,"font-weight":"bold","paint-order":"stroke",stroke:"#0a0e1a","stroke-width":3},txt)); };
  mk(z.no_buy_w,`🌦 ไม่BUY ${z.no_buy_w.toFixed(2)}`); mk(z.no_sell_w,`🌦 ไม่SELL ${z.no_sell_w.toFixed(2)}`);
}
function wxPlanCardHTML(p){
  const d=wxS.data, z=wxZoneForPlan(p);
  if(!d) return `<div class="pl-note" style="margin-top:10px">🌦 โซนสภาพอากาศ — ${wxS.err?"โหลดไม่ได้: "+wxEsc(wxS.err):"กำลังโหลด…"}</div>`;
  if(!z) return `<div class="pl-note" style="margin-top:10px">🌦 โซนสภาพอากาศ — ${d.zone&&!d.zone.ok?wxEsc(d.zone.reason||""):"แผนของสัญญาแรกยังไม่ตรงกับข้อมูลสภาพอากาศ"}</div>`;
  const a=d.agent, col=z.tilt_pts>0.5?WX_BULL:z.tilt_pts<-0.5?WX_BEAR:"#94a3b8";
  return `<div class="pl-lines pl-mono" style="margin-top:12px"><div class="pl-card" style="border-left-color:${WX_SKY};grid-column:1/-1"><h3 style="color:${WX_SKY}">🌦 โซนใหม่ (แผน × สภาพอากาศ) · <span style="color:${col}">${wxEsc(z.direction)} ${mt5Signed(z.tilt_pts,1)} จุด</span></h3>
    <div style="display:flex;flex-wrap:wrap;gap:22px;align-items:baseline"><div>ไม่BUY <s style="opacity:.55">${mt5Num(z.no_buy,3)}</s> → <b class="v" style="font-size:20px">${mt5Num(z.no_buy_w,3)}</b></div><div>ไม่SELL <s style="opacity:.55">${mt5Num(z.no_sell,3)}</s> → <b class="v" style="font-size:20px">${mt5Num(z.no_sell_w,3)}</b></div></div>
    <p>agent: <b style="color:${wxBiasColor(a.bias)}">${a.bias}</b> · P(ขึ้น) ${Math.round(a.p_up*100)}% · น่าเชื่อถือ ${Math.round(a.reliability)}/100 · เสี่ยง ${Math.round(a.risk)}/100 — BUY ${z.buy_ok_w?'<b class="pl-ok">✓</b>':'<b class="pl-no">⛔</b>'} · SELL ${z.sell_ok_w?'<b class="pl-ok">✓</b>':'<b class="pl-no">⛔</b>'}${z.changes_status?' <b style="color:#facc15">(ต่างจากแผนเดิม)</b>':''}<br>
    <span style="color:var(--muted)">แสดงเท่านั้น ไม่ส่งคำสั่ง · เส้นประฟ้าบนกราฟ = โซนใหม่ · รายละเอียดที่แท็บ 🌍 Weather</span></p></div></div>`;
}

function wxInjectStyle(){
  if(getEl("wxStyle"))return; const st=document.createElement("style"); st.id="wxStyle";
  st.textContent=`
  #wxPanel{padding:14px 16px;}
  .wx-head{display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;margin-bottom:8px;} .wx-head h2{margin:0;font-size:17px;} .wx-head h2 small{font-size:11px;color:var(--muted);font-weight:400;margin-left:8px;}
  .wx-meta{display:flex;gap:10px;align-items:center;font-size:11px;color:var(--muted);flex-wrap:wrap;} .wx-bad{color:#fbbf24;}
  .wx-btn{background:var(--panel-2);border:1px solid var(--border);color:var(--aqua);border-radius:8px;padding:5px 11px;font-size:11px;cursor:pointer;} .wx-btn:hover{border-color:var(--aqua);}
  .wx-season{font-size:12px;color:var(--muted);background:var(--panel-2);border:1px solid var(--border);border-radius:9px;padding:8px 12px;margin-bottom:12px;line-height:1.5;} .wx-season b{color:var(--text);}
  .wx-card{background:linear-gradient(180deg,#101728,#0d1322);border:1px solid #1c2740;border-left:3px solid var(--c);border-radius:12px;padding:11px 13px;min-width:0;}
  .wx-k{font-size:10.5px;color:var(--muted);margin-bottom:3px;} .wx-big{font-size:23px;font-weight:800;font-family:var(--fx-num);line-height:1.15;margin:2px 0 6px;} .wx-sub{font-size:10.5px;color:var(--muted);line-height:1.4;}
  .wx-split{display:flex;height:9px;border-radius:5px;overflow:hidden;margin:2px 0 6px;background:#1c2740;} .wx-split i{display:block;}
  .wx-meter{height:8px;border-radius:5px;background:#1c2740;overflow:hidden;margin:0 0 7px;} .wx-meter i{display:block;height:100%;border-radius:5px;} .wx-meter.sm{height:6px;margin:0;min-width:70px;} .wx-mlab{display:flex;justify-content:space-between;font-size:9px;color:var(--muted);}
  .wx-minis{display:grid;grid-template-columns:repeat(4,1fr);gap:4px;} .wx-mini{background:#0b1220;border-radius:6px;padding:3px 5px;text-align:center;} .wx-mini span{display:block;font-size:8.5px;color:var(--muted);} .wx-mini b{font-size:11px;}
  .wx-board{display:grid;grid-template-columns:repeat(12,minmax(0,1fr));grid-auto-flow:row dense;gap:12px;margin-top:12px;}
  .wx-blk{position:relative;display:flex;min-width:0;} .wx-blk>*:not(.wx-grip){flex:1 1 auto;min-width:0;margin:0;}
  .wx-m8{grid-column:span 8;} .wx-m4{grid-column:span 4;} .wx-t{grid-column:span 4;} .wx-q{grid-column:span 3;} .wx-p7{grid-column:span 7;} .wx-p5{grid-column:span 5;} .wx-f{grid-column:span 12;}
  @media(max-width:1200px){.wx-t{grid-column:span 12;}} @media(max-width:1100px){.wx-q{grid-column:span 6;}} @media(max-width:1000px){.wx-m8,.wx-m4,.wx-p7,.wx-p5{grid-column:span 12;}} @media(max-width:600px){.wx-q{grid-column:span 12;}}
  .wx-grip{position:absolute;z-index:3;top:-7px;left:50%;width:46px;height:14px;margin-left:-23px;padding:0;border:1px solid var(--border);border-radius:8px;background:radial-gradient(circle,var(--muted) 1.3px,transparent 1.8px) center/8px 8px repeat-x,var(--panel-2);opacity:.5;cursor:grab;touch-action:none;transition:opacity .15s,border-color .15s;}
  .wx-blk:hover>.wx-grip,.wx-grip:focus-visible,.wx-drag>.wx-grip{opacity:1;border-color:${"#38bdf8"};} .wx-grip:focus-visible{outline:2px solid ${"#38bdf8"};outline-offset:2px;}
  .wx-sorting{user-select:none;-webkit-user-select:none;cursor:grabbing;} .wx-sorting .wx-blk:not(.wx-drag)>*:not(.wx-grip){outline:1px dashed ${"#38bdf8"}66;outline-offset:3px;border-radius:12px;}
  .wx-drag{z-index:30;opacity:.94;cursor:grabbing;filter:drop-shadow(0 14px 22px #000a);} .wx-drag>*:not(.wx-grip){outline:2px solid ${"#38bdf8"};outline-offset:0;border-radius:12px;}
  .wx-box{background:linear-gradient(180deg,#101728,#0d1322);border:1px solid #1c2740;border-radius:12px;padding:11px 13px;min-width:0;}
  .wx-bh{display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:6px;margin-bottom:8px;font-size:13px;} .wx-legend{font-size:9.5px;color:var(--muted);display:flex;gap:7px;align-items:center;flex-wrap:wrap;} .wx-legend i{display:inline-block;width:9px;height:9px;border-radius:50%;}
  .wx-svg{width:100%;height:auto;display:block;border-radius:8px;} .wx-ur{transition:filter .15s;} .wx-ur:hover{filter:brightness(1.3);} .wx-pt{cursor:pointer;} .wx-pt:hover circle:not(.wx-pulse),.wx-pt:hover polygon{stroke:#fff;stroke-width:1.8;}
  .wx-flow{stroke-dasharray:4 4;animation:wxflow 2.4s linear infinite;} @keyframes wxflow{to{stroke-dashoffset:-16;}}
  .wx-pulse{animation:wxpulse 1.8s ease-out infinite;transform-box:fill-box;transform-origin:center;} @keyframes wxpulse{0%{transform:scale(.7);opacity:.9;}100%{transform:scale(1.7);opacity:0;}}
  .wx-seg{display:inline-flex;background:var(--panel-2);border:1px solid var(--border);border-radius:8px;overflow:hidden;} .wx-seg button{background:none;border:none;color:var(--muted);padding:4px 9px;font-size:10.5px;cursor:pointer;} .wx-seg button.on{background:var(--panel);color:var(--aqua);}
  .wx-fine{font-size:9.5px;color:var(--muted);margin-top:7px;line-height:1.45;} .wx-dim{color:var(--muted);font-size:11px;} .wx-note{font-size:12px;color:var(--muted);padding:12px;}
  .wx-reasons{margin:0;padding-left:18px;font-size:11.5px;line-height:1.55;} .wx-reasons li{margin-bottom:4px;} .wx-pf{margin-top:8px;padding:7px 9px;background:#0b1220;border-radius:8px;font-size:11px;}
  .wx-detail{font-size:11px;} .wx-detail h4{margin:0 0 6px;font-size:13px;} .wx-detail div{display:flex;justify-content:space-between;gap:10px;padding:3px 0;border-bottom:1px solid #151f35;} .wx-detail span{color:var(--muted);}
  .wx-zone .wx-zhead{display:flex;justify-content:space-between;flex-wrap:wrap;gap:6px;font-size:12.5px;margin-bottom:12px;}
  .wx-zbar{position:relative;height:12px;background:#1c2740;border-radius:6px;margin:6px 4px 30px;} .wx-zfill{position:absolute;top:0;bottom:0;background:${"#38bdf8"}33;border-radius:6px;}
  .wx-zbar .t{position:absolute;top:-4px;width:2px;height:20px;transform:translateX(-1px);} .wx-zbar .t.old{background:#64748b;} .wx-zbar .t.new{background:#38bdf8;box-shadow:0 0 6px #38bdf8;width:3px;}
  .wx-zbar .px{position:absolute;top:-7px;width:0;height:0;border-left:6px solid transparent;border-right:6px solid transparent;border-top:9px solid #fbbf24;transform:translateX(-6px);}
  .wx-zbar em{position:absolute;top:17px;font-style:normal;font-size:9px;color:var(--muted);transform:translateX(-50%);white-space:nowrap;} .wx-zbar em:first-of-type{transform:none;}
  .wx-zrows{display:grid;gap:5px;font-size:11.5px;} .wx-zrows div{display:flex;gap:7px;align-items:baseline;flex-wrap:wrap;} .wx-zrows span{min-width:78px;color:var(--muted);} .wx-zrows s{opacity:.5;} .wx-ok{color:#34d399;} .wx-no{color:#f87171;}
  .wx-tbl td.r,.wx-tbl th:nth-child(n+2){text-align:right;} .wx-tbl tr[data-wxsel]{cursor:pointer;} .wx-tbl tr.sel td{background:#38bdf814;} .wx-tbl small{color:var(--muted);font-size:9px;}
  .wx-sent{font-size:12px;margin-bottom:6px;} .wx-sentp{font-size:11px;line-height:1.55;color:var(--muted);margin:0;}`;
  document.head.appendChild(st);
}

// ═══════════════ FX — ธีมสว่าง/มืด · ตัวเลขนับขึ้น · เฟดเปลี่ยนแท็บ · สไลเดอร์ · เรือบนเส้นทางรอบข้อมูล · สปาร์กไลน์ ═══════════════
// แนวคิดมาจากวิดีโอตัวอย่าง (ปุ่มสลับธีมแบบนุ่ม · ตัวเลขนับขึ้นตามค่าจริง · สไลเดอร์ที่ตัวเลขวิ่งตาม · เรือแล่นบนเส้นทางไปจุดหมาย · เส้นกราฟวาดเข้า · เฟดตอนเปลี่ยนหน้า)
// เป็นชั้นแสดงผลล้วน ๆ — ไม่แตะข้อมูล/การคำนวณใด ๆ · ปิดแอนิเมชันเองเมื่อระบบตั้ง "ลดการเคลื่อนไหว" (prefers-reduced-motion)
const FX={shown:Object.create(null), raf:Object.create(null), tm:Object.create(null), sys:null, sparkDrawn:false, theme:"dark", animT:0, inT:0};
const FX_LS="natgas_theme";
function fxReduce(){ try{ return window.matchMedia("(prefers-reduced-motion: reduce)").matches; }catch{ return false; } }

// ── ธีม: มืด (ค่าเริ่มต้น) / สว่าง — กราฟ SVG ยังเป็นการ์ดมืดในโหมดสว่าง เพื่อให้สีเส้นอ่านออก ──
function fxSetTheme(t){
  FX.theme=t; document.documentElement.setAttribute("data-theme",t);
  const b=getEl("fxTheme"); if(b){ const L=t==="light"; b.setAttribute("aria-checked",L?"true":"false"); b.title=L?"โหมดสว่าง · กดเพื่อสลับเป็นโหมดมืด":"โหมดมืด · กดเพื่อสลับเป็นโหมดสว่าง"; }
  try{ localStorage.setItem(FX_LS,t); }catch{}
}
function fxToggleTheme(){
  const next=FX.theme==="light"?"dark":"light", root=document.documentElement;
  if(fxReduce()){ fxSetTheme(next); return; }
  const b=getEl("fxTheme"), r=b?b.getBoundingClientRect():{left:innerWidth-40,top:20,width:0,height:0};
  const x=r.left+r.width/2, y=r.top+r.height/2, rad=Math.hypot(Math.max(x,innerWidth-x),Math.max(y,innerHeight-y));
  if(document.startViewTransition){                       // เบราว์เซอร์ที่รองรับ: ธีมใหม่ "บานออก" เป็นวงกลมจากปุ่ม
    try{
      const vt=document.startViewTransition(()=>fxSetTheme(next));
      vt.ready.then(()=>root.animate({clipPath:["circle(0px at "+x+"px "+y+"px)","circle("+rad+"px at "+x+"px "+y+"px)"]},{duration:650,easing:"cubic-bezier(.4,0,.2,1)",pseudoElement:"::view-transition-new(root)"})).catch(()=>{});
      return;
    }catch{}
  }
  root.classList.add("fx-anim"); fxSetTheme(next); clearTimeout(FX.animT); FX.animT=setTimeout(()=>root.classList.remove("fx-anim"),700);
}

// ── ตัวเลขนับขึ้น/ลงไปหาค่าจริง (เฉพาะช่องที่มีตัวเลขตัวเดียว เช่น +1,234.50 · 62% · $3.456) ──
function fxParse(txt){
  const m=/^([^\d+\-]*?)([+\-])?\s?(\d[\d,]*(?:\.\d+)?)([^\d]*)$/.exec(txt); if(!m)return null;
  const v=parseFloat(m[3].replace(/,/g,""))*(m[2]==="-"?-1:1); if(!isFinite(v))return null;
  return {pre:m[1],plus:m[2]==="+",dec:(m[3].split(".")[1]||"").length,suf:m[4],v};
}
function fxFmt(p,v){ const s=Math.abs(v).toLocaleString("en-US",{minimumFractionDigits:p.dec,maximumFractionDigits:p.dec}); return p.pre+(v<0&&+s!==0?"-":(p.plus?"+":""))+s+p.suf; }
function fxCount(el,key){
  if(!el||el.children.length)return; const p=fxParse(el.textContent.trim()); if(!p)return;
  const to=p.v, had=key in FX.shown, from=had?FX.shown[key]:0;
  cancelAnimationFrame(FX.raf[key]); clearTimeout(FX.tm[key]);
  if(fxReduce()||document.hidden||fxFmt(p,from)===fxFmt(p,to)){ FX.shown[key]=to; return; }
  const t0=performance.now(), dur=had?650:950; el.textContent=fxFmt(p,from);
  const done=()=>{ cancelAnimationFrame(FX.raf[key]); clearTimeout(FX.tm[key]); FX.shown[key]=to; el.textContent=fxFmt(p,to); };
  const step=now=>{ const k=Math.min(1,(now-t0)/dur), e=1-Math.pow(1-k,3), v=from+(to-from)*e;
    if(k>=1){ done(); return; }
    FX.shown[key]=v; el.textContent=fxFmt(p,v); FX.raf[key]=requestAnimationFrame(step); };
  FX.raf[key]=requestAnimationFrame(step);
  FX.tm[key]=setTimeout(done,dur+300);      // กันกรณีเบราว์เซอร์หน่วง/พักเฟรม (แท็บอยู่เบื้องหลัง) → ตัวเลขต้องจบที่ค่าจริงเสมอ
}
function fxNums(root,sel,pre){ if(!root)return; root.querySelectorAll(sel).forEach((el,i)=>fxCount(el,pre+":"+i)); }

// ── เฟดเข้าเมื่อเปลี่ยนแท็บ + เริ่มนับตัวเลขใหม่จาก 0 ──
function fxTabFade(){
  const s=state.system; if(FX.sys===s)return; FX.sys=s; FX.shown=Object.create(null);
  if(fxReduce())return;
  document.querySelectorAll(".stack > .panel:not(.collapsed)").forEach(p=>{ p.classList.remove("fx-in"); void p.offsetWidth; p.classList.add("fx-in"); });
  clearTimeout(FX.inT); FX.inT=setTimeout(()=>document.querySelectorAll(".fx-in").forEach(p=>p.classList.remove("fx-in")),700);
}

// ── สปาร์กไลน์ Equity บนการ์ด KPI (จากประวัติ equity ที่ backend เก็บ · ใช้ 24 ชม.ล่าสุดถ้ามี) ──
function fxSparkHTML(){
  const h=mt5State.hist||[], cur=mt5State.data&&mt5State.data.totals&&mt5State.data.totals.equity;
  let v=h.map(p=>p.eq); const rec=h.filter(p=>p.t>=Date.now()-864e5).map(p=>p.eq); if(rec.length>=3)v=rec;
  if(cur!=null&&isFinite(cur))v=v.concat([cur]); if(v.length<3)return "";
  const N=90; if(v.length>N){ const k=v.length/N, last=v[v.length-1]; v=Array.from({length:N},(_,i)=>v[Math.min(v.length-1,Math.floor(i*k))]); v[N-1]=last; }
  const mn=Math.min(...v), mx=Math.max(...v), W=120, H=40, rg=(mx-mn)||1;
  const pts=v.map((y,i)=>(i/(v.length-1)*W).toFixed(1)+","+(4+(H-8)*(1-(y-mn)/rg)).toFixed(1)).join(" ");
  const up=v[v.length-1]>=v[0], col=up?"#34d399":"#f87171", draw=FX.sparkDrawn?"":" fx-draw"; FX.sparkDrawn=true;
  return '<svg class="fx-spark" viewBox="0 0 '+W+' '+H+'"><defs><linearGradient id="fxsg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="'+col+'" stop-opacity=".32"/><stop offset="1" stop-color="'+col+'" stop-opacity="0"/></linearGradient></defs>'
    +'<polygon points="0,'+H+' '+pts+' '+W+','+H+'" fill="url(#fxsg)"/><polyline class="fx-line'+draw+'" pathLength="1" points="'+pts+'" fill="none" stroke="'+col+'" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round"/>'
    +'<title>Equity รวม '+(up?"ขึ้น":"ลง")+' ช่วง '+(rec.length>=3?"24 ชม.":"ที่มีประวัติ")+' ('+mt5Signed(v[v.length-1]-v[0],2)+')</title></svg>';
}

// ═══ Weather: วันที่ของข้อมูล & อีกกี่วันข้อมูลจะเปลี่ยน — เรือแล่นจากรอบอัปเดตล่าสุด → รอบถัดไป ═══
// ที่มาของรอบ: "วัดจริง" = ดูระยะห่างของค่าที่เปลี่ยนในประวัติ · "ประมาณ" = สมมติ lag · "ไม่ประกาศรอบ" = ผู้ให้ข้อมูลไม่บอก จึงไม่เดาวัน
const WXF_ST={ok:["#34d399","ปกติ"],soon:["#38bdf8","ใกล้ถึงรอบ"],due:["#fbbf24","ถึงรอบแล้ว · รอข้อมูลเข้า"],stalled:["#f87171","ค้าง · ไม่อัปเดต"],unknown:["#94a3b8","ไม่ทราบรอบ"]};
const WXF_BASIS={measured:"วัดจริง",estimated:"ประมาณ",unknown:"ไม่ประกาศรอบ"};
const WXF_GRP=[["forecast","🌦️ พยากรณ์อากาศ"],["model","🧠 โมเดล"],["index","🌐 ดัชนีสภาพอากาศโลก"],["market","📈 ตลาด / พื้นฐาน"]];
const WXF_M=["ม.ค.","ก.พ.","มี.ค.","เม.ย.","พ.ค.","มิ.ย.","ก.ค.","ส.ค.","ก.ย.","ต.ค.","พ.ย.","ธ.ค."];
function wxfWhen(iso){
  if(!iso)return "—"; const t=Date.parse(iso); if(isNaN(t))return "—"; const u=new Date(t);
  if(!u.getUTCHours()&&!u.getUTCMinutes()&&!u.getUTCSeconds()) return u.getUTCDate()+" "+WXF_M[u.getUTCMonth()];     // วันที่ล้วน (UTC) เช่นค่าดัชนีรายวัน
  return u.getDate()+" "+WXF_M[u.getMonth()]+" "+String(u.getHours()).padStart(2,"0")+":"+String(u.getMinutes()).padStart(2,"0")+" น.";   // มีเวลา = แสดงตามเขตเวลาเครื่อง
}
function wxfDur(ms){ const m=ms/6e4; if(m<1)return "ไม่ถึง 1 นาที"; if(m<60)return Math.round(m)+" นาที"; const h=m/60; if(h<24)return "~"+(h<10?h.toFixed(1):Math.round(h))+" ชม."; const d=h/24; return (d<10?d.toFixed(1):Math.round(d))+" วัน"; }
function wxfCalc(r,now){
  const asof=r.as_of?Date.parse(r.as_of):NaN, last=r.last?Date.parse(r.last):NaN, nxt=r.next?Date.parse(r.next):NaN;
  const o={ago:isNaN(asof)?"—":(now-asof<6e4?"เมื่อครู่":wxfDur(now-asof)+"ก่อน"),prog:null,ms:null,left:"รอบไม่แน่นอน",nextTxt:"ผู้ให้ข้อมูลไม่ประกาศรอบ",status:r.status,late:false};
  if(!isNaN(nxt)){
    const l0=isNaN(last)?nxt-864e5:last, span=Math.max(1,nxt-l0), ms=nxt-now;
    o.ms=ms; o.prog=Math.max(0,Math.min(1,(now-l0)/span)); o.late=ms<=0;
    o.left=ms>0?"อีก "+wxfDur(ms):"เลยกำหนด "+wxfDur(-ms);
    o.nextTxt=r.next_to?"ช่วง "+wxfWhen(r.next)+" – "+wxfWhen(r.next_to):"คาด "+wxfWhen(r.next);
    o.status=ms>0?(o.prog>=.75?"soon":"ok"):(-ms<=Math.max(1.5*864e5,span*.5)?"due":"stalled");
  }else if(r.status==="stalled"&&!isNaN(asof)) o.left="ค้างมา "+wxfDur(now-asof);
  return o;
}
function wxfRouteHTML(s){
  if(s.prog==null) return '<div class="wxf-route none"><span class="wxf-boat" style="left:0"><i class="wxf-hull">⚓</i></span></div>';
  const p=(s.prog*100).toFixed(1);
  return '<div class="wxf-route'+(s.late?' late':'')+'"><i class="wxf-fill" style="width:'+p+'%"></i><span class="wxf-flag">🏁</span><span class="wxf-boat" style="left:'+p+'%"><i class="wxf-hull">⛵</i></span></div>';
}
function wxfRowHTML(r,i,s){
  const st=WXF_ST[s.status]||WXF_ST.unknown;
  return '<div class="wxf-row" data-i="'+i+'" style="--sc:'+st[0]+'" title="'+wxEsc(r.note||"")+'">'
    +'<div class="wxf-name"><b>'+wxEsc(r.label)+'</b><small>'+wxEsc(r.cadence)+' <em class="'+wxEsc(r.basis)+'">'+(WXF_BASIS[r.basis]||"")+'</em></small></div>'
    +'<div class="wxf-asof"><b>'+wxfWhen(r.as_of)+'</b><small class="wxf-ago">'+s.ago+'</small></div>'
    +'<div class="wxf-routecell">'+wxfRouteHTML(s)+'</div>'
    +'<div class="wxf-next"><b class="wxf-left">'+s.left+'</b><small>'+wxEsc(s.nextTxt)+'</small></div>'
    +'<div class="wxf-st"><span class="wxf-pill">'+st[1]+'</span></div></div>';
}
function wxfChips(rows,calc){
  const live=rows.map((r,i)=>({r,s:calc[i]})), nxt=live.filter(x=>x.s.ms!=null&&x.s.ms>0).sort((a,b)=>a.s.ms-b.s.ms)[0];
  const due=live.filter(x=>x.s.status==="due").map(x=>x.r.label), stalled=live.filter(x=>x.s.status==="stalled").map(x=>x.r.label);
  const chip=(c,t)=>'<span class="wxf-chip" style="--sc:'+c+'">'+t+'</span>';
  return (nxt?chip(WXF_ST.ok[0],"ถัดไปที่จะเปลี่ยน: <b>"+wxEsc(nxt.r.label)+"</b> · "+nxt.s.left):"")
    +(due.length?chip(WXF_ST.due[0],"ถึงรอบแล้ว รอข้อมูลเข้า "+due.length+" รายการ: "+wxEsc(due.join(", "))):"")
    +(stalled.length?chip(WXF_ST.stalled[0],"ค้าง/ไม่อัปเดต: "+wxEsc(stalled.join(", "))):"");
}
function wxFreshHTML(d){
  const f=d.freshness; if(!f||!f.rows||!f.rows.length)return "";
  const now=Date.now(), calc=f.rows.map(r=>wxfCalc(r,now));
  let body=""; WXF_GRP.forEach(g=>{ const idx=f.rows.map((r,i)=>i).filter(i=>f.rows[i].group===g[0]); if(!idx.length)return; body+='<div class="wxf-grp">'+g[1]+'</div>'+idx.map(i=>wxfRowHTML(f.rows[i],i,calc[i])).join(""); });
  return '<div class="wx-box wxf" id="wxFresh"><div class="wx-bh"><b>📅 วันที่ของข้อมูล &amp; อีกกี่วันข้อมูลจะเปลี่ยน</b>'
    +'<span class="wx-legend"><span>⛵ = ตำแหน่งตอนนี้ระหว่างรอบล่าสุด → รอบถัดไป (🏁) · เลขนับสดทุก 30 วินาที</span></span></div>'
    +'<div class="wxf-chips" id="wxfChips">'+wxfChips(f.rows,calc)+'</div>'+body
    +'<div class="wx-fine"><b>วัดจริง</b> = ดูระยะห่างของค่าที่เปลี่ยนในประวัติจริง · <b>ประมาณ</b> = สมมติ lag การเข้าของข้อมูล · <b>ไม่ประกาศรอบ</b> = ผู้ให้ข้อมูลไม่บอกรอบ จึงไม่เดาวันที่ (ดูเฉพาะอายุข้อมูล) · วันที่แบบไม่มีเวลาเป็นวันตาม UTC · ดัชนีรายเดือนมักออกช่วงต้นเดือนถัดไป จึงแสดงเป็นช่วงวัน</div></div>';
}
function wxfTick(){
  const d=wxS.data, box=getEl("wxFresh"); if(!d||!box||!d.freshness)return;
  const now=Date.now(), rows=d.freshness.rows, calc=rows.map(r=>wxfCalc(r,now));
  box.querySelectorAll(".wxf-row").forEach(el=>{
    const i=+el.dataset.i, r=rows[i], s=calc[i]; if(!r)return; const st=WXF_ST[s.status]||WXF_ST.unknown, q=c=>el.querySelector(c);
    el.style.setProperty("--sc",st[0]); q(".wxf-ago").textContent=s.ago; q(".wxf-left").textContent=s.left; q(".wxf-pill").textContent=st[1];
    const rt=q(".wxf-route"); if(rt){ rt.classList.toggle("late",!!s.late); if(s.prog!=null){ const p=(s.prog*100).toFixed(1)+"%"; q(".wxf-fill").style.width=p; q(".wxf-boat").style.left=p; } }
  });
  const ch=getEl("wxfChips"); if(ch)ch.innerHTML=wxfChips(rows,calc);
}
function wxGo(){ const p=getEl("wxPanel"); if(!p||fxReduce())return; p.classList.add("fx-go"); clearTimeout(wxS.goT); wxS.goT=setTimeout(()=>p.classList.remove("fx-go"),1800); }

// ── CSS ──
function fxInjectStyle(){
  if(getEl("fxStyle"))return; const st=document.createElement("style"); st.id="fxStyle";
  st.textContent=`
  /* ปุ่มสลับธีม */
  .fx-sw{position:relative;flex:0 0 auto;width:60px;height:30px;border-radius:30px;border:1px solid var(--border);background:var(--panel-2);cursor:pointer;display:inline-flex;align-items:center;justify-content:space-between;padding:0 8px;font-size:13px;line-height:1;transition:background-color .4s,border-color .4s;}
  .fx-sw::after{content:"";position:absolute;top:3px;left:3px;width:22px;height:22px;border-radius:50%;background:var(--bg);border:1px solid var(--border);box-shadow:0 1px 5px #0005;transition:transform .45s cubic-bezier(.3,1.5,.5,1),background-color .4s;}
  html[data-theme="light"] .fx-sw::after{transform:translateX(30px);}
  .fx-sw .fx-ic{position:relative;z-index:1;transition:opacity .3s,transform .45s;} .fx-sw:hover{border-color:var(--aqua);}
  html:not([data-theme="light"]) .fx-sw .fx-ic:last-child,html[data-theme="light"] .fx-sw .fx-ic:first-child{opacity:.45;transform:scale(.85);}
  ::view-transition-old(root),::view-transition-new(root){animation:none;mix-blend-mode:normal;} ::view-transition-new(root){z-index:2;} ::view-transition-old(root){z-index:1;}
  html.fx-anim *,html.fx-anim *::before,html.fx-anim *::after{transition:background-color .5s ease,color .5s ease,border-color .5s ease,box-shadow .5s ease,fill .5s ease,stroke .5s ease !important;}
  /* เปลี่ยนแท็บ: เฟด + เลื่อนขึ้นเล็กน้อย */
  .fx-in{animation:fxIn .5s cubic-bezier(.2,.8,.2,1) both;} @keyframes fxIn{from{opacity:0;transform:translateY(10px);}to{opacity:1;transform:none;}}
  @keyframes fxGrow{from{transform:scaleX(0);}to{transform:scaleX(1);}}
  @keyframes fxDraw{to{stroke-dashoffset:0;}}
  .fx-line.fx-draw,.fx-go .fx-line{stroke-dasharray:1;stroke-dashoffset:1;animation:fxDraw 1.4s .1s ease-out forwards;}
  .fx-go .wx-meter i,.fx-go .wx-split i,.fx-go .wxf-fill{transform-origin:left center;animation:fxGrow 1s cubic-bezier(.2,.8,.2,1) both;}
  .fx-go .wxf-boat{animation:wxfSail 1.25s cubic-bezier(.2,.8,.2,1) both;} @keyframes wxfSail{from{left:0;}}
  /* สปาร์กไลน์บน KPI */
  .mt5-kpi.hero .fx-spark{position:absolute;right:12px;top:12px;width:38%;max-width:200px;height:auto;opacity:.95;pointer-events:none;}
  /* สไลเดอร์ราคาเป้าหมาย */
  .fx-slwrap{margin:2px 2px 12px;} .fx-slbar{position:relative;padding:8px 0 2px;}
  .fx-range{-webkit-appearance:none;appearance:none;display:block;width:100%;height:8px;border-radius:8px;outline:none;cursor:pointer;margin:0;background:linear-gradient(90deg,var(--aqua) var(--p,50%),var(--border) var(--p,50%));}
  .fx-range::-webkit-slider-thumb{-webkit-appearance:none;width:24px;height:24px;border-radius:50%;background:#fff;border:4px solid var(--aqua);box-shadow:0 2px 9px #0007;transition:transform .15s;cursor:grab;}
  .fx-range::-moz-range-thumb{width:18px;height:18px;border-radius:50%;background:#fff;border:4px solid var(--aqua);box-shadow:0 2px 9px #0007;cursor:grab;}
  .fx-range:active::-webkit-slider-thumb{transform:scale(1.2);cursor:grabbing;} .fx-range:focus-visible{box-shadow:0 0 0 3px #22d3ee44;}
  .fx-curtick{position:absolute;top:2px;width:2px;height:22px;background:var(--mean);border-radius:2px;transform:translateX(-1px);pointer-events:none;opacity:.9;}
  .fx-rtick{display:flex;justify-content:space-between;font-size:10.5px;color:var(--muted);font-family:var(--fx-num);margin-top:5px;}
  /* กล่องวันที่ของข้อมูล */
  .wxf{margin-bottom:12px;} .wxf-chips{display:flex;flex-wrap:wrap;gap:7px;margin:2px 0 6px;}
  .wxf-chip{font-size:11px;padding:4px 10px;border-radius:14px;border:1px solid var(--sc);color:var(--text);background:color-mix(in srgb,var(--sc) 12%,transparent);line-height:1.4;} .wxf-chip b{color:var(--sc);}
  .wxf-grp{font-size:11px;font-weight:700;color:var(--aqua);margin:12px 0 3px;letter-spacing:.3px;}
  .wxf-row{display:grid;grid-template-columns:minmax(0,1.5fr) minmax(0,.85fr) minmax(0,1.7fr) minmax(0,1.1fr) 128px;gap:12px;align-items:center;padding:7px 4px 7px 10px;border-bottom:1px solid var(--border);border-left:3px solid var(--sc,#94a3b8);}
  .wxf-row:hover{background:color-mix(in srgb,var(--sc) 7%,transparent);}
  .wxf-row small{display:block;font-size:10px;color:var(--muted);margin-top:1px;line-height:1.4;}
  .wxf-name b{font-size:12px;} .wxf-name em{font-style:normal;font-size:9px;padding:0 6px;border-radius:9px;border:1px solid var(--border);margin-left:4px;color:var(--muted);}
  .wxf-name em.measured{color:var(--up);border-color:color-mix(in srgb,var(--up) 45%,transparent);} .wxf-name em.estimated{color:var(--mean);border-color:color-mix(in srgb,var(--mean) 45%,transparent);}
  .wxf-asof b,.wxf-next b{font-family:var(--fx-num);font-size:12px;font-variant-numeric:tabular-nums;} .wxf-left{color:var(--sc);}
  .wxf-pill{display:inline-block;font-size:10px;font-weight:700;padding:3px 9px;border-radius:12px;border:1px solid var(--sc);color:var(--sc);text-align:center;line-height:1.3;background:color-mix(in srgb,var(--sc) 12%,transparent);}
  .wxf-route{position:relative;height:6px;border-radius:4px;margin:16px 20px 10px 6px;background:repeating-linear-gradient(90deg,var(--border) 0 6px,transparent 6px 10px);}
  .wxf-fill{position:absolute;left:0;top:0;bottom:0;border-radius:4px;background:linear-gradient(90deg,#0ea5e9,var(--sc));transition:width 1s ease;}
  .wxf-flag{position:absolute;right:-19px;top:-9px;font-size:13px;line-height:1;}
  .wxf-boat{position:absolute;top:50%;transform:translate(-50%,-74%);transition:left 1s ease;font-size:18px;line-height:1;pointer-events:none;filter:drop-shadow(0 2px 3px #0006);}
  .wxf-hull{display:block;font-style:normal;transform-origin:50% 90%;animation:wxfBob 2.6s ease-in-out infinite;} @keyframes wxfBob{0%,100%{transform:translateY(0) rotate(-4deg);}50%{transform:translateY(-2px) rotate(4deg);}}
  .wxf-route.late .wxf-hull{animation-duration:1.1s;} .wxf-route.none{background:repeating-linear-gradient(90deg,#94a3b866 0 3px,transparent 3px 8px);} .wxf-route.none .wxf-hull{animation:none;opacity:.75;}
  @media(max-width:900px){.wxf-row{grid-template-columns:minmax(0,1fr) minmax(0,1fr);} .wxf-routecell{grid-column:1/-1;order:5;}}
  @media(prefers-reduced-motion:reduce){.fx-in,.fx-go *,.wxf-hull{animation:none !important;} .fx-line{stroke-dasharray:none !important;stroke-dashoffset:0 !important;}}
  /* ═══ โหมดสว่าง ═══ */
  html[data-theme="light"]{--bg:#eef2f8;--panel:#ffffff;--panel-2:#f1f5fb;--border:#d3dcec;--text:#0f172a;--muted:#5b6b85;--aqua:#0b7a96;--up:#047857;--dn:#dc2626;--mean:#a16207;--prev:#64748b;--accent:#4f46e5;color-scheme:light;}
  html[data-theme="light"] .topbar{background:linear-gradient(180deg,#ffffff,#f1f5fb);}
  html[data-theme="light"] .tab.active{box-shadow:0 0 0 1px var(--border),0 1px 4px #1e293b1a;}
  html[data-theme="light"] .mt5-kpi,html[data-theme="light"] .mt5-key{background:linear-gradient(160deg,#ffffff,#f1f5fb);border-color:#d3dcec;}
  html[data-theme="light"] .mt5-kpi.hero{background:linear-gradient(150deg,#e8f1ff,#ffffff);border-color:#b9cdea;}
  html[data-theme="light"] .mt5-w,html[data-theme="light"] .wx-box,html[data-theme="light"] .wx-card{background:linear-gradient(180deg,#ffffff,#f6f9fd);border-color:#d3dcec;box-shadow:0 1px 2px #1e293b14,0 6px 18px #1e293b0f;}
  html[data-theme="light"] .mt5-pos th{background:#f1f5fb;} html[data-theme="light"] .mt5-pos td,html[data-theme="light"] .mt5-rpt td{border-bottom-color:#e3e9f4;}
  html[data-theme="light"] .mt5-rpt th.tot,html[data-theme="light"] .mt5-rpt td.tot{background:#e4edfb;}
  html[data-theme="light"] .mt5-track{background:#e6ecf6;border-color:#d3dcec;}
  html[data-theme="light"] .wx-mini,html[data-theme="light"] .wx-pf{background:#eef3fa;} html[data-theme="light"] .wx-meter,html[data-theme="light"] .wx-split{background:#dfe7f3;}
  html[data-theme="light"] .wx-detail div{border-bottom-color:#e3e9f4;} html[data-theme="light"] .wx-zbar{background:#dfe7f3;} html[data-theme="light"] .wx-tbl tr.sel td{background:#0b7a9614;}
  html[data-theme="light"] .mt5-modal-in{background:#ffffff;border-color:#d3dcec;box-shadow:0 20px 60px #1e293b44;} html[data-theme="light"] .mt5-modal{background:#e2e8f0cc;}
  html[data-theme="light"] .mt5-gcard{background:#f6f9fd;border-color:#d3dcec;} html[data-theme="light"] .mt5-gcard:hover{border-color:#8fb0dc;} html[data-theme="light"] .mt5-gcard.on{background:#e6f5fa;border-color:var(--aqua);}
  html[data-theme="light"] .mt5-add{background:linear-gradient(135deg,#e3eefc,#d3e3fa);border-color:#9bb8e3;color:#17407a;}
  html[data-theme="light"] .mt5-warn{background:#fef3c7;border-color:#f0c46b;color:#7c4a03;}
  html[data-theme="light"] .banner{background:#fef3c7;border-color:#f0c46b;color:#7c4a03;}
  html[data-theme="light"] .fx-range::-webkit-slider-thumb{box-shadow:0 2px 8px #1e293b55;}
  /* กราฟ SVG ถูกวาดสำหรับพื้นมืด → คงเป็นการ์ดมืดในโหมดสว่าง */
  html[data-theme="light"] .chart-wrap,html[data-theme="light"] .mt5-wb svg,html[data-theme="light"] .wx-svg{background:#0a0e1a;border-radius:10px;color:#e5e7eb;}
  html[data-theme="light"] .mt5-chart{background:#0a0e1a;border-radius:10px;}
  `;
  document.head.appendChild(st);
}

// ── ฟอนต์ตามวิดีโอ: ตัวอักษรเรขาคณิตมนแบบเดียวกับเดโม (Urbanist) · ตัวเลขใช้ Outfit (หลักกว้างเท่ากัน คอลัมน์ในตารางตรงกัน) · ภาษาไทยใช้ Prompt ──
// โหลดจาก Google Fonts — ถ้าเครือข่ายบล็อก/ออฟไลน์จะถอยกลับไปใช้ฟอนต์ระบบ (Segoe UI) เองโดยหน้าไม่เสียรูป
function fxInjectFonts(){
  if(getEl("fxFonts"))return;
  const mk=(rel,href,x)=>{ const l=document.createElement("link"); l.rel=rel; l.href=href; if(x)l.crossOrigin="anonymous"; return l; };
  const css=mk("stylesheet","https://fonts.googleapis.com/css2?family=Urbanist:wght@400;500;600;700;800&family=Outfit:wght@400;500;600;700;800;900&family=Prompt:wght@400;500;600;700;800;900&display=swap"); css.id="fxFonts";
  document.head.append(mk("preconnect","https://fonts.googleapis.com"),mk("preconnect","https://fonts.gstatic.com",true),css);
  const st=document.createElement("style"); st.id="fxFontStyle";
  st.textContent=`
  :root{--fx-font:"Urbanist","Prompt","Noto Sans Thai","Segoe UI",system-ui,-apple-system,sans-serif;--fx-num:"Outfit","Urbanist","Prompt","Segoe UI",system-ui,sans-serif;}
  html,body,button,input,select,textarea{font-family:var(--fx-font);}
  body{font-weight:500;-webkit-font-smoothing:antialiased;text-rendering:optimizeLegibility;}
  button,input,select,textarea{font-weight:500;}
  svg text{font-family:var(--fx-font);}
  .mt5-wb svg text,.mt5-map text,.wx-svg text,text[font-family*="ui-monospace"],tspan[font-family*="ui-monospace"]{font-family:var(--fx-num);}
  h1,h2,h3,h4{letter-spacing:-.012em;} h1,h2,h4,b,strong{font-weight:700;}
  .mt5-kpi .v,.mt5-key .v,.wx-big,.mt5-pos td,.mt5-rpt td,.wxf-asof b,.wxf-next b,.fx-rtick,.mt5-brow .val{font-variant-numeric:tabular-nums;font-feature-settings:"tnum" 1;}
  .mt5-kpi .v,.mt5-key .v,.wx-big{font-weight:600;letter-spacing:-.015em;} .mt5-kpi .v.big{font-weight:600;}
  .mt5-kpi .k,.mt5-key .k{letter-spacing:.06em;font-weight:600;}
  `;
  document.head.appendChild(st);
}
function fxInit(){
  fxInjectStyle();
  let t="dark"; try{ const s=localStorage.getItem(FX_LS); if(s==="light"||s==="dark")t=s; }catch{}
  const bar=document.querySelector(".topbar");
  if(bar&&!getEl("fxTheme")){
    const b=document.createElement("button"); b.id="fxTheme"; b.className="fx-sw"; b.type="button"; b.setAttribute("role","switch");
    b.innerHTML='<span class="fx-ic">🌙</span><span class="fx-ic">☀️</span>'; b.addEventListener("click",fxToggleTheme); bar.appendChild(b);
  }
  fxSetTheme(t);
}

// ═══════════════ ROLL / วันหมดอายุสัญญา · ป้ายเตือนบนแท็บ · scorecard ของ Weather agent ═══════════════
// วันหมดอายุ = สูตรเดียวกับกราฟ (วันทำการที่ 3 ก่อนวันที่ 1 ของเดือนส่งมอบ คิดวันหยุดตลาดที่เกี่ยวข้องแล้ว)
// CFD NatGas/XNGUSD ปกติอิงสัญญาหน้าและโบรกเกอร์เป็นผู้ roll — ไม่ทราบวัน roll จริงของโบรก จึงใช้วันหมดอายุ NYMEX เป็นหลักอ้างอิง
const ROLL_LS="natgas_roll_n";
function rollN(){ let n=7; try{ const v=Math.round(+localStorage.getItem(ROLL_LS)); if(v>=1&&v<=60)n=v; }catch{} return n; }
function rollSetN(v){ const n=Math.max(1,Math.min(60,Math.round(+v)||7)); try{ localStorage.setItem(ROLL_LS,String(n)); }catch{} rollRefresh(); }
function rollD(ms){ const d=new Date(ms); return d.getUTCDate()+" "+WXF_M[d.getUTCMonth()]; }
function rollLeft(days){ return days<0?"หมดไปแล้ว":days===0?"วันนี้":days===1?"พรุ่งนี้":"อีก "+days+" วัน"; }
function rollList(){
  const now=new Date(), today=Date.UTC(now.getUTCFullYear(),now.getUTCMonth(),now.getUTCDate()), out=[];
  let y=now.getUTCFullYear(), m=now.getUTCMonth();            // เริ่มย้อนหลัง 1 เดือนเพื่อหาสัญญาที่เพิ่งหมด (ใช้เป็นวันเริ่มของสัญญาหน้า)
  m-=1; if(m<0){ m=11; y-=1; }
  for(let i=0;i<9;i++){ const mon=m+1, sym="NG"+MON_CODE[mon]+y, e=contractExpiry(sym); if(e)out.push({short:"NG"+MON_CODE[mon]+String(y).slice(2),exp:e.getTime(),days:Math.round((e.getTime()-today)/864e5)}); m++; if(m>11){ m=0; y++; } }
  return out;
}
function rollInfo(){
  const list=rollList(), i=list.findIndex(c=>c.days>=0); if(i<0)return null;
  const front=list[i], N=rollN(), level=front.days<=1?"urgent":front.days<=N?"warn":"ok";
  return {front,prev:i>0?list[i-1]:null,next:list[i+1]||null,upcoming:list.slice(i,i+4),N,level};
}
// ไม้ NatGas ที่ได้รับผลตอน roll แยกรายบัญชี (ใช้สถิติเดียวกับการ์ดรายงานพอร์ต)
function rollAccRows(accs){
  const isNG=s=>/natgas|xng/i.test(String(s||""));
  return (accs||[]).map(a=>{
    const pos=(a.positions||[]).filter(p=>isNG(p.symbol)); if(!pos.length)return null;
    const fl=pos.reduce((s,p)=>s+(p.profit||0)+(p.swap||0),0), st=mt5xPosStats(pos,{floating:fl}), sy={};
    pos.forEach(p=>{ sy[p.symbol]=(sy[p.symbol]||0)+1; });
    return {a,pos,st,fl,sy};
  }).filter(Boolean);
}
function rollTot(rows){ return rows.reduce((t,r)=>({n:t.n+r.st.n,lots:t.lots+r.st.V,fl:t.fl+r.fl,acc:t.acc+1}),{n:0,lots:0,fl:0,acc:0}); }
function rollColor(l){ return l==="urgent"?"#f87171":l==="warn"?"#fbbf24":"#34d399"; }
function rollEnsurePlan(){ if(!state.planBusy&&Date.now()-(state.planAt||0)>600000)planFetch().then(()=>{ if(state.system==="mt5")renderMT5(); }); }
function rollRefresh(){ rollBadge(); if(state.system==="mt5")renderMT5(); }

function fxBadge(sys,txt,cls,title){
  const b=document.querySelector('#systemTabs [data-sys="'+sys+'"]'); if(!b)return; let s=b.querySelector(".fx-badge");
  if(!txt){ if(s)s.remove(); return; }
  if(!s){ s=document.createElement("span"); b.appendChild(s); }
  s.className="fx-badge "+(cls||""); s.textContent=txt; s.title=title||"";
}
function rollBadge(){
  const R=rollInfo();
  if(!R||R.level==="ok"){ fxBadge("mt5",""); return; }
  fxBadge("mt5","⏰ "+(R.front.days===0?"วันนี้":R.front.days+" วัน"),R.level==="urgent"?"red":"",R.front.short+" หมดอายุ "+rollD(R.front.exp)+" — เตือนล่วงหน้า "+R.N+" วัน");
}
function wxBadge(){
  const d=wxS.data, f=d&&d.freshness, n=f&&f.summary?f.summary.alerts_n:0;
  fxBadge("wx",n?"⚠ "+n:"",(f&&f.alerts||[]).some(a=>a.level==="stalled")?"red":"","แหล่งข้อมูลสภาพอากาศเลยกำหนด/ค้าง "+n+" แหล่ง — agent ลดน้ำหนักให้อัตโนมัติ");
}

function rollRouteHTML(R){
  const b=R.front.exp, a=R.prev?R.prev.exp+864e5:b-30*864e5, p=Math.max(0,Math.min(1,(Date.now()-a)/(b-a))), tp=Math.max(0,Math.min(1,(b-R.N*864e5-a)/(b-a))), pc=(p*100).toFixed(1);
  return '<div class="rw-route" style="--sc:'+rollColor(R.level)+'"><div class="wxf-route'+(R.level==="urgent"?' late':'')+'"><i class="wxf-fill" style="width:'+pc+'%"></i><span class="rw-tick" style="left:'+(tp*100).toFixed(1)+'%" title="เริ่มเตือน"></span><span class="wxf-flag">🏁</span><span class="wxf-boat" style="left:'+pc+'%"><i class="wxf-hull">⛵</i></span></div>'
    +'<div class="rw-lab"><span>เริ่มสัญญา '+rollD(a)+'</span><span>▲ เริ่มเตือน '+rollD(b-R.N*864e5)+'</span><span>หมดอายุ '+rollD(b)+'</span></div></div>';
}
function rollTableHTML(rows){
  if(!rows.length)return '<div class="mt5-mini">ไม่มีไม้ NatGas เปิดอยู่ — ไม่มีอะไรต้อง roll</div>';
  const T=rollTot(rows);
  const body=rows.map(r=>'<tr><td>'+mt5Esc(mt5AccLabel(r.a))+'</td><td class="cMuted">'+mt5Esc(Object.keys(r.sy).map(k=>k+" ×"+r.sy[k]).join(", "))+'</td><td>'+r.st.n+'</td><td>'+mt5Num(r.st.V,2)+'</td>'
    +'<td class="'+(Math.abs(r.st.net)<1e-9?"cMuted":r.st.net>0?"cUp":"cDn")+'">'+(Math.abs(r.st.net)<1e-9?"0.00 (ล็อก)":mt5Signed(r.st.net,2)+(r.st.net>0?" BUY":" SELL"))+'</td>'
    +'<td>'+(r.st.avgAll!=null?mt5Num(r.st.avgAll,3):"-")+'</td><td class="'+mt5PlClass(r.fl)+'">'+mt5Signed(r.fl,2)+'</td><td class="cMuted">'+(r.st.oldest!=null?mt5xAge(r.st.oldest):"-")+'</td></tr>').join("");
  const tot='<tr style="font-weight:700;border-top:2px solid var(--border)"><td>รวม</td><td class="cMuted">'+T.acc+' บัญชี</td><td>'+T.n+'</td><td>'+mt5Num(T.lots,2)+'</td><td>—</td><td>—</td><td class="'+mt5PlClass(T.fl)+'">'+mt5Signed(T.fl,2)+'</td><td>—</td></tr>';
  return '<div class="mt5-tablewrap"><table class="mt5-pos"><thead><tr><th>บัญชี</th><th>สัญลักษณ์</th><th>ไม้</th><th>Lot</th><th>Net</th><th>Avg entry</th><th>ลอยตัว+swap ($)</th><th>ไม้เก่าสุด</th></tr></thead><tbody>'+body+tot+'</tbody></table></div>';
}
function mt5kRoll(ctx){
  const R=rollInfo(); if(!R)return [];
  const T=rollTot(rollAccRows(ctx.accs)), c=rollColor(R.level);
  return [{k:'สัญญาหน้า',v:R.front.short,s:'หมดอายุ '+rollD(R.front.exp),c:'var(--text)',bar:c},
    {k:'เหลือเวลา',v:R.front.days+' วัน',s:rollLeft(R.front.days)+' · เตือนที่ ≤ '+R.N+' วัน',c:c},
    {k:'ไม้ NatGas ที่ต้อง roll',v:T.n+' ไม้',s:mt5Num(T.lots,2)+' lot · '+T.acc+' บัญชี',c:T.n?'#facc15':'var(--muted)'},
    {k:'สัญญาถัดไป',v:R.next?R.next.short:'—',s:R.next?'หมด '+rollD(R.next.exp)+' (อีก '+R.next.days+' วัน)':'',c:'var(--text)'}];
}
function mt5sumRoll(ctx){ return rollTableHTML(rollAccRows(ctx.accs)); }
function mt5wRoll(ctx){
  const R=rollInfo(); if(!R)return '<div class="mt5-mini">คำนวณวันหมดอายุสัญญาไม่ได้</div>';
  rollEnsurePlan();
  const col=rollColor(R.level), rows=rollAccRows(ctx.accs), pl=state.plan&&state.plan.ok?state.plan.roll:null;
  const verdict=R.level==="urgent"?"ใกล้หมดอายุมาก — ตรวจไม้/คำสั่งค้างก่อนโบรกเกอร์ roll":R.level==="warn"?"เข้าช่วงเตือน — เตรียมแผน roll":"ยังไม่ถึงช่วงเตือน";
  let h='<div class="rw-head" style="--sc:'+col+'"><b>'+R.front.short+'</b> หมดอายุ <b>'+rollD(R.front.exp)+'</b> · <span class="rw-left">'+rollLeft(R.front.days)+'</span><span class="rw-pill">'+verdict+'</span>'
    +'<label class="rw-n">เตือนล่วงหน้า <input type="number" min="1" max="60" value="'+R.N+'" onchange="rollSetN(this.value)"> วัน</label></div>';
  h+=rollRouteHTML(R);
  h+='<div class="rw-up">'+R.upcoming.map((c,i)=>'<span'+(i===0?' class="on"':'')+'>'+c.short+' <small>หมด '+rollD(c.exp)+' · อีก '+c.days+' วัน</small></span>').join("")+'</div>';
  if(pl&&pl.next_front){ h+='<div class="rw-plan">หลัง roll → <b>'+mt5Esc(pl.next_front)+'</b>: '+(pl.next_pos!=null?'ตำแหน่งในกรอบ H–L '+mt5Num(state.plan.pos,0)+'% → <b>'+mt5Num(pl.next_pos,0)+'%</b> ('+mt5Signed(pl.pos_jump,0)+' จุด)':'')+(pl.changes_status?' · <span class="cWarn">สถานะ ไม่BUY/ไม่SELL ของ RoadRadar จะเปลี่ยน</span>':' · สถานะ ไม่BUY/ไม่SELL ไม่เปลี่ยน')+'</div>'; }
  h+='<div class="rw-sub">ไม้ที่ต้องดูตอน roll (CFD NatGas / XNGUSD ทุกไม้ที่เปิดอยู่)</div><div id="mt5rollTbl" class="mt5-stretch">'+rollTableHTML(rows)+'</div>';
  h+='<div class="mt5-wcap" style="margin-top:7px">วันหมดอายุ = วันทำการที่ 3 ก่อนวันที่ 1 ของเดือนส่งมอบ (คิดวันหยุด Thanksgiving / Memorial Day / Good Friday แล้ว — ตรวจกับปฏิทิน CME อีกครั้งก่อนตัดสินใจ) · CFD ปกติอิงสัญญาหน้าและโบรกเกอร์เป็นผู้ roll — ไม่ทราบวัน roll จริงของโบรก ใช้วันหมดอายุ NYMEX เป็นหลักอ้างอิง ควรตรวจสเปคสัญญากับ Pepperstone · ช่วง roll ราคา CFD/ส่วนต่าง (basis) อาจกระโดด</div>';
  return h;
}
function rollBannerHTML(accs){
  const R=rollInfo(); if(!R||R.level==="ok")return "";
  const T=rollTot(rollAccRows(accs));
  return '<div class="mt5-warn'+(R.level==="urgent"?' urgent':'')+'">⏰ สัญญาหน้า <b>'+R.front.short+'</b> หมดอายุ <b>'+rollD(R.front.exp)+'</b> — <b>'+rollLeft(R.front.days)+'</b> · ไม้ NatGas ที่เปิดอยู่ <b>'+T.n+' ไม้ / '+mt5Num(T.lots,2)+' lot</b> ('+T.acc+' บัญชี) ต้องตรวจเรื่อง roll — ดูการ์ด "Roll / วันหมดอายุสัญญา" ด้านล่าง</div>';
}

// ═══ Weather: เตือนแหล่งข้อมูลเลยกำหนด + scorecard ═══
function wxAlertsHTML(d){
  const f=d.freshness, al=(f&&f.alerts)||[]; if(!al.length)return "";
  const fe=d.agent&&d.agent.freshness_effect, big=al.filter(a=>a.level!=="minor").length, C={stalled:"#f87171",late:"#fbbf24",minor:"#94a3b8"};
  const eff=fe?' — agent ลดน้ำหนักอัตโนมัติ: สัญญาอากาศ ×'+fe.weather.toFixed(2)+' · พื้นฐาน ×'+fe.fundamental.toFixed(2)+' · ความสดรวม '+Math.round(fe.overall*100)+'%':'';
  return '<div class="wxal'+(big?'':' calm')+'"><div class="wxal-h">'+(big?'⚠️ แหล่งข้อมูลเลยกำหนด/ค้าง '+big+' แหล่ง':'ℹ️ แหล่งข้อมูลเลยกำหนดเล็กน้อย')+'<span>'+eff+'</span></div>'
    +al.map(a=>'<div class="wxal-i" style="--c:'+C[a.level]+'"><i></i>'+wxEsc(a.text)+'</div>').join("")+'</div>';
}
const WXS_C={none:"#94a3b8",insufficient:"#94a3b8",edge:"#34d399",no_edge:"#fbbf24",worse:"#f87171"};
const WXS_T={none:"ยังไม่มีผล",insufficient:"ยังสรุปไม่ได้",edge:"ดีกว่าเดา",no_edge:"แยกไม่ออกจากเดา",worse:"แย่กว่าเดา"};
function wxScoreCard(h,minIndep){
  const v=h.verdict||{}, c=WXS_C[v.level]||"#94a3b8", pct=x=>x==null?"—":Math.round(x*100)+"%";
  const prog=Math.min(100,(h.n_indep||0)/minIndep*100), cal=(h.calibration||[]).filter(b=>b.n);
  return '<div class="wxs-card" style="--c:'+c+'"><div class="wxs-t">ครบกำหนด '+h.horizon+' วัน<span class="wxs-pill">'+WXS_T[v.level]+'</span></div>'
    +'<div class="wxs-big"><span>'+pct(h.hit)+'</span><small>ทายทิศถูก'+(h.hit_ci?' · ช่วงความเชื่อมั่น '+pct(h.hit_ci[0])+'–'+pct(h.hit_ci[1]):'')+'</small></div>'
    +'<div class="wxs-row"><span>Brier</span><b>'+(h.brier!=null?h.brier.toFixed(3):'—')+'</b><small>เดา 50/50 = 0.250'+(h.skill!=null?' · skill '+mt5Signed(h.skill*100,0)+'%':'')+'</small></div>'
    +'<div class="wxs-row"><span>ผลตอบแทนเฉลี่ยถ้าทำตามสัญญาณ</span><b class="'+(h.avg_signed_ret_pct>0?'cUp':h.avg_signed_ret_pct<0?'cDn':'')+'">'+(h.avg_signed_ret_pct!=null?mt5Signed(h.avg_signed_ret_pct,2)+'%':'—')+'</b><small>ยังไม่หักค่าธรรมเนียม/swap</small></div>'
    +'<div class="wxs-row"><span>ตัวอย่าง</span><b>'+h.n+'</b><small>อิสระ ≈ '+(h.n_indep||0)+' / '+minIndep+' · รอครบกำหนด '+h.pending+' · ข้าม '+h.skipped+'</small></div>'
    +'<div class="wx-meter sm" style="margin:5px 0 7px"><i style="width:'+prog.toFixed(0)+'%;background:'+c+'"></i></div>'
    +(cal.length?'<div class="wxs-cal">'+cal.map(b=>'<span title="P(ขึ้น) เฉลี่ย '+pct(b.avg_p)+' → ขึ้นจริง '+pct(b.up_rate)+'">P '+b.bucket+'<b>'+pct(b.up_rate)+'</b><small>n='+b.n+'</small></span>').join("")+'</div>':'')
    +'<div class="wxs-v">'+wxEsc(v.text||"")+'</div></div>';
}
function wxScoreHTML(d){
  const sc=d.scorecard, head='<div class="wx-bh"><b>🎯 วัดความแม่นของ agent — scorecard</b><span class="wx-legend">บันทึกคำทำนายวันละครั้ง → เทียบราคาสัญญาเดียวกันเมื่อครบ 10 / 21 วัน (hit rate · Brier)</span></div>';
  if(!sc||!sc.ok)return '<div class="wx-box wxs">'+head+'<div class="wx-dim">ใช้ scorecard ไม่ได้'+(sc&&sc.reason?': '+wxEsc(sc.reason):' (backend ยังไม่มี wxscore.py)')+'</div></div>';
  const st=sc.status, H=sc.horizons||{}, h10=H["10"]||{}, rec=h10.recent||[];
  const line=st.records?'บันทึกคำทำนายแล้ว <b>'+st.records+'</b> วัน (เริ่ม '+wxEsc(st.first)+') · วันนี้ '+(st.today_logged?'<span class="wx-ok">บันทึกแล้ว ✓</span>':'ยังไม่ถึงเวลา (บันทึกหลัง '+String((st.log_utc_hour+7)%24).padStart(2,"0")+':00 เวลาไทย)')+' · มีราคาประกอบ '+st.with_prices+' วัน · ผลครบกำหนด 10 วันชุดแรก ≈ '+wxEsc(st.first_mature)
    :'ยังไม่มีบันทึก — ระบบเริ่มบันทึกวันแรกหลัง '+String((st.log_utc_hour+7)%24).padStart(2,"0")+':00 เวลาไทย (ต้องมี backend รุ่นนี้รันอยู่)';
  return '<div class="wx-box wxs">'+head+'<div class="wxs-line">'+line+'</div>'
    +'<div class="wxs-grid">'+["10","21"].filter(k=>H[k]).map(k=>wxScoreCard(H[k],sc.min_indep)).join("")+'</div>'
    +(rec.length?'<div class="wxs-sub">ผลล่าสุด (ครบ 10 วัน)</div><div class="mt5-tablewrap"><table class="mt5-pos"><thead><tr><th>วันที่ทำนาย</th><th>P(ขึ้น)</th><th>ทาย</th><th>ราคาจริง</th><th>เปลี่ยน</th><th>สัญญา</th></tr></thead><tbody>'
      +rec.map(r=>{ const hit=(r.p>0.5)===r.up; return '<tr><td>'+wxEsc(r.date)+'</td><td>'+Math.round(r.p*100)+'%</td><td>'+(r.p>0.5?'ขึ้น':r.p<0.5?'ลง':'—')+'</td><td class="'+(r.up?'cUp':'cDn')+'">'+(r.up?'ขึ้น':'ลง')+'</td><td class="'+mt5PlClass(r.ret_pct)+'">'+mt5Signed(r.ret_pct,2)+'%</td><td class="cMuted">'+wxEsc(r.ref)+' '+(r.p===0.5?'':hit?'✓':'✗')+'</td></tr>'; }).join("")+'</tbody></table></div>':'')
    +'<div class="wx-fine">วิธีวัด: สัญญาอ้างอิง = สัญญาแรกที่ยังไม่หมดอายุ ณ วันครบกำหนด เทียบราคาสัญญาเดียวกัน (ไม่ปนส่วนต่างตอน roll) · คำทำนายรายวันซ้อนทับกัน จึงนับ "ตัวอย่างอิสระ" ≈ จำนวนแถว ÷ จำนวนวันของเป้า (ต้อง ≥ '+sc.min_indep+' ชุด ≈ '+(sc.min_indep*10)+' วันสำหรับเป้า 10 วัน ก่อนจะสรุปอะไรได้) · เริ่มสะสมตั้งแต่วันที่ติดตั้ง ย้อนหลังคำนวณไม่ได้เพราะไม่มี input ของ agent ในอดีต · ผลที่ออกมาเป็นหลักฐานเชิงสถิติ ไม่ใช่คำรับรองผลกำไร</div></div>';
}

function rollInit(){
  if(!getEl("fxRollStyle")){
    const st=document.createElement("style"); st.id="fxRollStyle";
    st.textContent=`
    #systemTabs .tab:has(.fx-badge){white-space:nowrap;}
    .fx-badge{display:inline-block;margin-left:6px;font-size:10px;font-weight:800;line-height:1;padding:3px 7px;border-radius:10px;background:#f59e0b;color:#1a1200;vertical-align:middle;}
    .fx-badge.red{background:#ef4444;color:#fff;animation:fxPulse 1.6s ease-in-out infinite;} @keyframes fxPulse{50%{box-shadow:0 0 0 4px #ef444433;}}
    .mt5-warn.urgent{background:#450a0a55;border-color:#b91c1c;color:#fecaca;}
    html[data-theme="light"] .mt5-warn.urgent{background:#fee2e2;border-color:#f08a8a;color:#7f1d1d;}
    .rw-head{display:flex;flex-wrap:wrap;align-items:center;gap:6px 12px;font-size:14px;margin-bottom:2px;} .rw-head b{font-size:17px;color:var(--sc);} .rw-left{color:var(--sc);font-weight:800;}
    .rw-pill{font-size:10.5px;font-weight:700;padding:3px 10px;border-radius:12px;border:1px solid var(--sc);color:var(--sc);background:color-mix(in srgb,var(--sc) 12%,transparent);}
    .rw-n{margin-left:auto;font-size:11.5px;color:var(--muted);display:inline-flex;align-items:center;gap:6px;} .rw-n input{width:56px;background:var(--panel-2);border:1px solid var(--border);color:var(--text);border-radius:7px;padding:4px 6px;font-size:13px;font-weight:700;text-align:center;}
    .rw-route{margin:0 0 2px;} .rw-route .wxf-route{margin:18px 24px 6px 8px;} .rw-tick{position:absolute;top:-7px;width:2px;height:20px;background:var(--mean);border-radius:2px;transform:translateX(-1px);}
    .rw-lab{display:flex;justify-content:space-between;font-size:10.5px;color:var(--muted);padding:0 4px;}
    .rw-up{display:flex;flex-wrap:wrap;gap:6px;margin:8px 0 6px;} .rw-up span{font-size:12px;font-weight:700;padding:4px 10px;border-radius:9px;border:1px solid var(--border);background:var(--panel-2);} .rw-up span.on{border-color:var(--aqua);color:var(--aqua);} .rw-up small{font-weight:500;color:var(--muted);font-size:10.5px;margin-left:4px;}
    .rw-plan{font-size:11.5px;color:var(--muted);background:var(--panel-2);border:1px solid var(--border);border-radius:9px;padding:7px 10px;margin:4px 0 8px;line-height:1.5;} .rw-plan b{color:var(--text);}
    .rw-sub,.wxs-sub{font-size:12px;font-weight:700;margin:10px 0 4px;color:var(--aqua);}
    .wxal{border:1px solid #92400e;background:#42200633;border-radius:11px;padding:9px 13px;margin-bottom:12px;font-size:12px;line-height:1.55;} .wxal.calm{border-color:var(--border);background:var(--panel-2);}
    .wxal-h{font-weight:800;color:#fbbf24;margin-bottom:3px;} .wxal.calm .wxal-h{color:var(--muted);} .wxal-h span{font-weight:500;color:var(--muted);font-size:11px;margin-left:8px;}
    .wxal-i{display:flex;gap:8px;align-items:baseline;} .wxal-i i{flex:0 0 8px;height:8px;border-radius:50%;background:var(--c);transform:translateY(-1px);}
    html[data-theme="light"] .wxal:not(.calm){background:#fef3c7;border-color:#f0c46b;} html[data-theme="light"] .wxal-h{color:#92400e;}
    .wxs{margin-bottom:12px;} .wxs-line{font-size:12px;color:var(--muted);margin:2px 0 10px;line-height:1.6;} .wxs-line b{color:var(--text);}
    .wxs-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px;} @media(max-width:900px){.wxs-grid{grid-template-columns:1fr;}}
    .wxs-card{border:1px solid var(--border);border-left:3px solid var(--c);border-radius:11px;padding:10px 13px;background:var(--panel-2);min-width:0;}
    .wxs-t{display:flex;justify-content:space-between;align-items:center;gap:8px;font-size:12.5px;font-weight:700;} .wxs-pill{font-size:10px;font-weight:700;padding:2px 9px;border-radius:11px;border:1px solid var(--c);color:var(--c);background:color-mix(in srgb,var(--c) 12%,transparent);}
    .wxs-big{margin:4px 0 6px;} .wxs-big span{font-family:var(--fx-num,inherit);font-size:30px;font-weight:700;color:var(--c);letter-spacing:-.02em;} .wxs-big small{margin-left:10px;color:var(--muted);font-size:11px;}
    .wxs-row{display:grid;grid-template-columns:1fr auto;gap:2px 10px;font-size:11.5px;align-items:baseline;padding:2px 0;} .wxs-row span{color:var(--muted);} .wxs-row b{font-family:var(--fx-num,inherit);font-size:14px;} .wxs-row small{grid-column:1/-1;color:var(--muted);font-size:10px;}
    .wxs-cal{display:grid;grid-template-columns:repeat(4,1fr);gap:5px;margin:2px 0 7px;} .wxs-cal span{font-size:9.5px;color:var(--muted);background:var(--panel);border:1px solid var(--border);border-radius:7px;padding:3px 5px;text-align:center;line-height:1.35;} .wxs-cal b{display:block;font-size:12px;color:var(--text);} .wxs-cal small{font-size:9px;}
    .wxs-v{font-size:11px;line-height:1.5;color:var(--text);}
    `;
    document.head.appendChild(st);
  }
  rollBadge(); setInterval(rollBadge,60000);
  setTimeout(wxEnsure,5000); setInterval(()=>{ if(!document.hidden)wxEnsure(); },300000);        // ดึงข้อมูลสภาพอากาศเบื้องหลัง เพื่อให้ป้ายเตือนบนแท็บอัปเดตแม้ไม่ได้เปิดแท็บ Weather
}

// ═══════════════ BOOT ═══════════════
// หน้าหลัก = แท็บ RoadRadar (ย้ายไปไว้แท็บแรก และเปิดเป็นหน้าแรกทุกครั้ง)
function rrHomeTab(){ const tabs=getEl("systemTabs"), b=tabs&&tabs.querySelector('[data-sys="combo"]'); if(!b)return; tabs.prepend(b); state.system="combo"; tabs.querySelectorAll(".tab").forEach(x=>x.classList.toggle("active",x===b)); }
(async function boot(){
  initControls();
  rrHomeTab();
  fxInit();
  initPastOption();
  mt5Init();
  bwInit();
  wxInit();
  planInject();
  fxInjectFonts();
  rollInit();
  startSpotPoll();
  await loadContracts();
  renderInputs();
  await loadDB();
  renderAll();
  fetchTV();
})();

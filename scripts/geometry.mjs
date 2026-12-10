export const MAX_HOLES = 256;
export const MAX_VERTICES = 40;
export const TTL = 10 * 60 * 1000;

export function pointOK(p, bounds) {
  return p && Number.isFinite(p.x) && Number.isFinite(p.y)
    && p.x >= bounds.x && p.x <= bounds.x + bounds.width
    && p.y >= bounds.y && p.y <= bounds.y + bounds.height;
}

export function rectFrom(a, b) {
  return {type:"rectangle", x:Math.min(a.x,b.x), y:Math.min(a.y,b.y),
    width:Math.abs(a.x-b.x), height:Math.abs(a.y-b.y), rotation:0, hole:true};
}

export function squareGrid(grid) {
  if(!grid?.isSquare||!Number.isFinite(grid.size)||grid.size<=0||
      typeof grid.getOffset!=="function"||typeof grid.getTopLeftPoint!=="function")return null;
  return {size:grid.size,corner:p=>grid.getTopLeftPoint(grid.getOffset(p))};
}

export function passageFrom(a,b,grid) {
  if(!grid)return rectFrom(a,b);
  const u=grid.corner(a),v=grid.corner(b);
  return rectFrom(
    {x:Math.min(u.x,v.x),y:Math.min(u.y,v.y)},
    {x:Math.max(u.x,v.x)+grid.size,y:Math.max(u.y,v.y)+grid.size}
  );
}

function snapHole(s,grid) {
  if(!grid)return rectFrom(s,{x:s.x+s.width,y:s.y+s.height});
  const inset=Math.min(.01,s.width/4,s.height/4);
  return passageFrom({x:s.x+inset,y:s.y+inset},
    {x:s.x+s.width-inset,y:s.y+s.height-inset},grid);
}

function paddedLimits(bounds,pad) {
  return {x:bounds.x-pad,y:bounds.y-pad,width:bounds.width+2*pad,height:bounds.height+2*pad};
}

export function relocateShapes(existing,at,grid,bounds) {
  if(!existing?.length)return null;
  const [base,...holes]=existing;
  const from=grid?grid.corner(base):base, to=grid?grid.corner(at):at;
  let dx=to.x-from.x,dy=to.y-from.y;
  // A partial edge cell can place an off-centre anchor outside the playable map.
  if(grid&&bounds){
    const clampStep=(delta,min,max)=>Math.min(Math.floor(max/grid.size)*grid.size,
      Math.max(Math.ceil(min/grid.size)*grid.size,delta));
    dx=clampStep(dx,bounds.x-base.x,bounds.x+bounds.width-base.x);
    dy=clampStep(dy,bounds.y-base.y,bounds.y+bounds.height-base.y);
  }
  return [{...base,x:base.x+dx,y:base.y+dy},...holes.map(s=>s.type==="polygon"
    ? {...s,points:s.points.map((n,i)=>n+(i%2?dy:dx))}
    : {...s,x:s.x+dx,y:s.y+dy})];
}

export async function repositionRegion(scene,id,shapes,isManaged) {
  const region=scene.regions.get(id);
  if(!isManaged(region))throw Error("Исходной зоны уже нет.");
  await region.update({shapes});
  return scene.regions.get(id)??region;
}

export function suppressRegionPreview(object) {
  if(!object||typeof object.renderable!=="boolean")return ()=>{};
  const before=object.renderable;
  object.renderable=false;
  return ()=>{if(!object.destroyed)object.renderable=before;};
}

export function polygonFrom(vertices) {
  return {type:"polygon", points:vertices.flatMap(p=>[p.x,p.y]), hole:true};
}

function intersects(a,b,c,d) {
  const turn = (p,q,r) => (q.x-p.x)*(r.y-p.y)-(q.y-p.y)*(r.x-p.x);
  const on = (p,q,r) => r.x >= Math.min(p.x,q.x) && r.x <= Math.max(p.x,q.x)
    && r.y >= Math.min(p.y,q.y) && r.y <= Math.max(p.y,q.y);
  const ab=turn(a,b,c), ac=turn(a,b,d), cd=turn(c,d,a), ce=turn(c,d,b);
  if (!ab && on(a,b,c) || !ac && on(a,b,d) || !cd && on(c,d,a) || !ce && on(c,d,b)) return true;
  return Math.sign(ab)*Math.sign(ac)<0 && Math.sign(cd)*Math.sign(ce)<0;
}

export function validPolygon(points,bounds) {
  if (!Array.isArray(points) || points.length < 6 || points.length > MAX_VERTICES*2 || points.length%2) return false;
  const vertices=[];
  for(let i=0;i<points.length;i+=2) vertices.push({x:points[i],y:points[i+1]});
  if (!vertices.every(p=>pointOK(p,bounds))) return false;
  const n=vertices.length;
  if (new Set(vertices.map(p=>p.x+","+p.y)).size!==n) return false;
  const area=vertices.reduce((sum,p,i)=>{const q=vertices[(i+1)%n];return sum+p.x*q.y-q.x*p.y},0);
  if (Math.abs(area)<2) return false;
  for(let i=0;i<n;i++) for(let j=i+2;j<n;j++){
    if(i===0&&j===n-1) continue;
    if(intersects(vertices[i],vertices[(i+1)%n],vertices[j],vertices[(j+1)%n])) return false;
  }
  return true;
}

export function sanitizeDraft(input,{bounds,radius,grid=null,allowOverhang=false}) {
  if (!Number.isFinite(radius) || radius<=0 || !Array.isArray(input) ||
      input.length<1 || input.length>MAX_HOLES+1) return null;
  const [base,...holes]=input;
  if (!base || base.type!=="circle" || base.hole || !pointOK(base,bounds)) return null;
  const shapes=[{type:"circle",x:base.x,y:base.y,radius,gridBased:false}];
  // A saved passage moves with its circle, including the part outside the map.
  // Limit coordinates to at most one original map span beyond each edge.
  const extent=allowOverhang?{x:bounds.x-bounds.width,y:bounds.y-bounds.height,
    width:3*bounds.width,height:3*bounds.height}:bounds;
  const limits=grid?paddedLimits(extent,grid.size):extent;
  for(const s of holes) {
    if(!s || s.hole!==true) return null;
    if(s.type==="rectangle" && (!s.rotation || s.rotation===0)
        && Number.isFinite(s.width) && s.width>=1 && Number.isFinite(s.height) && s.height>=1
        && pointOK(s,limits) && pointOK({x:s.x+s.width,y:s.y+s.height},limits)) {
      const snapped=snapHole(s,grid);
      if(!pointOK(snapped,limits)||!pointOK({x:snapped.x+snapped.width,y:snapped.y+snapped.height},limits))return null;
      shapes.push(snapped);
    }
    else if(s.type==="polygon" && validPolygon(s.points,extent))
      shapes.push({type:"polygon",points:[...s.points],hole:true});
    else return null;
  }
  return shapes;
}

export function canSubmit(grant,userId,now) {
  return !!grant && grant.userId===userId && !grant.busy && now<grant.expires;
}

const PLANT_COLORS=["#218b38","#a26319","#18877d","#7c6ba5"];
export function zoneAppearance(visibility,used=[]) {
  const usedColors=used.map(c=>c.toLowerCase());
  const color=PLANT_COLORS.find(c=>!usedColors.includes(c))??PLANT_COLORS[used.length%PLANT_COLORS.length];
  return {visibility:visibility.ALWAYS,highlightMode:"shapes",color,displayMeasurements:false};
}
export function newestDraft(entries,userId,levelId,time) {
  return entries.filter(d=>d.type==="draft"&&d.player===userId&&d.levelId===levelId&&d.expires>time)
    .sort((a,b)=>(b.issuedAt??b.expires)-(a.issuedAt??a.expires))[0];
}

const MAX_BRUSH_CELLS=16384;
function inPolygon(x,y,points){
  let inside=false;
  for(let i=0,j=points.length-2;i<points.length;j=i,i+=2){
    const ax=points[i],ay=points[i+1],bx=points[j],by=points[j+1];
    if((ay>y)!==(by>y)&&x<(bx-ax)*(y-ay)/(by-ay)+ax)inside=!inside;
  }
  return inside;
}

export function paintCells(holes,a,b,grid,bounds,open) {
  if(!grid||!pointOK(a,bounds)||!pointOK(b,bounds))return null;
  const s=grid.size, origin=grid.corner({x:0,y:0}), map=new Map();
  const indices=p=>{
    const c=grid.corner(p);
    return [Math.round((c.x-origin.x)/s),Math.round((c.y-origin.y)/s)];
  };
  const cellKey=(j,i)=>j+","+i;
  const mark=(j,i,enabled)=>{if(enabled)map.set(cellKey(j,i),[j,i]);else map.delete(cellKey(j,i));};
  for(const h of holes){
    let low, high, polygon;
    if(h.type==="rectangle"){low=h; high={x:h.x+h.width,y:h.y+h.height};}
    else if(h.type==="polygon"){
      polygon=h.points;
      const xs=polygon.filter((_,i)=>!(i%2)),ys=polygon.filter((_,i)=>i%2);
      low={x:Math.min(...xs),y:Math.min(...ys)};high={x:Math.max(...xs),y:Math.max(...ys)};
    }else continue;
    const [ja,ia]=indices({x:low.x+.001,y:low.y+.001});
    const [jb,ib]=indices({x:high.x-.001,y:high.y-.001});
    if((jb-ja+1)*(ib-ia+1)>MAX_BRUSH_CELLS)return null;
    for(let i=ia;i<=ib;i++)for(let j=ja;j<=jb;j++){
      if(!polygon||inPolygon(origin.x+(j+.5)*s,origin.y+(i+.5)*s,polygon))mark(j,i,true);
      if(map.size>MAX_BRUSH_CELLS)return null;
    }
  }
  const stamps=new Map();
  const steps=Math.max(1,Math.ceil(Math.hypot(b.x-a.x,b.y-a.y)/(s/3)));
  if(steps>MAX_BRUSH_CELLS)return null;
  for(let k=0;k<=steps;k++){
    const [j,i]=indices({x:a.x+(b.x-a.x)*k/steps,y:a.y+(b.y-a.y)*k/steps});
    stamps.set(cellKey(j,i),[j,i]);
  }
  let changed=false;
  for(const [key,[j,i]] of stamps){
    if(map.has(key)!==open){mark(j,i,open);changed=true;}
  }
  // An untouched legacy polygon must not change merely because a brush was selected.
  if(!changed)return holes;
  if(map.size>MAX_BRUSH_CELLS)return null;
  const rows=new Map();
  for(const [j,i] of map.values()){
    const row=rows.get(i)??[];row.push(j);rows.set(i,row);
  }
  const rects=[];let previous=new Map(),last=-Infinity;
  for(const [i,row] of [...rows].sort(([a],[b])=>a-b)){
    if(last+1!==i)previous=new Map();
    const current=new Map();row.sort((a,b)=>a-b);
    for(let k=0;k<row.length;k++){
      const left=row[k];while(row[k+1]===row[k]+1)k++;
      const right=row[k], key=left+":"+right;
      const extending=previous.get(key);
      if(extending){extending.height+=s;current.set(key,extending);}
      else{
        const rect={type:"rectangle",x:origin.x+left*s,y:origin.y+i*s,width:(right-left+1)*s,height:s,rotation:0,hole:true};
        rects.push(rect);current.set(key,rect);
      }
    }
    previous=current;last=i;
  }
  return rects.length<=MAX_HOLES?rects:null;
}

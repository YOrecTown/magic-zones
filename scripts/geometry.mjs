export const MAX_HOLES = 24;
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

export function relocateShapes(existing,at,grid) {
  if(!existing?.length)return null;
  const [base,...holes]=existing;
  const from=grid?grid.corner(base):base, to=grid?grid.corner(at):at;
  const dx=to.x-from.x,dy=to.y-from.y;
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

export function sanitizeDraft(input,{bounds,radius,grid=null}) {
  if (!Number.isFinite(radius) || radius<=0 || !Array.isArray(input) ||
      input.length<1 || input.length>MAX_HOLES+1) return null;
  const [base,...holes]=input;
  if (!base || base.type!=="circle" || base.hole || !pointOK(base,bounds)) return null;
  const shapes=[{type:"circle",x:base.x,y:base.y,radius,gridBased:false}];
  const limits=grid?paddedLimits(bounds,grid.size):bounds;
  for(const s of holes) {
    if(!s || s.hole!==true) return null;
    if(s.type==="rectangle" && (!s.rotation || s.rotation===0)
        && Number.isFinite(s.width) && s.width>=1 && Number.isFinite(s.height) && s.height>=1
        && pointOK(s,limits) && pointOK({x:s.x+s.width,y:s.y+s.height},limits)) {
      const snapped=snapHole(s,grid);
      if(!pointOK(snapped,limits)||!pointOK({x:snapped.x+snapped.width,y:snapped.y+snapped.height},limits))return null;
      shapes.push(snapped);
    }
    else if(s.type==="polygon" && validPolygon(s.points,bounds))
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

import {findConcentration,zoneConcentrationEnded} from "./auras.mjs";
import {postZoneCard} from "./ground-spells.mjs";
import {zoneAppearance} from "./geometry.mjs";

const ID="magic-zones";
const FIRE=["wall-of-fire","wall-of-fire-ring"], WATER=["wall-of-water","wall-of-water-ring"];
export const isWallPreset=id=>FIRE.includes(id)||WATER.includes(id);
const getZone=r=>r?.getFlag?.(ID,"zone");
const activeGM=()=>game.user?.isGM&&(game.users.activeGM?.id??game.user.id)===game.user.id;

// An optional 2D sight boundary only: Foundry walls span their assigned level.
export function fireSightWalls(shapes,levelId,ownerId,C=CONST){
  const first=shapes[0];
  const points=first.type==="circle"?Array.from({length:32},(_,i)=>{
    const a=2*Math.PI*i/32;
    return [first.x+first.radius*Math.cos(a),first.y+first.radius*Math.sin(a)].map(Math.round);
  }):Array.from({length:first.points.length/2},(_,i)=>first.points.slice(2*i,2*i+2).map(Math.round));
  return points.flatMap((p,i)=>{
    const q=points[(i+1)%points.length];
    if(p[0]===q[0]&&p[1]===q[1])return [];
    return [{c:[...p,...q],levels:[levelId],move:C.WALL_MOVEMENT_TYPES.NONE,
      sight:C.EDGE_SENSE_TYPES.NORMAL,light:C.EDGE_SENSE_TYPES.NONE,sound:C.EDGE_SENSE_TYPES.NONE,
      flags:{[ID]:{spellWallOwner:ownerId}}}];
  });
}
function validateShapes(shapes,ring){
  if(!Array.isArray(shapes)||shapes.length!==(ring?2:1))return false;
  const [a,b]=shapes;
  if(ring)return [a,b].every(c=>c.type==="circle"&&[c.x,c.y,c.radius].every(Number.isFinite)&&c.radius>0)
    &&a.x===b.x&&a.y===b.y&&!a.hole&&b.hole===true&&b.radius<a.radius;
  return a.type==="polygon"&&!a.hole&&a.points?.length===8&&a.points.every(Number.isFinite);
}
export const FIRE_HEAT_BEHAVIOR=ID+".fireHeat";
const all=c=>Array.from(c?.values?.()??c??[]);
const lookup=(c,id)=>c?.get?.(id)??all(c).find(x=>x.id===id);
export function fireHeatShapes(shapes,side,width){
  if(!Number.isFinite(width)||width<=0||!shapes?.length)return [];
  const [outer,inner]=shapes, round=outer.type==="circle";
  if(!validateShapes(shapes,round))return [];
  if(round){
    if(side==="outside")return [{...outer,radius:outer.radius+width},{...inner}];
    if(side==="inside")return [{...outer},...(inner.radius>width?[{...inner,radius:inner.radius-width}]:[])];
    return [];
  }
  if(!["positive","negative"].includes(side))return [];
  const q=outer.points.slice(),dx=q[2]-q[0],dy=q[3]-q[1],len=Math.hypot(dx,dy);
  if(!len)return [];
  const sign=side==="positive"?1:-1;
  for(const i of side==="positive"?[2,4]:[0,6]){
    q[i]+=sign*width*dx/len;q[i+1]+=sign*width*dy/len;
  }
  return [{...outer,points:q}];
}
const fromRegion=r=>all(r?.shapes).map(s=>s.toObject?.()??s);
const linkedHeat=(scene,id)=>all(scene?.regions).filter(r=>getZone(r)?.heatParent===id&&getZone(r)?.type==="fire-heat");
const battlefield=(scene)=>all(game.combats).find(c=>c.started&&c.scene?.id===scene.id)
  ??(game.combat?.started&&game.combat.scene?.id===scene.id?game.combat:null);
const remembered=new Map(), pending=new Set();
function liveFire(region){
  const z=getZone(region);
  return FIRE.includes(z?.preset)&&z.automation==="spell-wall"&&z.heatSide&&
    Number.isInteger(z.tier)&&z.tier>=4&&z.tier<=9&&z.expiresAt>game.time.worldTime&&!region.hidden?z:null;
}
async function requestFireHazard(region,token,event,{combat=null,round,turn,moveId}={}){
  const z=liveFire(region);
  if(!activeGM()||!z||!token?.actor||!["enter","end"].includes(event))return false;
  combat??=battlefield(region.parent);
  const stamp=combat?.started?combat.id+":"+(round??combat.round)+":"+(turn??combat.turn):moveId;
  if(!stamp)return false;
  const key=(region.uuid??region.id)+":"+token.id+":"+event;
  if(remembered.get(key)===stamp||pending.has(key+":"+stamp))return false;
  pending.add(key+":"+stamp);
  try{
    const dice=z.tier+1;
    const topic=event==="enter"?"Первый вход в саму стену на этом ходу.":"Конец хода в стене или на горячей стороне.";
    const sent=await postZoneCard(region,token,"<p>"+topic+" "+dice+"к8 огнём, без спасброска.</p>",
      {kind:"wallFireDamage",dice,damageType:"fire",fail:false});
    if(sent){remembered.set(key,stamp);if(remembered.size>4096)remembered.delete(remembered.keys().next().value);}
    return sent;
  }finally{pending.delete(key+":"+stamp);}
}
export function registerFireHeat(){
  const cfg=CONFIG.RegionBehavior, Base=foundry.data.regionBehaviors.RegionBehaviorType;
  if(!cfg?.dataModels||!Base)return false;
  class FireHeatBehavior extends Base{
    static defineSchema(){return {};}
    static events={[CONST.REGION_EVENTS.TOKEN_TURN_END]:async function(e){
      if(e.data.skipped)return;
      const heat=this.region, link=getZone(heat);
      const root=lookup(heat?.parent?.regions,link?.heatParent);
      if(root&&inHeat(heat,e.data.token))await requestFireHazard(root,e.data.token,"end",e.data);
    }};
  }
  cfg.dataModels[FIRE_HEAT_BEHAVIOR]=FireHeatBehavior;
  return true;
}
const inHeat=(region,token)=>!!token?.actor&&(token.testInsideRegion?.(region)??region.tokens?.has?.(token)??false);
export async function handleFireWallMovement(token,movement){
  if(!activeGM()||!token?.actor||!movement?.id||!movement.origin||!movement.passed?.waypoints?.length||
    ["config","hud","undo","paste"].includes(movement.method)||typeof token.segmentizeRegionMovementPath!=="function")return;
  const points=[movement.origin,...movement.passed.waypoints];
  for(const region of all(token.parent?.regions)){
    if(!liveFire(region))continue;
    const enters=token.segmentizeRegionMovementPath(region,points).some(s=>s.type===CONST.REGION_MOVEMENT_SEGMENTS.ENTER);
    if(enters)await requestFireHazard(region,token,"enter",{moveId:movement.id});
  }
}
export async function checkFireEnd(region,token){
  if(!game.user?.isGM||!liveFire(region))return false;
  const heat=linkedHeat(region.parent,region.id)[0];
  return heat&&inHeat(heat,token)?requestFireHazard(region,token,"end",{moveId:"manual:"+game.time.worldTime}):false;
}
function heatChanges(region,shapes){
  return {shapes,levels:Array.from(region.levels??[]),elevation:region.elevation.toObject?.()??region.elevation};
}
export async function syncFireHeat(region,changes){
  const z=getZone(region);
  if(!activeGM()||!FIRE.includes(z?.preset)||!z?.heatSide||!changes||
      !["shapes","elevation","levels"].some(k=>k in changes))return;
  const shapes=fireHeatShapes(fromRegion(region),z.heatSide,z.heatWidth);
  if(!shapes.length)return;
  for(const child of linkedHeat(region.parent,region.id))await child.update(heatChanges(region,shapes));
}
async function requestCastSave(region,dc,tier){
  const membership=new Set(Array.from(region.tokens??[],t=>t.id));
  const targets=Array.from(region.parent?.tokens??region.tokens??[]).filter(t=>t.actor&&
    (typeof t.testInsideRegion==="function"?t.testInsideRegion(region):membership.has(t.id)));
  if(!targets.length)return;
  const save=await foundry.applications.ux.TextEditor.enrichHTML("[[/save dex "+dc+" format=long]]");
  const dice=tier+1;
  for(const token of targets)await postZoneCard(region,token,
    "<p>"+save+" при появлении стены. Провал: "+dice+"d8 урона огнём, успех: половина.</p>",
    {kind:"wallFireDamage",dice,damageType:"fire",fail:true});
}
export async function createSpellWall(scene,ctx,preset,o,shapes){
  const id=preset?.id??preset, fire=FIRE.includes(id), ring=id?.endsWith("-ring")??false;
  const scale=ctx.metric ? .3 : 1;
  const maxHeight=(fire||ring?20:10)*scale;
  const height=o.height??maxHeight, tier=o.tier??4;
  const side=fire?(o.heatSide??(ring?"inside":"positive")):null, heatWidth=10*scale*ctx.distancePixels;
  const heat=fire?fireHeatShapes(shapes,side,heatWidth):[];
  if(!game.user?.isGM||game.system.id!=="dnd5e"||!isWallPreset(id)||!validateShapes(shapes,ring)||
    !Number.isFinite(ctx.floor)||!ctx.levelId||!Number.isFinite(game.time.worldTime)||
    !Number.isFinite(height)||height<=0||height>maxHeight||
    ![2014,2024].includes(o.edition)||(!fire&&o.edition!==2014)||
    (fire&&(!heat.length||!Number.isInteger(tier)||tier<4||tier>9||o.dc!=null&&(!Number.isInteger(o.dc)||o.dc<1||o.dc>40))))
    throw Error("Проверь форму, высоту, редакцию и параметры магической стены.");
  const name=preset?.name??(fire?"Огненная стена":"Водяная стена");
  const names=new Set(Array.from(scene.regions,r=>r.name));
  let unique=name;
  for(let n=2;names.has(unique);n++)unique=name+" "+n;
  const used=Array.from(scene.regions).map(r=>String(r.color));
  const caster=o.casterId?scene.tokens?.get(o.casterId):null;
  const concentration=findConcentration(caster?.actor,{id:fire?"wall-of-fire":"wall-of-water",
    english:fire?"Wall of Fire":"Wall of Water",name:fire?"Огненная стена":"Водяная стена"});
  const [region]=await scene.createEmbeddedDocuments("Region",[{
    name:unique,shapes,levels:[ctx.levelId],elevation:{bottom:ctx.floor,top:ctx.floor+height,topInclusive:true},
    ...zoneAppearance(CONST.REGION_VISIBILITY,used),restriction:{enabled:false},
    behaviors:fire?[]:[{type:"modifyMovementCost",name:"Водяная стена: труднопроходимая местность",system:{difficulties:{walk:2}}}],
    flags:{[ID]:{zone:{type:"active",preset:id,edition:o.edition,automation:"spell-wall",levelId:ctx.levelId,
      visual:1,heatSide:side,heatWidth:fire?heatWidth:null,tier:fire?tier:null,casterId:caster?.id??null,concentrationId:concentration?.id??null,expiresAt:game.time.worldTime+(fire?60:600),obscure:fire&&o.obscure===true}}}
  }]);
  if(!region)throw Error("Foundry не создала магическую стену.");
  if(fire){
    try{
      const [child]=await scene.createEmbeddedDocuments("Region",[{name:unique+" — горячая сторона",
        ...heatChanges(region,heat),locked:true,visibility:CONST.REGION_VISIBILITY.GAMEMASTER,highlightMode:"shapes",
        color:"#e98d38",displayMeasurements:false,restriction:{enabled:false},
        flags:{[ID]:{zone:{type:"fire-heat",heatParent:region.id,levelId:ctx.levelId}}},
        behaviors:[{type:FIRE_HEAT_BEHAVIOR,name:"Урон в конце хода",system:{}}]}]);
      if(!child)throw Error("Foundry не создала область жара.");
    }catch(error){
      await cleanupSpellWall(region,{force:true}).catch(console.error);await region.delete().catch(console.error);throw error;
    }
  }
  if(fire&&o.obscure===true){
    try{
      const data=fireSightWalls(shapes,ctx.levelId,region.id);
      if(!data.length||(await scene.createEmbeddedDocuments("Wall",data)).length!==data.length)
        throw Error("Foundry не сохранила границу зрения.");
    }catch(error){
      await cleanupSpellWall(region,{force:true}).catch(console.error);
      await region.delete().catch(console.error);throw error;
    }
  }
  if(fire&&o.dc!=null)await requestCastSave(region,o.dc,tier).catch(console.error);
  return region;
}
export async function cleanupSpellWall(region,{force=false}={}){
  const z=getZone(region),scene=region?.parent;
  if(!(force?game.user?.isGM:activeGM())||!scene||z?.automation!=="spell-wall"||!isWallPreset(z.preset))return;
  const ids=Array.from(scene.walls??[]).filter(w=>w.getFlag?.(ID,"spellWallOwner")===region.id).map(w=>w.id);
  if(ids.length)await scene.deleteEmbeddedDocuments("Wall",ids);
  const heatIds=linkedHeat(scene,region.id).map(r=>r.id);
  if(heatIds.length)await scene.deleteEmbeddedDocuments("Region",heatIds);
}
const clearing=new Set();
export async function expireSpellWalls(){
  if(!activeGM())return;
  for(const scene of game.scenes){
    const key=id=>scene.id+":"+id;
    const ids=Array.from(scene.regions).filter(r=>{
      const z=getZone(r);
      return z?.type==="active"&&z.automation==="spell-wall"&&isWallPreset(z.preset)&&
        Number.isFinite(z.expiresAt)&&(game.time.worldTime>=z.expiresAt||zoneConcentrationEnded(scene,z))&&!clearing.has(key(r.id));
    }).map(r=>r.id);
    if(!ids.length)continue;
    ids.forEach(id=>clearing.add(key(id)));
    try{await scene.deleteEmbeddedDocuments("Region",ids);}
    finally{ids.forEach(id=>clearing.delete(key(id)));}
  }
}

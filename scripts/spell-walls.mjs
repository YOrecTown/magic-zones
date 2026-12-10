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
  if(!game.user?.isGM||game.system.id!=="dnd5e"||!isWallPreset(id)||!validateShapes(shapes,ring)||
    !Number.isFinite(ctx.floor)||!ctx.levelId||!Number.isFinite(game.time.worldTime)||
    !Number.isFinite(height)||height<=0||height>maxHeight||
    ![2014,2024].includes(o.edition)||(!fire&&o.edition!==2014)||
    (fire&&o.dc!=null&&(!Number.isInteger(o.dc)||o.dc<1||o.dc>40||!Number.isInteger(tier)||tier<4||tier>9)))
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
      visual:1,casterId:caster?.id??null,concentrationId:concentration?.id??null,expiresAt:game.time.worldTime+(fire?60:600),obscure:fire&&o.obscure===true}}}
  }]);
  if(!region)throw Error("Foundry не создала магическую стену.");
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

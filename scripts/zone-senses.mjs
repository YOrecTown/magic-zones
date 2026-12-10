import {findConcentration,zoneConcentrationEnded} from "./auras.mjs";
import {pointOK,zoneAppearance} from "./geometry.mjs";

const ID="magic-zones";
export const SENSES_BEHAVIOR=ID+".sensesZone";
const configs={
  "fog-cloud":{name:"Туманное облако",english:"Fog Cloud",feet:20,seconds:3600,level:1,summary:"Сильная заслонённость; контур обзора в 2D"},
  darkness:{name:"Тьма",english:"Darkness",feet:15,seconds:600,level:2,summary:"Неподвижный источник магической тьмы"},
  silence:{name:"Тишина",english:"Silence",feet:20,seconds:600,level:2,summary:"Граница звука сцены и напоминания правил"},
  "stinking-cloud":{name:"Зловонное облако",english:"Stinking Cloud",feet:20,seconds:60,level:3,summary:"Контур обзора и спасброски в начале хода"}
};
export const SENSE_PRESETS=Object.freeze(Object.entries(configs).map(([id,c])=>
  Object.freeze({id,name:c.name,english:c.english,group:"Видимость и звук",editions:"2014 / 2024",summary:c.summary})
));
export const isSensePreset=id=>Object.hasOwn(configs,id);

const zone=r=>r?.getFlag?.(ID,"zone");
const ownedAsset=a=>a.getFlag?.(ID,"senseOwner");
const activeGM=()=>game.user?.isGM&&(game.users.activeGM?.id??game.user.id)===game.user.id;
const esc=text=>String(text).replace(/[&<>]/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;"})[c]);
const units=ctx=>ctx.metric ? .3 : 1;

function radiusFor(ctx,preset,tier=1){
  const c=isSensePreset(preset)?configs[preset]:null;
  if(!c||!Number.isFinite(ctx.distancePixels)||ctx.distancePixels<=0)return null;
  if(preset==="fog-cloud"&&(!Number.isInteger(tier)||tier<1||tier>9))return null;
  return c.feet*(preset==="fog-cloud"?tier:1)*units(ctx);
}

export function sensesShape(center,ctx,preset,{tier=1}={}){
  const radius=radiusFor(ctx,preset,tier);
  if(!radius||!pointOK(center,ctx.bounds))return null;
  return {type:"circle",x:Math.round(center.x),y:Math.round(center.y),radius:radius*ctx.distancePixels,hole:false,gridBased:false};
}

function scope(regionId){return {[ID]:{senseOwner:regionId}};}
function wallCircle(shape,ctx,regionId,preset,C){
  const sense=C.EDGE_SENSE_TYPES, movement=C.WALL_MOVEMENT_TYPES;
  const n=32, xy=Array.from({length:n},(_,i)=>{
    const a=2*Math.PI*i/n;
    return [Math.round(shape.x+shape.radius*Math.cos(a)),Math.round(shape.y+shape.radius*Math.sin(a))];
  });
  const sound=preset==="silence";
  return xy.flatMap((p,i)=>{
    const q=xy[(i+1)%n];
    if(p[0]===q[0]&&p[1]===q[1])return [];
    return [{c:[...p,...q],levels:[ctx.levelId],move:movement.NONE,
      sight:sound?sense.NONE:sense.NORMAL,light:sense.NONE,
      sound:sound?sense.NORMAL:sense.NONE,flags:scope(regionId)}];
  });
}

export function senseAssets(shape,ctx,regionId,preset,{tier=1,obscure=true}={},C=CONST){
  if(preset==="darkness")return {type:"AmbientLight",data:[{name:"Тьма · Магические зоны",
    x:shape.x,y:shape.y,elevation:ctx.floor,levels:[ctx.levelId],walls:false,vision:false,locked:true,
    config:{negative:true,bright:radiusFor(ctx,preset,tier),dim:0,priority:1,attenuation:0},
    flags:scope(regionId)}]};
  if(obscure&&["fog-cloud","stinking-cloud","silence"].includes(preset))
    return {type:"Wall",data:wallCircle(shape,ctx,regionId,preset,C)};
  return null;
}

export function sphereContainsToken(token,region,z,{fully=false}={}){
  const s=z.sphere, grid=token.parent?.grid?.distance;
  const size=token.getSize?.();
  if(!s||!size||![token.x,token.y,token.elevation,size.width,size.height].every(Number.isFinite))return false;
  if(!region.includedInLevel?.(token.level))return false;
  const top=token.elevation+(Number.isFinite(grid)&&Number.isFinite(token.depth)?token.depth*grid:0);
  const scale=s.radiusPixels/s.radiusUnits;
  const far=(value,a,b)=>Math.max(Math.abs(a-value),Math.abs(b-value));
  const near=(value,a,b)=>Math.max(a-value,value-b,0);
  const gap=fully?far:near;
  return Math.hypot(gap(s.x,token.x,token.x+size.width),gap(s.y,token.y,token.y+size.height),
    gap(s.z,token.elevation,top)*scale)<=s.radiusPixels+.01;
}

async function announce(region,token,preset){
  const z=zone(region);
  if(!activeGM()||!token?.actor||z?.type!=="active"||z.preset!==preset||
    !Number.isFinite(z.expiresAt)||game.time.worldTime>=z.expiresAt)return false;
  let body;
  if(preset==="silence"){
    if(!sphereContainsToken(token,region,z,{fully:true}))return false;
    body="Пока токен полностью внутри: глухота и иммунитет к урону звуком; нельзя колдовать с вербальным компонентом. Это не выключает голосовую связь игроков.";
  }else if(preset==="stinking-cloud"){
    if(!Number.isInteger(z.dc)||z.dc<1||z.dc>40||!sphereContainsToken(token,region,z))return false;
    if(z.edition===2014){
      if(!sphereContainsToken(token,region,z,{fully:true}))return false;
      const ci=token.actor.system?.traits?.ci?.value, di=token.actor.system?.traits?.di?.value;
      const has=(set,v)=>set?.has?.(v)||set?.includes?.(v);
      if(has(ci,"poisoned")||has(di,"poison"))return false;
    }
    const save=await foundry.applications.ux.TextEditor.enrichHTML("[[/save con "+z.dc+" format=long]]");
    body="Выбери этот токен и брось "+save+(z.edition===2014?
      ". Не нуждающиеся в дыхании или иммунные к яду автоматически успешны. При провале тратится действие этого хода.":
      ". При провале «Отравлен» до конца хода: нет действия и бонусного действия.");
  }else return false;
  const whisper=Array.from(game.users).filter(u=>u.isGM||
    (!token.hidden&&!region.hidden&&token.actor.testUserPermission?.(u,CONST.DOCUMENT_OWNERSHIP_LEVELS.OWNER))).map(u=>u.id);
  if(!whisper.length)return false;
  await ChatMessage.create({whisper,content:"<p><b>"+esc(region.name)+"</b> · "+esc(token.name)+"</p><p>"+body+"</p>",
    speaker:{alias:"Магические зоны"}});
  return true;
}

const silenceInside=new Map();
async function silenceCheck(region,token,{repeat=false}={}){
  const z=zone(region);
  if(!activeGM()||!token?.actor||z?.preset!=="silence")return;
  const key=region.uuid??region.id;
  const ids=silenceInside.get(key)??new Set();
  if(!silenceInside.has(key))silenceInside.set(key,ids);
  if(!sphereContainsToken(token,region,z,{fully:true})){ids.delete(token.id);return;}
  if(ids.has(token.id)&&!repeat)return;
  ids.add(token.id);
  if(!(await announce(region,token,"silence")))ids.delete(token.id);
}

export function registerSenses(){
  const cfg=CONFIG.RegionBehavior, Base=foundry.data.regionBehaviors.RegionBehaviorType;
  if(!cfg?.dataModels||!Base)return false;
  class SensesZone extends Base{
    static defineSchema(){return {};}
    static events={
      [CONST.REGION_EVENTS.TOKEN_TURN_START]:async function(e){
        if(e.data.skipped)return;
        const type=zone(this.region)?.preset;
        if(type==="silence")await silenceCheck(this.region,e.data.token,{repeat:true});
        else if(type==="stinking-cloud")await announce(this.region,e.data.token,type);
      },
      [CONST.REGION_EVENTS.TOKEN_MOVE_IN]:async function(e){await silenceCheck(this.region,e.data.token);},
      [CONST.REGION_EVENTS.TOKEN_MOVE_WITHIN]:async function(e){await silenceCheck(this.region,e.data.token);},
      [CONST.REGION_EVENTS.TOKEN_EXIT]:async function(e){silenceInside.get(this.region?.uuid??this.region?.id)?.delete(e.data.token?.id);}
    };
  }
  cfg.dataModels[SENSES_BEHAVIOR]=SensesZone;
  if(cfg.typeLabels)cfg.typeLabels[SENSES_BEHAVIOR]="Магические зоны: облака и тишина";
  if(cfg.typeIcons)cfg.typeIcons[SENSES_BEHAVIOR]="fa-solid fa-smog";
  return true;
}

export async function createSenses(scene,ctx,point,options){
  const {preset,edition,dc,tier=1,casterId=null}=options;
  if(!game.user?.isGM||game.system.id!=="dnd5e"||!isSensePreset(preset))throw Error("Этот пресет требует Foundry V14 и D&D 5e.");
  const shape=sensesShape(point,ctx,preset,{tier}), c=configs[preset];
  const makesSave=preset==="stinking-cloud", notices=makesSave||preset==="silence";
  if(!shape||![2014,2024].includes(edition)||!Number.isFinite(ctx.floor)||
    !Number.isFinite(game.time.worldTime)||makesSave&&(!Number.isInteger(dc)||dc<1||dc>40))
    throw Error("Проверь место, редакцию, уровень ячейки и Сл.");
  if(notices&&!CONFIG.RegionBehavior?.dataModels?.[SENSES_BEHAVIOR])
    throw Error("Foundry не зарегистрировала поведение области; перезапусти мир.");
  const radiusUnits=radiusFor(ctx,preset,tier), centerZ=ctx.floor;
    const caster=casterId?scene.tokens?.get(casterId):null;
  const concentration=findConcentration(caster?.actor,{id:preset,english:c.english,name:c.name});
  const flags={[ID]:{zone:{type:"active",preset,edition,dc:makesSave?dc:null,levelId:ctx.levelId,casterId,concentrationId:concentration?.id??null,visual:1,
    expiresAt:game.time.worldTime+c.seconds,sphere:{x:shape.x,y:shape.y,z:centerZ,radiusUnits,radiusPixels:shape.radius}}}};
  const used=Array.from(scene.regions).map(r=>String(r.color));
  const names=new Set(Array.from(scene.regions,r=>r.name));
  let name=c.name;
  for(let n=2;names.has(name);n++)name=c.name+" "+n;
  const [region]=await scene.createEmbeddedDocuments("Region",[{name,shapes:[shape],levels:[ctx.levelId],
    elevation:{bottom:centerZ-radiusUnits,top:centerZ+radiusUnits,topInclusive:true},
    ...zoneAppearance(CONST.REGION_VISIBILITY,used),flags,restriction:{enabled:false},
    behaviors:notices?[{type:SENSES_BEHAVIOR,name:c.name+": правила",system:{}}]:[]}]);
  if(!region)throw Error("Foundry не смогла сохранить эту область.");
  const assets=senseAssets(shape,ctx,region.id,preset,options);
  try{
    if(assets?.data.length){
      const saved=await scene.createEmbeddedDocuments(assets.type,assets.data);
      if(saved.length!==assets.data.length)throw Error("Foundry не сохранила весь контур области.");
    }
  }catch(e){
    await cleanupSenses(region,{force:true}).catch(console.error);
    await region.delete().catch(console.error);throw e;
  }
  if(preset==="silence")for(const token of region.tokens??[])
    await silenceCheck(region,token).catch(console.error);
  return region;
}

export async function cleanupSenses(region,{force=false}={}){
  const scene=region?.parent, z=zone(region);
  if(!(force?game.user?.isGM:activeGM())||!scene||z?.type!=="active"||!isSensePreset(z.preset))return;
  silenceInside.delete(region.uuid??region.id);
  for(const [type,collection] of [["AmbientLight",scene.lights],["Wall",scene.walls]]){
    const ids=Array.from(collection??[]).filter(a=>ownedAsset(a)===region.id).map(a=>a.id);
    if(ids.length)await scene.deleteEmbeddedDocuments(type,ids);
  }
}

const clearing=new Set();
export async function expireSenses(){
  if(!activeGM())return;
  for(const scene of game.scenes){
    const ids=Array.from(scene.regions).filter(r=>{
      const z=zone(r);
      return z?.type==="active"&&isSensePreset(z.preset)&&Number.isFinite(z.expiresAt)&&
        (game.time.worldTime>=z.expiresAt||zoneConcentrationEnded(scene,z))&&!clearing.has(scene.id+":"+r.id);
    }).map(r=>r.id);
    if(!ids.length)continue;
    ids.forEach(id=>clearing.add(scene.id+":"+id));
    try{await scene.deleteEmbeddedDocuments("Region",ids);}
    finally{ids.forEach(id=>clearing.delete(scene.id+":"+id));}
  }
}

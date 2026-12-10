import {pointOK,zoneAppearance} from "./geometry.mjs";
import {checkTrigger} from "./zone-timing.mjs";
import {GREASE} from "./presets.mjs";

const ID="magic-zones";
export const GREASE_BEHAVIOR=ID+".savingZone";
const eventReasons={cast:"появление зоны",enter:"вход в зону",end:"конец хода в зоне"};
const readZone=region=>region?.getFlag(ID,"zone");
const isActiveGM=()=>game.user?.isGM&&game.users.activeGM?.id===game.user.id;
const escape=text=>String(text).replace(/[&<>]/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;"})[c]);

export function greaseShape(center,{bounds,distancePixels,metric}) {
  if(!pointOK(center,bounds)||!Number.isFinite(distancePixels)||distancePixels<=0)return null;
  const side=(metric?3:10)*distancePixels;
  return {type:"rectangle",x:center.x-side/2,y:center.y-side/2,width:side,height:side,rotation:0,hole:false};
}
export function greaseData(ctx,center,{dc,edition,now,colorUsed=[]},visibility) {
  const shape=greaseShape(center,ctx);
  if(!shape||!Number.isInteger(dc)||dc<1||dc>40||![2014,2024].includes(edition)||
     !Number.isFinite(now)||!Number.isFinite(ctx.floor))throw Error("Проверь место, высоту пола и Сл спасброска.");
  return {
    name:GREASE.name,shapes:[shape],levels:[ctx.levelId],elevation:{bottom:ctx.floor,top:ctx.floor+0.01},
    ...zoneAppearance(visibility,colorUsed),restriction:{enabled:false},
    flags:{[ID]:{zone:{type:"active",preset:GREASE.id,edition,dc,levelId:ctx.levelId,expiresAt:now+60,visual:1}}},
    behaviors:[
      {type:"modifyMovementCost",name:"Скольжение: сложная местность",system:{difficulties:{walk:2}}},
      {type:GREASE_BEHAVIOR,name:"Скольжение: спасброски",system:{}}
    ]
  };
}

export async function requestGreaseSave(region,token,event) {
  const z=readZone(region);
  if(!isActiveGM()||!token?.actor||z?.type!=="active"||z.preset!==GREASE.id||
     !Number.isInteger(z.dc)||z.dc<1||z.dc>40||!Number.isFinite(z.expiresAt)||game.time.worldTime>=z.expiresAt||
     !checkTrigger({preset:z.preset,edition:z.edition,event}))return false;
  const owner=CONST.DOCUMENT_OWNERSHIP_LEVELS.OWNER;
  const whisper=Array.from(game.users).filter(u=>u.isGM||(!token.hidden&&token.actor.testUserPermission(u,owner))).map(u=>u.id);
  if(!whisper.length)return false;
  const saveLink=await foundry.applications.ux.TextEditor.enrichHTML("[[/save dex "+z.dc+" format=long]]");
  const content="<p><b>"+escape(region.name)+"</b> ("+eventReasons[event]+") · "+escape(token.name)+
    "</p><p>Выбери этот токен и брось "+saveLink+". При провале наложи «Сбит с ног».</p>";
  await ChatMessage.create({content,whisper,speaker:{alias:"Магические зоны"}});
  return true;
}

export function registerSavingZone() {
  const B=CONFIG.RegionBehavior, Base=foundry.data.regionBehaviors.RegionBehaviorType;
  if(!B?.dataModels||!Base)return;
  class SavingZone extends Base {
    static defineSchema(){return {};}
    static events={
      [CONST.REGION_EVENTS.TOKEN_MOVE_IN]:async function(e){await requestGreaseSave(this.region,e.data.token,"enter");},
      [CONST.REGION_EVENTS.TOKEN_TURN_END]:async function(e){await requestGreaseSave(this.region,e.data.token,"end");}
    };
  }
  B.dataModels[GREASE_BEHAVIOR]=SavingZone;
  if(B.typeLabels)B.typeLabels[GREASE_BEHAVIOR]="Магические зоны: спасброски";
  if(B.typeIcons)B.typeIcons[GREASE_BEHAVIOR]="fa-solid fa-dice-d20";
}

export async function createGrease(scene,ctx,point,options){
  if(!game.user?.isGM||game.system.id!=="dnd5e"||!CONFIG.RegionBehavior.dataModels[GREASE_BEHAVIOR])
    throw Error("Скольжение требует Foundry V14 и систему D&D 5e.");
  const data=greaseData(ctx,point,{...options,now:game.time.worldTime},CONST.REGION_VISIBILITY);
  const names=new Set(Array.from(scene.regions,r=>r.name));
  for(let n=2;names.has(data.name);n++)data.name=GREASE.name+" "+n;
  const [region]=await scene.createEmbeddedDocuments("Region",[data]);
  if(!region)throw Error("Не удалось создать скользкую поверхность.");
  const implemented=new Set(Array.from(region.behaviors,b=>b.type));
  if(!implemented.has(GREASE_BEHAVIOR)||!implemented.has("modifyMovementCost")){
    await region.delete();
    throw Error("Foundry не сохранила оба эффекта поверхности.");
  }
  // TOKEN_MOVE_IN is intentionally not TOKEN_ENTER; the latter also fires on creation.
  for(const token of region.tokens??[])await requestGreaseSave(region,token,"cast").catch(console.error);
  return region;
}

export function expiredGreaseIds(regions,now) {
  return Array.from(regions).filter(r=>{
    const z=readZone(r);
    return z?.type==="active"&&z.preset===GREASE.id&&Number.isFinite(z.expiresAt)&&z.expiresAt<=now;
  }).map(r=>r.id);
}
const clearing=new Set();
export async function expireGrease() {
  if(!isActiveGM())return;
  for(const scene of game.scenes){
    const ids=expiredGreaseIds(scene.regions,game.time.worldTime)
      .filter(id=>!clearing.has(scene.id+":"+id));
    if(!ids.length)continue;
    ids.forEach(id=>clearing.add(scene.id+":"+id));
    try{await scene.deleteEmbeddedDocuments("Region",ids);}
    finally{ids.forEach(id=>clearing.delete(scene.id+":"+id));}
  }
}

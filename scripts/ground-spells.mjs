import {pointOK,zoneAppearance} from "./geometry.mjs";
import {checkTrigger} from "./zone-timing.mjs";
import {GREASE,ENTANGLE,WEB,SPIKE_GROWTH,BONFIRE} from "./presets.mjs";
const effects={
  "create-bonfire":{config:BONFIRE,feet:5,heightFeet:5,seconds:60,ability:"dex",noSlow:true,edition:2014},
  grease:{config:GREASE,feet:10,seconds:60,ability:"dex",reminder:"При провале наложи «Сбит с ног»."},
  entangle:{config:ENTANGLE,feet:20,seconds:60,ability:"str",reminder:"При провале удержан растениями. Ведущий вручную снимает состояние после освобождения или конца эффекта."},
  web:{config:WEB,feet:20,heightFeet:20,seconds:3600,ability:"dex",reminder:"При провале опутан паутиной, пока не выйдет из неё или не освободится."},
  "spike-growth":{config:SPIKE_GROWTH,feet:20,radius:true,seconds:600}
};

const ID="magic-zones";
export const GREASE_BEHAVIOR=ID+".savingZone";
const eventReasons={cast:"появление зоны",enter:"вход в зону",start:"начало хода в зоне",end:"конец хода в зоне"};
const webEntries=new Map();
const readZone=region=>region?.getFlag(ID,"zone");
const isActiveGM=()=>game.user?.isGM&&game.users.activeGM?.id===game.user.id;
const escape=text=>String(text).replace(/[&<>]/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;"})[c]);

export function greaseShape(center,{bounds,distancePixels,metric},preset=GREASE.id) {
  if(!pointOK(center,bounds)||!Number.isFinite(distancePixels)||distancePixels<=0)return null;
  const e=effects[preset];if(!e)return null;
  const side=e.feet*(metric ? .3 : 1)*distancePixels;
  if(e.radius)return {type:"circle",...center,radius:side,hole:false,gridBased:false};
  return {type:"rectangle",x:center.x-side/2,y:center.y-side/2,width:side,height:side,rotation:0,hole:false};
}
export function greaseData(ctx,center,{dc,edition,now,colorUsed=[],preset=GREASE.id,casterId=null,surfaceWeb=false,tier=null},visibility) {
  const shape=greaseShape(center,ctx,preset), e=Object.hasOwn(effects,preset)?effects[preset]:null;
  if(!shape||!e||e.ability&&(!Number.isInteger(dc)||dc<1||dc>40)||![2014,2024].includes(edition)||
     preset==="entangle"&&edition===2024&&!casterId||e.edition&&e.edition!==edition||
     preset==="create-bonfire"&&![1,2,3,4].includes(tier)||
     !Number.isFinite(now)||!Number.isFinite(ctx.floor))throw Error("Проверь место, высоту пола и Сл спасброска.");
  return {
    name:e.config.name,shapes:[shape],levels:[ctx.levelId],elevation:{bottom:ctx.floor,top:ctx.floor+(e.heightFeet?(surfaceWeb?5:e.heightFeet)*(ctx.metric ? .3 : 1):.01)},
    ...zoneAppearance(visibility,colorUsed),restriction:{enabled:false},
    flags:{[ID]:{zone:{type:"active",preset,edition,dc:e.ability?dc:null,casterId,tier,levelId:ctx.levelId,expiresAt:now+e.seconds,visual:1}}},
    behaviors:[
      ...(e.noSlow?[]:[{type:"modifyMovementCost",name:e.config.name+": сложная местность",system:{difficulties:{walk:2}}}]),
      ...(e.ability?[{type:GREASE_BEHAVIOR,name:e.config.name+": спасброски",system:{}}]:[])
    ]
  };
}

export async function requestGreaseSave(region,token,event) {
  const z=readZone(region);
  const e=z&&Object.hasOwn(effects,z.preset)?effects[z.preset]:null;
  if(!isActiveGM()||!token?.actor||z?.type!=="active"||!e?.ability||
     !Number.isInteger(z.dc)||z.dc<1||z.dc>40||!Number.isFinite(z.expiresAt)||game.time.worldTime>=z.expiresAt)return false;
  if(z.preset==="entangle"&&z.edition===2024&&token.id===z.casterId)return false;
  const combat=game.combat, key=region.uuid+":"+token.id;
  const turn=combat?.started?combat.id+":"+combat.round+":"+combat.turn:null;
  if(!checkTrigger({preset:z.preset,edition:z.edition,event,firstEntry:!turn||webEntries.get(key)!==turn}))return false;
  if((z.preset==="web"||z.preset==="create-bonfire")&&event==="enter"&&turn){webEntries.set(key,turn);if(webEntries.size>2048)webEntries.delete(webEntries.keys().next().value);}
  const owner=CONST.DOCUMENT_OWNERSHIP_LEVELS.OWNER;
  const whisper=Array.from(game.users).filter(u=>u.isGM||(!token.hidden&&token.actor.testUserPermission(u,owner))).map(u=>u.id);
  if(!whisper.length)return false;
  const saveLink=await foundry.applications.ux.TextEditor.enrichHTML("[[/save "+e.ability+" "+z.dc+" format=long]]");
  const reminder=z.preset==="create-bonfire"&&[1,2,3,4].includes(z.tier)?("При провале: "+z.tier+"к8 огнём. Урон и поджог применяет ГМ."):(e.reminder??"");
  const content="<p><b>"+escape(region.name)+"</b> ("+eventReasons[event]+") · "+escape(token.name)+
    "</p><p>Выбери этот токен и брось "+saveLink+". "+reminder+"</p>";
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
      [CONST.REGION_EVENTS.TOKEN_TURN_START]:async function(e){await requestGreaseSave(this.region,e.data.token,"start");},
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
  const name=data.name;
  for(let n=2;names.has(data.name);n++)data.name=name+" "+n;
  const [region]=await scene.createEmbeddedDocuments("Region",[data]);
  if(!region)throw Error("Не удалось создать скользкую поверхность.");
  const implemented=new Set(Array.from(region.behaviors,b=>b.type));
  if(data.behaviors.some(b=>!implemented.has(b.type))){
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
    return z?.type==="active"&&Object.hasOwn(effects,z.preset)&&Number.isFinite(z.expiresAt)&&z.expiresAt<=now;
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

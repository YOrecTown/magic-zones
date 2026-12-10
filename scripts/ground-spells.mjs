import {pointOK,zoneAppearance} from "./geometry.mjs";
import {checkTrigger} from "./zone-timing.mjs";
import {GREASE,ENTANGLE,WEB,SPIKE_GROWTH,BONFIRE,presetLabel} from "./presets.mjs";
const effects={
  "create-bonfire":{config:BONFIRE,feet:5,heightFeet:5,seconds:60,ability:"dex",noSlow:true,edition:2014},
  grease:{config:GREASE,feet:10,seconds:60,ability:"dex"},
  entangle:{config:ENTANGLE,feet:20,seconds:60,ability:"str"},
  web:{config:WEB,feet:20,heightFeet:20,seconds:3600,ability:"dex"},
  "spike-growth":{config:SPIKE_GROWTH,feet:20,radius:true,seconds:600}
};

const ID="magic-zones";
export const GREASE_BEHAVIOR=ID+".savingZone";
const eventReasons={cast:"появление зоны",enter:"вход в зону",start:"начало хода в зоне",end:"конец хода в зоне"};
const webEntries=new Map();
const readZone=region=>region?.getFlag(ID,"zone");
const isActiveGM=()=>game.user?.isGM&&(game.users.activeGM?.id??game.user.id)===game.user.id;
const escape=text=>String(text).replace(/[&<>]/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;"})[c]);

export function greaseShape(center,{bounds,distancePixels,metric},preset=GREASE.id) {
  if(!pointOK(center,bounds)||!Number.isFinite(distancePixels)||distancePixels<=0)return null;
  const e=effects[preset];if(!e)return null;
  const side=e.feet*(metric ? .3 : 1)*distancePixels;
  if(e.radius)return {type:"circle",...center,radius:side,hole:false,gridBased:false};
  return {type:"rectangle",x:center.x-side/2,y:center.y-side/2,width:side,height:side,rotation:0,hole:false};
}
export function greaseData(ctx,center,{dc,edition,now,colorUsed=[],preset=GREASE.id,casterId=null,surfaceWeb=false,tier=null,exploration=true},visibility) {
  const shape=greaseShape(center,ctx,preset), e=Object.hasOwn(effects,preset)?effects[preset]:null;
  if(!shape||!e||e.ability&&(!Number.isInteger(dc)||dc<1||dc>40)||![2014,2024].includes(edition)||
     preset==="entangle"&&edition===2024&&!casterId||e.edition&&e.edition!==edition||
     preset==="create-bonfire"&&![1,2,3,4].includes(tier)||
     !Number.isFinite(now)||!Number.isFinite(ctx.floor))throw Error("Проверь место, высоту пола и Сл спасброска.");
  return {
    name:presetLabel(e.config),shapes:[shape],levels:[ctx.levelId],elevation:{bottom:ctx.floor,top:ctx.floor+(e.heightFeet?(surfaceWeb?5:e.heightFeet)*(ctx.metric ? .3 : 1):.01)},
    ...zoneAppearance(visibility,colorUsed),restriction:{enabled:false},
    flags:{[ID]:{zone:{type:"active",preset,edition,dc:e.ability?dc:null,casterId,tier,exploration,step:ctx.metric?1.5:5,levelId:ctx.levelId,expiresAt:now+e.seconds,visual:1}}},
    behaviors:[
      ...(e.noSlow?[]:[{type:"modifyMovementCost",name:e.config.name+": сложная местность",system:{difficulties:{walk:2}}}]),
      ...((e.ability||preset==="spike-growth")?[{type:GREASE_BEHAVIOR,name:e.config.name+": эффекты",system:{}}]:[])
    ]
  };
}

const gmIds=()=>Array.from(game.users).filter(u=>u.isGM).map(u=>u.id);
const moveSeen=new Set(), spikeRemainders=new Map(), actionsInFlight=new Set();
function remember(collection,key,value){
  if(collection instanceof Set)collection.add(key);else collection.set(key,value);
  if(collection.size>4096)collection.delete(collection.keys().next().value);
}
const live=z=>z?.type==="active"&&Object.hasOwn(effects,z.preset)&&Number.isFinite(z.expiresAt)&&game.time.worldTime<z.expiresAt;
const receivers=(region,token)=>{
  const gm=gmIds();
  if(token.hidden||region.hidden)return gm;
  return Array.from(new Set([...gm,...Array.from(game.users)
    .filter(u=>token.actor.testUserPermission?.(u,CONST.DOCUMENT_OWNERSHIP_LEVELS.OWNER)).map(u=>u.id)]));
};
export async function postZoneCard(region,token,text,action){
  const whisper=receivers(region,token);
  if(!whisper.length)return false;
  await ChatMessage.create({content:"<p><b>"+escape(region.name)+"</b> — "+escape(token.name)+"</p>"+text,
    whisper,speaker:{alias:"Магические зоны"},
    flags:action?{[ID]:{resultCard:{sceneId:region.parent?.id,regionId:region.id,tokenId:token.id,...action}}}:{}});
  return true;
}
function combatFor(token){
  const options=Array.from(game.combats??[]);
  if(game.combat)options.unshift(game.combat);
  return options.find(c=>c.started&&c.scene?.id===token.parent?.id)??null;
}
function activeTurnTokenId(combat){
  return (combat.combatant??combat.turns?.[combat.turn])?.tokenId;
}
function contains(region,token) {
  if(typeof token.testInsideRegion==="function")return token.testInsideRegion(region);
  return region.tokens?.has?.(token)??Array.from(region.tokens??[]).some(t=>t.id===token.id);
}

export async function requestGreaseSave(region,token,event,{manual=false,combat=null,skipped=false}={}) {
  const z=readZone(region);
  const e=live(z)?effects[z.preset]:null;
  if((manual?!game.user?.isGM:!isActiveGM())||!token?.actor||!e?.ability||
     !Number.isInteger(z.dc)||z.dc<1||z.dc>40||skipped)return false;
  if(event==="cast"&&!contains(region,token))return false;
  if(z.preset==="entangle"&&z.edition===2024&&token.id===z.casterId)return false;
  combat??=combatFor(token);
  if(!manual&&event==="enter"){
    if(!combat&&z.exploration===false)return false;
    if(combat&&z.preset==="web"&&z.edition===2014&&activeTurnTokenId(combat)!==token.id)return false;
  }
  if(!manual&&(event==="start"||event==="end")&&combat&&!combat.started)return false;
  const key=(region.uuid??region.id)+":"+token.id;
  const turn=!manual&&combat?.started?combat.id+":"+combat.round+":"+combat.turn:null;
  if(!checkTrigger({preset:z.preset,edition:z.edition,event,firstEntry:!turn||webEntries.get(key)!==turn}))return false;
  if((z.preset==="web"||z.preset==="create-bonfire")&&event==="enter"&&turn)remember(webEntries,key,turn);
  const raw="[[/save "+e.ability+" "+z.dc+" format=long]]";
  let saveLink=raw;
  try { saveLink=await foundry.applications.ux.TextEditor.enrichHTML(raw); }
  catch(error) { console.warn(ID,"Save button unavailable",error);saveLink="Спасбросок "+(e.ability==="str"?"Силы":"Ловкости")+" (Сл "+z.dc+")"; }
  const action=z.preset==="create-bonfire"
    ? {kind:"damage",dice:z.tier,die:8,damageType:"fire",fail:true}
    : {kind:"condition",status:z.preset==="grease"?"prone":"restrained",fail:true};
  const reminder=z.preset==="create-bonfire"?("Провал: "+z.tier+"к8 огнём; успех: без урона."):
    z.preset==="entangle"?("Провал: Опутан. Освобождение действием: "+(z.edition===2024?"Сила (Атлетика)":"проверка Силы")+" против Сл "+z.dc+"."):
    z.preset==="web"?("Провал: Опутан. Освобождение действием: "+(z.edition===2024?"Сила (Атлетика)":"проверка Силы")+" против Сл "+z.dc+"."):
    "Провал: Сбит с ног.";
  return postZoneCard(region,token,"<p>"+eventReasons[event]+". Выбери свой токен и нажми "+saveLink+". "+reminder+"</p>",action);
}

export function spikeDistance(region,token,movement) {
  if(!movement||["undo","paste","config","hud"].includes(movement.method)||
      !Array.isArray(movement.passed?.waypoints)||!movement.passed.waypoints.length||!movement.origin)return 0;
  const path=[movement.origin,...movement.passed.waypoints];
  const segments=token.segmentizeRegionMovementPath(region,path);
  const insideMove=CONST.REGION_MOVEMENT_SEGMENTS.MOVE;
  return segments.filter(s=>s.type===insideMove&&!["teleport","fly"].includes(s.action)&&!globalThis.CONFIG?.Token?.movement?.actions?.[s.action]?.teleport&&
    (s.from.x!==s.to.x||s.from.y!==s.to.y))
    .reduce((n,s)=>n+Math.max(0,Number(token.measureMovementPath([
      {...s.from,snapped:s.snapped,action:s.action},{...s.to,snapped:s.snapped,action:s.action}
    ]).distance)||0),0);
}
export function spikeSteps(regionKey,tokenId,distance,step){
  const key=regionKey+":"+tokenId;
  const total=(spikeRemainders.get(key)??0)+distance;
  const count=Math.floor((total+1e-6)/step);
  remember(spikeRemainders,key,Math.max(0,total-count*step));
  return count;
}
async function movementEvent(region,{token,movement}) {
  if(!isActiveGM()||!token?.actor||["undo","paste"].includes(movement?.method))return;
  await requestGreaseSave(region,token,"enter");
}
// Foundry v14's committed movement hook also sees a drag that crosses the whole
// zone and lands outside. Older regions do not need to be recreated for this.
export async function handleSpikeMovement(token,movement){
  if(!isActiveGM()||!token?.actor||!movement?.id||
    typeof token.segmentizeRegionMovementPath!=="function"||typeof token.measureMovementPath!=="function")return;
  for(const region of token.parent?.regions??[]){
    const z=readZone(region);
    if(!live(z)||z.preset!=="spike-growth"||z.automation==="manual"||region.hidden||
      z.exploration===false&&!combatFor(token))continue;
    const key=region.uuid+":"+token.id+":"+movement.id;
    if(moveSeen.has(key))continue;
    const distance=spikeDistance(region,token,movement);
    if(distance<=0)continue;
    remember(moveSeen,key);
    const step=z.step===1.5||(!z.step&&/^(m|м)$/iu.test(region.parent?.grid?.units))?1.5:5;
    const count=spikeSteps(region.uuid,token.id,distance,step);
    if(count>0)await postZoneCard(region,token,"<p>Пройдено в шипах: "+Math.round(distance*100)/100+
      " "+(step===5?"фт":"м")+"; за полные отрезки с учётом остатка: "+(count*2)+"к4 колющего. Спасброска нет.</p>",
      {kind:"damage",dice:Math.min(count*2,200),die:4,damageType:"piercing",fail:false});
  }
}
export async function manualZoneTurn(region,token,event) {
  if(!game.user?.isGM||!contains(region,token)||!["start","end"].includes(event))return false;
  return requestGreaseSave(region,token,event,{manual:true});
}

function zoneEffects(actor,region,tokenId){
  return Array.from(actor?.effects??[]).filter(effect=>{
    const f=effect.getFlag?.(ID,"zoneCondition");
    return f?.origin===region.uuid&&(!tokenId||f.tokenId===tokenId);
  });
}
export async function clearZoneConditions(region){
  if(!isActiveGM()||!["entangle","web"].includes(readZone(region)?.preset))return;
  const actors=new Map();
  for(const token of region.parent?.tokens??[])if(token.actor)actors.set(token.actor.uuid,token.actor);
  for(const actor of game.actors??[])if(actor.uuid)actors.set(actor.uuid,actor);
  for(const actor of actors.values())for(const effect of zoneEffects(actor,region))await effect.delete();
}
export async function resolveZoneCard(message,skip=false,half=false) {
  if(!game.user?.isGM||game.system?.id!=="dnd5e"||!message.author?.isGM||
      message.getFlag(ID,"resolved")||actionsInFlight.has(message.id))return false;
  const f=message.getFlag(ID,"resultCard");
  if(!f)return false;
  actionsInFlight.add(message.id);
  try{
    if(skip){await message.setFlag(ID,"resolved","Пропущено");return true;}
    const scene=game.scenes.get(f.sceneId), region=scene?.regions.get(f.regionId),token=scene?.tokens.get(f.tokenId);
    if(!token?.actor)throw Error("Токен больше не на этой сцене.");
    const actor=token.actor;
    let summary;
    if(f.kind==="damage"&&Number.isInteger(f.dice)&&f.dice>0&&f.dice<=200&&(
       f.damageType==="piercing"&&f.die===4&&!f.fail||f.damageType==="fire"&&f.die===8&&f.dice<=4&&f.fail)){
      if(typeof actor.applyDamage!=="function"||!actor.system?.attributes?.hp)throw Error("D&D 5e не может применить урон к этому актёру.");
      const roll=await new Roll(f.dice+"d"+f.die).evaluate();
      await actor.applyDamage([{value:roll.total,type:f.damageType}]);
      summary="Урон передан в систему D&D 5e: "+roll.total+" ("+roll.formula+").";
    }else if((f.kind==="auraDamage"&&Number.isInteger(f.dice)&&f.dice>=3&&f.dice<=10&&["radiant","necrotic","force"].includes(f.damageType)||f.kind==="wallFireDamage"&&Number.isInteger(f.dice)&&f.dice>=5&&f.dice<=10&&f.damageType==="fire")){
      if(typeof actor.applyDamage!=="function"||!actor.system?.attributes?.hp)throw Error("D&D 5e не может применить урон к этому актёру.");
      const roll=await new Roll(f.dice+"d8").evaluate();
      const total=half&&f.fail?Math.floor(roll.total/2):roll.total;
      await actor.applyDamage([{value:total,type:f.damageType}]);
      summary=(f.fail?(half?"Успех, половина: ":"Провал, полный урон: "):"Урон: ")+total+" ("+roll.formula+").";
    }else if(f.kind==="condition"&&["restrained","prone"].includes(f.status)){
      if(actor.system?.traits?.ci?.value?.has?.(f.status)){summary="Иммунитет к состоянию.";}
      else if(f.status==="prone"){
        await actor.toggleStatusEffect("prone",{active:true});
        summary="Сбит с ног.";
      }else{
        const z=readZone(region);
        if(!live(z)||!["entangle","web"].includes(z.preset))throw Error("Зона уже снята или истекла.");
        if(z.preset==="web"&&!contains(region,token))throw Error("Токен уже вне паутины.");
        if(!zoneEffects(actor,region,token.id).length){
          await actor.createEmbeddedDocuments("ActiveEffect",[{name:region.name+" — Опутан",
            origin:region.uuid,type:"condition",system:{type:"restrained"},statuses:["restrained"],flags:{[ID]:{zoneCondition:{origin:region.uuid,tokenId:token.id}}}}]);
        }
        summary="Опутан. Снять эффект можно в листе персонажа после освобождения.";
      }
    }else return false;
    await message.setFlag(ID,"resolved",summary);
    return true;
  }finally{actionsInFlight.delete(message.id);}
}
export function renderZoneCard(message,html){
  if(!game.user?.isGM||!message.author?.isGM)return;
  const f=message.getFlag(ID,"resultCard"), root=html.querySelector?.(".message-content");
  if(!f||!root)return;
  const label=document.createElement("p"), done=message.getFlag(ID,"resolved");
  if(done){label.textContent=done;root.append(label);return;}
  for(const [text,skip,half] of [[f.fail?"Провал: применить":"Применить урон",false,false],...(f.fail&&["auraDamage","wallFireDamage"].includes(f.kind)?[["Успех: половина",false,true]]:[]),["Пропустить",true,false]]){
    const button=document.createElement("button");button.type="button";button.textContent=text;
    button.addEventListener("click",async()=>{
      button.disabled=true;
      try{await resolveZoneCard(message,skip,half);}
      catch(error){ui.notifications.warn(error.message);}
      finally{button.disabled=false;}
    });
    label.append(button);
  }
  root.append(label);
}
export function registerSavingZone() {
  const B=CONFIG.RegionBehavior, Base=foundry.data.regionBehaviors.RegionBehaviorType;
  if(!B?.dataModels||!Base)return;
  const ev=CONST.REGION_EVENTS;
  const events={
    [ev.TOKEN_MOVE_IN]:async function(e){await movementEvent(this.region,e.data);},
    [ev.TOKEN_TURN_START]:async function(e){await requestGreaseSave(this.region,e.data.token,"start",e.data);},
    [ev.TOKEN_TURN_END]:async function(e){await requestGreaseSave(this.region,e.data.token,"end",e.data);}
  };
  if(ev.TOKEN_EXIT)events[ev.TOKEN_EXIT]=async function(e){
    if(isActiveGM()&&readZone(this.region)?.preset==="web"){
      for(const effect of zoneEffects(e.data.token?.actor,this.region,e.data.token?.id))await effect.delete();
    }
  };
  class SavingZone extends Base {
    static defineSchema(){return {};}
    static events=events;
  }
  B.dataModels[GREASE_BEHAVIOR]=SavingZone;
  if(B.typeLabels)B.typeLabels[GREASE_BEHAVIOR]="Магические зоны: эффекты";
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
  if(!region)throw Error("Не удалось создать зону: "+name+".");
  const implemented=new Set(Array.from(region.behaviors,b=>b.type));
  if(data.behaviors.some(b=>!implemented.has(b.type))){
    await region.delete();
    throw Error("Foundry не сохранила оба эффекта поверхности.");
  }
  // Scan scene tokens directly; the membership set can still be updating after creation.
  const z=readZone(region);
  if(checkTrigger({preset:z.preset,edition:z.edition,event:"cast"})){
    let sent=0, failed=0;
    for(const token of scene.tokens??region.tokens??[]){
      try{if(await requestGreaseSave(region,token,"cast",{manual:true}))sent++;}
      catch(error){failed++;console.error(ID,error);}
    }
    const note=sent?"Спасбросков в чате: "+sent:(
      "Нет подходящих целей на этой высоте. Проверь, где стоит токен и не выбран ли он заклинателем.");
    globalThis.ui?.notifications?.[failed?"warn":"info"]?.(region.name+": "+(failed?"Не отправилось карточек: "+failed+". ":"")+note);
  }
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

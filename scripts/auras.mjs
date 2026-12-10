import {zoneAppearance} from "./geometry.mjs";
import {presetLabel} from "./presets.mjs";
import {postZoneCard} from "./ground-spells.mjs";
import {TERRAIN_TYPE} from "./token-terrain.mjs";
const ID="magic-zones";
const zone=r=>r?.getFlag(ID,"zone");
const isGM=()=>game.user?.isGM&&(game.users.activeGM?.id??game.user.id)===game.user.id;
const all=c=>Array.from(c?.values?.()??c??[]);
const escape=s=>String(s??"").replace(/[&<>]/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;"})[c]);
export const AURA_BEHAVIOR=ID+".aura";
export const AURAS=Object.freeze({
  "spirit-guardians":{radius:15,seconds:600,slot:3,save:"wis",dice:3,half:true,tip:"Цели, исключённые при наложении, не получают ни урон, ни замедление. Скорость остальных в ауре вдвое ниже — это не сложная местность."},
  "conjure-woodland-beings-2024":{radius:10,seconds:600,slot:4,save:"wis",dice:5,damage:"force",half:true,tip:"Бросок только для видимой цели по выбору заклинателя. Бонусным действием можно Отойти. Замедления нет."},
  "warding-wind":{radius:10,seconds:600,terrain:true,deaf:true,tip:"Внутри глохнут все, включая заклинателя. Сложная местность для остальных. Мастер отдельно учитывает помеху дальнобойным атакам оружием через границу, маленькое открытое пламя и вытеснение рассеиваемого ветром газа, пара и тумана."},
  "investiture-of-ice":{radius:10,seconds:600,terrain:true,tip:"Земля в 10 фт сложная для остальных. Иммунитет к холоду, сопротивление огню и отдельный конус действием ведутся листом заклинателя, а не этой зоной."},
  "antilife-shell":{radius:10,seconds:3600,tip:"Не пропускает существ, кроме нежити и конструктов; атаки с досягаемостью и дальние атаки возможны. Принудить существо пройти сквозь преграду самим перемещением нельзя: заклинание заканчивается."},
  "antimagic-field":{radius:10,seconds:3600,tip:"Магия подавляется, а не развеивается. Применимость чар, предметов и исключений оценивает ГМ; чужие эффекты не удаляются."},
  "crusaders-mantle":{radius:30,seconds:60,tip:"Дополнительный 1к4 излучением к подходящему попаданию оружием; не выдавать урон от одного нахождения в ауре."},
  "aura-of-vitality":{radius:30,seconds:60,tip2014:"Бонусным действием выбери одно существо в ауре; лечение 2к6.",tip2024:"При наложении и в начале каждого своего хода выбери одно существо в ауре; лечение 2к6."},
  "aura-of-life":{radius:30,seconds:600,resist:"necrotic",tip:"Подходящие союзники получают сопротивление некротике и защиту максимума хитов. При старте хода подходящего союзника на 0 хитов — 1 хит. Проверяй редакцию и допустимость цели."},
  "aura-of-purity":{radius:30,seconds:600,resist:"poison",tip:"Сопротивление урону ядом, преимущество от перечисленных в заклинании состояний. Допустимость конкретного спасброска и отличия редакций ведёт ГМ."},
  "holy-aura":{radius:30,seconds:60,tip2014:"Выбор целей при наложении: эффект остаётся с ними после выхода; контур показывает дистанцию выбора. Свет, помеха атакам и ответное ослепление вручную.",tip2024:"Подходящие выбранные цели получают защиту, пока в ауре. Ответное ослепление нежити или исчадия при попадании в ближнем бою — отдельный спасбросок Телосложения."},
  "conjure-minor-elementals-2024":{radius:15,seconds:600,tip:"Сложная местность для врагов. Дополнительный урон наносит именно заклинатель при попадании внутри ауры; тип выбирается при попадании, ячейка влияет на урон. На входе урона нет."},
  "spirit-shroud":{radius:10,seconds:60,tip:"Дополнительный урон на попадании рядом, запрет лечения у повреждённой цели и замедление выбранных целей в начале их хода — разные события, не урон на входе."},
  "pass-without-trace-2024":{radius:30,seconds:3600,tip:"Выбранные существа получают +10 к Скрытности в эманации и не оставляют следов. Не добавлять бонус к другим проверкам."},
  "yolandes-regal-presence":{radius:10,seconds:60,tip:"У подходящих целей проверь спасбросок Мудрости, урон и последствия по заклинанию; принудительное движение ведёт ГМ."},
  "ashardalons-stride":{radius:5,seconds:60,tip:"Отмечает дистанцию касания на пути. Урон вызывается движением заклинателя, не стоянием и не движением цели; бонус скорости и провоцированные атаки ведутся листом."},
  "alustriels-mooncloak":{radius:20,seconds:60,tip:"Подвижный конверт эффекта. Выбор получателей и особые эффекты по тексту заклинания подтверждает ГМ."}
});
export function auraTip(id,edition){
  const a=AURAS[id];
  return a?.["tip"+edition]??a?.tip??"";
}
function auraRecord(region){
  const z=zone(region);return z?.aura&&AURAS[z.preset]&&z.expiresAt>game.time.worldTime?z:null;
}
export function findConcentration(actor,preset){
  const normalize=x=>String(x??"").toLowerCase().replace(/[^a-z0-9а-яё]/gu,"");
  const names=[normalize(preset.english),normalize(preset.name),normalize(preset.id.replace(/-2024$/,""))];
  for(const effect of all(actor?.concentration?.effects)){
    const id=effect.getFlag?.("dnd5e","item")?.id;
    const item=actor.items?.get(id);
    if([item?.system?.identifier,item?.name,effect.name].some(v=>v&&names.includes(normalize(v))))return effect;
  }
  return null;
}
export function suggestedAuraDC(actor,ability){
  const n=Number(actor?.system?.attributes?.spell?.dc);
  const mod=actor?.system?.abilities?.[ability]?.mod,prof=actor?.system?.attributes?.prof;
  if(ability&&Number.isFinite(mod)&&Number.isFinite(prof))return 8+mod+prof;
  return Number.isInteger(n)&&n>=1&&n<=40?n:null;
}
export function auraData(ctx,token,preset,o,now,concentrationId,visibility){
  const a=AURAS[preset.id],src=token?._source??token;
  if(!a||!src||!token.id||!Number.isFinite(src.x)||!Number.isFinite(now)||
      ![2014,2024].includes(o.edition)||!preset.editions.includes(o.edition)||
      a.save&&(!Number.isInteger(o.dc)||o.dc<1||o.dc>40||!Number.isInteger(o.slot)||o.slot<a.slot||o.slot>9))
    throw Error("Проверь токен, редакцию, Сл и уровень ячейки.");
  const radius=a.radius*(ctx.metric ? .3 : 1), elev=src.elevation??0;
  const casterId=token.id, levelId=src.level??ctx.levelId, grid=token.parent?.grid;
    const immuneIds=o.immuneIds??[];
  if(preset.id==="spirit-guardians"&&!["radiant","necrotic"].includes(o.damage))throw Error("Выбери тип урона Духовных стражей.");
  const shape={type:"emanation",base:{type:"token",x:src.x,y:src.y,width:src.width,height:src.height,shape:src.shape},
    radius:radius*ctx.distancePixels,gridBased:!grid?.isGridless};
  const move=a.terrain?[{type:TERRAIN_TYPE,name:"Сложная местность: "+preset.english,system:{
    difficulties:preset.id==="investiture-of-ice"?{walk:2}:{walk:2,fly:2,swim:2,climb:2,burrow:2},exemptTokens:[casterId]}}]:[];
  return {name:presetLabel(preset),levels:[levelId],attachment:{token:casterId},hidden:!!src.hidden,
    elevation:{bottom:elev-(preset.id==="investiture-of-ice"?0:radius),
      top:elev+(preset.id==="investiture-of-ice"?.01:radius+(src.depth??0)*(grid?.distance??0))},
    shapes:[shape],...zoneAppearance(visibility),restriction:{enabled:false},
    behaviors:[...move,...(a.save||a.deaf||a.resist?[{type:AURA_BEHAVIOR,name:"Механика ауры",system:{}}]:[])],
    flags:{[ID]:{zone:{type:"active",aura:true,preset:preset.id,casterId,levelId,edition:o.edition,
      dc:o.dc??null,slot:o.slot??null,damage:a.damage??o.damage??null,immuneIds,benefitIds:o.benefitIds??[],
      concentrationId:concentrationId??null,expiresAt:now+a.seconds,visual:1}}}};
}
const inRegion=(r,t)=>!!t?.actor&&(t.testInsideRegion?.(r)??r.tokens?.has?.(t));
const pending=new Set(), recent=new Map(), readyAt=new Map(), healingInFlight=new Set(), auraExpiryInFlight=new Set();
const conditionQueue=new Map();
export function auraTrigger(preset,edition,event){
  if(preset==="spirit-guardians"&&edition===2014)return event==="enter"||event==="start";
  return ["spirit-guardians","conjure-woodland-beings-2024"].includes(preset)&&["enter","sweep","end"].includes(event);
}
async function requestAura(region,token,event,data={}){
  const z=auraRecord(region);
  if(!isGM()||!z||!token?.actor||z.casterId===token.id||z.immuneIds?.includes(token.id)||data.skipped||
     !auraTrigger(z.preset,z.edition,event))return false;
  const a=AURAS[z.preset];
  if(!a?.save)return false;
  const combat=data.combat??all(game.combats).find(c=>c.started&&c.scene?.id===region.parent?.id)
    ??(game.combat?.started&&game.combat.scene?.id===region.parent?.id?game.combat:null);
  const key=region.uuid+":"+token.id;
  const stamp=combat?.started?combat.id+":"+(data.round??combat.round)+":"+(data.turn??combat.turn):null;
  if(pending.has(key)||stamp&&recent.get(key)===stamp)return false;
  pending.add(key);
  try{
    const dice=a.dice+z.slot-a.slot, raw="[[/save "+a.save+" "+z.dc+" format=long]]";
    const link=await foundry.applications.ux.TextEditor.enrichHTML(raw);
    const reason={enter:"Вход",sweep:"Аура надвинулась",start:"Начало хода",end:"Конец хода"}[event];
    const label={radiant:"излучением",necrotic:"некротикой",force:"силовым полем"}[z.damage];
    if(!label)return false;
    const note=z.preset==="conjure-woodland-beings-2024"?" Только если заклинатель выбрал и видит цель.":"";
    const sent=await postZoneCard(region,token,"<p>"+reason+". "+link+"; "+dice+"к8 "+label+
      ", при успехе половина."+note+"</p>",{kind:"auraDamage",dice,damageType:z.damage,fail:true});
    if(sent&&stamp){recent.set(key,stamp);if(recent.size>4096)recent.delete(recent.keys().next().value);}
    return sent;
  }finally{pending.delete(key);}
}
function syncAuraEffect(region,token,inside){
  const z=zone(region), a=z&&AURAS[z.preset];
  if(!isGM()||!token?.actor||!z?.aura||(!a?.deaf&&!a?.resist))return;
  const actor=token.actor, key=region.uuid+":"+token.id;
  const run=async()=>{
    const effects=all(actor.effects).filter(e=>e.getFlag?.(ID,"windSource")===key);
    if(!inside){for(const e of effects)await e.delete();return;}
    if(effects.length||a.deaf&&actor.system?.traits?.ci?.value?.has?.("deafened"))return;
    if(token.actorLink&&all(token.parent?.tokens).some(t=>t.id!==token.id&&t.actor===actor))return;
    if(a.resist){
      if(token.id!==z.casterId&&!z.benefitIds?.includes(token.id))return;
      await actor.createEmbeddedDocuments("ActiveEffect",[{name:region.name+" — Сопротивление",origin:region.uuid,
        changes:[{key:"system.traits.dr.value",mode:CONST.ACTIVE_EFFECT_MODES.ADD,value:a.resist}],
        flags:{[ID]:{windSource:key}}}]);
      return;
    }
    await actor.createEmbeddedDocuments("ActiveEffect",[{name:"Защитный ветер — Оглохший",origin:region.uuid,type:"condition",
      system:{type:"deafened"},statuses:["deafened"],flags:{[ID]:{windSource:key}}}]);
  };
  const chain=(conditionQueue.get(key)??Promise.resolve()).catch(()=>{}).then(run);
  conditionQueue.set(key,chain);
  return chain.finally(()=>{if(conditionQueue.get(key)===chain)conditionQueue.delete(key);});
}
export function registerAuras(){
  const Base=foundry.data.regionBehaviors.RegionBehaviorType, ev=CONST.REGION_EVENTS;
  class AuraBehavior extends Base{
    static defineSchema(){return {};}
    static events={
      [ev.TOKEN_MOVE_IN]:async function(e){await requestAura(this.region,e.data.token,"enter",e.data);},
      [ev.TOKEN_TURN_START]:async function(e){await requestAura(this.region,e.data.token,"start",e.data);},
      [ev.TOKEN_TURN_END]:async function(e){await requestAura(this.region,e.data.token,"end",e.data);},
      [ev.TOKEN_ENTER]:async function(e){await syncAuraEffect(this.region,e.data.token,true);},
      [ev.TOKEN_EXIT]:async function(e){await syncAuraEffect(this.region,e.data.token,false);}
    };
  }
  CONFIG.RegionBehavior.dataModels[AURA_BEHAVIOR]=AuraBehavior;
}
export async function makeAura(scene,ctx,token,preset,o){
  if(!game.user?.isGM||token.parent!==scene||!token.actor)throw Error("Выдели токен заклинателя на этой сцене.");
  const concentration=findConcentration(token.actor,preset);
  const data=auraData(ctx,token,preset,o,game.time.worldTime,concentration?.id,CONST.REGION_VISIBILITY);
  const [region]=await scene.createEmbeddedDocuments("Region",[data]);
  if(!region)throw Error("Foundry не создала ауру.");
  readyAt.set(region.uuid,new Set(all(scene.tokens).filter(t=>inRegion(region,t)).map(t=>t.id)));
  if(AURAS[preset.id].deaf||AURAS[preset.id].resist)for(const t of all(scene.tokens))if(inRegion(region,t))await syncAuraEffect(region,t,true);
  return region;
}
export async function auraBoundary(region,changes){
  const z=auraRecord(region);
  if(!isGM()||!z||!("shapes" in changes||"elevation" in changes||"levels" in changes))return;
  const now=new Set(all(region.parent?.tokens).filter(t=>inRegion(region,t)).map(t=>t.id));
  const before=readyAt.get(region.uuid);
  readyAt.set(region.uuid,now);
  if(!before)return;
  const a=AURAS[z.preset];
  for(const id of now)if(!before.has(id)){
    const target=region.parent.tokens.get(id);
    if(a.deaf||a.resist)await syncAuraEffect(region,target,true);
    await requestAura(region,target,"sweep");
  }
  if(a.deaf||a.resist)for(const id of before)if(!now.has(id))await syncAuraEffect(region,region.parent.tokens.get(id),false);
}
export async function primeAuraSources(){
  if(!isGM())return;
  for(const scene of all(game.scenes))for(const r of all(scene.regions))if(auraRecord(r))
    readyAt.set(r.uuid,new Set(all(scene.tokens).filter(t=>inRegion(r,t)).map(t=>t.id)));
}
export async function cleanupAura(region){
  if(!isGM()||!zone(region)?.aura)return;
  readyAt.delete(region.uuid);
  if(AURAS[zone(region).preset]?.deaf||AURAS[zone(region).preset]?.resist)for(const t of all(region.parent?.tokens))await syncAuraEffect(region,t,false);
  // A linked token can be deleted before the attached region's delete hook.
  for(const actor of all(game.actors))for(const e of all(actor.effects))
    if(e.getFlag?.(ID,"windSource")?.startsWith(region.uuid+":"))await e.delete();
}
export async function expireAuras(effect){
  if(!isGM())return;
  for(const scene of all(game.scenes)){
    const expired=all(scene.regions).filter(r=>{
      const z=zone(r);if(!z?.aura)return false;
      const t=scene.tokens.get(z.casterId);
      if(!t||z.expiresAt<=game.time.worldTime)return true;
      return z.concentrationId&&(!t.actor?.effects.get(z.concentrationId)?.active||
        effect?.id===z.concentrationId&&effect.parent?.uuid===t.actor?.uuid);
    });
    const ids=expired.map(r=>r.id).filter(id=>!auraExpiryInFlight.has(scene.id+":"+id));
    if(!ids.length)continue;
    ids.forEach(id=>auraExpiryInFlight.add(scene.id+":"+id));
    try{await scene.deleteEmbeddedDocuments("Region",ids);}
    finally{ids.forEach(id=>auraExpiryInFlight.delete(scene.id+":"+id));}
  }
}
export function trackAuraTarget(token){
  if(!isGM()||!token.parent)return;
  for(const region of all(token.parent.regions)){
    const z=auraRecord(region), last=readyAt.get(region.uuid);
    if(!z||!last||z.casterId===token.id)continue;
    if(inRegion(region,token))last.add(token.id);else last.delete(token.id);
  }
}
export async function healAura(region,token){
  const z=auraRecord(region);
  if(!game.user?.isGM||z?.preset!=="aura-of-vitality"||!inRegion(region,token))throw Error("Выдели одну цель внутри ауры.");
  if(healingInFlight.has(region.uuid))return;
  const combat=all(game.combats).find(c=>c.started&&c.scene?.id===region.parent?.id);
  if(combat&&combat.combatant?.tokenId!==z.casterId)throw Error("Лечение применяет заклинатель в свой ход.");
  const stamp=combat?combat.id+":"+combat.round+":"+combat.turn:"world:"+Math.floor(game.time.worldTime/6);
  if(region.getFlag(ID,"lastAuraHealing")===stamp)throw Error("За этот ход аура уже лечила.");
  const actor=token.actor;
  if(!actor.system?.attributes?.hp||typeof actor.applyDamage!=="function")throw Error("У цели нет хитов D&D 5e.");
  healingInFlight.add(region.uuid);
  try{
    const roll=await new Roll("2d6").evaluate();
    await actor.applyDamage([{value:roll.total,type:"healing"}]);
    await region.setFlag(ID,"lastAuraHealing",stamp);
    await postZoneCard(region,token,"<p>Аура передала лечение в D&D 5e: "+roll.total+" (2к6).</p>");
  }finally{healingInFlight.delete(region.uuid);}
}
export async function describeAura(region){
  const z=auraRecord(region);
  if(!z||!game.user?.isGM)return;
  const targets=all(region.parent?.tokens).filter(t=>inRegion(region,t)).map(t=>escape(t.name)).join(", ");
  await ChatMessage.create({whisper:all(game.users).filter(u=>u.isGM).map(u=>u.id),content:
    "<p><b>"+escape(region.name)+"</b></p><p>"+escape(auraTip(z.preset,z.edition))+"</p><p>Внутри: "+(targets||"никого")+"</p>"});
}

export function zoneConcentrationEnded(scene,z){
  const token=z?.casterId?scene.tokens?.get(z.casterId):null;
  return !!z?.concentrationId&&!token?.actor?.effects?.get(z.concentrationId)?.active;
}

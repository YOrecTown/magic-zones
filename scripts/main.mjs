import {isWallPreset,createSpellWall,cleanupSpellWall,expireSpellWalls,registerFireHeat,handleFireWallMovement,syncFireHeat,checkFireEnd,fireHeatShapes} from "./spell-walls.mjs";
import {AURAS,auraTip,makeAura,suggestedAuraDC,registerAuras,cleanupAura,expireAuras,auraBoundary,primeAuraSources,describeAura,trackAuraTarget,healAura} from "./auras.mjs";
import {isSensePreset,sensesShape,createSenses,registerSenses,cleanupSenses,expireSenses} from "./zone-senses.mjs";
import {sanitizeDraft,canSubmit,newestDraft,zoneAppearance,squareGrid,repositionRegion,suppressRegionPreview,TTL} from "./geometry.mjs";
import {editOnMap,disposeEditor} from "./editor.mjs";
import {PLANT_GROWTH,GREASE,findPresets,presetLabel} from "./presets.mjs";
import {displayShapes,placeManualZone,validateCustomZone,saveCustomZone,customAnchor,CUSTOM_ZONE_PRESET} from "./manual-zones.mjs";
import {registerSavingZone,createGrease,greaseShape,expireGrease,manualZoneTurn,renderZoneCard,clearZoneConditions,handleSpikeMovement} from "./ground-spells.mjs";
import {registerTokenTerrain,tokenTerrainBehavior,applyTokenExclusions,TERRAIN_NAME} from "./token-terrain.mjs";

const ID="magic-zones", LABEL=PLANT_GROWTH.name;
const grants=new Map();
let editorGrant=null, waitingDraft=null, inviteTimer=null, inviteDismissed=null;
const now=()=>Date.now();
const state=r=>r?.getFlag(ID,"zone");
const scenes=(scene=canvas.scene)=>Array.from(scene?.regions??[]);
const warn=s=>ui.notifications.warn(s);
const info=s=>ui.notifications.info(s);
const fail=e=>{console.error("[magic-zones]",e);ui.notifications.error("Магические зоны: "+e.message);};
const run=fn=>(...args)=>Promise.resolve().then(()=>fn(...args)).catch(fail);
const owner=()=>CONST.DOCUMENT_OWNERSHIP_LEVELS.OWNER;

function context() {
  const d=canvas.dimensions, p=d?.sceneRect;
  if(!canvas.ready||!canvas.scene||!canvas.level||!p||!Number.isFinite(d.distancePixels)||d.distancePixels<=0) return null;
  const unit=String(canvas.scene.grid?.units??"").trim().toLowerCase().replace(/\.$/,"");
  const metric=["m","м","метр","метры","метров","meter","meters","metre","metres"].includes(unit);
  if(!metric&&!["","ft","foot","feet","ф","фт","фут","футы","футов","'"].includes(unit)){
    warn("Неизвестные единицы сцены. Для первого теста выбери футы или метры.");return null;
  }
  return {sceneId:canvas.scene.id,levelId:canvas.level.id,distancePixels:d.distancePixels,metric,radius:(metric?30:100)*d.distancePixels,grid:squareGrid(canvas.grid),
    bounds:{x:p.x,y:p.y,width:p.width,height:p.height}};
}

async function commit(ctx,raw,target) {
  if(!game.user.isGM)throw Error("Зону с эффектом создаёт мастер.");
  const scene=game.scenes.get(ctx.sceneId);
  if(!scene)throw Error("Сцена не найдена.");
  const shapes=sanitizeDraft(raw,ctx);
  if(!shapes)throw Error("Проверь границы и вырезы: рисунок зоны не прошёл проверку.");
  if(target)return repositionRegion(scene,target,shapes,r=>state(r)?.type==="active");
  const visibleZones=scenes(scene).filter(r=>state(r)?.type==="active"&&state(r)?.levelId===ctx.levelId);
  const n=visibleZones.length;
  const byName=new Set(scenes(scene).map(r=>r.name));
  let name=LABEL, i=n+1;
  while(byName.has(name))name=LABEL+" "+i++;
  const [region]=await scene.createEmbeddedDocuments("Region",[{
    name,shapes,levels:[ctx.levelId],...zoneAppearance(CONST.REGION_VISIBILITY,visibleZones.map(r=>String(r.color))),
    restriction:{enabled:false},flags:{[ID]:{zone:{type:"active",preset:PLANT_GROWTH.id,levelId:ctx.levelId,visual:1}}},
    behaviors:[{name:TERRAIN_NAME,type:"modifyMovementCost",system:{difficulties:{walk:4}}}]
  }]);
  if(!region)throw Error("Foundry не создала область.");
  if(!Array.from(region.behaviors??[]).some(b=>b.type==="modifyMovementCost")){
    await region.delete();
    throw Error("Foundry не сохранила правило движения; пустая область удалена.");
  }
  return region;
}

function localSceneEdit(target,{moving=false,catalog=false}={}) {
  const ctx=context(); if(!ctx)return;
  ctx.allowOverhang=true;
  editorGrant=null;
  disposeEditor();
  const restore=suppressRegionPreview(target?.object);
  try {
    editOnMap(ctx,target?.toObject().shapes,{
      moving,
      onClose:restore,
      onCancel:()=>{if(target)info("Изменения отменены. Исходная зона и проходы сохранены.");manager(true);},
      onSave:async shapes=>{const r=await commit(ctx,shapes,target?.id);info((moving?"Перенесено: ":"Сохранено: ")+r.name);if(catalog)manager(true,"create");}
    });
  } catch(e){restore();throw e;}
}

function panelClose(){const p=document.querySelector(".mz-manager");p?.mzDispose?.();p?.remove();}
function playerDraft() {
  const available=scenes().filter(r=>state(r)?.type==="draft"&&r.testUserPermission(game.user,owner()));
  const entry=newestDraft(available.map(r=>({region:r,...state(r)})),game.user.id,canvas.level?.id,now());
  return entry?.region;
}
function scheduleInvite() {
  if(game.user.isGM)return;
  clearTimeout(inviteTimer);
  const r=playerDraft();
  if(!r)return;
  const refresh=()=>{
    if(!canvas.ready)return;
    const draft=playerDraft();
    if(draft?.id!==r.id){if(document.querySelector(".mz-manager[data-player]"))manager(true);return;}
    if(inviteDismissed!==r.id&&!document.querySelector(".mz-editor"))manager(true);
  };
  if(!document.querySelector(".mz-editor")&&inviteDismissed!==r.id)setTimeout(refresh,100);
  inviteTimer=setTimeout(refresh,Math.max(500,state(r).expires-now()+150));
}
async function showOldZones() {
  if(!game.user.isGM||game.users.activeGM?.id!==game.user.id)return;
  const scene=canvas.scene;
  if(!scene)return;
  const all=scenes(scene);
  for(const r of all.filter(r=>state(r)?.type==="active"&&!state(r)?.visual&&r.visibility===CONST.REGION_VISIBILITY.LAYER)){
    const used=all.filter(o=>o.id!==r.id&&state(o)?.visual&&state(o)?.levelId===state(r).levelId).map(o=>String(o.color));
    await r.update({...zoneAppearance(CONST.REGION_VISIBILITY,used),["flags."+ID+".zone.visual"]:1});
  }
}
function startDraft(region) {
  const d=state(region), ctx=context();
  if(!ctx||region.parent?.id!==ctx.sceneId||d?.levelId!==ctx.levelId){warn("Открой сцену и уровень, на котором выдано размещение.");return}
  if(d?.type!=="draft"||d.player!==game.user.id||now()>=d.expires||!region.testUserPermission(game.user,owner())){warn("Это размещение больше недоступно. Попроси мастера выдать его снова.");return;}
  if(editorGrant===region.id&&document.querySelector(".mz-editor"))return;
  ctx.allowOverhang=!!d.editing;
  const initial=sanitizeDraft(region.toObject().shapes,ctx);
  editorGrant=region.id;
  try { editOnMap(ctx,initial,{
    delegated:true,
    onSave:async shapes=>{
      const g=game.scenes.get(ctx.sceneId)?.regions.get(region.id);
      if(!g||now()>=d.expires)throw Error("Время истекло или мастер отозвал размещение.");
      if(!game.users.get(d.gm)?.active)throw Error("Мастер, выдавший размещение, сейчас не в игре.");
      const clean=sanitizeDraft(shapes,ctx);
      if(!clean)throw Error("Проверь центр и границы вырезов.");
      waitingDraft=region.id;
      try { await g.update({shapes:clean,["flags."+ID+".submission"]:foundry.utils.randomID()}); }
      catch(e){waitingDraft=null;throw e;}
      editorGrant=null;
      if(waitingDraft===region.id)info("Отправлено. Зона появится на карте, когда Foundry подтвердит размещение.");
    },
    onCancel:()=>{editorGrant=null;manager(true);}
  }); panelClose(); }
  catch(e){editorGrant=null;throw e;}
}

async function grantTo(user,target) {
  const ctx=context(); if(!ctx)return;
  const issuedAt=now(), expires=issuedAt+TTL;
  const scene=game.scenes.get(ctx.sceneId);
  if(Array.from(grants.values()).some(g=>g.ctx.sceneId===ctx.sceneId&&g.ctx.levelId===ctx.levelId&&g.userId===user.id&&g.expires>issuedAt)){
    warn("У этого игрока уже есть размещение. Сначала отзови его или дождись подтверждения.");return;
  }
  const nonce=foundry.utils.randomID();
  const [draft]=await scene.createEmbeddedDocuments("Region",[{
    name:target?"Правка: "+target.name:"Размещение: "+LABEL,shapes:target?.toObject().shapes??[],levels:[ctx.levelId],
    visibility:CONST.REGION_VISIBILITY.LAYER ?? CONST.REGION_VISIBILITY.ALWAYS,
    ownership:{default:CONST.DOCUMENT_OWNERSHIP_LEVELS.NONE,[user.id]:owner()},
    flags:{[ID]:{zone:{type:"draft",gm:game.user.id,player:user.id,levelId:ctx.levelId,issuedAt,expires,nonce,editing:!!target}}}
  }]);
  if(!draft)throw Error("Не удалось создать черновик.");
  const id=draft.id;
  ctx.allowOverhang=!!target;
  grants.set(id,{userId:user.id,ctx,expires,nonce,target:target?.id,busy:false});
  setTimeout(()=>run(async()=>{
    const g=grants.get(id);
    if(g&&!g.busy){grants.delete(id);await scene.regions.get(id)?.delete();}
  })(),TTL+500);
  info("Черновик передан: "+user.name+". Доступ на 10 минут.");
}

async function receive(region,changed,userId) {
  const delta=changed?.flags?.[ID]?.submission ?? changed?.["flags."+ID+".submission"];
  if(!game.user.isGM||typeof delta!=="string")return;
  const g=grants.get(region.id);
  if(!canSubmit(g,userId,now())||g.ctx.sceneId!==region.parent?.id||state(region)?.nonce!==g.nonce)return;
  g.busy=true;
  let active;
  try {
    active=await commit(g.ctx,region.toObject().shapes,g.target);
    grants.delete(region.id);
  } catch(e) {
    await region.update({["flags."+ID+".result"]:{ok:false,id:delta}}).catch(console.error);
    throw e;
  } finally { g.busy=false; }
  info("Размещение принято: "+active.name);
  // A failure to remove an inert draft must not retry an already-applied zone.
  try {await region.update({["flags."+ID+".result"]:{ok:true,id:delta,name:active.name}});}
  catch(e){console.warn("[magic-zones] Статус принятия не сохранён",e);}
  try {await region.delete();} catch(e) {console.warn("[magic-zones] Черновик уже обработан",e);}
}

const D=()=>foundry.applications.api.DialogV2;
async function startCustom(region=null){
  if(!game.user.isGM)return;
  const ctx=context();if(!ctx)return;
  const saved=state(region)?.custom, metric=ctx.metric, unit=metric?"м":"фт";
  const node=document.createElement("div");node.className="mz-dialog";
  const intro=document.createElement("p");intro.textContent="Настраиваемая зона без правил заклинаний. Можно включить только повышенную стоимость ходьбы.";
  node.append(intro);
  const label=(title,field)=>{
    const l=document.createElement("label");l.textContent=title;l.append(field);node.append(l);return field;
  };
  const input=(key,title,type,value,required=false)=>{
    const field=document.createElement("input");field.name=key;field.type=type;
    if(type==="number")field.step="any";
    if(value!=null)field.setAttribute("value",String(value));
    if(required)field.setAttribute("required","");
    return label(title,field);
  };
  const select=(key,title,values,current)=>{
    const field=document.createElement("select");field.name=key;
    for(const [k,v] of values){const o=document.createElement("option");o.value=k;o.textContent=v;
      if(String(current)===k)o.setAttribute("selected","");field.append(o);}
    return label(title,field);
  };
  input("name","Название","text",region?.name??"Своя зона",true).maxLength=80;
  input("color","Цвет","color",region&&/^#[a-f0-9]{6}$/i.test(String(region.color))?String(region.color):"#218b38");
  select("shape","Форма",[["circle","Круг"],["rectangle","Прямоугольник"],["line","Линия (полоса)"],["ring","Кольцо"],["cone","Конус"]],saved?.shape??"circle");
  input("size","Радиус круга/кольца, длина конуса или ширина фигуры, "+unit,"number",saved?.size??(metric?3:10),true).min="0.01";
  input("depth","Длина фигуры / толщина кольца ("+unit+") / раскрытие конуса (°), не нужно для круга","number",saved?.depth);
  input("angle","Поворот, °","number",saved?.angle??0);
  input("bottom","Нижняя высота, "+unit+" (пусто — без ограничения)","number",saved?.bottom);
  input("top","Верхняя высота, "+unit+" (пусто — без ограничения)","number",saved?.top);
  select("walk","Стоимость ходьбы",[["1","Обычная (без эффекта)"],["2","×2"],["3","×3"],["4","×4"]],saved?.walk??1);
  if(region)input("relocate"," Выбрать другое место на карте","checkbox");
  const opts=await D().input({
    window:{title:region?"Редактировать свою зону":"Своя зона"},content:node.outerHTML,modal:true,rejectClose:false,
    ok:{label:region?"Продолжить":"Выбрать место",callback:(_event,button)=>{
      const f=button.form.elements, optional=x=>x?.value===""?null:x?.valueAsNumber??null;
      return {name:f.name.value,color:f.color.value,shape:f.shape.value,size:f.size.valueAsNumber,depth:optional(f.depth),
        angle:optional(f.angle)??0,bottom:optional(f.bottom),top:optional(f.top),walk:Number(f.walk.value),relocate:!!f.relocate?.checked};
    }}
  });
  const returnView=region?"active":"create";
  if(!opts){manager(true,returnView);return;}
  if(canvas.scene?.id!==ctx.sceneId||canvas.level?.id!==ctx.levelId)return;
  const scene=game.scenes.get(ctx.sceneId), center=saved?.center??null;
  if(!validateCustomZone(ctx,opts,{x:ctx.bounds.x,y:ctx.bounds.y})){
    warn("Проверь имя и размеры: для кольца толщина меньше радиуса, для конуса угол меньше 180°, нижняя высота не выше верхней.");
    manager(true,returnView);return;
  }
  const save=async at=>{
    if(!at)throw Error("Не удалось определить точку размещения.");
    const result=await saveCustomZone(scene,ctx,opts,at,region?.id??null);
    info("Своя зона сохранена: "+result.name);
    manager(true,returnView);
  };
  if(region&&center&&!opts.relocate){await save(center);return;}
  const restore=suppressRegionPreview(region?.object);
  try{
    editOnMap(ctx,null,{title:opts.name,shapeAt:p=>displayShapes(ctx,opts,p),onClose:restore,
      onCancel:()=>manager(true,returnView),onSave:shapes=>save(customAnchor(shapes,opts.shape))});
  }catch(e){restore();throw e;}
}
async function startManual(preset){
  if(!game.user.isGM)return;
  const ctx=context();if(!ctx)return;
  const node=document.createElement("div");node.className="mz-dialog";
  const spellWall=isWallPreset(preset.id),fire=preset.id.startsWith("wall-of-fire"),caster=canvas.tokens?.controlled?.[0]?.document;
  const tip=document.createElement("p");
  tip.textContent=spellWall?(fire?"Сл Ловкости только при появлении. На первом входе в саму стену и в конце хода в стене или на горячей стороне урон предлагается без спасброска.":"Сложная местность внутри стены. Снаряды, огонь и замерзание ведёт ГМ."):
    "Только разметка области. "+preset.summary;node.append(tip);
  const label=(title,field)=>{
    const l=document.createElement("label");l.textContent=title;l.append(field);node.append(l);return field;
  };
  const dropdown=(name,title,choices,selected)=>{
    const s=document.createElement("select");s.name=name;
    for(const [key,value] of choices){const o=document.createElement("option");o.value=key;o.textContent=value;if(key===selected)o.setAttribute("selected","");s.append(o);}
    return label(title,s);
  };
  const number=(name,title,value,min)=>{
    const i=document.createElement("input");i.type="number";i.name=name;i.step="any";
    if(min!=null)i.min=String(min);
    if(Number.isFinite(value))i.setAttribute("value",String(value));
    return label(title,i);
  };
  const unit=ctx.metric?"м":"фт", convert=ft=>Number.isFinite(ft)?(ctx.metric?Math.round(ft*0.3*100)/100:ft):undefined;
  const editions=(preset.editions.match(/2014|2024/g)??[]).filter((year,i,all)=>all.indexOf(year)===i);
  if(editions.length>1)dropdown("edition","Редакция",editions.map(y=>[y,y]),"2024");
  if(!spellWall)dropdown("shape","Форма",[["circle","Круг"],["rectangle","Прямоугольник"],["line","Линия (полоса)"],["ring","Кольцо"],["cone","Конус"]],preset.shape);
  number("size","Радиус круга/кольца, длина конуса или ширина фигуры, "+unit,convert(preset.feet),0.01);
  number("depth",preset.shape==="cone"?"Угол раскрытия конуса, ° (пусто — стандарт D&D)":"Длина фигуры или толщина кольца, "+unit,preset.shape==="cone"?preset.depthFeet:convert(preset.depthFeet??(preset.shape==="rectangle"?preset.feet:undefined)),0.01);
  number("angle","Поворот фигуры, ° (0 — вправо для конуса)",0);
  if(spellWall){
    const floor=Number.isFinite(canvas.level.elevation?.bottom)?canvas.level.elevation.bottom:0;
    number("floor","Высота основания, "+unit,floor);
    number("height","Высота стены, "+unit,convert(fire||preset.shape==="ring"?20:10),0.01);
    if(fire){
      const actor=canvas.tokens?.controlled?.[0]?.document?.actor;
      number("dc","Сл Ловкости (пусто — без карточки)",actor?suggestedAuraDC(actor,actor.spellcastingAbility):null,1);
      number("tier","Ячейка заклинания",4,4);
      if(preset.shape==="ring")dropdown("heatSide","Горячая сторона",[
        ["inside","Внутри кольца"],["outside","Снаружи кольца"]],"inside");
      else dropdown("heatSide","Горячая сторона (поворачивается со стеной)",[
        ["positive","При 0° — справа"],["negative","При 0° — слева"]],"positive");
      const check=document.createElement("input");check.name="obscure";check.type="checkbox";
      check.setAttribute("checked","");
      label("Закрыть обзор через стену на всём уровне (2D)",check);
    }
  }
  const result=await D().input({
    window:{title:presetLabel(preset)},content:node.outerHTML,modal:true,rejectClose:false,
    ok:{label:"Выбрать место",callback:(_event,button)=>{
      const f=button.form.elements;return {shape:f.shape?.value??preset.shape,size:f.size.valueAsNumber,depth:f.depth.valueAsNumber,
                angle:f.angle.valueAsNumber||0,edition:Number(f.edition?.value??editions[0])||null,
        floor:f.floor?.valueAsNumber,height:f.height?.valueAsNumber,dc:Number.isFinite(f.dc?.valueAsNumber)?f.dc.valueAsNumber:null,
        tier:f.tier?.valueAsNumber,obscure:f.obscure?.checked??false,casterId:caster?.id??null,heatSide:f.heatSide?.value};
    }}
  });
  if(!result)return;
  if(canvas.scene?.id!==ctx.sceneId||canvas.level?.id!==ctx.levelId)return;
  if(!displayShapes(ctx,result,{x:ctx.bounds.x,y:ctx.bounds.y}).length){
    warn("Проверь размеры шаблона. Для кольца толщина меньше радиуса, для конуса угол меньше 180°.");manager(true,"create");return;
  }
    editOnMap(ctx,null,{title:presetLabel(preset)+(fire?" · жар пунктиром":""),
    shapeAt:p=>displayShapes(ctx,result,p),extraPreview:fire?shapes=>fireHeatShapes(shapes,result.heatSide,convert(10)*ctx.distancePixels):null,
    onCancel:()=>manager(true,"create"),
    onSave:async shapes=>{
      const scene=game.scenes.get(ctx.sceneId);
      const region=spellWall?await createSpellWall(scene,{...ctx,floor:result.floor},preset,result,shapes):
        await placeManualZone(scene,ctx,preset,result.edition,shapes);
      info((spellWall?"Стена размещена: ":"Шаблон размещён: ")+region.name);manager(true,"create");
    }
  });
}
async function startAura(preset){
  const ctx=context(),selected=canvas.tokens?.controlled??[];
  if(!ctx||!game.user.isGM)return;
  if(selected.length!==1||!selected[0].document?.actor){warn("Выдели ровно один токен заклинателя на сцене и нажми «Привязать» снова.");manager(true,"create");return;}
  const token=selected[0].document,a=AURAS[preset.id],allowed=preset.editions.match(/2014|2024/g)??[];
  const edition=allowed.includes("2024")?2024:2014;
  const source=document.createElement("p");source.textContent=token.name+" — "+auraTip(preset.id,edition);
  const defDc=suggestedAuraDC(token.actor,token.actor.spellcastingAbility);
  const protection=document.createElement("select");protection.name="immuneIds";protection.multiple=true;protection.size=4;
  if(preset.id==="spirit-guardians"||a.resist){
    for(const t of canvas.scene.tokens){
      if(t.id===token.id)continue;
      const option=document.createElement("option");option.value=t.id;option.textContent=t.name;
      protection.append(option);
    }
  }
  const abilityLabels={int:"Интеллект",wis:"Мудрость",cha:"Харизма"};
  const abilityOptions=Object.entries(abilityLabels).flatMap(([id,label])=>{
    const dc=suggestedAuraDC(token.actor,id);
    return dc?[('<option value="'+dc+'">'+label+' → '+dc+'</option>')]:[];
  }).join("");
  const input=await D().input({
    window:{title:presetLabel(preset)},modal:true,rejectClose:false,
    content:'<div class="mz-dialog">'+source.outerHTML+
      '<label>Редакция <select name="edition">'+allowed.map(y=>'<option value="'+y+'" '+(Number(y)===edition?"selected":"")+'>'+y+'</option>').join("")+'</select></label>'+
      (a.save?'<label>Сл спасброска <input name="dc" type="number" min="1" max="40" required value="'+(defDc??"")+'"></label>'+
        (abilityOptions?'<label>Или подставить Сл от характеристики <select name="dcFrom"><option value="">Использовать Сл из поля выше</option>'+abilityOptions+'</select></label>':'')+
        '<label>Ячейка <input name="slot" type="number" min="'+a.slot+'" max="9" value="'+a.slot+'" required></label>':'')+
      (preset.id==="spirit-guardians"?'<label>Тип урона <select name="damage"><option value="radiant">Излучение</option><option value="necrotic">Некротика</option></select></label>'+
        '<label>Кого не затрагивает (можно выбрать несколько с Ctrl)'+protection.outerHTML+'</label>':'')+
      (a.resist?'<label>Кому выдавать сопротивление (заклинатель включён; несколько с Ctrl)'+protection.outerHTML+'</label>':'')+'<p>Если заклинание уже наложено из листа, его концентрация привяжется автоматически при совпадении. Иначе при потере концентрации нажми «Снять».</p></div>',
    ok:{label:"Привязать к токену",callback:(_event,button)=>{
      const f=button.form.elements;return {edition:Number(f.edition.value),dc:Number(f.dcFrom?.value)||f.dc?.valueAsNumber,
                slot:f.slot?.valueAsNumber,damage:f.damage?.value,
        immuneIds:a.resist?[]:Array.from(f.immuneIds?.selectedOptions??[],x=>x.value),
        benefitIds:a.resist?Array.from(f.immuneIds?.selectedOptions??[],x=>x.value):[]};
    }}
  });
  if(!input||canvas.scene.id!==ctx.sceneId){manager(true,"create");return;}
  const r=await makeAura(canvas.scene,ctx,token,preset,input);
  info(r.name+(state(r).concentrationId?": привязана к концентрации.":": концентрацию ведёт мастер."));
  manager(true);
}
async function startSense(preset){
  const ctx=context();if(!ctx||!game.user.isGM)return;
  const floor=Number.isFinite(canvas.level.elevation?.bottom)?canvas.level.elevation.bottom:0;
  const cloud=preset.id==="stinking-cloud",fog=preset.id==="fog-cloud";
  const chosen=canvas.tokens?.controlled?.[0]?.document;
  const dc=chosen?.actor?suggestedAuraDC(chosen.actor,chosen.actor.spellcastingAbility):null;
  const body='<div class="mz-dialog"><label>Редакция <select name="edition"><option>2024</option><option>2014</option></select></label>'+
    '<label>Высота центра зоны <input name="floor" type="number" step="any" value="'+floor+'" required></label>'+
    (cloud?'<label>Сл Телосложения <input name="dc" type="number" min="1" max="40" required value="'+(dc??"")+'"></label>':'')+
    (fog?'<label>Ячейка <input name="tier" type="number" min="1" max="9" value="1" required></label>':'')+
    (preset.id!=="darkness"?'<label><input name="obscure" type="checkbox" checked> Граница: '+(preset.id==="silence"?"блокировать звук сцены":"блокировать обзор через контур в 2D")+'</label>':'')+
    '<p>'+(preset.id==="darkness"?"Появится источник магической тьмы. Взаимодействия с другими заклинаниями проверяет ГМ.":
      preset.id==="silence"?"Граница не выключает микрофоны; запрет словесных компонентов ведётся по правилу.":
      "Граница не прячет существ друг от друга внутри: это ограничение приближения средствами Foundry.")+'</p></div>';
  const o=await D().input({window:{title:presetLabel(preset)},content:body,modal:true,rejectClose:false,
    ok:{label:"Выбрать место",callback:(_e,button)=>{
      const f=button.form.elements;return {preset:preset.id,edition:Number(f.edition.value),floor:f.floor.valueAsNumber,dc:f.dc?.valueAsNumber??null,
        tier:f.tier?.valueAsNumber??1,obscure:f.obscure?.checked??true,casterId:chosen?.id??null};
    }}});
  if(!o||canvas.scene.id!==ctx.sceneId||!Number.isFinite(o.floor)){manager(true,"create");return;}
  ctx.floor=o.floor;
  editOnMap(ctx,null,{title:presetLabel(preset),shapeAt:p=>sensesShape(p,ctx,preset.id,o),
    onCancel:()=>manager(true,"create"),onSave:async ([point])=>{
      const r=await createSenses(canvas.scene,ctx,point,o);info("Сохранено: "+r.name);manager(true,"create");}});
}
const enhancedPreset=p=>!!AURAS[p.id]||isSensePreset(p.id)||isWallPreset(p.id);
const manualOnly=p=>p.automation==="manual"&&!enhancedPreset(p);
async function startGround(preset){
  if(!game.user.isGM||game.system?.id!=="dnd5e")return;
  const ctx=context();if(!ctx)return;
  const floor=Number.isFinite(canvas.level.elevation?.bottom)?canvas.level.elevation.bottom:0;
  const mode=preset.id, save=mode!=="spike-growth";
  const dcInput=save?'<label>Сложность спасброска ('+(mode==="entangle"?"Сила":"Ловкость")+') <input name="dc" type="number" min="1" max="40" required autofocus></label>':"";
  const caster=document.createElement("select");caster.name="casterId";
  const blank=document.createElement("option");blank.textContent="Выбери токен заклинателя для 2024";blank.value="";caster.append(blank);
  if(mode==="entangle")for(const t of canvas.scene.tokens){
    const o=document.createElement("option");o.value=t.id;o.textContent=t.name;if(t.object?.controlled)o.setAttribute("selected","");caster.append(o);
  }
  const extra=mode==="entangle"?"<label>Заклинатель (только для правила 2024)"+caster.outerHTML+"</label>":
    mode==="web"?'<label><input name="surfaceWeb" type="checkbox"> Паутина на поверхности (слой 5 фт / 1,5 м)</label>':
    mode==="create-bonfire"?'<label>Уровень заклинателя <select name="tier"><option value="1">1–4 (1к8)</option><option value="2">5–10 (2к8)</option><option value="3">11–16 (3к8)</option><option value="4">17+ (4к8)</option></select></label>':"";
  const tips=mode==="grease"?"При появлении, при входе и в конце хода. На провале мастер может сбить цель с ног из чата.":
    mode==="web"?"Не при появлении: спасбросок при первом входе на ходу и в начале своего хода. Нужно крепление. Огонь и концентрацию ведёт мастер.":
    mode==="entangle"?"При появлении: спасбросок Силы. В 2024 заклинатель не бросает. Освобождение позже — отдельная проверка действием. Концентрацию ведёт мастер.":
    mode==="create-bonfire"?"При появлении, первом входе за ход и в конце хода. При провале мастер подтверждает огненный урон. Концентрацию ведёт мастер.":
    "Движение по земле: 2к4 колющего за каждые 5 фт / 1,5 м внутри зоны. Мастер подтверждает урон в чате. Маскировка и концентрация вручную.";
  const editionForm=mode==="create-bonfire"?'<input type="hidden" name="edition" value="2014">':
    '<label>Редакция D&D <select name="edition"><option value="2024">2024</option><option value="2014">2014</option></select></label>';
  const content='<div class="mz-dialog">'+editionForm+
    dcInput+extra+(mode==="entangle"?"":'<label><input name="exploration" type="checkbox" checked> Вне боя: реагировать на движение токенов</label>')+
    '<label>Высота пола на сцене <input name="floor" type="number" step="any" value="'+floor+'" required></label>'+
    "<p>"+tips+"</p></div>";
  const options=await D().input({
    window:{title:presetLabel(preset)},content,
    ok:{label:"Выбрать место",callback:(_e,button)=>{
      const f=button.form.elements;return {dc:f.dc?.valueAsNumber,edition:Number(f.edition.value),floor:f.floor.valueAsNumber,
        casterId:f.casterId?.value||null,exploration:f.exploration?.checked!==false,surfaceWeb:!!f.surfaceWeb?.checked,tier:Number(f.tier?.value)||null,preset:mode};
    }},rejectClose:false,modal:true
  });
  if(!options)return;
  if(save&&(!Number.isInteger(options.dc)||options.dc<1||options.dc>40)||!Number.isFinite(options.floor)){
    warn("Укажи Сл от 1 до 40 и высоту пола.");manager(true,"create");return;
  }
  if(canvas.scene?.id!==ctx.sceneId||canvas.level?.id!==ctx.levelId)return;
  if(mode==="entangle"&&options.edition===2024&&!canvas.scene.tokens.has(options.casterId)){warn("Для версии 2024 выбери токен заклинателя.");manager(true,"create");return;}
  ctx.floor=options.floor;
  editOnMap(ctx,null,{title:presetLabel(preset),shapeAt:p=>greaseShape(p,ctx,mode),
    onCancel:()=>manager(true,"create"),
    onSave:async shapes=>{
      const s=shapes[0], scene=game.scenes.get(ctx.sceneId);
      const colorUsed=scenes(scene).filter(r=>state(r)?.type==="active"&&state(r)?.levelId===ctx.levelId).map(r=>String(r.color));
      const region=await createGrease(scene,ctx,s.type==="circle"?s:{x:s.x+s.width/2,y:s.y+s.height/2},{...options,colorUsed});
      info("Сохранено: "+region.name);manager(true,"create");
    }
  });
}
async function choosePlayer(target) {
  const users=Array.from(game.users).filter(u=>u.active&&!u.isGM);
  if(!users.length){warn("Нет подключённых игроков.");return;}
  const form=document.createElement("div");form.className="mz-dialog";
  const label=document.createElement("label");label.textContent="Кому передать размещение на 10 минут?";
  const select=document.createElement("select");select.name="recipient";label.append(select);form.append(label);
  for(const u of users){const o=document.createElement("option");o.value=u.id;o.textContent=u.name;select.append(o);}
  const id=await D().input({window:{title:"Передать черновик"},content:form.outerHTML,ok:{label:"Передать",callback:(_e,button)=>button.form.elements.recipient.value},rejectClose:false});
  const u=users.find(p=>p.id===id);
  if(u?.active)await grantTo(u,target);
}
async function chooseExemptTokens(region) {
  if(!game.user.isGM)return;
  const scene=region.parent;
  if(!scene)return;
  const tokens=Array.from(scene.tokens??[]).sort((a,b)=>a.name.localeCompare(b.name,"ru"));
  if(!tokens.length){warn("На сцене пока нет токенов.");return;}
  const existing=new Set(tokenTerrainBehavior(region)?.system.exemptTokens??[]);
  const form=document.createElement("div");form.className="mz-dialog";
  const intro=document.createElement("p");
  intro.textContent="Выбери токены, для которых эта зона не замедляет ходьбу. Остальная местность и другие зоны действуют как обычно.";
  form.append(intro);
  const list=document.createElement("div");list.style.maxHeight="290px";list.style.overflowY="auto";form.append(list);
  for(const token of tokens){
    const label=document.createElement("label"), box=document.createElement("input");
    box.type="checkbox";box.name="exempt";box.value=token.id;
    if(existing.has(token.id))box.setAttribute("checked","");
    label.append(box,document.createTextNode(" "+token.name+(token.hidden?" (скрыт)":"")));
    list.append(label);
  }
  const picked=await D().input({
    window:{title:"Свободный ход: "+region.name},content:form.outerHTML,
    ok:{label:"Сохранить",callback:(_e,button)=>new FormData(button.form).getAll("exempt")},rejectClose:false
  });
  if(!Array.isArray(picked))return;
  const current=scene.regions.get(region.id);
  if(state(current)?.type!=="active")throw Error("Зоны уже нет.");
  const ids=picked.filter(id=>scene.tokens.has(id));
  await applyTokenExclusions(current,ids);
  info(ids.length?"Свободный ход в этой зоне: "+ids.length:"Зона снова замедляет все токены.");
}

async function removeZone(region) {
  if(await D().confirm({window:{title:"Удалить эту зону?"},content:"<p>Зона, все её проходы и эффект движения будут удалены.</p>",yes:{label:"Удалить зону"},no:{label:"Оставить зону",default:true},rejectClose:false,modal:true}))
    await region.delete();
}
async function revoke(region){
  const g=grants.get(region.id);if(g?.busy){warn("Черновик уже подтверждается.");return;}
  grants.delete(region.id);
  await region.delete();info("Размещение отозвано.");
}

const catalogView={query:"",group:"",edition:"",mode:"",scroll:0};
let managerPosition=null;
export function clampZonePanel(pos,width,height,vw,vh){
  const limit=(v,edge)=>Math.max(8,Math.min(v,Math.max(8,edge-8)));
  return {x:limit(pos.x,vw-width),y:limit(pos.y,vh-height)};
}
export function clampZonePanelSize(size,vw,vh){
  const limit=(value,min,edge)=>Number.isFinite(value)?Math.min(Math.max(min,value),Math.max(1,edge-16)):null;
  return {width:limit(size?.width,280,vw),height:limit(size?.height,190,vh)};
}
function mountManager(panel,handle){
  document.body.append(panel);
  if(!panel.style||!panel.getBoundingClientRect)return;
  const key="magic-zones.panel."+game.world?.id+"."+game.user?.id;
  if(!managerPosition){
    try{
      const data=JSON.parse(globalThis.localStorage?.getItem(key)??"null");
      if(Number.isFinite(data?.x)&&Number.isFinite(data?.y))managerPosition=data;
    }catch{}
  }
  function position(x,y){
    const box=panel.getBoundingClientRect();
    managerPosition={...managerPosition,...clampZonePanel({x,y},box.width,box.height,innerWidth,innerHeight)};
    panel.style.left=managerPosition.x+"px";panel.style.top=managerPosition.y+"px";
  }
  function save(){try{globalThis.localStorage?.setItem(key,JSON.stringify(managerPosition));}catch{}}
  function fit(){
    const size=clampZonePanelSize(managerPosition,innerWidth,innerHeight);
    if(size.width!==null)panel.style.width=size.width+"px";
    if(size.height!==null)panel.style.height=size.height+"px";
    const box=panel.getBoundingClientRect();
    position(managerPosition?.x??box.left,managerPosition?.y??box.top);
  }
  fit();
  const observer=typeof ResizeObserver==="function"?new ResizeObserver(()=>{
    if(!panel.isConnected)return;
    const box=panel.getBoundingClientRect();
    const width=panel.style.width?Math.round(box.width):null;
    const height=panel.style.height?Math.round(box.height):null;
    if(width===managerPosition.width&&height===managerPosition.height)return;
    managerPosition={...managerPosition,width,height};
    position(managerPosition.x,managerPosition.y);save();
  }):null;
  observer?.observe(panel);
  const scope=new AbortController();
  globalThis.addEventListener?.("resize",fit,{signal:scope.signal});
  panel.mzDispose=()=>{scope.abort();observer?.disconnect();};
  let drag=null;
  handle.addEventListener("pointerdown",e=>{
    if(e.button!==0)return;
    const rect=panel.getBoundingClientRect();
    drag={pointer:e.pointerId,x:e.clientX-rect.left,y:e.clientY-rect.top};
    handle.setPointerCapture?.(e.pointerId);e.preventDefault();
  });
  handle.addEventListener("pointermove",e=>{
    if(drag?.pointer===e.pointerId)position(e.clientX-drag.x,e.clientY-drag.y);
  });
  const drop=e=>{if(drag?.pointer===e.pointerId){drag=null;save();}};
  for(const name of ["pointerup","pointercancel","lostpointercapture"])handle.addEventListener(name,drop);
}
function manager(force=false,view="active"){
  const ctx=context(); if(!ctx)return;
  if(document.querySelector(".mz-manager")){
    if(force!==true){if(!game.user.isGM)inviteDismissed=playerDraft()?.id;panelClose();return;}
    panelClose();
  }
  const panel=document.createElement("section");panel.className="mz-panel mz-manager";
  const header=document.createElement("strong");header.textContent="Магические зоны";header.className="mz-manager-handle";header.title="Перетащи окно за заголовок";
  const message=document.createElement("p");
  const assignment=game.user.isGM?null:playerDraft();
  if(!game.user.isGM){
    panel.dataset.player="true";
    const gm=game.users.get(state(assignment)?.gm)?.name;
    message.textContent=assignment?(gm??"Мастер")+" передал тебе «Рост растений». Выбери центр на карте, затем оставь свободные проходы.":"На этом уровне мастер пока не передал тебе размещение.";
    if(assignment&&state(assignment).editing)message.textContent=(gm??"Мастер")+" передал тебе правку уже размещённой зоны. Можно изменить её центр или проходы.";
  }else message.textContent=view==="create"?"Выбери заклинание, а затем кто будет размещать зону.":"Управляй зонами и черновиками на этом уровне сцены.";
  panel.append(header,message);
  function row(name){
    const div=document.createElement("div");div.className="mz-row";panel.append(div);
    if(name){const s=document.createElement("span");s.textContent=name;div.append(s);}return div;
  }
  function btn(r,name,action){const b=document.createElement("button");b.type="button";b.textContent=name;b.addEventListener("click",run(action));r.append(b);}
  const bar=row();
  if(game.user.isGM&&view==="create"){
    btn(bar,"Своя зона",async()=>{panelClose();await startCustom();});
    btn(bar,"К зонам на сцене",()=>manager(true));
    btn(bar,"Закрыть",panelClose);
    const search=document.createElement("input"), list=document.createElement("div"), filters=document.createElement("div");
    search.type="search";search.placeholder="Название по-русски или по-английски";search.value=catalogView.query;
    search.setAttribute("aria-label","Найти заклинание");
    list.className="mz-preset-list";filters.className="mz-catalog-filters";
    const count=document.createElement("p");count.className="mz-catalog-count";count.setAttribute("aria-live","polite");
    function select(key,label,values){
      const el=document.createElement("select");el.setAttribute("aria-label",label);el.title=label;
      for(const [v,name] of values){const o=document.createElement("option");o.value=v;o.textContent=name;el.append(o);}
      el.value=catalogView[key];
      el.addEventListener("change",()=>{catalogView[key]=el.value;list.scrollTop=0;fill();});
      return el;
    }
    const catalogue=findPresets();
    const groups=Array.from(new Set(catalogue.map(p=>p.group))).sort((a,b)=>a.localeCompare(b,"ru"));
    filters.append(search,select("group","Категория",[["","Все категории"],...groups.map(g=>[g,g])]),
      select("edition","Редакция",[["","Все редакции"],["2014","2014 и дополнения"],["2024","2024 и дополнения"]]),
      select("mode","Автоматизация",[["","Все пресеты"],["rules","С механикой"],["manual","Только шаблоны"]]));
    panel.append(filters,count,list);
    function fill(){
      list.replaceChildren();
      const items=findPresets(catalogView.query).filter(p=>
        (!(p.id===GREASE.id||p.ground||enhancedPreset(p))||game.system?.id==="dnd5e")&&
        (!catalogView.group||p.group===catalogView.group)&&(!catalogView.edition||p.editions.includes(catalogView.edition))&&
        (!catalogView.mode||(catalogView.mode==="manual")===manualOnly(p)))
        .sort((a,b)=>Number(manualOnly(a))-Number(manualOnly(b))||a.name.localeCompare(b.name,"ru"));
      count.textContent="Показано: "+items.length+" из "+catalogue.length;
      for(const preset of items){
        const entry=document.createElement("div"), name=document.createElement("strong"), desc=document.createElement("p");
        name.textContent=presetLabel(preset);
        desc.textContent=(manualOnly(preset)?"Только шаблон":AURAS[preset.id]?"Аура на токене":"С механикой")+" · "+preset.group+" · D&D "+preset.editions+" · "+(AURAS[preset.id]?auraTip(preset.id,preset.editions.includes("2024")?2024:2014):preset.summary);
        entry.className="mz-row";entry.append(name,desc);list.append(entry);
        const choose=fn=>async()=>{catalogView.scroll=list.scrollTop??0;panelClose();await fn();};
        if(preset.id===PLANT_GROWTH.id){
          btn(entry,"Разместить самому",choose(()=>localSceneEdit(null,{catalog:true})));
          btn(entry,"Передать игроку",choose(choosePlayer));
        }else if(preset.id===GREASE.id||preset.ground)btn(entry,"Разместить",choose(()=>startGround(preset)));
        else if(AURAS[preset.id])btn(entry,"Привязать",choose(()=>startAura(preset)));
        else if(isSensePreset(preset.id))btn(entry,"Разместить",choose(()=>startSense(preset)));
        else if(preset.automation==="manual")btn(entry,"Разместить",choose(()=>startManual(preset)));
      }
      if(!list.children.length){const none=document.createElement("p");none.textContent="Нет готовых пресетов по этому запросу.";list.append(none);}
    }
    search.addEventListener("input",()=>{catalogView.query=search.value??"";list.scrollTop=0;fill();});
    fill();mountManager(panel,header);list.scrollTop=catalogView.scroll;return;
  }
  if(assignment){
    btn(bar,state(assignment).editing?"Изменить зону":"Начать размещение",()=>startDraft(assignment));
    bar.lastChild.classList.add("mz-primary");
    if(waitingDraft===assignment.id){bar.lastChild.disabled=true;bar.lastChild.textContent="Отправлено мастеру";}
  }
  if(game.user.isGM){
    btn(bar,"Новая зона",()=>manager(true,"create"));
    bar.lastChild.classList.add("mz-primary");
    btn(bar,"Своя зона",async()=>{panelClose();await startCustom();});
  }
  btn(bar,"Закрыть",()=>{if(assignment)inviteDismissed=assignment.id;panelClose();});
  for(const region of scenes()){
    const s=state(region);
    if(s?.aura?!region.levels?.has?.(ctx.levelId):s?.levelId!==ctx.levelId)continue;
    if(s.type==="active"&&game.user.isGM){
      const r=row(region.name); const swatch=document.createElement("i"); swatch.className="mz-swatch";swatch.style.backgroundColor=String(region.color);r.prepend(swatch);
      if(!s.automation&&["web","grease","create-bonfire"].includes(s.preset)){
        const start=s.preset==="web";
        btn(r,start?"Начало хода выбранных":"Конец хода выбранных",async()=>{
          const selected=canvas.tokens?.controlled??[];
          if(!selected.length){warn("Сначала выдели токен на карте.");return;}
          let sent=0;
          for(const token of selected)if(await manualZoneTurn(region,token.document,start?"start":"end"))sent++;
          if(!sent)warn("Выбранные токены не попадают в действующую зону на этой высоте.");
          else info("Спасбросков в чате: "+sent);
        });
      }
      if(s.preset===CUSTOM_ZONE_PRESET){
        btn(r,"Редактировать",async()=>{panelClose();await startCustom(region);});
        btn(r,"Снять",async()=>{panelClose();await removeZone(region);});continue;
      }
      if(s.heatSide)btn(r,"Конец хода выбранных",async()=>{
        const selected=canvas.tokens?.controlled??[];
        if(!selected.length){warn("Сначала выдели токен на карте.");return;}
        let sent=0;
        for(const t of selected)if(await checkFireEnd(region,t.document))sent++;
        if(!sent)warn("Нет новых карточек: проверь высоту и горячую сторону. За тот же ход повторно не применяется.");
      });
      if(s.aura){
        btn(r,"Кто в ауре",()=>describeAura(region));
        if(s.preset==="aura-of-vitality")btn(r,"Лечить выбранного · 2к6",async()=>{
          const selection=canvas.tokens?.controlled??[];
          if(selection.length!==1){warn("Выдели одну цель в ауре.");return;}
          await healAura(region,selection[0].document);
        });
      }
      if((s.preset&&s.preset!==PLANT_GROWTH.id)||s.automation==="manual"){btn(r,"Снять",async()=>{panelClose();await removeZone(region)});continue;}
      btn(r,"Изменить",()=>{panelClose();localSceneEdit(region)});
      btn(r,"Перенести",()=>{panelClose();localSceneEdit(region,{moving:true})});
      btn(r,"Передать правку",async()=>{panelClose();await choosePlayer(region)});
      btn(r,"Кому можно пройти",async()=>{panelClose();await chooseExemptTokens(region)});
      btn(r,"Снять",async()=>{panelClose();await removeZone(region)});
    }
    if(s.type!=="draft")continue;
    if(game.user.isGM){
      const name=grants.has(region.id)?(game.users.get(s.player)?.name??"Игрок")+" · черновик":"Неактивный черновик";
      btn(row(name),"Отозвать",async()=>{panelClose();await revoke(region)});
    }
  }
  mountManager(panel,header);
}

Hooks.once("init",()=>{registerTokenTerrain();registerSavingZone();registerAuras();registerSenses();registerFireHeat();});
Hooks.once("ready",run(async()=>{await Promise.all([expireGrease(),expireSenses(),expireAuras(),expireSpellWalls()]);await primeAuraSources();}));
Hooks.on("updateWorldTime",run(()=>Promise.all([expireGrease(),expireSenses(),expireAuras(),expireSpellWalls()])));
Hooks.on("moveToken",run(async(t,m)=>{trackAuraTarget(t);await Promise.all([handleSpikeMovement(t,m),handleFireWallMovement(t,m)]);}));
Hooks.on("renderChatMessageHTML",renderZoneCard);
Hooks.on("deleteRegion",run(r=>Promise.all([clearZoneConditions(r),cleanupAura(r),cleanupSenses(r),cleanupSpellWall(r)])));
Hooks.on("updateRegion",run((r,c)=>Promise.all([auraBoundary(r,c),syncFireHeat(r,c)])));
Hooks.on("deleteActiveEffect",run(e=>Promise.all([expireAuras(e),expireSenses(),expireSpellWalls()])));
Hooks.on("updateActiveEffect",run(()=>Promise.all([expireAuras(),expireSenses(),expireSpellWalls()])));
Hooks.on("deleteToken",run(()=>Promise.all([expireAuras(),expireSenses(),expireSpellWalls()])));
Hooks.on("getSceneControlButtons",controls=>{
  const tokens=controls.tokens;
  if(!tokens?.tools)return;
  tokens.tools.magicZones={name:"magicZones",title:"Магические зоны",icon:"fa-solid fa-layer-group",
    order:Object.keys(tokens.tools).length,button:true,visible:true,onChange:run(()=>manager())};
});
Hooks.on("createRegion",(r,_opts,userId)=>{
  const s=state(r);
  if(!game.user.isGM&&s?.type==="draft"&&s.player===game.user.id&&s.gm===userId&&game.users.get(userId)?.isGM
      &&r.parent?.id===canvas.scene?.id&&s.levelId===canvas.level?.id)
    run(scheduleInvite)();
});
Hooks.on("updateRegion",(r,changes,_opts,userId)=>{
  if(game.user.isGM){run(()=>receive(r,changes,userId))();return;}
  if(waitingDraft!==r.id||userId!==state(r)?.gm)return;
  const result=changes?.flags?.[ID]?.result ?? changes?.["flags."+ID+".result"];
  if(!result)return;
  waitingDraft=null;
  if(result.ok)info("Зона размещена: "+result.name);
  else {warn("Зону не удалось разместить. Открой её снова и проверь границы.");run(()=>manager(true))();}
});
Hooks.on("deleteRegion",r=>{
  grants.delete(r.id);
  const wasWaiting=waitingDraft===r.id;
  if(editorGrant===r.id){editorGrant=null;disposeEditor();if(!wasWaiting)info("Размещение закрыто мастером.");}
  if(wasWaiting){waitingDraft=null;info("Черновик закрыт. Проверь зону на карте.");}
  if(!game.user.isGM&&state(r)?.player===game.user.id&&document.querySelector(".mz-manager[data-player]"))run(()=>manager(true))();
});
Hooks.on("canvasTearDown",()=>{clearTimeout(inviteTimer);panelClose();disposeEditor();editorGrant=null;inviteDismissed=null;});
Hooks.on("canvasReady",run(async()=>{if(game.user.isGM)await showOldZones();else scheduleInvite();}));

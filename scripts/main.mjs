import {sanitizeDraft,canSubmit,TTL} from "./geometry.mjs";
import {editOnMap,disposeEditor} from "./editor.mjs";

const ID="magic-zones", LABEL="Рост растений";
const grants=new Map();
let editorGrant=null;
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
  return {sceneId:canvas.scene.id,levelId:canvas.level.id,radius:(metric?30:100)*d.distancePixels,
    bounds:{x:p.x,y:p.y,width:p.width,height:p.height}};
}

async function commit(ctx,raw,target) {
  if(!game.user.isGM)throw Error("Зону с эффектом создаёт мастер.");
  const scene=game.scenes.get(ctx.sceneId);
  if(!scene)throw Error("Сцена не найдена.");
  const shapes=sanitizeDraft(raw,ctx);
  if(!shapes)throw Error("Проверь границы и вырезы: рисунок зоны не прошёл проверку.");
  if(target) {
    const current=scene.regions.get(target);
    if(state(current)?.type!=="active")throw Error("Исходной зоны уже нет.");
    await current.update({shapes});
    return current;
  }
  const visibility=CONST.REGION_VISIBILITY.LAYER ?? CONST.REGION_VISIBILITY.GM ?? CONST.REGION_VISIBILITY.ALWAYS;
  const n=scenes(scene).filter(r=>state(r)?.type==="active").length;
  const byName=new Set(scenes(scene).map(r=>r.name));
  let name=LABEL, i=n+1;
  while(byName.has(name))name=LABEL+" "+i++;
  const [region]=await scene.createEmbeddedDocuments("Region",[{
    name,shapes,color:"#5e9850",levels:[ctx.levelId],visibility,highlightMode:"shapes",
    restriction:{enabled:false},flags:{[ID]:{zone:{type:"active",preset:"plant-growth",levelId:ctx.levelId}}},
    behaviors:[{name:"Рост растений: ходьба ×4",type:"modifyMovementCost",system:{difficulties:{walk:4}}}]
  }]);
  if(!region)throw Error("Foundry не создала область.");
  if(!Array.from(region.behaviors??[]).some(b=>b.type==="modifyMovementCost")){
    await region.delete();
    throw Error("Foundry не сохранила правило движения; пустая область удалена.");
  }
  return region;
}

function localSceneEdit(target) {
  const ctx=context(); if(!ctx)return;
  editorGrant=null;
  editOnMap(ctx,target?.toObject().shapes,{
    onSave:async shapes=>{const r=await commit(ctx,shapes,target?.id);info("Сохранено: "+r.name);}
  });
}

function panelClose(){document.querySelector(".mz-manager")?.remove();}
function startDraft(region) {
  const d=state(region), ctx=context();
  if(!ctx||region.parent?.id!==ctx.sceneId||d?.levelId!==ctx.levelId){warn("Открой сцену и уровень, на котором выдано размещение.");return}
  if(d?.type!=="draft"||d.player!==game.user.id||now()>=d.expires||!region.testUserPermission(game.user,owner()))return;
  if(editorGrant===region.id&&document.querySelector(".mz-editor"))return;
  const initial=sanitizeDraft(region.toObject().shapes,ctx);
  panelClose(); editorGrant=region.id;
  editOnMap(ctx,initial,{
    onSave:async shapes=>{
      const g=game.scenes.get(ctx.sceneId)?.regions.get(region.id);
      if(!g||now()>=d.expires)throw Error("Время истекло или мастер отозвал размещение.");
      if(!game.users.get(d.gm)?.active)throw Error("Мастер, выдавший размещение, сейчас не в игре.");
      const clean=sanitizeDraft(shapes,ctx);
      if(!clean)throw Error("Проверь центр и границы вырезов.");
      await g.update({shapes:clean,["flags."+ID+".submission"]:foundry.utils.randomID()});
      editorGrant=null;
      info("Чертёж отправлен мастеру.");
    },
    onCancel:()=>{editorGrant=null;}
  });
}

async function grantTo(user,target) {
  const ctx=context(); if(!ctx)return;
  const expires=now()+TTL;
  const scene=game.scenes.get(ctx.sceneId);
  const nonce=foundry.utils.randomID();
  const [draft]=await scene.createEmbeddedDocuments("Region",[{
    name:"Черновик: "+LABEL,shapes:target?.toObject().shapes??[],levels:[ctx.levelId],
    visibility:CONST.REGION_VISIBILITY.LAYER ?? CONST.REGION_VISIBILITY.ALWAYS,
    ownership:{default:CONST.DOCUMENT_OWNERSHIP_LEVELS.NONE,[user.id]:owner()},
    flags:{[ID]:{zone:{type:"draft",gm:game.user.id,player:user.id,levelId:ctx.levelId,expires,nonce}}}
  }]);
  if(!draft)throw Error("Не удалось создать черновик.");
  const id=draft.id;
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
  } finally { g.busy=false; }
  info("Размещение принято: "+active.name);
  // A failure to remove an inert draft must not retry an already-applied zone.
  try {await region.delete();} catch(e) {console.warn("[magic-zones] Черновик уже обработан",e);}
}

const D=()=>foundry.applications.api.DialogV2;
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
async function removeZone(region) {
  if(await D().confirm({window:{title:"Снять «Рост растений»?"},content:"<p>Удалятся эта зона и её эффект движения.</p>",rejectClose:false}))
    await region.delete();
}
async function revoke(region){
  const g=grants.get(region.id);if(g?.busy){warn("Черновик уже подтверждается.");return;}
  grants.delete(region.id);
  await region.delete();info("Размещение отозвано.");
}

function manager(){
  const ctx=context(); if(!ctx)return;
  if(document.querySelector(".mz-manager")){panelClose();return;}
  const panel=document.createElement("section");panel.className="mz-panel mz-manager";
  const header=document.createElement("strong");header.textContent="Магические зоны";
  const message=document.createElement("p");message.textContent=game.user.isGM?"Рост растений · 100 фт · ходьба ×4":"Выбери выданный мастером черновик.";
  panel.append(header,message);
  function row(name){
    const div=document.createElement("div");div.className="mz-row";panel.append(div);
    if(name){const s=document.createElement("span");s.textContent=name;div.append(s);}return div;
  }
  function btn(r,name,action){const b=document.createElement("button");b.type="button";b.textContent=name;b.addEventListener("click",run(action));r.append(b);}
  const bar=row();
  if(game.user.isGM){
    btn(bar,"Разместить самому",()=>{panelClose();localSceneEdit()});
    btn(bar,"Передать размещение",async()=>{panelClose();await choosePlayer()});
  }
  btn(bar,"Закрыть",panelClose);
  for(const region of scenes()){
    const s=state(region);
    if(s?.levelId!==ctx.levelId)continue;
    if(s.type==="active"&&game.user.isGM){
      const r=row(region.name);
      btn(r,"Изменить",()=>{panelClose();localSceneEdit(region)});
      btn(r,"Передать правку",async()=>{panelClose();await choosePlayer(region)});
      btn(r,"Снять",async()=>{panelClose();await removeZone(region)});
    }
    if(s.type!=="draft")continue;
    if(game.user.isGM){
      const name=grants.has(region.id)?(game.users.get(s.player)?.name??"Игрок")+" · черновик":"Неактивный черновик";
      btn(row(name),"Отозвать",async()=>{panelClose();await revoke(region)});
    } else if(s.player===game.user.id&&s.expires>now()&&region.testUserPermission(game.user,owner())){
      btn(row(region.name),"Открыть черновик",()=>startDraft(region));
    }
  }
  document.body.append(panel);
}

Hooks.on("getSceneControlButtons",controls=>{
  const tokens=controls.tokens;
  if(!tokens?.tools)return;
  tokens.tools.magicZones={name:"magicZones",title:"Магические зоны",icon:"fa-solid fa-seedling",
    order:Object.keys(tokens.tools).length,button:true,visible:true,onChange:run(manager)};
});
Hooks.on("createRegion",(r,_opts,userId)=>{
  const s=state(r);
  if(!game.user.isGM&&s?.type==="draft"&&s.player===game.user.id&&s.gm===userId&&game.users.get(userId)?.isGM
      &&r.parent?.id===canvas.scene?.id&&s.levelId===canvas.level?.id)
    run(()=>startDraft(r))();
});
Hooks.on("updateRegion",(r,changes,_opts,userId)=>run(()=>receive(r,changes,userId))());
Hooks.on("deleteRegion",r=>{
  grants.delete(r.id);
  if(editorGrant===r.id){editorGrant=null;disposeEditor();info("Черновик закрыт мастером.");}
});
Hooks.on("canvasTearDown",()=>{panelClose();disposeEditor();editorGrant=null;});

import {pointOK,passageFrom,relocateShapes,sanitizeDraft,MAX_HOLES} from "./geometry.mjs";

const NS="http://www.w3.org/2000/svg";
function svg(name,attrs={},parent) {
  const x=document.createElementNS(NS,name);
  for(const [k,v] of Object.entries(attrs)) x.setAttribute(k,v);
  parent?.append(x);
  return x;
}
function drawShape(parent,s,attrs={}) {
  if(s.type==="circle") return svg("circle",{cx:s.x,cy:s.y,r:s.radius,...attrs},parent);
  if(s.type==="rectangle") return svg("rect",{x:s.x,y:s.y,width:s.width,height:s.height,...attrs},parent);
  if(s.type==="polygon") return svg("polygon",{points:s.points.join(" "),...attrs},parent);
}
export function disposeEditor() { document.querySelector(".mz-editor")?.dispatchEvent(new Event("mz-close")); }
export function editOnMap(context,existing,{onSave,onCancel,onClose,delegated=false,moving=false}={}) {
  disposeEditor();
  const view=canvas.app.canvas ?? canvas.app.view;
  if (!view?.getBoundingClientRect || !canvas.stage) throw Error("Нет доступа к карте.");
  let base=existing?.[0] ?? null, holes=(existing??[]).slice(1), hover=null, tool=null, vertices=[], busy=false;
  let anchor=moving&&base?[base,...holes]:null;
  let stage=base&&!moving?"holes":"center", closed=false, frame, lastProjection, dirty=true;
  const panel=document.createElement("section"); panel.className="mz-panel mz-editor";
  panel.setAttribute("aria-label","Редактор магической зоны");
  const layer=svg("svg",{class:"mz-overlay","aria-hidden":"true"},document.body);
  document.body.append(panel);
  const scope=new AbortController();
  const listen=(target,type,fn,opts={})=>target.addEventListener(type,fn,{...opts,signal:scope.signal});
  const maskId="mz-"+foundry.utils.randomID();

  function cleanup() {
    if(closed)return;
    closed=true; scope.abort(); cancelAnimationFrame(frame); panel.remove(); layer.remove(); onClose?.();
  }
  function cancel(){ if(busy)return; cleanup(); onCancel?.(); }
  listen(panel,"mz-close",cleanup);
  function mapPoint(e) {
    const r=view.getBoundingClientRect(), screen=canvas.app.screen ?? canvas.app.renderer.screen;
    const p=canvas.stage.toLocal({x:(e.clientX-r.left)*screen.width/r.width,y:(e.clientY-r.top)*screen.height/r.height});
    return {x:Math.round(p.x),y:Math.round(p.y)};
  }
  function preview() {
    const r=view.getBoundingClientRect(), screen=canvas.app.screen ?? canvas.app.renderer.screen;
    if(!r.width||!r.height)return;
    const p=canvas.stage.toGlobal({x:0,y:0}), u=canvas.stage.toGlobal({x:1,y:0}), v=canvas.stage.toGlobal({x:0,y:1});
    const sx=r.width/screen.width, sy=r.height/screen.height;
    const projection=[p.x,p.y,u.x,u.y,v.x,v.y,sx,sy,r.left,r.top].join();
    if(!dirty&&projection===lastProjection)return;
    dirty=false;lastProjection=projection;layer.replaceChildren();
    const root=svg("g",{transform:"matrix("+[(u.x-p.x)*sx,(u.y-p.y)*sy,(v.x-p.x)*sx,(v.y-p.y)*sy,r.left+p.x*sx,r.top+p.y*sy].join(" ")+")"},layer);
    const floated=stage==="center"&&anchor&&hover?relocateShapes(anchor,hover,context.grid):null;
    const shape=stage==="center"?(floated?.[0]??(hover?{type:"circle",...hover,radius:context.radius}:null)):base;
    const visibleHoles=stage==="center"?(floated?.slice(1)??[]):holes;
    if(shape){
      const defs=svg("defs",{},root);
      const mask=svg("mask",{id:maskId,maskUnits:"userSpaceOnUse",x:shape.x-shape.radius-4,y:shape.y-shape.radius-4,width:shape.radius*2+8,height:shape.radius*2+8},defs);
      drawShape(mask,shape,{fill:"white"}); for(const h of visibleHoles)drawShape(mask,h,{fill:"black"});
      drawShape(root,shape,{fill:"#5abc48","fill-opacity":.28,mask:"url(#"+maskId+")"});
      drawShape(root,shape,{fill:"none",stroke:"#b8f994","stroke-width":2,"vector-effect":"non-scaling-stroke"});
      for(const h of visibleHoles)drawShape(root,h,{fill:"none",stroke:"#f5f0bc","stroke-width":1.5,"stroke-dasharray":"5 4","vector-effect":"non-scaling-stroke"});
    }
    const ink={fill:"#fff5a6","fill-opacity":.12,stroke:"#fff5a6","stroke-width":2,"vector-effect":"non-scaling-stroke"};
    if(tool==="rect"&&hover&&(vertices.length||context.grid))drawShape(root,passageFrom(vertices[0]??hover,hover,context.grid),ink);
  }
  function tick(){ if(closed)return; if(canvas.scene?.id!==context.sceneId||canvas.level?.id!==context.levelId){cleanup();return} preview(); frame=requestAnimationFrame(tick); }
  function choose(t){
    if(holes.length>=MAX_HOLES){ui.notifications.warn("Достигнут предел вырезов.");return}
    tool=t;vertices=[];render();
  }
  function back(){
    if(tool){tool=null;vertices=[]}
    else if(stage==="confirm"){stage="center";base=null;}
    else {anchor=base?[base,...holes]:null;stage="center";base=null}
    render();
  }
  async function save(){
    busy=true;render();
    try { if(await onSave([base,...holes])!==false)cleanup(); }
    catch(e){console.error("[magic-zones]",e);ui.notifications.error("Не удалось сохранить зону: "+e.message);}
    finally{busy=false;if(!closed)render();}
  }
  function render(){
    dirty=true;panel.replaceChildren();
    const heading=document.createElement("strong"), copy=document.createElement("p"), row=document.createElement("div");
    heading.textContent="Рост растений · "+(stage==="holes"?"2 из 2: свободные проходы":"1 из 2: место зоны");
    copy.textContent=busy?"Сохраняю…":stage==="center"?(anchor?"Щёлкни по новому месту. Проходы перемещаются вместе с зоной.":"Щёлкни на карте там, где должен быть центр круга."):stage==="confirm"?"Нажми «Подтвердить место», чтобы выбрать свободные проходы.":tool==="rect"?(vertices.length?context.grid?"Щёлкни по последней клетке прохода. Для одной клетки щёлкни в неё снова.":"Щёлкни по противоположному углу прохода.":context.grid?"Щёлкни по первой клетке прохода.":"Щёлкни по первому углу прохода."):"Цветная заливка — заросли. Чтобы оставить участок свободным, нажми «Добавить проход». Проходов: "+holes.length;
    row.className="mz-actions";panel.append(heading,copy,row);
    const btn=(label,fn,primary=false,disabled=false)=>{
      const b=document.createElement("button");b.type="button";b.textContent=label;b.disabled=busy||disabled;
      if(primary)b.classList.add("mz-primary");b.addEventListener("click",fn);row.append(b);
    };
    if(stage==="confirm"){btn("Подтвердить место",()=>{stage="holes";render()},true);btn("Выбрать заново",back);}
    if(stage==="holes"){
      if(tool)btn("Отменить этот вырез",back);
      else{
        btn("Добавить проход",()=>choose("rect"));
        btn("Убрать последний проход",()=>{holes.pop();render()},false,!holes.length);
        btn("Изменить центр",back);
        btn(delegated?"Подтвердить и отправить":holes.length?"Разместить зону":"Разместить без проходов",save,true);
      }
    }
    btn("Отмена",cancel);
  }
  listen(view,"pointermove",e=>{hover=mapPoint(e);if(!pointOK(hover,context.bounds))hover=null;dirty=true;});
  listen(view,"pointerleave",()=>{hover=null;dirty=true;});
  listen(view,"pointerdown",e=>{
    if(busy||e.button!==0||stage==="confirm"||stage==="holes"&&!tool)return;
    const p=mapPoint(e); if(!pointOK(p,context.bounds))return;
    e.preventDefault();e.stopImmediatePropagation();
    if(stage==="center"){
      if(anchor){
        const moved=relocateShapes(anchor,p,context.grid);
        const clean=sanitizeDraft(moved,context);
        if(!clean){ui.notifications.warn("Проход выходит за пределы карты. Выбери другое место или убери проход перед переносом.");return;}
        [base,...holes]=clean;
      }else base={type:"circle",x:p.x,y:p.y,radius:context.radius,gridBased:false};
      stage="confirm";
    }
    else if(tool==="rect"){
      if(!vertices.length)vertices=[p];
      else {const rect=passageFrom(vertices[0],p,context.grid);if(rect.width<1||rect.height<1)return;holes.push(rect);tool=null;vertices=[];}
    }
    render();
  },{capture:true});
  listen(window,"keydown",e=>{if(e.key==="Escape"&&!busy){e.preventDefault();e.stopImmediatePropagation();if(tool)back();else cancel();}},{capture:true});
  render();tick();
}

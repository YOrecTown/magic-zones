import {pointOK,rectFrom,polygonFrom,validPolygon,MAX_HOLES,MAX_VERTICES} from "./geometry.mjs";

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
export function editOnMap(context,existing,{onSave,onCancel}={}) {
  disposeEditor();
  const view=canvas.app.canvas ?? canvas.app.view;
  if (!view?.getBoundingClientRect || !canvas.stage) throw Error("Нет доступа к карте.");
  let base=existing?.[0] ?? null, holes=(existing??[]).slice(1), hover=null, tool=null, vertices=[], busy=false;
  let stage=base?"holes":"center", closed=false, frame, lastProjection, dirty=true;
  const panel=document.createElement("section"); panel.className="mz-panel mz-editor";
  panel.setAttribute("aria-label","Редактор магической зоны");
  const layer=svg("svg",{class:"mz-overlay","aria-hidden":"true"},document.body);
  document.body.append(panel);
  const scope=new AbortController();
  const listen=(target,type,fn,opts={})=>target.addEventListener(type,fn,{...opts,signal:scope.signal});
  const maskId="mz-"+crypto.randomUUID();

  function cleanup() {
    if(closed)return;
    closed=true; scope.abort(); cancelAnimationFrame(frame); panel.remove(); layer.remove();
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
    const shape=base??(hover?{type:"circle",...hover,radius:context.radius}:null);
    if(shape){
      const defs=svg("defs",{},root);
      const mask=svg("mask",{id:maskId,maskUnits:"userSpaceOnUse",x:shape.x-shape.radius-4,y:shape.y-shape.radius-4,width:shape.radius*2+8,height:shape.radius*2+8},defs);
      drawShape(mask,shape,{fill:"white"}); for(const h of holes)drawShape(mask,h,{fill:"black"});
      drawShape(root,shape,{fill:"#5abc48","fill-opacity":.28,mask:"url(#"+maskId+")"});
      drawShape(root,shape,{fill:"none",stroke:"#b8f994","stroke-width":2,"vector-effect":"non-scaling-stroke"});
      for(const h of holes)drawShape(root,h,{fill:"none",stroke:"#f5f0bc","stroke-width":1.5,"stroke-dasharray":"5 4","vector-effect":"non-scaling-stroke"});
    }
    const ink={fill:"#fff5a6","fill-opacity":.12,stroke:"#fff5a6","stroke-width":2,"vector-effect":"non-scaling-stroke"};
    if(tool==="rect"&&vertices.length&&hover)drawShape(root,rectFrom(vertices[0],hover),ink);
    if(tool==="poly"&&vertices.length){
      svg("polyline",{...ink,points:[...vertices,...(hover?[hover]:[])].map(p=>p.x+","+p.y).join(" ")},root);
      for(const p of vertices)svg("circle",{cx:p.x,cy:p.y,r:4,fill:"#fff5a6"},root);
    }
  }
  function tick(){ if(closed)return; if(canvas.scene?.id!==context.sceneId||canvas.level?.id!==context.levelId){cleanup();return} preview(); frame=requestAnimationFrame(tick); }
  function choose(t){
    if(holes.length>=MAX_HOLES){ui.notifications.warn("Достигнут предел вырезов.");return}
    tool=t;vertices=[];render();
  }
  function addPoly(){
    const s=polygonFrom(vertices);
    if(!validPolygon(s.points,context.bounds)){ui.notifications.warn("Нужно от трёх точек, без пересечения сторон.");return}
    holes.push(s);tool=null;vertices=[];render();
  }
  function back(){
    if(tool){tool=null;vertices=[]}
    else if(stage==="confirm")stage="center";
    else {stage="center";base=null}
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
    heading.textContent="Рост растений • "+(stage==="holes"?"Что оставить свободным?":"Куда поставить зону?");
    copy.textContent=busy?"Сохраняю…":stage==="center"?"Щёлкни по карте, чтобы выбрать центр круга (100 фт).":stage==="confirm"?"Центр выбран. Подтверди его, чтобы перейти к вырезам.":tool==="rect"?(vertices.length?"Щёлкни по противоположному углу.":"Щёлкни по первому углу выреза."):tool==="poly"?"Отметь углы по порядку и нажми «Замкнуть вырез».":"Отметь дороги или участки без зарослей. Вырезов: "+holes.length;
    row.className="mz-actions";panel.append(heading,copy,row);
    const btn=(label,fn,primary=false,disabled=false)=>{
      const b=document.createElement("button");b.type="button";b.textContent=label;b.disabled=busy||disabled;
      if(primary)b.classList.add("mz-primary");b.addEventListener("click",fn);row.append(b);
    };
    if(stage==="confirm"){btn("Подтвердить место",()=>{stage="holes";render()},true);btn("Выбрать заново",back);}
    if(stage==="holes"){
      if(tool==="poly"){btn("Замкнуть вырез",addPoly,true,vertices.length<3);btn("Убрать последнюю точку",()=>{vertices.pop();render()},false,!vertices.length);}
      if(tool)btn("Отменить этот вырез",back);
      else{
        btn("Вырез: прямоугольник",()=>choose("rect"));btn("Вырез: по точкам",()=>choose("poly"));
        btn("Убрать последний вырез",()=>{holes.pop();render()},false,!holes.length);
        btn("Изменить центр",back);
        btn(holes.length?"Готово":"Готово без исключений",save,true);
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
    if(stage==="center"){base={type:"circle",x:p.x,y:p.y,radius:context.radius,gridBased:false};stage="confirm";}
    else if(tool==="rect"){
      if(!vertices.length)vertices=[p];
      else {const rect=rectFrom(vertices[0],p);if(rect.width<1||rect.height<1)return;holes.push(rect);tool=null;vertices=[];}
    } else if(tool==="poly"&&vertices.length<MAX_VERTICES)vertices.push(p);
    render();
  },{capture:true});
  listen(window,"keydown",e=>{if(e.key==="Escape"&&!busy){e.preventDefault();e.stopImmediatePropagation();if(tool)back();else cancel();}},{capture:true});
  render();tick();
}

import {pointOK,zoneAppearance} from "./geometry.mjs";
const ID="magic-zones";
const allowed=new Set(["circle","rectangle","line","ring","cone"]);
export function displayShapes(ctx,{shape,size,depth,angle=0},center){
  if(!pointOK(center,ctx.bounds)||!Number.isFinite(ctx.distancePixels)||ctx.distancePixels<=0||
     !allowed.has(shape)||!Number.isFinite(size)||size<=0||size>100000||!Number.isFinite(angle))return [];
  const d=ctx.distancePixels,x=center.x,y=center.y,side=size*d;
  const circle=(r,hole=false)=>({type:"circle",x,y,radius:r,hole,gridBased:false});
  if(shape==="circle")return [circle(side)];
  if(shape==="cone"){
    const degrees=Number.isFinite(depth)?depth:2*Math.atan(.5)*180/Math.PI;
    if(degrees<=0||degrees>=180)return [];
    const direction=angle*Math.PI/180;
    const u=Math.cos(direction),v=Math.sin(direction),half=side*Math.tan(degrees*Math.PI/360);
    return [{type:"polygon",points:[x,y,x+side*u-half*v,y+side*v+half*u,x+side*u+half*v,y+side*v-half*u],hole:false}];
  }
  if(!Number.isFinite(depth)||depth<=0||depth>100000)return [];
  const other=depth*d;
  if(shape==="ring")return other>=side?[]:[circle(side),circle(side-other,true)];
  const radians=angle*Math.PI/180;
  const halfWidth=side/2, halfLength=other/2;
  const points=[[-halfWidth,-halfLength],[halfWidth,-halfLength],[halfWidth,halfLength],[-halfWidth,halfLength]]
    .flatMap(([u,v])=>[x+u*Math.cos(radians)-v*Math.sin(radians),y+u*Math.sin(radians)+v*Math.cos(radians)]);
  return [{type:"polygon",points,hole:false}];
}

export async function placeManualZone(scene,ctx,preset,edition,shapes){
  if(!game.user?.isGM||preset?.automation!=="manual"||!shapes.length)throw Error("Шаблон размещает мастер.");
  const name=preset.name+(preset.english===preset.name?"":" · "+preset.english);
  const names=new Set(Array.from(scene.regions,r=>r.name));
  let unique=name;
  for(let n=2;names.has(unique);n++)unique=name+" "+n;
  const used=Array.from(scene.regions).filter(r=>r.getFlag(ID,"zone")?.levelId===ctx.levelId).map(r=>String(r.color));
  const [region]=await scene.createEmbeddedDocuments("Region",[{
    name:unique,shapes,levels:[ctx.levelId],...zoneAppearance(CONST.REGION_VISIBILITY,used),
    restriction:{enabled:false},behaviors:[],
    flags:{[ID]:{zone:{type:"active",preset:preset.id,edition,automation:"manual",levelId:ctx.levelId,visual:1}}}
  }]);
  if(!region)throw Error("Foundry не создала шаблон.");
  return region;
}

const CUSTOM_ID="custom-zone", CUSTOM_WALK="Магические зоны: стоимость ходьбы своей зоны";
export const CUSTOM_ZONE_PRESET=CUSTOM_ID;
export function validateCustomZone(ctx,options,center){
  if(typeof options?.name!=="string"||!options.name.trim()||options.name.trim().length>80||
      !/^#[0-9a-f]{6}$/i.test(options.color??"")||
      ![1,2,3,4].includes(options.walk))return null;
  const bottom=options.bottom??null,top=options.top??null;
  if((bottom!==null&&!Number.isFinite(bottom))||(top!==null&&!Number.isFinite(top))||
      bottom!==null&&top!==null&&top<bottom)return null;
  const shapes=displayShapes(ctx,options,center);
  if(!shapes.length)return null;
  const custom={shape:options.shape,size:options.size,depth:options.depth??null,angle:options.angle??0,
    bottom,top,walk:options.walk,center:{x:center.x,y:center.y}};
  return {name:options.name.trim(),color:options.color,shapes,elevation:{bottom,top},custom};
}
function customTerrain(walk){
  return walk===1?[]:[{type:"modifyMovementCost",name:CUSTOM_WALK,system:{difficulties:{walk}}}];
}
export async function saveCustomZone(scene,ctx,options,center,existingId=null){
  if(!game.user?.isGM||!scene)throw Error("Свою зону настраивает мастер.");
  const clean=validateCustomZone(ctx,options,center);
  if(!clean)throw Error("Проверь имя, размер, цвет и диапазон высот.");
  const {name,color,shapes,elevation,custom}=clean;
  const zone={type:"active",preset:CUSTOM_ID,automation:"custom",levelId:ctx.levelId,visual:1,custom};
  const data={name,color,shapes,elevation};
  if(existingId){
    const region=scene.regions.get(existingId), saved=region?.getFlag(ID,"zone");
    if(saved?.type!=="active"||saved.preset!==CUSTOM_ID||saved.levelId!==ctx.levelId)
      throw Error("Эта своя зона уже удалена или находится на другом уровне.");
    const own=Array.from(region.behaviors??[]).find(b=>b.type==="modifyMovementCost"&&b.name===CUSTOM_WALK);
    if(own&&custom.walk===1)await own.delete();
    else if(own)await own.update({"system.difficulties.walk":custom.walk});
    else if(custom.walk!==1)await region.createEmbeddedDocuments("RegionBehavior",customTerrain(custom.walk));
    return await region.update({...data,["flags."+ID+".zone"]:zone})??region;
  }
  const [region]=await scene.createEmbeddedDocuments("Region",[{
    ...zoneAppearance(CONST.REGION_VISIBILITY,[]),...data,levels:[ctx.levelId],restriction:{enabled:false},
    behaviors:customTerrain(custom.walk),flags:{[ID]:{zone}}
  }]);
  if(!region)throw Error("Foundry не создала свою зону.");
  return region;
}

export function customAnchor(shapes,shape){
  const first=shapes?.[0];
  if(first?.type==="circle")return {x:first.x,y:first.y};
  if(first?.type!=="polygon"||first.points.length%2||first.points.length<6)return null;
  const points=first.points;
  if(shape==="cone")return {x:points[0],y:points[1]};
  const sum=points.reduce((s,n,i)=>{s[i%2]+=n;return s;},[0,0]);
  return {x:sum[0]/(points.length/2),y:sum[1]/(points.length/2)};
}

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

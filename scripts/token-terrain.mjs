export const TERRAIN_TYPE="magic-zones.plantTerrain";
export const TERRAIN_NAME="Рост растений: ходьба ×4";

export function terrainModel(Base,fields) {
  return class MagicZonePlantTerrain extends Base {
    static defineSchema() {
      const {ArrayField,StringField}=fields;
      return {...super.defineSchema(),exemptTokens:new ArrayField(new StringField({blank:false}),{initial:[]})};
    }

    _getTerrainEffects(token,segment,options) {
      const id=token?.document?.id??token?.id;
      if(id&&this.exemptTokens?.includes(id))return [];
      return super._getTerrainEffects(token,segment,options);
    }
  };
}

export function registerTokenTerrain() {
  const B=CONFIG.RegionBehavior, base=B?.dataModels?.modifyMovementCost??foundry.data.regionBehaviors.ModifyMovementCostRegionBehaviorType;
  if(!B?.dataModels||typeof base?.prototype?._getTerrainEffects!=="function")return;
  B.dataModels[TERRAIN_TYPE]=terrainModel(base,foundry.data.fields);
  if(B.typeLabels) B.typeLabels[TERRAIN_TYPE]="Магические зоны: стоимость ходьбы";
  if(B.typeIcons) B.typeIcons[TERRAIN_TYPE]="fa-solid fa-seedling";
}

export function tokenTerrainBehavior(region) {
  return Array.from(region.behaviors??[]).find(b=>b.type===TERRAIN_TYPE);
}

export async function applyTokenExclusions(region,ids) {
  const exemptTokens=[...new Set(ids)];
  const all=Array.from(region.behaviors??[]);
  const native=all.find(b=>b.type==="modifyMovementCost"&&b.name===TERRAIN_NAME);
  let custom=tokenTerrainBehavior(region);
  if(!exemptTokens.length&&!custom)return;
  if(!CONFIG.RegionBehavior.dataModels[TERRAIN_TYPE])throw Error("Эта сборка Foundry не поддерживает исключения для отдельных токенов.");
  if(!custom){
    if(!native)throw Error("Не найдено правило движения этой зоны.");
    [custom]=await region.createEmbeddedDocuments("RegionBehavior",[{
      name:TERRAIN_NAME,type:TERRAIN_TYPE,disabled:true,
      system:{difficulties:native.system.toObject().difficulties,exemptTokens}
    }]);
    if(!custom)throw Error("Не удалось создать правило свободного хода.");
  }
  // Switch only this module's old/new behavior. Other terrain on the scene is untouched.
  const enabled=exemptTokens.length>0 || !native;
  const updates=[{_id:custom.id,disabled:!enabled,"system.exemptTokens":exemptTokens}];
  if(native)updates.push({_id:native.id,disabled:enabled});
  await region.updateEmbeddedDocuments("RegionBehavior",updates);
}

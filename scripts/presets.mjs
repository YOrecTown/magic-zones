export const PLANT_GROWTH=Object.freeze({
  id:"plant-growth",name:"Рост растений",english:"Plant Growth",
  group:"Местность",editions:"2014 / 2024",summary:"100 фт / 30 м · ходьба ×4 · свободные проходы"
});
export const GREASE=Object.freeze({
  id:"grease",name:"Скольжение",english:"Grease",group:"Местность",editions:"2014 / 2024",
  summary:"квадрат 10 фт / 3 м · сложная местность · спасброски Ловкости"
});
export const AVAILABLE_PRESETS=Object.freeze([PLANT_GROWTH,GREASE]);

export function findPresets(query="") {
  const filter=query.trim().toLocaleLowerCase("ru");
  return AVAILABLE_PRESETS.filter(p=>[p.name,p.english,p.group].some(text=>text.toLocaleLowerCase("ru").includes(filter)));
}

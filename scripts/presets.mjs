import {BATCH_PRESETS} from "./batch-presets.mjs";

export const PLANT_GROWTH=Object.freeze({
  id:"plant-growth",name:"Рост растений",english:"Plant Growth",
  group:"Местность",editions:"2014 / 2024",summary:"100 фт / 30 м · ходьба ×4 · свободные проходы"
});
export const GREASE=Object.freeze({
  id:"grease",name:"Скольжение",english:"Grease",group:"Местность",editions:"2014 / 2024",
  summary:"квадрат 10 фт / 3 м · сложная местность · спасброски Ловкости"
});
export const ENTANGLE=Object.freeze({id:"entangle",name:"Опутывание",english:"Entangle",group:"Местность",editions:"2014 / 2024",summary:"квадрат 20 фт / 6 м · сложная местность · спасбросок Силы при появлении",ground:true});
export const WEB=Object.freeze({id:"web",name:"Паутина",english:"Web",group:"Местность",editions:"2014 / 2024",summary:"куб 20 фт / 6 м · сложная местность · спасброски Ловкости",ground:true});
export const SPIKE_GROWTH=Object.freeze({id:"spike-growth",name:"Рост шипов",english:"Spike Growth",group:"Местность",editions:"2014 / 2024",summary:"радиус 20 фт / 6 м · замедление автоматическое, урон считает ГМ",ground:true});
export const BONFIRE=Object.freeze({id:"create-bonfire",name:"Сотворение костра",english:"Create Bonfire",group:"Урон и контроль",editions:"2014 · Xanathar / Elemental Evil",summary:"куб 5 фт / 1,5 м · спасброски Ловкости · урон подтверждает ГМ",ground:true});
const tested=[PLANT_GROWTH,GREASE,ENTANGLE,WEB,SPIKE_GROWTH,BONFIRE];
export const AVAILABLE_PRESETS=Object.freeze([...tested,...BATCH_PRESETS.filter(p=>!tested.some(q=>q.id===p.id))]);

export function findPresets(query="") {
  const filter=query.trim().toLocaleLowerCase("ru");
  return AVAILABLE_PRESETS.filter(p=>[p.name,p.english,p.group,p.source??""].some(text=>text.toLocaleLowerCase("ru").includes(filter)));
}

export const presetLabel=p=>p.english?p.name+" ("+p.english+")":p.name;

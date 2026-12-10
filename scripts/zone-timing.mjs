// Rules profiles shared by native Region handlers and unit tests.
const profiles={
  "create-bonfire":{2014:["cast","enter-first","end"]},
  entangle:{2014:["cast"],2024:["cast"]},
  grease:{2014:["cast","enter","end"],2024:["cast","enter","end"]},
  web:{2014:["enter-first","start"],2024:["enter-first","start"]},
  moonbeam:{2014:["enter-first","start"],2024:["cast","enter","end","swept"]},
  "spirit-guardians":{2014:["enter-first","start"],2024:["enter","end","swept"]}
};
const onceEachTurn=new Set(["moonbeam:2024","spirit-guardians:2024"]);
export function checkTrigger({preset,edition,event,firstEntry,alreadyTriggered}) {
  if(!Object.hasOwn(profiles,preset))return false;
  const events=profiles[preset][edition];
  if(!Array.isArray(events))return false;
  if(onceEachTurn.has(preset+":"+edition)&&alreadyTriggered)return false;
  return events.includes(event)||(event==="enter"&&firstEntry===true&&events.includes("enter-first"));
}

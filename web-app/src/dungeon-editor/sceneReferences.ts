import {edgeId} from './taskGraph.ts';
import type { Selection, TemplateContent } from './types.ts';

export function sceneReferences(content: TemplateContent, kind: 'region' | 'entity', id: string): {label:string; selection:Selection}[] {
  const refs: {label:string; selection:Selection}[]=[];
  const region=kind==='region';
  if (region && content.taskGraph?.start?.spawnPointRef===id)
    refs.push({label:'进入副本 · 出生点',selection:{kind:'missionTask',id:'$start'}});
  for(const t of content.taskGraph?.tasks??[]) if(region ? t.region===id || t.target===id : t.entity===id)
    refs.push({label:t.name||t.id,selection:{kind:'missionTask',id:t.id}});
  for(const [task,rule] of Object.entries(content.taskGraph?.rules??{})) {
    if((region ? rule.trigger?.regionRef===id || rule.completion?.regionRef===id : rule.trigger?.entityRef===id) ||
      [...rule.onStart??[],...rule.onComplete??[]].some(a=>(region?a.regionRef:a.entityRef)===id))
      refs.push({label:content.taskGraph!.tasks.find(t=>t.id===task)?.name||task,selection:{kind:'missionTask',id:task}});
  }
  if(region)for(const edge of content.taskGraph?.edges??[])if(edge.route?.condition==='PLAYER_IN_REGION'&&edge.route.reference===id)
    refs.push({label:edge.route.label||edge.route.id,selection:{kind:'missionTask',id:edgeId(edge)}});
  if (region) for(const checkpoint of Object.values(content.checkpoints)) if(checkpoint.pointRef===id)
    refs.push({label:checkpoint.displayName,selection:{kind:'checkpoint',id:checkpoint.id}});
  if(region && content.endless?.rooms.some(room=>room.arenaRef===id||room.pointRef===id))
    refs.push({label:'无尽 · 房间与推进',selection:{kind:'endless',section:'general'}});
  for(const rule of content.endless?.rules||[]) if(rule.rounds.some(round=>round.waves.some(wave=>wave.spawns.some(spawn=>(region?spawn.regionRef:spawn.presetRef)===id))))
    refs.push({label:'无尽 · '+rule.name,selection:{kind:'endless',section:'rule',id:rule.id}});
  return refs;
}

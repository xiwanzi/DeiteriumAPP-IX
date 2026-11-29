import {edgeId} from './taskGraph.ts';
import {sceneEntries} from './sceneOrganization.ts';
import type {Selection, TemplateContent} from './types.ts';

export function selectionExists(content: TemplateContent, selection: Selection): boolean {
  switch (selection.kind) {
    case 'missionTask': return Boolean(content.taskGraph && (selection.id === '$start'||selection.id === '$end'||content.taskGraph.tasks.some(t=>t.id===selection.id)||content.taskGraph.edges.some(e=>edgeId(e)===selection.id)));
    case 'template':
    case 'none':
      return true;
    case 'folder':
      return sceneEntries(content).some(entry => !entry.objectId && entry.key === selection.key);
    case 'region':
      return Boolean(content.regions[selection.id]);
    case 'checkpoint':
      return Boolean(content.checkpoints[selection.id]);
    case 'visual':
      return Boolean(content.visualAssets?.[selection.id]);
    case 'display':
      return Boolean(content.sceneDisplays?.[selection.id]);
    case 'entityPreset':
      return Boolean(content.entityPresets[selection.id]);
    case 'endless':
      return content.orchestrationMode === 'ENDLESS' &&
          (selection.section !== 'rule' || Boolean(content.endless?.rules.some(rule => rule.id === selection.id)));
    default: return false;
  }
}

import type { Problem, Region, Selection, TemplateContent } from '../../types';
export interface InspectorProps {
  fieldRequest?: {tab:string;field:string;serial:number;action?:{phase:string;index:number;serial:number}} | null;
  content: TemplateContent;
  templateId: string;
  displayName: string;
  onRename: (value: string) => void;
  readOnly: boolean;
  selection: Selection;
  issues: Problem[];
  onSelect: (selection: Selection) => void;
  onChange: (mutator: (draft: TemplateContent) => void) => void;
  onDelete: () => void;
  draftRevision: number;
  publishedRevision: number;
  dirty: boolean;
  applicationStatus?: string;
  entityCatalogRevision: string;
  onOpenRevisions: () => void;
  onFocusRegion?: () => void;
  onReplaceRegion?: () => void;
  previewRegion?:Region|null;
  onSoloFolder?:(key:string)=>void;
  soloFolder?:string|null;
  regionVisible?: boolean;
  onRegionVisibility?: (visible: boolean) => void;
}

export type ObjectInspectorProps<K extends Selection['kind']> = Pick<InspectorProps,
  'content' | 'issues' | 'onSelect' | 'onChange' | 'onDelete'> & { selection: Extract<Selection, {kind: K}> };

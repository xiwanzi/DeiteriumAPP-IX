import {useEffect,useState} from 'react';
import {api} from './api';
import {noDialogueLibrary,type DialogueLibrary} from './missionDialogue';

export function useMissionDialogueLibrary(id:string,enabled:boolean) {
  const [request,retry]=useState(0);
  const [state,setState]=useState<{id:string;library:DialogueLibrary;status:string}>({id:'',library:noDialogueLibrary,status:''});
  useEffect(()=>{
    if(!enabled||!id)return;
    const abort=new AbortController();
    setState(old=>({id,library:old.id===id?old.library:noDialogueLibrary,status:'正在读取游戏服对话目录…'}));
    api.dialogueLibrary(id,abort.signal).then(library=>{
      if(!abort.signal.aborted)setState({id,library,status:library.node?'':'游戏服尚未同步对话目录。'});
    }).catch(()=>{if(!abort.signal.aborted)setState({id,library:noDialogueLibrary,status:'游戏服对话目录暂时不可用。'});});
    return ()=>abort.abort();
  },[id,enabled,request]);
  return {library:state.id===id?state.library:noDialogueLibrary,libraryStatus:state.id===id?state.status:'',retryLibrary:()=>retry(n=>n+1)};
}

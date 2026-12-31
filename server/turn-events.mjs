// @ts-check
// One boundary for the story stream only. Keep direct engine callbacks synchronous;
// a restart replaces the visible prefix and may occur more than once per turn.
/**
 * @typedef {(
 *   | {type:'start',fork:boolean,newSession:boolean,api:string|null,by?:string,watch?:boolean,injected:unknown[],templateErrors:unknown[],trimmed:unknown,compacted:{removedChars?:number}|null,reasoningTags?:string[],worldInfo?:unknown,sheet?:unknown}
 *   | {type:'quiet',seconds:number,begun?:boolean}
 *   | {type:'delta',text:string}
 *   | {type:'reasoning',text:string}
 *   | {type:'restart'}
 *   | {type:'retrying',provider?:string,attempt:number,of:number,wait:number}
 *   | {type:'tool',step:number,name:string,args:unknown,said?:string}
 *   | {type:'tool_wait'}
 *   | {type:'tool_done',step:number,ok:boolean,summary:unknown}
 *   | {type:'lookup',op:string,target:string,step:number}
 *   | {type:'continuing',round:number}
 *   | {type:'rescuing',plugin:string,round:number}
 *   | {type:'rate_limit',info:unknown}
 *   | {type:'written'}
 *   | {type:'compacting',used:number,threshold:number,reason:'usage'|'turns',every?:number}
 *   | {type:'compact_request',id:string,nodeId:string,plugin:string}
 *   | {type:'compact_plugin_failed',name:string,message:string}
 *   | {type:'compacted',turns:number,chars:number,by?:string}
 *   | {type:'compact_failed',message:string}
 *   | {type:'page_request',id:string,request:unknown,canUseTools:boolean}
 *   | {type:'filling'}
 *   | {type:'choosing'}
 *   | {type:'done',chat:unknown,nodeId:string,warnings?:{code:string,turnId:string}[],cut?:{stopped:boolean,message:string},perf?:unknown}
 *   | {type:'error',status:number,message:string,contextFull?:boolean}
 * )} TurnEvent
 */

/** @param {(event:TurnEvent)=>void} sink @param {TurnEvent} event */
export function emitTurn(sink, event) {
  sink(event)
}

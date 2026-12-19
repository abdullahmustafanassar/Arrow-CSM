import {randomUUID} from 'node:crypto';

// Server-only adapter. The caller supplies a verified session identity, never a request-body identity.
// Re-check active organization membership inside each write; the statements run atomically with their audit triggers.
const MEMBER=(role)=>"EXISTS (SELECT 1 FROM csm_memberships WHERE tenant_id=:tenant AND principal_id=:actor AND active=1 AND role='"+role+"')";
const OPEN="INSERT INTO csm_tickets(tenant_id,ticket_id,customer_id,request_key,category,subject,body) SELECT :tenant,:id,:actor,:key,:category,:subject,:body WHERE "+MEMBER('customer')+" ON CONFLICT(tenant_id,customer_id,request_key) DO NOTHING";
const REPLAY="SELECT ticket_id,category,subject,body FROM csm_tickets WHERE tenant_id=:tenant AND customer_id=:actor AND request_key=:key AND "+MEMBER('customer');
const CLAIM="UPDATE csm_tickets SET state='claimed',assignee_id=:actor WHERE tenant_id=:tenant AND ticket_id=:id AND state='open' AND "+MEMBER('agent');
const RESOLVE="UPDATE csm_tickets SET state='resolved',resolution=:note WHERE tenant_id=:tenant AND ticket_id=:id AND state='claimed' AND assignee_id=:actor AND "+MEMBER('agent');
const READ="SELECT ticket_id, category,subject,body,state,resolution,assignee_id FROM csm_tickets WHERE tenant_id=:tenant AND ticket_id=:id AND ("+MEMBER('agent')+" OR (customer_id=:actor AND "+MEMBER('customer')+"))";

const PAGE_SIZE=20;
const summary='SELECT ticket_id,category,subject,state,created_at FROM csm_tickets WHERE tenant_id=:tenant AND ';
const afterClause=' AND (created_at,ticket_id)<(:before,:beforeId)';
const listEnd=' ORDER BY created_at DESC,ticket_id DESC LIMIT 21';
const queueSelect={
 customer:summary+'customer_id=:actor AND '+MEMBER('customer'),
 agent:summary+"state='open' AND category=:category AND "+MEMBER('agent'),
 mine:summary+"state='claimed' AND assignee_id=:actor AND category=:category AND "+MEMBER('agent')
};
const categoryAllowed=value=>['billing','technical','general'].includes(value);
const timestamp=value=>typeof value==='string'&&/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(value);
const id=(value)=>typeof value==='string'&&/^[a-zA-Z0-9._:-]{1,100}$/.test(value);
const text=(v,max)=>typeof v==='string'&&v.trim().length<=max?v.trim():'';
const access=(session)=>id(session?.tenantId)&&id(session?.principalId)?{tenant:session.tenantId,actor:session.principalId}:null;

export function ticketStore(db){
 return {
  async list(session,{category,cursor,queue}={}){
   const user=access(session),role=session?.role;
   if(!user||!['agent','customer'].includes(role))return {status:'unavailable'};
   if((role==='agent'&&(!categoryAllowed(category)||(queue!==undefined&&queue!=='mine'))) ||
      (role==='customer'&&(category!==undefined||queue!==undefined)))return {status:'invalid'};
   const selection=queue==='mine'?'mine':role;
   let marker={};
   if(cursor!==undefined){
    if(!cursor||typeof cursor!=='object'||Array.isArray(cursor)||Object.keys(cursor).length!==2||
       !Object.hasOwn(cursor,'createdAt')||!Object.hasOwn(cursor,'ticketId')||!timestamp(cursor.createdAt)||!id(cursor.ticketId))return {status:'invalid'};
    marker={before:cursor.createdAt,beforeId:cursor.ticketId};
   }
   const {rows}=await db.execute({sql:queueSelect[selection]+(cursor?afterClause:'')+listEnd,args:{...user,...(role==='agent'?{category}:{}),...marker},maxRows:PAGE_SIZE+1});
   const tickets=rows.slice(0,PAGE_SIZE);
   const last=tickets.at(-1);
   return {status:'listed',tickets,nextCursor:rows.length>PAGE_SIZE?{createdAt:last.created_at,ticketId:last.ticket_id}:null};
  },
  async submit(session,request){
   const user=access(session);if(!user)return {status:'unavailable'};
   const key=request?.requestKey,category=request?.category,subject=text(request?.subject,100),body=text(request?.body,2000);
   if(!id(key)||!['billing','technical','general'].includes(category)||!subject||!body)return {status:'invalid'};
   const ticketId=randomUUID();
   const changed=await db.execute({sql:OPEN,args:{...user,id:ticketId,key,category,subject,body}});
   if(changed.rowsAffected===1)return {status:'created',ticketId};
   const replay=(await db.execute({sql:REPLAY,args:{...user,key}})).rows[0];
   if(!replay)return {status:'unavailable'};
   if(replay.category!==category||replay.subject!==subject||replay.body!==body)return {status:'conflict'};
   return {status:'existing',ticketId:replay.ticket_id};
  },
  async claim(session,ticketId){
   const user=access(session);if(!user||!id(ticketId))return {status:'unavailable'};
   const r=await db.execute({sql:CLAIM,args:{...user,id:ticketId}});
   return {status:r.rowsAffected===1?'claimed':'unavailable'};
  },
  async resolve(session,ticketId,note){
   const user=access(session);if(!user||!id(ticketId))return {status:'unavailable'};
   const resolution=text(note,1000);if(!resolution)return {status:'invalid'};
   const r=await db.execute({sql:RESOLVE,args:{...user,id:ticketId,note:resolution}});
   return {status:r.rowsAffected===1?'resolved':'unavailable'};
  },
  async read(session,ticketId){
   const user=access(session);if(!user||!id(ticketId))return null;
   return (await db.execute({sql:READ,args:{...user,id:ticketId}})).rows[0]??null;
  }
 };
}

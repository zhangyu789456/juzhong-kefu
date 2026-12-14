#!/usr/bin/env bun
/** v2.4.1 高危修复回归。临时目录跑。 */
import { mkdtempSync, rmSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os"; import { dirname, join } from "node:path"; import { fileURLToPath } from "node:url";
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
let passed=0,failed=0; const check=(n,c,x="")=>{c?(passed++,console.log(`  ✓ ${n}`)):(failed++,console.log(`  ✗ ${n} ${x}`));};
// 静态：postMessage 来源校验 + 登录页无默认密码提示
const app=readFileSync(join(ROOT,"client/src/App.tsx"),"utf8");
check("postMessage 只认本页 iframe", app.includes("f.contentWindow === e.source"));
check("postMessage 只认扩展 iframe", app.includes('iframe[data-juzhong-extension="1"]') && app.includes('data-juzhong-extension="1"'));
check("postMessage 限当前会话", app.includes("d.conversationId === selected"));
check("前端无默认密码提示", !app.includes("defaultPasswordActive"));
const dataDir=mkdtempSync(join(tmpdir(),"juzhong-v241-")); const port=35000+Math.floor(Math.random()*400);
const base=`http://127.0.0.1:${port}`;
const proc=Bun.spawn(["bun",join(ROOT,"server.bundle.mjs")],{cwd:ROOT,env: { ...process.env, INITIAL_ADMIN_PASSWORD: "admin123456", HEALTH_DETAIL_TOKEN: "test-health-token",PORT:String(port),HOST:"127.0.0.1",DATA_DIR:dataDir},stdout:"pipe",stderr:"pipe"});
for(const s of [proc.stdout,proc.stderr]) void (async()=>{const r=s.getReader();for(;;){const{done}=await r.read();if(done)break;}})();
async function action(name,args={}){const r=await fetch(`${base}/actions`,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({action:name,args})});return{status:r.status,body:await r.json().catch(()=>({}))};}
try{
 let health=null; for(let i=0;i<100&&!health;i++){try{const r=await fetch(`${base}/health`, { headers: { "x-health-token": "test-health-token" } });if(r.ok)health=await r.json();}catch{} if(!health)await Bun.sleep(200);}
 check("health 版本与 package.json 一致",health?.version===JSON.parse(readFileSync(join(ROOT,"package.json"),"utf8")).version,JSON.stringify(health));
 const home=await fetch(`${base}/`);
 check("X-Frame-Options SAMEORIGIN",home.headers.get("x-frame-options")==="SAMEORIGIN",home.headers.get("x-frame-options"));
 check("CSP frame-ancestors self",(home.headers.get("content-security-policy")||"").includes("frame-ancestors 'self'"),home.headers.get("content-security-policy"));
 const st=await action("authStatus");
 check("authStatus 不泄露默认口令状态",st.status===200&&!("defaultPasswordActive" in (st.body.data||{})),JSON.stringify(st.body));
 const start=await action("visitorStart",{visitorName:"访客甲"}); const id=start.body.data.id, tok=start.body.data.visitorToken;
 check("visitorStart 签发令牌",!!tok);
 const enum1=await action("getVisitorToken",{conversationId:id,visitorToken:""});
 check("枚举补发被拒 401",enum1.status===401,`status=${enum1.status} ${JSON.stringify(enum1.body)}`);
 const enum2=await action("getVisitorToken",{conversationId:id+999,visitorToken:""});
 check("不存在对话补发被拒",enum2.status!==200||!enum2.body.data?.visitorToken,JSON.stringify(enum2));
 const rot=await action("getVisitorToken",{conversationId:id,visitorToken:tok});
 check("出示原令牌可轮换",rot.status===200&&!!rot.body.data?.visitorToken&&rot.body.data.visitorToken!==tok,JSON.stringify(rot.body));
 const start2=await action("visitorStart",{visitorName:"访客乙"});
 const cross=await action("getConversation",{id:start2.body.data.id,visitorToken:rot.body.data.visitorToken});
 check("跨会话令牌读他人聊天被拒",cross.status!==200||!!cross.body.error,JSON.stringify(cross.body).slice(0,200));
 const bare=await action("getConversation",{id});
 check("无令牌枚举读聊天被拒",bare.status!==200||!!bare.body.error,JSON.stringify(bare.body).slice(0,200));
 const imp=await action("agentSend",{conversationId:id,body:"冒充客服",agentName:"管理员"});
 check("未登录冒充客服发消息被拒",imp.status!==200||!!imp.body.error,JSON.stringify(imp.body).slice(0,200));
 // 登录管理员改密后配支付，测转账先收款
 const login=await action("login",{account:"admin",password:"admin123456"});
 const session=login.body.data?.sessionToken||login.body.data?.token||"";
 check("管理员登录",!!session,JSON.stringify(login.body).slice(0,300));
 if(session){
   const blocked=await action("listConversations",{sessionToken:session});
   check("默认口令未改密时工作台动作被拒",blocked.status!==200||!!blocked.body.error,JSON.stringify(blocked.body).slice(0,200));
   await action("changeAccountPassword",{sessionToken:session,currentPassword:"admin123456",newPassword:"TestPass123!",confirmPassword:"TestPass123!"});
   const pay=await action("savePayConfig",{sessionToken:session,provider:"alipay",merchantId:"test-app-id",apiKey:"test-key"});
   const tr=await action("createChatTransfer",{sessionToken:session,conversationId:id,kind:"redpacket",amount:1,message:"",senderRole:"agent"});
   check("转账建为待付款",tr.body.data?.transfer?.status==="awaiting_payment",JSON.stringify(tr.body).slice(0,300));
   const tid=tr.body.data?.transfer?.id;
   if(tid){
     const claim=await action("claimChatTransfer",{visitorToken:rot.body.data.visitorToken,transferId:tid,claimerRole:"visitor"});
     check("未收款不可领取",claim.status!==200||!!claim.body.error,JSON.stringify(claim.body).slice(0,200));
     const payout=await action("executeTransferPayout",{sessionToken:session,transferId:tid,payeeAccount:"x@example.com"});
     check("未收款不可打款",payout.status!==200||!!payout.body.error,JSON.stringify(payout.body).slice(0,200));
     const conf=await action("confirmChatTransferCollection",{sessionToken:session,transferId:tid,collectionRef:"COLLECT-001"});
     check("确认收款后待领取",conf.body.data?.transfer?.status==="pending",JSON.stringify(conf.body).slice(0,300));
     const claim2=await action("claimChatTransfer",{visitorToken:rot.body.data.visitorToken,transferId:tid,claimerRole:"visitor"});
     check("收款后可领取",claim2.body.data?.transfer?.status==="claimed",JSON.stringify(claim2.body).slice(0,300));
     const claim3=await action("claimChatTransfer",{visitorToken:rot.body.data.visitorToken,transferId:tid,claimerRole:"visitor"});
     check("重复领取被拒不双记账",claim3.status!==200||!!claim3.body.error,JSON.stringify(claim3.body).slice(0,200));
     const conf2=await action("confirmChatTransferCollection",{sessionToken:session,transferId:tid,collectionRef:"COLLECT-002"});
     check("重复确认收款被拒",conf2.status!==200||!!conf2.body.error,JSON.stringify(conf2.body).slice(0,200));
     const tr2=await action("createChatTransfer",{sessionToken:session,conversationId:id,kind:"redpacket",amount:2,message:"",senderRole:"agent"});
     const tid2=tr2.body.data?.transfer?.id;
     const reuse=await action("confirmChatTransferCollection",{sessionToken:session,transferId:tid2,collectionRef:"COLLECT-001"});
     check("同一收款单号确认第二笔被拒",reuse.status!==200||!!reuse.body.error,JSON.stringify(reuse.body).slice(0,200));
     const led=await action("listLedger",{sessionToken:session,refType:"redpacket"});
     const items=(led.body.data?.items||[]).filter(x=>x.refId===tid);
     check("账本双边记账",items.some(x=>x.direction==="in"&&x.status==="completed"&&x.amountCents===100)
       &&items.filter(x=>x.direction==="out").length===1,JSON.stringify(items).slice(0,300));
   }
 }
}finally{proc.kill("SIGTERM");await Promise.race([proc.exited,Bun.sleep(5000)]);try{proc.kill("SIGKILL");}catch{} rmSync(dataDir,{recursive:true,force:true});}
console.log(`v2.4.1: ${passed} passed, ${failed} failed`); process.exit(failed?1:0);

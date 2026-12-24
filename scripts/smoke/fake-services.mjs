import http from "node:http"; import fs from "node:fs";
const log = (l) => fs.appendFileSync("/tmp/fake.log", l + "\n");
http.createServer((req,res)=>{ let b=[]; req.on("data",c=>b.push(c)); req.on("end",()=>{
  const body=Buffer.concat(b).toString("latin1"); const u=req.url;
  // Creem refuses an unknown affiliate code with 400.
  if (u.startsWith("/v1/checkouts") && body.includes('"affiliate_code":"AFFBAD"')) { log(`CREEM checkout refused ${body}`); res.writeHead(400,{"content-type":"application/json"}); return res.end(JSON.stringify({error:"invalid affiliate_code"})); }
  res.writeHead(200,{"content-type":"application/json"});
  if (u.startsWith("/v1/refunds")) { log(`CREEM refund ${body}`); return res.end(JSON.stringify({status: body.includes("txn_fail") ? "failed" : "succeeded"})); }
  if (u.startsWith("/v1/checkouts")) { log(`CREEM checkout ${body}`); return res.end(JSON.stringify({id:"ch_1",checkout_url:"https://creem.test/checkout/ch_1"})); }
  if (u.startsWith("/v1/customers/billing")) { log(`CREEM portal ${body}`); return res.end(JSON.stringify({customer_portal_link:"https://creem.test/portal"})); }
  if (u.includes("/cancel")) { log(`CREEM cancel ${u}`); return res.end(JSON.stringify({id:"sub_1",status:"canceled"})); }
  if (u.includes("/upgrade")) { log(`CREEM upgrade ${u} ${body}`); return res.end(JSON.stringify({id:"sub_1"})); }
  if (u.startsWith("/v1/subscriptions")) { log(`CREEM subscription ${req.method} ${u} ${body}`); return res.end(JSON.stringify({id:"sub_store",items:[{id:"sitem_1",price_id:"pprice_1",units:1}]})); }
  if (u.includes("/messages")) {
    fs.writeFileSync("/tmp/fake-mailgun-last.txt", body);
    // Every message, for scripts that read what was sent (booking.mjs).
    fs.mkdirSync("/tmp/fake-mail", { recursive: true });
    fs.writeFileSync(`/tmp/fake-mail/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.txt`, body);
  }
  log(`MAILGUN ${req.method} ${u} to=${(body.match(/name="to"\r\n\r\n([^\r]+)/)||[])[1]||""} subject=${(body.match(/name="subject"\r\n\r\n([^\r]+)/)||body.match(/^Subject: ([^\r\n]+)/m)||[])[1]||""}${(body.replace(/=\r?\n/g, "").replace(/=3D/g, "=").match(/\/signup\?claim=[A-Za-z0-9_-]+/)||[""])[0]}`);
  if (u.startsWith("/v4/domains")) return res.end(JSON.stringify({domain:{state:req.method==="PUT"||u.includes("mgactive")?"active":"unverified"},sending_dns_records:[{record_type:"CNAME",name:"pdk1._domainkey.acme-test.com",value:"pdk1.x.mgsend.org"}]}));
  res.end(JSON.stringify({id:"<fake@mg>",message:"Queued."}));
});}).listen(9999,()=>console.log("fake services 9999"));

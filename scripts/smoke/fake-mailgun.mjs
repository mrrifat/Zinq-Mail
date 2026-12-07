import http from "node:http"; import fs from "node:fs";
http.createServer((req,res)=>{ let b=[]; req.on("data",c=>b.push(c)); req.on("end",()=>{
  const body=Buffer.concat(b).toString("latin1");
  fs.appendFileSync("/tmp/mailgun.log", `${req.method} ${req.url} ${body.length}b to=${(body.match(/name="to"\r\n\r\n([^\r]+)/)||[])[1]||""} from=${(body.match(/name="from"\r\n\r\n([^\r]+)/)||[])[1]||""}\n`);
  res.writeHead(200,{"content-type":"application/json"});
  if (req.url.startsWith("/v4/domains")) return res.end(JSON.stringify({domain:{state:req.method==="PUT"?"active":"unverified"},sending_dns_records:[{record_type:"CNAME",name:"pdk1._domainkey.acme-test.com",value:"pdk1.x.mgsend.org"}]}));
  res.end(JSON.stringify({id:"<fake@mg>",message:"Queued. Thank you."}));
});}).listen(9999,()=>console.log("fake mailgun on 9999"));

import crypto from "node:crypto"; import net from "node:net"; import fs from "node:fs";
import { signupProof } from "./signup-helper.mjs";
const BASE = "http://localhost:3005";
async function req(cookie, method, path, body) { const r = await fetch(BASE+path,{method,headers:{"content-type":"application/json",origin:BASE,...(cookie?{cookie}:{})},body:body?JSON.stringify(body):undefined}); const set=r.headers.get("set-cookie"); const buf=Buffer.from(await r.arrayBuffer()); let data; try{data=JSON.parse(buf.toString())}catch{data=buf} return {status:r.status,data,cookie:set&&/zinq_session=/.test(set)?set.split(";")[0]:cookie}; }
const d = `eu${Date.now()}.com`;
const s = await req("", "POST", "/api/cloud/signup", { verifiedToken: await signupProof(BASE), orgName: "EU Co", domainName: d, ownerName: "Eva Euro", username: "eva", password: "Eva-pass-1234", planId: "team", dataRegion: "eu" });
const c = s.cookie; const bytes = crypto.randomBytes(1500);
await req(c, "POST", "/api/messages", { to: [`eva@${d}`], subject: "EU att", textBody: "x", attachments: [{ filename: "a.bin", contentType: "application/octet-stream", size: bytes.length, contentBase64: bytes.toString("base64") }] });
await new Promise(r=>setTimeout(r,800));
const inbox = (await req(c, "GET", "/api/messages?folder=inbox")).data.messages; const m = inbox.find(x=>x.subject==="EU att");
const full = (await req(c, "GET", `/api/messages/${m.id}`)).data; const att = (full.message?.attachments||full.attachments)[0];
const dl = await req(c, "GET", `/api/attachments/${att.id}`);
console.log(dl.data.equals?.(bytes) ? "ok  " : "FAIL", "EU org: attachment downloads", dl.status);
// inbound via SMTP stored in EU folder
await new Promise((resolve)=>{ const so=net.connect(2525,"127.0.0.1"); const L=["EHLO t","MAIL FROM:<x@example.org>",`RCPT TO:<eva@${d}>`,"DATA","Subject: EU inbound\r\n\r\nhi\r\n.","QUIT"]; let i=0; so.on("data",(b)=>{const l=b.toString().trim().split("\r\n").pop(); if(/^\d{3} /.test(l)&&i<L.length) so.write(L[i++]+"\r\n");}); so.on("close",resolve); setTimeout(resolve,6000); });
const euDir = new URL("../../data/storage/region-eu/raw", import.meta.url).pathname; const n = fs.existsSync(euDir) ? fs.readdirSync(euDir).length : 0;
console.log(n > 0 ? "ok  " : "FAIL", "EU org: incoming mail stored in EU storage", n, "files");
const inbox2 = (await req(c, "GET", "/api/messages?folder=inbox")).data.messages; const im = inbox2.find(x=>x.subject==="EU inbound");
const body = im ? (await req(c, "GET", `/api/messages/${im.id}`)).data : null;
console.log(im && JSON.stringify(body).includes("hi") ? "ok  " : "FAIL", "EU org: incoming mail readable");

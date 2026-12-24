/** A tiny company login (SAML identity provider) for tests: signs answers the way Okta or Entra do. */
import { execFileSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { SignedXml } from "xml-crypto";

export interface TestIdp {
  key: string;
  cert: string;
}

export function makeIdp(dir: string, name: string): TestIdp {
  const key = path.join(dir, `${name}.key`);
  const cert = path.join(dir, `${name}.crt`);
  execFileSync(
    "openssl",
    ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-keyout", key, "-out", cert, "-days", "30", "-subj", `/CN=${name}`],
    { stdio: "ignore" }
  );
  return { key: fs.readFileSync(key, "utf8"), cert: fs.readFileSync(cert, "utf8") };
}

/** Reads the request id out of the address the browser is sent to. */
export function requestIdFromUrl(url: string): string {
  const packed = new URL(url).searchParams.get("SAMLRequest") || "";
  const xml = zlib.inflateRawSync(Buffer.from(packed, "base64")).toString("utf8");
  return xml.match(/\sID="([^"]+)"/)?.[1] ?? "";
}

export function samlAnswer(
  idp: TestIdp,
  opts: { endpoint: string; requestId: string; email: string; audience?: string; expired?: boolean; responseTo?: string; sign?: boolean }
): string {
  const at = (minutes: number) => new Date(Date.now() + (minutes - (opts.expired ? 60 : 0)) * 60_000).toISOString();
  const inResponseTo = opts.requestId ? ` InResponseTo="${opts.requestId}"` : "";
  const id = `_${crypto.randomBytes(12).toString("hex")}`;
  const assertion =
    `<saml:Assertion xmlns:saml="urn:oasis:names:tc:SAML:2.0:assertion" ID="${id}" Version="2.0" IssueInstant="${at(0)}">` +
    `<saml:Issuer>https://idp.test</saml:Issuer>` +
    `<saml:Subject><saml:NameID Format="urn:oasis:names:tc:SAML:1.1:nameid-format:emailAddress">${opts.email}</saml:NameID>` +
    `<saml:SubjectConfirmation Method="urn:oasis:names:tc:SAML:2.0:cm:bearer"><saml:SubjectConfirmationData${inResponseTo} NotOnOrAfter="${at(5)}" Recipient="${opts.endpoint}"/></saml:SubjectConfirmation></saml:Subject>` +
    `<saml:Conditions NotBefore="${at(-1)}" NotOnOrAfter="${at(5)}"><saml:AudienceRestriction><saml:Audience>${opts.audience ?? opts.endpoint}</saml:Audience></saml:AudienceRestriction></saml:Conditions>` +
    `<saml:AuthnStatement AuthnInstant="${at(0)}"><saml:AuthnContext><saml:AuthnContextClassRef>urn:oasis:names:tc:SAML:2.0:ac:classes:Password</saml:AuthnContextClassRef></saml:AuthnContext></saml:AuthnStatement>` +
    `</saml:Assertion>`;
  const outer = opts.responseTo ?? opts.requestId;
  const response =
    `<samlp:Response xmlns:samlp="urn:oasis:names:tc:SAML:2.0:protocol" ID="_${crypto.randomBytes(12).toString("hex")}" Version="2.0" IssueInstant="${at(0)}" Destination="${opts.endpoint}"${outer ? ` InResponseTo="${outer}"` : ""}>` +
    `<saml:Issuer xmlns:saml="urn:oasis:names:tc:SAML:2.0:assertion">https://idp.test</saml:Issuer>` +
    `<samlp:Status><samlp:StatusCode Value="urn:oasis:names:tc:SAML:2.0:status:Success"/></samlp:Status>${assertion}</samlp:Response>`;
  if (opts.sign === false) return Buffer.from(response).toString("base64");
  const signer = new SignedXml({
    privateKey: idp.key,
    publicCert: idp.cert,
    signatureAlgorithm: "http://www.w3.org/2001/04/xmldsig-more#rsa-sha256",
    canonicalizationAlgorithm: "http://www.w3.org/2001/10/xml-exc-c14n#",
  });
  signer.addReference({
    xpath: `//*[@ID="${id}"]`,
    transforms: ["http://www.w3.org/2000/09/xmldsig#enveloped-signature", "http://www.w3.org/2001/10/xml-exc-c14n#"],
    digestAlgorithm: "http://www.w3.org/2001/04/xmlenc#sha256",
  });
  signer.computeSignature(response, {
    location: { reference: `//*[@ID="${id}"]/*[local-name()="Issuer"]`, action: "after" },
  });
  return Buffer.from(signer.getSignedXml()).toString("base64");
}

import crypto from "node:crypto";
import * as asn1js from "asn1js";
import * as pkijs from "pkijs";
import { loadTlsOptions } from "./tls-files";

const OID_CONTENT_TYPE = "1.2.840.113549.1.9.3";
const OID_MESSAGE_DIGEST = "1.2.840.113549.1.9.4";
const OID_SIGNING_TIME = "1.2.840.113549.1.9.5";

function toArrayBuffer(buf: Buffer): ArrayBuffer {
  return buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) as ArrayBuffer;
}

function importSigningKey(key: crypto.KeyObject): Promise<CryptoKey> {
  const curves: Record<string, string> = { prime256v1: "P-256", secp384r1: "P-384", secp521r1: "P-521" };
  const algorithm =
    key.asymmetricKeyType === "ec"
      ? { name: "ECDSA", namedCurve: curves[key.asymmetricKeyDetails?.namedCurve || ""] }
      : { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" };
  const der = key.export({ type: "pkcs8", format: "der" });
  return globalThis.crypto.subtle.importKey("pkcs8", toArrayBuffer(der), algorithm, false, ["sign"]);
}

/**
 * Signs an Apple setup profile with the server's TLS certificate (CMS signed
 * data, DER, content and chain included), so iPhones show it as Verified.
 *
 * Returns null, and the caller sends the plain profile, when there is no usable
 * certificate or it doesn't cover `mailHost`. That last check matters: the
 * profile endpoint is public and the host can come from request headers, so
 * without it anyone could get our signature on a profile for their own server.
 *
 * The files are read each time, so a renewed certificate is used right away.
 */
export async function signMobileConfig(profile: string, mailHost: string): Promise<Buffer | null> {
  try {
    const tls = loadTlsOptions();
    if (!tls) return null;

    const pems = tls.cert.toString("latin1").match(/-----BEGIN CERTIFICATE-----[\s\S]+?-----END CERTIFICATE-----/g) || [];
    const chain = pems.map((pem) => new crypto.X509Certificate(pem));
    const leaf = chain[0];
    if (!leaf || !leaf.checkHost(mailHost)) return null;

    const now = Date.now();
    if (now < Date.parse(leaf.validFrom) || now > Date.parse(leaf.validTo)) {
      console.error("[Zinq] Setup profile sent unsigned: the TLS certificate is not valid today");
      return null;
    }
    const key = crypto.createPrivateKey(tls.key);
    if (!leaf.checkPrivateKey(key)) {
      console.error("[Zinq] Setup profile sent unsigned: the TLS key doesn't match the certificate");
      return null;
    }

    const certificates = chain.map((c) => pkijs.Certificate.fromBER(toArrayBuffer(c.raw)));
    const content = Buffer.from(profile, "utf8");
    const digest = crypto.createHash("sha256").update(content).digest();
    const encapContentInfo = new pkijs.EncapsulatedContentInfo({ eContentType: pkijs.ContentInfo.DATA });
    // Set after construction: the constructor would split the content into a
    // constructed (BER) string, while Apple expects plain DER like openssl writes.
    // The cast is for a second copy of asn1js's types in node_modules.
    encapContentInfo.eContent = new asn1js.OctetString({
      valueHex: toArrayBuffer(content),
    }) as unknown as typeof encapContentInfo.eContent;
    const signedData = new pkijs.SignedData({
      version: 1,
      encapContentInfo,
      signerInfos: [
        new pkijs.SignerInfo({
          version: 1,
          sid: new pkijs.IssuerAndSerialNumber({
            issuer: certificates[0].issuer,
            serialNumber: certificates[0].serialNumber,
          }),
          signedAttrs: new pkijs.SignedAndUnsignedAttributes({
            type: 0,
            attributes: [
              new pkijs.Attribute({
                type: OID_CONTENT_TYPE,
                values: [new asn1js.ObjectIdentifier({ value: pkijs.ContentInfo.DATA })],
              }),
              new pkijs.Attribute({ type: OID_SIGNING_TIME, values: [new asn1js.UTCTime({ valueDate: new Date(now) })] }),
              new pkijs.Attribute({
                type: OID_MESSAGE_DIGEST,
                values: [new asn1js.OctetString({ valueHex: toArrayBuffer(digest) })],
              }),
            ],
          }),
        }),
      ],
      certificates,
    });
    await signedData.sign(await importSigningKey(key), 0, "SHA-256");

    const contentInfo = new pkijs.ContentInfo({
      contentType: pkijs.ContentInfo.SIGNED_DATA,
      content: signedData.toSchema(true),
    });
    return Buffer.from(contentInfo.toSchema().toBER(false));
  } catch (err) {
    console.error("[Zinq] Setup profile sent unsigned:", err instanceof Error ? err.message : err);
    return null;
  }
}

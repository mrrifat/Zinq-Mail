"use client";

import { useTranslations } from "next-intl";
import { useEffect, useState } from "react";
import QRCode from "qrcode";

/** QR code of an otpauth:// link, for authenticator apps to scan. */
export function TotpQr({ uri, size = 180 }: { uri: string; size?: number }) {
  const t = useTranslations("settings");
  const [src, setSrc] = useState("");
  useEffect(() => {
    let active = true;
    QRCode.toDataURL(uri, { width: size, margin: 1 })
      .then((d) => active && setSrc(d))
      .catch(() => active && setSrc(""));
    return () => {
      active = false;
    };
  }, [uri, size]);
  if (!src) return null;
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={src} alt={t("scanWithYourAuthenticatorApp")} width={size} height={size} className="rounded-lg bg-white p-1" />
  );
}

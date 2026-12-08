import crypto from "node:crypto";

export interface MailClientConfig {
  email: string;
  displayName: string;
  domain: string;
  mailHost: string;
  imapPort: number;
  imapsPort: number;
  smtpPort: number;
  smtpsPort: number;
}

export function escapeXml(str: string): string {
  return (str || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

export function resolveMailClientConfig(opts: {
  email?: string;
  displayName?: string;
  requestHost?: string;
}): MailClientConfig {
  const defaultDomain = process.env.ZINQ_DEFAULT_DOMAIN || "zinq.local";
  const email = (opts.email || `user@${defaultDomain}`).trim().toLowerCase();
  const domain = email.includes("@") ? email.split("@")[1] : defaultDomain;

  let mailHost = process.env.ZINQ_MAIL_HOST || "";
  if (!mailHost && opts.requestHost) {
    const cleanHost = opts.requestHost.split(",")[0].trim().split(":")[0];
    if (cleanHost && cleanHost !== "localhost" && cleanHost !== "127.0.0.1") {
      mailHost = cleanHost.replace(/^(app|webmail)\./i, "mail.");
    }
  }
  if (!mailHost) {
    mailHost = `mail.${domain}`;
  }

  return {
    email,
    displayName: opts.displayName || email.split("@")[0] || "Zinq User",
    domain,
    mailHost,
    imapPort: Number(process.env.IMAP_PORT || 143),
    imapsPort: Number(process.env.IMAPS_PORT || 993),
    smtpPort: Number(process.env.SMTP_SUBMISSION_PORT || 587),
    smtpsPort: Number(process.env.SMTPS_PORT || 465),
  };
}

/**
 * Thunderbird / Evolution / KMail Autoconfig v1.1 XML.
 */
export function buildThunderbirdAutoconfigXml(cfg: MailClientConfig): string {
  const domain = escapeXml(cfg.domain);
  const host = escapeXml(cfg.mailHost);

  return `<?xml version="1.0" encoding="UTF-8"?>
<clientConfig version="1.1">
  <emailProvider id="${domain}">
    <domain>${domain}</domain>
    <displayName>Zinq Mail (${domain})</displayName>
    <displayShortName>Zinq Mail</displayShortName>
    <incomingServer type="imap">
      <hostname>${host}</hostname>
      <port>${cfg.imapsPort}</port>
      <socketType>SSL</socketType>
      <authentication>password-cleartext</authentication>
      <username>%EMAILADDRESS%</username>
    </incomingServer>
    <incomingServer type="imap">
      <hostname>${host}</hostname>
      <port>${cfg.imapPort}</port>
      <socketType>STARTTLS</socketType>
      <authentication>password-cleartext</authentication>
      <username>%EMAILADDRESS%</username>
    </incomingServer>
    <outgoingServer type="smtp">
      <hostname>${host}</hostname>
      <port>${cfg.smtpsPort}</port>
      <socketType>SSL</socketType>
      <authentication>password-cleartext</authentication>
      <username>%EMAILADDRESS%</username>
    </outgoingServer>
    <outgoingServer type="smtp">
      <hostname>${host}</hostname>
      <port>${cfg.smtpPort}</port>
      <socketType>STARTTLS</socketType>
      <authentication>password-cleartext</authentication>
      <username>%EMAILADDRESS%</username>
    </outgoingServer>
  </emailProvider>
</clientConfig>
`;
}

/**
 * Microsoft Outlook Autodiscover POX XML.
 */
export function buildOutlookAutodiscoverXml(cfg: MailClientConfig): string {
  const host = escapeXml(cfg.mailHost);
  const email = escapeXml(cfg.email);
  const displayName = escapeXml(cfg.displayName);

  return `<?xml version="1.0" encoding="utf-8"?>
<Autodiscover xmlns="http://schemas.microsoft.com/exchange/autodiscover/responseschema/2006">
  <Response xmlns="http://schemas.microsoft.com/exchange/autodiscover/outlook/responseschema/2006a">
    <User>
      <DisplayName>${displayName}</DisplayName>
    </User>
    <Account>
      <AccountType>email</AccountType>
      <Action>settings</Action>
      <Protocol>
        <Type>IMAP</Type>
        <Server>${host}</Server>
        <Port>${cfg.imapsPort}</Port>
        <LoginName>${email}</LoginName>
        <DomainRequired>off</DomainRequired>
        <SPA>off</SPA>
        <SSL>on</SSL>
        <AuthRequired>on</AuthRequired>
      </Protocol>
      <Protocol>
        <Type>SMTP</Type>
        <Server>${host}</Server>
        <Port>${cfg.smtpPort}</Port>
        <LoginName>${email}</LoginName>
        <DomainRequired>off</DomainRequired>
        <SPA>off</SPA>
        <Encryption>TLS</Encryption>
        <AuthRequired>on</AuthRequired>
        <UsePOPAuth>on</UsePOPAuth>
        <SMTPLast>off</SMTPLast>
      </Protocol>
    </Account>
  </Response>
</Autodiscover>
`;
}

/**
 * Apple iOS / macOS .mobileconfig profile for Apple Mail.
 */
export function buildAppleMobileConfig(cfg: MailClientConfig): string {
  const email = escapeXml(cfg.email);
  const displayName = escapeXml(cfg.displayName);
  const host = escapeXml(cfg.mailHost);
  const domain = escapeXml(cfg.domain);
  const payloadUuid = crypto.randomUUID().toUpperCase();
  const rootUuid = crypto.randomUUID().toUpperCase();

  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>PayloadContent</key>
  <array>
    <dict>
      <key>EmailAccountDescription</key>
      <string>Zinq Mail (${email})</string>
      <key>EmailAccountName</key>
      <string>${displayName}</string>
      <key>EmailAccountType</key>
      <string>EmailTypeIMAP</string>
      <key>EmailAddress</key>
      <string>${email}</string>
      <key>IncomingMailServerAuthentication</key>
      <string>EmailAuthPassword</string>
      <key>IncomingMailServerHostName</key>
      <string>${host}</string>
      <key>IncomingMailServerPortNumber</key>
      <integer>${cfg.imapsPort}</integer>
      <key>IncomingMailServerUseSSL</key>
      <true/>
      <key>IncomingMailServerUsername</key>
      <string>${email}</string>
      <key>OutgoingMailServerAuthentication</key>
      <string>EmailAuthPassword</string>
      <key>OutgoingMailServerHostName</key>
      <string>${host}</string>
      <key>OutgoingMailServerPortNumber</key>
      <integer>${cfg.smtpPort}</integer>
      <key>OutgoingMailServerUseSSL</key>
      <true/>
      <key>OutgoingMailServerUsername</key>
      <string>${email}</string>
      <key>OutgoingPasswordSameAsIncomingPassword</key>
      <true/>
      <key>PayloadDescription</key>
      <string>Configures Zinq Mail IMAP and SMTP settings</string>
      <key>PayloadDisplayName</key>
      <string>Zinq Mail (${email})</string>
      <key>PayloadIdentifier</key>
      <string>com.zinqmail.${domain}.mail.${payloadUuid}</string>
      <key>PayloadType</key>
      <string>com.apple.mail.managed</string>
      <key>PayloadUUID</key>
      <string>${payloadUuid}</string>
      <key>PayloadVersion</key>
      <integer>1</integer>
      <key>PreventMove</key>
      <false/>
      <key>PreventAppSheet</key>
      <false/>
      <key>SMIMEEnabled</key>
      <false/>
    </dict>
  </array>
  <key>PayloadDescription</key>
  <string>Zinq Mail account configuration for ${email}</string>
  <key>PayloadDisplayName</key>
  <string>Zinq Mail (${email})</string>
  <key>PayloadIdentifier</key>
  <string>com.zinqmail.${domain}.profile.${rootUuid}</string>
  <key>PayloadOrganization</key>
  <string>Zinq Mail</string>
  <key>PayloadRemovalDisallowed</key>
  <false/>
  <key>PayloadType</key>
  <string>Configuration</string>
  <key>PayloadUUID</key>
  <string>${rootUuid}</string>
  <key>PayloadVersion</key>
  <integer>1</integer>
</dict>
</plist>
`;
}

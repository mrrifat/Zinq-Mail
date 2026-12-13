export type LocaleCode = "en" | "zh" | "ar";

export interface TranslationDict {
  dir: "ltr" | "rtl";
  newMessage: string;
  searchMail: string;
  inbox: string;
  starred: string;
  snoozed: string;
  scheduled: string;
  sent: string;
  drafts: string;
  archive: string;
  spam: string;
  trash: string;
  allMail: string;
  contacts: string;
  calendar: string;
  tasks: string;
  dmarcHealth: string;
  platformOps: string;
  settings: string;
  reply: string;
  forward: string;
  delete: string;
  snooze: string;
  remindMe: string;
  aiSummary: string;
  aiCleanup: string;
  priority: string;
  all: string;
  unread: string;
  files: string;
  smartReplies: string;
}

export const TRANSLATIONS: Record<LocaleCode, TranslationDict> = {
  en: {
    dir: "ltr",
    newMessage: "New message",
    searchMail: "Search mail (supports from:, has:attachment, after:YYYY-MM-DD)",
    inbox: "Inbox",
    starred: "Starred",
    snoozed: "Snoozed",
    scheduled: "Scheduled",
    sent: "Sent",
    drafts: "Drafts",
    archive: "Archive",
    spam: "Spam",
    trash: "Trash",
    allMail: "All Mail",
    contacts: "Contacts",
    calendar: "Calendar",
    tasks: "Tasks",
    dmarcHealth: "DMARC & IP Health",
    platformOps: "Platform Ops",
    settings: "Settings",
    reply: "Reply",
    forward: "Forward",
    delete: "Delete",
    snooze: "Snooze",
    remindMe: "Remind me",
    aiSummary: "AI Inbox Summary",
    aiCleanup: "Unsubscribe & Cleanup",
    priority: "Priority",
    all: "All",
    unread: "Unread",
    files: "Files",
    smartReplies: "Quick reply",
  },
  zh: {
    dir: "ltr",
    newMessage: "写邮件",
    searchMail: "搜索邮件（支持 from:、has:attachment、after:YYYY-MM-DD）",
    inbox: "收件箱",
    starred: "已加星标",
    snoozed: "已延后",
    scheduled: "定时发送",
    sent: "已发送",
    drafts: "草稿箱",
    archive: "已归档",
    spam: "垃圾邮件",
    trash: "已删除",
    allMail: "所有邮件",
    contacts: "通讯录",
    calendar: "日历",
    tasks: "任务",
    dmarcHealth: "DMARC 与 IP 信誉",
    platformOps: "平台运维",
    settings: "设置",
    reply: "回复",
    forward: "转发",
    delete: "删除",
    snooze: "延后处理",
    remindMe: "设置提醒",
    aiSummary: "AI 收件箱摘要",
    aiCleanup: "退订与清理",
    priority: "重要优先",
    all: "全部",
    unread: "未读",
    files: "附件",
    smartReplies: "智能回复",
  },
  ar: {
    dir: "rtl",
    newMessage: "رسالة جديدة",
    searchMail: "ابحث في البريد (يدعم from: و has:attachment و after:YYYY-MM-DD)",
    inbox: "البريد الوارد",
    starred: "المميزة بنجمة",
    snoozed: "المؤجلة",
    scheduled: "المجدولة",
    sent: "المرسلة",
    drafts: "المسودات",
    archive: "الأرشيف",
    spam: "الرسائل غير المرغوب فيها",
    trash: "المهملات",
    allMail: "كل البريد",
    contacts: "جهات الاتصال",
    calendar: "التقويم",
    tasks: "المهام",
    dmarcHealth: "تقارير DMARC وسمعة IP",
    platformOps: "عمليات المنصة",
    settings: "الإعدادات",
    reply: "رد",
    forward: "إعادة توجيه",
    delete: "حذف",
    snooze: "تأجيل",
    remindMe: "تذكير",
    aiSummary: "ملخص البريد بالذكاء الاصطناعي",
    aiCleanup: "إلغاء الاشتراك والتنظيف",
    priority: "الأولوية",
    all: "الكل",
    unread: "غير مقروء",
    files: "المرفقات",
    smartReplies: "ردود ذكية",
  },
};

export function getTranslations(lang?: string): TranslationDict {
  if (lang === "zh" || lang === "ar") return TRANSLATIONS[lang];
  return TRANSLATIONS.en;
}

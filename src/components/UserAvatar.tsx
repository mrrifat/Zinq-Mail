"use client";

import { createContext, useState } from "react";
import { getAvatarColor, getInitials } from "@/lib/avatar";

/** The signed-in person's own look, so mail they sent shows their photo or colour. */
export const OwnAvatarContext = createContext<{ email: string; color: string; photoUrl: string } | null>(null);

/** Round picture of a mailbox owner: their photo, or initials on the colour they chose in Settings. */
export function UserAvatar({
  name,
  email,
  color,
  photoUrl,
  className = "",
}: {
  name?: string | null;
  email: string;
  color?: string | null;
  photoUrl?: string | null;
  className?: string;
}) {
  const [failedUrl, setFailedUrl] = useState("");
  return (
    <span
      style={{ backgroundColor: getAvatarColor(color, email) }}
      className={`flex shrink-0 select-none items-center justify-center overflow-hidden rounded-full font-semibold text-white ${className}`}
      aria-hidden="true"
    >
      {photoUrl && photoUrl !== failedUrl ? (
        /* eslint-disable-next-line @next/next/no-img-element */
        <img src={photoUrl} alt="" className="h-full w-full object-cover" onError={() => setFailedUrl(photoUrl)} />
      ) : (
        getInitials(name, email)
      )}
    </span>
  );
}

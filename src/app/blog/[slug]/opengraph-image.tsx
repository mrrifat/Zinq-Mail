import { ImageResponse } from "next/og";
import { getPost, getTag } from "@/lib/blog";

export const alt = "Zinq Mail blog";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

// Link-preview card for each post: ink background, copper accents (brand guide).
export default async function Image({ params }: { params: Promise<{ slug: string }> }) {
  const post = getPost((await params).slug);
  const title = post?.title ?? "Zinq Mail blog";
  const label = post ? (getTag(post.tag)?.label ?? "Blog") : "Blog";
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", justifyContent: "space-between", background: "#11151B", padding: 72, color: "#F7F8F4" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 18 }}>
          <div style={{ width: 64, height: 64, borderRadius: 16, background: "#E8693A", color: "#11151B", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 44, fontWeight: 700 }}>q</div>
          <div style={{ display: "flex", fontSize: 34, fontWeight: 700 }}>
            <span>zin</span><span style={{ color: "#E8693A" }}>q</span><span>&nbsp;mail</span>
          </div>
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 24 }}>
          <div style={{ display: "flex", fontSize: 26, color: "#E8693A", textTransform: "uppercase", letterSpacing: 2 }}>{label}</div>
          <div style={{ display: "flex", fontSize: title.length > 60 ? 56 : 66, fontWeight: 700, lineHeight: 1.12 }}>{title}</div>
        </div>
        <div style={{ display: "flex", fontSize: 26, color: "#9AA3AE" }}>zinqmail.com/blog</div>
      </div>
    ),
    size,
  );
}

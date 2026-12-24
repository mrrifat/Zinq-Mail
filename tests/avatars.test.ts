import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { SenderAvatar } from "../src/components/SenderAvatar";
import { OwnAvatarContext, UserAvatar } from "../src/components/UserAvatar";

process.env.ZINQ_DB_PATH = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "zinq-avatars-")), "zinq.db");

const PLUM = "#6B4E71";
const PHOTO = "data:image/png;base64,iVBORw0KGgo=";

test("a mailbox avatar uses the chosen colour, and the photo when there is one", () => {
  const plain = renderToStaticMarkup(createElement(UserAvatar, { name: "Rokon", email: "a@example.com", color: PLUM }));
  assert.match(plain, /background-color:#6B4E71/);
  assert.match(plain, />RO</);
  const photo = renderToStaticMarkup(createElement(UserAvatar, { name: "Rokon", email: "a@example.com", color: PLUM, photoUrl: PHOTO }));
  assert.match(photo, /<img src="data:image\/png/);
  assert.doesNotMatch(photo, />RO</);
});

test("my own mail carries my look, but a forged copy of my address never does", () => {
  const own = { email: "me@gmail.com", color: PLUM, photoUrl: PHOTO };
  const render = (email: string, verified: boolean) =>
    renderToStaticMarkup(
      createElement(OwnAvatarContext.Provider, { value: own }, createElement(SenderAvatar, { name: "Me", email, verified }))
    );
  assert.match(render("Me@gmail.com", true), /data:image\/png/);
  assert.doesNotMatch(render("me@gmail.com", false), /<img/);
  assert.doesNotMatch(render("other@gmail.com", true), /<img/);
});

test("photo addresses exist only for people with a photo and change with a new upload", async () => {
  const { getDb } = await import("../src/lib/db");
  const { getUserAvatarUrls, setUserAvatar, userAvatarUrl } = await import("../src/lib/branding");
  const db = getDb();
  setUserAvatar(db, "u1", PHOTO);
  setUserAvatar(db, "u2", "");
  const urls = getUserAvatarUrls(db, ["u1", "u2", "u3"]);
  assert.deepEqual([...urls.keys()], ["u1"]);
  assert.match(urls.get("u1")!, /^\/api\/avatar\/user\?id=u1&v=/);
  assert.notEqual(userAvatarUrl("u1", "a"), userAvatarUrl("u1", "b"));
});

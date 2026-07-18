import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";

const COOKIE_NAME = "ka_session";
const SESSION_DAYS = 30;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function sendJson(response, status, body, headers = {}) {
  response.statusCode = status;
  response.setHeader("Content-Type", "application/json; charset=utf-8");
  Object.entries(headers).forEach(([key, value]) => response.setHeader(key, value));
  response.end(JSON.stringify(body));
}

function readJsonBody(request) {
  return new Promise((resolve, reject) => {
    let raw = "";
    request.on("data", (chunk) => {
      raw += chunk;
      if (raw.length > 5_000_000) reject(new Error("请求内容过大"));
    });
    request.on("end", () => {
      try {
        resolve(raw ? JSON.parse(raw) : {});
      } catch {
        reject(new Error("请求不是有效 JSON"));
      }
    });
    request.on("error", reject);
  });
}

function parseCookies(header = "") {
  return Object.fromEntries(header.split(";").map((part) => {
    const [rawKey, ...rawValue] = part.trim().split("=");
    return [rawKey, decodeURIComponent(rawValue.join("=") || "")];
  }).filter(([key]) => key));
}

function hashToken(token) {
  return crypto.createHash("sha256").update(token).digest("hex");
}

function randomId(prefix) {
  return `${prefix}_${crypto.randomBytes(16).toString("hex")}`;
}

function normalizeEmail(email = "") {
  return String(email).trim().toLocaleLowerCase();
}

function userDto(user) {
  return {
    id: user.id,
    email: user.email,
    name: user.name || user.email,
    createdAt: user.createdAt,
  };
}

async function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString("hex");
  const hash = await new Promise((resolve, reject) => {
    crypto.scrypt(password, salt, 64, { N: 16_384, r: 8, p: 1 }, (error, derivedKey) => {
      if (error) reject(error);
      else resolve(derivedKey.toString("hex"));
    });
  });
  return `${salt}:${hash}`;
}

async function verifyPassword(password, storedHash = "") {
  const [salt, expected] = storedHash.split(":");
  if (!salt || !expected) return false;
  const actual = await new Promise((resolve, reject) => {
    crypto.scrypt(password, salt, 64, { N: 16_384, r: 8, p: 1 }, (error, derivedKey) => {
      if (error) reject(error);
      else resolve(derivedKey);
    });
  });
  return crypto.timingSafeEqual(Buffer.from(expected, "hex"), actual);
}

function cookieHeader(token, secure) {
  const maxAge = SESSION_DAYS * 24 * 60 * 60;
  return `${COOKIE_NAME}=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure ? "; Secure" : ""}`;
}

function clearCookieHeader(secure) {
  return `${COOKIE_NAME}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secure ? "; Secure" : ""}`;
}

function normalizeBasePath(value = "/") {
  const raw = String(value || "/").trim();
  if (!raw || raw === "/") return "/";
  return `/${raw.replace(/^\/+|\/+$/g, "")}/`;
}

function pathnameWithoutBase(pathname, basePath) {
  if (basePath === "/") return pathname;
  const prefix = basePath.replace(/\/$/, "");
  if (pathname === prefix) return "/";
  if (pathname.startsWith(`${prefix}/`)) return pathname.slice(prefix.length) || "/";
  return pathname;
}

function emptyDb() {
  return {
    schemaVersion: 1,
    users: [],
    sessions: [],
    atlases: [],
    shares: [],
  };
}

function publicAtlas(atlas) {
  const clone = { ...atlas.data };
  clone.ownerId = atlas.ownerId;
  clone.serverId = atlas.id;
  clone.updatedAt = atlas.updatedAt || clone.updatedAt;
  return clone;
}

function publicShare(share) {
  const atlas = { ...share.data };
  delete atlas.ownerId;
  delete atlas.serverId;
  atlas.notes = {};
  atlas.saved = false;
  atlas.readonly = true;
  atlas.shareId = share.id;
  atlas.syncStatus = "public-share";
  atlas.updatedAt = share.updatedAt || atlas.updatedAt;
  return {
    id: share.id,
    atlasId: share.atlasId,
    title: share.title,
    createdAt: share.createdAt,
    updatedAt: share.updatedAt,
    atlas,
  };
}

function shareUrlForRequest(request, basePath, shareId) {
  const host = request.headers["x-forwarded-host"] || request.headers.host || "localhost";
  const proto = request.headers["x-forwarded-proto"] || "http";
  const prefix = basePath === "/" ? "" : basePath.replace(/\/$/, "");
  return `${proto}://${host}${prefix}/share/${encodeURIComponent(shareId)}`;
}

function sanitizeAtlasForStorage(rawAtlas, ownerId) {
  const now = new Date().toISOString();
  if (!rawAtlas || typeof rawAtlas !== "object") throw new Error("图谱格式不正确");
  if (!rawAtlas.id || typeof rawAtlas.id !== "string") throw new Error("图谱缺少 id");
  if (!rawAtlas.rootId || !rawAtlas.nodes || typeof rawAtlas.nodes !== "object") throw new Error("图谱缺少必要结构");
  return {
    ...rawAtlas,
    ownerId,
    syncStatus: "account-saved",
    updatedAt: now,
  };
}

function sanitizeAtlasForShare(rawAtlas) {
  if (!rawAtlas || typeof rawAtlas !== "object") throw new Error("图谱格式不正确");
  if (!rawAtlas.id || typeof rawAtlas.id !== "string") throw new Error("图谱缺少 id");
  if (!rawAtlas.rootId || !rawAtlas.nodes || typeof rawAtlas.nodes !== "object") throw new Error("图谱缺少必要结构");
  const clone = JSON.parse(JSON.stringify(rawAtlas));
  delete clone.ownerId;
  delete clone.serverId;
  clone.notes = {};
  clone.saved = false;
  clone.readonly = true;
  clone.syncStatus = "public-share";
  clone.updatedAt = new Date().toISOString();
  return clone;
}

export function createAccountApi(env = {}, options = {}) {
  const dataDir = env.ACCOUNT_DATA_DIR || path.join(process.cwd(), ".data");
  const dbPath = path.join(dataDir, "knowledge-atlas-db.json");
  const secureCookie = env.ACCOUNT_COOKIE_SECURE === "true" || (env.NODE_ENV === "production" && env.ACCOUNT_COOKIE_SECURE !== "false");
  const basePath = normalizeBasePath(options.basePath || "/");
  let writeQueue = Promise.resolve();

  async function loadDb() {
    try {
      const raw = await fs.readFile(dbPath, "utf8");
      return { ...emptyDb(), ...JSON.parse(raw) };
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
      return emptyDb();
    }
  }

  async function saveDb(db) {
    await fs.mkdir(dataDir, { recursive: true });
    const tempPath = `${dbPath}.${process.pid}.tmp`;
    await fs.writeFile(tempPath, `${JSON.stringify(db, null, 2)}\n`, "utf8");
    await fs.rename(tempPath, dbPath);
  }

  async function updateDb(mutator) {
    const run = writeQueue.then(async () => {
      const db = await loadDb();
      const result = await mutator(db);
      await saveDb(db);
      return result;
    });
    writeQueue = run.catch(() => {});
    return run;
  }

  async function currentUser(request) {
    const cookies = parseCookies(request.headers.cookie || "");
    const token = cookies[COOKIE_NAME];
    if (!token) return null;
    const db = await loadDb();
    const now = Date.now();
    const session = db.sessions.find((item) => item.tokenHash === hashToken(token) && Date.parse(item.expiresAt) > now);
    if (!session) return null;
    const user = db.users.find((item) => item.id === session.userId);
    return user ? userDto(user) : null;
  }

  async function requireUser(request, response) {
    const user = await currentUser(request);
    if (!user) {
      sendJson(response, 401, { error: "请先登录" });
      return null;
    }
    return user;
  }

  async function createSession(db, userId) {
    const token = crypto.randomBytes(32).toString("base64url");
    const now = new Date();
    const expiresAt = new Date(now.getTime() + SESSION_DAYS * 24 * 60 * 60 * 1000).toISOString();
    db.sessions = db.sessions.filter((item) => Date.parse(item.expiresAt) > Date.now() && item.userId !== userId);
    db.sessions.push({
      id: randomId("sess"),
      userId,
      tokenHash: hashToken(token),
      createdAt: now.toISOString(),
      expiresAt,
    });
    return token;
  }

  async function handleRegister(request, response) {
    const body = await readJsonBody(request);
    const email = normalizeEmail(body.email);
    const password = String(body.password || "");
    const name = String(body.name || "").trim().slice(0, 60);
    if (!EMAIL_PATTERN.test(email)) {
      sendJson(response, 400, { error: "请输入有效邮箱" });
      return;
    }
    if (password.length < 8) {
      sendJson(response, 400, { error: "密码至少 8 位" });
      return;
    }

    const result = await updateDb(async (db) => {
      if (db.users.some((user) => user.email === email)) return { error: "这个邮箱已经注册" };
      const now = new Date().toISOString();
      const user = {
        id: randomId("user"),
        email,
        name: name || email,
        passwordHash: await hashPassword(password),
        createdAt: now,
        updatedAt: now,
      };
      db.users.push(user);
      const token = await createSession(db, user.id);
      return { user: userDto(user), token };
    });

    if (result.error) {
      sendJson(response, 409, { error: result.error });
      return;
    }
    sendJson(response, 200, { user: result.user }, { "Set-Cookie": cookieHeader(result.token, secureCookie) });
  }

  async function handleLogin(request, response) {
    const body = await readJsonBody(request);
    const email = normalizeEmail(body.email);
    const password = String(body.password || "");
    const result = await updateDb(async (db) => {
      const user = db.users.find((item) => item.email === email);
      if (!user || !(await verifyPassword(password, user.passwordHash))) return { error: "邮箱或密码不正确" };
      user.updatedAt = new Date().toISOString();
      const token = await createSession(db, user.id);
      return { user: userDto(user), token };
    });
    if (result.error) {
      sendJson(response, 401, { error: result.error });
      return;
    }
    sendJson(response, 200, { user: result.user }, { "Set-Cookie": cookieHeader(result.token, secureCookie) });
  }

  async function handleLogout(request, response) {
    const cookies = parseCookies(request.headers.cookie || "");
    const token = cookies[COOKIE_NAME];
    if (token) {
      await updateDb(async (db) => {
        db.sessions = db.sessions.filter((item) => item.tokenHash !== hashToken(token));
      });
    }
    sendJson(response, 200, { ok: true }, { "Set-Cookie": clearCookieHeader(secureCookie) });
  }

  async function listAtlases(request, response) {
    const user = await requireUser(request, response);
    if (!user) return;
    const db = await loadDb();
    const atlases = db.atlases
      .filter((atlas) => atlas.ownerId === user.id && atlas.saved !== false)
      .sort((left, right) => String(right.updatedAt).localeCompare(String(left.updatedAt)))
      .map(publicAtlas);
    sendJson(response, 200, { atlases });
  }

  async function upsertAtlas(request, response, atlasId) {
    const user = await requireUser(request, response);
    if (!user) return;
    const body = await readJsonBody(request);
    const rawAtlas = body.atlas || body;
    if (!rawAtlas.saved) {
      sendJson(response, 400, { error: "只有用户明确保存的图谱才会写入账号空间" });
      return;
    }
    if (rawAtlas.id !== atlasId) {
      sendJson(response, 400, { error: "图谱 id 与路径不一致" });
      return;
    }
    try {
      const result = await updateDb(async (db) => {
        const now = new Date().toISOString();
        const atlas = sanitizeAtlasForStorage(rawAtlas, user.id);
        const index = db.atlases.findIndex((item) => item.id === atlas.id && item.ownerId === user.id);
        const record = {
          id: atlas.id,
          ownerId: user.id,
          title: atlas.title || atlas.query || "未命名图谱",
          saved: Boolean(atlas.saved),
          createdAt: index >= 0 ? db.atlases[index].createdAt : (atlas.createdAt || now),
          updatedAt: now,
          data: atlas,
        };
        if (index >= 0) db.atlases[index] = record;
        else db.atlases.push(record);
        return publicAtlas(record);
      });
      sendJson(response, 200, { atlas: result });
    } catch (error) {
      sendJson(response, 400, { error: error.message || "图谱保存失败" });
    }
  }

  async function deleteAtlas(request, response, atlasId) {
    const user = await requireUser(request, response);
    if (!user) return;
    await updateDb(async (db) => {
      db.atlases = db.atlases.filter((atlas) => !(atlas.ownerId === user.id && atlas.id === atlasId));
    });
    sendJson(response, 200, { ok: true });
  }

  async function createShare(request, response) {
    const user = await requireUser(request, response);
    if (!user) return;
    const body = await readJsonBody(request);
    const rawAtlas = body.atlas || body;
    try {
      const result = await updateDb(async (db) => {
        db.shares ||= [];
        const now = new Date().toISOString();
        const snapshot = sanitizeAtlasForShare(rawAtlas);
        const index = db.shares.findIndex((share) => share.ownerId === user.id && share.atlasId === snapshot.id);
        const record = {
          id: index >= 0 ? db.shares[index].id : randomId("share"),
          ownerId: user.id,
          atlasId: snapshot.id,
          title: snapshot.title || snapshot.query || "未命名图谱",
          createdAt: index >= 0 ? db.shares[index].createdAt : now,
          updatedAt: now,
          data: snapshot,
        };
        if (index >= 0) db.shares[index] = record;
        else db.shares.push(record);
        return publicShare(record);
      });
      sendJson(response, 200, { share: { ...result, url: shareUrlForRequest(request, basePath, result.id) } });
    } catch (error) {
      sendJson(response, 400, { error: error.message || "分享创建失败" });
    }
  }

  async function getShare(request, response, shareId) {
    const db = await loadDb();
    const share = (db.shares || []).find((item) => item.id === shareId);
    if (!share) {
      sendJson(response, 404, { error: "分享链接不存在或已失效" });
      return;
    }
    sendJson(response, 200, { share: { ...publicShare(share), url: shareUrlForRequest(request, basePath, share.id) } });
  }

  return async function accountApiMiddleware(request, response, next) {
    const url = new URL(request.url || "/", "http://localhost");
    const pathname = pathnameWithoutBase(decodeURIComponent(url.pathname), basePath);
    try {
      if (request.method === "POST" && pathname === "/api/auth/register") return await handleRegister(request, response);
      if (request.method === "POST" && pathname === "/api/auth/login") return await handleLogin(request, response);
      if (request.method === "POST" && pathname === "/api/auth/logout") return await handleLogout(request, response);
      if (request.method === "GET" && pathname === "/api/auth/me") return sendJson(response, 200, { user: await currentUser(request) });
      if (request.method === "GET" && pathname === "/api/atlases") return await listAtlases(request, response);
      if (request.method === "POST" && pathname === "/api/shares") return await createShare(request, response);
      const shareMatch = pathname.match(/^\/api\/shares\/([^/]+)$/);
      if (shareMatch && request.method === "GET") return await getShare(request, response, shareMatch[1]);
      const atlasMatch = pathname.match(/^\/api\/atlases\/([^/]+)$/);
      if (atlasMatch && request.method === "PUT") return await upsertAtlas(request, response, atlasMatch[1]);
      if (atlasMatch && request.method === "DELETE") return await deleteAtlas(request, response, atlasMatch[1]);
      return next();
    } catch (error) {
      sendJson(response, 500, { error: error.message || "账号服务异常" });
    }
  };
}

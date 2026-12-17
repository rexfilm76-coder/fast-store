
const COOKIE = "fast_store_session";
const SESSION_DURATION = 8 * 60 * 60;

function json(data, status = 200, headers = {}) {
  return Response.json(data, {
    status,
    headers: {
      "Cache-Control": "no-store",
      ...headers
    }
  });
}

async function hash(value) {
  const data = new TextEncoder().encode(value);
  const result = await crypto.subtle.digest("SHA-256", data);
  return [...new Uint8Array(result)]
    .map(x => x.toString(16).padStart(2, "0"))
    .join("");
}

function getCookie(request) {
  const cookies = request.headers.get("Cookie") || "";
  const item = cookies.split(";")
    .map(x => x.trim())
    .find(x => x.startsWith(COOKIE + "="));
  return item ? item.slice(COOKIE.length + 1) : "";
}

function response(data, status = 200, cookie = "") {
  return json(data, status, cookie ? {
    "Set-Cookie": cookie
  } : {});
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const path = url.pathname;
    const method = request.method;

    try {
      if (path === "/api/health") {
        return json({
          status: "online",
          database: !!env.DB,
          version: "1.0.0"
        });
      }

      if (path === "/api/login" && method === "POST") {
        const body = await request.json();

        if (!env.ADMIN_PASSWORD || !env.SESSION_SECRET) {
          return json({ error: "Konfigurasi keamanan belum lengkap" }, 500);
        }

        if (typeof body.password !== "string" ||
            body.password !== env.ADMIN_PASSWORD) {
          return json({ error: "Password salah" }, 401);
        }

        const token = crypto.randomUUID() +
          crypto.randomUUID();

        const tokenHash = await hash(token + env.SESSION_SECRET);
        const expires = Math.floor(Date.now() / 1000) +
          SESSION_DURATION;

        await env.DB.prepare(
          "INSERT INTO sessions (token_hash, expires_at) VALUES (?, ?)"
        ).bind(tokenHash, expires).run();

        return response({
          success: true,
          message: "Login berhasil"
        }, 200,
        `${COOKIE}=${token}; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=${SESSION_DURATION}`);
      }

      if (path === "/api/logout" && method === "POST") {
        const token = getCookie(request);

        if (token && env.SESSION_SECRET) {
          const tokenHash = await hash(token + env.SESSION_SECRET);
          await env.DB.prepare(
            "DELETE FROM sessions WHERE token_hash = ?"
          ).bind(tokenHash).run();
        }

        return response({ success: true }, 200,
          `${COOKIE}=; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=0`);
      }

      const token = getCookie(request);
      let authenticated = false;

      if (token && env.SESSION_SECRET) {
        const tokenHash = await hash(token + env.SESSION_SECRET);
        const session = await env.DB.prepare(
          "SELECT expires_at FROM sessions WHERE token_hash = ?"
        ).bind(tokenHash).first();

        if (session && session.expires_at > Math.floor(Date.now() / 1000)) {
          authenticated = true;
        } else if (session) {
          await env.DB.prepare(
            "DELETE FROM sessions WHERE token_hash = ?"
          ).bind(tokenHash).run();
        }
      }

      if (path === "/api/me") {
        return json({ authenticated });
      }

      if (path === "/api/products" && method === "GET") {
        const result = await env.DB.prepare(
          "SELECT * FROM products WHERE status = 'active' ORDER BY id DESC"
        ).all();

        return json(result.results);
      }

      if (path.startsWith("/api/admin/")) {
        if (!authenticated) {
          return json({ error: "Akses ditolak. Silakan login." }, 401);
        }

        if (path === "/api/admin/products" && method === "POST") {
          const body = await request.json();

          if (!body.name || !Number.isFinite(Number(body.price))) {
            return json({ error: "Nama dan harga wajib diisi" }, 400);
          }

          const result = await env.DB.prepare(
            "INSERT INTO products (name, description, price, image, stock) VALUES (?, ?, ?, ?, ?)"
          ).bind(
            body.name,
            body.description || "",
            Number(body.price),
            body.image || "",
            Math.max(0, Number(body.stock) || 0)
          ).run();

          return json({
            success: true,
            id: result.meta.last_row_id
          }, 201);
        }

        return json({ error: "Endpoint admin belum tersedia" }, 404);
      }

      if (path.startsWith("/api/")) {
        return json({ error: "API tidak ditemukan" }, 404);
      }

      return env.ASSETS.fetch(request);

    } catch (error) {
      return json({
        error: "Terjadi kesalahan server"
      }, 500);
    }
  }
};

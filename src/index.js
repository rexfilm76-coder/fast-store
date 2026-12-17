
export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const cors = {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type"
    };

    const json = (data, status = 200) =>
      Response.json(data, { status, headers: cors });

    if (request.method === "OPTIONS") {
      return new Response(null, { headers: cors });
    }

    try {
      if (url.pathname === "/api/health") {
        return json({
          status: "online",
          database: Boolean(env.DB)
        });
      }

      if (url.pathname === "/api/products" &&
          request.method === "GET") {
        const result = await env.DB.prepare(
          "SELECT * FROM products WHERE status = 'active' ORDER BY id DESC"
        ).all();

        return json(result.results);
      }

      if (url.pathname === "/api/products" &&
          request.method === "POST") {
        const body = await request.json();

        if (!body.name || !Number.isFinite(Number(body.price))) {
          return json({ error: "Nama dan harga wajib diisi" }, 400);
        }

        const result = await env.DB.prepare(`
          INSERT INTO products (name, description, price, image, stock)
          VALUES (?, ?, ?, ?, ?)
        `).bind(
          body.name,
          body.description || "",
          Number(body.price),
          body.image || "",
          Number(body.stock || 0)
        ).run();

        return json({
          success: true,
          id: result.meta.last_row_id
        }, 201);
      }

      if (url.pathname.startsWith("/api/")) {
        return json({ error: "API tidak ditemukan" }, 404);
      }

      return env.ASSETS.fetch(request);

    } catch (error) {
      return json({ error: "Terjadi kesalahan server" }, 500);
    }
  }
};

// Avisos por e-mail para a equipe da Trindade Adventure (25/11/2026).
// Recebe do site (service binding AVISOS) um POST /aviso com JSON { assunto, texto } e manda o e-mail.
// Não tem endereço público (workers_dev = false): só o site chama.
const REMETENTE = { email: "avisos@trindadeadventury.com.br", name: "Site Trindade Adventure" };

const json = (obj, status = 200) =>
  new Response(JSON.stringify(obj), { status, headers: { "content-type": "application/json; charset=utf-8" } });

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (request.method !== "POST" || url.pathname !== "/aviso") return json({ ok: false, erro: "rota" }, 404);
    let corpo;
    try { corpo = await request.json(); } catch { return json({ ok: false, erro: "json" }, 400); }
    const assunto = typeof corpo.assunto === "string" ? corpo.assunto.replace(/[\r\n]+/g, " ").slice(0, 150) : "";
    const texto = typeof corpo.texto === "string" ? corpo.texto.slice(0, 8000) : "";
    if (!assunto || !texto) return json({ ok: false, erro: "vazio" }, 400);
    const destinos = String(env.DESTINOS || "").split(",").map(s => s.trim()).filter(Boolean);
    if (!destinos.length) return json({ ok: false, erro: "sem destinos" }, 500);
    try {
      const r = await env.EMAIL.send({ from: REMETENTE, to: destinos, subject: assunto, text: texto });
      return json({ ok: true, id: r && r.messageId });
    } catch (e) {
      console.error("[avisos] envio falhou", e && e.code, e && e.message);
      return json({ ok: false, erro: (e && e.code) || "envio" }, 502);
    }
  }
};

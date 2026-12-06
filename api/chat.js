// Vercel Serverless Function  ->  /api/chat
// Set the GEMINI_API_KEY environment variable in Vercel (Project Settings -> Environment Variables).
const { handleChat } = require("../server/chat-core");

module.exports = async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "POST") {
    res.status(405).json({ error: "method_not_allowed" });
    return;
  }
  let payload = req.body;
  if (typeof payload === "string") {
    try { payload = JSON.parse(payload); } catch (_) { payload = {}; }
  }
  const { status, body } = await handleChat(payload || {}, process.env.GEMINI_API_KEY);
  res.status(status).json(body);
};

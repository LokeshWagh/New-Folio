// Netlify Function  ->  /.netlify/functions/chat
// Set the GEMINI_API_KEY environment variable in Netlify (Site configuration -> Environment variables).
const { handleChat } = require("../../server/chat-core");

const headers = { "Content-Type": "application/json", "Cache-Control": "no-store" };

exports.handler = async (event) => {
  if (event.httpMethod !== "POST") {
    return { statusCode: 405, headers, body: JSON.stringify({ error: "method_not_allowed" }) };
  }
  let payload;
  try {
    payload = JSON.parse(event.body || "{}");
  } catch (_) {
    return { statusCode: 400, headers, body: JSON.stringify({ error: "bad_json" }) };
  }
  const { status, body } = await handleChat(payload, process.env.GEMINI_API_KEY);
  return { statusCode: status, headers, body: JSON.stringify(body) };
};

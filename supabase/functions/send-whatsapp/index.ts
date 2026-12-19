import { createClient } from "npm:@supabase/supabase-js@2";

const supabase = createClient(
  Deno.env.get("SUPABASE_URL")!,
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
);

Deno.serve(async (req) => {
  if (req.method !== "POST") return new Response("Method not allowed", { status: 405 });

  let payload: any;
  try {
    payload = await req.json();
  } catch {
    return new Response("Invalid JSON", { status: 400 });
  }

  const record = payload.record ?? payload;
  if (record.sender_type !== "agent") {
    return new Response(JSON.stringify({ ignored: true }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  }

  try {
    const { data: conversation, error: conversationError } = await supabase
      .from("conversaciones")
      .select("phone_number")
      .eq("id", record.conversation_id)
      .eq("empresa_id", record.empresa_id)
      .maybeSingle();
    if (conversationError || !conversation) {
      console.error("Conversación no encontrada para envío de WhatsApp", {
        record,
        conversationError,
      });
      return new Response("Conversation not found", { status: 200 });
    }

    const { data: channel, error: channelError } = await supabase
      .from("whatsapp_canales")
      .select("phone_number_id, access_token")
      .eq("empresa_id", record.empresa_id)
      .eq("active", true)
      .maybeSingle();
    if (channelError || !channel) {
      console.error("Canal activo no encontrado para envío de WhatsApp", {
        empresa_id: record.empresa_id,
        channelError,
      });
      return new Response("Channel not found", { status: 200 });
    }

    const response = await fetch(
      `https://graph.facebook.com/v21.0/${channel.phone_number_id}/messages`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${channel.access_token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          messaging_product: "whatsapp",
          recipient_type: "individual",
          to: conversation.phone_number,
          type: "text",
          text: { body: record.content },
        }),
      },
    );
    const data = await response.json();
    if (!response.ok) {
      console.error("Error de Graph API al enviar mensaje", {
        status: response.status,
        body: data,
        conversation_id: record.conversation_id,
      });
    } else {
      console.log("Mensaje de agente enviado por WhatsApp", {
        conversation_id: record.conversation_id,
      });
    }
  } catch (error) {
    console.error("Error inesperado enviando mensaje de agente", error);
  }

  return new Response(JSON.stringify({ ok: true }), {
    status: 200,
    headers: { "Content-Type": "application/json" },
  });
});

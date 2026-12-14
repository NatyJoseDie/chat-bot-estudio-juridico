/**
 * Servicio de integración con Chatwoot (API oficial).
 * Permite sincronizar mensajes de WhatsApp y pausar el bot cuando un agente toma el chat.
 */

const BASE_URL = (process.env.CHATWOOT_URL || '').replace(/\/$/, ''); // Ej: https://app.chatwoot.com
const ACCOUNT_ID = process.env.CHATWOOT_ACCOUNT_ID;
const INBOX_ID = process.env.CHATWOOT_INBOX_ID;
const API_TOKEN = process.env.CHATWOOT_API_TOKEN;

export function isChatwootConfigured() {
  return Boolean(BASE_URL && ACCOUNT_ID && INBOX_ID && API_TOKEN);
}

async function chatwootFetch(endpoint, options = {}) {
  const url = `${BASE_URL}/api/v1/accounts/${ACCOUNT_ID}${endpoint}`;
  const response = await fetch(url, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      api_access_token: API_TOKEN,
      ...(options.headers || {}),
    },
  });

  if (!response.ok) {
    const errText = await response.text();
    throw new Error(`Chatwoot API (${response.status}): ${errText}`);
  }

  return response.json();
}

/**
 * Busca o crea el contacto en Chatwoot usando su número de teléfono.
 */
async function getOrCreateContact(phoneNumber, name = null) {
  const formattedPhone = phoneNumber.startsWith('+') ? phoneNumber : `+${phoneNumber}`;

  const searchData = await chatwootFetch(
    `/contacts/search?q=${encodeURIComponent(formattedPhone)}`
  );

  if (searchData?.payload?.length > 0) {
    return searchData.payload[0];
  }

  const created = await chatwootFetch('/contacts', {
    method: 'POST',
    body: JSON.stringify({
      inbox_id: Number(INBOX_ID),
      name: name || formattedPhone,
      phone_number: formattedPhone,
      identifier: phoneNumber,
    }),
  });

  return created?.payload?.contact || created;
}

/**
 * Busca una conversación activa (pending u open) del contacto en el Inbox; si no hay, crea una en estado 'pending'.
 */
export async function getOrCreateConversationInChatwoot(phoneNumber, contactName = null) {
  if (!isChatwootConfigured()) return null;

  const contact = await getOrCreateContact(phoneNumber, contactName);
  const convData = await chatwootFetch(`/contacts/${contact.id}/conversations`);
  const conversations = convData?.payload || [];

  const activeConv = conversations.find(
    (c) =>
      Number(c.inbox_id) === Number(INBOX_ID) &&
      (c.status === 'pending' || c.status === 'open')
  );

  if (activeConv) {
    return activeConv;
  }

  // Creamos en 'pending' para que el bot siga respondiendo hasta que se derive a humano
  const newConv = await chatwootFetch('/conversations', {
    method: 'POST',
    body: JSON.stringify({
      source_id: phoneNumber,
      inbox_id: Number(INBOX_ID),
      contact_id: contact.id,
      status: 'pending',
    }),
  });

  return newConv;
}

/**
 * Registra un mensaje entrante (del cliente) en Chatwoot.
 */
export async function sendIncomingToChatwoot(conversationId, content) {
  if (!isChatwootConfigured() || !conversationId) return;

  await chatwootFetch(`/conversations/${conversationId}/messages`, {
    method: 'POST',
    body: JSON.stringify({
      content,
      message_type: 'incoming',
      private: false,
    }),
  });
}

/**
 * Cambia el estado de la conversación a 'open' para que el bot deje de responder
 * y quede asignada en la bandeja de las abogadas.
 */
export async function handoffToHumanInChatwoot(phoneNumber, motivo = '') {
  if (!isChatwootConfigured()) return null;

  try {
    const conv = await getOrCreateConversationInChatwoot(phoneNumber);
    if (!conv?.id) return null;

    await chatwootFetch(`/conversations/${conv.id}/toggle_status`, {
      method: 'POST',
      body: JSON.stringify({ status: 'open' }),
    });

    if (motivo) {
      await chatwootFetch(`/conversations/${conv.id}/messages`, {
        method: 'POST',
        body: JSON.stringify({
          content: `🔔 *Derivación del Bot:* ${motivo}`,
          message_type: 'incoming',
          private: true, // Nota interna amarilla visible solo para Romina y Flavia
        }),
      });
    }

    return `${BASE_URL}/app/accounts/${ACCOUNT_ID}/conversations/${conv.id}`;
  } catch (error) {
    console.error('⚠️ Error al derivar conversación en Chatwoot:', error.message);
    return null;
  }
}
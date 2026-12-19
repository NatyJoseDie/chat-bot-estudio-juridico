import { Router } from 'express';
import { sendWhatsAppMessage } from '../services/whatsapp.service.js';
import { processUserMessage } from '../controllers/bot.controller.js';
import {
  isChatwootConfigured,
  getOrCreateConversationInChatwoot,
  sendIncomingToChatwoot,
} from '../services/services/chatwoot.service.js';
import { recordInboxMessage } from '../services/supabaseInbox.service.js';

const router = Router();

// GET /webhook (Verificación de Meta)
router.get('/', (req, res) => {
  const mode = req.query['hub.mode'];
  const token = req.query['hub.verify_token'];
  const challenge = req.query['hub.challenge'];

  const MY_VERIFY_TOKEN = process.env.WHATSAPP_VERIFY_TOKEN;

  if (mode && token) {
    if (mode === 'subscribe' && token === MY_VERIFY_TOKEN) {
      console.log('✅ WEBHOOK VERIFICADO CORRECTAMENTE');
      return res.status(200).send(challenge);
    } else {
      console.log('❌ TOKEN DE VERIFICACIÓN INCORRECTO');
      return res.sendStatus(403);
    }
  }

  return res.sendStatus(400);
});

// POST /webhook (Recepción de mensajes)
router.post('/', async (req, res) => {
  res.status(200).send('EVENT_RECEIVED');

  const body = req.body;

  if (body.object === 'whatsapp_business_account') {
    const entries = body.entry ?? [];

    for (const entry of entries) {
      const changes = entry.changes ?? [];

      for (const change of changes) {
        const value = change.value ?? {};
        const messages = value.messages ?? [];
        const contacts = value.contacts ?? [];
        const profileName = contacts[0]?.profile?.name || null;

        for (const message of messages) {
          const senderPhone = message.from;
          const incomingContent =
            message.type === 'text'
              ? message.text?.body ?? ''
              : `[Archivo multimedia recibido: ${message.type}]`;

          try {
            await recordInboxMessage({
              phoneNumber: senderPhone,
              name: profileName,
              content: incomingContent,
              direction: 'incoming',
              timestamp: message.timestamp
                ? new Date(Number(message.timestamp) * 1000).toISOString()
                : new Date().toISOString(),
              waMessageId: message.id,
              phoneNumberId: value.metadata?.phone_number_id,
            });
          } catch (inboxError) {
            console.error(`⚠️ Error registrando mensaje entrante en Supabase para ${senderPhone}:`, inboxError.message);
          }

          // 1. Sincronizar con Chatwoot y verificar si atiende una abogada
          let chatwootStatus = 'pending';
          if (isChatwootConfigured()) {
            try {
              const cwConv = await getOrCreateConversationInChatwoot(senderPhone, profileName);
              chatwootStatus = cwConv?.status || 'pending';

              const textForCw =
                message.type === 'text'
                  ? message.text?.body ?? ''
                  : `[Archivo multimedia recibido: ${message.type}]`;

              await sendIncomingToChatwoot(cwConv.id, textForCw);
            } catch (cwError) {
              console.error(`⚠️ Error sincronizando con Chatwoot para ${senderPhone}:`, cwError.message);
            }
          }

          // Si la conversación está abierta en Chatwoot, una humana está atendiendo -> silenciar bot
          if (chatwootStatus === 'open') {
            console.log(`🤫 Bot silenciado para ${senderPhone} (conversación abierta en Chatwoot)`);
            continue;
          }

          // 2. Flujo normal del bot
          if (message.type === 'text') {
            const messageText = message.text?.body ?? '';
            console.log(`📩 Mensaje entrante de ${senderPhone}: "${messageText}"`);

            try {
              const botReply = await processUserMessage(senderPhone, messageText);
              if (botReply) {
                await sendWhatsAppMessage(senderPhone, botReply);
              }
            } catch (error) {
              console.error(`⚠️ Error al procesar el mensaje de ${senderPhone}:`, error);
            }
          } else {
            console.log(`📩 Mensaje multimedia (${message.type}) ignorado de ${senderPhone}`);

            try {
              const botReply = `🤖 *Estudio Escobar & Asociados*\n\nPor el momento, mi asistente virtual solo puede comprender *mensajes de texto*.\n\nPor favor, escribí tu consulta usando texto para que pueda ayudarte.`;
              await sendWhatsAppMessage(senderPhone, botReply);
            } catch (error) {
              console.error(`⚠️ Error al enviar respuesta de multimedia a ${senderPhone}:`, error);
            }
          }
        }
      }
    }
  }
});

export default router;